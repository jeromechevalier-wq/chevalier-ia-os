#!/usr/bin/env node
// Sauvegarde du client (PR C1) : la VRAIE fabrication (functions/src/sauvegarde-client/) devant un PostgreSQL 17 JETABLE où toutes les migrations sont installées (dont la 240).
// Données INVENTÉES, faux Firestore, faux coffre : rien n'est envoyé, aucune vraie base n'est contactée. Les cas sans base : tests/sauvegarde-client.fonctions.test.js.
// Lancé à part : node scripts/preparer-fonctions.js && node outils/base/tester-sauvegarde-client.mjs (`npm ci` dans functions/).
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath, pathToFileURL } from 'node:url';
import baseJetable from './base-jetable.js';

if (process.env.PGHOST || process.env.PGHOSTADDR || process.env.DATABASE_URL) {
  console.error('Refus : PGHOST, PGHOSTADDR ou DATABASE_URL est défini. Ce script ne joue que sur une base jetable.');
  process.exit(2);
}
const ICI = path.dirname(fileURLToPath(import.meta.url));
const RACINE = path.join(ICI, '..', '..');
const BIN = process.env.PG_BIN || path.join(os.homedir(), 'Applications/Postgres.app/Contents/Versions/17/bin');
const ENV = { PATH: process.env.PATH || '/usr/bin:/bin', HOME: os.homedir(), TMPDIR: os.tmpdir(), LC_ALL: 'C' };
const lancer = (n, a) => spawnSync(path.join(BIN, n), a, { encoding: 'utf8', env: ENV });
const jetable = baseJetable.creer('sv-', { bin: BIN });
const racine = jetable.dossier;
const D = path.join(racine, 'd');
const port = 55001 + Math.floor(Math.random() * 4900);
let echecs = 0;
const essai = async (nom, fn) => { try { await fn(); console.log(`ok   ${nom}`); } catch (e) { echecs += 1; console.log(`ÉCHEC ${nom} : ${e.stack ?? e.message}`); } };
let pool;

