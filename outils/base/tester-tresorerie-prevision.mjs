#!/usr/bin/env node
// PR 6 : joue la VRAIE prévision (vues tresorerie_v_prevision, tresorerie_v_semaines et tresorerie_v_echeances de la migration 082, puis functions/src/base/tresorerie-prevision.js) sur une base jetable :
// sommes des lignes, cumul par semaine, cohérence avec le tableau du mois, saisie du solde en ajout seul, cloisonnement par espace, refus. Aucune migration nouvelle : tout existe depuis la 082.
// Lancé à part, comme tester-porte.mjs (pas dans la suite de tests) :   node outils/base/tester-tresorerie-prevision.mjs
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

  const N = (v) => Number(v);
  const aujourdhui = (await admin.query('select public.tresorerie_aujourdhui()::text as d')).rows[0].d;
  const jourPlus = (n) => { const d = new Date(`${aujourdhui}T00:00:00Z`); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };
  // Données inventées : un fournisseur et un client, des lignes à payer et à recevoir de dates variées, une sans date, un retard.
  await admin.query("select set_config('app.espace_id', 'esp-a', false)");
  const fou = (await admin.query("insert into public.tresorerie_societes (espace_id, nom, sens) values ('esp-a', 'Société A', 'fournisseur') returning id")).rows[0].id;
  const cli = (await admin.query("insert into public.tresorerie_societes (espace_id, nom, sens) values ('esp-a', 'Société E', 'client') returning id")).rows[0].id;
  const ligne = async (societe, numero, montant, date) => {
    const l = (await admin.query("insert into public.tresorerie_lignes (espace_id, societe_id, numero, date_piece, montant_ttc) values ('esp-a', $1, $2, '2026-11-20', $3) returning id", [societe, numero, montant])).rows[0].id;
    const e = (await admin.query('insert into public.tresorerie_echeances (espace_id, ligne_id, date_saisie) values (\'esp-a\', $1, $2) returning id', [l, date])).rows[0].id;
    return { l, e };
  };
  const aPayerRetard = await ligne(fou, 'F-1', '200.00', jourPlus(-3));
  const aPayerProche = await ligne(fou, 'F-2', '300.00', jourPlus(2));
  const aPayerSansDate = await ligne(fou, 'F-3', '50.00', null);
  const aRecevoirRetard = await ligne(cli, 'FC-1', '70.00', jourPlus(-2));
  const aRecevoirSansDate = await ligne(cli, 'FC-2', '90.00', null);
  const aRecevoirLoin = await ligne(cli, 'FC-3', '400.00', jourPlus(20));
  const aPayerLoin = await ligne(fou, 'F-4', '120.00', jourPlus(40));
  const sans = (rep) => rep.semaines.length;

  await verifier('B1 aucun solde saisi : les cases qui en dépendent sont vides, pas de semaines, mais « à payer » et « à recevoir » restent calculés', async () => {
    const p = await A('tresorerie_lire_prevision', {});
    assert.equal(p.saisie, null);
    assert.equal(p.solde_calcule, null);
    assert.equal(p.paye_depuis, null);
    assert.equal(p.recu_depuis, null);
    assert.equal(p.va_rester, null);
    assert.equal(sans(p), 0);
    assert.equal(p.nb_sans_date, 1);
    assert.ok(p.a_payer_fin_mois >= 5000, 'la ligne sans date est comptée à payer');
  });
  await verifier('B2 saisir un solde : ajout seul avec historique, plusieurs saisies gardées, négatif accepté', async () => {
    await A('tresorerie_saisir_solde', { montant: 1000000, date: aujourdhui });
    await A('tresorerie_saisir_solde', { montant: -12345, date: aujourdhui });
    const l = await lire('select montant::text, date_solde::text from public.tresorerie_soldes order by ordre');
    assert.deepEqual(l.map((x) => x.montant), ['10000.00', '-123.45']);
    assert.deepEqual((await lire("select action from public.tresorerie_historique where solde_id is not null order by ordre")).map((x) => x.action), ['solde', 'solde']);
    await assert.rejects(admin.query("select set_config('app.espace_id','esp-a',false)").then(() => admin.query("update public.tresorerie_soldes set montant = 1")), (e) => /ajout|modif|interdit|autoris/i.test(e.message));
    await A('tresorerie_saisir_solde', { montant: 1000000, date: aujourdhui });   // le solde de référence : 10 000 €
  });
  await verifier('B3 la prévision : les montants de la saisie, du calculé et des semaines sont cohérents avec les lignes', async () => {
    const p = await A('tresorerie_lire_prevision', {});
    assert.equal(p.saisie.montant, 1000000);
    assert.equal(p.saisie.date, aujourdhui);
    assert.equal(p.solde_calcule, 1000000, 'rien n\'a été réglé depuis la saisie : le solde calculé est la saisie');
    assert.equal(p.semaines.length, 5);
    assert.deepEqual(p.semaines.map((w) => w.rang), [0, 1, 2, 3, 4]);
    assert.equal(p.nb_a_recevoir_sans_date, 1, 'la ligne à recevoir sans date est comptée pour être DITE (non comptée dans les chiffres)');
    assert.equal(p.dont_en_retard, 7000, 'seul le retard à recevoir est compté en retard');
    const somme = (ids) => ids.reduce((t, id) => t + Math.abs(p.lignes[id].montant), 0);
    assert.equal(somme(p.rubriques.a_payer), p.a_payer_fin_mois, 'les lignes « à payer » s\'additionnent au chiffre');
    assert.equal(somme(p.rubriques.a_recevoir), p.a_recevoir_fin_mois, 'les lignes « à recevoir » s\'additionnent au chiffre');
    const w0 = p.semaines[0];
    assert.ok(w0.a_payer_ids.includes(aPayerRetard.e) && w0.a_payer_ids.includes(aPayerSansDate.e), 'la semaine en cours reçoit les retards et les lignes sans date');
    assert.ok(w0.a_recevoir_ids.includes(aRecevoirRetard.e));
    assert.ok(!p.semaines.some((w) => w.a_recevoir_ids.includes(aRecevoirSansDate.e)), 'un « à recevoir » sans date n\'est compté nulle part');
    let cumul = p.solde_calcule;
    for (const w of p.semaines) { cumul += w.a_recevoir - w.a_payer; assert.equal(w.solde_fin, cumul, `cumul de la semaine ${w.rang}`); }
    assert.equal(p.va_rester, p.solde_calcule - p.a_payer_fin_mois + p.a_recevoir_fin_mois);
  });
  await verifier('B4 cohérence avec le tableau du mois : « à payer d\'ici la fin du mois » = total « à payer » du mois courant (retards et sans date compris) ; « à recevoir » égal aux lignes à recevoir sans date près (écart voulu)', async () => {
    const p = await A('tresorerie_lire_prevision', {});
    const t = await A('tresorerie_lire_tableau', { mois: aujourdhui.slice(0, 7) });
    assert.equal(p.a_payer_fin_mois, N(t.totaux.a_payer), 'prévision et tableau doivent annoncer le même « à payer »');
    // Écart voulu et documenté (spec : « un à recevoir sans date n'est compté nulle part » dans la prévision) : le tableau, lui, range les lignes sans date dans le mois courant. Ici : 90 € sans date.
    const sansDateRecevoir = 9000;
    assert.equal(p.a_recevoir_fin_mois + sansDateRecevoir, N(t.totaux.a_recevoir), '« à recevoir » : même chiffre, aux lignes à recevoir sans date près (écart documenté)');
  });
  await verifier('B5 régler une ligne après la saisie : « payé depuis cette saisie » et le solde calculé bougent, la ligne reste listée', async () => {
    await admin.query("select pg_sleep(0.01)");
    await A('tresorerie_saisir_solde', { montant: 1000000, date: aujourdhui });
    const avant = await A('tresorerie_lire_prevision', {});
    await A('tresorerie_regler', { echeance_id: aPayerProche.e, date: aujourdhui });
    const apres = await A('tresorerie_lire_prevision', {});
    assert.equal(apres.paye_depuis, 30000);
    assert.equal(apres.solde_calcule, avant.solde_calcule - 30000);
    assert.ok(apres.rubriques.paye.includes(aPayerProche.e));
    assert.ok(!apres.rubriques.a_payer.includes(aPayerProche.e), 'une ligne réglée n\'est plus « à payer »');
  });
  await verifier('B6 cloisonnement : l\'espace b ne voit ni la saisie ni les lignes de l\'espace a', async () => {
    espace = 'esp-b';
    const p = await A('tresorerie_lire_prevision', {});
    assert.equal(p.saisie, null);
    assert.equal(Object.keys(p.lignes).length, 0);
    await A('tresorerie_saisir_solde', { montant: 500, date: aujourdhui });
    espace = 'esp-a';
    assert.equal((await A('tresorerie_lire_prevision', {})).saisie.montant, 1000000);
  });
  await verifier('B7 une personne hors de la liste : 403 en lecture comme en saisie ; des données invalides : refus propres', async () => {
    await assert.rejects(service.executer(NAV('bob@exemple.test'), { action: 'tresorerie_lire_prevision' }), (e) => e.statut === 403 && e.code === 'tresorerie_droit_refuse');
    await assert.rejects(service.executer(NAV('bob@exemple.test'), { action: 'tresorerie_saisir_solde', montant: 100, date: aujourdhui }), (e) => e.statut === 403);
    await assert.rejects(A('tresorerie_saisir_solde', { montant: 1.5, date: aujourdhui }), (e) => e.statut === 400);
    await assert.rejects(A('tresorerie_saisir_solde', { montant: 100, date: '31/12/2026' }), (e) => e.statut === 400);
  });
  // D2a (TM.14d) : les mouvements du NOUVEAU modèle (migration 122) dans la Prévision : les chiffres d'AVANT ne bougent pas d'un centime ; un décaissement de 100 € et un encaissement de 1 000 € du nouveau
  // modèle déplacent le solde de EXACTEMENT −100 € et +1 000 €, à la bonne semaine. Aucun fichier de la Prévision n'est touché : les vues de T1 font tout.
  await verifier('TM.14d Prévision : un décaissement de 100 € et un encaissement de 1 000 € du nouveau modèle déplacent le solde d\'exactement −100 € et +1 000 €, à la bonne semaine ; les lignes d\'avant restent identiques au centime', async () => {
    const adminFiche = async (sql, valeurs = []) => {
      const c = await admin.connect();
      try {
        await c.query('begin');
        await c.query("select set_config('app.espace_id', 'esp-a', true), set_config('app.utilisateur', 'semeur@exemple.test', true), set_config('app.par_ou', 'ecran', true)");
        const r = await c.query(sql, valeurs);
        await c.query('commit');
        return r;
      } catch (e) { await c.query('rollback').catch(() => {}); throw e; } finally { c.release(); }
    };
    await adminFiche('select public.crmsql_poser_etiquettes_protegees()');
    const etiq = async (code) => (await adminFiche("select id from public.crmsql_etiquettes where code = $1 and espace_id = 'esp-a'", [code])).rows[0].id;
    const avant = await A('tresorerie_lire_prevision', {});
    const semaineDe = (p, e, cle) => p.semaines.find((w) => w[cle].includes(e));
    const quand = jourPlus(14);
    const dec = await A('tresorerie_ajouter_mouvement', { sens: 'sortie', nouvelle_fiche: { genre: 'organisation', nom: 'Fiche A', etiquette_id: await etiq('tiers') }, montant: 10000, echeance: quand });
    const apresDec = await A('tresorerie_lire_prevision', {});
    const wDec = semaineDe(apresDec, dec.echeance_id, 'a_payer_ids');
    assert.ok(wDec, 'le décaissement est dans une semaine « à payer »');
    for (const w of apresDec.semaines) {
      const a = avant.semaines.find((x) => x.rang === w.rang);
      assert.equal(w.a_recevoir, a.a_recevoir, `semaine ${w.rang} : rien à recevoir de plus`);
      assert.equal(w.a_payer, a.a_payer + (w.rang === wDec.rang ? 10000 : 0), `semaine ${w.rang} : à payer`);
      assert.equal(w.solde_fin, a.solde_fin - (w.rang >= wDec.rang ? 10000 : 0), `semaine ${w.rang} : solde de fin (−100 € à partir de la semaine du décaissement)`);
    }
    assert.equal(apresDec.solde_calcule, avant.solde_calcule, 'le solde d\'aujourd\'hui ne bouge pas : le mouvement est à venir');
    const enc = await A('tresorerie_ajouter_mouvement', { sens: 'entree', nouvelle_fiche: { genre: 'personne', nom: 'Fiche B', etiquette_id: await etiq('client') }, montant: 100000, echeance: quand });
    const apresEnc = await A('tresorerie_lire_prevision', {});
    const wEnc = semaineDe(apresEnc, enc.echeance_id, 'a_recevoir_ids');
    assert.ok(wEnc, 'l\'encaissement est dans une semaine « à recevoir »');
    for (const w of apresEnc.semaines) {
      const a = apresDec.semaines.find((x) => x.rang === w.rang);
      assert.equal(w.a_payer, a.a_payer);
      assert.equal(w.a_recevoir, a.a_recevoir + (w.rang === wEnc.rang ? 100000 : 0), `semaine ${w.rang} : à recevoir`);
      assert.equal(w.solde_fin, a.solde_fin + (w.rang >= wEnc.rang ? 100000 : 0), `semaine ${w.rang} : solde de fin (+1 000 €)`);
    }
    assert.equal(wDec.rang, wEnc.rang, 'même date : même semaine');
    // les lignes d'AVANT : identiques au centime (même forme, mêmes montants, mêmes semaines)
    for (const [id, l] of Object.entries(avant.lignes)) assert.deepEqual(apresEnc.lignes[id], l, `ligne d'avant ${id}`);
    // les deux lignes neuves : nom, sens, signe justes dans la prévision
    assert.deepEqual([apresEnc.lignes[dec.echeance_id].montant, apresEnc.lignes[enc.echeance_id].montant], [-10000, 100000]);
    assert.deepEqual([apresEnc.lignes[dec.echeance_id].nom, apresEnc.lignes[enc.echeance_id].nom], ['Fiche A', 'Fiche B']);
    // « à payer / à recevoir d'ici la fin du mois » : les deux nouveaux mouvements y entrent seulement si leur date est dans le mois
    const dansLeMois = quand.slice(0, 7) === aujourdhui.slice(0, 7);
    assert.equal(apresEnc.a_payer_fin_mois, avant.a_payer_fin_mois + (dansLeMois ? 10000 : 0));
    assert.equal(apresEnc.a_recevoir_fin_mois, avant.a_recevoir_fin_mois + (dansLeMois ? 100000 : 0));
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
