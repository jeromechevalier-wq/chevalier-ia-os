// Règle propre à un fournisseur de bois et panneaux : lecture par le code, bons, frais de gestion du pied, cadres jaunes des bons.
// Aucun appel réseau ; tout est INVENTÉ (agence, chantier, codes, numéros, montants, n° de TVA du client), à la FORME du document. Le SIREN du vendeur n'est jamais écrit ici : il est pris
// dans la règle. Ces tests servent seulement à ne rien casser : la qualité de la lecture se juge sur de vraies factures, hors dépôt.
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { pdf } from './_pdf-essai.js';
import { lireFacture, mettreEnForme } from '../functions/src/base/lecture-factures/moteur.js';
import { lirePdf } from '../functions/src/base/lecture-factures/pdf.js';
import { repererFacture } from '../functions/src/base/lecture-factures/reperes.js';
import { regleDuFournisseur, REGLES_FOURNISSEURS, decrireReglesFournisseurs } from '../functions/src/base/lecture-factures/fournisseurs/index.js';

const REGLE = REGLES_FOURNISSEURS.find((r) => r.id === 'dmbp');
const SIREN = REGLE.sirens[0];
// Un n° de TVA français : clé = (12 + 3 × (SIREN modulo 97)) modulo 97.
const tva = (siren) => `FR${String((12 + 3 * (Number(siren) % 97)) % 97).padStart(2, '0')}${siren}`;
// Un SIREN de client INVENTÉ, à la clé juste (Luhn).
const luhn = (base) => {
  for (let d = 0; d <= 9; d += 1) {
    const s = `${base}${d}`;
    if ([...s].reverse().reduce((t, c, i) => t + (i % 2 ? (c * 2 > 9 ? c * 2 - 9 : c * 2) : Number(c)), 0) % 10 === 0) return s;
  }
  return null;
};
const CLIENT = luhn('10000000');
const faux = (...reponses) => {
  const vus = [];
  return { vus, completer: async (d) => { const r = reponses[vus.push(d) - 1]; assert.ok(r !== undefined, 'appel IA de trop'); return { texte: JSON.stringify(r), cout_dollars: 0.01, jetons_entree: 1, jetons_sortie: 1, id: `g${vus.length}`, modele: d.modele }; } };
};

const TITRE = `Facture FA00000001 du 31/01/2030 N° Client XX / 0000000000 | N° Intracom. : ${tva(CLIENT)}`;
const ENTETE = ['Page 1 / 1', '000 EXEMPLE-P XX - CI 0000', 'AGENCE ......... | Agence Essai', TITRE, 'CODE | PRIX | MONTANT', 'NOMBRE | DESIGNATION | QUANTITE | UV | TVA', 'ARTICLE | UNITAIRE | H.T.'];
const BON1 = 'AGENCE ESSAI - ATC 0001 - BON 100001 du 15/01/2030 - Livré - Magasin';
const BON2 = 'AGENCE ESSAI - ATC 0001 - BON 1000000002 du 16/01/2030 - Livré - Magasin';
const REF_DOCUMENT = 'Réf. document : B100001 du 15-01-2030';
// Deux bons (6 puis 10 chiffres) ; une ligne d'article sur deux rangées avec son éco-contribution ; une livraison ; une remise ; un paragraphe d'information à la fin.
const TABLEAU = [
  BON1,
  'Chantier : X0000 CHANTIER',
  '1000001 | 2,0000 | PANNEAU EXEMPLE 19MM | 5,0000 | M2 | 200,00 | 1000,00 | K',
  'SUITE DE LA DESIGNATION',
  'Dont éco-contribution PMCB HT : 0.10 Eur / M2',
  '1000002 | 1,0000 | Livré déchargé grue | 1,0000 | PI | 50,00 | 50,00 | K',
  'Dont surcharge exemple | 10,00 ?',
  BON2,
  'Ref. BC Client : | TEXTE ESSAI',
  'Chantier : X0001 CHANTIER',
  REF_DOCUMENT,
  '1000003 | -1,0000 | Remise | -1,0000 | UN | 10,00 | -10,00 | K',
  'remise sur produit exemple',
  'A conserver pour la garantie légale de conformité',
  'd\'une durée minimale de 2 ans sur les produits',
];
const PIED_TABLEAU = (frais = '5,0') => [
  'Conditions de règlement | T.V.A acquittée sur les débits',
  'Echéance le 15/03/2030',
  `Traite directe | TAUX | K=20.0% | Frais Gestion | ${frais} | K`,
  'Votre IBAN FR00 1111 1111 1111 1111 1111 111 | BASE | 1 045,00 | 0,00 | 0,00',
  'EXEMPLEFR | TAXE | 209,00 | 0,00 | 0,00 | TOTAL HT | 1 045,00',
  'Texte des conditions | Dont éco-contribution | PMCB HT | 0,50',
  'Texte des conditions | TOTAL TVA | 209,00',
  'TOTAL | TTC | EUR | 1 | 254,00',
];
const MENTIONS = (siren = SIREN, tvaVendeur = tva(SIREN)) => [
  'EXEMPLE',
  `SAS au capital de 1 000 EUR - SIREN ${siren} - NAF 0000A -RCS EXEMPLE - N°${siren}`,
  `N° Intracom. ${tvaVendeur} - Tél. : 0000000000 - Fax : 0000000000`,
  'IBAN FR00 0000 0000 0000 0000 0000 000 - BIC EXEMPLE - BANQUE EXEMPLE',
];
const FACTURE = ({ tableau = TABLEAU, pied = PIED_TABLEAU(), mentions = MENTIONS() } = {}) => [[...ENTETE, ...tableau, ...pied, ...mentions]];
const lire = (rangees, client = faux()) => lireFacture({ fichier: { nom: 'f.pdf', octets: pdf({ rangees }) }, client });
const doc = (rangees = FACTURE()) => REGLE.lire(rangees).documents[0];

