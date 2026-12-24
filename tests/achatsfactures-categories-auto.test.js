// L'automatique des catégories (197) : la passe du serveur (CA-1), sa place dans la routine (CA-2), et les portes (jamais n8n). Données inventées.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { passerCategoriesAuto, SQL_CATEGORIES_AUTO, SQL_CATEGORIES_AUTO_INSTALLE } from '../functions/src/base/categories-auto.js';
import { LECTURES_NAVIGATEUR, LECTURES_ASSISTANT, LECTURES_INTERDITES_N8N, RPC_INTERDITES_N8N } from '../functions/src/base/porte-base.js';

test('CA-1 la passe : la voie du robot, une borne, des nombres au journal ; sans 197 ou en panne, la routine continue', async () => {
  const robot = { voie: 'robot_regles', utilisateur: 'robot:regles' };
  const passer = async (interroger) => {
    const lignes = []; const vus = [];
    await passerCategoriesAuto({ config: {}, robot, journal: (l) => lignes.push(l), maintenant: () => 0,
      acces: { dansTransaction: async (_c, qui, lecture, f) => { vus.push([qui, lecture]); return f({ interroger: async (sql, v) => { vus.push([sql, v]); return interroger(sql); } }); } } });
    return { lignes, vus };
  };
  const ok = await passer((sql) => ({ rows: [sql === SQL_CATEGORIES_AUTO_INSTALLE ? { installe: true } : { r: { cases: 3, factures: 2, erreurs: 1 } }] }));
  assert.deepEqual(ok.vus, [[robot, false], [SQL_CATEGORIES_AUTO_INSTALLE, undefined], [SQL_CATEGORIES_AUTO, [100]]]);
  assert.deepEqual(ok.lignes, [{ action: 'categories_auto', statut: 'ok', code: 'categories_posees', nombre: 3, dureeMs: 0 }, { action: 'categories_auto', statut: 'erreur', code: 'factures_passees', nombre: 1 }]);
  const vide = await passer((sql) => ({ rows: [sql === SQL_CATEGORIES_AUTO_INSTALLE ? { installe: true } : { r: { cases: 0, factures: 0, erreurs: 0 } }] }));
  assert.deepEqual(vide.lignes, []);
  const long = await passer((sql) => ({ rows: [sql === SQL_CATEGORIES_AUTO_INSTALLE ? { installe: true } : { r: { cases: 0, factures: 0, erreurs: 0, limite: true } }] }));
  assert.deepEqual(long.lignes, [{ action: 'categories_auto', statut: 'ok', code: 'limite_de_temps', nombre: 0, dureeMs: 0 }]);
  const sans = await passer(() => ({ rows: [{ installe: false }] }));
  assert.deepEqual([sans.vus.length, sans.lignes], [2, []]);
  const panne = await passer(() => { throw Object.assign(new Error('Fournisseur A : texte interne'), { code: '57014' }); });
  assert.deepEqual(panne.lignes, [{ action: 'categories_auto', statut: 'erreur', code: 'base:57014' }]);
});

test('CA-2 l’ordre des passes de la routine : chantiers, catégories, comptes ; rien d’ouvert à n8n ni à l’assistant', () => {
  const routine = readFileSync(new URL('../functions/src/base/lecture-courrier.js', import.meta.url), 'utf8');
  const places = ['await validerChoixAuto(config', 'await passerCategoriesAuto(', 'await passerComptesAuto('].map((x) => routine.indexOf(x));
  assert.ok(places.every((p) => p > 0) && places[0] < places[1] && places[1] < places[2], String(places));
  for (const f of ['valider_categories_auto', 'valider_categories_auto_facture']) assert.ok(RPC_INTERDITES_N8N.includes(f), f);
  assert.deepEqual([LECTURES_NAVIGATEUR.includes('v_categories_auto'), LECTURES_ASSISTANT.includes('v_categories_auto'), LECTURES_INTERDITES_N8N.includes('v_categories_auto')], [true, false, true]);
});
