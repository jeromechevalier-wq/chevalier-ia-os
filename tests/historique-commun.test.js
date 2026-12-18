// H2 (18/12/2026) : les règles COMMUNES aux deux portes de lecture « Historique » (functions/src/base/historique-commun.js) et leur accord avec le gabarit de l'écran.
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import {
  JOURS_MAX_HISTORIQUE, LIMITE_DEFAUT, LIMITE_MAX, LIGNES_MAX_HISTORIQUE, jourReel, periodeValide, limiteValide, limiteEffective, curseurValide, FORME_CURSEUR_ORDRE, FORME_CURSEUR_ACHATS, bornesParis,
} from '../functions/src/base/historique-commun.js';
import { HISTORIQUE_GLOBAL, etatsDefaire, construireHistoriqueGlobal } from '../functions/src/base/tresorerie-base.js';
import * as G from '../js/os/historique-gabarit-logique.js';
import { canalHistorique, bulleNonDefaisableHistorique, BULLES_HISTORIQUE } from '../js/modules/tresorerie/logique-historique.js';
import { PERIODES } from '../js/os/periodes.js';

describe('H2-23 une seule constante, un seul canal', () => {
  test('H2-23 JOURS_MAX_HISTORIQUE du serveur = celle du gabarit = 92 ; la Trésorerie la reprend (rien d\'écrit à deux endroits)', () => {
    assert.equal(JOURS_MAX_HISTORIQUE, 92);
    assert.equal(G.JOURS_MAX_HISTORIQUE, JOURS_MAX_HISTORIQUE);
    assert.equal(HISTORIQUE_GLOBAL.joursMax, JOURS_MAX_HISTORIQUE);
    assert.deepEqual([HISTORIQUE_GLOBAL.limiteDefaut, HISTORIQUE_GLOBAL.limiteMax, HISTORIQUE_GLOBAL.lignesMax], [LIMITE_DEFAUT, LIMITE_MAX, LIGNES_MAX_HISTORIQUE]);
    const gabarit = readFileSync(new URL('../js/os/historique-gabarit-logique.js', import.meta.url), 'utf8');
    assert.match(gabarit, /export const JOURS_MAX_HISTORIQUE = 92;/);
    const commun = readFileSync(new URL('../functions/src/base/historique-commun.js', import.meta.url), 'utf8');
    assert.match(commun, /export const JOURS_MAX_HISTORIQUE = 92;/);
  });
  test('H2-23 le menu des périodes exclut exactement les deux périodes de plus de 92 jours', () => {
    assert.deepEqual([...G.PERIODES_EXCLUES].sort(), ['annee', 'douze_mois']);
    const ok = PERIODES.filter((p) => !G.PERIODES_EXCLUES.includes(p.cle)).map((p) => p.cle);
    for (const cle of ok) assert.ok(PERIODES.some((p) => p.cle === cle));
    assert.ok(PERIODES.length - ok.length === 2);
  });
  test('H2-23 G.canalDe : les mêmes mots que l\'ancien canalHistorique de la Trésorerie ; les formes des Achats (assistant:claude) en plus', () => {
    const cas = { ecran: 'Appli', assistant: 'Assistant', assistant_claude: 'Assistant', assistant_chatgpt: 'Assistant', 'assistant:claude': 'Assistant', 'assistant:chatgpt': 'Assistant', base: 'Automatique', 'robot:courrier': 'Automatique', n8n: 'Automatique', 'n8n:flux': 'Automatique', migration: 'Installation', inconnu: null, '': null };
    for (const [parOu, mot] of Object.entries(cas)) { assert.equal(G.canalDe(parOu), mot, parOu); assert.equal(canalHistorique(parOu), mot, `Trésorerie : ${parOu}`); }
    assert.equal(G.canalDe(null), null);
    assert.equal(G.canalDe(undefined), null);
    assert.equal(canalHistorique, G.canalDe, 'la Trésorerie ne réécrit plus la fonction');
  });
  test('H2-23 constat F2 : `plus_recent` si le dernier changement se défait, `plus_recent_fixe` s\'il ne se défait pas d\'ici (decouper) ; la bulle dit la vérité', () => {
    const e = etatsDefaire([{ id: 'h2', action: 'decouper', annule_id: null }, { id: 'h1', action: 'urgent', annule_id: null }]);
    assert.equal(e.get('h1').dernierSeDefait, false);
    assert.equal(etatsDefaire([{ id: 'h2', action: 'regler', annule_id: null }, { id: 'h1', action: 'urgent', annule_id: null }]).get('h1').dernierSeDefait, true);
    const ligne = (id, ordre, action) => ({ id, ordre: String(ordre), action, qui: 'x@exemple.test', par_ou: 'ecran', quand: '2026-12-18 10:00', avant: null, apres: null, annule_id: null, ligne_id: 'L1', echeance_id: null, societe_id: null, solde_id: null, repetition_id: null, societe: 'Société A', numero: 'F-1', montant: '100.00', signe: -1, origine: 'saisie', retiree: false, defait_action: null, defait_avant: null, defait_apres: null, echeance_ouvrir: 'e1' });
    const sur = (dernier) => construireHistoriqueGlobal({ aujourdhui: '2026-12-18', rows: [ligne('h2', 2, dernier), ligne('h1', 1, 'urgent')], lignes: [{ id: 'h2', ligne_id: 'L1', action: dernier, annule_id: null }, { id: 'h1', ligne_id: 'L1', action: 'urgent', annule_id: null }] }, { limite: 100 }).entrees.find((x) => x.id === 'h1');
    assert.equal(sur('regler').raison, 'plus_recent');
    assert.equal(sur('decouper').raison, 'plus_recent_fixe');
    assert.equal(bulleNonDefaisableHistorique({ raison: 'plus_recent_fixe', action: 'urgent' }), 'Un changement plus récent existe sur cette ligne ; il ne se défait pas d’ici.');
    assert.equal(bulleNonDefaisableHistorique({ raison: 'plus_recent', action: 'urgent' }), BULLES_HISTORIQUE.plusRecent);
  });
});

