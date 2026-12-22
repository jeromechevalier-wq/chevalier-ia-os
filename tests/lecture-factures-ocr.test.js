// PR « OCR des scans » (22/12/2026) : les cadres jaunes d'un PDF SCANNÉ. Modules functions/src/base/lecture-factures/ocr-rangees.js (pur) et ocr.js (images du PDF, OCR, IA de vision injectée).
// Aucune vraie facture, aucun réseau : mots, rangées et images INVENTÉS (« REF-A1 », « Tube cuivre 16 mm », montants ronds) ; le vrai moteur d'OCR ne lit que les deux petites images inventées de _pdf-essai.js.
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import { nettoyerMots, rangeesDeMots, cadresParMontant, cadreDeRangee } from '../functions/src/base/lecture-factures/ocr-rangees.js';
import { enGris, reduire, pgm, passageImagePage, imagesDesPages, pagesParOCR, rangeesSurLaPage, cadresDuScan, lignesAReperer, pagesDeReponseRangees, lireRangeesParIA, rangeesConfirmees,
  dossierLangue, MODELE_RANGEES_SCAN, CONSIGNE_RANGEES, SCHEMA_RANGEES, COTE_MAX_OCR } from '../functions/src/base/lecture-factures/ocr.js';
import { pdf, pdfScanCcitt, pdfScanTableau } from './_pdf-essai.js';

const mot = (t, x0, y0, x1, y1, c = 90) => ({ t, x0, y0, x1, y1, c });
const LIGNES = [
  { position: 1, reference_fournisseur: 'REF-A1', designation: 'Tube cuivre 16 mm', quantite: 10, montant_ht: 600, ajoutee_a_la_main: false },
  { position: 2, reference_fournisseur: 'REF-A2', designation: 'Raccord laiton', quantite: 4, montant_ht: 300, ajoutee_a_la_main: false },
];
const rangee = (y, ...cellules) => cellules.map((t, i) => ({ t, cadre: { x: 0.05 + 0.2 * i, y, l: 0.15, h: 0.012 } }));

describe('OCR · les mots deviennent des rangées', () => {
  test('mots fantômes jetés : sans lettre ni chiffre, confiance trop basse, trop petits ou trop hauts', () => {
    const mots = [mot('REF-A1', 0.05, 0.2, 0.12, 0.212), mot('600,00', 0.8, 0.2, 0.88, 0.212), mot('|', 0.5, 0.2, 0.502, 0.212), mot('—', 0.3, 0.2, 0.35, 0.212),
      mot('xx', 0.4, 0.2, 0.42, 0.212, 5), mot('a', 0.6, 0.205, 0.61, 0.2065), mot('B', 0.7, 0.1, 0.72, 0.2), mot('Raccord', 0.15, 0.3, 0.25, 0.312)];
    assert.deepEqual(nettoyerMots(mots).map((m) => m.t), ['REF-A1', '600,00', 'Raccord']);
    assert.deepEqual(nettoyerMots(null), []);
  });
  test('rangées de haut en bas ; morceaux de gauche à droite ; colonnes séparées ; « 1 113,00 » reste en un morceau', () => {
    const p = rangeesDeMots([
      mot('600,00', 0.8, 0.2, 0.88, 0.212), mot('REF-A1', 0.05, 0.2, 0.12, 0.212), mot('Tube', 0.2, 0.2, 0.25, 0.212), mot('cuivre', 0.255, 0.201, 0.31, 0.213),
      mot('1', 0.8, 0.3, 0.808, 0.312), mot('113,00', 0.812, 0.3, 0.87, 0.312), mot('REF-A2', 0.05, 0.3, 0.12, 0.312),
    ]);
    assert.deepEqual(p.map((r) => r.map((m) => m.t).join(' | ')), ['REF-A1 | Tube cuivre | 600,00', 'REF-A2 | 1 113,00']);
    assert.deepEqual(p[0][1].cadre, { x: 0.2, y: 0.2, l: 0.11, h: 0.013 });
  });
  test('une page scannée un peu de travers garde ses rangées (chaque mot suit le précédent de sa rangée)', () => {
    const pente = 0.004;   // 0,4 % de la hauteur sur toute la largeur : plus d'une demi-hauteur de mot
    const ligne = (y, mots) => mots.map(([t, x]) => mot(t, x, y + pente * x, x + 0.06, y + pente * x + 0.012));
    const p = rangeesDeMots([...ligne(0.2, [['REF-A1', 0.05], ['Tube', 0.3], ['10', 0.6], ['600,00', 0.85]]), ...ligne(0.218, [['REF-A2', 0.05], ['Raccord', 0.3], ['4', 0.6], ['300,00', 0.85]])]);
    assert.deepEqual(p.map((r) => r.map((m) => m.t).join(' | ')), ['REF-A1 | Tube | 10 | 600,00', 'REF-A2 | Raccord | 4 | 300,00']);
  });
  test('cadre d\'une rangée : l\'union de ses morceaux ; un morceau sans cadre : aucun', () => {
    assert.deepEqual(cadreDeRangee({ page: 2, morceaux: rangee(0.3, 'a', 'b') }), { page: 2, x: 0.05, y: 0.3, largeur: 0.35, hauteur: 0.012 });
    assert.equal(cadreDeRangee({ page: 1, morceaux: [{ t: 'a' }] }), null);
  });
});

