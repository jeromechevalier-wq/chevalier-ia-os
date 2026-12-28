// Porte de la base (basePorte, 26/11/2026) : contrôles de l'appelant, transaction, écritures, stockage et liens signés (functions/src/base/porte-base.js),
// avec un faux `pg`, un faux stockage et un faux vérificateur de jeton Firebase. Aussi : le connecteur Cloud SQL (base/cloudsql.js) avec de faux paquets,
// et le branchement dans functions/src/index.js (aucun secret lié au déploiement).
import { creerServiceEcheances } from '../functions/src/base/echeances-base.js';
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { EventEmitter } from 'node:events';
import {
  creerGestionnaireBasePorte, validerConfiguration, creerLecteurConfiguration, creerLecteurCleN8n, ConfigurationAbsente, jetonLien, jetonLienValide,
  egalTempsConstant, ligneDeJournalPorte, RPC_NAVIGATEUR, NOM_SECRET_PORTE, NOM_SECRET_N8N, LECTURES_NAVIGATEUR, LECTURES_INTERDITES_N8N, DELAI_TRANSACTION_INACTIVE_MS, PAR_OU, creerAccesBase,
  MARQUE_N8N_FERMEE, RPC_PERMISES_N8N, TABLES_ECRITES_PAR_N8N, RPC_QUI_ECRIVENT_UNE_FACTURE, COLONNES_FACTURE_FERMEES_N8N, RPC_INTERDITES_N8N, LECTURES_ASSISTANT, RPC_ASSISTANT,
  ROLES, UTILISATEUR_ROBOT_COURRIER, DOSSIERS, DOSSIERS_SANS_DEPOT_HTTP, TYPES_FICHIER, TYPES_PAR_DOSSIER, typeRangeable, rangerFichierCourrier,
} from '../functions/src/base/porte-base.js';
import { creerOuvreurCloudSql, ErreurConnexionBase } from '../functions/src/base/cloudsql.js';
import { SQL_CATALOGUE_RELATIONS, SQL_CATALOGUE_FONCTIONS } from '../functions/src/base/porte-requetes.js';
import { ACTIONS_ACHATSBASE } from '../functions/src/base/achats-base.js';
import { ACTIONS_COURRIER } from '../functions/src/base/courrier-actions.js';

const ESPACE = 'espace-essai';
const ORIGINE = 'https://site-essai.web.app';
const CLE_N8N = 'n'.repeat(64);
const CONFIG = validerConfiguration(JSON.stringify({
  instance: 'projet-essai:europe-west9:base', base: 'achats', utilisateur: 'porte_fn', mot_de_passe: 'mdp-essai', espace: ESPACE,
  bucket: 'reserve-essai', cle_liens: 'k'.repeat(48), origines: [ORIGINE],
}));

const RELATIONS = [
  ...['id:uuid', 'numero:text', 'statut:text', 'email_message_id:text', 'donnees:jsonb', 'espace_id:text'].map((c) => ({ relation: 'factures', colonne: c.split(':')[0], type: c.split(':')[1] })),
  { relation: 'chantiers', colonne: 'id', type: 'uuid' }, { relation: 'chantiers', colonne: 'nom', type: 'text' },
  // Une table que n8n écrit encore (les factures lui sont fermées, 26/12/2026) : les essais généraux des écritures passent par elle.
  ...['id:uuid', 'numero:text', 'statut:text', 'email_message_id:text'].map((c) => ({ relation: 'n8n_executions', colonne: c.split(':')[0], type: c.split(':')[1] })),
  { relation: 'favoris_os', colonne: 'utilisateur', type: 'text' }, { relation: 'favoris_os', colonne: 'cle', type: 'text' },
  { relation: 'etablissements_fournisseur', colonne: 'id', type: 'uuid' }, { relation: 'etablissements_fournisseur', colonne: 'siret', type: 'text' },
];
const FONCTIONS = [
  { nom: 'lister_favoris_os', ensemble: true, composite: false, vide: false, noms: [], modes: [], types: [] },
  { nom: 'demander_ticket_n8n', ensemble: false, composite: false, vide: false, noms: ['p_usage'], modes: [], types: ['text'] },
  { nom: 'basculer_favori_os', ensemble: false, composite: false, vide: true, noms: ['p_cle'], modes: [], types: ['text'] },
  // 059 (préférences par personne) : les trois fonctions que l'écran appelle, comme les favoris.
  { nom: 'lister_preferences_personnes', ensemble: true, composite: true, vide: false, noms: ['p_type_liste', 'genre', 'type_liste', 'cle', 'contenu'], modes: ['i', 't', 't', 't', 't'], types: ['text', 'text', 'text', 'text', 'jsonb'] },
  { nom: 'enregistrer_preference_personne', ensemble: false, composite: false, vide: false, noms: ['p_genre', 'p_type_liste', 'p_cle', 'p_contenu'], modes: [], types: ['text', 'text', 'text', 'jsonb'] },
  { nom: 'retirer_preference_personne', ensemble: false, composite: false, vide: false, noms: ['p_genre', 'p_type_liste', 'p_cle'], modes: [], types: ['text', 'text', 'text'] },
  { nom: 'rouvrir_facture', ensemble: false, composite: false, vide: false, noms: ['p_id'], modes: [], types: ['uuid'] },
  { nom: 'poser_socle', ensemble: false, composite: false, vide: true, noms: [], modes: [], types: [] },
];

/** Faux `pg` : note chaque requête ; `repondre(sql, valeurs)` rend { rows } ou lève. */
function fausseBase(repondre = () => ({ rows: [] }), { relations = RELATIONS, fonctions = FONCTIONS } = {}) {
  const journal = [];
  const liberes = [];
  const ouvrir = async () => ({
    async interroger(sql, valeurs) {
      journal.push({ sql, valeurs });
      if (sql === SQL_CATALOGUE_RELATIONS) return { rows: relations };
      if (sql === SQL_CATALOGUE_FONCTIONS) return { rows: fonctions };
      if (/^(begin|commit|rollback|set local role|savepoint|release savepoint|rollback to savepoint)/.test(sql) || sql.startsWith("select set_config('app.espace_id'")) return { rows: [] };
      return repondre(sql, valeurs);
    },
    liberer(casse) { liberes.push(casse); },
  });
  return { ouvrir, journal, liberes, sqls: () => journal.map((j) => j.sql) };
}

const JETONS = {
  bon: { email: 'Lea@Exemple.fr', email_verified: true, role: 'authenticated', espace_base: ESPACE },
  nonVerifie: { email: 'lea@exemple.fr', email_verified: false, role: 'authenticated', espace_base: ESPACE },
  autreEspace: { email: 'lea@exemple.fr', email_verified: true, role: 'authenticated', espace_base: 'autre-espace' },
  sansRole: { email: 'lea@exemple.fr', email_verified: true, espace_base: ESPACE },
  inconnu: { email: 'intrus@exemple.fr', email_verified: true, role: 'authenticated', espace_base: ESPACE },
};

function porte({ base = fausseBase(), stockage, config = async () => CONFIG, cle = async () => CLE_N8N, maintenant = () => 1_800_000_000_000, comptes = ['lea@exemple.fr'], originesParDefaut = () => [ORIGINE], servicesEcran = [] } = {}) {
  const evenements = [];
  const fichiers = new Map();
  const stock = stockage ?? {
    async ecrire(bucket, nom, contenu, { contentType, remplacer }) {
      const cleF = `${bucket}/${nom}`;
      if (!remplacer && fichiers.has(cleF)) throw new Error('existe déjà');
      fichiers.set(cleF, { contenu, contentType });
    },
    async lire(bucket, nom) { return fichiers.get(`${bucket}/${nom}`) ?? null; },
  };
  const gestionnaire = creerGestionnaireBasePorte({
    lireConfiguration: config,
    lireCleN8n: cle,
    verifierJeton: async (j) => { if (!JETONS[j]) throw new Error('jeton invalide'); return JETONS[j]; },
    estCompteAutorise: async (email) => comptes.includes(email),
    ouvrirConnexion: base.ouvrir,
    originesParDefaut,
    stockage: stock,
    servicesEcran,
    maintenant,
    journal: (e) => evenements.push(e),
  });
  return { gestionnaire, base, evenements, fichiers };
}

function requete(methode, url, { entetes = {}, corps, brut } = {}) {
  const h = Object.fromEntries(Object.entries(entetes).map(([k, v]) => [k.toLowerCase(), v]));
  return { method: methode, originalUrl: url, url, headers: h, body: corps, rawBody: brut, get: (n) => h[n.toLowerCase()] };
}

function reponse() {
  return {
    statut: null, entetes: {}, corps: undefined, fini: false,
    status(s) { this.statut = s; return this; },
    set(k, v) { if (typeof k === 'object') Object.assign(this.entetes, k); else this.entetes[k] = v; return this; },
    send(b) { this.corps = b; this.fini = true; return this; },
    end() { this.fini = true; return this; },
    json() { return JSON.parse(this.corps); },
  };
}

async function appeler(p, ...args) {
  const res = reponse();
  await p.gestionnaire(requete(...args), res);
  return res;
}

const NAV = { Authorization: 'Bearer bon', Origin: ORIGINE };
const N8N = { 'X-Porte-Cle': CLE_N8N };

