// Le cadre jaune du NUMÉRO DE LA FACTURE (20/12/2026, migration 133, nature « facture »). Un test par critère (le nom commence par son numéro, N1 à N9), plus : relevé de deux factures,
// numéro contenu dans un plus long, base sans 133, lecture qui ne colle plus, rattrapage d'une facture déjà repérée, nombres rendus par le rattrapage.
// Le lot (passages) est testé dans achatsfactures-reperes-lot.test.js ; la base dans outils/base/tests/133_reperes_numero_facture.sql ; l'écran réel dans tests/e2e/achatsfactures-reperes.spec.js.
// Dépôt public : tout est inventé (« Fournisseur 1 », références et montants ronds).
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { lirePdf } from '../functions/src/base/lecture-factures/pdf.js';
import { repererFacture } from '../functions/src/base/lecture-factures/reperes.js';
import { noterReperesFacture, reperesDeLaLecture, sansCadresDEntete, NATURE_FACTURE, SQL_REPERES, SQL_LIGNES_POUR_REPERES } from '../functions/src/base/factures-reperes.js';
import { creerServiceRattrapageReperesFactures, SQL_FACTURE_ET_SCAN, ACTION_RATTRAPER_REPERES_FACTURES } from '../functions/src/base/factures-reperes-rattrapage.js';
import { NATURES_REPERES, ENTREE_NUMERO, TEXTES_REPERES, reperesLus, indexerReperes, cadresDeLigne, cadresDeBon, cadreDuNumero, cadresAPoser, statutReperes, cadresDeLigneEtDeSonBon, premiereLigneDuBon } from '../js/modules/achatsfactures/reperes-facture.js';
import { pdfDeRangees, ligne, texte, hautFraction } from './_factures-reperage-pdf.js';

const racine = new URL('..', import.meta.url);
const FACTURE = '22222222-2222-4222-8222-222222222222';
const ADMIN = 'administrateur@exemple.test';
const pagesDe = async (octets) => (await lirePdf(octets, { positions: true })).pages_positionnees;
const numeros = (liste) => liste.filter((c) => c.nature === 'facture');
const proche = (a, b, t = 0.02) => Math.abs(a - b) <= t;
// Des rangées écrites à la main (comme `pages_positionnees`) : chaque cellule a son cadre.
const cellule = (t, y, x = 0.1, l = 0.3) => ({ t, cadre: { x, y, l, h: 0.012 } });
const rangee = (y, ...textes) => textes.map((t, i) => cellule(t, y, 0.1 + 0.3 * i));

const LIGNES = [
  { position: 1, reference_fournisseur: 'REF-A1', designation: 'Tube cuivre 16 mm', quantite: 10, montant_ht: 600 },
  { position: 2, reference_fournisseur: 'REF-A2', designation: 'Raccord laiton', quantite: 4, montant_ht: 300 },
  { position: 3, reference_fournisseur: 'REF-B1', designation: 'Vis inox', quantite: 2, montant_ht: 150 },
];
const BONS = [
  { type: 'BL', numero: '100201', date: '2032-11-05', commande: null, chantier: 'CH-45', premiere_ligne: 1, derniere_ligne: 2 },
  { type: 'BL', numero: '100202', date: '2032-11-06', commande: null, chantier: 'CH-77', premiere_ligne: 3, derniere_ligne: 3 },
];
const EXTRACTION = { bons: BONS, lignes_lues: [600, 300, 150], numero: 'FA-133-001' };
/** Une facture d'une page : son en-tête « Facture N° … du … », deux bons, trois lignes, le total et le net à payer. `doublon` : la première ligne écrite une seconde fois. */
const pageFacture = ({ entete = 'Facture N° FA-133-001 du 05/11/2032', doublon = false } = {}) => [
  texte(780, entete), texte(700, 'BL n° 100201 du 05/11/2032'), texte(685, 'Chantier CH-45'), ligne(660, 'REF-A1', 'Tube cuivre 16 mm', '10', '600,00'), ligne(640, 'REF-A2', 'Raccord laiton', '4', '300,00'),
  texte(560, 'BL n° 100202 du 06/11/2032 CH-77'), ligne(540, 'REF-B1', 'Vis inox', '2', '150,00'), ...(doublon ? [ligne(520, 'REF-A1', 'Tube cuivre 16 mm', '10', '600,00')] : []),
  [{ x: 40, y: 500, t: 'TOTAL HT' }, { x: 480, y: 500, t: '1050,00' }], texte(380, 'Net à payer 1260,00'),
];
const plat = (liste) => liste.map((c) => [c.nature, c.position, c.page, c.x, c.y, c.largeur, c.hauteur]);
// Les cadres que rendait le module AVANT cette PR (commit 3a500052) sur ces deux PDF, relevés une fois : la preuve que les cadres de lignes, de bons et de chantiers n'ont pas bougé.
const AVANT_SIMPLE = [['ligne', 1, 1, 0.0656, 0.2065, 0.7839, 0.0129], ['ligne', 2, 1, 0.0656, 0.2302, 0.7839, 0.0129], ['ligne', 3, 1, 0.0656, 0.349, 0.7839, 0.0129], ['bl', 1, 1, 0.0656, 0.159, 0.1746, 0.0129],
  ['chantier', 1, 1, 0.0656, 0.1768, 0.0966, 0.0129], ['bl', 3, 1, 0.0656, 0.3252, 0.2172, 0.0129], ['chantier', 3, 1, 0.0656, 0.3252, 0.2172, 0.0129]];
const AVANT_DOUBLON = [['ligne', 2, 1, 0.0656, 0.2302, 0.7839, 0.0129], ['ligne', 3, 1, 0.0656, 0.349, 0.7839, 0.0129], ['ligne', 1, 1, 0.0656, 0.2065, 0.7839, 0.0129], ['bl', 1, 1, 0.0656, 0.159, 0.1746, 0.0129],
  ['chantier', 1, 1, 0.0656, 0.1768, 0.0966, 0.0129], ['bl', 3, 1, 0.0656, 0.3252, 0.2172, 0.0129], ['chantier', 3, 1, 0.0656, 0.3252, 0.2172, 0.0129]];

