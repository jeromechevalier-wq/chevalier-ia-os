// PR A6 (28/11/2026) : l'archivage d'une facture d'achat passe par UNE porte, commune à l'écran, au MCP et à n8n (route POST /action/<nom> de basePorte,
// service functions/src/base/achats-base.js). Faux `pg` en mémoire, faux vérificateur de jeton : aucune base réelle, aucun réseau. Adresses en exemple.fr / exemple.test.
// Le vrai PostgreSQL (règles de la base, qui et par où réellement écrits) : outils/base/tester-porte.mjs.
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { creerGestionnaireBasePorte, validerConfiguration, ConfigurationAbsente, RPC_INTERDITES_N8N } from '../functions/src/base/porte-base.js';
import { analyserRoute, SQL_CATALOGUE_RELATIONS, SQL_CATALOGUE_FONCTIONS } from '../functions/src/base/porte-requetes.js';
import {
  creerServiceAchatsBase, ligneDeJournalAchatsBase, ACTIONS_ACHATSBASE, DETAILS_REFUS, MESSAGE_A_VALIDER, MESSAGE_DEJA_ARCHIVEE, MESSAGE_PAS_ARCHIVEE, MESSAGE_INTROUVABLE,
  MESSAGE_REFUS_BASE, MESSAGE_ACCES_REFUSE,
} from '../functions/src/base/achats-base.js';
import { ErreurConnexionBase } from '../functions/src/base/cloudsql.js';

const ESPACE = 'espace-essai';
const ORIGINE = 'https://site-essai.web.app';
const CLE_N8N = 'n'.repeat(64);
const CONFIG = validerConfiguration(JSON.stringify({
  instance: 'projet-essai:europe-west9:base', base: 'achats', utilisateur: 'porte_fn', mot_de_passe: 'mdp-essai', espace: ESPACE,
  bucket: 'reserve-essai', cle_liens: 'k'.repeat(48), origines: [ORIGINE],
}));
const F = '00000000-0000-4000-8000-000000000001';
const FONCTIONS = [
  { nom: 'archiver_facture', ensemble: false, composite: false, vide: true, noms: ['p_facture_id', 'p_qui', 'p_qui_id'], modes: [], types: ['uuid', 'text', 'uuid'] },
  { nom: 'desarchiver_facture', ensemble: false, composite: false, vide: true, noms: ['p_facture_id', 'p_qui', 'p_qui_id'], modes: [], types: ['uuid', 'text', 'uuid'] },
  { nom: 'demander_ticket_n8n', ensemble: false, composite: false, vide: false, noms: ['p_usage'], modes: [], types: ['text'] },
];
const erreurPg = (detail, message = 'texte interne de pg : facture 1234 secrète') => Object.assign(new Error(message), { code: 'P0001', detail });

/** Faux `pg` : note chaque requête ; `repondre(sql, valeurs)` rend { rows } ou lève. */
function fausseBase(repondre = () => ({ rows: [] })) {
  const journal = [];
  const ouvertures = { n: 0 };
  const ouvrir = async () => {
    ouvertures.n += 1;
    return {
      async interroger(sql, valeurs) {
        journal.push({ sql, valeurs });
        if (sql === SQL_CATALOGUE_RELATIONS) return { rows: [] };
        if (sql === SQL_CATALOGUE_FONCTIONS) return { rows: FONCTIONS };
        if (/^(begin|commit|rollback|set local role)/.test(sql) || sql.startsWith("select set_config('app.espace_id'")) return { rows: [] };
        return repondre(sql, valeurs);
      },
      liberer() {},
    };
  };
  const reglages = () => journal.find((j) => j.sql.startsWith("select set_config('app.espace_id'"))?.valeurs ?? null;
  return { ouvrir, journal, ouvertures, sqls: () => journal.map((j) => j.sql), reglages, appels: () => journal.filter((j) => /"(des)?archiver_facture"/.test(j.sql)) };
}

const JETONS = {
  bon: { email: 'Lea@Exemple.fr', email_verified: true, role: 'authenticated', espace_base: ESPACE },
  autreEspace: { email: 'lea@exemple.fr', email_verified: true, role: 'authenticated', espace_base: 'autre-espace' },
};

