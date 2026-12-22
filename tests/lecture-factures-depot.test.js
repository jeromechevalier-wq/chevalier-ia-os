// AD1 (22/12/2026) : la lecture range le DÉPÔT de la facture à part (`extraction.depot`), sans toucher à `fournisseur.adresse`. Tout est INVENTÉ (fournisseurs, villes, numéros, 100 €).
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { pdf, xmlFacturX } from './_pdf-essai.js';
import { lireFacture, mettreEnForme, depotSur, depotDuFacturX, codesPostauxDe, villeComparable, CONSIGNE_LECTURE } from '../functions/src/base/lecture-factures/moteur.js';
import { lireFacturX } from '../functions/src/base/lecture-factures/facturx.js';
import { REGLES_FOURNISSEURS } from '../functions/src/base/lecture-factures/fournisseurs/index.js';
import { controleDestinataire } from '../js/modules/achatsfactures/controles.js';

const BASE = Object.freeze({ fournisseur: 'Fournisseur A', numero: 'A1', date: '2026-11-15', total_ht: 100, total_tva: 20, total_ttc: 120, lignes: [{ designation: 'Tube (inventé)', total_ht: 100, taux_tva: 20 }] });
const faux = (...reponses) => {
  const vus = [];
  return { vus, completer: async (d) => { const r = reponses[vus.push(d) - 1]; assert.ok(r !== undefined, 'appel IA de trop'); return { texte: JSON.stringify(r), cout_dollars: 0.01, jetons_entree: 1, jetons_sortie: 1, id: `g${vus.length}`, modele: d.modele }; } };
};

// ————— SIMC : facture FICTIVE à sa mise en page (même forme que tests/lecture-factures-fournisseurs.test.js).
const SIREN = REGLES_FOURNISSEURS[0].sirens[0];
const haut = (villeAgence = '04999 | VILLE-A') => [
  'EDFP01ED.SIMCFE.pdf;;LOGIQUE;;', 'No Siret (FR) : 123 456 782 00010', 'MATERIAUX | SIMC AGENCE EXEMPLE', '1 RUE | DU DEPOT', villeAgence, 'Tel : 0100000000 | / Fax : | CLIENT EXEMPLE', '2 RUE EXEMPLE', 'SAS MATERIAUX | SIMC SAS', '75000 VILLETEST', `RCS VILLE | ${SIREN.slice(0, 3)} ${SIREN.slice(3, 6)} ${SIREN.slice(6)} 00011`,
  '11111 | 900000001 | 30 AVRIL | 2026 | 31/05/26 | 1', 'Ref.art. | Designation | Quantite | UF | Prix net Montant HT Tva',
];
const corps = ['08/04 BL No | 1111-001 (0001) V/commande essai | Chantier : VILLE-B', '1001 SAC INVENTE 25KG | 10 U | 10,00 | 100,00 | 1', 'ESCOMPTE PAIEMENT COMPTANT:NEANT', 'TOTAL HT = 100,00 TOTAL HT EC = 0,00', '11111 | (1) TVA | 20.00%x | 100,00= | 20,00 TVA=20,00', '900000001 | 120,00 EUR'];
const lirePdf = (rangees, client = faux()) => lireFacture({ fichier: { nom: 'f.pdf', octets: pdf({ rangees }) }, client });