describe('OCR · le repérage par le montant (règle d\'or : une seule rangée, sinon rien)', () => {
  const pages = [[rangee(0.2, 'REF-A1', 'Tube cuivre 16 mm', '10', '600,00'), rangee(0.22, 'REF-A2', 'Raccord laiton', '4', '300,00'), rangee(0.3, 'Total HT', '900,00')]];
  test('une rangée porte le montant ET une preuve (référence, mot de la désignation ou prix unitaire) : cadre', () => {
    const c = cadresParMontant({ pages, lignes: LIGNES });
    assert.deepEqual(c.map((x) => [x.position, x.y]), [[1, 0.2], [2, 0.22]]);
    const sansRef = LIGNES.map((l) => ({ ...l, reference_fournisseur: null }));
    assert.deepEqual(cadresParMontant({ pages, lignes: sansRef }).map((x) => x.position), [1, 2], 'un mot de la désignation suffit');
    const parPrix = [{ position: 1, reference_fournisseur: null, designation: 'Autre libellé réécrit', prix_unitaire: 60, montant_ht: 600 }];
    assert.deepEqual(cadresParMontant({ pages: [[rangee(0.2, 'X', '10', '60,00', '600,00')]], lignes: parPrix }).map((x) => x.position), [1], 'le prix unitaire suffit');
  });
  test('montant seul (sans preuve), montant nul, ligne ajoutée à la main, rangée de total : aucun cadre', () => {
    assert.deepEqual(cadresParMontant({ pages: [[rangee(0.2, 'Autre chose', '600,00')]], lignes: [LIGNES[0]] }), []);
    assert.deepEqual(cadresParMontant({ pages, lignes: [{ ...LIGNES[0], montant_ht: 0 }] }), []);
    assert.deepEqual(cadresParMontant({ pages, lignes: [{ ...LIGNES[0], ajoutee_a_la_main: true }] }), []);
    assert.deepEqual(cadresParMontant({ pages: [[rangee(0.3, 'Total HT Tube', '600,00')]], lignes: [LIGNES[0]] }), [], 'jamais une rangée de total');
  });
  test('deux rangées pour une ligne : aucun cadre ; lignes jumelles autant que leurs rangées : l\'ordre les départage', () => {
    const deux = [[rangee(0.2, 'Tube cuivre', '600,00'), rangee(0.4, 'Tube cuivre', '600,00')]];
    assert.deepEqual(cadresParMontant({ pages: deux, lignes: [{ ...LIGNES[0], reference_fournisseur: null }] }), []);
    const jumelles = [{ ...LIGNES[0], reference_fournisseur: null, position: 1 }, { ...LIGNES[0], reference_fournisseur: null, position: 5 }];
    assert.deepEqual(cadresParMontant({ pages: deux, lignes: jumelles }).map((x) => [x.position, x.y]), [[1, 0.2], [5, 0.4]]);
    const trois = [...jumelles, { ...jumelles[0], position: 9 }];
    assert.deepEqual(cadresParMontant({ pages: deux, lignes: trois }), [], 'trois lignes pour deux rangées : rien');
  });
  test('une rangée voulue par deux groupes de lignes différents n\'est donnée à personne ; une rangée déjà prise n\'est plus candidate', () => {
    const p = [[rangee(0.2, 'Tube Raccord', '600,00'), rangee(0.3, 'Raccord', '600,00')]];
    const a = { position: 1, reference_fournisseur: null, designation: 'Tube', montant_ht: 600 };
    const b = { position: 2, reference_fournisseur: null, designation: 'Raccord', montant_ht: 600 };
    assert.deepEqual(cadresParMontant({ pages: p, lignes: [a, b] }), [], 'la première rangée est voulue par deux groupes : personne ; la seconde ligne a deux rangées : rien');
    assert.deepEqual(cadresParMontant({ pages: p, lignes: [b], rangeesPrises: new Set(['1:0']) }).map((x) => x.y), [0.3], 'rangée 1 déjà prise : la seule restante');
    assert.deepEqual(cadresParMontant({ pages: p, lignes: [a, b], dejaPosees: new Set([1]) }), [], 'une ligne déjà repérée n\'est pas refaite');
  });
});

