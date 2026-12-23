// Cadres jaunes C2b (22/12/2026) : le cadre d'une LIGNE dans un PDF à texte (functions/src/base/lecture-factures/reperes.js). Les scans (cause 10, K2-5, K2-6, K3-5, K9-3) sont dans
// tests/achatsfactures-reperes-ia.test.js. Données INVENTÉES (« Fournisseur Exemple », références ART-…, montants ronds) : aucune donnée tirée d'un vrai PDF. Ces tests VERROUILLENT les règles ;
// la qualité des cadres a été mesurée sur les vraies factures, hors dépôt (description de la PR). Chaque test commence par le numéro du critère du brief C2 : K7 (cadre de toute la rangée),
// K3 (désignation coupée, recomposée ou annotée, référence dans une autre case).
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { repererFacture } from '../functions/src/base/lecture-factures/reperes.js';
import { repererFacture as repererFigee } from './_reperes-ref-2026-12-21.js';

// Pages faites à la main : la rangée k est à la hauteur 0,03 + 0,025 × k ; la cellule j commence à 0,05 + 0,15 × j et fait 0,12 de large.
const HAUT = (k) => 0.03 + 0.025 * k;
const page = (...rangs) => rangs.map((t, k) => t.split(' | ').map((c, j) => ({ t: c, x: 0, y: 0, w: 0, h: 8, cadre: { x: 0.05 + 0.15 * j, y: HAUT(k), l: 0.12, h: 0.012 } })));
const rangeeDe = (c) => Math.round((c.y - 0.03) / 0.025);
const lignesDe = (liste) => liste.filter((c) => c.nature === 'ligne');
const BORD = (j) => 0.05 + 0.15 * j;

describe('K7 le cadre d\'une ligne s\'arrête au tableau des totaux et au mode de règlement de la même rangée', () => {
  test('K7-1 « FRAIS DE FACTURATION | 5,00 » collé à « TOTAL HT = … » à droite : cadre court ; une ligne normale : cadre identique à la copie figée', () => {
    const args = {
      pages: [page('Fournisseur Exemple', 'ART-001 | Article essai | 1 | 100,00 | 100,00 | 1', 'FRAIS DE FACTURATION | 5,00 | TOTAL HT = 105,00 | TVA 20 %')],
      lignes: [{ position: 1, reference_fournisseur: 'ART-001', designation: 'Article essai', quantite: 1, montant_ht: 100 }, { position: 2, reference_fournisseur: null, designation: 'FRAIS DE FACTURATION', quantite: 1, montant_ht: 5 }],
    };
    const apres = lignesDe(repererFacture(args));
    const avant = lignesDe(repererFigee(args));
    const frais = apres.find((c) => c.position === 2);
    assert.equal(rangeeDe(frais), 2, 'même rangée');
    assert.ok(Math.abs(frais.x + frais.largeur - (BORD(1) + 0.12)) < 0.0002, 'le cadre s\'arrête au montant');
    assert.ok(avant.find((c) => c.position === 2).largeur > frais.largeur, 'avant : toute la rangée');
    assert.deepEqual(apres.find((c) => c.position === 1), avant.find((c) => c.position === 1), 'la ligne normale (colonne de code TVA après le montant) ne bouge pas');
  });
  test('K7-1 le mode de règlement et le taux écrits à gauche (« Virement | TAUX | TVA 20 % | Frais de gestion | 5,00 ») : le cadre commence au libellé', () => {
    const args = { pages: [page('Fournisseur Exemple', 'Virement | TAUX | TVA 20 % | Frais de gestion | 5,00')], lignes: [{ position: 1, reference_fournisseur: null, designation: 'Frais de gestion', quantite: 1, montant_ht: 5 }] };
    const [c] = lignesDe(repererFacture(args));
    assert.ok(Math.abs(c.x - BORD(3)) < 0.0002, 'commence au libellé');
    assert.equal(rangeeDe(c), 1);
    // Sans mot de règlement ni de taux à gauche (un numéro de ligne, un code article) : rien n'est coupé.
    const normal = { pages: [page('Fournisseur Exemple', '12 | Frais de gestion | 5,00')], lignes: args.lignes };
    assert.deepEqual(lignesDe(repererFacture(normal)), lignesDe(repererFigee(normal)));
  });
  test('K7-1 inverses : « BOIS TRAITE » ou « Taux 20 » à gauche, colonne « TVA 20 % » à droite d\'une ligne normale : rien n\'est coupé (cadre identique à la copie figée)', () => {
    const chevron = [{ position: 1, reference_fournisseur: null, designation: 'CHEVRON SAPIN', quantite: 1, montant_ht: 100 }];
    for (const rangee of ['BOIS TRAITE CL4 | CHEVRON SAPIN | 100,00', '12 | Taux 20 | CHEVRON SAPIN | 100,00', 'CHEVRON SAPIN | 1 | 100,00 | TVA 20 %']) {
      const args = { pages: [page('Fournisseur Exemple', rangee)], lignes: chevron };
      const apres = lignesDe(repererFacture(args));
      assert.deepEqual(apres, lignesDe(repererFigee(args)), rangee);
    }
  });
  test('K7-2 aucun cadre n\'est resserré s\'il perdrait un caractère du montant : montant à milliers coupé (« 1 | 431,00 ») : la rangée entière, comme avant', () => {
    const args = { pages: [page('Fournisseur Exemple', 'FRAIS DE PORT | 1 | 431,00 | TOTAL HT = 1 431,00')], lignes: [{ position: 1, reference_fournisseur: null, designation: 'FRAIS DE PORT', quantite: 1, montant_ht: 1431 }] };
    assert.deepEqual(lignesDe(repererFacture(args)), lignesDe(repererFigee(args)));
  });
});