describe('AD1 lecture du dépôt', () => {
  test('AD-1 simc range le dépôt', async () => {
    const lu = await lirePdf([[...haut(), ...corps]]);
    assert.deepEqual([lu.ok, lu.appels.length, lu.scan.extraction.lecture], [true, 0, 'code']);
    assert.deepEqual(lu.scan.extraction.depot, { adresse: '1 RUE DU DEPOT 04999 VILLE-A', code_postal: '04999', ville: 'VILLE-A', source: 'code' });
    assert.notEqual(lu.scan.extraction.depot.ville, 'VILLE-B', 'jamais la ville du chantier du bon');
    // Sans rangée « code postal ville » dans le bloc de l'agence : null (cherché, rien de sûr), jamais une supposition.
    const sans = await lirePdf([[...haut('VILLE SANS CODE'), ...corps]]);
    assert.equal(sans.scan.extraction.depot, null);
    const deux = await lirePdf([[...haut('04999 | VILLE-A 04998'), ...corps]]);
    assert.equal(deux.scan.extraction.depot, null, 'une « ville » qui porte un autre code postal : rien de sûr');
    // Relu par l'IA (somme fausse) : le dépôt du code reste, en source « code », jamais celui de l'IA.
    const relu = { ...BASE, numero: '900000001', total_ht: 100, lignes: [{ designation: 'a', total_ht: 100 }], depot: { code_postal: '04997', ville: 'Ville-E' } };
    const faussee = await lirePdf([[...haut(), ...corps.map((r) => r.replace('TOTAL HT = 100,00', 'TOTAL HT = 101,00'))]], faux(relu, relu));
    assert.deepEqual([faussee.scan.extraction.lecture, faussee.scan.extraction.depot?.ville, faussee.scan.extraction.depot?.source], ['ia', 'VILLE-A', 'code']);
  });

  test('AD-2 facturx dépôt : lieu d\'expédition, sinon adresse du vendeur (sauf siège), sinon null', async () => {
    const lireXml = (opts, texte = 'Facture inventee '.repeat(5)) => lireFacture({ fichier: { nom: 'f.pdf', octets: pdf({ texte, joints: [{ nom: 'factur-x.xml', contenu: xmlFacturX('en16931', opts) }] }) }, client: faux() });
    const avec = await lireXml({ vendeur: ['1 rue Modèle', '13999', 'Ville-D'], expedition: ['5 avenue Exemple', '04999', 'Ville-A'] });
    assert.deepEqual(avec.scan.extraction.depot, { adresse: '5 avenue Exemple 04999 Ville-A', code_postal: '04999', ville: 'Ville-A', source: 'xml' });
    const vendeur = await lireXml({ vendeur: ['1 rue Modèle', '04998', 'Ville-C'] });
    assert.deepEqual(vendeur.scan.extraction.depot, { adresse: '1 rue Modèle 04998 Ville-C', code_postal: '04998', ville: 'Ville-C', source: 'xml' });
    const rien = await lireXml({});
    assert.equal(rien.scan.extraction.depot, null, 'aucune adresse dans le XML : null, jamais inventé');
    assert.equal(Object.hasOwn(rien.scan.extraction, 'depot'), true, 'cherché : la clé est rangée');
    // L'adresse du vendeur est celle de la ligne légale du siège imprimée sur le PDF : jamais un dépôt.
    const siege = await lireXml({ vendeur: ['1 rue Modèle', '13999', 'Ville-D'] }, 'Siege social : 1 rue Modele 13999 Ville-D - R.C.S. Ville-D - capital 100 euros');
    assert.deepEqual([siege.scan.extraction.depot, siege.scan.extraction.avertissements.includes('depot_est_le_siege')], [null, true]);
    // Le XML lit l'adresse découpée et le lieu d'expédition ; `fournisseur_adresse` (une ligne) ne change pas.
    const e = lireFacturX(xmlFacturX('en16931', { vendeur: ['1 rue Modèle', '04998', 'Ville-C'] })).entete;
    assert.deepEqual([e.fournisseur_adresse, e.fournisseur_lieu, e.expedition_lieu], ['1 rue Modèle 04998 Ville-C', { adresse: '1 rue Modèle 04998 Ville-C', code_postal: '04998', ville: 'Ville-C' }, null]);
  });

  test('AD-2b facturx dont les lignes sont lues par l\'IA : le cadre « Agence » lu par l\'IA passe avant l\'adresse du vendeur', async () => {
    const c = faux({ lignes: [{ designation: 'a', total_ht: 100 }], depot: { adresse: '12 rue Exemple 04999 Ville-A', code_postal: '04999', ville: 'Ville-A' } });
    const lu = await lireFacture({ fichier: { nom: 'f.pdf', octets: pdf({ texte: 'Facture inventee '.repeat(5), joints: [{ nom: 'factur-x.xml', contenu: xmlFacturX('minimum', { vendeur: ['1 rue Modèle', '04998', 'Ville-C'] }) }] }) }, client: c });
    assert.deepEqual(lu.scan.extraction.depot, { adresse: '12 rue Exemple 04999 Ville-A', code_postal: '04999', ville: 'Ville-A', source: 'ia' });
  });

  test('AD-3 dépôt mis en forme', () => {
    const dest = { nom: 'Client Exemple', adresse: '2 rue Exemple 04999 Ville-A' };
    // Le client se reconnaît comme au contrôle « Destinataire » : rue en mots entiers ET code postal, jamais la ville seule.
    const client = mettreEnForme({ ...BASE, destinataire: dest, depot: { adresse: '2 rue Exemple 04999 VILLE A', code_postal: '04999', ville: 'VILLE A' } }, {});
    assert.equal(client.scan.extraction.depot, null, 'même rue et même code postal : c\'est le client');
    assert.deepEqual(depotSur({ adresse: '2 RUE EXEMPLE 04999 Ville-A', code_postal: '04999', ville: 'Ville-A' }, { destinataire: dest }), { depot: null, avertissement: 'depot_est_le_client' });
    assert.equal(depotSur({ adresse: '131 ZA Modèle 04999 Ville-A', code_postal: '04999', ville: 'Ville-A' }, { destinataire: dest }).depot.ville, 'Ville-A', 'même ville, autre rue : dépôt gardé');
    assert.equal(depotSur({ code_postal: '04999', ville: 'Ville-A' }, { destinataire: dest }).depot.ville, 'Ville-A', 'ville seule : jamais le client');
    // La source vient toujours de l'appelant : un dépôt rendu par l'IA avec « source: code » reste « ia ».
    assert.equal(depotSur({ code_postal: '04999', ville: 'Ville-A', source: 'code' }).depot.source, 'ia');
    assert.equal(mettreEnForme({ ...BASE, depot: { code_postal: '04999', ville: 'Ville-A', source: 'code' } }).scan.extraction.depot.source, 'ia');
    for (const cp of ['4999', '049990', 'ABCDE', null, '']) assert.equal(depotSur({ code_postal: cp, ville: 'Ville-A' }).depot, null, `code postal ${cp}`);
    assert.equal(depotSur({ code_postal: '04999', ville: '' }).depot, null, 'ville vide');
    assert.equal(depotSur({ code_postal: '04999', ville: '12' }).depot, null, 'ville sans lettre');
    for (const v of [null, 'texte', [1], 3]) assert.equal(depotSur(v).depot, null);
    assert.deepEqual(depotSur({ code_postal: '04 999', ville: 'Ville-A', adresse: '1 rue Exemple' }).depot, { adresse: '1 rue Exemple', code_postal: '04999', ville: 'Ville-A', source: 'ia' });
    // Une boîte postale prise pour le code postal : pas sûr, null.
    assert.equal(depotSur({ adresse: 'CS 40099 - 04999 VILLE-A Cedex', code_postal: '40099', ville: 'VILLE-A' }).depot, null);
    assert.equal(depotSur({ adresse: 'CS 40099 - 04999 VILLE-A Cedex', code_postal: '04999', ville: 'VILLE-A' }).depot.code_postal, '04999');
    assert.deepEqual(codesPostauxDe('CS 40099 - 04999 VILLE-A Cedex'), ['04999']);
    assert.deepEqual(codesPostauxDe('BP 12345 04999 Ville-A ; TSA 10001'), ['04999']);
    assert.deepEqual(codesPostauxDe('B.P. 12345 - Boîte postale 23456 - 04999 Ville-A'), ['04999']);
    // L'avertissement est rangé avec la facture.
    const f = mettreEnForme({ ...BASE, destinataire: dest, depot: { adresse: '2 rue Exemple 04999 Ville-A', code_postal: '04999', ville: 'Ville-A' } });
    assert.deepEqual(f.avertissementsDepot, ['depot_est_le_client']);
    assert.equal(Object.keys(f).includes('avertissementsDepot'), false, 'jamais une clé visible de la forme');
    // Clé absente = pas cherché : aucune clé `depot` rangée (lectures d'avant AD1).
    assert.equal(Object.hasOwn(mettreEnForme(BASE).scan.extraction, 'depot'), false);
    // Comparaison des villes : apostrophes, tirets, accents, Cedex, France, St.
    assert.equal(villeComparable("Saint-Martin-d'Exemple"), villeComparable('Saint Martin dExemple'));
    assert.equal(villeComparable('Villeneuve-Exemple Cedex 3'), villeComparable('Villeneuve-Exemple'));
    assert.equal(villeComparable('BOURG SUR RIVIERE France'), villeComparable('Bourg-sur-Rivière'));
    assert.equal(villeComparable('St Exemple'), villeComparable('Saint-Exemple'));
  });

  test('AD-3b lecture par l\'IA : la consigne demande le dépôt (ordre « Agence », jamais le siège ni le chantier) et la réponse est rangée', async () => {
    assert.match(CONSIGNE_LECTURE, /"depot"/);
    assert.match(CONSIGNE_LECTURE, /« Agence »/);
    assert.match(CONSIGNE_LECTURE, /JAMAIS le siège social/);
    assert.match(CONSIGNE_LECTURE, /Réf\/Cli/);
    const c = faux({ ...BASE, depot: { adresse: '12 rue Exemple 04999 Ville-A', code_postal: '04999', ville: 'Ville-A' } });
    const lu = await lireFacture({ fichier: { nom: 'f.pdf', octets: pdf({ texte: 'Facture Fournisseur A numero A1 total 120 EUR pour des tubes' }) }, client: c });
    assert.deepEqual(lu.scan.extraction.depot, { adresse: '12 rue Exemple 04999 Ville-A', code_postal: '04999', ville: 'Ville-A', source: 'ia' });
    const nul = await lireFacture({ fichier: { nom: 'f.pdf', octets: pdf({ texte: 'Facture Fournisseur A numero A1 total 120 EUR pour des tubes' }) }, client: faux({ ...BASE, depot: null }) });
    assert.deepEqual([Object.hasOwn(nul.scan.extraction, 'depot'), nul.scan.extraction.depot], [true, null]);
  });

  test('AD-4 adresse du fournisseur inchangée', async () => {
    const x = mettreEnForme({ ...BASE, adresse_fournisseur: '1 rue Modèle 13999 Ville-D', depot: { code_postal: '04999', ville: 'Ville-A' } }).scan.extraction;
    assert.equal(x.fournisseur.adresse, '1 rue Modèle 13999 Ville-D');
    const lu = await lirePdf([[...haut(), ...corps]]);
    assert.equal(lu.scan.extraction.fournisseur.adresse, '1 RUE DU DEPOT 04999 VILLE-A');
    assert.equal(controleDestinataire(lu.scan.extraction, { siren: '123456782' }).etat, 'ok');
    // Lecture inversée ou fournisseur écarté : le dépôt lu peut être celui du client, rien de sûr.
    const ecarte = mettreEnForme({ ...BASE, fournisseur: 'Maison Exemple', depot: { code_postal: '04999', ville: 'Ville-A' } }, { espace: { noms: ['Maison Exemple'], siren: '123456782' } });
    assert.equal(ecarte.scan.extraction.depot, null);
  });

  test('AD-27 agence imprimée, ni chantier ni siège', () => {
    // L'IA rend le cadre « AGENCE » ; le nom de chantier « CHT VILLAS VILLE-B » ne peut pas devenir un dépôt par la mise en forme (ville prise du cadre rendu).
    const agence = mettreEnForme({ ...BASE, depot: { adresse: 'Fournisseur A, 12 rue Exemple, 04999 Ville-A', code_postal: '04999', ville: 'Ville-A' } }).scan.extraction.depot;
    assert.equal(agence.ville, 'Ville-A');
    // Une ligne légale du siège rendue comme dépôt : null, jamais Ville-D.
    const siege = mettreEnForme({ ...BASE, depot: { adresse: 'Siège social : 1 rue Modèle 13999 Ville-D – R.C.S. Ville-D capital 100 €', code_postal: '13999', ville: 'Ville-D' } });
    assert.deepEqual([siege.scan.extraction.depot, siege.avertissementsDepot], [null, ['depot_est_le_siege']]);
    // Factur-X : pied « Agence de Ville-C » lu par l'IA, adresse du vendeur = siège (ligne légale) → Ville-C ; sans agence lue → null (jamais le siège).
    const entete = { fournisseur_lieu: { adresse: '1 rue Modèle 13999 Ville-D', code_postal: '13999', ville: 'Ville-D' }, expedition_lieu: null, client_adresse: null };
    const rangs = [['Siège social : 1 rue Modèle 13999 Ville-D – R.C.S. Ville-D B 123 456 789 – capital 100 €']];
    assert.equal(depotDuFacturX({ entete, rangs, depotIa: { adresse: '5 avenue Exemple 34999 Ville-C', code_postal: '34999', ville: 'Ville-C' } }).depot.ville, 'Ville-C');
    assert.deepEqual(depotDuFacturX({ entete, rangs }), { depot: null, avertissement: 'depot_est_le_siege' });
    // Pied légal sur 2 puis 3 rangées (forme d'un en-tête SIMC) : le siège est reconnu sur la rangée légale ± 2 rangées de la même page.
    assert.equal(depotDuFacturX({ entete, rangs: [['SAS FOURNISSEUR A', '13999 | VILLE-D', 'RCS VILLE-D | 123 456 789 00011']] }).avertissement, 'depot_est_le_siege');
    assert.equal(depotDuFacturX({ entete, rangs: [['Siège social :', '1 rue Modèle', '13999 Ville-D', 'capital 100 €']] }).avertissement, 'depot_est_le_siege');
    assert.equal(depotDuFacturX({ entete, rangs: [['13999 Ville-D', 'a', 'b', 'c', 'RCS VILLE-D']] }).depot?.ville, 'Ville-D', 'hors de la fenêtre : pas le siège');
    assert.equal(depotDuFacturX({ entete, rangs: [['Agence 0001 - Client X 13999 VILLE-D', 'Pièce 1', 'SAS au capital de 100 EUR - RCS VILLE-D']] }).depot?.ville, 'Ville-D', 'une rangée « Agence » n\'est jamais le siège');
  });
});
