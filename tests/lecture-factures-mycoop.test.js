// Règle propre à une coopérative d'achats : reconnue seulement par son IBAN connu dans la base ET une phrase de son pied (décision du propriétaire du 22/12/2026), puis lecture par le code,
// bons, achat groupé, cadeaux, transport et fonds de garantie, éco-contributions, avoir, cadres jaunes. Aucun appel réseau ; tout est INVENTÉ (client, articles, numéros, montants, IBAN), à la
// FORME du document. Aucun vrai IBAN n'est écrit ici, ni en clair ni en empreinte : l'IBAN des essais est fabriqué (clé juste). Ces tests servent seulement à ne rien casser : la qualité de la
// lecture se juge sur de vraies factures, hors dépôt.
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { pdf } from './_pdf-essai.js';
import { lireFacture, mettreEnForme } from '../functions/src/base/lecture-factures/moteur.js';
import { lirePdf } from '../functions/src/base/lecture-factures/pdf.js';
import { repererFacture } from '../functions/src/base/lecture-factures/reperes.js';
import { regleDuFournisseur, REGLES_FOURNISSEURS, decrireReglesFournisseurs, ibanCompact, reconnuParIbanEtPhrase, sirensAVerifierParIban } from '../functions/src/base/lecture-factures/fournisseurs/index.js';
import { readFileSync } from 'node:fs';
import { ibansConnusDesSirens, avecIbansConnus, SQL_IBANS_REGLES } from '../functions/src/base/ibans-regles-lecture.js';
import { FOURNISSEURS_AVEC_BONS } from '../js/modules/achatsfactures/lignes-facture.js';

const REGLE = REGLES_FOURNISSEURS.find((r) => r.id === 'mycoop');
const SIREN = REGLE.sirens[0];
// La phrase, prise dans la règle (jamais recopiée ici).
const PHRASE = REGLE.reconnuParIbanEtPhrase.phrase.source.replace(/^\(\?:\^\|\\n\)/, '').replace(/\(\?=\\n\|\$\)$/, '').replace(/\\(.)/g, '$1');
// Un IBAN INVENTÉ à la clé juste (modulo 97), écrit par groupes de quatre comme sur le papier.
const ibanInvente = (bban) => {
  let r = 0;
  for (const c of [...`${bban}FR00`].map((x) => (/\d/.test(x) ? x : String(x.charCodeAt(0) - 55))).join('')) r = (r * 10 + Number(c)) % 97;
  const compact = `FR${String(98 - r).padStart(2, '0')}${bban}`;
  return { compact, papier: compact.replace(/(.{4})(?=.)/g, '$1 ') };
};
const IBAN = ibanInvente('99999000010000000000123');
const AUTRE_IBAN = ibanInvente('99999000010000000000456');
const IBANS = { [SIREN]: [IBAN.compact] };
// Un SIREN de client INVENTÉ, à la clé juste (Luhn) : l'espace le connaît, comme en production.
const luhn = (base) => {
  for (let d = 0; d <= 9; d += 1) {
    const s = `${base}${d}`;
    if ([...s].reverse().reduce((t, c, i) => t + (i % 2 ? (c * 2 > 9 ? c * 2 - 9 : c * 2) : Number(c)), 0) % 10 === 0) return s;
  }
  return null;
};
const ESPACE = { siren: luhn('10000000'), siret: null, noms: [] };
const avecIbans = (ibans = IBANS, appels = []) => ({ ...ESPACE, ibansFournisseurs: async (s) => { appels.push(s); return ibans; } });
const faux = (...reponses) => {
  const vus = [];
  return { vus, completer: async (d) => { const r = reponses[vus.push(d) - 1]; assert.ok(r !== undefined, 'appel IA de trop'); return { texte: JSON.stringify(r), cout_dollars: 0.01, jetons_entree: 1, jetons_sortie: 1, id: `g${vus.length}`, modele: d.modele }; } };
};

const ENTETE = (page = 1, titre = 'FACTURE', numero = '10000000000001') => [titre, 'Date | Numéro | Client', `31/01/2030 | ${numero} | 0CLIENT`, 'CLIENT EXEMPLE', 'RUE EXEMPLE', '00000 | VILLE',
  `Page | ${page}`, 'Prix en EUR (HT)', 'Article | Conditionnement | Quantité (Uv) | Prix base | % | Prix net | Montant'];
