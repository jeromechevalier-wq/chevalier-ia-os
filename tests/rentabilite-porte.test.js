// 187 (rentabilité d'un chantier, le socle) côté serveur. La base fait foi (outils/base/tests/187_rentabilite_socle.sql) ; ici : qui passe la porte, la forme contrôlée AVANT la
// base, les phrases des refus, la base sans 187, les lectures ouvertes à l'écran et fermées à n8n et à l'assistant. Données inventées.
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { LECTURES_NAVIGATEUR, LECTURES_ASSISTANT, LECTURES_INTERDITES_N8N, RPC_NAVIGATEUR, RPC_INTERDITES_N8N, RPC_PERMISES_N8N, validerConfiguration } from '../functions/src/base/porte-base.js';
import { SQL_CATALOGUE_RELATIONS, SQL_CATALOGUE_FONCTIONS } from '../functions/src/base/porte-requetes.js';
import { creerServiceAchatsBase, ACTIONS_ACHATSBASE_A_BLANC, MESSAGE_RENTABILITE_PAS_INSTALLEE, MESSAGE_MODE_RENTABILITE_RESERVE,
  MESSAGE_CHANTIER_STATUT_RELIE, traduireErreurAchats } from '../functions/src/base/achats-base.js';
import { ACTIONS_PORTE_SEULEMENT } from '../js/os/actions-metier.js';

const MIGRATION = readFileSync(new URL('../outils/base/migrations/187_rentabilite_socle.sql', import.meta.url), 'utf8');
const C = '00000000-0000-4000-8000-000000000001';
const ID = '00000000-0000-4000-8000-000000000002';
const ADMIN = 'titulaire@exemple.test';
const CONFIG = validerConfiguration(JSON.stringify({
  instance: 'projet-essai:europe-west9:base', base: 'achats', utilisateur: 'porte_fn', mot_de_passe: 'mdp-essai', espace: 'espace-essai', bucket: 'reserve-essai',
  cle_liens: 'k'.repeat(48), origines: ['https://site-essai.web.app'],
}));
const FONCTIONS = [
  { nom: 'changer_vendu_chantier', ensemble: false, composite: false, vide: false, noms: ['p_chantier', 'p_montant_ht', 'p_qui', 'p_qui_id'], modes: [], types: ['uuid', 'numeric', 'text', 'uuid'] },
  { nom: 'regler_mode_rentabilite', ensemble: false, composite: false, vide: false, noms: ['p_mode', 'p_depuis_le', 'p_qui', 'p_qui_id'], modes: [], types: ['text', 'date', 'text', 'uuid'] },
];
const GESTE = /"(changer_vendu_chantier|regler_mode_rentabilite)"/;

/** Faux pg : `installe` = les fonctions de 187 sont là ; `detail` = un refus de la base (P0001) ; `rendu` = ce qu'elle rend. */
function base({ installe = true, detail = null, rendu = ID } = {}) {
  const journal = [];
  const ouvertures = { n: 0 };
  const ouvrir = async () => {
    ouvertures.n += 1;
    return {
      async interroger(sql, valeurs) {
        journal.push({ sql, valeurs });
        if (sql === SQL_CATALOGUE_RELATIONS) return { rows: [] };
        if (sql === SQL_CATALOGUE_FONCTIONS) return { rows: installe ? FONCTIONS : [] };
        if (GESTE.test(sql)) {
          if (detail) throw Object.assign(new Error('texte interne de pg : ne sort jamais'), { code: 'P0001', detail });
          return { rows: [{ valeur: rendu }] };
        }
        return { rows: [] };
      },
      liberer() {},
    };
  };
  return { ouvrir, ouvertures, appels: () => journal.filter((j) => GESTE.test(j.sql)) };
}
const service = (b, comptesEssai = [ADMIN]) => creerServiceAchatsBase({ lireConfiguration: async () => CONFIG, ouvrirConnexion: b.ouvrir, estCompteAutorise: async () => true, comptesEssai });
const refus = async (p) => { try { await p; } catch (e) { return e; } return null; };
const VENDU = { action: 'changer_vendu_chantier', chantier_id: C, montant_ht: 1000 };
const MODE = { action: 'regler_mode_rentabilite', mode: 'relie', depuis_le: '2026-12-24' };
const ECRAN = { voie: 'navigateur', email: 'Lea@Exemple.fr' };
const ECRAN_ADMIN = { voie: 'navigateur', email: ADMIN };