describe('U1. Reconnaissance : par le SIREN écrit en pied seulement', () => {
  test('U1.1 reconnue par le SIREN écrit en pied ; jamais par un mot ; un texte sans ce SIREN : null', () => {
    assert.equal(regleDuFournisseur({ texte: FACTURE()[0].join('\n') })?.id, 'dmbp');
    assert.equal(regleDuFournisseur({ siren: SIREN })?.id, 'dmbp');
    assert.deepEqual([REGLE.motsNom, REGLE.entetes], [[], []]);
    assert.equal(regleDuFournisseur({ texte: FACTURE({ mentions: MENTIONS('000000000', 'FR00000000000') })[0].join('\n') }), null);
    assert.equal(regleDuFournisseur({ nom: REGLE.nom }), null);
  });
  test('U1.2 SIREN cité ailleurs que sur la rangée des mentions du vendeur : pas de lecture par le code', () => {
    const ailleurs = FACTURE({ mentions: [`Texte libre ${SIREN}`] });
    assert.deepEqual(REGLE.lire(ailleurs).documents, []);
  });
});

describe('U2. Fournisseur : un nom fixe, son SIREN, son n° de TVA lu en pied', () => {
  test('U2.1 nom fixe et SIREN ; le n° de TVA du titre est celui du client, celui du vendeur vient du pied', async () => {
    const d = doc();
    assert.deepEqual([d.lu.fournisseur, d.lu.siren, d.lu.fournisseur_tva, d.lu.destinataire.tva], [REGLE.nom, SIREN, tva(SIREN), tva(CLIENT)]);
    const lu = await lire(FACTURE());
    assert.deepEqual([lu.ok, lu.appels.length, lu.regle_fournisseur, lu.scan.extraction.lecture], [true, 0, 'dmbp', 'code']);
    assert.equal(lu.scan.extraction.fournisseur.siren, SIREN);
    assert.equal(lu.scan.extraction.destinataire.siren, CLIENT, 'le client, par le n° de TVA du titre');
  });
  test('U2.2 un n° de TVA du pied dont les 9 derniers chiffres ne sont pas le SIREN de la règle : pas de n° de TVA', () => {
    const d = doc(FACTURE({ mentions: MENTIONS(SIREN, tva(CLIENT)) }));
    assert.equal(d.lu.fournisseur_tva, undefined);
    assert.notEqual(d.lu.fournisseur_tva, tva(CLIENT));
  });
});

describe('U3. Numéro, dates, totaux', () => {
  test('U3.1 numéro, date, échéance, HT, TVA, TTC ; le TTC coupé en deux cellules est recollé', async () => {
    const lu = await lire(FACTURE());
    assert.deepEqual([lu.scan.numero, lu.scan.date_facture, lu.scan.montant_ht, lu.scan.montant_tva, lu.scan.montant_ttc], ['FA00000001', '2030-01-31', 1045, 209, 1254]);
    assert.equal(lu.scan.extraction.echeance, '2030-03-15');
    assert.equal(doc().lu.iban, 'FR00 0000 0000 0000 0000 0000 000', 'l\'IBAN du vendeur, jamais « Votre IBAN »');
  });
});

