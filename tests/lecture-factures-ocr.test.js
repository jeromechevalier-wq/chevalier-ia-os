// PR « OCR des scans » (22/12/2026) : les cadres jaunes d'un PDF SCANNÉ. Modules functions/src/base/lecture-factures/ocr-rangees.js (pur) et ocr.js (images du PDF, OCR, IA de vision injectée).
// Aucune vraie facture, aucun réseau : mots, rangées et images INVENTÉS (« REF-A1 », « Tube cuivre 16 mm », montants ronds) ; le vrai moteur d'OCR ne lit que les deux petites images inventées de _pdf-essai.js.
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import { nettoyerMots, rangeesDeMots, cadresParMontant, cadresParSemaine, jumellesDansLOrdre, jumellesDouteuses, rangeeDuCalcul, cadreDeRangee } from '../functions/src/base/lecture-factures/ocr-rangees.js';
import { enGris, reduire, pgm, passageImagePage, imagesDesPages, pagesParOCR, rangeesSurLaPage, cadresDuScan, lignesAReperer, pagesDeReponseRangees, lireRangeesParIA, rangeesConfirmees, elargirCadresDeLigne, confirmerEnTete,
  dossierLangue, MODELE_RANGEES_SCAN, CONSIGNE_RANGEES, SCHEMA_RANGEES, COTE_MAX_OCR, composerCouches } from '../functions/src/base/lecture-factures/ocr.js';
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