describe('187 la porte de la rentabilité', () => {
  test('RC-P2 le vendu : une personne à l’écran ; la personne vient de la session ; « inchange » est dit', async () => {
    const b = base();
    assert.deepEqual(await service(b).executer(ECRAN, VENDU), { ok: true, id: ID });
    assert.equal(b.appels().length, 1);
    assert.ok(b.appels()[0].valeurs.includes('lea@exemple.fr') && b.appels()[0].valeurs.includes(C));
    assert.deepEqual(await service(base({ rendu: 'inchange' })).executer(ECRAN, VENDU), { ok: true, inchange: true });
    assert.equal((await service(base()).executer(ECRAN, { ...VENDU, montant_ht: 0 })).ok, true, '0 = non renseigné, permis');
    assert.equal((await service(base()).executer(ECRAN, { ...VENDU, montant_ht: 1234.56 })).ok, true, 'au centime');
  });
  test('RC-P2 n8n et un montant mal formé : refusés avant la base, avec leur phrase', async () => {
    const b = base();
    let e = await refus(service(b).executer({ voie: 'n8n' }, VENDU));
    assert.deepEqual([e.statut, e.code], [403, 'personne_obligatoire']);
    for (const montant_ht of [-1, '1000', null, undefined, NaN, Infinity, 100.001, 10_000_000_000]) {
      e = await refus(service(b).executer(ECRAN, { ...VENDU, montant_ht }));
      assert.deepEqual([e.statut, e.code, e.message], [400, 'vendu_invalide', 'Le vendu doit être un nombre positif ou nul.'], String(montant_ht));
    }
    for (const d of [{ ...VENDU, chantier_id: 'x' }, { ...VENDU, p_qui: 'autre@exemple.fr' }]) {
      e = await refus(service(b).executer(ECRAN, d));
      assert.deepEqual([e.statut, e.code], [400, 'demande_invalide']);
    }
    assert.equal(b.ouvertures.n, 0);
  });
  test('RC-P2 les refus de la base : une phrase chacun, jamais le texte interne', async () => {
    const cas = { rentabilite_mode_relie: [409, 'Le vendu vient du logiciel de chantier : il se change là-bas.'], chantier_archive: [409, 'Ce chantier est archivé : désarchive-le pour le modifier.'],
      chantier_introuvable: [409, 'Ce chantier est introuvable.'], vendu_invalide: [400, 'Le vendu doit être un nombre positif ou nul.'] };
    for (const [detail, [statut, phrase]] of Object.entries(cas)) {
      const e = await refus(service(base({ detail })).executer(ECRAN, VENDU));
      assert.deepEqual([e.statut, e.code, e.message], [statut, detail, phrase]);
      assert.ok(MIGRATION.includes(`detail = '${detail}'`), `la base le lève : ${detail}`);
    }
  });
  test('RC-P3 base sans 187 : « pas encore installé », pour les deux gestes', async () => {
    for (const [qui, d] of [[ECRAN, VENDU], [ECRAN_ADMIN, MODE]]) {
      const b = base({ installe: false });
      const e = await refus(service(b).executer(qui, d));
      assert.equal(e.message, MESSAGE_RENTABILITE_PAS_INSTALLEE);
      assert.equal(b.appels().length, 0);
    }
  });

  test('RC-P1 le mode : l’administrateur seul, à l’écran ; tout autre est refusé AVANT la base', async () => {
    const b = base();
    const interdits = [[ECRAN, 'mode_rentabilite_reserve'], [{ voie: 'n8n' }, 'reglage_par_ecran'], ...['assistant', 'assistant_claude', 'assistant_chatgpt'].map((voie) => [{ voie, email: ADMIN }, 'reglage_par_ecran'])];
    for (const [qui, code] of interdits) {
      const e = await refus(service(b).executer(qui, MODE));
      assert.deepEqual([e.statut, e.code, e.message], [403, code, MESSAGE_MODE_RENTABILITE_RESERVE], qui.voie);
    }
    assert.equal((await refus(service(b, []).executer(ECRAN_ADMIN, MODE))).code, 'mode_rentabilite_reserve', 'liste vide : personne');
    assert.equal(b.ouvertures.n, 0);
    assert.deepEqual(await service(b).executer(ECRAN_ADMIN, MODE), { ok: true, id: ID });
    assert.ok(b.appels()[0].valeurs.includes('relie') && b.appels()[0].valeurs.includes('2026-12-24') && b.appels()[0].valeurs.includes(ADMIN));
  });
  test('RC-P1 mode hors liste, date absente ou impossible : refusés avant la base, avec leur phrase', async () => {
    const b = base();
    for (const mode of ['autre', null, undefined, 1]) assert.deepEqual(((e) => [e.statut, e.code, e.message])(await refus(service(b).executer(ECRAN_ADMIN, { ...MODE, mode }))), [400, 'mode_inconnu', 'Mode inconnu : autonome ou relie.']);
    for (const depuis_le of [null, undefined, '2026-02-31', 'demain']) {
      assert.deepEqual(((e) => [e.statut, e.code, e.message])(await refus(service(b).executer(ECRAN_ADMIN, { ...MODE, depuis_le }))), [400, 'date_mode_obligatoire', 'Choisis la date à partir de laquelle le mode vaut.']);
    }
    assert.equal(b.ouvertures.n, 0);
  });

  test('S1 lectures : l’écran seulement, jamais n8n ni l’assistant ; les tables par aucune voie', () => {
    for (const vue of ['v_chantiers_vendu', 'v_chantiers_vendus_historique', 'v_rentabilite_chantiers']) {
      assert.ok(LECTURES_NAVIGATEUR.includes(vue) && LECTURES_INTERDITES_N8N.includes(vue) && !LECTURES_ASSISTANT.includes(vue), vue);
    }
    for (const table of ['chantiers_vendus', 'rentabilite_modes']) assert.ok(!LECTURES_NAVIGATEUR.includes(table) && !LECTURES_ASSISTANT.includes(table) && LECTURES_INTERDITES_N8N.includes(table), table);
    assert.ok(RPC_NAVIGATEUR.includes('rentabilite_factures_chantier'));
    for (const f of ['rentabilite_factures_chantier', 'changer_vendu_chantier', 'regler_mode_rentabilite']) assert.ok(RPC_INTERDITES_N8N.includes(f) && !RPC_PERMISES_N8N.includes(f), f);
    for (const a of ['changer_vendu_chantier', 'regler_mode_rentabilite']) assert.ok(!RPC_NAVIGATEUR.includes(a) && ACTIONS_ACHATSBASE_A_BLANC.includes(a) && ACTIONS_PORTE_SEULEMENT.includes(a), a);
  });
});