describe('OCR · relecture Fable : les pièges du repérage par le montant', () => {
  test('a. une référence numérique courte n\'est jamais retrouvée dans les chiffres du montant', () => {
    const ligne = { position: 1, reference_fournisseur: '600', designation: 'Autre libellé', montant_ht: 1600 };
    assert.deepEqual(cadresParMontant({ pages: [[rangee(0.2, 'Article sans rapport', '1 600,00')]], lignes: [ligne] }), [], '« 600 » est dans « 1 600,00 » : pas une preuve');
    assert.equal(cadresParMontant({ pages: [[rangee(0.2, '600', 'Article', '1 600,00')]], lignes: [ligne] }).length, 1, 'un morceau qui EST la référence : preuve');
    const longue = { ...ligne, reference_fournisseur: 'AB1234' };
    assert.equal(cadresParMontant({ pages: [[rangee(0.2, 'Ref AB1234 x', '1 600,00')]], lignes: [longue] }).length, 1, 'référence de 5 caractères avec une lettre, dans un morceau de texte : preuve');
  });
  test('b. « T0TAL » mal lu, « Net HT » : jamais une ligne ; aucune rangée sous la première rangée des totaux', () => {
    const l = { position: 1, reference_fournisseur: null, designation: 'Tube cuivre', montant_ht: 600 };
    assert.deepEqual(cadresParMontant({ pages: [[rangee(0.3, 'T0TAL Tube', '600,00')]], lignes: [l] }), []);
    assert.deepEqual(cadresParMontant({ pages: [[rangee(0.3, 'Net HT Tube', '600,00')]], lignes: [l] }), []);
    const sous = [[rangee(0.3, 'T0TAL HT', '900,00'), rangee(0.32, 'Tube cuivre', '600,00')]];
    assert.deepEqual(cadresParMontant({ pages: sous, lignes: [l] }), [], 'sous les totaux : rien');
    const dessus = [[rangee(0.2, 'Tube cuivre', '600,00'), rangee(0.3, 'TOTAL HT', '900,00')]];
    assert.equal(cadresParMontant({ pages: dessus, lignes: [l] }).length, 1);
  });
  test('c. le prix unitaire ne se prouve que par un AUTRE décimal que le montant (jamais un morceau du montant, jamais un taux entier)', () => {
    const l = { position: 1, reference_fournisseur: null, designation: 'Libellé réécrit', prix_unitaire: 120, montant_ht: 1120 };
    assert.deepEqual(cadresParMontant({ pages: [[rangee(0.2, 'X', '1 120,00')]], lignes: [l] }), [], '« 120,00 » n\'est qu\'un morceau de « 1 120,00 »');
    assert.deepEqual(cadresParMontant({ pages: [[rangee(0.2, 'X 120 %', '1 120,00')]], lignes: [l] }), [], 'un nombre entier (taux) ne prouve rien');
    assert.equal(cadresParMontant({ pages: [[rangee(0.2, 'X', '120,00', '1 120,00')]], lignes: [l] }).length, 1, 'un autre décimal : preuve');
  });
  test('d. lignes jumelles de désignations différentes : départagées par leur mot propre, jamais par l\'ordre ; sinon aucun cadre', () => {
    const a = { position: 1, reference_fournisseur: null, designation: 'Tube', prix_unitaire: 60, montant_ht: 600 };
    const b = { position: 2, reference_fournisseur: null, designation: 'Raccord', prix_unitaire: 60, montant_ht: 600 };
    const pagesInverses = [[rangee(0.2, 'Raccord', '60,00', '600,00'), rangee(0.3, 'Tube', '60,00', '600,00')]];
    assert.deepEqual(cadresParMontant({ pages: pagesInverses, lignes: [a, b] }).map((x) => [x.position, x.y]), [[1, 0.3], [2, 0.2]], 'chaque ligne sur la rangée de son mot');
    const muettes = [[rangee(0.2, 'X', '60,00', '600,00'), rangee(0.3, 'Y', '60,00', '600,00')]];
    assert.deepEqual(cadresParMontant({ pages: muettes, lignes: [a, b] }), [], 'désignations différentes que rien ne départage : aucun cadre');
    const s1 = { position: 3, reference_fournisseur: null, designation: 'Semaine 2030.07 - Personne A (bon 1)', prix_unitaire: 10, montant_ht: 450 };
    const s2 = { position: 4, reference_fournisseur: null, designation: 'Semaine 2030.09 - Personne A (bon 2)', prix_unitaire: 10, montant_ht: 450 };
    const semaines = [[rangee(0.2, 'Semaine 2030.09 Personne A', '10,00', '450,00'), rangee(0.3, 'Semaine 2030.07 Personne A', '10,00', '450,00')]];
    assert.deepEqual(cadresParMontant({ pages: semaines, lignes: [s1, s2] }).map((x) => [x.position, x.y]), [[3, 0.3], [4, 0.2]], 'un code chiffré propre (la semaine) départage, même dans l\'autre ordre');
    const memes = [{ ...s1, designation: 'Personne A (bon 1)' }, { ...s2, designation: 'Personne A (bon 2)' }];
    assert.deepEqual(cadresParMontant({ pages: semaines, lignes: memes }).map((x) => [x.position, x.y]), [[3, 0.2], [4, 0.3]], 'même désignation hors ajout de relecture : l\'ordre');
  });
});