describe('OCR2 · un cadre de ligne posé par l\'IA va jusqu\'au montant (données inventées)', () => {
  // Un morceau d'OCR : texte, bord gauche, bord droit, haut de la rangée.
  const m = (t, x, droite, y, h = 0.01) => ({ t, cadre: { x, y, l: droite - x, h } });
  const cadre = (position, y, droite, plus = {}) => ({ nature: 'ligne', position, page: 1, x: 0.06, y, largeur: Math.round((droite - 0.06) * 10000) / 10000, hauteur: 0.014, ...plus });
  const droite = (c) => Math.round((c.x + c.largeur) * 10000) / 10000;
  const voisins = () => [cadre(1, 0.2, 0.9347), cadre(2, 0.25, 0.9329)];
  const complete = (y, montant = '100,00') => [m('Tube cuivre', 0.06, 0.45, y), m('10,00', 0.67, 0.716, y), m(montant, 0.88, 0.934, y)];
  const sansMontant = (y) => complete(y).slice(0, 2);
  const libelleSeul = (y) => complete(y).slice(0, 1);
  const elargir = (c, { deja = [], rangs }) => elargirCadresDeLigne({ cadres: [...deja, c], deja, controle: [rangs] }).at(-1);
  const etroit = (y = 0.3) => cadre(3, y, 0.477);

  test('OE-1 l\'OCR lit quantité et montant sur la seule rangée de la bande : le cadre va jusqu\'au montant', () => {
    const c = elargir(etroit(), { rangs: [complete(0.302)] });
    assert.deepEqual(c, { ...etroit(), largeur: 0.874 });
    assert.equal(droite(c), 0.934);
  });
  test('OE-2 l\'OCR lit seulement la quantité, deux voisins d\'accord : jusqu\'au plus petit bord droit des voisins', () => {
    assert.equal(droite(elargir(etroit(), { deja: voisins(), rangs: [sansMontant(0.302)] })), 0.9329);
  });
  test('OE-3 rien à droite et moins de deux voisins : cadre inchangé (même objet)', () => {
    for (const deja of [[], voisins().slice(0, 1)]) { const c = etroit(); assert.equal(elargir(c, { deja, rangs: [libelleSeul(0.302)] }), c); }
    const c = etroit();
    const ailleurs = voisins().map((v) => ({ ...v, page: 2 }));
    assert.equal(elargir(c, { deja: ailleurs, rangs: [libelleSeul(0.302)] }), c, 'des voisins d\'une autre page ne comptent pas');
    const autres = voisins().map((v) => ({ ...v, nature: 'bon' }));
    assert.equal(elargir(c, { deja: autres, rangs: [libelleSeul(0.302)] }), c, 'les cadres d\'une autre nature ne comptent pas');
  });
  test('OE-4 voisins en désaccord, ou de bord gauche différent (plus d\'un centième) : pas d\'alignement ; à un centième juste : alignement', () => {
    const avec = (deja) => droite(elargir(etroit(), { deja, rangs: [sansMontant(0.302)] }));
    assert.equal(avec([cadre(1, 0.2, 0.9347), cadre(2, 0.25, 0.9246)]), 0.716, 'désaccord : arrêt à la quantité lue');
    assert.equal(avec([cadre(1, 0.2, 0.93), cadre(2, 0.25, 0.92)]), 0.92, 'un centième juste : d\'accord');
    assert.equal(avec(voisins().map((v) => ({ ...v, x: 0.0701 }))), 0.716, 'bord gauche différent');
    assert.equal(avec(voisins().map((v) => ({ ...v, x: 0.07 }))), 0.9429, 'bord gauche à un centième juste');
  });
  test('OE-5 rangée « Semaine » hors de la bande : jamais utilisée ; deux rangées dans la bande : étape 1 sans effet', () => {
    const semaine = [m('Semaine 42', 0.06, 0.2, 0.284), m('100,00', 0.88, 0.96, 0.284)];
    const c = elargir(etroit(), { rangs: [semaine, sansMontant(0.302)] });
    assert.deepEqual(c, { ...etroit(), largeur: 0.656 }, 'jusqu\'à la quantité de SA rangée ; y et hauteur inchangés');
    const doute = etroit();
    assert.equal(elargir(doute, { rangs: [sansMontant(0.299), complete(0.305)] }), doute, 'deux rangées dans la bande : rien');
    assert.equal(droite(elargir(doute, { deja: voisins(), rangs: [sansMontant(0.299), complete(0.305)] })), 0.9329, 'les voisins restent utilisables');
  });
  test('OE-7 cadre déjà plus large que sa rangée ou que ses voisins : identique, jamais rétréci', () => {
    const c = cadre(3, 0.3, 0.95);
    assert.equal(elargir(c, { deja: voisins(), rangs: [complete(0.302)] }), c);
  });
  test('OE-8 cadres de `deja` et autres natures : mêmes objets, ordre inchangé', () => {
    const deja = [cadre(1, 0.2, 0.5), cadre(2, 0.25, 0.9)];
    const total = { ...cadre(null, 0.4, 0.5), nature: 'total' };
    const cadres = [...deja, total, etroit()];
    const r = elargirCadresDeLigne({ cadres, deja, controle: [[complete(0.202), complete(0.302), complete(0.402)]] });
    assert.deepEqual([r[0] === deja[0], r[1] === deja[1], r[2] === total, r.length], [true, true, true, 4]);
    assert.deepEqual([r[3].position, droite(r[3])], [3, 0.934]);
  });
  test('OE-9 page tournée (cadre ou morceau plus haut que large) ou page sans OCR : cadres d\'avant', () => {
    const debout = { ...cadre(3, 0.3, 0.08), hauteur: 0.4 };
    assert.equal(elargir(debout, { deja: voisins(), rangs: [complete(0.5)] }), debout);
    const c = etroit();
    assert.equal(elargir(c, { deja: voisins(), rangs: [[m('Tube', 0.06, 0.07, 0.28, 0.05), m('100,00', 0.88, 0.89, 0.28, 0.05)]] }), c);
    for (const controle of [[[]], [], null, undefined]) assert.equal(elargirCadresDeLigne({ cadres: [c], deja: voisins(), controle })[0], c);
  });
  test('OE-11 aucun cadre ne sort de la page', () => {
    const c = elargir(etroit(), { rangs: [[...libelleSeul(0.302), m('100,00', 0.95, 1.02, 0.302)]] });
    assert.deepEqual([c.largeur, droite(c)], [0.94, 1]);
  });
  test('Cas vide et cas d\'erreur : aucun cadre ; morceau d\'OCR sans cadre lisible ignoré, sans plantage', () => {
    assert.deepEqual(elargirCadresDeLigne({ cadres: [], controle: [[complete(0.302)]] }), []);
    assert.deepEqual(cadresDuScan({ pages: [], lignes: LIGNES, controle: [] }), []);
    const illisibles = [{ t: 'x' }, null, { t: 'y', cadre: { x: 0.9, y: null, l: 0.1, h: 0.01 } }];
    assert.equal(droite(elargir(etroit(), { rangs: [illisibles, null, [...illisibles, ...complete(0.302)]] })), 0.934);
  });

  // Par `cadresDuScan` : les rangées de l'IA portent toutes les cellules, mais une boîte qui s'arrête au libellé.
  const ia = (y, fin, ...cellules) => cellules.map((t) => ({ t, cadre: { x: 0.06, y, l: fin - 0.06, h: 0.014 } }));
  const nues = (cs) => cs.map(({ largeur, ...reste }) => reste);
  test('OE-6 deux lignes jumelles (même texte, même montant) : chacune garde sa rangée', () => {
    const lignes = [1, 2].map((position) => ({ position, designation: 'Tube cuivre', montant_ht: 100 }));
    const pages = [[ia(0.3, 0.477, 'Tube cuivre', '10,00', '100,00'), ia(0.33, 0.477, 'Tube cuivre', '10,00', '100,00')]];
    const r = cadresDuScan({ pages, lignes, controle: [[complete(0.302), [...complete(0.332).slice(0, 2), m('100,00', 0.88, 0.93, 0.332)]]] });
    assert.deepEqual(r.map((c) => [c.position, c.y, droite(c)]), [[1, 0.3, 0.934], [2, 0.33, 0.93]]);
  });
  test('OE-10 et OE-11 avec et sans élargissement : mêmes lignes, pages, y, hauteurs, même nombre ; sans `controle`, résultat d\'avant', () => {
    const lignes = [{ position: 1, designation: 'Tube cuivre', montant_ht: 100 }, { position: 2, designation: 'Raccord laiton', montant_ht: 200 }];
    const pages = [[ia(0.3, 0.477, 'Tube cuivre', '10,00', '100,00'), ia(0.33, 0.95, 'Raccord laiton', '10,00', '200,00')]];
    const sans = cadresDuScan({ pages, lignes });
    const avec = cadresDuScan({ pages, lignes, controle: [[complete(0.302), [m('Raccord laiton', 0.06, 0.45, 0.332), m('200,00', 0.88, 0.934, 0.332)]]] });
    assert.deepEqual(sans.map((c) => [c.position, droite(c)]), [[1, 0.477], [2, 0.95]], 'sans `controle` : les boîtes de l\'IA telles quelles');
    assert.deepEqual(nues(avec), nues(sans));
    assert.deepEqual(avec.map(droite), [0.934, 0.95]);
  });
});

