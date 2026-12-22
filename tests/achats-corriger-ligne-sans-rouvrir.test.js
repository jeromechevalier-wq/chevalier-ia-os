// 144 (corriger sans rouvrir, PR 1b, 22/12/2026) : le code et l'unité d'une ligne d'une facture validée se corrigent sans la rouvrir, côté serveur. La base fait foi
// (outils/base/tests/144_corriger_ligne_sans_rouvrir.sql, critères L1 à L6) ; ici L7 (porte et assistant) et L8 (base sans 144). Faux `pg` en mémoire, aucune base réelle.
// Le nom de chaque test commence par le numéro de son critère.
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { SQL_CATALOGUE_RELATIONS, SQL_CATALOGUE_FONCTIONS } from '../functions/src/base/porte-requetes.js';
import { validerConfiguration } from '../functions/src/base/porte-base.js';
import { creerServiceAchatsBase } from '../functions/src/base/achats-base.js';
import { MESSAGES_CORRECTION, PHRASES_AVERTISSEMENTS } from '../functions/src/base/achats-correction.js';
import { corriger_ligne_facture_achat, remettre_valeur_lue_facture_achat } from '../functions/src/mcp/outils/achats.js';
import { service as serviceAchats, fausseBase as baseAchats, donneesDeBase, FONCTIONS as FONCTIONS_ESSAI, EMAIL as EMAIL_ESSAI } from './_achats-essai.js';

const lire = (chemin) => readFileSync(new URL(`../${chemin}`, import.meta.url), 'utf8');
const MIGRATION = lire('outils/base/migrations/144_corriger_ligne_sans_rouvrir.sql');
const REVENIR = lire('outils/base/scripts/144-revenir.sql');
const ESPACE = 'espace-essai';
const CONFIG = validerConfiguration(JSON.stringify({
  instance: 'projet-essai:europe-west9:base', base: 'achats', utilisateur: 'porte_fn', mot_de_passe: 'mdp-essai', espace: ESPACE,
  bucket: 'reserve-essai', cle_liens: 'k'.repeat(48), origines: ['https://site-essai.web.app'],
}));
const F = '00000000-0000-4000-8000-000000000001';
const L = '00000000-0000-4000-8000-000000000002';
const EMAIL = 'lea@exemple.fr';
const ECRAN = { voie: 'navigateur', email: EMAIL };
const CLAUDE = { voie: 'assistant_claude', email: EMAIL };

const jsonb = (nom, noms, types) => ({ nom, ensemble: false, composite: false, vide: false, noms, modes: [], types });
const FONCTIONS = [
  jsonb('corriger_ligne', ['p_ligne_id', 'p_champ', 'p_valeur', 'p_appliquer_meme_code', 'p_motif_type', 'p_qui', 'p_qui_id'], ['uuid', 'text', 'text', 'boolean', 'text', 'text', 'uuid']),
  jsonb('revenir_valeur_lue', ['p_facture_id', 'p_ligne_id', 'p_champ', 'p_lot_id', 'p_qui', 'p_qui_id'], ['uuid', 'uuid', 'text', 'uuid', 'text', 'uuid']),
];
function fausseBase(repondre) {
  const journal = [];
  const ouvrir = async () => ({
    async interroger(sql, valeurs) {
      journal.push({ sql, valeurs });
      if (sql === SQL_CATALOGUE_RELATIONS) return { rows: [] };
      if (sql === SQL_CATALOGUE_FONCTIONS) return { rows: FONCTIONS };
      if (/^(begin|commit|rollback|set local role|savepoint|release)/.test(sql) || sql.startsWith("select set_config('app.espace_id'")) return { rows: [] };
      return repondre(sql, valeurs);
    },
    liberer() {},
  });
  return { ouvrir, journal, appel: (f) => journal.find((j) => j.sql.includes(`"${f}"`)) };
}
const monter = (base) => ({ base, service: creerServiceAchatsBase({ lireConfiguration: async () => CONFIG, ouvrirConnexion: base.ouvrir, estCompteAutorise: async (e) => e === EMAIL, journal: () => {} }) });
const refus = (detail, hint) => () => { throw Object.assign(new Error('texte interne de pg'), { code: 'P0001', detail, hint }); };
const reussite = () => ({ rows: [{ valeur: { ok: true, avertissements: ['facture_acceptee_hausses_recalculees'], ligne_id: L, facture_id: F, champ: 'ligne_reference', lignes_touchees: 1 } }] });

