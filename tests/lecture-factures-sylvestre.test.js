// Règle propre à un fournisseur (Sylvestre) : lecture par le code, avoirs, bons et leur « Réf », cadres jaunes des bons. Aucun appel réseau ; tout est inventé (noms, codes, numéros, montants).
// Le SIREN n'est jamais écrit ici : il est pris dans la règle. Éco-contribution en ligne à part (décision du propriétaire du 22/12/2026) : pas encore faite, voir « Suite » de la PR.
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { pdf } from './_pdf-essai.js';
import { lireFacture, mettreEnForme, relevesParPosition } from '../functions/src/base/lecture-factures/moteur.js';
import { lirePdf } from '../functions/src/base/lecture-factures/pdf.js';
import { repererFacture } from '../functions/src/base/lecture-factures/reperes.js';
import { regleDuFournisseur, REGLES_FOURNISSEURS, decrireReglesFournisseurs } from '../functions/src/base/lecture-factures/fournisseurs/index.js';

const REGLE = REGLES_FOURNISSEURS.find((r) => r.id === 'sylvestre');
const SIREN = REGLE.sirens[0];
const SIRET = `${SIREN}00010`;
const faux = (...reponses) => {
  const vus = [];
  return { vus, completer: async (d) => { const r = reponses[vus.push(d) - 1]; assert.ok(r !== undefined, 'appel IA de trop'); return { texte: JSON.stringify(r), cout_dollars: 0.01, jetons_entree: 1, jetons_sortie: 1, id: `g${vus.length}`, modele: d.modele }; } };
};

// Mise en page A (inventée) : nom du vendeur lettre par lettre, SIRET en tête, titre « FACTURE | n° : | … », trois bons, un même transport sous deux bons, un montant coupé en deux cellules,
// une colonne éco remplie sur deux lignes, des commentaires sous un article, « Frais Fact. » sur la rangée du récapitulatif de TVA.
const ENTETE = [
  'E X E M P L E | M A T E R I A U X | e t | C i e',
  'Siège social | : Lieu | Essai | 00000 Villetest | S. A. S. | au Capital de',
  `1 000 € | Siret | ${SIRET} Code | APE | 0000 Z | RC | Villetest`,
];
const CLIENT = [
  'Date : | 31/01/2026 | CLIENT ESSAI',
  'Code client : | 000001',
  '1 RUE DES ESSAIS',
  'Chargé clientèle : | CONTACT ESSAI',
  '00000 VILLETEST',
  'Tel : | 0000000000 | Mail : contact@exemple.test',
  'Identification CEE : | FR00000000000',
];
const TABLEAU = ['ECO | Prix HT', 'Article | Désignation | Quantité | Prix U HT | Total HT', 'unité | avec ECO'];
const LIGNES_A = [
  'Livraison : BLC0000001 | Livrée le : 05/01/2026',
  'Chantier : LIV - CLIENT',
  '100000001 | ARTICLE ESSAI UN | 2,00 | UNITE | 10,00 | 10,00 | 20,00',
  'Livraison : BLC0000002 | Livrée le : 06/01/2026 | Réf : TEXTE ESSAI',
  'Chantier : LIV - CLIENT',
  '100000002 | TRANSPORT ESSAI | 1,00 | UNITE | 50,00 | 50,00 | 50,00',
  '100000003 | ARTICLE AVEC ECO | 12,00 | UNITE | 2,04 | 0,001 | 2,04 | 24,49',
  '100000004 | ENSEMBLE ESSAI | 1,00 | UNITE | 1 200,00 | 3,000 | 1 | 203,00 | 1 203,00',
  'SELON 123456',
  'NOTE | TEXTE ESSAI | 1,00 | UNITE',
  'Livraison : BLC0000003 | Livrée le : 07/01/2026 | Réf : AUTRE TEXTE',
  'Chantier : LIV - CLIENT',
  '100000002 | TRANSPORT ESSAI | 1,00 | UNITE | 50,00 | 50,00 | 50,00',
  '100000005 | ARTICLE QUANTITE | 100,00 | UNITE | 2,50 | 2,50 | 250,00',
];
const PIED = [
  'Taxe | % | Montant | Montant Taxe | TOTAL Produits HT : | 1 597,49',
  '20,00 | 1 | 599,99 | 320,00 | Frais Fact. | 2,50',
  'Eco Taxe | 3,01',
  'TOTAL HT : | 1 599,99',
  'TOTAL Taxes : | 320,00',
  'TOTAL TTC : | EUR | 1 919,99',
  'Echéance | Mode de règlement | Montant échéance | Reste à règler',
  'FACTURE : FAC0000001',
  '28/02/2026 | Traite non acceptée | 1 919,99 | EUR',
];
const FACTURE_A = [[...ENTETE, 'FACTURE | n° : | FAC0000001 | XX', ...CLIENT, ...TABLEAU, ...LIGNES_A, ...PIED]];

