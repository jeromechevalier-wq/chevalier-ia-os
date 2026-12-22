// Règle propre à un fournisseur de matériaux (lot F2) : lecture par le code, bons et leur texte libre, retours et leur remarque, éco-contributions, consigne et transport, cadres jaunes.
// Aucun appel réseau ; tout est INVENTÉ (client, articles, numéros, montants), à la FORME du document. Le SIREN et l'identifiant du vendeur ne sont jamais écrits ici : ils sont pris
// dans la règle. Ces tests servent seulement à ne rien casser : la qualité de la lecture se juge sur de vraies factures, hors dépôt.
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { pdf } from './_pdf-essai.js';
import { lireFacture, mettreEnForme } from '../functions/src/base/lecture-factures/moteur.js';
import { lirePdf } from '../functions/src/base/lecture-factures/pdf.js';
import { repererFacture } from '../functions/src/base/lecture-factures/reperes.js';
import { regleDuFournisseur, REGLES_FOURNISSEURS, decrireReglesFournisseurs } from '../functions/src/base/lecture-factures/fournisseurs/index.js';
import { FOURNISSEURS_AVEC_BONS } from '../js/modules/achatsfactures/lignes-facture.js';

const REGLE = REGLES_FOURNISSEURS.find((r) => r.id === 'glc');
const SIREN = REGLE.sirens[0];
// L'identifiant imprimé en pied, pris dans la règle (son en-tête propre).
const IDU = /IDU : ([0-9A-Z_]+)/.exec(REGLE.entetes[0].source)[1];
// Un SIREN de client INVENTÉ, à la clé juste (Luhn) : l'espace le connaît, comme en production.
const luhn = (base) => {
  for (let d = 0; d <= 9; d += 1) {
    const s = `${base}${d}`;
    if ([...s].reverse().reduce((t, c, i) => t + (i % 2 ? (c * 2 > 9 ? c * 2 - 9 : c * 2) : Number(c)), 0) % 10 === 0) return s;
  }
  return null;
};
const ESPACE = { siren: luhn('10000000'), siret: null, noms: [] };
const faux = (...reponses) => {
  const vus = [];
  return { vus, completer: async (d) => { const r = reponses[vus.push(d) - 1]; assert.ok(r !== undefined, 'appel IA de trop'); return { texte: JSON.stringify(r), cout_dollars: 0.01, jetons_entree: 1, jetons_sortie: 1, id: `g${vus.length}`, modele: d.modele }; } };
};

const ENTETE = (page = 1, numero = '10000001') => ['FACTURE', 'Date | Numéro | Client', `31/01/2030 | ${numero} | 0CLIENT`, 'CLIENT EXEMPLE', 'RUE EXEMPLE', '00000 | VILLE', `PAYS | Page | ${page}`, 'Prix en EUR (HT)',
  'Article | Quantité (Us) | Quantité (Uv) | Prix base | % | Prix net | Montant'];
const BON1 = 'LIVRAISON N° 20000001 DU 15/01/2030 -REF. TEXTE LIBRE';
const BON2 = 'LIVRAISON N° 20000002 DU 16/01/2030 -REF. TEXTE';
const BON3 = 'LIVRAISON N° 20000003 DU 17/01/2030 -REF. DEVIS';
const COMMANDE = 'COMMANDE N° 30000001 DU 10/01/2030 -REF. DEVIS';
const ARTICLE = 'COLLE EXEMPLE BLANCHE | 6,000 SAC | 6,000 | SAC | 20,00 | 120,00 | 1';
const RETOUR = 'COLLE EXEMPLE BLANCHE | -5,000 SAC | -5,000 | SAC | 20,00 | -100,00 | 1';
const SUITE = 'SUITE DE LA DESIGNATION SAC 25KG';
const REMARQUE = 'AVOIR SUR LIVRAISON N° 20000001 DU 15/01/2030';
const ECO = 'ECO CONTRIBUTION 0.10€ (0,100000 € / SAC) | 0,60 | 1';
const ECO_RETOUR = 'ECO CONTRIBUTION 0.10€ (0,100000 € / SAC) | -0,50 | 1';
const TRANSPORT = 'TRANSPORT AVEC CAMION EXEMPLE | 1,000 | 1,000 | 50,00 | 50,00 | 1';
const CONSIGNE = 'CONSIGNE PALETTE EXEMPLE | 1,000 U | 1,000 | U | 100,00 | 100,00 | 1';
const SANS_UNITE = 'OUTIL EXEMPLE | 2,000 | 2,000 | 5,00 | 10,00 | 1';
// Trois bons : un article sur deux rangées avec son éco-contribution ; un retour avec sa remarque (le texte du bon continue sur la rangée d'après) ; une commande, un transport, une consigne,
// un article sans unité, et la JUMELLE du premier article (même texte, même montant).
const TABLEAU = [
  BON1, ARTICLE, SUITE, ECO,
  BON2, 'SUITE DU TEXTE', RETOUR, SUITE, REMARQUE, ECO_RETOUR,
  BON3, COMMANDE, TRANSPORT, CONSIGNE, SANS_UNITE, ARTICLE, SUITE,
];
// 120 + 0,60 − 100 − 0,50 + 50 + 100 + 10 + 120 = 300,10 ; TVA 20 % = 60,02 ; TTC = 360,12.
const PIED = ({ ht = '300,10', tva = '60,02', ttc = '360,12', net = ttc, base = ht, eco = '0,10', taxes = 'TAXES | TVA 1 20,00%', idu = `IDU : ${IDU}` } = {}) => [
  'ECO-CONTRIBUTION (H.T.)', `ECO CONTRIBUTION 0.10€ | ${eco}`, taxes, `Base | ${base}`, `Montant | ${tva}`, `TOTAL H.T. | ${ht}`, 'Conditions de règlement :', `T.V.A. | ${tva}`, 'MODE EXEMPLE',
  `TOTAL TTC | ${ttc}`, 'A 30 JOURS FIN DE MOIS LE 5 (le 05/03/2030)', `NET A PAYER | ${net}`, idu, 'IBAN FR00 0000 0000 0000 0000 0000 000 BIC EXEMPLEXXX COMPTE: EXEMPLE', '0'.repeat(64),
].filter(Boolean);
const FACTURE = ({ tableau = TABLEAU, pied = PIED(), entete = ENTETE() } = {}) => [[...entete, ...tableau, ...pied]];
const DEUX_PAGES = ({ haut = TABLEAU.slice(0, 2), bas = TABLEAU.slice(2), pied = PIED() } = {}) => [[...ENTETE(1), ...haut], [...ENTETE(2), ...bas, ...pied]];
// Le PDF d'essai écrit en WinAnsi : le signe « € » y est l'octet 0x80.
const enPdf = (rangees) => pdf({ rangees: rangees.map((p) => p.map((r) => r.replaceAll('€', '\u0080'))) });
const lire = (rangees, client = faux()) => lireFacture({ fichier: { nom: 'f.pdf', octets: enPdf(rangees) }, client, espace: ESPACE });
const doc = (rangees = FACTURE()) => REGLE.lire(rangees).documents[0];
const sans = (tableau) => REGLE.lire(FACTURE({ tableau })).documents;
const remplacer = (de, par) => TABLEAU.flatMap((r) => (r === de ? [par].flat() : [r]));