describe('1 qui appelle (contrôlé côté serveur à chaque appel)', () => {
  test('1.1 sans jeton → 401, la base n\'est jamais ouverte', async () => {
    const p = porte();
    const r = await appeler(p, 'GET', '/rest/v1/factures?select=id');
    assert.equal(r.statut, 401);
    assert.equal(p.base.journal.length, 0);
  });
  test('1.2 jeton invalide → 401 ; e-mail non vérifié → 403', async () => {
    assert.equal((await appeler(porte(), 'GET', '/rest/v1/factures', { entetes: { Authorization: 'Bearer faux' } })).statut, 401);
    const r = await appeler(porte(), 'GET', '/rest/v1/factures', { entetes: { Authorization: 'Bearer nonVerifie' } });
    assert.equal(r.statut, 403);
    assert.equal(r.json().details, 'acces_base_refuse'); // le navigateur affiche alors « Reconnecte-toi »
  });
  test('1.3 mention espace_base d\'un AUTRE espace, ou sans mention role → 403', async () => {
    for (const j of ['autreEspace', 'sansRole']) {
      const p = porte();
      assert.equal((await appeler(p, 'GET', '/rest/v1/factures', { entetes: { Authorization: `Bearer ${j}` } })).statut, 403, j);
      assert.equal(p.base.journal.length, 0);
    }
  });
  test('1.4 compte absent de comptes_autorises (ou fiche illisible) → 403', async () => {
    assert.equal((await appeler(porte(), 'GET', '/rest/v1/factures', { entetes: { Authorization: 'Bearer inconnu' } })).statut, 403);
    const p = porte({ comptes: [] });
    assert.equal((await appeler(p, 'GET', '/rest/v1/factures', { entetes: NAV })).statut, 403);
  });
  test('1.5 mauvaise clé n8n → 401 (même longueur ou non) ; clé absente du secret → 401', async () => {
    for (const mauvaise of ['x'.repeat(64), 'court', '']) {
      const p = porte();
      assert.equal((await appeler(p, 'GET', '/rest/v1/factures', { entetes: { 'X-Porte-Cle': mauvaise } })).statut, 401);
      assert.equal(p.base.journal.length, 0);
    }
    const p = porte({ cle: async () => { throw new Error('absent'); } });
    assert.equal((await appeler(p, 'GET', '/rest/v1/factures', { entetes: N8N })).statut, 401);
    assert.equal(egalTempsConstant('abc', 'abc'), true);
    assert.equal(egalTempsConstant('abc', 'abd'), false);
  });
  test('1.6 l\'espace vient de la configuration, JAMAIS de la requête : un filtre espace_id n\'est qu\'un filtre, ni l\'en-tête ni le corps ne changent app.espace_id', async () => {
    const p = porte({ base: fausseBase(() => ({ rows: [] })) });
    const r = await appeler(p, 'GET', '/rest/v1/factures?select=id&espace_id=eq.autre', { entetes: { ...NAV, 'X-Espace': 'autre' } });
    assert.equal(r.statut, 200); // espace_id est une vraie colonne : le filtre passe, en paramètre, dans le WHERE…
    const lecture = p.base.journal.find((j) => j.sql.startsWith('select "id" from public."factures"'));
    assert.match(lecture.sql, /where "espace_id" = \$1/);
    assert.equal(lecture.valeurs[0], 'autre');
    const pose1 = p.base.journal.find((j) => j.sql.startsWith("select set_config('app.espace_id'"));
    assert.equal(pose1.valeurs[0], ESPACE); // …mais l'espace posé pour la sécurité par ligne reste celui de la configuration (le filtre ne rend donc rien de plus)
    const p2 = porte();
    await appeler(p2, 'POST', '/rest/v1/rpc/lister_favoris_os', { entetes: { ...NAV, 'X-Espace': 'autre' }, corps: { espace: 'autre' } });
    const pose = p2.base.journal.find((j) => j.sql.startsWith("select set_config('app.espace_id'"));
    assert.deepEqual(pose.valeurs.slice(0, 2), [ESPACE, 'lea@exemple.fr']);
  });
  test('1.7 /auth/v1/user → toujours 401 (les nœuds n8n prennent la voie du ticket), même avec la bonne clé', async () => {
    assert.equal((await appeler(porte(), 'GET', '/auth/v1/user', { entetes: N8N })).statut, 401);
    assert.equal((await appeler(porte(), 'GET', '/auth/v1/user', { entetes: NAV })).statut, 401);
  });
  test('1.7 bis /auth/v1/user → 401 quels que soient les en-têtes (vrai jeton Firebase simulé, bonne clé X-Porte-Cle, les deux, rien), AVANT toute ouverture de base ni contrôle de l’appelant', async () => {
    const appels = { jeton: 0, cle: 0, compte: 0 };
    const base = fausseBase();
    let ouvertures = 0;
    const gestionnaire = creerGestionnaireBasePorte({
      lireConfiguration: async () => CONFIG,
      lireCleN8n: async () => { appels.cle += 1; return CLE_N8N; },
      verifierJeton: async (j) => { appels.jeton += 1; if (!JETONS[j]) throw new Error('jeton invalide'); return JETONS[j]; },
      estCompteAutorise: async () => { appels.compte += 1; return true; },
      ouvrirConnexion: async (c) => { ouvertures += 1; return base.ouvrir(c); },
      originesParDefaut: () => [ORIGINE],
      stockage: { async ecrire() { throw new Error('jamais'); }, async lire() { throw new Error('jamais'); } },
      maintenant: () => 1_800_000_000_000,
      journal: () => {},
    });
    const jwtFirebase = ['eyJhbGciOiJSUzI1NiJ9', 'eyJlbWFpbCI6ImxlYUBleGVtcGxlLmZyIn0', 'c2lnbmF0dXJl'].join('.');
    const cas = {
      'jeton Firebase accepté par le vérificateur': { Authorization: 'Bearer bon', Origin: ORIGINE },
      'jeton au format JWT': { Authorization: `Bearer ${jwtFirebase}`, apikey: 'cle-publique' },
      'bonne clé X-Porte-Cle': { 'X-Porte-Cle': CLE_N8N },
      'clé ET jeton': { 'X-Porte-Cle': CLE_N8N, Authorization: 'Bearer bon', Origin: ORIGINE },
      'aucun en-tête': {},
    };
    for (const [nom, entetes] of Object.entries(cas)) {
      for (const [methode, url] of [['GET', '/auth/v1/user'], ['GET', '/auth/v1/user?select=*'], ['POST', '/auth/v1/user'], ['GET', '/auth/v1/user/'], ['GET', '/baseporte/auth/v1/user']]) {
        const res = reponse();
        await gestionnaire(requete(methode, url, { entetes }), res);
        assert.equal(res.statut, 401, `${nom} ${methode} ${url}`);
        assert.equal(res.json().code, 'non_authentifie', `${nom} ${methode} ${url}`);
      }
    }
    assert.equal(ouvertures, 0, 'aucune connexion à la base');
    assert.equal(base.journal.length, 0, 'aucune requête pg');
    assert.deepEqual(appels, { jeton: 0, cle: 0, compte: 0 }, 'ni jeton vérifié, ni clé lue, ni compte contrôlé');
  });
  test('1.7 ter /auth/v1/user sans configuration (porte pas branchée) : 503 « pas branchée », jamais 200, aucune requête pg', async () => {
    const p = porte({ config: async () => { throw new ConfigurationAbsente('secret introuvable'); } });
    for (const entetes of [N8N, NAV, {}]) {
      const r = await appeler(p, 'GET', '/auth/v1/user', { entetes });
      assert.equal(r.statut, 503);
      assert.equal(r.json().code, 'porte_non_branchee');
    }
    assert.equal(p.base.journal.length, 0);
  });
  test('1.8 secret BASE_PORTE absent ou mal formé → 503 « pas branchée », rien n\'est ouvert', async () => {
    const p = porte({ config: async () => { throw new ConfigurationAbsente('secret introuvable'); } });
    const r = await appeler(p, 'GET', '/rest/v1/factures', { entetes: NAV });
    assert.equal(r.statut, 503);
    assert.equal(r.json().code, 'porte_non_branchee');
    assert.equal(p.base.journal.length, 0);
  });
  test('1.9 « pas branchée » : 503 avec les en-têtes CORS du site, journalisé en WARNING une fois par période de 60 s au plus', async () => {
    let t = 1_800_000_000_000;
    const p = porte({ config: async () => { throw new ConfigurationAbsente('secret introuvable'); }, maintenant: () => t });
    const r = await appeler(p, 'GET', '/rest/v1/factures', { entetes: NAV });
    assert.equal(r.entetes['Access-Control-Allow-Origin'], ORIGINE);
    await appeler(p, 'GET', '/rest/v1/factures', { entetes: NAV });
    t += 59_000;
    await appeler(p, 'GET', '/rest/v1/factures', { entetes: NAV });
    assert.equal(p.evenements.length, 1);
    t += 2_000;
    await appeler(p, 'GET', '/rest/v1/factures', { entetes: NAV });
    assert.equal(p.evenements.length, 2);
    assert.equal(JSON.parse(ligneDeJournalPorte(p.evenements[0])).severity, 'WARNING');
    const autre = await appeler(p, 'GET', '/rest/v1/factures', { entetes: { ...NAV, Origin: 'https://pirate.example' } });
    assert.equal(autre.entetes['Access-Control-Allow-Origin'], undefined);
  });
});

describe('2 transaction', () => {
  test('2.1 begin → set local role → set_config(…, true) APRÈS begin → travail → commit ; connexion rendue', async () => {
    const base = fausseBase((sql) => (sql.startsWith('select "id"') ? { rows: [{ id: 'u1' }] } : { rows: [] }));
    const p = porte({ base });
    const r = await appeler(p, 'GET', '/rest/v1/factures?select=id&order=id.asc&limit=10', { entetes: NAV });
    assert.equal(r.statut, 200);
    assert.deepEqual(r.json(), [{ id: 'u1' }]);
    const s = base.sqls();
    assert.equal(s[0], 'begin read only');
    assert.equal(s[1], 'set local role porte');
    assert.match(s[2], /set_config\('app\.espace_id', \$1, true\), set_config\('app\.utilisateur', \$2, true\), set_config\('statement_timeout', \$3, true\), set_config\('idle_in_transaction_session_timeout', \$4, true\)/);
    assert.deepEqual(base.journal[2].valeurs.slice(2, 4), ['10000', String(DELAI_TRANSACTION_INACTIVE_MS)]);
    // « Par où » (27/11/2026) : posé par le serveur d'après la voie, dans la même requête, local à la transaction.
    assert.match(s[2], /set_config\('app\.par_ou', \$5, true\)/);
    assert.deepEqual(base.journal[2].valeurs.slice(4), ['ecran']);
    assert.equal(s.at(-1), 'commit');
    assert.deepEqual(base.liberes, [false]);
  });
  test('2.2 n8n : rôle robot_reflets, utilisateur « n8n »', async () => {
    const base = fausseBase();
    await appeler(porte({ base }), 'GET', '/rest/v1/chantiers?select=id,nom', { entetes: N8N });
    assert.equal(base.sqls()[1], 'set local role robot_reflets');
    assert.deepEqual(base.journal[2].valeurs.slice(0, 2), [ESPACE, 'n8n']);
    assert.equal(base.journal[2].valeurs[4], 'n8n', 'par où = n8n');
  });
  test('2.2b par où : écran, n8n, assistant ; jamais lu dans la requête (en-tête ou paramètre)', async () => {
    assert.deepEqual({ ...PAR_OU }, { navigateur: 'ecran', n8n: 'n8n', assistant: 'assistant', assistant_claude: 'assistant:claude', assistant_chatgpt: 'assistant:chatgpt', robot_courrier: 'robot:courrier', robot_lecture: 'robot:lecture', courrier_auto: 'robot:courrier', routine: 'robot:routine', robot_copie: 'robot:copie', robot_regles: 'robot:regles', robot_tiers: 'robot:tiers', robot_comptage: 'robot:comptage' }); // 207 (L3) : la voie de la copie du logiciel relié ; classement automatique du Courrier (071) ; Courrier PR 7b : voie de la lecture ; Devis 0.2.0, PR 4 : deux voies d'assistant nommées ; Courrier PR 1 : la voie du robot (sans entrée HTTP)
    assert.ok(Object.isFrozen(PAR_OU));
    const base = fausseBase();
    await appeler(porte({ base }), 'GET', '/rest/v1/chantiers?select=id&par_ou=eq.assistant', { entetes: { ...NAV, 'x-par-ou': 'n8n' } });
    const pose = base.journal.find((j) => j.sql.startsWith("select set_config('app.espace_id'"));
    assert.equal(pose.valeurs[4], 'ecran');
    const base2 = fausseBase();
    const acces = creerAccesBase({ ouvrirConnexion: base2.ouvrir });
    await acces.dansTransaction(CONFIG, { voie: 'assistant', utilisateur: 'lea@exemple.fr' }, true, async () => null);
    assert.equal(base2.journal.find((j) => j.sql.startsWith("select set_config('app.espace_id'")).valeurs[4], 'assistant');
  });
  test('2.3 erreur pendant le travail → rollback, jamais commit', async () => {
    const base = fausseBase(() => { throw Object.assign(new Error('boom sur 10.0.0.1'), { code: 'XX000' }); });
    const r = await appeler(porte({ base }), 'GET', '/rest/v1/factures?select=id', { entetes: NAV });
    assert.equal(r.statut, 500);
    assert.ok(!r.corps.includes('10.0.0.1'));
    assert.ok(base.sqls().includes('rollback'));
    assert.ok(!base.sqls().includes('commit'));
  });
  test('2.3b le rollback lui-même échoue → la connexion est détruite (liberer(true)), jamais rendue au pool', async () => {
    const journal = [];
    const liberes = [];
    const base = { ouvrir: async () => ({
      async interroger(sql) {
        journal.push(sql);
        if (sql === 'rollback') throw new Error('connexion coupée');
        if (sql === SQL_CATALOGUE_RELATIONS) return { rows: RELATIONS };
        if (sql === SQL_CATALOGUE_FONCTIONS) return { rows: FONCTIONS };
        if (sql.startsWith('select "id"')) throw Object.assign(new Error('x'), { code: 'XX000' });
        return { rows: [] };
      },
      liberer(casse) { liberes.push(casse); },
    }) };
    const r = await appeler(porte({ base }), 'GET', '/rest/v1/factures?select=id', { entetes: NAV });
    assert.equal(r.statut, 500);
    assert.deepEqual(liberes, [true]);
  });
  test('2.4 base injoignable → 503 sans détail', async () => {
    const p = porte({ base: { ouvrir: async () => { throw new ErreurConnexionBase('08006'); } } });
    const r = await appeler(p, 'GET', '/rest/v1/factures', { entetes: NAV });
    assert.equal(r.statut, 503);
    assert.equal(r.json().code, 'base_injoignable');
  });
  test('2.5 Prefer: count=exact → Content-Range « 0-0/42 » ; objet unique (Accept PostgREST) ; 406 si 0 ou plusieurs lignes', async () => {
    const base = fausseBase((sql) => (sql.startsWith('select count') ? { rows: [{ total: 42 }] } : { rows: [{ id: 'u1' }] }));
    const r = await appeler(porte({ base }), 'GET', '/rest/v1/factures?select=id&limit=1', { entetes: { ...NAV, Prefer: 'count=exact' } });
    assert.equal(r.entetes['Content-Range'], '0-0/42');
    const o = await appeler(porte({ base }), 'GET', '/rest/v1/factures?select=id', { entetes: { ...N8N, Accept: 'application/vnd.pgrst.object+json' } });
    assert.deepEqual(o.json(), { id: 'u1' });
    const vide = await appeler(porte({ base: fausseBase(() => ({ rows: [] })) }), 'GET', '/rest/v1/factures?select=id', { entetes: { ...N8N, Accept: 'application/vnd.pgrst.object+json' } });
    assert.equal(vide.statut, 406);
  });
});