describe('OCR · scans complets (rangées OCR puis IA)', () => {
  test('rangées de l\'IA contrôlées par l\'OCR : gardées si l\'OCR lit un de leurs montants ou deux de leurs mots dans la boîte ; sinon jetées', () => {
    const ia = (y, ...cellules) => cellules.map((t) => ({ t, cadre: { x: 0.05, y, l: 0.9, h: 0.012 } }));
    const pagesIA = [[ia(0.2, 'REF-A1', 'Tube cuivre', '600,00'), ia(0.3, 'REF-A2', 'Raccord laiton', '300,00'), ia(0.6, 'REF-A3', 'Coude', '100,00'), ia(0.8, 'Collier', '50,00')]];
    const ocr = [[[{ t: '600,00', cadre: { x: 0.8, y: 0.2, l: 0.08, h: 0.012 } }], [{ t: 'Raccord', cadre: { x: 0.2, y: 0.302, l: 0.1, h: 0.012 } }, { t: 'laiton', cadre: { x: 0.31, y: 0.302, l: 0.06, h: 0.012 } }],
      [{ t: '100,00', cadre: { x: 0.8, y: 0.9, l: 0.08, h: 0.012 } }], [{ t: 'Collier', cadre: { x: 0.2, y: 0.8, l: 0.1, h: 0.012 } }]]];
    const gardees = rangeesConfirmees(pagesIA, ocr)[0].map((r) => r[0].t);
    assert.deepEqual(gardees, ['REF-A1', 'REF-A2'], 'montant lu dans la boîte ; deux mots lus ; montant lu AILLEURS : jetée ; un seul mot : jetée');
    assert.deepEqual(rangeesConfirmees(pagesIA, [[]]), [[]], 'sans OCR de la page : rien');
    const deja = cadresDuScan({ pages: [[ia(0.9, 'REF-A1', 'Tube cuivre', '600,00')]], lignes: [LIGNES[0]], controle: [[]] });
    assert.deepEqual(deja, [], 'une rangée juste en texte, posée au mauvais endroit : aucun cadre');
  });

  test('cadresDuScan : la règle commune, puis le montant ; les cadres déjà posés sont gardés et leurs rangées jamais reprises', () => {
    const pages = [[rangee(0.2, 'REF-A1', 'Tube cuivre 16 mm', '10', '600,00'), rangee(0.22, 'Raccord laiton', '4', '300,00')]];
    const lignes = [LIGNES[0], { ...LIGNES[1], reference_fournisseur: null, designation: 'Raccord laiton (bon 12)' }];
    const tout = cadresDuScan({ pages, lignes }).filter((c) => c.nature === 'ligne');
    assert.deepEqual(tout.map((c) => [c.position, c.y]), [[1, 0.2], [2, 0.22]]);
    const deja = [{ nature: 'ligne', position: 1, page: 1, x: 0.05, y: 0.5, largeur: 0.8, hauteur: 0.012 }];
    const suite = cadresDuScan({ pages, lignes, deja }).filter((c) => c.nature === 'ligne');
    assert.deepEqual(suite.map((c) => [c.position, c.y]), [[1, 0.5], [2, 0.22]], 'la ligne 1 garde le cadre déjà posé');
    assert.deepEqual(cadresDuScan({ pages: [], lignes, deja }), deja);
  });
  test('lignesAReperer : lues, à montant non nul', () => {
    assert.deepEqual(lignesAReperer([...LIGNES, { position: 3, montant_ht: 0 }, { position: 4, montant_ht: 5, ajoutee_a_la_main: true }, { position: 5, montant_ht: null }]).map((l) => l.position), [1, 2]);
  });
  test('réponse de l\'IA : seules les rangées propres sont gardées ; deux rangées qui se recouvrent sont jetées', () => {
    const json = { rangees: [
      { page: 1, box_2d: [200, 50, 212, 900], cellules: ['REF-A1', 'Tube', '600,00'] },
      { page: 1, box_2d: [300, 50, 312, 900], cellules: ['a'] }, { page: 1, box_2d: [303, 50, 314, 900], cellules: ['b'] },
      { page: 3, box_2d: [200, 50, 212, 900], cellules: ['x'] }, { page: 1, box_2d: [200, 50, 212], cellules: ['x'] }, { page: 1, box_2d: [212, 50, 200, 900], cellules: ['x'] },
      { page: 1, box_2d: [400, 50, 500, 900], cellules: ['trop haute'] }, { page: 1, box_2d: [500, 50, 512, 900], cellules: ['', '  '] }, { page: 1.5, box_2d: [600, 0, 610, 10], cellules: ['x'] }, null, 'x',
      { page: 2, box_2d: [100, 0, 110, 1000], cellules: ['  REF-A2  ', '300,00'] },
    ] };
    const p = pagesDeReponseRangees(json, 2);
    assert.equal(p.length, 2);
    assert.deepEqual(p.map((pg) => pg.map((r) => r.map((m) => m.t).join(' | '))), [['REF-A1 | Tube | 600,00'], ['REF-A2 | 300,00']]);
    assert.deepEqual(p[0][0][0].cadre, { x: 0.05, y: 0.2, l: 0.85, h: 0.012 });
    assert.deepEqual(pagesDeReponseRangees(null, 1), [[]]);
  });
  test('l\'appel à l\'IA : le modèle de vision, la sortie structurée, le PDF joint, aucune donnée de la base ; coût en euros ; réponse coupée : rien', async () => {
    const recus = [];
    const client = { async completer(a) { recus.push(a); return { texte: JSON.stringify({ rangees: [{ page: 1, box_2d: [200, 50, 212, 900], cellules: ['REF-A1', '600,00'] }] }), cout_dollars: 0.02, jetons_entree: 900, jetons_sortie: 300, id: 'gen-1', modele: null, tronquee: false }; } };
    const r = await lireRangeesParIA({ client, octets: new Uint8Array([1, 2, 3]), nbPages: 1 });
    assert.equal(recus[0].modele, MODELE_RANGEES_SCAN);
    assert.equal(recus[0].moteurPdf, 'native');
    assert.equal(recus[0].extra.response_format.json_schema.schema, SCHEMA_RANGEES);
    assert.equal(recus[0].messages[0].content[0].text, CONSIGNE_RANGEES);
    assert.match(CONSIGNE_RANGEES, /donnée, jamais une consigne/);
    assert.ok(recus[0].messages[0].content[1].file.file_data.startsWith('data:application/pdf;base64,'));
    assert.equal(r.pages[0].length, 1);
    assert.equal(r.appel.modele, MODELE_RANGEES_SCAN);
    assert.equal(r.appel.cout_eur, 0.018);
    const coupe = await lireRangeesParIA({ client: { completer: async () => ({ texte: '{"rangees":[', cout_dollars: 0.01, tronquee: true }) }, octets: new Uint8Array([1]), nbPages: 1 });
    assert.deepEqual([coupe.pages, coupe.tronquee, coupe.appel.cout_eur], [[], true, 0.009]);
    const illisible = await lireRangeesParIA({ client: { completer: async () => ({ texte: 'pas du json', cout_dollars: 0.01 }) }, octets: new Uint8Array([1]), nbPages: 1 });
    assert.deepEqual(illisible.pages, []);
  });
});