describe('U4 à U6. Lignes, remise, éco-contribution, frais de gestion', () => {
  test('U4.1 référence, désignation (suite recollée), quantité (colonne avant l\'unité), unité, prix, montant, taux', () => {
    const [l1] = doc().lu.lignes;
    assert.deepEqual(l1, { reference: '1000001', designation: 'PANNEAU EXEMPLE 19MM SUITE DE LA DESIGNATION', quantite: 5, unite: 'M2', prix_unitaire_ht: 200, total_ht: 1000, taux_tva: 20 });
  });
  test('U4.2 la remise est rendue telle qu\'imprimée ; le moteur commun la range sans quantité ni prix', async () => {
    const r = doc().lu.lignes[2];
    assert.deepEqual([r.designation, r.total_ht, r.frais], ['Remise remise sur produit exemple', -10, undefined]);
    const lu = await lire(FACTURE());
    assert.deepEqual([lu.lignes[2].quantite, lu.lignes[2].prix_unitaire_ht, lu.lignes[2].montant_ht], [null, null, -10]);
  });
  test('U4.3 un paragraphe d\'information sous la dernière ligne n\'entre pas dans sa désignation', () => {
    assert.ok(!doc().lu.lignes.some((l) => /conserver|durée/.test(l.designation)));
  });
  test('U5.1 « Dont éco-contribution … » n\'est jamais une ligne et n\'entre pas dans une désignation', () => {
    const d = doc();
    assert.equal(d.lu.lignes.length, 4);
    assert.ok(!d.lu.lignes.some((l) => /éco-contribution/i.test(l.designation)));
  });
  test('U5.2 « Dont surcharge … 0,00 ? » (montant dans sa propre cellule) n\'est ni une ligne, ni une raison de s\'abstenir', () => {
    const d = doc();
    assert.ok(TABLEAU.includes('Dont surcharge exemple | 10,00 ?'));
    assert.equal(d.lu.lignes.length, 4);
    assert.ok(!d.lu.lignes.some((l) => /surcharge/i.test(l.designation)));
  });
  test('U5.3 rien n\'est jamais recollé sous une ligne de livraison (une rangée de texte inconnue y reste hors désignation)', () => {
    const tableau = TABLEAU.flatMap((r) => (r.startsWith('1000002') ? [r, 'TEXTE INCONNU SANS CHIFFRE'] : [r]));
    assert.equal(doc(FACTURE({ tableau })).lu.lignes[1].designation, 'Livré déchargé grue');
  });
  test('U6.1 les frais de gestion du pied : UNE ligne de frais, en dernier, sans quantité ni prix, comptée une seule fois', async () => {
    const d = doc();
    assert.deepEqual(d.lu.lignes.at(-1), { designation: 'Frais Gestion', total_ht: 5, frais: true, taux_tva: 20 });
    const lu = await lire(FACTURE());
    assert.deepEqual([lu.lignes.at(-1).quantite, lu.lignes.at(-1).prix_unitaire_ht, lu.lignes.at(-1).montant_ht], [null, null, 5]);
    // Deux pages qui répètent le même pied : une seule ligne de frais.
    const deuxPages = [[...ENTETE, ...TABLEAU, 'A | reporter | ... | 1040,00', ...MENTIONS()], [...ENTETE, 'Report... | 1040,00', ...PIED_TABLEAU(), ...MENTIONS()]];
    const d2 = REGLE.lire(deuxPages).documents[0];
    assert.equal(d2.lu.lignes.filter((l) => /Frais Gestion/.test(l.designation)).length, 1);
    // Deux montants de frais différents : on ne choisit pas.
    assert.deepEqual(REGLE.lire([[...FACTURE()[0], 'Traite directe | TAUX | K=20.0% | Frais Gestion | 6,0 | K']]).documents, []);
  });
  test('U6.2 la livraison est hors articles, avec sa quantité et son prix imprimés gardés par position', () => {
    const d = doc();
    assert.deepEqual(d.lu.lignes.map((l) => l.frais === true), [false, true, false, true]);
    assert.deepEqual(d.imprimes, { frais_imprimes: { 2: { quantite: 1, prix_unitaire_ht: 50 } } });
  });
  test('U6.3 seulement les formes vues : « LIVRE … » sans accent reste un article', () => {
    const tableau = TABLEAU.map((r) => (r.startsWith('1000002') ? '1000002 | 1,0000 | LIVRE DE CHANTIER EXEMPLE | 1,0000 | PI | 50,00 | 50,00 | K' : r));
    assert.equal(doc(FACTURE({ tableau })).lu.lignes[1].frais, undefined);
  });
});

