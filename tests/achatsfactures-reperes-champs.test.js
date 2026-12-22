// CAD (22/12/2026) : le cadre jaune sur la DATE et les TOTAUX de la facture (natures « date », « total_ht », « total_tva », « total_ttc », migration 154), et « – ⓘ » qui dit pourquoi un élément n'a pas de cadre.
// Un test par critère (le nom commence par son numéro, CAD1 à CAD11). La base est testée dans outils/base/tests/154_reperes_champs_facture.sql ; l'écran réel dans tests/e2e/achatsfactures-reperes.spec.js.
// Dépôt public : tout est inventé (montants ronds). Ces factures simples prouvent la règle ; la QUALITÉ des cadres se juge sur de vraies factures, hors dépôt.
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { lirePdf } from '../functions/src/base/lecture-factures/pdf.js';
import { repererFacture, RAISONS_ENTETE, NATURES_CHAMPS } from '../functions/src/base/lecture-factures/reperes.js';
import { cadresDuScan } from '../functions/src/base/lecture-factures/ocr.js';
import { noterReperesFacture, sansCadresDEntete, NATURES_ENTETE, SQL_REPERES } from '../functions/src/base/factures-reperes.js';
import { SQL_RATTRAPABLES } from '../functions/src/base/factures-reperes-lot.js';
import { creerServiceRefaireCadres, ACTION_REFAIRE_CADRES } from '../functions/src/base/factures-reperes-refaire.js';
import { archiverTousLesCadres } from '../functions/src/base/relecture-facture.js';
import { compter, totauxVides, ligneTerminal } from '../functions/src/base/factures-reperes-refaire-lot.js';
import {
  CHAMPS_REPERABLES, ENTREE_NUMERO, NATURES_REPERES, TEXTES_REPERES, reperesLus, indexerReperes, entreeEntete, estEntreeEntete, etatReperes, rangeesCliquables, rangeeReperable, cadresDeChamp, cadresDeLigne,
  cadreDuNumero, sansCadreDeLigne, statutReperes, bulleReperes, phraseReperes,
} from '../js/modules/achatsfactures/reperes-facture.js';
import { pdfDeRangees, ligne, texte, hautFraction } from './_factures-reperage-pdf.js';
import { rangeesAvecPositions } from '../functions/src/base/pdf-positions.js';
import { fausseBase, cadre, pagesVides, CONFIG, stockageFaux } from './_refaire-cadres-base.js';

const racine = new URL('..', import.meta.url);
const lire = (chemin) => readFileSync(new URL(chemin, racine), 'utf8');
const pagesDe = async (...pages) => (await lirePdf(pdfDeRangees(pages), { positions: true })).pages_positionnees;
const proche = (a, b, t = 0.02) => Math.abs(a - b) <= t;
const LIGNES = [
  { position: 1, reference_fournisseur: 'REF-A1', designation: 'Article fictif un', quantite: 10, montant_ht: 600 },
  { position: 2, reference_fournisseur: 'REF-A2', designation: 'Article fictif deux', quantite: 4, montant_ht: 400 },
];
const EXTRACTION = { numero: 'FA-154-001', date_facture: '2026-12-12', montant_ht: 1000, montant_tva: 200, montant_ttc: 1200, bons: [], lignes_lues: [600, 400] };
const total = (y, nom, montant) => [{ x: 330, y, t: nom }, { x: 480, y, t: montant }];
const TOTAUX = [total(500, 'Total HT', '1 000,00'), total(480, 'TVA 20,00 %', '200,00'), total(460, 'Total TTC', '1 200,00')];
/** Une facture d'une page : titre, date, échéance, deux lignes, trois totaux. */
const facture = ({ titre = 'Facture N° FA-154-001', dates = [texte(760, 'Date : 12/12/2026'), texte(745, 'Echéance : 12/01/2027')], totaux = TOTAUX } = {}) => [
  texte(780, titre), ...dates, ligne(660, 'REF-A1', 'Article fictif un', '10', '600,00'), ligne(640, 'REF-A2', 'Article fictif deux', '4', '400,00'), ...totaux,
];
const reperer = (pages, plus = {}) => { const diagnostic = {}; const liste = repererFacture({ pages, lignes: LIGNES, extraction: EXTRACTION, diagnostic, ...plus }); return { liste, raisons: diagnostic.entete ?? {}, de: (n) => liste.filter((c) => c.nature === n) }; };
const aLaHauteur = (c, y) => assert.ok(proche(c.y + c.hauteur / 2, hautFraction(y)), `hauteur attendue ${hautFraction(y)} : ${JSON.stringify(c)}`);