describe('U1. Reconnaissance : par son SIREN ou son identifiant imprimé en pied, jamais par un mot', () => {
  test('U1.1 reconnue par la rangée « IDU : … » ou par son SIREN ; jamais par son nom ; un autre identifiant, ou le sien dans une phrase : null', () => {
    assert.equal(regleDuFournisseur({ texte: FACTURE()[0].join('\n') })?.id, 'glc');
    assert.equal(regleDuFournisseur({ siren: SIREN })?.id, 'glc');
    assert.deepEqual(REGLE.motsNom, []);
    assert.equal(regleDuFournisseur({ nom: REGLE.nom }), null);
    assert.equal(regleDuFournisseur({ texte: FACTURE({ pied: PIED({ idu: 'IDU : FR000000_00XXXX' }) })[0].join('\n') }), null);
    assert.equal(regleDuFournisseur({ texte: `Texte\nNotre fournisseur a pour IDU : ${IDU}\nTexte` }), null);
    assert.equal(regleDuFournisseur({ texte: `Texte\nIDU : ${IDU}9\nTexte` }), null);
  });
  test('U1.2 sans la rangée « IDU : … » dans le pied (absente, ou citée ailleurs) : pas de lecture par le code, donc jamais de SIREN écrit', () => {
    assert.deepEqual(REGLE.lire(FACTURE({ pied: PIED({ idu: null }) })).documents, []);
    assert.deepEqual(REGLE.lire(FACTURE({ pied: PIED({ idu: `Texte libre IDU : ${IDU}` }) })).documents, []);
    assert.deepEqual(REGLE.lire(FACTURE({ tableau: [...TABLEAU, `IDU : ${IDU}`], pied: PIED({ idu: null }) })).documents, [], 'dans le tableau, ce n\'est pas le pied');
  });
});

