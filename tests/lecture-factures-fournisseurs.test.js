// Lecture des factures : frais de pied de facture, bloc destinataire, règles propres à un fournisseur (SIMC). Aucun appel réseau, tout est inventé (exemples à 100 €).
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { pdf, xmlFacturX } from './_pdf-essai.js';
import { creerServiceLecture } from '../functions/src/base/lecture-courrier.js';
import { lireFacture, mettreEnForme, defautsLecture, CONSIGNE_LECTURE, consigneAvec, ERREUR_RELEVE, relevesParPosition } from '../functions/src/base/lecture-factures/moteur.js';
import { regleDuFournisseur, REGLES_FOURNISSEURS } from '../functions/src/base/lecture-factures/fournisseurs/index.js';
import { controleDestinataire, controleLignes, controleTotaux, controleSiret, problemeLecture } from '../js/modules/achatsfactures/controles.js';

const BASE = Object.freeze({ fournisseur: 'Fournisseur Exemple', numero: 'A1', date: '2026-11-15', total_ht: 100, total_tva: 20, total_ttc: 120, lignes: [{ designation: 'Tube (inventé)', total_ht: 80, taux_tva: 20 }] });
const faux = (...reponses) => {
  const vus = [];
  return { vus, completer: async (d) => { const r = reponses[vus.push(d) - 1]; assert.ok(r !== undefined, 'appel IA de trop'); return { texte: JSON.stringify(r), cout_dollars: 0.01, jetons_entree: 1, jetons_sortie: 1, id: `g${vus.length}`, modele: d.modele }; } };
};
const texteConsigne = (d) => d.messages[0].content[0].text;

describe('1. Frais de pied de facture', () => {
  test('1.1 un frais fixe hors du tableau devient une ligne avec sa TVA, et la somme des lignes retombe sur le HT', () => {
    const f = mettreEnForme({ ...BASE, frais_pied: [{ designation: 'Frais fixe', total_ht: 20, taux_tva: 20 }] });
    assert.equal(f.lignes.length, 2);
    assert.deepEqual([f.lignes[1].designation, f.lignes[1].montant_ht, f.lignes[1].taux_tva, f.lignes[1].quantite, f.lignes[1].prix_unitaire_ht], ['Frais fixe', 20, 20, null, null]);
    assert.deepEqual(defautsLecture(f), []);
    assert.deepEqual(defautsLecture(mettreEnForme(BASE)), ['lignes'], 'sans le frais : l\'écart reste visible (le filet est inchangé)');
  });
  test('1.2 pas de double compte : un frais déjà dans le tableau n\'est pas ajouté une seconde fois', () => {
    const deja = { ...BASE, lignes: [...BASE.lignes, { designation: 'Frais fixe', total_ht: 20, frais: true }] };
    assert.equal(mettreEnForme({ ...deja, frais_pied: [{ designation: 'Frais fixe', total_ht: 20 }] }).lignes.length, 2);
    assert.equal(mettreEnForme({ ...deja, frais_pied: [{ designation: 'Frais de port', total_ht: 20 }] }).lignes.length, 2, 'même montant que la ligne « Frais fixe » : doublon');
    assert.equal(mettreEnForme({ ...deja, frais_pied: [{ designation: 'Frais fixe', total_ht: 20 }, { designation: 'Frais fixe', total_ht: 20 }] }).lignes.length, 2);
  });
  test('1.3 aucune confusion avec les totaux, la TVA, un acompte ; rien d\'inventé (montant ou désignation absents)', () => {
    const f = mettreEnForme({ ...BASE, frais_pied: [
      { designation: 'Total HT', total_ht: 100 }, { designation: 'TVA 20 %', total_ht: 20 }, { designation: 'Net à payer TTC', total_ht: 120 }, { designation: 'Acompte versé', total_ht: 50 },
      { designation: 'Transport', total_ht: null }, { designation: '', total_ht: 5 }, null, 'texte',
    ] });
    assert.equal(f.lignes.length, 1);
  });
  test('1.4 transport, port, éco-participation, consigne : chacun est une ligne avec sa TVA ; TVA absente = null', () => {
    const f = mettreEnForme({ ...BASE, total_ht: 130, lignes: [{ designation: 'Tube (inventé)', total_ht: 100 }], frais_pied: [
      { designation: 'Transport', total_ht: 10, taux_tva: 20 }, { designation: 'Éco-participation', total_ht: 5, taux_tva: 5.5 }, { designation: 'Consigne', total_ht: 15 }] });
    assert.deepEqual(f.lignes.slice(1).map((l) => [l.designation, l.montant_ht, l.taux_tva]), [['Transport', 10, 20], ['Éco-participation', 5, 5.5], ['Consigne', 15, null]]);
  });
  test('1.5 de bout en bout : DeepSeek lit le frais de pied, un seul appel, pas de passage au secours', async () => {
    const c = faux({ ...BASE, frais_pied: [{ designation: 'Frais fixe', total_ht: 20, taux_tva: 20 }] });
    const lu = await lireFacture({ fichier: { nom: 'f.pdf', octets: pdf({ texte: 'Facture exemple '.repeat(5) }) }, client: c });
    assert.deepEqual([lu.ok, lu.secours, c.vus.length, lu.lignes.length], [true, false, 1, 2]);
    assert.match(texteConsigne(c.vus[0]), /frais_pied/);
  });
});