describe('N1 le numéro est cherché dans le segment prouvé de la facture, écrit en entier ; un seul cadre', () => {
  test('N1 un seul cadre « facture », sur la rangée de l\'en-tête, rattaché à la première ligne lue (jamais une ligne ajoutée à la main)', async () => {
    const pages = await pagesDe(pdfDeRangees([pageFacture()]));
    const liste = repererFacture({ pages, lignes: LIGNES, bons: BONS, extraction: EXTRACTION });
    const n = numeros(liste);
    assert.equal(n.length, 1);
    assert.deepEqual([n[0].position, n[0].page], [1, 1]);
    assert.ok(proche(n[0].y + n[0].hauteur / 2, hautFraction(780)), `le cadre est à la hauteur de l'en-tête : ${JSON.stringify(n[0])}`);
    assert.equal(liste.at(-1).nature, 'facture', 'toujours le dernier de la liste');
    // la première ligne LUE : une ligne ajoutée à la main en position 1 ne reçoit jamais le cadre
    const avecMain = [{ position: 1, reference_fournisseur: null, designation: 'Ajout', quantite: 1, montant_ht: 50, ajoutee_a_la_main: true }, ...LIGNES.map((l) => ({ ...l, position: l.position + 1 }))];
    assert.equal(numeros(repererFacture({ pages, lignes: avecMain, numero: 'FA-133-001' }))[0].position, 2);
    assert.deepEqual(numeros(repererFacture({ pages, lignes: [avecMain[0]], numero: 'FA-133-001' })), [], 'aucune ligne lue : aucun cadre');
  });
  test('N1 comparé sans espaces, sans ponctuation ni casse ; le numéro passé par l\'appelant ou celui de l\'analyse (comme avant)', () => {
    const pages = [[rangee(0.05, 'Facture n° fa 133 001 du 05/11/2032'), rangee(0.3, 'REF-A1', 'Tube cuivre 16 mm', '600,00'), rangee(0.6, 'Net à payer', '720,00')]];
    const lignes = [LIGNES[0]];
    for (const numero of ['FA-133-001', 'fa133001', 'Fa 133/001']) assert.equal(numeros(repererFacture({ pages, lignes, numero })).length, 1, numero);
    assert.equal(numeros(repererFacture({ pages, lignes, extraction: { numero: 'FA-133-001' } })).length, 1, 'le numéro de l\'analyse');
    assert.equal(numeros(repererFacture({ pages, lignes, numero: 'FA-133-009', extraction: { numero: 'FA-133-001' } })).length, 0, 'le numéro de l\'appelant passe d\'abord (inchangé)');
    assert.equal(numeros(repererFacture({ pages, lignes })).length, 0, 'sans numéro : aucun cadre');
  });
  test('N1 un numéro de 1 à 4 chiffres seulement n\'est entouré que près de « facture », « avoir » ou « n° » : jamais une quantité, une année ou un code qui lui ressemble', () => {
    const lignes = [LIGNES[0]];
    const corps = [rangee(0.3, 'REF-A1', 'Tube cuivre 16 mm', '600,00'), rangee(0.6, 'Net à payer', '720,00')];
    const poses = (entete, numero, plus = []) => numeros(repererFacture({ pages: [[rangee(0.05, entete), ...plus, ...corps]], lignes, numero }));
    // sans mot proche : aucun cadre, que le numéro ait 3 ou 4 chiffres
    for (const numero of ['1234', '123', '0042']) assert.deepEqual(poses(`Document ${numero} du 05/11/2032`, numero), [], `sans mot proche : ${numero}`);
    assert.deepEqual(poses('Document du 05/11/2032', '1234', [rangee(0.2, 'Quantité', '1234')]), [], 'une quantité qui ressemble au numéro');
    // avec le mot : un cadre, sur la rangée de l'en-tête
    for (const entete of ['Facture n° 1234 du 05/11/2032', 'Avoir 1234 du 05/11/2032', 'N° 1234']) {
      const [c] = poses(entete, '1234', [rangee(0.2, 'Quantité', '1234')]);
      assert.ok(c && proche(c.y, 0.05), entete);
    }
    // le mot sur la rangée du dessus (« FACTURE » en titre, le numéro seul dessous)
    assert.equal(numeros(repererFacture({ pages: [[rangee(0.04, 'FACTURE'), rangee(0.06, '1234'), ...corps]], lignes, numero: '1234' })).length, 1, 'titre au-dessus');
    // la règle ne vaut que pour les numéros courts tout en chiffres : cinq chiffres, ou des lettres, sont entourés comme avant
    assert.equal(poses('Document 12345 du 05/11/2032', '12345').length, poses('Document FA-12 du 05/11/2032', 'FA-12').length, 'cinq chiffres : comme un numéro à lettres');
    assert.equal(poses('Document FA-12 du 05/11/2032', 'FA-12').length, 1, 'un numéro court à lettres reste entouré sans mot proche');
  });
  test('N1 un numéro contenu dans un plus long n\'est jamais entouré', () => {
    const lignes = [LIGNES[0]];
    const corps = [rangee(0.3, 'REF-A1', 'Tube cuivre 16 mm', '600,00'), rangee(0.6, 'Net à payer', '720,00')];
    for (const ecrit of ['FA-133-0011', 'XFA-133-001', 'FA-133-001-2', 'FA-133-001/B', '9FA133001']) {
      assert.deepEqual(numeros(repererFacture({ pages: [[rangee(0.05, `Document ${ecrit} du 05/11/2032`), ...corps]], lignes, numero: 'FA-133-001' })), [], ecrit);
    }
    // des chiffres qui se suivent dans un numéro de téléphone ou une date ne sont jamais « le numéro »
    assert.deepEqual(numeros(repererFacture({ pages: [[rangee(0.05, 'Tél 04 12 345 678'), ...corps]], lignes, numero: '12345' })), []);
    assert.deepEqual(numeros(repererFacture({ pages: [[rangee(0.05, 'Le 05 11 2032 à 14 h'), ...corps]], lignes, numero: '112032' })), []);
    // un numéro trop court, ou sans chiffre, n'est pas cherché
    assert.deepEqual(numeros(repererFacture({ pages: [[rangee(0.05, 'Document 12'), ...corps]], lignes, numero: '12' })), []);
    assert.deepEqual(numeros(repererFacture({ pages: [[rangee(0.05, 'Document ABCD'), ...corps]], lignes, numero: 'ABCD' })), []);
  });
});

