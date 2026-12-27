#!/usr/bin/env node
// gabarit:verrou-debut
// Module témoin (gabarit 2C) : installe toutes les migrations PUIS outils/base/gabarit/temoin.sql sur un PostgreSQL 17 JETABLE ; joue temoin-test.sql, les règles communes
// de la base (dont « espace_id partout »), puis les VRAIES actions `temoin_*` du serveur (functions/src/base/temoin-base.js), puis le retour arrière et la remise.
// gabarit:verrou-sinon
// // Module « Fiches témoin » : installe toutes les migrations (la sienne comprise) sur un PostgreSQL 17 JETABLE ; joue son test, les règles communes de la base, les vraies actions
// // `temoin_*` du serveur et ses deux outils d’assistant, puis le retour arrière et la remise.
// gabarit:verrou-fin
// Lancé à part :   node outils/base/tester-temoin.mjs
// Prérequis : Postgres.app (PostgreSQL 17) ou PG_BIN ; `npm ci` dans functions/ et scripts/preparer-fonctions.js joué. Refuse PGHOST / DATABASE_URL ; données inventées.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath, pathToFileURL } from 'node:url';
import baseJetable from './base-jetable.js';

if (process.env.PGHOST || process.env.PGHOSTADDR || process.env.DATABASE_URL) {
  console.error('Refus : PGHOST, PGHOSTADDR ou DATABASE_URL est défini. Ce script ne joue que sur une base jetable : retire ces variables.');
  process.exit(2);
}
const RACINE_DEPOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const BIN = process.env.PG_BIN || path.join(os.homedir(), 'Applications/Postgres.app/Contents/Versions/17/bin');
for (const n of ['initdb', 'pg_ctl', 'psql']) if (!fs.existsSync(path.join(BIN, n))) { console.error(`Introuvable : ${path.join(BIN, n)}`); process.exit(2); }
const ENV = { PATH: process.env.PATH || '/usr/bin:/bin', HOME: os.homedir(), TMPDIR: os.tmpdir(), LC_ALL: 'C' };
const lancer = (n, a) => spawnSync(path.join(BIN, n), a, { encoding: 'utf8', env: ENV });

const jetable = baseJetable.creer('tm-', { bin: BIN });
const racine = jetable.dossier;
const D = path.join(racine, 'd');
const port = 55001 + Math.floor(Math.random() * 4900);
let echecs = 0;
const verifier = (nom, fn) => Promise.resolve().then(fn).then(() => console.log(`ok   ${nom}`), (e) => { echecs += 1; console.log(`ÉCHEC ${nom} : ${e.message}`); });

