// « À négocier » sur TOUT article (décision ferme de Jérôme du 06/12/2026, migration 060) : la logique pure de la zone de décision d'une carte (hausses-logique.js),
// la colonne « État » (etat-articles.js) et la pastille « À négocier » (aNegocier).
// Le nom de chaque test commence par le numéro du point du brief : 2 la carte de Prix et hausses, 4 cohérence entre écrans, 6 donnée manquante
// (le point 1, la base, est prouvé par outils/base/tests/62_negocier_tout_article.sql ; le point 5, functions-plateforme, n'a rien à faire). L'écran est vu dans tests/e2e/tableauachats.spec.js (mêmes numéros).
import assert from 'node:assert/strict';
import { test, describe } from 'node:test';
import { BOUTONS_DECISION, TEXTE_NEGOCIER_SANS_HAUSSE, TEXTE_SANS_ACHAT_BULLE, aNegocier, etatZone } from '../js/modules/tableauachats/hausses-logique.js';
import { etatArticle } from '../js/modules/tableauachats/etat-articles.js';
import { filtresParDefaut } from '../js/modules/tableauachats/filtrage.js';

const MOI = 'gestion@exemple.fr';
const DEFAUT = filtresParDefaut();
// Un article dont le prix BAISSE (100 € puis 90 €) : la base ne le classe pas en hausse.
const baisse = (x = {}) => ({
  article_fournisseur_id: 'a1', en_hausse: false, a_traiter: false, date_premier: '2026-01-10', prix_premier: 100, date_dernier: '2026-11-20', prix_dernier: 90, prix_decision: null, date_prix_decision: null,
  article_reference_id: null, coefficient: null, reference_decision: null, coefficient_decision: null, decision: null, decide_par: null, decide_le: null, ...x,
});
const carte = (x = {}) => ({ date_premier: '2026-01-10', prix_premier: 100, date_dernier: '2026-11-20', prix_dernier: 90, unite: 'palette', ...x });

describe('2 « À négocier » est proposé sur un article qui n\'est pas en hausse', () => {
  test('2 prix en baisse, sans décision : le bouton « À négocier » seul, avec l\'avertissement (jamais bloquant)', () => {
    const e = etatZone({ hausse: baisse(), carte: carte(), filtres: DEFAUT, moi: MOI });
    assert.equal(e.genre, 'negocier_seul');
    assert.equal(e.phrase, 'Le logiciel ne l’a pas classé en hausse (prix stable ou en baisse sur la période). Tu peux quand même le négocier.');
    assert.equal(e.phrase, TEXTE_NEGOCIER_SANS_HAUSSE);
    assert.equal(e.actuelle, null);
    assert.equal(e.pastille, null);
  });
  test('2 prix stable, une seule date d\'achat : même chose', () => {
    const h = baisse({ date_premier: '2026-11-20', prix_premier: 100, prix_dernier: 100 });
    assert.equal(etatZone({ hausse: h, carte: carte({ date_premier: '2026-11-20', prix_premier: 100, prix_dernier: 100 }), filtres: DEFAUT }).genre, 'negocier_seul');
  });
  test('2 déjà « À négocier » (décision en cours, rien à revoir) : la pastille ; « changer » rouvre le bouton, marqué comme choisi', () => {
    const h = baisse({ decision: 'a_negocier', decide_par: MOI, decide_le: '2026-12-01T09:00:00Z', prix_decision: 90, date_prix_decision: '2026-11-20' });
    assert.equal(etatZone({ hausse: h, carte: carte(), filtres: DEFAUT, moi: MOI }).genre, 'pastille');
    const ouvert = etatZone({ hausse: h, carte: carte(), filtres: DEFAUT, moi: MOI, ouvert: true });
    assert.equal(ouvert.genre, 'negocier_seul');
    assert.equal(ouvert.actuelle, 'a_negocier');
  });
  test('2 une négociation déjà lisible (accord, refus…) sur un article plus en hausse : la zone d\'avant (« rien » : sa pastille de résultat), rien de changé', () => {
    assert.equal(etatZone({ hausse: baisse(), carte: carte(), filtres: DEFAUT, negociation: { etat_discussion: 'accord' } }).genre, 'rien');
  });
  test('2 un article en hausse garde ses deux boutons et sa phrase d\'avant (rien de perdu)', () => {
    const hausse = baisse({ en_hausse: true, a_traiter: true, prix_dernier: 110 });
    const e = etatZone({ hausse, carte: carte({ prix_dernier: 110 }), filtres: DEFAUT });
    assert.equal(e.genre, 'boutons');
    assert.deepEqual(BOUTONS_DECISION.map((b) => b.decision), ['acceptee', 'a_negocier']);
  });
});

describe('2 un filtre du haut empêche toujours de décider (cohérence avec les hausses)', () => {
  test('2 filtre Chantier, ou prix de la carte différent de la base : « Retire les filtres pour décider » (genre filtres), jamais le bouton', () => {
    assert.equal(etatZone({ hausse: baisse(), carte: carte(), filtres: { ...DEFAUT, chantier: 'ch1' } }).genre, 'filtres');
    assert.equal(etatZone({ hausse: baisse(), carte: carte({ prix_dernier: 95 }), filtres: DEFAUT }).genre, 'filtres');
    assert.equal(etatZone({ hausse: baisse(), carte: null, filtres: DEFAUT }).genre, 'filtres');
  });
});

describe('6 aucun achat sur la période : la zone reste, « – ⓘ » dit pourquoi', () => {
  test('6 pas de ligne dans la base : genre « sans_achat » (jamais « rien » : la zone ne disparaît pas), avec sa bulle', () => {
    assert.equal(etatZone({ hausse: null, carte: carte(), filtres: DEFAUT }).genre, 'sans_achat');
    assert.equal(etatZone({ hausse: undefined, carte: null, filtres: DEFAUT }).genre, 'sans_achat');
    assert.match(TEXTE_SANS_ACHAT_BULLE, /^Aucun achat de cet article sur la période/);
    assert.ok(TEXTE_SANS_ACHAT_BULLE.length > 20);
  });
});

describe('4 la colonne « État » et la pastille « À négocier » suivent la même règle', () => {
  test('4 une décision « À négocier » sur un article plus en hausse : état « À négocier » (colonne État) et présent dans la pastille', () => {
    const h = baisse({ decision: 'a_negocier', decide_par: MOI, decide_le: '2026-12-01T09:00:00Z' });
    assert.equal(etatArticle(h, null), 'a_negocier');
    assert.deepEqual([...aNegocier([h, baisse({ article_fournisseur_id: 'a2' })])], ['a1']);
  });
  test('4 « Prix accepté » reste réservé à un article en hausse ; une décision à revoir (à traiter) n\'est jamais « À négocier »', () => {
    assert.equal(etatArticle(baisse({ decision: 'acceptee' }), null), null);
    assert.equal(etatArticle(baisse({ en_hausse: true, decision: 'acceptee' }), null), 'accepte');
    assert.deepEqual([...aNegocier([baisse({ decision: 'a_negocier', a_traiter: true, en_hausse: true })])], []);
  });
});

describe('6 un article qui n\'est dans aucune lecture ne casse rien', () => {
  test('6 etatZone sans aucun argument : sans_achat, sans exception', () => {
    assert.equal(etatZone().genre, 'sans_achat');
  });
});
