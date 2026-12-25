#!/usr/bin/env node
// Joue le VRAI pont des Achats vers la Trésorerie (functions/src/base/pont-tresorerie.js, PR 2, migration 083) devant un PostgreSQL 17 JETABLE où le plan (outils/base/migrations, 083 comprise)
// est installé. Lancé à part, comme tester-lecture.mjs :   node outils/base/tester-pont.mjs
// Ce qu'il prouve avec DEUX connexions réelles (pas des doubles) : la course de deux ajouts de la même facture (une ligne, une échéance, une ligne d'historique, aucune erreur), un passage complet
// du service, la sortie en une requête sans jour J, et le contrôle de nuit joué en lecture seule (set_config permis, lecture sous la règle restrictive, rien d'écrit).
// Données INVENTÉES. Mêmes prudences que tester-porte.mjs : refuse PGHOST / DATABASE_URL, prise locale seulement, arrêt par « pg_ctl stop -D », effacement du seul dossier temporaire créé.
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
const lancer = (n, a, entree) => spawnSync(path.join(BIN, n), a, { encoding: 'utf8', env: ENV, ...(entree ? { input: entree } : {}) });

const racine = fs.mkdtempSync(path.join(os.tmpdir(), 'pp-'));
const D = path.join(racine, 'd');
const port = 55001 + Math.floor(Math.random() * 4900);
let demarre = false;
let echecs = 0;
const verifier = async (nom, fn) => { try { await fn(); console.log(`ok   ${nom}`); } catch (e) { echecs += 1; console.log(`ÉCHEC ${nom} : ${e.message}`); } };