// Mise en page B (inventée) : SIRET avec une espace avant son dernier chiffre, « Facture » ou « Avoir » seul sous le titre, « Facture d'origine : » vide, rangée de bon vide, pas de frais.
const ENTETE_B = [
  'E X E M P L E | M A T E R I A U X | e t | C i e',
  'Siège | social | : | Lieu | Essai | 00000 | Villetest',
  `S. A. S. au Capital de 1 000 € Siret ${SIRET.slice(0, 13)} ${SIRET.slice(13)} Code APE 0000 Z`,
];
const documentB = (mot, numero, { seul = mot, lignes = null } = {}) => [[
  ...ENTETE_B, `${mot} | n° : | ${numero}`, seul, 'Date : | 25/08/2026', 'Facture d\'origine :', 'CLIENT ESSAI', 'Code client : | 000001',
  'Chargé clientèle : | CONTACT ESSAI | 1 RUE DES ESSAIS', 'Tel : | 0000000000 | Mail :contact@exemple.test | 00000 VILLETEST', 'Identification CEE : | FR00000000000',
  ...TABLEAU, 'Livraison n° : | Livrée le :',
  ...(lignes ?? ['100000006 | PRODUIT ESSAI AVOIR DE SAC | 240,00 | UNITE | 10,00 | 10,00 | 2 400,00', 'TEXTE LIBRE ESSAI', '100000007 | PRODUIT ESSAI DEUX | 10,00 | M2 | 5,50 | 5,50 | 55,00']),
  'Taxe | % | Montant | Montant Taxe | TOTAL Produits HT : | 2 455,00', '20,00 | 2 | 455,00 | 491,00',
  'TOTAL HT : | 2 455,00', 'TOTAL Taxes : | 491,00', 'TOTAL TTC : | EUR | 2 946,00',
]];

const lire = (rangees, client = faux(), plus = {}) => lireFacture({ fichier: { nom: 'f.pdf', octets: pdf({ rangees }) }, client, ...plus });
const BASE = Object.freeze({ fournisseur: 'Autre Fournisseur', numero: 'A1', date: '2026-11-15', total_ht: 100, total_tva: 20, total_ttc: 120, lignes: [{ designation: 'Tube (inventé)', total_ht: 100, taux_tva: 20 }] });

describe('S1. Reconnaissance : par le SIREN seulement', () => {
  test('S1.1 SIREN lu ou écrit (aussi en SIRET avec une espace avant le dernier chiffre) : reconnu ; jamais par le nom', () => {
    assert.equal(regleDuFournisseur({ siren: SIREN })?.id, 'sylvestre');
    assert.equal(regleDuFournisseur({ texte: ENTETE.join('\n') })?.id, 'sylvestre');
    assert.equal(regleDuFournisseur({ texte: ENTETE_B.join('\n') })?.id, 'sylvestre', 'SIRET avec une espace avant son dernier chiffre');
    assert.equal(regleDuFournisseur({ texte: `Colis 12${SIREN}0001 0` }), null, 'jamais au milieu d\'une suite de chiffres');
    assert.deepEqual([REGLE.motsNom, REGLE.entetes], [[], []]);
    assert.equal(regleDuFournisseur({ nom: 'Exemple Materiaux' }), null);
    assert.equal(REGLE.lire(documentB('Facture', 'FAC0000002')).documents[0].lu.siret, SIRET, 'SIRET imprimé avec une espace au milieu : 14 chiffres');
  });
  test('S1.2 la facture d\'un AUTRE fournisseur qui cite ce SIREN ailleurs que dans l\'en-tête du vendeur : lecture de tout le monde', async () => {
    const autre = [['Autre Fournisseur SARL', 'FACTURE | n° : | FAC0000009', `Chantier : travaux pour Siret ${SIRET}`, 'TOTAL HT : | 100,00']];
    assert.deepEqual(REGLE.lire(autre).documents, []);
    const c = faux({ ...BASE });
    const lu = await lire(autre, c);
    assert.deepEqual([lu.ok, lu.scan.extraction.lecture, lu.scan.fournisseur, c.vus.length], [true, 'ia', 'Autre Fournisseur', 1]);
  });
});

