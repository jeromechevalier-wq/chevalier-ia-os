// Idée 33 (01/12/2026) : le surcoût sur un an par fournisseur et mois par mois, en deux montants. Logique pure partagée par l'écran (PR B) et l'assistant
// (surcout_fournisseurs_achat) : js/modules/achatscommun/surcout-fournisseurs.js ; lecture : surcout-fournisseurs-donnees.js (faux client, sans Firebase).
// Exemple des dessins validés : groupe « Bloc béton 20 », 9 mois couverts ; Vert le moins cher (90 € / prix moyen 94 €) ; Bleu 100 € (50 u. en mars, 60 u. en
// juin, 40 u. en novembre) ; Rouge 97 € (90 u.). Bleu 1 500 / 2 000 / 900 / 1 200 ; Rouge 840 / 360. Aucun prénom.
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  COLONNES_SURCOUT_FOURNISSEURS, COLONNES_SURCOUT_MOIS, RAISONS_SURCOUT_FOURNISSEUR, raisonAucunAchat, lireSurcoutFournisseur, montantsFournisseur, raisonsFournisseur,
  moisDuGraphique, etapesSurcoutFournisseur, libelleMois, PHRASE_ESTIMATION,
} from '../js/modules/achatscommun/surcout-fournisseurs.js';
import { montantsSurcout, RAISONS_SURCOUT } from '../js/modules/achatscommun/calcul-surcout.js';
import { lireSurcoutFournisseurs, lireSurcoutMois } from '../js/modules/achatscommun/surcout-fournisseurs-donnees.js';

const SCRIPT_PREPARER = readFileSync(new URL('../scripts/preparer-fonctions.js', import.meta.url), 'utf8');
const SOURCE_IMPORTS = SCRIPT_PREPARER.slice(SCRIPT_PREPARER.indexOf('function importsDuFichier('), SCRIPT_PREPARER.indexOf('\n}\n', SCRIPT_PREPARER.indexOf('function importsDuFichier(')) + 2);
const importsDuFichier = new Function(`${SOURCE_IMPORTS}; return importsDuFichier;`)();

// Intl (fr-FR) écrit des espaces insécables (milliers, avant « € », après « ≈ ») : on les compare comme des espaces simples ; « _ » = séparateur de milliers ici.
const esp = (x) => (Array.isArray(x) ? x.map(esp) : String(x).replace(/[  ]/g, ' '));
const fr = (t) => esp(t.replaceAll('_', ' '));
const BLEU = 'fo-bleu', ROUGE = 'fo-rouge', VERT = 'fo-vert';
const AB = 'af-bleu', AR = 'af-rouge', AV = 'af-vert';
// Les lignes de v_hausses_surcout_fournisseurs telles que la porte les rend (numeric en texte).
const four = (x = {}) => ({ fournisseur_id: BLEU, fournisseur: 'Fournisseur Bleu', nb_articles: 1, nb_articles_groupe: 1, nb_articles_compares: 1, nb_plus_chers: 1,
  nb_plus_chers_moyen: 1, surcout_periode: '1500.00', surcout_an: '2000.00', surcout_periode_moyen: '900.00', surcout_an_moyen: '1200.00', periode_mois: 24, mois_couverts: '9.00', ...x });
const rouge = (x = {}) => four({ fournisseur_id: ROUGE, fournisseur: 'Fournisseur Rouge', surcout_periode: '630.00', surcout_an: '840.00', surcout_periode_moyen: '270.00', surcout_an_moyen: '360.00', ...x });
const vert = (x = {}) => four({ fournisseur_id: VERT, fournisseur: 'Fournisseur Vert', nb_articles: 2, nb_plus_chers: 0, nb_plus_chers_moyen: 0, surcout_periode: null, surcout_an: null,
  surcout_periode_moyen: null, surcout_an_moyen: null, mois_couverts: null, ...x });