describe('CAD1 la base sans la migration 154', () => {
  test('CAD1 les quatre natures sont retirées AVANT l\'appel (liste de la base lue une fois) : aucune erreur, aucun autre cadre perdu ; avec 154 : tout part', async () => {
    const essai = async (natures) => {
      const appels = [];
      const cx = { interroger: async (sql, v) => {
        if (sql === SQL_REPERES.natures_connues) return { rows: [{ natures }] };
        if (sql === SQL_REPERES.noter) { appels.push(JSON.parse(v[1])); return { rows: [{ r: { ok: true, notes: appels.at(-1).length, archives: 0 } }] }; }
        return { rows: sql === SQL_REPERES.installee ? [{ installe: true }] : [] };
      } };
      const r = await noterReperesFacture(cx, 'f1', [cadre('ligne', 1), ...NATURES_CHAMPS.map((n) => cadre(n, 1)), cadre('facture', 1)]);
      return { r, natures: appels[0].map((c) => c.nature) };
    };
    const sans = await essai(['bl', 'bon_entier', 'chantier', 'facture', 'ligne']);
    assert.deepEqual(sans.natures, ['ligne', 'facture']);
    assert.equal(sans.r.erreur, undefined);
    assert.deepEqual((await essai(['bl', 'bon_entier', 'chantier', 'facture', 'ligne', ...NATURES_CHAMPS])).natures, ['ligne', ...NATURES_CHAMPS, 'facture']);
  });
  test('CAD1 la même liste de neuf natures dans la migration, le code et l\'écran', () => {
    const m = lire('outils/base/migrations/154_reperes_champs_facture.sql');
    const dansLaBase = [.../select array\[([^\]]+)\]/.exec(m)[1].matchAll(/'([a-z_]+)'/g)].map((x) => x[1]);
    assert.deepEqual(dansLaBase, [...NATURES_REPERES].sort());
    assert.deepEqual([...NATURES_ENTETE].sort(), ['date', 'facture', 'total_ht', 'total_ttc', 'total_tva']);
    assert.deepEqual(NATURES_ENTETE.filter((n) => !entreeEntete(n)), [], 'chaque nature d\'en-tête a son entrée à part à l\'écran');
  });
});

describe('CAD2 le moteur : la date', () => {
  test('CAD2 la date écrite à côté de « Date » reçoit UN cadre serré, jamais la ligne entière', async () => {
    const { de, raisons } = reperer(await pagesDe(facture()));
    assert.equal(de('date').length, 1);
    aLaHauteur(de('date')[0], 760);
    assert.ok(de('date')[0].largeur < 0.15, `serré sur la date : ${de('date')[0].largeur}`);
    assert.ok(de('date')[0].x > 0.08, 'commence après « Date : »');
    assert.deepEqual(raisons, {});
  });
  test('CAD2 une échéance (livraison, commande) à la même date n\'est jamais entourée', async () => {
    const pages = await pagesDe(facture({ dates: [texte(760, 'Date : 12/12/2026'), texte(745, 'Echéance : 12/12/2026'), texte(730, 'Date de livraison : 12/12/2026')] }));
    assert.equal(reperer(pages).de('date').length, 1);
    aLaHauteur(reperer(pages).de('date')[0], 760);
    for (const mot of ['Echéance', 'Date d\'échéance', 'Date de livraison', 'Commande du', 'Date de règlement']) {
      const seule = reperer(await pagesDe(facture({ dates: [texte(745, `${mot} : 12/12/2026`)] })));
      assert.deepEqual([seule.de('date'), seule.raisons.date], [[], 'voisin_a_verifier'], mot);
    }
  });
  test('CAD2 deux dates de facture qu\'on ne peut pas départager : aucun cadre, raison « ambigu »', async () => {
    const r = reperer(await pagesDe(facture({ dates: [texte(760, 'Date : 12/12/2026'), texte(745, 'Date de facture : 12/12/2026')] })));
    assert.deepEqual([r.de('date'), r.raisons.date], [[], 'ambigu']);
  });
  test('CAD2 l\'en-tête répété en haut de chaque page, à la même place, n\'est pas une ambiguïté : la première page', async () => {
    const r = reperer(await pagesDe([texte(780, 'Facture N° FA-154-001'), texte(760, 'Date : 12/12/2026'), ligne(660, 'REF-A1', 'Article fictif un', '10', '600,00')],
      [texte(780, 'Facture N° FA-154-001'), texte(760, 'Date : 12/12/2026'), ligne(660, 'REF-A2', 'Article fictif deux', '4', '400,00'), ...TOTAUX]));
    assert.deepEqual(r.de('date').map((c) => c.page), [1]);
  });
  test('CAD2 valeur non lue : aucun cadre, « valeur_absente » ; date absente du PDF : « non_trouve » ; écrite en lettres ou avec le numéro : trouvée', async () => {
    const pages = await pagesDe(facture());
    for (const vide of [null, undefined, '']) assert.deepEqual(reperer(pages, { extraction: { ...EXTRACTION, date_facture: vide } }).raisons, { date: 'valeur_absente' });
    const ailleurs = reperer(pages, { extraction: { ...EXTRACTION, date_facture: '2026-10-10' } });
    assert.deepEqual([ailleurs.de('date'), ailleurs.raisons.date], [[], 'non_trouve']);
    assert.equal(reperer(await pagesDe(facture({ dates: [texte(760, 'Date : 12 décembre 2026')] }))).de('date').length, 1);
    assert.equal(reperer(await pagesDe(facture({ titre: 'Facture N° FA-154-001 du 12/12/2026', dates: [] }))).de('date').length, 1);
  });
  test('CAD2 et CAD3 la valeur cherchée est celle de l\'ANALYSE : une facture sans analyse n\'a aucun de ces cadres', async () => {
    const r = reperer(await pagesDe(facture()), { extraction: null, numero: 'FA-154-001' });
    assert.deepEqual(NATURES_CHAMPS.flatMap((n) => r.de(n)), []);
    assert.deepEqual(Object.values(r.raisons), Array(4).fill('valeur_absente'));
  });
});

