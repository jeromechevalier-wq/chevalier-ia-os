#!/usr/bin/env node
// Trésorerie, reprise du classeur : joue les QUATRE portes (functions/src/base/tresorerie-reprise-porte.js) devant un PostgreSQL 17 JETABLE où le plan (outils/base/migrations, dont 087 et 102)
// est installé, dans l'ordre d'un vrai usage : aperçu, reprise, lecture des reprises, annulation d'un lot, relecture (le nombre de lignes retirées doit être juste).
// Né d'un défaut que la fausse base des tests n'a jamais vu : la lecture des reprises était refusée par PostgreSQL (42803, sous-requête sur une colonne absente du « group by »).
// Lancé à part, comme tester-tresorerie-ecriture.mjs (pas dans la suite de tests) :   node outils/base/tester-tresorerie-reprise.mjs
// Prérequis : Postgres.app (PostgreSQL 17) ou PG_BIN ; `npm ci` dans functions/ (paquet `pg`). Même prudence : refuse PGHOST / DATABASE_URL, prise locale seulement (listen_addresses vide),
// arrêt par « pg_ctl stop -D » et effacement du seul dossier temporaire créé. Données inventées (exemple.test, « Société A », 100 €).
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

// L'ancienne lecture des reprises (avant correction) : gardée ici pour prouver que le vrai PostgreSQL la refuse.
const ANCIENNE_LECTURE = 'select h.apres ->> \'lot\' as lot, count(*)::int as nb, min(to_char(h.quand at time zone \'Europe/Paris\', \'YYYY-MM-DD HH24:MI\')) as quand, min(h.qui) as qui, '
  + '(select count(distinct a.ligne_id)::int from public.tresorerie_historique a join public.tresorerie_lignes x on x.id = a.ligne_id '
  + 'where a.action = \'retirer\' and a.apres ->> \'reprise_annulee\' = h.apres ->> \'lot\' and x.archive_le is not null) as retirees '
  + 'from public.tresorerie_historique h where h.action = \'reprise\' group by h.apres ->> \'lot\' order by min(h.quand) desc limit 200';