describe('N2 numéro écrit plusieurs fois, introuvable, ou segment non prouvé', () => {
  test('N2 écrit plusieurs fois : la première page de CETTE facture, de préférence près du mot « facture », puis l\'occurrence la plus haute', () => {
    const lignes = [LIGNES[0]];
    // page 1 : un pied de page en haut (sans mot), l'en-tête plus bas ; page 2 : le numéro répété
    const pages = [
      [rangee(0.02, 'Réf. FA-133-001'), rangee(0.08, 'Facture N° FA-133-001 du 05/11/2032'), rangee(0.3, 'REF-A1', 'Tube cuivre 16 mm', '600,00')],
      [rangee(0.03, 'Facture N° FA-133-001 du 05/11/2032'), rangee(0.6, 'Net à payer', '720,00')],
    ];
    const n = numeros(repererFacture({ pages, lignes, numero: 'FA-133-001' }));
    assert.deepEqual([n.length, n[0].page, n[0].y], [1, 1, 0.08], 'page 1, la rangée qui porte le mot « facture »');
    // deux fois près du mot sur la même page : la plus haute
    const deux = [[rangee(0.08, 'Facture N° FA-133-001 du 05/11/2032'), rangee(0.2, 'Rappel facture FA-133-001'), rangee(0.3, 'REF-A1', 'Tube cuivre 16 mm', '600,00'), rangee(0.6, 'Net à payer', '720,00')]];
    assert.equal(numeros(repererFacture({ pages: deux, lignes, numero: 'FA-133-001' }))[0].y, 0.08);
    // le titre « Facture N° | Date » au-dessus, la valeur dessous : la rangée de la valeur est « près du mot »
    const dessous = [[rangee(0.02, 'Votre référence FA-133-001'), rangee(0.08, 'Facture N°', 'Date'), rangee(0.1, 'FA-133-001', '05/11/2032'), rangee(0.3, 'REF-A1', 'Tube cuivre 16 mm', '600,00'), rangee(0.6, 'Net à payer', '720,00')]];
    assert.equal(numeros(repererFacture({ pages: dessous, lignes, numero: 'FA-133-001' }))[0].y, 0.1);
  });
  test('N2 introuvable : aucun cadre ; segment non prouvé dans un PDF de plusieurs documents : aucun cadre, jamais deviné', () => {
    const lignes = [LIGNES[0]];
    const corps = [rangee(0.3, 'REF-A1', 'Tube cuivre 16 mm', '600,00')];
    assert.deepEqual(numeros(repererFacture({ pages: [[rangee(0.05, 'Facture N° FA-133-777 du 05/11/2032'), ...corps]], lignes, numero: 'FA-133-001' })), [], 'introuvable');
    // un relevé : deux en-têtes non lus + le numéro dans un récapitulatif : rien ne prouve la page de cette facture
    const releve = [[rangee(0.03, 'Relevé de factures'), rangee(0.1, 'FA-133-001', '720,00'), rangee(0.12, 'FA-133-002', '180,00')], [rangee(0.05, 'Document FA-133-001'), ...corps]];
    assert.deepEqual(numeros(repererFacture({ pages: releve, lignes, numero: 'FA-133-001' })), [], 'relevé');
    // l'en-tête de cette facture à deux endroits séparés par un autre document : segment ambigu
    const ambigu = [[rangee(0.05, 'Facture N° FA-133-001 du 05/11/2032'), ...corps, rangee(0.5, 'Facture N° FA-133-002 du 06/11/2032'), rangee(0.7, 'Facture N° FA-133-001 du 05/11/2032')]];
    assert.deepEqual(numeros(repererFacture({ pages: ambigu, lignes, numero: 'FA-133-001' })), [], 'segment ambigu');
    // un numéro de même forme, seul sur sa rangée et différent : on ne sait pas ce que c'est
    const etranger = [[rangee(0.02, 'FA-133-555'), rangee(0.05, 'Réf. FA-133-001'), ...corps]];
    assert.deepEqual(numeros(repererFacture({ pages: etranger, lignes, numero: 'FA-133-001' })), [], 'numéro étranger');
    // sans découpage prouvé, le numéro écrit sur deux pages : rien ne dit laquelle est la sienne
    const deuxPages = [[rangee(0.05, 'Réf. FA-133-001'), ...corps], [rangee(0.05, 'Réf. FA-133-001')]];
    assert.deepEqual(numeros(repererFacture({ pages: deuxPages, lignes, numero: 'FA-133-001' })), [], 'deux pages sans preuve');
    // un seul document dont l'en-tête n'est pas reconnu, le numéro sur une seule page : entouré
    assert.equal(numeros(repererFacture({ pages: [[rangee(0.05, 'Facture'), rangee(0.07, 'Numéro', 'FA-133-001'), ...corps]], lignes, numero: 'FA-133-001' })).length, 1, 'une seule facture');
  });
  test('N2 un relevé de DEUX factures : chacune son numéro, sur SA page', async () => {
    const page1 = [texte(780, 'Facture N° FA-133-001 du 05/11/2032'), ligne(660, 'REF-A1', 'Tube cuivre 16 mm', '10', '600,00'), texte(380, 'Net à payer 720,00')];
    const page2 = [texte(780, 'Facture N° FA-133-002 du 06/11/2032'), ligne(660, 'REF-B1', 'Vis inox', '2', '150,00'), texte(380, 'Net à payer 180,00')];
    const pages = await pagesDe(pdfDeRangees([page1, page2]));
    const une = repererFacture({ pages, lignes: [{ ...LIGNES[0] }], numero: 'FA-133-001' });
    const deux = repererFacture({ pages, lignes: [{ ...LIGNES[2], position: 1 }], numero: 'FA-133-002' });
    assert.deepEqual([numeros(une).length, numeros(une)[0].page], [1, 1]);
    assert.deepEqual([numeros(deux).length, numeros(deux)[0].page], [1, 2]);
    assert.deepEqual(une.filter((c) => c.nature === 'ligne').map((c) => c.page), [1]);
    assert.deepEqual(deux.filter((c) => c.nature === 'ligne').map((c) => c.page), [2]);
    // le numéro de l'AUTRE facture n'est jamais entouré pour celle-ci, et un numéro absent du relevé non plus
    assert.deepEqual(numeros(repererFacture({ pages, lignes: [{ ...LIGNES[0] }], numero: 'FA-133-003' })), []);
  });
  test('N2 un PDF de plusieurs factures avec un relevé en première page : le numéro est entouré sur la page de SA facture, jamais sur le relevé ni chez la voisine', () => {
    const lignes = [LIGNES[0]];
    // page 1 : le relevé (les deux numéros dans un récapitulatif) ; pages 2 et 3 : la facture 880100123 (son numéro seul en tête de chaque page) ; page 4 : la facture 880100456
    const releve = [rangee(0.03, '70001', '880100123', 'NOVEMBRE', 'RELEVE'), rangee(0.06, 'R E L E V E', 'D E', 'F A C T U R E S'), rangee(0.1, 'Facture', 'no 880100123', '720,00'), rangee(0.12, 'Facture', 'no 880100456', '180,00'), rangee(0.14, 'Total releve', '900,00 E')];
    const tete = (n) => [rangee(0.03, '70001'), rangee(0.05, n), rangee(0.07, '05/11/32'), rangee(0.2, '70001', n, '05 NOVEMBRE', '2032')];
    const pages = [releve, [...tete('880100123'), rangee(0.3, 'REF-A1', 'Tube cuivre 16 mm', '600,00')], [...tete('880100123'), rangee(0.8, '880100123', '720,00 EUR')], [...tete('880100456'), rangee(0.3, 'REF-B1', 'Vis inox', '150,00'), rangee(0.8, '880100456', '180,00 EUR')]];
    const une = numeros(repererFacture({ pages, lignes, numero: '880100123' }));
    assert.deepEqual([une.length, une[0].page, une[0].y], [1, 2, 0.05], 'la première page de cette facture, le numéro seul en tête');
    const deux = numeros(repererFacture({ pages, lignes: [{ ...LIGNES[2], position: 1 }], numero: '880100456' }));
    assert.deepEqual([deux.length, deux[0].page, deux[0].y], [1, 4, 0.05], 'la voisine : sur sa page à elle');
    // un numéro cité sur le relevé mais dont la facture n'est pas dans le PDF : aucun cadre (le relevé seul ne prouve rien)
    assert.deepEqual(numeros(repererFacture({ pages: pages.slice(0, 3), lignes, numero: '880100456' })), [], 'facture absente du PDF');
    // la même facture à deux endroits séparés par une autre : segment ambigu, aucun cadre
    assert.deepEqual(numeros(repererFacture({ pages: [...pages, pages[1]], lignes, numero: '880100123' })), [], 'deux endroits séparés par un numéro étranger');
    // un numéro étranger sans aucun en-tête reconnu de cette facture : toujours rien (comme avant)
    assert.deepEqual(numeros(repererFacture({ pages: [[rangee(0.02, '880100999'), rangee(0.05, 'Réf. 880100123'), rangee(0.3, 'REF-A1', 'Tube cuivre 16 mm', '600,00')]], lignes, numero: '880100123' })), [], 'pas d\'en-tête reconnu');
    // le numéro traité cité en DERNIER sur le relevé, sans rangée « Total relevé » entre lui et sa facture : jamais de cadre sur le relevé (page 1), le cadre va sur la page de la facture
    const facture = [...tete('880100123'), rangee(0.3, 'REF-A1', 'Tube cuivre 16 mm', '600,00')];
    const voisine = [...tete('880100456'), rangee(0.3, 'REF-B1', 'Vis inox', '150,00')];
    const seuls = [rangee(0.03, 'Liste des factures'), rangee(0.1, '880100456'), rangee(0.12, '880100123'), rangee(0.14, 'Total', '900,00')];                    // (a) numéros seuls sur leur rangée
    const sansMontant = [rangee(0.03, 'Liste des factures'), rangee(0.1, 'Facture no 880100456'), rangee(0.12, 'Facture no 880100123'), rangee(0.14, 'Montant du releve', '900,00')];   // (c) « Facture no X » sans montant
    for (const [nom, page1] of [['numéros seuls', seuls], ['« Facture no » sans montant', sansMontant]]) {
      // la voisine AVANT la facture traitée, puis la facture traitée juste après le relevé
      for (const suite of [[voisine, facture], [facture, voisine]]) {
        const n = numeros(repererFacture({ pages: [page1, ...suite], lignes, numero: '880100123' }));
        assert.ok(n.every((c) => c.page !== 1), `${nom} : jamais de cadre sur le relevé`);
        assert.deepEqual(n.map((c) => [c.page, c.y]), [[suite.indexOf(facture) + 2, 0.05]], `${nom} : la page de la facture`);
      }
      // le relevé seul, ou le relevé suivi seulement de la voisine : aucun cadre
      assert.deepEqual(numeros(repererFacture({ pages: [page1], lignes, numero: '880100123' })), [], `${nom} : relevé seul`);
      assert.deepEqual(numeros(repererFacture({ pages: [page1, voisine], lignes, numero: '880100123' })), [], `${nom} : facture absente`);
    }
  });
});