describe('3 ce que chaque voie peut faire', () => {
  test('3.1 navigateur qui POST ou PATCH une table → 403, la base n\'est jamais ouverte', async () => {
    for (const m of ['POST', 'PATCH']) {
      const p = porte();
      const r = await appeler(p, m, '/rest/v1/factures?id=eq.u1', { entetes: NAV, corps: { statut: 'acceptee' } });
      assert.equal(r.statut, 403, m);
      assert.equal(r.json().code, 'ecriture_refusee');
      assert.equal(p.base.journal.length, 0);
    }
  });
  test('3.1b navigateur : seulement les tables et vues lues par les écrans Achats ; favoris_os d\'un autre compte → 403 ; n8n inchangé', async () => {
    const p = porte();
    const r = await appeler(p, 'GET', '/rest/v1/favoris_os?select=utilisateur,cle', { entetes: NAV });
    assert.equal(r.statut, 403);
    assert.equal(r.json().code, 'lecture_refusee');
    assert.equal(p.base.journal.length, 0);
    assert.equal((await appeler(porte(), 'GET', '/rest/v1/chantiers?select=id,nom', { entetes: NAV })).statut, 200);
    assert.equal((await appeler(porte(), 'GET', '/rest/v1/favoris_os?select=cle', { entetes: N8N })).statut, 200);
    for (const interdit of ['tickets_n8n', 'tickets_n8n_demandes', 'journal_modifications', 'favoris', 'favoris_os']) assert.ok(!LECTURES_NAVIGATEUR.includes(interdit), interdit);
    assert.ok(!LECTURES_NAVIGATEUR.includes('suggestions_refusees'), 'A57 : aucun écran ne lit la table des refus');
    // R8 (040) : l'écran lit les refus en cours par la vue v_refus_rapprochements (navigateur seulement) ; « Autoriser l’IA à le reproposer » est un geste de personne, jamais n8n.
    assert.ok(LECTURES_NAVIGATEUR.includes('v_refus_rapprochements'), '040 : la vue des refus est lue par l’écran Articles');
    assert.ok(LECTURES_ASSISTANT.includes('v_refus_rapprochements'), 'C5-1 : les refus en cours sont lus par lister_articles_achat (champ refus)');
    assert.ok(RPC_INTERDITES_N8N.includes('oublier_refus_suggestion'), '040 : oublier un refus est un geste de personne, jamais n8n');
    assert.ok(RPC_INTERDITES_N8N.includes('annuler_refus_suggestion'), 'A57 : le retour en arrière est un geste de personne, jamais n8n');
    assert.ok(RPC_INTERDITES_N8N.includes('marquer_sans_equivalent'), 'A75 : « Sans équivalent » est un geste de personne, jamais n8n');
    assert.ok(RPC_INTERDITES_N8N.includes('decider_hausse'), '043 : décider d’une hausse est un geste de personne, jamais n8n');
    assert.ok(RPC_INTERDITES_N8N.includes('accepter_hausses'), '118 : accepter les N hausses d’un coup est un geste de personne, jamais n8n');
    assert.ok(RPC_INTERDITES_N8N.includes('regler_periode_achats'), '044 : la période des Achats se règle depuis l’écran, jamais par n8n');
    assert.ok(RPC_INTERDITES_N8N.includes('noter_resultat_decision'), '048 : noter le résultat d’une négociation est un geste de personne, jamais n8n');
    for (const f of ['contester_prix_ligne', 'noter_resultat_contestation', 'accepter_prix_ligne']) assert.ok(RPC_INTERDITES_N8N.includes(f), `S9 (051) : ${f} est un geste de personne, jamais n8n`);
    for (const f of ['mettre_a_negocier_ligne', 'noter_contact_decision', 'noter_suivi_decision']) assert.ok(RPC_INTERDITES_N8N.includes(f), `052 et 053 : ${f} est un geste de personne, jamais n8n`);
    assert.ok(LECTURES_NAVIGATEUR.includes('v_discussions_suivi') && LECTURES_ASSISTANT.includes('v_discussions_suivi'), '053 : v_discussions_suivi (la note de suivi) est lue par l’écran et par l’assistant');
    assert.ok(LECTURES_ASSISTANT.includes('v_discussions'), '052 : v_discussions est lue par lister_negociations_achat (PR 3b)');
    assert.ok(!LECTURES_ASSISTANT.includes('v_discussions_resultats'), '052 : v_discussions_resultats : jamais pour l’assistant');
    assert.ok(!LECTURES_NAVIGATEUR.includes('resultats_decisions') && !LECTURES_ASSISTANT.includes('resultats_decisions'), '048 : la table des résultats, jamais lue en direct');
    assert.ok(LECTURES_NAVIGATEUR.includes('v_negociations_etats') && !LECTURES_ASSISTANT.includes('v_negociations_etats'), '106 : la vue légère des négociations, lue par l’écran, jamais par l’assistant');
  });
  test('3.1c chaque table de la liste blanche est bien lue par un écran (nom écrit entre guillemets dans js/modules/achats…, tableauachats, courrier ou rentabilite)', async () => {
    const { readdirSync } = await import('node:fs');
    const racine = new URL('../js/modules/', import.meta.url);
    let texte = '';
    for (const d of readdirSync(racine).filter((n) => n.startsWith('achats') || n === 'tableauachats' || n === 'courrier' || n === 'rentabilite')) {
      for (const f of readdirSync(new URL(`${d}/`, racine)).filter((n) => n.endsWith('.js'))) texte += readFileSync(new URL(`${d}/${f}`, racine), 'utf8');
    }
    // 053 (note de suivi) : v_discussions_suivi est lue par l'écran (a-negocier-donnees.js, PR B) : plus aucune exception, comme les autres vues.
    // Courrier V1 (PR 8 et 9, 03 et 05/12/2026) : l'écran du Courrier et ses Réglages (js/modules/courrier) lisent TOUTES les vues v_courrier* (règles et leur bilan, e-mails sans pièce : PR 9) : plus aucune exemption.
    // M16 écran (11/12/2026) : l'écran de correction lit les vues de la correction à la main (corrections-donnees.js) : la liste d'attente est vide.
    // Seule la revue du mois n'a PAS d'écran, par décision (« revue mensuelle sans écran », 074) : elle reste ouverte à la lecture.
    const SANS_ECRAN_PAR_DECISION = ['v_corrections_du_mois'];
    // 078 (N1, 11/12/2026) : les contacts d'un fournisseur sont ouverts AVANT l'écran de la fiche fournisseur (N3), qui vide cette liste d'attente.
    // 097 (C3-1, 15/12/2026) : les notes d'un article interne sont ouvertes à la lecture AVANT l'écran de la fiche (C3-2a), qui vide cette liste d'attente.
    // R1 (15/12/2026, migration 104) : l'état calculé d'une facture et ses cases sont ouverts AVANT les écrans (R2 et PR D de Factures), qui vident cette liste d'attente.
    // 113 (spec 10, PR 10a) : les rejets sont ouverts AVANT l'écran (PR 10b), qui vide cette liste d'attente.
    // 121 (A1a, 18/12/2026) : les deux vues de la facture saisie à la main sont ouvertes AVANT l'écran (A2), qui vide cette liste d'attente.
    const ATTENDENT_L_ECRAN = ['notes_articles_reference', 'factures_etat_ia', 'factures_cases_ia', 'factures_rejets', 'v_factures_a_reclamer', 'v_factures_meme_possible', 'v_factures_meme_montants' /* 193 */, 'v_factures_saisie_ecarts', 'factures_meme_confirmes',
      'factures_agence_trouvee' /* AD3 (152) : ouverte avant l'écran, que la PR AD4 branchera */,
      // 137 (machine à calculer les hausses, PR 2a) : ouvertes avant l'écran (PR 3), qui vide cette liste d'attente.
      'v_carnets_hausses', 'v_carnets_hausses_fournisseurs', 'v_carnets_hausses_mois', 'v_carnets_negociations', 'carnets_hausses_lignes',
      'v_bl_recus', 'v_bons_facture', 'v_bl_rapprochement', 'v_bl_facture' /* 157 (rapprochement des BL) : ouvertes avant l'écran, PR D1 */, 'v_bl_ecritures_main' /* 180 : lue par bl-donnees.js */,
      // 207 (L3-B) : ouvertes avant l'écran (PR L3-C), qui vide cette liste d'attente.
      'v_chantiers_a_relier', 'v_chantiers_tiers', 'v_rentabilite_heures',
      // 207 : les tâches d'un chantier, ouvertes avant la case de la facture, qui videra cette ligne.
      'v_taches_tiers',
      // 208 : ouvertes avant l'écran (L2-B)
      'v_ouvriers', 'v_heures_saisies', 'v_heures_saisies_personnes',
      // 222 : ouvertes avant l'écran (rapprochement des BL, PR 2), qui vide cette liste d'attente.
      'v_bl_endroits', 'v_bl_lignes', 'v_bl_factures_avancement',
      // 234 (E5a) : les contacts avec leur agence, ouverts avant l'écran (fenêtre e-mail, PR E5), qui vide cette liste d'attente.
      'v_contacts_fournisseur_agence'];
    for (const nom of LECTURES_NAVIGATEUR.filter((n) => !SANS_ECRAN_PAR_DECISION.includes(n) && !ATTENDENT_L_ECRAN.includes(n))) assert.match(texte, new RegExp(`['"]${nom}['"]|\\b${nom}:`), nom);
  });
  test('170 l’enjeu par an d’une hausse : lu par l’écran et par l’assistant, jamais par n8n', () => {
    assert.ok(LECTURES_NAVIGATEUR.includes('v_enjeux_hausses') && LECTURES_ASSISTANT.includes('v_enjeux_hausses'));
    assert.ok(LECTURES_INTERDITES_N8N.includes('v_enjeux_hausses'));
  });
  test('NA-18 137 (PR 2b) : l’assistant lit les quatre vues du coût des hausses, jamais les achats d’un carnet ni les tables ; sous-ensemble de l’écran', () => {
    for (const vue of ['v_carnets_hausses', 'v_carnets_hausses_fournisseurs', 'v_carnets_hausses_mois', 'v_carnets_negociations']) {
      assert.ok(LECTURES_ASSISTANT.includes(vue) && LECTURES_NAVIGATEUR.includes(vue), vue);
    }
    for (const table of ['carnets_hausses_lignes', 'carnets_hausses', 'negociations_references', 'v_carnets_hausses_ecarts', 'v_hausses_surcout_lignes']) assert.ok(!LECTURES_ASSISTANT.includes(table), table);
    assert.ok(LECTURES_ASSISTANT.every((t) => LECTURES_NAVIGATEUR.includes(t)));
  });
  test('CS-8 les deux vues lisibles par l’écran ; l’assistant lit les chiffres, pas les lignes', () => {
    assert.ok(LECTURES_NAVIGATEUR.includes('v_hausses_calcul_surcout'), '047 : les chiffres des deux montants, lus par l’écran');
    assert.ok(LECTURES_NAVIGATEUR.includes('v_hausses_surcout_lignes'), '047 : les achats du détail « Voir les achats », lus par l’écran');
    assert.ok(LECTURES_ASSISTANT.includes('v_hausses_calcul_surcout'), '047 : lister_hausses_achat lit les chiffres');
    assert.ok(!LECTURES_ASSISTANT.includes('v_hausses_surcout_lignes'), '047 : jamais les achats ligne par ligne pour l’assistant');
  });
  test('S33-A4 les deux vues de 049 lisibles par l’écran et l’assistant', () => {
    for (const vue of ['v_hausses_surcout_fournisseurs', 'v_hausses_surcout_mois']) {
      assert.ok(LECTURES_NAVIGATEUR.includes(vue), `049 : ${vue} lue par l’écran (colonne et bloc des Fournisseurs)`);
      assert.ok(LECTURES_ASSISTANT.includes(vue), `049 : ${vue} lue par surcout_fournisseurs_achat (des sommes, pas les achats ligne par ligne)`);
    }
    assert.ok(!LECTURES_ASSISTANT.includes('v_hausses_surcout_lignes'), '049 ne change pas la décision Q4 de C12');
  });
  test('3.2, C2.6 et C3-1.8 navigateur : seulement les fonctions de la liste (les 3 d\'origine, les 3 des préférences, 059, liste_unites, C2, unite_reference_impact, C3-1, rentabilite_factures_chantier et rentabilite_mode, 187, rapport_categories_achat, 195, rapport_categories_factures, 203, facture_meme_a_trancher, 189, et rentabilite_parts_chantier, 210) ; toute autre → 403', async () => {
    assert.deepEqual([...RPC_NAVIGATEUR].sort(), ['basculer_favori_os', 'bl_fiche' /* 246 */, 'bl_liste' /* 235 */, 'bl_liste_doublons' /* 242 */, 'demander_ticket_n8n', 'enregistrer_preference_personne', 'facture_meme_a_trancher' /* 189 */, 'liste_unites', 'lister_favoris_os', 'lister_preferences_personnes', 'rapport_categories_achat' /* 195 */, 'rapport_categories_factures' /* 203 */, 'rentabilite_factures_chantier' /* 187 */, 'rentabilite_mode' /* 187 */, 'rentabilite_parts_chantier' /* 210 */, 'retirer_preference_personne', 'unite_reference_impact']);
    const p = porte();
    const r = await appeler(p, 'POST', '/rest/v1/rpc/rouvrir_facture', { entetes: NAV, corps: { p_id: 'u1' } });
    assert.equal(r.statut, 403);
    assert.equal(p.base.journal.length, 0);
    const base = fausseBase((sql) => (sql.includes('demander_ticket_n8n') ? { rows: [{ valeur: 'ticket-1' }] } : { rows: [] }));
    const t = await appeler(porte({ base }), 'POST', '/rest/v1/rpc/demander_ticket_n8n', { entetes: NAV, corps: { p_usage: 'validation' } });
    assert.equal(t.statut, 200);
    assert.equal(t.json(), 'ticket-1'); // valeur seule, comme PostgREST (js/os/supabase.js l'accepte)
    // 187, Réglages de la rentabilité : le mode se lit par l'écran, jamais par n8n.
    const fonctions = [{ nom: 'rentabilite_mode', ensemble: false, composite: false, vide: false, noms: [], modes: [], types: [] }];
    const m = await appeler(porte({ base: fausseBase(() => ({ rows: [{ valeur: 'autonome' }] }), { fonctions }) }), 'POST', '/rest/v1/rpc/rentabilite_mode', { entetes: NAV, corps: {} });
    assert.equal(m.statut, 200);
    assert.equal((await appeler(porte(), 'POST', '/rest/v1/rpc/rentabilite_mode', { entetes: N8N, corps: {} })).statut, 403);
  });
  test('3.3 n8n : fonctions métier permises, fonctions d\'installation (poser_socle, poser_reflet) refusées', async () => {
    const base = fausseBase(() => ({ rows: [{ valeur: true }] }));
    assert.equal((await appeler(porte({ base }), 'POST', '/rest/v1/rpc/basculer_favori_os', { entetes: N8N, corps: { p_cle: 'u1' } })).statut, 200);
    assert.equal((await appeler(porte({ base }), 'POST', '/rest/v1/rpc/rouvrir_facture', { entetes: N8N, corps: { p_id: 'u1' } })).statut, 403, '26/12/2026 : n8n n’écrit plus une facture');
    assert.equal((await appeler(porte(), 'POST', '/rest/v1/rpc/poser_socle', { entetes: N8N, corps: {} })).statut, 403);
    assert.equal((await appeler(porte(), 'POST', '/rest/v1/rpc/poser_reflet', { entetes: N8N, corps: {} })).statut, 403);
  });
  test('3.4 méthodes inconnues (DELETE, PUT) → 405 ; route inconnue → 404', async () => {
    assert.equal((await appeler(porte(), 'DELETE', '/rest/v1/factures?id=eq.1', { entetes: N8N })).statut, 405);
    assert.equal((await appeler(porte(), 'GET', '/rest/v1/rpc/lister_favoris_os', { entetes: N8N })).statut, 405);
    assert.equal((await appeler(porte(), 'GET', '/admin', { entetes: N8N })).statut, 404);
  });
  test('3.5 P0001 (refus métier) → 400 avec details, forme PostgREST lue par n8n et actions-metier', async () => {
    const base = fausseBase(() => { throw Object.assign(new Error('Facture déjà décidée'), { code: 'P0001', detail: 'facture_deja_decidee' }); });
    const r = await appeler(porte({ base }), 'POST', '/rest/v1/rpc/basculer_favori_os', { entetes: N8N, corps: { p_cle: 'u1' } });
    assert.equal(r.statut, 400);
    assert.deepEqual(r.json(), { code: 'P0001', message: 'Facture déjà décidée', details: 'facture_deja_decidee', hint: null });
  });
  test('K8a (A17) n8n change le SIRET d’une agence par PATCH : la base refuse (P0001 cle_metier_figee) → 400 avec details « cle_metier_figee », jamais la colonne (hint)', async () => {
    const base = fausseBase(() => { throw Object.assign(new Error('Ce champ ne change plus après sa création.'), { code: 'P0001', detail: 'cle_metier_figee', hint: 'etablissements_fournisseur.siret' }); });
    const r = await appeler(porte({ base }), 'PATCH', '/rest/v1/etablissements_fournisseur?id=eq.u1', { entetes: N8N, corps: { siret: '50000000500008' } });
    assert.equal(r.statut, 400);
    assert.deepEqual(r.json(), { code: 'P0001', message: 'Ce champ ne change plus après sa création.', details: 'cle_metier_figee', hint: null });
    assert.ok(base.sqls().includes('rollback'));
  });
});