describe('CAD3 le moteur : les totaux', () => {
  test('CAD3 HT, TVA et TTC : chacun UN cadre serré, à côté de SON intitulé ; « facture » reste le dernier ; tous rattachés à la première ligne lue', async () => {
    const { liste, de } = reperer(await pagesDe(facture()));
    for (const [n, y] of [['total_ht', 500], ['total_tva', 480], ['total_ttc', 460]]) {
      assert.equal(de(n).length, 1, n);
      aLaHauteur(de(n)[0], y);
      assert.ok(de(n)[0].x > 0.75 && de(n)[0].largeur < 0.15, `${n} : le montant, pas son intitulé`);
    }
    assert.deepEqual(liste.map((c) => c.nature), ['ligne', 'ligne', 'date', 'total_ht', 'total_tva', 'total_ttc', 'facture']);
    assert.ok(liste.slice(2).every((c) => c.position === 1));
  });
  test('CAD3 TVA nulle (HT = TTC) : deux cadres distincts, sur deux intitulés ; la TVA à zéro n\'a pas de cadre', async () => {
    const r = reperer(await pagesDe(facture({ totaux: [total(500, 'Total HT', '1 000,00'), total(460, 'Total TTC', '1 000,00')] })), { extraction: { ...EXTRACTION, montant_tva: 0, montant_ttc: 1000 } });
    aLaHauteur(r.de('total_ht')[0], 500);
    aLaHauteur(r.de('total_ttc')[0], 460);
    assert.deepEqual([r.de('total_tva'), r.raisons.total_tva], [[], 'valeur_absente']);
  });
  test('CAD3 un total absent du PDF : aucun cadre, « non_trouve » ; le même montant sans intitulé, ou sous un « Sous-total », n\'est jamais entouré', async () => {
    for (const totaux of [TOTAUX.slice(1), [total(500, 'Divers', '1 000,00'), ...TOTAUX.slice(1)], [total(500, 'Sous-total HT', '1 000,00'), ...TOTAUX.slice(1)]]) {
      const r = reperer(await pagesDe(facture({ totaux })));
      assert.deepEqual([r.de('total_ht'), r.raisons.total_ht], [[], 'non_trouve']);
    }
  });
  test('CAD3 un avoir (montants négatifs) : entouré comme une facture', async () => {
    const r = reperer(await pagesDe(facture({ titre: 'Avoir N° FA-154-001', totaux: [total(500, 'Total HT', '-1 000,00'), total(480, 'TVA', '-200,00'), total(460, 'Total TTC', '-1 200,00')] })), { extraction: { ...EXTRACTION, montant_ht: -1000, montant_tva: -200, montant_ttc: -1200 } });
    assert.deepEqual(NATURES_CHAMPS.map((n) => r.de(n).length), [1, 1, 1, 1]);
  });
  test('CAD3 les raisons sont une liste fermée de mots, jamais un texte de la facture', async () => {
    const r = reperer(await pagesDe(facture({ dates: [], totaux: [] })));
    assert.ok(Object.values(r.raisons).every((x) => RAISONS_ENTETE.includes(x)));
    assert.deepEqual(Object.keys(r.raisons), [...NATURES_CHAMPS]);
  });
});

describe('CAD4 relevé de plusieurs factures', () => {
  const autre = [texte(780, 'Facture N° FA-154-002'), texte(760, 'Date : 12/12/2026'), ligne(660, 'REF-B1', 'Autre article fictif', '1', '1 000,00'), ...TOTAUX];
  test('CAD4 même date et mêmes totaux sur l\'autre facture du fichier : seulement ceux de CETTE facture, dans les deux ordres', async () => {
    for (const [pages, page] of [[[facture(), autre], 1], [[autre, facture()], 2]]) {
      const r = reperer(await pagesDe(...pages), { autresNumeros: ['FA-154-002'] });
      for (const n of NATURES_CHAMPS) assert.deepEqual(r.de(n).map((c) => c.page), [page], `${n}, page ${page}`);
    }
  });
  test('CAD4 cette facture n\'est pas dans le fichier (numéro introuvable) : aucun cadre d\'en-tête', async () => {
    const r = reperer(await pagesDe(autre), { autresNumeros: ['FA-154-002'] });
    assert.deepEqual(r.liste.filter((c) => NATURES_ENTETE.includes(c.nature)), []);
  });
});

