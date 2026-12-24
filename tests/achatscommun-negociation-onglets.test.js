// La partie pure de l'écran « Négociations d'un fournisseur » en liste à onglets (N2, 24/12/2026) : onglet par défaut et bouton jaune, compteur, choix, recherche, tri, adresse. Montants inventés.
import test from 'node:test';
import assert from 'node:assert/strict';
import { actionDuMoment } from '../js/modules/achatscommun/negociation-fournisseur-ecran.js';
import { ongletEtJaune, ongletValide, phraseCompteur, dansChoix, correspond, trierLignes, basculerTri } from '../js/modules/achatscommun/negociation-onglets.js';
import { lireAdresseFournisseurs } from '../js/modules/achatsfournisseurs/logique.js';

const article = (x = {}) => ({ id: 'd1', nom: 'Ciment', contacte: true, aRelancer: false, jours: 2, nouvelleJours: 2, relanceLe: '2026-12-29', ...x });
const hausses = { nb: 2, sans: 0, total: 300 };

test('N2-3 les six situations de la spec §4 : onglet ouvert et bouton jaune', () => {
  const cas = [
    [{ articles: [article({ aRelancer: true, nouvelleJours: 9 })], decider: hausses }, 'en-cours', 'contacter'],
    [{ articles: [article()], decider: hausses }, 'a-decider', 'negocier'],
    [{ articles: [article({ contacte: false })], decider: { nb: 0, sans: 0, total: 0 } }, 'en-cours', 'contacter'],
    [{ articles: [article()], decider: { nb: 0, sans: 0, total: 0 } }, 'en-cours', 'noter'],
    [{ articles: [], decider: { nb: 0, sans: 0, total: 0 } }, 'a-decider', null],
    [{ articles: [], decider: null }, 'a-decider', null],
  ];
  for (const [entree, onglet, jaune] of cas) assert.deepEqual(ongletEtJaune(actionDuMoment(entree)), { onglet, jaune });
});

test('N2-5 l’adresse porte l’onglet ; un onglet inconnu retombe sur celui par défaut ; l’adresse sans onglet continue de marcher', () => {
  const lire = (a) => lireAdresseFournisseurs(a.split('/'));
  assert.deepEqual(lire('liste/negociations/f-a/terminees'), { valide: true, negociation: true, fiche: 'f-a', onglet: 'terminees' });
  assert.deepEqual(lire('liste/negociations/f-a/nimporte'), { valide: true, negociation: true, fiche: 'f-a', onglet: null });
  assert.deepEqual(lire('liste/negociations/f-a'), { valide: true, negociation: true, fiche: 'f-a', onglet: null });
  assert.equal(lire('liste/negociations/f-a/terminees/x').valide, false);
  assert.equal(lire('liste/f-a/terminees').valide, false);
  assert.equal(ongletValide('historique'), 'historique');
});

test('N2-2 la phrase de compteur omet les parties à zéro', () => {
  assert.equal(phraseCompteur({ aDecider: 4, enCours: 4, aRelancer: 1, terminees: 2 }), '4 hausses à décider · 4 négociations en cours, dont 1 à relancer · 2 terminées');
  assert.equal(phraseCompteur({ aDecider: null, enCours: 1 }), '1 négociation en cours');
  assert.equal(phraseCompteur({}), '');
});

test('N2-7 les choix de « En cours »', () => {
  const contacter = article({ contacte: false }), relancer = article({ aRelancer: true }), attendue = article();
  assert.deepEqual(['tout', 'a_contacter', 'attendue', 'relancer'].map((c) => [contacter, relancer, attendue].filter((a) => dansChoix(a, c)).length), [3, 1, 2, 1]);
});

test('N2-15 recherche sans accents ; tri par colonne, une valeur inconnue toujours en bas dans les deux sens', () => {
  assert.ok(correspond('Béton prêt à l’emploi', 'beton PRET'));
  assert.ok(!correspond('Sable', 'ciment'));
  const lignes = [{ n: 'a', v: 100 }, { n: 'b', v: null }, { n: 'c', v: 300 }];
  const par = (tri) => trierLignes(lignes, tri, (l) => l.v).map((l) => l.n).join('');
  let tri = basculerTri(null, 'v');
  assert.equal(par(tri), 'cab');
  tri = basculerTri(tri, 'v');
  assert.equal(par(tri), 'acb');
  assert.equal(par(null), 'abc');
});
