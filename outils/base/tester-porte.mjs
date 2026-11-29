#!/usr/bin/env node
// Joue la VRAIE porte de la base (functions/src/base/porte-base.js) devant un PostgreSQL 17 JETABLE où le plan (outils/base/migrations) est installé
// (relecture Fable du 26/11/2026 : les tests de tests/base-porte*.test.js simulent `pg` ; ici, le catalogue, `set local role`, set_config(…, true) et la
// réutilisation d'une connexion du pool sont vérifiés contre la vraie base). Lancé à part, comme tester.js (pas dans la suite de tests) :
//   node outils/base/tester-porte.mjs
// Prérequis : Postgres.app (PostgreSQL 17) ou PG_BIN ; `npm ci` dans functions/ (paquet `pg`). Même prudence que tester.js : refuse PGHOST / DATABASE_URL,
// prise locale seulement (listen_addresses vide), arrêt par « pg_ctl stop -D » et effacement du seul dossier temporaire créé.
// Pool d'UNE connexion : chaque requête réutilise la même, ce qui prouve qu'aucun réglage (espace, personne, rôle) ne reste d'un appel à l'autre.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath, pathToFileURL } from 'node:url';

if (process.env.PGHOST || process.env.PGHOSTADDR || process.env.DATABASE_URL) {
  console.error('Refus : PGHOST, PGHOSTADDR ou DATABASE_URL est défini. Ce script ne joue que sur une base jetable : retire ces variables.');
  process.exit(2);
}
const RACINE_DEPOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const BIN = process.env.PG_BIN || path.join(os.homedir(), 'Applications/Postgres.app/Contents/Versions/17/bin');
for (const n of ['initdb', 'pg_ctl', 'psql']) if (!fs.existsSync(path.join(BIN, n))) { console.error(`Introuvable : ${path.join(BIN, n)}`); process.exit(2); }
const ENV = { PATH: process.env.PATH || '/usr/bin:/bin', HOME: os.homedir(), TMPDIR: os.tmpdir(), LC_ALL: 'C' };
const lancer = (n, a) => spawnSync(path.join(BIN, n), a, { encoding: 'utf8', env: ENV });

const racine = fs.mkdtempSync(path.join(os.tmpdir(), 'pp-'));
const D = path.join(racine, 'd');
const port = 55001 + Math.floor(Math.random() * 4900);
let demarre = false;
let echecs = 0;

function verifier(nom, fn) {
  return Promise.resolve().then(fn).then(() => console.log(`ok   ${nom}`), (e) => { echecs += 1; console.log(`ÉCHEC ${nom} : ${e.message}`); });
}