describe('U2. En-tête : numéro sans le code du client, dates, totaux, échéance, client', () => {
  test('U2.1 numéro (jamais le code client voisin), date, échéance, HT, TVA, TTC, IBAN ; nom fixe et SIREN ; lu par le code, sans IA', async () => {
    const d = doc();
    assert.deepEqual([d.lu.fournisseur, d.lu.siren, d.lu.siret, d.numero, d.lu.date, d.lu.echeance], [REGLE.nom, SIREN, null, '10000001', '2030-01-31', '2030-03-05']);
    assert.deepEqual([d.lu.total_ht, d.lu.total_tva, d.lu.total_ttc, d.lu.iban], [300.1, 60.02, 360.12, 'FR00 0000 0000 0000 0000 0000 000']);
    assert.deepEqual(d.lu.destinataire, { nom: 'CLIENT EXEMPLE', adresse: 'RUE EXEMPLE, 00000 VILLE, PAYS', siret: null, siren: null });
    const lu = await lire(FACTURE());
    assert.deepEqual([lu.ok, lu.appels.length, lu.regle_fournisseur, lu.scan.extraction.lecture, lu.scan.numero], [true, 0, 'glc', 'code', '10000001']);
    assert.deepEqual([lu.scan.montant_ht, lu.scan.montant_tva, lu.scan.montant_ttc, lu.scan.type_document], [300.1, 60.02, 360.12, 'facture']);
    assert.equal(lu.scan.extraction.fournisseur.siren, SIREN);
    assert.deepEqual(lu.scan.extraction.avertissements, []);
  });
  test('U2.2 échéance : la date entre parenthèses des conditions de règlement ; absente, ou écrite deux fois : rien (la facture reste lue)', () => {
    const sansDate = PIED().map((r) => (r.startsWith('A 30 JOURS') ? 'COMPTANT' : r));
    assert.equal(doc(FACTURE({ pied: sansDate })).lu.echeance, null);
    assert.equal(doc(FACTURE({ pied: [...PIED(), 'AUTRE TEXTE (le 06/03/2030)'] })).lu.echeance, null);
  });
  test('U2.3 le numéro ou la date diffèrent d\'une page à l\'autre, une page sans le titre, un numéro de page qui ne suit pas : { documents: [] }', () => {
    assert.equal(doc(DEUX_PAGES()).numero, '10000001');
    const [p1, p2] = DEUX_PAGES();
    assert.deepEqual(REGLE.lire([p1, [...ENTETE(2, '10000009'), ...p2.slice(9)]]).documents, []);
    assert.deepEqual(REGLE.lire([p1, p2.slice(1)]).documents, []);
    assert.deepEqual(REGLE.lire([p1, [...ENTETE(3), ...p2.slice(9)]]).documents, []);
    assert.deepEqual(REGLE.lire([...FACTURE(), [...ENTETE(2), ARTICLE]]).documents, [], 'des lignes après le pied');
  });
});

describe('U3. Lignes : la rangée aux chiffres et ses rangées de suite', () => {
  test('U3.1 désignation (suite recollée), quantité de la colonne « Quantité (Uv) » avec son unité, prix, montant, taux ; pas de référence', () => {
    const [l1] = doc().lu.lignes;
    assert.deepEqual(l1, { designation: 'COLLE EXEMPLE BLANCHE SUITE DE LA DESIGNATION SAC 25KG', quantite: 6, unite: 'SAC', prix_unitaire_ht: 20, total_ht: 120, taux_tva: 20 });
    // Deux unités différentes pour la même quantité : l'unité gardée est celle de la colonne « Quantité (Uv) ».
    const piedSeul = PIED({ ht: '100,00', tva: '20,00', ttc: '120,00' }).filter((r) => !/^ECO/.test(r));
    const d = doc(FACTURE({ tableau: ['PANNEAU EXEMPLE | 4,000 LOT | 4,000 | U | 25,00 | 100,00 | 1'], pied: piedSeul }));
    assert.deepEqual([d.lu.lignes[0].quantite, d.lu.lignes[0].unite], [4, 'U']);
    // Deux quantités DIFFÉRENTES dans les deux colonnes (jamais vu) : on ne choisit pas.
    assert.deepEqual(REGLE.lire(FACTURE({ tableau: ['PANNEAU EXEMPLE | 1,000 LOT | 4,000 | U | 25,00 | 100,00 | 1'], pied: piedSeul })).documents, []);
    assert.deepEqual(REGLE.lire(FACTURE({ tableau: ['PANNEAU EXEMPLE | 1,000 | 4,000 | 25,00 | 100,00 | 1'], pied: piedSeul })).documents, []);
  });
  test('U3.2 une ligne sans unité imprimée (six cellules) : lue, unité vide', () => {
    const l = doc().lu.lignes.find((x) => x.designation === 'OUTIL EXEMPLE');
    assert.deepEqual(l, { designation: 'OUTIL EXEMPLE', quantite: 2, unite: null, prix_unitaire_ht: 5, total_ht: 10, taux_tva: 20 });
  });
  test('U3.3 deux rangées de suite au plus ; une troisième, une suite avec une date, coupée en cellules, ou qui ressemble à un bon : { documents: [] }', () => {
    assert.equal(doc(FACTURE({ tableau: remplacer(SANS_UNITE, [SANS_UNITE, 'SUITE UN', 'SUITE DEUX']) })).lu.lignes[6].designation, 'OUTIL EXEMPLE SUITE UN SUITE DEUX');
    assert.deepEqual(sans(remplacer(SANS_UNITE, [SANS_UNITE, 'SUITE UN', 'SUITE DEUX', 'SUITE TROIS'])), []);
    assert.deepEqual(sans(remplacer(SANS_UNITE, [SANS_UNITE, 'VALABLE AU 15/01/2030'])), []);
    assert.deepEqual(sans(remplacer(SANS_UNITE, [SANS_UNITE, 'SUITE | COUPEE'])), []);
    assert.deepEqual(sans(remplacer(SANS_UNITE, [SANS_UNITE, 'BON 0000'])), []);
    assert.deepEqual(sans(remplacer(SANS_UNITE, [SANS_UNITE, 'X'.repeat(61)])), []);
  });
  test('U3.4 une rangée de texte ailleurs que sous un article (sous une éco-contribution, sous une remarque, en tête du tableau) : { documents: [] }', () => {
    assert.deepEqual(sans(remplacer(ECO, [ECO, 'TEXTE INCONNU'])), []);
    assert.deepEqual(sans(remplacer(REMARQUE, [REMARQUE, 'TEXTE INCONNU'])), []);
    assert.deepEqual(sans(['TEXTE INCONNU', ...TABLEAU]), []);
  });
});