const racine = fs.mkdtempSync(path.join(os.tmpdir(), 'tr-'));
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
  r = psql('plan', ['-c', "select public.preparer_espace('esp-a');"]);
  if (r.status) throw new Error(r.stderr);

  const require = createRequire(path.join(RACINE_DEPOT, 'functions/package.json'));
  const pg = require('pg');
  const { creerTypes } = await import(pathToFileURL(path.join(RACINE_DEPOT, 'functions/src/pilotage/postgres.js')));
  const pb = await import(pathToFileURL(path.join(RACINE_DEPOT, 'functions/src/base/porte-base.js')));
  const tb = await import(pathToFileURL(path.join(RACINE_DEPOT, 'functions/src/base/tresorerie-base.js')));
  const rp = await import(pathToFileURL(path.join(RACINE_DEPOT, 'functions/src/base/tresorerie-reprise-porte.js')));
  const R = await import(pathToFileURL(path.join(RACINE_DEPOT, 'functions/src/base/tresorerie-reprise.js')));
  const { fabriquerClasseurEssai, serie: d, PLAN_ESSAI, entete } = await import(pathToFileURL(path.join(RACINE_DEPOT, 'tests/_classeur-reprise.js')));

  const TITULAIRE = 'titulaire@exemple.test';
  const admin = new pg.Pool({ host: racine, port, user: 'plan_admin', database: 'plan', max: 1 });
  await admin.query("select set_config('app.utilisateur', 'semeur@exemple.test', false), set_config('app.par_ou', 'ecran', false), set_config('app.tresorerie_porte', '1', false), set_config('app.espace_id', 'esp-a', false)");
  await admin.query("insert into public.tresorerie_acces (espace_id, utilisateur) values ('esp-a', $1) on conflict do nothing", [TITULAIRE]);
  const pool = new pg.Pool({ host: racine, port, user: 'porte_fn', database: 'plan', max: 1, types: creerTypes(pg.types) });
  const ouvrir = async () => { const c = await pool.connect(); return { interroger: (s, v) => (v?.length ? c.query(s, v) : c.query(s)), liberer: (x) => c.release(x ? true : undefined) }; };
  const configuration = async () => pb.validerConfiguration(JSON.stringify({ instance: 'projet-essai:europe-west9:base', base: 'plan', utilisateur: 'porte_fn', mot_de_passe: 'x', espace: 'esp-a', bucket: 'reserve-essai', cle_liens: 'k'.repeat(48), origines: [] }));
  const service = tb.creerServiceTresorerie({ lireConfiguration: configuration, ouvrirConnexion: ouvrir, comptesTresorerie: [], comptesTitulaires: [TITULAIRE], journal: () => {} });
  const A = (action, donnees = {}) => service.executer({ voie: 'navigateur', email: TITULAIRE }, { action, ...donnees });

  const lot = (lignes) => R.preparerReprise(R.lireClasseurReprise(fabriquerClasseurEssai([{ nom: 'Janvier 2026', lignes: [...entete(), ...lignes] }]), PLAN_ESSAI()), PLAN_ESSAI(), { aujourdhui: '2026-12-15' }).lot;
  const LOT1 = lot([['Société A', 'FA-1', d('2026-01-02'), -100, d('2026-01-20'), null, null, 'VIR'], ['Société C', 'FC-1', d('2026-01-03'), 1000, d('2026-02-01')]]);
  const LOT2 = lot([['Société A', 'FA-9', d('2026-01-05'), -100, d('2026-01-25'), null, null, 'VIR']]);
  const ID1 = R.identifiantReprise(LOT1.empreinte);
  const ID2 = R.identifiantReprise(LOT2.empreinte);
  let annulees = 0;

  await verifier('R0 l\'ANCIENNE lecture des reprises est refusée par PostgreSQL (42803) : la preuve que ce script voit le défaut', async () => {
    await assert.rejects(admin.query(ANCIENNE_LECTURE), (e) => e.code === '42803');
  });
  await verifier('R1 aperçu puis reprise du lot 1, puis du lot 2 (SQL_REPRISE.appliquer, à blanc puis pour de vrai)', async () => {
    for (const l of [LOT1, LOT2]) {
      const a = await A('tresorerie_reprise_apercu', { lot: l });
      assert.equal(a.ok, true);
      assert.equal(a.apercu.a_blanc, true);
      assert.equal(a.apercu.nouvelles, l.lignes.length);
      const r = await A('tresorerie_reprise_appliquer', { lot: l, confirmation: a.phrase_confirmation });
      assert.equal(r.reprise.a_blanc, false);
      assert.equal(r.reprise.nouvelles, l.lignes.length);
    }
  });
  await verifier('R2 lecture des reprises (SQL_REPRISE.lots) : deux lots, le plus récent en premier, aucune ligne retirée', async () => {
    const r = await A('tresorerie_reprise_lire');
    assert.deepEqual(r.reprises.map((x) => [x.lot, x.nb, x.retirees, x.qui]), [[ID2, 1, 0, TITULAIRE], [ID1, 2, 0, TITULAIRE]]);
    assert.match(r.reprises[0].quand, /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}$/);
  });
  await verifier('R3 annulation du lot 1 (SQL_REPRISE.annuler) : ses lignes sont retirées', async () => {
    const r = await A('tresorerie_reprise_annuler', { lot: ID1, raison: 'Mauvais classeur', confirmation: `ANNULER LA REPRISE ${ID1}` });
    annulees = r.annulation.retirees;
    assert.ok(annulees >= 1, `retirées : ${annulees}`);
    assert.equal(annulees + r.annulation.touchees + r.annulation.deja_retirees, 2);
  });
  await verifier('R4 relecture des reprises : « retirees » juste (lot 1 = les lignes retirées par l\'annulation, lot 2 = 0)', async () => {
    const r = await A('tresorerie_reprise_lire');
    assert.deepEqual(r.reprises.map((x) => [x.lot, x.nb, x.retirees]), [[ID2, 1, 0], [ID1, 2, annulees]]);
  });
  await verifier('R5 chaque requête de SQL_REPRISE a été jouée ici', async () => {
    assert.deepEqual(Object.keys(rp.SQL_REPRISE).sort(), ['annuler', 'appliquer', 'lots']);
  });
  await admin.end();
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