describe('CAD5 non-régression', () => {
  test('CAD5 avec ou sans date et totaux dans l\'analyse, les cadres de ligne et du numéro sont exactement les mêmes', async () => {
    const pages = await pagesDe(facture());
    const sans = reperer(pages, { extraction: { numero: EXTRACTION.numero, bons: [], lignes_lues: EXTRACTION.lignes_lues } }).liste;
    assert.deepEqual(reperer(pages).liste.filter((c) => !NATURES_CHAMPS.includes(c.nature)), sans);
    assert.equal(sans.length, 3);
  });
  test('CAD5 un scan : sans rangées, aucun cadre et aucune erreur ; avec : les cadres de ligne sont ceux d\'avant, la date et les totaux en plus', async () => {
    assert.deepEqual(cadresDuScan({ pages: [], lignes: LIGNES, extraction: EXTRACTION }), []);
    assert.deepEqual(cadresDuScan({ pages: [[]], lignes: LIGNES, extraction: EXTRACTION }), []);
    const pages = await pagesDe(facture());
    const avec = cadresDuScan({ pages, lignes: LIGNES, extraction: EXTRACTION });
    const sans = cadresDuScan({ pages, lignes: LIGNES, extraction: { ...EXTRACTION, date_facture: null, montant_ht: null, montant_tva: null, montant_ttc: null } });
    assert.deepEqual(avec.filter((c) => !NATURES_CHAMPS.includes(c.nature)), sans);
    assert.equal(avec.length, sans.length + 4);
  });
});

// ------------------------------------------------------------ l'écran (logique pure)
const lu = (nature, ligneId = 'l1', plus = {}) => ({ ligne_id: ligneId, nature, page: 1, x: '0.1', y: '0.2', largeur: '0.3', hauteur: '0.02', ...plus });
const AFFICHEES = [{ id: 'l1', position: 1, designation: 'Article fictif un', montant_ht: 600 }, { id: 'l2', position: 2, designation: 'Eco-contribution', montant_ht: 100 }, { id: 'm1', position: 3, designation: 'Ajout', ajoutee_a_la_main: true }];
const TOUS = [lu('ligne'), ...NATURES_ENTETE.map((n) => lu(n))];
const indexDe = (r) => indexerReperes(reperesLus(r), AFFICHEES);

describe('CAD6 et CAD8 l\'écran : le cadre d\'une case', () => {
  test('CAD6 chaque case a SON cadre seul, avec son libellé ; jamais rangé sous la première ligne', () => {
    const index = indexDe(TOUS);
    const libelles = { numero: 'Numéro de la facture', date: 'Date de la facture', ht: 'Total HT', tva: 'TVA', ttc: 'Total TTC' };
    for (const [cle, c] of Object.entries(CHAMPS_REPERABLES)) assert.deepEqual(cadresDeChamp(index, cle).map((x) => [x.role, x.libelle]), [[c.nature, libelles[cle]]]);
    assert.deepEqual(Object.keys(index.get('l1')), ['ligne']);
    assert.deepEqual(cadresDeLigne(index, 'l1').map((x) => x.role), ['ligne']);
    assert.deepEqual(cadresDeChamp(index, 'inconnue'), []);
    assert.deepEqual(cadresDeChamp(null, 'date'), []);
  });
  test('CAD6 deux cadres pour la même case : aucun des deux', () => {
    assert.deepEqual(cadresDeChamp(indexDe([...TOUS, lu('date', 'l2', { y: '0.5' })]), 'date'), []);
  });
  test('CAD8 le numéro : le même cadre que celui montré par défaut, et sa phrase', () => {
    const index = indexDe(TOUS);
    assert.deepEqual(cadresDeChamp(index, 'numero'), cadreDuNumero(index));
    assert.equal(phraseReperes(CHAMPS_REPERABLES.numero.etiquette, 'trouve'), 'Numéro : cadre posé sur la facture.');
  });
  test('CAD6 case corrigée à la main : la phrase dit que le cadre est sur la valeur LUE', () => {
    assert.equal(phraseReperes('Date', 'trouve', { valeurLue: true }), 'Date : cadre posé sur la valeur lue sur la facture.');
    assert.equal(phraseReperes('Date', 'champ_sans_cadre', { valeurLue: true }), 'Date :');
  });
});