describe('4 écritures de n8n', () => {
  test('4.1 POST de plusieurs lignes : chaque ligne dans un SAVEPOINT ; doublon (23505) ignoré avec resolution=ignore-duplicates', async () => {
    let n = 0;
    const base = fausseBase((sql) => {
      if (!sql.startsWith('insert')) return { rows: [] };
      n += 1;
      if (n === 2) throw Object.assign(new Error('duplicate'), { code: '23505' });
      return { rows: [{ id: `u${n}` }] };
    });
    const r = await appeler(porte({ base }), 'POST', '/rest/v1/n8n_executions?on_conflict=email_message_id&select=id', {
      entetes: { ...N8N, Prefer: 'resolution=ignore-duplicates,return=representation' },
      corps: [{ numero: 'A', email_message_id: 'm1' }, { numero: 'B', email_message_id: 'm1' }, { numero: 'C', email_message_id: 'm3' }],
    });
    assert.equal(r.statut, 201);
    assert.deepEqual(r.json(), [{ id: 'u1' }, { id: 'u3' }]);
    const s = base.sqls();
    assert.equal(s.filter((x) => x === 'savepoint porte_ligne').length, 3);
    assert.equal(s.filter((x) => x === 'rollback to savepoint porte_ligne').length, 1);
    assert.ok(s.includes('commit'));
    assert.ok(!s.some((x) => /on conflict/i.test(x)), 'jamais de ON CONFLICT (impossible sur une vue)');
  });
  test('4.2 doublon SANS ignore-duplicates → 409 et rollback de tout l\'envoi', async () => {
    const base = fausseBase((sql) => { if (sql.startsWith('insert')) throw Object.assign(new Error('dup'), { code: '23505' }); return { rows: [] }; });
    const r = await appeler(porte({ base }), 'POST', '/rest/v1/n8n_executions', { entetes: N8N, corps: { numero: 'A' } });
    assert.equal(r.statut, 409);
    assert.ok(base.sqls().includes('rollback'));
  });
  test('4.3 return=minimal → 201 sans corps ; PATCH avec filtres → update … where ; PATCH sans filtre → 400', async () => {
    const base = fausseBase(() => ({ rows: [{ id: 'u1' }] }));
    const r = await appeler(porte({ base }), 'POST', '/rest/v1/n8n_executions', { entetes: { ...N8N, Prefer: 'return=minimal' }, corps: { numero: 'A' } });
    assert.equal(r.statut, 201);
    assert.equal(r.corps, undefined);
    const base2 = fausseBase(() => ({ rows: [{ id: 'u1' }] }));
    const m = await appeler(porte({ base: base2 }), 'PATCH', '/rest/v1/n8n_executions?id=eq.u1&statut=eq.a_valider&select=id', { entetes: { ...N8N, Prefer: 'return=representation' }, corps: { numero: 'B' } });
    assert.equal(m.statut, 200);
    assert.ok(base2.sqls().some((x) => x === 'update public."n8n_executions" set "numero" = $1 where "id" = $2 and "statut" = $3 returning "id"'));
    assert.equal((await appeler(porte(), 'PATCH', '/rest/v1/n8n_executions', { entetes: N8N, corps: { numero: 'B' } })).statut, 400);
  });
  test('4.4 colonne inconnue dans le corps → 400, rien n\'est écrit', async () => {
    const base = fausseBase();
    const r = await appeler(porte({ base }), 'POST', '/rest/v1/n8n_executions', { entetes: N8N, corps: { numero: 'A', 'numero") values (1); drop table x; --': 1 } });
    assert.equal(r.statut, 400);
    assert.ok(!base.sqls().some((x) => x.startsWith('insert')));
  });
});