const BON1 = 'LIVRAISON N° 20000000000001 DU 15/01/2030 -REF. TEXTE LIBRE';
const CMD1 = 'COMMANDE N° 30000000000001 DU 10/01/2030 -REF. DEVIS';
const BON2 = 'LIVRAISON N° 20000000000002 DU 16/01/2030 -REF. CHANTIER / ENLEVE';
const CMD2 = 'COMMANDE N° 30000000000002 DU 11/01/2030 -REF.';
const REF = 'ABC0123456789';
const ARTICLE = 'PANNEAU EXEMPLE 10MM | 2,000 PAN | 12,500 | M2 | 8,1300 | 101,63 | 1';
const SUITE = '(Palette de 10 pièces)';
const ECO = 'Eco-contribution EXEMPLE (0,050000 € / M2) | 0,63 | 1';
const ECO_NULLE = 'TAXE EXEMPLE 1,00€ la tonne (0,000000 € / M2) | 1';
const FRANCO = 'TRANSPORT (FRANCO)';
const LOT = 'X12345 - | LOT N° 12345678';
const GROUPE = '012345678 VIS EXEMPLE | 1,000 PIE | 1,000 | PIE | 50,0000 | 50,00 | 1';
const QTE = 'QUANTITE : 500';
const LOT2 = 'X12345 - | LOT N° 12345679';
const CADEAU = '0CAD000001 CADEAU EXEMPLE | 1,000 PIE | 1,000 | PIE | 0,0001 | 1';
const QTE1 = 'QUANTITE : 1';
const TRANSPORT = 'TRANSPORT | 1,000 | 40,0000 | 40,00 | 1';
const FONDS = 'FONDS DE GARANTIE | 1,000 | 1,9200 | 1,92 | 4';
// Deux bons : un article (référence au-dessus, suite dessous) avec son éco-contribution, un transport franco ; puis un achat groupé et son éco-contribution sans montant, un cadeau, un transport ;
// le fonds de garantie en dernier, hors bon.
const TABLEAU = [BON1, CMD1, REF, ARTICLE, SUITE, ECO, FRANCO, BON2, CMD2, LOT, GROUPE, QTE, ECO_NULLE, LOT2, CADEAU, QTE1, TRANSPORT, FONDS];
// 101,63 + 0,63 + 50 + 0 + 40 + 1,92 = 194,18 HT ; base (hors fonds) 192,26 ; TVA 20 % = 38,45 ; TTC = 232,63.
const PIED = ({ ht = '194,18', base = '192,26', tva = '38,45', ttc = '232,63', net = ttc, eco = '0,63', iban = `IBAN : ${IBAN.papier}`, phrase = PHRASE, nulle = 'TAXE EXEMPLE 1,00€ la tonne', taxes = 'TAXES | TVA 1 20,00%' } = {}) => [
  'Pour paiement par virement bancaire', 'DOMICILIATION EXEMPLE', iban, 'BIC : EXEMPLEXXX',
  ...(eco === null ? [] : ['ECO-CONTRIBUTION (H.T.)', `Eco-contribution EXEMPLE | ${eco}`, nulle]),
  taxes, `Base | ${base}`, `Montant | ${tva}`, `TOTAL H.T. | ${ht}`, 'Conditions de règlement :', `T.V.A. | ${tva}`, 'VIREMENT', `TOTAL TTC | ${ttc}`, 'A 30 JOURS (le 02/03/2030)',
  `NET A PAYER | ${net}`, phrase, 'conformément aux conditions contractuelles.', '0'.repeat(64),
].filter(Boolean);
const FACTURE = ({ tableau = TABLEAU, pied = PIED(), entete = ENTETE() } = {}) => [[...entete, ...tableau, ...pied]];
// Avoir : un retour d'achat groupé, montants négatifs.
const RETOUR = '012345678 VIS EXEMPLE | -1,000 PIE | -1,000 | PIE | 50,0000 | -50,00 | 1';
const AVOIR = ({ titre = 'AVOIR', pied = PIED({ ht: '-50,00', base: '-50,00', tva: '-10,00', ttc: '-60,00', eco: null }) } = {}) => FACTURE({ entete: ENTETE(1, titre), tableau: [BON1, CMD1, LOT, RETOUR, 'QUANTITE : 10'], pied });
// Le PDF d'essai écrit en WinAnsi : le signe « € » y est l'octet 0x80.
const enPdf = (rangees) => pdf({ rangees: rangees.map((p) => p.map((r) => r.replaceAll('€', '\u0080'))) });
const lire = (rangees, { client = faux(), espace = avecIbans() } = {}) => lireFacture({ fichier: { nom: 'f.pdf', octets: enPdf(rangees) }, client, espace });
const doc = (rangees = FACTURE()) => REGLE.lire(rangees).documents[0];
const rien = (rangees) => assert.deepEqual(REGLE.lire(rangees).documents, []);
const remplacer = (de, par) => TABLEAU.flatMap((r) => (r === de ? [par].flat() : [r]));
const texte = (rangees = FACTURE()) => rangees.flat().join('\n');