try {
  let r = lancer('initdb', ['-D', D, '-U', 'plan_admin', '--auth=trust', '-E', 'UTF8', '--locale=C', '--no-instructions']);
  if (r.status) throw new Error(r.stderr);
  r = lancer('pg_ctl', ['start', '-D', D, '-w', '-l', path.join(racine, 'log'), '-o', `-k "${racine}" -p ${port} -c listen_addresses='' -c fsync=off`]);
  if (r.status) throw new Error(r.stderr);
  const psql = (base, args) => lancer('psql', ['-X', '-q', '-v', 'ON_ERROR_STOP=1', '-h', racine, '-p', String(port), '-U', 'plan_admin', '-d', base, ...args]);
  const jouer = (base, fichier, une = false) => {
    const x = psql(base, [...(une ? ['-1'] : []), '-f', fichier]);
    if (x.status) throw new Error(`${path.basename(fichier)} : ${x.stderr}`);
  };
  const sql = (base, texte) => { const x = psql(base, ['-A', '-t', '-c', texte]); if (x.status) throw new Error(x.stderr); return x.stdout.trim(); };
  sql('postgres', 'create database plan');
  const dossier = path.join(RACINE_DEPOT, 'outils/base/migrations');
  // Les trois fichiers du module : sa migration numérotée, son test et son retour arrière ; sinon (jamais installé) les fichiers d'outils/base/gabarit/.
  const migration = fs.readdirSync(dossier).find((f) => /^\d+_temoin\.sql$/.test(f));
  const [BASE, TEST, REVENIR] = migration
    ? [path.join(dossier, migration), path.join(RACINE_DEPOT, 'outils/base/tests', migration), path.join(RACINE_DEPOT, 'outils/base/scripts', `${migration.split('_')[0]}-revenir.sql`)]
    : ['temoin.sql', 'temoin-test.sql', 'temoin-revenir.sql'].map((f) => path.join(RACINE_DEPOT, 'outils/base/gabarit', f));
  for (const f of fs.readdirSync(dossier).filter((x) => x.endsWith('.sql')).sort()) jouer('plan', path.join(dossier, f));
  jouer('plan', BASE, true);
  jouer('plan', BASE, true); // rejouable
  // La base modèle reste vide de données : chaque essai part d'une copie neuve.
  const copie = (nom) => { sql('postgres', `create database ${nom} template plan`); return nom; };

  await verifier('temoin-test.sql : gestes, verrous, voies, espaces, pas de suppression', () => jouer(copie('essai'), TEST));
  // « espace_id partout » est tenu par 01 (colonne obligatoire, sécurité forcée, unicités par espace) sur TOUTES les tables, témoin compris. Le test 51 entier rejoue 050 par tester.js : pas ici.
  const communs = ['01_structure', '02_isolement_espaces', '04_pas_de_suppression_et_journal', '06_unicite_par_espace', '10_listes_fermees', '11_surveillant'];
  for (const [i, nom] of communs.entries()) {
    await verifier(`règle commune ${nom}, le témoin installé`, () => jouer(copie(`commun${i}`), path.join(RACINE_DEPOT, 'outils/base/tests', `${nom}.sql`)));
  }

  const service = copie('service');
  sql(service, 'create role porte_fn login noinherit in role porte, robot_reflets, robot_courrier, robot_lecture');
  sql(service, "select public.preparer_espace('esp-a'); select public.preparer_espace('esp-b');");
  const require = createRequire(path.join(RACINE_DEPOT, 'functions/package.json'));
  const pg = require('pg');
  const { creerTypes } = await import(pathToFileURL(path.join(RACINE_DEPOT, 'functions/src/pilotage/postgres.js')));
  const pb = await import(pathToFileURL(path.join(RACINE_DEPOT, 'functions/src/base/porte-base.js')));
  const tm = await import(pathToFileURL(path.join(RACINE_DEPOT, 'functions/src/base/temoin-base.js')));
  const pool = new pg.Pool({ host: racine, port, user: 'porte_fn', database: service, max: 4, types: creerTypes(pg.types) });
  const ouvrir = async () => { const c = await pool.connect(); return { interroger: (s, v) => (v?.length ? c.query(s, v) : c.query(s)), liberer: (x) => c.release(x ? true : undefined) }; };
  const configuration = async () => pb.validerConfiguration(JSON.stringify({ instance: 'projet-essai:europe-west9:base', base: service, utilisateur: 'porte_fn', mot_de_passe: 'x', espace: 'esp-a', bucket: 'reserve-essai', cle_liens: 'k'.repeat(48), origines: ['https://site-essai.web.app'] }));
  const QUI = 'bureau@exemple.fr';
  const porte = tm.creerServiceTemoin({
    lireConfiguration: configuration, ouvrirConnexion: ouvrir, estCompteAutorise: async (e) => e === QUI,
    lireReglageModules: async () => ({ etat: 'present', brut: ['temoin'] }), enEssai: () => true,
  });
  const appeler = (action, demande = {}, appelant = { voie: 'navigateur', email: QUI }) => porte.executer(appelant, { ...demande, action });
  const refuse = async (promesse, code) => { try { await promesse; } catch (e) { assert.equal(e.code, code, e.message); return; } assert.fail(`refus ${code} attendu`); };
  const compter = () => Number(sql(service, "select count(*) from public.temoin_fiches where espace_id = 'esp-a'"));
  const saisie = { nom: 'Fiche d\'essai', jour: '2026-12-27', montant: 150.5 };

  await verifier('sans « confirme », rien n\'est écrit ; avec, la fiche existe et se lit', async () => {
    assert.deepEqual(await appeler('temoin_lire_liste'), { fiches: [], tronque: false });
    const essai = await appeler('temoin_ajouter', saisie);
    assert.deepEqual([essai.ecrit, essai.previsualisation, essai.recapitulatif], [false, true, saisie]);
    assert.equal(compter(), 0);
    const { id, ecrit } = await appeler('temoin_ajouter', { ...saisie, confirme: true });
    assert.equal(ecrit, true);
    const vue = { id, ...saisie, etat: 'a_faire' };
    assert.deepEqual((await appeler('temoin_lire_liste')).fiches, [vue]);
    assert.deepEqual((await appeler('temoin_lire_fiche', { fiche_id: id })).fiche, vue);
    assert.deepEqual((await appeler('temoin_exporter')).fiches, [vue]);
  });
  await verifier('retirer : la fiche sort des lectures, la ligne reste ; assistant en lecture seule refusé', async () => {
    const { id } = (await appeler('temoin_lire_liste')).fiches[0];
    await refuse(appeler('temoin_retirer', { fiche_id: id, confirme: true }, { voie: 'assistant', email: QUI, profil: 'lecture' }), 'lecture_seule');
    assert.equal((await appeler('temoin_retirer', { fiche_id: id })).recapitulatif.nom, saisie.nom);
    assert.equal((await appeler('temoin_lire_liste')).fiches.length, 1);
    assert.equal((await appeler('temoin_retirer', { fiche_id: id, confirme: true }, { voie: 'assistant_claude', email: QUI, profil: 'ecriture' })).ecrit, true);
    assert.deepEqual((await appeler('temoin_lire_liste')).fiches, []);
    await refuse(appeler('temoin_lire_fiche', { fiche_id: id }), 'fiche_introuvable');
    assert.equal((await appeler('temoin_retirer', { fiche_id: id, confirme: true })).inchange, true);
    assert.equal(compter(), 1);
  });
  await verifier('les deux outils de l\'assistant, sur la vraie base : rien sans « confirme », puis écrit (voie Claude) et relu', async () => {
    const { OUTILS_TEMOIN } = await import(pathToFileURL(path.join(RACINE_DEPOT, 'functions/src/mcp/outils/temoin.js')));
    const [lister, ajouter] = OUTILS_TEMOIN;
    const contexte = (args) => ({ acteur: 'claude-ai-essai', email: QUI, profil: 'ecriture', args, moduleNeuf: () => porte });
    const avant = compter();
    assert.equal((await ajouter.executer(contexte(saisie))).previsualisation, true);
    assert.equal(compter(), avant);
    const { id } = await ajouter.executer(contexte({ ...saisie, confirme: true }));
    assert.deepEqual((await lister.executer(contexte({}))).fiches, [{ id, ...saisie, etat: 'a_faire' }]);
    assert.equal(sql(service, `select cree_par || ' ' || par_ou from public.temoin_fiches where id = '${id}'`), `${QUI} assistant:claude`);
  });
  await pool.end();

  await verifier('retour arrière puis remise : rejouables, aucune ligne perdue', () => {
    const avant = sql(service, 'select count(*) from public.temoin_fiches');
    for (const f of [REVENIR, REVENIR]) jouer(service, f, true);
    assert.equal(sql(service, "select has_table_privilege('porte', 'public.temoin_fiches', 'select')"), 'f');
    assert.equal(sql(service, 'select count(*) from public.temoin_fiches'), avant);
    jouer(service, BASE, true);
    assert.equal(sql(service, "select has_table_privilege('porte', 'public.temoin_fiches', 'select')"), 't');
    assert.equal(sql(service, 'select count(*) from public.temoin_fiches'), avant);
  });
} catch (e) {
  echecs += 1;
  console.error(e.message);
} finally {
  jetable.ranger();
}
console.log(echecs ? `\n${echecs} ÉCHEC(S)` : '\nTout est vert.');
process.exit(echecs ? 1 : 0);
