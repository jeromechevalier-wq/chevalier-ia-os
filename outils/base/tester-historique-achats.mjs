#!/usr/bin/env node
// H2 (18/12/2026) : essai RÉEL de la porte `historique_achats` et la migration 124 devant un PostgreSQL 17 JETABLE (prise locale seulement, dossier temporaire, arrêté à la fin).
// Lancer : node outils/base/tester-historique-achats.mjs [racine du dépôt]. Refuse de tourner si une vraie base est configurée. Données inventées (exemple.test, « Fournisseur A-esp », « Fournisseur B-esp »).
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';
import { pathToFileURL } from 'node:url';
import baseJetable from './base-jetable.js';

if (process.env.PGHOST || process.env.PGHOSTADDR || process.env.DATABASE_URL) { console.error('Refus : une vraie base est configurée.'); process.exit(2); }
const RACINE_DEPOT = process.argv[2] ?? path.resolve(path.dirname(new URL(import.meta.url).pathname), '../..');
const BIN = process.env.PG_BIN || path.join(os.homedir(), 'Applications/Postgres.app/Contents/Versions/17/bin');
const ENV = { PATH: process.env.PATH || '/usr/bin:/bin', HOME: os.homedir(), TMPDIR: os.tmpdir(), LC_ALL: 'C' };
const lancer = (n, a) => spawnSync(path.join(BIN, n), a, { encoding: 'utf8', env: ENV, maxBuffer: 64 * 1024 * 1024 });
const jetable = baseJetable.creer('h2-', { bin: BIN });
const racine = jetable.dossier;
const D = path.join(racine, 'd');
const port = 55001 + 17 * 100 + Math.floor(Math.random() * 90);
let echecs = 0;
const verifier = (nom, fn) => Promise.resolve().then(fn).then(() => console.log(`ok   ${nom}`), (e) => { echecs += 1; console.log(`ÉCHEC ${nom} : ${String(e.message).slice(0, 900)}`); });

