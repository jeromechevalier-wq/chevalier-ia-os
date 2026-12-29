// L3-B : les six actions `tiers_` à la porte, la voie `robot_tiers` et le refus « mode relié » de creer_chantier. Sans réseau : faux fetch, fausse base, faux jeton. Numéros du brief.
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { creerGestionnaireBasePorte, ROLES, PAR_OU, LECTURES_NAVIGATEUR, LECTURES_ASSISTANT, LECTURES_INTERDITES_N8N, RPC_INTERDITES_N8N } from '../functions/src/base/porte-base.js';
import { MESSAGE_CHANTIER_MODE_RELIE, reponseErreur, SQL_CATALOGUE_RELATIONS, SQL_CATALOGUE_FONCTIONS } from '../functions/src/base/porte-requetes.js';
import { creerServiceAchatsBase } from '../functions/src/base/achats-base.js';
import { ACTIONS_TIERS, MESSAGE_TIERS_PAS_INSTALLE, MESSAGE_COPIE_EN_COURS, PHRASE_HEURES_CETTE_NUIT } from '../functions/src/base/tiers-copie.js';
import { CONFIG, CLE, ECRAN, fausseBase, fauxLogiciel, chantierTiers, service, refus } from './_faux-tiers.js';

const ORIGINE = 'https://site-essai.web.app';
const CLE_N8N = 'n'.repeat(64);
const NAV = { authorization: 'Bearer bon', origin: ORIGINE };

function porte(t) {
  const base = t.base;
  const g = creerGestionnaireBasePorte({
    lireConfiguration: async () => CONFIG, lireCleN8n: async () => CLE_N8N,
    verifierJeton: async () => ({ email: 'lea@exemple.fr', email_verified: true, role: 'authenticated', espace_base: CONFIG.espace }),
    estCompteAutorise: async () => true, ouvrirConnexion: base.ouvrir, originesParDefaut: () => [ORIGINE], stockage: {}, servicesEcran: [t.s],
  });
  return async (methode, url, entetes, corps) => {
    const res = { statut: null, corps: undefined, status(s) { this.statut = s; return this; }, set() { return this; }, send(b) { this.corps = b; return this; }, end() { return this; } };
    await g({ method: methode, originalUrl: url, url, headers: entetes, body: corps, get: (n) => entetes[n.toLowerCase()] }, res);
    return res;
  };
}