try {
  let r = lancer('initdb', ['-D', D, '-U', 'plan_admin', '--auth=trust', '-E', 'UTF8', '--locale=C', '--no-instructions']);
  if (r.status) throw new Error(r.stderr);
  r = lancer('pg_ctl', ['start', '-D', D, '-w', '-l', path.join(racine, 'log'), '-o', `-k "${racine}" -p ${port} -c listen_addresses='' -c fsync=off`]);
  if (r.status) throw new Error(r.stderr);
  const psql = (base, args) => lancer('psql', ['-X', '-q', '-v', 'ON_ERROR_STOP=1', '-h', racine, '-p', String(port), '-U', 'plan_admin', '-d', base, ...args]);
  const faire = (base, args) => { const x = psql(base, args); if (x.status) throw new Error(`${args.join(' ')} : ${x.stderr}`); return x.stdout.trim(); };
  faire('postgres', ['-c', 'create database plan']);
  for (const f of fs.readdirSync(path.join(ICI, 'migrations')).filter((x) => x.endsWith('.sql')).sort()) faire('plan', ['-f', path.join(ICI, 'migrations', f)]);
  faire('plan', ['-c', "select public.preparer_espace('espace-a'); select public.preparer_espace('espace-b');"]);
  faire('plan', ['-c', 'create role sauvegarde_fn login noinherit; grant robot_sauvegarde to sauvegarde_fn with inherit false, set true;']);

  // Deux espaces : un fournisseur, un chantier, une facture et son PDF chacun.
  const semer = (espace, nom, numero, chemin) => faire('plan', ['-c', `
    set session_replication_role = replica; set app.espace_id = '${espace}'; set app.utilisateur = 'alice@exemple.test';
    insert into public.fournisseurs (nom, cree_par, modifie_par) values ('${nom}', 'alice@exemple.test', 'alice@exemple.test');
    insert into public.factures_identite (id, cree_par, modifie_par) values (md5('${espace}')::uuid, 'alice@exemple.test', 'alice@exemple.test');
    insert into public.factures_scans (facture_id, source_nom, source_ref, fichier_path, piece_jointe, fournisseur, numero, date_facture, montant_ht, montant_tva, montant_ttc, extraction, cree_par, modifie_par)
      values (md5('${espace}')::uuid, 'courriel:courrier', '${numero}', '${chemin}', 'f.pdf', '${nom}', '${numero}', date '2026-12-15', 1234.50, 246.90, 1481.40, '{"jeton": "NE-DOIT-PAS-SORTIR", "total": 1}', 'alice@exemple.test', 'alice@exemple.test');`]);
  semer('espace-a', 'Matériaux Inventés ; SARL', 'F-001', 'factures/a.pdf');
  semer('espace-b', 'Société d’ailleurs', 'F-999', 'factures/b.pdf');

  const require = createRequire(path.join(RACINE, 'functions/package.json'));
  const pg = require('pg');
  const de = (f) => import(pathToFileURL(path.join(RACINE, f)));
  const { fabriquerSauvegarde } = await de('functions/src/sauvegarde-client/fabriquer.js');
  const { lireBase } = await de('functions/src/sauvegarde-client/base.js');
  const { lireZip } = await de('functions/src/excel-commun/zip-classeur.js');
  pool = new pg.Pool({ host: racine, port, user: 'sauvegarde_fn', database: 'plan', max: 1 });
  const client = await pool.connect();
  const sorties = new Map();
  const bilan = await fabriquerSauvegarde({
    interroger: (s, v) => (v?.length ? client.query(s, v) : client.query(s)), espace: 'espace-a',
    firestore: { listCollections: async () => [] }, stockage: { lister: async () => [{ nom: 'factures/a.pdf', taille: 3, empreinte: 'x' }] },
    maintenant: new Date('2027-01-01T03:00:00Z'), ecrire: async (c, contenu) => { sorties.set(c, contenu); },
  });
  client.release();
  const lire = (c) => sorties.get(`Données 2027-01/${c}`)?.toString('utf8');
  const tables = faire('plan', ['-t', '-A', '-c', "select relname from pg_class where relnamespace = 'public'::regnamespace and relkind in ('r','p') and not relispartition"]).split('\n');

  await essai('une table = un CSV, autant que dans la base', async () => {
    assert.deepEqual([...sorties.keys()].filter((c) => c.includes('/Tables/')).map((c) => c.split('/Tables/')[1].replace('.csv', '')).sort(), tables.sort());
  });
  await essai('toute colonne au nom suspect est classée', async () => { assert.deepEqual(bilan.nonClasses, []); });
  await essai('mêmes nombres de lignes que la base pour l’espace', async () => {
    for (const t of bilan.tables) {
      const aEspace = faire('plan', ['-t', '-A', '-c', `select count(*) from information_schema.columns where table_schema='public' and table_name='${t.nom}' and column_name='espace_id'`]) === '1';
      const vrai = Number(faire('plan', ['-t', '-A', '-c', `select count(*) from public."${t.nom}"${aEspace ? " where espace_id = 'espace-a'" : ''}`]));
      // Les règles restrictives de lecture (198) peuvent masquer des lignes, comme à l'écran : aucune ici.
      assert.equal(t.lignes, vrai, t.nom);
    }
  });
  await essai('aucune ligne d’un autre espace, aucun secret', async () => {
    const tout = [...sorties].filter(([c]) => c.endsWith('.csv')).map(([, b]) => b.toString('utf8')).join('\n');
    for (const interdit of ['F-999', 'd’ailleurs', 'espace-b', 'NE-DOIT-PAS-SORTIR']) assert.ok(!tout.includes(interdit), interdit);
    assert.match(lire('Tables/factures_scans.csv'), /F-001/);
    assert.match(lire('Tables/factures_scans.csv'), /;1234,50;246,90;1481,40;/);
    assert.match(lire('Tables/fournisseurs.csv'), /"Matériaux Inventés ; SARL"/);
  });
  await essai('Factures.xlsx et la liste des fichiers', async () => {
    const feuille = lireZip(sorties.get('Données 2027-01/Factures.xlsx')).lire('xl/worksheets/sheet1.xml').toString('utf8');
    assert.match(feuille, /F-001/);
    assert.match(feuille, /Fichiers\/factures\/a\.pdf/);
    assert.ok(!feuille.includes('F-999'));
    assert.match(lire('Liste des fichiers.csv'), /Fichiers\/factures\/a\.pdf;oui;factures_scans;[0-9a-f-]{36};fichier_path/);
  });
  await essai('une règle restrictive posée après 240 arrête la sauvegarde (jamais une table vide en silence)', async () => {
    faire('plan', ['-c', 'create policy essai_oubliee on public.fournisseurs as restrictive for all using (false)']);
    const c = await pool.connect();
    await assert.rejects(lireBase((s, v) => (v?.length ? c.query(s, v) : c.query(s)), 'espace-a'), { code: 'regles_a_rejouer' });
    c.release();
    faire('plan', ['-c', 'drop policy essai_oubliee on public.fournisseurs']);
  });
  await essai('la sauvegarde ne peut rien écrire', async () => {
    const c = await pool.connect();
    await c.query('set role robot_sauvegarde');
    await assert.rejects(c.query('delete from public.fournisseurs'), /permission denied/);
    await c.query('reset role');
    c.release();
  });
} catch (e) {
  echecs += 1;
  console.error(e.stack ?? e.message);
} finally {
  await pool?.end().catch(() => {});
  jetable.ranger?.();
}
console.log(echecs ? `\n${echecs} échec(s).` : '\nTout est vert.');
process.exit(echecs ? 1 : 0);