describe('2. Bloc destinataire', () => {
  const IDENTITE = { nom: 'Maison Exemple', noms: ['Maison Exemple'], siren: '123456782', siret: '12345678200010', adresseMots: ['rue exemple'] };
  test('2.1 nom, adresse, SIREN et SIRET écrits dans la forme lue par le contrôle « Destinataire »', () => {
    const f = mettreEnForme({ ...BASE, destinataire: { nom: 'Maison Exemple', adresse: '1 rue Exemple 75000 Ville', siret: '123 456 782 00010' } });
    assert.deepEqual(f.scan.extraction.destinataire, { nom: 'Maison Exemple', adresse: '1 rue Exemple 75000 Ville', siren: '123456782', siret: '12345678200010' });
    assert.equal(controleDestinataire(f.scan.extraction, IDENTITE).etat, 'ok');
  });
  test('2.2 champ absent = null, jamais inventé ; le bloc est toujours un objet (le contrôle lit d.siren)', () => {
    for (const d of [undefined, null, {}, 'texte', { siret: '12', siren: 'abc' }]) {
      const e = mettreEnForme({ ...BASE, destinataire: d }).scan.extraction.destinataire;
      assert.deepEqual(Object.keys(e), ['nom', 'adresse', 'siren', 'siret']);
      assert.ok(e.siret === null && e.siren === null);
    }
    assert.equal(controleDestinataire(mettreEnForme(BASE).scan.extraction, IDENTITE).etat, 'alerte'); // Contrôles 1 : destinataire non lu = obligatoire manquant (orange)
    assert.equal(mettreEnForme({ ...BASE, destinataire: { siren: '123456782' } }).scan.extraction.destinataire.siren, '123456782');
  });
  test('2.3 la consigne demande le destinataire', () => assert.match(CONSIGNE_LECTURE, /"destinataire"/));
});