describe('S2. Lecture par le code, mise en page A', () => {
  test('S2.1 numéro, date, échéance, totaux, SIRET, lignes, aucun appel IA', async () => {
    const lu = await lire(FACTURE_A);
    assert.deepEqual([lu.ok, lu.appels.length, lu.regle_fournisseur, lu.avertissements], [true, 0, 'sylvestre', []]);
    assert.deepEqual([lu.scan.numero, lu.scan.date_facture, lu.scan.montant_ht, lu.scan.montant_tva, lu.scan.montant_ttc, lu.scan.type_document], ['FAC0000001', '2026-01-31', 1599.99, 320, 1919.99, 'facture']);
    const x = lu.scan.extraction;
    assert.deepEqual([x.lecture, x.fournisseur.siret, x.fournisseur.siren, x.echeance], ['code', SIRET, SIREN, '2026-02-28']);
    assert.deepEqual(lu.lignes.map((l) => [l.reference_fournisseur, l.quantite, l.unite, l.montant_ht, l.taux_tva]),
      [['100000001', 2, 'UNITE', 20, 20], ['100000002', 1, 'UNITE', 50, 20], ['100000003', 12, 'UNITE', 24.49, 20], ['100000004', 1, 'UNITE', 1203, 20],
        ['100000002', 1, 'UNITE', 50, 20], ['100000005', 100, 'UNITE', 250, 20], [null, null, null, 2.5, 20]]);
    assert.equal(lu.lignes[0].designation, 'ARTICLE ESSAI UN');
  });
  test('S2.2 piège « quantité et prix inversés » : la quantité est la cellule avant l\'unité, jamais le prix', async () => {
    const l = (await lire(FACTURE_A)).lignes[5];
    assert.deepEqual([l.quantite, l.prix_unitaire_ht, l.montant_ht], [100, 2.5, 250]);
  });
  test('S2.3 montant coupé en deux cellules (« 1 | 203,00 ») : recollé, la rangée est lue depuis la fin', () => {
    const d = REGLE.lire(FACTURE_A).documents[0];
    assert.deepEqual([d.lu.lignes[3].quantite, d.lu.lignes[3].total_ht], [1, 1203]);
  });
  test('S2.4 rangées de commentaire (« SELON … », « NOTE … 1,00 | UNITE », « Chantier : … ») : jamais des lignes, sans alerte', () => {
    const d = REGLE.lire(FACTURE_A).documents[0];
    assert.equal(d.lu.lignes.length, 7);
    assert.deepEqual([d.nonComprises, d.avertissements], [0, []]);
  });
  test('S2.5 une découpe qui ne retombe pas par le calcul : la rangée n\'est pas une ligne, signalée ; le document ne tombe pas juste et l\'IA relit (habituel)', async () => {
    const faux1 = [FACTURE_A[0].map((r) => r.replace('| 2,50 | 2,50 | 250,00', '| 2,50 | 2,50 | 260,00'))];
    const d = REGLE.lire(faux1).documents[0];
    assert.deepEqual([d.lu.lignes.length, d.avertissements], [6, ['lecture_par_code_incomplete']]);
    const c = faux({ ...BASE, fournisseur: 'X', numero: 'FAC0000001', date: '2026-01-31', total_ht: 1599.99, total_tva: 320, total_ttc: 1919.99, lignes: [{ designation: 'x', total_ht: 1599.99, taux_tva: 20 }] });
    const lu = await lire(faux1, c);
    assert.equal(c.vus.length, 1, 'la relecture habituelle par l\'IA');
    assert.ok(lu.avertissements.includes('lecture_par_code_incomplete'));
  });
  test('S2.6 le nom du vendeur est recollé en entier ; le client est lu dans le cadre de droite (jamais un libellé, un contact ou une adresse e-mail)', () => {
    const lu = REGLE.lire(FACTURE_A).documents[0].lu;
    assert.equal(lu.fournisseur, 'EXEMPLE MATERIAUX et Cie');
    assert.equal(lu.adresse_fournisseur, 'Lieu Essai 00000 Villetest');
    assert.deepEqual([lu.destinataire.nom, lu.destinataire.adresse, lu.destinataire.tva], ['CLIENT ESSAI', '1 RUE DES ESSAIS 00000 VILLETEST', 'FR00000000000']);
  });
});