describe('144 : le code et l’unité d’une ligne d’une facture validée, sans la rouvrir (serveur)', () => {
  test('L7 porte : la correction du code et de l’unité d’une ligne validée passe, avec l’avertissement existant des hausses ; la personne est passée à la base', async () => {
    for (const [champ, valeur] of [['ligne_reference', 'R-144B'], ['ligne_unite', 't']]) {
      const p = monter(fausseBase(reussite));
      const r = await p.service.executer(ECRAN, { action: 'corriger_ligne', ligne_id: L, champ, valeur });
      assert.deepEqual(r.avertissements, ['facture_acceptee_hausses_recalculees'], champ);
      assert.deepEqual(p.base.appel('corriger_ligne').valeurs, [L, champ, valeur, false, EMAIL], `${champ} : la base reçoit la personne (elle rattache la ligne en son nom)`);
    }
    assert.match(PHRASES_AVERTISSEMENTS.facture_acceptee_hausses_recalculees, /les hausses et le suivi du chantier seront recalculés/);
  });

  test('L7 porte : remettre la valeur lue du code d’une ligne validée passe', async () => {
    const p = monter(fausseBase(reussite));
    const r = await p.service.executer(ECRAN, { action: 'revenir_valeur_lue', facture_id: F, ligne_id: L, champ: 'ligne_reference' });
    assert.equal(r.ok, true);
  });

  test('L7 porte : les refus du rattachement ont leur phrase (ligne sans nom avec son numéro, rattachement impossible), jamais une erreur brute', async () => {
    const p = monter(fausseBase(refus('ligne_sans_designation', '2')));
    await assert.rejects(p.service.executer(ECRAN, { action: 'corriger_ligne', ligne_id: L, champ: 'ligne_reference', valeur: 'R-1' }),
      (e) => e.code === 'ligne_sans_designation' && e.statut === 409 && /^La ligne 2 n'a pas de nom/.test(e.message));
    const q = monter(fausseBase(refus('rattachement_impossible')));
    await assert.rejects(q.service.executer(ECRAN, { action: 'corriger_ligne', ligne_id: L, champ: 'ligne_unite', valeur: 't' }),
      (e) => e.code === 'rattachement_impossible' && e.statut === 409 && !/texte interne/.test(e.message));
  });

  test('L7 assistant : corriger_ligne_facture_achat corrige le code et l’unité d’une ligne validée par la même porte, et dit l’avertissement des hausses', async () => {
    const appels = [];
    const panne = (sql, valeurs) => {
      const m = sql.match(/public\."(corriger_ligne|revenir_valeur_lue)"/);
      if (!m) return null;
      appels.push([m[1], valeurs]);
      return { rows: [{ valeur: { ok: true, avertissements: ['facture_acceptee_hausses_recalculees'], lignes_touchees: 1 } }] };
    };
    const e = serviceAchats({ base: baseAchats({ donnees: donneesDeBase(), fonctions: [...FONCTIONS_ESSAI, ...FONCTIONS], panne }) });
    const ctx = (args) => ({ email: EMAIL_ESSAI, args, acteur: 'claude-ai-essai', achats: () => e.s });
    const r = await corriger_ligne_facture_achat.executer(ctx({ ligneId: L, champ: 'ligne_reference', valeur: 'R-144B' }));
    assert.deepEqual(r.aDire, [PHRASES_AVERTISSEMENTS.facture_acceptee_hausses_recalculees]);
    await corriger_ligne_facture_achat.executer(ctx({ ligneId: L, champ: 'ligne_unite', valeur: 't' }));
    await remettre_valeur_lue_facture_achat.executer(ctx({ factureId: F, ligneId: L, champ: 'ligne_reference' }));
    assert.deepEqual(appels.map(([f, v]) => [f, v.slice(0, 3)]), [
      ['corriger_ligne', [L, 'ligne_reference', 'R-144B']],
      ['corriger_ligne', [L, 'ligne_unite', 't']],
      ['revenir_valeur_lue', [F, L, 'ligne_reference']],
    ]);
  });

  test('L7 description : l’outil ne renvoie plus à « rouvrir à l’écran » pour le code et l’unité ; il parle d’une facture validée et d’une facture rejetée', () => {
    const d = corriger_ligne_facture_achat.description;
    assert.doesNotMatch(d, /demandent de la rouvrir/);
    assert.match(d, /Facture dont l'agence est validée : le code et l'unité se corrigent aussi, la ligne est alors rattachée au bon article\. Facture rejetée : annule d'abord le rejet\./);
  });

  test('L8 base sans 144 : le refus d’aujourd’hui et sa phrase d’aujourd’hui (le bouton « Rouvrir » de l’écran reste le chemin)', async () => {
    const p = monter(fausseBase(refus('facture_decidee_rouvrir')));
    await assert.rejects(p.service.executer(CLAUDE, { action: 'corriger_ligne', ligne_id: L, champ: 'ligne_reference', valeur: 'R-1' }),
      (e) => e.code === 'facture_decidee_rouvrir' && e.statut === 409 && e.message === MESSAGES_CORRECTION.facture_decidee_rouvrir[1]);
  });

  test('L1 à L6 (forme) : la migration redéfinit trois corps bornés, ajoute deux fonctions sans « security definer », ne touche ni rouvrir_facture ni l’ajout de ligne', () => {
    for (const f of ['factures_corrections_avant', 'corriger_ligne', 'revenir_valeur_lue', 'rattacher_ligne_facture_validee', 'corriger_ligne_sans_rouvrir']) {
      assert.match(MIGRATION, new RegExp(`create or replace function public\\.${f}\\(`), f);
    }
    assert.doesNotMatch(MIGRATION, /security definer/i);
    assert.doesNotMatch(MIGRATION, /function public\.(rouvrir_facture|ajouter_ligne|rattacher_lignes_facture_interne|article_pour_ligne|lier_ligne_article)\(/);
    assert.doesNotMatch(MIGRATION, /\b(insert into|update|delete from) public\.(factures_identite|factures_decisions|lignes_facture_lues)\b/i, 'aucune ligne existante réécrite par la migration');
    assert.match(MIGRATION, /new\.genre = 'ajout_ligne'/, 'l’ajout d’une ligne reste refusé sur une facture décidée');
    assert.match(REVENIR, /drop function if exists public\.rattacher_ligne_facture_validee/);
    assert.match(REVENIR, /drop function if exists public\.corriger_ligne_sans_rouvrir/);
  });
});