describe('N3 le cadre est serré sur le numéro lui-même', () => {
  test('N3 sur un vrai PDF : plus étroit que la rangée, à la place du numéro dans la rangée ; un numéro seul dans sa cellule : le cadre de la cellule', async () => {
    const pages = await pagesDe(pdfDeRangees([pageFacture()]));
    const n = numeros(repererFacture({ pages, lignes: LIGNES, numero: 'FA-133-001' }))[0];
    const entete = pages[0].find((r) => r.some((m) => /FA-133-001/.test(m.t)));
    const c = entete.find((m) => /FA-133-001/.test(m.t)).cadre;
    assert.ok(n.largeur < c.l * 0.6, `plus étroit que la rangée : ${n.largeur} contre ${c.l}`);
    assert.ok(n.x > c.x + c.l * 0.2 && n.x + n.largeur < c.x + c.l * 0.75, 'entre « Facture N° » et « du … »');
    assert.ok(n.x >= 0 && n.y >= 0 && n.x + n.largeur <= 1 && n.y + n.hauteur <= 1, 'dans la page');
    // seul dans sa cellule : exactement le cadre de la cellule
    const seul = [[rangee(0.05, 'Facture N°', 'FA-133-001', '05/11/2032'), rangee(0.3, 'REF-A1', 'Tube cuivre 16 mm', '600,00'), rangee(0.6, 'Net à payer', '720,00')]];
    assert.deepEqual(numeros(repererFacture({ pages: seul, lignes: [LIGNES[0]], numero: 'FA-133-001' })), [{ nature: 'facture', position: 1, page: 1, x: 0.4, y: 0.05, largeur: 0.3, hauteur: 0.012 }]);
    // « N°FA-133-001 » collé : le « N° » n'est pas dans le cadre
    const colle = [[[cellule('N°FA-133-001', 0.05, 0.1, 0.24)], rangee(0.3, 'REF-A1', 'Tube cuivre 16 mm', '600,00')]];
    const k = numeros(repererFacture({ pages: colle, lignes: [LIGNES[0]], numero: 'FA-133-001' }))[0];
    assert.ok(k.x > 0.1 && proche(k.x + k.largeur, 0.34, 0.001), JSON.stringify(k));
    // écrit en trois mots dans une cellule : un seul cadre qui les réunit
    const mots = [[rangee(0.05, 'Facture N° FA 133 001 du 05/11/2032'), rangee(0.3, 'REF-A1', 'Tube cuivre 16 mm', '600,00'), rangee(0.6, 'Net à payer', '720,00')]];
    assert.equal(numeros(repererFacture({ pages: mots, lignes: [LIGNES[0]], numero: 'FA-133-001' })).length, 1);
    // un texte tourné (cellule sans cadre) : aucun cadre
    const tourne = [[[{ t: 'Facture N° FA-133-001' }], rangee(0.3, 'REF-A1', 'Tube cuivre 16 mm', '600,00')]];
    assert.deepEqual(numeros(repererFacture({ pages: tourne, lignes: [LIGNES[0]], numero: 'FA-133-001' })), []);
  });
  test('N3 les repères ne contiennent que des positions : jamais le numéro lui-même', async () => {
    const liste = repererFacture({ pages: await pagesDe(pdfDeRangees([pageFacture()])), lignes: LIGNES, bons: BONS, extraction: EXTRACTION });
    assert.ok(!/FA-133|133001/i.test(JSON.stringify(liste)));
    for (const c of liste) assert.deepEqual(Object.keys(c).sort(), ['hauteur', 'largeur', 'nature', 'page', 'position', 'x', 'y']);
  });
});

/** Une base fausse pour l'écriture : `connue` = la base a-t-elle la migration 133 ? */
function fausseBase({ installee = true, connue = true, lignes = LIGNES, extraction = EXTRACTION, dejaRanges = [] } = {}) {
  const sqls = [], notes = [];
  const actifs = dejaRanges.map((c) => ({ ...c }));
  const meme = (a, c) => ['nature', 'position', 'page', 'x', 'y', 'largeur', 'hauteur'].every((k) => a[k] === c[k]);
  const cx = {
    liberer() {},
    async interroger(sql, v = []) {
      sqls.push(sql);
      if (sql === SQL_REPERES.installee) return { rows: [{ installe: installee }] };
      if (sql === SQL_REPERES.natures_connues) return { rows: [{ natures: connue ? ['bl', 'chantier', 'facture', 'ligne'] : ['bl', 'chantier', 'ligne'] }] };   // L11 : la liste des natures de la base
      if (sql === SQL_REPERES.positions_eco) return { rows: lignes.filter((l) => typeof l.designation === 'string' && new RegExp(v[1], 'i').test(l.designation)).map((l) => ({ position: l.position })) };
      if (sql === SQL_REPERES.noter) {
        const liste = JSON.parse(v[1]);
        if (liste.some((c) => c.nature === 'facture') && !connue) throw Object.assign(new Error('Nature de repère inconnue'), { code: 'P0001' });   // comme la base : TOUT l'appel est refusé
        const archives = v[2] ? actifs.splice(0).length : 0;
        const neufs = liste.filter((c) => !actifs.some((a) => meme(a, c)));
        actifs.push(...neufs);
        notes.push({ facture: v[0], liste, remplacer: v[2], neufs });
        return { rows: [{ r: { ok: true, notes: neufs.length, archives } }] };
      }
      if (sql === SQL_FACTURE_ET_SCAN) return { rows: [{ fichier_path: 'courrier/exemple.pdf', extraction }] };
      if (sql === SQL_LIGNES_POUR_REPERES) return { rows: lignes.map((l) => ({ ajoutee_a_la_main: false, ...l })) };
      if (sql.includes('moteur_lecture_factures')) return { rows: [{ moteur: 'notre_code' }] };
      return { rows: [] };
    },
  };
  return { cx, ouvrir: async () => cx, sqls, notes, actifs };
}
const CADRES = [{ nature: 'ligne', position: 1, page: 1, x: 0.1, y: 0.2, largeur: 0.8, hauteur: 0.02 }, { nature: 'bl', position: 1, page: 1, x: 0.1, y: 0.1, largeur: 0.4, hauteur: 0.02 },
  { nature: 'facture', position: 1, page: 1, x: 0.6, y: 0.05, largeur: 0.2, hauteur: 0.02 }];

