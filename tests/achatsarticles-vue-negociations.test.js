// Écran « Articles » : la vue « Négociations » est retirée (N5, 11/12/2026) ; ce qui reste, et qui est testé ici : les colonnes et filtres de négociation de la vue « Articles » (statuts rangés par article,
// filtre « État de la négociation » et « À relancer », tri, bulles, export, ancienne vue enregistrée qui s'ouvre sur « Articles » filtrée). Données inventées.
import { ANNEE_COUT, idCout } from '../js/modules/achatscommun/cout-hausses-liste.js';
import test from 'node:test';
import assert from 'node:assert/strict';
import { VUES_ARTICLES, VUE_TOUS, VUE_ANCIENNE_NEGOCIATIONS, vueEtStatutsDAvant, statutsParArticle, filtrerNegociation, trierAvecNegociation, bulleSansNouvelles, cellulesExport, etatValide, filtresDeVue,
  BULLE_RIEN_A_RELANCER, BULLE_SANS_NEGOCIATION_ARTICLE } from '../js/modules/achatsarticles/vue-negociations.js';
import { articlesCsv, ENTETES } from '../js/modules/achatsarticles/export.js';
import { statutsParFournisseur } from '../js/modules/achatscommun/statuts-fournisseurs.js';
import { BULLE_SANS_NOUVELLES_ILLISIBLE } from '../js/modules/achatscommun/negociations.js';

const ligne = (id) => ({ article: { id, designation: id }, fournisseur: 'F', stats: { nbLignes: 0, dernierPrix: null } });
const liste = ['a', 'b', 'c', 'd', 'e'].map(ligne);
const statuts = statutsParArticle(new Map([['f1', { statuts: {
  a_decider: [{ id: 'a', inactivite: null }], a_negocier: [{ id: 'b', inactivite: { jours: 6, aRelancer: false } }], en_negociation: [{ id: 'c', inactivite: { jours: 7, aRelancer: true } }], termine: [{ id: 'd', inactivite: null }] } }]]));
const ids = (l) => l.map((x) => x.article.id);

test('N5-05 une seule vue fournie, « Articles » ; la vue « Négociations » n’existe plus', () => {
  assert.deepEqual(VUES_ARTICLES.map((v) => [v.nom, v.colonnes]), [['Articles', ['article', 'fournisseur', 'prix', 'achete', 'poids', idCout(ANNEE_COUT), idCout(ANNEE_COUT - 1), 'rapprochement']]]);
  assert.equal(VUES_ARTICLES.some((v) => v.id === VUE_ANCIENNE_NEGOCIATIONS), false);
});

test('N5-05 le filtre « État de la négociation » (À décider, À négocier, En négociation, Terminé) et « À relancer » marchent dans la vue « Articles » ; illisible : liste entière', () => {
  assert.deepEqual(ids(filtrerNegociation(liste, statuts, {})), ids(liste));
  assert.deepEqual(ids(filtrerNegociation(liste, statuts, { statuts: ['a_negocier', 'en_negociation'] })), ['b', 'c']);
  assert.deepEqual(ids(filtrerNegociation(liste, statuts, { statuts: ['termine'] })), ['d']);
  assert.deepEqual(ids(filtrerNegociation(liste, statuts, { aRelancer: true })), ['c']);
  assert.deepEqual(ids(filtrerNegociation(liste, null, { statuts: ['termine'] })), ids(liste));
});

test('N5-05 une ancienne vue « Négociations » (état gardé, vue enregistrée) s’ouvre sur « Articles » avec les statuts en cours', () => {
  assert.deepEqual(vueEtStatutsDAvant(VUE_ANCIENNE_NEGOCIATIONS, []), { vue: VUE_TOUS, statuts: ['a_decider', 'a_negocier', 'en_negociation'] });
  assert.deepEqual(vueEtStatutsDAvant(VUE_ANCIENNE_NEGOCIATIONS, ['termine']), { vue: VUE_TOUS, statuts: ['termine'] });
  assert.deepEqual(vueEtStatutsDAvant(VUE_TOUS, ['a_negocier']), { vue: VUE_TOUS, statuts: ['a_negocier'] });
});