describe('3. Règles propres à un fournisseur (SIMC)', () => {
  test('3.1 le fichier est repéré : CODE SPÉCIFIQUE AU FOURNISSEUR en tête, un fichier par fournisseur', async () => {
    const { readFileSync } = await import('node:fs');
    const dossier = new URL('../functions/src/base/lecture-factures/fournisseurs/', import.meta.url);
    assert.match(readFileSync(new URL('simc.js', dossier), 'utf8').split('\n').slice(0, 3).join('\n'), /CODE SPÉCIFIQUE AU FOURNISSEUR SIMC/);
    assert.deepEqual(REGLES_FOURNISSEURS.map((r) => r.id), ['simc', 'denier', 'sylvestre', 'durance', 'lafarge', 'dmbp', 'abram', 'wurth', 'glc', 'dako', 'mycoop', 'interim', 'armafer', 'fournisseur-facturx']);
  });
  test('3.2 choisie par le nom lu (ou le SIREN d\'une règle), sans effet sur un autre fournisseur', () => {
    assert.equal(regleDuFournisseur({ nom: 'SIMC SAS' })?.id, 'simc');
    assert.equal(regleDuFournisseur({ texte: 'Facture\nSAS MATERIAUX | SIMC SAS\nTotal' })?.id, 'simc');
    assert.equal(regleDuFournisseur({ texte: 'Livraison chez un voisin de SIMC' }), null, 'un mot n\'importe où ne suffit pas');
    const siren = REGLES_FOURNISSEURS[0].sirens[0];
    assert.equal(regleDuFournisseur({ texte: `RCS ${siren.replace(/(\d{3})(?=\d)/g, '$1 ')} 00011` })?.id, 'simc');
    assert.equal(regleDuFournisseur({ texte: `Colis 12${siren}34` }), null, 'jamais au milieu d\'une suite de chiffres');
    assert.equal(regleDuFournisseur({ nom: 'Fournisseur Exemple' }), null);
    assert.equal(regleDuFournisseur({ texte: 'Simcoe et simcité' }), null, 'un mot qui contient seulement les lettres ne compte pas');
    assert.equal(regleDuFournisseur({}), null);
    const r = [{ id: 'x', sirens: ['123456782'], motsNom: [], consigne: 'c' }];
    assert.equal(regleDuFournisseur({ siret: '12345678200010' }, r)?.id, 'x');
    assert.equal(regleDuFournisseur({ siren: '999999999' }, r), null);
  });
  test('3.3 une facture SIMC reçoit la consigne SIMC (frais fixe de pied, toutes les pages) au MÊME appel ; une autre facture reçoit exactement la consigne commune', async () => {
    const simc = faux({ ...BASE, fournisseur: 'SIMC', frais_pied: [{ designation: 'Frais fixe', total_ht: 20, taux_tva: 20 }] });
    const lu = await lireFacture({ fichier: { nom: 'f.pdf', octets: pdf({ texte: 'SAS MATERIAUX SIMC facture A1 total 120 EUR pour des tubes inventes' }) }, client: simc });
    assert.deepEqual([lu.ok, lu.regle_fournisseur, simc.vus.length, lu.lignes.length], [true, 'simc', 1, 2]);
    assert.match(texteConsigne(simc.vus[0]), /frais fixe/i); assert.match(texteConsigne(simc.vus[0]), /TOUTES les pages/);
    assert.equal(texteConsigne(simc.vus[0]), consigneAvec(REGLES_FOURNISSEURS[0]));
    const autre = faux({ ...BASE, lignes: [{ designation: 'Tube (inventé)', total_ht: 100 }] });
    const l2 = await lireFacture({ fichier: { nom: 'f.pdf', octets: pdf({ texte: 'Facture Fournisseur Exemple numero A1 total 120 EUR pour des tubes' }) }, client: autre });
    assert.deepEqual([l2.ok, l2.regle_fournisseur, autre.vus.length], [true, null, 1]);
    assert.equal(texteConsigne(autre.vus[0]), CONSIGNE_LECTURE, 'aucune trace de SIMC chez les autres');
    assert.doesNotMatch(texteConsigne(autre.vus[0]), /SIMC/);
  });
  test('3.4 aucun appel IA en plus : SIMC avec comptes faux = principal puis secours, comme toute facture ; secours avec la même consigne', async () => {
    const c = faux({ ...BASE, total_ht: 999 }, { ...BASE, frais_pied: [{ designation: 'Frais fixe', total_ht: 20 }] });
    const lu = await lireFacture({ fichier: { nom: 'f.pdf', octets: pdf({ texte: 'SAS MATERIAUX SIMC facture A1 total 120 EUR pour des tubes inventes' }) }, client: c });
    assert.deepEqual([c.vus.length, lu.secours], [2, true]);
    assert.equal(texteConsigne(c.vus[1]), texteConsigne(c.vus[0]));
  });
  test('3.5 limite connue : un PDF scanné (sans texte) n\'a pas de règle fournisseur, faute de savoir de qui il vient avant de le lire', async () => {
    const c = faux({ ...BASE, fournisseur: 'SIMC' });
    const lu = await lireFacture({ fichier: { nom: 'f.pdf', octets: pdf({ texte: '' }) }, client: c });
    assert.deepEqual([lu.ok, lu.regle_fournisseur, c.vus.length], [true, null, 1]);
  });
});

describe('4. SIRET du client jamais pris pour celui du fournisseur ; alerte somme des lignes', () => {
  test('4.1 un SIRET identique à celui du destinataire est écarté (null)', () => {
    const f = mettreEnForme({ ...BASE, siret: '12345678200010', destinataire: { nom: 'Client', siret: '12345678200010' } });
    assert.deepEqual([f.scan.extraction.fournisseur.siret, f.scan.extraction.fournisseur.siren], [null, null]);
    assert.equal(mettreEnForme({ ...BASE, siret: '98765432100019', destinataire: { siret: '12345678200010' } }).scan.extraction.fournisseur.siret, '98765432100019');
  });
  test('4.2 somme des lignes différente du HT (secours compris) : avertissement, la lecture est gardée', async () => {
    const mauvaise = { ...BASE, total_ht: 999 };
    const lu = await lireFacture({ fichier: { nom: 'f.pdf', octets: pdf({ texte: 'Facture Exemple numero A1 total 120 EUR pour des tubes' }) }, client: faux(mauvaise, mauvaise) });
    assert.deepEqual([lu.ok, lu.avertissements], [true, ['somme_lignes_differente_ht']]);
  });
});