describe('N4 base sans la migration 133 : la nature « facture » n\'est jamais envoyée', () => {
  test('N4 base sans 133 : les cadres habituels sont rangés, le cadre du numéro est retiré avant l\'appel ; la question est posée dans le point de reprise', async () => {
    const base = fausseBase({ connue: false });
    const r = await noterReperesFacture(base.cx, FACTURE, CADRES, { remplacer: true });
    assert.deepEqual(r, { notes: 2, archives: 0 });
    assert.deepEqual(base.notes[0].liste.map((c) => c.nature), ['ligne', 'bl']);
    const ordre = [SQL_REPERES.point_reprise, SQL_REPERES.natures_connues, SQL_REPERES.noter, SQL_REPERES.liberer_point].map((s) => base.sqls.indexOf(s));
    assert.deepEqual(ordre, [...ordre].sort((a, b) => a - b), 'point de reprise, question, écriture, libération');
    assert.ok(ordre.every((i) => i >= 0));
    // en mode strict (rattrapage, lot) aussi
    const strict = fausseBase({ connue: false });
    assert.deepEqual(await noterReperesFacture(strict.cx, FACTURE, CADRES, { strict: true }), { notes: 2, archives: 0 });
    // un cadre de numéro SEUL sur une base sans 133 : rien n'est demandé à la fonction de la base
    const seul = fausseBase({ connue: false });
    assert.deepEqual(await noterReperesFacture(seul.cx, FACTURE, [CADRES[2]]), { notes: 0, archives: 0 });
    assert.ok(!seul.sqls.includes(SQL_REPERES.noter));
  });
  test('N4 base avec 133 : le cadre du numéro part avec les autres, en UN appel ; une liste sans cadre de numéro ne pose pas la question', async () => {
    const base = fausseBase();
    assert.deepEqual(await noterReperesFacture(base.cx, FACTURE, CADRES), { notes: 3, archives: 0 });
    assert.equal(base.notes.length, 1);
    assert.deepEqual(base.notes[0].liste.map((c) => c.nature), ['ligne', 'bl', 'facture']);
    const sans = fausseBase();
    await noterReperesFacture(sans.cx, FACTURE, CADRES.slice(0, 2));
    assert.ok(!sans.sqls.includes(SQL_REPERES.natures_connues), 'aucune requête de plus pour les factures sans cadre de numéro');
  });
  test('N4 la question posée à la base est une lecture de la liste fermée, et le cadre du numéro d\'une éco-contribution est gardé', async () => {
    // L11 : la question est devenue générale (toutes les natures de la base, lues une fois), toujours une simple lecture de la liste fermée.
    assert.match(SQL_REPERES.natures_connues, /^select public\.liste_factures_natures_reperes\(\) as natures$/);
    assert.equal(NATURE_FACTURE, 'facture');
    const eco = [{ position: 1, reference_fournisseur: null, designation: 'Éco-contribution', quantite: 1, montant_ht: 2 }, { ...LIGNES[0], position: 2 }];
    const base = fausseBase({ lignes: eco });
    await noterReperesFacture(base.cx, FACTURE, CADRES);
    assert.deepEqual(base.notes[0].liste.map((c) => c.nature), ['bl', 'facture'], 'le cadre de LIGNE de l\'éco-contribution est retiré, celui du numéro reste');
  });
});

describe('N5 rien ne change pour les lignes, les bons, les chantiers ni le garde-fou', () => {
  test('N5 mêmes cadres de lignes, de bons et de chantiers qu\'avant cette PR (relevés sur le commit d\'avant), le cadre du numéro en plus', async () => {
    const simple = repererFacture({ pages: await pagesDe(pdfDeRangees([pageFacture()])), lignes: LIGNES, bons: BONS, extraction: EXTRACTION });
    assert.deepEqual(plat(sansCadresDEntete(simple)), AVANT_SIMPLE);
    assert.equal(numeros(simple).length, 1);
    const doublon = repererFacture({ pages: await pagesDe(pdfDeRangees([pageFacture({ doublon: true })])), lignes: LIGNES, bons: BONS, extraction: EXTRACTION });
    assert.deepEqual(plat(sansCadresDEntete(doublon)), AVANT_DOUBLON, 'le départage par l\'ordre (périmètre de la facture) rend les mêmes cadres');
    assert.equal(numeros(doublon).length, 1);
  });
  test('N5 le numéro se cherche même si aucune ligne n\'est repérée, ou si la lecture ne colle plus : le cadre du numéro seul', async () => {
    const pages = await pagesDe(pdfDeRangees([pageFacture()]));
    const neColle = repererFacture({ pages, lignes: LIGNES, bons: BONS, extraction: { ...EXTRACTION, lignes_lues: [1, 2] } });
    assert.deepEqual(neColle.map((c) => c.nature), ['facture'], 'lecture qui ne colle plus : ni ligne ni bon, le numéro seul');
    const inconnues = LIGNES.map((l) => ({ ...l, reference_fournisseur: `ZZ-${l.position}`, designation: 'Introuvable sur le PDF', montant_ht: 7777 + l.position }));
    assert.deepEqual(repererFacture({ pages, lignes: inconnues, numero: 'FA-133-001' }).map((c) => c.nature), ['facture'], 'aucune ligne repérée : le numéro seul');
    assert.deepEqual(sansCadresDEntete(neColle), [], 'un cadre de numéro seul n\'est pas « des repères »');
  });
  test('N5 les comptages du lot et du garde-fou ignorent les natures d\'en-tête (numéro, date, totaux)', () => {
    const lot = readFileSync(new URL('functions/src/base/factures-reperes-lot.js', racine), 'utf8');
    assert.match(lot, /actifs: `select count\(\*\)::int as n from public\.factures_reperes where facture_id = \$1::uuid and archive_le is null and nature not in \(\$\{LISTE_ENTETE_SQL\}\)`/);
    assert.match(lot, /r\.archive_le is null and r\.nature not in \(\$\{LISTE_ENTETE_SQL\}\)\) `/, 'une facture qui n\'a que des cadres d\'en-tête reste rattrapable');
    assert.match(lot, /const SQL_REPERE_LIGNE = "exists \(select 1 from public\.factures_reperes r where r\.ligne_id = d\.id and r\.nature = 'ligne' and r\.archive_le is null\)"/, 'le garde-fou ne compte que les cadres de ligne (inchangé)');
  });
});

describe('N6 toutes les voies posent le cadre du numéro', () => {
  test('N6 lecture neuve (PDF texte ou Factur-X : le texte du PDF) : le numéro de l\'analyse est cherché', async () => {
    const pages = await pagesDe(pdfDeRangees([pageFacture()]));
    const liste = reperesDeLaLecture({ pages, lignes: LIGNES, extraction: EXTRACTION });
    assert.deepEqual([numeros(liste).length, numeros(liste)[0].position], [1, 1]);
    assert.equal(numeros(reperesDeLaLecture({ pages, lignes: LIGNES, extraction: { ...EXTRACTION, lecture: 'xml' } })).length, 1, 'Factur-X : même recherche dans le texte du PDF');
    assert.deepEqual(reperesDeLaLecture({ pages: null, lignes: LIGNES, extraction: EXTRACTION }), [], 'sans pages (scan) : aucun cadre');
  });
  test('N6 les cinq voies rangent par `noterReperesFacture` (le contrôle de la base y est fait une fois pour toutes)', () => {
    for (const f of ['factures-reperes-lot.js', 'factures-reperes-rattrapage.js', 'lecture-courrier.js', 'relecture-facture.js', 'relecture-fond.js']) {
      const code = readFileSync(new URL(`functions/src/base/${f}`, racine), 'utf8');
      assert.ok(code.includes('noterReperesFacture('), f);
      assert.ok(!code.includes('SQL_REPERES.noter') && !code.includes('factures_noter_reperes('), `${f} n'appelle jamais la fonction de la base lui-même`);
    }
    const commun = readFileSync(new URL('functions/src/base/factures-reperes.js', racine), 'utf8');
    assert.ok(commun.indexOf('await naturesConnues(cx)') > 0 && commun.indexOf('await naturesConnues(cx)') < commun.indexOf('SQL_REPERES.noter, ['), 'la question est posée avant l\'écriture');
  });
});

