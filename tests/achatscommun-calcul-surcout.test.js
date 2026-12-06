// C12 (01/12/2026) : « ⓘ voir le calcul » du surcoût en deux montants. Logique pure partagée par l'écran (PR 2) et l'assistant (lister_hausses_achat) :
// js/modules/achatscommun/calcul-surcout.js (étapes, raisons, groupe, détail, fichier), lettres.js (lettres par poids), csv.js (aides CSV déplacées).
// Exemple du dessin validé (diapo 2 et 3) : groupe « Bloc béton 20 », Bleu (100 € / prix moyen 100 €), Vert le moins cher (90 € / 94 €), Rouge (97 € / 97 €), 9 mois.
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import {
  RAISONS_SURCOUT, TITRE_CALCUL_SURCOUT, PHRASE_CALCUL_FIXE, PHRASE_PRIX_ONT_BOUGE, quantiteCalcul, lireCalcul, raisonsSurcout, raisonsHorsCalcul, montantsSurcout, etapesCalculSurcout, phraseCalcul, etapesCalculSurcoutGroupe,
  lignesDetail, totauxDetail, fichierDetail, ENTETES_DETAIL_SURCOUT,
} from '../js/modules/achatscommun/calcul-surcout.js';
import { lettresDuGroupe, lettreArticle } from '../js/modules/achatscommun/lettres.js';
import * as communCsv from '../js/modules/achatscommun/csv.js';
import * as tableauCsv from '../js/modules/tableauachats/csv.js';
import { lettreArticle as lettreCourbe } from '../js/modules/achatscommun/courbe-prix.js';
import { readFileSync } from 'node:fs';

// La fonction du garde-fou vit dans scripts/preparer-fonctions.js (ce script ne doit dépendre de rien et ne s'importe pas : il copie en se chargeant) : on la lit là.
const SCRIPT_PREPARER = readFileSync(new URL('../scripts/preparer-fonctions.js', import.meta.url), 'utf8');
const SOURCE_IMPORTS = SCRIPT_PREPARER.slice(SCRIPT_PREPARER.indexOf('function importsDuFichier('), SCRIPT_PREPARER.indexOf('\n}\n', SCRIPT_PREPARER.indexOf('function importsDuFichier(')) + 2);
const importsDuFichier = new Function(`${SOURCE_IMPORTS}; return importsDuFichier;`)();

const NB = ' ', MI = ' ';
// Intl (fr-FR) : espace fine insécable entre les milliers (« _ » ici), espace insécable avant « € » et après « ≈ ».
const fr = (t) => t.replaceAll('_', MI).replaceAll(' €', `${NB}€`).replaceAll('≈ ', `≈${NB}`);
const BLEU = 'af-bleu', VERT = 'af-vert', ROUGE = 'af-rouge';
// Une ligne de v_hausses_calcul_surcout telle que la porte la rend (numeric en texte).
const ligneCalcul = (x = {}) => ({
  article_fournisseur_id: BLEU, article_reference_id: 'g1', fournisseur_id: 'fo-bleu', fournisseur: 'Bleu', quantite_periode: '150', montant_periode: '15000', nb_achats_periode: 3,
  periode_mois: 24, mois_couverts: '9', article_moins_cher_id: VERT, fournisseur_moins_cher: 'Vert', prix_dernier: '100', date_dernier: '2026-11-20', prix_moins_cher: '90',
  date_moins_cher: '2026-11-10', ecart_unitaire: '10', surcout_periode: '1500', surcout_an: '2000', prix_moyen: '100', article_moins_cher_moyen_id: VERT,
  fournisseur_moins_cher_moyen: 'Vert', montant_periode_moins_cher_moyen: '9400', quantite_periode_moins_cher_moyen: '100', prix_moyen_moins_cher: '94', ecart_unitaire_moyen: '6',
  surcout_periode_moyen: '900', surcout_an_moyen: '1200', ...x,
});
const rouge = (x = {}) => ligneCalcul({ article_fournisseur_id: ROUGE, fournisseur_id: 'fo-rouge', fournisseur: 'Rouge', quantite_periode: '90', montant_periode: '8730', nb_achats_periode: 1,
  prix_dernier: '97', ecart_unitaire: '7', surcout_periode: '630', surcout_an: '840', prix_moyen: '97', ecart_unitaire_moyen: '3', surcout_periode_moyen: '270', surcout_an_moyen: '360', ...x });
const LETTRES = new Map([[BLEU, { lettre: 'A', rang: 0 }], [VERT, { lettre: 'B', rang: 1 }], [ROUGE, { lettre: 'C', rang: 2 }]]);
// Les achats du détail (v_hausses_surcout_lignes) de Bleu : 3 achats, 150 unités en tout.
const achat = (ligne, date, quantite, montant, x = {}) => ({ article_fournisseur_id: BLEU, fournisseur: 'Bleu', ligne_id: ligne, facture_id: `f-${ligne}`, numero: `B-${ligne}`,
  date_prix: date, quantite: String(quantite), montant_ht: String(montant), unite: 'u', ecart_unitaire: '10', surcout_ligne: String(quantite * 10),
  ecart_unitaire_moyen: '6', surcout_ligne_moyen: String(quantite * 6), article_moins_cher_id: VERT, article_moins_cher_moyen_id: VERT, mois_couverts: '9', ...x });