// ————— Factures FICTIVES à la mise en page du fournisseur : numéros, articles, chantiers et client inventés.
const SIREN = REGLES_FOURNISSEURS[0].sirens[0];
const haut = (numero, page, { prixUn = true, avoir = false } = {}) => [
  'EDFP01ED.SIMCFE.pdf;;LOGIQUE;;', 'No Siret (FR) : 123 456 782 00010', 'MATERIAUX | SIMC AGENCE EXEMPLE', '1 RUE | DU DEPOT', '00000 | VILLE', 'Tel : 0100000000 | / Fax : | CLIENT EXEMPLE', '2 RUE EXEMPLE', 'SAS MATERIAUX | SIMC SAS', '75000 VILLETEST', `RCS VILLE | ${SIREN.slice(0, 3)} ${SIREN.slice(3, 6)} ${SIREN.slice(6)} 00011`,
  `11111 | ${numero} | 30 AVRIL | 2026${avoir ? ' AVOIR' : ''} | 31/05/26 | ${page}`,
  `Ref.art. | Designation | Quantite | UF | ${prixUn ? 'Prix un. | ' : ''}Prix net Montant HT Tva`,
];
const pied = (numero, ht, tvas, ttc, fixe = '') => ['ESCOMPTE PAIEMENT COMPTANT:NEANT', `${fixe ? `FRAIS FIXE | ${fixe} E (1) | ` : ''}TOTAL HT = ${ht} TOTAL HT EC = 0,00`, ...tvas, `${numero} | ${ttc} EUR`];
const RELEVE = ['EDFP01ED.SIMCFE.pdf;;LOGIQUE;;NEW;', '11111 | 900000001 | AVRIL | 2026 | RELEVE | 1', 'R E L E V E | D E | F A C T U R E S', 'Facture | no 900000001 | 120,00'];
const FACTURE_1 = [
  [...haut('900000001', 1), '08/04 BL No | 1111-001 (0001) V/commande essai | Chantier : exemple', '1001 SAC INVENTE 25KG | 10 U | 12,00 | 10,00 | 100,00 | 1', '(250 KG a 0,40 E)', 'ECO CONTRIBUTION | 0,50 | 1,00 | 1', 'ECO CONTRIBUTION | 0,50 | 1,00 | 1'],
  [],
  [...haut('900000001', 2), '09/04 AV No | 1111-002 (0001) | Chantier : exemple', '1001 SAC INVENTE 25KG | 2 U | 10,00 | 10,00 | -20,00 | 1', '1002 PLANCHE INVENTEE | ,5 M3 | 36,00 | 36,00 | 18,00 | 2',
    ...pied('900000001', '106,20', ['11111 | (1) TVA | 20.00%x | 88,20= | 17,64 TVA=17,64', '(2) TVA | 5.50%x | 18,00= | 0,99 TVA=0,99'], '124,83', '6,20')],
];
const AVOIR = [[...haut('900000002', 1, { prixUn: false, avoir: true }), '1001 SAC INVENTE 25KG | 1 U | 100,00 | -100,00 | 1', ...pied('900000002', '-100,00', ['11111 | (1) TVA | 20.00%x | -100,00= | -20,00 TVA=-20,00'], '-120,00')]];
const lire = (rangees, client = faux(), plus = {}) => lireFacture({ fichier: { nom: 'f.pdf', octets: pdf({ rangees }) }, client, ...plus });