describe('U5. Saut de page', () => {
  test('U5.1 une désignation coupée par un saut de page est recollée ; le titre répété n\'y entre pas ; mêmes lignes et mêmes bons qu\'en une page', () => {
    const d = doc(DEUX_PAGES());
    assert.deepEqual(d.lu.lignes, doc().lu.lignes);
    assert.deepEqual(d.bons, doc().bons);
    assert.ok(!d.lu.lignes.some((l) => /FACTURE|Page|Prix en EUR|Article/.test(l.designation)));
  });
  test('U5.2 une éco-contribution en tête de la page suivante reste une ligne à part, sous son article', () => {
    const d = doc(DEUX_PAGES({ haut: TABLEAU.slice(0, 3), bas: TABLEAU.slice(3) }));
    assert.deepEqual(d.lu.lignes, doc().lu.lignes);
  });
});

describe('U6. Retour et sa remarque', () => {
  test('U6.1 un retour garde la désignation de l\'article, en négatif ; « AVOIR SUR LIVRAISON N° … » est gardé à côté, mot pour mot, à la position de la ligne', async () => {
    const d = doc();
    assert.deepEqual(d.lu.lignes[2], { designation: 'COLLE EXEMPLE BLANCHE SUITE DE LA DESIGNATION SAC 25KG', quantite: -5, unite: 'SAC', prix_unitaire_ht: 20, total_ht: -100, taux_tva: 20 });
    assert.deepEqual(d.imprimes.mentions_imprimees, { 3: REMARQUE });
    assert.ok(!d.lu.lignes.some((l) => /AVOIR/.test(l.designation)) && !d.bons.some((b) => b.numero === '20000001' && b.premiere_ligne > 1));
    const lu = await lire(FACTURE());
    assert.deepEqual([lu.lignes[2].quantite, lu.lignes[2].prix_unitaire_ht, lu.lignes[2].montant_ht, lu.scan.type_document], [-5, 20, -100, 'facture']);
    assert.deepEqual(lu.scan.extraction.mentions_imprimees, { 3: REMARQUE });
  });
  test('U6.2 la remarque ailleurs que sous un retour (sous un article positif, sous un bon, deux fois) : { documents: [] }', () => {
    assert.deepEqual(sans(remplacer(SANS_UNITE, [SANS_UNITE, REMARQUE])), []);
    assert.deepEqual(sans(remplacer(BON3, [BON3, REMARQUE])), []);
    assert.deepEqual(sans(remplacer(REMARQUE, [REMARQUE, REMARQUE])), []);
    assert.deepEqual(sans(remplacer(REMARQUE, 'AVOIR SUR LIVRAISON 20000001')), [], 'une autre forme');
  });
});

describe('U7. Éco-contributions', () => {
  test('U7.1 une ligne par rangée du tableau, pas un article, son montant unitaire imprimé gardé par position ; le récapitulatif du pied n\'ajoute rien', async () => {
    const d = doc();
    assert.equal(d.lu.lignes.length, 8);
    assert.deepEqual(d.lu.lignes[1], { designation: 'ECO CONTRIBUTION 0.10€ (0,100000 € / SAC)', total_ht: 0.6, taux_tva: 20, frais: true });
    assert.deepEqual(d.lu.lignes[3], { designation: 'ECO CONTRIBUTION 0.10€ (0,100000 € / SAC)', total_ht: -0.5, taux_tva: 20, frais: true });
    assert.deepEqual(d.imprimes.eco_unitaires, { 2: 0.1, 4: 0.1 });
    const lu = await lire(FACTURE());
    assert.deepEqual([lu.lignes[1].quantite, lu.lignes[1].prix_unitaire_ht, lu.lignes[1].montant_ht], [null, null, 0.6]);
  });
  test('U7.2 le récapitulatif du pied est une preuve : une somme différente, un libellé absent ou en trop, une éco-contribution d\'une autre forme : { documents: [] }', () => {
    assert.deepEqual(REGLE.lire(FACTURE({ pied: PIED({ eco: '0,11' }) })).documents, []);
    assert.deepEqual(REGLE.lire(FACTURE({ pied: PIED().filter((r) => !/^ECO/.test(r)) })).documents, []);
    assert.deepEqual(REGLE.lire(FACTURE({ pied: ['ECO-CONTRIBUTION (H.T.)', 'ECO CONTRIBUTION 0.10€ | 0,10', 'ECO CONTRIBUTION 0.20€ | 0,00', ...PIED().slice(2)] })).documents, []);
    assert.deepEqual(sans(remplacer(ECO, 'ECO CONTRIBUTION 0.10€ | 0,60 | 1')), []);
    assert.deepEqual(sans(remplacer(ECO, 'ECO TAXE EXEMPLE | 1,000 | 1,000 | 0,60 | 0,60 | 1')), []);
  });
});

