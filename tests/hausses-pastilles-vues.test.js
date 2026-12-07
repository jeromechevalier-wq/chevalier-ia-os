// PR « pastilles en vues » (06/12/2026) : la logique pure. 1 « En discussion » devient une vue ; 2 un état d'avant avec l'ancienne pastille s'ouvre sur cette vue ;
// 3 la phrase dit la vue et explique un vide dû à la période ou au chantier du haut ; 5 le chiffre d'une vue = ses articles. Les parcours à l'écran : tests/e2e/hausses-pastilles-vues.spec.js. Données inventées.
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { VUES_HAUSSES, idsDeLaVue, vueLisible, phraseHausses, filtresAjoutesEnListe, vueDeSegments, adresseDeVue } from '../js/modules/tableauachats/vues-hausses.js';
import { etatInitial, etatSansPastilleDiscussion, etatValide, AVIS_DISCUSSION_EN_VUE } from '../js/modules/tableauachats/etat-hausses.js';

const h = (id, x) => ({ article_fournisseur_id: id, en_hausse: true, a_traiter: false, decision: null, decision_id: null, ...x });
const hausses = [h('a', { a_traiter: true }), h('b', { decision: 'a_negocier', decision_id: 'db' }), h('c', { decision: 'a_negocier', decision_id: 'dc' })];
const negociations = [{ article_fournisseur_id: 'c', decision_id: 'dc', etat_discussion: 'en_discussion', decide_le: '2026-01-01' }];

describe('1 « En discussion » est une vue fournie, les trois vues ne se recoupent pas', () => {
  test('1 cinq vues dans l’ordre du menu ; chaque article est dans une seule des trois vues d’état', () => {
    assert.deepEqual(VUES_HAUSSES.map((v) => v.nom), ['À décider', 'Négociations', 'À négocier', 'En discussion', 'Tous les prix']);
    const ids = ['a', 'b', 'c'];
    const lect = { aTraiter: new Set(['a']), hausses, negociations };
    const parVue = ['a-traiter', 'a-negocier', 'en-discussion'].map((v) => [...idsDeLaVue(v, ids, lect)]);
    assert.deepEqual(parVue, [['a'], ['b'], ['c']]);
    assert.equal(new Set(parVue.flat()).size, 3, 'aucun article dans deux vues : elles ne se cumulent plus');
  });
  test('1 lisible comme « À négocier » (la vue de la base des hausses) ; adresse propre', () => {
    assert.equal(vueLisible('en-discussion', { hausses }), true);
    assert.equal(vueLisible('en-discussion', { hausses: null }), false);
    assert.equal(adresseDeVue('en-discussion', true), 'tableauachats/tableau/hausses/en-discussion');
    assert.deepEqual(vueDeSegments(['en-discussion'], true), { vue: 'en-discussion', canonique: true, inconnue: false });
  });
});

describe('2 rien ne se perd : un état d’avant avec la pastille « En discussion » s’ouvre sur la vue', () => {
  test('2 conversion, autres filtres gardés, état d’origine intact, état sans pastille inchangé', () => {
    const ancien = { ...etatInitial('a-traiter'), recherche: 'rond', page: 3, filtresAjoutes: { fournisseurs: ['Aciers'], poids: ['A'], etat: null, hausses: true, discussion: true } };
    const avant = JSON.stringify(ancien);
    const r = etatSansPastilleDiscussion(ancien);
    assert.equal(r.converti, true);
    assert.equal(JSON.stringify(ancien), avant);
    assert.equal(r.etat.vue, 'en-discussion');
    assert.deepEqual(r.etat.filtresAjoutes, { fournisseurs: ['Aciers'], poids: ['A'], etat: null, hausses: true, discussion: false });
    assert.equal(r.etat.recherche, 'rond');
    assert.equal(r.etat.page, 0);
    assert.equal(etatValide(r.etat), true);
    const neuf = etatInitial('a-negocier');
    assert.deepEqual(etatSansPastilleDiscussion(neuf), { etat: neuf, converti: false });
    assert.deepEqual(etatSansPastilleDiscussion(null), { etat: null, converti: false });
    assert.match(AVIS_DISCUSSION_EN_VUE, /devenu une vue/);
  });
  test('2 le champ « discussion » reste dans la forme de l’état (les états gardés restent valides) et la phrase sait encore l’écrire', () => {
    assert.equal(etatInitial().filtresAjoutes.discussion, false);
    assert.deepEqual(filtresAjoutesEnListe({ discussion: true }).map((f) => f.texte), ['En discussion']);
  });
});

describe('3 la phrase dit la vue ; un vide dû au haut est expliqué', () => {
  const base = { vue: 'en-discussion', articles: 1, groupes: 1, tri: { critere: 'depense', sens: 'desc' }, filtresAjoutes: etatInitial().filtresAjoutes, recherche: '', lignesVue: 1 };
  test('3 « vue : hausses en discussion », jamais « dont N en hausse »', () => {
    const t = phraseHausses(base).texte;
    assert.equal(t, '1 article fournisseur dans 1 article interne · trié par Dépense ↓ · vue : hausses en discussion (fournisseur contacté, réponse attendue)');
    assert.doesNotMatch(t, /dont|en hausse/);
  });
  test('3 vue vide à cause de la période ou du chantier du haut : phrase explicite, pas de coche, pas « rien à décider »', () => {
    const p = phraseHausses({ ...base, vue: 'a-traiter', articles: 0, groupes: 0, lignesVue: 0, filtreHaut: true });
    assert.equal(p.texte, '0 article fournisseur dans la vue « À décider » avec la période ou le chantier choisis en haut. Élargis-les : il y en a peut-être d’autres.');
    assert.equal(p.coche, false);
    const sans = phraseHausses({ ...base, vue: 'a-traiter', articles: 0, groupes: 0, lignesVue: 0, filtreHaut: false });
    assert.equal(sans.texte, '0 ✓ · Rien à décider : aucune hausse n’attend de décision.');
    assert.equal(phraseHausses({ ...base, vue: 'en-discussion', articles: 0, groupes: 0, lignesVue: 0 }).texte, '0 ✓ · Aucune hausse en discussion.');
  });
});
