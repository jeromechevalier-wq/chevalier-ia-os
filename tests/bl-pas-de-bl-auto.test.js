// « Aucun BL » posé seul (rapprochement des BL, PR 3b, 26/12/2026, migration 227) : la passe du serveur, sa place dans la routine, les portes et l'écran. Les règles de la base :
// outils/base/tests/227_pas_de_bl_automatique.sql (critères 3.4, 3.10 à 3.12). Données inventées.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { passerPasDeBlAuto, SQL_PAS_DE_BL_AUTO, SQL_PAS_DE_BL_AUTO_INSTALLE } from '../functions/src/base/pas-de-bl-auto.js';
import { LECTURES_NAVIGATEUR, LECTURES_ASSISTANT, LECTURES_INTERDITES_N8N, RPC_INTERDITES_N8N } from '../functions/src/base/porte-base.js';
import { lignesBl, liensDesPasDeBl, numeroBlSaisi } from '../js/modules/achatsfactures/bl-logique.js';
import { MOTS_LIEN_PAS_DE_BL, MOTS_LIEN_PAS_DE_BL_AUTO } from '../js/modules/regles/textes.js';

test('3.4 la passe : la voie du robot, une borne, des nombres au journal ; sans 227 ou en panne, la routine continue', async () => {
  const robot = { voie: 'robot_regles', utilisateur: 'robot:regles' };
  const passer = async (interroger) => {
    const lignes = []; const vus = [];
    await passerPasDeBlAuto({ config: {}, robot, journal: (l) => lignes.push(l), maintenant: () => 0,
      acces: { dansTransaction: async (_c, qui, lecture, f) => { vus.push([qui, lecture]); return f({ interroger: async (sql, v) => { vus.push([sql, v]); return interroger(sql); } }); } } });
    return { lignes, vus };
  };
  const ok = await passer((sql) => ({ rows: [sql === SQL_PAS_DE_BL_AUTO_INSTALLE ? { installe: true } : { r: { cases: 3, factures: 2, erreurs: 1 } }] }));
  assert.deepEqual(ok.vus, [[robot, false], [SQL_PAS_DE_BL_AUTO_INSTALLE, undefined], [SQL_PAS_DE_BL_AUTO, [100]]]);
  assert.deepEqual(ok.lignes, [{ action: 'pas_de_bl_auto', statut: 'ok', code: 'pas_de_bl_poses', nombre: 3, dureeMs: 0 }, { action: 'pas_de_bl_auto', statut: 'erreur', code: 'factures_passees', nombre: 1 }]);
  const sans = await passer(() => ({ rows: [{ installe: false }] }));
  assert.deepEqual([sans.vus.length, sans.lignes], [2, []]);
  const panne = await passer(() => { throw Object.assign(new Error('Fournisseur A : texte interne'), { code: '57014' }); });
  assert.deepEqual(panne.lignes, [{ action: 'pas_de_bl_auto', statut: 'erreur', code: 'base:57014' }]);
});

test('3.4 dans la routine après les catégories ; rien d’ouvert à n8n ni à l’assistant', () => {
  const routine = readFileSync(new URL('../functions/src/base/lecture-courrier.js', import.meta.url), 'utf8');
  const places = ['await passerCategoriesAuto(', 'await passerPasDeBlAuto('].map((x) => routine.indexOf(x));
  assert.ok(places[0] > 0 && places[0] < places[1], String(places));
  for (const f of ['valider_pas_de_bl_auto', 'valider_pas_de_bl_auto_facture', 'pas_de_bl_auto_lignes', 'pas_de_bl_auto_defait']) assert.ok(RPC_INTERDITES_N8N.includes(f), f);
  assert.deepEqual([LECTURES_NAVIGATEUR.includes('v_bl_auto'), LECTURES_ASSISTANT.includes('v_bl_auto'), LECTURES_INTERDITES_N8N.includes('v_bl_auto')], [true, false, true]);
});

test('l’écran : « posé par la règle » seulement pour un « Aucun BL » de la règle ; la phrase de l’étoile suit la base', () => {
  const E = (p, plus) => ({ rangee: 'ligne', ligne_id: `l${p}`, position: p, montant_ht: 100, bon_lu: null, numero: null, ordre_vu: p, fait: true, ...plus });
  const l = lignesBl([E(1, { choix: 'pas_de_bl', pose_par: 'regle' }), E(2, { choix: 'pas_de_bl', pose_par: 'personne' }), E(3, { choix: 'defaut', pose_par: 'personne', fait: false })], [], []);
  assert.deepEqual(l.map((x) => x.posee), [true, false, false]);
  const h = [{ ligne_id: 'l1', cle: 'd:a', lien_id: 'x', mode_ia: 'auto' }];
  assert.equal(liensDesPasDeBl(h)[0].mots, MOTS_LIEN_PAS_DE_BL);
  assert.equal(liensDesPasDeBl(h, { automatique: true })[0].mots, MOTS_LIEN_PAS_DE_BL_AUTO);
  assert.doesNotMatch(MOTS_LIEN_PAS_DE_BL_AUTO.choix.auto, /sera installé/);
});

test('227 numéro saisi à la main : proposé seulement s’il n’est pas dans la liste et a la forme d’un numéro', () => {
  assert.equal(numeroBlSaisi('  BL 2032/77 ', ['8824']), '2032/77');
  assert.equal(numeroBlSaisi('8824', ['8824']), null);
  assert.equal(numeroBlSaisi('88-24', ['8824']), null);
  assert.equal(numeroBlSaisi('882', ['8824']), '882');
  for (const non of ['', 'abc', '-12', '12<b>', '1'.repeat(41)]) assert.equal(numeroBlSaisi(non, []), null, non);
});