describe('5. Lecture par code (SIMC)', () => {
  test('5.1 deux documents et un relevé dans un PDF : deux résultats, aucun appel à l\'IA, la somme au centime', async () => {
    const lu = await lire([RELEVE, ...FACTURE_1, ...AVOIR]);
    assert.deepEqual([lu.ok, lu.appels.length, lu.autres.length, lu.regle_fournisseur], [true, 0, 1, 'simc']);
    assert.deepEqual([lu.scan.numero, lu.scan.date_facture, lu.scan.montant_ht, lu.scan.montant_tva, lu.scan.montant_ttc, lu.scan.type_document], ['900000001', '2026-04-30', 106.2, 18.63, 124.83, 'facture']);
    assert.deepEqual(lu.lignes.map((l) => [l.montant_ht, l.quantite, l.taux_tva]), [[100, 10, 20], [1, null, 20], [1, null, 20], [-20, -2, 20], [18, 0.5, 5.5], [6.2, null, 20]]);
    assert.deepEqual([lu.autres[0].scan.type_document, lu.autres[0].scan.montant_ht, lu.autres[0].lignes[0].quantite, lu.autres[0].lignes[0].prix_unitaire_ht], ['avoir', 100, -1, 100]);
    const x = lu.scan.extraction;
    assert.deepEqual([x.lecture, x.avertissements, x.fournisseur.siren, x.destinataire.siren, x.destinataire.nom], ['code', [], SIREN, '123456782', 'CLIENT EXEMPLE']);
    assert.deepEqual(x.bons.map((b) => [b.type, b.numero, b.date, b.chantier, b.premiere_ligne, b.derniere_ligne]), [['BL', '1111-001', '2026-04-08', 'exemple', 1, 3], ['AV', '1111-002', '2026-04-09', 'exemple', 4, 5]]);
    // « Prix un. » et éco-contribution unitaire imprimés, rangés par position ; le prix enregistré reste le prix net. Mise en page sans « Prix un. » : rien.
    assert.deepEqual([x.prix_catalogue, x.eco_unitaires, lu.lignes[0].prix_unitaire_ht], [{ 1: 12, 4: 10, 5: 36 }, { 2: 0.5, 3: 0.5 }, 10]);
    assert.equal(lu.autres[0].scan.extraction.prix_catalogue, undefined);
    assert.deepEqual(x.lignes_lues, lu.lignes.map((l) => l.montant_ht));
  });
  test('5.1b une ligne écartée : ni bons, ni prix imprimés, ni empreinte (les positions ne diraient plus vrai)', () => {
    const d = { lu: { lignes: [{}, {}] }, bons: [{ numero: '1', premiere_ligne: 1, derniere_ligne: 2 }], imprimes: { prix_catalogue: { 2: 12 } } };
    assert.deepEqual(relevesParPosition(d, [{ montant_ht: 8 }]), {});
    assert.deepEqual(relevesParPosition(d, [{ montant_ht: 8 }, { montant_ht: 2 }]), { bons: d.bons, ...d.imprimes, lignes_lues: [8, 2] });
  });
  test('5.2 un PDF qui n\'est qu\'un relevé : rien à saisir, aucun appel, et l\'écran le dit', async () => {
    const lu = await lire([RELEVE]);
    assert.deepEqual([lu.ok, lu.erreur, lu.appels.length], [false, ERREUR_RELEVE, 0]);
    assert.equal(problemeLecture({ extraction_erreur: lu.erreur }), 'Relevé de factures, pas une facture');
  });
  test('5.3 la somme ne tombe pas juste : l\'IA relit CE document, la lecture par code reste si elle ne fait pas mieux, et c\'est signalé', async () => {
    const faussee = [[...FACTURE_1[0]], [...FACTURE_1[2].map((r) => r.replace('106,20', '107,00'))]];
    const c = faux({ ...BASE, numero: '1' }, { ...BASE, numero: '1' });
    const lu = await lire(faussee, c);
    assert.deepEqual([lu.ok, c.vus.length, lu.scan.numero, lu.lignes.length], [true, 2, '900000001', 6]);
    assert.match(texteConsigne(c.vus[0]), /ne lis QUE le document numéro 900000001/);
    assert.deepEqual(lu.scan.extraction.avertissements, ['lecture_par_code_incomplete', 'somme_lignes_differente_ht']);
    const k = controleLignes({ extraction: lu.scan.extraction, lignes_etat: 'somme_ecart', montant_ht: 107, lignes_somme_ht: 106.2 }, lu.lignes);
    assert.equal(k.etat, 'alerte'); assert.match(k.phrase, /de différence.*lecture propre au fournisseur en échec/);
    const panne = await lire(faussee, { completer: async () => { throw new Error('503'); } });
    assert.deepEqual([panne.ok, panne.lignes.length], [true, 6], 'IA en panne : rien n\'est perdu');
  });
  test('R5 la relecture par l\'IA ne remplace pas le fournisseur reconnu par le code', async () => {
    const faussee = [[...FACTURE_1[0]], [...FACTURE_1[2].map((r) => r.replace('106,20', '107,00'))]];
    const relu = { fournisseur: 'Autre Nom', numero: '900000001', date: '2026-11-03', total_ht: 100, total_tva: 20, total_ttc: 120, lignes: [{ designation: 'a', total_ht: 100 }] };
    const lu = await lire(faussee, faux(relu, relu));
    assert.deepEqual([lu.scan.extraction.lecture, lu.scan.fournisseur], ['ia', 'MATERIAUX SIMC']);
  });
  test('5.4 le contrôle « Lignes » dit la règle appliquée et les documents restés à saisir', () => {
    const f = { lignes_etat: 'lues', montant_ht: 1, lignes_somme_ht: 1 };
    assert.match(controleLignes({ ...f, extraction: { regle_fournisseur: 'simc', avertissements: [] } }, [{}]).phrase, /règle propre au fournisseur/);
    const k = controleLignes({ ...f, extraction: { avertissements: ['documents_non_saisis'], documents_non_saisis: [{ numero: '900000002' }] } }, [{}]);
    assert.deepEqual([k.etat, /900000002 à saisir/.test(k.phrase)], ['alerte', true]);
  });
});

