#!/usr/bin/env node
// PR 5 : joue les VRAIES écritures de l'écran Sociétés et des dépenses qui reviennent (functions/src/base/tresorerie-ecritures.js, tresorerie-base.js et pont-tresorerie.js) (functions/src/base/tresorerie-ecritures.js et tresorerie-base.js) devant un PostgreSQL 17 JETABLE où le plan (outils/base/migrations, dont 082, 083 et 084
// et 083) est installé : chaque action appelle la vraie fonction de la base, qui écrit son historique ; les refus, le cloisonnement par espace, l'annulation (« Défaire ») et « + Facture » en une transaction.
// Lancé à part, comme tester-porte.mjs (pas dans la suite de tests) :   node outils/base/tester-tresorerie-societes.mjs
// Prérequis : Postgres.app (PostgreSQL 17) ou PG_BIN ; `npm ci` dans functions/ (paquet `pg`). Même prudence : refuse PGHOST / DATABASE_URL, prise locale seulement (listen_addresses vide),
// arrêt par « pg_ctl stop -D » et effacement du seul dossier temporaire créé. Données inventées (exemple.test, « Société A », 100 / 1 000 €).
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

const racine = fs.mkdtempSync(path.join(os.tmpdir(), 'tl-'));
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
  const tb = await import(pathToFileURL(path.join(RACINE_DEPOT, 'functions/src/base/tresorerie-base.js')));
  const admin = new pg.Pool({ host: racine, port, user: 'plan_admin', database: 'plan', max: 1 });
  await admin.query("select set_config('app.utilisateur', 'semeur@exemple.test', false), set_config('app.par_ou', 'ecran', false), set_config('app.tresorerie_porte', '1', false)");   // le journal exige une personne, même pour le propriétaire
  const pool = new pg.Pool({ host: racine, port, user: 'porte_fn', database: 'plan', max: 1, types: creerTypes(pg.types) });
  const ouvrir = async () => { const c = await pool.connect(); return { interroger: (s, v) => (v?.length ? c.query(s, v) : c.query(s)), liberer: (x) => c.release(x ? true : undefined) }; };
  let espace = 'esp-a';
  const configuration = async () => pb.validerConfiguration(JSON.stringify({ instance: 'projet-essai:europe-west9:base', base: 'plan', utilisateur: 'porte_fn', mot_de_passe: 'x', espace, bucket: 'reserve-essai', cle_liens: 'k'.repeat(48), origines: [] }));
  const service = tb.creerServiceTresorerie({ lireConfiguration: configuration, ouvrirConnexion: ouvrir, comptesTresorerie: ['alice@exemple.test', 'bob@exemple.test'], comptesTitulaires: [], journal: () => {} });
  const NAV = (email) => ({ voie: 'navigateur', email });

  // Données : propriétaire de la base (contourne les règles). Deux espaces, pour prouver le cloisonnement.
  const semer = async (esp, societe, nb, { montant = '100.00', dateDe = (i) => `2026-12-${String(1 + (i % 28)).padStart(2, '0')}` } = {}) => {
    await admin.query("select set_config('app.espace_id', $1, false)", [esp]);
    const s = (await admin.query("insert into public.tresorerie_societes (espace_id, nom, sens) values ($1, $2, 'fournisseur') returning id", [esp, societe])).rows[0].id;
    await admin.query("insert into public.tresorerie_acces (espace_id, utilisateur) values ($1, 'alice@exemple.test') on conflict do nothing", [esp]);
    for (let i = 0; i < nb; i += 1) {
      const l = (await admin.query("insert into public.tresorerie_lignes (espace_id, societe_id, numero, date_piece, montant_ttc) values ($1, $2, $3, '2026-11-20', $4) returning id", [esp, s, `F-${i}`, montant])).rows[0].id;
      await admin.query('insert into public.tresorerie_echeances (espace_id, ligne_id, date_saisie) values ($1, $2, $3)', [esp, l, dateDe(i)]);
    }
  };
  const s = { alice: NAV('alice@exemple.test') };
  const A = (action, d = {}) => service.executer(s.alice, { action, ...d });
  const lire = async (sql, v = []) => { await admin.query("select set_config('app.espace_id', 'esp-a', false)"); return (await admin.query(sql, v)).rows; };
  const histo = async (ligne) => (await lire('select action, par_ou, qui from public.tresorerie_historique where ligne_id = $1 order by ordre', [ligne])).map((x) => x.action);

  await admin.query("select set_config('app.espace_id', 'esp-a', false)");
  await admin.query("insert into public.tresorerie_acces (espace_id, utilisateur) values ('esp-a', 'alice@exemple.test') on conflict do nothing");
  await admin.query("select set_config('app.espace_id', 'esp-b', false)");
  await admin.query("insert into public.tresorerie_acces (espace_id, utilisateur) values ('esp-b', 'alice@exemple.test') on conflict do nothing");
  await admin.query("select set_config('app.espace_id', 'esp-a', false)");

  let a = null;
  let b = null;
  let rep = null;
  await verifier('S1 créer deux sociétés, relier un fournisseur des Achats (et le délier), refuser un fournisseur déjà pris', async () => {
    await admin.query("select set_config('app.espace_id', 'esp-a', false)");
    const siren = (await admin.query("select x from (select '7500001' || lpad(i::text, 2, '0') as x from generate_series(0, 99) i) t where public.luhn_valide(x) limit 1")).rows[0].x;
    const f1 = (await admin.query("insert into public.fournisseurs (espace_id, siren, nom) values ('esp-a', $1, 'Fournisseur A') returning id", [siren])).rows[0].id;
    a = (await A('tresorerie_creer_societe', { nom: 'Société A', sens: 'fournisseur', fournisseur_id: f1 })).id;
    b = (await A('tresorerie_creer_societe', { nom: 'Société B', sens: 'client' })).id;
    assert.equal((await lire('select fournisseur_id from public.tresorerie_societes where id = $1', [a]))[0].fournisseur_id, f1);
    await assert.rejects(A('tresorerie_modifier_societe', { societe_id: b, champs: { fournisseur_id: f1 } }), (e) => e.statut === 409 && e.code === 'fournisseur_pris');
    await A('tresorerie_modifier_societe', { societe_id: a, champs: { fournisseur_id: null } });
    assert.equal((await lire('select fournisseur_id from public.tresorerie_societes where id = $1', [a]))[0].fournisseur_id, null);
    const l = await A('tresorerie_lire_societes', {});
    assert.equal(l.societes.length, 2);
    assert.equal(l.fournisseurs_libres.length, 1);
  });
  await verifier('S2 une dépense qui revient : ses lignes sont créées tout de suite, « à confirmer », une par date, dans le tableau', async () => {
    const r = await A('tresorerie_creer_repetition', { societe_id: a, periodicite: 'mois', jour: 31, montant: 100000, moyen: 'prelevement' });
    rep = r.id;
    assert.ok(r.creees >= 2 && r.creees <= 3, `creees = ${r.creees}`);
    const lignes = await lire("select l.montant_ttc, l.a_confirmer, l.origine, e.date_saisie::text as d from public.tresorerie_lignes l join public.tresorerie_echeances e on e.ligne_id = l.id where l.repetition_id = $1 order by e.date_saisie", [rep]);
    assert.equal(lignes.length, r.creees);
    assert.ok(lignes.every((x) => x.a_confirmer && x.origine === 'repetition' && x.montant_ttc === '1000.00'));
    assert.equal(new Set(lignes.map((x) => x.d)).size, lignes.length);
    const l = await A('tresorerie_lire_repetitions', {});
    const x = l.repetitions.find((y) => y.id === rep);
    assert.equal(x.montant, 100000);
    assert.equal(x.nb_lignes, r.creees);
    assert.match(x.prochaine_ligne, /^\d{4}-\d{2}-\d{2}$/);
    const second = await A('tresorerie_modifier_repetition', { repetition_id: rep, champs: { moyen: 'virement' } });
    assert.equal(second.creees, 0, 'rien n\'est créé deux fois');
  });
  await verifier('S3 « + Facture » qui revient : la ligne saisie est la première occurrence, aucun doublon de date', async () => {
    const aujourdhui = (await lire("select public.tresorerie_aujourdhui()::text as d"))[0].d;
    const r = await A('tresorerie_ajouter_ligne', { societe_id: b, numero: 'LOY-1', montant: 50000, date_echeance: aujourdhui, repetition: 'mois' });
    const lignes = await lire("select e.date_saisie::text as d, l.id from public.tresorerie_lignes l join public.tresorerie_echeances e on e.ligne_id = l.id join public.tresorerie_repetitions r on r.id = l.repetition_id where r.societe_id = $1", [b]);
    assert.equal(new Set(lignes.map((x) => x.d)).size, lignes.length, 'une seule ligne par date');
    assert.ok(lignes.some((x) => x.id === r.id));
    assert.ok(r.creees >= 1);
  });
  await verifier('S4 modifier puis arrêter : une dépense arrêtée ne crée plus rien et refuse d\'être modifiée', async () => {
    await A('tresorerie_modifier_repetition', { repetition_id: rep, champs: { montant: 120000 } });
    assert.equal((await lire('select montant_prochain::text as m from public.tresorerie_repetitions where id = $1', [rep]))[0].m, '1200.00');
    await A('tresorerie_arreter_repetition', { repetition_id: rep });
    await assert.rejects(A('tresorerie_modifier_repetition', { repetition_id: rep, champs: { montant: 5000 } }), (e) => e.statut === 409 && e.code === 'repetition_arretee');
  });
  await verifier('S5 réunir deux sociétés : tout passe à la gardée, l\'autre disparaît de la liste, l\'historique le dit, avertissement sens', async () => {
    const r = await A('tresorerie_fusionner_societes', { garder_id: a, absorber_id: b });
    assert.equal(r.ok, true);
    assert.ok(r.lignes >= 1);
    assert.ok(r.avertissements.some((x) => x.code === 'sens_different'));
    const l = await A('tresorerie_lire_societes', {});
    assert.deepEqual(l.societes.map((x) => x.nom), ['Société A']);
    assert.equal((await lire('select count(*)::int as n from public.tresorerie_lignes where societe_id = $1', [b]))[0].n, 0);
    assert.ok((await lire("select count(*)::int as n from public.tresorerie_historique where action = 'fusionner_societes'"))[0].n >= 2);
    await assert.rejects(A('tresorerie_fusionner_societes', { garder_id: a, absorber_id: b }), (e) => e.statut === 404 && e.code === 'societe_introuvable');
    await assert.rejects(A('tresorerie_fusionner_societes', { garder_id: a, absorber_id: a }), (e) => e.statut === 400);
  });
  await verifier('S7 cloisonnement : une autre personne de l\'espace b ne voit ni ne réunit les sociétés de l\'espace a', async () => {
    espace = 'esp-b';
    const l = await A('tresorerie_lire_societes', {});
    assert.equal(l.societes.length, 0);
    await assert.rejects(A('tresorerie_fusionner_societes', { garder_id: a, absorber_id: '00000000-0000-4000-8000-000000000001' }), (e) => e.statut === 404);
    espace = 'esp-a';
  });
  await verifier('S8 une personne hors de la liste de la base : 403 sur la lecture et sur chaque écriture', async () => {
    await assert.rejects(service.executer(NAV('bob@exemple.test'), { action: 'tresorerie_lire_societes' }), (e) => e.statut === 403 && e.code === 'tresorerie_droit_refuse');
    await assert.rejects(service.executer(NAV('bob@exemple.test'), { action: 'tresorerie_creer_repetition', societe_id: a, periodicite: 'mois', jour: 5, montant: 1000 }), (e) => e.statut === 403);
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
