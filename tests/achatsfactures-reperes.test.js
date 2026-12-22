// Module Achats (factures), PR 12c-1 : les REPÈRES de la lecture des factures (où est écrite chaque ligne lue, chaque numéro de BL, la ligne du chantier), partie BASE ET SERVEUR (rien de visible).
// Un vrai PDF fabriqué (tests/_factures-reperage-pdf.js), la vraie lecture avec positions, la vraie règle de recherche ; la base est simulée par des requêtes reconnues (la vraie base est jouée par
// outils/base/tests/127_factures_reperes.sql). Données INVENTÉES, aucun réseau, aucune IA.
// Numéros = ceux du brief 12c : 12c.1 écriture à la lecture, 12c.2 bl et chantier, 12c.3 un seul cadre, 12c.9 remplacement, 12c.10 droits et secret, 12c.12 sans migration, 12c.13 rattrapage,
// 12c.14 inchangé, 12c.15 cas limites du PDF, 12c.18 moteur n8n, 12c.19 pas de faux cadre, 12c.21 refus.
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { lirePdf, rangsDePage, PAGES_LECTURE_MAX } from '../functions/src/base/lecture-factures/pdf.js';
import { rangeesAvecPositions } from '../functions/src/base/pdf-positions.js';
import { rangeesAvecPositions as rangeesBalance } from '../functions/src/base/previsionnel-balance-pdf.js';
import { repererFacture as repererAvecNumero, lectureQuiColle, tauxDeLaFacture } from '../functions/src/base/lecture-factures/reperes.js';
import { lectureQuiColle as lectureQuiCollePage } from '../js/modules/achatsfactures/lignes-facture.js';
import { lectureQuiColle as lectureQuiColleAssistant } from '../functions/src/base/assistant-achats.js';
import { bonsDesLignes } from '../functions/src/base/lecture-factures/bons-livraison.js';
import { noterReperesFacture, reperesDeLaLecture, facturesReperesInstalles, SQL_REPERES, REPERES_FACTURES_MAX, SQL_AUTRES_NUMEROS, autresNumerosDuFichier } from '../functions/src/base/factures-reperes.js';
import { pdf as pdfEssai } from './_pdf-essai.js';
import { creerServiceRattrapageReperesFactures, SQL_FACTURE_ET_SCAN, ACTION_RATTRAPER_REPERES_FACTURES, PREFIXE_RATTRAPAGE_REPERES } from '../functions/src/base/factures-reperes-rattrapage.js';
import { relireFacture } from '../functions/src/base/relecture-facture.js';
import { relireAFond } from '../functions/src/base/relecture-fond.js';
import { creerServiceLecture } from '../functions/src/base/lecture-courrier.js';
import { pdfDeRangees, ligne, texte, hautFraction } from './_factures-reperage-pdf.js';
import { repererFactureAvant } from './_reperes-main-ref.js';

// Ce fichier prouve les cadres des LIGNES, des BONS et des CHANTIERS. Depuis le 20/12/2026 le module rend en plus, en dernier, le cadre du numéro de la facture (nature « facture », prouvé dans
// achatsfactures-reperes-numero.test.js) : il est mis de côté ici, pour que chaque test d'avant continue de dire exactement ce qu'il disait (mêmes cadres, mêmes comptes, sur les mêmes jeux).
const repererFacture = (args) => repererAvecNumero(args).filter((c) => c.nature !== 'facture');
const FACTURE = '22222222-2222-4222-8222-222222222222';
const ADMIN = 'administrateur@exemple.test';
const racine = new URL('..', import.meta.url);

/** Les lignes d'une facture A : deux lignes dans le bon 100201 (chantier CH-45), une dans le bon 100202 (chantier CH-77 écrit dans la même rangée que l'en-tête). */
function factureA({ doublon = false } = {}) {
  const page1 = [
    texte(780, 'Facture FA-127-001 Fournisseur 1'),
    texte(700, 'BL n° 100201 du 05/11/2032'),
    texte(685, 'Chantier CH-45'),
    ligne(660, 'REF-A1', 'Tube cuivre 16 mm', '10', '600,00'),
    ligne(640, 'REF-A2', 'Raccord laiton', '4', '300,00'),
    texte(560, 'BL n° 100202 du 06/11/2032 CH-77'),
    ligne(540, 'REF-B1', 'Vis inox', '2', '150,00'),
    ...(doublon ? [ligne(400, 'REF-A1', 'Tube cuivre 16 mm', '10', '600,00')] : []),
    [{ x: 40, y: 500, t: 'TOTAL HT' }, { x: 480, y: 500, t: '1050,00' }],
  ];
  return pdfDeRangees([page1]);
}
const LIGNES_A = [
  { position: 1, reference_fournisseur: 'REF-A1', designation: 'Tube cuivre 16 mm', quantite: 10, montant_ht: 600 },
  { position: 2, reference_fournisseur: 'REF-A2', designation: 'Raccord laiton', quantite: 4, montant_ht: 300 },
  { position: 3, reference_fournisseur: 'REF-B1', designation: 'Vis inox', quantite: 2, montant_ht: 150 },
];
const BONS_A = [
  { type: 'BL', numero: '100201', date: '2032-11-05', commande: null, chantier: 'CH-45', premiere_ligne: 1, derniere_ligne: 2 },
  { type: 'BL', numero: '100202', date: '2032-11-06', commande: null, chantier: 'CH-77', premiere_ligne: 3, derniere_ligne: 3 },
];
const EXTRACTION_A = { bons: BONS_A, lignes_lues: [600, 300, 150] };
const pagesDe = async (octets) => (await lirePdf(octets, { positions: true })).pages_positionnees;
const parNature = (liste, nature) => liste.filter((r) => r.nature === nature);
const dansLaPage = (r) => r.x >= 0 && r.y >= 0 && r.largeur > 0 && r.hauteur > 0 && r.x + r.largeur <= 1 + 1e-9 && r.y + r.hauteur <= 1 + 1e-9;
const proche = (a, b, t = 0.02) => Math.abs(a - b) <= t;

/** Une page à la main : chaque rangée = des morceaux { t, cadre }. `cadre` posé à la hauteur `y` (fraction), colonne `x`. */
const morceau = (t, y, x = 0.1, { sansCadre = false } = {}) => ({ t, x: 0, y: 0, w: 0, h: 8, ...(sansCadre ? {} : { cadre: { x, y, l: 0.08, h: 0.012 } }) });
const rangee = (y, ...textes) => textes.map((t, i) => morceau(t, y, 0.1 + 0.2 * i));
const ligneRef = (position, ref, montant, extra = {}) => ({ position, reference_fournisseur: ref, designation: 'Désignation inventée', quantite: 4, montant_ht: montant, ...extra });

describe('12c.2 les lignes, le BL et le chantier retrouvés sur un vrai PDF', () => {
  test('un cadre par ligne, par numéro de BL, par chantier (fractions de la page, rien hors de la page)', async () => {
    const pages = await pagesDe(factureA());
    const liste = repererFacture({ pages, lignes: LIGNES_A, bons: BONS_A, extraction: EXTRACTION_A });
    assert.equal(parNature(liste, 'ligne').length, 3);
    assert.deepEqual(parNature(liste, 'bl').map((r) => r.position), [1, 3]);
    assert.deepEqual(parNature(liste, 'chantier').map((r) => r.position), [1, 3]);
    assert.ok(liste.every(dansLaPage), 'tous les cadres tiennent dans la page');
    assert.ok(liste.every((r) => r.page === 1));
    const ligne1 = parNature(liste, 'ligne').find((r) => r.position === 1);
    assert.ok(proche(ligne1.y + ligne1.hauteur / 2, hautFraction(663), 0.015), `la ligne 1 est à la hauteur de sa rangée (${ligne1.y})`);
    assert.ok(ligne1.x < 0.1 && ligne1.x + ligne1.largeur > 0.8, 'le cadre couvre toute la rangée');
    const bl1 = parNature(liste, 'bl').find((r) => r.position === 1);
    assert.ok(proche(bl1.y + bl1.hauteur / 2, hautFraction(703), 0.015), 'le BL est sur sa rangée d\'en-tête');
    const chantier1 = parNature(liste, 'chantier').find((r) => r.position === 1);
    assert.ok(proche(chantier1.y + chantier1.hauteur / 2, hautFraction(688), 0.015), 'le chantier est sur sa propre rangée');
    // BL et chantier écrits dans la même rangée : le même cadre, deux repères de natures différentes.
    const bl3 = parNature(liste, 'bl').find((r) => r.position === 3), chantier3 = parNature(liste, 'chantier').find((r) => r.position === 3);
    assert.deepEqual({ ...bl3, nature: null }, { ...chantier3, nature: null });
  });
  test('les repères ne contiennent que des positions : jamais un texte de la facture', async () => {
    const liste = repererFacture({ pages: await pagesDe(factureA()), lignes: LIGNES_A, bons: BONS_A, extraction: EXTRACTION_A });
    for (const r of liste) assert.deepEqual(Object.keys(r).sort(), ['hauteur', 'largeur', 'nature', 'page', 'position', 'x', 'y']);
    assert.ok(!/REF-|Tube|CH-45|100201/.test(JSON.stringify(liste)));
  });
  test('12c.14 les repères d\'un bon sont ceux que la lecture du texte a trouvés (même règle que bonsDesLignes)', async () => {
    const lu = await lirePdf(factureA(), { positions: true });
    const { bons } = bonsDesLignes({ lignes: LIGNES_A, rangs: lu.rangs.flat(), numeroFacture: 'FA-127-001' });
    assert.deepEqual(bons.map((b) => [b.numero, b.premiere_ligne, b.derniere_ligne]), [['100201', 1, 2], ['100202', 3, 3]]);
  });
});

describe('12c.3 un seul cadre, jamais deviné', () => {
  test('une référence écrite deux fois avec le même montant : aucun cadre pour cette ligne (rien ne départage)', async () => {
    const liste = repererFacture({ pages: await pagesDe(factureA({ doublon: true })), lignes: [LIGNES_A[0]] });
    assert.deepEqual(parNature(liste, 'ligne'), []);
  });
  test('la même référence écrite deux fois (rangées identiques), la ligne étant la première de la facture : l\'ordre des lignes la place sur la première rangée (correctif O, facture prouvée seule dans le PDF)', async () => {
    const pages = [[rangee(0.05, 'Facture n° 1002 du 05/11/2032'), rangee(0.2, 'REF-A1', 'Tube cuivre 16 mm', '10', '600,00'), rangee(0.3, 'REF-A2', 'Raccord laiton', '4', '300,00'), rangee(0.4, 'REF-B1', 'Vis inox', '2', '150,00'), rangee(0.5, 'REF-A1', 'Tube cuivre 16 mm', '10', '600,00')]];
    const liste = repererFacture({ pages, lignes: LIGNES_A, numero: '1002' });
    assert.deepEqual(parNature(liste, 'ligne').map((r) => r.position).sort(), [1, 2, 3]);
    assert.ok(proche(parNature(liste, 'ligne').find((r) => r.position === 1).y, 0.2, 0.01), 'sur la rangée du haut, pas celle du bas');
    assert.deepEqual(parNature(repererFacture({ pages, lignes: LIGNES_A }), 'ligne').map((r) => r.position).sort(), [2, 3], 'sans numéro de facture, O est coupé');
  });
  test('un numéro de BL écrit deux fois dans le PDF : aucun repère de BL ni de chantier pour ce bon', () => {
    const pages = [[rangee(0.1, 'BL n° 100201 du 05/11/2032'), rangee(0.2, 'REF-1', '600,00'), rangee(0.3, 'BL n° 100201 du 05/11/2032')]];
    const liste = repererFacture({ pages, lignes: [ligneRef(1, 'REF-1', 600)], bons: [{ numero: '100201', chantier: null, premiere_ligne: 1, derniere_ligne: 1 }], extraction: { lignes_lues: [600] } });
    assert.deepEqual(parNature(liste, 'bl'), []);
    assert.equal(parNature(liste, 'ligne').length, 1);
  });
  test('un chantier écrit deux fois dans le bloc du bon : aucun repère de chantier', () => {
    const pages = [[rangee(0.1, 'BL n° 100201 du 05/11/2032'), rangee(0.15, 'Chantier CH-45'), rangee(0.2, 'Chantier CH-45'), rangee(0.3, 'REF-1', '600,00')]];
    const liste = repererFacture({ pages, lignes: [ligneRef(1, 'REF-1', 600)], bons: [{ numero: '100201', chantier: 'CH-45', premiere_ligne: 1, derniere_ligne: 1 }], extraction: { lignes_lues: [600] } });
    assert.deepEqual(parNature(liste, 'chantier'), []);
    assert.equal(parNature(liste, 'bl').length, 1);
  });
  test('un chantier écrit dans un AUTRE bloc que celui du bon : aucun repère de chantier', () => {
    const pages = [[rangee(0.1, 'BL n° 100201 du 05/11/2032'), rangee(0.2, 'REF-1', '600,00'), rangee(0.3, 'BL n° 100202 du 06/11/2032'), rangee(0.4, 'Chantier CH-45')]];
    const liste = repererFacture({ pages, lignes: [ligneRef(1, 'REF-1', 600)], bons: [{ numero: '100201', chantier: 'CH-45', premiere_ligne: 1, derniere_ligne: 1 }], extraction: { lignes_lues: [600] } });
    assert.deepEqual(parNature(liste, 'chantier'), []);
  });
});