describe('CAD7 « – ⓘ » dit pourquoi', () => {
  test('CAD7 une raison par cas, de la plus sûre à la plus générale', () => {
    const s = (etat, quoi, extraction = {}) => statutReperes([], extraction, etat, quoi);
    assert.equal(s('colle', { champ: true }), 'champ_sans_cadre');
    assert.equal(s('incoherent', { champ: true }), 'champ_sans_cadre', 'les lignes changées ne concernent pas une case');
    assert.equal(s('aucun_repere', { champ: true }), 'champ_sans_cadre', 'cas vide : une case dit la raison d\'une case');
    assert.equal(s('colle', { champ: true, valeurAbsente: true, nonCharges: true }), 'valeur_absente');
    assert.equal(s('aucun_repere', { champ: true, nonCharges: true }), 'non_charges');
    assert.equal(s('aucun_repere', { nonCharges: true }), 'non_charges', 'jamais « pas encore de cadres » quand on ne sait pas');
    assert.equal(s('incoherent', { eco: true }), 'eco');
    assert.equal(s('aucun_repere', {}), 'sans_cadres');
    assert.equal(s('colle', { sansCadres: true }), 'sans_cadres', 'une lecture qui colle, mais aucun cadre rangé');
    assert.equal(s('colle', { sansCadres: false }), 'introuvable');
    assert.equal(s('lecture_changee', { sansCadres: true }), 'non_disponible');
    assert.equal(s('aucun_repere', {}, { format: 'pdf_scanne' }), 'scan');
    assert.equal(statutReperes([{}], {}, 'colle', { eco: true, nonCharges: true }), 'trouve');
  });
  test('CAD7 le texte exact de chaque bulle ; valeur non lue : la raison de la case, pas une seconde', () => {
    assert.equal(bulleReperes('eco'), 'Les éco-contributions n\'ont jamais de cadre : c\'est un choix, pas un oubli.');
    assert.equal(bulleReperes('sans_cadres'), 'Cette facture n\'a pas encore de cadres : elle a été lue avant leur création, ou ils n\'ont pas pu être posés.');
    assert.equal(bulleReperes('non_charges'), 'Les cadres n\'ont pas pu être chargés. Recharge la page.');
    assert.equal(bulleReperes('champ_sans_cadre'), 'Je n\'ai pas pu entourer ce champ avec certitude sur le PDF : plusieurs endroits conviennent, ou aucun.');
    assert.equal(bulleReperes('valeur_absente', 'Non lu sur la facture.'), 'Non lu sur la facture.');
    assert.equal(bulleReperes('trouve'), null);
  });
  test('CAD7 facture sans aucun cadre : rangées lues cliquables ; ligne ajoutée à la main ou vidée : jamais', () => {
    const etat = etatReperes({}, AFFICHEES, indexDe([]), false);
    assert.equal(etat, 'aucun_repere');
    assert.equal(rangeeReperable(AFFICHEES[0], rangeesCliquables(etat)), true);
    assert.equal(rangeeReperable(AFFICHEES[2], rangeesCliquables(etat)), false);
    assert.equal(rangeeReperable({ ...AFFICHEES[0], ligne_vide: true }, rangeesCliquables(etat)), false);
    assert.equal(sansCadreDeLigne(indexDe([])), true);
    assert.equal(sansCadreDeLigne(indexDe(NATURES_ENTETE.map((n) => lu(n)))), true, 'des cadres d\'en-tête seuls ne sont pas des cadres de ligne');
    assert.equal(sansCadreDeLigne(indexDe(TOUS)), false);
    assert.equal(sansCadreDeLigne(null), false, 'pas lu : on ne sait pas');
  });
});