describe('U8. Consigne et transport : pas des articles', () => {
  test('U8.1 consigne de palette et transport : hors articles, leur quantité et leur prix imprimés gardés par position ; toute autre ligne reste une ligne normale', async () => {
    const d = doc();
    assert.deepEqual(d.lu.lignes.map((l) => l.frais === true), [false, true, false, true, true, true, false, false]);
    assert.deepEqual(d.imprimes.frais_imprimes, { 5: { quantite: 1, prix_unitaire_ht: 50 }, 6: { quantite: 1, prix_unitaire_ht: 100 } });
    const lu = await lire(FACTURE());
    assert.deepEqual([lu.lignes[5].designation, lu.lignes[5].quantite, lu.lignes[5].prix_unitaire_ht, lu.lignes[5].montant_ht], ['CONSIGNE PALETTE EXEMPLE', null, null, 100]);
    assert.deepEqual(lu.scan.extraction.frais_imprimes, d.imprimes.frais_imprimes);
  });
  test('U8.2 une consigne rendue (négative) et un forfait de camion : hors articles aussi ; seulement les formes vues (« CONSIGNES … », « TRANSPORTEUR … » restent des articles)', () => {
    const tableau = ['CONSIGNE PALETTE EXEMPLE | -5,000 U | -5,000 | U | 20,00 | -100,00 | 1', 'FORFAIT CAMION EXEMPLE ZONE 0 | 1,000 U | 1,000 | U | 100,00 | 100,00 | 1',
      'CONSIGNES DE POSE EXEMPLE | 1,000 U | 1,000 | U | 10,00 | 10,00 | 1', 'TRANSPORTEUR A ROULEAUX EXEMPLE | 1,000 U | 1,000 | U | 10,00 | 10,00 | 1', 'FORFAIT EXEMPLE | 1,000 U | 1,000 | U | 10,00 | 10,00 | 1'];
    const d = doc(FACTURE({ tableau, pied: PIED({ ht: '30,00', tva: '6,00', ttc: '36,00' }).filter((r) => !/^ECO/.test(r)) }));
    assert.deepEqual(d.lu.lignes.map((l) => l.frais === true), [true, true, false, false, false]);
    assert.deepEqual(d.imprimes.frais_imprimes, { 1: { quantite: -5, prix_unitaire_ht: 20 }, 2: { quantite: 1, prix_unitaire_ht: 100 } });
  });
});

describe('U10. Bons', () => {
  test('U10.1 chaque « LIVRAISON N° … DU … -REF. … » ouvre un bon ; le texte après « -REF. » est gardé mot pour mot (« Réf »), sa suite sur la rangée d\'après aussi ; la commande est lue dessous', () => {
    assert.deepEqual(doc().bons, [
      { type: 'BL', numero: '20000001', date: '2030-01-15', commande: null, chantier: 'TEXTE LIBRE', libelle_chantier: 'Réf', premiere_ligne: 1, derniere_ligne: 2 },
      { type: 'BL', numero: '20000002', date: '2030-01-16', commande: null, chantier: 'TEXTE SUITE DU TEXTE', libelle_chantier: 'Réf', premiere_ligne: 3, derniere_ligne: 4 },
      { type: 'BL', numero: '20000003', date: '2030-01-17', commande: '30000001', chantier: 'DEVIS', libelle_chantier: 'Réf', premiere_ligne: 5, derniere_ligne: 8 },
    ]);
  });
  test('U10.2 un texte vide ou « . » : pas de texte ; un bon sans ligne reste dans la liste', () => {
    const d = doc(FACTURE({ tableau: ['LIVRAISON N° 20000009 DU 14/01/2030 -REF. .', 'LIVRAISON N° 20000008 DU 14/01/2030 -REF.', ...TABLEAU] }));
    assert.deepEqual(d.bons.slice(0, 2).map((b) => [b.numero, b.chantier, b.premiere_ligne, b.derniere_ligne]), [['20000009', null, 1, 0], ['20000008', null, 1, 0]]);
  });
  test('U10.3 une rangée qui ressemble à un bon ou à une commande sans en avoir la forme, une commande ailleurs que sous son bon, deux suites de texte : { documents: [] }', () => {
    assert.deepEqual(sans(remplacer(BON1, 'LIVRAISON N° 2000001 DU 15/01/2030 -REF. TEXTE LIBRE')), [], 'sept chiffres');
    assert.deepEqual(sans(remplacer(BON1, 'LIVRAISON 20000001 DU 15/01/2030')), []);
    assert.deepEqual(sans(remplacer(COMMANDE, 'COMMANDE 30000001')), []);
    assert.deepEqual(sans(remplacer(SANS_UNITE, [SANS_UNITE, COMMANDE])), []);
    assert.deepEqual(sans(remplacer(COMMANDE, [COMMANDE, COMMANDE])), []);
    assert.deepEqual(sans(remplacer('SUITE DU TEXTE', ['SUITE DU TEXTE', 'ENCORE DU TEXTE'])), []);
  });
});

describe('U11. Avoir : aucun n\'a été vu, pas de supposition', () => {
  test('U11.1 un titre « AVOIR », ou un total négatif : { documents: [] } (la lecture de tout le monde décide)', () => {
    assert.deepEqual(REGLE.lire(FACTURE({ entete: ENTETE().map((r) => (r === 'FACTURE' ? 'AVOIR' : r)) })).documents, []);
    assert.deepEqual(REGLE.lire(FACTURE({ tableau: [RETOUR], pied: PIED({ ht: '-100,00', tva: '-20,00', ttc: '-120,00' }).filter((r) => !/^ECO/.test(r)) })).documents, []);
  });
});

