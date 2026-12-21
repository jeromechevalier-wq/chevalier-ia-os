#!/usr/bin/env node
// CH-50 : les carnets du coût des hausses (migration 137) avec DEUX connexions réelles à une base PostgreSQL 17 JETABLE où le plan (outils/base/migrations, 137 comprise) est installé.
// Lancé à part, comme tester-repartition.mjs :   node outils/base/tester-carnets.mjs
// Deux personnes acceptent EN MÊME TEMPS deux factures qui partagent deux articles (X et Y ; la première facture les porte dans l'ordre X, Y, la seconde dans l'ordre Y, X) :
// (a) la première transaction reste ouverte, la seconde attend le verrou des carnets, puis lit les achats de la première : carnets complets, vue de contrôle vide (deux ordres) ;
// (b) dix paires lancées sans aucune coordination : à la fin la vue de contrôle est vide ; une acceptation qui échoue par interblocage est PERMISE (elle est comptée et écrite).
// Données INVENTÉES seulement. Mêmes prudences que tester-lecture.mjs : refuse PGHOST / DATABASE_URL, prise locale seulement, arrêt par « pg_ctl stop -D », effacement du
// seul dossier temporaire créé.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

if (process.env.PGHOST || process.env.PGHOSTADDR || process.env.DATABASE_URL) {
  console.error('Refus : PGHOST, PGHOSTADDR ou DATABASE_URL est défini. Ce script ne joue que sur une base jetable : retire ces variables.');
  process.exit(2);
}
const RACINE_DEPOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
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
const attendre = (ms) => new Promise((r) => { setTimeout(r, ms); });