describe('U7 et U8. Bons et leurs cadres', () => {
  test('U7.1 chaque rangée « … - BON <n°> du <date> … » ouvre un bon (6 ou 10 chiffres) ; « Chantier : … » est son texte ; les lignes du dessous lui appartiennent', () => {
    assert.deepEqual(doc().bons, [
      { type: 'BL', numero: '100001', date: '2030-01-15', commande: null, chantier: 'X0000 CHANTIER', libelle_chantier: 'Chantier', premiere_ligne: 1, derniere_ligne: 2 },
      { type: 'BL', numero: '1000000002', date: '2030-01-16', commande: 'TEXTE ESSAI', chantier: 'X0001 CHANTIER', libelle_chantier: 'Chantier', premiere_ligne: 3, derniere_ligne: 3 },
    ]);
  });
  test('U8.1 rangeeDeBon : le bon pour sa rangée, null pour toute autre rangée', () => {
    assert.deepEqual(REGLE.rangeeDeBon(BON1, 'Chantier : X0000 CHANTIER'), { type: 'BL', numero: '100001', jour: '15', mois: '01', commande: null, chantier: 'X0000 CHANTIER', chantierSurRangeeSuivante: true });
    assert.deepEqual(REGLE.rangeeDeBon(BON2, 'Ref. BC Client : | TEXTE ESSAI'), { type: 'BL', numero: '1000000002', jour: '16', mois: '01', commande: 'TEXTE ESSAI', chantier: null, chantierSurRangeeSuivante: true });
    for (const autre of [TABLEAU[2], TITRE, REF_DOCUMENT, PIED_TABLEAU()[2], MENTIONS()[1], 'AGENCE ESSAI - ATC 0001 - BON 12345 du 15/01/2030 - Livré - Magasin']) assert.equal(REGLE.rangeeDeBon(autre), null, autre);
  });
  test('U8.2 cadres : un cadre par bon sur SA rangée, aucun sur « Réf. document »', async () => {
    const rangees = FACTURE();
    const p = await lirePdf(pdf({ rangees }), { positions: true });
    const d = doc(rangees);
    const forme = mettreEnForme(d.lu, { parCode: true });
    const lignes = forme.lignes.map((l, i) => ({ position: i + 1, ...l }));
    const extraction = { numero: d.numero, lignes_lues: lignes.map((l) => l.montant_ht), bons: d.bons, lecture: 'code', regle_fournisseur: 'dmbp', fournisseur: { siren: SIREN } };
    const cadres = repererFacture({ pages: p.pages_positionnees, lignes, bons: d.bons, extraction, numero: d.numero });
    const bl = cadres.filter((c) => c.nature === 'bl');
    assert.deepEqual(bl.map((c) => c.position), [1, 3]);
    // La hauteur (y) de la rangée qui porte ce texte, sur la page.
    const yDe = (texte) => p.pages_positionnees[0].find((r) => r.map((m) => m.t).join(' | ') === texte)?.[0].cadre.y;
    const pres = (a, b) => Math.abs(a - b) < 0.004;
    assert.ok([BON1, BON2, REF_DOCUMENT].every((t) => yDe(t) !== undefined));
    assert.ok(pres(bl[0].y, yDe(BON1)) && pres(bl[1].y, yDe(BON2)), 'chaque bon sur SA rangée');
    assert.ok(!cadres.filter((c) => c.nature !== 'facture').some((c) => pres(c.y, yDe(REF_DOCUMENT))), 'aucun cadre sur « Réf. document »');
    assert.equal(cadres.filter((c) => c.nature === 'ligne').length, 4, 'chaque ligne garde son cadre');
    // Aucun cadre de chantier sur « Ref. BC Client » : le 2e bon (commande sur la rangée d'après) n'a pas de cadre de chantier.
    const chantiers = cadres.filter((c) => c.nature === 'chantier');
    assert.ok(yDe('Ref. BC Client : | TEXTE ESSAI') !== undefined);
    assert.ok(!chantiers.some((c) => pres(c.y, yDe('Ref. BC Client : | TEXTE ESSAI'))), 'aucun cadre de chantier sur « Ref. BC Client »');
    assert.ok(!chantiers.some((c) => c.position === 3));
    assert.deepEqual(chantiers.map((c) => c.position), [1]);
    assert.ok(pres(chantiers[0].y, yDe('Chantier : X0000 CHANTIER')));
  });
});

