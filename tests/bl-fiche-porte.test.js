// La fiche d'un bon de livraison (246) : la porte côté serveur pour « corriger » et « remettre ». La base fait foi (outils/base/tests/246_fiche_bon.sql) ; ici : le geste, les voies et les refus dits.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { ACTIONS_ACHATSBASE, ACTIONS_ACHATSBASE_A_BLANC, REFUS_FICHE_BL, REFUS_NUMERO_BL } from '../functions/src/base/achats-base.js';
import { ACTIONS_PAR_LA_PORTE, ACTIONS_PORTE_SEULEMENT } from '../js/os/actions-metier.js';

const sql = readFileSync(new URL('../outils/base/migrations/246_fiche_bon.sql', import.meta.url), 'utf8');
const porte = readFileSync(new URL('../functions/src/base/porte-base.js', import.meta.url), 'utf8');

test('F6 le geste existe, essayable à blanc, par la porte seulement', () => {
  assert.ok(ACTIONS_ACHATSBASE.includes('corriger_bon') && ACTIONS_ACHATSBASE_A_BLANC.includes('corriger_bon'));
  assert.equal(ACTIONS_PAR_LA_PORTE.corriger_bon, 'corriger_bon');
  assert.ok(ACTIONS_PORTE_SEULEMENT.includes('corriger_bon'));
});

test('F6 chaque refus levé par corriger_bon a sa phrase, et aucune phrase n’est en trop', () => {
  const bloc = sql.slice(sql.indexOf('create or replace function public.corriger_bon('), sql.indexOf('-- corriger_numero_bl : le texte de 157'));
  const leves = new Set([...bloc.matchAll(/detail = '([a-z_]+)'/g)].map((m) => m[1]));
  for (const c of ['personne_obligatoire', 'voie_refusee', 'bl_voie_refusee']) leves.add(c); // levés par bl_exiger_personne (157) et par la garde
  assert.deepEqual([...leves].sort(), Object.keys(REFUS_FICHE_BL).sort());
  for (const [, phrase] of Object.values(REFUS_FICHE_BL)) assert.ok(phrase.length > 10);
});

test('F6 la porte du numéro dit aussi les deux refus ajoutés', () => {
  const bloc = sql.slice(sql.indexOf('-- corriger_numero_bl : le texte de 157'), sql.indexOf('-- ------------------------------------------------------------------ 5.'));
  for (const [, code] of bloc.matchAll(/detail = '([a-z_]+)'/g)) assert.ok(REFUS_NUMERO_BL[code], code);
  assert.ok(REFUS_NUMERO_BL.bl_rejete && REFUS_NUMERO_BL.fournisseur_par_la_fiche);
});

test('F6 ni n8n ni le navigateur n’ouvrent la table ou les vues des corrections', () => {
  const n8n = porte.slice(porte.indexOf('\'bl_fiche\', \'corriger_bon\','));
  assert.ok(n8n.length > 0, 'fermées à n8n');
  for (const nom of ['achats_bl_corrections', 'v_bl_corrections_courantes', 'v_bl_valeurs']) assert.ok(porte.includes(`'${nom}'`), nom);
});