try {
  let r = lancer('initdb', ['-D', D, '-U', 'plan_admin', '--auth=trust', '-E', 'UTF8', '--locale=C', '--no-instructions']);
  if (r.status) throw new Error(r.stderr);
  r = lancer('pg_ctl', ['start', '-D', D, '-w', '-l', path.join(racine, 'log'), '-o', `-k "${racine}" -p ${port} -c listen_addresses='' -c fsync=off -c deadlock_timeout=200ms`]);
  if (r.status) throw new Error(r.stderr);
  demarre = true;
  const psql = (base, args, entree) => lancer('psql', ['-X', '-q', '-v', 'ON_ERROR_STOP=1', '-h', racine, '-p', String(port), '-U', 'plan_admin', '-d', base, ...args], entree);
  r = psql('postgres', ['-c', 'create database plan']);
  if (r.status) throw new Error(r.stderr);
  const dossier = path.join(RACINE_DEPOT, 'outils/base/migrations');
  for (const f of fs.readdirSync(dossier).filter((x) => x.endsWith('.sql')).sort()) {
    r = psql('plan', ['-f', path.join(dossier, f)]);
    if (r.status) throw new Error(`${f} : ${r.stderr}`);
  }
  r = psql('plan', ['-c', "create role porte_fn login noinherit in role porte, robot_reflets, robot_lecture; select public.preparer_espace('esp-a');"]);
  if (r.status) throw new Error(r.stderr);
  const admin = (sql) => { const x = psql('plan', ['-At'], sql); if (x.status) throw new Error(x.stderr); return x.stdout.trim().split('\n').pop(); };

  // Le jeu : un fournisseur et son agence, un chantier (rôle porte, une personne inventée).
  const QUI = 'personne-a@exemple.test';
  const PERSONNE = `select set_config('app.espace_id', 'esp-a', false), set_config('app.utilisateur', '${QUI}', false), set_config('app.par_ou', 'ecran', false); set role porte;`;
  const N8N = "select set_config('app.espace_id', 'esp-a', false), set_config('app.utilisateur', 'n8n', false), set_config('app.par_ou', '', false); set role robot_reflets;";
  const luhn = (s) => { let t = 0; [...s].reverse().forEach((c, k) => { let n = Number(c); if (k % 2 === 1) { n *= 2; if (n > 9) n -= 9; } t += n; }); return t % 10 === 0; };
  const completer = (debut) => { for (let k = 0; k < 100; k += 1) { const v = debut + String(k).padStart(2, '0'); if (luhn(v)) return v; } throw new Error('pas de numéro'); };
  const SIREN = completer('7137050');
  const NOM = 'Fournisseur banc';
  const chantier = admin(`${PERSONNE} select public.creer_chantier('Chantier banc', null, 'Client', 'Adresse', 1000, 'en_cours', null, null, '${QUI}');`);
  const agence = admin(`${PERSONNE} select x.agence_id from public.creer_agence_et_fournisseur('${completer(`${SIREN}000`)}', null, '${NOM}', 'Agence banc', 'Ville', '${QUI}') x;`);
  let numero = 0;
  const ligne = (ref, q, m) => ({ reference_fournisseur: ref, designation: `Article ${ref}`, quantite: q, unite: 'palette', prix_unitaire_ht: m / q, montant_ht: m, taux_tva: 20 });
  // Une facture « à valider », écrite par n8n, avec ses lignes.
  const facture = (lignes, jours) => {
    numero += 1;
    const total = lignes.reduce((s, l) => s + l.montant_ht, 0);
    const f = admin(`${N8N} insert into public.factures (fournisseur, numero, date_facture, montant_ht, montant_tva, montant_ttc, type_document, extraction)
      values ('${NOM}', 'BC-${numero}', current_date - ${jours}, ${total}, 0, ${total}, 'facture', '${JSON.stringify({ numero: `BC-${numero}`, fournisseur: { siren: SIREN } })}'::jsonb) returning id;`);
    admin(`${N8N} select public.remplacer_lignes_facture('${f}', '${JSON.stringify(lignes)}'::jsonb, 'n8n');`);
    return f;
  };
  const SQL_ACCEPTER = "update public.factures set statut = 'acceptee', etablissement_id = $2, chantier_id = $3, decide_par = $4, decide_par_id = gen_random_uuid() where id = $1";
  const ecarts = () => Number(admin(`${PERSONNE} select count(*) from public.v_carnets_hausses_ecarts;`));
  const lignesRangees = (factures) => Number(admin(`${PERSONNE} select count(distinct ligne_id) from public.carnets_hausses_lignes
    where archive_le is null and facture_id in (${factures.map((f) => `'${f}'`).join(', ')});`));
  const acceptees = (factures) => Number(admin(`${PERSONNE} select count(*) from public.factures_identite where statut = 'acceptee' and id in (${factures.map((f) => `'${f}'`).join(', ')});`));

  const require = createRequire(path.join(RACINE_DEPOT, 'functions/package.json'));
  const pg = require('pg');
  const pool = new pg.Pool({ host: racine, port, user: 'porte_fn', database: 'plan', max: 4 });
  const ouvrir = async () => {
    const c = await pool.connect();
    await c.query('begin');
    await c.query('set local role porte');
    await c.query("select set_config('app.espace_id', 'esp-a', true), set_config('app.utilisateur', $1, true), set_config('app.par_ou', 'ecran', true)", [QUI]);
    await c.query("set local lock_timeout = '15s'");
    return c;
  };
  const fermer = async (c, commit = true) => { try { await c.query(commit ? 'commit' : 'rollback'); } finally { c.release(); } };
  const accepter = (c, f) => c.query(SQL_ACCEPTER, [f, agence, chantier, QUI]);
  const bloquee = async (pid) => {
    for (let i = 0; i < 100; i += 1) {
      if (admin(`select coalesce((select wait_event_type from pg_stat_activity where pid = ${pid}), '-')`) === 'Lock') return true;
      await attendre(50);
    }
    return false;
  };

  // L'historique : X et Y déjà achetés 100 € l'an dernier (une facture acceptée), pour que les nouvelles factures (110 €) portent un coût de hausse.
  {
    const f0 = facture([ligne('X', 1, 100), ligne('Y', 1, 100)], 400);
    const c = await ouvrir();
    await accepter(c, f0);
    await fermer(c);
    assert.equal(ecarts(), 0, 'historique : vue de contrôle vide');
  }

  for (const ordre of ['la facture X, Y d\'abord', 'la facture Y, X d\'abord']) {
    await verifier(`CH-50 (a) deux acceptations qui partagent deux articles, la première encore ouverte (${ordre}) : la seconde attend, puis carnets complets et vue de contrôle vide`, async () => {
      const f1 = facture([ligne('X', 1, 110), ligne('Y', 1, 110)], 3);
      const f2 = facture([ligne('Y', 2, 220), ligne('X', 2, 220)], 2);
      const [premiere, seconde] = ordre.startsWith('la facture X') ? [f1, f2] : [f2, f1];
      const c1 = await ouvrir();
      const c2 = await ouvrir();
      try {
        const pid2 = (await c2.query('select pg_backend_pid() as p')).rows[0].p;
        await accepter(c1, premiere);
        const attente = accepter(c2, seconde);
        assert.equal(await bloquee(pid2), true, 'la seconde acceptation attend le verrou des carnets (elles se croisent vraiment)');
        await fermer(c1);
        await attente;
        await fermer(c2);
      } catch (e) { await fermer(c1, false).catch(() => {}); await fermer(c2, false).catch(() => {}); throw e; }
      assert.equal(acceptees([f1, f2]), 2, 'les deux factures sont acceptées');
      assert.equal(lignesRangees([f1, f2]), 4, 'les quatre achats sont dans les carnets (la seconde a relu les achats de la première après le verrou)');
      assert.equal(ecarts(), 0, 'rangé = calculé');
    });
  }

  await verifier('CH-50 (b) dix paires d\'acceptations lancées sans coordination : vue de contrôle vide ; un échec par interblocage est permis et compté', async () => {
    let interblocages = 0;
    const toutes = [];
    for (let k = 0; k < 10; k += 1) {
      const f1 = facture([ligne('X', 1, 110 + k), ligne('Y', 1, 110 + k)], 3);
      const f2 = facture([ligne('Y', 2, 220 + k), ligne('X', 2, 220 + k)], 2);
      toutes.push(f1, f2);
      const une = async (f) => {
        const c = await ouvrir();
        try { await accepter(c, f); await fermer(c); return 'ok'; } catch (e) {
          await fermer(c, false).catch(() => {});
          if (e.code === '40P01') { interblocages += 1; return 'interblocage'; }
          throw e;
        }
      };
      await Promise.all([une(f1), une(f2)]);
    }
    const n = acceptees(toutes);
    console.log(`     (b) ${n} acceptations réussies sur 20, ${interblocages} échec(s) par interblocage (permis : l'appelant recommence)`);
    assert.equal(n + interblocages, 20, 'chaque acceptation a réussi ou a échoué par interblocage, rien d\'autre');
    assert.equal(lignesRangees(toutes), 2 * n, 'chaque facture acceptée a ses deux achats dans les carnets');
    assert.equal(ecarts(), 0, 'rangé = calculé');
  });

  await pool.end();
} catch (e) {
  echecs += 1;
  console.error(`ÉCHEC de préparation : ${e.stack ?? e.message}`);
} finally {
  if (demarre) lancer('pg_ctl', ['stop', '-D', D, '-m', 'fast', '-w']);
  fs.rmSync(racine, { recursive: true, force: true }); // seulement le dossier temporaire créé ci-dessus
}
console.log(echecs ? `\n${echecs} échec(s).` : '\nTout est vert.');
process.exit(echecs ? 1 : 0);