describe('S3 et S4. Mise en page B, avoir', () => {
  test('S3.1 mise en page B : « Facture » seul sous le titre, « Facture d\'origine : » vide et rangée de bon vide ne gênent pas', async () => {
    const lu = await lire(documentB('Facture', 'FAC0000002'));
    assert.deepEqual([lu.ok, lu.appels.length, lu.scan.extraction.lecture, lu.scan.numero, lu.scan.date_facture, lu.scan.type_document, lu.scan.montant_ht, lu.scan.montant_ttc], [true, 0, 'code', 'FAC0000002', '2026-08-25', 'facture', 2455, 2946]);
    assert.deepEqual(lu.lignes.map((l) => [l.quantite, l.unite, l.prix_unitaire_ht, l.montant_ht]), [[240, 'UNITE', 10, 2400], [10, 'M2', 5.5, 55]]);
    assert.equal(lu.lignes[0].designation, 'PRODUIT ESSAI AVOIR DE SAC', 'le mot « avoir » d\'une désignation est gardé tel quel');
    assert.equal(lu.scan.extraction.destinataire.nom, 'CLIENT ESSAI');
  });
  test('S4.1 un document titré « Avoir » aux montants imprimés positifs est un AVOIR ; totaux en valeur absolue, lignes telles qu\'imprimées', async () => {
    const lu = await lire(documentB('Avoir', 'AVC0000001'));
    assert.deepEqual([lu.ok, lu.scan.extraction.lecture, lu.scan.type_document, lu.scan.montant_ht, lu.scan.montant_tva, lu.scan.montant_ttc], [true, 'code', 'avoir', 2455, 491, 2946]);
    assert.deepEqual(lu.lignes.map((l) => l.montant_ht), [2400, 55]);
  });
  test('S4.2 une désignation qui contient « avoir » ne fait jamais un avoir ; un titre contredit par le mot seul : le code s\'abstient', () => {
    assert.equal(REGLE.lire(documentB('Facture', 'FAC0000002')).documents[0].avoir, false);
    assert.deepEqual(REGLE.lire(documentB('Facture', 'FAC0000002', { seul: 'Avoir' })).documents, []);
    assert.deepEqual(REGLE.lire(documentB('Avoir', 'AVC0000001', { seul: 'Facture' })).documents, []);
  });
  test('S4.3 chaque document est lu seul : un avoir et une facture du même jour gardent chacun leur type', () => {
    const a = REGLE.lire(documentB('Avoir', 'AVC0000001')).documents[0];
    const f = REGLE.lire(documentB('Facture', 'FAC0000002')).documents[0];
    assert.deepEqual([a.avoir, f.avoir, mettreEnForme(a.lu, { typeAvoir: a.avoir, parCode: true }).scan.type_document, mettreEnForme(f.lu, { typeAvoir: f.avoir, parCode: true }).scan.type_document], [true, false, 'avoir', 'facture']);
  });
});

