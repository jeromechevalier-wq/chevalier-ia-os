#!/usr/bin/env node
// F1 (26/12/2026) : la requête qui refuse l'agence d'un autre fournisseur, jouée UNE fois devant un PostgreSQL 17 JETABLE (prise locale, dossier temporaire), sous le rôle de la porte.
// Lancer : node outils/base/tester-agence-fournisseur.mjs [racine du dépôt]. Refuse de tourner si une vraie base est configurée. Données inventées.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';
import { pathToFileURL } from 'node:url';
import baseJetable from './base-jetable.js';

if (process.env.PGHOST || process.env.PGHOSTADDR || process.env.DATABASE_URL) { console.error('Refus : une vraie base est configurée.'); process.exit(2); }
const RACINE_DEPOT = process.argv[2] ?? path.resolve(path.dirname(new URL(import.meta.url).pathname), '../..');
const BIN = process.env.PG_BIN || path.join(os.homedir(), 'Applications/Postgres.app/Contents/Versions/17/bin');
const ENV = { PATH: process.env.PATH || '/usr/bin:/bin', HOME: os.homedir(), TMPDIR: os.tmpdir(), LC_ALL: 'C' };
const lancer = (n, a) => spawnSync(path.join(BIN, n), a, { encoding: 'utf8', env: ENV, maxBuffer: 64 * 1024 * 1024 });
const jetable = baseJetable.creer('f1-', { bin: BIN });
const racine = jetable.dossier;
const D = path.join(racine, 'd');
const port = 55001 + 19 * 100 + Math.floor(Math.random() * 90);

try {
  let r = lancer('initdb', ['-D', D, '-U', 'plan_admin', '--auth=trust', '-E', 'UTF8', '--locale=C', '--no-instructions']);
  if (r.status) throw new Error(r.stderr);
  r = lancer('pg_ctl', ['start', '-D', D, '-w', '-l', path.join(racine, 'log'), '-o', `-k "${racine}" -p ${port} -c listen_addresses='' -c fsync=off`]);
  if (r.status) throw new Error(r.stderr);
  const psql = (base, args) => { const x = lancer('psql', ['-X', '-q', '-v', 'ON_ERROR_STOP=1', '-h', racine, '-p', String(port), '-U', 'plan_admin', '-d', base, ...args]); if (x.status) throw new Error(x.stderr); return x; };
  psql('postgres', ['-c', 'create database plan']);
  const dossier = path.join(RACINE_DEPOT, 'outils/base/migrations');
  for (const f of fs.readdirSync(dossier).filter((x) => x.endsWith('.sql')).sort()) psql('plan', ['-f', path.join(dossier, f)]);
  psql('plan', ['-c', 'create role porte_fn login noinherit in role porte, robot_reflets, robot_courrier, robot_lecture']);
  psql('plan', ['-c', "select public.preparer_espace('esp-a');"]);
  const semis = path.join(racine, 'semis.sql');
  fs.writeFileSync(semis, `
\\ir ${path.join(RACINE_DEPOT, 'outils/base/tests/aides.inc')}
select pg_temp.entrer('esp-a', 'alice@exemple.test');
insert into public.fournisseurs (id, nom, siren) values ('00000000-0000-4000-8000-0000000000f1', 'Bois Exemple', '987654324'), ('00000000-0000-4000-8000-0000000000f2', 'Sable Fictif', '987654332');
insert into public.etablissements_fournisseur (id, fournisseur_id, nom_agence) values ('00000000-0000-4000-8000-0000000000a1', '00000000-0000-4000-8000-0000000000f1', 'Agence Bois'),
  ('00000000-0000-4000-8000-0000000000a2', '00000000-0000-4000-8000-0000000000f2', 'Agence Sable');
insert into public.etablissements_fournisseur (id, fournisseur_id, nom_agence, fusionne_dans, actif) values ('00000000-0000-4000-8000-0000000000a3', '00000000-0000-4000-8000-0000000000f1', 'Ancienne agence Bois', '00000000-0000-4000-8000-0000000000a1', false),
  ('00000000-0000-4000-8000-0000000000a4', '00000000-0000-4000-8000-0000000000f2', 'Ancienne agence Sable', '00000000-0000-4000-8000-0000000000a2', false);
select pg_temp.robot('n8n');
insert into public.factures (fournisseur, numero, date_facture, montant_ht, montant_tva, montant_ttc, extraction)
  values ('Bois Exemple', 'F-1', current_date - 3, 100, 0, 100, jsonb_build_object('numero', 'F-1', 'fournisseur', jsonb_build_object('siren', '987654324')));
`);
  psql('plan', ['-f', semis]);

  const require = createRequire(path.join(RACINE_DEPOT, 'functions/package.json'));
  const pg = require('pg');
  const pb = await import(pathToFileURL(path.join(RACINE_DEPOT, 'functions/src/base/porte-base.js')));
  const { creerTypes } = await import(pathToFileURL(path.join(RACINE_DEPOT, 'functions/src/pilotage/postgres.js')));
  const { agenceRefusee } = await import(pathToFileURL(path.join(RACINE_DEPOT, 'functions/src/base/compter-facture.js')));
  const pool = new pg.Pool({ host: racine, port, user: 'porte_fn', database: 'plan', max: 1, types: creerTypes(pg.types) });
  const ouvrir = async () => { const c = await pool.connect(); return { interroger: (s, v) => (v?.length ? c.query(s, v) : c.query(s)), liberer: (x) => c.release(x ? true : undefined) }; };
  const config = pb.validerConfiguration(JSON.stringify({ instance: 'projet-essai:europe-west9:base', base: 'plan', utilisateur: 'porte_fn', mot_de_passe: 'x', espace: 'esp-a', bucket: 'reserve-essai', cle_liens: 'k'.repeat(48), origines: [] }));
  const acces = pb.creerAccesBase({ ouvrirConnexion: ouvrir });
  const facture = psql('plan', ['-At', '-c', "select id from public.factures_identite where numero_normalise = 'F-1'"]).stdout.trim();
  const refusee = (a) => acces.dansTransaction(config, { voie: 'navigateur', utilisateur: 'alice@exemple.test' }, true, (cx, cat) => agenceRefusee(cx, cat, facture, `00000000-0000-4000-8000-0000000000${a}`));
  assert.equal(await refusee('a1'), false, 'agence du fournisseur');
  assert.equal(await refusee('a2'), true, 'agence d’un autre fournisseur');
  assert.equal(await refusee('a3'), false, 'agence fusionnée du fournisseur : jugée sur sa cible');
  assert.equal(await refusee('a4'), true, 'agence fusionnée d’un autre fournisseur');
  await acces.dansTransaction(config, { voie: 'navigateur', utilisateur: 'alice@exemple.test' }, false, (cx) => cx.interroger('select public.corriger_champ($1::uuid, $2, $3)', [facture, 'siren', '987654332']));
  assert.equal(await refusee('a2'), false, 'SIREN corrigé à la main : celui de l’écran');
  await pool.end();
  console.log('ok   F1 : la requête passe sur la vraie base (rôle porte), agence juste, autre fournisseur, agences fusionnées, SIREN corrigé à la main');
} finally {
  lancer('pg_ctl', ['stop', '-D', D, '-m', 'immediate']);
}
