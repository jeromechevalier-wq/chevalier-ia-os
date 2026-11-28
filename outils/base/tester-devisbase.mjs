#!/usr/bin/env node
// Joue le VRAI service du catalogue de vente du Devis 0.2.0 (functions/src/base/devis-base.js) devant un PostgreSQL 17 JETABLE où le plan (outils/base/migrations,
// 001 à 014 comprise) est installé. Les tests de tests/devisbase-service.test.js simulent `pg` ; ici, le catalogue réel, la sécurité par espace, les unités,
// l'unicité du code, les familles de départ (S17.11, S17.12 : vraie concurrence sur un pool de 2), la garde « modifié entre-temps » sur modifie_le (microseconde en base, milliseconde dans `pg`), le « par où », le journal et les NOMS
// des contraintes que le service traduit sont vérifiés contre la vraie base. PR 4 (M13) : recherche approchée pg_trgm (fautes, code exact, filtres), phrase → article, voies d'assistant (par_ou, compte autorisé), puis la même recherche sans pg_trgm (drop extension, en DERNIER). Lancé à part, comme tester-porte.mjs (pas dans la coche des tests) :
//   node outils/base/tester-devisbase.mjs
// Prérequis : Postgres.app (PostgreSQL 17) ou PG_BIN ; `npm ci` dans functions/ (paquet `pg`). Même prudence que tester-porte.mjs : refuse PGHOST / DATABASE_URL,
// prise locale seulement (listen_addresses vide), arrêt par « pg_ctl stop -D » et effacement du seul dossier temporaire créé. Pool d'UNE connexion.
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

const racine = fs.mkdtempSync(path.join(os.tmpdir(), 'pdb-'));
const D = path.join(racine, 'd');
const port = 55001 + Math.floor(Math.random() * 4900);
let demarre = false;
let echecs = 0;