describe('M1. Reconnaissance : son IBAN connu dans la base ET sa phrase, jamais l\'un sans l\'autre', () => {
  test('M1.1 reconnue avec les deux preuves ; sans IBAN connu, avec un autre IBAN, sans la phrase, la phrase ailleurs que seule sur sa rangée : null', () => {
    assert.equal(regleDuFournisseur({ texte: texte(), ibans: IBANS })?.id, 'mycoop');
    assert.equal(regleDuFournisseur({ texte: texte() }), null, 'aucun IBAN connu');
    assert.equal(regleDuFournisseur({ texte: texte(), ibans: { [SIREN]: [AUTRE_IBAN.compact] } }), null, 'un autre IBAN connu');
    assert.equal(regleDuFournisseur({ texte: texte(), ibans: { '000000000': [IBAN.compact] } }), null, 'l\'IBAN connu pour un autre SIREN');
    assert.equal(regleDuFournisseur({ texte: texte(FACTURE({ pied: PIED({ iban: `IBAN : ${AUTRE_IBAN.papier}` }) })), ibans: IBANS }), null, 'un autre IBAN imprimé');
    assert.equal(regleDuFournisseur({ texte: texte(FACTURE({ pied: PIED({ phrase: null }) })), ibans: IBANS }), null, 'sans la phrase');
    assert.equal(regleDuFournisseur({ texte: texte(FACTURE({ pied: PIED({ phrase: `Note : ${PHRASE}` }) })), ibans: IBANS }), null, 'la phrase dans une autre');
    assert.equal(regleDuFournisseur({ texte: texte(FACTURE({ pied: PIED({ iban: null }) })), ibans: IBANS }), null, 'sans IBAN imprimé');
    assert.equal(regleDuFournisseur({ texte: texte(FACTURE({ pied: [...PIED(), `IBAN : ${AUTRE_IBAN.papier}`] })), ibans: IBANS }), null, 'deux IBAN, dont un inconnu');
    assert.equal(regleDuFournisseur({ texte: texte(FACTURE({ pied: [...PIED(), `Notre IBAN ${IBAN.papier}`] })), ibans: IBANS }), null, 'un IBAN d\'une autre forme');
  });
  test('M1.2 jamais par son SIREN, son nom ou un mot : la règle n\'a ni en-tête ni mot ; le SIREN seul ne la reconnaît pas', () => {
    assert.equal(regleDuFournisseur({ siren: SIREN }), null);
    assert.equal(regleDuFournisseur({ siret: `${SIREN}00010` }), null);
    assert.equal(regleDuFournisseur({ nom: REGLE.nom }), null);
    assert.deepEqual(REGLE.motsNom, []);
    assert.equal(REGLE.entetes, undefined);
  });
  test('M1.3 aides : clé de l\'IBAN vérifiée, SIREN à demander seulement si la phrase est là', () => {
    assert.equal(ibanCompact(IBAN.papier), IBAN.compact);
    assert.equal(ibanCompact(IBAN.papier.replace(/3$/, '4')), null, 'clé fausse');
    assert.deepEqual(sirensAVerifierParIban(texte()), [SIREN]);
    assert.deepEqual(sirensAVerifierParIban('Une facture sans la phrase'), []);
    assert.equal(reconnuParIbanEtPhrase(REGLE, texte(), null), false);
  });
  test('M1.4 le moteur ne demande les IBAN que si la phrase est dans le texte ; sans fonction, avec une erreur, ou un autre IBAN : pas de lecture par le code', async () => {
    const appels = [];
    const lu = await lire(FACTURE(), { espace: avecIbans(IBANS, appels) });
    assert.deepEqual([lu.ok, lu.regle_fournisseur, lu.scan.extraction.lecture, lu.appels.length], [true, 'mycoop', 'code', 0]);
    assert.deepEqual(appels, [[SIREN]]);
    const autres = [];
    const sansPhrase = await lire(FACTURE({ pied: PIED({ phrase: null }) }), { client: faux({ fournisseur: 'Exemple', numero: '1', date: '2030-01-31', total_ht: 194.18, total_tva: 38.45, total_ttc: 232.63, lignes: [{ designation: 'X', total_ht: 194.18 }] }), espace: avecIbans(IBANS, autres) });
    assert.deepEqual(autres, [], 'aucune question à la base pour une facture sans la phrase');
    assert.notEqual(sansPhrase.regle_fournisseur, 'mycoop');
    for (const espace of [ESPACE, { ...ESPACE, ibansFournisseurs: async () => { throw new Error('base injoignable'); } }, avecIbans({ [SIREN]: [AUTRE_IBAN.compact] })]) {
      const client = faux({ fournisseur: 'Exemple', numero: '1', date: '2030-01-31', total_ht: 194.18, total_tva: 38.45, total_ttc: 232.63, lignes: [{ designation: 'X', total_ht: 194.18 }] });
      const r = await lire(FACTURE(), { client, espace });
      assert.notEqual(r.regle_fournisseur, 'mycoop');
      assert.equal(client.vus.length, 1, 'la lecture de tout le monde, comme avant');
    }
  });
});