function rattrapage({ octets, ...options } = {}) {
  const base = fausseBase(options);
  const service = creerServiceRattrapageReperesFactures({ lireConfiguration: async () => ({ espace: 'espace-essai', bucket: 'reserve-essai' }), ouvrirConnexion: base.ouvrir,
    stockage: { async lire() { return octets ? { contenu: Buffer.from(octets) } : null; } }, comptes: [ADMIN] });
  const appeler = (demande = {}) => service.executer({ voie: 'navigateur', email: ADMIN }, { action: ACTION_RATTRAPER_REPERES_FACTURES, facture_id: FACTURE, ...demande });
  return { ...base, appeler };
}

describe('N6 le rattrapage d\'UNE facture', () => {
  test('N6 facture DÉJÀ repérée : le rattrapage (sans « refaire ») ajoute le seul cadre qui manque, sans toucher aux autres', async () => {
    const octets = pdfDeRangees([pageFacture()]);
    const dejaRanges = sansCadresDEntete(repererFacture({ pages: await pagesDe(octets), lignes: LIGNES, bons: BONS, extraction: EXTRACTION }));
    assert.equal(dejaRanges.length, 7);
    const m = rattrapage({ octets, dejaRanges });
    const r = await m.appeler({ essai: false });
    assert.deepEqual([r.lecture, r.reperes, r.notes, r.archives], ['rangee', 8, 1, 0]);
    assert.equal(m.notes[0].remplacer, false);
    assert.deepEqual(m.notes[0].neufs.map((c) => c.nature), ['facture'], 'un seul cadre écrit : celui du numéro');
    assert.equal(m.actifs.length, 8);
  });
  test('N6 « refaire » n\'archive rien quand la relecture ne rend QUE le cadre du numéro', async () => {
    const octets = pdfDeRangees([pageFacture()]);
    const m = rattrapage({ octets, extraction: { ...EXTRACTION, lignes_lues: [1, 2] }, dejaRanges: [CADRES[0]] });
    const r = await m.appeler({ essai: false, refaire: true });
    assert.deepEqual([m.notes[0].remplacer, r.archives, r.notes], [false, 0, 1]);
    assert.equal(m.actifs.length, 2, 'le cadre de ligne rangé est gardé');
  });
  test('N6 des nombres justes, à l\'essai comme à l\'écriture : sans les éco-contributions ; lignes attendues et lignes repérées', async () => {
    const page = [texte(780, 'Facture N° FA-133-001 du 05/11/2032'), ligne(660, 'REF-A1', 'Tube cuivre 16 mm', '10', '600,00'), ligne(640, 'REF-E1', 'Éco-contribution', '1', '120,00'), ligne(620, 'REF-A2', 'Raccord laiton', '4', '300,00'), texte(380, 'Net à payer 1224,00')];
    const lignes = [LIGNES[0], { position: 2, reference_fournisseur: 'REF-E1', designation: 'Éco-contribution', quantite: 1, montant_ht: 120 }, { ...LIGNES[1], position: 3 },
      { position: 4, reference_fournisseur: 'REF-Z9', designation: 'Absente du PDF', quantite: 1, montant_ht: 999 }];
    const extraction = { bons: [], lignes_lues: [600, 120, 300, 999], numero: 'FA-133-001' };
    const octets = pdfDeRangees([page]);
    const essai = await rattrapage({ octets, lignes, extraction }).appeler();
    // 4 lignes lues, dont une éco-contribution : 3 attendues, 2 repérées ; 3 cadres rangés (2 lignes + le numéro), l'éco-contribution n'en a pas
    assert.deepEqual([essai.lecture, essai.lignes, essai.lignes_attendues, essai.lignes_reperees, essai.reperes], ['essai', 4, 3, 2, 3]);
    const m = rattrapage({ octets, lignes, extraction });
    const ecrit = await m.appeler({ essai: false });
    assert.deepEqual([ecrit.lecture, ecrit.lignes, ecrit.lignes_attendues, ecrit.lignes_reperees, ecrit.reperes, ecrit.notes], ['rangee', 4, 3, 2, 3, 3], 'mêmes nombres qu\'à l\'essai, et autant de cadres écrits');
    // base sans 133 : le cadre du numéro n'est ni compté ni écrit
    const sans = rattrapage({ octets, lignes, extraction, connue: false });
    assert.equal((await sans.appeler()).reperes, 2);
    const ecritSans = await sans.appeler({ essai: false });
    assert.deepEqual([ecritSans.reperes, ecritSans.notes, sans.notes[0].liste.map((c) => c.nature).join()], [2, 2, 'ligne,ligne']);
    assert.ok(Object.values(ecrit).every((v) => ['number', 'string', 'boolean'].includes(typeof v)), 'que des nombres et des mots d\'état');
  });
});

// ───────────────────────────────────────────── L'écran (logique pure de js/modules/achatsfactures/reperes-facture.js)
const brut = (extra = {}) => ({ ligne_id: 'l1', nature: 'ligne', page: 1, x: '0.100000', y: '0.200000', largeur: '0.600000', hauteur: '0.040000', ...extra });
const NUMERO = brut({ nature: 'facture', page: 2, x: '0.600000', y: '0.050000', largeur: '0.200000', hauteur: '0.020000' });
const INDEX = indexerReperes(reperesLus([brut(), brut({ ligne_id: 'l2', y: '0.3' }), brut({ nature: 'bl', page: 3, y: '0.1' }), brut({ nature: 'chantier', page: 3, y: '0.14' }), NUMERO]));