// Les mois de Bleu (v_hausses_surcout_mois) : mars, juin, novembre 2026.
const moisBleu = (mois, q, x = {}) => ({ fournisseur_id: BLEU, fournisseur: 'Fournisseur Bleu', article_fournisseur_id: AB, article_reference_id: 'g1', mois, nb_achats: 1,
  quantite: `${q}.000000`, unite: 'm2', ecart_unitaire: '10.0000', ecart_unitaire_moyen: '6.0000', surcout_mois: (q * 10).toFixed(2), surcout_mois_moyen: (q * 6).toFixed(2),
  periode_mois: 24, mois_couverts: '9.00', ...x });
const MOIS_BLEU = [moisBleu('2026-03-01', 50), moisBleu('2026-06-01', 60), moisBleu('2026-11-01', 40)];
// Les lignes de v_hausses_calcul_surcout (047) des articles : Bleu et Rouge comparés à Vert.
const calcul = (x = {}) => ({
  article_fournisseur_id: AB, article_reference_id: 'g1', fournisseur_id: BLEU, fournisseur: 'Fournisseur Bleu', quantite_periode: '150', montant_periode: '15000', nb_achats_periode: 3,
  periode_mois: 24, mois_couverts: '9', article_moins_cher_id: AV, fournisseur_moins_cher: 'Fournisseur Vert', prix_dernier: '100', date_dernier: '2026-11-20', prix_moins_cher: '90',
  date_moins_cher: '2026-11-10', ecart_unitaire: '10', surcout_periode: '1500', surcout_an: '2000', prix_moyen: '100', article_moins_cher_moyen_id: AV,
  fournisseur_moins_cher_moyen: 'Fournisseur Vert', montant_periode_moins_cher_moyen: '9400', quantite_periode_moins_cher_moyen: '100', prix_moyen_moins_cher: '94', ecart_unitaire_moyen: '6',
  surcout_periode_moyen: '900', surcout_an_moyen: '1200', unite: 'm2', ...x,
});
const calculRouge = (x = {}) => calcul({ article_fournisseur_id: AR, fournisseur_id: ROUGE, fournisseur: 'Fournisseur Rouge', quantite_periode: '90', montant_periode: '8730', nb_achats_periode: 1,
  prix_dernier: '97', ecart_unitaire: '7', surcout_periode: '630', surcout_an: '840', prix_moyen: '97', ecart_unitaire_moyen: '3', surcout_periode_moyen: '270', surcout_an_moyen: '360', ...x });