describe('M2. En-tête, totaux, client', () => {
  test('M2.1 numéro (jamais le code client voisin), date, échéance, HT, TVA, TTC, IBAN ; nom fixe et SIREN ; lu par le code, sans IA', async () => {
    const d = doc();
    assert.deepEqual([d.lu.fournisseur, d.lu.siren, d.lu.siret, d.numero, d.lu.date, d.lu.echeance, d.avoir], [REGLE.nom, SIREN, null, '10000000000001', '2030-01-31', '2030-03-02', false]);
    assert.deepEqual([d.lu.total_ht, d.lu.total_tva, d.lu.total_ttc, d.lu.iban], [194.18, 38.45, 232.63, IBAN.papier]);
    assert.deepEqual(d.lu.destinataire, { nom: 'CLIENT EXEMPLE', adresse: 'RUE EXEMPLE, 00000 VILLE', siret: null, siren: null });
    const lu = await lire(FACTURE());
    assert.deepEqual([lu.scan.montant_ht, lu.scan.montant_tva, lu.scan.montant_ttc, lu.scan.type_document, lu.scan.numero], [194.18, 38.45, 232.63, 'facture', '10000000000001']);
    assert.equal(lu.scan.extraction.fournisseur.siren, SIREN);
    assert.deepEqual(lu.scan.extraction.avertissements, []);
  });
  test('M2.2 échéance absente, ou écrite deux fois : rien (la facture reste lue)', () => {
    assert.equal(doc(FACTURE({ pied: PIED().map((r) => (r.startsWith('A 30 JOURS') ? 'COMPTANT' : r)) })).lu.echeance, null);
    assert.equal(doc(FACTURE({ pied: [...PIED(), 'AUTRE TEXTE (le 06/03/2030)'] })).lu.echeance, null);
  });
  test('M2.3 numéro ou date différents d\'une page à l\'autre, page sans titre, numéro de page qui ne suit pas : rien', () => {
    rien([[...ENTETE(1), ...TABLEAU.slice(0, 6)], [...ENTETE(2, 'FACTURE', '10000000000002'), ...TABLEAU.slice(6), ...PIED()]]);
    rien([[...ENTETE(1), ...TABLEAU.slice(0, 6)], [...ENTETE(3), ...TABLEAU.slice(6), ...PIED()]]);
    rien([[...ENTETE(1), ...TABLEAU.slice(0, 6)], [...ENTETE(2).slice(1), ...TABLEAU.slice(6), ...PIED()]]);
    rien([[...ENTETE(1), ...TABLEAU.slice(0, 6)], [...ENTETE(2, 'AVOIR'), ...TABLEAU.slice(6), ...PIED()]]);
  });
});

describe('M3. Lignes', () => {
  test('M3.1 référence seule au-dessus, désignation avec sa suite, quantité « Uv » et son unité, prix, montant, taux', () => {
    const [l1] = doc().lu.lignes;
    assert.deepEqual(l1, { reference: REF, designation: `PANNEAU EXEMPLE 10MM ${SUITE}`, quantite: 12.5, unite: 'M2', prix_unitaire_ht: 8.13, total_ht: 101.63, taux_tva: 20 });
  });
  test('M3.2 achat groupé : la référence est le premier mot, « QUANTITE : n » gardée à côté, mot pour mot, jamais comme quantité ; la rangée « LOT N° » n\'est pas une ligne', () => {
    const d = doc();
    const g = d.lu.lignes[2];
    assert.deepEqual([g.reference, g.designation, g.quantite, g.prix_unitaire_ht, g.total_ht], ['012345678', 'VIS EXEMPLE', 1, 50, 50]);
    assert.deepEqual(d.imprimes.mentions_imprimees, { 3: QTE, 4: QTE1 });
    assert.ok(!d.lu.lignes.some((l) => /LOT N°|QUANTITE/.test(l.designation)));
  });
  test('M3.3 une troisième rangée de suite, une suite sous une éco-contribution, une rangée non comprise, une colonne de plus (remise), quantité × prix ≠ montant : rien', () => {
    rien(FACTURE({ tableau: remplacer(SUITE, [SUITE, 'SUITE DEUX', 'SUITE TROIS']) }));
    rien(FACTURE({ tableau: remplacer(ECO, [ECO, 'TEXTE ISOLE']) }));
    rien(FACTURE({ tableau: remplacer(ARTICLE, 'PANNEAU EXEMPLE 10MM | 2,000 PAN | 12,500 | M2 | 8,1300 | 10,00 | 7,3170 | 91,46 | 1') }));
    rien(FACTURE({ tableau: remplacer(ARTICLE, 'PANNEAU EXEMPLE 10MM | 2,000 PAN | 12,500 | M2 | 8,1300 | 101,73 | 1') }));
    rien(FACTURE({ tableau: remplacer(REF, [REF, 'ABC0123456780']) }));
    rien(FACTURE({ tableau: remplacer(QTE, [QTE, QTE]) }));
    rien(FACTURE({ tableau: TABLEAU.filter((r) => r !== LOT) }), 'référence collée sans rangée LOT : non devinée');
    // La forme à 5 cellules (sans conditionnement ni unité) n'est lue que pour une désignation « pas un article » connue.
    rien(FACTURE({ tableau: remplacer(TRANSPORT, 'OUTIL EXEMPLE | 1,000 | 40,0000 | 40,00 | 1') }));
  });
});