describe('OCR · intérim : les mêmes montants chaque semaine (essai du 23/12/2026)', () => {
  /** Une facture INVENTÉE : ALPHA (semaines 06 et 07), BETA (semaine 06). Les montants 48,00 et 150,00 reviennent. */
  const DETAIL = [['ALPHA', '2026.06', [['Hrs normales', 35, 20, 700], ['INDEMNITE DE PANIER', 4, 12, 48], ['INDEMNITE PETIT DEPLACEMENT', 5, 30, 150]]],
    ['ALPHA', '2026.07', [['Hrs normales', 35, 20, 700], ['INDEMNITE DE PANIER', 4, 12, 48], ['INDEMNITE PETIT DEPLACEMENT', 5, 30, 150]]],
    ['BETA', '2026.06', [['Hrs normales', 30, 20, 600], ['INDEMNITE DE PANIER', 4, 12, 48], ['INDEMNITE PETIT DEPLACEMENT', 5, 30, 150]]]];
  const e = (n) => n.toFixed(2).replace('.', ',').replace(/(\d)(\d{3},)/, '$1 $2');
  const lignesDe = (detail) => detail.flatMap(([nom, s, ls]) => ls.map(([d, q, pu, m]) => ({ designation: `${d} semaine ${s} - ${nom} Essai`, quantite: q, prix_unitaire: pu, montant_ht: m }))).map((l, i) => ({ position: i + 1, ...l }));
  /** Le papier, une rangée tous les 2 % : en-tête, détail, total de semaine, et le total de la personne après sa dernière semaine. Les rangées sont rendues avec leur nom, pour en ôter ou en changer. */
  const papier = (detail, { entetes = true } = {}) => {
    const r = []; let cumul = 0;
    detail.forEach(([nom, s, ls], b) => {
      if (entetes) r.push([`${nom} Essai : MACON`, `Semaine ${s}`]);
      for (const [d, q, pu, m] of ls) r.push([d, e(q), e(pu), e(m)]);
      const t = ls.reduce((x, l) => x + l[3], 0); cumul += t;
      r.push([`Semaine ${s}`, '35,00', e(t)]);
      if (detail[b + 1]?.[0] !== nom) { r.push([`${nom} Essai : MACON`, '70,00', e(cumul)]); cumul = 0; }
    });
    return r;
  };
  const page = (rs) => rs.map((c, i) => rangee(0.1 + 0.02 * i, ...c));
  const places = (rs, lignes = lignesDe(DETAIL), plus = {}) => cadresParSemaine({ pages: [page(rs)], lignes, ...plus }).map((c) => [c.position, Math.round((c.y - 0.1) / 0.02)]);
  const TOUTES = [[1, 1], [2, 2], [3, 3], [4, 6], [5, 7], [6, 8], [7, 12], [8, 13], [9, 14]];
  test('IS-1 chaque bloc complet, dans l\'ordre : chaque ligne reçoit SA rangée ; avec ou sans les en-têtes (le modèle de vision ne rend que les rangées à montant) ; `cadresDuScan` s\'en sert', () => {
    assert.deepEqual(places(papier(DETAIL)), TOUTES);
    assert.deepEqual(places(papier(DETAIL, { entetes: false })), [[1, 0], [2, 1], [3, 2], [4, 4], [5, 5], [6, 6], [7, 9], [8, 10], [9, 11]]);
    const c = cadresDuScan({ pages: [page(papier(DETAIL))], lignes: lignesDe(DETAIL) }).filter((x) => x.nature === 'ligne').map((x) => [x.position, Math.round((x.y - 0.1) / 0.02)]).sort((a, b) => a[0] - b[0]);
    assert.deepEqual(c, TOUTES);
  });
  test('IS-2 un bloc coupé par un changement de page garde ses lignes', () => {
    const rs = papier(DETAIL);
    const c = cadresParSemaine({ pages: [page(rs.slice(0, 7)), page([['Page', '2'], ...rs.slice(7)])], lignes: lignesDe(DETAIL) });
    assert.deepEqual(c.map((x) => [x.position, x.page]), [[1, 1], [2, 1], [3, 1], [4, 1], [5, 2], [6, 2], [7, 2], [8, 2], [9, 2]]);
  });
  test('IS-3 une rangée pas lue, un montant mal lu ou un total mal lu : rien pour ce bloc, les autres restent justes', () => {
    const sans = (i) => papier(DETAIL).filter((_, k) => k !== i);
    assert.deepEqual(places(sans(2)).map((x) => x[0]), [4, 5, 6, 7, 8, 9]);
    const change = (i, t) => papier(DETAIL).map((r, k) => (k === i ? [...r.slice(0, -1), t] : r));
    assert.deepEqual(places(change(3, '15,00')).map((x) => x[0]), [4, 5, 6, 7, 8, 9]);
    // Un total de semaine mal lu : le total de la personne ne se reconnaît plus, il gêne le bloc suivant ; dans le doute, ce bloc n'a rien non plus.
    assert.deepEqual(places(change(4, '898,06')).map((x) => x[0]), [4, 5, 6]);
    // Le total d'une semaine n'est pas lu du tout : ses rangées se mêlent au bloc suivant, les deux n'ont rien.
    for (const p of places(sans(4))) assert.ok(p[0] >= 7, String(p));
  });
  test('IS-4 deux personnes, même semaine, mêmes montants : rien ; une seule des deux dans les lignes : rien non plus', () => {
    const jumeaux = [DETAIL[0], ['BETA', '2026.06', DETAIL[0][2]]];
    assert.deepEqual(places(papier(jumeaux), lignesDe(jumeaux)), []);
    assert.deepEqual(places(papier(jumeaux), lignesDe([jumeaux[1]])), []);
  });
  test('IS-5 les blocs ne se suivent pas dans le même ordre : aucun cadre, pour toute la facture', () => {
    assert.deepEqual(places(papier(DETAIL), lignesDe([DETAIL[2], DETAIL[0], DETAIL[1]])), []);
  });
  test('IS-6 deux montants égaux dans un bloc, lignes sans leur semaine, ou d\'une autre semaine : rien', () => {
    const egaux = [['ALPHA', '2026.06', [['Hrs normales', 35, 20, 700], ['PRIME DE PANIER', 4, 10, 40], ['PRIME TRAJET', 5, 8, 40]]]];
    assert.deepEqual(places(papier(egaux), lignesDe(egaux)), []);
    assert.deepEqual(places(papier(DETAIL), lignesDe(DETAIL).map((l) => ({ ...l, designation: l.designation.replace(/ semaine \S+/, '') }))), []);
    assert.deepEqual(places(papier([DETAIL[0]]), lignesDe([DETAIL[1]])), []);
  });
  test('IS-7 les cadres déjà posés comptent : d\'accord, seules les places vides sont remplies ; pas d\'accord, rien pour ce bloc', () => {
    const un = [DETAIL[0]];
    const avec = (posees, prises) => places(papier(un), lignesDe(un), { dejaPosees: new Set(posees), rangeesPrises: new Set(prises) });
    assert.deepEqual(avec([1], ['1:1']), [[2, 2], [3, 3]]);
    assert.deepEqual(avec([1], []), []);
    assert.deepEqual(avec([], ['1:2']), []);
  });
});