describe('5 stockage et liens temporaires', () => {
  const T = 1_800_000_000; // secondes
  test('5.1 navigateur : lien RELATIF (même origine) valable 10 min au plus ; jeton signé pour CE chemin', async () => {
    const p = porte({ maintenant: () => T * 1000 });
    const r = await appeler(p, 'POST', '/storage/v1/object/sign/factures/2026/F%201.pdf', { entetes: NAV, corps: { expiresIn: 99999 } });
    assert.equal(r.statut, 200);
    const { signedURL } = r.json();
    assert.match(signedURL, /^\/storage\/v1\/object\/sign\/factures\/2026\/F%201\.pdf\?token=\d{10}\.[A-Za-z0-9_-]{43}$/);
    const jeton = new URL(signedURL, 'https://x').searchParams.get('token');
    assert.equal(Number(jeton.split('.')[0]), T + 600);
    assert.equal(jetonLienValide(CONFIG.cle_liens, 'factures/2026/F 1.pdf', jeton, T), true);
    assert.equal(jetonLienValide(CONFIG.cle_liens, 'factures/2026/AUTRE.pdf', jeton, T), false);
  });
  test('5.2 lien signé : la clé n8n ne peut PAS en demander (navigateur seulement) ; dossier inconnu → 404', async () => {
    assert.equal((await appeler(porte(), 'POST', '/storage/v1/object/sign/factures/a.pdf', { entetes: N8N, corps: {} })).statut, 403);
    assert.equal((await appeler(porte(), 'POST', '/storage/v1/object/sign/autre/a.pdf', { entetes: NAV, corps: {} })).statut, 404);
    assert.equal((await appeler(porte(), 'POST', '/storage/v1/object/sign/factures/a.pdf', {})).statut, 401);
  });
  test('5.3 ni n8n ni le navigateur ne déposent une facture par cette route ; le lien rend le fichier rangé', async () => {
    const p = porte({ maintenant: () => T * 1000 });
    const pdf = Buffer.from('%PDF-1.4 essai');
    assert.equal((await appeler(p, 'POST', '/storage/v1/object/factures/2026/a.pdf', { entetes: { ...NAV, 'Content-Type': 'application/pdf' }, brut: pdf })).statut, 403);
    const d = await appeler(p, 'POST', '/storage/v1/object/factures/2026/a.pdf', { entetes: { ...N8N, 'Content-Type': 'application/pdf', 'x-upsert': 'true' }, brut: pdf });
    assert.equal(d.statut, 403, '26/12/2026 : n8n ne dépose plus de facture');
    assert.equal(p.fichiers.size, 0);
    p.fichiers.set('reserve-essai/factures/2026/a.pdf', { contenu: pdf, contentType: 'application/pdf' });   // rangé par « + Facture » ou Courrier
    const jeton = jetonLien(CONFIG.cle_liens, 'factures/2026/a.pdf', T + 300);
    const l = await appeler(p, 'GET', `/storage/v1/object/sign/factures/2026/a.pdf?token=${jeton}`, { entetes: { Origin: ORIGINE } });
    assert.equal(l.statut, 200);
    assert.equal(l.entetes['Content-Type'], 'application/pdf');
    assert.equal(l.entetes['Access-Control-Allow-Origin'], ORIGINE);
    assert.deepEqual(l.corps, pdf);
  });
  test('5.4 lien expiré, falsifié, trop lointain ou pour un autre fichier → refusé, le stockage n\'est pas lu', async () => {
    let lu = 0;
    const p = porte({ maintenant: () => T * 1000, stockage: { ecrire: async () => {}, lire: async () => { lu += 1; return { contenu: Buffer.from('x'), contentType: 'application/pdf' }; } } });
    const essais = [
      jetonLien(CONFIG.cle_liens, 'factures/a.pdf', T - 1), // expiré
      jetonLien('z'.repeat(48), 'factures/a.pdf', T + 100), // autre clé (falsifié)
      jetonLien(CONFIG.cle_liens, 'factures/a.pdf', T + 100_000), // trop lointain
      jetonLien(CONFIG.cle_liens, 'factures/b.pdf', T + 100), // autre fichier
      'abc', '',
    ];
    for (const j of essais) assert.equal((await appeler(p, 'GET', `/storage/v1/object/sign/factures/a.pdf?token=${j}`)).statut, 400, j);
    assert.equal(lu, 0);
  });
  test('5.5 dépôt : fichier vide, HTML (n8n ne dépose plus, 26/12/2026), chemin qui sort du dossier → refusés', async () => {
    assert.equal((await appeler(porte(), 'POST', '/storage/v1/object/factures/a.pdf', { entetes: { ...N8N, 'Content-Type': 'application/pdf' }, brut: Buffer.alloc(0) })).statut, 403);
    assert.equal((await appeler(porte(), 'POST', '/storage/v1/object/factures/a.html', { entetes: { ...N8N, 'Content-Type': 'text/html' }, brut: Buffer.from('<script>') })).statut, 403);
    // « .. » est résolu par l'analyse de l'adresse (on sort du dossier factures : 404) ; une barre oblique encodée est refusée (400)
    assert.equal((await appeler(porte(), 'POST', '/storage/v1/object/factures/../secret', { entetes: { ...N8N, 'Content-Type': 'application/pdf' }, brut: Buffer.from('x') })).statut, 404);
    assert.equal((await appeler(porte(), 'POST', '/storage/v1/object/factures/a%2F..%2F..%2Fsecret', { entetes: { ...N8N, 'Content-Type': 'application/pdf' }, brut: Buffer.from('x') })).statut, 403);
  });
});

describe('E5 le lien d\'un fichier d\'échéance', () => {
  const T = 1_800_000_000;
  const CHEMIN = 'echeances/fiche/empreinte.pdf';
  test('la route lien le rend avec no-store ; les factures gardent leur en-tête ; signer et déposer refusent `echeances`', async () => {
    const p = porte({ maintenant: () => T * 1000 });
    for (const nom of [CHEMIN, 'factures/2026/a.pdf']) p.fichiers.set(`reserve-essai/${nom}`, { contenu: Buffer.from('%PDF-1.4 essai'), contentType: 'application/pdf' });
    const lire = (chemin) => appeler(p, 'GET', `/storage/v1/object/sign/${chemin}?token=${jetonLien(CONFIG.cle_liens, chemin, T + 600)}`);
    const echeance = await lire(CHEMIN);
    assert.equal(echeance.statut, 200);
    assert.equal(echeance.entetes['Cache-Control'], 'no-store');
    assert.equal((await lire('factures/2026/a.pdf')).entetes['Cache-Control'], 'private, max-age=60');
    assert.equal((await appeler(p, 'GET', `/storage/v1/object/sign/echeances/fiche/autre.pdf?token=${jetonLien(CONFIG.cle_liens, CHEMIN, T + 600)}`)).statut, 400);
    assert.ok(!DOSSIERS.includes('echeances'));
    for (const entetes of [NAV, N8N]) {
      assert.notEqual((await appeler(p, 'POST', `/storage/v1/object/sign/${CHEMIN}`, { entetes, corps: {} })).statut, 200);
      assert.notEqual((await appeler(p, 'POST', `/storage/v1/object/${CHEMIN}`, { entetes: { ...entetes, 'Content-Type': 'application/pdf' }, brut: Buffer.from('%PDF-1.4') })).statut, 200);
    }
    assert.equal((await appeler(p, 'POST', `/storage/v1/object/sign/${CHEMIN}`, { entetes: NAV, corps: {} })).statut, 404);
    assert.equal((await appeler(p, 'POST', '/storage/v1/object/echeances/fiche/b.pdf', { entetes: { ...N8N, 'Content-Type': 'application/pdf' }, brut: Buffer.from('%PDF-1.4') })).statut, 404);
    assert.equal(p.fichiers.size, 2);
  });
});

describe('6 CORS', () => {
  test('6.1 pré-vol : origine de la configuration seulement ; jamais « * » ; x-porte-cle jamais permis au navigateur', async () => {
    const ok = await appeler(porte(), 'OPTIONS', '/rest/v1/factures', { entetes: { Origin: ORIGINE } });
    assert.equal(ok.statut, 204);
    assert.equal(ok.entetes['Access-Control-Allow-Origin'], ORIGINE);
    assert.ok(!/x-porte-cle/i.test(ok.entetes['Access-Control-Allow-Headers']));
    const non = await appeler(porte(), 'OPTIONS', '/rest/v1/factures', { entetes: { Origin: 'https://pirate.example' } });
    assert.equal(non.statut, 403);
    assert.equal(non.entetes['Access-Control-Allow-Origin'], undefined);
    const r = await appeler(porte(), 'GET', '/rest/v1/factures?select=id', { entetes: { ...NAV, Origin: 'https://pirate.example' } });
    assert.equal(r.entetes['Access-Control-Allow-Origin'], undefined);
  });
});

describe('7 configuration, journal, connecteur', () => {
  test('7.1 configuration : champs obligatoires, espace et instance bien formés, clé des liens longue, origines https', () => {
    const base = { instance: 'projet-essai:europe-west9:base', base: 'achats', utilisateur: 'porte_fn', mot_de_passe: 'm', espace: ESPACE, bucket: 'reserve-essai', cle_liens: 'k'.repeat(32), origines: [ORIGINE] };
    assert.equal(validerConfiguration(JSON.stringify(base)).espace, ESPACE);
    for (const mauvais of [{ espace: 'A B' }, { instance: 'x' }, { cle_liens: 'court' }, { origines: ['http://site'] }, { origines: ['https://site/chemin'] }, { mot_de_passe: '' }, { base: 'achats; drop' }]) {
      assert.throws(() => validerConfiguration(JSON.stringify({ ...base, ...mauvais })), ConfigurationAbsente, JSON.stringify(mauvais));
    }
    assert.throws(() => validerConfiguration('pas du json'), ConfigurationAbsente);
  });
  test('7.2 lecteurs de secrets : noms BASE_PORTE et BASE_PORTE_N8N ; succès ET échec gardés 60 s (cache négatif), relus ensuite', async () => {
    const lus = [];
    let fois = 0;
    let t = 0;
    const lire = creerLecteurConfiguration({ lireSecret: async (n) => { lus.push(n); fois += 1; if (fois === 1) throw new Error('absent'); return JSON.stringify({ instance: 'projet-essai:europe-west9:base', base: 'achats', utilisateur: 'porte_fn', mot_de_passe: 'm', espace: ESPACE, bucket: 'reserve-essai', cle_liens: 'k'.repeat(32) }); }, maintenant: () => t });
    await assert.rejects(lire(), ConfigurationAbsente);
    await assert.rejects(lire(), ConfigurationAbsente); // échec gardé : Secret Manager n'est pas relu
    assert.equal(lus.length, 1);
    t = 60_001;
    assert.equal((await lire()).espace, ESPACE);
    await lire();
    assert.deepEqual(lus, [NOM_SECRET_PORTE, NOM_SECRET_PORTE]);
    let lectures = 0;
    let tc = 0;
    const cle = creerLecteurCleN8n({ lireSecret: async (n) => { assert.equal(n, NOM_SECRET_N8N); lectures += 1; if (lectures === 1) throw new Error('absent'); return lectures === 2 ? 'court' : CLE_N8N; }, maintenant: () => tc });
    await assert.rejects(cle());
    await assert.rejects(cle());
    assert.equal(lectures, 1);
    tc = 60_001;
    await assert.rejects(cle()); // trop courte
    tc = 120_002;
    assert.equal(await cle(), CLE_N8N);
  });
  test('7.3 journal : ni e-mail, ni clé, ni valeur ; un refus est journalisé', async () => {
    const p = porte();
    await appeler(p, 'GET', '/rest/v1/factures', { entetes: { 'X-Porte-Cle': 'mauvaise' } });
    await appeler(p, 'GET', '/rest/v1/factures', { entetes: { Authorization: 'Bearer inconnu' } });
    const lignes = p.evenements.map(ligneDeJournalPorte).join('\n');
    assert.match(lignes, /basePorte - table 401/);
    assert.ok(!/exemple\.fr|mauvaise|nnnn/.test(lignes), lignes);
  });
  test('7.4 connecteur Cloud SQL : options du connecteur (IP publique), pool de 3, un échec n\'est pas gardé, changement de mot de passe = nouveau pool', async () => {
    const pools = [];
    let echec = true;
    class FauxConnecteur { async getOptions(o) { if (echec) { echec = false; throw new Error('refus'); } return { stream: () => null, instance: o.instanceConnectionName, ipType: o.ipType }; } close() {} }
    class FauxPool {
      constructor(o) { this.o = o; pools.push(this); }
      on() {}
      async connect() { return { on() {}, removeListener() {}, query: async (sql, v) => ({ rows: [{ sql, v }] }), release: (casse) => { this.casse = casse; } }; }
      async end() { this.fini = true; }
    }
    const ouvrir = creerOuvreurCloudSql({ pg: async () => ({ Pool: FauxPool, types: { getTypeParser: () => (x) => x } }), connecteur: async () => FauxConnecteur });
    await assert.rejects(ouvrir(CONFIG), ErreurConnexionBase);
    const cx = await ouvrir(CONFIG);
    assert.equal(pools.length, 1);
    assert.equal(pools[0].o.max, 3);
    assert.equal(pools[0].o.ipType, 'PUBLIC');
    assert.equal(pools[0].o.instance, CONFIG.instance);
    assert.equal(pools[0].o.database, 'achats');
    assert.deepEqual((await cx.interroger('select 1', [])).rows[0].sql, 'select 1');
    cx.liberer(true);
    assert.equal(pools[0].casse, true);
    await ouvrir(CONFIG);
    assert.equal(pools.length, 1, 'même configuration : même pool');
    await ouvrir({ ...CONFIG, mot_de_passe: 'nouveau' });
    assert.equal(pools.length, 2);
  });
  test('7.5 connexion empruntée qui tombe entre deux requêtes (25P03) : erreur attrapée, connexion détruite ; saine : rendue sans écouteur en plus', async () => {
    const clients = [];
    class FauxConnecteur { async getOptions() { return {}; } close() {} }
    class FauxPool {
      on() {}
      async connect() {
        const client = Object.assign(new EventEmitter(), { query: async () => ({ rows: [] }), release(casse) { this.casse = casse; } });
        clients.push(client);
        return client;
      }
      async end() {}
    }
    const ouvrir = creerOuvreurCloudSql({ pg: async () => ({ Pool: FauxPool, types: { getTypeParser: () => (x) => x } }), connecteur: async () => FauxConnecteur });
    const coupure = () => Object.assign(new Error('terminating connection due to idle-in-transaction timeout'), { code: '25P03' });
    const tombee = await ouvrir(CONFIG);
    assert.doesNotThrow(() => clients[0].emit('error', coupure()));
    tombee.liberer();
    assert.equal(clients[0].casse, true);
    assert.doesNotThrow(() => clients[0].emit('error', coupure()), 'erreur tardive après destruction');
    const saine = await ouvrir(CONFIG);
    saine.liberer();
    assert.equal(clients[1].casse, undefined);
    assert.equal(clients[1].listenerCount('error'), 0);
  });
});

