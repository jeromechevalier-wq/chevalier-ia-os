#!/usr/bin/env node
// Migration 215 sur une base installée UNE SEULE fois (le cas des espaces qui ont 211), sur un PostgreSQL 17 JETABLE, comme Cloud SQL : jouer 215 donne exactement
// le mode d'emploi et le schéma d'un rejeu de 211 seule, sans 215, dans le modèle et les espaces ; 215-revenir rend l'état d'avant. Ne lit pas l'historique Git.
//   node outils/base/tester-mode-emploi-echeances.mjs
// Prudence : refuse PGHOST / PGHOSTADDR / DATABASE_URL ; prise locale seulement. Aucune vraie base, aucun réseau.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import baseJetable from './base-jetable.js';

if (process.env.PGHOST || process.env.PGHOSTADDR || process.env.DATABASE_URL) {
  console.error('Refus : PGHOST, PGHOSTADDR ou DATABASE_URL est défini. Ce script ne joue que sur une base jetable : retire ces variables.');
  process.exit(2);
}
const ICI = path.dirname(fileURLToPath(import.meta.url));
const BIN = process.env.PG_BIN || path.join(os.homedir(), 'Applications/Postgres.app/Contents/Versions/17/bin');
for (const n of ['initdb', 'pg_ctl', 'psql']) if (!fs.existsSync(path.join(BIN, n))) { console.error(`Introuvable : ${path.join(BIN, n)}`); process.exit(2); }
const ENV = { PATH: process.env.PATH || '/usr/bin:/bin', HOME: os.homedir(), TMPDIR: os.tmpdir(), LC_ALL: 'C', PGOPTIONS: '-c client_min_messages=warning' };
const jetable = baseJetable.creer('me-', { bin: BIN });
const racine = jetable.dossier;
const D = path.join(racine, 'd');
const port = 55001 + Math.floor(Math.random() * 4900);
let echecs = 0;
const lancer = (n, a) => baseJetable.siInterrompu(spawnSync(path.join(BIN, n), a, { encoding: 'utf8', env: ENV, maxBuffer: 64 * 1024 * 1024 }));
const exiger = (r, quoi) => { if (r.status !== 0) throw new Error(`${quoi} :\n${r.stderr}${r.stdout}`); return r.stdout; };
const psql = (base, args, qui = 'admin_cloudsql') => exiger(lancer('psql', ['-X', '-q', '-At', '-v', 'ON_ERROR_STOP=1', '-h', racine, '-p', String(port), '-U', qui, '-d', base, ...args]), `${base} ${args.at(-1).slice(-80)}`);
const jouer = (base, ...chemin) => psql(base, ['-1', '-f', path.join(ICI, ...chemin)]);
const verifier = (nom, fn) => { try { fn(); console.log(`ok   ${nom}`); } catch (e) { echecs += 1; console.log(`ÉCHEC ${nom} : ${e.message}`); } };
const ESPACES = ['modele', 'esp-a', 'esp-b'];
const releve = (base) => ESPACES.flatMap((e) => psql(base, ['-c', `select set_config('app.espace_id', ${e === 'modele' ? 'public.espace_modele()' : `'${e}'`}, false);
  select concat_ws('|', '${e}', objet, champ, categorie, modifiable, phrase_cadenas, ecrit_a_la_main, archive_le is not null) from public.mode_emploi_champs
   where espace_id = public.espace_courant() order by objet, champ`]).split('\n').filter((l) => l.startsWith(`${e}|`)));

try {
  exiger(lancer('initdb', ['-D', D, '-U', 'plan_admin', '--auth=trust', '-E', 'UTF8', '--locale=C', '--no-instructions']), 'initdb');
  exiger(lancer('pg_ctl', ['start', '-D', D, '-w', '-t', '60', '-l', path.join(racine, 'log'), '-o', `-k "${racine}" -p ${port} -c listen_addresses='' -c fsync=off`]), 'démarrage');
  psql('postgres', ['-c', 'create role admin_cloudsql login createrole createdb nosuperuser nobypassrls noreplication'], 'plan_admin');
  psql('postgres', ['-c', 'create database une_fois']);
  const migrations = fs.readdirSync(path.join(ICI, 'migrations')).filter((f) => f.endsWith('.sql') && !f.startsWith('215_')).sort();
  for (const f of migrations) psql('une_fois', ['-f', path.join(ICI, 'migrations', f)]);   // UNE seule fois
  for (const e of ['esp-a', 'esp-b']) psql('une_fois', ['-c', `select public.preparer_espace('${e}')`]);
  for (const b of ['par_215', 'par_211']) psql('postgres', ['-c', `create database ${b} template une_fois`]);
  const avant = releve('une_fois');
  jouer('par_215', 'migrations', '215_mode_emploi_echeances.sql');
  jouer('par_211', 'migrations', '211_echeances.sql');
  const par215 = releve('par_215');
  verifier('215 corrige la phrase des champs réglables d\'une base installée une fois, dans le modèle et les espaces', () => {
    for (const e of ESPACES) {
      assert.ok(avant.some((l) => l.startsWith(`${e}|echeances_documents|nom|saisi|non|Rempli par la base`)), `${e} : le défaut n'est pas là au départ`);
      assert.ok(par215.some((l) => l.startsWith(`${e}|echeances_documents|nom|saisi|non|Se change dans le module`)), `${e} : phrase non corrigée`);
    }
  });
  verifier('215 = un rejeu de 211 seule : même mode d\'emploi (modèle et espaces)', () => assert.deepEqual(par215, releve('par_211')));
  verifier('215 = un rejeu de 211 seule : même schéma', () => {
    const empreinte = (b) => psql(b, ['-f', path.join(ICI, 'empreinte-schema.sql')]);
    assert.equal(empreinte('par_215'), empreinte('par_211'));
  });
  verifier('215-revenir rend le mode d\'emploi d\'avant', () => { jouer('par_215', 'scripts', '215-revenir.sql'); assert.deepEqual(releve('par_215'), avant); });
} catch (e) {
  echecs += 1;
  console.error(`\n${e.message}`);
} finally {
  if (!jetable.ranger()) echecs += 1;
}
console.log(echecs ? `\n${echecs} échec(s).` : '\nTout est vert : 215 sur une base installée une fois.');
process.exit(echecs ? 1 : 0);