describe('OCR · lignes jumelles, scans en couches et lignes sans rangée (CSJ, 23/12/2026, données inventées)', () => {
  const l = (position, ref, designation, montant_ht, prix_unitaire = null) => ({ position, reference_fournisseur: ref, designation, quantite: null, prix_unitaire, montant_ht, ajoutee_a_la_main: false });
  const ys = (cs) => Object.fromEntries(cs.filter((c) => c.nature === 'ligne').map((c) => [c.position, c.y]));
  // La vis est achetée deux fois. La référence de la ligne 1 est mal rangée ; l'OCR lit « 80,01 » sur la seconde rangée.
  const LIGNES_J = [l(1, 'VISINOXX60', 'Vis inox six pans 60', 80, 0.8), l(2, 'SEAU12', 'Seau de chantier', 15, 5), l(3, 'VISINOX60', 'Vis inox six pans 60', 80, 0.8), l(4, 'GANT9', 'Gants de pose', 24, 2)];
  const page = (second) => [[rangee(0.2, 'VISINOX60', 'Vis inox six pans 60', '0,8000', '80,00'), rangee(0.24, 'SEAU12', 'Seau de chantier', '5,00', '15,00'), rangee(0.28, 'VISINOX60', 'Vis inox six pans 60', '0,8000', second), rangee(0.32, 'GANT9', 'Gants de pose', '2,00', '24,00')]];
  test('CSJ-1 un chiffre mal lu sur la seconde rangée : l\'ordre des lignes prime, les cadres ne sont plus échangés', () => {
    assert.deepEqual(ys(cadresDuScan({ pages: page('80,01'), lignes: LIGNES_J })), { 1: 0.2, 2: 0.24, 3: 0.28, 4: 0.32 });
    assert.deepEqual(ys(cadresDuScan({ pages: page('80,00'), lignes: LIGNES_J })), { 1: 0.2, 2: 0.24, 3: 0.28, 4: 0.32 });
  });
  test('CSJ-2 la seconde rangée est illisible : la première va à la ligne 1, la ligne 3 n\'a rien ; sans voisine encadrée entre elles, aucune des deux n\'a de cadre', () => {
    assert.deepEqual(ys(cadresDuScan({ pages: page('8x,??'), lignes: LIGNES_J })), { 1: 0.2, 2: 0.24, 4: 0.32 });
    const sansVoisine = LIGNES_J.filter((x) => x.position !== 2);
    assert.deepEqual(ys(cadresDuScan({ pages: page('8x,??'), lignes: sansVoisine })), { 4: 0.32 });
  });
  test('CSJ-3 un cadre déjà rangé ne bouge jamais, même s\'il contredit l\'ordre : rien n\'est ajouté à côté', () => {
    const range = { nature: 'ligne', position: 3, page: 1, x: 0.05, y: 0.2, largeur: 0.75, hauteur: 0.012 };
    const c = cadresDuScan({ pages: page('80,00'), lignes: LIGNES_J, deja: [range] });
    assert.equal(c.find((x) => x.position === 3 && x.nature === 'ligne'), range);
    assert.equal(ys(c)[1], undefined);
  });
  test('CSJ-3 bis une autre ligne au même montant, sans cadre, que la rangée prouve aussi : aucune jumelle n\'est posée sur sa rangée (relecture de la PR)', () => {
    const lignes = [l(1, 'PEINTB', 'Peinture blanche satin', 80, 8), l(2, 'PEINTB', 'Peinture blanche satin', 80, 8), l(3, 'PEINTG', 'Peinture grise satin', 80, 8)];
    const p = (second, ...troisieme) => ys(cadresDuScan({ pages: [[rangee(0.2, 'PEINTB', 'Peinture blanche satin', '8,00', '80,00'), rangee(0.24, 'PEINTB', 'Peinture blanche satin', '8,00', second), rangee(0.28, ...troisieme, '8,00', '80,00')]], lignes }));
    // La seconde jumelle est illisible et la rangée de la ligne 3 est abîmée : avant, la ligne 2 prenait la rangée de la ligne 3.
    assert.deepEqual(p('8x,??', 'PE1NTG', 'Peinture gr1se satin'), {});
    assert.deepEqual(p('80,00', 'PEINTG', 'Peinture grise satin'), { 1: 0.2, 2: 0.24, 3: 0.28 }, 'tout est lisible : rien ne change');
  });
  test('CSJ-3 ter une autre ligne sans cadre, à un AUTRE montant, que la rangée prouve : aucune jumelle n\'est posée dessus (réserve a de la relecture)', () => {
    const p = (lignes, ...rangs) => ys(cadresDuScan({ pages: [rangs.map((r, i) => rangee(0.2 + 0.04 * i, 'PEINTB', 'Peinture blanche satin', ...r))], lignes }));
    const trois = (ht, pu = 8) => [l(1, 'PEINTB', 'Peinture blanche satin', 80, pu), l(2, 'PEINTB', 'Peinture blanche satin', 80, pu), l(3, 'PEINTB', 'Peinture blanche satin', ht, pu)];
    // Montant à un chiffre près : la ligne 3 (80,01) est sans cadre, car deux rangées portent son montant. La seconde jumelle est illisible.
    assert.equal(p(trois(80.01), ['8,00', '80,01'], ['8,00', '8x,??'], ['8,00', '80,01'])[2], undefined);
    // Le prix unitaire de la ligne 3 est le montant des jumelles : sa rangée porte les deux nombres. La ligne 3 est sans cadre et la seconde jumelle est illisible.
    const pages = [[rangee(0.2, 'PEINTB', '80,00', '80,00'), rangee(0.24, 'P??', '8x,??'), rangee(0.28, 'PEINTB', '80,00', '160,00')]];
    assert.deepEqual(jumellesDansLOrdre({ pages, lignes: trois(160, 80), cadres: [] }), []);
    // Le montant de la ligne 3 n'est que le prix unitaire des jumelles, dont les rangées finissent par leur vrai montant : aucun doute, elles gardent leurs cadres.
    const c = p(trois(8), ['8,00', '80,00'], ['8,00', '80,00'], ['8,00', '8,00']);
    assert.deepEqual([c[1], c[2]], [0.2, 0.24]);
    // Dernière colonne = un taux « 20,00 », égal au montant des jumelles : la rangée de la ligne 3 (achetée une fois, 2,00) finit aussi par 20,00, mais porte 2,00 deux fois. Seconde jumelle illisible : rien.
    const taux = [[rangee(0.2, 'PEINTB', 'Peinture blanche satin', '2,00', '20,00', '20,00'), rangee(0.24, 'P??', '2x,??'), rangee(0.28, 'PEINTB', 'Peinture blanche satin', '2,00', '2,00', '20,00')]];
    const deux = [l(1, 'PEINTB', 'Peinture blanche satin', 20, 2), l(2, 'PEINTB', 'Peinture blanche satin', 20, 2), l(3, 'PEINTB', 'Peinture blanche satin', 2, 2)];
    assert.deepEqual(jumellesDansLOrdre({ pages: taux, lignes: deux, cadres: [] }), []);
  });
  test('CSJ-3 quater une rangée de récapitulatif sous les totaux ne compte pas comme rangée de jumelle (réserve b de la relecture)', () => {
    const lignes = [l(1, 'PEINTB', 'Peinture blanche satin', 80, 8), l(2, 'PEINTB', 'Peinture blanche satin', 80, 8)];
    const p = (second) => ys(cadresDuScan({ pages: [[rangee(0.2, 'PEINTB', 'Peinture blanche satin', '8,00', '80,00'), rangee(0.24, 'PEINTB', 'Peinture blanche satin', '8,00', second),
      rangee(0.6, 'Total HT', '160,00'), rangee(0.7, 'PEINTB', 'Peinture blanche satin', '8,00', '80,00')]], lignes }));
    assert.deepEqual(p('8x,??'), {}, 'la seconde jumelle est illisible : le récapitulatif ne la remplace pas');
    assert.deepEqual(p('80,00'), { 1: 0.2, 2: 0.24 }, 'tout est lisible : chacune sa rangée');
  });
  test('CSJ-4 même référence, désignations différentes (contrat d\'intérim) : l\'ordre seul n\'ajoute aucun cadre', () => {
    const lignes = [l(1, 'CTR77', 'Repas du midi', 140, 20), l(2, 'CTR77', 'Repas du soir', 140, 20)];
    assert.deepEqual(cadresDuScan({ pages: [[rangee(0.2, 'CTR77', '20,00', '140,00'), rangee(0.24, 'CTR77', '20,00', '140,00')]], lignes }), []);
  });
  test('CSJ-5 des cadres d\'un ancien essai : échangés, incomplets ou hors de leurs voisines = douteux ; dans l\'ordre = sûrs', () => {
    const c = (position, y) => ({ nature: 'ligne', position, page: 1, x: 0.05, y, largeur: 0.8, hauteur: 0.012 });
    const doute = (...cs) => [...jumellesDouteuses({ lignes: LIGNES_J, cadres: cs })];
    assert.deepEqual(doute(c(1, 0.28), c(2, 0.24), c(3, 0.2), c(4, 0.32)), [1, 3]);
    assert.deepEqual(doute(c(1, 0.2), c(2, 0.24), c(3, 0.28), c(4, 0.32)), []);
    assert.deepEqual(doute(c(3, 0.2), c(4, 0.32)), [1, 3]);
  });
  test('CSJ-6 « Échéance de facturation » est une ligne si sa désignation le dit, avec sa date ; une échéance de règlement n\'en est jamais une', () => {
    const lignes = [l(1, null, 'Suivi des clients - Échéance de facturation du 10/04/2031', 250)];
    assert.deepEqual(ys(cadresDuScan({ pages: [[rangee(0.3, 'Echéance de facturation du 10/04/2031', '250,00'), rangee(0.4, '250,00', '50,00', '300,00')]], lignes })), { 1: 0.3 });
    assert.deepEqual(cadresParMontant({ pages: [[rangee(0.3, 'Echéance de facturation du 10/05/2031', '250,00')]], lignes }), [], 'une autre date');
    assert.deepEqual(cadresParMontant({ pages: [[rangee(0.3, 'Echéance 10/04/2031', '250,00')]], lignes: [l(1, null, 'Suivi des clients du 10/04/2031', 250)] }), []);
  });
  test('CSJ-7 désignation seule au-dessus du montant : cadre ; trop loin, montant écrit deux fois, ou une autre désignation entre les deux : rien', () => {
    const lignes = [l(1, null, 'Dalle du garage', 1200), l(2, null, 'Murs de clôture', 700)];
    const p = (...rs) => cadresParMontant({ pages: [rs], lignes });
    assert.deepEqual(ys(p(rangee(0.3, 'Dalle du garage'), rangee(0.316, 'T= 40 m2'), rangee(0.332, 'Fait 50%', '1 200,00'))), { 1: 0.332 });
    assert.deepEqual(p(rangee(0.3, 'Dalle du garage'), rangee(0.4, 'Fait 50%', '1 200,00')), []);
    assert.deepEqual(p(rangee(0.3, 'Dalle du garage'), rangee(0.316, 'Fait', '1 200,00'), rangee(0.35, 'Autre', '1 200,00')), []);
    assert.deepEqual(p(rangee(0.3, 'Dalle du garage'), rangee(0.316, 'Murs de clôture'), rangee(0.332, 'Fait', '1 200,00')), []);
  });
  test('CSJ-8 facture d\'une seule ligne en TTC : la désignation entière et le total TTC de la facture ; avec deux lignes, rien', () => {
    const pages = [[rangee(0.3, 'Versement d\'acompte - Commande 4471', '1', '120,01'), rangee(0.4, 'Total TTC', '120,01')]];
    const une = l(1, null, 'Versement d\'acompte - Commande 4471', 100);
    assert.deepEqual(ys(cadresParMontant({ pages, lignes: [une], ttc: 120.01 })), { 1: 0.3 });
    assert.deepEqual(cadresParMontant({ pages, lignes: [une, l(2, null, 'Autre chose', 9)], ttc: 120.01 }), []);
    assert.deepEqual(cadresParMontant({ pages, lignes: [une] }), [], 'sans le total TTC lu');
  });
  test('CSJ-9 couches : posées dans l\'ordre du dessin, à la bonne place, à la définition la plus fine ; une couche illisible : null', () => {
    const fond = { width: 2, height: 2, kind: 2, data: new Uint8Array(12).fill(200), cadre: { x0: 0, y0: 0, x1: 1, y1: 1 } };
    const trous = new Uint8Array(4 * 16); trous[4 * 5 + 3] = 255;   // un seul point noir opaque, colonne 1, rangée 1, sur 4 x 4
    const texte = { width: 4, height: 4, kind: 3, data: trous, cadre: { x0: 0, y0: 0, x1: 1, y1: 1 } };
    const r = composerCouches([fond, texte], 0);
    assert.deepEqual([r.largeur, r.hauteur, r.gris[5], r.gris[0], r.gris[15]], [4, 4, 0, 200, 200]);
    const moitie = composerCouches([fond, { width: 1, height: 1, kind: 2, data: new Uint8Array(3), cadre: { x0: 0.5, y0: 0, x1: 1, y1: 1 } }], 0);
    assert.deepEqual([...moitie.gris], [200, 0, 200, 0]);
    assert.equal(composerCouches([fond, { ...texte, kind: 9 }], 0), null);
  });
  test('CSJ-10 vrai moteur : un scan en deux couches donne les mêmes rangées à montant que le même scan en une couche', { timeout: 60_000 }, async () => {
    const montants = (pages) => pages[0].flat().map((m) => m.t).filter((t) => /\d,\d\d$/.test(t));
    const simple = montants(await pagesParOCR(pdfScanTableau()));
    assert.ok(simple.length > 0);
    assert.deepEqual(montants(await pagesParOCR(pdfScanTableau({ couches: true }))), simple);
  });
});