describe('210 les parts et le statut d’un chantier', () => {
  test('A-9 la fonction des parts et la vue du statut : ouvertes à l’écran, jamais à n8n ni à l’assistant', () => {
    assert.ok(RPC_NAVIGATEUR.includes('rentabilite_parts_chantier') && RPC_INTERDITES_N8N.includes('rentabilite_parts_chantier') && !RPC_PERMISES_N8N.includes('rentabilite_parts_chantier'));
    assert.ok(LECTURES_NAVIGATEUR.includes('v_chantiers_statut') && LECTURES_INTERDITES_N8N.includes('v_chantiers_statut') && !LECTURES_ASSISTANT.includes('v_chantiers_statut'));
  });
  test('A-14 modifier_chantier : le refus du statut rend 409 et la même phrase, par l’écran, les assistants et n8n', () => {
    assert.equal(MESSAGE_CHANTIER_STATUT_RELIE, 'Le statut vient du logiciel de chantier : il se change là-bas.');
    const e = traduireErreurAchats(Object.assign(new Error('texte interne de pg'), { code: 'P0001', detail: 'chantier_statut_relie' }), 'modifier_chantier');
    assert.deepEqual([e.statut, e.code, e.message], [409, 'chantier_statut_relie', MESSAGE_CHANTIER_STATUT_RELIE]);
    assert.ok(readFileSync(new URL('../outils/base/migrations/210_parts_et_statut_chantier.sql', import.meta.url), 'utf8').includes("detail = 'chantier_statut_relie'"), 'la base le lève');
  });
});
