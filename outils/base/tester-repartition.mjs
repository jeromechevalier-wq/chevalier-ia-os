#!/usr/bin/env node
// AF3a.16 : la répartition rangée (migration 108) avec DEUX connexions réelles à une base PostgreSQL 17 JETABLE où le plan (outils/base/migrations, 108 comprise) est installé.
// Lancé à part, comme tester-lecture.mjs :   node outils/base/tester-repartition.mjs
// (a) deux transactions qui insèrent en même temps un scan et des lignes sur la MÊME facture neuve se terminent toutes les deux, sans interblocage ;
// (b) une correction de ligne et le PREMIER affecter_facture de la même facture, lancés en même temps dans les deux ordres : écarts vides à la fin.
// Données INVENTÉES seulement. Mêmes prudences que tester-lecture.mjs : refuse PGHOST / DATABASE_URL, prise locale seulement, arrêt par « pg_ctl stop -D », effacement du
// seul dossier temporaire créé.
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
const lancer = (n, a, entree) => spawnSync(path.join(BIN, n), a, { encoding: 'utf8', env: ENV, ...(entree ? { input: entree } : {}) });

const jetable = baseJetable.creer('pr-', { bin: BIN });
const racine = jetable.dossier;
const D = path.join(racine, 'd');
const port = 55001 + Math.floor(Math.random() * 4900);
let echecs = 0;
const verifier = (nom, fn) => Promise.resolve().then(fn).then(() => console.log(`ok   ${nom}`), (e) => { echecs += 1; console.log(`ÉCHEC ${nom} : ${e.message}`); });
const attendre = (ms) => new Promise((r) => { setTimeout(r, ms); });