describe('U12. Juste au centime, sinon rien', () => {
  test('U12.1 somme des lignes ≠ HT, HT + TVA ≠ TTC, net à payer ≠ TTC, base ≠ HT, TVA ≠ base × taux, un total absent : { documents: [] }', () => {
    assert.deepEqual(sans(remplacer(SANS_UNITE, 'OUTIL EXEMPLE | 3,000 | 3,000 | 5,00 | 15,00 | 1')), [], 'somme des lignes ≠ HT');
    assert.deepEqual(REGLE.lire(FACTURE({ pied: PIED({ ttc: '360,13' }) })).documents, []);
    assert.deepEqual(REGLE.lire(FACTURE({ pied: PIED({ net: '200,00' }) })).documents, []);
    assert.deepEqual(REGLE.lire(FACTURE({ pied: PIED({ base: '200,00' }) })).documents, []);
    assert.deepEqual(REGLE.lire(FACTURE({ pied: PIED({ tva: '40,00', ttc: '340,10' }) })).documents, []);
    assert.deepEqual(REGLE.lire(FACTURE({ pied: PIED().filter((r) => !/^T\.V\.A\./.test(r)) })).documents, []);
    assert.deepEqual(REGLE.lire(FACTURE({ pied: [...PIED(), 'TOTAL TTC | 360,12'] })).documents, [], 'un total écrit deux fois');
  });
  test('U12.2 code de TVA absent du pied, deux taux, colonne en plus (remise imprimée) ou en moins, unité illisible, quantité × prix ≠ montant, ligne à 0,00 avec un prix : { documents: [] }', () => {
    assert.deepEqual(sans(remplacer(SANS_UNITE, 'OUTIL EXEMPLE | 2,000 | 2,000 | 5,00 | 10,00 | 2')), [], 'code de TVA inconnu');
    assert.deepEqual(REGLE.lire(FACTURE({ pied: PIED({ taxes: 'TAXES | TVA 1 20,00% | TVA 2 10,00%' }) })).documents, []);
    assert.deepEqual(REGLE.lire(FACTURE({ pied: [...PIED(), 'TAXES | TVA 2 10,00%'] })).documents, []);
    assert.deepEqual(sans(remplacer(ARTICLE, 'COLLE EXEMPLE BLANCHE | 6,000 SAC | 6,000 | SAC | 25,00 | 20,00 | 20,00 | 120,00 | 1')), [], 'remise imprimée');
    assert.deepEqual(sans(remplacer(SANS_UNITE, 'OUTIL EXEMPLE | 2,000 | 5,00 | 10,00 | 1')), []);
    assert.deepEqual(sans(remplacer(CONSIGNE, 'CONSIGNE PALETTE EXEMPLE | 1,000 U | 1,000 | 12 | 100,00 | 100,00 | 1')), [], 'unité illisible');
    assert.deepEqual(sans(remplacer(SANS_UNITE, 'OUTIL EXEMPLE | 2,000 | 2,000 | 6,00 | 10,00 | 1')), [], 'quantité × prix ≠ montant');
    assert.deepEqual(sans(remplacer(SANS_UNITE, 'OUTIL EXEMPLE | 2,000 | 2,000 | 0,00 | 0,00 | 1')), [], 'ligne à 0,00');
    assert.deepEqual(sans(remplacer(SANS_UNITE, 'OUTIL EXEMPLE | 0,000 | 0,000 | 5,00 | 0,00 | 1')), [], 'ligne à 0,00 avec un prix');
  });
  test('U12.3 la lecture par code qui s\'abstient laisse la lecture de tout le monde prendre le relais (avec la consigne du fournisseur)', async () => {
    const client = faux({ fournisseur: 'Exemple', numero: '10000001', date: '2030-01-31', total_ht: 300.1, total_tva: 60.02, total_ttc: 360.12, lignes: [{ designation: 'Exemple', total_ht: 300.1 }] });
    const lu = await lire(FACTURE({ tableau: remplacer(SANS_UNITE, [SANS_UNITE, 'SUITE | COUPEE']) }), client);
    assert.ok(lu.avertissements.includes('lecture_par_code_impossible'));
    assert.match(client.vus[0].messages.map((m) => (typeof m.content === 'string' ? m.content : JSON.stringify(m.content))).join('\n'), /Consigne propre à ce fournisseur/);
  });
});

describe('U13. rangeeDeBon (cadres des bons)', () => {
  test('U13.1 le bon pour sa rangée (commande ou suite du texte lues sur la rangée d\'après) ; null pour toute autre rangée', () => {
    assert.deepEqual(REGLE.rangeeDeBon(BON1, ARTICLE), { type: 'BL', numero: '20000001', jour: '15', mois: '01', commande: null, chantier: 'TEXTE LIBRE' });
    assert.deepEqual(REGLE.rangeeDeBon(BON2, 'SUITE DU TEXTE'), { type: 'BL', numero: '20000002', jour: '16', mois: '01', commande: null, chantier: 'TEXTE SUITE DU TEXTE' });
    assert.deepEqual(REGLE.rangeeDeBon(BON3, COMMANDE), { type: 'BL', numero: '20000003', jour: '17', mois: '01', commande: '30000001', chantier: 'DEVIS' });
    // En bas de page, la rangée d'après est le titre de la page suivante : jamais la suite du texte.
    assert.equal(REGLE.rangeeDeBon(BON1, 'FACTURE').chantier, 'TEXTE LIBRE');
    assert.equal(REGLE.rangeeDeBon(BON1, 'ECO-CONTRIBUTION (H.T.)').chantier, 'TEXTE LIBRE');
    for (const autre of [REMARQUE, COMMANDE, ARTICLE, ECO, SUITE, ...ENTETE(), ...PIED(), 'LIVRAISON N° 2000001 DU 15/01/2030 -REF. X']) assert.equal(REGLE.rangeeDeBon(autre), null, autre);
  });
});