describe('H2-19 règles de période, de curseur et de limite', () => {
  test('H2-19 jourReel : seulement une date qui existe', () => {
    assert.notEqual(jourReel('2026-02-28'), null);
    for (const x of ['2026-02-31', '2026-13-01', '18/12/2026', '', null, undefined, 20261218]) assert.equal(jourReel(x), null, String(x));
  });
  test('H2-19 période : 92 jours d\'écart acceptés (« 1er janvier au 1er avril » : 90), 93 refusés, du après au refusé, un jour seul accepté', () => {
    assert.equal(periodeValide('2026-01-01', '2026-04-01'), true);
    assert.equal(periodeValide('2026-09-17', '2026-12-18'), true);
    assert.equal(periodeValide('2026-09-16', '2026-12-18'), false);
    assert.equal(periodeValide('2026-12-19', '2026-12-18'), false);
    assert.equal(periodeValide('2026-12-18', '2026-12-18'), true);
  });
  test('H2-19 limite : absente, ou un entier de 1 à 200 ; défaut 100', () => {
    for (const l of [undefined, 1, 100, 200]) assert.equal(limiteValide(l), true, String(l));
    for (const l of [0, 201, 10.5, '10', null, NaN]) assert.equal(limiteValide(l), false, String(l));
    assert.equal(limiteEffective(undefined), 100);
    assert.equal(limiteEffective(7), 7);
  });
  test('H2-19 curseurs : le numéro d\'ordre (Trésorerie) et `<microsecondes>|<journal>|<rang>` (Achats)', () => {
    assert.equal(curseurValide('51', FORME_CURSEUR_ORDRE), true);
    assert.equal(curseurValide(undefined, FORME_CURSEUR_ORDRE), true);
    assert.equal(curseurValide('1'.repeat(19), FORME_CURSEUR_ORDRE), false);
    assert.equal(curseurValide(51, FORME_CURSEUR_ORDRE), false);
    assert.equal(curseurValide('1766|decision|7', FORME_CURSEUR_ACHATS), true);
    for (const x of ['1766|autre|7', '1766|decision', '|decision|7', 'abc', '1766|decision|7|8']) assert.equal(curseurValide(x, FORME_CURSEUR_ACHATS), false, x);
  });
});

describe('H2-22 les bornes du jour de Paris sont indexables et écrites une seule fois', () => {
  test('H2-22 le SQL de la Trésorerie n\'utilise plus `(quand at time zone …)::date between` ; il utilise bornesParis', async () => {
    const { SQL_HISTORIQUE_GLOBAL } = await import('../functions/src/base/tresorerie-base.js');
    assert.ok(SQL_HISTORIQUE_GLOBAL.includes(bornesParis('h.quand')));
    assert.ok(!/::date between/.test(SQL_HISTORIQUE_GLOBAL));
  });
});

describe('H2-22 la migration 124 : cinq index, rien d\'autre', () => {
  const sql = readFileSync(new URL('../outils/base/migrations/124_historique_index.sql', import.meta.url), 'utf8');
  const code = sql.split('\n').filter((l) => !l.trim().startsWith('--')).join('\n');
  test('H2-22 les cinq index, avec ces noms, rejouables, dont l\'expression de la lecture des corrections', () => {
    const attendus = [
      'create index if not exists tresorerie_historique_espace_ordre_idx on public.tresorerie_historique (espace_id, ordre desc)',
      'create index if not exists tresorerie_historique_espace_quand_idx on public.tresorerie_historique (espace_id, quand desc)',
      'create index if not exists factures_decisions_espace_quand_idx on public.factures_decisions (espace_id, decide_le desc)',
      'create index if not exists factures_corrections_espace_quand_idx on public.factures_corrections (espace_id, (coalesce(corrige_le, cree_le)) desc)',
      'create index if not exists affectations_achats_espace_quand_idx on public.affectations_achats (espace_id, cree_le desc)',
    ];
    for (const a of attendus) assert.ok(code.includes(a), a);
    assert.equal((code.match(/create index/g) ?? []).length, 5);
  });
  test('H2-22 structure seule : aucune table, vue, fonction, droit, écriture ; la garde d\'entrée ; le délai de verrou de 5 s ; l\'en-tête « PAS ENCORE INSTALLÉE »', () => {
    assert.doesNotMatch(code, /create (or replace )?(table|view|function|trigger|policy)|alter table|\bgrant\b|\brevoke\b|\binsert\b|\bupdate\b|\bdelete\b|\bdrop\b/i);
    assert.match(code, /to_regclass\('public\.tresorerie_historique'\)[\s\S]*raise exception '124 demande 004, 082 et 100'/);
    assert.match(code, /set_config\('lock_timeout', '5s', true\)/);
    assert.match(sql, /PLAN : PAS ENCORE INSTALLÉE/);
  });
  test('H2-22 le numéro 124 est unique ; 120 à 123 ne sont pas pris par cette PR', () => {
    const dossier = new URL('../outils/base/migrations/', import.meta.url);
    const noms = readdirSync(dossier).filter((f) => /^\d{3}_/.test(f));
    assert.equal(noms.filter((f) => f.startsWith('124_')).length, 1);
    assert.deepEqual(noms.filter((f) => /^12[0-3]_/.test(f)).filter((f) => /historique/.test(f)), []);
  });
});