try {
  let r = lancer('initdb', ['-D', D, '-U', 'plan_admin', '--auth=trust', '-E', 'UTF8', '--locale=C', '--no-instructions']);
  if (r.status) throw new Error(r.stderr);
  r = lancer('pg_ctl', ['start', '-D', D, '-w', '-l', path.join(racine, 'log'), '-o', `-k "${racine}" -p ${port} -c listen_addresses='' -c fsync=off -c deadlock_timeout=200ms`]);
  if (r.status) throw new Error(r.stderr);
  const psql = (base, args, entree) => lancer('psql', ['-X', '-q', '-v', 'ON_ERROR_STOP=1', '-h', racine, '-p', String(port), '-U', 'plan_admin', '-d', base, ...args], entree);
  r = psql('postgres', ['-c', 'create database plan']);
  if (r.status) throw new Error(r.stderr);
  const dossier = path.join(RACINE_DEPOT, 'outils/base/migrations');
  for (const f of fs.readdirSync(dossier).filter((x) => x.endsWith('.sql')).sort()) {
    r = psql('plan', ['-f', path.join(dossier, f)]);
    if (r.status) throw new Error(`${f} : ${r.stderr}`);
  }
  // Depuis 182 une base neuve naît allumée ; ces essais prouvent le comportement d'une base existante éteinte (ranger avant les contrôles).
  r = psql('plan', ['-f', path.join(RACINE_DEPOT, 'outils/base/tests/interrupteur-eteint.inc')]);
  if (r.status) throw new Error(r.stderr);
  r = psql('plan', ['-c', "create role porte_fn login noinherit in role porte, robot_reflets, robot_lecture; select public.preparer_espace('esp-a');"]);
  if (r.status) throw new Error(r.stderr);
  const admin = (sql) => { const x = psql('plan', ['-At'], sql); if (x.status) throw new Error(x.stderr); return x.stdout.trim().split('\n').pop(); };

  // Le jeu : une agence, deux chantiers (rôle porte, une personne inventée).
  const PERSONNE = `select set_config('app.espace_id', 'esp-a', false), set_config('app.utilisateur', 'personne-a@exemple.test', false), set_config('app.par_ou', 'ecran', false); set role porte;`;
  const N8N = "select set_config('app.espace_id', 'esp-a', false), set_config('app.utilisateur', 'n8n', false), set_config('app.par_ou', '', false); set role robot_reflets;";
  const ch = {};
  for (const c of ['A', 'B']) ch[c] = admin(`${PERSONNE} select public.creer_chantier('Chantier ${c}', null, 'Client ${c}', 'Adresse', 1000, 'en_cours', null, null, 'personne-a@exemple.test');`);
  let numero = 0;
  // Une facture NEUVE, pas encore décidée (fiche seule, sans scan de lignes) ; avec lignes si demandé.
  const facture = (lignes) => {
    numero += 1;
    const f = admin(`${N8N} insert into public.factures (fournisseur, numero, date_facture, montant_ht, montant_tva, montant_ttc, extraction)
      values ('Fournisseur A', 'R-${numero}', current_date - 3, 100, 20, 120, '{}') returning id;`);
    if (lignes) admin(`${N8N} select public.remplacer_lignes_facture('${f}', '${JSON.stringify(lignes)}'::jsonb, 'n8n');`);
    return f;
  };
  const LIGNES = [{ designation: 'Ciment', quantite: 1, unite: 'sac', prix_unitaire_ht: 60, montant_ht: 60 }, { designation: 'Sable', quantite: 1, unite: 'sac', prix_unitaire_ht: 40, montant_ht: 40 }];
  const ecarts = () => Number(admin(`${PERSONNE} select count(*) from public.v_affectations_reparties_ecarts;`));
  const rangees = (f) => Number(admin(`${PERSONNE} select count(*) from public.affectations_reparties where facture_id = '${f}' and archive_le is null;`));

  const require = createRequire(path.join(RACINE_DEPOT, 'functions/package.json'));
  const pg = require('pg');
  const pool = new pg.Pool({ host: racine, port, user: 'porte_fn', database: 'plan', max: 4 });
  // Une connexion dans une transaction ouverte, sous un rôle, dans l'espace esp-a.
  const ouvrir = async (role, qui) => {
    const c = await pool.connect();
    await c.query('begin');
    await c.query(`set local role ${role}`);
    await c.query("select set_config('app.espace_id', 'esp-a', true), set_config('app.utilisateur', $1, true), set_config('app.par_ou', $2, true)", [qui, role === 'porte' ? 'ecran' : '']);
    await c.query("set local lock_timeout = '15s'");
    return c;
  };
  const fermer = async (c, commit = true) => { try { await c.query(commit ? 'commit' : 'rollback'); } finally { c.release(); } };
  // Attend que la connexion pid soit bloquée sur un verrou (preuve que les deux transactions se croisent vraiment).
  const bloquee = async (pid) => {
    for (let i = 0; i < 100; i += 1) {
      if (admin(`select coalesce((select wait_event_type from pg_stat_activity where pid = ${pid}), '-')`) === 'Lock') return true;
      await attendre(50);
    }
    return false;
  };
  const scan = (c, f, ht) => c.query(`insert into public.factures_scans (facture_id, fournisseur, numero, date_facture, montant_ht, montant_tva, montant_ttc, fichier_path, extraction)
    values ($1, 'Fournisseur A', 'R-scan', current_date - 3, $2, 0, $2, 'f/' || gen_random_uuid() || '.pdf', '{}')`, [f, ht]);
  const lignes = (c, f) => c.query("select public.remplacer_lignes_facture($1, $2::jsonb, 'n8n')", [f, JSON.stringify(LIGNES)]);

  await verifier('AF3a.16 (a) deux transactions qui écrivent un scan puis des lignes sur la MÊME facture neuve se terminent toutes les deux (aucun interblocage)', async () => {
    const f = facture(null);
    const c1 = await ouvrir('robot_reflets', 'n8n');
    const c2 = await ouvrir('robot_reflets', 'n8n');
    try {
      const pid2 = (await c2.query('select pg_backend_pid() as p')).rows[0].p;
      await scan(c1, f, 100);
      const second = (async () => { await scan(c2, f, 100); await lignes(c2, f); })();
      assert.equal(await bloquee(pid2), true, 'la seconde transaction attend la première (elles se croisent vraiment)');
      await lignes(c1, f);
      await fermer(c1);
      await second;
      await fermer(c2);
    } catch (e) { await fermer(c1, false).catch(() => {}); await fermer(c2, false).catch(() => {}); throw e; }
    assert.equal(admin(`${N8N} select count(*) from public.factures_scans where facture_id = '${f}';`), '3', 'les deux scans sont écrits (plus celui de l\'arrivée)');
    assert.equal(rangees(f), 0, 'facture neuve : rien de rangé');
    // L'autre ordre : les lignes d'abord.
    const g = facture(null);
    const d1 = await ouvrir('robot_reflets', 'n8n');
    const d2 = await ouvrir('robot_reflets', 'n8n');
    try {
      const pid2 = (await d2.query('select pg_backend_pid() as p')).rows[0].p;
      await lignes(d1, g);
      const second = (async () => { await scan(d2, g, 100); await lignes(d2, g); })();
      assert.equal(await bloquee(pid2), true, 'la seconde transaction attend la première');
      await scan(d1, g, 100);
      await fermer(d1);
      await second;
      await fermer(d2);
    } catch (e) { await fermer(d1, false).catch(() => {}); await fermer(d2, false).catch(() => {}); throw e; }
    assert.equal(ecarts(), 0);
  });

  // (b) la correction d'une ligne (porte) et le PREMIER geste d'affectation de la même facture (porte), en même temps.
  const corriger = (c, ligne) => c.query("select public.corriger_ligne($1, 'ligne_montant_ht', '50')", [ligne]);
  const affecter = (c, f) => c.query(`select public.affecter_facture($1, 'ou', 'facture', null, null, null, 'chantier', $2, null, null,
      (select e.ordre from public.v_affectation_endroits e where e.facture_id = $1 and e.question = 'ou' and e.niveau = 'facture'),
      (select i.chantier_id from public.factures_identite i where i.id = $1), 'personne-a@exemple.test')`, [f, ch.B]);
  for (const ordre of ['la correction d\'abord', 'l\'affectation d\'abord']) {
    await verifier(`AF3a.16 (b) une correction de ligne et le premier geste d'affectation en même temps (${ordre}) : écarts vides`, async () => {
      const f = facture(LIGNES);
      const ligne = admin(`${N8N} select id from public.lignes_facture_lues where facture_id = '${f}' and position = 1 and archive_le is null;`);
      const c1 = await ouvrir('porte', 'personne-a@exemple.test');
      const c2 = await ouvrir('porte', 'personne-a@exemple.test');
      try {
        const pid2 = (await c2.query('select pg_backend_pid() as p')).rows[0].p;
        const [premier, second] = ordre.startsWith('la correction') ? [() => corriger(c1, ligne), () => affecter(c2, f)] : [() => affecter(c1, f), () => corriger(c2, ligne)];
        await premier();
        const attente = second();
        assert.equal(await bloquee(pid2), true, 'le second geste attend le premier');
        await fermer(c1);
        await attente;
        await fermer(c2);
      } catch (e) { await fermer(c1, false).catch(() => {}); await fermer(c2, false).catch(() => {}); throw e; }
      assert.equal(ecarts(), 0, 'rangé = calculé');
      assert.equal(rangees(f), 3, 'les deux lignes de la facture affectée sont rangées, et le reste (en-tête 100, lignes 50 + 40)');
      assert.equal(admin(`${PERSONNE} select part_montant_ht::text from public.affectations_reparties where facture_id = '${f}' and ligne_id = '${ligne}' and archive_le is null;`), '50.00',
        'la correction faite pendant le premier geste est rangée');
    });
  }

  // (c) le contrôle de nuit (functions/src/base/repartition-controle.js) sur la vraie base, rôle porte, voie robot:routine.
  await verifier('CR-1 contrôle de nuit : juste → ok ; une part rangée en moins → écart, rien de corrigé ; mêmes nombres que la vue', async () => {
    const cr = await import(pathToFileURL(path.join(RACINE_DEPOT, 'functions/src/base/repartition-controle.js')));
    const journal = [];
    const service = cr.creerServiceControleRepartition({
      lireConfiguration: async () => ({ espace: 'esp-a' }),
      ouvrirConnexion: async () => { const c = await pool.connect(); return { interroger: (s, v) => c.query(s, v), liberer: () => c.release() }; },
      journal: (e) => journal.push(JSON.parse(cr.ligneDeJournalRepartition(e))),
    });
    const juste = await service.controle();
    assert.deepEqual([juste.motif, juste.manque, juste.en_trop], ['ok', 0, 0], JSON.stringify(juste));
    admin(`select set_config('app.espace_id', 'esp-a', false), set_config('app.utilisateur', 'personne-a@exemple.test', false), set_config('app.par_ou', 'ecran', false), set_config('app.affectation_rangement', '1', false);
      update public.affectations_reparties set archive_le = now() where ctid = (select ctid from public.affectations_reparties where archive_le is null order by facture_id, part_montant_ht limit 1);`);
    const faux = await service.controle();
    assert.deepEqual([faux.motif, faux.manque, faux.en_trop], ['ecart', 1, 0], JSON.stringify(faux));
    assert.equal(ecarts(), 1, 'le contrôle ne corrige rien, et compte comme la vue entière');
    assert.deepEqual(journal.map((l) => l.severity), ['INFO', 'ERROR']);
  });

  await pool.end();
} catch (e) {
  echecs += 1;
  console.error(`ÉCHEC de préparation : ${e.stack ?? e.message}`);
} finally {
  jetable.ranger();
}
console.log(echecs ? `\n${echecs} échec(s).` : '\nTout est vert.');
process.exit(echecs ? 1 : 0);
