#!/usr/bin/env node
// Joue la VRAIE lecture de la trésorerie (functions/src/base/tresorerie-base.js, action `tresorerie_lire_tableau`) devant un PostgreSQL 17 JETABLE où le plan (outils/base/migrations, dont 082)
// est installé : le SQL du service contre la vraie vue, la vraie fonction d'accès, le vrai cloisonnement par espace, la lecture seule, et le temps de lecture avec 500 puis 2 000 lignes.
// Lancé à part, comme tester-porte.mjs (pas dans la suite de tests) :   node outils/base/tester-tresorerie-lecture.mjs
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
  await semer('esp-a', 'Société A', 3);
  await semer('esp-b', 'Société B', 2, { montant: '999.00' });

  await verifier('V1 une personne listée lit son tableau : lignes, montants en centimes, aujourd\'hui de la base', async () => {
    const t = await service.executer(NAV('alice@exemple.test'), { action: 'tresorerie_lire_tableau' });
    assert.equal(t.lignes.length, 3);
    assert.ok(t.lignes.every((l) => l.nom === 'Société A' && l.montant === -10000));
    assert.match(t.aujourdhui, /^\d{4}-\d{2}-\d{2}$/);
  });
  await verifier('V2 cloisonnement : l\'autre espace n\'apparaît jamais (ses 999 € restent chez lui)', async () => {
    const t = await service.executer(NAV('alice@exemple.test'), { action: 'tresorerie_lire_tableau', vue: 'sans_date' });
    assert.ok(!JSON.stringify(t).includes('Société B') && !JSON.stringify(t).includes('99900'));
    espace = 'esp-b';
    const b = await service.executer(NAV('alice@exemple.test'), { action: 'tresorerie_lire_tableau' });
    espace = 'esp-a';
    assert.ok(b.lignes.every((l) => l.nom === 'Société B'));
  });
  await verifier('V3 la base ferme quand la personne n\'est pas dans tresorerie_acces, même si la liste du serveur la laisse passer : 403, jamais un tableau vide', async () => {
    await assert.rejects(service.executer(NAV('bob@exemple.test'), { action: 'tresorerie_lire_tableau' }), (e) => e.statut === 403 && e.code === 'tresorerie_droit_refuse');
  });
  await verifier('V4 la connexion revient propre (aucun réglage d\'espace ni de personne ne reste)', async () => {
    const c = await pool.connect();
    try {
      const x = (await c.query("select current_user as u, coalesce(current_setting('app.espace_id', true), '') as e, coalesce(current_setting('app.utilisateur', true), '') as q")).rows[0];
      assert.deepEqual(x, { u: 'porte_fn', e: '', q: '' });
    } finally { c.release(); }
  });
  await verifier('V5 lecture seule : une écriture dans la même transaction est refusée par la base (25006)', async () => {
    const acces = pb.creerAccesBase({ ouvrirConnexion: ouvrir });
    await assert.rejects(acces.dansTransaction(await configuration(), { voie: 'navigateur', email: 'alice@exemple.test' }, true, async (cx) => {
      await cx.interroger("update public.tresorerie_lignes set urgent = true where espace_id = 'esp-a'");
    }), (e) => e.code === '25006' || /read-only|lecture seule/i.test(e.message));
  });
  await verifier('V6 l\'assistant, n8n et un robot n\'ouvrent pas l\'accès (la fonction d\'accès ne s\'ouvre que pour la voie de l\'écran)', async () => {
    const acces = pb.creerAccesBase({ ouvrirConnexion: ouvrir });
    for (const voie of ['n8n', 'assistant']) {
      // Fermé de deux façons possibles, les deux bonnes : la fonction rend « faux », ou le rôle n'a même pas le droit de l'appeler (42501).
      const ouvert = await acces.dansTransaction(await configuration(), { voie, email: 'alice@exemple.test' }, true, async (cx) => (await cx.interroger('select public.tresorerie_acces_ouvert() as o')).rows[0].o)
        .catch((e) => (e.code === '42501' ? false : Promise.reject(e)));
      assert.equal(ouvert, false, voie);
    }
  });

  // T1a : les cinq lectures de la sauvegarde complète (SQL_SAUVEGARDE_*) et la vérification pg_policies, jouées pour de vrai sous le rôle porte : par l'écran, puis par le robot de copie.
  await admin.query("select set_config('app.espace_id', 'esp-a', false)");
  await admin.query("insert into public.tresorerie_soldes (espace_id, montant, date_solde, saisi_le) values ('esp-a', 1000, '2026-12-01', now())");
  await admin.query("insert into public.tresorerie_repetitions (espace_id, societe_id, periodicite, jour, montant, avoir, arretee_le) select 'esp-a', id, 'mois', 15, 100, false, now() from public.tresorerie_societes where espace_id = 'esp-a' limit 1");
  await admin.query("update public.tresorerie_lignes set archive_le = now(), commentaire_retrait = 'doublon' where espace_id = 'esp-a' and numero = 'F-2'");
  await admin.query("insert into public.tresorerie_historique (espace_id, ligne_id, action, qui, quand, avant, apres) select 'esp-a', id, 'retirer', 'alice@exemple.test', now(), '{\"archive\": false}', '{\"archive\": true}' from public.tresorerie_lignes where espace_id = 'esp-a' and numero = 'F-2'");
  const ECRAN = { voie: 'navigateur', utilisateur: 'alice@exemple.test' };   // ce que la porte pose pour l'écran (personne de la liste)
  await verifier('V8 sauvegarde complète par l\'écran : pg_policies lu par porte (6 règles), les cinq lectures passent, les cinq onglets sont remplis', async () => {
    const acces = pb.creerAccesBase({ ouvrirConnexion: ouvrir });
    const n = await acces.dansTransaction(await configuration(), ECRAN, true, async (cx) => (await cx.interroger(tb.SQL_SAUVEGARDE_INSTALLEE)).rows[0].n);
    assert.equal(n, tb.SAUVEGARDE_REGLES_ATTENDUES);
    const lu = await acces.dansTransaction(await configuration(), ECRAN, true, (cx) => tb.lireDonneesSauvegarde(cx), null, { repeatableRead: true });
    const c = lu.complements;
    assert.equal(c.retirees.length, 1);
    assert.equal(c.historique.length, 1);
    assert.equal(c.societes.length, 1);
    assert.equal(c.repetitions.length, 1);
    assert.equal(c.soldes.length, 1);
    assert.ok(!JSON.stringify(c).includes('Société B'), 'rien de l\'autre espace');
    const r = await service.executer(NAV('alice@exemple.test'), { action: 'tresorerie_exporter_excel', complet: true });
    assert.match(r.nom, /sauvegarde complète/);
  });
  await verifier('V9 sauvegarde complète par le robot de copie (après tresorerie_entrer_copie) : il lit les cinq blocs de son espace, en lecture seule', async () => {
    const acces = pb.creerAccesBase({ ouvrirConnexion: ouvrir });
    const ROBOT = { voie: 'robot_copie', utilisateur: pb.UTILISATEUR_ROBOT_COPIE };
    const lu = await acces.dansTransaction(await configuration(), ROBOT, true, async (cx) => {
      await cx.interroger('select public.tresorerie_entrer_copie()');
      return tb.lireDonneesSauvegarde(cx);
    }, null, { repeatableRead: true });
    const c = lu.complements;
    assert.deepEqual([c.retirees.length, c.societes.length, c.repetitions.length, c.soldes.length], [1, 1, 1, 1]);
    assert.equal(c.historique.length, 1, 'le robot lit l\'historique (099)');
  });

  // M1 (migration 201) : les 4 lectures par la voie d'un assistant, sur un espace à part : une ligne des Achats (nom lu dans la facture), une ligne du nouveau modèle sur une fiche « Salarié »
  // et une société marquée « Salaires ». Mêmes chiffres que par l'écran, les deux salaires regroupés, aucun de leurs noms. La vue des écarts (199) se lit sans lever.
  await verifier('M1 l\'assistant lit les mêmes lignes que l\'écran, salaires regroupés sans nom, en lecture seule', async () => {
    r = psql('plan', ['-c', "select public.preparer_espace('esp-c')"]);
    assert.equal(r.status, 0, r.stderr);
    espace = 'esp-c';
    await semer('esp-c', 'Société A', 1);
    await semer('esp-c', 'Piegesalaire SARL', 1, { montant: '1500.00' });
    await admin.query("update public.tresorerie_societes set salaires = true where espace_id = 'esp-c' and nom = 'Piegesalaire SARL'");
    await admin.query('select public.crmsql_poser_etiquettes_protegees()');
    const salarie = (await admin.query("select id from public.crmsql_etiquettes where code = 'salarie' and espace_id = 'esp-c'")).rows[0].id;
    const fiche = (await admin.query("insert into public.factures (fournisseur, numero, date_facture, montant_ht, montant_tva, montant_ttc, extraction) values ('Fournisseur A', 'FA-1', '2026-12-01', 100, 0, 100, '{}'::jsonb) returning id")).rows[0].id;
    const acces = pb.creerAccesBase({ ouvrirConnexion: ouvrir });
    await acces.dansTransaction(await configuration(), { voie: 'navigateur', utilisateur: 'alice@exemple.test' }, false, (cx) => cx.interroger('select public.tresorerie_ajouter_ligne_facture($1::uuid)', [fiche]));
    // La ligne du nouveau modèle : la fiche par sa fonction, puis la ligne et son échéance posées directement (ce fichier ne passe pas par les portes d'écriture de la Trésorerie).
    const personne = await acces.dansTransaction(await configuration(), { voie: 'navigateur', utilisateur: 'alice@exemple.test' }, false,
      async (cx) => (await cx.interroger("select public.crmsql_creer_personne($1, null, null, null, null, null, null, null, array[$2]::uuid[], true, 'alice@exemple.test', null) as id", ['Zebulonpiege', salarie])).rows[0].id);
    const neuve = (await admin.query("insert into public.tresorerie_lignes (espace_id, sens, personne_id, montant_ttc, avoir, origine) values ('esp-c', 'fournisseur', $1, 1700, false, 'saisie') returning id", [personne])).rows[0].id;
    await admin.query("insert into public.tresorerie_echeances (espace_id, ligne_id, rang, date_saisie) values ('esp-c', $1, 1, '2026-12-28')", [neuve]);
    const ecran = await service.executer(NAV('alice@exemple.test'), { action: 'tresorerie_lire_tableau', vue: 'sans_date' });
    const moisEcran = await service.executer(NAV('alice@exemple.test'), { action: 'tresorerie_lire_tableau' });
    for (const voie of ['assistant_claude', 'assistant_chatgpt']) {
      const A = (action, d = {}) => service.executer({ voie, email: 'alice@exemple.test' }, { action, ...d });
      const t = await A('tresorerie_lire_tableau');
      const enTexte = (c) => (c / 100).toFixed(2);
      assert.equal(t.totaux.a_payer, enTexte(moisEcran.totaux.a_payer));
      assert.equal(t.vues.sans_date.nb, ecran.vues.sans_date.nb);
      assert.equal(t.vues.tout.nb_lignes, moisEcran.vues.tout.nb_lignes);
      assert.ok(t.lignes.some((l) => l.nom === 'Fournisseur A'), 'la ligne des Achats est lue');
      const tout = [t, await A('tresorerie_lire_prevision', { detail: true }), await A('tresorerie_lire_societes'), await A('tresorerie_lire_repetitions')];
      for (const v of ['a_payer', 'en_retard', 'sans_date', 'a_payer_7j', 'lettres_30j']) tout.push(await A('tresorerie_lire_tableau', { vue: v }));
      const texte = JSON.stringify(tout);
      for (const piege of ['Piegesalaire', 'Zebulonpiege']) assert.ok(!texte.includes(piege), `${voie} : ${piege}`);
      assert.ok(t.lignes.some((l) => l.nom === 'Salaires'), 'une ligne « Salaires »');
    }
    await assert.rejects(service.executer({ voie: 'assistant_claude', email: 'bob@exemple.test' }, { action: 'tresorerie_lire_societes' }), (e) => e.code === 'tresorerie_droit_refuse');
    espace = 'esp-a';
  });
  await verifier('M1.33 sans les tables de trésorerie, la 201 s\'arrête avec sa phrase et ne crée rien', async () => {
    r = psql('postgres', ['-c', 'create database vide']);
    assert.equal(r.status, 0, r.stderr);
    r = psql('vide', ['-f', path.join(dossier, '201_tresorerie_assistant.sql')]);
    assert.notEqual(r.status, 0);
    assert.match(r.stderr, /201 demande les migrations/);
    r = psql('vide', ['-At', '-c', "select count(*) from pg_proc where proname like 'tresorerie%'"]);
    assert.equal(r.stdout.trim(), '0');
  });

  // Temps de lecture : 500 puis 2 000 lignes (un seul appel, une seule transaction).
  for (const total of [500, 2000]) {
    espace = `esp-t${total}`;   // un espace neuf par taille : rien à effacer
    await semer(espace, 'Société A', total, { dateDe: (i) => `2026-${String(1 + (i % 12)).padStart(2, '0')}-${String(1 + (i % 28)).padStart(2, '0')}` });
    await verifier(`V7 ${total} lignes : lues en un appel, le temps est noté`, async () => {
      const t0 = Date.now();
      const t = await service.executer(NAV('alice@exemple.test'), { action: 'tresorerie_lire_tableau', vue: 'en_retard' });
      const ms = Date.now() - t0;
      console.log(`     temps : ${ms} ms pour ${total} lignes (vue « en retard » : ${t.lignes.length} lignes rendues)`);
      assert.ok(t.boutons.tout.nb >= 0);
    });
  }
  espace = 'esp-a';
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