describe('8 branchement', () => {
  const index = readFileSync(new URL('../functions/src/index.js', import.meta.url), 'utf8');
  const code = index.replace(/\/\/.*$/gm, '');
  test('8.1 basePorte : Paris, 3 instances, invocation publique, compte porte-serveur ; aucun secret lié au déploiement (defineSecret)', () => {
    const bloc = code.slice(code.indexOf('export const basePorte = onRequest'));
    assert.match(bloc, /region: 'europe-west9'/);
    assert.match(bloc, /maxInstances: 3/);
    assert.match(bloc, /invoker: 'public'/);
    assert.match(bloc, /serviceAccount: compteDeService\('porte-serveur'\)/);
    assert.match(bloc, /verifyIdToken\(jeton, true\)/);
    assert.ok(!/defineSecret\([^)]*BASE_PORTE/.test(code));
    assert.ok(!/BASE_PORTE/.test(code), 'le nom des secrets ne vit que dans base/porte-base.js');
  });
  test('8.2 seul base/cloudsql.js charge le connecteur Cloud SQL, à la demande ; dépendance exacte', () => {
    const c = readFileSync(new URL('../functions/src/base/cloudsql.js', import.meta.url), 'utf8');
    assert.match(c, /await import\('@google-cloud\/cloud-sql-connector'\)/);
    assert.match(c, /await import\('pg'\)/);
    const pkg = JSON.parse(readFileSync(new URL('../functions/package.json', import.meta.url), 'utf8'));
    assert.match(pkg.dependencies['@google-cloud/cloud-sql-connector'], /^\d+\.\d+\.\d+$/);
    for (const f of ['porte-base.js', 'porte-requetes.js']) {
      const t = readFileSync(new URL(`../functions/src/base/${f}`, import.meta.url), 'utf8');
      assert.ok(!/cloud-sql-connector|['"]pg['"]/.test(t.replace(/\/\/.*$/gm, '')), f);
    }
  });
});

// ———————————————————————————————————————————————— PR A1 (29/11/2026) : l'ancienne voie de n8n, ouverte puis fermée par la marque de la base
describe('A1 voie de n8n : deux voies ouvertes sans la marque, listes fermées avec la marque (porte_n8n_fermee, posée par fermer_voie_n8n de 023)', () => {
  const RELATIONS_A1 = [
    ...RELATIONS,
    ...['decide_par', 'decide_par_id', 'motif_refus', 'chantier_id', 'etablissement_id', 'fournisseur_id', 'archivee_le', 'montant_ttc', 'fichier_path']
      .map((colonne) => ({ relation: 'factures', colonne, type: colonne.endsWith('_id') ? 'uuid' : 'text' })),
    { relation: 'couts_ia', colonne: 'id', type: 'uuid' }, { relation: 'couts_ia', colonne: 'cout', type: 'text' },
  ];
  const vide = (nom) => ({ nom, ensemble: false, composite: false, vide: true, noms: ['p_x'], modes: [], types: ['text'] });
  const FONCTIONS_A1 = [...FONCTIONS, ...RPC_PERMISES_N8N.map(vide), vide('relier_facture_chantier'), vide('confirmer_iban'), vide('revoquer_iban')];
  const MARQUE = { nom: MARQUE_N8N_FERMEE, ensemble: false, composite: false, vide: false, noms: [], modes: [], types: [] };
  const baseA1 = (fermee) => fausseBase(() => ({ rows: [] }), { relations: RELATIONS_A1, fonctions: fermee ? [...FONCTIONS_A1, MARQUE] : FONCTIONS_A1 });
  const appelee = (base, nom) => base.sqls().some((q) => q.includes(`"${nom}"`));

  test('A1-7 sans la marque : n8n appelle encore une fonction et écrit une autre table (comme avant) ; les factures lui sont fermées (26/12/2026)', async () => {
    let b = baseA1(false);
    let r = await appeler(porte({ base: b }), 'POST', '/rest/v1/rpc/basculer_favori_os', { entetes: N8N, corps: { p_cle: 'u1' } });
    assert.equal(r.statut, 200, r.corps);
    assert.ok(appelee(b, 'basculer_favori_os'));
    b = baseA1(false);
    r = await appeler(porte({ base: b }), 'PATCH', '/rest/v1/factures?id=eq.u1&statut=eq.a_valider', { entetes: N8N, corps: { statut: 'acceptee', decide_par: 'n8n', chantier_id: null } });
    assert.equal(r.statut, 403, r.corps);
    assert.deepEqual(b.sqls(), []);
    b = baseA1(false);
    r = await appeler(porte({ base: b }), 'POST', '/rest/v1/chantiers', { entetes: N8N, corps: { nom: 'Essai' } });
    assert.equal(r.statut, 201, r.corps);
  });

  test('RN8N-1 n8n ne crée ni ne remplit une facture par aucune route, avec ou sans la marque : 403 avant tout SQL et avant tout fichier', async () => {
    const tables = ['factures', 'factures_scans', 'lignes_facture_lues', 'lignes_facture_articles', 'factures_corrections', 'factures_decisions', 'factures_identite',
      'factures_controles_a_refaire', 'affectations_reparties'];
    const essais = [
      ...tables.flatMap((t) => [['POST', `/rest/v1/${t}`, { numero: 'A' }, 'ecriture_refusee'], ['PATCH', `/rest/v1/${t}?id=eq.u1`, { numero: 'A' }, 'ecriture_refusee']]),
      ...RPC_QUI_ECRIVENT_UNE_FACTURE.map((f) => ['POST', `/rest/v1/rpc/${f}`, { p_x: 'a' }, 'fonction_refusee']),
    ];
    for (const fermee of [true, false]) for (const [methode, url, corps, code] of essais) {
      const b = baseA1(fermee);
      const p = porte({ base: b });
      const r = await appeler(p, methode, url, { entetes: N8N, corps });
      assert.deepEqual([r.statut, r.json().code], [403, code], `${methode} ${url} marque=${fermee}`);
      assert.deepEqual(b.sqls(), [], `${methode} ${url} : la base n'est pas touchée`);
      assert.equal(p.fichiers.size, 0);
    }
    for (const fermee of [true, false]) {
      const b = baseA1(fermee);
      const p = porte({ base: b });
      const r = await appeler(p, 'POST', '/storage/v1/object/factures/a.pdf', { entetes: { ...N8N, 'Content-Type': 'application/pdf' }, brut: Buffer.from('%PDF-1.4\n%%EOF') });
      assert.deepEqual([r.statut, r.json().code], [403, 'ecriture_refusee'], r.corps);
      assert.deepEqual(b.sqls(), []);
      assert.equal(p.fichiers.size, 0);
    }
  });

  test('A1-8 avec la marque : fonction hors liste 403, colonne de décision 403, table hors liste 403 ; les fonctions permises, n8n_executions et couts_ia passent ; l’ajout et la relecture d’une facture non (26/12/2026)', async () => {
    const refus = async (methode, url, corps, code) => {
      const b = baseA1(true);
      const r = await appeler(porte({ base: b }), methode, url, { entetes: N8N, corps });
      assert.deepEqual([r.statut, r.json().code], [403, code], `${methode} ${url} ${JSON.stringify(corps)}`);
      assert.ok(!b.sqls().some((q) => /^(update|insert|select public\.")/.test(q)), `${methode} ${url} : aucun SQL de travail`);
      // Une facture est refusée avant même d'ouvrir la base (26/12/2026) ; le reste l'est dans la transaction, annulée.
      assert.ok(b.sqls().length === 0 || b.sqls().includes('rollback'), `${methode} ${url}`);
    };
    const passe = async (methode, url, corps, statut) => {
      const b = baseA1(true);
      const r = await appeler(porte({ base: b }), methode, url, { entetes: N8N, corps });
      assert.equal(r.statut, statut, `${methode} ${url} ${JSON.stringify(corps)} ${r.corps}`);
    };
    for (const f of ['rouvrir_facture', 'relier_facture_chantier', 'demander_ticket_n8n', 'lister_favoris_os']) await refus('POST', `/rest/v1/rpc/${f}`, { p_x: 'a' }, 'fonction_refusee');
    // Dans la liste fermée à n8n : refusées avant toute requête à la base, avec ou sans la marque.
    for (const f of ['confirmer_iban', 'revoquer_iban']) for (const fermee of [true, false]) {
      const b = baseA1(fermee);
      const r = await appeler(porte({ base: b }), 'POST', `/rest/v1/rpc/${f}`, { entetes: N8N, corps: { p_x: 'a' } });
      assert.deepEqual([r.statut, r.json().code], [403, 'fonction_refusee'], f);
      assert.deepEqual(b.sqls(), [], `${f} : la base n'est pas touchée`);
    }
    for (const f of RPC_PERMISES_N8N) await passe('POST', `/rest/v1/rpc/${f}`, { p_x: 'a' }, 200);
    for (const col of COLONNES_FACTURE_FERMEES_N8N.filter((c) => RELATIONS_A1.some((x) => x.relation === 'factures' && x.colonne === c))) {
      await refus('PATCH', '/rest/v1/factures?id=eq.u1', { numero: 'B', [col]: col === 'statut' ? 'acceptee' : null }, 'ecriture_refusee');
    }
    await refus('PATCH', '/rest/v1/factures?id=eq.u1', { statut: 'a_valider' }, 'ecriture_refusee');
    await refus('POST', '/rest/v1/factures', { numero: 'A', statut: 'acceptee' }, 'ecriture_refusee');
    await refus('POST', '/rest/v1/factures', [{ numero: 'A', statut: 'a_valider' }, { numero: 'B', decide_par: 'n8n' }], 'ecriture_refusee');
    await refus('POST', '/rest/v1/chantiers', { nom: 'Essai' }, 'ecriture_refusee');
    await refus('PATCH', '/rest/v1/etablissements_fournisseur?id=eq.u1', { siret: '1' }, 'ecriture_refusee');
    await refus('PATCH', '/rest/v1/factures?id=eq.u1', { numero: 'B', montant_ttc: '120' }, 'ecriture_refusee');
    await refus('POST', '/rest/v1/factures', { numero: 'A', statut: 'a_valider', fichier_path: 'factures/a.pdf' }, 'ecriture_refusee');
    await refus('POST', '/rest/v1/factures', { numero: 'A' }, 'ecriture_refusee');
    await passe('POST', '/rest/v1/n8n_executions', { statut: 'ok' }, 201);
    await passe('POST', '/rest/v1/couts_ia', { cout: '1' }, 201);
    // Les lectures de n8n et tout ce que fait l'écran ne changent pas.
    await passe('GET', '/rest/v1/factures?select=id', undefined, 200);
    const b = baseA1(true);
    const nav = await appeler(porte({ base: b }), 'POST', '/rest/v1/rpc/demander_ticket_n8n', { entetes: NAV, corps: { p_usage: 'ajoutFacture' } });
    assert.equal(nav.statut, 200, nav.corps);
  });

  test('A1-8b listes : aucune fonction interdite n’est permise ; les tables écrites par n8n et les colonnes fermées sont celles du relevé du 29/11', () => {
    for (const f of RPC_PERMISES_N8N) assert.ok(!RPC_INTERDITES_N8N.includes(f), f);
    assert.deepEqual([...TABLES_ECRITES_PAR_N8N], ['n8n_executions', 'couts_ia', 'courriels_recus', 'openrouter_cles_releves']);
    assert.ok(COLONNES_FACTURE_FERMEES_N8N.includes('statut') && COLONNES_FACTURE_FERMEES_N8N.includes('decide_par') && COLONNES_FACTURE_FERMEES_N8N.includes('etablissement_id'));
    assert.equal(MARQUE_N8N_FERMEE, 'porte_n8n_fermee');
  });
});

// Module Courrier V1, PR 1 (spec Courrier v12.3, §2.4, §4 ; migration 054) : la voie du robot « courrier », le dossier `courrier`, les types par dossier
// et le téléchargement. Chaque nom de test commence par le numéro du critère de la PR 1.
describe('Courrier PR 1 : voie du robot, dossier courrier, téléchargement', () => {
  const T = 1_800_000_000;
  const PDF = Buffer.from('%PDF-1.7 essai');
  const EML = Buffer.from('From: compta@exemple.test\r\nSubject: Facture (inventé)\r\n\r\nBonjour');
  const XML = Buffer.from('<?xml version="1.0"?><facture/>');
  const lien = async (p, chemin) => appeler(p, 'GET', `/storage/v1/object/sign/${chemin}?token=${jetonLien(CONFIG.cle_liens, chemin, T + 300)}`);

  test('1.1 la voie robot_courrier : rôle robot_courrier, par où robot:courrier, posés par creerAccesBase (jamais lus dans une requête)', async () => {
    assert.equal(ROLES.robot_courrier, 'robot_courrier');
    assert.equal(PAR_OU.robot_courrier, 'robot:courrier');
    assert.equal(UTILISATEUR_ROBOT_COURRIER, 'robot:courrier');
    assert.ok(Object.isFrozen(ROLES));
    const base = fausseBase(() => ({ rows: [{ x: 1 }] }));
    const acces = creerAccesBase({ ouvrirConnexion: base.ouvrir });
    await acces.dansTransaction(CONFIG, { voie: 'robot_courrier', utilisateur: UTILISATEUR_ROBOT_COURRIER }, false, async (cx) => cx.interroger('select 1'));
    assert.equal(base.sqls()[1], 'set local role robot_courrier');
    const pose = base.journal.find((j) => j.sql.startsWith("select set_config('app.espace_id'"));
    assert.deepEqual(pose.valeurs.slice(0, 2), [ESPACE, 'robot:courrier']);
    assert.equal(pose.valeurs[4], 'robot:courrier');
    assert.equal(base.sqls().at(-1), 'commit');
  });

  test('1.5 les voies d\'avant ne changent pas (rôles, dossier factures premier, types de factures)', () => {
    assert.deepEqual({ ...ROLES }, { navigateur: 'porte', n8n: 'robot_reflets', assistant: 'porte', assistant_claude: 'porte', assistant_chatgpt: 'porte', robot_courrier: 'robot_courrier', robot_lecture: 'robot_lecture', courrier_auto: 'porte', routine: 'porte', robot_copie: 'porte', robot_regles: 'porte', robot_tiers: 'robot_tiers', robot_comptage: 'robot_comptage' });
    assert.equal(DOSSIERS[0], 'factures'); // l'assistant lit DOSSIERS[0]
    assert.equal(TYPES_PAR_DOSSIER.factures, TYPES_FICHIER);
    assert.equal(String(TYPES_FICHIER), String(/^(application\/pdf|application\/octet-stream|image\/(png|jpeg|webp|gif|tiff|heic))$/));
  });

  test('1.6 la voie robot_courrier n\'a AUCUNE entrée HTTP : aucun en-tête ne la donne, la porte ne connaît que n8n et le navigateur', async () => {
    const src = readFileSync(new URL('../functions/src/base/porte-base.js', import.meta.url), 'utf8');
    const identifier = src.slice(src.indexOf('async function identifier('), src.indexOf('/** Ce que chaque voie a le droit de faire'));
    assert.ok(identifier.length > 100);
    assert.deepEqual([...identifier.matchAll(/voie: '([a-z0-9_]+)'/g)].map((m) => m[1]).sort(), ['n8n', 'navigateur', 'robot_copie']);   // PR 8 : la copie de nuit a SA voie HTTP (en-tête et secret à part) ; robot_courrier n'en a toujours aucune
    assert.doesNotMatch(identifier, /robot_courrier/);
    // Le point d'entrée des fonctions ne branche aucune route ni fonction pour le robot (il arrive en PR 5, en fonction planifiée sans HTTP).
    assert.doesNotMatch(readFileSync(new URL('../functions/src/index.js', import.meta.url), 'utf8'), /robot_courrier|robotCourrier/);
  });

  test('1.6 dépôt HTTP dans le dossier courrier : refusé à TOUTES les voies (n8n, écran), rien n\'est écrit', async () => {
    const p = porte({ maintenant: () => T * 1000 });
    for (const [type, contenu] of [['message/rfc822', EML], ['application/pdf', PDF], ['application/xml', XML]]) {
      assert.equal((await appeler(p, 'POST', '/storage/v1/object/courrier/1/a.eml', { entetes: { ...N8N, 'Content-Type': type, 'x-upsert': 'true' }, brut: contenu })).statut, 403, `n8n ${type}`);
      assert.equal((await appeler(p, 'POST', '/storage/v1/object/courrier/1/a.eml', { entetes: { ...NAV, 'Content-Type': type }, brut: contenu })).statut, 403, `écran ${type}`);
    }
    assert.equal((await appeler(p, 'POST', '/storage/v1/object/courrier/1/a.eml', { entetes: { 'Content-Type': 'message/rfc822' }, brut: EML })).statut, 401, 'sans identité');
    assert.equal(p.fichiers.size, 0);
  });

  test('1.4 le robot range un .eml dans courrier par la bibliothèque (jamais par la route), sans jamais écraser un fichier existant', async () => {
    const ecrits = new Map();
    const stockage = {
      async ecrire(bucket, nom, contenu, { contentType, remplacer }) {
        if (!remplacer && ecrits.has(nom)) { const { ErreurPorte } = await import('../functions/src/base/porte-requetes.js'); throw new ErreurPorte(409, 'Duplicate', 'Le fichier existe déjà.'); }
        ecrits.set(nom, { bucket, contenu, contentType, remplacer });
      },
    };
    const r = await rangerFichierCourrier({ stockage, bucket: 'reserve-essai' }, '1/abc123.eml', EML, 'message/rfc822');
    assert.deepEqual(r, { cle: 'courrier/1/abc123.eml', type: 'message/rfc822', existait: false });
    assert.equal(ecrits.get('courrier/1/abc123.eml').remplacer, false);
    const r2 = await rangerFichierCourrier({ stockage, bucket: 'reserve-essai' }, '1/abc123.eml', Buffer.from('autre contenu'), 'message/rfc822');
    assert.equal(r2.existait, true);
    assert.deepEqual(ecrits.get('courrier/1/abc123.eml').contenu, EML, 'le fichier en place est gardé');
    // XML et images aussi ; un chemin qui sort du dossier ou porte un nom de fichier exotique est refusé.
    assert.equal((await rangerFichierCourrier({ stockage, bucket: 'b' }, '1/abc/2', XML, 'text/xml')).type, 'text/xml');
    for (const mauvais of ['../x', '1/../x', '', '1//x', '1/a b.pdf', '1/.cache', 'a/b/c/d/e/f/g']) {
      await assert.rejects(rangerFichierCourrier({ stockage, bucket: 'b' }, mauvais, PDF, 'application/pdf'), (e) => e.code === 'chemin_refuse', mauvais);
    }
    await assert.rejects(rangerFichierCourrier({ stockage, bucket: 'b' }, '1/v', Buffer.alloc(0), 'application/pdf'), (e) => e.code === 'fichier_vide');
    await assert.rejects(rangerFichierCourrier({ stockage, bucket: 'b' }, '1/g', Buffer.alloc(20 * 1024 * 1024 + 1, 1), 'message/rfc822'), (e) => e.code === 'fichier_trop_gros');
  });

  test('1.4 dans factures, les types restent exactement ceux d\'avant (ni XML ni .eml) ; par la route, n8n n\'y dépose plus rien (26/12/2026)', async () => {
    const p = porte({ maintenant: () => T * 1000 });
    assert.equal(typeRangeable('factures', 'application/xml', XML), null);
    assert.equal(typeRangeable('factures', 'message/rfc822', EML), null);
    for (const [nom, type, brut] of [['a.xml', 'application/xml', XML], ['a.eml', 'message/rfc822', EML], ['b.pdf', 'application/octet-stream', Buffer.from('x')]]) {
      assert.equal((await appeler(p, 'POST', `/storage/v1/object/factures/${nom}`, { entetes: { ...N8N, 'Content-Type': type }, brut })).statut, 403, nom);
    }
    assert.equal(p.fichiers.size, 0);
  });

  test('1.10 types par dossier : le XML est permis dans courrier, refusé dans factures ; octet-stream sans « %PDF- » refusé dans courrier', async () => {
    assert.equal(typeRangeable('courrier', 'application/xml', XML), 'application/xml');
    assert.equal(typeRangeable('courrier', 'text/xml; charset=utf-8', XML), 'text/xml');
    assert.equal(typeRangeable('factures', 'application/xml', XML), null);
    assert.equal(typeRangeable('courrier', 'application/octet-stream', PDF), 'application/pdf', 'scanner : rangé comme PDF');
    assert.equal(typeRangeable('courrier', 'application/octet-stream', Buffer.from('MZ binaire')), null);
    assert.equal(typeRangeable('courrier', 'application/pdf', Buffer.from('<html>pas un pdf')), null, 'nommé PDF, pas un PDF');
    assert.equal(typeRangeable('courrier', 'message/rfc822', EML), 'message/rfc822');
    assert.equal(typeRangeable('inconnu', 'application/pdf', PDF), null);
    await assert.rejects(rangerFichierCourrier({ stockage: { ecrire: async () => assert.fail('rien ne doit être écrit') }, bucket: 'b' }, '1/x', Buffer.from('MZ'), 'application/octet-stream'), (e) => e.statut === 415);
  });

  test('1.11 SVG et HTML ne sont ni gardés (courrier ni factures) ni servis en ligne', async () => {
    for (const d of ['courrier', 'factures']) {
      assert.equal(typeRangeable(d, 'image/svg+xml', Buffer.from('<svg/>')), null, `svg ${d}`);
      assert.equal(typeRangeable(d, 'text/html', Buffer.from('<script>')), null, `html ${d}`);
    }
    const stockage = { ecrire: async () => {}, lire: async (b, nom) => ({ contenu: Buffer.from('<svg/>'), contentType: nom.endsWith('.svg') ? 'image/svg+xml' : 'text/html' }) };
    const p = porte({ maintenant: () => T * 1000, stockage });
    for (const chemin of ['courrier/1/x.svg', 'courrier/1/x.html', 'factures/x.svg', 'factures/x.html']) {
      const r = await lien(p, chemin);
      assert.equal(r.statut, 200, chemin);
      assert.equal(r.entetes['Content-Type'], 'application/octet-stream', chemin);
      assert.equal(r.entetes['Content-Disposition'], 'attachment', chemin);
    }
  });

  test('1.3 et 1.11 un XML et un .eml sont servis en téléchargement (octet-stream, attachment) ; un PDF et une image restent en ligne', async () => {
    const fichiers = {
      'courrier/1/e.eml': { contenu: EML, contentType: 'message/rfc822' },
      'courrier/1/f/1': { contenu: XML, contentType: 'application/xml' },
      'courrier/1/f/2': { contenu: XML, contentType: 'text/xml' },
      'courrier/1/f/3': { contenu: PDF, contentType: 'application/pdf' },
      'courrier/1/f/4': { contenu: Buffer.from('png'), contentType: 'image/png' },
      'factures/a.pdf': { contenu: PDF, contentType: 'application/pdf' },
      'factures/b.jpg': { contenu: Buffer.from('jpg'), contentType: 'image/jpeg' },
      'factures/c.bin': { contenu: PDF, contentType: 'application/octet-stream' },
    };
    const p = porte({ maintenant: () => T * 1000, stockage: { ecrire: async () => {}, lire: async (b, nom) => fichiers[nom] ?? null } });
    const attendu = {
      'courrier/1/e.eml': ['application/octet-stream', 'attachment'], 'courrier/1/f/1': ['application/octet-stream', 'attachment'],
      'courrier/1/f/2': ['application/octet-stream', 'attachment'], 'courrier/1/f/3': ['application/pdf', 'inline'], 'courrier/1/f/4': ['image/png', 'inline'],
      'factures/a.pdf': ['application/pdf', 'inline'], 'factures/b.jpg': ['image/jpeg', 'inline'], 'factures/c.bin': ['application/octet-stream', 'attachment'],
    };
    for (const [chemin, [type, disposition]] of Object.entries(attendu)) {
      const r = await lien(p, chemin);
      assert.equal(r.statut, 200, chemin);
      assert.equal(r.entetes['Content-Type'], type, chemin);
      assert.equal(r.entetes['Content-Disposition'], disposition, chemin);
      assert.equal(r.entetes['X-Content-Type-Options'], 'nosniff', chemin);
      assert.deepEqual(r.corps, fichiers[chemin].contenu, chemin);
    }
  });

  test('1.6 le navigateur obtient un lien signé vers un fichier de courrier (lecture avec les droits de l\'espace), n8n jamais', async () => {
    const r = await appeler(porte({ maintenant: () => T * 1000 }), 'POST', '/storage/v1/object/sign/courrier/1/f/3', { entetes: NAV, corps: {} });
    assert.equal(r.statut, 200);
    assert.match(r.json().signedURL, /^\/storage\/v1\/object\/sign\/courrier\/1\/f\/3\?token=/);
    assert.equal((await appeler(porte(), 'POST', '/storage/v1/object/sign/courrier/1/f/3', { entetes: N8N, corps: {} })).statut, 403);
    assert.deepEqual([...DOSSIERS_SANS_DEPOT_HTTP], ['courrier']);
  });
});

// 059 (vues et onglets, P8, 03/12/2026) : les préférences d'une personne pour ses listes passent par TROIS fonctions de la base, appelées par l'écran seulement (comme les favoris).
describe('P8 préférences par personne : la porte', () => {
  const TROIS = ['lister_preferences_personnes', 'enregistrer_preference_personne', 'retirer_preference_personne'];
  const CORPS = {
    lister_preferences_personnes: { p_type_liste: 'factures' },
    enregistrer_preference_personne: { p_genre: 'vue', p_type_liste: 'factures', p_cle: 'Mes impayés', p_contenu: { filtre: { statut: 'a_valider' } } },
    retirer_preference_personne: { p_genre: 'vue', p_type_liste: 'factures', p_cle: 'Mes impayés' },
  };
  test('P8.12 un appel n8n est refusé AVANT d\'ouvrir la base (403 fonction_refusee)', async () => {
    for (const f of TROIS) {
      const p = porte();
      const r = await appeler(p, 'POST', `/rest/v1/rpc/${f}`, { entetes: N8N, corps: CORPS[f] });
      assert.equal(r.statut, 403, f);
      assert.equal(r.json().code, 'fonction_refusee', f);
      assert.equal(p.base.journal.length, 0, `${f} : la connexion n'est jamais ouverte`);
    }
  });
  test('P8.12 un appel du navigateur est accepté ; la personne passée à la base est celle du jeton vérifié, jamais celle du corps', async () => {
    for (const f of TROIS) {
      const base = fausseBase((sql) => (/lister_preferences_personnes/.test(sql) ? { rows: [{ genre: 'vue', type_liste: 'factures', cle: 'x', contenu: {} }] } : { rows: [{ valeur: true }] }));
      const p = porte({ base });
      const r = await appeler(p, 'POST', `/rest/v1/rpc/${f}`, { entetes: NAV, corps: CORPS[f] });
      assert.equal(r.statut, 200, `${f} : ${r.corps}`);
      const pose = base.journal.find((j) => j.sql.startsWith("select set_config('app.espace_id'"));
      assert.equal(pose.valeurs[0], ESPACE);
      assert.equal(pose.valeurs[1], 'lea@exemple.fr', `${f} : la personne est l'e-mail du jeton vérifié`);
      assert.equal(pose.valeurs[4], 'ecran', `${f} : la voie est l'écran`);
      assert.ok(base.journal.some((j) => j.sql.includes(f)), `${f} : la fonction est bien appelée`);
    }
  });
  test('P8.12 la personne ne se passe PAS en paramètre : un paramètre « utilisateur » ou « personne » est refusé, la base n\'est pas appelée', async () => {
    for (const f of TROIS) {
      for (const extra of [{ p_utilisateur: 'intrus@exemple.fr' }, { p_personne: 'intrus@exemple.fr' }, { utilisateur: 'intrus@exemple.fr' }]) {
        const base = fausseBase();
        const r = await appeler(porte({ base }), 'POST', `/rest/v1/rpc/${f}`, { entetes: NAV, corps: { ...CORPS[f], ...extra } });
        assert.equal(r.statut, 400, `${f} ${Object.keys(extra)[0]}`);
        assert.ok(!base.journal.some((j) => j.sql.includes(f)), `${f} : jamais appelée avec un paramètre inconnu`);
      }
    }
  });
  test('P8.12 le contenu part en JSON (texte), le texte avec du code reste du texte (jamais collé dans le SQL), un null JSON arrive en NULL SQL (la base le refuse)', async () => {
    const base = fausseBase(() => ({ rows: [{ valeur: true }] }));
    const code = '<script>alert(1)</script>';
    await appeler(porte({ base }), 'POST', '/rest/v1/rpc/enregistrer_preference_personne', { entetes: NAV, corps: { ...CORPS.enregistrer_preference_personne, p_cle: code, p_contenu: { nom: code } } });
    const e = base.journal.find((j) => j.sql.includes('enregistrer_preference_personne'));
    assert.ok(e.valeurs.includes(code), 'la clé part en paramètre');
    assert.ok(!e.sql.includes(code), 'aucun texte de l\'écran dans la requête SQL');
    assert.ok(e.valeurs.includes(JSON.stringify({ nom: code })));
    const base2 = fausseBase(() => ({ rows: [{ valeur: true }] }));
    await appeler(porte({ base: base2 }), 'POST', '/rest/v1/rpc/enregistrer_preference_personne', { entetes: NAV, corps: { ...CORPS.enregistrer_preference_personne, p_contenu: null, p_type_liste: null } });
    const e2 = base2.journal.find((j) => j.sql.includes('enregistrer_preference_personne'));
    assert.equal(e2.valeurs.filter((v) => v === null).length, 2, 'les deux null JSON arrivent en NULL SQL');
  });
  test('P8.13 aucune table de préférences lisible (écran, assistant), aucune action /action, aucune fonction pour l\'assistant', async () => {
    for (const liste of [LECTURES_NAVIGATEUR, LECTURES_ASSISTANT]) assert.ok(!liste.some((n) => /preference/.test(n)), 'aucune table ni vue de préférences dans les lectures');
    assert.ok(!RPC_ASSISTANT.some((n) => /preference/.test(n)));
    for (const n of TROIS) {
      const p = porte();
      assert.equal((await appeler(p, 'GET', '/rest/v1/preferences_personnes?select=*', { entetes: NAV })).statut, 403, 'la table n\'est pas lisible par l\'écran');
      assert.equal((await appeler(p, 'POST', '/rest/v1/preferences_personnes', { entetes: NAV, corps: { cle: 'x' } })).statut, 403, 'ni écrite');
      assert.equal((await appeler(p, 'POST', `/action/${n}`, { entetes: NAV, corps: CORPS[n] })).statut, 404, `${n} : aucune action /action`);
      assert.equal(p.base.journal.length, 0, 'la base n\'est jamais ouverte');
    }
    for (const nom of [...ACTIONS_ACHATSBASE, ...ACTIONS_COURRIER]) assert.ok(!/preference/.test(nom), `${nom} : aucune action des services ne touche aux préférences`);
  });
  test('P8.7 base indisponible pendant un appel de préférence → 503 sans détail (jamais une liste vide)', async () => {
    for (const f of TROIS) {
      const p = porte({ base: { ouvrir: async () => { throw new ErreurConnexionBase('08006'); } } });
      const r = await appeler(p, 'POST', `/rest/v1/rpc/${f}`, { entetes: NAV, corps: CORPS[f] });
      assert.equal(r.statut, 503, f);
      assert.equal(r.json().code, 'base_injoignable', f);
    }
  });
  test('P8.14 une lecture qui échoue rend une erreur propre, jamais une liste vide : la porte n\'avale pas l\'erreur (l\'ÉCRAN, en P2, la traitera comme « pas de préférence », spec 7.1)', async () => {
    const base = fausseBase((sql) => { if (/lister_preferences_personnes/.test(sql)) throw Object.assign(new Error('Accès refusé.'), { code: 'P0001', detail: 'acces_base_refuse' }); return { rows: [] }; });
    const r = await appeler(porte({ base }), 'POST', '/rest/v1/rpc/lister_preferences_personnes', { entetes: NAV, corps: CORPS.lister_preferences_personnes });
    assert.equal(r.statut, 400);
    assert.equal(r.json().details, 'acces_base_refuse');
    assert.notDeepEqual(r.json(), []);
    const base2 = fausseBase((sql) => { if (/lister_preferences_personnes/.test(sql)) throw new Error('panne inattendue'); return { rows: [] }; });
    const r2 = await appeler(porte({ base: base2 }), 'POST', '/rest/v1/rpc/lister_preferences_personnes', { entetes: NAV, corps: CORPS.lister_preferences_personnes });
    assert.equal(r2.statut, 500);
  });
});

describe('étoile d\'un module éteint : la porte refuse avant la base', () => {
  const garde = (modules) => creerServiceEcheances({ lireConfiguration: async () => CONFIG, ouvrirConnexion: async () => { throw new Error('jamais'); }, lireReglageModules: async () => ({ etat: 'present', brut: modules }),
    modulesActifs: (b) => b, modulesReserves: (r) => (r.brut.includes('reserve') ? ['echeances'] : []), comptesTitulaires: [] });
  const poser = (p, genre) => appeler(p, 'POST', '/rest/v1/rpc/basculer_favori_os', { entetes: NAV, corps: { p_genre: genre, p_cle: 'x' } });
  test('éteint ou réservé à un autre : 403, base jamais ouverte, pour les trois genres', async () => {
    for (const modules of [[], ['echeances', 'reserve']]) {
      const base = fausseBase();
      let ouvertures = 0;
      const ouvrir = base.ouvrir;
      base.ouvrir = async (...a) => { ouvertures += 1; return ouvrir(...a); };
      const p = porte({ base, servicesEcran: [garde(modules)] });
      for (const genre of ['echeance', 'echeance_salarie', 'echeance_objet']) assert.equal((await poser(p, genre)).statut, 403, `${genre} ${modules}`);
      assert.equal(ouvertures, 0);
    }
  });
  test('allumé : l\'étoile passe la garde ; les autres genres ne la voient pas, module éteint ou non', async () => {
    const fonctions = [...FONCTIONS];
    for (const [modules, genre] of [[['echeances'], 'echeance'], [[], 'chantier']]) {
      const r = await poser(porte({ base: fausseBase(undefined, { fonctions }), servicesEcran: [garde(modules)] }), genre);
      assert.notEqual(r.statut, 403, genre);
    }
  });
});