// Décision du propriétaire du 22/12/2026 (9 h 40) : le numéro de la facture est surligné PAR DÉFAUT tant que rien n'est choisi ; dès qu'une ligne ou un bon est choisi, SEUL ce choix est surligné.
// Tests N7, N8, N9 MODIFIÉS par cette décision (jamais supprimés) : avant, le cadre du numéro était posé EN PLUS du choix.
describe('N7 le cadre du numéro est surligné par défaut, tant que rien n\'est choisi ; un choix le remplace', () => {
  test('N7 la nature « facture » est lue (elle n\'est plus jetée en silence) et a son entrée À PART, pas sous la première ligne', () => {
    assert.ok(NATURES_REPERES.includes('facture'));
    assert.equal(reperesLus([NUMERO]).length, 1);
    assert.ok(INDEX.has(ENTREE_NUMERO) && INDEX.get(ENTREE_NUMERO).facture);
    assert.equal(INDEX.get('l1').facture, undefined, 'rien sous la première ligne');
    assert.deepEqual(cadresDeLigne(INDEX, 'l1').map((c) => c.role), ['ligne'], 'le cadre de la première ligne reste le sien');
    assert.deepEqual(cadresDeBon(INDEX, 'l1').map((c) => c.role), ['bl', 'chantier'], 'les cadres du bon restent les siens');
    assert.deepEqual(cadreDuNumero(INDEX), [{ page: 2, x: 0.6, y: 0.05, l: 0.2, h: 0.02, role: 'facture', libelle: 'Numéro de la facture' }]);
  });
  test('N7 à toutes les étapes : sans choix, le cadre du numéro seul ; avec une ligne ou un bon, seulement les siens (même forme que les autres : le lecteur le dessine pareil)', () => {
    const sans = cadresAPoser(INDEX, [], false);
    const ligne1 = cadresAPoser(INDEX, cadresDeLigne(INDEX, 'l2'), true);
    const bon = cadresAPoser(INDEX, cadresDeBon(INDEX, 'l1'), true);
    assert.deepEqual(sans.liste.map((c) => c.role), ['facture']);
    assert.deepEqual(ligne1.liste.map((c) => c.role), ['ligne'], 'une ligne choisie : le numéro n\'est plus surligné');
    assert.deepEqual(bon.liste.map((c) => c.role), ['bl', 'chantier']);
    assert.deepEqual(cadresAPoser(INDEX, cadresDeLigne(INDEX, 'l3'), true).liste, [], 'une ligne choisie sans cadre : rien, pas même le numéro');
    for (const c of [...sans.liste, ...ligne1.liste, ...bon.liste]) assert.deepEqual(Object.keys(c).sort(), ['h', 'l', 'libelle', 'page', 'role', 'x', 'y']);
  });
  test('N7 le cadre du numéro ne fait jamais dire « cadre posé » pour une ligne qui n\'a pas le sien', () => {
    assert.equal(statutReperes(cadresDeLigne(INDEX, 'l3'), {}), 'introuvable');
    const examiner = readFileSync(new URL('js/modules/achatsfactures/examiner.js', racine), 'utf8');
    // C7 (22/12/2026) : l'état des repères (`etatDesReperes()`) s'ajoute à l'appel, seulement pour dire « Cadre non disponible » ; les cadres du CHOIX seul décident toujours.
    assert.match(examiner, /const statut = statutReperes\(cadresDuStatut\(\), d\.f\?\.extraction, etatDesReperes\(\), quoiChoisi\(\)\);/, 'la phrase se décide sur les cadres du CHOIX seul (jamais sur le bon posé à côté)');
    assert.match(examiner, /const \{ liste, ouvrir, page \} = cadresAPoser\(d\?\.reperes, cadresChoisis\(\), Boolean\(repereChoisi\), factureId !== null && numeroOuvertPour !== factureId\);/);
    assert.match(examiner, /zonePdf\.poserReperes\(liste, \{ ouvrir, page \}\);/);
  });
});

describe('N8 la page ouverte', () => {
  test('N8 sans ligne choisie : la visionneuse s\'ouvre sur la page du numéro, surligné ; une ligne ou un bon choisi : SA page, comme avant', () => {
    const sans = cadresAPoser(INDEX, [], false);
    assert.deepEqual([sans.ouvrir, sans.page, sans.liste[0].page, sans.liste.length], [true, 2, 2, 1], 'le lecteur ouvre la page du numéro et le surligne');
    const ligne1 = cadresAPoser(INDEX, cadresDeLigne(INDEX, 'l2'), true);
    assert.deepEqual([ligne1.ouvrir, ligne1.liste[0].role, ligne1.liste[0].page, ligne1.page], [true, 'ligne', 1, null]);
    const bon = cadresAPoser(INDEX, cadresDeBon(INDEX, 'l1'), true);
    assert.deepEqual([bon.ouvrir, bon.liste[0].role, bon.liste[0].page], [true, 'bl', 3]);
  });
  test('N8 une ligne choisie SANS cadre ne déplace pas le lecteur (comme avant) et rien n\'est surligné', () => {
    const r = cadresAPoser(INDEX, cadresDeLigne(INDEX, 'l3'), true);
    assert.deepEqual([r.ouvrir, r.liste.length, r.page], [false, 0, null]);
    const lecteur = readFileSync(new URL('js/modules/achatscommun/pdf-lecteur.js', racine), 'utf8');
    assert.match(lecteur, /const cible = ouvrir === false \? null : pageGardee \?\? liste\[0\]\?\.page \?\? page;/, 'le lecteur ne change pas de page quand on le lui demande');
    assert.match(lecteur, /function poserReperes\(liste, \{ page = null, ouvrir = true, pageGardee = null \} = \{\}\)/, 'par défaut rien ne change pour les autres écrans');
  });
  test('N8 l\'ouverture sur la page du numéro vaut au PREMIER affichage de la facture seulement : une ligne désélectionnée ne fait plus bouger le lecteur', () => {
    // premier affichage, rien de choisi : on ouvre la page du numéro
    assert.deepEqual([cadresAPoser(INDEX, [], false, true).ouvrir, cadresAPoser(INDEX, [], false).ouvrir, cadresAPoser(INDEX, [], false).page], [true, true, 2]);
    // ensuite (le choix est retiré : la ligne choisie n'existe plus, la page est redessinée) : retour au numéro surligné, mais le lecteur ne bouge pas
    const apres = cadresAPoser(INDEX, [], false, false);
    assert.deepEqual([apres.ouvrir, apres.liste.map((c) => c.role).join(), apres.page], [false, 'facture', null]);
    // une ligne ou un bon choisi va toujours à SA page, premier affichage ou non
    assert.equal(cadresAPoser(INDEX, cadresDeLigne(INDEX, 'l2'), true, false).ouvrir, true);
    assert.equal(cadresAPoser(INDEX, cadresDeBon(INDEX, 'l1'), true, false).ouvrir, true);
    assert.equal(cadresAPoser(INDEX, cadresDeLigne(INDEX, 'l3'), true, false).ouvrir, false);
    // l'écran : « premier affichage » se décide par facture (une autre facture rouvre sur SA page), et il est noté dès que la facture est affichée
    const examiner = readFileSync(new URL('js/modules/achatsfactures/examiner.js', racine), 'utf8');
    assert.match(examiner, /let numeroOuvertPour = null;/);
    assert.match(examiner, /if \(factureId !== null\) numeroOuvertPour = factureId;/);
    // le lecteur : une pose « sans changer de page » arrivée avant la fin du chargement ne fait pas oublier la page que la première pose devait ouvrir
    const lecteur = readFileSync(new URL('js/modules/achatscommun/pdf-lecteur.js', racine), 'utf8');
    assert.match(lecteur, /const pageGardee = !ouvrir && e\?\.ouvrir \? e\.pageGardee \?\? e\.liste\.find\(\(r\) => !r\.appui\)\?\.page \?\? e\.page \?\? null : null;/);
  });
});