describe('6. Voie IA : frais de pied et identité de l\'espace', () => {
  test('6.1 des frais identiques entre eux sont tous gardés, sans plafond, quand la somme le demande', () => {
    const frais = Array.from({ length: 30 }, () => ({ designation: 'Éco contribution', total_ht: 1 }));
    assert.equal(mettreEnForme({ ...BASE, total_ht: 110, lignes: [{ designation: 'a', total_ht: 80 }], frais_pied: frais }).lignes.length, 31);
  });
  test('6.2 une désignation sans lettre ni chiffre latin est gardée', () => {
    assert.equal(mettreEnForme({ ...BASE, lignes: [{ designation: 'a', total_ht: 50 }, { designation: 'b', total_ht: 30 }], total_ht: 110, frais_pied: [{ designation: '***', total_ht: 30 }] }).lignes.length, 3);
  });
  test('6.3 le SIRET de l\'espace n\'est jamais celui du fournisseur', () => {
    assert.equal(mettreEnForme({ ...BASE, siret: '12345678200010' }, { espace: { siren: '123456782' } }).scan.extraction.fournisseur.siret, null);
  });
  test('6.4 Factur-X sans lignes : le modèle principal est jugé avec les frais de pied (un seul appel)', async () => {
    const c = faux({ lignes: [{ designation: 'a', total_ht: 80 }], frais_pied: [{ designation: 'Frais fixe', total_ht: 20 }] });
    const lu = await lireFacture({ fichier: { nom: 'f.pdf', octets: pdf({ texte: 'Facture inventee '.repeat(5), joints: [{ nom: 'factur-x.xml', contenu: xmlFacturX('minimum') }] }) }, client: c });
    assert.deepEqual([c.vus.length, lu.lignes.length, lu.secours], [1, 2, false]);
  });
});