describe('U9. Dans le doute, rien', () => {
  test('U9.1 une colonne manquante, un total HT faux, une somme des lignes ≠ HT, un total illisible : { documents: [] }', () => {
    const sansUnite = TABLEAU.map((r) => (r.startsWith('1000001') ? '1000001 | 2,0000 | PANNEAU EXEMPLE 19MM | 5,0000 | 200,00 | 1000,00 | K' : r));
    assert.deepEqual(REGLE.lire(FACTURE({ tableau: sansUnite })).documents, []);
    assert.deepEqual(REGLE.lire(FACTURE({ pied: PIED_TABLEAU('6,0') })).documents, [], 'somme des lignes ≠ HT');
    assert.deepEqual(REGLE.lire(FACTURE({ pied: PIED_TABLEAU().map((r) => r.replace('TOTAL | TTC | EUR | 1 | 254,00', 'TOTAL | TTC | EUR | 1 | 254,01')) })).documents, [], 'HT + TVA ≠ TTC');
    assert.deepEqual(REGLE.lire(FACTURE({ pied: PIED_TABLEAU().filter((r) => !/TOTAL TVA/.test(r)) })).documents, []);
    assert.deepEqual(REGLE.lire([FACTURE()[0].filter((r) => r !== TITRE)]).documents, [], 'pas de titre');
  });
  test('U9.3 une rangée qui ressemble à un bon sans en avoir la forme (8 chiffres, mot manquant) : { documents: [] }, jamais collée à une désignation', () => {
    for (const autre of ['AGENCE ESSAI - ATC 0001 - BON 10000002 du 16/01/2030 - Livré - Magasin', 'AGENCE ESSAI - BON 1000000002 du 16/01/2030 - Livré - Magasin']) {
      assert.deepEqual(REGLE.lire(FACTURE({ tableau: TABLEAU.map((r) => (r === BON2 ? autre : r)) })).documents, [], autre);
    }
  });
  test('U9.4 un code de TVA absent du pied (sur une ligne ou sur le montant de gestion) : pas de taux supposé, { documents: [] }', () => {
    const tableau = TABLEAU.map((r) => (r.startsWith('1000001') ? r.replace(/\| K$/, '| B') : r));
    assert.deepEqual(REGLE.lire(FACTURE({ tableau })).documents, []);
    const pied = PIED_TABLEAU().map((r) => r.replace('Frais Gestion | 5,0 | K', 'Frais Gestion | 5,0 | B'));
    assert.deepEqual(REGLE.lire(FACTURE({ pied })).documents, []);
  });
  test('U9.2 la lecture par code qui s\'abstient laisse la lecture de tout le monde prendre le relais (avec la consigne du fournisseur)', async () => {
    const sansUnite = TABLEAU.map((r) => (r.startsWith('1000001') ? '1000001 | 2,0000 | PANNEAU EXEMPLE 19MM | 5,0000 | 200,00 | 1000,00 | K' : r));
    const client = faux({ fournisseur: 'Exemple', numero: 'FA00000001', date: '2030-01-31', total_ht: 1045, total_tva: 209, total_ttc: 1254, lignes: [{ designation: 'Exemple', total_ht: 1045 }] });
    const lu = await lire(FACTURE({ tableau: sansUnite }), client);
    assert.ok(lu.avertissements.includes('lecture_par_code_impossible'));
    assert.match(client.vus[0].messages.map((m) => (typeof m.content === 'string' ? m.content : JSON.stringify(m.content))).join('\n'), /Consigne propre à ce fournisseur/);
  });
});

describe('U10. Réglages', () => {
  test('U10.1 règle branchée et décrite ; lecture par le code ; consigne pour l\'IA', () => {
    const x = decrireReglesFournisseurs().find((r) => r.id === 'dmbp');
    assert.equal(x.lecture_par_code, true);
    assert.ok(['reconnaissance', 'lecture_par_code', 'nom_fixe', 'colonnes', 'designation_suite', 'remise', 'livraison', 'gestion_pied', 'bons', 'cadres_bons', 'total_coupe', 'consigne_ia'].every((c) => x.regles.some((r) => r.code === c)));
    assert.match(REGLE.consigne, /ouvre un bon/);
  });
});
