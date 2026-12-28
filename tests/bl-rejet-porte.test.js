// Bons en double (242) : la porte côté serveur pour « Rejeter » et « Annuler le rejet ». La base fait foi (outils/base/tests/242_bons_en_double.sql) ; ici : les gestes, la voie et les refus dits.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { ACTIONS_ACHATSBASE, ACTIONS_ACHATSBASE_A_BLANC, REFUS_REJET_BL } from '../functions/src/base/achats-base.js';
import { ACTIONS_PAR_LA_PORTE, ACTIONS_PORTE_SEULEMENT } from '../js/os/actions-metier.js';

const sql = readFileSync(new URL('../outils/base/migrations/242_bons_en_double.sql', import.meta.url), 'utf8');

test('D2-5 les deux gestes existent, essayables à blanc, par la porte seulement', () => {
  for (const a of ['rejeter_bl', 'annuler_rejet_bl']) {
    assert.ok(ACTIONS_ACHATSBASE.includes(a) && ACTIONS_ACHATSBASE_A_BLANC.includes(a), a);
    assert.equal(ACTIONS_PAR_LA_PORTE[a], a);
    assert.ok(ACTIONS_PORTE_SEULEMENT.includes(a), a);
  }
});

test('D2-8 chaque refus levé par la base a sa phrase, et aucune phrase n’est en trop', () => {
  const blocs = sql.slice(sql.indexOf('-- ------------------------------------------------------------------ 4. Rejeter'), sql.indexOf('-- ------------------------------------------------------------------ 5.'));
  const leves = new Set([...blocs.matchAll(/detail = '([a-z_]+)'/g)].map((m) => m[1]));
  leves.add('personne_obligatoire'); leves.add('bl_voie_refusee'); // levés par bl_exiger_personne (157) et par la garde
  assert.deepEqual([...leves].sort(), Object.keys(REFUS_REJET_BL).sort());
});