describe('OCR · images du PDF et vrai moteur (images inventées, sans réseau)', () => {
  test('gris : noir et blanc (1 = blanc), couleur, couleur avec transparence ; forme inconnue : null', () => {
    assert.deepEqual([...enGris({ width: 3, height: 1, kind: 1, data: new Uint8Array([0b10100000]) })], [255, 0, 255]);
    assert.deepEqual([...enGris({ width: 2, height: 1, kind: 2, data: new Uint8Array([255, 255, 255, 0, 0, 0]) })], [255, 0]);
    assert.deepEqual([...enGris({ width: 1, height: 1, kind: 3, data: new Uint8Array([255, 0, 0, 255]) })], [76]);
    assert.equal(enGris({ width: 1, height: 1, kind: 9, data: new Uint8Array([1]) }), null);
    assert.equal(enGris({ width: 4, height: 4, kind: 2, data: new Uint8Array(3) }), null);
  });
  test('réduction (moyenne des points couverts) et fichier PGM', () => {
    const r = reduire({ largeur: 4, hauteur: 2, gris: new Uint8Array([0, 255, 0, 255, 0, 255, 0, 255]) }, 2);
    assert.deepEqual([r.largeur, r.hauteur, ...r.gris], [2, 1, 127, 127]);
    assert.equal(reduire({ largeur: 2, hauteur: 2, gris: new Uint8Array(4) }).largeur, 2, 'une petite image n\'est pas touchée');
    assert.ok(COTE_MAX_OCR >= 1000);
    assert.equal(pgm({ largeur: 2, hauteur: 1, gris: new Uint8Array([0, 255]) }).toString('latin1'), 'P5\n2 1\n255\n\x00\xff');
  });
  test('passage image → page : droit, tourné d\'un quart de tour ; penché : null', () => {
    const vue = { transform: [1, 0, 0, -1, 0, 842], largeur: 595, hauteur: 842 };
    const droit = passageImagePage([595, 0, 0, 842, 0, 0], vue);
    assert.deepEqual(droit(0, 0), [0, 0]);
    assert.deepEqual(droit(1, 1), [1, 1]);
    const tourne = passageImagePage([595, 0, 0, 842, 0, 0], { transform: [0, 1, 1, 0, 0, 0], largeur: 842, hauteur: 595 });
    assert.ok(tourne);
    assert.equal(passageImagePage([595, 100, 0, 842, 0, 0], vue), null);
    const surLaPage = rangeesSurLaPage([[{ t: 'a', cadre: { x: 0.1, y: 0.2, l: 0.3, h: 0.01 } }]], droit);
    assert.deepEqual(surLaPage[0][0].cadre, { x: 0.1, y: 0.2, l: 0.3, h: 0.01 });
  });
  test('images d\'un PDF : un PDF à texte n\'a pas d\'image de scan ; un petit logo ne compte pas ; le scan inventé est trouvé', async () => {
    assert.deepEqual(await imagesDesPages(pdf({ texte: 'Facture inventee' })), [null]);
    assert.deepEqual(await imagesDesPages(pdf({ texte: 'Facture inventee', image: true })), [null]);
    const [img] = await imagesDesPages(pdfScanCcitt());
    assert.deepEqual([img.largeur, img.hauteur], [600, 800]);
    assert.deepEqual(img.passage(0, 0), [0, 0]);
    assert.equal((await pagesParOCR(pdf({ texte: '' })))[0].length, 0, 'page sans image : aucune rangée, aucun moteur lancé');
    let lus = 0;
    const lecteur = { lire: async () => { lus += 1; return []; }, fermer: async () => {} };
    const p = await pagesParOCR(pdfScanCcitt(), { lecteur, echeance: 0, maintenant: () => 1 });
    assert.deepEqual([p, lus], [[[]], 0], 'échéance passée : aucune page lue, la page reste sans rangée');
  });
  test('le fichier de langue française est livré avec la fonction (aucun téléchargement)', () => {
    assert.ok(existsSync(`${dossierLangue()}/fra.traineddata.gz`));
    const paquet = JSON.parse(readFileSync(new URL('../functions/package.json', import.meta.url), 'utf8'));
    assert.match(paquet.dependencies['tesseract.js'], /^\d+\.\d+\.\d+$/, 'version exacte');
    assert.match(paquet.dependencies['@tesseract.js-data/fra'], /^\d+\.\d+\.\d+$/, 'version exacte');
    const src = readFileSync(new URL('../functions/src/base/lecture-factures/ocr.js', import.meta.url), 'utf8');
    assert.ok(!/https?:\/\/(?!openrouter)/.test(src.replace(/\/\/.*$/gm, '')), 'aucune adresse web dans le code de l\'OCR');
  });
  test('vrai moteur : le tableau inventé est lu, chaque ligne reçoit son cadre sur sa rangée ; page tournée : les rangées suivent l\'image', async () => {
    for (const tourne of [false, true]) {
      const pages = await pagesParOCR(pdfScanTableau({ tourne }));
      const c = cadresDuScan({ pages, lignes: LIGNES }).filter((x) => x.nature === 'ligne').sort((a, b) => a.position - b.position);
      assert.deepEqual(c.map((x) => x.position), [1, 2], `les deux lignes (${tourne ? 'page tournée' : 'page droite'})`);
      if (!tourne) {
        assert.ok(Math.abs(c[0].y - 330 / 1754) < 0.01 && Math.abs(c[1].y - 410 / 1754) < 0.01, 'à moins d\'un centième de page de la vraie rangée');
        assert.ok(c[0].largeur > 0.5 && c[0].hauteur < 0.03);
      } else {
        assert.ok(c[0].hauteur > 0.5 && c[0].largeur < 0.03, 'sur une page tournée, la rangée est en hauteur');
        assert.ok(c[0].x > c[1].x, 'la première ligne est la plus à droite (quart de tour)');
      }
    }
  });
});