describe('S7 à S9. Frais et bons', () => {
  test('S7.1 « Frais Fact. » : une ligne à part, en DERNIER, telle qu\'imprimée, sans quantité ni prix, comprise dans le total HT', async () => {
    const lu = await lire(FACTURE_A);
    const l = lu.lignes.at(-1);
    assert.deepEqual([l.designation, l.quantite, l.prix_unitaire_ht, l.montant_ht], ['Frais Fact.', null, null, 2.5]);
  });
  test('S8.1 chaque « Livraison : … » ouvre un bon : numéro, date, Réf (commande ET chantier, même texte), libellé « Réf », lignes jusqu\'au bon suivant ; la rangée « Chantier : … » est ignorée', async () => {
    const lu = await lire(FACTURE_A);
    assert.deepEqual(lu.scan.extraction.bons.map((b) => [b.type, b.numero, b.date, b.commande, b.chantier, b.libelle_chantier, b.premiere_ligne, b.derniere_ligne]), [
      ['BL', 'BLC0000001', '2026-01-05', null, null, 'Réf', 1, 1],
      ['BL', 'BLC0000002', '2026-01-06', 'TEXTE ESSAI', 'TEXTE ESSAI', 'Réf', 2, 4],
      ['BL', 'BLC0000003', '2026-01-07', 'AUTRE TEXTE', 'AUTRE TEXTE', 'Réf', 5, 6],
    ]);
    assert.ok(!JSON.stringify(lu.scan.extraction.bons).includes('LIV - CLIENT'));
  });
  test('S9.1 rangée de bon vide (« Livraison n° : | Livrée le : ») : aucun bon', () => {
    assert.deepEqual(REGLE.lire(documentB('Facture', 'FAC0000002')).documents[0].bons, []);
    assert.equal(REGLE.rangeeDeBon('Livraison n° : | Livrée le :'), null);
  });
});

describe('S8 bis. Bon illisible', () => {
  test('S8.2 une rangée « Livraison … » qui n\'a pas la forme d\'un bon : aucun bon rendu (jamais de lignes laissées sous le bon d\'avant), lecture signalée', () => {
    const illisible = [FACTURE_A[0].map((r) => (r.startsWith('Livraison : BLC0000003') ? 'Livraison : BLC0000003 | Livrée le : 7 janvier' : r))];
    const d = REGLE.lire(illisible).documents[0];
    assert.deepEqual([d.bons, d.avertissements, d.lu.lignes.length], [[], ['lecture_par_code_incomplete'], 7]);
  });
});

describe('S10 et S11. Cadres jaunes', () => {
  test('S10.1 rangeeDeBon : même format que la lecture', () => {
    assert.deepEqual(REGLE.rangeeDeBon('Livraison : BLC0000002 | Livrée le : 06/01/2026 | Réf : TEXTE ESSAI'), { type: 'BL', numero: 'BLC0000002', jour: '06', mois: '01', commande: 'TEXTE ESSAI', chantier: 'TEXTE ESSAI' });
    assert.deepEqual(REGLE.rangeeDeBon('Livraison : BLC0000001 | Livrée le : 05/01/2026'), { type: 'BL', numero: 'BLC0000001', jour: '05', mois: '01', commande: null, chantier: null });
    assert.equal(REGLE.rangeeDeBon('Chantier : LIV - CLIENT'), null);
  });
  test('S10.2 trois bons, un même transport sous deux bons : chaque transport dans la zone de SON bon, chaque bon sur sa rangée, 0 faux cadre', async () => {
    const octets = pdf({ rangees: FACTURE_A });
    const p = await lirePdf(octets, { positions: true });
    const d = REGLE.lire(p.rangs).documents[0];
    const forme = mettreEnForme(d.lu, { typeAvoir: d.avoir, parCode: true });
    const extraction = { ...forme.scan.extraction, lecture: 'code', regle_fournisseur: 'sylvestre', ...relevesParPosition(d, forme.lignes) };
    const lignes = forme.lignes.map((l, i) => ({ ...l, position: i + 1 }));
    const cadres = repererFacture({ pages: p.pages_positionnees, lignes, bons: d.bons, extraction, numero: forme.scan.numero });
    // La rangée (dans l'ordre de la page) de chaque texte : un cadre est juste si son haut est celui de la rangée attendue.
    const rangees = p.pages_positionnees[0].map((r) => ({ texte: r.map((m) => m.t).join(' | '), y: Math.min(...r.map((m) => m.cadre.y)) }));
    const yDe = (debut, apres = -1) => rangees.findIndex((r, i) => i > apres && r.texte.startsWith(debut));
    const attendu = (indice) => rangees[indice].y;
    const surLaRangee = (c, indice) => Math.abs(c.y - attendu(indice)) < 0.002;
    const lignesCadres = cadres.filter((c) => c.nature === 'ligne');
    const bon2 = yDe('Livraison : BLC0000002'); const bon3 = yDe('Livraison : BLC0000003');
    const transport1 = yDe('100000002', bon2); const transport2 = yDe('100000002', bon3);
    assert.ok(transport1 < bon3 && transport2 > bon3);
    assert.ok(surLaRangee(lignesCadres.find((c) => c.position === 2), transport1), 'le premier transport dans la zone de son bon');
    assert.ok(surLaRangee(lignesCadres.find((c) => c.position === 5), transport2), 'le second transport dans la zone de son bon');
    assert.deepEqual(lignesCadres.map((c) => c.position).sort((a, b) => a - b), [1, 2, 3, 4, 5, 6, 7], 'chaque ligne a son cadre');
    // S11 : la ligne « Frais Fact. » garde le cadre du repérage commun, sur la rangée du récapitulatif de TVA (comme avant cette règle ; un cadre serré demande un changement du code commun).
    assert.ok(surLaRangee(lignesCadres.find((c) => c.position === 7), yDe('20,00 |')));
    for (const c of lignesCadres.filter((x) => x.position <= 6)) assert.ok(surLaRangee(c, yDe(lignes[c.position - 1].reference_fournisseur, c.position === 5 ? bon3 : -1)), `ligne ${c.position} sur sa rangée`);
    const bl = cadres.filter((c) => c.nature === 'bl');
    assert.deepEqual(bl.map((c) => c.position), [1, 2, 5]);
    assert.ok(surLaRangee(bl[0], yDe('Livraison : BLC0000001')) && surLaRangee(bl[1], bon2) && surLaRangee(bl[2], bon3));
    const ch = cadres.filter((c) => c.nature === 'chantier');
    assert.deepEqual(ch.map((c) => c.position), [2, 5], 'la Réf partage le cadre de son bon ; un bon sans Réf n\'a pas de cadre de Réf');
    assert.ok(!cadres.some((c) => rangees.some((r) => /^Chantier :/.test(r.texte) && Math.abs(c.y - r.y) < 0.002)), 'jamais la rangée « Chantier : … »');
  });
});

