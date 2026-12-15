#!/usr/bin/env node
// Joue les VRAIES portes du Prévisionnel (functions/src/base/previsionnel-base.js) devant un PostgreSQL 17 JETABLE où le plan (outils/base/migrations, dont 081) est installé :
// les mêmes scénarios que tests/previsionnel-porte.test.js (tests/_previsionnel-scenarios.js), mais contre la vraie vue, les vraies fonctions, la vraie sécurité par ligne, et
// la simultanéité réelle (deux connexions) du critère 5.11. Lancé à part, hors coche :   node outils/base/tester-previsionnel-porte.mjs
// Prérequis : Postgres.app (PostgreSQL 17) ou PG_BIN ; `npm ci` dans functions/ (paquet `pg`). Refuse PGHOST / DATABASE_URL ; prise locale seulement ; données inventées.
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
const verifier = (nom, fn) => Promise.resolve().then(fn).then(() => console.log(`ok   ${nom}`), (e) => { echecs += 1; console.log(`ÉCHEC ${nom} : ${e.message}`); });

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
  r = psql('plan', ['-c', 'create role porte_fn login noinherit in role porte, robot_reflets, robot_courrier, robot_lecture']);
  if (r.status) throw new Error(r.stderr);
  r = psql('plan', ['-c', "select public.preparer_espace('esp-a'); select public.preparer_espace('esp-b');"]);
  if (r.status) throw new Error(r.stderr);


  const require = createRequire(path.join(RACINE_DEPOT, 'functions/package.json'));
  const pg = require('pg');
  const { creerTypes } = await import(pathToFileURL(path.join(RACINE_DEPOT, 'functions/src/pilotage/postgres.js')));
  const pb = await import(pathToFileURL(path.join(RACINE_DEPOT, 'functions/src/base/porte-base.js')));
  const pr = await import(pathToFileURL(path.join(RACINE_DEPOT, 'functions/src/base/previsionnel-base.js')));
  const { scenarios, ADRESSE, NOM } = await import(pathToFileURL(path.join(RACINE_DEPOT, 'tests/_previsionnel-scenarios.js')));
  const pool = new pg.Pool({ host: racine, port, user: 'porte_fn', database: 'plan', max: 4, types: creerTypes(pg.types) });
  let ouvertures = 0;
  const ouvrir = async () => { ouvertures += 1; const c = await pool.connect(); return { interroger: (s, v) => (v?.length ? c.query(s, v) : c.query(s)), liberer: (x) => c.release(x ? true : undefined) }; };
  const configuration = async () => pb.validerConfiguration(JSON.stringify({ instance: 'projet-essai:europe-west9:base', base: 'plan', utilisateur: 'porte_fn', mot_de_passe: 'x', espace: 'esp-a', bucket: 'reserve-essai', cle_liens: 'k'.repeat(48), origines: ['https://site-essai.web.app'] }));
  const journal = [];
  let espaceNum = 0;
  for (const sc of scenarios) {
    // Un espace neuf par scénario : rien à effacer entre deux.
    espaceNum += 1;
    const esp = `esp-p${espaceNum}`;
    r = psql('plan', ['-c', `select public.preparer_espace('${esp}')`]);
    if (r.status) throw new Error(r.stderr);
    const fichiers = new Map();
    const stockage = {
      async ecrire(b, nom, contenu, { remplacer } = {}) { if (fichiers.has(nom) && remplacer === false) throw Object.assign(new Error('dup'), { statut: 409 }); fichiers.set(nom, Buffer.from(contenu)); },
      async lire(b, nom) { const f = fichiers.get(nom); return f ? { contenu: f, contentType: 'application/octet-stream' } : null; },
      cles: () => [...fichiers.keys()],
    };
    const creerService = ({ previsionnel = [ADRESSE], titulaires = ['titulaire@exemple.test'] } = {}) => pr.creerServicePrevisionnel({
      lireConfiguration: async () => { const c = await configuration(); return { ...c, espace: esp }; }, ouvrirConnexion: ouvrir, stockage,
      comptesPrevisionnel: previsionnel, comptesTitulaires: titulaires, journal: (e) => journal.push(e),
    });
    const service = creerService();
    const ctx = {
      journal, stockage, creerService, ouvertures: () => ouvertures,
      async appeler(action, demande = {}, email = ADRESSE) { return service.executer({ voie: 'navigateur', email }, { ...demande, action }); },
      async deposer(octets, nom = NOM, extra = {}) { return ctx.appeler('previsionnel_deposer_fichier', { nom, contenu: Buffer.from(octets).toString('base64'), ...extra }); },
    };
    await verifier(sc.nom, () => sc.essai(ctx));
  }
  await pool.end();
} catch (e) {
  echecs += 1;
  console.error(e.message);
} finally {
  if (demarre) lancer('pg_ctl', ['stop', '-D', D, '-m', 'fast']);
  fs.rmSync(racine, { recursive: true, force: true });
}
console.log(echecs ? `${echecs} échec(s)` : 'Tout est bon.');
process.exit(echecs ? 1 : 0);