test('N2-11 la règle des statuts est celle des fournisseurs (6 jours : pas encore ; 7 : à relancer)', () => {
  const m = statutsParFournisseur({ negociations: [{ article_fournisseur_id: 'a', fournisseur_id: 'f', decision_id: '1', etat_discussion: 'a_negocier', depuis: '2026-03-01T10:00:00Z' }], journal: [] }, new Date('2026-04-01T10:00:00Z'));
  assert.deepEqual([statutsParArticle(m).get('a').statut, statutsParArticle(m).get('a').inactivite.aRelancer], ['a_negocier', true]);
  assert.equal(statutsParArticle(null), null);
  assert.equal(statutsParArticle(undefined), undefined);
});

test('tri « Sans nouvelles depuis » : le plus long silence d’abord, sans valeur en dernier dans les deux sens', () => {
  assert.deepEqual(ids(trierAvecNegociation(liste, { critere: 'nouvelles', sens: 'desc' }, statuts)).slice(0, 2), ['c', 'b']);
  assert.deepEqual(ids(trierAvecNegociation(liste, { critere: 'nouvelles', sens: 'asc' }, statuts)), ['b', 'c', 'a', 'd', 'e']);
  assert.deepEqual(ids(trierAvecNegociation(liste, { critere: 'statut', sens: 'asc' }, statuts)), ['a', 'b', 'c', 'd', 'e']);
});

test('chaque case sans valeur dit pourquoi ; l’export aussi', () => {
  assert.equal(bulleSansNouvelles(statuts, statuts.get('a')), BULLE_RIEN_A_RELANCER);
  assert.equal(bulleSansNouvelles(statuts, statuts.get('d')), BULLE_SANS_NEGOCIATION_ARTICLE);
  assert.equal(bulleSansNouvelles(statuts, null), BULLE_SANS_NEGOCIATION_ARTICLE);
  assert.equal(bulleSansNouvelles(null, null), BULLE_SANS_NOUVELLES_ILLISIBLE);
  assert.equal(bulleSansNouvelles(statuts, { statut: 'a_negocier', inactivite: null }), BULLE_SANS_NOUVELLES_ILLISIBLE);
  assert.deepEqual(cellulesExport(statuts, ligne('c')), { etat: 'En négociation', jours: 7 });
  assert.deepEqual(cellulesExport(null, ligne('c')), { etat: 'non lu', jours: null });
});

test('une vue enregistrée est relue (même l’ancienne « Négociations ») ; un état abîmé est refusé', () => {
  const etat = { typeListe: 'article', vue: VUE_ANCIENNE_NEGOCIATIONS, filtresAjoutes: filtresDeVue({ fournisseurs: ['F'], aRelancer: true }), tri: { critere: 'nouvelles', sens: 'desc' } };
  assert.equal(etatValide(etat), true);
  assert.equal(etatValide({ ...etat, vue: 'disparue' }), false);
  assert.equal(etatValide({ ...etat, tri: { critere: 'x', sens: 'asc' } }), false);
  assert.equal(etatValide({ ...etat, filtresAjoutes: { fournisseurs: 'F' } }), false);
});

test('l’export porte les deux colonnes « État » et « Sans nouvelles depuis (jours) »', () => {
  const x = (id) => ({ ...ligne(id), etat: 'libre', reference: null, rapprochement: null });
  const lignesCsv = articlesCsv([x('c'), x('e')], null, (a) => cellulesExport(statuts, a)).replace('\uFEFF', '').trim().split('\r\n').map((l) => l.split(';'));
  assert.deepEqual(lignesCsv.map((l) => l.slice(ENTETES.length)), [['État', 'Sans nouvelles depuis (jours)'], ['En négociation', '7'], ['', '']]);
});
