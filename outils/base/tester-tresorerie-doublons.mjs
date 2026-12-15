#!/usr/bin/env node
// T2 de la Trésorerie : joue la VRAIE recherche des doublons possibles (SQL_DOUBLONS_POSSIBLES de functions/src/base/tresorerie-base.js) et les deux gestes (« relier », « deux factures »)
// par le vrai service, devant un PostgreSQL 17 JETABLE où tout le plan (outils/base/migrations, dont 101) est installé. La mise en place des données est CELLE du test 99b
// (outils/base/tests/99b_tresorerie_doublons.sql, jusqu'au repère « T2.S5 (base) ») : factures écrites par le robot, lignes des Achats créées par le bouton de l'écran, lignes saisies.
// Lancé à part, comme tester-tresorerie-ecriture.mjs (pas dans la suite de tests) :   node outils/base/tester-tresorerie-doublons.mjs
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
const REPERE = '-- ------------------------------------------------------------------ T2.S5 (base)';

const racine = fs.mkdtempSync(path.join(os.tmpdir(), 'td-'));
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
  // La mise en place du test 99b (copiée dans le dossier temporaire, l'inclusion des aides en chemin absolu).
  const tests = path.join(RACINE_DEPOT, 'outils/base/tests');
  const source = fs.readFileSync(path.join(tests, '99b_tresorerie_doublons.sql'), 'utf8');
  const coupe = source.indexOf(REPERE);
  if (coupe < 0) throw new Error('Repère introuvable dans 99b : la mise en place a changé de forme');
  const miseEnPlace = path.join(racine, 'mise-en-place.sql');
  fs.writeFileSync(miseEnPlace, source.slice(0, coupe).replace('\\ir aides.inc', `\\i '${path.join(tests, 'aides.inc')}'`));
  r = psql('plan', ['-f', miseEnPlace]);
  if (r.status) throw new Error(`mise en place : ${r.stderr}`);

  const require = createRequire(path.join(RACINE_DEPOT, 'functions/package.json'));
  const pg = require('pg');
  const { creerTypes } = await import(pathToFileURL(path.join(RACINE_DEPOT, 'functions/src/pilotage/postgres.js')));
  const pb = await import(pathToFileURL(path.join(RACINE_DEPOT, 'functions/src/base/porte-base.js')));
  const tb = await import(pathToFileURL(path.join(RACINE_DEPOT, 'functions/src/base/tresorerie-base.js')));
  const admin = new pg.Pool({ host: racine, port, user: 'plan_admin', database: 'plan', max: 1 });
  const pool = new pg.Pool({ host: racine, port, user: 'porte_fn', database: 'plan', max: 1, types: creerTypes(pg.types) });
  const ouvrir = async () => { const c = await pool.connect(); return { interroger: (s, v) => (v?.length ? c.query(s, v) : c.query(s)), liberer: (x) => c.release(x ? true : undefined) }; };
  let espace = 'espace-a';
  const configuration = async () => pb.validerConfiguration(JSON.stringify({ instance: 'projet-essai:europe-west9:base', base: 'plan', utilisateur: 'porte_fn', mot_de_passe: 'x', espace, bucket: 'reserve-essai', cle_liens: 'k'.repeat(48), origines: [] }));
  const service = tb.creerServiceTresorerie({ lireConfiguration: configuration, ouvrirConnexion: ouvrir, comptesTresorerie: ['alice@exemple.test', 'bob@exemple.test'], comptesTitulaires: [], journal: () => {} });
  const A = (action, d = {}) => service.executer({ voie: 'navigateur', email: 'alice@exemple.test' }, { action, ...d });
  const lire = async (sql, v = []) => { await admin.query("select set_config('app.espace_id', 'espace-a', false)"); return (await admin.query(sql, v)).rows; };
  const idAchats = async (numero) => (await lire("select l.id::text as id from public.tresorerie_lignes l join public.factures f on f.id = l.facture_id where f.numero = $1", [numero]))[0].id;
  const idSociete = async (nom) => (await lire('select id::text as id from public.tresorerie_societes where nom = $1', [nom]))[0].id;
  const aujourdhui = (await lire('select public.tresorerie_aujourdhui()::text as j'))[0].j;

  // Trois lignes saisies de plus, par le vrai service : sans numéro (105 € : à 10 % de 100 €), avec le numéro d'une facture (casse et espaces différents), et une de la société reliée au fournisseur.
  const sa = await idSociete('Societe a');
  const sz = await idSociete('Société Z');
  const sansNumero = (await A('tresorerie_ajouter_ligne', { societe_id: sa, date_piece: aujourdhui, montant: 10500, date_echeance: aujourdhui })).id;
  const memeNumero = (await A('tresorerie_ajouter_ligne', { societe_id: sa, numero: ' fa-3 ', date_piece: aujourdhui, montant: 30000, date_echeance: aujourdhui })).id;
  const parLien = (await A('tresorerie_ajouter_ligne', { societe_id: sz, date_piece: aujourdhui, montant: 10000, date_echeance: aujourdhui })).id;

  let paires = [];
  await verifier('D1 la recherche : les paires attendues, et seulement elles (numéro, même mois et montant proche, fournisseur relié)', async () => {
    const r = await A('tresorerie_lire_doublons');
    assert.equal(r.ok, true);
    assert.equal(r.plus, false);
    paires = r.paires;
    const vues = paires.map((p) => `${p.achats.numero}|${p.autre.ligne_id === sansNumero ? 'sans' : p.autre.ligne_id === memeNumero ? 'meme' : p.autre.ligne_id === parLien ? 'lien' : 'autre'}|${p.raison}`).sort();
    assert.deepEqual(vues, [
      'FA-11|sans|mois', 'FA-1|sans|mois', 'FA-2|sans|mois', 'FA-3|meme|numero', 'FA-6|sans|mois', 'FA-7|sans|mois', 'FA-9|sans|mois', 'FZ-10|lien|mois',
    ]);
    const p = paires.find((x) => x.raison === 'numero');
    assert.equal(p.achats.origine, 'achats');
    assert.equal(p.autre.origine, 'saisie');
    assert.equal(p.achats.montant, 30000);
    assert.equal(p.autre.montant, 30000);
    assert.equal(p.achats.payee, false);
  });
  await verifier('D2 exclus : deux numéros différents, une société client, un avoir d\'un seul côté, une facture de 310 € face à 300 €', async () => {
    const numeros = new Set(paires.map((p) => p.achats.numero));
    for (const n of ['FA-4', 'FR-5', 'FA-8']) assert.ok(!numeros.has(n), n);
    assert.ok(paires.every((p) => p.autre.ligne_id === sansNumero || p.autre.ligne_id === memeNumero || p.autre.ligne_id === parLien));
  });
  await verifier('D3 « Ce sont deux factures » : la paire ne revient plus, rejouée sans erreur', async () => {
    const a = await idAchats('FA-7');
    await A('tresorerie_pas_doublon', { ligne_a_id: a, ligne_b_id: sansNumero });
    const r = await A('tresorerie_pas_doublon', { ligne_a_id: sansNumero, ligne_b_id: a });
    assert.equal(r.deja, true);
    const apres = (await A('tresorerie_lire_doublons')).paires;
    assert.equal(apres.length, paires.length - 1);
    assert.ok(!apres.some((p) => p.achats.ligne_id === a && p.autre.ligne_id === sansNumero));
  });
  await verifier('D4 « relier » : la ligne saisie part dans les Retirées, la paire disparaît, le tableau garde UNE ligne au montant des Achats', async () => {
    const a = await idAchats('FA-3');
    const r = await A('tresorerie_relier', { ligne_achats_id: a, ligne_autre_id: memeNumero });
    assert.equal(r.ok, true);
    assert.equal(r.retiree, memeNumero);
    const apres = (await A('tresorerie_lire_doublons')).paires;
    assert.ok(!apres.some((p) => p.autre.ligne_id === memeNumero));
    const ret = await A('tresorerie_lire_retirees');
    assert.ok(ret.lignes.some((l) => l.ligne_id === memeNumero && l.raison === 'Reliée à la facture reçue par les Achats'));
    const t = await A('tresorerie_lire_tableau', {});
    assert.equal(t.lignes.filter((l) => l.ligne_id === a || l.ligne_id === memeNumero).length, 1);
    const h = (await A('tresorerie_lire_historique', { ligne_id: a })).entrees.map((e) => e.action);
    assert.ok(h.includes('relier'));
  });
  await verifier('D5 un refus de la base arrive en phrase à nous (relier deux fois : la ligne saisie est retirée)', async () => {
    await assert.rejects(A('tresorerie_relier', { ligne_achats_id: await idAchats('FA-3'), ligne_autre_id: memeNumero }), (e) => e.statut === 409 && /retir/i.test(e.message));
    await assert.rejects(A('tresorerie_relier', { ligne_achats_id: await idAchats('FA-4'), ligne_autre_id: parLien }), (e) => e.statut === 409 && e.code === 'relier_autre_societe');
  });
  await verifier('D6 l\'autre espace ne voit aucune paire ; une personne hors de la liste de la base est refusée', async () => {
    espace = 'espace-b';
    assert.equal((await A('tresorerie_lire_doublons')).paires.length, 0);
    espace = 'espace-a';
    await assert.rejects(service.executer({ voie: 'navigateur', email: 'bob@exemple.test' }, { action: 'tresorerie_lire_doublons' }), (e) => e.statut === 403);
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