try {
  let r = lancer('initdb', ['-D', D, '-U', 'plan_admin', '--auth=trust', '-E', 'UTF8', '--locale=C', '--no-instructions']);
  if (r.status) throw new Error(r.stderr);
  r = lancer('pg_ctl', ['start', '-D', D, '-w', '-l', path.join(racine, 'log'), '-o', `-k "${racine}" -p ${port} -c listen_addresses='' -c fsync=off`]);
  if (r.status) throw new Error(r.stderr);
  demarre = true;
  const psql = (base, args) => lancer('psql', ['-X', '-q', '-v', 'ON_ERROR_STOP=1', '-h', racine, '-p', String(port), '-U', 'plan_admin', '-d', base, ...args]);
  r = psql('postgres', ['-c', 'create database plan']);
  if (r.status) throw new Error(r.stderr);
  const dossier = path.join(RACINE_DEPOT, 'outils/base/migrations');
  for (const f of fs.readdirSync(dossier).filter((x) => x.endsWith('.sql')).sort()) {
    r = psql('plan', ['-f', path.join(dossier, f)]);
    if (r.status) throw new Error(`${f} : ${r.stderr}`);
  }
  // Comme le plan C de Cloud SQL : un compte de connexion sans droit propre, membre des rôles porte et robot_reflets.
  r = psql('plan', ['-c', 'create role porte_fn login noinherit in role porte, robot_reflets']);
  if (r.status) throw new Error(r.stderr);

  const require = createRequire(path.join(RACINE_DEPOT, 'functions/package.json'));
  const pg = require('pg');
  const { creerTypes } = await import(pathToFileURL(path.join(RACINE_DEPOT, 'functions/src/pilotage/postgres.js')));
  const pb = await import(pathToFileURL(path.join(RACINE_DEPOT, 'functions/src/base/porte-base.js')));
  const ab = await import(pathToFileURL(path.join(RACINE_DEPOT, 'functions/src/base/achats-base.js')));
  const pool = new pg.Pool({ host: racine, port, user: 'porte_fn', database: 'plan', max: 1, types: creerTypes(pg.types) });
  const ouvrir = async () => { const c = await pool.connect(); return { interroger: (s, v) => (v?.length ? c.query(s, v) : c.query(s)), liberer: (x) => c.release(x ? true : undefined) }; };
  let espace = 'esp-a';
  const cleN8n = 'n'.repeat(64);
  const configuration = async () => pb.validerConfiguration(JSON.stringify({ instance: 'projet-essai:europe-west9:base', base: 'plan', utilisateur: 'porte_fn', mot_de_passe: 'x', espace, bucket: 'reserve-essai', cle_liens: 'k'.repeat(48), origines: [] }));
  // PR A6 : le service des Achats (route /action de la porte, et voies d'assistant appelées directement, comme le serveur MCP).
  let comptesAssistant = ['lea@exemple.fr'];
  const achats = ab.creerServiceAchatsBase({ lireConfiguration: configuration, ouvrirConnexion: ouvrir, estCompteAutorise: async (e) => comptesAssistant.includes(e) });
  const g = pb.creerGestionnaireBasePorte({
    serviceAchats: achats,
    lireConfiguration: configuration,
    lireCleN8n: async () => cleN8n,
    verifierJeton: async (j) => ({ email: `${j}@exemple.fr`, email_verified: true, role: 'authenticated', espace_base: espace }),
    estCompteAutorise: async () => true,
    ouvrirConnexion: ouvrir,
    stockage: {},
    originesParDefaut: () => [],
  });
  const appel = async (methode, url, entetes = {}, corps) => {
    const h = Object.fromEntries(Object.entries(entetes).map(([k, v]) => [k.toLowerCase(), v]));
    const res = { statut: 0, e: {}, corps: '', status(s) { this.statut = s; return this; }, set(k, v) { if (typeof k === 'object') Object.assign(this.e, k); else this.e[k] = v; return this; }, send(b) { this.corps = b; }, end() {} };
    await g({ method: methode, originalUrl: url, headers: h, body: corps, get: (n) => h[n.toLowerCase()] }, res);
    let json = null;
    try { json = res.corps ? JSON.parse(res.corps) : null; } catch { json = null; }
    return { statut: res.statut, json, entetes: res.e };
  };
  const N = { 'X-Porte-Cle': cleN8n };
  const NAV = (u) => ({ Authorization: `Bearer ${u}` });
  const etat = async () => {
    const c = await pool.connect();
    try { return (await c.query("select current_user as u, coalesce(current_setting('app.espace_id', true), '') as e, coalesce(current_setting('app.utilisateur', true), '') as q")).rows[0]; } finally { c.release(); }
  };
  const propre = async () => { const x = await etat(); assert.equal(x.u, 'porte_fn'); assert.equal(x.e, ''); assert.equal(x.q, ''); };

  let idA = null;
  await verifier('1 n8n écrit deux chantiers (rôle robot_reflets, espace de la configuration), valeur piégée stockée telle quelle', async () => {
    const r1 = await appel('POST', '/rest/v1/chantiers?select=id,nom,code,espace_id', { ...N, Prefer: 'return=representation' }, [{ nom: 'Chantier A', code: 'A1' }, { nom: "O'Brien; drop table chantiers;--", code: 'A2' }]);
    assert.equal(r1.statut, 201, JSON.stringify(r1.json));
    assert.equal(r1.json.length, 2);
    assert.ok(r1.json.every((l) => l.espace_id === 'esp-a'));
    idA = r1.json[0].id;
  });
  await verifier('2 après la transaction, la connexion réutilisée ne garde ni rôle, ni espace, ni personne', propre);
  await verifier('3 doublon ignoré (SAVEPOINT) avec resolution=ignore-duplicates ; sans elle → 409', async () => {
    const r1 = await appel('POST', '/rest/v1/chantiers?on_conflict=code&select=id', { ...N, Prefer: 'resolution=ignore-duplicates,return=representation' }, [{ nom: 'x', code: 'A1' }, { nom: 'Chantier A3', code: 'A3' }]);
    assert.equal(r1.statut, 201, JSON.stringify(r1.json));
    assert.equal(r1.json.length, 1);
    assert.equal((await appel('POST', '/rest/v1/chantiers', N, { nom: 'x', code: 'A1' })).statut, 409);
  });
  await verifier('4 un espace_id forcé dans le corps est ignoré : la base range la ligne dans l\'espace de la configuration', async () => {
    const r1 = await appel('POST', '/rest/v1/chantiers?select=espace_id', { ...N, Prefer: 'return=representation' }, { nom: 'pirate', code: 'P1', espace_id: 'esp-b' });
    assert.equal(r1.statut, 201, JSON.stringify(r1.json));
    assert.deepEqual(r1.json, [{ espace_id: 'esp-a' }]);
  });
  await verifier('5 navigateur : lecture avec count=exact → Content-Range ; filtres in / ilike / is', async () => {
    const r1 = await appel('GET', '/rest/v1/chantiers?select=id,nom,code&order=code.asc&limit=2&offset=0', { ...NAV('lea'), Prefer: 'count=exact' });
    assert.equal(r1.statut, 200, JSON.stringify(r1.json));
    assert.equal(r1.entetes['Content-Range'], '0-1/4');
    const r2 = await appel('GET', '/rest/v1/chantiers?select=code&code=in.(A1,"A3")&nom=ilike.*chantier*&order=code.desc', NAV('lea'));
    assert.deepEqual(r2.json, [{ code: 'A3' }, { code: 'A1' }]);
  });
  await verifier('6 navigateur : favoris_os, tickets_n8n, journal_modifications refusés (liste blanche) ; table inconnue 404 ; colonne inconnue 400', async () => {
    for (const t of ['favoris_os', 'tickets_n8n', 'journal_modifications']) assert.equal((await appel('GET', `/rest/v1/${t}?limit=1`, NAV('lea'))).statut, 403, t);
    assert.equal((await appel('GET', '/rest/v1/pg_authid', N)).statut, 404);
    assert.equal((await appel('GET', '/rest/v1/chantiers?select=mot_de_passe', NAV('lea'))).statut, 400);
  });
  await verifier('7 navigateur : les 3 fonctions permises répondent (catalogue des fonctions réel), une autre est refusée', async () => {
    assert.equal((await appel('POST', '/rest/v1/rpc/lister_favoris_os', NAV('lea'), {})).statut, 200);
    const t = await appel('POST', '/rest/v1/rpc/demander_ticket_n8n', NAV('lea'), { p_usage: 'actions' });
    assert.equal(t.statut, 200, JSON.stringify(t.json));
    assert.ok(t.json !== null && t.json !== '', 'un ticket est rendu');
    assert.equal((await appel('POST', '/rest/v1/rpc/consommer_ticket', NAV('lea'), { p_ticket: 'x', p_usage: 'actions' })).statut, 403);
  });
  await verifier('8 n8n : fonction d\'installation refusée ; PATCH puis lecture en objet unique ; par où = n8n posé par la base', async () => {
    assert.equal((await appel('POST', '/rest/v1/rpc/poser_socle', N, {})).statut, 403);
    // « par_ou » envoyé par la requête : ignoré ; la base écrit la voie posée par la porte (app.par_ou = n8n, migration 012).
    const p = await appel('PATCH', `/rest/v1/chantiers?id=eq.${idA}&select=nom`, { ...N, Prefer: 'return=representation' }, { nom: 'Chantier A bis', par_ou: 'ecran' });
    assert.equal(p.statut, 200, JSON.stringify(p.json));
    const o = await appel('GET', `/rest/v1/chantiers?select=nom,par_ou&id=eq.${idA}`, { ...N, Accept: 'application/vnd.pgrst.object+json' });
    assert.deepEqual(o.json, { nom: 'Chantier A bis', par_ou: 'n8n' });
  });
  await verifier('9 navigateur : POST d\'une table refusé', async () => {
    assert.equal((await appel('POST', '/rest/v1/chantiers', NAV('lea'), { nom: 'x', code: 'Z' })).statut, 403);
  });

  // ———————————————— PR A6 : archiver et désarchiver par la porte (une porte par action), qui = e-mail vérifié, par où = la voie
  const admin = (sql) => { const x = psql('plan', ['-t', '-A', '-F', '|', '-c', sql]); if (x.status) throw new Error(x.stderr); return x.stdout.trim(); };
  const traces = (id) => admin(`select coalesce(i.archive_par, '') || '|' || coalesce(i.par_ou, '') || '|' || (i.archive_le is not null)::text from public.factures_identite i where i.id = '${id}'`);
  const journalArchivage = (id) => admin(`select string_agg(action || ':' || qui, ',' order by id) from public.journal_modifications where enregistrement_id = '${id}' and table_nom = 'factures'`);
  let fRefusee = null;
  let fAValider = null;
  await verifier('A6-0 préparation : n8n ajoute deux factures (vue factures) puis en refuse une (décision avec la personne)', async () => {
    const r1 = await appel('POST', '/rest/v1/factures?select=id', { ...N, Prefer: 'return=representation' }, ['A6-1', 'A6-2'].map((numero) => ({ fournisseur: 'Fournisseur A6', numero, date_facture: '2026-11-02', montant_ht: 100, montant_tva: 20, montant_ttc: 120, extraction: { numero, fournisseur: { siren: '770000006' } } })));
    assert.equal(r1.statut, 201, JSON.stringify(r1.json));
    [fRefusee, fAValider] = r1.json.map((l) => l.id);
    const r2 = await appel('PATCH', `/rest/v1/factures?id=eq.${fRefusee}`, N, { statut: 'refusee', motif_refus: 'Doublon pour l’essai A6', decide_par: 'lea@exemple.fr', decide_par_id: '00000000-0000-4000-8000-000000000a06' });
    assert.ok(r2.statut === 204 || r2.statut === 200, JSON.stringify(r2.json));
    assert.equal(admin(`select statut from public.factures where id = '${fRefusee}'`), 'refusee');
  });
  await verifier('A6-1 écran : POST /action/archiver_facture → archivée, archivee_par = l’e-mail du jeton, par_ou = ecran, le journal note cet e-mail', async () => {
    const r = await appel('POST', '/action/archiver_facture', NAV('lea'), { facture_id: fRefusee });
    assert.equal(r.statut, 200, JSON.stringify(r.json));
    assert.deepEqual(r.json, { ok: true });
    assert.equal(traces(fRefusee), 'lea@exemple.fr|ecran|true');
    assert.match(journalArchivage(fRefusee), /archiver:lea@exemple\.fr/);
    assert.equal(admin(`select archivee_par from public.factures where id = '${fRefusee}'`), 'lea@exemple.fr');
  });
  await verifier('A6-4 refus de la BASE traduits : déjà archivée, « à valider », introuvable, pas archivée ; jamais le texte de pg', async () => {
    const deja = await appel('POST', '/action/archiver_facture', NAV('lea'), { facture_id: fRefusee });
    assert.deepEqual([deja.statut, deja.json.code, deja.json.message], [409, 'archivage_deja_fait', 'Cette facture est déjà archivée.']);
    const aValider = await appel('POST', '/action/archiver_facture', NAV('lea'), { facture_id: fAValider });
    assert.deepEqual([aValider.statut, aValider.json.code], [409, 'archivage_facture_non_decidee']);
    assert.equal(aValider.json.message, 'Une facture « à valider » ne s\'archive pas : accepte-la ou refuse-la d\'abord.');
    const absente = await appel('POST', '/action/archiver_facture', NAV('lea'), { facture_id: '00000000-0000-4000-8000-0000000000ff' });
    assert.deepEqual([absente.statut, absente.json.code, absente.json.message], [404, 'facture_introuvable', 'Facture introuvable.']);
    const pasArchivee = await appel('POST', '/action/desarchiver_facture', N, { facture_id: fAValider });
    assert.deepEqual([pasArchivee.statut, pasArchivee.json.code, pasArchivee.json.message], [409, 'facture_non_archivee', 'Cette facture n\'est pas archivée.']);
    for (const x of [deja, aValider, absente, pasArchivee]) assert.ok(!/Archivage refusé|Désarchivage refusé|Facture introuvable :/.test(JSON.stringify(x.json)), 'jamais le texte de pg');
    assert.equal(traces(fAValider), '|n8n|false', 'rien n’a changé (par où reste celui de l’ajout par n8n)');
  });
  await verifier('A6-5 écran : désarchiver par la même route ; la base note le désarchivage avec l’e-mail', async () => {
    const r = await appel('POST', '/action/desarchiver_facture', NAV('lea'), { facture_id: fRefusee });
    assert.equal(r.statut, 200, JSON.stringify(r.json));
    assert.equal(traces(fRefusee).split('|')[2], 'false');
    assert.equal(traces(fRefusee).split('|')[1], 'ecran');
    assert.match(journalArchivage(fRefusee), /lea@exemple\.fr/);
  });
  await verifier('A6-3 n8n : POST /action/archiver_facture → archivee_par = n8n, par_ou = n8n ; l’ancien appel RPC desarchiver_facture par n8n marche encore (voie gardée cette nuit)', async () => {
    const r = await appel('POST', '/action/archiver_facture', N, { facture_id: fRefusee });
    assert.equal(r.statut, 200, JSON.stringify(r.json));
    assert.equal(traces(fRefusee), 'n8n|n8n|true');
    const ancien = await appel('POST', '/rest/v1/rpc/desarchiver_facture', N, { p_facture_id: fRefusee, p_qui: 'n8n' });
    assert.equal(ancien.statut, 200, JSON.stringify(ancien.json));
    assert.equal(traces(fRefusee).split('|')[2], 'false');
    const ancienArchiver = await appel('POST', '/rest/v1/rpc/archiver_facture', N, { p_facture_id: fRefusee, p_qui: 'n8n' });
    assert.equal(ancienArchiver.statut, 200, JSON.stringify(ancienArchiver.json));
    assert.equal((await appel('POST', '/action/desarchiver_facture', N, { facture_id: fRefusee })).statut, 200);
  });
  await verifier('A6-2 assistants (service appelé directement, comme le serveur MCP) : par_ou = assistant:claude, assistant:chatgpt, assistant ; archivee_par = l’e-mail de la connexion', async () => {
    for (const [voie, parOu] of [['assistant_claude', 'assistant:claude'], ['assistant_chatgpt', 'assistant:chatgpt'], ['assistant', 'assistant']]) {
      assert.deepEqual(await achats.executer({ voie, email: 'Lea@Exemple.fr' }, { action: 'archiver_facture', facture_id: fRefusee }), { ok: true });
      assert.equal(traces(fRefusee), `lea@exemple.fr|${parOu}|true`, voie);
      await achats.executer({ voie, email: 'lea@exemple.fr' }, { action: 'desarchiver_facture', facture_id: fRefusee });
      assert.equal(traces(fRefusee).split('|')[1], parOu, voie);
    }
    // Compte non autorisé : refusé avant d'ouvrir la base (rien ne change).
    comptesAssistant = [];
    await assert.rejects(achats.executer({ voie: 'assistant_claude', email: 'lea@exemple.fr' }, { action: 'archiver_facture', facture_id: fRefusee }), { statut: 403 });
    comptesAssistant = ['lea@exemple.fr'];
    assert.equal(traces(fRefusee).split('|')[2], 'false');
  });
  // ———————————————— PR A15-1 : les trois gestes IBAN par la porte ; qui = e-mail vérifié, par où = la voie ; n8n refusé avant la base (la base exige une personne)
  const AIDES = path.join(RACINE_DEPOT, 'outils/base/tests/aides.inc');
  let i6 = null;
  const verif = (id) => admin(`select coalesce(c.confirme_par, '') || '|' || coalesce(c.par_ou, '') || '|' || coalesce(c.revoque_par, '') || '|' || coalesce(c.motif_revocation_type, '') from public.ibans_confirmes c where c.id = '${id}'`);
  const active = () => admin(`select coalesce(string_agg(id::text, ','), '') from public.ibans_confirmes where fournisseur_id = '${i6.four}' and revoque_le is null`);
  await verifier('I6-0 préparation : un fournisseur, sa facture acceptée et son IBAN vérifié (aides des tests, données inventées)', async () => {
    const x = psql('plan', ['-t', '-A', '-F', '|', '-f', AIDES, '-c', "select set_config('app.par_ou', 'ecran', false)", '-c',
      "select fournisseur_id || '|' || facture_id from pg_temp.peupler('esp-a', 'MARQI', '7700011')"]);
    if (x.status) throw new Error(x.stderr);
    const [four, facture] = x.stdout.trim().split('\n').at(-1).split('|');
    i6 = { four, facture, iban: 'FR7630006000011234567890189' };
    assert.match(active(), /^[0-9a-f-]{36}$/);
  });
  await verifier('I6-1 écran : « Le fournisseur a changé d’IBAN » (iban_change) → revoque_par = l’e-mail, par_ou = ecran, type iban_change', async () => {
    const id = active();
    const r = await appel('POST', '/action/iban_change', NAV('lea'), { id, motif: 'Nouvelle banque depuis octobre' });
    assert.equal(r.statut, 200, JSON.stringify(r.json));
    assert.deepEqual(r.json, { ok: true });
    assert.equal(verif(id).split('|').slice(1).join('|'), 'ecran|lea@exemple.fr|iban_change');
    const deja = await appel('POST', '/action/iban_change', NAV('lea'), { id, motif: 'Encore' });
    assert.deepEqual([deja.statut, deja.json.code, deja.json.message], [409, 'iban_deja_revoque', 'Cet IBAN n\'est déjà plus vérifié.']);
  });
  await verifier('I6-2 écran : « L’IBAN est exact » (iban_exact) → confirme_par = l’e-mail, par_ou = ecran, la réponse devient le moyen de vérification', async () => {
    const r = await appel('POST', '/action/iban_exact', NAV('lea'), { fournisseur_id: i6.four, iban: i6.iban, facture_id: i6.facture, reponse: 'M. Martin au 04 00 00 00 00' });
    assert.equal(r.statut, 200, JSON.stringify(r.json));
    const id = active();
    assert.equal(verif(id), 'lea@exemple.fr|ecran||');
    assert.equal(admin(`select moyen_verification from public.ibans_confirmes where id = '${id}'`), 'M. Martin au 04 00 00 00 00');
  });
  await verifier('I6-3 assistant Claude : « L’IBAN est faux » (iban_faux) → declare_par = l’e-mail, par_ou = assistant:claude ; la vérification active est retirée (type autre)', async () => {
    const id = active();
    assert.deepEqual(await achats.executer({ voie: 'assistant_claude', email: 'Lea@Exemple.fr' }, { action: 'iban_faux', fournisseur_id: i6.four, iban: i6.iban, reponse: 'Le gérant dit que ce n’est pas son compte' }), { ok: true });
    assert.equal(admin(`select declare_par || '|' || par_ou || '|' || reponse || '|' || (facture_id is null)::text from public.ibans_faux where fournisseur_id = '${i6.four}'`),
      'lea@exemple.fr|assistant:claude|Le gérant dit que ce n’est pas son compte|true');
    assert.equal(verif(id).split('|').slice(2).join('|'), 'lea@exemple.fr|autre');
    assert.equal(active(), '');
  });
  await verifier('I6-4 un IBAN déclaré faux ne se vérifie plus : iban_exact → 409 « Cet IBAN a été déclaré faux : il ne peut pas être vérifié. »', async () => {
    const r = await appel('POST', '/action/iban_exact', NAV('lea'), { fournisseur_id: i6.four, iban: i6.iban, facture_id: i6.facture, reponse: 'Nouvel appel' });
    assert.deepEqual([r.statut, r.json.code, r.json.message], [409, 'iban_declare_faux', 'Cet IBAN a été déclaré faux : il ne peut pas être vérifié.']);
    assert.equal(active(), '');
  });
  await verifier('I6-5 n8n : les trois gestes refusés (403, « Ce geste demande une personne. ») ; les fonctions nouvelles refusées par /rpc ; lecture de ibans_faux permise (écran et n8n)', async () => {
    for (const [action, corps] of [['iban_exact', { fournisseur_id: i6.four, iban: i6.iban, facture_id: i6.facture, reponse: 'Appel' }],
      ['iban_faux', { fournisseur_id: i6.four, iban: i6.iban, reponse: 'Pas son compte' }], ['iban_change', { id: i6.four, motif: 'Nouvelle banque' }]]) {
      const r = await appel('POST', `/action/${action}`, N, corps);
      assert.deepEqual([r.statut, r.json.message], [403, 'Ce geste demande une personne.'], action);
    }
    for (const f of ['declarer_iban_faux', 'revoquer_iban_type']) assert.equal((await appel('POST', `/rest/v1/rpc/${f}`, N, { p_id: i6.four })).statut, 403, f);
    assert.equal(admin(`select count(*) from public.ibans_faux where fournisseur_id = '${i6.four}'`), '1', 'rien de plus');
    const nav = await appel('GET', `/rest/v1/ibans_faux?select=iban,reponse&fournisseur_id=eq.${i6.four}&order=declare_le.desc`, NAV('lea'));
    assert.equal(nav.statut, 200, JSON.stringify(nav.json));
    assert.deepEqual(nav.json.map((l) => l.iban), [i6.iban]);
    assert.equal((await appel('GET', '/rest/v1/ibans_faux?select=iban', N)).statut, 200);
    await propre();
  });
  // ———————————————— PR A17 (migration 020) : les clés métier sous cadenas ; la base refuse pour toutes les voies, la porte rend le detail à n8n
  await verifier('K8 n8n : PATCH du SIRET d’une agence déjà rempli → 400 « cle_metier_figee » (rien ne change) ; libellé d’un article → même refus ; le nom de l’agence se modifie ; le service traduit', async () => {
    const ag = admin(`select id from public.etablissements_fournisseur where fournisseur_id = '${i6.four}' and siret is not null order by cree_le, id limit 1`);
    const siret = admin(`select siret from public.etablissements_fournisseur where id = '${ag}'`);
    assert.match(siret, /^[0-9]{14}$/);
    const r = await appel('PATCH', `/rest/v1/etablissements_fournisseur?id=eq.${ag}`, N, { siret: `${siret.slice(0, 9)}00020` });
    assert.equal(r.statut, 400, JSON.stringify(r.json));
    assert.deepEqual([r.json.code, r.json.details, r.json.message, r.json.hint], ['P0001', 'cle_metier_figee', 'Ce champ ne change plus après sa création.', null]);
    assert.equal(admin(`select siret from public.etablissements_fournisseur where id = '${ag}'`), siret, 'rien n’a changé');
    const art = admin(`select id from public.articles_fournisseur where fournisseur_id = '${i6.four}' order by cree_le, id limit 1`);
    const r2 = await appel('PATCH', `/rest/v1/articles_fournisseur?id=eq.${art}`, N, { designation: 'Autre libellé' });
    assert.deepEqual([r2.statut, r2.json?.details], [400, 'cle_metier_figee'], JSON.stringify(r2.json));
    const r3 = await appel('PATCH', `/rest/v1/etablissements_fournisseur?id=eq.${ag}`, N, { nom_agence: 'Agence renommée K8' });
    assert.ok(r3.statut === 200 || r3.statut === 204, JSON.stringify(r3.json));
    assert.equal(admin(`select nom_agence || '|' || siret from public.etablissements_fournisseur where id = '${ag}'`), `Agence renommée K8|${siret}`);
    assert.deepEqual(ab.DETAILS_REFUS.cle_metier_figee, [409, 'Ce champ ne change plus après sa création.']);
    assert.equal(admin('select coalesce(string_agg(table_nom, \',\'), \'\') from public.controle_cles_metier()'), 'chantiers', 'seule la liste « en attente »');
    await propre();
  });
  // ———————————————— PR A18 (migration 021) : fiches fournisseur et agence, articles de référence ; les 5 actions par chaque voie (correction Fable 8)
  const dernierJournal = (table, id) => admin(`select action || '|' || qui || '|' || coalesce(par_ou, '') from public.journal_modifications where table_nom = '${table}' and enregistrement_id = '${id}' order by id desc limit 1`);
  await verifier('V5-1 écran : modifier_fournisseur (nom, e-mail) → la base écrit, le journal note l’e-mail et ecran ; e-mail invalide → 400 « Cette adresse e-mail n’est pas valide. »', async () => {
    const r = await appel('POST', '/action/modifier_fournisseur', NAV('lea'), { id: i6.four, champs: { nom: 'Fournisseur V5', email: 'compta@fournisseur.exemple.test' } });
    assert.deepEqual([r.statut, r.json], [200, { ok: true }], JSON.stringify(r.json));
    assert.equal(admin(`select nom || '|' || email from public.fournisseurs where id = '${i6.four}'`), 'Fournisseur V5|compta@fournisseur.exemple.test');
    assert.equal(dernierJournal('fournisseurs', i6.four), 'modification|lea@exemple.fr|ecran');
    const mauvais = await appel('POST', '/action/modifier_fournisseur', NAV('lea'), { id: i6.four, champs: { email: 'pas-une-adresse' } });
    assert.deepEqual([mauvais.statut, mauvais.json.code, mauvais.json.message], [400, 'email_invalide', 'Cette adresse e-mail n\'est pas valide.']);
    const siren = await appel('POST', '/action/modifier_fournisseur', NAV('lea'), { id: i6.four, champs: { siren: '123456782' } });
    assert.deepEqual([siren.statut, siren.json.code], [409, 'champ_non_modifiable']);
  });
  let agV5 = null;
  await verifier('V5-2 n8n : ajouter_agence (sans SIRET) → { ok, agence_id }, qui = n8n, par_ou = n8n ; la même agence une 2e fois → 409 « Cette agence existe déjà. » ; /rpc refusé', async () => {
    const r = await appel('POST', '/action/ajouter_agence', N, { fournisseur_id: i6.four, nom_agence: 'Agence V5', ville: 'Ville V5' });
    assert.equal(r.statut, 200, JSON.stringify(r.json));
    assert.match(r.json.agence_id, /^[0-9a-f-]{36}$/);
    agV5 = r.json.agence_id;
    assert.equal(dernierJournal('etablissements_fournisseur', agV5), 'creation|n8n|n8n');
    const encore = await appel('POST', '/action/ajouter_agence', N, { fournisseur_id: i6.four, nom_agence: ' agence  v5 ', ville: 'Ville V5' });
    assert.deepEqual([encore.statut, encore.json.code, encore.json.message], [409, 'agence_en_double', 'Cette agence existe déjà.']);
    for (const f of ['modifier_fournisseur', 'modifier_agence', 'ajouter_agence']) assert.equal((await appel('POST', `/rest/v1/rpc/${f}`, N, { p_id: i6.four })).statut, 403, f);
  });
  await verifier('V5-3 assistant Claude : modifier_agence (ville, SIRET encore vide) → par_ou = assistant:claude ; SIRET rempli ensuite → 409 « Ce champ ne change plus après sa création. »', async () => {
    const siren = admin(`select siren from public.fournisseurs where id = '${i6.four}'`);
    assert.deepEqual(await achats.executer({ voie: 'assistant_claude', email: 'Lea@Exemple.fr' }, { action: 'modifier_agence', id: agV5, champs: { ville: 'Ville V5 bis', siret: `${siren}00099` } }), { ok: true });
    assert.equal(admin(`select ville || '|' || siret from public.etablissements_fournisseur where id = '${agV5}'`), `Ville V5 bis|${siren}00099`);
    assert.equal(dernierJournal('etablissements_fournisseur', agV5), 'modification|lea@exemple.fr|assistant:claude');
    await assert.rejects(achats.executer({ voie: 'assistant_claude', email: 'lea@exemple.fr' }, { action: 'modifier_agence', id: agV5, champs: { siret: `${siren}00098` } }),
      (e) => e.statut === 409 && e.message === 'Ce champ ne change plus après sa création.');
  });
  let refV5 = null;
  await verifier('V5-4 écran : creer_article_reference → { ok, article_reference_id } ; renommer_reference → nom changé, journal ecran ; nom déjà pris → 409 « Ce nom est déjà pris… »', async () => {
    const r = await appel('POST', '/action/creer_article_reference', NAV('lea'), { nom: 'Sable V5', unite_reference: 'kg' });
    assert.equal(r.statut, 200, JSON.stringify(r.json));
    refV5 = r.json.article_reference_id;
    assert.match(refV5, /^[0-9a-f-]{36}$/);
    const ren = await appel('POST', '/action/renommer_reference', NAV('lea'), { id: refV5, nom: 'Sable fin V5' });
    assert.deepEqual([ren.statut, ren.json], [200, { ok: true }]);
    assert.equal(admin(`select nom || '|' || unite_reference from public.articles_reference where id = '${refV5}'`), 'Sable fin V5|kg');
    assert.equal(dernierJournal('articles_reference', refV5), 'renommage|lea@exemple.fr|ecran');
    const pris = await appel('POST', '/action/renommer_reference', NAV('lea'), { id: refV5, nom: 'Ciment de référence MARQI' });
    assert.deepEqual([pris.statut, pris.json.code, pris.json.message], [409, 'nom_deja_pris', 'Ce nom est déjà pris par un autre article de référence.']);
  });
  await verifier('V5-5 n8n et assistant ChatGPT : les deux actions des articles de référence par /action ; l’unité de référence ne change plus (cadenas de la base, même pour n8n)', async () => {
    const r = await appel('POST', '/action/renommer_reference', N, { id: refV5, nom: 'Sable V5 n8n' });
    assert.equal(r.statut, 200, JSON.stringify(r.json));
    assert.equal(dernierJournal('articles_reference', refV5), 'renommage|n8n|n8n');
    const c = await achats.executer({ voie: 'assistant_chatgpt', email: 'lea@exemple.fr' }, { action: 'creer_article_reference', nom: 'Gravier V5', unite_reference: 't' });
    assert.match(c.article_reference_id, /^[0-9a-f-]{36}$/);
    assert.equal(admin(`select par_ou from public.articles_reference where id = '${c.article_reference_id}'`), 'assistant:chatgpt');
    const u = await appel('PATCH', `/rest/v1/articles_reference?id=eq.${refV5}`, N, { unite_reference: 'sac' });
    assert.deepEqual([u.statut, u.json?.details], [400, 'cle_metier_figee'], JSON.stringify(u.json));
    assert.equal(admin(`select unite_reference from public.articles_reference where id = '${refV5}'`), 'kg');
    await propre();
  });
  await verifier('V5-6 autre espace : le fournisseur, l’agence et l’article de A sont introuvables (404), rien ne change', async () => {
    espace = 'esp-b';
    const f = await appel('POST', '/action/modifier_fournisseur', NAV('lea'), { id: i6.four, champs: { nom: 'Vol' } });
    const a = await appel('POST', '/action/modifier_agence', NAV('lea'), { id: agV5, champs: { ville: 'Vol' } });
    const r = await appel('POST', '/action/renommer_reference', NAV('lea'), { id: refV5, nom: 'Vol' });
    espace = 'esp-a';
    assert.deepEqual([f.statut, f.json.code, a.statut, a.json.code, r.statut, r.json.code], [404, 'fournisseur_introuvable', 404, 'agence_introuvable', 404, 'reference_introuvable']);
    assert.equal(admin(`select nom from public.fournisseurs where id = '${i6.four}'`), 'Fournisseur V5');
    await propre();
  });
  await verifier('A6-6 autre espace : la facture de A est introuvable (404), rien ne change ; connexion propre', async () => {
    espace = 'esp-b';
    const r = await appel('POST', '/action/archiver_facture', NAV('lea'), { facture_id: fRefusee });
    assert.deepEqual([r.statut, r.json.code], [404, 'facture_introuvable']);
    espace = 'esp-a';
    assert.equal(traces(fRefusee).split('|')[2], 'false');
    await propre();
  });
  await verifier('10 autre espace : ne voit rien de A, même avec un filtre espace_id ; ne peut pas modifier un chantier de A', async () => {
    espace = 'esp-b';
    const r1 = await appel('GET', '/rest/v1/chantiers?select=code', { ...NAV('lea'), Prefer: 'count=exact' });
    assert.deepEqual(r1.json, []);
    assert.deepEqual((await appel('GET', '/rest/v1/chantiers?select=code&espace_id=eq.esp-a', NAV('lea'))).json, []);
    const p = await appel('PATCH', `/rest/v1/chantiers?id=eq.${idA}&select=nom`, { ...N, Prefer: 'return=representation' }, { nom: 'vol' });
    assert.deepEqual(p.json, []);
  });
  await verifier('10b navigateur : le mode d\'emploi de la base (013) se lit par la porte, comme l\'écran Factures le lit (PR 2b) : « + » et cadenas des tables du volet', async () => {
    const o = await appel('GET', '/rest/v1/mode_emploi_objets?select=objet,creer,phrase_sans_creer&objet=in.(fournisseurs,chantiers,articles_fournisseur)&order=objet.asc', NAV('lea'));
    assert.equal(o.statut, 200, JSON.stringify(o.json));
    assert.ok(o.json.length >= 2 && o.json.every((x) => typeof x.creer === 'boolean'), JSON.stringify(o.json));
    const c = await appel('GET', '/rest/v1/mode_emploi_champs?select=objet,champ,modifiable,phrase_cadenas,archive_le&objet=in.(fournisseurs,chantiers,articles_fournisseur)&order=objet.asc,champ.asc', NAV('lea'));
    assert.equal(c.statut, 200, JSON.stringify(c.json));
    assert.ok(c.json.length > 0 && c.json.every((x) => x.modifiable === 'oui' || (x.phrase_cadenas ?? '').length >= 10), 'chaque champ cadenassé a sa phrase');
    assert.equal((await appel('POST', '/rest/v1/mode_emploi_objets', NAV('lea'), { objet: 'pirate', creer: true })).statut >= 400, true, 'écriture refusée');
  });
  await verifier('11 fin : connexion toujours propre', propre);
  await pool.end();
} catch (e) {
  echecs += 1;
  console.error(`ÉCHEC de préparation : ${e.message}`);
} finally {
  if (demarre) lancer('pg_ctl', ['stop', '-D', D, '-m', 'fast', '-w']);
  fs.rmSync(racine, { recursive: true, force: true }); // seulement le dossier temporaire créé ci-dessus
}
console.log(echecs ? `\n${echecs} échec(s).` : '\nTout est vert.');
process.exit(echecs ? 1 : 0);