describe('U14. Cadres jaunes des lignes, des bons et du numéro', () => {
  const reperes = async (rangees, lignesLues = null) => {
    const p = await lirePdf(enPdf(rangees), { positions: true });
    const d = doc(rangees);
    const forme = mettreEnForme(d.lu, { parCode: true });
    const lignes = lignesLues ?? forme.lignes.map((l, i) => ({ position: i + 1, ...l }));
    const extraction = { numero: d.numero, lignes_lues: lignes.map((l) => l.montant_ht), bons: d.bons, lecture: 'code', regle_fournisseur: 'glc', fournisseur: { siren: SIREN } };
    const cadres = repererFacture({ pages: p.pages_positionnees, lignes, bons: d.bons, extraction, numero: d.numero });
    // La hauteur (y) de chaque rangée qui porte ce texte, page par page.
    const yDe = (texte, page = 1) => p.pages_positionnees[page - 1].filter((r) => r.map((m) => m.t).join(' | ') === texte).map((r) => r[0].cadre.y);
    return { cadres, yDe, lignes, pages: p.pages_positionnees, extraction, d };
  };
  const pres = (a, b) => Math.abs(a - b) < 0.004;

  test('U14.1 un cadre par ligne hors éco-contribution, qui entoure la rangée du montant ET ses rangées de suite ; deux jumelles reçoivent chacune SA rangée, dans l\'ordre', async () => {
    const { cadres, yDe } = await reperes(FACTURE());
    const l = cadres.filter((c) => c.nature === 'ligne');
    assert.deepEqual(l.map((c) => c.position), [1, 3, 5, 6, 7, 8], 'jamais de cadre sur une éco-contribution (positions 2 et 4)');
    const [y1, y8] = yDe(ARTICLE);
    assert.ok(pres(l[0].y, y1) && pres(l[5].y, y8) && y8 > y1, 'les jumelles : chacune sa rangée');
    const hauteurSimple = l[3].hauteur;   // la consigne : une seule rangée
    assert.ok(l[0].hauteur > hauteurSimple * 1.5 && l[1].hauteur > hauteurSimple * 1.5 && l[5].hauteur > hauteurSimple * 1.5, 'le cadre prend la suite de la désignation');
    // Le cadre du retour s'arrête avant sa remarque.
    assert.ok(l[1].y + l[1].hauteur < yDe(REMARQUE)[0] + 0.001);
  });
  test('U14.2 un cadre par bon sur SA rangée, avec son texte ; aucun sur « AVOIR SUR LIVRAISON … » ni sur « COMMANDE … » ; le numéro de la facture a son cadre', async () => {
    const { cadres, yDe } = await reperes(FACTURE());
    const bl = cadres.filter((c) => c.nature === 'bl');
    assert.deepEqual(bl.map((c) => c.position), [1, 3, 5]);
    assert.ok(pres(bl[0].y, yDe(BON1)[0]) && pres(bl[1].y, yDe(BON2)[0]) && pres(bl[2].y, yDe(BON3)[0]));
    assert.deepEqual(cadres.filter((c) => c.nature === 'chantier').map((c) => c.position), [1, 3, 5]);
    assert.ok(!cadres.filter((c) => c.nature === 'bl' || c.nature === 'chantier').some((c) => pres(c.y, yDe(REMARQUE)[0]) || pres(c.y, yDe(COMMANDE)[0])));
    const [n] = cadres.filter((c) => c.nature === 'facture');
    assert.ok(n && n.page === 1 && pres(n.y, yDe(ENTETE()[2])[0]));
  });
  test('U14.3 une ligne coupée par un saut de page : le cadre du morceau qui porte le montant, sur sa page', async () => {
    const { cadres, yDe } = await reperes(DEUX_PAGES());
    const [c1] = cadres.filter((c) => c.nature === 'ligne' && c.position === 1);
    const hauteurSimple = cadres.find((c) => c.nature === 'ligne' && c.position === 6).hauteur;
    assert.ok(c1.page === 1 && pres(c1.y, yDe(ARTICLE, 1)[0]) && c1.hauteur < hauteurSimple * 1.5, 'la suite, sur la page suivante, n\'est pas dans le cadre');
    assert.deepEqual(cadres.filter((c) => c.nature === 'ligne').map((c) => c.page), [1, 2, 2, 2, 2, 2]);
  });
  test('U14.5 espace SANS SIREN du client : même lecture, fournisseur rangé sans SIREN, cadres de la règle commune seulement (moins de cadres, aucun sur une mauvaise rangée)', async () => {
    const avec = await lire(FACTURE());
    const sansSiren = await lireFacture({ fichier: { nom: 'f.pdf', octets: enPdf(FACTURE()) }, client: faux() });
    assert.deepEqual([sansSiren.ok, sansSiren.appels.length, sansSiren.regle_fournisseur, sansSiren.scan.extraction.lecture], [true, 0, 'glc', 'code']);
    assert.deepEqual(sansSiren.lignes, avec.lignes, 'la lecture est la même');
    assert.deepEqual(sansSiren.scan.extraction.bons, avec.scan.extraction.bons);
    // Le moteur commun ne garde un SIREN écrit seul que s'il connaît celui du client : ici le fournisseur est rangé sans SIREN.
    assert.equal(avec.scan.extraction.fournisseur.siren, SIREN);
    assert.ok(!sansSiren.scan.extraction.fournisseur?.siren);
    const p = await lirePdf(enPdf(FACTURE()), { positions: true });
    const lignes = sansSiren.lignes.map((l, i) => ({ position: i + 1, ...l }));
    const cadres = repererFacture({ pages: p.pages_positionnees, lignes, bons: sansSiren.scan.extraction.bons, extraction: sansSiren.scan.extraction, numero: sansSiren.scan.numero });
    // La règle du fournisseur ne pose plus ses cadres de ligne : pas de cadre agrandi à la suite de la désignation, et au plus un cadre par ligne.
    const rangs = p.pages_positionnees[0].map((r) => ({ y: r[0].cadre.y, texte: r.map((m) => m.t).join(' | ') }));
    const deLignes = cadres.filter((c) => c.nature === 'ligne');
    assert.ok(deLignes.length <= lignes.length && new Set(deLignes.map((c) => c.position)).size === deLignes.length);
    for (const c of deLignes) {
      const rang = rangs.find((r) => pres(r.y, c.y));
      const montant = Math.abs(lignes[c.position - 1].montant_ht).toFixed(2).replace('.', ',');
      assert.ok(rang && rang.texte.includes(montant), `ligne ${c.position} : le cadre est sur une rangée qui porte son montant`);
    }
    // Un cadre de la règle commune sur une éco-contribution est retiré juste avant l'écriture (factures-reperes.js) : ici, seulement « jamais sur une autre rangée que la sienne » (ci-dessus).
    assert.deepEqual(cadres.filter((c) => c.nature === 'bl').map((c) => c.position), [1, 3, 5], 'les bons gardent leur cadre');
    assert.equal(cadres.filter((c) => c.nature === 'facture').length, 1, 'le numéro garde son cadre');
  });
  test('U14.4 un seul contrôle qui échoue (nombre de lignes, montant d\'une ligne, tableau non compris) : cadresDeLignes rend null, la règle commune travaille seule', async () => {
    const { pages, lignes } = await reperes(FACTURE());
    const rangees = pages.flatMap((pg, k) => pg.map((morceaux) => ({ page: k + 1, morceaux, texte: morceaux.map((m) => m.t).join(' | ') })));
    const cadreDeRangee = (r) => ({ page: r.page, x: r.morceaux[0].cadre.x, y: r.morceaux[0].cadre.y, largeur: 0.5, hauteur: r.morceaux[0].cadre.h });
    assert.equal(REGLE.cadresDeLignes({ rangees, lignes, cadreDeRangee }).size, 6);
    assert.equal(REGLE.cadresDeLignes({ rangees, lignes: lignes.slice(0, -1), cadreDeRangee }), null, 'une ligne de moins');
    assert.equal(REGLE.cadresDeLignes({ rangees, lignes: lignes.map((l) => (l.position === 7 ? { ...l, montant_ht: 11 } : l)), cadreDeRangee }), null, 'un montant différent');
    assert.equal(REGLE.cadresDeLignes({ rangees, lignes: lignes.map((l) => (l.position === 7 ? { ...l, montant_ht: null } : l)), cadreDeRangee }), null);
    assert.equal(REGLE.cadresDeLignes({ rangees: rangees.filter((r) => r.texte !== 'FACTURE'), lignes, cadreDeRangee }), null, 'tableau non compris');
    assert.equal(REGLE.cadresDeLignes({ rangees, lignes, cadreDeRangee: () => null }), null);
  });
});

describe('U16. Réglages', () => {
  test('U16.1 règle branchée AVANT la règle des factures électroniques, décrite, lecture par le code, bons lisibles à l\'écran, consigne pour l\'IA', () => {
    const ids = REGLES_FOURNISSEURS.map((r) => r.id);
    assert.ok(ids.indexOf('glc') >= 0 && ids.indexOf('glc') < ids.indexOf('fournisseur-facturx'));
    assert.ok(FOURNISSEURS_AVEC_BONS.regles.includes('glc'));
    const x = decrireReglesFournisseurs().find((r) => r.id === 'glc');
    assert.equal(x.lecture_par_code, true);
    assert.ok(x.reconnu_par.includes('un en-tête propre à ses factures'));
    assert.ok(['reconnaissance', 'lecture_par_code', 'nom_fixe', 'colonnes', 'designation_suite', 'retour', 'eco_contribution', 'consigne_transport', 'bons', 'cadres_lignes', 'cadres_bons', 'echeance', 'avoir', 'consigne_ia'].every((c) => x.regles.some((r) => r.code === c)));
    assert.match(REGLE.consigne, /ouvre un bon/);
  });
});