function monter({ base = fausseBase(), comptes = ['lea@exemple.fr'], config = async () => CONFIG, sansService = false } = {}) {
  const evenements = [];
  const evenementsService = [];
  const service = creerServiceAchatsBase({ lireConfiguration: config, ouvrirConnexion: base.ouvrir, estCompteAutorise: async (e) => comptes.includes(e), journal: (e) => evenementsService.push(e) });
  const gestionnaire = creerGestionnaireBasePorte({
    lireConfiguration: config,
    lireCleN8n: async () => CLE_N8N,
    verifierJeton: async (j) => { if (!JETONS[j]) throw new Error('jeton invalide'); return JETONS[j]; },
    estCompteAutorise: async (email) => comptes.includes(email),
    ouvrirConnexion: base.ouvrir,
    originesParDefaut: () => [ORIGINE],
    stockage: {},
    serviceAchats: sansService ? null : service,
    journal: (e) => evenements.push(e),
  });
  return { gestionnaire, service, base, evenements, evenementsService };
}

async function appeler(p, methode, url, { entetes = {}, corps } = {}) {
  const h = Object.fromEntries(Object.entries(entetes).map(([k, v]) => [k.toLowerCase(), v]));
  const res = {
    statut: null, entetes: {}, corps: undefined,
    status(s) { this.statut = s; return this; },
    set(k, v) { if (typeof k === 'object') Object.assign(this.entetes, k); else this.entetes[k] = v; return this; },
    send(b) { this.corps = b; return this; },
    end() { return this; },
    json() { return JSON.parse(this.corps); },
  };
  await p.gestionnaire({ method: methode, originalUrl: url, url, headers: h, body: corps, get: (n) => h[n.toLowerCase()] }, res);
  return res;
}
const NAV = { Authorization: 'Bearer bon', Origin: ORIGINE };
const N8N = { 'X-Porte-Cle': CLE_N8N };