const ACHATS_BLEU = [achat('l1', '2026-03-12', 50, 4800), achat('l2', '2026-07-01', 50, 5000), achat('l3', '2026-11-20', 50, 5200)];

describe('C12 : le calcul du surcoût en deux montants (logique partagée)', () => {
  test('CS-9 deux blocs de la diapo 2 : titres, 3 étapes chacun, dernier prix d’abord', () => {
    const e = etapesCalculSurcout(ligneCalcul(), { nomCarte: 'A · Bleu', nomMoinsCher: 'B · Vert', nomMoinsCherMoyen: 'B · Vert' });
    assert.equal(e.titre, TITRE_CALCUL_SURCOUT);
    assert.deepEqual(e.blocs.map((b) => b.cle), ['dernier', 'moyen']);
    assert.deepEqual(e.blocs.map((b) => b.titre), [fr('Au dernier prix : ≈ 2_000 €'), fr('Au prix moyen sur 9 mois : ≈ 1_200 €')]);
    assert.deepEqual(e.blocs[0].etapes, [
      fr('Écart : 100 € (dernier prix chez A · Bleu) − 90 € (dernier prix chez B · Vert) = 10 € par unité'),
      fr('150 unités sur 9 mois × 10 € = 1_500 €'),
      fr('Ramené à un an : 1_500 € × 12 ÷ 9 = 2_000 €')]);
    assert.deepEqual(e.blocs[1].etapes, [
      fr('Prix moyen = total payé ÷ quantité. A · Bleu : 15_000 € ÷ 150 = 100 €. B · Vert : 9_400 € ÷ 100 = 94 €'),
      fr('Écart : 100 € − 94 € = 6 € par unité'),
      fr('150 unités × 6 € = 900 €, ramené à un an : 900 € × 12 ÷ 9 = 1_200 €')]);
    assert.deepEqual(e.raisons, { dernier: null, moyen: null });
    // Sans nom donné : le fournisseur lu dans la base ; l'unité connue remplace « unités ».
    const m2 = etapesCalculSurcout(ligneCalcul(), { unite: 'm2' });
    assert.equal(m2.blocs[0].etapes[0], fr('Écart : 100 € (dernier prix chez Bleu) − 90 € (dernier prix chez Vert) = 10 € par m²'));
    assert.equal(m2.blocs[0].etapes[1], fr('150 m² sur 9 mois × 10 € = 1_500 €'));
    // Sans unité donnée : celle de la base (colonne unite de 047).
    assert.match(etapesCalculSurcout(ligneCalcul({ unite: 'kg' })).blocs[0].etapes[1], /^150 kg sur 9 mois/);
  });

  test('CS-9b prix et écarts à 4 décimales quand ils ne sont pas ronds au centime, sinon 2 (ou aucune)', () => {
    const e = etapesCalculSurcout(ligneCalcul({ montant_periode: '5000', quantite_periode: '150', prix_moyen: '33.3333', prix_moyen_moins_cher: '30.5', ecart_unitaire_moyen: '2.8333',
      surcout_periode_moyen: '425', surcout_an_moyen: '566.67' }));
    assert.match(e.blocs[1].etapes[0], new RegExp(fr('5_000 € ÷ 150 = 33,3333 €')));
    assert.equal(e.blocs[1].etapes[1], fr('Écart : 33,3333 € − 30,50 € = 2,8333 € par unité'));
  });

  test('CS-9c mois fractionnaires : « 6,47 » dans les étapes, « ≈ 6 mois » dans le titre', () => {
    const e = etapesCalculSurcout(ligneCalcul({ mois_couverts: '6.47' }));
    assert.equal(e.blocs[1].titre, fr('Au prix moyen sur ≈ 6 mois : ≈ 1_200 €'));
    assert.match(e.blocs[0].etapes[1], /sur 6,47 mois/);
    assert.match(e.blocs[0].etapes[2], /× 12 ÷ 6,47 =/);
  });

  test('CS-9d « (≈ …) » seulement si le montant exact diffère de son arrondi', () => {
    assert.doesNotMatch(etapesCalculSurcout(ligneCalcul()).blocs[0].etapes[2], /\(≈/);
    const e = etapesCalculSurcout(ligneCalcul({ surcout_an: '1234.56' }));
    assert.equal(e.blocs[0].etapes[2], fr('Ramené à un an : 1_500 € × 12 ÷ 9 = 1_234,56 € (≈ 1_200 €)'));
    assert.equal(e.blocs[0].titre, fr('Au dernier prix : ≈ 1_200 €'));
  });

  test('CS-9e un montant absent garde son bloc avec la raison de 6.6 ; le moins cher : « 0 € (le moins cher) »', () => {
    // C2 : même dernier prix que le moins cher ; (b) reste.
    const c2 = etapesCalculSurcout(ligneCalcul({ ecart_unitaire: null, surcout_periode: null, surcout_an: null }));
    assert.deepEqual(c2.blocs.map((b) => [b.cle, b.titre, b.etapes.length]), [['dernier', 'Au dernier prix : 0 € (au prix du moins cher)', 1], ['moyen', fr('Au prix moyen sur 9 mois : ≈ 1_200 €'), 3]]);
    assert.equal(c2.blocs[0].etapes[0], RAISONS_SURCOUT.C2.explication);
    // Relecture Fable de la PR 892 : un écart réel dont le montant s'arrondit à 0 € : « moins de 1 € » (C2b), au dernier prix comme au prix moyen ; C2 reste à l'écart nul.
    assert.equal(raisonsSurcout(ligneCalcul({ surcout_an: '0.4' })).dernier, RAISONS_SURCOUT.C2b);
    assert.equal(raisonsSurcout(ligneCalcul({ surcout_an_moyen: '0.3' })).moyen, RAISONS_SURCOUT.C2b);
    assert.equal(RAISONS_SURCOUT.C2b.texte, 'moins de 1 €');
    // C1 : aucun moins cher au dernier prix (c'est lui) ; C3 : il est le moins cher au prix moyen.
    const c1c3 = ligneCalcul({ article_moins_cher_id: null, fournisseur_moins_cher: null, prix_moins_cher: null, ecart_unitaire: null, surcout_periode: null, surcout_an: null,
      article_moins_cher_moyen_id: BLEU, ecart_unitaire_moyen: null, surcout_periode_moyen: null, surcout_an_moyen: null });
    assert.deepEqual(etapesCalculSurcout(c1c3).blocs.map((b) => b.titre), ['Au dernier prix : 0 € (le moins cher)', 'Au prix moyen sur 9 mois : 0 € (le moins cher)']);
    // C3b (décision prise seul) : même prix moyen que le moins cher.
    assert.equal(raisonsSurcout(ligneCalcul({ ecart_unitaire_moyen: null, surcout_periode_moyen: null, surcout_an_moyen: null })).moyen, RAISONS_SURCOUT.C3b);
    // C4 : prix moyen impossible.
    const c4 = etapesCalculSurcout(ligneCalcul({ prix_moyen: null, ecart_unitaire_moyen: null, surcout_periode_moyen: null, surcout_an_moyen: null }));
    assert.equal(c4.blocs[1].titre, 'Au prix moyen sur 9 mois : pas assez de données pour le calculer (quantités manquantes)');
    // C5 : pas de ligne de la base.
    assert.deepEqual(raisonsSurcout(null), { dernier: null, moyen: RAISONS_SURCOUT.C5 });
    // Article absent de la vue alors qu'elle répond (le moins cher n'y est pas) : C1 ou C2 en (a), C3 en (b).
    assert.deepEqual(raisonsHorsCalcul(), { dernier: RAISONS_SURCOUT.C1, moyen: RAISONS_SURCOUT.C3 });
    assert.deepEqual(raisonsHorsCalcul({ aUnMoinsCher: true }), { dernier: RAISONS_SURCOUT.C2, moyen: RAISONS_SURCOUT.C3 });
  });

  test('CS-9g phrase grise : « a baissé / a monté » seulement si le même moins cher a vraiment bougé, sinon la phrase neutre ; fin sur la période', () => {
    const fixe = PHRASE_CALCUL_FIXE;
    assert.equal(PHRASE_PRIX_ONT_BOUGE, 'Les prix ont bougé pendant la période.');
    // Vert, le moins cher des deux côtés : dernier prix 90 € sous son prix moyen 94 € → « a baissé ».
    assert.equal(phraseCalcul(ligneCalcul()), `${fixe} Ici, le moins cher a baissé récemment. 9 mois = depuis le premier achat.`);
    // Vert au-dessus de son prix moyen (98 € contre 94 €) → « a monté ».
    assert.equal(phraseCalcul(ligneCalcul({ prix_moins_cher: '98', ecart_unitaire: '2', surcout_an: '400' })), `${fixe} Ici, le moins cher a monté récemment. 9 mois = depuis le premier achat.`);
    // Bleu passe de 95 à 100 €, Vert reste à 90 € (prix moyen 90 €) : c'est Bleu qui a bougé, pas le moins cher → phrase neutre.
    assert.equal(phraseCalcul(ligneCalcul({ prix_moyen: '97.5', prix_moyen_moins_cher: '90', montant_periode_moins_cher_moyen: '9000', ecart_unitaire_moyen: '7.5',
      surcout_periode_moyen: '1125', surcout_an_moyen: '1500' })), `${fixe} ${PHRASE_PRIX_ONT_BOUGE} 9 mois = depuis le premier achat.`);
    // Deux moins chers différents (Vert au dernier prix, Rouge au prix moyen) → phrase neutre.
    assert.equal(phraseCalcul(ligneCalcul({ article_moins_cher_moyen_id: ROUGE })), `${fixe} ${PHRASE_PRIX_ONT_BOUGE} 9 mois = depuis le premier achat.`);
    assert.equal(phraseCalcul(ligneCalcul({ mois_couverts: '24' })), `${fixe} Ici, le moins cher a baissé récemment. 24 mois = la période de l’espace.`);
    assert.equal(phraseCalcul(ligneCalcul({ surcout_an_moyen: null, ecart_unitaire_moyen: null })), `${fixe} 9 mois = depuis le premier achat.`, 'un montant manque : pas de comparaison');
  });

  test('CS-9i garde-fou des copies vers le serveur : tous les imports sont vus (plusieurs lignes, export … from, import()) ; calcul-surcout.js n’importe que ses deux voisins', () => {
    const texte = "import {\n  a,\n  b,\n} from './ecarts.js';\nimport './effet.js';\nexport { c } from \"../os/ui.js\";\nconst x = await import('./tard.js');\nconst y = import(nom);\nconst z = 'from \\'./pas-un-import.js\\'';\n";
    assert.deepEqual(importsDuFichier(texte), ['../os/ui.js', './ecarts.js', './effet.js', './tard.js', '?']);
    const lire = (n) => readFileSync(new URL(`../js/modules/achatscommun/${n}`, import.meta.url), 'utf8');
    assert.deepEqual(importsDuFichier(lire('calcul-surcout.js')), ['./ecarts.js', './formats-prix.js']);
    assert.deepEqual([importsDuFichier(lire('formats-prix.js')), importsDuFichier(lire('ecarts.js'))], [[], []]);
    assert.match(SCRIPT_PREPARER, /importsDuFichier\(texte\)\.some/);
  });

  test('CS-9h quantité : 3 décimales au plus, et sous 0,001 des chiffres significatifs (jamais « 0 » pour le coefficient 3 000)', () => {
    assert.deepEqual([quantiteCalcul(150), quantiteCalcul(0.3333333), quantiteCalcul(0.000333333), quantiteCalcul(0.0000123456), quantiteCalcul(0)],
      ['150', '0,333', '0,000333', '0,0000123', '0']);
    const vis = etapesCalculSurcout(ligneCalcul({ quantite_periode: '0.000333', unite: 'u' }));
    assert.match(vis.blocs[0].etapes[1], /^0,000333 unités sur 9 mois/);
  });

  test('CS-9f null sans les colonnes de 047 (pas de ⓘ)', () => {
    assert.equal(lireCalcul(null), null);
    assert.equal(lireCalcul({ article_fournisseur_id: BLEU, surcout_an: '2000' }), null);
    assert.equal(etapesCalculSurcout({ article_fournisseur_id: BLEU, surcout_an: '2000' }), null);
    assert.equal(montantsSurcout(undefined), null);
    assert.deepEqual(montantsSurcout(ligneCalcul()), { dernier: { exact: 2000, arrondi: 2000 }, moyen: { exact: 1200, arrondi: 1200, mois: 9 } });
  });

  test('CS-10 groupe : « 2 840 € = A 2 000 € + C 840 € » en euros exacts, deux moins chers différents, article sans montant gardé avec sa raison', () => {
    const g = etapesCalculSurcoutGroupe([ligneCalcul(), rouge()], { lettres: LETTRES });
    assert.deepEqual([g.dernier.total, g.dernier.arrondi, g.dernier.detail], [2840, 2800, fr('2_840 € = A 2_000 € + C 840 €')]);
    assert.deepEqual([g.moyen.total, g.moyen.detail], [1560, fr('1_560 € = A 1_200 € + C 360 €')]);
    assert.deepEqual(g.dernier.lignes.map((l) => l.texte), [fr('A : 2_000 €'), fr('B est le moins cher : 0 €'), fr('C : 840 €')]);
    assert.deepEqual([g.mois, g.periode], [9, 24]);
    // Deux moins chers différents selon le calcul : Vert au dernier prix, Rouge au prix moyen.
    const deux = etapesCalculSurcoutGroupe([ligneCalcul({ article_moins_cher_moyen_id: ROUGE, fournisseur_moins_cher_moyen: 'Rouge' }),
      rouge({ article_moins_cher_moyen_id: ROUGE, ecart_unitaire_moyen: null, surcout_periode_moyen: null, surcout_an_moyen: null })], { lettres: LETTRES });
    assert.deepEqual(deux.dernier.lignes.map((l) => l.texte), [fr('A : 2_000 €'), fr('B est le moins cher : 0 €'), fr('C : 840 €')]);
    assert.deepEqual(deux.moyen.lignes.map((l) => l.texte), [fr('A : 1_200 €'), fr('C est le moins cher : 0 €')]);
    // Un article sans prix moyen : sa ligne reste avec la raison, le total dit « (sans C …) ».
    const sans = etapesCalculSurcoutGroupe([ligneCalcul(), rouge({ prix_moyen: null, ecart_unitaire_moyen: null, surcout_periode_moyen: null, surcout_an_moyen: null })], { lettres: LETTRES });
    assert.equal(sans.moyen.detail, fr('1_200 € = A 1_200 € (sans C : pas assez de données)'));
    assert.ok(sans.moyen.lignes.some((l) => l.texte === 'C : pas assez de données pour le calculer (quantités manquantes)'));
    // Relecture Fable de la PR 892 : un article au prix du moins cher (C2, C3b) n'est PAS « sans … pas assez de données » : sa ligne dit sa raison, il compte 0 €.
    const egal = etapesCalculSurcoutGroupe([ligneCalcul(), rouge({ ecart_unitaire: null, surcout_periode: null, surcout_an: null, ecart_unitaire_moyen: null, surcout_periode_moyen: null, surcout_an_moyen: null })], { lettres: LETTRES });
    assert.equal(egal.dernier.detail, fr('2_000 € = A 2_000 €'));
    assert.deepEqual([egal.dernier.sans, egal.moyen.sans], [[], []]);
    assert.ok(egal.moyen.lignes.some((l) => l.texte === 'C : 0 € (au prix du moins cher)'));
    // Seul article plus cher et au prix du moins cher : pas de total, rien dans « sans » (l'écran dit « 0 € »).
    const seul = etapesCalculSurcoutGroupe([rouge({ ecart_unitaire: null, surcout_periode: null, surcout_an: null })], { lettres: LETTRES });
    assert.deepEqual([seul.dernier.total, seul.dernier.sans], [null, []]);
    // Aucun montant : pas de total, les lignes restent.
    assert.equal(etapesCalculSurcoutGroupe([], { lettres: LETTRES }).dernier.total, null);
  });

  test('CS-11 détail : totaux = Σ lignes pour les deux montants, et les mêmes chiffres que la base', () => {
    const l = lignesDetail(ACHATS_BLEU, LETTRES);
    assert.deepEqual(l.map((x) => [x.lettre, x.dateCourte, x.texteQuantite, x.texteSurcout, x.texteSurcoutMoyen]),
      [['A', '12/03', '50 unités', fr('500 €'), fr('300 €')], ['A', '01/07', '50 unités', fr('500 €'), fr('300 €')], ['A', '20/11', '50 unités', fr('500 €'), fr('300 €')]]);
    const t = totauxDetail(ACHATS_BLEU, [ligneCalcul()]);
    assert.deepEqual([t.dernier.totalPeriode, t.dernier.an, t.moyen.totalPeriode, t.moyen.an], [1500, 2000, 900, 1200]);
    assert.equal(t.dernier.texteTotal, fr('Total sur 9 mois (au dernier prix) : 1_500 €'));
    assert.equal(t.moyen.texteAn, fr('Ramené à un an (au prix moyen sur 9 mois) : 900 € × 12 ÷ 9 = ≈ 1_200 €'));
    assert.match(t.note, /9 mois couverts\.$/);
    // Un achat sans surcoût dans un montant : « — ».
    assert.equal(lignesDetail([achat('l4', '2026-11-21', 5, 500, { ecart_unitaire: null, surcout_ligne: null })])[0].texteSurcout, '—');
  });

  test('CS-11b fichier : colonnes, décimales (écart 4, quantité 3, montants 2), totaux et « Ramené à un an »', () => {
    const f = fichierDetail(ACHATS_BLEU, [ligneCalcul()], LETTRES, { libelle: 'Bloc béton 20', jour: '2026-12-01', articles: new Map([[BLEU, 'Bloc béton 20 Bleu']]) });
    assert.equal(f.nom, 'calcul-surcout-bloc-beton-20-2026-12-01.csv');
    assert.deepEqual(f.entetes, [...ENTETES_DETAIL_SURCOUT]);
    assert.equal(f.lignes.length, 5);
    const csv = communCsv.construireCsv(f.entetes, f.lignes).split('\r\n');
    assert.equal(csv[1], 'A;Bloc béton 20 Bleu;Bleu;12/03/2026;B-l1;50,000;unités;10,0000;500,00;6,0000;300,00');
    assert.equal(csv[4], ';Total sur 9 mois;;;;;;;1500,00;;900,00');
    assert.equal(csv[5], ';Ramené à un an (× 12 ÷ 9);;;;;;;2000,00;;1200,00');
    // Un montant absent : la cellule du total dit la raison.
    const sansMoyen = fichierDetail(ACHATS_BLEU.map((a) => ({ ...a, ecart_unitaire_moyen: null, surcout_ligne_moyen: null })),
      [ligneCalcul({ prix_moyen: null, ecart_unitaire_moyen: null, surcout_periode_moyen: null, surcout_an_moyen: null })], LETTRES);
    assert.equal(sansMoyen.lignes.at(-1)[10], 'pas assez de données pour le calculer (quantités manquantes)');
  });

  test('CS-11c le titre du détail dit les mêmes « ≈ X € » que la carte et la fenêtre', () => {
    const c = ligneCalcul({ surcout_an: '2042.17', surcout_an_moyen: '1187.5' });
    const t = totauxDetail(ACHATS_BLEU, [c]);
    const e = etapesCalculSurcout(c);
    const m = montantsSurcout(c);
    assert.equal(t.dernier.titre, fr('Surcoût au dernier prix : ≈ 2_000 €'));
    assert.equal(t.moyen.titre, fr('Surcoût au prix moyen sur 9 mois : ≈ 1_200 €'));
    assert.ok(e.blocs[0].titre.endsWith(t.dernier.titre.split(' : ')[1]) && e.blocs[1].titre.endsWith(t.moyen.titre.split(' : ')[1]));
    assert.deepEqual([m.dernier.arrondi, m.moyen.arrondi], [2000, 1200]);
    assert.equal(etapesCalculSurcoutGroupe([c], { lettres: LETTRES }).dernier.arrondi, 2000);
  });

  test('CS-11d aides CSV déplacées : tableauachats/csv.js réexporte les mêmes fonctions, exports existants inchangés', () => {
    for (const nom of ['BOM', 'SEPARATEUR', 'FIN_DE_LIGNE', 'nombreCsv', 'protegerFormule', 'echapper', 'formaterCellule', 'construireCsv']) {
      assert.equal(tableauCsv[nom], communCsv[nom], nom);
    }
    assert.equal(communCsv.construireCsv(['Nom', 'Montant'], [['=SOMME(A1)', 1234.5], ['a;b', null]]), '﻿Nom;Montant\r\n\'=SOMME(A1);1234,50\r\n"a;b";\r\n');
    assert.equal(communCsv.nombreCsv(2.5), '2,50');
    assert.equal(communCsv.formaterCellule({ nombre: 0.33333, decimales: 4 }), '0,3333');
    assert.equal(lettreCourbe, lettreArticle, 'courbe-prix.js réexporte la lettre déplacée');
  });

  test('CS-11e lettresDuGroupe : par poids sur les lignes non filtrées, tout le groupe, égalités, hors groupe après ; exemple : A = Bleu, B = Vert, C = Rouge', () => {
    const articles = [{ article_fournisseur_id: VERT, fournisseur: 'Vert' }, { article_fournisseur_id: ROUGE, fournisseur: 'Rouge' }, { article_fournisseur_id: BLEU, fournisseur: 'Bleu' }];
    const lignes = [...ACHATS_BLEU, { article_fournisseur_id: VERT, montant_ht: '9400', date_prix: '2026-05-01' }, { article_fournisseur_id: ROUGE, montant_ht: '8730', date_prix: '2026-06-01' }];
    const l = lettresDuGroupe(articles, lignes, { du: '2025-12-01', au: '2026-12-01' });
    assert.deepEqual([l.get(BLEU).lettre, l.get(VERT).lettre, l.get(ROUGE).lettre], ['A', 'B', 'C']);
    assert.equal(l.get(BLEU).depense, 15000);
    // Une ligne hors de la période ne compte pas.
    const vieux = lettresDuGroupe(articles, [...lignes, { article_fournisseur_id: ROUGE, montant_ht: '99999', date_prix: '2024-01-01' }], { du: '2025-12-01', au: '2026-12-01' });
    assert.equal(vieux.get(ROUGE).lettre, 'C');
    // Égalité de dépense : nom du fournisseur (tri français), puis identifiant.
    const egal = lettresDuGroupe([{ article_fournisseur_id: 'z2', fournisseur: 'Éclair' }, { article_fournisseur_id: 'z1', fournisseur: 'Delta' }, { article_fournisseur_id: 'z0', fournisseur: 'Delta' }], []);
    assert.deepEqual([...egal.keys()], ['z0', 'z1', 'z2']);
    // Un article hors groupe (suggestion) vient après, même s'il pèse plus.
    const hors = lettresDuGroupe([...articles, { article_fournisseur_id: 'sug', fournisseur: 'Aaa', horsGroupe: true }], [...lignes, { article_fournisseur_id: 'sug', montant_ht: '50000', date_prix: '2026-06-01' }]);
    assert.equal(hors.get('sug').lettre, 'D');
    // Indépendante de l'ordre donné (les filtres de l'écran ne changent pas les lettres).
    assert.deepEqual([...lettresDuGroupe([...articles].reverse(), lignes).entries()].map(([k, v]) => [k, v.lettre]).sort(), [...l.entries()].map(([k, v]) => [k, v.lettre]).sort());
    assert.equal(lettreArticle(26), 'AA');
  });
});

// N3-B (règle de Jérôme du 02/12/2026, docs/consignes-ui.md) : « – » suivi d'un ⓘ pour les RAISONS que la logique rend déjà. Les mots des raisons ne changent pas
// (fichiers copiés vers le serveur) ; la vue décide seulement : valeur connue (elle reste écrite) ou manque (« – ⓘ », la raison dans la bulle).
describe('N3-B la vue transforme une raison de manque en « – ⓘ » ; une valeur connue reste écrite', () => {
  const lireSource = (f) => readFileSync(new URL(`../js/modules/achatscommun/${f}`, import.meta.url), 'utf8');
  const sansCommentaires = (t) => t.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '').replace(/\s\/\/ .*$/gm, '');
  test('B3-1 estUnManque : C4 et C5 (et F2, F3, F4) sont des manques ; « 0 € (le moins cher) », « 0 € (au prix du moins cher) » et « moins de 1 € » sont des valeurs', async () => {
    const { estUnManque, CODES_VALEUR_CONNUE } = await import('../js/modules/achatscommun/donnee-manquante.js');
    const { RAISONS_SURCOUT_FOURNISSEUR, raisonAucunAchat } = await import('../js/modules/achatscommun/surcout-fournisseurs.js');
    assert.deepEqual(Object.values(RAISONS_SURCOUT).filter(estUnManque).map((r) => r.code), ['C4', 'C5']);
    assert.deepEqual(Object.values(RAISONS_SURCOUT_FOURNISSEUR).filter(estUnManque).map((r) => r.code), ['F2', 'F4']);
    assert.equal(estUnManque(raisonAucunAchat(12)), true);
    assert.equal(estUnManque(null), false);
    // Fenêtre « Groupe » des Articles : « 0 € » (G5, tous au prix du moins cher) est une valeur ; « pas assez de données pour le calculer » (G4) est un manque.
    const { RAISONS_GROUPE } = await import('../js/modules/achatsarticles/association.js');
    assert.equal(estUnManque({ code: 'G5', texte: RAISONS_GROUPE.G5.court }), false);
    assert.equal(estUnManque({ code: 'G4', texte: RAISONS_GROUPE.G4.court }), true);
    assert.equal(estUnManque({ code: 'futur', texte: '0 € (autre cas)' }), false); // filet : un texte qui commence par un montant reste écrit
    // Une valeur connue commence par un montant (« 0 € », « moins de 1 € ») ; un manque jamais : la liste suit les textes, pas l'inverse.
    for (const r of [...Object.values(RAISONS_SURCOUT), ...Object.values(RAISONS_SURCOUT_FOURNISSEUR)]) assert.equal(CODES_VALEUR_CONNUE.includes(r.code), /^(0 €|moins de 1 €)/.test(r.texte), r.code);
  });
  test('B3-2 bulleDeRaison : l’explication quand la raison en a une (C4, C5, F4), sinon ses mots, en phrase (majuscule, point), sans rien changer aux mots', async () => {
    const { bulleDeRaison, phraseBulle, BULLE_NON_LUE } = await import('../js/modules/achatscommun/donnee-manquante.js');
    const { RAISONS_SURCOUT_FOURNISSEUR, raisonAucunAchat } = await import('../js/modules/achatscommun/surcout-fournisseurs.js');
    assert.equal(bulleDeRaison(RAISONS_SURCOUT.C4), 'Les quantités achetées manquent : le prix moyen ne peut pas être calculé.');
    // C5 : le texte d'écran passe AVANT l'explication du fichier partagé (« … pas encore installé dans la base » : faux en cas de panne, et jargon).
    assert.equal(bulleDeRaison(RAISONS_SURCOUT.C5), 'Pas disponible pour l’instant : le calcul au prix moyen n’a pas pu être lu.');
    assert.match(RAISONS_SURCOUT.C5.explication, /pas encore installé dans la base/); // le fichier copié vers le serveur n'est pas touché
    assert.doesNotMatch(bulleDeRaison(RAISONS_SURCOUT.C5), /install|base/i);
    assert.equal(bulleDeRaison(RAISONS_SURCOUT_FOURNISSEUR.F2), 'Pas de comparaison (aucun article comparé à un autre fournisseur).');
    assert.equal(bulleDeRaison(RAISONS_SURCOUT_FOURNISSEUR.F4), 'Pas disponible pour l’instant : le calcul du surcoût n’a pas pu être lu.');
    assert.equal(bulleDeRaison(raisonAucunAchat(24)), 'Aucun achat sur 24 mois.');
    assert.equal(bulleDeRaison(null), '');
    assert.match(BULLE_NON_LUE, /^Pas disponible pour l’instant : .+\.$/);
    // La même mise en phrase que le tableau Négociations (une seule règle d'écriture des bulles).
    const neg = await import('../js/modules/tableauachats/negociations-logique.js');
    for (const t of ['pas assez de données pour le calculer', 'Déjà une phrase.', '', 'aucun achat sur 12 mois', 'vraiment ?']) assert.equal(phraseBulle(t), neg.phraseBulle(t));
  });
  test('B3-3 les deux puces du surcoût : un montant qui manque est « – ⓘ » (manqueDeRaison), une valeur connue reste écrite ; jamais un tiret seul', () => {
    const vue = sansCommentaires(lireSource('calcul-surcout-vue.js'));
    assert.match(vue, /!r \? valeurManquante\(BULLE_NON_LUE, libelleCase\) : estUnManque\(r\) \? manqueDeRaison\(r, libelleCase\) : r\.texte\)/);
    assert.doesNotMatch(vue, /'[—–]'/);
  });
  test('B3-4 cas 8 : dans la bulle du calcul (tableau du détail), pas de ⓘ ; un total absent écrit sa raison en toutes lettres', async () => {
    const vue = sansCommentaires(lireSource('calcul-surcout-vue.js'));
    assert.match(vue, /x\.raison \? x\.raison\.texte : TEXTE_TOTAL_NON_LU\)/);
    const { TEXTE_TOTAL_NON_LU } = await import('../js/modules/achatscommun/calcul-surcout-vue.js');
    assert.equal(TEXTE_TOTAL_NON_LU, 'pas disponible pour l’instant');
    const tableau = vue.slice(vue.indexOf('function tableauDetail('));
    assert.doesNotMatch(tableau, /valeurManquante|manqueDeRaison/);
  });
  test('B3-5 surcoût par fournisseur (cellule de la liste et totaux de la fiche) : même règle, par une seule fonction ; plus de « — »', () => {
    const vue = sansCommentaires(lireSource('surcout-fournisseurs-vue.js'));
    assert.match(vue, /const raisonOuManque = \(raison, libelle\) => \(!raison \? valeurManquante\(BULLE_NON_LUE, libelle\) : estUnManque\(raison\) \? manqueDeRaison\(raison, libelle\) : raison\.texte\);/);
    assert.equal(vue.match(/raisonOuManque\(/g).length, 4); // la cellule à une raison, la cellule à deux montants, le tableau des totaux, le résumé du bloc replié (05/12/2026)
    assert.doesNotMatch(vue, /'[—–]'/);
  });
  test('B2-1 cartes d’article (Prix et hausses ET fenêtre « Groupe ») : Dépense, Premier, Dernier et Variation absents sont « – ⓘ », avec les mêmes bulles dans les deux écrans', async () => {
    const { BULLES_CHIFFRES } = await import('../js/modules/achatscommun/courbe-groupe.js');
    assert.deepEqual({ ...BULLES_CHIFFRES }, {
      aucunAchat: 'Aucun achat de cet article sur la période.',
      variationUneDate: 'Variation non calculable : une seule date d’achat.',
      variationSansAchat: 'Variation non calculable : aucun achat de cet article sur la période.',
      nonLu: 'Pas disponible pour l’instant : les prix n’ont pas pu être lus.',
    });
    const carte = sansCommentaires(lireSource('courbe-groupe.js'));
    const chiffres = carte.slice(carte.indexOf('export function chiffresArticle('), carte.indexOf('export function zoneCourbe('));
    assert.doesNotMatch(chiffres, /'[—–]'/);
    assert.equal(chiffres.match(/BULLES_CHIFFRES\.aucunAchat/g).length, 3); // un prix absent (Premier, Dernier de secours), Dépense, Dernier
    assert.match(chiffres, /BULLES_CHIFFRES\.variationSansAchat : BULLES_CHIFFRES\.variationUneDate, 'Variation'\)/);
    assert.match(chiffres, /cellule\('Dépense', '…', 'depense'\)/); // pendant la lecture : « … », pas un manque
    // Relecture de la PR 910 : prix NON LUS ≠ aucun achat. La fenêtre « Groupe » passe le signal, chaque chiffre absent dit alors « … n'ont pas pu être lus ».
    assert.equal(BULLES_CHIFFRES.nonLu, 'Pas disponible pour l’instant : les prix n’ont pas pu être lus.');
    assert.match(chiffres, /const manque = \(bulle, libelle\) => valeurManquante\(nonLu \? BULLES_CHIFFRES\.nonLu : bulle, libelle\);/);
    // Q3 (06/12/2026) : la fenêtre « Groupe » n'a plus de cartes de chiffres : elle montre le tableau de la fiche d'un article (tableau-groupe.js), mais garde le même signal « prix non lus » et les mêmes bulles.
    const fenetre = readFileSync(new URL('../js/modules/achatsarticles/ecran-association.js', import.meta.url), 'utf8');
    assert.match(fenetre, /nonLu \? BULLES_CHIFFRES\.nonLu/);
    assert.match(fenetre, /from '\.\/tableau-groupe\.js'/);
    // Prix et hausses garde ses cartes (chiffresArticle) ; la fenêtre et la fiche partagent leur tableau : ni l'une ni l'autre ne refait ses cellules.
    assert.match(readFileSync(new URL('../js/modules/tableauachats/onglet-prix.js', import.meta.url), 'utf8'), /chiffresArticle\(/);
    assert.doesNotMatch(fenetre, /chiffresArticle\(/);
  });
});