describe('M4. Pas des articles : éco-contributions, cadeau, transport, fonds de garantie, franco', () => {
  test('M4.1 éco-contribution : une ligne à part, son montant unitaire gardé ; sans montant (0 €) : pas une ligne ; franco : pas une ligne', () => {
    const d = doc();
    assert.equal(d.lu.lignes.length, 6);
    assert.deepEqual(d.lu.lignes[1], { designation: 'Eco-contribution EXEMPLE (0,050000 € / M2)', total_ht: 0.63, taux_tva: 20, frais: true });
    assert.deepEqual(d.imprimes.eco_unitaires, { 2: 0.05 });
    assert.ok(!d.lu.lignes.some((l) => /FRANCO|la tonne/.test(l.designation)));
  });
  test('M4.2 cadeau (prix 0,0001, sans montant), transport, fonds de garantie (hors TVA) : pas des articles, quantité et prix imprimés gardés par position', async () => {
    const d = doc();
    assert.deepEqual(d.lu.lignes.slice(3).map((l) => [l.designation, l.total_ht, l.taux_tva, l.frais]), [['CADEAU EXEMPLE', 0, 20, true], ['TRANSPORT', 40, 20, true], ['FONDS DE GARANTIE', 1.92, 0, true]]);
    assert.deepEqual(d.imprimes.frais_imprimes, { 4: { quantite: 1, prix_unitaire_ht: 0.0001 }, 5: { quantite: 1, prix_unitaire_ht: 40 }, 6: { quantite: 1, prix_unitaire_ht: 1.92 } });
    const lu = await lire(FACTURE());
    assert.deepEqual(lu.lignes.slice(3).map((l) => [l.quantite, l.prix_unitaire_ht]), [[null, null], [null, null], [null, null]]);
  });
  test('M4.3 le récapitulatif du pied est une preuve : somme différente, libellé absent, éco sans montant absente du récapitulatif : rien', () => {
    rien(FACTURE({ pied: PIED({ eco: '0,64' }) }));
    rien(FACTURE({ pied: PIED({ nulle: null }) }));
    rien(FACTURE({ pied: PIED({ eco: null }) }));
  });
  test('M4.4 un cadeau hors achat groupé, un fonds de garantie qui n\'est pas la dernière ligne, une ligne d\'un autre code TVA : rien', () => {
    rien(FACTURE({ tableau: remplacer(LOT2, []) }));
    rien(FACTURE({ tableau: [...TABLEAU.slice(0, -1), ...TABLEAU.slice(-1), REF, ARTICLE] }));
    rien(FACTURE({ tableau: remplacer(TRANSPORT, 'TRANSPORT | 1,000 | 40,0000 | 40,00 | 4') }));
  });
});

describe('M5. Bons et saut de page', () => {
  test('M5.1 chaque « LIVRAISON N° … » ouvre un bon, sa commande dessous ; le fonds de garantie n\'est dans aucun bon', () => {
    assert.deepEqual(doc().bons.map((b) => [b.numero, b.date, b.commande, b.chantier, b.premiere_ligne, b.derniere_ligne]), [
      ['20000000000001', '2030-01-15', '30000000000001', 'TEXTE LIBRE', 1, 2], ['20000000000002', '2030-01-16', '30000000000002', 'CHANTIER / ENLEVE', 3, 5]]);
  });
  test('M5.2 une référence en bas de page avec sa ligne sur la page suivante, un bon en bas de page avec sa commande en haut de la suivante : même lecture qu\'en une page', () => {
    const une = doc();
    const refCoupee = doc([[...ENTETE(1), BON1, CMD1, REF], [...ENTETE(2), ...TABLEAU.slice(3), ...PIED()]]);
    const bonCoupe = doc([[...ENTETE(1), BON1], [...ENTETE(2), ...TABLEAU.slice(1), ...PIED()]]);
    assert.deepEqual(refCoupee.lu.lignes, une.lu.lignes);
    assert.deepEqual(bonCoupe.lu.lignes, une.lu.lignes);
    assert.deepEqual(bonCoupe.bons, une.bons);
  });
  test('M5.3 une commande ailleurs que sous son bon, un pied avant la dernière page, une phrase « * » dans le tableau : rien', () => {
    rien(FACTURE({ tableau: remplacer(CMD2, []).flatMap((r) => (r === FONDS ? [CMD2, r] : [r])) }));
    rien([[...ENTETE(1), ...TABLEAU.slice(0, 6), 'Pour paiement par virement bancaire'], [...ENTETE(2), ...TABLEAU.slice(6), ...PIED()]]);
    rien(FACTURE({ tableau: remplacer(FRANCO, '*Transport OFFERT**') }));
  });
  test('M5.4 rangeeDeBon : le bon et sa commande ; en bas de page, commande et texte ailleurs ; null pour toute autre rangée', () => {
    assert.deepEqual(REGLE.rangeeDeBon(BON1, CMD1), { type: 'BL', numero: '20000000000001', jour: '15', mois: '01', commande: '30000000000001', chantier: 'TEXTE LIBRE' });
    assert.equal(REGLE.rangeeDeBon(BON1, 'FACTURE').commandeEtChantierAilleurs, true);
    for (const autre of [CMD1, ARTICLE, ECO, REF, LOT, ...ENTETE(), ...PIED()]) assert.equal(REGLE.rangeeDeBon(autre), null, autre);
  });
});