describe('A6 route /action de la porte (écran et n8n)', () => {
  test('A6-1 écran : archiver par la porte, la personne = l’e-mail VÉRIFIÉ du jeton (p_qui et app.utilisateur), par où = ecran, rôle porte, réponse { ok: true }', async () => {
    const p = monter();
    const r = await appeler(p, 'POST', '/action/archiver_facture', { entetes: NAV, corps: { facture_id: F } });
    assert.equal(r.statut, 200, r.corps);
    assert.deepEqual(r.json(), { ok: true });
    const s = p.base.sqls();
    assert.equal(s[0], 'begin');
    assert.equal(s[1], 'set local role porte');
    assert.deepEqual([p.base.reglages()[0], p.base.reglages()[1], p.base.reglages()[4]], [ESPACE, 'lea@exemple.fr', 'ecran']);
    const [appel] = p.base.appels();
    assert.match(appel.sql, /^select public\."archiver_facture"\("p_facture_id" => \$1::uuid, "p_qui" => \$2::text\)$/);
    assert.deepEqual(appel.valeurs, [F, 'lea@exemple.fr']);
    assert.equal(s.at(-1), 'commit');
  });

  test('A6-3 n8n : POST /action/archiver_facture avec X-Porte-Cle → qui = « n8n », par où = n8n, rôle robot_reflets ; l’ancien appel RPC reste ouvert cette nuit', async () => {
    const p = monter();
    const r = await appeler(p, 'POST', '/action/archiver_facture', { entetes: N8N, corps: { facture_id: F } });
    assert.equal(r.statut, 200, r.corps);
    assert.equal(p.base.sqls()[1], 'set local role robot_reflets');
    assert.deepEqual([p.base.reglages()[1], p.base.reglages()[4]], ['n8n', 'n8n']);
    assert.deepEqual(p.base.appels()[0].valeurs, [F, 'n8n']);
    // Correction Fable 1 : l'ancienne voie (RPC directe par n8n) n'est PAS fermée dans cette PR (PR séparée, après le changement de n8n).
    assert.ok(!RPC_INTERDITES_N8N.includes('archiver_facture') && !RPC_INTERDITES_N8N.includes('desarchiver_facture'));
    const p2 = monter();
    const ancien = await appeler(p2, 'POST', '/rest/v1/rpc/desarchiver_facture', { entetes: N8N, corps: { p_facture_id: F, p_qui: 'n8n' } });
    assert.equal(ancien.statut, 200, ancien.corps);
  });

  test('A6-4 refus de la BASE traduits par leur code : « à valider », déjà archivée, pas archivée, introuvable (autre espace aussi) ; jamais le texte de pg', async () => {
    const cas = [
      ['archiver_facture', 'archivage_facture_non_decidee', 409, MESSAGE_A_VALIDER],
      ['archiver_facture', 'archivage_deja_fait', 409, MESSAGE_DEJA_ARCHIVEE],
      ['desarchiver_facture', 'facture_non_archivee', 409, MESSAGE_PAS_ARCHIVEE],
      ['archiver_facture', 'facture_introuvable', 404, MESSAGE_INTROUVABLE],
      ['desarchiver_facture', 'autre_chose_inconnue', 400, MESSAGE_REFUS_BASE],
    ];
    for (const [action, detail, statut, message] of cas) {
      const base = fausseBase((sql) => { if (sql.includes(`"${action}"`)) throw erreurPg(detail); return { rows: [] }; });
      const p = monter({ base });
      const r = await appeler(p, 'POST', `/action/${action}`, { entetes: NAV, corps: { facture_id: F } });
      assert.equal(r.statut, statut, detail);
      assert.equal(r.json().message, message, detail);
      assert.equal(r.json().code, Object.hasOwn(DETAILS_REFUS, detail) ? detail : 'refus_base');
      assert.ok(!r.corps.includes('pg') && !r.corps.includes('1234'), r.corps);
      assert.ok(base.sqls().includes('rollback'), 'transaction annulée');
      assert.ok(!base.sqls().includes('commit'));
    }
    // Les deux messages repris de l'assistant (mêmes mots qu'avant).
    assert.equal(MESSAGE_A_VALIDER, 'Une facture « à valider » ne s\'archive pas : accepte-la ou refuse-la d\'abord.');
    assert.equal(MESSAGE_DEJA_ARCHIVEE, 'Cette facture est déjà archivée.');
    // Autres erreurs : base injoignable → 503 sans détail ; erreur inconnue → 500, message fixe.
    const coupee = monter({ base: fausseBase(() => { throw new ErreurConnexionBase('x', 'connexion'); }) });
    const r1 = await appeler(coupee, 'POST', '/action/archiver_facture', { entetes: NAV, corps: { facture_id: F } });
    assert.equal(r1.statut, 503);
    const bizarre = monter({ base: fausseBase(() => { throw Object.assign(new Error('relation "x" secret'), { code: 'XX000' }); }) });
    const r2 = await appeler(bizarre, 'POST', '/action/archiver_facture', { entetes: NAV, corps: { facture_id: F } });
    assert.equal(r2.statut, 500);
    assert.ok(!r2.corps.includes('secret'));
  });

  test('A6-5 désarchiver : même route, même personne, même par où', async () => {
    const p = monter();
    const r = await appeler(p, 'POST', '/action/desarchiver_facture', { entetes: NAV, corps: { facture_id: F } });
    assert.equal(r.statut, 200);
    assert.deepEqual(p.base.appels()[0].valeurs, [F, 'lea@exemple.fr']);
    assert.equal(p.base.reglages()[4], 'ecran');
  });

  test('A6-7 refusés AVANT d’ouvrir la base : action hors liste, GET, demande sans facture_id ou mal formée, clé en trop (p_qui, qui, espace_id), corps tableau, porte sans service, compte non autorisé, jeton d’un autre espace', async () => {
    const cas = [
      ['POST', '/action/supprimer_facture', NAV, { facture_id: F }, 404],
      ['POST', '/action/poser_socle', N8N, {}, 404],
      ['GET', '/action/archiver_facture', NAV, undefined, 405],
      ['PATCH', '/action/archiver_facture', N8N, { facture_id: F }, 405],
      ['POST', '/action/archiver_facture', NAV, {}, 400],
      ['POST', '/action/archiver_facture', NAV, { facture_id: 'pas-un-uuid' }, 400],
      ['POST', '/action/archiver_facture', NAV, { facture_id: 42 }, 400],
      ['POST', '/action/archiver_facture', NAV, { facture_id: F, p_qui: 'pirate@exemple.fr' }, 400],
      ['POST', '/action/archiver_facture', N8N, { facture_id: F, qui: 'pirate@exemple.fr' }, 400],
      ['POST', '/action/archiver_facture', NAV, { facture_id: F, espace_id: 'autre-espace' }, 400],
      ['POST', '/action/archiver_facture', NAV, [{ facture_id: F }], 400],
      ['POST', '/action/archiver_facture', { Authorization: 'Bearer autreEspace' }, { facture_id: F }, 403],
      ['POST', '/action/archiver_facture', {}, { facture_id: F }, 401],
      ['POST', '/action/archiver_facture/en_trop', NAV, { facture_id: F }, 404],
      ['POST', '/action/Archiver', NAV, { facture_id: F }, 404],
    ];
    for (const [methode, url, entetes, corps, statut] of cas) {
      const p = monter();
      const r = await appeler(p, methode, url, { entetes, corps });
      assert.equal(r.statut, statut, `${methode} ${url} ${JSON.stringify(corps)}`);
      assert.equal(p.base.ouvertures.n, 0, `${methode} ${url} : base jamais ouverte`);
    }
    const nonAutorise = monter({ comptes: [] });
    assert.equal((await appeler(nonAutorise, 'POST', '/action/archiver_facture', { entetes: NAV, corps: { facture_id: F } })).statut, 403);
    assert.equal(nonAutorise.base.ouvertures.n, 0);
    const sans = monter({ sansService: true });
    assert.equal((await appeler(sans, 'POST', '/action/archiver_facture', { entetes: NAV, corps: { facture_id: F } })).statut, 404);
    assert.equal(sans.base.ouvertures.n, 0);
    // La route : un nom simple seulement.
    assert.deepEqual(analyserRoute('POST', '/action/archiver_facture'), { type: 'action', nom: 'archiver_facture' });
    assert.deepEqual(analyserRoute('POST', '/basePorte/action/desarchiver_facture'), { type: 'action', nom: 'desarchiver_facture' });
    for (const c of ['/action', '/action/', '/action/a-b', '/action/x/y', `/action/${'a'.repeat(61)}`]) assert.deepEqual(analyserRoute('POST', c), { type: 'inconnu' }, c);
    assert.deepEqual([...ACTIONS_ACHATSBASE], ['archiver_facture', 'desarchiver_facture'], 'liste fermée : ajouter une action = une ligne + ses tests');
  });

  test('A6-7b porte pas branchée (secret absent) → 503 « pas branchée », rien n’est ouvert', async () => {
    const p = monter({ config: async () => { throw new ConfigurationAbsente('secret introuvable'); } });
    const r = await appeler(p, 'POST', '/action/archiver_facture', { entetes: NAV, corps: { facture_id: F } });
    assert.equal(r.statut, 503);
    assert.equal(p.base.ouvertures.n, 0);
  });

  test('A6-10 journaux : ni e-mail, ni identifiant de facture, ni message de pg', async () => {
    const base = fausseBase((sql) => { if (sql.includes('"archiver_facture"')) throw erreurPg('archivage_deja_fait'); return { rows: [] }; });
    const p = monter({ base });
    await appeler(p, 'POST', '/action/archiver_facture', { entetes: NAV, corps: { facture_id: F } });
    await appeler(p, 'POST', '/action/archiver_facture', { entetes: N8N, corps: { facture_id: F, qui: 'pirate@exemple.fr' } });
    const p2 = monter();
    await appeler(p2, 'POST', '/action/desarchiver_facture', { entetes: NAV, corps: { facture_id: F } });
    const lignes = [...p.evenementsService, ...p2.evenementsService].map(ligneDeJournalAchatsBase).join('\n') + JSON.stringify([...p.evenements, ...p2.evenements]);
    assert.ok(p.evenementsService.length >= 2 && p2.evenementsService.length === 1, 'chaque appel est journalisé');
    assert.deepEqual(Object.keys(JSON.parse(ligneDeJournalAchatsBase({ action: 'archiver_facture', statut: 'ok', dureeMs: 3, email: 'lea@exemple.fr', facture_id: F }))).sort(), ['action', 'dureeMs', 'message', 'severity', 'statut']);
    for (const interdit of ['exemple.fr', F, '00000000', 'pg', '1234', 'secrète']) assert.ok(!lignes.includes(interdit), `${interdit} dans le journal`);
    assert.match(lignes, /archivage_deja_fait/);
  });
});

