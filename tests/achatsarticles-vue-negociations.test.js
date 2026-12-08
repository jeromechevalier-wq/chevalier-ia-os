// Écran « Articles » en page à vues : la logique de la vue « Négociations » (statuts rangés par article, filtres, tri, bulles, vue enregistrée). Données inventées.
import test from 'node:test';
import assert from 'node:assert/strict';
import { VUES_ARTICLES, VUE_TOUS, VUE_NEGOCIATIONS_ARTICLES, statutsParArticle, filtrerNegociation, statutsARanger, nombreEnCours, trierAvecNegociation, bulleSansNouvelles, cellulesExport, etatValide, filtresDeVue,
  BULLE_RIEN_A_RELANCER, BULLE_SANS_NEGOCIATION_ARTICLE } from '../js/modules/achatsarticles/vue-negociations.js';
import { articlesCsv, ENTETES } from '../js/modules/achatsarticles/export.js';
import { statutsParFournisseur } from '../js/modules/achatscommun/statuts-fournisseurs.js';
import { BULLE_SANS_NOUVELLES_ILLISIBLE } from '../js/modules/achatscommun/negociations.js';

const ligne = (id) => ({ article: { id, designation: id }, fournisseur: 'F', stats: { nbLignes: 0, dernierPrix: null } });
const liste = ['a', 'b', 'c', 'd', 'e'].map(ligne);
const statuts = statutsParArticle(new Map([['f1', { statuts: {
  a_decider: [{ id: 'a', inactivite: null }], a_negocier: [{ id: 'b', inactivite: { jours: 30, aRelancer: false } }], en_negociation: [{ id: 'c', inactivite: { jours: 31, aRelancer: true } }], termine: [{ id: 'd', inactivite: null }] } }]]));
const ids = (l) => l.map((x) => x.article.id);

test('les deux vues fournies et leurs colonnes', () => {
  assert.deepEqual(VUES_ARTICLES.map((v) => [v.nom, v.colonnes]), [
    ['Articles', ['article', 'fournisseur', 'prix', 'achete', 'poids', 'surcout', 'rapprochement']],
    ['Négociations', ['article', 'fournisseur', 'prix', 'negociation', 'nouvelles', 'hausse']],
  ]);
});

test('« Négociations » retient les trois statuts en cours ; « Terminé » se coche à part ; illisible : vue vide, « Articles » entière', () => {
  assert.deepEqual(ids(filtrerNegociation(liste, statuts, {}, VUE_NEGOCIATIONS_ARTICLES)), ['a', 'b', 'c']);
  assert.deepEqual(ids(filtrerNegociation(liste, statuts, { statuts: ['termine'] }, VUE_NEGOCIATIONS_ARTICLES)), ['d']);
  assert.deepEqual(ids(filtrerNegociation(liste, statuts, { aRelancer: true }, VUE_NEGOCIATIONS_ARTICLES)), ['c']);
  assert.deepEqual(ids(filtrerNegociation(liste, statuts, {}, VUE_TOUS)), ids(liste));
  assert.deepEqual(filtrerNegociation(liste, null, {}, VUE_NEGOCIATIONS_ARTICLES), []);
  assert.equal(filtrerNegociation(liste, null, { statuts: ['termine'] }, VUE_TOUS).length, 5);
  assert.deepEqual(statutsARanger(['en_negociation', 'a_decider', 'a_negocier'], VUE_NEGOCIATIONS_ARTICLES), []);
  assert.equal(nombreEnCours(liste, statuts), 3);
  assert.equal(nombreEnCours(liste, null), undefined);
});

test('la règle des statuts est celle des fournisseurs (30 jours : pas encore ; 31 : à relancer)', () => {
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
  assert.deepEqual(cellulesExport(statuts, ligne('c')), { etat: 'En négociation', jours: 31 });
  assert.deepEqual(cellulesExport(null, ligne('c')), { etat: 'non lu', jours: null });
});

test('une vue enregistrée est relue ; un état abîmé est refusé', () => {
  const etat = { typeListe: 'article', vue: 'negociations', filtresAjoutes: filtresDeVue({ fournisseurs: ['F'], aRelancer: true }), tri: { critere: 'nouvelles', sens: 'desc' } };
  assert.equal(etatValide(etat), true);
  assert.equal(etatValide({ ...etat, vue: 'disparue' }), false);
  assert.equal(etatValide({ ...etat, tri: { critere: 'x', sens: 'asc' } }), false);
  assert.equal(etatValide({ ...etat, filtresAjoutes: { fournisseurs: 'F' } }), false);
});

test('l’export porte les deux colonnes « État » et « Sans nouvelles depuis (jours) »', () => {
  const x = (id) => ({ ...ligne(id), etat: 'libre', reference: null, rapprochement: null });
  const lignesCsv = articlesCsv([x('c'), x('e')], null, (a) => cellulesExport(statuts, a)).replace('\uFEFF', '').trim().split('\r\n').map((l) => l.split(';'));
  assert.deepEqual(lignesCsv.map((l) => l.slice(ENTETES.length)), [['État', 'Sans nouvelles depuis (jours)'], ['En négociation', '31'], ['', '']]);
});