describe('12c.19 un faux cadre est pire que pas de cadre', () => {
  const un = (rangees, ligneLue) => repererFacture({ pages: [rangees], lignes: [ligneLue] });
  test('la référence est la première cellule ET la rangée porte le montant HT de la ligne', () => {
    assert.equal(un([rangee(0.2, 'REF-1', '600,00')], ligneRef(1, 'REF-1', 600)).length, 1);
    assert.equal(un([rangee(0.2, 'REF-1', '601,00')], ligneRef(1, 'REF-1', 600)).length, 0, 'autre montant : rien');
    assert.equal(un([rangee(0.2, 'Désignation', 'REF-1', '600,00')], ligneRef(1, 'REF-1', 600)).length, 0, 'la référence n\'est pas la première cellule : rien');
  });
  describe('numéro de ligne avant la référence', () => {
    const R = '0123456789';
    const rg = (num, ref, ...suite) => rangee(0.2, num, ref, ...suite);
    const L = (pos, montant, extra = {}) => ligneRef(pos, R, montant, extra);
    test('« 1 | réf | quantités | montant » : retrouvée', () => {
      const r = repererFacture({ pages: [[rangee(0.2, '1', R, '961', '20', '40', '9,76', '1', '390,40')]], lignes: [L(1, 390.4)] });
      assert.equal(r.length, 1);
    });
    test('même référence sur deux lignes, montants différents : chacune sur sa rangée', () => {
      const pages = [[rangee(0.2, '1', R, '115,80'), rangee(0.4, '2', R, '48,25')]];
      const r = repererFacture({ pages, lignes: [L(1, 115.8), L(2, 48.25)] });
      assert.equal(r.length, 2);
      const y = (pos) => r.find((x) => x.position === pos).y;
      assert.ok(y(1) < y(2));
    });
    test('même référence et même montant sur UNE ligne seule pour deux rangées : aucun repère', () => {
      const pages = [[rangee(0.2, '1', R, '115,80'), rangee(0.4, '2', R, '115,80')]];
      assert.equal(repererFacture({ pages, lignes: [L(1, 115.8)] }).length, 0);
    });
    test('même référence et même montant sur deux lignes et deux rangées de numéros différents : pas de jumelles, aucun repère', () => {
      const pages = [[rangee(0.05, 'Facture n° 1002 du 05/11/2032'), rangee(0.2, '1', R, '115,80'), rangee(0.4, '2', R, '115,80')]];
      assert.equal(repererFacture({ pages, lignes: [L(1, 115.8), L(2, 115.8)], numero: '1002' }).length, 0);
    });
    test('première cellule non entière (« AB12 ») : aucun repère', () => {
      assert.equal(repererFacture({ pages: [[rg('AB12', R, '390,40')]], lignes: [L(1, 390.4)] }).length, 0);
    });
    test('première cellule à 4 chiffres : aucun repère', () => {
      assert.equal(repererFacture({ pages: [[rg('1234', R, '390,40')]], lignes: [L(1, 390.4)] }).length, 0);
    });
    test('une rangée visée aussi par une autre ligne (par désignation) : aucun faux cadre', () => {
      const pages = [[rangee(0.2, '1', R, 'Vis inox', '390,40')]];
      const autre = { position: 2, reference_fournisseur: null, designation: 'Vis inox', quantite: 1, montant_ht: 390.4 };
      assert.equal(repererFacture({ pages, lignes: [L(1, 390.4), autre] }).length, 0);
    });
    test('le numéro de ligne ne sert pas de preuve du montant : « 5 | réf | 3 | 48,25 » pour un montant 5', () => {
      assert.equal(repererFacture({ pages: [[rangee(0.2, '5', R, '3', '48,25')]], lignes: [L(1, 5)] }).length, 0);
      assert.equal(repererFacture({ pages: [[rangee(0.2, '5', R, '3', '48,25')]], lignes: [L(1, 48.25)] }).length, 1);
    });
    test('le numéro de ligne ne sert pas de preuve de la quantité (ligne sans montant)', () => {
      assert.equal(repererFacture({ pages: [[rangee(0.2, '4', R, '12')]], lignes: [L(1, null, { quantite: 4 })] }).length, 0);
      assert.equal(repererFacture({ pages: [[rangee(0.2, '4', R, '12')]], lignes: [L(1, null, { quantite: 12 })] }).length, 1);
    });
    test('numéro de ligne égal au montant d\'une autre rangée de même référence : pas de faux cadre', () => {
      const pages = [[rangee(0.2, '5', R, '48,25'), rangee(0.4, '6', R, '9,00')]];
      const r = repererFacture({ pages, lignes: [L(1, 5), L(2, 9)] });
      assert.deepEqual(r.map((x) => x.position), [2]);
    });
    test('référence toute en chiffres : égalité stricte en 2e cellule (« 100 » n\'est pas le prix « 100,00 »)', () => {
      assert.equal(repererFacture({ pages: [[rangee(0.2, '1', '100,00', '250,00')]], lignes: [ligneRef(1, '100', 250)] }).length, 0);
      assert.equal(repererFacture({ pages: [[rangee(0.2, '1', '100', '250,00')]], lignes: [ligneRef(1, '100', 250)] }).length, 1);
    });
    test('référence avec lettres : « AB12 » et « AB12-300 » de même montant, deux rangées : ambigu, aucun cadre', () => {
      const pages = [[rangee(0.2, '1', 'AB12', '100,00'), rangee(0.4, '2', 'AB12-300', '100,00')]];
      assert.equal(repererFacture({ pages, lignes: [ligneRef(1, 'AB12', 100)] }).length, 0);
    });
    test('forme du numéro de ligne : « 1. » et « 001 » (3 chiffres au plus) acceptés ; « 20% », « (3) », « -5 » refusés', () => {
      for (const ok of ['1', '12', '3.', '001']) assert.equal(repererFacture({ pages: [[rg(ok, R, '390,40')]], lignes: [L(1, 390.4)] }).length, 1, ok);
      for (const non of ['20%', '(3)', '-5']) assert.equal(repererFacture({ pages: [[rg(non, R, '390,40')]], lignes: [L(1, 390.4)] }).length, 0, non);
    });
    test('sur un vrai PDF : le lecteur sépare le numéro de ligne et la référence en deux morceaux', async () => {
      const octets = pdfDeRangees([[
        [{ x: 40, y: 660, t: '1' }, { x: 70, y: 660, t: R }, { x: 330, y: 660, t: '4' }, { x: 480, y: 660, t: '390,40' }],
      ]]);
      const pages = await pagesDe(octets);
      assert.deepEqual(pages[0][0].map((m) => m.t), ['1', R, '4', '390,40']);
      assert.equal(repererFacture({ pages, lignes: [L(1, 390.4)] }).length, 1);
    });
    test('régression : référence en première cellule', () => {
      assert.equal(repererFacture({ pages: [[rg(R, '390,40')]], lignes: [L(1, 390.4)] }).length, 1);
    });
  });
  test('à défaut de montant, la quantité, seulement avec une référence ; jamais la quantité si le montant existe', () => {
    assert.equal(un([rangee(0.2, 'REF-1', '4')], ligneRef(1, 'REF-1', null)).length, 1);
    assert.equal(un([rangee(0.2, 'REF-1', '4')], ligneRef(1, 'REF-1', 600)).length, 0, 'montant connu, seule la quantité correspond : rien');
    assert.equal(un([rangee(0.2, 'Tube cuivre 16', '4')], { position: 1, reference_fournisseur: null, designation: 'Tube cuivre 16', quantite: 4, montant_ht: null }).length, 0, 'sans référence, jamais la quantité seule');
  });
  test('sans référence : la désignation (6 caractères au moins) ET le montant', () => {
    const l = { position: 1, reference_fournisseur: null, designation: 'Tube cuivre 16 mm', quantite: 1, montant_ht: 600 };
    assert.equal(un([rangee(0.2, 'Tube cuivre 16 mm', '600,00')], l).length, 1);
    assert.equal(un([rangee(0.2, 'Tube cuivre 16 mm', '700,00')], l).length, 0);
    assert.equal(un([rangee(0.2, 'Tube', '600,00')], { ...l, designation: 'Tube' }).length, 0, 'désignation trop courte');
  });
  test('préfixe code (« ABC1 : ») : retrouvé sur le PDF imprimé sans le préfixe ; deux rangées identiques : aucun repère ; désignation absente : aucun repère', () => {
    const l = { position: 1, reference_fournisseur: null, designation: 'ABC1 : Honoraires comptables mensuels', quantite: 1, montant_ht: 600 };
    assert.equal(un([rangee(0.2, 'Honoraires comptables mensuels', '600,00')], l).length, 1);
    assert.equal(un([rangee(0.2, 'ABC1 : Honoraires comptables mensuels', '600,00')], l).length, 1, 'préfixe imprimé aussi : comme avant');
    assert.equal(un([rangee(0.2, 'Honoraires comptables mensuels', '600,00')], { ...l, designation: 'XY ZZ : Honoraires comptables mensuels' }).length, 1);
    assert.equal(un([rangee(0.2, 'Honoraires comptables mensuels', '600,00'), rangee(0.4, 'Honoraires comptables mensuels', '600,00')], l).length, 0, 'deux rangées : aucun repère');
    assert.equal(un([rangee(0.2, 'Autre prestation de conseil', '600,00')], l).length, 0, 'désignation absente');
    assert.equal(un([rangee(0.2, 'Vis inox', '600,00')], { ...l, designation: 'A : Vis' }).length, 0, 'le reste du préfixe retiré fait moins de 6 caractères : jamais');
    assert.equal(un([rangee(0.2, 'Honoraires comptables mensuels', '600,00')], { ...l, designation: 'ABC1: Honoraires comptables mensuels' }).length, 0, 'deux-points collé au code : pas un préfixe, rien n\'est retiré');
  });
  test('une rangée qui convient à deux lignes : aucune des deux n\'a de repère (désignation et référence)', () => {
    const deux = [
      { position: 1, reference_fournisseur: null, designation: 'LOT 1 : Fourniture et pose', quantite: 1, montant_ht: 600 },
      { position: 2, reference_fournisseur: null, designation: 'LOT 2 : Fourniture et pose', quantite: 1, montant_ht: 600 },
    ];
    const seule = [[rangee(0.2, 'Fourniture et pose', '600,00')]];
    assert.equal(repererFacture({ pages: seule, lignes: deux }).length, 0);
    const refs = deux.map((x) => ({ ...x, reference_fournisseur: 'REF-9' }));
    assert.equal(repererFacture({ pages: [[rangee(0.2, 'REF-9', 'Fourniture', '600,00')]], lignes: refs }).length, 0, 'même règle avec une référence');
    // une ligne qui a sa propre rangée garde son repère
    const ok = repererFacture({ pages: [[rangee(0.2, 'Fourniture et pose lot 1', '600,00'), rangee(0.4, 'Autre prestation', '90,00')]], lignes: [{ ...deux[0], designation: 'Fourniture et pose lot 1' }, { position: 2, reference_fournisseur: null, designation: 'Autre prestation', quantite: 1, montant_ht: 90 }] });
    assert.deepEqual(ok.map((r) => r.position).sort(), [1, 2]);
  });
  test('repli TTC : seulement si le HT ne trouve rien, taux 5,5 / 10 / 20 % de la facture, désignation exigée, une seule rangée', () => {
    const l = { position: 1, reference_fournisseur: null, designation: 'ABC1 : Honoraires comptables mensuels', quantite: 1, montant_ht: 600 };
    const ext = (ht, tva, ttc = ht + tva) => ({ montant_ht: ht, montant_tva: tva, montant_ttc: ttc });
    const avec = (rangs, extraction, ligne = l) => repererFacture({ pages: [rangs], lignes: [ligne], bons: [], extraction });
    const ttc = [rangee(0.2, 'Honoraires comptables mensuels', '720,00')];
    assert.equal(avec(ttc, ext(1000, 200)).length, 1, 'TTC à 20 %');
    assert.equal(avec([rangee(0.2, 'Honoraires comptables mensuels', '660,00')], ext(1000, 100)).length, 1, 'TTC à 10 %');
    assert.equal(avec([rangee(0.2, 'Honoraires comptables mensuels', '633,00')], ext(1000, 55)).length, 1, 'TTC à 5,5 %');
    assert.equal(avec(ttc, ext(1000, 150)).length, 0, 'taux de 15 % : aucun repli');
    assert.equal(avec(ttc, { montant_ht: null, montant_tva: null }).length, 0, 'taux inconnu : aucun repli');
    assert.equal(avec(ttc, null).length, 0, 'sans extraction : aucun repli');
    assert.equal(avec(ttc, { montant_ht: 1000, montant_tva: 200 }).length, 0, 'sans TTC de facture et sans taux de ligne : aucun repli');
    assert.equal(avec([rangee(0.2, 'Honoraires comptables mensuels', '720,00'), rangee(0.4, 'Honoraires comptables mensuels', '720,00')], ext(1000, 200)).length, 0, 'deux rangées TTC : aucun repère');
    assert.equal(avec([rangee(0.2, 'Honoraires comptables mensuels', '600,00'), rangee(0.4, 'Honoraires comptables mensuels', '600,00'), ...ttc], ext(1000, 200)).length, 0, 'HT ambigu : jamais le TTC pour départager');
    assert.equal(avec([rangee(0.2, 'Autre prestation de conseil', '720,00')], ext(1000, 200)).length, 0, 'désignation absente');
    // Avec une référence : jamais de repli TTC
    assert.equal(avec([rangee(0.2, 'REF-7', 'Honoraires comptables mensuels', '720,00')], ext(1000, 200), { ...l, reference_fournisseur: 'REF-7' }).length, 0, 'ligne avec référence : pas de repli TTC');
  });
  test('repli TTC : le TTC calculé est le montant HT d\'une autre ligne, ou un prix unitaire au milieu de la rangée : aucun repère', () => {
    const ext = { montant_ht: 1000, montant_tva: 200, montant_ttc: 1200 };
    const deux = [
      { position: 1, reference_fournisseur: null, designation: 'Honoraires', quantite: 1, montant_ht: 600 },
      { position: 2, reference_fournisseur: null, designation: 'Honoraires exceptionnels', quantite: 1, montant_ht: 720 },
    ];
    // (b) la désignation de la 1re est dans la rangée de la 2de, qui porte 720 = TTC de la 1re = HT de la 2de
    const b = repererFacture({ pages: [[rangee(0.2, 'Honoraires', '600,00'), rangee(0.4, 'Honoraires exceptionnels', '720,00')]], lignes: deux, extraction: ext });
    assert.deepEqual(b.map((r) => r.position), [1, 2], 'chacune garde sa propre rangée (HT trouvé)');
    const b2 = repererFacture({ pages: [[rangee(0.4, 'Honoraires exceptionnels', '720,00')]], lignes: deux, extraction: ext });
    assert.ok(!b2.some((r) => r.position === 1), 'la 1re n\'a pas de repère par TTC sur la rangée de l\'autre');
    // (c) 120 est le prix unitaire (au milieu), le montant de la rangée est 240
    const c = repererFacture({ pages: [[rangee(0.2, 'Location nacelle semaine', '2', '120,00', '240,00')]], lignes: [{ position: 1, reference_fournisseur: null, designation: 'Location nacelle', quantite: 2, montant_ht: 100 }], extraction: { montant_ht: 100, montant_tva: 20, montant_ttc: 120 } });
    assert.equal(c.length, 0);
  });
  test('repli TTC : une facture à plusieurs taux ne l\'applique pas à une ligne d\'un autre taux', () => {
    const lignes = [
      { position: 1, reference_fournisseur: null, designation: 'Débours avancés', quantite: 1, montant_ht: 500, taux_tva: 0 },
      { position: 2, reference_fournisseur: null, designation: 'Honoraires du mois', quantite: 1, montant_ht: 500, taux_tva: 20 },
    ];
    const ext = { montant_ht: 1000, montant_tva: 100, montant_ttc: 1100 };   // 10 % « déduit » : faux, la facture est à deux taux
    const r = repererFacture({ pages: [[rangee(0.2, 'Débours avancés', '550,00'), rangee(0.4, 'Honoraires du mois', '550,00')]], lignes, extraction: ext });
    assert.equal(r.length, 0, 'ni la ligne à 0 % ni celle à 20 % ne passent par un taux de 10 %');
    // taux de la ligne connu et égal à celui de la facture : le repli marche
    const ok = repererFacture({ pages: [[rangee(0.2, 'Honoraires du mois', '600,00')]], lignes: [{ ...lignes[1], montant_ht: 500, taux_tva: 20 }], extraction: { montant_ht: 500, montant_tva: 100, montant_ttc: 600 } });
    assert.equal(ok.length, 1);
    // une autre ligne connue à un autre taux, taux de la ligne inconnu : aucun repli
    const sans = repererFacture({ pages: [[rangee(0.2, 'Honoraires du mois', '600,00')]], lignes: [{ ...lignes[1], taux_tva: null }, { ...lignes[0], montant_ht: 0 }], extraction: { montant_ht: 500, montant_tva: 100, montant_ttc: 600 } });
    assert.equal(sans.length, 0);
  });
  test('taux de la facture : un seul des trois taux doit convenir (tolérance 1 centime)', () => {
    assert.equal(tauxDeLaFacture({ montant_ht: 1000, montant_tva: 200 }), 0.2);
    assert.equal(tauxDeLaFacture({ montant_ht: 0.3, montant_tva: 0.03 }), null, '5,5 % et 10 % conviennent tous les deux à ces centimes');
    assert.equal(tauxDeLaFacture({ montant_ht: 0.1, montant_tva: 0.01 }), null);
    assert.equal(tauxDeLaFacture({ montant_ht: 1000, montant_tva: 150 }), null);
    assert.equal(tauxDeLaFacture(null), null);
  });
  test('un report, un total de page et un en-tête de bon ne sont jamais une ligne', () => {
    const l = ligneRef(1, 'REF-1', 600);
    const avec = (r) => un([r, rangee(0.4, 'REF-1', '600,00')], l);
    assert.equal(avec(rangee(0.2, 'Report', 'REF-1', '600,00')).length, 1, 'le report est écarté : la vraie rangée reste seule');
    assert.deepEqual(avec(rangee(0.2, 'REPORT', '600,00')).map((r) => r.y), [0.4]);
    assert.equal(avec(rangee(0.2, 'Total page', '600,00')).length, 1);
    assert.equal(avec(rangee(0.2, 'Total à reporter', '600,00')).length, 1);
    assert.equal(un([rangee(0.2, 'BL n° 100201 du 05/11/2032')], { ...ligneRef(1, null, 100), designation: 'BL n° 100201 du 05/11/2032' }).length, 0, 'un en-tête de bon n\'est pas une ligne');
  });
  // Modifié le 21/12/2026 (règle commune des cadres, changement voulu par le propriétaire) : une ligne à 0 € SANS référence a désormais son cadre quand UNE seule rangée porte sa désignation et finit par 0,00
  // (avant : jamais). Les autres cas de ce test sont inchangés (sans zone prouvée de la facture, une référence sur deux rangées ne donne toujours aucun cadre).
  test('un montant de 0,00 : repère seulement si la référence n\'est que sur UNE rangée qui porte « 0,00 » (validé le 20/12) ; sans référence : par la désignation (21/12) ; un texte tourné (sans cadre) : aucun repère', () => {
    assert.equal(un([rangee(0.2, 'REF-1', '0,00')], ligneRef(1, 'REF-1', 0)).length, 1);
    assert.equal(un([rangee(0.2, 'REF-1', '5,00')], ligneRef(1, 'REF-1', 0)).length, 0, 'la rangée ne porte pas 0,00');
    assert.equal(un([rangee(0.2, 'REF-1', '0,00'), rangee(0.4, 'REF-1', '0,00')], ligneRef(1, 'REF-1', 0)).length, 0, 'référence sur deux rangées');
    assert.equal(un([rangee(0.2, 'REF-1', '0,00'), rangee(0.4, 'REF-1', '12,00')], ligneRef(1, 'REF-1', 0)).length, 0, 'référence sur deux rangées, même si une seule porte 0,00');
    assert.equal(un([rangee(0.2, 'Frais divers', '0,00')], { ...ligneRef(1, null, 0), designation: 'Frais divers' }).length, 1, 'sans référence : la désignation sur UNE rangée qui finit par 0,00 (règle du 21/12)');
    assert.equal(un([rangee(0.2, 'Frais divers', '5,00')], { ...ligneRef(1, null, 0), designation: 'Frais divers' }).length, 0, 'sans référence : la rangée ne finit pas par 0,00, aucun');
    assert.equal(un([rangee(0.2, 'Frais divers', '0,00'), rangee(0.4, 'Frais divers', '0,00')], { ...ligneRef(1, null, 0), designation: 'Frais divers' }).length, 0, 'sans référence : deux rangées, rien ne départage, aucun');
    assert.equal(un([[morceau('REF-1', 0.2, 0.1, { sansCadre: true }), morceau('600,00', 0.2, 0.3)]], ligneRef(1, 'REF-1', 600)).length, 0);
  });
  test('un cadre qui déborde de la page est ramené dans la page', () => {
    const debord = [[{ ...morceau('REF-1', 0.9), cadre: { x: 0.9, y: 0.9, l: 0.3, h: 0.3 } }, morceau('600,00', 0.9, 0.5)]];
    const [r] = repererFacture({ pages: [debord], lignes: [ligneRef(1, 'REF-1', 600)] });
    assert.ok(r && dansLaPage(r), JSON.stringify(r));
  });
  test('une ligne ajoutée à la main n\'a jamais de repère ; des lignes qui ne collent plus à l\'analyse : rien', () => {
    const pages = [[rangee(0.2, 'REF-1', '600,00')]];
    assert.deepEqual(repererFacture({ pages, lignes: [ligneRef(1, 'REF-1', 600, { ajoutee_a_la_main: true })] }), []);
    assert.equal(repererFacture({ pages, lignes: [ligneRef(1, 'REF-1', 600)], extraction: { lignes_lues: [600] } }).length, 1);
    assert.deepEqual(repererFacture({ pages, lignes: [ligneRef(1, 'REF-1', 600)], extraction: { lignes_lues: [999] } }), [], 'les lignes ne collent plus : rien');
  });
  test('12c.14 lectureQuiColle du serveur dit comme l\'écran et comme l\'assistant sur les mêmes jeux', () => {
    const ligneLue = (position, montant, extra = {}) => ({ position, montant_ht: montant, ...extra });
    const jeux = [
      [{ lignes_lues: [100, 200] }, [ligneLue(1, 100), ligneLue(2, 200)]],
      [{ lignes_lues: [100, 200] }, [ligneLue(1, 100), ligneLue(2, 201)]],
      [{ lignes_lues: [100, 200] }, [ligneLue(1, 100)]],
      [{ lignes_lues: [100] }, [ligneLue(1, 999, { valeur_lue_montant_ht: 100 })]],
      [{ lignes_lues: [100] }, [ligneLue(1, 100), ligneLue(2, 50, { ajoutee_a_la_main: true })]],
      [{}, [ligneLue(1, 100)]], [null, [ligneLue(1, 100)]], [{ lignes_lues: [] }, []], [{ lignes_lues: [100] }, [ligneLue(2, 100)]],
    ];
    for (const [extraction, lignes] of jeux) {
      const a = lectureQuiColle(extraction, lignes) !== null, b = lectureQuiCollePage(extraction, lignes) !== null, c = lectureQuiColleAssistant(extraction, lignes) !== null;
      assert.deepEqual([a, b, c], [b, b, b], JSON.stringify([extraction, lignes]));
    }
  });
});

