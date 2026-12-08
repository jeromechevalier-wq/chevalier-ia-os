// Les nombres « Courrier » et « Nouvelles factures » du menu, relus pendant que la page reste ouverte (08/12/2026) : toutes les minutes si l'onglet est visible.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { suivreCompteurs, annoncerCompteur, compteurDe, INTERVALLE_COMPTEURS_MS } from '../js/os/badges.js';
import { COMPTEURS_SUIVIS } from '../js/os/registre.js';

const attendre = () => new Promise((r) => setImmediate(r));
function monter(lectures) {
  const ecoutes = new Map();
  const doc = { visibilityState: 'visible', addEventListener: (n, f) => ecoutes.set(n, f), removeEventListener: (n) => ecoutes.delete(n) };
  const minuteurs = new Map();
  let i = 0;
  const arreter = suivreCompteurs(lectures, { doc, poser: (f, ms) => { i += 1; minuteurs.set(i, { f, ms }); return i; }, retirer: (m) => minuteurs.delete(m) });
  const tourner = async () => { for (const m of minuteurs.values()) m.f(); await attendre(); await attendre(); };
  const montrer = async (etat) => { doc.visibilityState = etat; ecoutes.get('visibilitychange')?.(); await attendre(); await attendre(); };
  return { ecoutes, minuteurs, arreter, tourner, montrer };
}

test('2 seulement les deux compteurs, toutes les minutes ; rien quand l’onglet est caché ; relecture au retour ; aucun minuteur après l’arrêt', async () => {
  assert.deepEqual([...COMPTEURS_SUIVIS], ['courrier.pieces-a-valider', 'achats.factures-a-examiner']);
  let n = 3;
  let lues = 0;
  const m = monter([['essai.a', async () => { lues += 1; return n; }]]);
  assert.deepEqual([...m.minuteurs.values()].map((x) => x.ms), [INTERVALLE_COMPTEURS_MS]);
  assert.equal(INTERVALLE_COMPTEURS_MS, 60_000);
  assert.equal(lues, 0, 'la première lecture reste celle du menu');
  await m.tourner();
  assert.equal(compteurDe('essai.a'), 3);
  await m.montrer('hidden');
  assert.equal(m.minuteurs.size, 0);
  n = 5;
  await m.tourner();
  assert.equal(lues, 1);
  await m.montrer('visible');
  assert.deepEqual([compteurDe('essai.a'), lues, m.minuteurs.size], [5, 2, 1]);
  m.arreter();
  assert.deepEqual([m.minuteurs.size, m.ecoutes.size], [0, 0]);
  annoncerCompteur('essai.a', null);
});

test('2 une lecture en échec garde le nombre ; une réponse plus ancienne qu’une annonce d’écran est ignorée', async () => {
  annoncerCompteur('essai.b', 4);
  const panne = monter([['essai.b', async () => { throw new Error('réseau'); }]]);
  await panne.tourner();
  assert.equal(compteurDe('essai.b'), 4);
  panne.arreter();
  let finir;
  const lente = monter([['essai.b', () => new Promise((r) => { finir = r; })]]);
  await lente.tourner();
  annoncerCompteur('essai.b', 3);
  finir(4);
  await attendre(); await attendre();
  assert.equal(compteurDe('essai.b'), 3);
  lente.arreter();
  annoncerCompteur('essai.b', null);
});
