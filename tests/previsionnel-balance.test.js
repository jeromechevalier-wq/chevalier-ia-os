// Prévisionnel PR 3 : lire une balance et calculer le mois (critères 3.1 à 3.7). Code pur : octets en mémoire, aucun réseau, aucune base.
// Balances FABRIQUÉES ici (comptes inventés 6xxxxx et 7xxxxx, montants ronds). Le calcul n'est PAS vérifié sur de vraies balances.
import { test, describe, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { zipper, dec } from './_previsionnel-classeur.js';
import { ErreurPrevisionnel } from '../functions/src/previsionnel/index.js';
import { lireBalance, calculerMois, ranger, repondreCompte, reconnaitreColonne, MOTIF_PRECEDENTE_ABSENTE } from '../functions/src/previsionnel/balance.js';

const reseau = [];
const fetchOrigine = globalThis.fetch;
before(() => { globalThis.fetch = (...a) => { reseau.push(a[0]); throw new Error('appel réseau interdit'); }; });
after(() => { globalThis.fetch = fetchOrigine; });

const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
const LETTRES = 'ABCDEFGH';
/** Une balance .xlsx : `haut` = lignes de texte au-dessus, `titres` = en-têtes, `lignes` = [compte, intitulé, débit, crédit] (montants en centimes ; compte nombre ou texte). */
function balance({ haut = [], titres = ['Compte', 'Intitulé', 'Débit', 'Crédit'], lignes = [], onglet = 'Balance' }) {
  const rows = []; let r = 1;
  const txt = (ref, t) => `<c r="${ref}" t="inlineStr"><is><t>${esc(t)}</t></is></c>`;
  const cellule = (ref, v) => (v == null ? '' : typeof v === 'string' ? txt(ref, v) : `<c r="${ref}"><v>${dec(v)}</v></c>`);
  for (const h of haut) { rows.push(`<row r="${r}">${[].concat(h).map((v, i) => (typeof v === 'number' ? `<c r="${LETTRES[i] + r}"><v>${v}</v></c>` : cellule(LETTRES[i] + r, v))).join('')}</row>`); r++; }
  rows.push(`<row r="${r}">${titres.map((t, i) => txt(LETTRES[i] + r, t)).join('')}</row>`); r++;
  for (const [compte, ...autres] of lignes) {
    const c = typeof compte === 'number' ? `<c r="A${r}"><v>${compte}</v></c>` : txt('A' + r, compte);
    rows.push(`<row r="${r}">${c}${autres.map((v, i) => cellule(LETTRES[i + 1] + r, v)).join('')}</row>`); r++;
  }
  const feuille = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetData>${rows.join('')}</sheetData></worksheet>`;
  const wb = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets><sheet name="${esc(onglet)}" sheetId="1" r:id="rId1"/></sheets></workbook>`;
  const types = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/></Types>';
  const racine = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>';
  const rels = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/></Relationships>';
  return zipper([['[Content_Types].xml', types], ['_rels/.rels', racine], ['xl/workbook.xml', wb], ['xl/_rels/workbook.xml.rels', rels], ['xl/worksheets/sheet1.xml', feuille]]);
}
const HAUT = (debut, fin) => ['Balance générale', `Période du ${debut} au ${fin}`];
// Comptes inventés (charges 6, produits 7) + des lignes à jeter (tiers, banque, salariés, total)
const E = 100; // 1 € en centimes
const lignesMars = [
  ['401000', 'Fournisseur 1', 50 * E, 900 * E], ['411000', 'Client 1', 800 * E, 100 * E], [512000, 'Banque 1', 700 * E, 600 * E], ['421000', 'Salarié 1', 10 * E, 2000 * E],
  [601000, 'Achats 1', 5000 * E, 200 * E], ['601100', 'Achats 2', 1000 * E, null], [641000, 'Salaires 1', 9000 * E, null], [641100, 'Salaires 2', 3000 * E, null],
  [706000, 'Prestations 1', 100 * E, 12000 * E], ['707000', 'Ventes 1', null, 3000 * E], ['Total classe 6', '', 99999 * E, 0],
];
const lignesFev = [[601000, 'Achats 1', 3000 * E, 200 * E], ['601100', 'Achats 2', 600 * E, null], [641000, 'Salaires 1', 6000 * E, null], [641100, 'Salaires 2', 2000 * E, null], [706000, 'Prestations 1', 100 * E, 8000 * E], ['707000', 'Ventes 1', null, 2000 * E]];
const mars = () => lireBalance(balance({ haut: HAUT('01/01/2026', '31/03/2026'), lignes: lignesMars }), { nom: 'balance-mars.xlsx' });
const fevrier = () => lireBalance(balance({ haut: HAUT('01/01/2026', '28/02/2026'), lignes: lignesFev }), { nom: 'balance-fevrier.xlsx' });

describe('Prévisionnel PR 3 : balance', () => {
  test('3.1 lecture balance : période, comptes 6 et 7, débit et crédit en centimes ; tiers, banque, salariés, totaux jetés ; libellés non gardés', () => {
    const b = mars();
    assert.deepEqual(b.periode, { debut: { annee: 2026, mois: 1, jour: 1 }, fin: { annee: 2026, mois: 3, jour: 31 } });
    assert.deepEqual(b.avertissements, []);
    assert.deepEqual(b.comptes.map((c) => c.compte), ['601000', '601100', '641000', '641100', '706000', '707000']);
    const c601 = b.comptes[0];
    assert.deepEqual(c601, { compte: '601000', classe: 6, debit: 500000, credit: 20000, solde: 480000 });
    assert.deepEqual(b.comptes[4], { compte: '706000', classe: 7, debit: 10000, credit: 1200000, solde: 1190000 });
    assert.ok(b.comptes.every((c) => Number.isInteger(c.debit) && Number.isInteger(c.credit) && Number.isInteger(c.solde)));
    const texte = JSON.stringify(b);
    for (const interdit of ['Fournisseur', 'Client', 'Banque', 'Salarié 1', 'Achats', 'Ventes', 'Total', '401000', '512000', '421000']) assert.ok(!texte.includes(interdit), `« ${interdit} » ne doit pas être gardé`);
    assert.equal(b.nom, 'balance-mars.xlsx');
    assert.deepEqual(reseau, []);
  });

  test('3.2 calcul du mois : solde de fin de mois − solde du mois précédent ; premier mois de l\'exercice : le solde tel quel ; centimes entiers', () => {
    const c = calculerMois(mars(), fevrier(), { mois: 3 });
    const par = Object.fromEntries(c.montants.map((x) => [x.compte, x.montant]));
    assert.deepEqual(par, { 601000: 480000 - 280000, 601100: 100000 - 60000, 641000: 900000 - 600000, 641100: 300000 - 200000, 706000: 1190000 - 790000, 707000: 300000 - 200000 });
    assert.equal(c.mois, 3); assert.deepEqual(c.negatifs, []);
    // premier mois : le solde tel quel, la précédente est ignorée
    const jan = lireBalance(balance({ haut: HAUT('01/01/2026', '31/01/2026'), lignes: [[601000, 'x', 123456, 1], [706000, 'y', null, 99999]] }));
    const cj = calculerMois(jan, null, { mois: 1 });
    assert.deepEqual(cj.montants.map((x) => [x.compte, x.montant, x.soldePrecedent]), [['601000', 123455, null], ['706000', 99999, null]]);
    // exercice qui commence en avril : avril est le premier mois ; mai demande la balance d'avril
    const avril = lireBalance(balance({ haut: HAUT('01/04/2026', '30/04/2026'), lignes: [[601000, 'x', 1000, null]] }), { moisDebutExercice: 4 });
    assert.deepEqual(avril.avertissements, []);
    assert.equal(calculerMois(avril, null, { mois: 4, moisDebutExercice: 4 }).montants[0].montant, 1000);
    assert.equal(calculerMois(avril, null, { mois: 5, moisDebutExercice: 4 }).motif, MOTIF_PRECEDENTE_ABSENTE);
    // balance précédente absente (hors premier mois) : aucun montant, le motif demandé
    const sans = calculerMois(mars(), null, { mois: 3 });
    assert.deepEqual(sans.montants, []); assert.equal(sans.motif, 'Il faut aussi la balance du mois précédent : la balance additionne depuis janvier.');
    // le mois se lit dans la période quand on ne le donne pas
    assert.equal(calculerMois(mars(), fevrier()).mois, 3);
  });

  test('3.3 différence négative : signalée, jamais corrigée', () => {
    const plus = lireBalance(balance({ haut: HAUT('01/01/2026', '31/03/2026'), lignes: [[601000, 'x', 1000 * E, null], [641000, 'y', 5000 * E, null]] }));
    const avant = lireBalance(balance({ haut: HAUT('01/01/2026', '28/02/2026'), lignes: [[601000, 'x', 1500 * E, null], [641000, 'y', 4000 * E, null]] }));
    const c = calculerMois(plus, avant, { mois: 3 });
    assert.deepEqual(c.negatifs, [{ compte: '601000', montant: -50000 }]);
    assert.equal(c.montants.find((x) => x.compte === '601000').montant, -50000); // pas remis à zéro
    assert.ok(c.avertissements.some((a) => /négative/.test(a)));
    const r = ranger(c, [{ id: 'L1', numero: '6010' }, { id: 'L2', numero: '641' }]);
    assert.equal(r.lignes.find((l) => l.ligneId === 'L1').negatif, true); assert.equal(r.lignes.find((l) => l.ligneId === 'L1').montant, -50000);
    assert.equal(r.lignes.find((l) => l.ligneId === 'L2').negatif, false);
  });

  test('3.4 rangement : préfixe, plus long préfixe, correspondance apprise ; compté une fois ; égalité = question', () => {
    const c = calculerMois(mars(), fevrier(), { mois: 3 });
    const lignes = [{ id: 'achats', numero: '601' }, { id: 'achats-2', numero: '6011' }, { id: 'sal', numero: '641000' }, { id: 'sal-court', numero: '64' }, { id: 'ventes', numero: '70' }];
    const r = ranger(c, lignes);
    const m = (id) => r.lignes.find((l) => l.ligneId === id);
    assert.deepEqual(m('achats').comptes.map((x) => x.compte), ['601000']);      // 601000 : préfixe « 601 »
    assert.deepEqual(m('achats-2').comptes.map((x) => x.compte), ['601100']);    // 601100 : le plus long préfixe (6011) gagne sur 601
    assert.deepEqual(m('sal').comptes.map((x) => x.compte), ['641000']);         // 641000 : « 641000 » plus long que « 64 »
    assert.deepEqual(m('sal-court').comptes.map((x) => x.compte), ['641100']);
    assert.deepEqual(m('ventes').comptes.map((x) => x.compte).sort(), ['706000', '707000']); // deux comptes additionnés
    assert.equal(m('ventes').montant, 400000 + 100000);
    const tous = r.lignes.flatMap((l) => l.comptes.map((x) => x.compte));
    assert.equal(new Set(tous).size, tous.length); assert.equal(tous.length + r.sansLigne.length, c.montants.length); // chaque compte une seule fois
    // une correspondance apprise l'emporte sur le préfixe
    const r2 = ranger(c, lignes, [{ compte: '601000', ligneId: 'sal-court' }]);
    assert.ok(r2.lignes.find((l) => l.ligneId === 'sal-court').comptes.some((x) => x.compte === '601000'));
    assert.ok(!r2.lignes.find((l) => l.ligneId === 'achats'));
    // égalité : deux lignes ont le même numéro → une question, rien n'est compté ; la réponse devient une correspondance
    const r3 = ranger(c, [{ id: 'A', numero: '601' }, { id: 'B', numero: '601' }, { id: 'sal', numero: '64' }]);
    assert.equal(r3.questions.length, 2); // 601000 et 601100
    assert.deepEqual(r3.questions[0].lignesCandidates, ['A', 'B']);
    assert.ok(!r3.lignes.some((l) => l.comptes.some((x) => x.compte === '601000')));
    const rep = repondreCompte(r3.questions[0], 'B');
    assert.deepEqual(rep, { compte: '601000', ligneId: 'B' });
    const r4 = ranger(c, [{ id: 'A', numero: '601' }, { id: 'B', numero: '601' }, { id: 'sal', numero: '64' }], [rep]);
    assert.deepEqual(r4.lignes.find((l) => l.ligneId === 'B').comptes.map((x) => x.compte), ['601000']);
    assert.equal(r4.questions.length, 1); // 601100 reste en question
    assert.throws(() => repondreCompte(r3.questions[0], 'sal'));
    // un numéro appris par réponse compte comme un préfixe
    const r5 = ranger(c, [{ id: 'Z', numero: '999', numerosAppris: ['706'] }]);
    assert.deepEqual(r5.lignes[0].comptes.map((x) => x.compte), ['706000']);
  });

  test('3.5 sans ligne : les comptes 6 et 7 sans ligne sont rendus à part avec leur montant ; une ligne dont aucun compte n\'est dans la balance reçoit « absent », pas 0', () => {
    const c = calculerMois(mars(), fevrier(), { mois: 3 });
    const r = ranger(c, [{ id: 'achats', numero: '601' }, { id: 'loyers', numero: '613' }, { id: 'sans-numero' }]);
    assert.deepEqual(r.sansLigne.map((x) => x.compte), ['641000', '641100', '706000', '707000']);
    assert.deepEqual(r.sansLigne.find((x) => x.compte === '706000'), { compte: '706000', montant: 400000 });
    assert.deepEqual(r.absentes.map((x) => [x.ligneId, x.montant, x.absent]), [['loyers', null, true]]); // « absent », jamais 0
    assert.ok(r.absentes[0].motif.length > 5);
    assert.deepEqual(r.lignes.map((l) => l.ligneId), ['achats']); // la ligne sans numéro n'est pas touchée
  });

  test('3.6 origine : comptes additionnés, les deux soldes, les deux documents', () => {
    const c = calculerMois(mars(), fevrier(), { mois: 3 });
    const r = ranger(c, [{ id: 'ventes', numero: '70' }]);
    const l = r.lignes[0];
    assert.deepEqual(l.comptes, [
      { compte: '706000', montant: 400000, soldeCourant: 1190000, soldePrecedent: 790000 },
      { compte: '707000', montant: 100000, soldeCourant: 300000, soldePrecedent: 200000 },
    ]);
    assert.equal(l.soldeCourant, 1490000); assert.equal(l.soldePrecedent, 990000); assert.equal(l.montant, l.soldeCourant - l.soldePrecedent);
    assert.deepEqual(l.documents, { courante: 'balance-mars.xlsx', precedente: 'balance-fevrier.xlsx' });
    // premier mois : un seul solde, un seul document
    const jan = lireBalance(balance({ haut: HAUT('01/01/2026', '31/01/2026'), lignes: [[706000, 'y', null, 5000]] }), { nom: 'balance-janvier.xlsx' });
    const rj = ranger(calculerMois(jan, null, { mois: 1 }), [{ id: 'v', numero: '70' }]);
    assert.equal(rj.lignes[0].soldePrecedent, null); assert.deepEqual(rj.lignes[0].documents, { courante: 'balance-janvier.xlsx', precedente: null });
  });

  test('3.7 variantes : trois balances aux titres de colonnes différents sont lues pareil', () => {
    const lignes = [[601000, 'a', 1234500, 100], ['706000', 'b', 0, 5000000], [401000, 'tiers', 5, 5]];
    const h = HAUT('01/01/2026', '31/01/2026');
    const A = lireBalance(balance({ haut: h, titres: ['Compte', 'Intitulé', 'Débit', 'Crédit'], lignes }));
    const B = lireBalance(balance({ haut: h, titres: ['N° compte', 'Libellé', 'Solde débiteur', 'Solde créditeur'], lignes }));
    const C = lireBalance(balance({ haut: h, titres: ['Numéro', 'Intitulé du compte', 'Mouvements débit', 'Mouvements crédit'], lignes }));
    assert.deepEqual(B.comptes, A.comptes); assert.deepEqual(C.comptes, A.comptes);
    assert.deepEqual(A.comptes, [{ compte: '601000', classe: 6, debit: 1234500, credit: 100, solde: 1234400 }, { compte: '706000', classe: 7, debit: 0, credit: 5000000, solde: 5000000 }]);
    assert.deepEqual(reconnaitreColonne('  N°  COMPTE '), { type: 'compte', solde: false });
    assert.equal(reconnaitreColonne('Intitulé du compte').type, 'libelle');
    assert.equal(reconnaitreColonne('Total général'), null);
  });

  test('3.x cas vides : période de travers (avertissement, on continue), colonnes introuvables (« Lecture impossible »), pas un classeur', () => {
    const a = lireBalance(balance({ haut: HAUT('01/02/2026', '15/03/2026'), lignes: [[601000, 'x', 100, null]] }));
    assert.equal(a.avertissements.length, 2); assert.equal(a.comptes.length, 1); // on continue
    const sans = lireBalance(balance({ lignes: [[601000, 'x', 100, null]] }));
    assert.ok(sans.avertissements.some((x) => /période/.test(x))); assert.equal(sans.periode, null);
    assert.throws(() => lireBalance(balance({ titres: ['Code', 'Nom', 'Montant', 'Reste'], lignes: [[601000, 'x', 1, 1]] })), (e) => e instanceof ErreurPrevisionnel && e.code === 'balance_illisible' && /^Lecture impossible/.test(e.message));
    assert.throws(() => lireBalance(Buffer.from('pas un classeur')), ErreurPrevisionnel);
    // un montant illisible : la ligne est ignorée et on le dit
    const x = lireBalance(balance({ haut: HAUT('01/01/2026', '31/01/2026'), lignes: [[601000, 'x', 100, null], [641000, 'y', 'abc', null]] }));
    assert.equal(x.comptes.length, 1);
  });

  test('3.1 période : dates ISO et dates Excel lues juste ; « du … au … » d\'abord ; exactement deux dates sinon pas de période ; un code ou un téléphone collé n\'est pas une date', () => {
    const L = [[601000, 'x', 100, null]];
    const p = (haut) => lireBalance(balance({ haut, lignes: L })).periode;
    const jan = { debut: { annee: 2026, mois: 1, jour: 1 }, fin: { annee: 2026, mois: 1, jour: 31 } };
    assert.deepEqual(p(['Période : 2026-01-01 au 2026-01-31']), jan);        // ISO (ne devient pas 26/01/2001)
    assert.deepEqual(p([['du 01/01/2026', 'au 31/01/2026']]), jan);          // deux cellules : exactement 2 dates → lues
    assert.deepEqual(p([['01/01/2026', '31/01/2026']]), jan);
    assert.deepEqual(p([[46023, 46053]]), jan);                               // dates Excel (1er et 31 janvier 2026)
    assert.deepEqual(p(['Dossier 04/05/2026 : période du 01/01/2026 au 31/01/2026']), jan); // « du … au … » d'abord
    assert.equal(p(['Édité le 15/02/2026', 'du 01/01/2026 au 31/01/2026']) !== null, true);
    assert.equal(p(['1.01/01/2026 au 31/01/2026']), null);                    // un chiffre ou un point collé : pas une date
    assert.equal(p(['01/01/2026', '31/01/2026', '15/02/2026']), null);       // trois dates sans « du … au » : on ne devine pas
    const sans = lireBalance(balance({ haut: ['Balance 2026'], lignes: L }));
    assert.equal(sans.periode, null); assert.ok(sans.avertissements.some((a) => /période/.test(a)));
    assert.equal(lireBalance(balance({ haut: [[75004, 612345678]], lignes: L })).periode, null); // code postal, téléphone
  });

  test('3.7 plusieurs colonnes Débit / Crédit : celles du report, de N-1 ou « à nouveau » sont écartées ; soldes et mouvements ensemble : les soldes ; sans « solde », la dernière paire + avertissement', () => {
    const h = HAUT('01/01/2026', '31/01/2026');
    const ensemble = lireBalance(balance({ haut: h, titres: ['Compte', 'Intitulé', 'Débit N-1', 'Crédit N-1', 'Mouvements débit', 'Mouvements crédit', 'Solde débiteur', 'Solde créditeur'], lignes: [[601000, 'x', 1, 1, 5000, 100, 4900, 0]] }));
    assert.deepEqual(ensemble.comptes[0], { compte: '601000', classe: 6, debit: 4900, credit: 0, solde: 4900 });
    const report = lireBalance(balance({ haut: h, titres: ['Compte', 'Intitulé', 'Report débit', 'Report crédit', 'Débit', 'Crédit'], lignes: [[601000, 'x', 7, 7, 5000, 100]] }));
    assert.deepEqual([report.comptes[0].debit, report.comptes[0].credit], [5000, 100]); assert.deepEqual(report.avertissements, []);
    const deux = lireBalance(balance({ haut: h, titres: ['Compte', 'Intitulé', 'Débit', 'Crédit', 'Débit', 'Crédit'], lignes: [[601000, 'x', 1, 1, 5000, 100]] }));
    assert.deepEqual([deux.comptes[0].debit, deux.comptes[0].credit], [5000, 100]); assert.ok(deux.avertissements.some((a) => /Plusieurs colonnes/.test(a)));
  });

  test('3.1 comptes en double, sous-totaux, numéros en tête de cellule, numéros illisibles, aucun compte lu', () => {
    const h = HAUT('01/01/2026', '31/01/2026');
    const b = lireBalance(balance({ haut: h, lignes: [[601000, 'x', 100, null], [601000, 'x', 300, null], ['6010', 'sous-total', 400, null], ['641000 - Poste 1', '', 500, null], ['606.100', '', 700, null], ['606 200', '', 900, null], ['65', 'trop court', 1, 1], ['Total', '', 5, 5]] }));
    assert.deepEqual(b.comptes.map((c) => [c.compte, c.debit]), [['601000', 300], ['641000', 500], ['606100', 700], ['606200', 900]]); // la dernière rangée d'un doublon, sous-total écarté
    assert.ok(b.avertissements.some((a) => /plusieurs fois/.test(a))); assert.ok(b.avertissements.some((a) => /sous-total/.test(a))); assert.ok(b.avertissements.some((a) => /numéro de compte illisible/.test(a)));
    assert.ok(!JSON.stringify(b.avertissements).includes('trop court'));
    const aucun = lireBalance(balance({ haut: h, lignes: [['401000', 'tiers', 1, 1]] }));
    assert.deepEqual(aucun.comptes, []); assert.ok(aucun.avertissements.some((a) => /Aucun compte/.test(a)));
  });

  test('3.2 montants écrits à la française : « - » vaut 0, (100,00) est négatif, 1.234,56 et « 1 234,56 € » lus, 1.234 ambigu → ligne ignorée avec avertissement', () => {
    const b = lireBalance(balance({ haut: HAUT('01/01/2026', '31/01/2026'), lignes: [[601000, 'a', '1.234,56', '-'], [641000, 'b', '1 234,56 €', '(100,00)'], [606000, 'c', '1.234', '1'], [706000, 'd', '-', '0,5']] }));
    assert.deepEqual(b.comptes.map((c) => [c.compte, c.debit, c.credit]), [['601000', 123456, 0], ['641000', 123456, -10000], ['706000', 0, 50]]);
    assert.ok(b.avertissements.some((a) => /montant illisible/.test(a)));
  });

  test('3.4 ranger : motif sans calcul → ce motif seulement, pas de « absent » ; ligne candidate d\'une question ouverte pas « absente » ; deux correspondances pour un compte : la plus récente gagne ; compte numérique accepté', () => {
    const vide = ranger(calculerMois(mars(), null, { mois: 3 }), [{ id: 'a', numero: '601' }]);
    assert.equal(vide.motif, MOTIF_PRECEDENTE_ABSENTE); assert.deepEqual([vide.lignes, vide.absentes], [[], []]);
    const c = calculerMois(mars(), fevrier(), { mois: 3 });
    const r = ranger(c, [{ id: 'A', numero: '601' }, { id: 'B', numero: '601' }]);
    assert.equal(r.questions.length, 2); assert.deepEqual(r.absentes, []);
    const r2 = ranger(c, [{ id: 'A', numero: '60' }, { id: 'B', numero: '70' }], [{ compte: '601000', ligneId: 'A' }, { compte: 601000, ligneId: 'B' }]);
    assert.ok(r2.lignes.find((l) => l.ligneId === 'B').comptes.some((x) => x.compte === '601000'));
    assert.equal(ranger(c, [{ id: 'A', numero: 6010, }]).lignes[0].ligneId, 'A'); // numéro écrit comme un nombre
    assert.equal(r.absentes.length, 0);
    const abs = ranger(c, [{ id: 'L', numero: '613' }]).absentes[0];
    assert.equal(abs.motif, 'Ce compte n\'apparaît pas dans la balance de ce mois.');
  });

  test('3.2 mois et années : les deux balances doivent se suivre (même début d\'exercice) ; mois entier de 1 à 12', () => {
    const autre = lireBalance(balance({ haut: HAUT('01/01/2025', '28/02/2025'), lignes: lignesFev }));
    const c = calculerMois(mars(), autre, { mois: 3 });
    assert.ok(c.avertissements.some((a) => /précédente ne s'arrête pas/.test(a))); assert.ok(c.avertissements.some((a) => /même jour/.test(a)));
    for (const mauvais of [0, 13, 2.5, '3']) assert.throws(() => calculerMois(mars(), fevrier(), { mois: mauvais }), (e) => e instanceof ErreurPrevisionnel);
    assert.throws(() => calculerMois(mars(), fevrier(), { mois: 3, moisDebutExercice: 14 }), ErreurPrevisionnel);
  });

  test('3.x entrées refusées par une phrase claire (ErreurPrevisionnel)', () => {
    const refus = (fn) => assert.throws(fn, (e) => e instanceof ErreurPrevisionnel && e.message.length > 10);
    refus(() => lireBalance(null)); refus(() => lireBalance('texte')); refus(() => lireBalance(Buffer.alloc(0)));
    refus(() => calculerMois(null, null)); refus(() => calculerMois({}, null)); refus(() => calculerMois(mars(), {}));
    const c = calculerMois(mars(), fevrier(), { mois: 3 });
    refus(() => ranger(null, [])); refus(() => ranger({}, [])); refus(() => ranger(c, null)); refus(() => ranger(c, [null])); refus(() => ranger(c, [], null)); refus(() => ranger(c, [], [null]));
    refus(() => repondreCompte(null, 'A'));
  });
});