function verifier(nom, fn) {
  return Promise.resolve().then(fn).then(() => console.log(`ok   ${nom}`), (e) => { echecs += 1; console.log(`ÉCHEC ${nom} : ${e.message}`); });
}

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
  // Comme le plan C de Cloud SQL : un compte de connexion sans droit propre, membre des rôles porte et robot_reflets.
  r = psql('plan', ['-c', 'create role porte_fn login noinherit in role porte, robot_reflets']);
  if (r.status) throw new Error(r.stderr);

  const require = createRequire(path.join(RACINE_DEPOT, 'functions/package.json'));
  const pg = require('pg');
  const { creerTypes } = await import(pathToFileURL(path.join(RACINE_DEPOT, 'functions/src/pilotage/postgres.js')));
  const pb = await import(pathToFileURL(path.join(RACINE_DEPOT, 'functions/src/base/porte-base.js')));
  const db = await import(pathToFileURL(path.join(RACINE_DEPOT, 'functions/src/base/devis-base.js')));
  const pool = new pg.Pool({ host: racine, port, user: 'porte_fn', database: 'plan', max: 1, types: creerTypes(pg.types) });
  let connexions = 0; // connexions prises au pool (M13.7)
  const ouvrir = async () => { connexions += 1; const c = await pool.connect(); return { interroger: (s, v) => (v?.length ? c.query(s, v) : c.query(s)), liberer: (x) => c.release(x ? true : undefined) }; };
  let espace = 'espace-a';
  const EMAIL = 'lea@exemple.fr';
  const COMPTES = ['lea@exemple.fr', 'marc@exemple.fr']; // comptes autorisés d'essai (voies d'assistant, PR 4)
  const signaux = [];
  const service = db.creerDevisBase({
    lireConfiguration: async () => pb.validerConfiguration(JSON.stringify({ instance: 'projet-essai:europe-west9:base', base: 'plan', utilisateur: 'porte_fn', mot_de_passe: 'x', espace, bucket: 'reserve-essai', cle_liens: 'k'.repeat(48), origines: [] })),
    ouvrirConnexion: ouvrir,
    signaler: async (e, objet) => { signaux.push({ espace: e, objet }); },
    estCompteAutorise: async (e) => COMPTES.includes(e),
  });
  const ex = (demande) => service.executer({ voie: 'navigateur', email: 'Lea@Exemple.fr', mentions: { role: 'authenticated', espace_base: espace } }, demande);
  const admin = (sql) => { const x = psql('plan', ['-At', '-c', sql]); if (x.status) throw new Error(x.stderr); return x.stdout.trim(); };
  const ok = (r) => { assert.equal(r.ok, true, JSON.stringify(r)); return r; };

  let famA = null;
  let sousA = null;
  let art = null;
  await verifier('S17.1 créer une famille, une sous-famille et un article ; le lire ; le lister', async () => {
    famA = ok(await ex({ action: 'creer_famille', nom: 'Fournitures', type: 'fourniture' })).famille;
    sousA = ok(await ex({ action: 'creer_famille', nom: 'Carrelage', parentId: famA.id })).famille;
    art = ok(await ex({ action: 'creer_article', article: { libelle: 'Carrelage 60 x 60', unite: 'm²', prixAchat: '12,50', familleId: sousA.id, code: 'CAR60', tauxTva: 20 } })).article;
    assert.equal(art.type, 'fourniture');
    assert.equal(art.prixAchat, 12.5);
    assert.match(art.modifieLe, /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/);
    const lu = ok(await ex({ action: 'lire_article', id: art.id })).article;
    assert.deepEqual(lu, art);
    const l = ok(await ex({ action: 'lister_articles', familleId: famA.id, recherche: '60 x' }));
    assert.equal(l.total, 1);
    assert.equal(l.articles[0].id, art.id);
    const f = ok(await ex({ action: 'lister_familles' }));
    assert.equal(f.familles.length, 2);
    for (const c of db.COLONNES_JAMAIS_RENDUES) assert.ok(!(c in lu) && !(c in f.familles[0]), c);
    assert.ok(signaux.length === 3 && signaux.every((s) => s.espace === 'espace-a'));
  });
  await verifier('S17.2 unités : « m² » → m2, « ensemble » → ens, semaine accepté ; brouette refusée par le service ET par la base si on contourne le service', async () => {
    assert.equal(art.unite, 'm2');
    assert.equal(ok(await ex({ action: 'creer_article', article: { libelle: 'Kit douche', unite: 'ensemble', prixAchat: 80 } })).article.unite, 'ens');
    assert.equal(ok(await ex({ action: 'creer_article', article: { libelle: 'Location échafaudage', unite: 'semaine', prixAchat: 150 } })).article.unite, 'semaine');
    const r = await ex({ action: 'creer_article', article: { libelle: 'Sable', unite: 'brouette', prixAchat: 3 } });
    assert.equal(r.ok, false);
    assert.match(r.erreurs.unite, /semaine, mois/);
    const c = await pool.connect();
    try {
      await c.query('begin');
      await c.query('set local role porte');
      await c.query("select set_config('app.espace_id', 'espace-a', true), set_config('app.utilisateur', 'lea@exemple.fr', true), set_config('app.par_ou', 'ecran', true)");
      await assert.rejects(c.query("insert into public.articles_vente (libelle, unite, prix_achat) values ('Sable', 'brouette', 3)"), (e) => e.code === '23514' && e.constraint === 'articles_vente_unite_liste');
    } finally { await c.query('rollback'); c.release(); }
  });
  let famB = null;
  await verifier('S17.3 une famille de espace-b est invisible et refusée depuis espace-a', async () => {
    espace = 'espace-b';
    famB = ok(await ex({ action: 'creer_famille', nom: 'Fournitures', type: 'fourniture' })).famille;
    assert.equal(ok(await ex({ action: 'lister_articles', actif: 'tous' })).total, 0);
    espace = 'espace-a';
    const r = await ex({ action: 'creer_article', article: { libelle: 'Vol', unite: 'u', prixAchat: 1, familleId: famB.id } });
    assert.equal(r.ok, false);
    assert.ok(r.erreurs.familleId, JSON.stringify(r));
    assert.equal((await ex({ action: 'renommer_famille', id: famB.id, nom: 'Pirate', attendu: famB.modifieLe })).code, 'introuvable');
  });
  await verifier('S17.4 code en double refusé dans un espace (sans accents ni casse), permis dans l\'autre, permis après désactivation', async () => {
    const r = await ex({ action: 'creer_article', article: { libelle: 'Autre', unite: 'u', prixAchat: 1, code: 'car60' } });
    assert.deepEqual(r, { ok: false, erreurs: { code: 'Le code « car60 » est déjà utilisé par un article actif.' } });
    espace = 'espace-b';
    ok(await ex({ action: 'creer_article', article: { libelle: 'Autre', unite: 'u', prixAchat: 1, code: 'CAR60' } }));
    espace = 'espace-a';
    art = ok(await ex({ action: 'activer_article', id: art.id, actif: false, attendu: art.modifieLe })).article;
    const neuf = ok(await ex({ action: 'creer_article', article: { libelle: 'Carrelage neuf', unite: 'm2', prixAchat: 13, code: 'CAR60', familleId: sousA.id } })).article;
    const re = await ex({ action: 'activer_article', id: art.id, actif: true, attendu: art.modifieLe });
    assert.deepEqual(re.erreurs, { code: 'Le code « CAR60 » est déjà utilisé par un article actif.' });
    ok(await ex({ action: 'activer_article', id: neuf.id, actif: false, attendu: neuf.modifieLe }));
    art = ok(await ex({ action: 'activer_article', id: art.id, actif: true, attendu: art.modifieLe })).article;
  });
  await verifier('S17.5 « modifié entre-temps » réel : le bon attendu passe (deux filtres sur modifie_le), l\'ancien donne conflit, rien n\'est écrit', async () => {
    const avant = art.modifieLe;
    const micro = admin(`select to_char(modifie_le at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US') from public.articles_vente where id = '${art.id}'`);
    assert.ok(micro.startsWith(avant.slice(0, 23)), `${micro} / ${avant}`);
    art = ok(await ex({ action: 'modifier_article', id: art.id, attendu: avant, patch: { libelle: 'Carrelage 60 x 60 gris' } })).article;
    const r = await ex({ action: 'modifier_article', id: art.id, attendu: avant, patch: { libelle: 'Écrasé' } });
    assert.deepEqual(r, { ok: false, code: 'conflit', erreurs: { general: 'Cet article a été modifié entre-temps : recharge-le.' } });
    assert.equal(ok(await ex({ action: 'lire_article', id: art.id })).article.libelle, 'Carrelage 60 x 60 gris');
    const fr = ok(await ex({ action: 'renommer_famille', id: sousA.id, nom: 'Carrelage et faïence', attendu: sousA.modifieLe })).famille;
    assert.equal((await ex({ action: 'renommer_famille', id: sousA.id, nom: 'X', attendu: sousA.modifieLe })).code, 'conflit');
    sousA = fr;
  });
  await verifier('S17.6 par_ou = ecran et cree_par = l\'e-mail (minuscules) dans la ligne écrite ; espace_id = celui du secret', async () => {
    assert.equal(admin(`select par_ou || '|' || cree_par || '|' || modifie_par || '|' || espace_id from public.articles_vente where id = '${art.id}'`), `ecran|${EMAIL}|${EMAIL}|espace-a`);
    assert.equal(admin(`select par_ou || '|' || cree_par || '|' || espace_id from public.familles_articles where id = '${famB.id}'`), `ecran|${EMAIL}|espace-b`);
  });
  await verifier('S17.7 une ligne de journal_modifications par écriture qui change quelque chose (aucune pour une modification sans changement)', async () => {
    const compter = () => Number(admin(`select count(*) from public.journal_modifications where table_nom = 'articles_vente' and enregistrement_id = '${art.id}'`));
    const n0 = compter();
    art = ok(await ex({ action: 'modifier_article', id: art.id, attendu: art.modifieLe, patch: { marge: 25 } })).article;
    assert.equal(compter(), n0 + 1);
    assert.equal(admin(`select qui from public.journal_modifications where enregistrement_id = '${art.id}' order by id desc limit 1`), EMAIL);
    art = ok(await ex({ action: 'modifier_article', id: art.id, attendu: art.modifieLe, patch: { marge: 25 } })).article;
    assert.equal(compter(), n0 + 1, 'rien n\'a changé : pas de ligne');
  });
  await verifier('S17.8 chaque nom de contrainte et d\'index des cartes du service existe dans la vraie base', async () => {
    const contraintes = new Set(admin("select conname from pg_constraint where conrelid in ('public.articles_vente'::regclass, 'public.familles_articles'::regclass)").split('\n'));
    for (const n of [...Object.keys(db.CONTRAINTES_CHECK), ...Object.keys(db.CONTRAINTES_ETRANGERES)]) assert.ok(contraintes.has(n), `contrainte absente : ${n}`);
    const index = new Set(admin("select indexname from pg_indexes where schemaname = 'public' and tablename in ('articles_vente', 'familles_articles')").split('\n'));
    for (const n of Object.keys(db.CONTRAINTES_UNIQUES)) assert.ok(index.has(n), `index absent : ${n}`);
  });
  await verifier('S17.9 familles : 3e niveau refusé ; nom en double sous le même parent refusé ; dernière famille de premier niveau active gardée', async () => {
    assert.deepEqual((await ex({ action: 'creer_famille', nom: 'Joints', parentId: sousA.id })).erreurs, { parentId: 'Deux niveaux de familles seulement.' });
    assert.match((await ex({ action: 'creer_famille', nom: 'carrelage et faience', parentId: famA.id })).erreurs.nom, /existe déjà/);
    const fraiche = ok(await ex({ action: 'lister_familles' })).familles.find((f) => f.id === famA.id);
    assert.deepEqual((await ex({ action: 'activer_famille', id: famA.id, actif: false, attendu: fraiche.modifieLe })).erreurs, { general: 'Il en faut au moins une.' });
  });
  await verifier('S17.10 voie n8n refusée par le service ; aucune suppression dans le journal', async () => {
    await assert.rejects(service.executer({ voie: 'n8n', email: 'n8n' }, { action: 'lister_familles' }), (e) => e.code === 'voie_refusee');
    assert.equal(admin("select count(*) from public.journal_modifications where table_nom in ('articles_vente', 'familles_articles') and action = 'delete'"), '0');
  });
  const compterFamilles = (e) => Number(admin(`select count(*) from public.familles_articles where espace_id = '${e}'`));
  await verifier('S17.11 familles de départ : 42 lignes dans un espace sans famille (7 typées, 35 sous-familles), un second appel refusé, les autres espaces intacts', async () => {
    const avantA = compterFamilles('espace-a');
    const avantB = compterFamilles('espace-b');
    const signauxAvant = signaux.length;
    espace = 'espace-c';
    try {
      const r = ok(await ex({ action: 'poser_familles_depart' }));
      assert.equal(r.familles.length, 42);
      assert.equal(compterFamilles('espace-c'), 42);
      assert.equal(admin("select count(*) from public.familles_articles where espace_id = 'espace-c' and parent_id is null and type is not null"), '7');
      assert.equal(admin("select count(*) from public.familles_articles f join public.familles_articles p on p.id = f.parent_id where f.espace_id = 'espace-c' and f.type is null and p.espace_id = 'espace-c'"), '35');
      assert.equal(admin("select count(distinct cle_depart) from public.familles_articles where espace_id = 'espace-c'"), '42');
      assert.equal(admin("select type from public.familles_articles where espace_id = 'espace-c' and cle_depart = 'famille-6'"), 'texte');
      assert.deepEqual(signaux.slice(signauxAvant), [{ espace: 'espace-c', objet: 'familles' }]);
      assert.deepEqual(await ex({ action: 'poser_familles_depart' }), { ok: false, erreurs: { general: db.MESSAGE_DEPART_NON_VIDE } });
      assert.equal(compterFamilles('espace-c'), 42);
    } finally { espace = 'espace-a'; }
    assert.deepEqual(await ex({ action: 'poser_familles_depart' }), { ok: false, erreurs: { general: db.MESSAGE_DEPART_NON_VIDE } });
    assert.equal(compterFamilles('espace-a'), avantA);
    assert.equal(compterFamilles('espace-b'), avantB);
    assert.equal(signaux.length, signauxAvant + 1);
  });
  await verifier('S17.12 vraie concurrence : deux poser_familles_depart en même temps (pool de 2) → un seul ok, l\'autre refusé, 42 lignes jamais 84, un seul signal', async () => {
    const pool2 = new pg.Pool({ host: racine, port, user: 'porte_fn', database: 'plan', max: 2, types: creerTypes(pg.types) });
    try {
      const signaux2 = [];
      const service2 = db.creerDevisBase({
        lireConfiguration: async () => pb.validerConfiguration(JSON.stringify({ instance: 'projet-essai:europe-west9:base', base: 'plan', utilisateur: 'porte_fn', mot_de_passe: 'x', espace: 'espace-d', bucket: 'reserve-essai', cle_liens: 'k'.repeat(48), origines: [] })),
        ouvrirConnexion: async () => { const c = await pool2.connect(); return { interroger: (s, v) => (v?.length ? c.query(s, v) : c.query(s)), liberer: (x) => c.release(x ? true : undefined) }; },
        signaler: async (e, objet) => { signaux2.push({ espace: e, objet }); },
      });
      const ex2 = () => service2.executer({ voie: 'navigateur', email: 'Lea@Exemple.fr', mentions: { role: 'authenticated', espace_base: 'espace-d' } }, { action: 'poser_familles_depart' });
      const rs = await Promise.all([ex2(), ex2()]);
      assert.equal(rs.filter((r) => r.ok === true).length, 1, JSON.stringify(rs.map((r) => r.erreurs ?? 'ok')));
      const refus = rs.find((r) => r.ok !== true);
      assert.ok([db.MESSAGE_DEPART_DEJA, db.MESSAGE_DEPART_NON_VIDE].includes(refus.erreurs?.general), JSON.stringify(refus));
      console.log(`     (second appel : « ${refus.erreurs.general} »)`);
      assert.equal(compterFamilles('espace-d'), 42);
      assert.deepEqual(signaux2, [{ espace: 'espace-d', objet: 'familles' }]);
    } finally { await pool2.end(); }
  });

  // ———————————————— PR 4 : recherche approchée (pg_trgm), phrase → article, voies d'assistant. M13.8 (drop extension) est la DERNIÈRE vérification du fichier.
  const prises = {};
  await verifier('M13.0 catalogue d\'essai : Prise double (sous-famille), Prise simple (code PD16), Interrupteur double (divers, sans famille), Câble 3G2,5, Prise double ancienne désactivée ; Prise double dans espace-b', async () => {
    espace = 'espace-a';
    prises.double = ok(await ex({ action: 'creer_article', article: { libelle: 'Prise double', unite: 'u', prixAchat: 100, marge: 20, familleId: sousA.id } })).article;
    prises.simple = ok(await ex({ action: 'creer_article', article: { libelle: 'Prise simple', unite: 'u', prixAchat: 80, code: 'PD16', familleId: famA.id } })).article;
    prises.inter = ok(await ex({ action: 'creer_article', article: { libelle: 'Interrupteur double', unite: 'u', prixAchat: 50, type: 'divers' } })).article;
    ok(await ex({ action: 'creer_article', article: { libelle: 'Câble 3G2,5', unite: 'm', prixAchat: 2 } }));
    const ancienne = ok(await ex({ action: 'creer_article', article: { libelle: 'Prise double ancienne', unite: 'u', prixAchat: 90 } })).article;
    ok(await ex({ action: 'activer_article', id: ancienne.id, actif: false, attendu: ancienne.modifieLe }));
    prises.ancienne = ancienne;
    espace = 'espace-b';
    prises.autreEspace = ok(await ex({ action: 'creer_article', article: { libelle: 'Prise double', unite: 'u', prixAchat: 100 } })).article;
    espace = 'espace-a';
  });
  const LEA_CLAUDE = { voie: 'assistant_claude', email: 'Lea@Exemple.fr' };
  const cherche = (demande, appelant = LEA_CLAUDE) => service.executer(appelant, { action: 'rechercher_articles', ...demande });
  await verifier('M13.1 rechercher_articles « prise double » : Prise double en tête, ni l\'article désactivé ni celui de espace-b, méthode trigrammes, prix de vente du service', async () => {
    const r = ok(await cherche({ texte: 'prise double' }));
    assert.equal(r.methode, 'trigrammes');
    assert.equal(r.articles[0].id, prises.double.id, JSON.stringify(r.articles.map((a) => [a.libelle, a.ressemblance])));
    assert.equal(r.articles[0].ressemblance, 1);
    assert.deepEqual([r.articles[0].prixVente, r.articles[0].margeAppliquee], [120, 20]);
    const ids = r.articles.map((a) => a.id);
    assert.ok(!ids.includes(prises.ancienne.id) && !ids.includes(prises.autreEspace.id));
    for (const c of db.COLONNES_JAMAIS_RENDUES) assert.ok(!(c in r.articles[0]), c);
    console.log(`     (${r.articles.map((a) => `${a.libelle} ${a.ressemblance}`).join(' ; ')})`);
  });
  await verifier('M13.2 faute de frappe « prise doubel » : Prise double encore trouvée (en tête)', async () => {
    const r = ok(await cherche({ texte: 'prise doubel' }));
    assert.equal(r.articles[0]?.id, prises.double.id, JSON.stringify(r.articles.map((a) => [a.libelle, a.ressemblance])));
  });
  await verifier('M13.3 code exact « pd16 » en tête', async () => {
    const r = ok(await cherche({ texte: 'pd16' }));
    assert.equal(r.articles[0]?.id, prises.simple.id, JSON.stringify(r.articles.map((a) => a.libelle)));
  });
  await verifier('M13.4 filtres famille (avec sous-famille) et type ; limite respectée', async () => {
    const f = ok(await cherche({ texte: 'prise double', familleId: famA.id })).articles.map((a) => a.id);
    assert.ok(f.includes(prises.double.id) && f.includes(prises.simple.id) && !f.includes(prises.inter.id), 'famille et sa sous-famille');
    const t = ok(await cherche({ texte: 'double', type: 'divers' })).articles.map((a) => a.id);
    assert.deepEqual(t, [prises.inter.id]);
    assert.equal(ok(await cherche({ texte: 'prise', limite: 1 })).articles.length, 1);
  });
  await verifier('M13.5 interpreter_phrase « 3 prises doubles » : quantité 3, premier candidat Prise double à 120 € HT, aucune clé prixAchat', async () => {
    const r = ok(await service.executer({ voie: 'assistant_chatgpt', email: EMAIL }, { action: 'interpreter_phrase', phrase: '3 prises doubles' }));
    assert.equal(r.quantite, 3);
    assert.equal(r.candidats[0].articleId, prises.double.id);
    assert.equal(r.candidats[0].prixVenteHT, 120);
    assert.ok(!JSON.stringify(r).includes('prixAchat') && !JSON.stringify(r).includes('"marge"'));
    console.log(`     (décision : ${r.decision}, méthode : ${r.methode})`);
  });
  await verifier('M13.6 écriture par assistant_claude puis assistant_chatgpt : par_ou assistant:claude / assistant:chatgpt, cree_par = l\'e-mail', async () => {
    const a1 = ok(await service.executer(LEA_CLAUDE, { action: 'creer_article', article: { libelle: 'Boîte d\'encastrement', unite: 'u', prixAchat: 1 } })).article;
    const a2 = ok(await service.executer({ voie: 'assistant_chatgpt', email: 'marc@exemple.fr' }, { action: 'creer_article', article: { libelle: 'Gaine ICTA', unite: 'm', prixAchat: 1 } })).article;
    assert.equal(admin(`select par_ou || '|' || cree_par from public.articles_vente where id = '${a1.id}'`), `assistant:claude|${EMAIL}`);
    assert.equal(admin(`select par_ou || '|' || cree_par from public.articles_vente where id = '${a2.id}'`), 'assistant:chatgpt|marc@exemple.fr');
  });
  await verifier('M13.7 voie assistant sans compte autorisé : refus, aucune connexion prise au pool', async () => {
    const avant = connexions;
    for (const appelant of [{ voie: 'assistant', email: 'intrus@exemple.fr' }, { voie: 'assistant_claude', email: '' }, { voie: 'assistant_chatgpt', email: 'intrus@exemple.fr' }]) {
      await assert.rejects(service.executer(appelant, { action: 'rechercher_articles', texte: 'prise' }), (e) => e.code === 'acces_refuse');
    }
    const sansListe = db.creerDevisBase({ lireConfiguration: async () => { throw new Error('jamais lue'); }, ouvrirConnexion: ouvrir }); // estCompteAutorise absent : fermé
    await assert.rejects(sansListe.executer({ voie: 'assistant', email: EMAIL }, { action: 'lister_familles' }), (e) => e.code === 'acces_refuse');
    assert.equal(connexions, avant);
  });
  await verifier('M13.9 (information) explain de la requête trigrammes : l\'index articles_vente_libelle_trgm est-il utilisé ?', async () => {
    const plan = (avecSeqscan) => admin(`set pg_trgm.word_similarity_threshold = 0.3; ${avecSeqscan ? '' : 'set enable_seqscan = off; '}explain (costs off) select id from public.articles_vente where libelle_normalise %> public.normaliser_texte('prise double')`);
    const normal = plan(true);
    const force = plan(false);
    console.log(`     (plan normal : ${normal.includes('articles_vente_libelle_trgm') ? 'index trigramme utilisé' : 'pas d\'index (petit jeu : lecture complète)'} ; seqscan coupé : ${force.includes('articles_vente_libelle_trgm') ? 'index trigramme utilisé' : 'index NON utilisé'})`);
  });
  await verifier('M13.8 (DERNIÈRE) l\'administrateur enlève pg_trgm : rechercher_articles marche encore, méthode mots, Prise double trouvée', async () => {
    admin('drop extension pg_trgm cascade');
    const r = ok(await cherche({ texte: 'prise double' }));
    assert.equal(r.methode, 'mots');
    assert.equal(r.articles[0]?.id, prises.double.id, JSON.stringify(r.articles.map((a) => [a.libelle, a.ressemblance])));
    assert.ok(!r.articles.some((a) => a.id === prises.ancienne.id || a.id === prises.autreEspace.id));
    const p = ok(await service.executer(LEA_CLAUDE, { action: 'interpreter_phrase', phrase: '3 prises doubles' }));
    assert.equal(p.candidats[0]?.articleId, prises.double.id);
    assert.equal(p.methode, 'mots');
  });
  await pool.end();
} catch (e) {
  echecs += 1;
  console.error(`ÉCHEC de préparation : ${e.message}`);
} finally {
  if (demarre) lancer('pg_ctl', ['stop', '-D', D, '-m', 'fast', '-w']);
  fs.rmSync(racine, { recursive: true, force: true }); // seulement le dossier temporaire créé ci-dessus
}
console.log(echecs ? `\n${echecs} échec(s).` : '\nTout est vert.');
process.exit(echecs ? 1 : 0);