describe('7. Le format lu par l\'écran et le MCP (G, H, I)', () => {
  test('7.1 G : les totaux sont écrits « montant_* » ; les analyses déjà rangées en « total_* » sont acceptées sans relecture', () => {
    const x = mettreEnForme({ ...BASE, adresse_fournisseur: '1 rue du Dépôt' }).scan.extraction;
    assert.deepEqual([x.montant_ht, x.montant_tva, x.montant_ttc, x.date_facture, x.fournisseur.adresse], [100, 20, 120, '2026-11-15', '1 rue du Dépôt']);
    assert.equal(controleTotaux(x).etat, 'ok');
    assert.equal(controleTotaux({ total_ht: 100, total_tva: 20, total_ttc: 120 }).etat, 'ok');
    assert.equal(controleTotaux({}).etat, 'alerte'); // Contrôles 1 : un total non lu = obligatoire manquant (orange)
  });
  test('7.2 I : le lecteur par code remplit le destinataire (nom, adresse, SIRET) et l\'adresse de l\'agence', async () => {
    const x = (await lire(AVOIR)).scan.extraction;
    assert.deepEqual(x.destinataire, { nom: 'CLIENT EXEMPLE', adresse: '2 RUE EXEMPLE 75000 VILLETEST', siren: '123456782', siret: '12345678200010' });
    assert.equal(x.fournisseur.adresse, '1 RUE DU DEPOT 00000 VILLE');
    assert.equal(controleDestinataire(x, { siren: '123456782' }).etat, 'ok');
  });
  const lireParLaRoutine = async (chercherEntreprise) => {
    const ecrits = [];
    const cx = { interroger: async (sql, v) => {
      if (/pg_try_advisory/.test(sql)) return { rows: [{ pris: true }] };
      if (/as lue/.test(sql)) return { rows: [{ lue: false }] };
      if (/statut_de_facture\(\$1\)/.test(sql)) return { rows: [{ statut: 'a_valider' }] };
      if (/lecture_plusieurs_documents/.test(sql)) return { rows: [{ ok: false }] };
      if (/insert into public\.factures_scans/.test(sql)) ecrits.push(v);
      return { rows: [] };
    }, liberer() {} };
    const octets = pdf({ rangees: [...FACTURE_1, ...AVOIR] });
    const s = creerServiceLecture({ lireConfiguration: async () => ({ espace: 'esp-a', bucket: 'b' }), ouvrirConnexion: async () => cx, stockage: { lire: async () => ({ contenu: Buffer.from(octets) }) }, lireSecret: async () => 'x', chercherEntreprise });
    const r = await s.traiter({ espace: 'esp-a', bucket: 'b' }, { id: 's1', facture_id: 'f1', fichier_path: 'courrier/x', piece_jointe: 'x' }, { completer: async () => assert.fail('aucun appel') }, 'planifie');
    return { r, extraction: JSON.parse(ecrits.at(-1)[11]) };
  };
  test('7.3 H : l\'annuaire est interrogé une fois par numéro et rangé ; le contrôle SIRET est fait', async () => {
    const vus = [];
    const { r, extraction } = await lireParLaRoutine(async (n) => { vus.push(n); return { disponible: true, trouve: true, actif: true, nom: 'MATERIAUX SIMC' }; });
    assert.deepEqual([r.resultat, vus.length], ['lue', 1]);
    assert.deepEqual(extraction.annuaire, { interroge: true, disponible: true, trouve: true, actif: true, denomination: 'MATERIAUX SIMC' });
    assert.notEqual(controleSiret(extraction).phrase, 'Non contrôlé : annuaire indisponible');
    assert.deepEqual([extraction.avertissements, extraction.documents_non_saisis.map((d) => d.numero)], [['documents_non_saisis'], ['900000002']], 'sans la migration 069 : rien de perdu en silence');
  });
  test('7.5 H : la routine laisse à l\'annuaire ses délais (10 s, deux essais) : aucune limite passée', async () => {
    const options = [];
    await lireParLaRoutine(async (n, o) => { options.push(o); return { disponible: false }; });
    assert.deepEqual(options, [undefined]);
  });
  // 206 : un document d'un PDF dont la fiche est supprimée n'est pas sauté en silence ; une nouvelle lecture d'un numéro supprimé est signalée.
  const lireAvecSupprimees = async ({ deja = null, numeroSupprime = false }) => {
    const ecrits = [];
    const cx = { interroger: async (sql, v) => {
      if (/pg_try_advisory/.test(sql)) return { rows: [{ pris: true }] };
      if (/as lue/.test(sql)) return { rows: [{ lue: false }] };
      if (/statut_de_facture\(\$1\)/.test(sql)) return { rows: [{ statut: 'a_valider' }] };
      if (/lecture_plusieurs_documents/.test(sql)) return { rows: [{ ok: true }] };
      if (/as supprimee/.test(sql)) return { rows: deja ? [deja] : [] };
      if (/as supprime$|as supprime\b/.test(sql)) return { rows: [{ supprime: numeroSupprime }] };
      if (/insert into public\.factures_scans/.test(sql)) ecrits.push(v);
      return { rows: [] };
    }, liberer() {} };
    const octets = pdf({ rangees: [...FACTURE_1, ...AVOIR] });
    const s = creerServiceLecture({ lireConfiguration: async () => ({ espace: 'esp-a', bucket: 'b' }), ouvrirConnexion: async () => cx, stockage: { lire: async () => ({ contenu: Buffer.from(octets) }) }, lireSecret: async () => 'x', chercherEntreprise: null });
    await s.traiter({ espace: 'esp-a', bucket: 'b' }, { id: 's1', facture_id: 'f1', fichier_path: 'courrier/x', piece_jointe: 'x' }, { completer: async () => assert.fail('aucun appel') }, 'planifie');
    return ecrits.filter((v) => v.length > 11).map((v) => JSON.parse(v[11]));
  };
  test('7.6 206 : le 2e document déjà saisi mais supprimé est listé « non saisi », avec sa raison', async () => {
    const x = (await lireAvecSupprimees({ deja: { id: 'f9', supprimee: true } })).at(-1);
    assert.deepEqual(x.documents_non_saisis.map((d) => [d.numero, d.raison]), [['900000002', 'supprimee']]);
    assert.ok(x.avertissements.includes('documents_non_saisis'));
  });
  test('7.7 206 : un numéro porté par une facture supprimée est signalé sur la nouvelle lecture', async () => {
    assert.ok((await lireAvecSupprimees({ numeroSupprime: true })).at(-1).avertissements.includes('meme_numero_supprime'));
    assert.ok(!(await lireAvecSupprimees({})).at(-1).avertissements.includes('meme_numero_supprime'));
  });
  test('7.4 H : annuaire en panne : la lecture est écrite quand même, la lecture n\'en dépend plus', async () => {
    const { r, extraction } = await lireParLaRoutine(async () => { throw new Error('panne'); });
    assert.deepEqual([r.resultat, extraction.annuaire], ['lue', { interroge: true, disponible: false }]);
    // 12/12/2026 : l'annuaire en panne ne bloque plus rien (ni gris, ni « à confirmer »).
    const c = controleSiret({ ...extraction, fournisseur: { siret: '12345678200010' } });
    assert.deepEqual([c.etat, c.aConfirmer], ['ok', undefined]);
  });
});