describe('K3 le libellé ou la référence ne sont pas écrits tels quels sur la rangée du montant', () => {
  const LIGNE_A = { position: 1, reference_fournisseur: null, designation: 'SABLE DE RIVIERE LAVE JAUNE', quantite: 2, montant_ht: 100 };
  test('K3-1 désignation lue plus longue que la rangée (fin imprimée sur la rangée d\'en dessous) : retrouvée par ses premiers mots ; avant : aucun cadre', () => {
    const args = { pages: [page('Fournisseur Exemple', 'SABLE DE RIVIERE | 2 | 50,00 | 100,00', 'LAVE JAUNE', 'Total HT | 100,00')], lignes: [LIGNE_A] };
    assert.equal(lignesDe(repererFigee(args)).length, 0);
    const [c] = lignesDe(repererFacture(args));
    assert.equal(rangeeDe(c), 1);
  });
  test('K3-1 inverse : deux rangées qui commencent pareil avec le même montant : aucun cadre ; fin absente de la rangée suivante : aucun cadre', () => {
    const deux = { pages: [page('Fournisseur Exemple', 'SABLE DE RIVIERE | 2 | 50,00 | 100,00', 'LAVE JAUNE', 'SABLE DE RIVIERE | 2 | 50,00 | 100,00', 'LAVE JAUNE')], lignes: [LIGNE_A] };
    assert.equal(lignesDe(repererFacture(deux)).length, 0);
    const sansFin = { pages: [page('Fournisseur Exemple', 'SABLE DE RIVIERE | 2 | 50,00 | 100,00', 'AUTRE TEXTE')], lignes: [LIGNE_A] };
    assert.equal(lignesDe(repererFacture(sansFin)).length, 0);
  });
  test('K3-1 inverses : une QUANTITÉ égale au HT ne suffit pas (le HT doit être le dernier décimal) ; une rangée suivante qui porte un prix n\'est pas une suite de libellé', () => {
    const quantite = { pages: [page('Fournisseur Exemple', 'SABLE DE RIVIERE | 100 | 2,50 | 250,00', 'LAVE JAUNE')], lignes: [LIGNE_A] };
    assert.equal(lignesDe(repererFacture(quantite)).length, 0, 'quantité 100 = HT 100 : aucun cadre sur la rangée à 250,00');
    const prix = { pages: [page('Fournisseur Exemple', 'SABLE DE RIVIERE | 2 | 50,00 | 100,00', 'LAVE JAUNE GRAVIER | 3 | 10,00 | 30,00')], lignes: [LIGNE_A] };
    assert.equal(lignesDe(repererFacture(prix)).length, 0, 'la rangée suivante porte des décimaux : aucun cadre');
  });
  test('K3 jamais au détriment d\'une autre ligne : la rangée d\'une ligne trouvée par les règles d\'avant garde son cadre ; une ligne K3 qui la voudrait aussi n\'en reçoit pas', () => {
    const args = {
      // La ligne 1 (mots dans un autre ordre) est trouvée à l'étape 2 par ses mots ; la ligne 2 voudrait la même rangée par K3-1. Premier jet de C2b : la ligne 1 perdait son cadre.
      pages: [page('Fournisseur Exemple', 'SABLE DE RIVIERE | 2 | 50,00 | 100,00', 'LAVE JAUNE', 'ART-002 | Article deux | 1 | 30,00 | 30,00')],
      lignes: [{ position: 1, reference_fournisseur: null, designation: 'RIVIERE SABLE', quantite: 2, montant_ht: 100 }, { ...LIGNE_A, position: 2 },
        { position: 3, reference_fournisseur: 'ART-002', designation: 'Article deux', quantite: 1, montant_ht: 30 }],
    };
    const avant = lignesDe(repererFigee(args));
    const apres = lignesDe(repererFacture(args));
    assert.ok(avant.some((c) => c.position === 1 && rangeeDe(c) === 1), 'la copie figée pose la ligne 1');
    for (const c of avant) assert.deepEqual(apres.find((x) => x.position === c.position), c, `ligne ${c.position}`);
    assert.ok(!apres.some((c) => c.position === 2 && rangeeDe(c) === 1), 'la ligne K3 ne prend pas la rangée de la ligne 1');
  });
  // Un abonnement : le titre de rubrique répète le montant de sa seule ligne ; la lecture a recomposé la désignation (l'énergie vient du titre, la période de la ligne).
  const TITRE = 'Abonnement énergie (HT) | Période | Prix unitaire HT | 40,00 € | Taux de TVA';
  const ABONNEMENT = { position: 1, reference_fournisseur: null, designation: 'Abonnement énergie du 01/03/2030 au 31/03/2030', quantite: 1, montant_ht: 40 };
  const poseesSur = (rangs, ...lignes) => lignesDe(repererFacture({ pages: [page('Fournisseur Exemple', ...rangs)], lignes })).map((c) => [c.position, rangeeDe(c)]);
  test('K3-6 désignation recomposée : la rangée est retrouvée par sa période et son montant, jamais le titre de rubrique qui répète le montant ; avant : aucun cadre', () => {
    const rangs = [TITRE, 'Abonnement | du 01/03/2030 au 31/03/2030 | 40,00 €/mois | 40,00 € | 20,00 %', 'Consommation (HT) | Période | Prix unitaire HT | 60,00 € | Taux de TVA', 'Energie Période unique | du 11/02/2030 au 10/03/2030 | 300 kWh | 20,000 c€/kWh | 60,00 € | 20,00 %'];
    const conso = { position: 2, reference_fournisseur: null, designation: 'Consommation énergie, période du 11/02/2030 au 10/03/2030 (option de base)', quantite: 300, montant_ht: 60 };
    assert.equal(lignesDe(repererFigee({ pages: [page('Fournisseur Exemple', ...rangs)], lignes: [ABONNEMENT, conso] })).length, 0);
    assert.deepEqual(poseesSur(rangs, ABONNEMENT, conso), [[1, 2], [2, 4]]);
  });
  test('K3-6 inverses : le titre seul, une autre période, un autre montant, une date en plus, aucun mot en commun, ou deux rangées qui conviennent : aucun cadre', () => {
    const cas = {
      'le titre seul': [TITRE],
      'une autre période': [TITRE, 'Abonnement | du 01/02/2030 au 28/02/2030 | 40,00 € | 20,00 %'],
      'un autre montant': [TITRE, 'Abonnement | du 01/03/2030 au 31/03/2030 | 40,00 €/mois | 80,00 € | 20,00 %'],
      'une date en plus': ['Abonnement | du 01/03/2030 au 31/03/2030 | payé le 05/04/2030 | 40,00 €'],
      'aucun mot en commun': ['Location | du 01/03/2030 au 31/03/2030 | 40,00 €'],
      'un total': ['Total abonnement | du 01/03/2030 au 31/03/2030 | 40,00 €'],
      'deux rangées': ['Abonnement | du 01/03/2030 au 31/03/2030 | 40,00 €', 'Abonnement secours | du 01/03/2030 au 31/03/2030 | 40,00 €'],
    };
    for (const [nom, rangs] of Object.entries(cas)) assert.deepEqual(poseesSur(rangs, ABONNEMENT), [], nom);
  });
  test('K3-6 deux lignes lues qui veulent la même rangée : aucune des deux n\'a de cadre', () => {
    const jumelle = { ...ABONNEMENT, position: 2, designation: 'Abonnement secours du 01/03/2030 au 31/03/2030' };
    assert.deepEqual(poseesSur(['Abonnement | du 01/03/2030 au 31/03/2030 | 40,00 €'], ABONNEMENT, jumelle), []);
  });
  test('K3-7 remarque chiffrée entre parenthèses : le nombre imprimé départage deux rangées de même libellé ; nombre absent de la rangée ou libellé différent : aucun cadre', () => {
    const rangs = ['Contribution Exemple | du 01/03/2030 au 31/03/2030 | 10,00 | 15,00 % | 1,50 €', 'Contribution Exemple | du 01/03/2030 au 31/03/2030 | 20,00 | 15,00 % | 3,00 €'];
    const l = (designation, montant_ht) => ({ position: 1, reference_fournisseur: null, designation, quantite: null, montant_ht });
    assert.deepEqual(poseesSur(rangs, l('Contribution Exemple (assiette 10,00)', 1.5)), [[1, 1]]);
    assert.deepEqual(poseesSur(rangs, l('Contribution Exemple (taux 15,00 % sur assiette 20,00 €)', 3)), [[1, 2]]);
    assert.deepEqual(poseesSur(rangs, l('Contribution Exemple (assiette 12,00)', 1.5)), [], 'le nombre dit n\'est pas imprimé');
    assert.deepEqual(poseesSur(rangs, l('Contribution Exemple (assiette 1,50)', 1.5)), [], 'le montant lui-même ne prouve rien');
    assert.deepEqual(poseesSur(rangs, l('Contribution Exemple transport (assiette 10,00)', 1.5)), [], 'libellé différent');
    assert.deepEqual(poseesSur([rangs[0], rangs[0]], l('Contribution Exemple (assiette 10,00)', 1.5)), [], 'deux rangées');
  });
  test('K3-2 référence dans la 3e case (« date | n° de bon | RÉFÉRENCE | libellé ») : retrouvée si UNE seule rangée la porte avec le montant ; avant : aucun cadre', () => {
    const l = { position: 1, reference_fournisseur: '700.1A2', designation: 'BLOC ESSAI 10X10X10', quantite: 100, montant_ht: 100 };
    const args = { pages: [page('Fournisseur Exemple', '01.02 | 4321 | 700.1A2 | BLOC ESSAI | 10X10X10 | 100 | 1,00 | 100,00')], lignes: [l] };
    assert.equal(lignesDe(repererFigee(args)).length, 0);
    assert.equal(rangeeDe(lignesDe(repererFacture(args))[0]), 1);
    const deux = { pages: [page('Fournisseur Exemple', '01.02 | 4321 | 700.1A2 | BLOC | 100,00', '02.02 | 4322 | 700.1A2 | BLOC | 100,00')], lignes: [l] };
    assert.equal(lignesDe(repererFacture(deux)).length, 0, 'deux rangées : aucun cadre');
    const quantite = { pages: [page('Fournisseur Exemple', '01.02 | 4321 | 700.1A2 | BLOC | 100 | 2,50 | 250,00')], lignes: [l] };
    assert.equal(lignesDe(repererFacture(quantite)).length, 0, 'une quantité égale au HT ne suffit pas : le HT doit être le dernier décimal');
  });
  test('K3-2 jamais une référence courte, sans chiffre, une date ou le numéro d\'un bon', () => {
    for (const ref of ['A12', 'ABCDEF', '15.06']) {
      const args = { pages: [page('Fournisseur Exemple', `01.01 | 4321 | ${ref} | BLOC | 100,00`)], lignes: [{ position: 1, reference_fournisseur: ref, designation: 'Libellé introuvable', quantite: 1, montant_ht: 100 }] };
      assert.equal(lignesDe(repererFacture(args)).length, 0, ref);
    }
    const bon = { pages: [page('Fournisseur Exemple', '01.01 | 4321 | BL-12345 | BLOC | 100,00')], lignes: [{ position: 1, reference_fournisseur: 'BL-12345', designation: 'Libellé introuvable', quantite: 1, montant_ht: 100 }], bons: [{ numero: 'BL-12345' }] };
    assert.equal(lignesDe(repererFacture(bon)).length, 0, 'le numéro d\'un bon n\'est pas une référence');
  });
  test('K3-4 une éco-contribution ne reçoit jamais de cadre par ces nouveaux départages', () => {
    const args = { pages: [page('Fournisseur Exemple', 'ECO CONTRIBUTION MOBILIER | 1 | 2,00', 'ARTICLE ESSAI', '01.01 | 4321 | ECO-12345 | X | 2,00')],
      lignes: [{ position: 1, reference_fournisseur: 'ECO-12345', designation: 'ECO CONTRIBUTION MOBILIER ARTICLE ESSAI', quantite: 1, montant_ht: 2 }] };
    assert.equal(lignesDe(repererFacture(args)).length, 0);
  });
});