describe('12c.14 la lecture du PDF d\'avant ne change pas', () => {
  test('sans l\'option, lirePdf rend exactement les cinq clés d\'avant ; avec l\'option, une clé de plus', async () => {
    const octets = factureA();
    assert.deepEqual(Object.keys(await lirePdf(octets)).sort(), ['images', 'joints', 'pages', 'rangs', 'texte']);
    assert.deepEqual(Object.keys(await lirePdf(octets, { positions: false })).sort(), ['images', 'joints', 'pages', 'rangs', 'texte']);
    const avec = await lirePdf(octets, { positions: true });
    assert.deepEqual(Object.keys(avec).sort(), ['images', 'joints', 'pages', 'pages_positionnees', 'rangs', 'texte']);
    const sans = await lirePdf(octets);
    assert.deepEqual({ ...avec, pages_positionnees: undefined }, { ...sans, pages_positionnees: undefined }, 'le texte et les rangées sont les mêmes');
  });
  test('les rangées avec positions disent les mêmes mots, dans le même ordre, que les rangées d\'avant', async () => {
    const avec = await lirePdf(factureA(), { positions: true });
    assert.deepEqual(avec.pages_positionnees.map((rangs) => rangs.map((r) => r.map((m) => m.t).join(' | '))), avec.rangs);
    assert.equal(rangeesAvecPositions, rangeesBalance, 'la balance et les factures se servent du même module');
  });
  test('le module des positions ne dépend de rien (jamais d\'import circulaire)', () => {
    assert.ok(!/^import /m.test(readFileSync(new URL('functions/src/base/pdf-positions.js', racine), 'utf8')));
  });
});

describe('12c.15 cas limites du PDF', () => {
  test('une facture de 18 pages : le repère est sur la page 18', async () => {
    const pages = Array.from({ length: 18 }, (_, p) => (p === 17 ? [ligne(600, 'REF-Z9', 'Dernière ligne', '1', '700,00')] : [texte(780, `Page ${p + 1}`)]));
    const liste = repererFacture({ pages: await pagesDe(pdfDeRangees(pages)), lignes: [ligneRef(1, 'REF-Z9', 700)] });
    assert.equal(liste.length, 1);
    assert.equal(liste[0].page, 18);
  });
  test('plus de 80 pages : le PDF n\'est lu qu\'en partie, le serveur ne note aucun repère', async () => {
    const octets = pdfDeRangees(Array.from({ length: PAGES_LECTURE_MAX + 1 }, (_, p) => [texte(780, `Page ${p + 1}`)]));
    const lu = await lirePdf(octets, { positions: true });
    assert.equal(lu.pages, PAGES_LECTURE_MAX + 1);
    assert.equal(lu.pages_positionnees.length, PAGES_LECTURE_MAX);
    const s = montageRattrapage({ octets });
    const r = await s.service.executer({ voie: 'navigateur', email: ADMIN }, { action: ACTION_RATTRAPER_REPERES_FACTURES, facture_id: FACTURE, essai: false });
    assert.equal(r.lecture, 'pdf_sans_positions');
    assert.equal(s.notes.length, 0);
  });
  test('un PDF illisible ou absent : aucun repère, aucune erreur', async () => {
    assert.deepEqual(reperesDeLaLecture({ pages: undefined, lignes: LIGNES_A, extraction: EXTRACTION_A }), []);
    assert.deepEqual(reperesDeLaLecture({ pages: [], lignes: LIGNES_A, extraction: EXTRACTION_A }), []);
    assert.deepEqual(reperesDeLaLecture({ pages: [[[null]]], lignes: LIGNES_A, extraction: EXTRACTION_A }), [], 'une règle qui plante ne perd jamais une lecture');
    const s = montageRattrapage({ octets: new Uint8Array([1, 2, 3]) });
    assert.equal((await s.service.executer({ voie: 'navigateur', email: ADMIN }, { action: ACTION_RATTRAPER_REPERES_FACTURES, facture_id: FACTURE })).lecture, 'pdf_sans_positions');
    const absent = montageRattrapage({ octets: null });
    assert.equal((await absent.service.executer({ voie: 'navigateur', email: ADMIN }, { action: ACTION_RATTRAPER_REPERES_FACTURES, facture_id: FACTURE })).lecture, 'pdf_sans_positions');
  });
  test('une page tournée de 90 degrés : les cadres sont ceux de la page vue à l\'écran, dans la page', async () => {
    const liste = repererFacture({ pages: await pagesDe(pdfDeRangees([[ligne(600, 'REF-1', 'Ligne', '1', '600,00')]], { rotation: 90 })), lignes: [ligneRef(1, 'REF-1', 600)] });
    assert.equal(liste.length, 1);
    assert.ok(dansLaPage(liste[0]));
  });
});

/** Une base simulée : reconnaît les requêtes des repères par leur texte exact et note tout ce qui se passe. */
function fausseBase({ installee = true, erreurNoter = null, moteur = 'notre_code' } = {}) {
  const sqls = [];
  const notes = [];
  const ouvrir = async () => ({
    liberer() {},
    async interroger(sql, v = []) {
      sqls.push(sql);
      if (sql === SQL_REPERES.installee) return { rows: [{ installe: installee }] };
      if (sql === SQL_REPERES.noter) { if (erreurNoter) throw erreurNoter; notes.push({ facture: v[0], liste: JSON.parse(v[1]), remplacer: v[2] }); return { rows: [{ r: { ok: true, notes: JSON.parse(v[1]).length, archives: v[2] ? 1 : 0 } }] }; }
      if (sql.includes('moteur_lecture_factures')) return { rows: [{ moteur }] };
      return { rows: [] };
    },
  });
  return { ouvrir, sqls, notes };
}

describe('12c.1 12c.9 12c.12 l\'écriture des repères : un appel, point de reprise, jamais bloquante', () => {
  const cx = (base) => base.ouvrir();
  test('12c.1 un seul appel pour toute la facture, avec la liste des cadres ; 12c.9 « remplacer » est transmis', async () => {
    const base = fausseBase();
    const c = await cx(base);
    const liste = [{ nature: 'ligne', position: 1, page: 1, x: 0.1, y: 0.2, largeur: 0.8, hauteur: 0.02 }, { nature: 'bl', position: 1, page: 1, x: 0.1, y: 0.1, largeur: 0.4, hauteur: 0.02 }];
    const r = await noterReperesFacture(c, FACTURE, liste, { remplacer: true });
    assert.deepEqual(r, { notes: 2, archives: 1 });
    assert.equal(base.notes.length, 1);
    assert.deepEqual([base.notes[0].facture, base.notes[0].remplacer], [FACTURE, true]);
    assert.deepEqual(base.sqls.filter((s) => s.includes('savepoint')), [SQL_REPERES.point_reprise, SQL_REPERES.liberer_point]);
  });
  test('12c.12 sans la migration : aucun repère, aucune erreur, la fonction n\'est jamais appelée', async () => {
    const base = fausseBase({ installee: false });
    const c = await cx(base);
    assert.equal(await facturesReperesInstalles(c), false);
    const r = await noterReperesFacture(c, FACTURE, [{ nature: 'ligne', position: 1, page: 1, x: 0, y: 0, largeur: 0.1, hauteur: 0.1 }]);
    assert.deepEqual(r, { notes: 0, archives: 0, absente: true });
    assert.equal(base.notes.length, 0);
  });
  test('une liste vide sans « remplacer » n\'interroge même pas la base', async () => {
    const base = fausseBase();
    await noterReperesFacture(await cx(base), FACTURE, []);
    assert.deepEqual(base.sqls, []);
  });
  test('une erreur d\'écriture des repères n\'annule jamais la lecture : retour au point de reprise, erreur notée', async () => {
    const base = fausseBase({ erreurNoter: Object.assign(new Error('refus'), { code: 'P0001', detail: 'reperes_invalides' }) });
    const r = await noterReperesFacture(await cx(base), FACTURE, [{ nature: 'ligne', position: 1, page: 1, x: 0, y: 0, largeur: 0.1, hauteur: 0.1 }]);
    assert.equal(r.erreur, true);
    assert.deepEqual(base.sqls.filter((s) => s.includes('savepoint')), [SQL_REPERES.point_reprise, SQL_REPERES.retour_point]);
    // en mode strict (rattrapage), l'erreur remonte
    await assert.rejects(noterReperesFacture(await cx(fausseBase({ erreurNoter: new Error('refus') })), FACTURE, [{ nature: 'ligne' }], { strict: true }));
  });
  test('plus de 5000 repères : rien n\'est écrit (la lecture continue) ; en mode strict, refus', async () => {
    const base = fausseBase();
    const trop = Array.from({ length: REPERES_FACTURES_MAX + 1 }, () => ({}));
    assert.equal((await noterReperesFacture(await cx(base), FACTURE, trop)).trop, true);
    assert.equal(base.notes.length, 0);
    await assert.rejects(noterReperesFacture(await cx(base), FACTURE, trop, { strict: true }), (e) => e.code === 'reperes_invalides');
  });
});