describe('S13. Réglages, consigne, cas d\'erreur', () => {
  test('S13.1 le fichier déclare ses règles (visibles dans Réglages) et sa consigne pour l\'IA', () => {
    const d = decrireReglesFournisseurs().find((r) => r.id === 'sylvestre');
    assert.equal(d.lecture_par_code, true);
    assert.deepEqual(d.reconnu_par.length, 1);
    for (const code of ['reconnaissance', 'avoir', 'colonnes', 'bons', 'bon_vide', 'cadres_bons', 'montant_pied', 'consigne_ia']) assert.ok(d.regles.some((r) => r.code === code), code);
    assert.ok(d.regles.every((r) => r.depuis === '2026-12-22' && /^PR \d+$/.test(r.ref)));
    assert.match(REGLE.consigne, /AVANT l'unité/);
    assert.match(REGLE.consigne, /« Avoir » est un avoir/);
    assert.match(REGLE.consigne, /Livraison/);
  });
  test('S13.2 mise en page inconnue, SIRET d\'un autre ou deux numéros différents : aucun document (la lecture de tout le monde prend le relais)', () => {
    assert.deepEqual(REGLE.lire([['FACTURE 77', 'TOTAL 10,00']]).documents, []);
    assert.deepEqual(REGLE.lire([FACTURE_A[0].map((r) => r.replace(`Siret | ${SIRET}`, 'Siret | 12345678900011'))]).documents, []);
    assert.deepEqual(REGLE.lire([FACTURE_A[0], ['FACTURE | n° : | FAC0000002 | XX']]).documents, []);
    assert.deepEqual(REGLE.lire([]).documents, []);
  });
  test('S13.3 plusieurs taux de TVA : signalé, taux des lignes vide', () => {
    const deux = [FACTURE_A[0].flatMap((r) => (r.startsWith('20,00 |') ? [r, '10,00 | 0 | 0,00 | 0,00'] : [r]))];
    const d = REGLE.lire(deux).documents[0];
    assert.deepEqual([d.avertissements, d.lu.lignes[0].taux_tva], [['taux_tva_multiples'], null]);
  });
});

describe('K2. Contact du vendeur lu par le code (B3)', () => {
  const CONTACT = { nom: 'CONTACT ESSAI', fonction: 'Chargé clientèle', telephone: '0000000000', email: 'contact@exemple.test' };
  test('K2.1 « Chargé clientèle », « Tel » et « Mail » du cadre du client : les quatre valeurs, telles qu\'imprimées (les deux mises en page) ; le client reste le client', async () => {
    assert.deepEqual(REGLE.lire(FACTURE_A).documents[0].lu.contact_fournisseur, CONTACT);
    assert.deepEqual(REGLE.lire(documentB('Facture', 'FAC0000002')).documents[0].lu.contact_fournisseur, CONTACT, '« Mail :adresse » collé, valeurs suivies d\'une adresse');
    const lu = await lire(FACTURE_A);
    assert.deepEqual(lu.scan.extraction.contact_fournisseur, CONTACT);
    assert.equal(lu.scan.extraction.destinataire.nom, 'CLIENT ESSAI', 'garde-fou : ces libellés ne sont jamais pris pour le client');
    assert.ok(!JSON.stringify(lu.scan.extraction.destinataire).includes('CONTACT ESSAI'));
  });
  test('K2.2 sans ces rangées : contact_fournisseur null (cherché, rien d\'écrit)', async () => {
    const sans = [FACTURE_A[0].filter((r) => !/^Chargé clientèle|^Tel :/.test(r))];
    assert.equal(REGLE.lire(sans).documents[0].lu.contact_fournisseur, null);
    const lu = await lire(sans);
    assert.ok(Object.hasOwn(lu.scan.extraction, 'contact_fournisseur'));
    assert.equal(lu.scan.extraction.contact_fournisseur, null);
  });
  test('K2.3 la règle est déclarée (visible dans Réglages)', () => {
    const d = decrireReglesFournisseurs().find((r) => r.id === 'sylvestre');
    assert.ok(d.regles.some((r) => r.code === 'contact_vendeur'));
  });
  test('K1.5 relecture par l\'IA d\'un document qui ne tombe pas juste : le contact lu par le code passe avant celui de l\'IA', async () => {
    const faux1 = [FACTURE_A[0].map((r) => r.replace('| 2,50 | 2,50 | 250,00', '| 2,50 | 2,50 | 260,00'))];
    const c = faux({ ...BASE, fournisseur: 'X', numero: 'FAC0000001', date: '2026-01-31', total_ht: 1599.99, total_tva: 320, total_ttc: 1919.99, lignes: [{ designation: 'x', total_ht: 1599.99, taux_tva: 20 }],
      contact_fournisseur: { nom: 'Autre Personne', fonction: null, telephone: '0400000001', email: null } });
    const lu = await lire(faux1, c);
    assert.equal(c.vus.length, 1);
    assert.equal(lu.scan.extraction.lecture, 'ia');
    assert.deepEqual(lu.scan.extraction.contact_fournisseur, CONTACT);
  });

  test('R1 cadre du client introuvable (pas de rangée « Date : ») : contact PAS cherché, clé absente (jamais « pas écrit »)', async () => {
    const sansDate = [FACTURE_A[0].map((r) => (r.startsWith('Date : |') ? r.replace('Date : | 31/01/2026', 'Le | 31/01/2026') : r))];
    assert.ok(!Object.hasOwn(REGLE.lire(sansDate).documents[0]?.lu ?? {}, 'contact_fournisseur'));
  });
  test('R5 le nom n\'est jamais une cellule avec un chiffre ou une forme d\'adresse', () => {
    const adresse = [FACTURE_A[0].map((r) => (r.startsWith('Chargé clientèle') ? 'Chargé clientèle : | 1 RUE DES ESSAIS' : r))];
    const c = REGLE.lire(adresse).documents[0].lu.contact_fournisseur;
    assert.deepEqual([c.nom, c.fonction, c.telephone], [null, null, '0000000000']);
    const za = [FACTURE_A[0].map((r) => (r.startsWith('Chargé clientèle') ? 'Chargé clientèle : | ZA DES ESSAIS' : r))];
    assert.equal(REGLE.lire(za).documents[0].lu.contact_fournisseur.nom, null);
  });
});