describe('A6 service des Achats : voies d’assistant (appelées dans le processus du serveur MCP, jamais par HTTP)', () => {
  test('A6-2 assistant : par où = assistant:claude, assistant:chatgpt ou assistant ; la personne = l’e-mail de la connexion ; rôle porte', async () => {
    for (const [voie, parOu] of [['assistant_claude', 'assistant:claude'], ['assistant_chatgpt', 'assistant:chatgpt'], ['assistant', 'assistant']]) {
      const base = fausseBase();
      const s = creerServiceAchatsBase({ lireConfiguration: async () => CONFIG, ouvrirConnexion: base.ouvrir, estCompteAutorise: async (e) => e === 'lea@exemple.fr' });
      assert.deepEqual(await s.executer({ voie, email: ' Lea@Exemple.fr ' }, { action: 'archiver_facture', facture_id: F }), { ok: true });
      assert.equal(base.sqls()[1], 'set local role porte');
      assert.deepEqual([base.reglages()[1], base.reglages()[4]], ['lea@exemple.fr', parOu], voie);
      assert.deepEqual(base.appels()[0].valeurs, [F, 'lea@exemple.fr']);
    }
  });

  test('A6-2b assistant SANS compte autorisé (ou sans contrôle injecté, ou contrôle en panne) : refusé avant d’ouvrir la base, plafond non consommé ; voie inconnue refusée', async () => {
    for (const estCompteAutorise of [async () => false, null, async () => { throw new Error('panne'); }]) {
      const base = fausseBase();
      let reserve = 0;
      const s = creerServiceAchatsBase({ lireConfiguration: async () => CONFIG, ouvrirConnexion: base.ouvrir, estCompteAutorise });
      await assert.rejects(s.executer({ voie: 'assistant_claude', email: 'lea@exemple.fr', avantEcriture: async () => { reserve += 1; } }, { action: 'archiver_facture', facture_id: F }), { statut: 403, message: MESSAGE_ACCES_REFUSE });
      assert.equal(base.ouvertures.n, 0);
      assert.equal(reserve, 0);
    }
    const base = fausseBase();
    const s = creerServiceAchatsBase({ lireConfiguration: async () => CONFIG, ouvrirConnexion: base.ouvrir, estCompteAutorise: async () => true });
    for (const voie of ['robot', 'porte', undefined, 'ecran']) await assert.rejects(s.executer({ voie, email: 'lea@exemple.fr' }, { action: 'archiver_facture', facture_id: F }), { code: 'voie_refusee' }, String(voie));
    await assert.rejects(s.executer({ voie: 'navigateur', email: '' }, { action: 'archiver_facture', facture_id: F }), { code: 'acces_refuse' });
    assert.equal(base.ouvertures.n, 0);
    // Le plafond de l'assistant est réservé APRÈS les contrôles, AVANT d'ouvrir la base ; une erreur du plafond remonte telle quelle.
    const ordre = [];
    const b2 = fausseBase(() => { ordre.push('base'); return { rows: [] }; });
    const s2 = creerServiceAchatsBase({ lireConfiguration: async () => CONFIG, ouvrirConnexion: b2.ouvrir, estCompteAutorise: async () => true });
    await s2.executer({ voie: 'assistant', email: 'lea@exemple.fr', avantEcriture: async () => { ordre.push('plafond'); } }, { action: 'archiver_facture', facture_id: F });
    assert.deepEqual(ordre, ['plafond', 'base']);
    const limite = Object.assign(new Error('Plafond'), { name: 'ErreurLimite' });
    await assert.rejects(s2.executer({ voie: 'assistant', email: 'lea@exemple.fr', avantEcriture: async () => { throw limite; } }, { action: 'archiver_facture', facture_id: F }), { name: 'ErreurLimite' });
  });

  test('A6-8b branchement : basePorte reçoit le service des Achats ; aucune nouvelle fonction exportée ; le service n’importe ni pg ni le connecteur', () => {
    const index = readFileSync(new URL('../functions/src/index.js', import.meta.url), 'utf8');
    assert.match(index, /serviceAchats: serviceAchatsPorte/);
    assert.match(index, /creerServiceAchatsBase\(/);
    assert.ok(!/export const achats/i.test(index), 'aucune nouvelle entrée publique');
    const code = readFileSync(new URL('../functions/src/base/achats-base.js', import.meta.url), 'utf8').replace(/\/\/.*$/gm, '');
    assert.ok(!/cloud-sql-connector|from ['"]pg['"]/.test(code));
    assert.ok(!/webhook|demander_ticket/i.test(code), 'plus de ticket ni de webhook pour archiver');
  });
});