describe('M6. Avoir', () => {
  test('M6.1 titre « AVOIR » et montants négatifs : un avoir, totaux rangés en positif, la ligne garde son signe ; la mention « QUANTITE » gardée', async () => {
    const d = doc(AVOIR());
    assert.deepEqual([d.avoir, d.lu.total_ht, d.lu.lignes[0].quantite, d.lu.lignes[0].total_ht, d.imprimes.mentions_imprimees[1]], [true, -50, -1, -50, 'QUANTITE : 10']);
    const lu = await lire(AVOIR());
    assert.deepEqual([lu.scan.type_document, lu.scan.montant_ht, lu.scan.montant_ttc], ['avoir', 50, 60]);
  });
  test('M6.2 un titre et des montants de signes contraires : rien', () => {
    rien(AVOIR({ titre: 'FACTURE' }));
    rien(FACTURE({ entete: ENTETE(1, 'AVOIR') }));
  });
});

describe('M7. Juste au centime, sinon rien', () => {
  test('M7.1 somme des lignes ≠ HT, base ≠ lignes soumises à la TVA, HT + TVA ≠ TTC, net ≠ TTC, TVA ≠ base × taux, deux taux : rien', () => {
    rien(FACTURE({ pied: PIED({ ht: '194,19', ttc: '232,64' }) }));
    rien(FACTURE({ pied: PIED({ base: '194,18' }) }));
    rien(FACTURE({ pied: PIED({ ttc: '232,64' }) }));
    rien(FACTURE({ pied: PIED({ net: '232,64' }) }));
    rien(FACTURE({ pied: PIED({ tva: '38,48', ttc: '232,66' }) }));
    rien(FACTURE({ pied: [...PIED(), 'TAXES | TVA 2 10,00%'] }));
  });
  test('M7.2 la phrase ou l\'IBAN absents du pied, ou en double : la règle ne lit pas', () => {
    rien(FACTURE({ pied: PIED({ phrase: null }) }));
    rien(FACTURE({ pied: [...PIED(), PHRASE] }));
    rien(FACTURE({ pied: PIED({ iban: null }) }));
  });
  test('M7.3 la lecture par code qui s\'abstient laisse la lecture de tout le monde prendre le relais (avec la consigne du fournisseur)', async () => {
    const client = faux({ fournisseur: 'Exemple', numero: '1', date: '2030-01-31', total_ht: 194.18, total_tva: 38.45, total_ttc: 232.63, lignes: [{ designation: 'Exemple', total_ht: 194.18 }] });
    const lu = await lire(FACTURE({ tableau: remplacer(SUITE, [SUITE, 'SUITE | COUPEE']) }), { client });
    assert.ok(lu.avertissements.includes('lecture_par_code_impossible'));
    assert.match(client.vus[0].messages.map((m) => (typeof m.content === 'string' ? m.content : JSON.stringify(m.content))).join('\n'), /Consigne propre à ce fournisseur/);
  });
});