describe('12c.1 la lecture du Courrier range les repères dans la MÊME transaction que les lignes', () => {
  const SCAN = Object.freeze({ id: '33333333-3333-4333-8333-333333333333', facture_id: FACTURE, fichier_path: 'courrier/exemple.pdf', piece_jointe: 'exemple' });
  const monter = async ({ installee = true, avecPages = true } = {}) => {
    const base = fausseBase({ installee });
    const sqls = [];
    const ouvrir = async () => {
      const c = await base.ouvrir();
      return { liberer() {}, async interroger(sql, v = []) {
        sqls.push(sql);
        if (sql.includes('as lue')) return { rows: [{ lue: false }] };
        if (sql.includes('statut_de_facture($1)')) return { rows: [{ statut: 'a_valider' }] };
        if (sql.includes('remplacer_lignes_facture($1')) return { rows: [{ n: 3 }] };
        return c.interroger(sql, v);
      } };
    };
    const lu = { ok: true, appels: [], lignes: LIGNES_A.map(({ position: _p, ...l }) => l), autres: [], scan: { fournisseur: 'Fournisseur 1', extraction: EXTRACTION_A },
      ...(avecPages ? { pages_positionnees: await pagesDe(factureA()) } : {}) };
    const s = creerServiceLecture({ lireConfiguration: async () => ({}), ouvrirConnexion: ouvrir, stockage: { lire: async () => null }, lireSecret: async () => 'x', modele: 'exemple/modele' });
    return { base, sqls, resultat: s.ecrire({ espace: 'espace-essai' }, SCAN, 1, lu, 'planifie') };
  };
  test('lignes écrites puis repères, avant le commit, en un seul appel', async () => {
    const m = await monter();
    assert.equal(await m.resultat, 'lue');
    assert.equal(m.base.notes.length, 1);
    const i = m.sqls.findIndex((q) => q.includes('remplacer_lignes_facture($1')), j = m.sqls.indexOf(SQL_REPERES.noter), k = m.sqls.lastIndexOf('commit');
    assert.ok(i >= 0 && j > i && k > j, 'les repères sont rangés après les lignes et avant le commit');
    assert.equal(m.base.notes[0].remplacer, true);
    assert.equal(m.base.notes[0].facture, FACTURE);
    assert.deepEqual(parNature(m.base.notes[0].liste, 'ligne').map((r) => r.position), [1, 2, 3]);
    assert.ok(m.base.notes[0].liste.every((r) => !('ligne_id' in r) && !('scan_id' in r) && !('facture_id' in r)), 'le serveur n\'envoie jamais d\'identifiant de ligne ni de scan');
  });
  test('sans la migration : la lecture est écrite comme avant, sans repère et sans erreur', async () => {
    const m = await monter({ installee: false });
    assert.equal(await m.resultat, 'lue');
    assert.equal(m.base.notes.length, 0);
  });
  test('sans pages (PDF non lu avec positions) : la base n\'est pas interrogée de plus (mêmes requêtes qu\'avant)', async () => {
    const m = await monter({ avecPages: false });
    assert.equal(await m.resultat, 'lue');
    assert.ok(!m.sqls.includes(SQL_REPERES.installee) && !m.sqls.includes(SQL_REPERES.noter));
  });
});

/** Le rattrapage : une base simulée qui répond aux requêtes du service par leur texte. */
function montageRattrapage({ octets, moteur = 'notre_code', installee = true, lignes = LIGNES_A, extraction = EXTRACTION_A, scan = true, lignesApres = null, autres = null } = {}) {
  const base = fausseBase({ installee, moteur });
  const journal = [];
  const lus = [];
  let passage = 0;
  const ouvrir = async () => {
    const c = await base.ouvrir();
    return { liberer() {}, async interroger(sql, v = []) {
      if (sql === SQL_FACTURE_ET_SCAN) return { rows: scan ? [{ fichier_path: 'courrier/exemple.pdf', extraction }] : [] };
      // Les autres factures du même fichier (règle commune du 21/12) : seulement si le test le demande ; « en panne » : la lecture plante.
      if (autres && /savepoint autres_numeros/.test(sql)) return { rows: [] };
      if (autres && sql === SQL_AUTRES_NUMEROS) { lus.push(`autres:${v[0]}`); if (autres === 'panne') throw new Error('lecture en panne'); return { rows: autres.map((numero) => ({ numero })) }; }
      if (sql === SQL_REPERES.positions_eco) return { rows: lignes.filter((l) => typeof l.designation === 'string' && new RegExp(v[1], 'i').test(l.designation)).map((l) => ({ position: l.position })) };
      if (sql.includes('lignes_facture_detail d where d.facture_id')) { passage += 1; return { rows: (passage > 1 && lignesApres ? lignesApres : lignes).map((l) => ({ ajoutee_a_la_main: false, ...l })) }; }
      return c.interroger(sql, v);
    } };
  };
  const stockage = { async lire(bucket, nom) { lus.push(nom); return octets ? { contenu: Buffer.from(octets) } : null; } };
  const service = creerServiceRattrapageReperesFactures({ lireConfiguration: async () => ({ espace: 'espace-essai', bucket: 'reserve-essai' }), ouvrirConnexion: ouvrir, stockage, comptes: [ADMIN], journal: (e) => journal.push(e) });
  return { service, base, notes: base.notes, journal, lus };
}
const appeler = (m, demande = {}, email = ADMIN) => m.service.executer({ voie: 'navigateur', email }, { action: ACTION_RATTRAPER_REPERES_FACTURES, facture_id: FACTURE, ...demande });

describe('12c.13 le rattrapage des factures déjà lues', () => {
  test('essai (par défaut) : dit combien de repères seraient rangés, n\'écrit rien', async () => {
    const m = montageRattrapage({ octets: factureA() });
    const r = await appeler(m);
    assert.deepEqual([r.ok, r.essai, r.lignes, r.reperes, r.lecture], [true, true, 3, 7, 'essai']);
    assert.equal(m.notes.length, 0);
    assert.ok(!m.base.sqls.includes(SQL_REPERES.noter));
    assert.deepEqual(m.lus, ['factures/courrier/exemple.pdf'], 'le chemin du PDF vient de la base');
  });
  test('essai: false : range les repères en un appel (sans « refaire » : rien n\'est archivé d\'avance)', async () => {
    const m = montageRattrapage({ octets: factureA() });
    const r = await appeler(m, { essai: false });
    assert.deepEqual([r.lecture, r.reperes, r.notes, r.archives], ['rangee', 7, 7, 0]);
    assert.equal(m.notes.length, 1);
    assert.equal(m.notes[0].remplacer, false);
    assert.equal(m.notes[0].liste.length, 7);
  });
  test('« refaire » archive d\'abord les repères actifs, seulement si la relecture d\'aujourd\'hui en rend', async () => {
    const m = montageRattrapage({ octets: factureA() });
    const r = await appeler(m, { essai: false, refaire: true });
    assert.deepEqual([m.notes[0].remplacer, r.archives], [true, 1]);
    const vide = montageRattrapage({ octets: pdfDeRangees([[texte(780, 'Rien')]]) });
    await appeler(vide, { essai: false, refaire: true });
    assert.equal(vide.notes.length, 0, 'aucun repère trouvé : rien n\'est archivé ni écrit');
  });
  test('la réponse et le journal ne contiennent que des nombres et des mots d\'état : jamais un texte du PDF', async () => {
    const m = montageRattrapage({ octets: factureA() });
    const r = await appeler(m, { essai: false });
    const tout = JSON.stringify([r, m.journal]);
    assert.ok(!/REF-|Tube|CH-45|100201|Fournisseur|600/.test(tout), tout);
    assert.ok(Object.values(r).every((v) => ['number', 'string', 'boolean'].includes(typeof v)));
  });
  test('facture changée entre la lecture du PDF et l\'écriture : refus 409, rien d\'écrit', async () => {
    const m = montageRattrapage({ octets: factureA(), lignesApres: [{ ...LIGNES_A[0], montant_ht: 601 }, LIGNES_A[1], LIGNES_A[2]] });
    await assert.rejects(appeler(m, { essai: false }), (e) => e.statut === 409 && e.code === 'facture_changee');
    assert.equal(m.notes.length, 0);
  });
  test('table absente, sans scan, sans ligne : un mot d\'état, rien d\'écrit', async () => {
    assert.equal((await appeler(montageRattrapage({ octets: factureA(), installee: false }), { essai: false })).lecture, 'table_absente');
    assert.equal((await appeler(montageRattrapage({ octets: factureA(), scan: false }), { essai: false })).lecture, 'sans_scan');
    assert.equal((await appeler(montageRattrapage({ octets: factureA(), lignes: [] }), { essai: false })).lecture, 'sans_lignes');
  });
  test('les lignes corrigées gardent le repère de leur valeur LUE ; une ligne ajoutée à la main n\'en a pas', async () => {
    const m = montageRattrapage({ octets: factureA(), lignes: [...LIGNES_A, { position: 4, reference_fournisseur: null, designation: 'Ajout', quantite: 1, montant_ht: 50, ajoutee_a_la_main: true }] });
    const r = await appeler(m, { essai: false });
    assert.equal(r.lignes, 3);
    assert.ok(parNature(m.notes[0].liste, 'ligne').every((x) => x.position <= 3));
  });
});

describe('12c.18 une maison dont le moteur de lecture est n8n n\'a aucun repère', () => {
  test('le rattrapage ne lit pas le PDF et n\'écrit rien', async () => {
    const m = montageRattrapage({ octets: factureA(), moteur: 'n8n' });
    const r = await appeler(m, { essai: false });
    assert.equal(r.lecture, 'moteur_n8n');
    assert.deepEqual([m.lus.length, m.notes.length], [0, 0]);
  });
  test('la lecture et les relectures de notre code ne servent que si le moteur est « notre_code » (aucun code n8n n\'écrit dans la base)', () => {
    const src = readFileSync(new URL('functions/src/base/factures-reperes.js', racine), 'utf8') + readFileSync(new URL('functions/src/base/lecture-courrier.js', racine), 'utf8');
    assert.ok(!/n8n.*factures_noter_reperes|factures_noter_reperes.*n8n/.test(src));
  });
});

describe('12c.21 refus : voie, personne, demande, essai à blanc', () => {
  const interdite = () => { const t = { touche: 0 }; return { t, service: creerServiceRattrapageReperesFactures({ lireConfiguration: async () => { t.touche += 1; throw new Error('configuration lue'); }, ouvrirConnexion: async () => { t.touche += 1; throw new Error('base ouverte'); }, stockage: { lire: async () => { t.touche += 1; return null; } }, comptes: [ADMIN] }) }; };
  test('n8n, assistants, robots : refusés AVANT la configuration et la base', async () => {
    const { t, service } = interdite();
    for (const voie of ['n8n', 'assistant', 'assistant_claude', 'assistant_chatgpt', 'robot_courrier', 'robot_lecture', 'routine', undefined]) {
      await assert.rejects(service.executer({ voie, email: ADMIN }, { action: ACTION_RATTRAPER_REPERES_FACTURES, facture_id: FACTURE }), (e) => e.statut === 403 && e.code === 'voie_refusee', String(voie));
    }
    assert.equal(t.touche, 0);
  });
  test('un compte qui n\'est pas administrateur est refusé AVANT la base', async () => {
    const { t, service } = interdite();
    for (const email of ['autre@exemple.test', '', undefined]) {
      await assert.rejects(service.executer({ voie: 'navigateur', email }, { action: ACTION_RATTRAPER_REPERES_FACTURES, facture_id: FACTURE }), (e) => e.statut === 403);
    }
    assert.equal(t.touche, 0);
  });
  test('demande invalide (clé inconnue, espace dans la demande, identifiant faux, booléen faux, essai à blanc) : 400 avant la base', async () => {
    const { t, service } = interdite();
    const ecran = { voie: 'navigateur', email: ADMIN };
    const base = { action: ACTION_RATTRAPER_REPERES_FACTURES, facture_id: FACTURE };
    for (const d of [{ ...base, espace: 'autre' }, { ...base, chemin: 'x.pdf' }, { ...base, facture_id: 'pas-un-uuid' }, { action: base.action }, { ...base, essai: 'oui' }, { ...base, refaire: 1 }, { ...base, action: 'autre' }, null, []]) {
      await assert.rejects(service.executer(ecran, d), (e) => e.statut === 400, JSON.stringify(d));
    }
    await assert.rejects(service.executer({ ...ecran, aBlanc: true }, base), (e) => e.statut === 400);
    assert.equal(t.touche, 0);
  });
  test('le service est un service d\'écran à préfixe, branché dans index.js ; aucun outil MCP de plus', () => {
    const s = creerServiceRattrapageReperesFactures({ lireConfiguration: async () => ({}), ouvrirConnexion: async () => ({}), stockage: {}, comptes: [] });
    assert.equal(s.ecranSeulement, true);
    assert.deepEqual(s.actions, [ACTION_RATTRAPER_REPERES_FACTURES]);
    assert.equal(s.prefixe, PREFIXE_RATTRAPAGE_REPERES);
    assert.match(s.prefixe, /^[a-z][a-z0-9_]{2,40}$/);
    assert.ok(s.actions.every((a) => a.startsWith(s.prefixe)));
    const index = readFileSync(new URL('functions/src/index.js', racine), 'utf8');
    assert.match(index, /servicesEcran: \[[^\]]*serviceRattrapageReperesFacturesPorte/);
    assert.ok(!readFileSync(new URL('functions/src/base/achats-base.js', racine), 'utf8').includes('achats_rattraper_reperes_factures'), 'jamais une action d\'assistant');
  });
});

describe('12c.10 droits et secret : le serveur n\'écrit que par la porte', () => {
  const source = (f) => readFileSync(new URL(f, racine), 'utf8');
  test('le serveur n\'envoie jamais d\'identifiant de ligne, de scan ni d\'espace, et n\'écrit jamais directement dans la table', () => {
    const code = source('functions/src/base/factures-reperes.js') + source('functions/src/base/factures-reperes-rattrapage.js') + source('functions/src/base/lecture-factures/reperes.js');
    assert.ok(!/insert into public\.factures_reperes|update public\.factures_reperes|delete from public\.factures_reperes/i.test(code));
    assert.ok(!/ligne_id|scan_id/.test(source('functions/src/base/lecture-factures/reperes.js')));
  });
  test('la migration ne donne aucun droit à n8n, aux assistants, au courrier ni aux indicateurs, et n\'a ni SECURITY DEFINER ni delete', () => {
    const m = source('outils/base/migrations/127_factures_reperes.sql');
    assert.match(m, /revoke all on public\.factures_reperes from public, porte, robot_reflets, indicateurs, robot_courrier, robot_lecture/);
    assert.ok(!/security\s+definer/i.test(m.replace(/--.*$/gm, '')));
    assert.ok(!/grant[^;]*\bdelete\b/i.test(m));
    assert.ok(!/grant[^;]*(robot_reflets|indicateurs|robot_courrier)[^;]*factures_reperes|grant[^;]*factures_reperes[^;]*to[^;]*(robot_reflets|indicateurs|robot_courrier)/i.test(m.replace(/revoke[^;]*;/gi, '')));
  });
  test('aucun nom propre, aucun logiciel de suivi dans les fichiers de cette PR', () => {
    for (const f of ['functions/src/base/factures-reperes.js', 'functions/src/base/factures-reperes-rattrapage.js', 'functions/src/base/lecture-factures/reperes.js', 'functions/src/base/pdf-positions.js',
      'outils/base/migrations/127_factures_reperes.sql', 'outils/base/scripts/127-rattrapage-reperes-factures.mjs', 'outils/base/tests/127_factures_reperes.sql']) {
      assert.ok(!/@gmail|jerome|chevalier/i.test(source(f).replace(/Chevalier IA OS|RESERVEES_JEROME|a_valider_par_jerome/g, '')), f);
    }
  });
});

// ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------
// I3 (relecture Fable du 19/12/2026) : les deux relectures rangent aussi les repères, dans leur transaction, en un appel, sans jamais être bloquées.
describe('12c.9 les relectures rangent leurs repères (relecture « À valider », relecture à fond)', () => {
  const ROBOT = { voie: 'robot_lecture', utilisateur: 'robot:lecture' };
  const CONFIG = { espace: 'espace-a', bucket: 'b' };
  const AFFICHE = { id: 'S0', fichier_path: 'f/x.pdf', numero: 'FA-127-001', date_facture: '2032-11-05', fournisseur: 'Fournisseur 1', montant_ht: 1050, montant_tva: 210, montant_ttc: 1260, type_document: 'facture', extraction: {} };
  const stockage = { lire: async () => ({ contenu: Buffer.from('%PDF') }) };
  const lueA = async (lignes) => ({ ok: true, appels: [], autres: [], lignes, pages_positionnees: await pagesDe(factureA()),
    scan: { numero: 'FA-127-001', date_facture: '2032-11-05', fournisseur: 'Fournisseur 1', montant_ht: 1050, montant_tva: 210, montant_ttc: 1260, type_document: 'facture', extraction: { lecture: 'code', ...EXTRACTION_A } } });
  const LIGNES_LUES = LIGNES_A.map(({ position: _p, ...l }) => l);
  const enveloppe = (base, enregistrees, extra = () => null) => ({
    async dansTransaction(_c, _r, lectureSeule, travail) {
      const cx = await base.ouvrir();
      const propre = {
        liberer() {},
        async interroger(sql, v = []) {
          const mien = extra(sql, v);
          if (mien) return mien;
          if (/to_regprocedure\(.public\.(relecture_factures|relecture_remplacer_lignes|facture_a_corrections_en_vigueur)/.test(sql)) return { rows: [{ ok: true }] };
          if (sql.includes('from public.factures_identite i cross join')) return { rows: [{ archivee: false, statut: 'a_valider', corrigee: false, ligne_ajoutee: false, cles_a_jour: true }] };
          if (sql.includes('from public.factures_scans s where s.facture_id')) return { rows: [AFFICHE] };
          if (sql.includes('from public.lignes_facture l where')) return { rows: enregistrees };
          if (sql.includes('insert into public.factures_scans')) return { rows: [{ id: 'S1', bons: 2 }] };
          if (sql.includes('relecture_remplacer_lignes($1')) return { rows: [{ n: 3 }] };
          if (/pg_advisory_xact_lock|for update|journaliser_modification/.test(sql)) return { rows: [] };
          return cx.interroger(sql, v);
        },
      };
      return travail(propre);
    },
  });
  const relire = (base, lu, enregistrees) => relireFacture({ lireFacture: async () => lu, acces: enveloppe(base, enregistrees), robot: ROBOT, config: CONFIG, factureId: FACTURE, qui: ADMIN, stockage, espace: 'espace-a' });
  const bonnes = [{ position: 1, montant_ht: 600 }, { position: 2, montant_ht: 300 }, { position: 3, montant_ht: 150 }];

  test('(a) relecture « À valider » dont les lignes collent : un appel, sans « remplacer »', async () => {
    const base = fausseBase();
    const r = await relire(base, await lueA(LIGNES_LUES), bonnes);
    assert.equal(r.bons, 2);
    assert.equal(base.notes.length, 1);
    assert.equal(base.notes[0].remplacer, false);
    assert.equal(parNature(base.notes[0].liste, 'ligne').length, 3);
  });
  test('(b) relecture qui REMPLACE les lignes : l\'appel vient APRÈS le remplacement, avec « remplacer »', async () => {
    const base = fausseBase();
    const ordre = [];
    const lue = await lueA(LIGNES_LUES);
    const acces = enveloppe(base, [{ position: 1, montant_ht: 100 }], (sql) => { ordre.push(sql.includes('relecture_remplacer_lignes($1') ? 'remplacer' : sql === SQL_REPERES.noter ? 'reperes' : null); return null; });
    const r = await relireFacture({ lireFacture: async () => lue, acces, robot: ROBOT, config: CONFIG, factureId: FACTURE, qui: ADMIN, stockage, espace: 'espace-a' });
    assert.deepEqual(r.lignes_remplacees, { avant: 1, apres: 3 });
    assert.equal(base.notes[0].remplacer, true);
    assert.ok(ordre.indexOf('remplacer') >= 0 && ordre.indexOf('reperes') > ordre.indexOf('remplacer'));
  });
  test('(c) relecture à fond : un appel après les lignes, avec « remplacer »', async () => {
    const base = fausseBase();
    const ecrit = [];
    const acces = { async dansTransaction(_c, _r, lectureSeule, travail) {
      const cx = await base.ouvrir();
      return travail({ liberer() {}, async interroger(sql, v = []) {
        if (/to_regprocedure/.test(sql)) return { rows: [{ ok: true }] };
        if (/from public.factures_identite i where i.id/.test(sql)) return { rows: [{ archivee: false, statut: 'a_valider', fournisseur_siren: '732829320', numero_normalise: 'N-1', corrigee: false, ligne_ajoutee: false, decidee_un_jour: false, lecture_en_attente: false, deja_relue: false }] };
        if (/from public.factures_scans s where s.facture_id = \$1 order by/.test(sql)) return { rows: [{ ...AFFICHE, id: 'S0', numero: 'N-1', montant_ht: 100, montant_tva: 20, montant_ttc: 120, fournisseur_siren: '732829320', iban_normalise: null, extraction: { numero: 'N-1', fournisseur: { nom: 'Fournisseur 1', siren: '732829320' } } }] };
        if (/from public.lignes_facture l where/.test(sql)) return { rows: [{ position: 1, reference_fournisseur: null, designation: 'Ciment', quantite: 1, unite: 'sac', prix_unitaire_ht: 100, remise_pct: null, montant_ht: 100, taux_tva: 20 }] };
        if (/insert into public.factures_scans/.test(sql)) return { rows: [{ id: 'S1' }] };
        if (/relecture_fond_remplacer_lignes/.test(sql)) { ecrit.push('lignes'); return { rows: [{ n: 1 }] }; }
        if (/pg_advisory_xact_lock|for update|journaliser_modification|savepoint cout_lie/.test(sql)) return { rows: [] };
        if (sql === SQL_REPERES.noter) ecrit.push('reperes');
        return cx.interroger(sql, v);
      } });
    } };
    const lu = { ok: true, appels: [], autres: [], lignes: [{ reference_fournisseur: 'C1', designation: 'Ciment gris', quantite: 2, unite: 'sac', prix_unitaire_ht: 50, remise_pct: 0, montant_ht: 100, taux_tva: 20 }],
      pages_positionnees: await pagesDe(pdfDeRangees([[ligne(600, 'C1', 'Ciment gris', '2', '100,00')]])),
      scan: { numero: 'N-1', date_facture: '2032-11-05', fournisseur: 'Fournisseur 1', montant_ht: 100, montant_tva: 20, montant_ttc: 120, type_document: 'facture', extraction: { numero: 'N-1', fournisseur: { nom: 'Fournisseur 1', siren: '732829320' }, plus: 'neuf' } } };
    await relireAFond({ lireFacture: async () => lu, acces, robot: ROBOT, config: CONFIG, factureId: FACTURE, version: 1, stockage, identite: { siren: '356000000', siret: null, noms: ['Client Exemple'] }, client: {}, modele: 'm', modeleSecours: 's' });
    assert.deepEqual(ecrit, ['lignes', 'reperes']);
    assert.equal(base.notes[0].remplacer, true);
    assert.equal(base.notes[0].liste.length, 1);
  });
  test('(d) une erreur de la fonction de la base laisse la relecture réussir (point de reprise)', async () => {
    const base = fausseBase({ erreurNoter: Object.assign(new Error('refus'), { code: 'P0001', detail: 'reperes_invalides' }) });
    const r = await relire(base, await lueA(LIGNES_LUES), bonnes);
    assert.equal(r.bons, 2);
    assert.ok(base.sqls.includes(SQL_REPERES.retour_point));
  });
  test('(e) table absente : la relecture réussit, la fonction n\'est jamais appelée', async () => {
    const base = fausseBase({ installee: false });
    const r = await relire(base, await lueA(LIGNES_LUES), bonnes);
    assert.equal(r.bons, 2);
    assert.equal(base.notes.length, 0);
  });
});

describe('Relecture Fable du 19/12/2026 : I1, I2, I4', () => {
  test('I1 le calcul des positions est dans un filet : une exception rend « aucune position », jamais un PDF illisible', async () => {
    const code = readFileSync(new URL('functions/src/base/lecture-factures/pdf.js', racine), 'utf8');
    assert.match(code, /try \{ pagesPositionnees\.push\(rangeesAvecPositions\([^\n]*\} catch \{ pagesPositionnees = null; \}/);
    assert.match(code, /pages_positionnees = pagesPositionnees \?\? \[\]/);
    const octets = factureA();
    const sans = await lirePdf(octets);
    const lu = await lirePdf(octets, { positions: true });
    assert.deepEqual([lu.texte, lu.rangs], [sans.texte, sans.rangs]);
    assert.deepEqual(reperesDeLaLecture({ pages: [], lignes: LIGNES_A, extraction: EXTRACTION_A }), [], 'une liste de positions vide donne « aucun repère »');
  });
  test('I2 le rattrapage relit exactement le fichier et l\'analyse de la vue « factures » (jamais « le dernier scan »)', () => {
    assert.match(SQL_FACTURE_ET_SCAN, /from public\.factures f where f\.id = \$1/);
    assert.ok(!/factures_scans|rang/.test(SQL_FACTURE_ET_SCAN));
  });
  test('I2 une vue sans fichier ou sans analyse : « sans_scan », rien d\'écrit', async () => {
    const m = montageRattrapage({ octets: factureA(), scan: false });
    assert.equal((await appeler(m, { essai: false })).lecture, 'sans_scan');
    assert.equal(m.notes.length, 0);
  });
  test('I4 une analyse sans « lignes_lues » : repères de lignes rendus, aucun repère de BL ni de chantier', async () => {
    const pages = await pagesDe(factureA());
    const liste = repererFacture({ pages, lignes: LIGNES_A, bons: BONS_A, extraction: { bons: BONS_A } });
    assert.equal(parNature(liste, 'ligne').length, 3);
    assert.deepEqual([parNature(liste, 'bl').length, parNature(liste, 'chantier').length], [0, 0]);
  });
  test('M4 une référence d\'un ou deux caractères ne suffit pas : il faut la désignation ET le montant', () => {
    const l = { position: 1, reference_fournisseur: '1', designation: 'Tube cuivre 16', quantite: 1, montant_ht: 600 };
    assert.equal(repererFacture({ pages: [[rangee(0.2, '1', '600,00')]], lignes: [l] }).length, 0);
    assert.equal(repererFacture({ pages: [[rangee(0.2, '1', 'Tube cuivre 16', '600,00')]], lignes: [l] }).length, 1, 'la désignation ET le montant suffisent');
  });
});

describe('12c.19 correctifs S (signe), F (mots de la désignation) et O (ordre des lignes)', () => {
  const L = (position, ref, montant, designation = 'Désignation inventée') => ({ position, reference_fournisseur: ref, designation, quantite: 1, montant_ht: montant });
  const yDe = (liste, pos) => liste.find((r) => r.position === pos)?.y;
  describe('S : le signe du montant départage', () => {
    test('deux rangées identiques à +40,32 et −40,32 : la ligne à −40,32 prend la rangée négative', () => {
      const pages = [[rangee(0.2, 'REF-9', 'Remise commerciale', '40,32'), rangee(0.4, 'REF-9', 'Remise commerciale', '-40,32')]];
      const r = repererFacture({ pages, lignes: [L(1, 'REF-9', -40.32)] });
      assert.equal(r.length, 1);
      assert.ok(proche(r[0].y, 0.4, 0.01), `rangée négative (y=${r[0].y})`);
    });
    test('la ligne à +40,32 prend la rangée positive', () => {
      const pages = [[rangee(0.2, 'REF-9', 'Remise commerciale', '40,32'), rangee(0.4, 'REF-9', 'Remise commerciale', '-40,32')]];
      const r = repererFacture({ pages, lignes: [L(1, 'REF-9', 40.32)] });
      assert.equal(r.length, 1);
      assert.ok(proche(r[0].y, 0.2, 0.01));
    });
    test('lignes « ECO » à 0,01 € dont le total diffère (dernière colonne) : chacune sur la rangée dont le total est son montant', () => {
      const pages = [[rangee(0.2, 'ECO-1', 'ECO CONTRIBUTION', '0,01', '0,05'), rangee(0.4, 'ECO-1', 'ECO CONTRIBUTION', '0,01', '0,02')]];
      const r = repererFacture({ pages, lignes: [L(1, 'ECO-1', 0.05)] });
      assert.equal(r.length, 1);
      assert.ok(proche(r[0].y, 0.2, 0.01));
    });
    test('aucune rangée n\'a le bon signe : le cas reste ambigu, aucun repère', () => {
      const pages = [[rangee(0.2, 'REF-9', 'Remise', '40,32'), rangee(0.4, 'REF-9', 'Remise', '40,32')]];
      assert.equal(repererFacture({ pages, lignes: [L(1, 'REF-9', -40.32)] }).length, 0);
    });
    test('deux rangées au même signe : S ne départage pas, aucun repère', () => {
      const pages = [[rangee(0.2, 'REF-9', 'Remise', '-40,32'), rangee(0.4, 'REF-9', 'Remise', '-40,32')]];
      assert.equal(repererFacture({ pages, lignes: [L(1, 'REF-9', -40.32)] }).length, 0);
    });
  });
  describe('F : les mots de la désignation, seulement sans rangée trouvée par la référence', () => {
    const pagesF = (...rgs) => [rgs];
    test('« Frais de gestion » retrouvée sur « Frais Gestion » (sans référence)', () => {
      const r = repererFacture({ pages: pagesF(rangee(0.2, 'Frais Gestion', '25,00'), rangee(0.4, 'Autre chose', '25,00')), lignes: [L(1, null, 25, 'Frais de gestion')] });
      assert.equal(r.length, 1);
      assert.ok(proche(r[0].y, 0.2, 0.01));
    });
    test('référence qui ne donne aucune rangée : les mots prennent le relais', () => {
      const r = repererFacture({ pages: pagesF(rangee(0.2, 'Frais Gestion', '25,00')), lignes: [L(1, 'INCONNUE-7', 25, 'Frais de gestion')] });
      assert.equal(r.length, 1);
    });
    test('référence qui donne une rangée : les mots ne servent pas (la référence décide)', () => {
      const r = repererFacture({ pages: pagesF(rangee(0.2, 'REF-5', 'Divers', '25,00'), rangee(0.4, 'Frais Gestion', '25,00')), lignes: [L(1, 'REF-5', 25, 'Frais de gestion')] });
      assert.equal(r.length, 1);
      assert.ok(proche(r[0].y, 0.2, 0.01));
    });
    test('deux rangées possibles : aucun repère', () => {
      const r = repererFacture({ pages: pagesF(rangee(0.2, 'Frais Gestion', '25,00'), rangee(0.4, 'Gestion des frais', '25,00')), lignes: [L(1, null, 25, 'Frais de gestion')] });
      assert.equal(r.length, 0);
    });
    test('un seul mot en commun : aucun repère', () => {
      const r = repererFacture({ pages: pagesF(rangee(0.2, 'Frais divers', '25,00')), lignes: [L(1, null, 25, 'Frais de gestion')] });
      assert.equal(r.length, 0);
    });
    test('mots présents mais montant différent : aucun repère ; un seul mot significatif (les autres sont des mots vides) : aucun repère', () => {
      assert.equal(repererFacture({ pages: pagesF(rangee(0.2, 'Frais Gestion', '26,00')), lignes: [L(1, null, 25, 'Frais de gestion')] }).length, 0);
      assert.equal(repererFacture({ pages: pagesF(rangee(0.2, 'Gestion', '25,00')), lignes: [L(1, null, 25, 'La gestion du')] }).length, 0);
    });
  });
  describe('O : l\'ordre des lignes départage les rangées identiques', () => {
    const bloc = (y) => [rangee(y, 'REF-1', 'Article inventé', '10,00')];
    const T = rangee(0.01, 'Facture n° 1002 du 05/11/2032');   // O exige un document prouvé seul : la facture porte son numéro
    test('deux lignes identiques, deux rangées identiques (deux blocs) : posées dans l\'ordre', () => {
      const r = repererFacture({ pages: [[T, ...bloc(0.2), ...bloc(0.6)]], lignes: [L(1, 'REF-1', 10), L(2, 'REF-1', 10)], numero: '1002' });
      assert.equal(r.length, 2);
      assert.ok(yDe(r, 1) < yDe(r, 2));
    });
    test('deux lignes identiques et UNE seule rangée : rien (plus de lignes que de rangées)', () => {
      assert.equal(repererFacture({ pages: [[T, ...bloc(0.2)]], lignes: [L(1, 'REF-1', 10), L(2, 'REF-1', 10)], numero: '1002' }).length, 0);
    });
    test('trois lignes, deux rangées possibles : rien pour ces lignes', () => {
      assert.equal(repererFacture({ pages: [[T, ...bloc(0.2), ...bloc(0.6)]], lignes: [L(1, 'REF-1', 10), L(2, 'REF-1', 10), L(3, 'REF-1', 10)], numero: '1002' }).length, 0);
    });
    test('ordre inversé incompatible : la ligne 2 est trouvée plus haut que la ligne 1 : rien', () => {
      // ligne 1 : deux rangées possibles (0.3 et 0.6) ; ligne 2 : une seule, tout en haut (0.1) -> aucune solution croissante
      const pages = [[rangee(0.1, 'REF-2', 'Autre', '5,00'), rangee(0.3, 'REF-1', 'Article inventé', '10,00'), rangee(0.6, 'REF-1', 'Article inventé', '10,00')]];
      const r = repererFacture({ pages, lignes: [L(1, 'REF-1', 10), L(2, 'REF-2', 5)] });
      assert.deepEqual(r.map((x) => x.position), [2], 'la ligne 2 garde son cadre unique, la ligne 1 (ambiguë) n\'en reçoit pas');
    });
    test('solutions multiples non uniques : rien', () => {
      // lignes 1 et 2 identiques, trois rangées identiques : (1,2), (1,3), (2,3) -> aucune ligne n\'est sûre
      const pages = [[...bloc(0.1), ...bloc(0.3), ...bloc(0.6)]];
      assert.equal(repererFacture({ pages, lignes: [L(1, 'REF-1', 10), L(2, 'REF-1', 10)] }).length, 0);
    });
    test('une ligne trouvée par sa référence plus bas que la rangée d\'une ligne suivante : O ne pose rien', () => {
      // ligne 1 : unique à 0.7 ; lignes 2 et 3 identiques sur 0.2 et 0.4 (ambiguës) -> incohérence d'ordre, O ne pose rien pour 2 et 3
      const pages = [[...bloc(0.2), ...bloc(0.4), rangee(0.7, 'REF-9', 'Premier article', '7,00')]];
      const r = repererFacture({ pages, lignes: [L(1, 'REF-9', 7), L(2, 'REF-1', 10), L(3, 'REF-1', 10)] });
      assert.deepEqual(r.map((x) => x.position), [1]);
    });
    test('une ligne trouvée par sa référence encadre les autres : l\'ordre complète le reste', () => {
      const pages = [[T, ...bloc(0.2), rangee(0.4, 'REF-9', 'Milieu', '7,00'), ...bloc(0.6)]];
      const r = repererFacture({ pages, lignes: [L(1, 'REF-1', 10), L(2, 'REF-9', 7), L(3, 'REF-1', 10)], numero: '1002' });
      assert.equal(r.length, 3);
      assert.ok(yDe(r, 1) < yDe(r, 2) && yDe(r, 2) < yDe(r, 3));
    });
    test('une rangée n\'est donnée qu\'à une ligne : ligne déjà posée par référence, une autre ligne ne la reprend pas', () => {
      const pages = [[...bloc(0.2)]];
      const r = repererFacture({ pages, lignes: [L(1, 'REF-1', 10), L(2, 'REF-1', 10)] });
      assert.equal(r.length, 0);
    });
  });
  describe('relecture : S ne garde que le signe', () => {
    test('colonne montant : le dernier décimal ne départage jamais deux rangées de même signe (un TTC peut être en dernier)', () => {
      const pages = [[rangee(0.2, 'REF-1', 'Art', '12,00', '14,40'), rangee(0.4, 'REF-1', 'Art', '10,00', '12,00')]];
      assert.equal(repererFacture({ pages, lignes: [L(1, 'REF-1', 12)] }).length, 0);
    });
    test('une rangée dont le dernier décimal est l\'opposé du HT est écartée (signe contraire)', () => {
      const pages = [[rangee(0.2, 'REF-1', 'Art', '12,00'), rangee(0.4, 'REF-1', 'Art', '-12,00')]];
      assert.ok(proche(repererFacture({ pages, lignes: [L(1, 'REF-1', 12)] })[0].y, 0.2, 0.01));
      assert.ok(proche(repererFacture({ pages, lignes: [L(1, 'REF-1', -12)] })[0].y, 0.4, 0.01));
    });
    test('quantité et prix qui se croisent : aucun cadre', () => {
      const pages = [[rangee(0.2, 'REF-1', '2', '10,00', '5,00'), rangee(0.4, 'REF-1', '1', '5,00', '10,00')]];
      assert.equal(repererFacture({ pages, lignes: [L(1, 'REF-1', 5)] }).length, 0);
    });
    test('le moins typographique (U+2212) et le moins final sont reconnus', () => {
      for (const neg of ['\u221240,32', '40,32-', '-40,32']) {
        const pages = [[rangee(0.2, 'REF-9', 'Remise', '40,32'), rangee(0.4, 'REF-9', 'Remise', neg)]];
        const r = repererFacture({ pages, lignes: [L(1, 'REF-9', -40.32)] });
        assert.equal(r.length, 1, neg);
        assert.ok(proche(r[0].y, 0.4, 0.01), neg);
      }
    });
  });
  describe('relecture : montant nul', () => {
    test('colonne remise ou quantité à 0,00 sur une rangée payante : aucun cadre pour la ligne à zéro', () => {
      const a = [[rangee(0.2, 'REF-1', 'Art', '1', '35,00', '0,00', '35,00')]];
      const b = [[rangee(0.2, 'REF-1', 'Art', '0,00', '35,00', '35,00')]];
      assert.equal(repererFacture({ pages: a, lignes: [L(1, 'REF-1', 0)] }).length, 0);
      assert.equal(repererFacture({ pages: b, lignes: [L(1, 'REF-1', 0)] }).length, 0);
    });
    test('une autre ligne payante de même référence : la ligne payante garde son cadre, la ligne à zéro n\'en prend pas', () => {
      const pages = [[rangee(0.2, 'REF-1', 'Art', '1', '35,00', '0,00', '35,00')]];
      const r = repererFacture({ pages, lignes: [L(1, 'REF-1', 35), L(2, 'REF-1', 0)] });
      assert.deepEqual(r.map((x) => x.position), [1]);
    });
    test('ligne à zéro : le dernier décimal de la rangée doit être zéro', () => {
      assert.equal(repererFacture({ pages: [[rangee(0.2, 'REF-1', 'Art', '0,00', '4,00')]], lignes: [L(1, 'REF-1', 0)] }).length, 0);
      assert.equal(repererFacture({ pages: [[rangee(0.2, 'REF-1', 'Art', '4,00', '0,00')]], lignes: [L(1, 'REF-1', 0)] }).length, 1);
    });
  });
  describe('relecture : F plus prudent', () => {
    const pagesF = (...rgs) => [rgs];
    test('le montant doit être le dernier décimal de la rangée', () => {
      const r = repererFacture({ pages: pagesF(rangee(0.2, 'Frais Gestion', '25,00', '30,00')), lignes: [L(1, null, 25, 'Frais de gestion')] });
      assert.equal(r.length, 0);
    });
    test('la ligne a une référence : une rangée qui commence par une autre référence est refusée', () => {
      const r = repererFacture({ pages: pagesF(rangee(0.2, 'ZZZ-9', 'Raccord tube cuivre 22', '25,00', '1,20', '30,00')), lignes: [L(1, 'ABC-1', 30, 'Tube cuivre')] });
      assert.equal(r.length, 0);
      const r2 = repererFacture({ pages: pagesF(rangee(0.2, 'ZZZ-9', 'Raccord tube cuivre 22', '1,20', '25,00')), lignes: [L(1, 'ABC-1', 25, 'Tube cuivre')] });
      assert.equal(r2.length, 0);
    });
    test('un sous-total ou un total n\'est jamais une ligne', () => {
      assert.equal(repererFacture({ pages: pagesF(rangee(0.2, 'Sous-total frais gestion', '25,00')), lignes: [L(1, null, 25, 'Frais de gestion')] }).length, 0);
      assert.equal(repererFacture({ pages: pagesF(rangee(0.2, 'Total frais gestion', '25,00')), lignes: [L(1, null, 25, 'Frais de gestion')] }).length, 0);
    });
    test('deux mots seulement : ils doivent faire toute la désignation de la rangée ; trois mots suffisent', () => {
      assert.equal(repererFacture({ pages: pagesF(rangee(0.2, 'Frais de gestion annuels', '25,00')), lignes: [L(1, null, 25, 'Gestion frais')] }).length, 0);
      assert.equal(repererFacture({ pages: pagesF(rangee(0.2, 'Frais de gestion annuels', '25,00')), lignes: [L(1, null, 25, 'Frais gestion annuels')] }).length, 1);
    });
  });
  describe('relecture : signe contraire sur la rangée (avant O)', () => {
    test('deux lignes de même référence, +10 puis -10 : chacune sur la rangée de son signe, ou aucun cadre', () => {
      const pages = [[rangee(0.2, 'REF-9', 'Art', '10,00', '20,00'), rangee(0.4, 'REF-9', 'Art', '-10,00', '20,00')]];
      const r = repererFacture({ pages, lignes: [L(1, 'REF-9', -10), L(2, 'REF-9', 10)] });
      for (const x of r) assert.ok(proche(x.y, x.position === 1 ? 0.4 : 0.2, 0.01), `ligne ${x.position}`);
    });
  });
  describe('relecture : relevé de plusieurs factures, O désactivé', () => {
    const bloc = (y) => [rangee(y, 'REF-1', 'Article inventé', '10,00')];
    test('« relevé de factures » : les deux lignes identiques ne sont plus départagées par l\'ordre', () => {
      const pages = [[rangee(0.05, 'Relevé de factures du mois'), ...bloc(0.2), ...bloc(0.6)]];
      assert.equal(repererFacture({ pages, lignes: [L(1, 'REF-1', 10), L(2, 'REF-1', 10)] }).length, 0);
    });
    test('deux numéros de facture différents dans le PDF : O désactivé', () => {
      const pages = [[rangee(0.05, 'Facture n° 10001 du 01/01/2032'), ...bloc(0.2), rangee(0.4, 'Facture n° 10002 du 02/01/2032'), ...bloc(0.6)]];
      assert.equal(repererFacture({ pages, lignes: [L(1, 'REF-1', 10), L(2, 'REF-1', 10)] }).length, 0);
    });
    test('relevé : les cadres par référence et par désignation restent posés', () => {
      const pages = [[rangee(0.05, 'Relevé de factures du mois'), rangee(0.2, 'REF-1', 'Art', '10,00')]];
      assert.equal(repererFacture({ pages, lignes: [L(1, 'REF-1', 10)] }).length, 1);
    });
    test('positions de lignes non uniques : O ne joue pas', () => {
      const pages = [[...bloc(0.2), ...bloc(0.6)]];
      assert.equal(repererFacture({ pages, lignes: [L(1, 'REF-1', 10), L(1, 'REF-1', 10)] }).length, 0);
    });
  });
  describe('non-régression : tout cadre posé par la règle d\'avant reste posé', () => {
    const L3 = (position, ref, montant, designation = 'Désignation inventée') => ({ position, reference_fournisseur: ref, designation, quantite: 1, montant_ht: montant });
    const cle = (x) => `${x.nature}:${x.position}:${x.page}:${x.y}`;
    const memesCadres = (pages, lignes, extra = {}) => {
      const avant = repererFactureAvant({ pages, lignes, ...extra }), apres = repererFacture({ pages, lignes, ...extra });
      const ap = new Set(apres.map(cle));
      for (const a of avant) assert.ok(ap.has(cle(a)), `le cadre ${cle(a)} a disparu`);
      return apres;
    };
    const lignesDeBase = [L3(1, 'REF-1', 10), L3(2, 'REF-2', 20, 'Relevé topographique'), L3(3, 'REF-3', -5)];
    const rangeesDeBase = [rangee(0.30, 'REF-1', 'Article inventé', '1', '10,00'), rangee(0.35, 'REF-2', 'Relevé topographique', '1', '20,00'), rangee(0.40, 'REF-3', 'Remise', '1', '-5,00')];
    const parasites = {
      'date seule': rangee(0.05, '05/11/2032'),
      'numéro de client seul': rangee(0.06, '4411002'),
      'numéro de bon seul': rangee(0.07, '910001234'),
      'téléphone seul': rangee(0.08, '04 92 00 00 00'),
      'avoir déduit dans une désignation': rangee(0.09, 'Avoir n° 12 du 01/12 déduit'),
      'facture d\'acompte datée': rangee(0.10, 'Facture d\'acompte du 01/02', '3,00'),
      'pied de page': rangee(0.95, 'Facture payable à 30 jours'),
    };
    for (const [nom, rang] of Object.entries(parasites)) {
      test(`une facture avec ${nom} : mêmes cadres qu'avant`, () => {
        const r = memesCadres([[rang, ...rangeesDeBase]], lignesDeBase, { numero: '910001235' });
        assert.equal(r.length, 3);
      });
    }
    test('avoir « AVOIR N° AV-12 » entre deux factures : aucun cadre d\'avant ne disparaît, O ne prend rien de l\'avoir', () => {
      const pages = [[rangee(0.02, 'Facture n° 1001 du 01/01/2032'), rangee(0.05, 'REF-1', 'Article inventé', '10,00'), rangee(0.08, 'REF-1', 'Article inventé', '10,00'),
        rangee(0.2, 'AVOIR N° AV-12'), rangee(0.23, 'REF-1', 'Article inventé', '10,00'), rangee(0.26, 'REF-1', 'Article inventé', '10,00'),
        rangee(0.4, 'Facture n° 1002 du 02/01/2032'), rangee(0.43, 'REF-1', 'Article inventé', '10,00'), rangee(0.46, 'REF-1', 'Article inventé', '10,00')]];
      const lignes = [L3(1, 'REF-1', 10), L3(2, 'REF-1', 10)];
      const r = memesCadres(pages, lignes, { numero: '1002' });
      assert.equal(r.filter((x) => proche(x.y, 0.23, 0.01) || proche(x.y, 0.26, 0.01)).length, 0);
    });
    test('une facture suivie d\'un bon de livraison valorisé joint : O ne prend rien dans le bon', () => {
      const pages = [[rangee(0.02, 'Facture n° 1002 du 02/01/2032'), rangee(0.1, 'REF-1', 'Article inventé', '10,00'), rangee(0.14, 'Net à payer', '12,00'),
        rangee(0.4, 'Bon de livraison n° 778'), rangee(0.43, 'REF-1', 'Article inventé', '10,00'), rangee(0.46, 'REF-1', 'Article inventé', '10,00')]];
      const r = memesCadres(pages, [L3(1, 'REF-1', 10), L3(2, 'REF-1', 10)], { numero: '1002' });
      assert.equal(r.filter((x) => x.y > 0.3).length, 0);
    });
    test('un devis avant la facture : O ne prend rien dans le devis', () => {
      const pages = [[rangee(0.02, 'Devis n° D-55'), rangee(0.05, 'REF-1', 'Article inventé', '10,00'), rangee(0.08, 'REF-1', 'Article inventé', '10,00'),
        rangee(0.4, 'Facture n° 1002 du 02/01/2032'), rangee(0.43, 'REF-1', 'Article inventé', '10,00'), rangee(0.46, 'REF-1', 'Article inventé', '10,00')]];
      const r = memesCadres(pages, [L3(1, 'REF-1', 10), L3(2, 'REF-1', 10)], { numero: '1002' });
      assert.equal(r.filter((x) => x.y < 0.3).length, 0);
    });
    test('un « Sous-total » seul candidat reste candidat (jamais retiré quand il est seul)', () => {
      const pages = [[rangee(0.2, 'Sous-total Tube cuivre', '12,00')]];
      const r = repererFacture({ pages, lignes: [{ position: 1, reference_fournisseur: null, designation: 'Tube cuivre', quantite: 1, montant_ht: 12 }] });
      assert.deepEqual(r, repererFactureAvant({ pages, lignes: [{ position: 1, reference_fournisseur: null, designation: 'Tube cuivre', quantite: 1, montant_ht: 12 }] }));
    });
    test('deux rangées dont un « Sous-total » (ligne sans référence) : le sous-total est écarté, la vraie ligne est posée', () => {
      const pages = [[rangee(0.2, 'Tube cuivre', '1', '12,00'), rangee(0.6, 'Sous-total Tube cuivre', '12,00')]];
      const r = repererFacture({ pages, lignes: [{ position: 1, reference_fournisseur: null, designation: 'Tube cuivre', quantite: 1, montant_ht: 12 }] });
      assert.equal(r.length, 1);
      assert.ok(proche(r[0].y, 0.2, 0.01));
    });
    test('un seul candidat après écart de signe ne remplace jamais le choix de la règle par référence', () => {
      const pages = [[rangee(0.2, 'REF-1', 'Art', '10,00', '12,00'), rangee(0.4, 'REF-1', 'Art', '-10,00', '12,00')]];
      const lignes = [L3(1, 'REF-1', 10)];
      const apres = memesCadres(pages, lignes);
      assert.ok(apres.length === 0 || proche(apres[0].y, 0.2, 0.01));
    });
  });
  describe('PDF de plusieurs factures : O reste dans le segment de SA facture, prouvé des deux côtés', () => {
    const L2 = (position, ref, montant) => ({ position, reference_fournisseur: ref, designation: 'Désignation inventée', quantite: 1, montant_ht: montant });
    const bloc = (y) => rangee(y, 'REF-1', 'Article inventé', '10,00');
    const entete = (y, n) => rangee(y, `Facture n° ${n} du 01/01/2032`);
    const jumelles = [L2(1, 'REF-1', 10), L2(2, 'REF-1', 10)];
    const surLesDeux = (r, a, b) => r.length === 2 && proche(Math.min(...r.map((x) => x.y)), a, 0.01) && proche(Math.max(...r.map((x) => x.y)), b, 0.01);
    // trois factures dans le même PDF ; chacune porte la même ligne « REF-1 » à 10,00
    const trois = () => [[entete(0.05, '1001'), bloc(0.1), entete(0.2, '1002'), bloc(0.3), bloc(0.4), entete(0.5, '1003'), bloc(0.6)]];
    test('deux lignes jumelles de la facture 1002 : prises dans son segment, jamais dans les factures voisines', () => {
      assert.ok(surLesDeux(repererFacture({ pages: trois(), lignes: jumelles, numero: '1002' }), 0.3, 0.4));
    });
    test('le numéro vient aussi de l\'extraction', () => {
      assert.equal(repererFacture({ pages: trois(), lignes: jumelles, extraction: { numero: '1002' } }).length, 2);
    });
    test('trois lignes jumelles pour deux rangées du segment : rien (jamais la rangée d\'une autre facture)', () => {
      assert.equal(repererFacture({ pages: trois(), lignes: [...jumelles, L2(3, 'REF-1', 10)], numero: '1002' }).length, 0);
    });
    test('une seule ligne dans le segment 1003 : posée dans son segment', () => {
      const r = repererFacture({ pages: trois(), lignes: [L2(1, 'REF-1', 10)], numero: '1003' });
      assert.equal(r.length, 1);
      assert.ok(proche(r[0].y, 0.6, 0.01));
    });
    test('numéro absent ou inconnu : O coupé', () => {
      assert.equal(repererFacture({ pages: trois(), lignes: jumelles }).length, 0);
      assert.equal(repererFacture({ pages: trois(), lignes: jumelles, numero: '9999' }).length, 0);
    });
    test('numéro en double (deux segments séparés) : O coupé', () => {
      const pages = [[entete(0.05, '1002'), bloc(0.1), bloc(0.2), entete(0.3, '1001'), bloc(0.4), entete(0.5, '1002'), bloc(0.6), bloc(0.7)]];
      assert.equal(repererFacture({ pages, lignes: jumelles, numero: '1002' }).length, 0);
    });
    test('l\'en-tête répété en haut de chaque page de la même facture ne fait qu\'un segment', () => {
      const pages = [[entete(0.05, '1002'), bloc(0.1)], [entete(0.05, '1002'), bloc(0.1), entete(0.3, '1003'), bloc(0.4)]];
      const r = repererFacture({ pages, lignes: jumelles, numero: '1002' });
      assert.equal(r.length, 2);
      assert.deepEqual(r.map((x) => x.page).sort(), [1, 2]);
    });
    describe('le numéro est lu en ENTIER (tirets, barres, espaces)', () => {
      for (const [nom, num] of [['tirets', (k) => `FA-2026-00${k}`], ['barre', (k) => `2026/00${k}`], ['espaces', (k) => `F 2026 00${k}`], ['chiffres', (k) => `91000120${k}`]]) {
        test(`numéros à ${nom} : trois factures, seule la deuxième est prise`, () => {
          const pages = [[entete(0.05, num(1)), bloc(0.1), entete(0.2, num(2)), bloc(0.3), bloc(0.4), entete(0.5, num(3)), bloc(0.6)]];
          assert.ok(surLesDeux(repererFacture({ pages, lignes: jumelles, numero: num(2) }), 0.3, 0.4));
        });
      }
      test('910001234 contre 9100012340 : deux numéros différents', () => {
        const pages = [[entete(0.05, '910001234'), bloc(0.1), bloc(0.2), entete(0.3, '9100012340'), bloc(0.4), bloc(0.5)]];
        assert.ok(surLesDeux(repererFacture({ pages, lignes: jumelles, numero: '910001234' }), 0.1, 0.2));
        assert.ok(surLesDeux(repererFacture({ pages, lignes: jumelles, numero: '9100012340' }), 0.4, 0.5));
      });
      test('« 1002 » puis « 1002 B » : deux documents', () => {
        const pages = [[entete(0.05, '1002'), bloc(0.1), bloc(0.2), entete(0.3, '1002 B'), bloc(0.4), bloc(0.5)]];
        assert.ok(surLesDeux(repererFacture({ pages, lignes: jumelles, numero: '1002' }), 0.1, 0.2));
      });
      test('en-tête qui cite un autre numéro : le numéro lu est celui de toute la phrase, O coupé', () => {
        const pages = [[rangee(0.05, 'Facture n° 1002 annule et remplace la facture n° 1001'), bloc(0.1), bloc(0.2)]];
        assert.equal(repererFacture({ pages, lignes: jumelles, numero: '1002' }).length, 0);
        assert.equal(repererFacture({ pages, lignes: jumelles, numero: '1001' }).length, 0);
      });
    });
    describe('formes d\'en-tête reconnues', () => {
      const deux = (...entete) => [[...entete, bloc(0.3), bloc(0.4)]];
      for (const [nom, lignesEntete] of [
        ['« N° de facture : X »', [rangee(0.05, 'N° de facture : 1002')]],
        ['« FACTURE X »', [rangee(0.05, 'FACTURE 1002')]],
        ['« Facture : X »', [rangee(0.05, 'Facture : 1002')]],
        ['« Facture d\'acompte n° X »', [rangee(0.05, 'Facture d\'acompte n° 1002')]],
        ['« Facture | n° X » en deux cellules', [rangee(0.05, 'Facture', 'n° 1002')]],
        ['« Facture N° | Date » puis la valeur sur la rangée suivante', [rangee(0.05, 'Facture N°', 'Date'), rangee(0.06, '1002', '01/01/2032')]],
      ]) {
        test(nom, () => assert.equal(repererFacture({ pages: deux(...lignesEntete), lignes: jumelles, numero: '1002' }).length, 2));
      }
      test('un en-tête non reconnu (aucun mot « facture » ni numéro seul) : O coupé', () => {
        assert.equal(repererFacture({ pages: deux(rangee(0.05, 'Document 1002 du 01/01/2032')), lignes: jumelles, numero: '1002' }).length, 0);
      });
      test('une rangée « Facture » dont le numéro n\'est pas reconnu : un autre document possible, O coupé sans segment prouvé', () => {
        assert.equal(repererFacture({ pages: deux(rangee(0.04, 'Facture jointe en annexe'), rangee(0.05, 'Facture n° 1002 du 01/01/2032')), lignes: jumelles, numero: '1002' }).length, 2, 'segment de 1002 prouvé après l\'annexe');
        assert.equal(repererFacture({ pages: [[entete(0.05, '1002'), bloc(0.1), rangee(0.15, 'Facture jointe en annexe'), bloc(0.2)]], lignes: jumelles, numero: '1002' }).length, 0, 'l\'annexe ferme le segment : une seule rangée dedans');
      });
    });
    describe('fin de segment', () => {
      test('un avoir entre deux factures ferme le segment de la première', () => {
        const pages = [[entete(0.05, '1001'), bloc(0.1), rangee(0.15, 'Avoir n° 77 du 02/01/2032'), bloc(0.2), entete(0.3, '1002'), bloc(0.4), bloc(0.5)]];
        assert.equal(repererFacture({ pages, lignes: jumelles, numero: '1001' }).length, 0, 'une seule rangée avant l\'avoir');
        assert.ok(surLesDeux(repererFacture({ pages, lignes: jumelles, numero: '1002' }), 0.4, 0.5));
      });
      test('« avoir de prix… » dans une désignation n\'ouvre pas un document', () => {
        const pages = [[entete(0.05, '1002'), bloc(0.1), rangee(0.15, 'avoir de prix sur le transport', '1', '2,00'), bloc(0.2)]];
        assert.equal(repererFacture({ pages, lignes: jumelles, numero: '1002' }).length, 2);
      });
      test('« net à payer » ferme le segment : les rangées d\'après ne sont pas prises', () => {
        const pages = [[entete(0.05, '1001'), bloc(0.1), rangee(0.15, 'Net à payer', '12,00'), bloc(0.2), entete(0.3, '1002'), bloc(0.4)]];
        assert.equal(repererFacture({ pages, lignes: jumelles, numero: '1001' }).length, 0);
        const apres = [[entete(0.05, '1001'), bloc(0.1), bloc(0.2), rangee(0.25, 'Total TTC', '24,00'), bloc(0.3), entete(0.4, '1002'), bloc(0.5)]];
        assert.ok(surLesDeux(repererFacture({ pages: apres, lignes: jumelles, numero: '1001' }), 0.1, 0.2));
      });
      test('récapitulatif « relevé de factures » en tête et en fin : jamais pris pour des lignes ni pour des en-têtes', () => {
        const pages = [[rangee(0.01, 'Relevé de factures'), rangee(0.02, 'Facture', 'n° 1001', '12,00'), rangee(0.03, 'Facture', 'n° 1002', '24,00'), entete(0.05, '1001'), bloc(0.1), entete(0.2, '1002'), bloc(0.3), bloc(0.4), rangee(0.8, 'Relevé de factures'), bloc(0.9)]];
        assert.ok(surLesDeux(repererFacture({ pages, lignes: jumelles, numero: '1002' }), 0.3, 0.4));
        assert.equal(repererFacture({ pages, lignes: [L2(1, 'REF-1', 10)], numero: '1001' }).length, 1, 'une ligne, une rangée dans son segment');
      });
      test('un relevé sans aucun en-tête de facture exploitable : O coupé', () => {
        const pages = [[rangee(0.05, 'Relevé de factures du mois'), rangee(0.06, 'Facture', 'n° 1001', '12,00'), rangee(0.07, 'Facture', 'n° 1002', '24,00'), bloc(0.2), bloc(0.6)]];
        assert.equal(repererFacture({ pages, lignes: jumelles, numero: '1002' }).length, 0);
      });
    });
    describe('numéro écrit seul sur sa rangée (en-tête de page de certains fournisseurs)', () => {
      const seul = (y, n) => rangee(y, n);
      test('un seul numéro de cette forme dans le PDF : un seul document, tout le PDF', () => {
        const pages = [[seul(0.02, '910001234'), bloc(0.1), bloc(0.2)], [seul(0.02, '910001234')]];
        assert.equal(repererFacture({ pages, lignes: jumelles, numero: '910001234' }).length, 2);
      });
      test('un AUTRE numéro de même forme seul sur une rangée (autre facture, numéro de client, de bon) : on ne sait pas ce que c\'est, O coupé', () => {
        const pages = [[seul(0.02, '910001234'), bloc(0.1), bloc(0.2)], [seul(0.02, '910001235'), bloc(0.1), bloc(0.2)]];
        assert.equal(repererFacture({ pages, lignes: jumelles, numero: '910001235' }).length, 0);
        assert.equal(repererFacture({ pages, lignes: jumelles, numero: '910001234' }).length, 0);
      });
      test('une date, un numéro d\'une autre forme seul sur une rangée n\'ouvre rien et ne coupe rien', () => {
        const pages = [[seul(0.01, '05/11/2032'), seul(0.015, 'BSSK9'), seul(0.02, '910001234'), bloc(0.1), bloc(0.2)]];
        assert.equal(repererFacture({ pages, lignes: jumelles, numero: '910001234' }).length, 2);
      });
      test('un numéro trop court (moins de 6 caractères) écrit seul n\'ouvre pas un document', () => {
        assert.equal(repererFacture({ pages: [[seul(0.02, '1002'), bloc(0.1), bloc(0.2)]], lignes: jumelles, numero: '1002' }).length, 0);
      });
      test('numéro de la facture jamais écrit seul : O coupé', () => {
        assert.equal(repererFacture({ pages: [[bloc(0.1), bloc(0.2)]], lignes: jumelles, numero: '910001234' }).length, 0);
      });
    });
    test('« relevé de factures » sans en-têtes exploitables : O coupé même avec un numéro', () => {
      const pages = [[rangee(0.05, 'Relevé de factures du mois'), bloc(0.2), bloc(0.6)]];
      assert.equal(repererFacture({ pages, lignes: jumelles, numero: '1002' }).length, 0);
    });
    test('une ligne dont l\'unique rangée est dans une autre facture du PDF : la référence garde son cadre, O coupé', () => {
      const pages = [[entete(0.05, '1001'), rangee(0.1, 'REF-7', 'Autre', '4,00'), entete(0.2, '1002'), bloc(0.3), bloc(0.4)]];
      const r = repererFacture({ pages, lignes: [L2(1, 'REF-7', 4), L2(2, 'REF-1', 10), L2(3, 'REF-1', 10)], numero: '1002' });
      assert.deepEqual(r.map((x) => x.position), [1], 'la ligne 1 garde le cadre que la référence lui donne (jamais effacé) ; O est coupé pour les lignes 2 et 3');
    });
    test('des rangées jumelles qui diffèrent d\'un mot : jamais prises par l\'ordre (une rangée illisible laisserait la jumelle prise à tort)', () => {
      const pages = [[entete(0.05, '1002'), rangee(0.1, 'REF-1', 'Article inventé', '10,00'), rangee(0.2, 'REF-1', 'Autre libellé', '10,00')]];
      assert.equal(repererFacture({ pages, lignes: [L2(1, 'REF-1', 10), L2(2, 'REF-1', 10)], numero: '1002' }).length, 0);
    });
  });
  describe('ORACLE', () => {
    const FORMATS_NUMERO = [(k) => String(910001000 + k), (k) => `FA-2026-00${k}`, (k) => `2026/00${k}`, (k) => `F 2026 00${k}`];
    const enteteDe = (num, h) => [
      [[`Facture n° ${num} du 01/01/2032`]], [[`N° de facture : ${num}`]], [[`FACTURE ${num}`]], [[`Facture d'acompte n° ${num}`]],
      [['Facture N°', 'Date'], [num, '01/01/2032']], [['Facture', `n° ${num}`]],
    ][h];
    const fabriquerGenerateur = (graineDepart) => {
      let graine = graineDepart;
      const alea = (n) => { graine = (graine * 1664525 + 1013904223) % 4294967296; return Math.floor((graine / 4294967296) * n); };
      const choisir = (t) => t[alea(t.length)];
      const virgule = (v) => v.toFixed(2).replace('.', ',');
      const REFS = ['REF-1', 'REF-2', 'REF-3', 'AB-100'], MOTS = ['tube', 'raccord', 'vis', 'joint', 'coude', 'cuivre', 'laiton', 'inox', 'frais', 'gestion', 'port', 'avoir'];
      const MONTANTS = [10, 10, 12, 35, 0, -10, -12, 0.01, 25];
      /**
       * Une facture fabriquée : { lignes, rgs (rangées de cellules, dans l'ordre du PDF), vraie (position -> indice de rangée, ou null si la vraie rangée a été RETIRÉE), texteVrai (position -> texte de la vraie rangée) }.
       * `retrait` : probabilité (sur 6) de retirer la vraie rangée d'une ligne (rangée illisible) ; la ligne n'a alors pas de parasite « même référence, même montant ».
       */
      const fabriquer = (formeImposee = null, retrait = 0) => {
        const nl = 1 + alea(6);
        const lignes = [], rgs = [], vraie = new Map(), texteVrai = new Map();
        const ajouter = (...cellules) => { rgs.push(cellules); return rgs.length - 1; };
        const forme = formeImposee ?? alea(6);   // une facture a UNE mise en page de colonnes ; les factures d'un même PDF aussi
        const rangeeDe = (i, ref, des, qte, montant) => {
          const m = virgule(montant), ttc = virgule(montant * 1.2);
          if (ref === null) return [des, String(qte), m];
          if (forme === 0) return [ref, des, String(qte), m];
          if (forme === 1) return [ref, des, String(qte), m, ttc];
          if (forme === 2) return [String(i), ref, des, String(qte), virgule(montant / 2), m];
          if (forme === 3) return [ref, des, String(qte), m, '0,00', m];
          if (forme === 4) return [ref, des, '0,00', m, m];
          return [ref, des, String(qte), virgule(montant / 2), m];
        };
        const retirees = new Set();
        for (let i = 1; i <= nl; i += 1) {
          const ref = alea(5) === 0 ? null : choisir(REFS);
          const des = Array.from({ length: 2 + alea(2) }, () => choisir(MOTS)).join(' ');
          const ht = choisir(MONTANTS);
          const montant = ref === null && ht === 0 ? 10 : ht;
          const qte = 1 + alea(3);
          lignes.push({ position: i, reference_fournisseur: ref, designation: des, quantite: qte, montant_ht: montant });
          const retiree = retrait > 0 && alea(6) < retrait;
          if (alea(3) === 0 && ref) ajouter(...rangeeDe(i, ref, des, 1, montant + 5 + alea(5)));   // même article, autre montant
          if (alea(4) === 0) ajouter(`Sous-total ${des}`, virgule(montant));
          texteVrai.set(i, rangeeDe(i, ref, des, qte, montant).join(' | '));
          const idx = ajouter(...rangeeDe(i, ref, des, qte, montant));
          vraie.set(i, idx);
          if (retiree) retirees.add(idx);
          if (alea(4) === 0 && !retiree) ajouter(...rangeeDe(i, choisir(REFS), 'Article parasite', 1, montant));   // autre référence ou même référence, autre libellé
        }
        // Une ligne n'est retirée que si aucune autre rangée ne peut passer pour elle (même référence et même montant, ou mêmes mots et même montant) : une rangée qui se fait passer pour elle est un
        // cas que le moteur ne peut pas distinguer (la rangée d'un article non extrait), pas un cas qu'il doit résoudre.
        for (const idx of [...retirees]) {
          const pos = [...vraie].find(([, k]) => k === idx)[0];
          const l = lignes[pos - 1], m = Math.abs(l.montant_ht);
          const parDecimal = (c) => c.some((x) => Number.isFinite(Number(String(x).replace(',', '.'))) && Math.abs(Math.abs(Number(String(x).replace(',', '.'))) - m) < 0.005);
          const sosie = rgs.some((c, k) => k !== idx && parDecimal(c) && ((l.reference_fournisseur && (c[0] === l.reference_fournisseur || c[1] === l.reference_fournisseur)) || c.join(' ').toLowerCase().includes(l.designation.toLowerCase())));
          if (sosie) { retirees.delete(idx); }
        }
        if (retirees.size) {   // les rangées retirées disparaissent, les indices se décalent
          const nouvelle = [], decalage = [];
          rgs.forEach((c, k) => { decalage.push(nouvelle.length); if (!retirees.has(k)) nouvelle.push(c); });
          for (const [pos, k] of [...vraie]) vraie.set(pos, retirees.has(k) ? null : decalage[k]);
          return { lignes, rgs: nouvelle, vraie, texteVrai };
        }
        return { lignes, rgs, vraie, texteVrai };
      };
      return { alea, choisir, fabriquer };
    };
    const rangsDe = (rgs) => rgs.map((cs, k) => rangee(0.02 + k * 0.0005, ...cs));
    /** Exigence : tout cadre posé est sur la vraie rangée, ou sur une rangée de même texte (et, en PDF multi-factures, de la facture traitée). */
    const verifier = (t, sortie, rgs, f, debut, longueur, avant = []) => {
      assert.equal(new Set(sortie.map((x) => `${x.page}:${x.y}`)).size, sortie.length, `tirage ${t} : une rangée donnée à deux lignes`);
      const cle = (x) => `${x.position}:${x.page}:${x.y}`;
      const ceuxDAvant = new Set(avant.map(cle));
      for (const a of avant) assert.ok(sortie.some((x) => cle(x) === cle(a)), `tirage ${t} : le cadre de la ligne ${a.position}, posé avant la PR, a disparu`);
      for (const x of sortie) {
        if (ceuxDAvant.has(cle(x))) continue;   // posé par la règle d'avant (référence, désignation) : jamais effacé, jamais jugé ici
        const k = Math.round((x.y - 0.02) / 0.0005);
        assert.ok(rgs[k] && rgs[k].join(' | ') === f.texteVrai.get(x.position), `tirage ${t} : la ligne ${x.position} est sur « ${rgs[k]?.join(' | ')} » au lieu de « ${f.texteVrai.get(x.position)} »`);
        assert.ok(k >= debut && k < debut + longueur, `tirage ${t} : la ligne ${x.position} est dans une autre facture`);
      }
    };
    test('une facture, avec rangées parasites et rangées illisibles (retirées) : tout cadre est sur la vraie rangée ou sur une rangée identique (1000 tirages, graine fixe)', () => {
      const { alea, fabriquer } = fabriquerGenerateur(1220);
      let posees = 0, lignesTotal = 0;
      for (let t = 0; t < 1000; t += 1) {
        const f = fabriquer(null, t % 2 === 0 ? 2 : 0);
        const num = FORMATS_NUMERO[alea(4)](1), h = alea(6);
        const entete = enteteDe(num, h);
        const rgs = [...entete, ...f.rgs];
        const sortie = repererFacture({ pages: [rangsDe(rgs)], lignes: f.lignes, numero: num });
        const avant = repererFactureAvant({ pages: [rangsDe(rgs)], lignes: f.lignes, numero: num });
        lignesTotal += f.lignes.length; posees += sortie.length;
        verifier(t, sortie, rgs, f, entete.length, f.rgs.length, avant.filter((x) => x.nature === 'ligne'));
      }
      assert.ok(posees > lignesTotal / 3, `assez de cadres posés pour que l'épreuve compte (${posees} sur ${lignesTotal})`);
    });
    test('trois factures dans un PDF (formats de numéro et d\'en-tête variés, avoirs voisins, récapitulatifs, rangées illisibles) : jamais la rangée d\'une autre facture (1000 tirages, graine fixe)', () => {
      const { alea, fabriquer } = fabriquerGenerateur(4242);
      let posees = 0, lignesTotal = 0;
      for (let t = 0; t < 1000; t += 1) {
        const forme = alea(6), fmt = FORMATS_NUMERO[alea(4)];
        const factures = [fabriquer(forme, t % 2 === 0 ? 2 : 0), fabriquer(forme, t % 2 === 0 ? 2 : 0), fabriquer(forme, t % 2 === 0 ? 2 : 0)];
        const cible = alea(3);
        if (alea(2) === 0) factures[(cible + 1) % 3] = { ...factures[cible], rgs: factures[cible].rgs.map((c) => [...c]) };   // une voisine qui reprend les rangées
        const rgs = [];
        if (alea(2) === 0) rgs.push(['Relevé de factures du mois'], ['Facture', `n° ${fmt(1)}`, '12,00'], ['Facture', `n° ${fmt(2)}`, '24,00']);
        let debut = 0;
        factures.forEach((f, k) => {
          if (k > 0 && alea(3) === 0) rgs.push(['Avoir n° 77 du 02/01/2032'], ['REF-9', 'Article d\'avoir', '1', '-5,00']);
          rgs.push(...enteteDe(fmt(1 + k), alea(6)));
          if (k === cible) debut = rgs.length;
          rgs.push(...f.rgs);
          if (alea(2) === 0) rgs.push(['Net à payer', '99,00']);
        });
        if (alea(2) === 0) rgs.push(['Relevé de factures du mois']);
        const f = factures[cible];
        const sortie = repererFacture({ pages: [rangsDe(rgs)], lignes: f.lignes, numero: fmt(1 + cible) });
        const avant = repererFactureAvant({ pages: [rangsDe(rgs)], lignes: f.lignes, numero: fmt(1 + cible) });
        lignesTotal += f.lignes.length; posees += sortie.length;
        verifier(t, sortie, rgs, f, debut, f.rgs.length, avant.filter((x) => x.nature === 'ligne'));
      }
      assert.ok(posees > lignesTotal / 4, `assez de cadres posés (${posees} sur ${lignesTotal})`);
    });
  });
});

describe('Règle commune du 21/12 : les appelants lisent les numéros des autres factures du même fichier', () => {
  // Un relevé INVENTÉ de deux factures (numéro seul en tête de page) ; la facture traitée achète puis rend le même article.
  const RELEVE = pdfEssai({ rangees: [
    ['FA-INV-0101', 'ART-001 | Article essai un | 2 U | 50,00 | 100,00', 'ART-005 | Couteau essai | 1 U | 7,00 | 7,00', 'ART-005 | Couteau essai | -1 U | 7,00 | -7,00', 'Total TTC | 120,00'],
    ['FA-INV-0102', 'ART-005 | Couteau essai | 1 U | 7,00 | 7,00', 'Total TTC | 8,40'],
  ] });
  const lignes = [ligneRef(1, 'ART-001', 100), ligneRef(2, 'ART-005', 7), ligneRef(3, 'ART-005', -7)];
  const extraction = { numero: 'FA-INV-0101', lignes_lues: [100, 7, -7] };
  test('rattrapage : avec les autres numéros du fichier, l\'achat et son retour ont chacun leur cadre ; la requête vise le fichier de la facture', async () => {
    const m = montageRattrapage({ octets: RELEVE, lignes, extraction, autres: ['FA-INV-0102', 'FA-INV-0101'] });
    const r = await appeler(m);
    assert.deepEqual([r.lecture, r.lignes_reperees], ['essai', 3]);
    assert.ok(m.lus.includes('autres:courrier/exemple.pdf'));
  });
  test('rattrapage : lecture des autres numéros en panne, ou aucun autre numéro : comportement d\'avant (une seule ligne repérée), jamais d\'erreur', async () => {
    for (const autres of ['panne', []]) {
      const r = await appeler(montageRattrapage({ octets: RELEVE, lignes, extraction, autres }));
      assert.deepEqual([r.ok, r.lecture, r.lignes_reperees], [true, 'essai', 1], JSON.stringify(autres));
    }
  });
  test('autresNumerosDuFichier : sous un point de reprise ; une panne rend [] et revient au point de reprise ; sans fichier : aucune requête', async () => {
    const journal = [];
    const cx = (panne) => ({ async interroger(sql, v) { journal.push(sql); if (sql === SQL_AUTRES_NUMEROS) { if (panne) throw new Error('panne'); return { rows: [{ numero: 'FA-1' }, { numero: null }, { numero: ' ' }] }; } return { rows: [] }; } });
    assert.deepEqual(await autresNumerosDuFichier(cx(false), 'courrier/a.pdf', FACTURE), ['FA-1']);
    assert.deepEqual(journal.splice(0), ['savepoint autres_numeros', SQL_AUTRES_NUMEROS, 'release savepoint autres_numeros']);
    assert.deepEqual(await autresNumerosDuFichier(cx(true), 'courrier/a.pdf', FACTURE), []);
    assert.deepEqual(journal.splice(0), ['savepoint autres_numeros', SQL_AUTRES_NUMEROS, 'rollback to savepoint autres_numeros', 'release savepoint autres_numeros']);
    assert.deepEqual(await autresNumerosDuFichier(cx(false), null, FACTURE), []);
    assert.deepEqual(journal, []);
    assert.match(SQL_AUTRES_NUMEROS, /^select f\.numero from public\.factures f where f\.fichier_path = \$1 and f\.id <> \$2::uuid/);
  });
  test('reperesDeLaLecture transmet `autresNumeros` (absent : comme avant)', async () => {
    const pages = (await lirePdf(RELEVE, { positions: true })).pages_positionnees;
    const lu = (autresNumeros) => reperesDeLaLecture({ pages, lignes: lignes.map(({ position, ...l }) => l), extraction, ...(autresNumeros ? { autresNumeros } : {}) }).filter((c) => c.nature === 'ligne').length;
    assert.deepEqual([lu(null), lu(['FA-INV-0102'])], [1, 3]);
  });
});