try {
  let r = lancer('initdb', ['-D', D, '-U', 'plan_admin', '--auth=trust', '-E', 'UTF8', '--locale=C', '--no-instructions']);
  if (r.status) throw new Error(r.stderr);
  r = lancer('pg_ctl', ['start', '-D', D, '-w', '-l', path.join(racine, 'log'), '-o', `-k "${racine}" -p ${port} -c listen_addresses='' -c fsync=off`]);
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
  r = psql('plan', ['-c', 'create role porte_fn login noinherit in role porte']);
  if (r.status) throw new Error(r.stderr);
  r = psql('plan', ['-c', "select public.preparer_espace('esp-a'); select public.preparer_espace('esp-b')"]);
  if (r.status) throw new Error(r.stderr);
  const admin = (sql) => { const x = psql('plan', ['-At'], sql); if (x.status) throw new Error(x.stderr); return x.stdout.trim().split('\n').pop(); };

  // Données inventées : alice dans la liste de l'espace a ; trois factures arrivées « maintenant » ; le jour J est posé par la fonction de l'écran (alice, voie écran).
  admin(`select set_config('app.espace_id', 'esp-a', false), set_config('app.utilisateur', 'migration', false);
    insert into public.tresorerie_acces (utilisateur) values ('alice@exemple.test');
    select set_config('app.utilisateur', 'n8n', false);
    set role robot_reflets;
    insert into public.factures (fournisseur, numero, date_facture, montant_ht, montant_tva, montant_ttc, type_document, extraction)
      select 'Fournisseur A', 'FA-' || n, date '2026-11-02', 100, 0, 100, 'facture', jsonb_build_object('numero', 'FA-' || n, 'echeance', '2027-01-15', 'fournisseur', jsonb_build_object('siren', (select v from (select '7400001' || lpad(i::text, 2, '0') as v from generate_series(0, 99) i) x where public.luhn_valide(v) limit 1))) from generate_series(1, 3) n;`);
  r = psql('plan', ['-At'], `set role porte; select set_config('app.espace_id', 'esp-a', false), set_config('app.utilisateur', 'alice@exemple.test', false), set_config('app.par_ou', 'ecran', false);
    select public.tresorerie_regler_depart((now() at time zone 'Europe/Paris')::date)`);
  if (r.status) throw new Error(r.stderr);

  const require = createRequire(path.join(RACINE_DEPOT, 'functions/package.json'));
  const pg = require('pg');
  const { creerTypes } = await import(pathToFileURL(path.join(RACINE_DEPOT, 'functions/src/pilotage/postgres.js')));
  const pb = await import(pathToFileURL(path.join(RACINE_DEPOT, 'functions/src/base/porte-base.js')));
  const pt = await import(pathToFileURL(path.join(RACINE_DEPOT, 'functions/src/base/pont-tresorerie.js')));
  const pool = new pg.Pool({ host: racine, port, user: 'porte_fn', database: 'plan', max: 6, types: creerTypes(pg.types) });
  const ouvrir = async () => { const c = await pool.connect(); return { interroger: (s, v) => (v?.length ? c.query(s, v) : c.query(s)), liberer: (x) => c.release(x ? true : undefined) }; };
  let espace = 'esp-a';
  const configuration = async () => pb.validerConfiguration(JSON.stringify({ instance: 'projet-essai:europe-west9:base', base: 'plan', utilisateur: 'porte_fn', mot_de_passe: 'x', espace, bucket: 'reserve-essai', cle_liens: 'k'.repeat(48), origines: ['https://exemple.test'] }));
  const journal = [];
  const service = () => pt.creerServicePont({ lireConfiguration: configuration, ouvrirConnexion: ouvrir, journal: (e) => journal.push(e) });
  const compter = (sql) => Number(admin(`select set_config('app.espace_id', 'esp-a', false), set_config('app.utilisateur', 'migration', false); ${sql}`));

  await verifier('course : deux connexions réelles ajoutent la MÊME facture en même temps : une ligne, une échéance, une ligne d\'historique, aucune erreur, un seul « fait »', async () => {
    const acces = pb.creerAccesBase({ ouvrirConnexion: ouvrir });
    const cfg = await configuration();
    const f = admin(`select set_config('app.espace_id', 'esp-a', false), set_config('app.utilisateur', 'migration', false); select id from public.factures_identite order by cree_le limit 1`);
    const ROBOT = { voie: 'routine', utilisateur: pb.UTILISATEUR_ROUTINE };
    const tour = () => acces.dansTransaction(cfg, ROBOT, false, async (cx) => (await cx.interroger('select public.tresorerie_pont_ajouter($1::uuid) as r', [f])).rows[0].r);
    const rendus = await Promise.all([tour(), tour(), tour()]);
    assert.equal(rendus.filter((x) => x.fait).length, 1, 'un seul ajout fait');
    assert.equal(rendus.filter((x) => x.existait).length, 2, 'les deux autres disent « existait »');
    assert.equal(compter(`select count(*) from public.tresorerie_lignes where facture_id = '${f}'`), 1);
    assert.equal(compter(`select count(*) from public.tresorerie_echeances e join public.tresorerie_lignes l on l.id = e.ligne_id where l.facture_id = '${f}'`), 1);
    assert.equal(compter(`select count(*) from public.tresorerie_historique h join public.tresorerie_lignes l on l.id = h.ligne_id where l.facture_id = '${f}' and h.action = 'creer_ligne'`), 1);
  });

  await verifier('un passage complet du service ajoute les deux autres factures et pose les dates lues ; rejoué, il ne fait rien', async () => {
    const s = service();
    const b = await s.passage();
    assert.equal(b.erreurs, 0);
    assert.equal(b.ajoutees, 2);
    assert.equal(compter('select count(*) from public.tresorerie_lignes'), 3);
    const b2 = await s.passage();
    assert.deepEqual([b2.ajoutees, b2.retirees, b2.remises, b2.datees, b2.erreurs], [0, 0, 0, 0, 0]);
    assert.equal(journal.at(-1).severity, 'INFO');
  });

  // M1 : vraies courses à deux ou trois connexions pour retirer / remettre / dater : un seul « fait », aucune erreur, un seul historique.
  const ROBOT_ROUTINE = () => ({ voie: 'routine', utilisateur: pb.UTILISATEUR_ROUTINE });
  const geste = async (nom, id) => {
    const acces = pb.creerAccesBase({ ouvrirConnexion: ouvrir });
    const cfg = await configuration();
    return acces.dansTransaction(cfg, ROBOT_ROUTINE(), false, async (cx) => (await cx.interroger(`select public.${nom}($1::uuid) as r`, [id])).rows[0].r);
  };
  await verifier('course : retirer / remettre la MÊME ligne en même temps : un seul « fait » chaque fois, un seul historique', async () => {
    const lignes = admin(`select set_config('app.espace_id', 'esp-a', false), set_config('app.utilisateur', 'migration', false); select string_agg(id::text, ',') from (select id from public.tresorerie_lignes order by cree_le limit 1) x`);
    const l = lignes.split(',')[0];
    const f = admin(`select set_config('app.espace_id', 'esp-a', false), set_config('app.utilisateur', 'migration', false); select facture_id from public.tresorerie_lignes where id = '${l}'`);
    admin(`select set_config('app.espace_id', 'esp-a', false), set_config('app.utilisateur', 'migration', false);
      update public.factures set statut = 'refusee', motif_refus = 'Doublon (essai)', decide_par = 'bob@exemple.test', decide_par_id = gen_random_uuid() where id = '${f}'`);
    const retirer = await Promise.all([geste('tresorerie_pont_retirer', l), geste('tresorerie_pont_retirer', l), geste('tresorerie_pont_retirer', l)]);
    assert.equal(retirer.filter((x) => x.fait).length, 1, 'un seul retrait');
    assert.equal(compter(`select count(*) from public.tresorerie_historique where ligne_id = '${l}' and action = 'retrait_auto'`), 1);
    admin(`select set_config('app.espace_id', 'esp-a', false), set_config('app.utilisateur', 'migration', false);
      select public.rouvrir_facture('${f}', 'Réouverture (essai)', 'bob@exemple.test')`);
    const remettre = await Promise.all([geste('tresorerie_pont_remettre', l), geste('tresorerie_pont_remettre', l), geste('tresorerie_pont_remettre', l)]);
    assert.equal(remettre.filter((x) => x.fait).length, 1, 'une seule remise');
    assert.equal(compter(`select count(*) from public.tresorerie_historique where ligne_id = '${l}' and action = 'remise_auto'`), 1);
  });
  await verifier('course : dater la MÊME ligne en même temps : une seule date lue, un seul historique « date_lue »', async () => {
    const ligne = admin(`select set_config('app.espace_id', 'esp-a', false), set_config('app.utilisateur', 'migration', false);
      select l.id from public.tresorerie_lignes l join public.tresorerie_echeances e on e.ligne_id = l.id and e.date_lue is not null
       where l.origine = 'achats' order by l.cree_le offset 1 limit 1`);
    assert.ok(ligne, 'une ligne datée sert de modèle');
    // Une ligne SANS date lue : on en fabrique une en retirant la date lue d'une ligne de test sous la règle du propriétaire (désactiver le cadenas le temps de l'essai).
    const l = ligne;
    admin(`select set_config('app.espace_id', 'esp-a', false), set_config('app.utilisateur', 'migration', false);
      alter table public.tresorerie_echeances disable trigger ab_tresorerie_garde;
      update public.tresorerie_echeances set date_lue = null where ligne_id = '${l}';
      alter table public.tresorerie_echeances enable trigger ab_tresorerie_garde`);
    const rendus = await Promise.all([geste('tresorerie_pont_dater', l), geste('tresorerie_pont_dater', l), geste('tresorerie_pont_dater', l)]);
    assert.equal(rendus.filter((x) => x.fait).length, 1, 'une seule date posée');
    assert.equal(compter(`select count(*) from public.tresorerie_historique where ligne_id = '${l}' and action = 'date_lue'`), 1);
  });

  await verifier('l\'espace b n\'a pas de jour J : une passe sort en une requête, sans erreur, sans rien écrire', async () => {
    espace = 'esp-b';
    const avant = journal.length;
    let b;
    try { b = await service().passage(); } finally { espace = 'esp-a'; }
    assert.equal(b.rien, 'jour_j_non_regle');
    assert.equal(journal.length, avant, 'C4 : la passe de 5 minutes sans jour J n\'écrit aucune ligne de journal');
    espace = 'esp-a';
  });

  await verifier('le contrôle de nuit : lecture seule réelle (set_config puis lecture sous la règle restrictive), sans écart, une ligne de journal INFO', async () => {
    const lignes = compter('select count(*) from public.tresorerie_lignes');
    const histo = compter('select count(*) from public.tresorerie_historique');
    const r2 = await service().controleDeNuit({ reparer: async () => ({}) });
    assert.equal(r2.ecart, false, JSON.stringify(r2));
    assert.equal(r2.controle.jour_j, true);
    assert.equal(journal.at(-1).severity, 'INFO');
    assert.equal(compter('select count(*) from public.tresorerie_lignes'), lignes);
    assert.equal(compter('select count(*) from public.tresorerie_historique'), histo);
  });

  await verifier('une écriture tentée en lecture seule par la routine est refusée par la base', async () => {
    const acces = pb.creerAccesBase({ ouvrirConnexion: ouvrir });
    const cfg = await configuration();
    await assert.rejects(acces.dansTransaction(cfg, { voie: 'routine', utilisateur: pb.UTILISATEUR_ROUTINE }, true, async (cx) => cx.interroger('select public.tresorerie_pont_dater(gen_random_uuid())')),
      (e) => e.code === '25006' || /read-only|lecture seule/i.test(String(e.message)));
  });

  // ———— T60 (199) : la vraie routine note le montant d'une échéance payée sans montant connu (C13), et passe sans rien faire après le retour arrière (C16).
  const porteAlice = (sql) => { const x = psql('plan', ['-At'], `set role porte; select set_config('app.espace_id', 'esp-a', false), set_config('app.utilisateur', 'alice@exemple.test', false), set_config('app.par_ou', 'ecran', false);\n${sql}`); if (x.status) throw new Error(x.stderr); return x.stdout.trim().split('\n').pop(); };
  const payerSansMontant = async (numero) => {
    admin(`select set_config('app.espace_id', 'esp-a', false), set_config('app.utilisateur', 'n8n', false);
      set role robot_reflets;
      insert into public.factures (fournisseur, numero, date_facture, type_document, extraction) values ('Fournisseur A', '${numero}', date '2026-11-02', 'facture', jsonb_build_object('numero', '${numero}'));`);
    await service().passage();
    const ou = `from public.tresorerie_echeances e join public.tresorerie_lignes l on l.id = e.ligne_id join public.factures f on f.id = l.facture_id where f.numero = '${numero}' and e.remplacee_le is null`;
    porteAlice(`select public.tresorerie_regler((select e.id ${ou}), (now() at time zone 'Europe/Paris')::date, 'virement')`);
    return ou;
  };
  const donnerMontant = (numero) => admin(`select set_config('app.espace_id', 'esp-a', false), set_config('app.utilisateur', 'migration', false); update public.factures set montant_ht = 100, montant_tva = 0, montant_ttc = 100 where numero = '${numero}'`);
  await verifier('C13 (199) payée sans montant : rien à noter ; le montant arrive : la routine le note une seule fois (`figees` puis 0)', async () => {
    const ou = await payerSansMontant('FA-199');
    assert.equal((await service().passage()).figees, 0);
    donnerMontant('FA-199');
    const b = await service().passage();
    assert.deepEqual([b.figees, b.erreurs], [1, 0]);
    assert.equal(compter(`select e.montant_regle::int ${ou}`), 100);
    const histo = compter("select count(*) from public.tresorerie_historique where action = 'figer_montant'");
    assert.equal((await service().passage()).figees, 0);
    assert.equal(compter("select count(*) from public.tresorerie_historique where action = 'figer_montant'"), histo);
  });
  await verifier('C16 (199) après 199-revenir.sql : la routine passe sans rien noter ni erreur ; 199 rejouée : le montant en attente est noté, les autres intacts', async () => {
    const ou = await payerSansMontant('FB-199');
    donnerMontant('FB-199');
    const script = path.join(RACINE_DEPOT, 'outils/base/scripts/199-revenir.sql');
    for (let n = 0; n < 2; n += 1) { const x = psql('plan', ['-1', '-f', script]); if (x.status) throw new Error(x.stderr); }
    const avant = journal.length;
    const b = await service().passage();
    assert.deepEqual([b.figees, b.erreurs], [0, 0]);
    assert.ok(journal.slice(avant).every((e) => e.severity !== 'ERROR'), JSON.stringify(journal.slice(avant)));
    const x = psql('plan', ['-f', path.join(dossier, fs.readdirSync(dossier).find((f) => f.startsWith('199_')))]);
    if (x.status) throw new Error(x.stderr);
    assert.equal((await service().passage()).figees, 1);
    assert.equal(compter(`select e.montant_regle::int ${ou}`), 100);
    assert.equal(compter('select count(*) from public.tresorerie_echeances where montant_regle = 100'), 2);
  });

  // ———— T60 lot B (200) : la même facture sur deux lignes, dont celle en trop est payée (B2, B13).
  await verifier('B2/B13 (200) la routine ne touche à rien ; contrôle de nuit : (e) 1 puis 0 après le report ; rien à remettre ni à retirer', async () => {
    const rejeu200 = psql('plan', ['-f', path.join(dossier, fs.readdirSync(dossier).find((f) => f.startsWith('200_')))]);   // C16 a rejoué 199 : 200 se rejoue après
    if (rejeu200.status) throw new Error(rejeu200.stderr);
    admin(`select set_config('app.espace_id', 'esp-a', false), set_config('app.utilisateur', 'n8n', false);
      set role robot_reflets;
      insert into public.factures (fournisseur, numero, date_facture, montant_ht, montant_tva, montant_ttc, type_document, extraction)
        select 'Fournisseur A', n, date '2026-11-02', 700, 0, 700, 'facture', jsonb_build_object('numero', n) from unnest(array['FM-200', 'FA-200']) n;`);
    await service().passage();
    const facture = (n) => admin(`select set_config('app.espace_id', 'esp-a', false), set_config('app.utilisateur', 'migration', false); select id from public.factures where numero = '${n}'`);
    const m = facture('FM-200');
    const a = facture('FA-200');
    const ligneDe = (f) => admin(`select set_config('app.espace_id', 'esp-a', false), set_config('app.utilisateur', 'migration', false); select id from public.tresorerie_lignes where facture_id = '${f}'`);
    porteAlice(`select public.tresorerie_regler((select id from public.tresorerie_echeances where ligne_id = '${ligneDe(a)}' and remplacee_le is null), (now() at time zone 'Europe/Paris')::date, 'cheque')`);
    admin(`select set_config('app.espace_id', 'esp-a', false), set_config('app.utilisateur', 'migration', false);
      update public.factures set statut = 'refusee', motif_refus = 'Doublon (essai)', decide_par = 'bob@exemple.test', decide_par_id = gen_random_uuid() where id = '${a}';
      alter table public.factures_decisions disable trigger user;
      update public.factures_decisions set motif_type = 'doublon', original_id = '${m}' where facture_id = '${a}';
      alter table public.factures_decisions enable trigger user;
      alter table public.factures_meme_confirmes disable trigger user;
      insert into public.factures_meme_confirmes (espace_id, manuelle_id, autre_id, scan_id) select 'esp-a', '${m}', '${a}', s.id from public.factures_scans s where s.facture_id = '${a}' limit 1;
      alter table public.factures_meme_confirmes enable trigger user`);
    const photo = () => admin(`select set_config('app.espace_id', 'esp-a', false), set_config('app.utilisateur', 'migration', false);
      select (select jsonb_agg(to_jsonb(l) - 'modifie_le' order by l.id)::text from public.tresorerie_lignes l where l.facture_id in ('${m}', '${a}'))
          || (select jsonb_agg(to_jsonb(e) - 'modifie_le' - 'date_lue' order by e.id)::text from public.tresorerie_echeances e where e.ligne_id in (select id from public.tresorerie_lignes where facture_id in ('${m}', '${a}')))
          || (select count(*)::text from public.tresorerie_historique)`);
    const avant = photo();
    await service().passage();
    assert.equal(photo(), avant, 'B2 : photos identiques, aucun historique neuf');
    const eAvant = (await service().controleDeNuit({ reparer: async () => ({}) })).controle.e;
    porteAlice(`select public.tresorerie_reporter_paiement('${ligneDe(m)}', '${ligneDe(a)}')`);
    await service().passage();
    const apres = await service().controleDeNuit({ reparer: async () => ({}) });
    assert.deepEqual([eAvant, apres.controle.e], [eAvant, eAvant - 1], 'B13 : (e) baisse d\'un');
    const cibles = (fn) => admin(`set role porte; select set_config('app.espace_id', 'esp-a', false), set_config('app.utilisateur', 'robot:routine', false), set_config('app.par_ou', 'robot:routine', false);
      select count(*) from public.${fn}(null, null, 500) where cible_id in ('${ligneDe(m)}', '${ligneDe(a)}')`);
    assert.deepEqual([cibles('tresorerie_pont_a_remettre'), cibles('tresorerie_pont_a_retirer')], ['0', '0']);
  });

  await pool.end();
} catch (e) {
  echecs += 1;
  console.error(e.stack || e.message);
} finally {
  if (demarre) lancer('pg_ctl', ['stop', '-D', D, '-m', 'fast', '-w']);
  fs.rmSync(racine, { recursive: true, force: true });
}
if (echecs) { console.error(`${echecs} échec(s).`); process.exit(1); }
console.log('Tout est vert.');
