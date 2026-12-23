// « Coût de la hausse récente » (nom validé le 23/12/2026) : l'addition des deux totaux de l'écran de négociation d'un fournisseur, jamais un autre calcul, jamais un faux 0.
import test from 'node:test';
import assert from 'node:assert/strict';
import { TEXTES_COUT_RECENT, coutRecent, coutRecentArticle, exportCoutRecent, suiviADecider } from '../js/modules/achatscommun/negociation-cout-recent.js';
import { totauxADecider, totauxEnCours } from '../js/modules/achatscommun/negociation-carnets-ecran.js';
import { ANNEE_COUT, debutAnnee } from '../js/modules/achatscommun/cout-hausses-liste.js';

const carnet = (id, article, total) => ({ decision_id: id, article_fournisseur_id: article, carnet_id: total === null ? null : `k-${id}`, etat: total === null ? 'sans_carnet' : 'calcule', date_reference: debutAnnee(ANNEE_COUT), total_euros: total, nb_hors_unite: 0 });
const lire = (...carnets) => ({ lecture: 'ok', parDecision: new Map(carnets.map((c) => [c.decision_id, c])), parArticle: new Map(carnets.map((c) => [c.article_fournisseur_id, [c.decision_id]])), lignes: new Map() });
const annuels = (o) => ({ lecture: 'ok', parArticle: new Map(Object.entries(o).map(([a, total]) => [a, { article_fournisseur_id: a, etat: total === null ? 'aucun_achat' : 'calcule', date_depart: debutAnnee(ANNEE_COUT), total_euros: total }])) });
const ligne = (o) => ({ statuts: Object.fromEntries(Object.entries(o).map(([s, ids]) => [s, ids.map((id) => ({ id }))])) });
const ns = (t) => t?.replace(/\s/g, ' ');

test('CRE-1 le montant = les deux cases de l’écran du fournisseur additionnées : 200 € + 100 € = 300,00 €', () => {
  const avoirs = lire(carnet('d1', 'a1', 150), carnet('d2', 'a2', 50)), an = annuels({ a3: 100 });
  const c = coutRecent(ligne({ a_negocier: ['a1'], en_negociation: ['a2'], a_decider: ['a3'], termine: ['a9'] }), avoirs, an);
  assert.equal(c.total, totauxEnCours(avoirs, ['d1', 'd2']).montant.valeur + totauxADecider(an, ['a3']).montant.valeur);
  assert.deepEqual([c.total, ns(c.texte), c.nbSans, c.pourquoi], [300, '300,00 €', 0, null]);
});
test('CRE-2 rien d’ouvert (tout est terminé, ou aucune négociation) : pas de montant, la raison, jamais 0', () => {
  for (const l of [ligne({ termine: ['a1'] }), null, undefined, { statuts: {} }]) assert.deepEqual([coutRecent(l, lire(), annuels({})).total, coutRecent(l, lire(), annuels({})).pourquoi], [null, TEXTES_COUT_RECENT.rien]);
});
test('CRE-3 un article sans calcul est dit, pas compté 0 ; aucun montant connu : la raison', () => {
  const partiel = coutRecent(ligne({ a_negocier: ['a1'], a_decider: ['a3'] }), lire(carnet('d1', 'a1', null)), annuels({ a3: 100 }));
  assert.deepEqual([partiel.total, partiel.nbSans], [100, 1]); assert.match(partiel.pourquoi, /pas de carnet/);
  assert.match(exportCoutRecent(partiel).remarque, /^Coût de la hausse récente : 1 article sans calcul \(/);
  const rien = coutRecent(ligne({ a_decider: ['a3'] }), lire(), annuels({ a3: null }));
  assert.equal(rien.total, null); assert.match(rien.pourquoi, /Aucun achat depuis le/); assert.equal(exportCoutRecent(rien).valeur, null);
});
test('CRE-4 une lecture en panne d’un côté : le reste est montré avec sa raison ; des deux côtés : « – »', () => {
  const l = ligne({ a_negocier: ['a1'], a_decider: ['a3'] }), panne = { lecture: 'panne', parArticle: new Map() };
  assert.deepEqual([coutRecent(l, panne, annuels({ a3: 100 })).total, coutRecent(l, panne, annuels({ a3: 100 })).nbSans], [100, 1]);
  assert.equal(coutRecent(l, panne, panne).total, null); assert.match(coutRecent(l, panne, panne).pourquoi, /pas pu être lu/);
});
test('CRE-5 un article seul suit la même règle ; un avoir négatif n’enlève rien', () => {
  assert.equal(coutRecentArticle('a1', 'en_negociation', lire(carnet('d1', 'a1', 80)), annuels({})).total, 80);
  assert.equal(coutRecentArticle('a1', 'en_negociation', lire(carnet('d1', 'a1', -60)), annuels({})).total, 0);
  for (const s of [null, 'termine']) assert.equal(coutRecentArticle('a1', s, lire(carnet('d1', 'a1', 80)), annuels({ a1: 5 })).total, null);
});
test('CRE-6 le suivi : une lecture par source, les anciens montants restent pour les mêmes articles, « Réessayer » les efface, une panne ne lève rien', async () => {
  const demandes = []; let rate = false;
  const s = suiviADecider({ lire: async (ids) => { demandes.push(ids); if (rate) throw new Error('x'); return annuels({ a1: 10 }); }, lireOuverts: async () => { if (rate) throw new Error('x'); return lire(carnet('d1', 'a1', 80)); }, surLu: () => {} });
  const a = {}, b = {}, c = {};
  await s.assurer(a, ['a1']); await s.assurer(a, ['a1']);
  assert.equal(demandes.length, 1); assert.equal(s.aJour(a), true); assert.equal(s.ouverts().parDecision.size, 1);
  const p = s.assurer(b, ['a1']); assert.equal(s.lus().lecture, 'ok'); await p;
  const q = s.assurer(c, ['a1', 'a2']); assert.deepEqual([s.lus(), s.ouverts()], [undefined, undefined]); await q; // un article nouveau : on ne montre pas un total incomplet
  rate = true; s.oublier(); assert.equal(s.lus(), undefined); await s.assurer(c, ['a1']); assert.deepEqual([s.lus().lecture, s.ouverts().lecture], ['panne', 'panne']);
});
test('CRE-7 la bulle ne promet pas le prix validé (tâche à part) et dit la vraie date de départ', () => {
  for (const t of [TEXTES_COUT_RECENT.info, TEXTES_COUT_RECENT.infoArticle]) { assert.doesNotMatch(t, /valid/); assert.ok(t.includes(`01/01/${String(ANNEE_COUT).slice(2)}`)); }
});