describe('M8. Cadres jaunes', () => {
  const reperes = async (rangees, { regle = 'mycoop' } = {}) => {
    const p = await lirePdf(enPdf(rangees), { positions: true });
    const d = doc(rangees);
    const forme = mettreEnForme(d.lu, { parCode: true });
    const lignes = forme.lignes.map((l, i) => ({ position: i + 1, ...l }));
    const extraction = { numero: d.numero, lignes_lues: lignes.map((l) => l.montant_ht), bons: d.bons, lecture: 'code', regle_fournisseur: regle, fournisseur: { siren: SIREN } };
    const cadres = repererFacture({ pages: p.pages_positionnees, lignes, bons: d.bons, extraction, numero: d.numero });
    const yDe = (t, page = 1) => p.pages_positionnees[page - 1].filter((r) => r.map((m) => m.t).join(' | ') === t.replaceAll('€', '\u20ac')).map((r) => r[0].cadre.y);
    return { cadres, yDe, lignes, pages: p.pages_positionnees };
  };
  const pres = (a, b) => Math.abs(a - b) < 0.004;

  test('M8.1 un cadre par ligne hors éco-contribution : la référence au-dessus, la rangée du montant et sa suite ; la rangée LOT et la mention QUANTITE hors du cadre', async () => {
    const { cadres, yDe } = await reperes(FACTURE());
    const l = cadres.filter((c) => c.nature === 'ligne');
    assert.deepEqual(l.map((c) => c.position), [1, 3, 4, 5, 6], 'jamais de cadre sur une éco-contribution (position 2)');
    assert.ok(pres(l[0].y, yDe(REF)[0]), 'le cadre commence à la référence');
    const simple = l[3].hauteur;
    assert.ok(l[0].hauteur > simple * 2.5, 'référence + montant + suite');
    assert.ok(pres(l[1].y, yDe(GROUPE)[0]) && l[1].hauteur < simple * 1.5, 'achat groupé : la seule rangée de la ligne');
  });
  test('M8.2 un cadre par bon sur SA rangée ; aucun sur « COMMANDE … » ; le numéro de la facture a son cadre', async () => {
    const { cadres, yDe } = await reperes(FACTURE());
    const bl = cadres.filter((c) => c.nature === 'bl');
    assert.deepEqual(bl.map((c) => c.position), [1, 3]);
    assert.ok(pres(bl[0].y, yDe(BON1)[0]) && pres(bl[1].y, yDe(BON2)[0]));
    assert.ok(!cadres.some((c) => (c.nature === 'bl' || c.nature === 'chantier') && pres(c.y, yDe(CMD1)[0])));
    assert.equal(cadres.filter((c) => c.nature === 'facture').length, 1);
  });
  test('M8.3 une référence en bas de page et sa ligne sur la suivante : le cadre du morceau qui porte le montant', async () => {
    const { cadres } = await reperes([[...ENTETE(1), BON1, CMD1, REF], [...ENTETE(2), ...TABLEAU.slice(3), ...PIED()]]);
    assert.deepEqual(cadres.filter((c) => c.nature === 'ligne').map((c) => c.page), [2, 2, 2, 2, 2]);
  });
  test('M8.4 sans lecture qui a reconnu la règle (SIREN seul) : la règle ne pose AUCUN cadre de ligne elle-même', async () => {
    const { cadres, yDe } = await reperes(FACTURE(), { regle: null });
    assert.ok(!cadres.some((c) => c.nature === 'ligne' && pres(c.y, yDe(REF)[0])), 'jamais le cadre de la règle, qui commence à la référence');
  });
  test('M8.5 cadresDeLignes : un seul contrôle qui échoue (nombre de lignes, montant, tableau non compris) : null', async () => {
    const { pages, lignes } = await reperes(FACTURE());
    const rangees = pages.flatMap((pg, k) => pg.map((morceaux) => ({ page: k + 1, morceaux, texte: morceaux.map((m) => m.t).join(' | ') })));
    const cadreDeRangee = (r) => ({ page: r.page, x: r.morceaux[0].cadre.x, y: r.morceaux[0].cadre.y, largeur: 0.5, hauteur: r.morceaux[0].cadre.h });
    assert.equal(REGLE.cadresDeLignes({ rangees, lignes, cadreDeRangee }).size, 5);
    assert.equal(REGLE.cadresDeLignes({ rangees, lignes: lignes.slice(0, -1), cadreDeRangee }), null);
    assert.equal(REGLE.cadresDeLignes({ rangees, lignes: lignes.map((l) => (l.position === 6 ? { ...l, montant_ht: 41 } : l)), cadreDeRangee }), null);
    assert.equal(REGLE.cadresDeLignes({ rangees: rangees.filter((r) => r.texte !== 'FACTURE'), lignes, cadreDeRangee }), null);
  });
  test('M8.6 espace SANS SIREN du client : même lecture, fournisseur rangé sans SIREN', async () => {
    const avec = await lire(FACTURE());
    const sans = await lire(FACTURE(), { espace: { ibansFournisseurs: async () => IBANS } });
    assert.deepEqual([sans.ok, sans.regle_fournisseur, sans.scan.extraction.lecture], [true, 'mycoop', 'code']);
    assert.deepEqual(sans.lignes, avec.lignes);
    assert.ok(!sans.scan.extraction.fournisseur?.siren);
  });
});

describe('M9. IBAN connus dans la base (serveur)', () => {
  const cx = (rows, vus = []) => ({ interroger: async (sql, p) => { vus.push([sql, p]); return { rows }; } });
  test('M9.1 la requête : factures acceptées du SIREN, IBAN jamais vu chez un autre SIREN ; seuls les SIREN de 9 chiffres sont demandés', async () => {
    assert.match(SQL_IBANS_REGLES, /statut = 'acceptee'/);
    assert.match(SQL_IBANS_REGLES, /not exists/);
    const vus = [];
    assert.deepEqual(await ibansConnusDesSirens(cx([{ siren: SIREN, iban: IBAN.compact }, { siren: '000000001', iban: AUTRE_IBAN.compact }], vus), [SIREN, 'abc']), { [SIREN]: [IBAN.compact] });
    assert.deepEqual(vus[0], ["select set_config('statement_timeout', $1, true)", ['3000']], 'un délai court, local à la transaction, AVANT la requête');
    assert.deepEqual(vus[1][1], [[SIREN]]);
    assert.deepEqual(await ibansConnusDesSirens(cx([]), ['abc']), {});
  });
  test('M9.2 avecIbansConnus : transaction en lecture seule, un seul appel par jeu de SIREN, une erreur vaut « aucun » ; identité absente : rien ne change', async () => {
    const appels = [];
    const acces = { dansTransaction: async (config, robot, lectureSeule, travail) => { appels.push([robot, lectureSeule]); return travail(cx([{ siren: SIREN, iban: IBAN.compact }])); } };
    const e = avecIbansConnus(ESPACE, { acces, config: {}, robot: 'robot' });
    assert.equal(e.siren, ESPACE.siren);
    assert.deepEqual(await e.ibansFournisseurs([SIREN]), IBANS);
    await e.ibansFournisseurs([SIREN]);
    assert.deepEqual(appels, [['robot', true]]);
    const enPanne = avecIbansConnus(ESPACE, { acces: { dansTransaction: async () => { throw new Error('x'); } }, config: {}, robot: 'robot' });
    assert.equal(await enPanne.ibansFournisseurs([SIREN]), null, 'une erreur : base indisponible (null), jamais « aucun IBAN »');
    assert.equal(avecIbansConnus(null, { acces, config: {}, robot: 'robot' }), null);
  });
});