describe('Idée 33 : le surcoût par fournisseur (logique partagée)', () => {
  test('S33-1 montants et arrondis (2 000 / 1 200 ; 840 / 360)', () => {
    assert.deepEqual(montantsFournisseur(four()), { dernier: { exact: 2000, arrondi: 2000 }, moyen: { exact: 1200, arrondi: 1200, mois: 9 } });
    assert.deepEqual(montantsFournisseur(rouge()), { dernier: { exact: 840, arrondi: 840 }, moyen: { exact: 360, arrondi: 360, mois: 9 } });
    // L'arrondi est celui des cartes (arrondiSurcout) : à la centaine au-delà de 1 000 €, à la dizaine au-delà de 100 €.
    assert.deepEqual(montantsFournisseur(four({ surcout_an: '2043.17', surcout_an_moyen: '1236.40' })), { dernier: { exact: 2043.17, arrondi: 2000 }, moyen: { exact: 1236.4, arrondi: 1200, mois: 9 } });
    assert.deepEqual(montantsFournisseur(vert()), { dernier: null, moyen: null });
    assert.equal(montantsFournisseur(null), null);
    assert.equal(lireSurcoutFournisseur({ fournisseur_id: BLEU }), null, 'sans les colonnes de 049 : rien');
    const f = lireSurcoutFournisseur(four());
    assert.deepEqual([f.id, f.fournisseur, f.nbArticles, f.nbArticlesCompares, f.surcoutPeriode, f.surcoutAn, f.periode, f.mois], [BLEU, 'Fournisseur Bleu', 1, 1, 1500, 2000, 24, 9]);
    assert.deepEqual([...COLONNES_SURCOUT_FOURNISSEURS], Object.keys(four()), 'colonnes nommées, dans l’ordre de la vue');
    assert.deepEqual([...COLONNES_SURCOUT_MOIS], Object.keys(moisBleu('2026-03-01', 50)));
  });

  test('S33-2 raisons F1 à F5 (« 0 € (le moins cher) » seulement s’il y a un concurrent)', () => {
    assert.deepEqual(raisonsFournisseur(four()), { dernier: null, moyen: null });
    // F1 : comparé, jamais plus cher.
    assert.deepEqual(raisonsFournisseur(vert()), { dernier: RAISONS_SURCOUT_FOURNISSEUR.F1, moyen: RAISONS_SURCOUT_FOURNISSEUR.F1 });
    assert.equal(RAISONS_SURCOUT_FOURNISSEUR.F1.texte, '0 € (le moins cher)');
    // F2 : aucun article comparé (pas rapproché, ou seul dans son groupe) : jamais « le moins cher ».
    assert.deepEqual(raisonsFournisseur(vert({ nb_articles_groupe: 0, nb_articles_compares: 0 })), { dernier: RAISONS_SURCOUT_FOURNISSEUR.F2, moyen: RAISONS_SURCOUT_FOURNISSEUR.F2 });
    assert.deepEqual(raisonsFournisseur(vert({ nb_articles_groupe: 1, nb_articles_compares: 0 })).dernier.code, 'F2', 'seul dans son groupe : pas de comparaison');
    assert.equal(RAISONS_SURCOUT_FOURNISSEUR.F2.texte, 'pas de comparaison (aucun article comparé à un autre fournisseur)');
    // F3 : absent de la vue (aucun achat sur la période).
    assert.deepEqual(raisonsFournisseur(null, { periodeMois: 24 }), { dernier: raisonAucunAchat(24), moyen: raisonAucunAchat(24) });
    assert.equal(raisonAucunAchat(24).texte, 'aucun achat sur 24 mois');
    assert.equal(raisonAucunAchat(null).texte, 'aucun achat sur la période');
    // F4 : vue absente ou lecture en échec : le texte de C5.
    assert.deepEqual(raisonsFournisseur(four(), { vueLue: false }), { dernier: RAISONS_SURCOUT_FOURNISSEUR.F4, moyen: RAISONS_SURCOUT_FOURNISSEUR.F4 });
    assert.equal(RAISONS_SURCOUT_FOURNISSEUR.F4.texte, RAISONS_SURCOUT.C5.texte);
    // F5 : un montant présent arrondi à 0 € (« moins de 1 € », le texte de C2b), aussi pour une somme de 0,00 € avec un article plus cher.
    assert.deepEqual(raisonsFournisseur(four({ surcout_an: '0.40', surcout_an_moyen: '0.00' })), { dernier: RAISONS_SURCOUT_FOURNISSEUR.F5, moyen: RAISONS_SURCOUT_FOURNISSEUR.F5 });
    assert.equal(RAISONS_SURCOUT_FOURNISSEUR.F5.texte, RAISONS_SURCOUT.C2b.texte);
    assert.deepEqual(montantsFournisseur(four({ surcout_an: '0.40' })).dernier, { exact: 0.4, arrondi: 0 }, 'F5 garde son montant exact (tri, export)');
    // Un seul des deux montants : (a) sans (b).
    assert.deepEqual(raisonsFournisseur(four({ nb_plus_chers_moyen: 0, surcout_periode_moyen: null, surcout_an_moyen: null })), { dernier: null, moyen: RAISONS_SURCOUT_FOURNISSEUR.F1 });
  });

  test('S33-3 axe des mois : de mars à décembre (mars compris), mois vides à 0, somme des barres = la période ; quantité seulement avec un seul article et une seule unité', () => {
    const axe = moisDuGraphique(MOIS_BLEU, { moisCouverts: '9.00', aujourdhui: '2026-12-01' });
    assert.deepEqual(axe.map((m) => m.mois), ['2026-03', '2026-04', '2026-05', '2026-06', '2026-07', '2026-08', '2026-09', '2026-10', '2026-11', '2026-12']);
    assert.deepEqual(axe.map((m) => m.dernier), [500, 0, 0, 600, 0, 0, 0, 0, 400, 0]);
    assert.deepEqual(axe.map((m) => m.moyen), [300, 0, 0, 360, 0, 0, 0, 0, 240, 0]);
    assert.equal(axe.reduce((t, m) => t + m.dernier, 0), 1500, 'Σ barres = surcout_periode');
    assert.equal(axe.reduce((t, m) => t + m.moyen, 0), 900, 'Σ barres = surcout_periode_moyen');
    assert.deepEqual([axe[0].quantite, axe[0].unite, axe[1].quantite, axe[1].unite], [50, 'm2', null, null]);
    // Mois couverts non entiers : le mois du plus ancien achat, au jour près (6,47 mois depuis le 15 décembre : le 1er juin, PAS mai ; 8,2 mois depuis le 1er décembre : le 26 mars) ; une date (objet) en heure locale.
    assert.equal(moisDuGraphique([], { moisCouverts: '6.47', aujourdhui: new Date(2026, 11, 15) })[0].mois, '2026-06');
    assert.equal(moisDuGraphique([], { moisCouverts: '8.2', aujourdhui: '2026-12-01' })[0].mois, '2026-03');
    assert.equal(moisDuGraphique([], { moisCouverts: '8.2', aujourdhui: '2026-12' })[0].mois, '2026-04', 'sans le jour : mois inférieur');
    // Une ligne plus ancienne que les mois couverts est toujours sur l'axe (jamais un euro perdu).
    assert.equal(moisDuGraphique([moisBleu('2026-01-01', 10)], { moisCouverts: '3', aujourdhui: '2026-12-01' })[0].mois, '2026-01');
    // Deux articles le même mois (ou deux unités) : pas de quantité (on n'additionne jamais des m² et des kg) ; les montants s'additionnent.
    const deux = moisDuGraphique([moisBleu('2026-06-01', 60), moisBleu('2026-06-01', 5, { article_fournisseur_id: 'af-autre', unite: 'kg' })], { moisCouverts: '1', aujourdhui: '2026-06-20' });
    assert.deepEqual(deux.map((m) => [m.mois, m.dernier, m.moyen, m.quantite, m.unite]), [['2026-05', 0, 0, null, null], ['2026-06', 650, 390, null, null]]);
    // Sans mois couverts ni ligne : pas d'axe.
    assert.deepEqual(moisDuGraphique([], { moisCouverts: null, aujourdhui: '2026-12-01' }), []);
    // Un mois avec un montant absent (article (b) sans (a)) : 0 pour ce montant.
    assert.deepEqual(moisDuGraphique([moisBleu('2026-12-01', 10, { surcout_mois: null, ecart_unitaire: null })], { moisCouverts: null, aujourdhui: '2026-12-01' }).map((m) => [m.dernier, m.moyen]), [[0, 60]]);
    assert.deepEqual([libelleMois('2026-06'), libelleMois('2026-06-01', { avecAnnee: true })], ['juin', 'juin 2026']);
  });

  test('S33-4 étapes de l’ⓘ : mots et chiffres de l’exemple', () => {
    const noms = new Map([[AB, 'B'], [AV, 'A']]);
    const articles = new Map([[AB, 'Bloc béton 20']]);
    const e = etapesSurcoutFournisseur(four(), MOIS_BLEU, [calcul()], { noms, articles });
    assert.equal(e.titre, 'Comment on arrive à ces deux montants');
    assert.deepEqual(e.etapes.map((x) => x.titre), ['Écart d’aujourd’hui, article par article', 'Chaque mois : quantité × écart', 'Sur un an']);
    assert.deepEqual(esp(e.etapes[0].lignes), [fr('Bloc béton 20 : B 100 € − A 90 € = 10 € (dernier prix) · B 100 € − A 94 € = 6 € (prix moyen)')]);
    assert.deepEqual(esp(e.etapes[1].lignes), [
      fr('mars | Bloc béton 20 | 50 m² | × 10 € = 500 € | × 6 € = 300 €'),
      fr('juin | Bloc béton 20 | 60 m² | × 10 € = 600 € | × 6 € = 360 €'),
      fr('novembre | Bloc béton 20 | 40 m² | × 10 € = 400 € | × 6 € = 240 €'),
      fr('Total sur 9 mois : 1_500 € · 900 €')]);
    assert.deepEqual(esp(e.etapes[2].lignes), [
      fr('Bloc béton 20 : 2_000 € · 1_200 €'),
      fr('Sur un an : 1_500 € × 12 ÷ 9 ≈ 2_000 € · 900 € × 12 ÷ 9 ≈ 1_200 €')]);
    assert.equal(e.phrase, `${PHRASE_ESTIMATION} 9 mois = depuis le premier achat.`);
    assert.match(e.phrase, /ce que tu aurais payé/, 'tutoiement');
    assert.deepEqual([e.totaux.dernier.periode, e.totaux.dernier.an, e.totaux.moyen.periode, e.totaux.moyen.an], [1500, 2000, 900, 1200]);
    // L'assistant : sans lettres, les noms des fournisseurs lus dans la base.
    const a = etapesSurcoutFournisseur(four(), MOIS_BLEU, [calcul()], { articles });
    assert.equal(esp(a.etapes[0].lignes[0]), fr('Bloc béton 20 : Fournisseur Bleu 100 € − Fournisseur Vert 90 € = 10 € (dernier prix) · Fournisseur Bleu 100 € − Fournisseur Vert 94 € = 6 € (prix moyen)'));
    // Le moins cher (Vert) : pas d'article plus cher, la raison à la place des totaux.
    const v = etapesSurcoutFournisseur(vert(), [], [], {});
    assert.deepEqual(v.etapes[0].lignes, ['Aucun article plus cher que le moins cher de son article interne.']);
    assert.equal(esp(v.etapes[1].lignes.at(-1)), 'Total sur ? mois : 0 € (le moins cher) · 0 € (le moins cher)');
    assert.equal(esp(v.etapes[2].lignes.at(-1)), 'Sur un an : 0 € (le moins cher) · 0 € (le moins cher)');
    // Un article avec (a) sans (b) : sa raison au prix moyen ; les mois sur deux années portent l'année.
    const sansB = etapesSurcoutFournisseur(four({ nb_plus_chers_moyen: 0, surcout_periode_moyen: null, surcout_an_moyen: null }),
      [moisBleu('2025-12-01', 10, { surcout_mois_moyen: null, ecart_unitaire_moyen: null }), moisBleu('2026-01-01', 10, { surcout_mois_moyen: null, ecart_unitaire_moyen: null })],
      [calcul({ ecart_unitaire_moyen: null, surcout_periode_moyen: null, surcout_an_moyen: null, article_moins_cher_moyen_id: AB })], { articles });
    assert.match(esp(sansB.etapes[0].lignes[0]), /prix moyen : 0 € \(le moins cher\)$/);
    assert.match(esp(sansB.etapes[1].lignes[0]), /^décembre 2025 \| Bloc béton 20 \| 10 m² \| × 10 € = 100 € \| —$/);
    assert.equal(etapesSurcoutFournisseur(null, [], []), null);
  });

  test('S33-5 la somme des montantsSurcout (calcul-surcout.js) des articles d’un fournisseur = montantsFournisseur (même jeu)', () => {
    // Bleu a deux articles plus chers : le bloc (2 000 / 1 200) et un second (a) seul (300 / —) ; la base additionne : 2 300 / 1 200.
    const articles = [calcul(), calcul({ article_fournisseur_id: 'af-bleu-2', surcout_an: '300', surcout_periode: '225', ecart_unitaire: '3', ecart_unitaire_moyen: null,
      surcout_periode_moyen: null, surcout_an_moyen: null })];
    const somme = (cle) => Math.round(articles.map(montantsSurcout).map((m) => m[cle]?.exact ?? 0).reduce((t, v) => t + v * 100, 0)) / 100;
    const ligne = four({ nb_plus_chers: 2, nb_plus_chers_moyen: 1, surcout_an: '2300.00', surcout_an_moyen: '1200.00', surcout_periode: '1725.00' });
    const m = montantsFournisseur(ligne);
    assert.deepEqual([m.dernier.exact, m.moyen.exact], [somme('dernier'), somme('moyen')]);
    assert.deepEqual([m.dernier.arrondi, m.moyen.arrondi], [2300, 1200]);
  });

  test('S33-A7 copie vers le serveur : surcout-fournisseurs.js n’importe que calcul-surcout.js, formats-prix.js et ecarts.js ; l’import de calcul-surcout.js est réécrit', () => {
    const lire = (n) => readFileSync(new URL(`../js/modules/achatscommun/${n}`, import.meta.url), 'utf8');
    assert.deepEqual(importsDuFichier(lire('surcout-fournisseurs.js')), ['./calcul-surcout.js', './ecarts.js', './formats-prix.js']);
    assert.match(SCRIPT_PREPARER, /\['surcout-fournisseurs\.js', 'achats-surcout-fournisseurs\.js'\]/);
    assert.match(SCRIPT_PREPARER, /replaceAll\("from '\.\/calcul-surcout\.js'", "from '\.\/achats-calcul-surcout\.js'"\)/);
    const code = lire('surcout-fournisseurs.js').split('\n').filter((l) => !l.trimStart().startsWith('//') && !l.trimStart().startsWith('*')).join('\n');
    assert.doesNotMatch(code, /lettres\.js|csv\.js|acces-base|document\.|window\./, 'jamais les lettres, le CSV, la base ni le DOM');
  });

  test('S33-A5 lecture : colonnes nommées, tri ; toute erreur (vue absente, porte pas à jour, panne, tronqué) rend null, jamais une erreur', async () => {
    const appels = [];
    const client = (r) => ({ lire: async (table, opts) => { appels.push([table, opts]); if (r instanceof Error) throw r; return r; } });
    const m = await lireSurcoutFournisseurs(client({ lignes: [four(), rouge()] }));
    assert.deepEqual([...m.keys()], [BLEU, ROUGE]);
    assert.deepEqual(appels[0], ['v_hausses_surcout_fournisseurs', { colonnes: [...COLONNES_SURCOUT_FOURNISSEURS], tri: ['fournisseur_id'] }]);
    for (const echec of [Object.assign(new Error('inconnu'), { status: 404 }), Object.assign(new Error('lecture_refusee'), { status: 403 }), new Error('délai')]) {
      assert.equal(await lireSurcoutFournisseurs(client(echec)), null);
      assert.equal(await lireSurcoutMois(BLEU, client(echec)), null);
    }
    assert.equal(await lireSurcoutFournisseurs(client({ lignes: [four()], tronque: true })), null);
    const mois = await lireSurcoutMois(BLEU, client({ lignes: MOIS_BLEU }));
    assert.equal(mois.length, 3);
    assert.deepEqual(appels.at(-1), ['v_hausses_surcout_mois', { colonnes: [...COLONNES_SURCOUT_MOIS], filtres: [['fournisseur_id', 'eq', BLEU]], tri: ['mois', 'article_fournisseur_id'] }]);
    assert.deepEqual(await lireSurcoutMois('', client({ lignes: MOIS_BLEU })), []);
  });
});
