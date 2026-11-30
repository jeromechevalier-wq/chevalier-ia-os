#!/usr/bin/env node
// Joue le VRAI service du catalogue de vente du Devis 0.2.0 (functions/src/base/devis-base.js) devant un PostgreSQL 17 JETABLE où le plan (outils/base/migrations,
// toutes les migrations, 015 des ouvrages comprise) est installé. PR 3c-2 : S17.13 à S17.18 jouent les ouvrages (composer, prix, refus, concurrence, espaces). Les tests de tests/devisbase-service.test.js simulent `pg` ; ici, le catalogue réel, la sécurité par espace, les unités,
// l'unicité du code, les familles de départ (S17.11, S17.12 : vraie concurrence sur un pool de 2), la garde « modifié entre-temps » sur modifie_le (microseconde en base, milliseconde dans `pg`), le « par où », le journal et les NOMS
// des contraintes que le service traduit sont vérifiés contre la vraie base. PR 4 (M13) : recherche approchée pg_trgm (fautes, code exact, filtres), phrase → article, voies d'assistant (par_ou, compte autorisé), puis la même recherche sans pg_trgm (drop extension, en DERNIER). PR 6 (S17.60 à S17.64, migration 017) : vraie simultanéité des numéros de devis, en SQL direct sur un pool à part de 6 connexions (attente réelle du verrou, 20 finalisations en même temps, deux espaces, ligne tardive, aucun interblocage). Lancé à part, comme tester-porte.mjs (pas dans la coche des tests) :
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

  const l9 = {}; // limite 9 : article et ligne de journal partagés entre les vérifications
  let famA = null;
  let sousA = null;
  let art = null;
  await verifier('S17.1 créer une famille, une sous-famille et un article ; le lire ; le lister', async () => {
    famA = ok(await ex({ action: 'creer_famille', nom: 'Fournitures', type: 'type01' })).famille;
    sousA = ok(await ex({ action: 'creer_famille', nom: 'Carrelage', parentId: famA.id })).famille;
    art = ok(await ex({ action: 'creer_article', article: { libelle: 'Carrelage 60 x 60', unite: 'm²', prixAchat: '12,50', familleId: sousA.id, code: 'CAR60', tauxTva: 20 } })).article;
    assert.equal(art.type, 'type01');
    assert.equal(art.prixAchat, 12.5);
    assert.match(art.modifieLe, /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/);
    const { prixReel, ...lu } = ok(await ex({ action: 'lire_article', id: art.id })).article;
    assert.equal(prixReel, null, 'PR 5-2 : lire_article rend aussi le prix réel (aucun lien : null)');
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
    famB = ok(await ex({ action: 'creer_famille', nom: 'Fournitures', type: 'type01' })).famille;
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
    // PR 5-2 : + articles_vente_references (contraintes et index unique de 016) ; PR 3c-2 : + articles_vente_composants (015).
    const contraintes = new Set(admin("select conname from pg_constraint where conrelid in ('public.articles_vente'::regclass, 'public.familles_articles'::regclass, 'public.articles_vente_composants'::regclass, 'public.articles_vente_references'::regclass)").split('\n'));
    for (const n of [...Object.keys(db.CONTRAINTES_CHECK), ...Object.keys(db.CONTRAINTES_ETRANGERES)]) assert.ok(contraintes.has(n), `contrainte absente : ${n}`);
    const index = new Set(admin("select indexname from pg_indexes where schemaname = 'public' and tablename in ('articles_vente', 'familles_articles', 'articles_vente_composants', 'articles_vente_references')").split('\n'));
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

  // ———————————————————— ouvrages (PR 3c-2)
  const nbComposants = (id) => Number(admin(`select count(*) from public.articles_vente_composants where article_compose_id = '${id}' and actif`));
  let famOuv = null;
  let famTexte = null;
  let prise = null;
  let simple = null;
  let ouv = null;
  await verifier('S17.13 créer un ouvrage (famille de type ouvrage, sans prix d\'achat ni composant) ; un prix d\'achat est refusé ; lire_ouvrage d\'un ouvrage vide', async () => {
    famOuv = ok(await ex({ action: 'creer_famille', nom: 'Ouvrages', type: 'compose' })).famille;
    famTexte = ok(await ex({ action: 'creer_famille', nom: 'Textes', type: 'texte' })).famille;
    prise = ok(await ex({ action: 'creer_article', article: { libelle: 'Douille E27', unite: 'u', prixAchat: '100', marge: '20', familleId: sousA.id } })).article;
    simple = ok(await ex({ action: 'creer_article', article: { libelle: 'Boîte de dérivation', unite: 'u', prixAchat: '50', marge: '20', familleId: sousA.id } })).article;
    const refuse = await ex({ action: 'creer_article', article: { libelle: 'Ouvrage refusé', unite: 'u', prixAchat: '10', familleId: famOuv.id } });
    assert.equal(refuse.ok, false);
    assert.ok(refuse.erreurs.prixAchat, JSON.stringify(refuse));
    ouv = ok(await ex({ action: 'creer_article', article: { libelle: 'Pose de luminaires', unite: 'u', familleId: famOuv.id } })).article;
    assert.equal(ouv.type, 'compose');
    assert.equal(ouv.prixAchat, null);
    assert.equal(ouv.prixVente, null);
    const lu = ok(await ex({ action: 'lire_ouvrage', id: ouv.id }));
    assert.deepEqual(lu.composants, []);
    assert.equal(lu.calcul.prixVente, null);
    assert.equal(lu.calcul.alertes.length, 1);
    assert.match(lu.calcul.alertes[0], /au moins un composant/);
  });
  await verifier('S17.14 ajouter, modifier, retirer : prix calculé par le service (100 → 120 ; × 2,5 → 250 / 300), le même dans lire_article et lister_articles ; attendu tenu', async () => {
    let r = ok(await ex({ action: 'ajouter_composant', articleComposeId: ouv.id, composantId: prise.id, quantite: '1', attendu: ouv.modifieLe }));
    assert.equal(r.calcul.prixAchat, 100);
    assert.equal(r.calcul.prixVente, 120);
    assert.equal(r.composants[0].composantId, prise.id);
    assert.notEqual(r.article.modifieLe, ouv.modifieLe);
    ouv = r.article;
    r = ok(await ex({ action: 'modifier_composant', articleComposeId: ouv.id, composantId: prise.id, quantite: '2,5', attendu: ouv.modifieLe }));
    assert.equal(r.calcul.prixAchat, 250);
    assert.equal(r.calcul.prixVente, 300);
    assert.equal(r.calcul.tauxMarge, 20); // marge brute / déboursé sec (50 / 250), comme calculerOuvrage de Devis 0.1.0
    ouv = r.article;
    const lu = ok(await ex({ action: 'lire_article', id: ouv.id })).article;
    assert.equal(lu.prixVente, 300);
    assert.equal(lu.composition.prixAchat, 250);
    const liste = ok(await ex({ action: 'lister_articles', familleId: famOuv.id })).articles;
    assert.equal(liste.find((a) => a.id === ouv.id).composition.prixVente, 300);
    r = ok(await ex({ action: 'retirer_composant', articleComposeId: ouv.id, composantId: prise.id, attendu: ouv.modifieLe }));
    assert.deepEqual(r.composants, []);
    assert.equal(nbComposants(ouv.id), 0);
    ouv = ok(await ex({ action: 'ajouter_composant', articleComposeId: ouv.id, composantId: prise.id, quantite: '1', attendu: r.article.modifieLe })).article;
    assert.equal(nbComposants(ouv.id), 1);
  });
  await verifier('S17.15 refus : lui-même, un ouvrage comme composant, quantité 0 ou trop grande ; rien n\'est écrit ; la base refuse aussi une quantité 0 si on contourne le service', async () => {
    const autre = ok(await ex({ action: 'creer_article', article: { libelle: 'Autre ouvrage', unite: 'u', familleId: famOuv.id } })).article;
    const signauxAvant = signaux.length;
    let r = await ex({ action: 'ajouter_composant', articleComposeId: ouv.id, composantId: ouv.id, quantite: '1', attendu: ouv.modifieLe });
    assert.equal(r.ok, false);
    assert.match(r.erreurs.composantId, /lui-même/);
    r = await ex({ action: 'ajouter_composant', articleComposeId: ouv.id, composantId: autre.id, quantite: '1', attendu: ouv.modifieLe });
    assert.equal(r.ok, false);
    assert.ok(r.erreurs.composantId, JSON.stringify(r));
    for (const q of ['0', '-1', 'abc', '1,2345']) {
      r = await ex({ action: 'modifier_composant', articleComposeId: ouv.id, composantId: prise.id, quantite: q, attendu: ouv.modifieLe });
      assert.equal(r.ok, false, q);
      assert.ok(r.erreurs.quantite, `${q} : ${JSON.stringify(r)}`);
    }
    r = await ex({ action: 'modifier_composant', articleComposeId: ouv.id, composantId: prise.id, quantite: '2000000', attendu: ouv.modifieLe });
    assert.equal(r.erreurs.quantite, 'La quantité est trop grande : vérifie le nombre de zéros.');
    assert.equal(signaux.length, signauxAvant);
    assert.equal(nbComposants(ouv.id), 1);
    assert.equal(ok(await ex({ action: 'lire_article', id: ouv.id })).article.modifieLe, ouv.modifieLe, 'aucun refus ne touche l\'ouvrage');
    const c = await pool.connect();
    try {
      await c.query('begin');
      await c.query('set local role porte');
      await c.query("select set_config('app.espace_id', 'espace-a', true), set_config('app.utilisateur', 'lea@exemple.fr', true), set_config('app.par_ou', 'ecran', true)");
      await assert.rejects(c.query(`insert into public.articles_vente_composants (article_compose_id, composant_id, quantite, ordre) values ('${ouv.id}', '${simple.id}', 0, 2)`), (e) => e.code === '23514' && e.constraint === 'articles_vente_composants_quantite_check');
    } finally { await c.query('rollback'); c.release(); }
  });
  await verifier('S17.16 vraie concurrence : deux ajouter_composant de deux articles avec le même attendu (pool de 2) → un ok, un conflit, une ligne, un signal ; la mise à jour à vide n\'écrit aucun journal d\'article', async () => {
    const vide = ok(await ex({ action: 'creer_article', article: { libelle: 'Ouvrage concurrent', unite: 'u', familleId: famOuv.id } })).article;
    const journal = (table, id = null) => Number(admin(`select count(*) from public.journal_modifications where table_nom = '${table}'${id ? ` and enregistrement_id = '${id}'` : ''}`));
    const jArticle = journal('articles_vente', vide.id);
    const jComposants = journal('articles_vente_composants');
    const pool2 = new pg.Pool({ host: racine, port, user: 'porte_fn', database: 'plan', max: 2, types: creerTypes(pg.types) });
    try {
      const signaux2 = [];
      const service2 = db.creerDevisBase({
        lireConfiguration: async () => pb.validerConfiguration(JSON.stringify({ instance: 'projet-essai:europe-west9:base', base: 'plan', utilisateur: 'porte_fn', mot_de_passe: 'x', espace: 'espace-a', bucket: 'reserve-essai', cle_liens: 'k'.repeat(48), origines: [] })),
        ouvrirConnexion: async () => { const c = await pool2.connect(); return { interroger: (s, v) => (v?.length ? c.query(s, v) : c.query(s)), liberer: (x) => c.release(x ? true : undefined) }; },
        signaler: async (e, objet) => { signaux2.push({ espace: e, objet }); },
      });
      const ex2 = (composantId) => service2.executer({ voie: 'navigateur', email: 'Lea@Exemple.fr', mentions: { role: 'authenticated', espace_base: 'espace-a' } },
        { action: 'ajouter_composant', articleComposeId: vide.id, composantId, quantite: '1', attendu: vide.modifieLe });
      const rs = await Promise.all([ex2(prise.id), ex2(simple.id)]);
      assert.equal(rs.filter((r) => r.ok === true).length, 1, JSON.stringify(rs.map((r) => r.erreurs ?? 'ok')));
      assert.equal(rs.find((r) => r.ok !== true).code, 'conflit');
      assert.equal(nbComposants(vide.id), 1);
      assert.equal(signaux2.length, 1);
      assert.equal(journal('articles_vente', vide.id), jArticle, 'verrou à vide : pas de ligne de journal pour l\'article');
      assert.equal(journal('articles_vente_composants'), jComposants + 1);
    } finally { await pool2.end(); }
  });
  await verifier('S17.17 changer de type : un composant ne devient ni ouvrage ni texte ; un ouvrage ne passe pas en Fournitures (composants intacts) ; un article simple qui devient ouvrage perd son prix d\'achat', async () => {
    prise = ok(await ex({ action: 'lire_article', id: prise.id })).article;
    let r = await ex({ action: 'modifier_article', id: prise.id, attendu: prise.modifieLe, patch: { familleId: famOuv.id } });
    assert.equal(r.ok, false);
    assert.match(r.erreurs.familleId, /composant de l’ouvrage/);
    r = await ex({ action: 'modifier_article', id: prise.id, attendu: prise.modifieLe, patch: { familleId: famTexte.id } });
    assert.equal(r.ok, false);
    assert.ok(r.erreurs.familleId, JSON.stringify(r));
    ouv = ok(await ex({ action: 'lire_article', id: ouv.id })).article;
    r = await ex({ action: 'modifier_article', id: ouv.id, attendu: ouv.modifieLe, patch: { familleId: famA.id, prixAchat: '10' } });
    assert.equal(r.ok, false);
    assert.equal(r.erreurs.familleId, 'Un ouvrage reste dans une famille de type Ouvrage. Pour en faire un article simple, crée un nouvel article.');
    assert.equal(nbComposants(ouv.id), 1);
    assert.equal(admin(`select type from public.articles_vente where id = '${ouv.id}'`), 'compose');
    const devient = ok(await ex({ action: 'creer_article', article: { libelle: 'Futur ouvrage', unite: 'u', prixAchat: '30', familleId: sousA.id } })).article;
    const fait = ok(await ex({ action: 'modifier_article', id: devient.id, attendu: devient.modifieLe, patch: { familleId: famOuv.id } })).article;
    assert.equal(fait.type, 'compose');
    assert.equal(fait.prixAchat, null);
  });
  await verifier('S17.18 espace-b ne voit ni ne touche les composants de espace-a', async () => {
    espace = 'espace-b';
    try {
      assert.equal((await ex({ action: 'lire_ouvrage', id: ouv.id })).code, 'introuvable');
      assert.equal((await ex({ action: 'ajouter_composant', articleComposeId: ouv.id, composantId: prise.id, quantite: '1', attendu: ouv.modifieLe })).code, 'introuvable');
      assert.ok(ok(await ex({ action: 'lister_articles', actif: 'tous' })).articles.every((a) => a.type !== 'compose'));
    } finally { espace = 'espace-a'; }
    assert.equal(nbComposants(ouv.id), 1);
  });

  // ———————————————————— PR 5-2 : prix d'achat réels (S17.40 et suivants ; la 3c-2 a pris S17.13 à S17.18, les numéros S17.19 à S17.39 restent libres). Les factures suivent le chemin de `peupler` (aides.inc) :
  // le robot écrit la facture et ses lignes, la personne l'accepte, puis valider_rapprochement ; dates calculées d'après le jour de Paris. UNE session psql
  // (les aides vivent dans pg_temp), en administrateur. Données inventées (« PR52 »).
  const AIDES = path.join(RACINE_DEPOT, 'outils/base/tests/aides.inc');
  const SQL_PRIX = `
select set_config('app.par_ou', 'ecran', false);
create or replace function pg_temp.facture_pr52(p_siren text, p_num text, p_jours int, p_ref text, p_m numeric) returns uuid language plpgsql as $f$
declare v_f uuid; v_role text := current_user; v_qui text := current_setting('app.utilisateur');
begin
  perform pg_temp.robot('n8n');
  insert into public.factures (fournisseur, numero, date_facture, montant_ht, montant_tva, montant_ttc, extraction)
  values ('Fournisseur PR52', p_num, (now() at time zone 'Europe/Paris')::date - p_jours, p_m, 0, p_m,
          jsonb_build_object('numero', p_num, 'fournisseur', jsonb_build_object('siren', p_siren))) returning id into v_f;
  perform public.remplacer_lignes_facture(v_f, jsonb_build_array(jsonb_build_object('reference_fournisseur', p_ref, 'designation', 'Ciment 25 kg PR52',
     'quantite', 1, 'unite', 'sac', 'prix_unitaire_ht', p_m, 'montant_ht', p_m, 'taux_tva', 20)), 'n8n');
  perform pg_temp.redevenir(v_role, v_qui);
  return v_f;
end $f$;
grant execute on function pg_temp.facture_pr52(text, text, int, text, numeric) to public;
set role porte;
do $d$
declare v_qui text := 'alice-pr52@exemple.test'; v_s text := pg_temp.siren('7700001'); v_ag uuid; v_ref uuid; f1 uuid; f2 uuid;
begin
  perform pg_temp.entrer('espace-a', v_qui);
  select a.agence_id into v_ag from public.creer_agence_et_fournisseur(v_s || '00012', null, 'Fournisseur PR52', 'Agence PR52', 'Ville PR52', v_qui) a;
  v_ref := public.creer_article_reference('Ciment 25 kg PR52', 'sac', v_qui);
  f1 := pg_temp.facture_pr52(v_s, 'PR52-1', 40, 'REF-PR52', 100);   -- sac à 100 € il y a 40 jours
  f2 := pg_temp.facture_pr52(v_s, 'PR52-2', 5, 'REF-PR52', 115);    -- sac à 115 € il y a 5 jours : +15 % en 6 mois
  update public.factures set statut = 'acceptee', etablissement_id = v_ag, decide_par = v_qui, decide_par_id = gen_random_uuid() where id in (f1, f2);
  perform public.valider_rapprochement((select id from public.articles_fournisseur where reference = 'REF-PR52'), v_ref, 1, v_qui);
  perform public.creer_article_reference('Sable PR52', 'sac', v_qui);
  perform public.creer_article_reference('Ancien ciment PR52', 'sac', v_qui);
  update public.articles_reference set actif = false where nom = 'Ancien ciment PR52';
  perform pg_temp.entrer('espace-b', 'bob-pr52@exemple.test');
  perform public.creer_article_reference('Ciment B PR52', 'sac', 'bob-pr52@exemple.test');
end $d$;`;
  const idReference = (nom) => admin(`select id from public.articles_reference where nom = '${nom}'`);
  const liensDe = (articleId, actif = null) => Number(admin(`select count(*) from public.articles_vente_references where article_vente_id = '${articleId}'${actif === null ? '' : ` and actif = ${actif}`}`));
  let cg = null; // « Ciment gris PR52 », vendu au kg
  let ciment = null;
  let sable = null;
  let textes = null;
  await verifier('S17.40 (R2, R5, R6) lier depuis le service : 115 € le sac de 25 kg → 4,60 € le kg, écart 15 % avec la fiche à 4,00 €, +15 % en 6 mois → alerte ; par_ou, cree_par ; journal : une ligne pour le lien, aucune pour le verrou de l\'article', async () => {
    const x = psql('plan', ['-At', '-f', AIDES, '-c', SQL_PRIX]);
    if (x.status) throw new Error(x.stderr);
    const refs = ok(await ex({ action: 'lister_references', recherche: 'PR52' })).references;
    assert.deepEqual(refs.map((r) => r.nom), ['Ciment 25 kg PR52', 'Sable PR52'], 'actifs seulement, rien de espace-b');
    [ciment, sable] = refs;
    assert.equal(ciment.uniteReference, 'sac');
    cg = ok(await ex({ action: 'creer_article', article: { libelle: 'Ciment gris PR52', unite: 'kg', prixAchat: '4,00', familleId: famA.id } })).article;
    const journalArticle = () => Number(admin(`select count(*) from public.journal_modifications where table_nom = 'articles_vente' and enregistrement_id = '${cg.id}'`));
    const n0 = journalArticle();
    const signauxAvant = signaux.length;
    const r = ok(await ex({ action: 'lier_reference', articleId: cg.id, referenceId: ciment.id, quantite: '25', attendu: cg.modifieLe }));
    assert.deepEqual([r.resume.dernierPrix, r.resume.ecartFichePct, r.resume.variation6MoisPct, r.resume.premierPrix6Mois, r.resume.nbLignes, r.resume.nbLignes6Mois, r.resume.alerte], [4.6, 15, 15, 4, 2, 2, true]);
    assert.equal(r.resume.dernierFournisseur, 'Fournisseur PR52');
    assert.equal(r.lignes.length, 2);
    assert.deepEqual([r.lignes[0].prixUniteVente, r.lignes[0].prixUniteReference, r.lignes[0].quantite, r.lignes[1].prixUniteVente], [4.6, 115, 25, 4]);
    assert.match(r.lignes[0].datePrix, /^\d{4}-\d{2}-\d{2}$/);
    assert.deepEqual(r.liens.map((l) => [l.nom, l.quantite, l.referenceActive]), [['Ciment 25 kg PR52', 25, true]]);
    assert.notEqual(r.article.modifieLe, cg.modifieLe, 'l\'article est daté par le verrou');
    assert.equal(journalArticle(), n0, 'le verrou (mise à jour sans changement) ne laisse aucune ligne de journal');
    assert.equal(admin(`select par_ou || '|' || cree_par || '|' || espace_id from public.articles_vente_references where article_vente_id = '${cg.id}'`), `ecran|${EMAIL}|espace-a`);
    assert.equal(admin(`select count(*) from public.journal_modifications where table_nom = 'articles_vente_references' and enregistrement_id = (select id from public.articles_vente_references where article_vente_id = '${cg.id}')`), '1');
    assert.deepEqual(signaux.slice(signauxAvant), [{ espace: 'espace-a', objet: 'articles' }]);
    const t = JSON.stringify(r);
    for (const k of ['factureId', 'fournisseurId', 'etablissementId', 'ligneId', 'lienId', 'derniereFactureId']) assert.ok(!t.includes(`"${k}"`), k);
    const liste = ok(await ex({ action: 'lister_articles', recherche: 'PR52' })).articles;
    assert.equal(liste[0].prixReel.alerte, true);
    assert.equal(ok(await ex({ action: 'lire_article', id: cg.id })).article.prixReel.dernierPrix, 4.6);
    cg = r.article;
  });
  await verifier('S17.41 (R3) refus avant d\'écrire : article interne de espace-b (invisible), désactivé, doublon, quantité, ligne de texte ; le même attendu passe ensuite ; la base refuse aussi si on contourne le service (23503, P0001)', async () => {
    const avant = admin(`select modifie_le from public.articles_vente where id = '${cg.id}'`);
    assert.deepEqual(await ex({ action: 'lier_reference', articleId: cg.id, referenceId: idReference('Ciment B PR52'), attendu: cg.modifieLe }), { ok: false, erreurs: { referenceId: db.MESSAGE_REFERENCE_INTROUVABLE } });
    assert.deepEqual(await ex({ action: 'lier_reference', articleId: cg.id, referenceId: idReference('Ancien ciment PR52'), attendu: cg.modifieLe }), { ok: false, erreurs: { referenceId: db.MESSAGE_REFERENCE_INACTIVE } });
    assert.deepEqual(await ex({ action: 'lier_reference', articleId: cg.id, referenceId: ciment.id, attendu: cg.modifieLe }), { ok: false, erreurs: { referenceId: db.MESSAGE_LIEN_DOUBLON } });
    assert.deepEqual(await ex({ action: 'lier_reference', articleId: cg.id, referenceId: sable.id, quantite: '0', attendu: cg.modifieLe }), { ok: false, erreurs: { quantite: db.MESSAGES_QUANTITE.positive } });
    textes = ok(await ex({ action: 'creer_famille', nom: 'Textes PR52', type: 'texte' })).famille;
    const cond = ok(await ex({ action: 'creer_article', article: { libelle: 'Conditions PR52', familleId: textes.id } })).article;
    assert.equal(cond.type, 'texte');
    assert.deepEqual(await ex({ action: 'lier_reference', articleId: cond.id, referenceId: ciment.id, attendu: cond.modifieLe }), { ok: false, erreurs: { general: db.MESSAGE_LIEN_TEXTE } });
    assert.equal(liensDe(cg.id), 1);
    assert.equal(liensDe(cond.id), 0);
    assert.equal(admin(`select modifie_le from public.articles_vente where id = '${cg.id}'`), avant, 'aucun refus n\'a daté l\'article');
    const m = ok(await ex({ action: 'modifier_lien', articleId: cg.id, referenceId: ciment.id, quantite: '50', attendu: cg.modifieLe }));
    assert.equal(m.resume.dernierPrix, 2.3, '115 € / 50');
    cg = ok(await ex({ action: 'modifier_lien', articleId: cg.id, referenceId: ciment.id, quantite: '25,000', attendu: m.article.modifieLe })).article;
    const c = await pool.connect();
    try {
      await c.query('begin');
      await c.query('set local role porte');
      await c.query("select set_config('app.espace_id', 'espace-a', true), set_config('app.utilisateur', 'lea@exemple.fr', true), set_config('app.par_ou', 'ecran', true)");
      await c.query('savepoint s');
      await assert.rejects(c.query('insert into public.articles_vente_references (article_vente_id, article_reference_id) values ($1, $2)', [cg.id, idReference('Ciment B PR52')]),
        (e) => e.code === '23503' && e.constraint === 'articles_vente_references_reference_fk');
      await c.query('rollback to savepoint s');
      await assert.rejects(c.query('insert into public.articles_vente_references (article_vente_id, article_reference_id) values ($1, $2)', [cond.id, ciment.id]),
        (e) => e.code === 'P0001' && e.detail === 'lien_article_texte' && Object.hasOwn(db.DETAILS_P0001, e.detail));
    } finally { await c.query('rollback'); c.release(); }
  });
  await verifier('S17.42 (R4, R8) un article lié ne devient pas texte (liens intacts) ; délier = actif false (jamais archive_le) ; lier de nouveau = ligne neuve ; désactiver l\'article garde ses liens', async () => {
    assert.deepEqual(await ex({ action: 'modifier_article', id: cg.id, patch: { familleId: textes.id }, attendu: cg.modifieLe }), { ok: false, erreurs: { familleId: db.MESSAGE_ARTICLE_LIE } });
    assert.equal(liensDe(cg.id, true), 1);
    assert.equal(ok(await ex({ action: 'lire_article', id: cg.id })).article.type, 'type01');
    const d = ok(await ex({ action: 'delier_reference', articleId: cg.id, referenceId: ciment.id, attendu: cg.modifieLe }));
    assert.equal(d.resume, null);
    assert.equal(admin(`select actif::text || '|' || coalesce(archive_le::text, 'vide') from public.articles_vente_references where article_vente_id = '${cg.id}'`), 'false|vide');
    const l = ok(await ex({ action: 'lier_reference', articleId: cg.id, referenceId: ciment.id, quantite: 25, attendu: d.article.modifieLe }));
    assert.equal(liensDe(cg.id), 2);
    assert.equal(liensDe(cg.id, true), 1);
    const des = ok(await ex({ action: 'activer_article', id: cg.id, actif: false, attendu: l.article.modifieLe })).article;
    assert.equal(liensDe(cg.id, true), 1, 'désactiver ne touche pas aux liens');
    cg = ok(await ex({ action: 'activer_article', id: cg.id, actif: true, attendu: des.modifieLe })).article;
    assert.equal(ok(await ex({ action: 'lire_prix_reel', id: cg.id })).resume.dernierPrix, 4.6);
  });
  await verifier('S17.43 (R9) vraie concurrence : deux lier_reference de deux articles internes sur le même article avec le même attendu (pool de 2) → un seul ok, l\'autre conflit, une seule ligne de lien, un seul signal', async () => {
    const neuf = ok(await ex({ action: 'creer_article', article: { libelle: 'Ciment blanc PR52', unite: 'kg', prixAchat: 5, familleId: famA.id } })).article;
    await new Promise((r) => { setTimeout(r, 5); }); // la garde tient à la milliseconde (remarque de Fable)
    const pool2 = new pg.Pool({ host: racine, port, user: 'porte_fn', database: 'plan', max: 2, types: creerTypes(pg.types) });
    try {
      const signaux2 = [];
      const service2 = db.creerDevisBase({
        lireConfiguration: async () => pb.validerConfiguration(JSON.stringify({ instance: 'projet-essai:europe-west9:base', base: 'plan', utilisateur: 'porte_fn', mot_de_passe: 'x', espace: 'espace-a', bucket: 'reserve-essai', cle_liens: 'k'.repeat(48), origines: [] })),
        ouvrirConnexion: async () => { const c = await pool2.connect(); return { interroger: (s, v) => (v?.length ? c.query(s, v) : c.query(s)), liberer: (x) => c.release(x ? true : undefined) }; },
        signaler: async (e, objet) => { signaux2.push({ espace: e, objet }); },
      });
      const ex2 = (referenceId) => service2.executer({ voie: 'navigateur', email: 'Lea@Exemple.fr', mentions: { role: 'authenticated', espace_base: 'espace-a' } },
        { action: 'lier_reference', articleId: neuf.id, referenceId, quantite: '25', attendu: neuf.modifieLe });
      const rs = await Promise.all([ex2(ciment.id), ex2(sable.id)]);
      assert.equal(rs.filter((r) => r.ok === true).length, 1, JSON.stringify(rs.map((r) => r.erreurs ?? 'ok')));
      assert.deepEqual(rs.find((r) => r.ok !== true), { ok: false, code: 'conflit', erreurs: { general: 'Cet article a été modifié entre-temps : recharge-le.' } });
      assert.equal(liensDe(neuf.id), 1);
      assert.deepEqual(signaux2, [{ espace: 'espace-a', objet: 'articles' }]);
    } finally { await pool2.end(); }
  });
  await verifier('S17.44 (R5) espace-b : ne voit ni les articles internes, ni le prix réel, ni l\'article de espace-a', async () => {
    espace = 'espace-b';
    try {
      assert.deepEqual(ok(await ex({ action: 'lister_references', recherche: 'PR52' })).references.map((r) => r.nom), ['Ciment B PR52']);
      assert.equal((await ex({ action: 'lire_prix_reel', id: cg.id })).code, 'introuvable');
      assert.deepEqual(ok(await ex({ action: 'lister_liens' })).liens, []);
    } finally { espace = 'espace-a'; }
    const liens = ok(await ex({ action: 'lister_liens' }));
    assert.ok(liens.liens.some((l) => l.article === 'Ciment gris PR52' && l.articleInterne === 'Ciment 25 kg PR52' && l.quantite === 25 && l.dernierPrix === 4.6));
    assert.ok(!JSON.stringify(liens).includes(cg.id));
  });

  // ———————————————— PR 6 (migration 017) : vraie simultanéité des numéros de devis (D7). SQL direct (pas de service), pool à part de 6 connexions ;
  // chaque transaction : begin, statement_timeout 15 s, set local role porte, espace et personne en set_config(…, true). Un espace NEUF par vérification
  // (sinon « 001 à 020 » serait faux). L'attente d'une transaction se lit dans pg_stat_activity par l'administrateur (après « set local role porte »,
  // les colonnes seraient vides). Données inventées (« PR6 »).
  const pool6 = new pg.Pool({ host: racine, port, user: 'porte_fn', database: 'plan', max: 6, types: creerTypes(pg.types) });
  const pause = (ms) => new Promise((r) => { setTimeout(r, ms); });
  const debut = async (esp) => {
    const c = await pool6.connect();
    try {
      await c.query('begin');
      await c.query("set local statement_timeout = '15s'");
      await c.query('set local role porte');
      await c.query("select set_config('app.espace_id', $1, true), set_config('app.utilisateur', $2, true), set_config('app.par_ou', 'ecran', true)", [esp, EMAIL]);
      return c;
    } catch (e) { await c.query('rollback').catch(() => {}); c.release(); throw e; }
  };
  const finir = async (c, valider = true) => {
    try { await c.query(valider ? 'commit' : 'rollback'); } catch (e) { await c.query('rollback').catch(() => {}); throw e; } finally { c.release(); }
  };
  const transaction = async (esp, corps) => {
    const c = await debut(esp);
    let r;
    try { r = await corps(c); } catch (e) { await finir(c, false); throw e; }
    await finir(c);
    return r;
  };
  const SQL_FINALISER = "update public.devis set statut = 'en_attente_envoi', total_ht = 100, total_tva = 20, total_ttc = 120 where id = $1 returning numero, to_char((finalise_le at time zone 'Europe/Paris')::date, 'YYYY-MM-DD') as jour";
  const finaliserDans = async (c, id, photo = true) => {
    const r = (await c.query(SQL_FINALISER, [id])).rows[0];
    if (photo) await c.query("insert into public.devis_figes (devis_id, photo) values ($1, '{\"essai\": \"PR6\"}')", [id]);
    return r;
  };
  const creerDevis = (esp, nom, test = false) => transaction(esp, async (c) => {
    const d = (await c.query('insert into public.devis (nom, test) values ($1, $2) returning id', [nom, test])).rows[0].id;
    const s = (await c.query("insert into public.devis_sections (devis_id, titre) values ($1, 'Section PR6') returning id", [d])).rows[0].id;
    await c.query("insert into public.devis_lignes (devis_id, section_id, type, unite, libelle) values ($1, $2, 'type01', 'u', 'Ligne PR6')", [d, s]);
    return { id: d, section: s };
  });
  const finaliserSeul = (esp, id) => transaction(esp, (c) => finaliserDans(c, id));
  // Attend (toutes les 100 ms, 5 s au plus) que la connexion « pid » attende un verrou ; rend « type / événement ».
  const attendreVerrou = async (pid) => {
    for (let i = 0; i < 50; i += 1) {
      const w = admin(`select coalesce(wait_event_type, '') || '/' || coalesce(wait_event, '') from pg_stat_activity where pid = ${Number(pid)}`);
      if (w.startsWith('Lock/')) return w;
      await pause(100);
    }
    throw new Error(`la connexion ${pid} n'attend aucun verrou`);
  };
  const compteur = (esp, genre = 'global') => admin(`select coalesce((select valeur from public.devis_compteurs where espace_id = '${esp}' and genre = '${genre}'), 0)`);
  const fin3 = (numero) => numero.slice(-3);
  try {
    await verifier('S17.60 (D7) deux finalisations en même temps dans un espace neuf : B attend vraiment le verrou de A, puis -001 et -002 ; un commit sans photo est refusé sans rien prendre', async () => {
      const E = 'espace-s60';
      const d0 = await creerDevis(E, 'Devis PR6 sans photo');
      const d1 = await creerDevis(E, 'Devis PR6 A');
      const d2 = await creerDevis(E, 'Devis PR6 B');
      // Un commit sans photo : refusé (devis_sans_photo), le devis reste brouillon, aucun compteur n'est créé.
      const c0 = await debut(E);
      await finaliserDans(c0, d0.id, false);
      await assert.rejects(finir(c0), (e) => e.code === 'P0001' && e.detail === 'devis_sans_photo');
      assert.equal(admin(`select statut || '|' || coalesce(numero, 'vide') from public.devis where id = '${d0.id}'`), 'brouillon|vide');
      assert.equal(compteur(E), '0');
      // A finalise d1 (la toute première finalisation : la ligne du compteur n'existe pas encore) et ne valide pas.
      let cA = await debut(E);
      let cB = null;
      try {
        const rA = await finaliserDans(cA, d1.id);
        cB = await debut(E);
        const pidB = (await cB.query('select pg_backend_pid() as p')).rows[0].p;
        const pB = finaliserDans(cB, d2.id);
        pB.catch(() => {});
        const attente = await attendreVerrou(pidB);
        console.log(`     (B attend : ${attente})`);
        await finir(cA);
        cA = null;
        const rB = await pB;
        await finir(cB);
        cB = null;
        assert.equal(rA.numero, `DEV-${rA.jour}-001`);
        assert.equal(rB.numero, `DEV-${rB.jour}-002`);
      } finally {
        if (cA) await finir(cA, false).catch(() => {});
        if (cB) await finir(cB, false).catch(() => {});
      }
      assert.equal(compteur(E), '2');
    });
    await verifier('S17.61 (D7) 20 finalisations lancées en même temps (pool de 6) → 001 à 020 ; puis 5 autres et une annulée au milieu → 021 à 025, sans trou ni doublon', async () => {
      const E = 'espace-s61';
      const ds = [];
      for (let i = 0; i < 20; i += 1) ds.push(await creerDevis(E, `Devis PR6 ${i}`));
      const rs = await Promise.all(ds.map((d) => finaliserSeul(E, d.id)));
      assert.deepEqual(rs.map((r) => fin3(r.numero)).sort(), Array.from({ length: 20 }, (_, i) => String(i + 1).padStart(3, '0')));
      for (const r of rs) assert.equal(r.numero, `DEV-${r.jour}-${fin3(r.numero)}`);
      const suite = [];
      for (let i = 0; i < 5; i += 1) suite.push(await creerDevis(E, `Devis PR6 suite ${i}`));
      const annule = await creerDevis(E, 'Devis PR6 annulé');
      const annuler = async () => {
        const c = await debut(E);
        try { await finaliserDans(c, annule.id); await pause(50); } finally { await finir(c, false); }
      };
      const r2 = await Promise.all([finaliserSeul(E, suite[0].id), finaliserSeul(E, suite[1].id), annuler(), finaliserSeul(E, suite[2].id),
        finaliserSeul(E, suite[3].id), finaliserSeul(E, suite[4].id)]);
      assert.deepEqual(r2.filter(Boolean).map((r) => fin3(r.numero)).sort(), ['021', '022', '023', '024', '025']);
      assert.equal(admin(`select statut || '|' || coalesce(numero, 'vide') from public.devis where id = '${annule.id}'`), 'brouillon|vide');
      assert.equal(compteur(E), '25');
      assert.equal(admin(`select count(distinct numero) || '/' || count(*) from public.devis where espace_id = '${E}' and numero is not null`), '25/25');
    });
    await verifier('S17.62 (D7) deux espaces en même temps : chacun sa suite à partir de 001', async () => {
      const EA = 'espace-s62a';
      const EB = 'espace-s62b';
      const da = [];
      const dbs = [];
      for (let i = 0; i < 5; i += 1) { da.push(await creerDevis(EA, `Devis PR6 A${i}`)); dbs.push(await creerDevis(EB, `Devis PR6 B${i}`)); }
      const rs = await Promise.all([...da.map((d) => finaliserSeul(EA, d.id)), ...dbs.map((d) => finaliserSeul(EB, d.id))]);
      const attendu = ['001', '002', '003', '004', '005'];
      assert.deepEqual(rs.slice(0, 5).map((r) => fin3(r.numero)).sort(), attendu);
      assert.deepEqual(rs.slice(5).map((r) => fin3(r.numero)).sort(), attendu);
      assert.equal(`${compteur(EA)}/${compteur(EB)}`, '5/5');
    });
    await verifier('S17.63 (D7) une ligne ajoutée au devis pendant qu\'une autre transaction le finalise attend, puis est refusée (devis_fige)', async () => {
      const E = 'espace-s63';
      const d = await creerDevis(E, 'Devis PR6 ligne tardive');
      let cA = await debut(E);
      let cB = null;
      try {
        await finaliserDans(cA, d.id);
        cB = await debut(E);
        const pidB = (await cB.query('select pg_backend_pid() as p')).rows[0].p;
        const pB = cB.query("insert into public.devis_lignes (devis_id, section_id, type, unite, libelle) values ($1, $2, 'type01', 'u', 'Ligne tardive PR6')", [d.id, d.section]);
        pB.catch(() => {});
        await attendreVerrou(pidB);
        await finir(cA);
        cA = null;
        await assert.rejects(pB, (e) => e.code === 'P0001' && e.detail === 'devis_fige');
        await finir(cB, false);
        cB = null;
      } finally {
        if (cA) await finir(cA, false).catch(() => {});
        if (cB) await finir(cB, false).catch(() => {});
      }
      assert.equal(admin(`select count(*) from public.devis_lignes where devis_id = '${d.id}'`), '1');
      assert.equal(admin(`select statut from public.devis where id = '${d.id}'`), 'en_attente_envoi');
    });
    await verifier('S17.64 (D7) deux transactions ajoutent chacune une ligne au MÊME brouillon puis modifient le devis : les deux se valident, aucun interblocage (40P01)', async () => {
      const E = 'espace-s64';
      const d = await creerDevis(E, 'Devis PR6 deux écritures');
      const LIGNE = "insert into public.devis_lignes (devis_id, section_id, type, unite, libelle) values ($1, $2, 'type01', 'u', $3)";
      let c1 = await debut(E);
      let c2 = null;
      try {
        await c1.query(LIGNE, [d.id, d.section, 'Ligne T1 PR6']);
        c2 = await debut(E);
        const pid2 = (await c2.query('select pg_backend_pid() as p')).rows[0].p;
        const cc2 = c2;
        const p2 = (async () => {
          await cc2.query(LIGNE, [d.id, d.section, 'Ligne T2 PR6']);
          await cc2.query("update public.devis set objet = 'Objet T2 PR6' where id = $1", [d.id]);
        })();
        p2.catch(() => {});
        await attendreVerrou(pid2);
        await c1.query("update public.devis set objet = 'Objet T1 PR6' where id = $1", [d.id]);
        await finir(c1);
        c1 = null;
        await p2;
        await finir(c2);
        c2 = null;
      } finally {
        if (c1) await finir(c1, false).catch(() => {});
        if (c2) await finir(c2, false).catch(() => {});
      }
      assert.equal(admin(`select count(*) from public.devis_lignes where devis_id = '${d.id}'`), '3');
      assert.equal(admin(`select objet from public.devis where id = '${d.id}'`), 'Objet T2 PR6');
    });
  } finally {
    await pool6.end();
  }

  // ———————————————— Limite 9 du mode SQL (30/11/2026) : journal du catalogue lu par la porte, restauration réelle d'une fiche, espace voisin invisible.
  await verifier('9-1 la ligne du déclencheur est lue par la porte : modifier un article (100 → 120) donne une ligne update, qui, par_ou ecran, avant / apres filtrés', async () => {
    espace = 'espace-a';
    const a = ok(await ex({ action: 'creer_article', article: { libelle: 'Colle carrelage', unite: 'sac', prixAchat: 100, familleId: sousA.id } })).article;
    const m = ok(await ex({ action: 'modifier_article', id: a.id, attendu: a.modifieLe, patch: { prixAchat: 120 } })).article;
    const j = ok(await ex({ action: 'lire_journal_catalogue', articleId: a.id }));
    assert.deepEqual(j.lignes.map((l) => l.action), ['update', 'insert']);
    const [l] = j.lignes;
    assert.equal(l.table, 'articles_vente');
    assert.equal(l.enregistrementId, a.id);
    assert.equal(l.qui, EMAIL);
    assert.equal(l.parOu, 'ecran');
    assert.match(l.id, /^\d+$/);
    assert.match(l.quand, /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/);
    assert.equal(Number(l.avant.prixAchat), 100);
    assert.equal(Number(l.apres.prixAchat), 120);
    for (const interdit of ['espaceId', 'libelleNormalise', 'codeNormalise', 'creePar', 'modifiePar', 'parOu']) assert.ok(!(interdit in l.avant) && !(interdit in l.apres), interdit);
    const tout = ok(await ex({ action: 'lire_journal_catalogue', limite: 200 }));
    assert.ok(tout.lignes.every((x) => ['articles_vente', 'familles_articles', 'articles_vente_composants', 'articles_vente_references'].includes(x.table)));
    assert.ok(tout.lignes.some((x) => x.table === 'familles_articles'));
    // Une lecture n'écrit rien dans le journal.
    const n = admin('select count(*) from public.journal_modifications');
    ok(await ex({ action: 'lire_journal_catalogue' }));
    assert.equal(admin('select count(*) from public.journal_modifications'), n);
    l9.article = m;
    l9.ligne = l;
  });
  await verifier('9-1 pages : limite 1 puis curseur « avant » ; aucune ligne perdue ni en double sur tout le journal du catalogue', async () => {
    const vus = [];
    let avant;
    for (let i = 0; i < 500; i += 1) {
      const p = ok(await ex({ action: 'lire_journal_catalogue', limite: 1, ...(avant ? { avant } : {}) }));
      vus.push(...p.lignes.map((x) => x.id));
      if (p.fini) break;
      avant = p.avant;
    }
    const total = admin("select count(*) from public.journal_modifications where table_nom in ('articles_vente', 'familles_articles', 'articles_vente_composants', 'articles_vente_references') and espace_id = 'espace-a'");
    assert.equal(vus.length, Number(total));
    assert.equal(new Set(vus).size, vus.length);
  });
  await verifier('9-7 restauration réelle : aperçu sans écriture, puis prixAchat 120 → 100 et une NOUVELLE ligne de journal (elle-même restaurable)', async () => {
    const compter = () => Number(admin(`select count(*) from public.journal_modifications where enregistrement_id = '${l9.article.id}'`));
    const n0 = compter();
    const ap = ok(await ex({ action: 'restaurer_article', journalId: l9.ligne.id }));
    assert.deepEqual([ap.apercu, ap.patch, ap.forcer], [true, { prixAchat: 100 }, false]);
    assert.equal(compter(), n0);
    const r = ok(await ex({ action: 'restaurer_article', journalId: l9.ligne.id, apercu: false }));
    assert.equal(r.article.prixAchat, 100);
    assert.equal(compter(), n0 + 1);
    const [neuve] = ok(await ex({ action: 'lire_journal_catalogue', articleId: l9.article.id })).lignes;
    assert.equal(Number(neuve.avant.prixAchat), 120);
    assert.equal(Number(neuve.apres.prixAchat), 100);
    assert.equal((await ex({ action: 'restaurer_article', journalId: l9.ligne.id, apercu: false })).code, 'deja');
    // Article changé depuis la nouvelle ligne : conflit, puis forcer.
    ok(await ex({ action: 'modifier_article', id: l9.article.id, attendu: r.article.modifieLe, patch: { libelle: 'Colle carrelage C2' } }));
    assert.equal((await ex({ action: 'restaurer_article', journalId: neuve.id, apercu: false })).code, 'conflit');
    const f = ok(await ex({ action: 'restaurer_article', journalId: neuve.id, apercu: false, forcer: true }));
    assert.equal(f.article.prixAchat, 120);
    assert.equal(f.article.libelle, 'Colle carrelage', 'forcer écrase le libellé changé depuis');
  });
  await verifier('9-9 espace voisin invisible : espace-b ne lit aucune ligne du journal de espace-a et ne peut pas la restaurer (introuvable)', async () => {
    espace = 'espace-b';
    try {
      const j = ok(await ex({ action: 'lire_journal_catalogue', limite: 200 }));
      assert.ok(j.lignes.every((x) => x.enregistrementId !== l9.article.id));
      assert.equal(admin(`select count(*) from public.journal_modifications where id = ${Number(l9.ligne.id)} and espace_id = 'espace-a'`), '1');
      const r = await ex({ action: 'restaurer_article', journalId: l9.ligne.id, apercu: false, forcer: true });
      assert.equal(r.code, 'introuvable', JSON.stringify(r));
      assert.equal(ok(await ex({ action: 'lire_journal_catalogue', articleId: l9.article.id })).lignes.length, 0);
    } finally { espace = 'espace-a'; }
  });

  await verifier('9-11 frontière réelle : plus de 1000 lignes de journal dans la même milliseconde (une seule transaction) sont toutes rendues dans la même page', async () => {
    // Fable (PR 874) : la relecture de la dernière milliseconde se fait par lots de 1000 jusqu'au bout.
    admin("begin; set local app.utilisateur = 'lea@exemple.fr'; set local app.espace_id = 'espace-a'; insert into public.articles_vente (libelle, unite, espace_id) select 'Lot journal ' || g, 'u', 'espace-a' from generate_series(1, 1005) g; commit;");
    const p = ok(await ex({ action: 'lire_journal_catalogue', limite: 1 }));
    assert.equal(p.lignes.length, 1005, 'les 1005 lignes de la transaction dans la première page');
    assert.equal(new Set(p.lignes.map((x) => x.id)).size, 1005);
    assert.ok(p.lignes.every((x) => x.quand === p.lignes[0].quand && x.action === 'insert'));
    assert.equal(p.avant, p.lignes[0].quand);
    const suite = ok(await ex({ action: 'lire_journal_catalogue', limite: 200, avant: p.avant }));
    assert.ok(suite.lignes.every((x) => x.quand < p.avant), 'rien de cette milliseconde n\'est relu');
    admin("begin; set local app.utilisateur = 'lea@exemple.fr'; set local app.espace_id = 'espace-a'; update public.articles_vente set actif = false where libelle like 'Lot journal %' and espace_id = 'espace-a'; commit;"); // hors des vérifications suivantes (articles inactifs)
  });

  // ———————————————— PR 4 : recherche approchée (pg_trgm), phrase → article, voies d'assistant. M13.8 (drop extension) est la DERNIÈRE vérification du fichier.
  const prises = {};
  await verifier('M13.0 catalogue d\'essai : Prise double (sous-famille), Prise simple (code PD16), Interrupteur double (divers, sans famille), Câble 3G2,5, Prise double ancienne désactivée ; Prise double dans espace-b', async () => {
    espace = 'espace-a';
    prises.double = ok(await ex({ action: 'creer_article', article: { libelle: 'Prise double', unite: 'u', prixAchat: 100, marge: 20, familleId: sousA.id } })).article;
    prises.simple = ok(await ex({ action: 'creer_article', article: { libelle: 'Prise simple', unite: 'u', prixAchat: 80, code: 'PD16', familleId: famA.id } })).article;
    prises.inter = ok(await ex({ action: 'creer_article', article: { libelle: 'Interrupteur double', unite: 'u', prixAchat: 50, type: 'type05' } })).article;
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
    const t = ok(await cherche({ texte: 'double', type: 'type05' })).articles.map((a) => a.id);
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