describe('M11. Un échec jamais muet, sans aucune valeur', () => {
  const sansIa = () => faux({ fournisseur: 'Exemple', numero: '1', date: '2030-01-31', total_ht: 194.18, total_tva: 38.45, total_ttc: 232.63, lignes: [{ designation: 'X', total_ht: 194.18 }] });
  const avert = async (espace, rangees = FACTURE()) => (await lire(rangees, { client: sansIa(), espace })).scan.extraction.avertissements;
  const ibanOuSiren = new RegExp(`${IBAN.compact}|${AUTRE_IBAN.compact}|${SIREN}`);
  test('M11.1 la phrase est là, la base a répondu mais sans cet IBAN (inconnu, ou vu chez un autre SIREN : la base ne le rend pas) : « iban_non_reconnu »', async () => {
    for (const ibans of [{ [SIREN]: [AUTRE_IBAN.compact] }, {}]) {
      const a = await avert(avecIbans(ibans));
      assert.ok(a.includes('iban_non_reconnu') && !a.includes('iban_base_indisponible'), JSON.stringify(a));
      assert.doesNotMatch(JSON.stringify(a), ibanOuSiren, 'aucune valeur dans l\'avertissement');
    }
  });
  test('M11.2 la base en erreur, ou qui ne rend rien d\'utilisable : « iban_base_indisponible »', async () => {
    for (const espace of [{ ...ESPACE, ibansFournisseurs: async () => { throw new Error('base injoignable'); } }, { ...ESPACE, ibansFournisseurs: async () => null }]) {
      const a = await avert(espace);
      assert.ok(a.includes('iban_base_indisponible') && !a.includes('iban_non_reconnu'), JSON.stringify(a));
      assert.doesNotMatch(JSON.stringify(a), ibanOuSiren);
    }
  });
  test('M11.3 la base trop lente (plus de 3,5 s) : « iban_base_indisponible », la lecture n\'attend pas plus', async () => {
    const debut = Date.now();
    const a = await avert({ ...ESPACE, ibansFournisseurs: () => new Promise(() => {}) });
    assert.ok(a.includes('iban_base_indisponible'));
    assert.ok(Date.now() - debut < 8000);
  });
  test('M11.4 reconnue, ou sans la phrase, ou sans base interrogée : aucun de ces avertissements', async () => {
    const lu = await lire(FACTURE());
    assert.ok(!lu.scan.extraction.avertissements.some((x) => /^iban_/.test(x)));
    for (const [espace, rangees] of [[avecIbans({}), FACTURE({ pied: PIED({ phrase: null }) })], [ESPACE, FACTURE()]]) {
      assert.ok(!(await avert(espace, rangees)).some((x) => /^iban_/.test(x)));
    }
  });
});

describe('M12. Même requête que le test de la base', () => {
  test('M12.1 la requête du serveur est mot pour mot celle que joue outils/base/tests/IB1_ibans_regles_lecture.sql sous le rôle du robot de lecture', () => {
    const sql = readFileSync(new URL('../outils/base/tests/IB1_ibans_regles_lecture.sql', import.meta.url), 'utf8');
    const m = /-- debut-requete\n([\s\S]*?)\n-- fin-requete/.exec(sql);
    assert.ok(m, 'les deux marques sont dans le test de la base');
    assert.equal(m[1], SQL_IBANS_REGLES);
  });
});

describe('M10. Réglages', () => {
  test('M10.1 règle branchée avant la règle des factures électroniques, décrite (reconnue par IBAN et phrase), lecture par le code, bons lisibles à l\'écran, consigne pour l\'IA', () => {
    const ids = REGLES_FOURNISSEURS.map((r) => r.id);
    assert.ok(ids.indexOf('mycoop') > ids.indexOf('dako') && ids.indexOf('mycoop') < ids.indexOf('fournisseur-facturx'));
    assert.ok(FOURNISSEURS_AVEC_BONS.regles.includes('mycoop'));
    const x = decrireReglesFournisseurs().find((r) => r.id === 'mycoop');
    assert.equal(x.lecture_par_code, true);
    assert.ok(x.reconnu_par.some((t) => /IBAN/.test(t) && /phrase/.test(t)) && !x.reconnu_par.some((t) => /^SIREN/.test(t)));
    assert.ok(['reconnaissance', 'lecture_par_code', 'colonnes', 'achat_groupe', 'eco_contribution', 'pas_un_article', 'franco', 'tva', 'bons', 'cadres_lignes', 'cadres_bons', 'avoir', 'echeance', 'consigne_ia'].every((c) => x.regles.some((r) => r.code === c)));
    assert.match(REGLE.consigne, /ouvre un bon/);
  });
});