describe('8. Sans IA (relecture de la PR 1036)', () => {
  const routine = async ({ lireSecret = async () => 'x', creerClient, octets = pdf({ rangees: AVOIR }) }) => {
    const ecrits = [];
    const cx = { interroger: async (sql, v) => {
      if (/^select s\.id/.test(sql)) return { rows: [{ id: 's1', facture_id: 'f1', fichier_path: 'courrier/x', piece_jointe: 'x' }] };
      if (/pg_try_advisory/.test(sql)) return { rows: [{ pris: true }] };
      if (/as lue/.test(sql)) return { rows: [{ lue: false }] };
      if (/statut_de_facture\(\$1\)/.test(sql)) return { rows: [{ statut: 'a_valider' }] };
      if (/insert into public\.factures_scans/.test(sql)) ecrits.push(v);
      return { rows: [] };
    }, liberer() {} };
    const s = creerServiceLecture({ lireConfiguration: async () => ({ espace: 'esp-a', bucket: 'b' }), ouvrirConnexion: async () => cx, stockage: { lire: async () => ({ contenu: Buffer.from(octets) }) }, lireSecret, ...(creerClient ? { creerClient } : {}), modele: 'x/y' });
    return { bilan: await s.routine(), ecrits };
  };
  test('8.1 sans clé : la facture lue par code est écrite', async () => {
    const { bilan, ecrits } = await routine({ lireSecret: async () => { throw new Error('absente'); } });
    assert.deepEqual([bilan.lus, bilan.restants, ecrits.length], [1, 0, 1]);
  });
  test('8.2 lecture juste : aucune sonde, aucun appel', async () => {
    const { bilan } = await routine({ creerClient: () => ({ sonder: async () => assert.fail('sonde'), completer: async () => assert.fail('appel') }) });
    assert.equal(bilan.lus, 1);
  });
  test('8.3 sans clé, un PDF ordinaire reste à lire', async () => {
    const { bilan, ecrits } = await routine({ lireSecret: async () => '', octets: pdf({ texte: 'Facture ordinaire inventee Total TTC 120,00 EUR pour un fournisseur sans regle' }) });
    assert.deepEqual([bilan.lus, bilan.restants, ecrits.length, bilan.erreur], [0, 1, 0, 'cle_ia_absente']);
  });
  test('8.4 une taxe de pied et un rabais', () => {
    const r = mettreEnForme({ ...BASE, total_ht: 100, lignes: [{ designation: 'Tube', quantite: 1, prix_unitaire_ht: 100, total_ht: 105 }, { designation: 'Rabais commercial', quantite: 1, total_ht: -10 }], frais_pied: [{ designation: 'Taxe de transport', total_ht: 5 }] });
    assert.deepEqual([r.lignes.length, r.lignes[1].quantite, r.lignes[2].designation], [3, null, 'Taxe de transport']);
  });
});