describe('OCR · le sous-total pris pour la ligne (SST, 23/12/2026, données inventées)', () => {
  const l = (position, designation, quantite, prix_unitaire, montant_ht) => ({ position, reference_fournisseur: null, designation, quantite, prix_unitaire, montant_ht, ajoutee_a_la_main: false });
  const LIGNES_S = [l(1, 'Martin Paul Heures normales', 10, 30, 300), l(2, 'Durand Jean Heures normales', 12, 36, 432)];
  // L'OCR a perdu « 432,00 » sur la rangée des heures ; le sous-total de la personne, dessous, porte son nom, la quantité et le montant.
  const page = (...plus) => [[rangee(0.2, 'Martin Paul', 'Heures normales', '10,00', '30,00', '300,00'), rangee(0.3, 'Chantier', 'Heures normales', '12,00', '36,00'), ...plus, rangee(0.4, 'Durand', 'Jean', '12,00', '432,00')]];
  const ys = (cs) => Object.fromEntries(cs.filter((c) => c.nature === 'ligne').map((c) => [c.position, c.y]));
  test('SST-1 la rangée qui porte la quantité et le prix unitaire prend la place du sous-total ; un cadre déjà rangé ne bouge pas', () => {
    assert.deepEqual(ys(cadresDuScan({ pages: page(), lignes: LIGNES_S })), { 1: 0.2, 2: 0.3 });
    const deja = [{ nature: 'ligne', position: 2, page: 1, x: 0.05, y: 0.4, largeur: 0.8, hauteur: 0.015 }];
    assert.equal(ys(cadresDuScan({ pages: page(), lignes: LIGNES_S, deja }))[2], 0.4);
  });
  test('SST-2 deux rangées possibles : aucun cadre ; sans mot de la ligne, sous les totaux, au même calcul qu\'une autre ligne, ou prix lu sur la rangée : rien ne change', () => {
    assert.deepEqual(ys(cadresDuScan({ pages: page(rangee(0.35, 'Autre', 'Heures normales', '12,00', '36,00')), lignes: LIGNES_S })), { 1: 0.2 });
    const cadres = [{ nature: 'ligne', position: 2, page: 1, x: 0.05, y: 0.4, largeur: 0.8, hauteur: 0.015 }];
    const pareil = (pages, lignes = LIGNES_S) => assert.equal(rangeeDuCalcul({ pages, lignes, cadres }), cadres);
    pareil([[rangee(0.3, 'Chantier', 'Primes', '12,00', '36,00'), rangee(0.4, 'Durand', 'Jean', '12,00', '432,00')]]);
    pareil([[rangee(0.4, 'Durand', 'Jean', '12,00', '432,00'), rangee(0.5, 'Total HT', '720,00'), rangee(0.6, 'Heures normales', '12,00', '36,00')]]);
    pareil(page(), [...LIGNES_S, l(3, 'Petit Luc Heures normales', 12, 36, 432)]);
    pareil([[rangee(0.3, 'Chantier', 'Heures normales', '12,00', '36,00'), rangee(0.4, 'Durand', 'Jean', '12,00', '36,00', '432,00')]]);
  });
});

