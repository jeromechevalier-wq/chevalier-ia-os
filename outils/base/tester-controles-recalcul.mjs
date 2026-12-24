#!/usr/bin/env node
// Joue le VRAI recalcul du statut des contrôles (functions/src/base/controles-recalcul.js, PR A1b) devant un PostgreSQL 17 JETABLE où tout le plan (138 et 202 comprises) est installé :
// la suite d'une écriture, la porte `recalculer_controles` et le contrôle de nuit, avec les vrais rôles. Lancé à part :   node outils/base/tester-controles-recalcul.mjs
// Données inventées. Mêmes prudences que tester-lecture.mjs : refuse PGHOST / DATABASE_URL, prise locale seulement, effacement du seul dossier temporaire créé.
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
const RACINE = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const BIN = process.env.PG_BIN || path.join(os.homedir(), 'Applications/Postgres.app/Contents/Versions/17/bin');
for (const n of ['initdb', 'pg_ctl', 'psql']) if (!fs.existsSync(path.join(BIN, n))) { console.error(`Introuvable : ${path.join(BIN, n)}`); process.exit(2); }
const ENV = { PATH: process.env.PATH || '/usr/bin:/bin', HOME: os.homedir(), TMPDIR: os.tmpdir(), LC_ALL: 'C' };
const lancer = (n, a, entree) => spawnSync(path.join(BIN, n), a, { encoding: 'utf8', env: ENV, ...(entree ? { input: entree } : {}) });
const racine = fs.mkdtempSync(path.join(os.tmpdir(), 'pc-'));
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
  const psql = (base, args, entree) => lancer('psql', ['-X', '-q', '-v', 'ON_ERROR_STOP=1', '-h', racine, '-p', String(port), '-U', 'plan_admin', '-d', base, ...args], entree);
  const jouer = (args, entree, base = 'plan') => { const x = psql(base, args, entree); if (x.status) throw new Error(x.stderr); return x.stdout.trim().split('\n').pop(); };
  jouer(['-c', 'create database plan'], null, 'postgres');
  const dossier = path.join(RACINE, 'outils/base/migrations');
  for (const f of fs.readdirSync(dossier).filter((x) => x.endsWith('.sql')).sort()) jouer(['-f', path.join(dossier, f)]);
  jouer(['-c', 'create role porte_fn login noinherit in role porte, robot_reflets, robot_courrier, robot_lecture']);
  jouer(['-c', "select public.preparer_espace('esp-a'); select public.preparer_espace('esp-vide');"]);
  const admin = (sql) => jouer(['-At'], `set app.espace_id = 'esp-a';\nset app.utilisateur = 'essai@exemple.test';\n${sql}`);

  const require = createRequire(path.join(RACINE, 'functions/package.json'));
  const pg = require('pg');
  const importer = (f) => import(pathToFileURL(path.join(RACINE, f)));
  const { creerTypes } = await importer('functions/src/pilotage/postgres.js');
  const pb = await importer('functions/src/base/porte-base.js');
  const rc = await importer('functions/src/base/controles-recalcul.js');
  const pool = new pg.Pool({ host: racine, port, user: 'porte_fn', database: 'plan', max: 3, types: creerTypes(pg.types) });
  const ouvrir = async () => { const c = await pool.connect(); return { interroger: (s, v) => (v?.length ? c.query(s, v) : c.query(s)), liberer: (x) => c.release(x ? true : undefined) }; };
  let espace = 'esp-a';
  const configuration = async () => pb.validerConfiguration(JSON.stringify({ instance: 'projet-essai:europe-west9:base', base: 'plan', utilisateur: 'porte_fn', mot_de_passe: 'x', espace, bucket: 'reserve-essai', cle_liens: 'k'.repeat(48), origines: [] }));
  const journal = [];
  const service = rc.creerServiceRecalculControles({ lireConfiguration: configuration, ouvrirConnexion: ouvrir, journal: (e) => journal.push(e), budgetMs: 20000,
    lireIdentite: async () => ({ fiche: { raison_sociale: 'Entreprise Essai', siren: '552100554' }, ancien: null, incomplet: false }) });
  pb.brancherApresEcriture(service.apresEcriture);
  const acces = pb.creerAccesBase({ ouvrirConnexion: ouvrir });
  const N8N = { voie: 'n8n', utilisateur: 'n8n' };
  const nouvelle = async (numero, nom = 'Fournisseur Essai') => acces.dansTransaction(await configuration(), N8N, false, async (cx) => (await cx.interroger(
    "insert into public.factures (fournisseur, numero, date_facture, montant_ht, montant_tva, montant_ttc, extraction) values ($2, $1, date '2032-03-01', 100, 20, 120, '{\"fournisseur\":{\"siren\":\"732829320\"}}'::jsonb) returning id", [numero, nom])).rows[0].id);
  const file = () => Number(admin("select count(*) from public.factures_controles_a_refaire where archive_le is null and espace_id = 'esp-a'"));
  const statuts = () => JSON.parse(admin("select coalesce(json_agg(json_build_object('id', facture_id, 'etat', etat, 'pastille', pastille) order by facture_id), '[]') from public.factures_controles where archive_le is null and espace_id = 'esp-a'"));
  const nuit = () => service.controleDeNuit();

  await verifier('A1-13 espace vide : la nuit dit 0 contrôlée, 0 écart, sans erreur', async () => {
    espace = 'esp-vide';
    const n = await nuit();
    assert.deepEqual([n.motif, n.controlees, n.ecarts, n.manquants, n.en_trop], ['ok', 0, 0, 0, 0]);
    espace = 'esp-a';
  });
  let a; let b;
  await verifier('A1-3 une facture arrivée par n8n est contrôlée juste après l’écriture (voie routine, vrais droits)', async () => {
    a = await nouvelle('F-A1B-1');
    assert.equal(statuts().length, 1, `journal : ${JSON.stringify(journal.slice(-3))}`);
    assert.equal(file(), 0);
  });
  await verifier('A1-4 une seconde facture du même fournisseur arrive : les deux sont contrôlées (la nuit, ensuite, prouve que tout le groupe est à jour)', async () => {
    b = await nouvelle('F-A1B-2', 'Fournisseur Essai Bis');
    assert.notEqual(b, a);
    assert.equal(statuts().length, 2);
    assert.equal(file(), 0);
  });
  await verifier('A1-14 la nuit : aucun écart après les recalculs', async () => {
    const n = await nuit();
    assert.deepEqual([n.motif, n.controlees, n.ecarts, n.manquants, n.en_trop], ['ok', 2, 0, 0, 0], JSON.stringify(journal.slice(-1)));
  });
  await verifier('A1-14 un statut faussé à la main : la nuit le signale, ne répare pas ; l’ouverture après une demande le répare', async () => {
    admin(`set session_replication_role = replica; update public.factures_controles set pastille = jsonb_set(pastille, '{texte}', '"faux"') where facture_id = '${a}'`);
    const n = await nuit();
    assert.deepEqual([n.motif, n.ecarts], ['ecart', 1]);
    assert.equal(journal.at(-1).severity, 'ERROR');
    assert.equal(statuts().find((x) => x.id === a).pastille.texte, 'faux', 'pas de réparation en silence');
    pb.brancherApresEcriture(null); // la demande reste dans la file, comme si le recalcul d'après écriture avait échoué
    await acces.dansTransaction(await configuration(), { voie: 'navigateur', utilisateur: 'personne@exemple.test' }, false, async (cx) => { await cx.interroger("select public.factures_controles_demander('toutes', null, 'serveur')"); });
    pb.brancherApresEcriture(service.apresEcriture);
    assert.equal(file(), 1);
    assert.equal((await nuit()).en_attente, 1, 'un écart expliqué par une demande en attente n’est pas compté');
    const bilan = await service.executer({ voie: 'navigateur', email: 'lecteur@exemple.test' }, { action: rc.ACTION_RECALCULER });
    assert.deepEqual(bilan, { traitees: 1, restantes: 0 });
    assert.notEqual(statuts().find((x) => x.id === a).pastille.texte, 'faux');
    assert.equal(file(), 0);
  });
  await verifier('202 une agence créée redemande un contrôle, traité après l’écriture', async () => {
    const avant = Number(admin("select count(*) from public.factures_controles_a_refaire where raison = 'fournisseur' and espace_id = 'esp-a'"));
    await acces.dansTransaction(await configuration(), { voie: 'navigateur', utilisateur: 'personne@exemple.test' }, false, async (cx) => {
      const f = (await cx.interroger("insert into public.fournisseurs (nom, siren) values ('Fournisseur Agence Essai', '732829320') returning id")).rows[0].id;
      await cx.interroger("insert into public.etablissements_fournisseur (fournisseur_id, siret, ville) values ($1, '73282932000017', 'Essaiville')", [f]);
    });
    assert.ok(Number(admin("select count(*) from public.factures_controles_a_refaire where raison = 'fournisseur' and espace_id = 'esp-a'")) > avant);
    assert.equal(file(), 0);
    const n = await nuit();
    assert.deepEqual([n.ecarts, n.manquants, n.en_trop], [0, 0, 0]);
  });
  await verifier('A1-7 une écriture annulée ne laisse aucune demande et ne recalcule rien', async () => {
    const lignes = journal.length;
    await assert.rejects(acces.dansTransaction(await configuration(), N8N, false, async (cx) => {
      await cx.interroger("insert into public.factures (fournisseur, numero, date_facture, montant_ttc) values ('X', 'F-ANNULEE', date '2032-03-01', 100)");
      throw new Error('annule');
    }), /annule/);
    assert.equal(file(), 0);
    assert.equal(journal.length, lignes);
    assert.equal(statuts().length, 2);
  });
  await pool.end();
} catch (e) {
  echecs += 1;
  console.error(e.stack ?? e.message);
} finally {
  if (demarre) lancer('pg_ctl', ['stop', '-D', D, '-m', 'immediate']);
  if (path.basename(racine).startsWith('pc-')) fs.rmSync(racine, { recursive: true, force: true });
}
console.log(echecs ? `${echecs} échec(s)` : 'Tout passe.');
process.exit(echecs ? 1 : 0);