describe('C2b garde-fous', () => {
  test('cas vide : aucune page, aucune ligne : aucun cadre, sans erreur', () => {
    assert.deepEqual(repererFacture({ pages: [], lignes: [] }), []);
    assert.deepEqual(repererFacture({ pages: [page('Fournisseur Exemple')], lignes: [] }), []);
  });
  test('cas d\'erreur : morceaux sans cadre ou désignation illisible : aucune erreur, aucun cadre en plus, les cadres d\'avant gardés', () => {
    const casse = page('Fournisseur Exemple', 'FRAIS DE FACTURATION | 5,00 | TOTAL HT = 105,00');
    casse[1][2].cadre = null;
    const args = { pages: [casse], lignes: [{ position: 1, reference_fournisseur: null, designation: 'FRAIS DE FACTURATION', quantite: 1, montant_ht: 5 }] };
    assert.deepEqual(lignesDe(repererFacture(args)), lignesDe(repererFigee(args)));
    const bizarre = { pages: [page('Fournisseur Exemple', 'ART-001 | Article | 100,00')], lignes: [{ position: 1, reference_fournisseur: { x: 1 }, designation: 12, quantite: 1, montant_ht: 'abc' }] };
    assert.doesNotThrow(() => repererFacture(bizarre));
  });
  test('aucun cadre de la copie figée ne change de rangée ni ne disparaît sur un banc de lignes normales', () => {
    const args = {
      pages: [page('Fournisseur Exemple', 'ART-001 | Article un | 1 | 100,00 | 100,00', 'ART-002 | Article deux | 2 | 50,00 | 100,00 | 1', '3 | ART-003 | Article trois | 25,00')],
      lignes: [{ position: 1, reference_fournisseur: 'ART-001', designation: 'Article un', quantite: 1, montant_ht: 100 }, { position: 2, reference_fournisseur: 'ART-002', designation: 'Article deux', quantite: 2, montant_ht: 100 },
        { position: 3, reference_fournisseur: 'ART-003', designation: 'Article trois', quantite: 1, montant_ht: 25 }],
    };
    assert.deepEqual(lignesDe(repererFacture(args)), lignesDe(repererFigee(args)));
  });
});