describe('CAD9 cohérence', () => {
  test('CAD9 un seul composant dit « pas de cadre » : `valeurManquante` (– et ⓘ communs) ; les textes ne vivent que dans TEXTES_REPERES', () => {
    const examiner = lire('js/modules/achatsfactures/examiner.js');
    const remplirPhrase = examiner.slice(examiner.indexOf('function remplirPhraseRepere('), examiner.indexOf('/** A2-3 : le clic'));
    assert.match(remplirPhrase, /valeurManquante\(bulle, repereChoisi\.etiquette\)/);
    assert.ok(!/iconeInfo|'–|“–/.test(remplirPhrase), 'ni tiret ni ⓘ fabriqué');
    for (const f of ['examiner.js', 'affectation-etape.js', 'lignes-facture.js', 'corrections.js']) {
      const code = lire(`js/modules/achatsfactures/${f}`);
      assert.ok(!/iconeInfo\([^)]*'Repère'/.test(code), f);
      for (const cle of ['eco', 'sansCadres', 'nonCharges', 'champ', 'introuvable', 'nonDisponible']) assert.ok(!code.includes(TEXTES_REPERES[cle].slice(0, 30)), `${f} : ${cle}`);
    }
  });
});

describe('CAD10 l\'index : les cadres d\'en-tête ne font jamais perdre ceux des lignes', () => {
  test('CAD10 facture SANS empreinte, tous les cadres pointent une ligne lue, avec les cadres d\'en-tête : « sans_empreinte_prouve »', () => {
    const index = indexDe(TOUS);
    assert.equal([...index.keys()].filter(estEntreeEntete).length, 5);
    assert.ok(estEntreeEntete(ENTREE_NUMERO) && !estEntreeEntete('l1') && !estEntreeEntete('#autre'));
    assert.equal(etatReperes({}, AFFICHEES, index, false), 'sans_empreinte_prouve');
  });
});

describe('CAD11 « Refaire les cadres » et le lot', () => {
  const service = (base, liste) => creerServiceRefaireCadres({ lireConfiguration: async () => CONFIG, ouvrirConnexion: base.ouvrirConnexion, stockage: stockageFaux, comptes: ['administrateur@exemple.test'], journal: () => {}, lirePositions: pagesVides, reperer: liste });
  const executer = async (s, o) => (await s.executer({ voie: 'navigateur', email: 'administrateur@exemple.test' }, { action: ACTION_REFAIRE_CADRES, ...o })).lignes[0];
  const NEUFS = [cadre('ligne', 1), ...NATURES_CHAMPS.map((n, i) => cadre(n, 1, { y: 0.6 + i / 20 })), cadre('facture', 1, { y: 0.1 })];
  test('CAD11 « ajouter » sur une facture déjà repérée : la date et les totaux posés, aucun autre cadre ne bouge, comptés à part', async () => {
    const base = fausseBase();
    const id = base.ajouterFacture();
    const avant = [base.poser(id, cadre('ligne', 1)), base.poser(id, cadre('facture', 1, { y: 0.1 }))];
    const s = service(base, () => NEUFS);
    const essai = await executer(s, { facture_id: id });
    assert.deepEqual([essai.gagnes, essai.numero, essai.champs], [0, 'identique', { date: 'gagne', total_ht: 'gagne', total_tva: 'gagne', total_ttc: 'gagne' }]);
    const r = await executer(s, { facture_id: id, niveau: 'ajouter' });
    assert.deepEqual([r.lecture, r.notes, r.archives], ['rangee', 4, 0]);
    for (const x of avant) assert.ok(base.actifs(id).some((c) => c.id === x), 'le cadre d\'avant est encore là, même identifiant');
    assert.deepEqual(base.actifs(id).map((c) => c.nature).sort(), ['date', 'facture', 'ligne', 'total_ht', 'total_ttc', 'total_tva']);
    const encore = await executer(s, { facture_id: id, niveau: 'ajouter' });
    assert.deepEqual([encore.champs.date, encore.notes ?? 0], ['identique', 0], 'une seconde fois : rien à faire');
  });
  test('CAD11 « tout » avec seulement des cadres d\'en-tête : rien d\'écrit, rien d\'archivé', async () => {
    const base = fausseBase();
    const id = base.ajouterFacture();
    base.poser(id, cadre('ligne', 1));
    const s = service(base, () => NEUFS.slice(1));
    const essai = await executer(s, { facture_id: id });
    const r = await executer(s, { facture_id: id, niveau: 'tout', attendu: { gagnes: essai.gagnes, deplaces: essai.deplaces_meme_rangee + essai.deplaces_autre_rangee, perdus: essai.perdus } });
    assert.equal(r.lecture, 'rien_de_sur');
    assert.deepEqual(base.actifs(id).map((c) => c.nature), ['ligne']);
  });
  test('CAD11 la raison d\'un champ sans cadre est rendue (mots de la liste fermée seulement) ; les totaux d\'un passage la comptent à part', async () => {
    const base = fausseBase();
    const id = base.ajouterFacture();
    const r = await executer(service(base, ({ diagnostic }) => { diagnostic.entete = { date: 'ambigu', total_ht: 'texte inconnu' }; return [cadre('ligne', 1), cadre('total_ttc', 1)]; }), { facture_id: id });
    assert.deepEqual(r.champs_a_verifier, { date: 'ambigu' });
    const t = totauxVides();
    compter(t, r);
    assert.equal(t.champs_gagnes, 1);
    assert.match(ligneTerminal(id, r), /date et totaux date aucun \(ambigu\), total_ht aucun, total_tva aucun, total_ttc gagne/);
  });
  test('CAD11 relectures : une liste qui n\'a que des cadres d\'en-tête n\'archive jamais les cadres de lignes GARDÉES (« remplacer » suit le remplacement des lignes, pas la liste)', () => {
    assert.equal(archiverTousLesCadres({ remplacer: true, gardees: [1] }), false, 'relecture par le code : des lignes gardées');
    assert.equal(archiverTousLesCadres({ remplacer: false }), false);
    assert.equal(archiverTousLesCadres({ remplacer: true, gardees: [] }), true, 'toutes les lignes sont neuves : les anciens cadres ne valent plus');
    assert.match(lire('functions/src/base/relecture-facture.js'), /noterReperesFacture\(cx, factureId, reperes, \{ remplacer: Boolean\(remplace\) \}\)/);
    assert.match(lire('functions/src/base/lecture-courrier.js'), /if \(ecrites && reperes\) \{/, 'lignes gardées : les repères ne sont pas touchés');
    assert.match(lire('functions/src/base/factures-reperes-rattrapage.js'), /refaire && sansCadresDEntete\(liste\)\.length > 0/);
  });
  test('CAD11 une facture qui n\'a QUE des cadres d\'en-tête n\'est pas « repérée » : elle reste rattrapable par le lot', () => {
    assert.deepEqual(sansCadresDEntete(NATURES_ENTETE.map((n) => cadre(n, 1))), []);
    const lot = lire('functions/src/base/factures-reperes-lot.js');
    assert.ok(SQL_RATTRAPABLES.includes('r.nature not in (\'facture\', \'date\', \'total_ht\', \'total_tva\', \'total_ttc\')'));
    assert.equal(lot.match(/nature not in \(\$\{LISTE_ENTETE_SQL\}\)/g).length, 3);
    assert.ok(!/<> 'facture'/.test(lot), 'plus aucun filtre sur le numéro seul');
  });
});

// ── AG-A (22/12/2026) : le total dont les milliers sont un morceau à part, et le titre daté répété à une autre hauteur sur les pages suivantes. Un test par critère ; tout est inventé. ──
/** Une rangée de total écrite en morceaux : [[x, texte], ...], après « TOTAL », « TTC », « EUR ». */
const enMorceaux = (morceaux, y = 460, intitule = [[330, 'TOTAL'], [370, 'TTC'], [420, 'EUR']]) => [...intitule, ...morceaux].map(([x, t]) => ({ x, y, t }));
// Le lecteur de PDF recolle deux textes proches de la même police : les morceaux sont donc posés tels quels, avec la largeur de leurs caractères (8 points), par la fonction qui range les vrais.
const LARGEUR_8 = (t) => [...t].reduce((n, ch) => n + (/[ ,.]/.test(ch) ? 2.22 : /-/.test(ch) ? 2.66 : 4.45), 0);
const VUE = { largeur: 595, hauteur: 842, dir: 'gd', rectangle: ([x1, y1, x2, y2]) => [x1, 842 - y1, x2, 842 - y2] };
const pageEnMorceaux = (rangs) => [rangeesAvecPositions(rangs.flat().map(({ x, y, t }) => ({ str: t, transform: [8, 0, 0, 8, x, y], width: LARGEUR_8(t), height: 8 })), VUE)];
const avecTTC = (rangee, montant_ttc) => reperer(pageEnMorceaux(facture({ totaux: [...TOTAUX.slice(0, 2), rangee] })), { extraction: { ...EXTRACTION, montant_ttc } });
const sansCadreTTC = (r, raison, message) => assert.deepEqual([r.de('total_ttc'), r.raisons.total_ttc], [[], raison], message);

describe('AG-A le total écrit en plusieurs morceaux', () => {
  test('AG-A1 « 1 | 250,00 » lu 1 250,00 : UN cadre, qui couvre les deux morceaux', () => {
    const r = avecTTC(enMorceaux([[480, '1'], [489, '250,00']]), 1250);
    assert.equal(r.de('total_ttc').length, 1);
    const [c] = r.de('total_ttc');
    aLaHauteur(c, 460);
    assert.ok(c.x * 595 < 480 && (c.x + c.largeur) * 595 > 513 && c.x * 595 > 470, `du « 1 » à la fin de « 250,00 » : ${JSON.stringify(c)}`);
    assert.deepEqual(r.raisons, {});
  });
  test('AG-A1 les millions (« 1 | 234 | 500,00 ») : un cadre depuis le premier morceau', () => {
    const r = avecTTC(enMorceaux([[470, '1'], [479, '234'], [499, '500,00']]), 1234500);
    assert.equal(r.de('total_ttc').length, 1);
    assert.ok(r.de('total_ttc')[0].x * 595 < 470);
  });
  test('AG-A2 la même rangée lue 250,00 : le cadre d\'aujourd\'hui, sur « 250,00 » seul ; un total déjà trouvé ne change jamais à cause d\'un total en morceaux', () => {
    const r = avecTTC(enMorceaux([[480, '1'], [489, '250,00']]), 250);
    assert.equal(r.de('total_ttc').length, 1);
    assert.ok(r.de('total_ttc')[0].x * 595 > 486, 'le « 1 » reste dehors');
    const deux = reperer(pageEnMorceaux(facture({ totaux: [...TOTAUX.slice(0, 2), total(460, 'Total TTC', '1 250,00'), enMorceaux([[480, '-1'], [492, '250,00']], 440)] })), { extraction: { ...EXTRACTION, montant_ttc: 1250 } });
    aLaHauteur(deux.de('total_ttc')[0], 460);
  });
  test('AG-A3 un avoir « -4 | 500,00 », lu -4 500,00 ou 4 500,00 : un cadre, signe compris ; le même total écrit ailleurs sans le signe : « ambigu »', () => {
    const avoir = enMorceaux([[480, '-4'], [493, '500,00']]);
    for (const lu of [-4500, 4500]) {
      const r = avecTTC(avoir, lu);
      assert.equal(r.de('total_ttc').length, 1);
      assert.ok(r.de('total_ttc')[0].x * 595 < 480);
    }
    const r = reperer(pageEnMorceaux(facture({ totaux: [avoir, enMorceaux([[480, '4'], [489, '500,00']], 440)] })), { extraction: { ...EXTRACTION, montant_ttc: -4500 } });
    sansCadreTTC(r, 'ambigu');
  });
  test('AG-A4 morceau trop loin, avec une lettre, de 4 chiffres, qui commence par 0, ou bout d\'un nombre plus long : rien de collé, « non_trouve »', () => {
    for (const [nom, morceaux, lu] of [
      ['trop loin', [[460, '1'], [489, '250,00']], 1250],
      ['une lettre', [[474, 'A1'], [489, '250,00']], 1250],
      ['quatre chiffres', [[465, '2001'], [489, '250,00']], 2001250],
      ['commence par 0', [[478, '01'], [492, '250,00']], 1250],
      ['nombre plus long', [[459, '12'], [472, '100'], [491, '250,00']], 100250],
      ['nombre plus long, bout court', [[471, '5'], [480, '1'], [489, '250,00']], 1250],
      ['quatre morceaux', [[450, '3'], [459, '100'], [478, '200'], [497, '250,00']], 100200250],
      ['un taux', [[480, '1'], [489, '250,00 %']], 1250],
    ]) sansCadreTTC(avecTTC(enMorceaux(morceaux), lu), 'non_trouve', nom);
  });
  test('AG-A4 sans largeur lue dans le PDF, ou sur une page tournée : rien de collé', () => {
    const pages = pageEnMorceaux(facture({ totaux: [...TOTAUX.slice(0, 2), enMorceaux([[480, '1'], [489, '250,00']])] }));
    const plus = { extraction: { ...EXTRACTION, montant_ttc: 1250 } };
    assert.equal(reperer(pages, plus).de('total_ttc').length, 1);
    for (const abime of [{ w: 0 }, { w: undefined }, { dir: 'hb' }]) sansCadreTTC(reperer(pages.map((p) => p.map((r) => r.map((m) => ({ ...m, ...abime })))), plus), 'non_trouve', JSON.stringify(abime));
  });
  test('AG-A4 un autre intitulé (« Acompte », « Sous-total TTC ») : jamais entouré', () => {
    for (const intitule of [[[330, 'Acompte']], [[330, 'Sous-total TTC']]]) sansCadreTTC(avecTTC(enMorceaux([[480, '1'], [489, '250,00']], 460, intitule), 1250), 'non_trouve');
  });
  test('AG-A5 deux fois le montant en morceaux sous « TOTAL TTC », sur la même rangée : « ambigu »', () => {
    sansCadreTTC(avecTTC(enMorceaux([[450, '1'], [459, '250,00'], [510, '1'], [519, '250,00']]), 1250), 'ambigu');
  });
});

describe('AG-A le titre daté répété à une autre hauteur', () => {
  const NUMERO = EXTRACTION.numero;
  /** Une page par rangée de titre : [hauteur, x, texte] (ou plusieurs rangées), puis une ligne ; les totaux sur la dernière. */
  const factureDe = async (...titres) => reperer(await pagesDe(...titres.map((t, i) => [
    ...(Array.isArray(t[0]) ? t : [t]).map(([y, x, s]) => texte(y, s, x)),
    ...(i < 2 ? [ligne(660, `REF-A${i + 1}`, i ? 'Article fictif deux' : 'Article fictif un', i ? '4' : '10', i ? '400,00' : '600,00')] : []), ...(i === titres.length - 1 ? TOTAUX : []),
  ])));
  const T = `Facture ${NUMERO} du 12/12/2026`;
  const ambigu = (r, message) => assert.deepEqual([r.de('date'), r.raisons.date], [[], 'ambigu'], message);

  test('AG-A6 page 1 à une hauteur, pages 2 et 3 à une autre (même x, numéro présent) : le cadre de la page 1 ; aussi sur deux pages', async () => {
    for (const titres of [[[740, 40, T], [760, 40, T], [760, 40, T]], [[740, 40, T], [760, 40, T]]]) {
      const r = await factureDe(...titres);
      assert.deepEqual(r.de('date').map((c) => c.page), [1]);
      aLaHauteur(r.de('date')[0], 740);
    }
  });
  test('AG-A7 une rangée sans le numéro, un autre x, deux dates sur une page, ou des pages suivantes à des hauteurs différentes : « ambigu »', async () => {
    ambigu(await factureDe([740, 40, T], [760, 40, 'Date de facture : 12/12/2026']), 'sans le numéro');
    ambigu(await factureDe([740, 40, T], [760, 80, T]), 'x différent');
    ambigu(await factureDe([740, 40, T], [[760, 40, T], [720, 40, T]]), 'deux dates sur une page');
    ambigu(await factureDe([740, 40, T], [760, 40, T], [720, 40, T]), 'hauteurs différentes');
  });
  test('AG-A7 un numéro de moins de 6 caractères ne prouve rien : « ambigu »', async () => {
    const pages = await pagesDe([texte(740, 'Facture F1234 du 12/12/2026'), ligne(660, 'REF-A1', 'Article fictif un', '10', '600,00')], [texte(760, 'Facture F1234 du 12/12/2026'), ligne(660, 'REF-A2', 'Article fictif deux', '4', '400,00'), ...TOTAUX]);
    ambigu(reperer(pages, { extraction: { ...EXTRACTION, numero: 'F1234' } }));
  });
});