describe('N9 facture sans ce cadre : rien de neuf, aucun message', () => {
  test('N9 aucun cadre de numéro : rien n\'est posé de plus, le lecteur ne bouge pas autrement qu\'avant, aucun texte d\'erreur ; libellé accessible', () => {
    const sans = indexerReperes(reperesLus([brut(), brut({ nature: 'bl', page: 3 })]));
    assert.deepEqual(cadreDuNumero(sans), []);
    assert.deepEqual(cadresAPoser(sans, [], false), { liste: [], ouvrir: true, page: null });
    assert.deepEqual(cadresAPoser(sans, cadresDeLigne(sans, 'l1'), true).liste.map((c) => c.role), ['ligne']);
    assert.deepEqual(cadresAPoser(null, [], false), { liste: [], ouvrir: true, page: null }, 'lecture des repères manquante : rien');
    assert.equal(TEXTES_REPERES.libelles.facture, 'Numéro de la facture');
    assert.deepEqual(Object.keys(TEXTES_REPERES).sort(), ['champ', 'eco', 'introuvable', 'libelles', 'nonCharges', 'nonDisponible', 'sansCadres', 'scan', 'voirBon', 'voirChamp', 'voirLigne'], 'aucun message sur le cadre du numéro lui-même (C7 : « nonDisponible » ; CAD : les raisons de « – ⓘ »)');
    // CAD : la case « Numéro » se clique comme la date et les totaux (un seul mécanisme, `type: 'champ'`) : aucun choix ni phrase propres au numéro
    const examiner = readFileSync(new URL('js/modules/achatsfactures/examiner.js', racine), 'utf8');
    assert.doesNotMatch(examiner, /type: 'numero'|repere-phrase-numero|data-repere-numero/);
  });
  test('N9 deux cadres de numéro pour la même facture (la base l\'interdit : filet) : aucun des deux ; un cadre mal formé : écarté', () => {
    const deux = indexerReperes(reperesLus([NUMERO, { ...NUMERO, ligne_id: 'l2', page: 4 }]));
    assert.deepEqual(cadreDuNumero(deux), []);
    assert.deepEqual(cadreDuNumero(indexerReperes(reperesLus([{ ...NUMERO, x: '0.95' }]))), [], 'un cadre qui sort de la page');
  });
});

// ───────────────────────────────────────────── A9 (22/12/2026, D10) : une ligne en haut d'une page, le numéro de son bon en bas de la page JUSTE AVANT : deux cadres.
describe('V5 deux cadres : le numéro du bon sur la page juste avant, puis la ligne', () => {
  // Bon BL-2 (première ligne l4) : son numéro en bas de la page 1 ; ses lignes l4 et l5 en haut de la page 2 ; l6 sans cadre ; bon BL-3 (première ligne l7) sur la même page que sa ligne ;
  // bon BL-4 (première ligne l8) : son numéro page 1, sa ligne page 3 (deux pages plus haut) ; bon BL-5 (première ligne l9) : aucun cadre de numéro.
  const idx = indexerReperes(reperesLus([
    brut({ ligne_id: 'l4', nature: 'bl', page: 1, y: '0.9', hauteur: '0.03' }), brut({ ligne_id: 'l4', page: 2, y: '0.1' }), brut({ ligne_id: 'l5', page: 2, y: '0.15' }),
    brut({ ligne_id: 'l6', nature: 'bl', page: 1, y: '0.5' }),
    brut({ ligne_id: 'l7', nature: 'bl', page: 2, y: '0.5' }), brut({ ligne_id: 'l7', page: 2, y: '0.55' }),
    brut({ ligne_id: 'l8', nature: 'bl', page: 1, y: '0.9' }), brut({ ligne_id: 'l8', page: 3, y: '0.1' }),
    brut({ ligne_id: 'l9', page: 2, y: '0.3' }),
  ]));
  test('V5 la ligne et le bon de la page juste avant : le bon d\'abord, marqué « appui », puis la ligne', () => {
    const c = cadresDeLigneEtDeSonBon(idx, 'l5', 'l4');
    assert.deepEqual(c.map((x) => [x.role, x.page, Boolean(x.appui)]), [['bl', 1, true], ['ligne', 2, false]]);
    assert.deepEqual(cadresDeLigneEtDeSonBon(idx, 'l4', 'l4').map((x) => x.role), ['bl', 'ligne'], 'la première ligne du bon aussi');
  });
  test('V5 bon sur la même page, deux pages plus haut, ou sans cadre : la ligne seule', () => {
    assert.deepEqual(cadresDeLigneEtDeSonBon(idx, 'l7', 'l7').map((x) => x.role), ['ligne']);
    assert.deepEqual(cadresDeLigneEtDeSonBon(idx, 'l8', 'l8').map((x) => x.role), ['ligne']);
    assert.deepEqual(cadresDeLigneEtDeSonBon(idx, 'l9', 'l9').map((x) => x.role), ['ligne']);
    assert.deepEqual(cadresDeLigneEtDeSonBon(idx, 'l5', null).map((x) => x.role), ['ligne'], 'ligne hors bon');
  });
  test('V5 ligne sans cadre dont le bon a un cadre : AUCUN cadre (un faux cadre est pire que pas de cadre) ; la phrase se décide sur la ligne seule', () => {
    assert.deepEqual(cadresDeLigneEtDeSonBon(idx, 'l6', 'l4'), []);
    assert.equal(statutReperes(cadresDeLigne(idx, 'l6'), {}), 'introuvable');
  });
  test('V5 la première ligne du bon d\'une ligne : d\'après les bons qui collent aux lignes ; une ligne ajoutée à la main n\'a pas de bon', () => {
    const lignes = [1, 2, 3, 4].map((p) => ({ id: `x${p}`, position: p }));
    const bons = [{ numero: 'B-1', premiere_ligne: 1, derniere_ligne: 2 }, { numero: 'B-2', premiere_ligne: 3, derniere_ligne: 3 }];
    assert.equal(premiereLigneDuBon(lignes, bons, lignes[1])?.id, 'x1');
    assert.equal(premiereLigneDuBon(lignes, bons, lignes[2])?.id, 'x3');
    assert.equal(premiereLigneDuBon(lignes, bons, lignes[3]), null, 'hors bon');
    assert.equal(premiereLigneDuBon(lignes, bons, { id: 'm', position: 1, ajoutee_a_la_main: true }), null);
    assert.equal(premiereLigneDuBon(lignes, [], lignes[0]), null);
  });
});