describe('OCR · une date, un numéro ou un total placé dans une rangée de l\'IA (CEC, 23/12/2026, données inventées)', () => {
  const m = (t, x, l, y = 0.5, h = 0.012) => ({ t, cadre: { x, y, l, h } });
  /** Une rangée de l'IA : chaque case reçoit la largeur de la rangée entière. */
  const ia = (y, x, l, ...cases) => cases.map((t) => m(t, x, l, y));
  const extraction = { numero: 'FA-778899', date_facture: '2031-04-10', montant_ht: 7250.4, montant_tva: 1450.08, montant_ttc: 8700.48 };
  const lignes = [{ position: 1, reference_fournisseur: 'ZZ-1', designation: 'Article sans rangée', quantite: 1, montant_ht: 7250.4, ajoutee_a_la_main: false }];
  const cadres = (pages, ocr, x = extraction) => Object.fromEntries(cadresDuScan({ pages: [pages], lignes, extraction: x, controle: [ocr] }).map((c) => [c.nature, c]));
  const date = ia(0.5, 0.07, 0.74, 'Date de facturation du 10/04/2031', '312,40');
  test('CEC-1 la date calculée tombe sur le montant de la case d\'à côté : aucun cadre ; en une seule case, le cadre reste', () => {
    const ocr = [[m('Date de facturation du', 0.07, 0.25), m('10/04/2031', 0.33, 0.09), m('312,40', 0.75, 0.06)]];
    assert.equal(cadres([date], ocr).date, undefined);
    const seule = [[...ia(0.5, 0.07, 0.35, 'Date de facturation du 10/04/2031 pour 312,40')]];
    assert.ok(cadres(seule, ocr).date);
  });
  test('CEC-2 l\'OCR lit la date au même endroit : le cadre prend la place lue par l\'OCR', () => {
    const c = cadres([date], [[m('facturation', 0.4, 0.15), m('10/04/2031', 0.62, 0.12), m('312,40', 0.75, 0.06)]]).date;
    assert.deepEqual([c.page, c.x, c.largeur], [1, 0.62, 0.12]);
  });
  test('CEC-3 un total coupé avant la fin : le montant entier, même si l\'OCR met les milliers à part ; pas lu, ou lu deux fois à cette hauteur : aucun cadre', () => {
    const total = ia(0.8, 0.6, 0.27, 'Total TTC', '8 700,48');
    const t = (...ocr) => cadres([total], [[m('Total TTC', 0.6, 0.07, 0.8), ...ocr]]).total_ttc;
    const bords = (c) => [c.x, Math.round((c.x + c.largeur) * 1000) / 1000];
    assert.deepEqual(bords(t(m('8 700,48', 0.82, 0.08, 0.8))), [0.82, 0.9]);
    assert.deepEqual(bords(t(m('8', 0.82, 0.007, 0.8), m('700,48', 0.835, 0.065, 0.8))), [0.82, 0.9]);
    assert.equal(t(m('8', 0.7, 0.007, 0.8), m('700,48', 0.835, 0.065, 0.8)), undefined, 'trop loin : pas le même nombre');
    assert.equal(t(m('8 709,48', 0.82, 0.08, 0.8)), undefined);
    assert.equal(t(m('8 700,48', 0.72, 0.08, 0.8), m('8 700,48', 0.82, 0.08, 0.8)), undefined);
  });
  test('CEC-4 confirmerEnTete : le numéro ; un doute, une valeur absente, deux totaux égaux, une page tournée ou sans OCR : null', () => {
    const c = (nature, x = 0.6, largeur = 0.2) => ({ nature, position: 1, page: 1, x, y: 0.5, largeur, hauteur: 0.012 });
    const lu = (t, x = 0.65) => ({ pagesOCR: [[[m(t, x, 0.1)]]], extraction });
    assert.equal(confirmerEnTete(c('facture'), lu('FA-778899')).x, 0.65);
    assert.equal(confirmerEnTete(c('facture'), lu('FA-7788991')), null);
    assert.equal(confirmerEnTete(c('facture'), lu('FA-778899', 0.2)), null, 'ailleurs sur la rangée');
    assert.equal(confirmerEnTete({ ...c('facture'), y: 0.6 }, lu('FA-778899')), null, 'sur une autre rangée');
    assert.equal(confirmerEnTete(c('total_ht'), { ...lu('7 250,40'), extraction: { ...extraction, montant_ttc: 7250.4 } }), null);
    assert.ok(confirmerEnTete(c('total_ht'), lu('7 250,40')));
    assert.equal(confirmerEnTete(c('total_tva'), { pagesOCR: [[[m('4', 0.64, 0.006), m('512,00', 0.65, 0.06)]]], extraction: { montant_tva: 512 } }), null, '« 4 512,00 » n\'est pas 512,00');
    assert.equal(confirmerEnTete(c('date'), { ...lu('10/04/2031'), extraction: null }), null);
    for (const pagesOCR of [null, [], [[]], [[[{ t: '10/04/2031', cadre: { x: 0.65, y: 0.5, l: 0.01, h: 0.1 } }]]]]) assert.equal(confirmerEnTete(c('date'), { pagesOCR, extraction }), null);
  });
});