try {
  let r = lancer('initdb', ['-D', D, '-U', 'plan_admin', '--auth=trust', '-E', 'UTF8', '--locale=C', '--no-instructions']);
  if (r.status) throw new Error(r.stderr);
  r = lancer('pg_ctl', ['start', '-D', D, '-w', '-l', path.join(racine, 'log'), '-o', `-k "${racine}" -p ${port} -c listen_addresses='' -c fsync=off`]);
  if (r.status) throw new Error(r.stderr);
  const psql = (base, args) => lancer('psql', ['-X', '-q', '-v', 'ON_ERROR_STOP=1', '-h', racine, '-p', String(port), '-U', 'plan_admin', '-d', base, ...args]);
  const lire = (sql) => { const x = psql('plan', ['-At', '-c', sql]); if (x.status) throw new Error(x.stderr); return x.stdout.trim(); };
  r = psql('postgres', ['-c', 'create database plan']);
  if (r.status) throw new Error(r.stderr);
  const dossier = path.join(RACINE_DEPOT, 'outils/base/migrations');
  const fichiers = fs.readdirSync(dossier).filter((x) => x.endsWith('.sql')).sort();
  for (const f of fichiers.filter((x) => !x.startsWith('124_'))) {
    r = psql('plan', ['-f', path.join(dossier, f)]);
    if (r.status) throw new Error(`${f} : ${r.stderr}`);
  }
  console.log(`migrations jouées avant 124 : ${fichiers.length - 1} ; dernière : ${fichiers.filter((x) => !x.startsWith('124_')).at(-1)}`);
  // Depuis 182 une base neuve naît allumée : ce semis range des factures avant leurs contrôles, comme une base existante éteinte.
  r = psql('plan', ['-f', path.join(RACINE_DEPOT, 'outils/base/tests/interrupteur-eteint.inc')]);
  if (r.status) throw new Error(r.stderr);
  r = psql('plan', ['-c', 'create role porte_fn login noinherit in role porte, robot_reflets, robot_courrier, robot_lecture']);
  if (r.status) throw new Error(r.stderr);
  r = psql('plan', ['-c', "select public.preparer_espace('esp-a'); select public.preparer_espace('esp-b');"]);
  if (r.status) throw new Error(r.stderr);

  // Semis par les chemins normaux (mêmes aides que les tests du plan), dans les DEUX espaces.
  const semis = path.join(racine, 'semis.sql');
  fs.writeFileSync(semis, `
\\ir ${path.join(RACINE_DEPOT, 'outils/base/tests/aides.inc')}
create or replace function pg_temp.semer(p_espace text, p_lettre text, p_qui text) returns void language plpgsql as $f$
declare v_f uuid; v_g uuid; v_l uuid; v_role text := current_user;
begin
  perform pg_temp.entrer(p_espace, p_qui);
  perform set_config('app.par_ou', '', false);
  perform pg_temp.robot('n8n');
  insert into public.factures (fournisseur, numero, date_facture, montant_ht, montant_tva, montant_ttc, extraction)
    values ('Fournisseur ' || p_lettre || '-esp', 'F' || p_lettre || '-1', current_date - 3, 100, 0, 100, jsonb_build_object('numero', 'F' || p_lettre || '-1')) returning id into v_f;
  perform public.remplacer_lignes_facture(v_f, jsonb_build_array(jsonb_build_object('reference_fournisseur', 'R-1', 'designation', 'Ciment ' || p_lettre, 'quantite', 10,
    'unite', 'sac', 'prix_unitaire_ht', 10, 'montant_ht', 100, 'taux_tva', 20)), 'n8n');
  insert into public.factures (fournisseur, numero, date_facture, montant_ht, montant_tva, montant_ttc, extraction)
    values ('Fournisseur ' || p_lettre || '-esp', 'F' || p_lettre || '-2', current_date - 3, 200, 0, 200, jsonb_build_object('numero', 'F' || p_lettre || '-2')) returning id into v_g;
  perform pg_temp.redevenir(v_role, p_qui);
  perform set_config('app.par_ou', 'ecran', false);
  select l.id into v_l from public.lignes_facture_lues l where l.facture_id = v_f and l.archive_le is null limit 1;
  perform public.corriger_champ(v_f, 'montant_ttc', '250');
  perform public.corriger_champ(v_f, 'montant_ht', '99');
  perform public.corriger_champ(v_f, 'montant_ht', '98');
  perform public.affecter_facture(v_f, 'ou', 'facture', null, null, null, 'stock', null, null, null, null, (select i.chantier_id from public.factures_identite i where i.id = v_f), p_qui);
  perform public.rejeter_facture(v_g, 'erreur', 'Phrase du rejet ' || p_lettre, null, (select statut::text from public.factures where id = v_g), p_qui);
end $f$;
select pg_temp.semer('esp-a', 'A', 'alice@exemple.test');
select pg_temp.semer('esp-b', 'B', 'bob@exemple.test');
`);
  r = psql('plan', ['-f', semis]);
  if (r.status) throw new Error(`semis : ${r.stderr}`);

  // ————— Migration 124 : photo avant, jouée DEUX fois, photo après.
  const photo = () => ({
    droits: lire("select md5(coalesce(string_agg(grantee || '|' || table_schema || '.' || table_name || '|' || privilege_type, ',' order by 1), '')) || ':' || count(*) from information_schema.role_table_grants where table_schema not in ('pg_catalog', 'information_schema')"),
    regles: lire("select md5(coalesce(string_agg(schemaname || '.' || tablename || '|' || policyname || '|' || coalesce(qual, '') || '|' || coalesce(with_check, ''), ',' order by 1), '')) || ':' || count(*) from pg_policies"),
    fonctions: lire("select count(*) from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'public'"),
    tablesVues: lire("select count(*) from pg_class c join pg_namespace n on n.oid = c.relnamespace where n.nspname in ('public', 'outillage') and c.relkind in ('r', 'v', 'm')"),
    index: lire("select count(*) from pg_indexes where schemaname = 'public'"),
    lignes: lire("select (select count(*) from public.factures_decisions) || '/' || (select count(*) from public.factures_corrections) || '/' || (select count(*) from public.affectations_achats) || '/' || (select count(*) from public.tresorerie_historique)"),
    journal: lire("select count(*) from public.journal_modifications"),
  });
  const avant = photo();
  const f124 = path.join(dossier, '124_historique_index.sql');
  await verifier('M1 la migration 124 se joue, puis se REJOUE sans erreur', () => { for (let i = 0; i < 2; i += 1) { const x = psql('plan', ['-f', f124]); if (x.status) throw new Error(x.stderr); } });
  const apres = photo();
  await verifier('M2 124 : +5 index exactement ; droits, règles par ligne, fonctions, tables et vues, lignes des 4 journaux, journal des modifications : inchangés', () => {
    assert.equal(Number(apres.index) - Number(avant.index), 5);
    for (const k of ['droits', 'regles', 'fonctions', 'tablesVues', 'lignes', 'journal']) assert.equal(apres[k], avant[k], k);
  });
  await verifier('M3 les cinq index ont le nom et la définition attendus', () => {
    const defs = lire("select string_agg(indexdef, E'\\n' order by indexname) from pg_indexes where indexname in ('tresorerie_historique_espace_ordre_idx','tresorerie_historique_espace_quand_idx','factures_decisions_espace_quand_idx','factures_corrections_espace_quand_idx','affectations_achats_espace_quand_idx')");
    console.log(defs.split('\n').map((l) => `       ${l}`).join('\n'));
    assert.equal(defs.split('\n').length, 5);
    assert.match(defs, /factures_corrections USING btree \(espace_id, COALESCE\(corrige_le, cree_le\) DESC\)/);
  });
  console.log(`     photo avant 124 : ${JSON.stringify(avant)}`);

  const require = createRequire(path.join(RACINE_DEPOT, 'functions/package.json'));
  const pg = require('pg');
  const { creerTypes } = await import(pathToFileURL(path.join(RACINE_DEPOT, 'functions/src/pilotage/postgres.js')));
  const pb = await import(pathToFileURL(path.join(RACINE_DEPOT, 'functions/src/base/porte-base.js')));
  const ha = await import(pathToFileURL(path.join(RACINE_DEPOT, 'functions/src/base/historique-achats.js')));
  const tb = await import(pathToFileURL(path.join(RACINE_DEPOT, 'functions/src/base/tresorerie-base.js')));
  const admin = new pg.Pool({ host: racine, port, user: 'plan_admin', database: 'plan', max: 1 });
  const pool = new pg.Pool({ host: racine, port, user: 'porte_fn', database: 'plan', max: 1, types: creerTypes(pg.types) });
  const ouvrir = async () => { const c = await pool.connect(); return { interroger: (s, v) => (v?.length ? c.query(s, v) : c.query(s)), liberer: (x) => c.release(x ? true : undefined) }; };
  let espace = 'esp-a';
  const configuration = async () => pb.validerConfiguration(JSON.stringify({ instance: 'projet-essai:europe-west9:base', base: 'plan', utilisateur: 'porte_fn', mot_de_passe: 'x', espace, bucket: 'reserve-essai', cle_liens: 'k'.repeat(48), origines: [] }));
  const service = ha.creerServiceHistoriqueAchats({ lireConfiguration: configuration, ouvrirConnexion: ouvrir });
  const NAV = (email) => ({ voie: 'navigateur', email });
  const jour = lire("select (now() at time zone 'Europe/Paris')::date::text");
  const DEMANDE = { action: 'historique_achats', du: jour, au: jour };
  const lireTout = async (limite) => { const tout = []; let avantC; for (let i = 0; i < 50; i += 1) { const p = await service.executer(NAV('alice@exemple.test'), { ...DEMANDE, limite, ...(avantC ? { avant: avantC } : {}) }); tout.push(...p.entrees); if (p.fini) { assert.equal(p.curseur, null); return tout; } avantC = p.curseur; } throw new Error('pagination sans fin'); };

  let pageA;
  await verifier('C1 la VRAIE requête passe sur la vraie base (rôle porte) : espace A, toutes les colonnes lues', async () => {
    pageA = await service.executer(NAV('alice@exemple.test'), DEMANDE);
    console.log(`     espace A : ${pageA.entrees.length} entrées : ${pageA.entrees.map((e) => `${e.source}/${e.action}/${e.defaisable ? 'defaisable' : e.defait ? 'defait' : e.raison}`).join(', ')}`);
    assert.equal(pageA.ok, true); assert.equal(pageA.aujourdhui, jour); assert.equal(pageA.fini, true);
    assert.ok(pageA.entrees.length >= 5);
    for (const s of ['decision', 'correction', 'affectation']) assert.ok(pageA.entrees.some((e) => e.source === s), s);
  });
  await verifier('C2 CLOISONNEMENT Achats : l\'espace A ne rend rien de B, B ne rend rien de A (mêmes comptes de lignes, noms disjoints)', async () => {
    const a = JSON.stringify(pageA);
    assert.ok(!a.includes('B-esp') && !a.includes('FB-') && !a.includes('bob@') && !a.includes('Phrase du rejet B'));
    assert.ok(pageA.entrees.every((e) => e.fournisseur === 'Fournisseur A-esp' && e.qui === 'alice@exemple.test' && e.facture_trouvee === true));
    espace = 'esp-b';
    const b = await service.executer(NAV('alice@exemple.test'), DEMANDE);
    espace = 'esp-a';
    const tb2 = JSON.stringify(b);
    assert.equal(b.entrees.length, pageA.entrees.length);
    assert.ok(!tb2.includes('A-esp') && !tb2.includes('FA-') && !tb2.includes('alice@') && !tb2.includes('Phrase du rejet A'));
    assert.ok(b.entrees.every((e) => e.fournisseur === 'Fournisseur B-esp'));
  });
  await verifier('C3 CLOISONNEMENT de la lecture 2 : demander, dans l\'espace A, les factures de B ne rend aucune ligne (décisions, corrections)', async () => {
    const idsB = (await admin.query("select id::text from public.factures_identite where espace_id = 'esp-b'")).rows.map((x) => x.id);
    assert.ok(idsB.length >= 2);
    const acces = pb.creerAccesBase({ ouvrirConnexion: ouvrir });
    const n = await acces.dansTransaction(await configuration(), { voie: 'navigateur', utilisateur: 'alice@exemple.test' }, true, async (cx) => {
      const d = (await cx.interroger(ha.SQL_DECISIONS_DES_FACTURES, [idsB])).rows.length;
      const c = (await cx.interroger(ha.SQL_CORRECTIONS_DES_FACTURES, [idsB])).rows.length;
      const t = (await cx.interroger('select (select count(*) from public.factures_decisions)::int as d, (select count(*) from public.factures_corrections)::int as c, (select count(*) from public.affectations_achats)::int as a')).rows[0];
      return { d, c, t };
    }, null, { repeatableRead: true });
    const totalAdmin = (await admin.query('select (select count(*) from public.factures_decisions)::int as d, (select count(*) from public.factures_corrections)::int as c, (select count(*) from public.affectations_achats)::int as a')).rows[0];
    console.log(`     vu par la porte dans A : ${JSON.stringify(n.t)} ; total des deux espaces : ${JSON.stringify(totalAdmin)}`);
    assert.equal(n.d, 0); assert.equal(n.c, 0);
    assert.ok(n.t.d * 2 === totalAdmin.d && n.t.c * 2 === totalAdmin.c && n.t.a * 2 === totalAdmin.a);
  });
  await verifier('C4 sans espace posé (ou espace inconnu) la porte ne lit RIEN', async () => {
    const c = await pool.connect();
    try {
      await c.query('begin read only'); await c.query('set local role porte');
      const sans = (await c.query('select (select count(*) from public.factures_decisions)::int + (select count(*) from public.factures_corrections)::int + (select count(*) from public.affectations_achats)::int as n').catch((e) => ({ rows: [{ n: `refus ${e.code}` }] }))).rows[0].n;
      await c.query('rollback');
      await c.query('begin read only'); await c.query('set local role porte'); await c.query("select set_config('app.espace_id', 'esp-inconnu', true)");
      const inconnu = (await c.query('select (select count(*) from public.factures_decisions)::int + (select count(*) from public.factures_corrections)::int + (select count(*) from public.affectations_achats)::int as n').catch((e) => ({ rows: [{ n: `refus ${e.code}` }] }))).rows[0].n;
      await c.query('rollback');
      console.log(`     sans espace : ${sans} ; espace inconnu : ${inconnu}`);
      assert.ok(sans === 0 || String(sans).startsWith('refus'));
      assert.ok(inconnu === 0 || String(inconnu).startsWith('refus'));
    } finally { c.release(); }
  });
  await verifier('C5 « défaisable » sur la vraie base : rejet = défaisable (annuler_rejet) ; correction en vigueur = défaisable ; correction recorrigée = remplacee ; affectation = pas_ici', async () => {
    const e = pageA.entrees;
    const rejet = e.find((x) => x.action === 'refuser');
    assert.deepEqual([rejet.defaisable, rejet.geste, rejet.motif_type], [true, 'annuler_rejet', 'erreur']);
    assert.match(rejet.motif, /Phrase du rejet A/);
    const ttc = e.find((x) => x.action === 'correction' && x.champ === 'montant_ttc');
    assert.deepEqual([ttc.defaisable, ttc.geste, ttc.valeur], [true, 'revenir_valeur_lue', '250']);
    const numeros = e.filter((x) => x.action === 'correction' && x.champ === 'montant_ht');
    assert.equal(numeros.length, 2);
    assert.deepEqual(numeros.map((x) => x.raison ?? 'defaisable'), ['defaisable', 'remplacee']);   // la plus récente d'abord
    assert.equal(e.find((x) => x.source === 'affectation').raison, 'pas_ici');
    console.log(`     rejet : motif « ${rejet.motif} » ; correction TTC : lue « ${ttc.valeur_lue} » → « ${ttc.valeur} » ; montant ${ttc.montant} ; numéro affiché ${ttc.numero}`);
  });
  await verifier('C6 curseur réel : limite 1, 2 et 3 rendent EXACTEMENT les mêmes entrées, dans le même ordre, sans doublon ni trou', async () => {
    const reference = pageA.entrees.map((x) => x.id);
    for (const limite of [1, 2, 3]) {
      const ids = (await lireTout(limite)).map((x) => x.id);
      assert.deepEqual(ids, reference, `limite ${limite}`);
    }
  });
  await verifier('C7 gestes du MÊME instant (une transaction : même cree_le) : les pages de 1 ne perdent ni ne doublent rien', async () => {
    const f = (await admin.query("select id from public.factures_identite where espace_id = 'esp-a' order by cree_le limit 1")).rows[0].id;
    await admin.query('begin');
    await admin.query("select set_config('app.espace_id', 'esp-a', true), set_config('app.utilisateur', 'alice@exemple.test', true), set_config('app.par_ou', 'ecran', true), set_config('app.m16_porte', '1', true)");
    for (const rep of ['aucun', 'stock', 'aucun']) await admin.query("select public.affecter_facture($1, 'ou', 'facture', null, null, null, $2, null, null, null, (select e.ordre from public.v_affectation_endroits e where e.facture_id = $1 and e.question = 'ou' and e.niveau = 'facture'), (select i.chantier_id from public.factures_identite i where i.id = $1), 'alice@exemple.test')", [f, rep]);
    await admin.query('commit');
    const memes = (await admin.query("select count(*)::int as n, count(distinct cree_le)::int as d from public.affectations_achats where espace_id = 'esp-a' and cree_le = (select max(cree_le) from public.affectations_achats where espace_id = 'esp-a')")).rows[0];
    console.log(`     affectations au même instant : ${memes.n} (instants distincts : ${memes.d})`);
    assert.ok(memes.n >= 3 && memes.d === 1);
    const tout = (await service.executer(NAV('alice@exemple.test'), DEMANDE)).entrees.map((x) => x.id);
    const parUn = (await lireTout(1)).map((x) => x.id);
    assert.deepEqual(parUn, tout);
    assert.equal(new Set(parUn).size, parUn.length);
  });
  await verifier('C8 après « annuler le rejet » et « remettre la valeur lue » par les VRAIES fonctions : le rejet et la correction sortent defait, la suite s\'affiche', async () => {
    const g = (await admin.query("select d.facture_id from public.factures_decisions d where d.espace_id = 'esp-a' and d.decision = 'refuser' limit 1")).rows[0].facture_id;
    const f = (await admin.query("select facture_id from public.factures_corrections where espace_id = 'esp-a' and champ = 'montant_ttc' limit 1")).rows[0].facture_id;
    for (const [sql, v] of [["select public.annuler_rejet_facture($1, 'Rejet fait par erreur', 'alice@exemple.test')", [g]], ["select public.revenir_valeur_lue($1, null, 'montant_ttc', null, 'alice@exemple.test')", [f]]]) {
      await admin.query('begin'); await admin.query('set local role porte');
      await admin.query("select set_config('app.espace_id', 'esp-a', true), set_config('app.utilisateur', 'alice@exemple.test', true), set_config('app.par_ou', 'ecran', true), set_config('app.m16_porte', '1', true)");
      try { await admin.query(sql, v); await admin.query('commit'); } catch (err) { await admin.query('rollback'); throw err; }
    }
    const e = (await service.executer(NAV('alice@exemple.test'), DEMANDE)).entrees;
    const rejet = e.find((x) => x.action === 'refuser');
    assert.deepEqual([rejet.defait, rejet.defaisable, rejet.raison], [true, false, 'deja_defait']);
    assert.ok(e.some((x) => x.action === 'rejet_annule' && x.raison === 'pas_ici'));
    const ttc = e.find((x) => x.action === 'correction' && x.champ === 'montant_ttc');
    assert.deepEqual([ttc.defait, ttc.defaisable, ttc.raison], [true, false, 'deja_defait']);
    assert.ok(e.some((x) => x.action === 'retour_lue' && x.champ === 'montant_ttc'));
    console.log(`     après les deux « Défaire » : ${e.map((x) => `${x.action}/${x.defaisable ? 'defaisable' : x.defait ? 'defait' : x.raison}`).join(', ')}`);
  });
  await verifier('C8 bis (Acquitter 2, 142) acquitter, donner une raison puis annuler par les VRAIES fonctions : trois lignes de plus, sans bouton, lues par la porte ; pages de 1 et cloisonnement', async () => {
    const f = (await admin.query("select id from public.factures_identite where espace_id = 'esp-a' order by cree_le limit 1")).rows[0].id;
    for (const [sql, v] of [["select public.factures_acquitter_point($1, 'lignes', 'alerte', 'Constat A-esp : 2,00')", [f]], ["select public.factures_acquitter_point($1, 'lignes', 'alerte', 'Constat A-esp : 2,00', null, 'Raison A-esp')", [f]], ["select public.factures_annuler_acquittement($1, 'lignes')", [f]]]) {
      await admin.query('begin'); await admin.query('set local role porte');
      await admin.query("select set_config('app.espace_id', 'esp-a', true), set_config('app.utilisateur', 'alice@exemple.test', true), set_config('app.par_ou', 'ecran', true)");
      try { await admin.query(sql, v); await admin.query('commit'); } catch (err) { await admin.query('rollback'); throw err; }
    }
    const tout = (await service.executer(NAV('alice@exemple.test'), DEMANDE)).entrees;
    const a = tout.filter((x) => x.source === 'acquittement');
    assert.deepEqual(a.map((x) => [x.action, x.controle, x.etat_constate, x.constat, x.raison_acquittement, x.qui, x.par_ou, x.defaisable, x.geste]), [
      ['annuler_acquittement', 'lignes', 'alerte', 'Constat A-esp : 2,00', null, 'alice@exemple.test', 'ecran', false, null],
      ['acquitter_point', 'lignes', 'alerte', 'Constat A-esp : 2,00', 'Raison A-esp', 'alice@exemple.test', 'ecran', false, null],
      ['acquitter_point', 'lignes', 'alerte', 'Constat A-esp : 2,00', null, 'alice@exemple.test', 'ecran', false, null]]);
    assert.deepEqual((await lireTout(1)).map((x) => x.id), tout.map((x) => x.id));
    espace = 'esp-b';
    const b = await service.executer(NAV('alice@exemple.test'), DEMANDE);
    espace = 'esp-a';
    assert.ok(!b.entrees.some((x) => x.source === 'acquittement'));
  });
  await verifier('C8 ter (206) supprimer puis remettre une facture par les VRAIES fonctions : la porte rend « supprimer » (avec « remettre ») puis « defait » ; rien chez B', async () => {
    const f = (await admin.query("select id from public.factures_identite where espace_id = 'esp-a' order by cree_le limit 1")).rows[0].id;
    const geste = async (sql, v) => {
      await admin.query('begin'); await admin.query('set local role porte');
      await admin.query("select set_config('app.espace_id', 'esp-a', true), set_config('app.utilisateur', 'alice@exemple.test', true), set_config('app.par_ou', 'ecran', true), set_config('app.m16_porte', '1', true)");
      try { await admin.query(sql, v); await admin.query('commit'); } catch (err) { await admin.query('rollback'); throw err; }
    };
    const lireSupprimees = async () => (await service.executer(NAV('alice@exemple.test'), DEMANDE)).entrees.filter((x) => x.source === 'suppression');
    await geste("select public.rejeter_facture($1, 'erreur', 'Une phrase', null, public.statut_de_facture($1)::text, 'alice@exemple.test')", [f]); // 251 : on rejette, puis on supprime
    await geste("select public.supprimer_facture($1, 'Raison A-esp', 'alice@exemple.test')", [f]);
    const [s] = await lireSupprimees();
    assert.deepEqual([s.action, s.piece, s.facture_id, s.fournisseur, s.motif, s.qui, s.geste, s.defaisable, s.facture_trouvee], ['supprimer', 'facture', f, 'Fournisseur A-esp', 'Raison A-esp', 'alice@exemple.test', 'remettre', true, false]);
    espace = 'esp-b';
    const b = await service.executer(NAV('alice@exemple.test'), DEMANDE);
    espace = 'esp-a';
    assert.ok(!b.entrees.some((x) => x.source === 'suppression'));
    await geste("select public.remettre_facture($1, 'alice@exemple.test')", [f]);
    const apres = await lireSupprimees();
    assert.deepEqual(apres.map((x) => [x.action, x.defait, x.geste]), [['remettre', false, null], ['supprimer', true, null]]);
    assert.equal((await lireTout(1)).filter((x) => x.source === 'suppression').length, 2, 'le curseur passe sur une suppression');
  });
  await verifier('C9 la connexion revient propre ; une écriture dans la transaction de lecture est refusée (25006)', async () => {
    const c = await pool.connect();
    try { assert.deepEqual((await c.query("select current_user as u, coalesce(current_setting('app.espace_id', true), '') as e")).rows[0], { u: 'porte_fn', e: '' }); } finally { c.release(); }
    const acces = pb.creerAccesBase({ ouvrirConnexion: ouvrir });
    await assert.rejects(acces.dansTransaction(await configuration(), { voie: 'navigateur', utilisateur: 'alice@exemple.test' }, true, async (cx) => { await cx.interroger("delete from public.affectations_achats where espace_id = 'esp-a'"); }, null, { repeatableRead: true }), (e) => e.code === '25006' || e.code === '42501');
  });
  await verifier('C10 les index de 124 sont UTILISABLES par la vraie requête (plan sans parcours complet quand on l\'interdit) ; volume réel non mesuré', async () => {
    const c = await pool.connect();
    try {
      await c.query('begin read only'); await c.query('set local role porte'); await c.query("select set_config('app.espace_id', 'esp-a', true)"); await c.query('set local enable_seqscan = off'); await c.query('set local enable_bitmapscan = off');
      const plan = (await c.query(`explain ${ha.SQL_HISTORIQUE_ACHATS_142}`, [jour, jour, null, null, null, 101])).rows.map((x) => x['QUERY PLAN']).join('\n');
      await c.query('rollback');
      const vus = ['factures_decisions_espace_quand_idx', 'factures_corrections_espace_quand_idx', 'affectations_achats_espace_quand_idx'].filter((n) => plan.includes(n));
      console.log(`     index de 124 vus dans le plan (parcours complet interdit) : ${vus.join(', ') || 'AUCUN'}`);
      if (vus.length < 3) console.log(plan.split('\n').filter((l) => /Scan/.test(l)).map((l) => `       ${l.trim()}`).join('\n'));
      assert.equal(vus.length, 3);
    } finally { c.release(); }
  });

  await verifier('V1 volume : 20 000 lignes de plus par journal et par espace (copies, déclencheurs coupés, base jetable) : plan RÉEL de la vraie requête sous le rôle porte', async () => {
    const colonnes = async (t, sauf) => (await admin.query("select string_agg(quote_ident(column_name), ', ' order by ordinal_position) as c from information_schema.columns where table_schema = 'public' and table_name = $1 and is_generated = 'NEVER' and identity_generation is null and column_name <> all($2::text[])", [t, sauf])).rows[0].c;
    await admin.query("set session_replication_role = replica");
    for (const [t, date, autres] of [['factures_decisions', 'decide_le', []], ['factures_corrections', 'cree_le', ['corrige_le']], ['affectations_achats', 'cree_le', []]]) {
      const c = await colonnes(t, ['id', date, ...autres]);
      const src = c.split(', ').map((x) => (x === 'facture_id' ? "md5(m.espace_id || (g / 10)::text)::uuid" : `m.${x}`)).join(', ');   // 10 lignes par fausse facture (2 000 factures par espace)
      await admin.query(`insert into public.${t} (${c}, ${date}${autres.length ? ', ' + autres.join(', ') : ''}) select ${src}, now() - ((g % 120) || ' days')::interval - (g || ' seconds')::interval${autres.map(() => ', null').join('')} from (select distinct on (espace_id) * from public.${t} order by espace_id, ${date}) m cross join generate_series(1, 20000) g`);
    }
    await admin.query("set session_replication_role = origin");
    await admin.query('analyze public.factures_decisions; analyze public.factures_corrections; analyze public.affectations_achats');
    const n = (await admin.query('select (select count(*) from public.factures_decisions)::int as d, (select count(*) from public.factures_corrections)::int as c, (select count(*) from public.affectations_achats)::int as a')).rows[0];
    console.log(`     lignes (deux espaces) : ${JSON.stringify(n)}`);
    const du92 = lire("select ((now() at time zone 'Europe/Paris')::date - 92)::text");
    const c = await pool.connect();
    try {
      for (const [nom, du] of [['aujourd\'hui', jour], ['92 jours', du92]]) {
        await c.query('begin read only'); await c.query('set local role porte'); await c.query("select set_config('app.espace_id', 'esp-a', true)");
        const plan = (await c.query(`explain (analyze, timing off) ${ha.SQL_HISTORIQUE_ACHATS_142}`, [du, jour, null, null, null, 101])).rows.map((x) => x['QUERY PLAN']);
        await c.query('rollback');
        const texte = plan.join('\n');
        const vus = ['factures_decisions_espace_quand_idx', 'factures_corrections_espace_quand_idx', 'affectations_achats_espace_quand_idx'].filter((x) => texte.includes(x));
        const seq = plan.filter((l) => /Seq Scan on (factures_decisions|factures_corrections|affectations_achats)/.test(l)).map((l) => l.trim().split('  ')[0]);
        console.log(`     ${nom} : index de 124 utilisés : ${vus.join(', ') || 'AUCUN'} ; parcours complets des journaux : ${seq.length ? seq.join(' | ') : 'aucun'} ; ${plan.at(-1)}`);
        if (vus.length < 3) console.log(plan.filter((l) => /Scan|Sort|Limit/.test(l)).slice(0, 30).map((l) => `       ${l}`).join('\n'));
      }
    } finally { c.release(); }
    {
      const t0 = Date.now();
      const p = await service.executer(NAV('alice@exemple.test'), { ...DEMANDE, du: du92 });
      console.log(`     la porte entière, 92 jours, page de 100 : ${p.entrees.length} entrées, fini=${p.fini}, ${Date.now() - t0} ms`);
      assert.equal(p.entrees.length, 100); assert.equal(p.fini, false);
      const p2 = await service.executer(NAV('alice@exemple.test'), { ...DEMANDE, du: du92, avant: p.curseur });
      const ids = new Set(p.entrees.map((x) => x.id));
      assert.ok(p2.entrees.length === 100 && p2.entrees.every((x) => !ids.has(x.id)), 'page 2 sans doublon');
      assert.ok([...p.entrees, ...p2.entrees].every((x) => x.fournisseur === null || x.fournisseur === 'Fournisseur A-esp'));
      assert.ok([...p.entrees, ...p2.entrees].every((x) => x.qui === 'alice@exemple.test'), 'rien de l\'espace B dans les pages de volume');
    }
  });

  // ————— Trésorerie (H2-21 : les DEUX portes) : la lecture globale de H1, bornes de Paris neuves, deux espaces.
  await verifier('T1 CLOISONNEMENT Trésorerie (porte tresorerie_lire_historique_global, bornes de Paris neuves) : A ne rend rien de B', async () => {
    await admin.query("select set_config('app.utilisateur', 'semeur@exemple.test', false), set_config('app.par_ou', 'ecran', false), set_config('app.tresorerie_porte', '1', false)");
    for (const [esp, soc] of [['esp-a', 'Société A'], ['esp-b', 'Société B']]) {
      await admin.query("select set_config('app.espace_id', $1, false)", [esp]);
      const s = (await admin.query("insert into public.tresorerie_societes (espace_id, nom, sens) values ($1, $2, 'fournisseur') returning id", [esp, soc])).rows[0].id;
      await admin.query("insert into public.tresorerie_acces (espace_id, utilisateur) values ($1, 'alice@exemple.test') on conflict do nothing", [esp]);
      const l = (await admin.query("insert into public.tresorerie_lignes (espace_id, societe_id, numero, date_piece, montant_ttc) values ($1, $2, $3, '2026-11-20', 100) returning id", [esp, s, `T-${esp}`])).rows[0].id;
      await admin.query("insert into public.tresorerie_historique (espace_id, ligne_id, action, qui, quand, avant, apres) values ($1, $2, 'retirer', 'alice@exemple.test', now(), '{\"archive\": false}', '{\"archive\": true}')", [esp, l]);
    }
    const st = tb.creerServiceTresorerie({ lireConfiguration: configuration, ouvrirConnexion: ouvrir, comptesTresorerie: ['alice@exemple.test'], comptesTitulaires: [], journal: () => {} });
    const a = await st.executer(NAV('alice@exemple.test'), { action: 'tresorerie_lire_historique_global', du: jour, au: jour });
    espace = 'esp-b';
    const b = await st.executer(NAV('alice@exemple.test'), { action: 'tresorerie_lire_historique_global', du: jour, au: jour });
    espace = 'esp-a';
    console.log(`     Trésorerie A : ${a.entrees.length} entrée(s) ; B : ${b.entrees.length} entrée(s)`);
    assert.ok(a.entrees.length >= 1 && b.entrees.length >= 1);
    assert.ok(!JSON.stringify(a).includes('Société B') && !JSON.stringify(a).includes('T-esp-b'));
    assert.ok(!JSON.stringify(b).includes('Société A') && !JSON.stringify(b).includes('T-esp-a'));
  });
  await verifier('T2 bornes de Paris sur la vraie base : aux deux changements d\'heure de 2026, mêmes lignes que l\'ancienne écriture `(quand at time zone …)::date between`', async () => {
    const sql = `with t(q) as (select generate_series('2026-03-27 00:00+00'::timestamptz, '2026-03-31 00:00+00', interval '30 minutes') union all select generate_series('2026-10-23 00:00+00'::timestamptz, '2026-10-27 00:00+00', interval '30 minutes'))
      select count(*)::int as total, count(*) filter (where ((q at time zone 'Europe/Paris')::date between $1::date and $2::date) is distinct from (${(await import(pathToFileURL(path.join(RACINE_DEPOT, 'functions/src/base/historique-commun.js')))).bornesParis('q')}))::int as ecarts from t`;
    for (const [du, au] of [['2026-03-29', '2026-03-29'], ['2026-03-28', '2026-03-30'], ['2026-10-25', '2026-10-25'], ['2026-10-24', '2026-10-26']]) {
      const x = (await admin.query(sql, [du, au])).rows[0];
      assert.ok(x.total > 300 && x.ecarts === 0, `${du}..${au} : ${JSON.stringify(x)}`);
    }
  });
  await pool.end(); await admin.end();
} catch (e) {
  echecs += 1;
  console.log(`ARRÊT : ${String(e.message).slice(0, 1500)}`);
} finally {
  jetable.ranger();
  console.log(echecs ? `${echecs} ÉCHEC(S)` : 'TOUT EST BON');
  process.exit(echecs ? 1 : 0);
}