describe('L3-B23 la voie du robot', () => {
  test('ROLES et PAR_OU portent robot_tiers ; identifier ne la rend jamais', () => {
    assert.equal(ROLES.robot_tiers, 'robot_tiers');
    assert.equal(PAR_OU.robot_tiers, 'robot:tiers');
    const src = readFileSync(new URL('../functions/src/base/porte-base.js', import.meta.url), 'utf8');
    assert.doesNotMatch(src.slice(src.indexOf('async function identifier('), src.indexOf('/** Ce que chaque voie a le droit de faire')), /robot_tiers/);
  });
  test('les lectures ouvertes à l’écran, fermées à n8n ; à l’assistant seulement les tâches ; la copie de nuit est déclarée à 1 h 23', () => {
    for (const v of ['v_chantiers_a_relier', 'v_chantiers_tiers', 'v_rentabilite_heures', 'v_taches_tiers']) {
      assert.ok(LECTURES_NAVIGATEUR.includes(v) && LECTURES_INTERDITES_N8N.includes(v), v);
      assert.equal(LECTURES_ASSISTANT.includes(v), v === 'v_taches_tiers', v);   // L5-B : la tâche d'une facture par l'assistant
    }
    for (const v of ['v_heures']) assert.ok(!LECTURES_NAVIGATEUR.includes(v), v);
    assert.ok(RPC_INTERDITES_N8N.includes('relier_chantier_tiers') && RPC_INTERDITES_N8N.includes('delier_chantier_tiers'));
    assert.match(readFileSync(new URL('../functions/src/index.js', import.meta.url), 'utf8'), /rentabiliteCopieNuit = onSchedule\(\s*\{ region: 'europe-west9', schedule: '23 1 \* \* \*', timeZone: 'Europe\/Paris'/);
  });
});

describe('L3-B13 qui peut quoi', () => {
  test('n8n est refusé sur les six actions avant la base ; un assistant aussi', async () => {
    const t = service();
    const p = porte(t);
    for (const action of ACTIONS_TIERS) {
      assert.equal((await p('POST', `/action/${action}`, { 'x-porte-cle': CLE_N8N }, {})).statut, 403, action);
      for (const voie of ['n8n', 'assistant', 'assistant_claude', 'assistant_chatgpt']) assert.equal((await refus(t.s.executer({ voie, email: 'lea@exemple.fr' }, { action })))?.statut, 403, `${voie} ${action}`);
    }
    assert.equal(t.base.journal.length, 0);
  });
  test('tiers_etat ne rend jamais le contenu du secret', async () => {
    const t = service();
    const r = await porte(t)('POST', '/action/tiers_etat', NAV, {});
    assert.equal(r.statut, 200);
    assert.deepEqual(JSON.parse(r.corps), { cle_posee: true, connecteur: 'chantier_cle', reglage_illisible: false, connexion: { etat: 'jamais' }, ok: true });
    assert.ok(!r.corps.includes(CLE) && !r.corps.includes('logiciel.exemple'));
  });
  test('tiers_echanges, v_tiers_echanges et v_tiers_connexion : 403 en lecture directe, pour l’écran et n8n', async () => {
    const t = service();
    const p = porte(t);
    for (const nom of ['tiers_echanges', 'v_tiers_echanges', 'v_tiers_connexion']) {
      for (const entetes of [NAV, { 'x-porte-cle': CLE_N8N }]) assert.equal((await p('GET', `/rest/v1/${nom}`, entetes)).statut, 403, nom);
    }
    assert.equal(t.base.journal.length, 0);
  });
  test('module éteint : 404 ; compte non autorisé : 403', async () => {
    assert.equal((await refus(service({ modules: ['achats'] }).s.executer(ECRAN, { action: 'tiers_etat' }))).statut, 404);
    assert.equal((await refus(service({ comptes: [] }).s.executer(ECRAN, { action: 'tiers_etat' }))).statut, 403);
  });
  test('l’historique : 50 par page, avant et problemes en paramètres, une phrase en français', async () => {
    const t = service();
    const r = await t.s.executer(ECRAN, { action: 'tiers_historique', avant: 12, problemes: true });
    assert.deepEqual(t.base.journal.find((j) => j.sql.includes('v_tiers_echanges')).valeurs, [12, true, 50]);
    assert.equal(r.lignes[0].phrase, 'Le logiciel de chantier ne répond pas.');
    assert.equal((await refus(t.s.executer(ECRAN, { action: 'tiers_historique', avant: 'x' }))).statut, 400);
  });
});

describe('L3-B12 et B19 tester, mettre à jour, relier', () => {
  test('B19 mettre à jour : écrit sous robot_tiers, avec la personne vérifiée ; un e-mail du corps est ignoré ; sans première copie, pas d’heures', async () => {
    const t = service({ logiciel: fauxLogiciel({ chantiers: [chantierTiers('c1')] }) });
    const r = await t.s.executer(ECRAN, { action: 'tiers_mettre_a_jour', qui: 'intrus@exemple.fr', email: 'intrus@exemple.fr' });
    assert.equal(r.phrase, PHRASE_HEURES_CETTE_NUIT);
    assert.equal(r.resultat, 'reussi');
    assert.ok(t.base.roles.every((x) => x === 'robot_tiers'));
    assert.deepEqual([t.base.echanges[0].genre, t.base.echanges[0].lance_par, t.base.echanges[0].qui], ['mise_a_jour', 'personne', 'lea@exemple.fr']);
    assert.ok(t.logiciel.appels.every((a) => a.nom !== 'get-lignes-heures'));
  });
  test('B12 pendant une copie en cours : 409 et la phrase, aucun appel', async () => {
    const t = service({ base: fausseBase({ erreur: (sql) => (sql.includes('tiers_commencer_echange') ? Object.assign(new Error('x'), { code: 'P0001', detail: 'copie_en_cours' }) : null) }) });
    const e = await refus(t.s.executer(ECRAN, { action: 'tiers_mettre_a_jour' }));
    assert.deepEqual([e.statut, e.message, t.logiciel.appels.length], [409, MESSAGE_COPIE_EN_COURS, 0]);
  });
  test('tester : un seul appel, une ligne « connexion », puis refus pendant 10 secondes', async () => {
    const t = service({ logiciel: fauxLogiciel({ chantiers: [chantierTiers('c1')] }) });
    assert.deepEqual(await t.s.executer(ECRAN, { action: 'tiers_tester_connexion' }), { reussi: true, raison: null, phrase: null });
    assert.equal(t.logiciel.appels.length, 1);
    assert.deepEqual([t.base.echanges[0].genre, t.base.echanges[0].resultat], ['connexion', 'reussi']);
    assert.equal((await refus(t.s.executer(ECRAN, { action: 'tiers_tester_connexion' }))).statut, 429);
  });
  test('sans clé : refus « aucune clé », rien n’est écrit', async () => {
    const t = service({ secret: null });
    assert.equal((await refus(t.s.executer(ECRAN, { action: 'tiers_tester_connexion' }))).code, 'cle_absente');
    assert.equal(t.base.journal.length, 0);
  });
  test('relier et « créer ici » : sous la voie de l’écran, avec l’e-mail vérifié', async () => {
    const t = service();
    const id = '00000000-0000-4000-8000-000000000001';
    await t.s.executer(ECRAN, { action: 'tiers_relier_chantier', ref: 'c1', chantier_id: id });
    await t.s.executer(ECRAN, { action: 'tiers_relier_chantier', ref: 'c2', creer: true });
    await t.s.executer(ECRAN, { action: 'tiers_delier_chantier', ref: 'c1' });
    assert.deepEqual(t.base.journal.filter((j) => j.sql.includes('lier_chantier_tiers')).map((j) => j.valeurs), [['c1', id, 'lea@exemple.fr'], ['c2', 'creer', 'lea@exemple.fr'], ['c1', 'lea@exemple.fr']]);
    assert.ok(t.base.roles.every((x) => x === 'porte'));
    assert.equal((await refus(t.s.executer(ECRAN, { action: 'tiers_relier_chantier', ref: 'c1' }))).statut, 400);
  });
});

describe('L3-B14 et B22 sans 207', () => {
  for (const code of ['42P01', '42704', '22023']) {
    test(`${code} : « pas encore installé » aux actions`, async () => {
      const t = service({ base: fausseBase({ erreur: (sql) => (sql.includes('v_tiers') || sql.startsWith('set local role') ? Object.assign(new Error('x'), { code }) : null) }) });
      for (const action of ['tiers_etat', 'tiers_tester_connexion', 'tiers_mettre_a_jour']) {
        const e = await refus(t.s.executer(ECRAN, { action }));
        assert.equal(e.message, MESSAGE_TIERS_PAS_INSTALLE, action);
      }
      assert.equal(t.logiciel.appels.length, 0);
    });
  }
});

describe('L3-B21 en mode relié, la base refuse creer_chantier', () => {
  const erreur = () => Object.assign(new Error('Les chantiers viennent du logiciel de chantier'), { code: 'P0001', detail: 'chantier_mode_relie' });
  test('/rpc (n8n) : 409 et la phrase', () => {
    const r = reponseErreur(erreur());
    assert.deepEqual([r.statut, r.corps.message], [409, MESSAGE_CHANTIER_MODE_RELIE]);
  });
  test('l’action creer_chantier : 409 et la phrase, pour l’écran, l’assistant et n8n', async () => {
    const ouvrir = async () => ({
      async interroger(sql) {
        if (sql === SQL_CATALOGUE_RELATIONS) return { rows: [] };
        if (sql === SQL_CATALOGUE_FONCTIONS) return { rows: [{ nom: 'creer_chantier', ensemble: false, composite: false, vide: false, noms: ['p_nom', 'p_code', 'p_client', 'p_adresse', 'p_budget_ht', 'p_statut', 'p_date_debut', 'p_date_fin_prevue', 'p_qui'], modes: [], types: ['text', 'text', 'text', 'text', 'numeric', 'text', 'date', 'date', 'text'] }] };
        if (/"creer_chantier"/.test(sql)) throw erreur();
        return { rows: [] };
      },
      liberer() {},
    });
    const s = creerServiceAchatsBase({ lireConfiguration: async () => CONFIG, ouvrirConnexion: ouvrir, estCompteAutorise: async () => true });
    for (const voie of ['navigateur', 'assistant', 'n8n']) {
      const e = await refus(s.executer({ voie, email: 'lea@exemple.fr' }, { action: 'creer_chantier', nom: 'Essai' }));
      assert.deepEqual([e?.statut, e?.message], [409, MESSAGE_CHANTIER_MODE_RELIE], voie);
    }
  });
});
