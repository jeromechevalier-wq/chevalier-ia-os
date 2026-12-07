// Règle d'état des négociations (migration 065) : PARITÉ du navigateur. Les lignes de la table de vérité du test SQL 66 (mêmes références, mêmes a_traiter « avant » = vue de 051,
// « après » = vue de 065) passent dans etatArticle : le code est en ligne avant l'installation de 065. Données inventées, montants à partir de 100 €.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { etatArticle, negociationOuverte, INFO_COLONNE_ETAT } from '../js/modules/achatscommun/etat-articles.js';
import { aTraiter, etatZone } from '../js/modules/tableauachats/hausses-logique.js';

// [référence, décision, état de la négociation, a_traiter avant, a_traiter après, affiché avant l'installation, affiché après]
const TABLE = [
  ['OUV-STABLE', 'a_negocier', 'a_negocier', false, false, 'a_negocier', 'a_negocier'],
  ['OUV-MONTE', 'a_negocier', 'a_negocier', true, false, 'a_negocier', 'a_negocier'],
  ['CONT-MONTE', 'a_negocier', 'en_discussion', true, false, 'en_discussion', 'en_discussion'],
  ['OUV-GLISSE', 'a_negocier', 'a_negocier', true, false, 'a_negocier', 'a_negocier'],
  // Les deux seules lignes qui ne changent qu'à l'installation : l'écran ne recalcule jamais la règle des prix.
  ['OBT-ENTRE', 'a_negocier', 'accord', true, false, 'a_traiter', 'accord'],
  ['OBT-CENTIME', 'a_negocier', 'accord', true, false, 'a_traiter', 'accord'],
  ['OBT-DEPASSE', 'a_negocier', 'accord', true, true, 'a_traiter', 'a_traiter'],
  ['OBT-SOUS-D', 'a_negocier', 'accord', true, true, 'a_traiter', 'a_traiter'],
  ['OBT-SANS', 'a_negocier', 'accord', false, false, 'accord', 'accord'],
  ['OBT-BAISSE', 'a_negocier', 'accord', false, false, 'accord', 'accord'],
  ['OBT-GLISSE', 'a_negocier', 'accord', true, true, 'a_traiter', 'a_traiter'],
  ['REF-MONTE', 'a_negocier', 'refusee', true, true, 'a_traiter', 'a_traiter'],
  ['REF-STABLE', 'a_negocier', 'refusee', false, false, 'refusee', 'refusee'],
  ['REF-GLISSE', 'a_negocier', 'refusee', true, true, 'a_traiter', 'a_traiter'],
  ['ACC-MONTE', 'acceptee', null, true, true, 'a_traiter', 'a_traiter'],
  ['ACC-STABLE', 'acceptee', null, false, false, 'accepte', 'accepte'],
  ['ACC-GLISSE', 'acceptee', null, true, true, 'a_traiter', 'a_traiter'],
];
const hausse = (id, decision, a_traiter, plus = {}) => ({ article_fournisseur_id: id, en_hausse: true, a_traiter, decision, decision_id: `d-${id}`, prix_premier: 100, date_premier: '2026-09-01', prix_dernier: 120, date_dernier: '2026-12-05', prix_decision: 110, ...plus });
const neg = (id, etat) => (etat ? { article_fournisseur_id: id, decision_id: `d-${id}`, etat_discussion: etat } : null);

test('6 table de vérité : etatArticle avec la vue de 051 puis avec celle de 065', () => {
  for (const [ref, decision, etat, avant, apres, vuAvant, vuApres] of TABLE) {
    assert.equal(etatArticle(hausse(ref, decision, avant), neg(ref, etat)), vuAvant, `${ref} avant`);
    assert.equal(etatArticle(hausse(ref, decision, apres), neg(ref, etat)), vuApres, `${ref} après`);
  }
});

test('6 une négociation ouverte : même résultat avec les deux vues, jamais « À décider » (colonne, vue « À décider », carte)', () => {
  for (const etat of ['a_negocier', 'en_discussion']) {
    for (const aDecider of [true, false]) {
      const h = hausse('x', 'a_negocier', aDecider);
      assert.equal(etatArticle(h, neg('x', etat)), etat);
      assert.equal(aTraiter(new Set(['x']), [h], [neg('x', etat)]).size, 0);
      const carte = { date_premier: h.date_premier, prix_premier: 100, date_dernier: h.date_dernier, prix_dernier: 120 };
      const z = etatZone({ hausse: h, carte, filtres: null, negociation: neg('x', etat) });
      assert.equal(z.genre, 'pastille');
    }
  }
});

test('6 « À décider » : une négociation terminée, refusée, remplacée ou illisible ne cache rien', () => {
  const h = hausse('x', 'a_negocier', true);
  for (const n of [neg('x', 'accord'), neg('x', 'refusee'), null, { ...neg('x', 'a_negocier'), decision_id: 'ancienne' }]) assert.deepEqual([...aTraiter(new Set(['x']), [h], n ? [n] : null)], ['x']);
  assert.equal(negociationOuverte({ etat_discussion: 'a_negocier', terminee_sans_resultat: true }), false);
});

test('6 un article PAS en hausse reste inchangé (défaut prudent, QO9), et le ⓘ le dit', () => {
  assert.equal(etatArticle(hausse('p', 'a_negocier', false, { en_hausse: false }), neg('p', 'accord')), 'accord');
  assert.equal(INFO_COLONNE_ETAT, 'Un article ne revient « À décider » que s\'il est en hausse sur la période.');
});
