#!/usr/bin/env node
// Joue la VRAIE porte de la base (functions/src/base/porte-base.js) devant un PostgreSQL 17 JETABLE où le plan (outils/base/migrations) est installé
// (relecture Fable du 26/11/2026 : les tests de tests/base-porte*.test.js simulent `pg` ; ici, le catalogue, `set local role`, set_config(…, true) et la
// réutilisation d'une connexion du pool sont vérifiés contre la vraie base). Lancé à part, comme tester.js (pas dans la suite de tests) :
//   node outils/base/tester-porte.mjs
// Prérequis : Postgres.app (PostgreSQL 17) ou PG_BIN ; `npm ci` dans functions/ (paquet `pg`). Même prudence que tester.js : refuse PGHOST / DATABASE_URL,
// prise locale seulement (listen_addresses vide), arrêt par « pg_ctl stop -D » et effacement du seul dossier temporaire créé.
// Pool d'UNE connexion : chaque requête réutilise la même, ce qui prouve qu'aucun réglage (espace, personne, rôle) ne reste d'un appel à l'autre.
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

const jetable = baseJetable.creer('pp-', { bin: BIN });
const racine = jetable.dossier;
const D = path.join(racine, 'd');
const port = 55001 + Math.floor(Math.random() * 4900);
let echecs = 0;

function verifier(nom, fn) {
  return Promise.resolve().then(fn).then(() => console.log(`ok   ${nom}`), (e) => { echecs += 1; console.log(`ÉCHEC ${nom} : ${e.message}`); });
}

try {
  let r = lancer('initdb', ['-D', D, '-U', 'plan_admin', '--auth=trust', '-E', 'UTF8', '--locale=C', '--no-instructions']);
  if (r.status) throw new Error(r.stderr);
  r = lancer('pg_ctl', ['start', '-D', D, '-w', '-l', path.join(racine, 'log'), '-o', `-k "${racine}" -p ${port} -c listen_addresses='' -c fsync=off`]);
  if (r.status) throw new Error(r.stderr);
  const psql = (base, args) => lancer('psql', ['-X', '-q', '-v', 'ON_ERROR_STOP=1', '-h', racine, '-p', String(port), '-U', 'plan_admin', '-d', base, ...args]);
  r = psql('postgres', ['-c', 'create database plan']);
  if (r.status) throw new Error(r.stderr);
  const dossier = path.join(RACINE_DEPOT, 'outils/base/migrations');
  for (const f of fs.readdirSync(dossier).filter((x) => x.endsWith('.sql')).sort()) {
    r = psql('plan', ['-f', path.join(dossier, f)]);
    if (r.status) throw new Error(`${f} : ${r.stderr}`);
  }
  // Depuis 182, une base neuve naît avec « contrôles passés » ALLUMÉ (vérifié ici). Les essais ci-dessous prouvent les gestes d'une base EXISTANTE éteinte (ranger, rouvrir) : on l'éteint.
  r = psql('plan', ['-t', '-A', '-c', 'select public.sans_validation_actif()']);
  if (r.status || r.stdout.trim() !== 't') throw new Error(`182 : la base neuve doit naître allumée (${r.stdout.trim()} ${r.stderr})`);
  r = psql('plan', ['-f', path.join(RACINE_DEPOT, 'outils/base/tests/interrupteur-eteint.inc')]);
  if (r.status) throw new Error(r.stderr);
  // Comme le plan C de Cloud SQL : un compte de connexion sans droit propre, membre des rôles porte et robot_reflets ; et robot_courrier (054, Courrier PR 1 :
  // le geste « grant robot_courrier to <compte de connexion> » de la procédure d'installation).
  r = psql('plan', ['-c', 'create role porte_fn login noinherit in role porte, robot_reflets, robot_courrier, robot_lecture']);
  if (r.status) throw new Error(r.stderr);
  // 050 : le geste d'installation d'un espace (compte propriétaire) : chaque espace reçoit sa copie du registre et du mode d'emploi.
  // esp-c n'est PAS préparé : il sert à prouver qu'un espace non préparé lit un mode d'emploi vide (essai 10b).
  r = psql('plan', ['-c', "select public.preparer_espace('esp-a'); select public.preparer_espace('esp-b');"]);
  if (r.status) throw new Error(r.stderr);

  const require = createRequire(path.join(RACINE_DEPOT, 'functions/package.json'));
  const pg = require('pg');
  const { creerTypes } = await import(pathToFileURL(path.join(RACINE_DEPOT, 'functions/src/pilotage/postgres.js')));
  const pb = await import(pathToFileURL(path.join(RACINE_DEPOT, 'functions/src/base/porte-base.js')));
  const ab = await import(pathToFileURL(path.join(RACINE_DEPOT, 'functions/src/base/achats-base.js')));
  const pool = new pg.Pool({ host: racine, port, user: 'porte_fn', database: 'plan', max: 1, types: creerTypes(pg.types) });
  const ouvrir = async () => { const c = await pool.connect(); return { interroger: (s, v) => (v?.length ? c.query(s, v) : c.query(s)), liberer: (x) => c.release(x ? true : undefined) }; };
  let espace = 'esp-a';
  const cleN8n = 'n'.repeat(64);
  const configuration = async () => pb.validerConfiguration(JSON.stringify({ instance: 'projet-essai:europe-west9:base', base: 'plan', utilisateur: 'porte_fn', mot_de_passe: 'x', espace, bucket: 'reserve-essai', cle_liens: 'k'.repeat(48), origines: [] }));
  // PR A6 : le service des Achats (route /action de la porte, et voies d'assistant appelées directement, comme le serveur MCP).
  let comptesAssistant = ['lea@exemple.fr'];
  // PR A41 : la case « fournisseur d'essai » est réservée au compte de Jérôme (ici, l'adresse inventée jerome@exemple.fr).
  const comptesRefuses = new Set(); // NG-P4 : un compte que la maison n'autorise pas (lecteur refusé)
  const achats = ab.creerServiceAchatsBase({ lireConfiguration: configuration, ouvrirConnexion: ouvrir, estCompteAutorise: async (e) => comptesAssistant.includes(e), comptesEssai: ['jerome@exemple.fr'] });
  // PR A1 : un gestionnaire neuf relit le catalogue (la bascule fermer_voie_n8n est vue tout de suite, sans attendre 5 minutes).
  const fabriquerGestionnaire = () => pb.creerGestionnaireBasePorte({
    serviceAchats: achats,
    lireConfiguration: configuration,
    lireCleN8n: async () => cleN8n,
    verifierJeton: async (j) => ({ email: `${j}@exemple.fr`, email_verified: true, role: 'authenticated', espace_base: espace }),
    estCompteAutorise: async (e) => !comptesRefuses.has(e),
    ouvrirConnexion: ouvrir,
    stockage: {},
    originesParDefaut: () => [],
  });
  let g = fabriquerGestionnaire();
  const appel = async (methode, url, entetes = {}, corps) => {
    const h = Object.fromEntries(Object.entries(entetes).map(([k, v]) => [k.toLowerCase(), v]));
    const res = { statut: 0, e: {}, corps: '', status(s) { this.statut = s; return this; }, set(k, v) { if (typeof k === 'object') Object.assign(this.e, k); else this.e[k] = v; return this; }, send(b) { this.corps = b; }, end() {} };
    await g({ method: methode, originalUrl: url, headers: h, body: corps, get: (n) => h[n.toLowerCase()] }, res);
    let json = null;
    try { json = res.corps ? JSON.parse(res.corps) : null; } catch { json = null; }
    return { statut: res.statut, json, entetes: res.e };
  };
  const N = { 'X-Porte-Cle': cleN8n };
  const NAV = (u) => ({ Authorization: `Bearer ${u}` });
  const etat = async () => {
    const c = await pool.connect();
    try { return (await c.query("select current_user as u, coalesce(current_setting('app.espace_id', true), '') as e, coalesce(current_setting('app.utilisateur', true), '') as q")).rows[0]; } finally { c.release(); }
  };
  const propre = async () => { const x = await etat(); assert.equal(x.u, 'porte_fn'); assert.equal(x.e, ''); assert.equal(x.q, ''); };

  // Depuis le 26/12/2026 la porte refuse toute écriture de facture venue de n8n : les factures d'essai sont posées dans la base sous le même rôle et la même voie (robot_reflets, « n8n »),
  // avec les mêmes droits et les mêmes gardes qu'avant. Même forme de réponse qu'un appel de la porte.
  const enBaseN8n = async (methode, url, _entetes, corps) => {
    const acces = pb.creerAccesBase({ ouvrirConnexion: ouvrir });
    const valeur = (v) => (v !== null && typeof v === 'object' ? JSON.stringify(v) : v);
    try {
      return await acces.dansTransaction(await configuration(), { voie: 'n8n', utilisateur: 'n8n' }, false, async (cx) => {
        const rpc = url.match(/^\/rest\/v1\/rpc\/(\w+)/);
        if (rpc) {
          const cles = Object.keys(corps);
          await cx.interroger(`select public.${rpc[1]}(${cles.map((k, i) => `${k} => $${i + 1}`).join(', ')})`, cles.map((k) => valeur(corps[k])));
          return { statut: 200, json: null };
        }
        if (methode === 'PATCH') {
          const cles = Object.keys(corps);
          await cx.interroger(`update public.factures f set ${cles.map((k) => `${k} = r.${k}`).join(', ')} from jsonb_populate_record(null::public.factures, $1::jsonb) r where f.id = $2::uuid`, [JSON.stringify(corps), url.split('id=eq.')[1]]);
          return { statut: 204, json: null };
        }
        const faites = [];
        for (const ligne of [corps].flat()) {
          const cles = Object.keys(ligne).join(', ');
          faites.push(...(await cx.interroger(`insert into public.factures (${cles}) select ${cles} from jsonb_populate_record(null::public.factures, $1::jsonb) returning id`, [JSON.stringify(ligne)])).rows);
        }
        return { statut: 201, json: faites };
      });
    } catch (e) { return { statut: 400, json: { message: e.message, detail: e.detail } }; }
  };

  let idA = null;
  // ———————————————— Courrier PR 1 (054) : la voie du robot, par creerAccesBase (aucune entrée HTTP), contre la vraie base.
  await verifier('C1.1 robot_courrier : set local role robot_courrier, par où = robot:courrier ; C1.2 lecture des factures refusée (42501) ; la connexion revient propre', async () => {
    const acces = pb.creerAccesBase({ ouvrirConnexion: ouvrir });
    const robot = { voie: 'robot_courrier', utilisateur: pb.UTILISATEUR_ROBOT_COURRIER };
    const x = await acces.dansTransaction(await configuration(), robot, true, async (cx) => (await cx.interroger(
      "select current_user as u, current_setting('app.par_ou') as p, current_setting('app.utilisateur') as q, public.par_ou_courant() as pc")).rows[0]);
    assert.deepEqual(x, { u: 'robot_courrier', p: 'robot:courrier', q: 'robot:courrier', pc: 'robot:courrier' });
    await assert.rejects(acces.dansTransaction(await configuration(), robot, true, (cx) => cx.interroger('select id from public.factures limit 1')), (e) => e.code === '42501');
    await propre();
  });

  // ———————————————— Courrier PR 2 (055) : le dépôt d'un e-mail contre la vraie base, avec la voie du robot (données inventées, exemple.test).
  const cb = await import(pathToFileURL(path.join(RACINE_DEPOT, 'functions/src/base/courrier-base.js')));
  const fichiersCourrier = new Map();
  const stockageCourrier = {
    async ecrire(bucket, nom, contenu, { remplacer }) {
      const k = `${bucket}/${nom}`;
      if (!remplacer && fichiersCourrier.has(k)) { const { ErreurPorte } = await import(pathToFileURL(path.join(RACINE_DEPOT, 'functions/src/base/porte-requetes.js'))); throw new ErreurPorte(409, 'existe', 'existe'); }
      fichiersCourrier.set(k, contenu);
    },
    async lire(bucket, nom) { return fichiersCourrier.get(`${bucket}/${nom}`) ?? null; },
  };
  const courrier = cb.creerServiceCourrier({ ouvrirConnexion: ouvrir, lireConfiguration: configuration, lireModulesActifs: async () => ['achatsfactures', 'courrier'], stockage: stockageCourrier, bucket: 'reserve-essai' });
  const adminCourrier = (sql) => { const x = psql('plan', ['-At', '-c', sql]); if (x.status) throw new Error(x.stderr); return x.stdout.trim(); };
  const courrierEmail = (autre = {}) => ({
    messageId: '<essai-1@exemple.test>', objet: 'Facture (inventé)', expediteurBrut: 'Fournisseur Exemple <compta@exemple.test>', expediteurNom: 'Fournisseur Exemple',
    dateCourriel: '2026-12-01T09:00:00Z', recuLe: '2026-12-01T09:01:00Z', corps: 'Bonjour (inventé)', authentification: 'reussie', imapUid: 7, imapUidvalidity: 3,
    brut: Buffer.from('From: compta@exemple.test\r\n\r\nBonjour'), pieces: [], ...autre,
  });
  const PDF_ESSAI = Buffer.from('%PDF-1.7 essai');
  await verifier("C2.1 dépôt réel : e-mail et 2 pièces écrits par robot:courrier dans l'espace de la configuration ; rejoué : rien de plus ; même clé dans une autre boîte : une ligne de plus", async () => {
    adminCourrier("select set_config('app.espace_id', 'esp-a', false), set_config('app.utilisateur', 'alice@exemple.test', false); "
      + "insert into public.courrier_boites (code, adresse, nom_secret) values ('1', 'assistant-1@exemple.test', 'ESPA_COURRIER_IMAP_1'), ('2', 'assistant-2@exemple.test', 'ESPA_COURRIER_IMAP_2')");
    const piece = (n) => ({ nom: `facture-${n}.pdf`, type: 'application/pdf', contenu: PDF_ESSAI, taille: PDF_ESSAI.length });
    const a = await courrier.deposer('1', courrierEmail({ pieces: [piece(1), { ...piece(2), type: 'application/octet-stream' }] }));
    assert.equal(a.deja, false);
    assert.equal(a.pieces, 2);
    assert.equal(adminCourrier("select count(*) from public.courrier_courriels where espace_id = 'esp-a'"), '1');
    assert.equal(adminCourrier("select string_agg(rang || ':' || type_mime || ':' || (fichier_path ~ '^courrier/1/[0-9a-f]{64}/[12]$')::text, ',' order by rang) from public.courrier_pieces"), '1:application/pdf:true,2:application/pdf:true');
    assert.equal(adminCourrier("select string_agg(distinct cree_par || '/' || par_ou, ',') from public.courrier_courriels"), 'robot:courrier/robot:courrier');
    assert.equal(adminCourrier("select count(*) from public.journal_modifications where table_nom in ('courrier_courriels', 'courrier_pieces') and qui = 'robot:courrier'"), '3');
    const ecrits = fichiersCourrier.size;
    const b = await courrier.deposer('1', courrierEmail({ pieces: [piece(1), { ...piece(2), type: 'application/octet-stream' }] }));
    assert.equal(b.deja, true);
    assert.equal(adminCourrier('select count(*) from public.courrier_courriels'), '1');
    assert.equal(adminCourrier('select count(*) from public.courrier_pieces'), '2');
    assert.equal(fichiersCourrier.size, ecrits);
    await courrier.deposer('2', courrierEmail({ pieces: [piece(1), { ...piece(2), type: 'application/octet-stream' }] }));
    assert.equal(adminCourrier('select count(*) from public.courrier_courriels'), '2');
    await propre();
  });
  await verifier("C2.2 dépôt réel : textes trop longs coupés et déposés quand même, e-mail sans pièce gardé sans ligne de pièce, boîte inconnue refusée, corps coupé à 2 000", async () => {
    const r = await courrier.deposer('1', courrierEmail({ messageId: '<long@exemple.test>', objet: `${'o'.repeat(900)}\u0007`, corps: 'x'.repeat(5000), expediteurNom: 'n'.repeat(300) }));
    assert.equal(r.pieces, 0);
    assert.equal(adminCourrier("select char_length(objet) || '/' || char_length(corps_texte) || '/' || corps_coupe || '/' || char_length(expediteur_nom) from public.courrier_courriels where cle_type = 'message_id' and objet like 'ooo%'"), '500/2000/true/200');
    assert.equal(adminCourrier("select count(*) from public.v_courrier_sans_piece_mois"), '1');
    await assert.rejects(courrier.deposer('9', courrierEmail({ messageId: '<inconnue@exemple.test>' })), (e) => e.statut === 404);
    await propre();
  });
  await verifier("C2.3 le robot ne lit pas les pièces ni les étiquettes et n'écrit ni boîtes ni étiquettes ; la porte (écran) ne peut écrire aucune table Courrier", async () => {
    const acces = pb.creerAccesBase({ ouvrirConnexion: ouvrir });
    const robot = { voie: 'robot_courrier', utilisateur: pb.UTILISATEUR_ROBOT_COURRIER };
    for (const sql of ['select 1 from public.courrier_pieces limit 1', "insert into public.courrier_boites (code, adresse, nom_secret) values ('z', 'z@exemple.test', 'ESPA_COURRIER_IMAP_Z')",
      'update public.courrier_courriels set objet = objet']) {
      await assert.rejects(acces.dansTransaction(await configuration(), robot, false, (cx) => cx.interroger(sql)), (e) => e.code === '42501', sql);
    }
    const nav = { voie: 'navigateur', utilisateur: 'lea@exemple.fr' };
    await assert.rejects(acces.dansTransaction(await configuration(), nav, false, (cx) => cx.interroger("insert into public.courrier_courriels (boite_id, cle_unicite, cle_type, recu_le) select id, repeat('a', 64), 'message_id', now() from public.courrier_boites limit 1")), (e) => e.code === '42501');
    await propre();
  });

  // ———————————————— Courrier PR 3 (056) : propositions, tri, règles, justesse contre la vraie base, avec DEUX connexions réelles (concurrence).
  const ca = await import(pathToFileURL(path.join(RACINE_DEPOT, 'functions/src/base/courrier-actions.js')));
  const pool2 = new pg.Pool({ host: racine, port, user: 'porte_fn', database: 'plan', max: 4, types: creerTypes(pg.types) });
  const ouvrir2 = async () => { const c = await pool2.connect(); return { interroger: (s, v) => (v?.length ? c.query(s, v) : c.query(s)), liberer: (x) => c.release(x ? true : undefined) }; };
  const MODULES_C3 = ['achatsfactures', 'courrier'];
  const courrier3 = cb.creerServiceCourrier({ ouvrirConnexion: ouvrir, lireConfiguration: configuration, lireModulesActifs: async () => MODULES_C3, stockage: stockageCourrier, bucket: 'reserve-essai' });
  // PR 4 : un tri Facture ou BL appelle la porte d'Achats ; les essais de la PR 3 n'ont PAS de fichier à recopier (stockage vide : le rangement échoue et le tri est gardé, ce qu'ils vérifient d'autres façons).
  const stockageVide = { async lire() { return null; }, async ecrire() { throw new Error('stockage vide'); } };
  const actions3 = ca.creerServiceCourrierActions({ lireConfiguration: configuration, ouvrirConnexion: ouvrir2, lireModulesActifs: async () => MODULES_C3, stockage: stockageVide });
  const ecran3 = { voie: 'navigateur', email: 'lea@exemple.fr' };
  const trier3 = (piece_id, etiquette, tri_vu = null, email = 'lea@exemple.fr') => actions3.executer({ voie: 'navigateur', email }, { action: 'courrier_trier', piece_id, etiquette, tri_vu });
  const pdf3 = (n) => ({ nom: `c3-${n}.pdf`, type: 'application/pdf', contenu: PDF_ESSAI, taille: PDF_ESSAI.length });
  const pieceDe = (objet) => adminCourrier(`select p.id from public.courrier_pieces p join public.courrier_courriels c on c.id = p.courriel_id where c.objet = '${objet}' order by p.rang limit 1`);
  let regle1 = null; let numFA = 0;
  await verifier("C3.1 règles réelles : deux ajouts au même instant (deux connexions) = deux numéros différents ; texte déjà pris refusé ; numéros d'un autre espace indépendants", async () => {
    adminCourrier("select public.courrier_preparer_espace('esp-a'); select public.courrier_preparer_espace('esp-b')");
    const [x, y] = await Promise.all([actions3.executer(ecran3, { action: 'courrier_ajouter_regle', debut_objet: 'FA-', etiquette: 'facture' }), actions3.executer(ecran3, { action: 'courrier_ajouter_regle', debut_objet: 'BL', etiquette: 'bl' })]);
    assert.deepEqual([x.numero, y.numero].sort(), [1, 2]);
    regle1 = x.numero === 1 ? x.regle_id : y.regle_id; numFA = x.numero;   // lequel des deux ajouts simultanés passe en premier n'est pas fixé
    await assert.rejects(actions3.executer(ecran3, { action: 'courrier_ajouter_regle', debut_objet: 'fa-', etiquette: 'bl' }), (e) => e.statut === 409 && e.code === 'regle_existe');
    await assert.rejects(actions3.executer(ecran3, { action: 'courrier_ajouter_regle', debut_objet: ' F ', etiquette: 'bl' }), (e) => e.code === 'texte_trop_court');
    espace = 'esp-b';
    try {
      const b = await actions3.executer(ecran3, { action: 'courrier_ajouter_regle', debut_objet: 'FA-', etiquette: 'facture' });
      assert.equal(b.numero, 1, 'l\'espace B a sa propre suite');
    } finally { espace = 'esp-a'; }
    assert.equal(adminCourrier("select count(*) from public.courrier_regles where espace_id = 'esp-a'"), '2');
    assert.equal(adminCourrier("select string_agg(distinct cree_par || '/' || par_ou, ',') from public.courrier_regles where espace_id = 'esp-a'"), 'lea@exemple.fr/ecran');
    await propre();
  });
  await verifier("C3.2 dépôt réel : la proposition de chaque pièce est écrite par robot:courrier (règle n° 1 = Facture) ; un objet sans règle : « pas de proposition »", async () => {
    await courrier3.deposer('1', courrierEmail({ messageId: '<c3-a@exemple.test>', objet: 'TR : FA-2026-118', pieces: [pdf3(1), pdf3(2)] }));
    await courrier3.deposer('1', courrierEmail({ messageId: '<c3-b@exemple.test>', objet: 'Bonjour C3', pieces: [pdf3(3)] }));
    assert.equal(adminCourrier("select string_agg(x.proposition || '/' || r.numero || '/' || x.cree_par || '/' || x.par_ou, ',') from public.courrier_propositions x join public.courrier_regles r on r.id = x.regle_id where x.espace_id = 'esp-a' and x.regle_id is not null"), `facture/${numFA}/robot:courrier/robot:courrier,facture/${numFA}/robot:courrier/robot:courrier`);
    assert.equal(adminCourrier("select count(*) from public.courrier_propositions x join public.courrier_pieces p on p.id = x.piece_id join public.courrier_courriels c on c.id = p.courriel_id where c.objet = 'Bonjour C3' and x.proposition is null and x.regle_id is null"), '1');
    assert.equal(adminCourrier("select proposition from public.v_courrier where objet = 'TR : FA-2026-118' order by rang limit 1"), 'facture');
    await propre();
  });
  await verifier("C3.3 deux tris au même instant sur la même pièce (deux connexions réelles) : un seul passe, l'autre reçoit « déjà triée » ; justesse écrite ; jamais Facture ET BL", async () => {
    const piece = pieceDe('TR : FA-2026-118');
    const r = await Promise.allSettled([trier3(piece, 'facture'), trier3(piece, 'bl', null, 'max@exemple.fr')]);
    assert.equal(r.filter((x) => x.status === 'fulfilled').length, 1);
    const ko = r.find((x) => x.status === 'rejected');
    assert.deepEqual([ko.reason.statut, ko.reason.code], [409, 'deja_trie']);
    assert.equal(adminCourrier(`select count(*) from public.courrier_tris where piece_id = '${piece}'`), '1');
    const gagnant = adminCourrier(`select etiquette || '/' || etiquette_proposee || '/' || juste || '/' || (select numero from public.courrier_regles where id = regle_id) from public.courrier_tris where piece_id = '${piece}'`);
    assert.match(gagnant, new RegExp(`^(facture/facture/true/${numFA}|bl/facture/false/${numFA})$`));
    // un tri_vu périmé est refusé ; le bon tri_vu permet la correction (nouvelle ligne, le dernier fait foi)
    const premier = adminCourrier(`select id from public.courrier_tris where piece_id = '${piece}'`);
    await assert.rejects(trier3(piece, 'sans_suite', '00000000-0000-4000-8000-0000000000aa'), (e) => e.code === 'deja_trie');
    await trier3(piece, 'sans_suite', premier);
    assert.equal(adminCourrier(`select count(*) from public.courrier_tris where piece_id = '${piece}'`), '2');
    assert.equal(adminCourrier(`select tri_etiquette from public.v_courrier where piece_id = '${piece}'`), 'sans_suite');
    await propre();
  });
  await verifier("C3.4 une règle ajoutée recalcule les pièces NON triées (nouvelle ligne), pas les triées (figées) ; une règle retirée aussi ; les triées gardent leur proposition", async () => {
    const libre = pieceDe('Bonjour C3');
    const avant = Number(adminCourrier(`select count(*) from public.courrier_propositions where piece_id = '${libre}'`));
    const triee = pieceDe('TR : FA-2026-118');
    const avantTriee = Number(adminCourrier(`select count(*) from public.courrier_propositions where piece_id = '${triee}'`));
    const r = await actions3.executer(ecran3, { action: 'courrier_ajouter_regle', debut_objet: 'Bonjour', etiquette: 'sans_suite' });
    assert.equal(r.numero, 3);
    assert.equal(adminCourrier(`select count(*) from public.courrier_propositions where piece_id = '${libre}'`), String(avant + 1));
    assert.equal(adminCourrier(`select proposition from public.v_courrier where piece_id = '${libre}'`), 'sans_suite');
    assert.equal(adminCourrier(`select count(*) from public.courrier_propositions where piece_id = '${triee}'`), String(avantTriee), 'la pièce triée est figée');
    await actions3.executer(ecran3, { action: 'courrier_retirer_regle', regle_id: r.regle_id });
    assert.equal(adminCourrier(`select count(*) from public.courrier_propositions where piece_id = '${libre}'`), String(avant + 2));
    assert.equal(adminCourrier(`select coalesce(proposition, 'aucune') from public.v_courrier where piece_id = '${libre}'`), 'aucune');
    await assert.rejects(actions3.executer(ecran3, { action: 'courrier_retirer_regle', regle_id: r.regle_id }), (e) => e.code === 'regle_deja_retiree');
    assert.equal(adminCourrier(`select count(*) from public.courrier_regles where id = '${r.regle_id}'`), '1', 'la règle retirée reste dans la base');
    assert.equal(adminCourrier("select count(*) from public.v_courrier_regles_etat v join public.courrier_regles r on r.id = v.regle_id where r.espace_id = 'esp-a'"), '2');
    await propre();
  });
  await verifier("C3.5 un tri et un recalcul au même instant : le tri est toujours jugé contre la dernière proposition écrite AVANT lui ; après lui, la proposition est figée", async () => {
    await courrier3.deposer('1', courrierEmail({ messageId: '<c3-c@exemple.test>', objet: 'FA-C3-5', pieces: [pdf3(5)] }));
    const piece = pieceDe('FA-C3-5');
    const [t, a] = await Promise.all([trier3(piece, 'facture'), actions3.executer(ecran3, { action: 'courrier_ajouter_regle', debut_objet: 'FA-C3', etiquette: 'bl' })]);
    assert.ok(t.ok && a.ok);
    assert.equal(adminCourrier(`select (t.proposition_id = (select x.id from public.courrier_propositions x where x.piece_id = t.piece_id order by x.ordre desc limit 1))::text from public.courrier_tris t where t.piece_id = '${piece}'`), 'true', 'le tri est jugé contre la DERNIÈRE proposition de la pièce');
    assert.equal(adminCourrier(`select count(*) from public.courrier_propositions x where x.piece_id = '${piece}' and x.ordre > (select p.ordre from public.courrier_propositions p where p.id = (select t.proposition_id from public.courrier_tris t where t.piece_id = '${piece}'))`), '0', 'aucune proposition après celle contre laquelle le tri a été jugé');
    await propre();
  });
  await verifier("C3.9 le motif du « Sans suite » (188) : M.2 gardé avec le tri et relu dans v_courrier ; M.3 sans motif, rien de changé ; M.6 avec « Facture », refusé, aucun tri écrit", async () => {
    await courrier3.deposer('1', courrierEmail({ messageId: '<c3-motif@exemple.test>', objet: 'Motif C3', pieces: [pdf3(9)] }));
    const piece = pieceDe('Motif C3');
    const avecMotif = (etiquette, motif, tri_vu = null) => actions3.executer(ecran3, { action: 'courrier_trier', piece_id: piece, etiquette, motif, tri_vu });
    const nb = () => adminCourrier(`select count(*) from public.courrier_tris where piece_id = '${piece}'`);
    await assert.rejects(avecMotif('facture', 'Pourquoi'), (e) => e.statut === 400 && e.code === 'motif_hors_sans_suite');
    assert.equal(nb(), '0', 'M.6 : aucun tri écrit');
    const r = await avecMotif('sans_suite', ' Ce n’est pas une facture : c’est un relevé de compte. ');
    assert.equal(r.motif, 'Ce n’est pas une facture : c’est un relevé de compte.');
    assert.equal(adminCourrier(`select tri_motif from public.v_courrier where piece_id = '${piece}'`), r.motif, 'M.2');
    const r2 = await trier3(piece, 'sans_suite', r.tri_id);
    assert.equal(Object.hasOwn(r2, 'motif'), false, 'M.3');
    assert.equal(adminCourrier(`select coalesce(tri_motif, 'vide') from public.v_courrier where piece_id = '${piece}'`), 'vide', 'M.3');
    assert.equal(adminCourrier(`select string_agg(coalesce(motif, '-'), '|' order by ordre) from public.courrier_tris where piece_id = '${piece}'`), `${r.motif}|-`, 'M.2 : l’ancien tri garde sa phrase');
  });
  await verifier("C3.6 les voies refusées : n8n et assistants avant la base (aucune ligne écrite) ; le rôle robot_courrier n'écrit ni tri, ni règle, ni journal, ni étiquette, ne lit ni propositions ni tris", async () => {
    const piece = pieceDe('Bonjour C3');
    const avant = adminCourrier('select (select count(*) from public.courrier_tris) || \'/\' || (select count(*) from public.courrier_regles)');
    for (const voie of ['n8n', 'assistant', 'assistant_claude', 'assistant_chatgpt', 'robot_courrier']) {
      await assert.rejects(actions3.executer({ voie, email: 'lea@exemple.fr' }, { action: 'courrier_trier', piece_id: piece, etiquette: 'sans_suite' }), (e) => e.code === 'voie_refusee', voie);
    }
    assert.equal(adminCourrier('select (select count(*) from public.courrier_tris) || \'/\' || (select count(*) from public.courrier_regles)'), avant);
    const acces = pb.creerAccesBase({ ouvrirConnexion: ouvrir });
    const robot = { voie: 'robot_courrier', utilisateur: pb.UTILISATEUR_ROBOT_COURRIER };
    for (const sql of ['select 1 from public.courrier_tris limit 1', 'select 1 from public.courrier_propositions limit 1', 'select 1 from public.v_courrier limit 1',
      "insert into public.courrier_etiquettes (code, nom_affiche, module_cible, rang) values ('x', 'X', 'courrier', 9)", "insert into public.courrier_regles (numero, debut_objet, debut_objet_compare, etiquette) values (50, 'zz', 'zz', 'bl')",
      'insert into public.courrier_regles_journal (regle_id, geste) select id, \'retiree\' from public.courrier_regles limit 1', 'update public.courrier_propositions set cree_le = cree_le']) {
      await assert.rejects(acces.dansTransaction(await configuration(), robot, false, (cx) => cx.interroger(sql)), (e) => e.code === '42501', sql);
    }
    // lecture permise au robot : règles, journal, étiquettes
    for (const sql of ['select 1 from public.courrier_regles limit 1', 'select 1 from public.courrier_regles_journal limit 1', 'select 1 from public.courrier_etiquettes limit 1']) {
      await acces.dansTransaction(await configuration(), robot, true, (cx) => cx.interroger(sql));
    }
    // l'écran (rôle porte) : aucune écriture d'étiquette, aucune mise à jour d'un tri
    const nav = { voie: 'navigateur', utilisateur: 'lea@exemple.fr' };
    for (const sql of ["insert into public.courrier_etiquettes (code, nom_affiche, module_cible, rang) values ('x', 'X', 'courrier', 9)", 'update public.courrier_tris set cree_le = cree_le', 'delete from public.courrier_regles']) {
      await assert.rejects(acces.dansTransaction(await configuration(), nav, false, (cx) => cx.interroger(sql)), (e) => e.code === '42501', sql);
    }
    await propre();
  });
  await verifier("C3.7 /action : la route sert le Courrier pour l'écran, n8n est refusé (403) avant la base ; les actions des Achats répondent comme avant", async () => {
    const piece = pieceDe('Bonjour C3');
    g = pb.creerGestionnaireBasePorte({
      serviceAchats: achats, serviceCourrier: actions3, lireConfiguration: configuration, lireCleN8n: async () => cleN8n,
      verifierJeton: async (j) => ({ email: `${j}@exemple.fr`, email_verified: true, role: 'authenticated', espace_base: espace }),
      estCompteAutorise: async (e) => !comptesRefuses.has(e), ouvrirConnexion: ouvrir, stockage: {}, originesParDefaut: () => [],
    });
    try {
      const avant = adminCourrier('select count(*) from public.courrier_tris');
      assert.equal((await appel('POST', '/action/courrier_trier', N, { piece_id: piece, etiquette: 'sans_suite' })).statut, 403);
      assert.equal(adminCourrier('select count(*) from public.courrier_tris'), avant);
      const r = await appel('POST', '/action/courrier_trier', NAV('lea'), { piece_id: piece, etiquette: 'sans_suite' });
      assert.equal(r.statut, 200, JSON.stringify(r.json));
      assert.equal(r.json.ok, true);
      assert.equal(adminCourrier(`select cree_par || '/' || par_ou from public.courrier_tris where piece_id = '${piece}'`), 'lea@exemple.fr/ecran');
      assert.equal((await appel('POST', '/action/courrier_regler_etiquettes', NAV('lea'), {})).statut, 404);
      assert.equal((await appel('GET', '/rest/v1/courrier_tris?limit=1', NAV('lea'))).statut, 403, 'jamais la table en direct pour l\'écran');
      assert.equal((await appel('GET', '/rest/v1/v_courrier?select=piece_id,proposition&limit=1', NAV('lea'))).statut, 200);
    } finally { g = fabriquerGestionnaire(); }
    await propre();
  });

  await verifier("C3.8 un dépôt et un ajout de règle au même instant (deux connexions réelles) : la pièce déposée a TOUJOURS la proposition de la règle ajoutée (verrou d'espace partagé / exclusif)", async () => {
    for (let n = 0; n < 6; n += 1) {
      const texte = `CONC${n}-`;
      const [, r] = await Promise.all([
        courrier3.deposer('1', courrierEmail({ messageId: `<c3-conc-${n}@exemple.test>`, objet: `${texte}X`, pieces: [pdf3(100 + n)] })),
        actions3.executer(ecran3, { action: 'courrier_ajouter_regle', debut_objet: texte, etiquette: 'sans_suite' }),
      ]);
      const piece = pieceDe(`${texte}X`);
      assert.equal(adminCourrier(`select proposition || '/' || (select numero from public.courrier_regles where id = regle_id) from public.courrier_propositions where piece_id = '${piece}' order by ordre desc limit 1`), `sans_suite/${r.numero}`, `essai ${n}`);
    }
    await propre();
  });
  // ———————————————— Courrier PR 4 (057) : le pont vers Achats contre la vraie base (rôle porte réel, deux connexions réelles pour la concurrence).
  const ac = { panne: false };
  const stockage4 = {   // la forme du vrai stockage : lire → { contenu, contentType } ou null ; ecrire sans remplacer → 409 si le chemin existe
    async lire(bucket, nom) { if (ac.panne) return null; const c = fichiersCourrier.get(`${bucket}/${nom}`); return c ? { contenu: c, contentType: 'application/pdf' } : null; },
    async ecrire(bucket, nom, contenu, opts) { return stockageCourrier.ecrire(bucket, nom, contenu, opts); },
  };
  const actions4 = ca.creerServiceCourrierActions({ lireConfiguration: configuration, ouvrirConnexion: ouvrir2, lireModulesActifs: async () => MODULES_C3, stockage: stockage4 });
  const agir4 = (action, corps, email = 'lea@exemple.fr') => actions4.executer({ voie: 'navigateur', email }, { action, ...corps });
  const deposer4 = async (objet, n) => { await courrier3.deposer('1', courrierEmail({ messageId: `<c4-${n}@exemple.test>`, objet, pieces: [pdf3(200 + n)] })); return pieceDe(objet); };
  const ids4 = (piece) => adminCourrier(`select courriel_id || '/' || id from public.courrier_pieces where id = '${piece}'`);
  await verifier("C4.1 Facture : un scan « courriel:courrier » (lecture non branchée) et sa fiche « À valider », la pièce recopiée dans `factures`, le rangement écrit et lu par v_courrier ; ré-essai refusé", async () => {
    const piece = await deposer4('C4 facture', 1);
    const r = await agir4('courrier_trier', { piece_id: piece, etiquette: 'facture' });
    assert.equal(r.rangement.ok, true, JSON.stringify(r));
    const ref = ids4(piece);
    assert.equal(adminCourrier(`select count(*) from public.factures_scans where source_nom = 'courriel:courrier' and source_ref = '${ref}' and extraction_erreur = 'lecture non branchée' and facture_id is not null and email_expediteur is null`), '1');
    assert.equal(adminCourrier(`select f.statut from public.factures f join public.factures_scans s on s.facture_id = f.id where s.source_ref = '${ref}'`), 'a_valider');
    assert.equal(adminCourrier(`select cree_par || '/' || par_ou from public.factures_scans where source_ref = '${ref}'`), 'lea@exemple.fr/ecran');
    // R1 (104) : la facture arrivée par le Courrier a reçu ses deux cases attendues, dans la même transaction (déclencheur « arrivee », au nom de la personne qui trie).
    assert.equal(adminCourrier(`select count(*) || '/' || string_agg(distinct p.declencheur || ':' || p.par_ou || ':' || p.cree_par || ':' || coalesce(p.valeur_proposee, '-'), ',') from public.propositions_ia p join public.factures_scans s on s.facture_id::text = p.objet_cle where s.source_ref = '${ref}'`), '2/arrivee:ecran:lea@exemple.fr:-');
    assert.ok(fichiersCourrier.has(`reserve-essai/factures/courrier/${ref}`), 'copie dans le dossier factures');
    assert.equal(adminCourrier(`select rangement_texte_court || '/' || a_valider || '/' || (rangement_lien_cible like 'achatsfactures/examiner/%') from public.v_courrier where piece_id = '${piece}'`), 'Rangé dans Factures/false/true');
    await assert.rejects(agir4('courrier_trier', { piece_id: piece, etiquette: 'bl' }), (e) => e.code === 'deja_rangee_facture');
    await propre();
  });
  await verifier("C4.2 BL : une ligne dans achats_bl_recus, aucun scan, « Rangé comme BL » sans lien", async () => {
    const piece = await deposer4('C4 bl', 2);
    const r = await agir4('courrier_trier', { piece_id: piece, etiquette: 'bl' });
    assert.equal(r.rangement.texte, 'Rangé comme BL');
    const ref = ids4(piece);
    assert.equal(adminCourrier(`select count(*) from public.achats_bl_recus where source_ref = '${ref}'`), '1');
    assert.equal(adminCourrier(`select count(*) from public.factures_scans where source_ref = '${ref}'`), '0');
    assert.equal(adminCourrier(`select coalesce(rangement_lien_cible, 'aucun') from public.v_courrier where piece_id = '${piece}'`), 'aucun');
    await assert.rejects(agir4('courrier_trier', { piece_id: piece, etiquette: 'facture' }), (e) => e.code === 'deja_rangee_bl');
    await propre();
  });
  await verifier("C4.2 bis le MÊME fichier dans deux e-mails, rangé comme BL au même instant (deux connexions réelles) : une seule ligne dans achats_bl_recus, l'autre répond « Déjà dans les bons »", async () => {
    const stockageMeme = { ...stockage4, async memeContenu(bucket, prefixe, contenu) {
      return [...fichiersCourrier].filter(([k, v]) => k.startsWith(`${bucket}/${prefixe}`) && v.equals(contenu)).map(([k]) => k.slice(bucket.length + 1));
    } };
    const actionsMeme = ca.creerServiceCourrierActions({ lireConfiguration: configuration, ouvrirConnexion: ouvrir2, lireModulesActifs: async () => MODULES_C3, stockage: stockageMeme });
    const contenu = Buffer.from('%PDF-1.7 bon C4 meme fichier (inventé)');   // à part : les autres pièces d'essai ont toutes le même contenu
    const pieces = [];
    for (const n of [1, 2]) {
      await courrier3.deposer('1', courrierEmail({ messageId: `<c4-meme-${n}@exemple.test>`, objet: `C4 meme ${n}`, pieces: [{ nom: 'bon.pdf', type: 'application/pdf', contenu, taille: contenu.length }] }));
      pieces.push(pieceDe(`C4 meme ${n}`));
    }
    const avant = adminCourrier('select count(*) from public.achats_bl_recus');
    const rs = await Promise.all(pieces.map((piece_id) => actionsMeme.executer({ voie: 'navigateur', email: 'lea@exemple.fr' }, { action: 'courrier_trier', piece_id, etiquette: 'bl' })));
    assert.deepEqual(rs.map((r) => r.rangement.texte).sort(), ['Déjà dans les bons : rien n’a été créé en double', 'Rangé comme BL']);
    assert.equal(rs[0].rangement.id, rs[1].rangement.id);
    assert.equal(Number(adminCourrier('select count(*) from public.achats_bl_recus')), Number(avant) + 1);
    await propre();
  });
  await verifier("C4.3 Achats échoue (fichier introuvable) : le tri est gardé, le rangement porte l'erreur (v_courrier : à valider) ; « Réessayer » au même instant qu'un nouveau tri (deux connexions) : UN seul gagne, jamais de scan sans rangement", async () => {
    const piece = await deposer4('C4 reessai', 3);
    ac.panne = true;
    const r = await agir4('courrier_trier', { piece_id: piece, etiquette: 'facture' });
    ac.panne = false;
    assert.equal(r.rangement.ok, false);
    assert.equal(adminCourrier(`select a_valider || '/' || (rangement_erreur is not null) from public.v_courrier where piece_id = '${piece}'`), 'true/true');
    const ref = ids4(piece);
    assert.equal(adminCourrier(`select count(*) from public.factures_scans where source_ref = '${ref}'`), '0');
    const issues = await Promise.allSettled([agir4('courrier_reessayer_rangement', { tri_id: r.tri_id }), agir4('courrier_trier', { piece_id: piece, etiquette: 'sans_suite', tri_vu: r.tri_id }, 'max@exemple.fr')]);
    assert.equal(issues.filter((i) => i.status === 'fulfilled').length, 1, JSON.stringify(issues.map((i) => i.status)));
    const perdu = issues.find((i) => i.status === 'rejected').reason;
    assert.equal(perdu.statut, 409);
    const scans = adminCourrier(`select count(*) from public.factures_scans where source_ref = '${ref}'`);
    const gagneReessai = issues[0].status === 'fulfilled';
    assert.equal(scans, gagneReessai ? '1' : '0');
    assert.equal(adminCourrier(`select count(*) from public.courrier_rangements x join public.courrier_tris t on t.id = x.tri_id where t.piece_id = '${piece}' and x.erreur is null`), gagneReessai ? '1' : '0');
    await propre();
  });
  await verifier("C4.4 deux « Réessayer » au même instant (deux connexions) : un seul scan, un seul rangement réussi, l'autre est refusé (« triée par quelqu'un d'autre »)", async () => {
    const piece = await deposer4('C4 double', 4);
    ac.panne = true;
    const r = await agir4('courrier_trier', { piece_id: piece, etiquette: 'facture' });
    ac.panne = false;
    const issues = await Promise.allSettled([agir4('courrier_reessayer_rangement', { tri_id: r.tri_id }), agir4('courrier_reessayer_rangement', { tri_id: r.tri_id }, 'max@exemple.fr')]);
    assert.equal(issues.filter((i) => i.status === 'fulfilled').length, 1);
    assert.equal(issues.find((i) => i.status === 'rejected').reason.code, 'deja_trie');
    assert.equal(adminCourrier(`select count(*) from public.factures_scans where source_ref = '${ids4(piece)}'`), '1');
    await propre();
  });
  await verifier("C4.5 l'export (lecture seule, vraie base) : une ligne par pièce avec son rangement, toutes les règles et leur journal ; la porte ne peut ni modifier ni effacer un rangement ou un scan", async () => {
    const x = await agir4('courrier_exporter', {});
    assert.ok(x.pieces.length >= 4 && x.regles.length >= 1 && x.coupe.pieces === false);
    assert.ok(x.pieces.some((p) => p.rangement?.etat === 'range') && x.pieces.some((p) => p.rangement?.etat === 'echec' || p.rangement === null));
    const acces = pb.creerAccesBase({ ouvrirConnexion: ouvrir });
    const nav = { voie: 'navigateur', utilisateur: 'lea@exemple.fr' };
    for (const sql of ['update public.courrier_rangements set texte = texte', 'delete from public.courrier_rangements', 'update public.factures_scans set facture_id = facture_id', 'delete from public.factures_scans',
      'update public.achats_bl_recus set nom_fichier = nom_fichier', 'delete from public.achats_bl_recus']) {
      await assert.rejects(acces.dansTransaction(await configuration(), nav, false, (cx) => cx.interroger(sql)), (e) => e.code === '42501' || e.code === 'P0001', sql);
    }
    const robot = { voie: 'robot_courrier', utilisateur: pb.UTILISATEUR_ROBOT_COURRIER };
    for (const sql of ['select 1 from public.courrier_rangements limit 1', 'select 1 from public.achats_bl_recus limit 1', 'select 1 from public.factures_scans limit 1']) {
      await assert.rejects(acces.dansTransaction(await configuration(), robot, false, (cx) => cx.interroger(sql)), (e) => e.code === '42501', sql);
    }
    await propre();
  });
  await verifier('1 n8n écrit deux chantiers (rôle robot_reflets, espace de la configuration), valeur piégée stockée telle quelle', async () => {
    const r1 = await appel('POST', '/rest/v1/chantiers?select=id,nom,code,espace_id', { ...N, Prefer: 'return=representation' }, [{ nom: 'Chantier A', code: 'A1' }, { nom: "O'Brien; drop table chantiers;--", code: 'A2' }]);
    assert.equal(r1.statut, 201, JSON.stringify(r1.json));
    assert.equal(r1.json.length, 2);
    assert.ok(r1.json.every((l) => l.espace_id === 'esp-a'));
    idA = r1.json[0].id;
  });
  await verifier('2 après la transaction, la connexion réutilisée ne garde ni rôle, ni espace, ni personne', propre);
  await verifier('3 doublon ignoré (SAVEPOINT) avec resolution=ignore-duplicates ; sans elle → 409', async () => {
    const r1 = await appel('POST', '/rest/v1/chantiers?on_conflict=code&select=id', { ...N, Prefer: 'resolution=ignore-duplicates,return=representation' }, [{ nom: 'x', code: 'A1' }, { nom: 'Chantier A3', code: 'A3' }]);
    assert.equal(r1.statut, 201, JSON.stringify(r1.json));
    assert.equal(r1.json.length, 1);
    assert.equal((await appel('POST', '/rest/v1/chantiers', N, { nom: 'x', code: 'A1' })).statut, 409);
  });
  await verifier('4 un espace_id forcé dans le corps est ignoré : la base range la ligne dans l\'espace de la configuration', async () => {
    const r1 = await appel('POST', '/rest/v1/chantiers?select=espace_id', { ...N, Prefer: 'return=representation' }, { nom: 'pirate', code: 'P1', espace_id: 'esp-b' });
    assert.equal(r1.statut, 201, JSON.stringify(r1.json));
    assert.deepEqual(r1.json, [{ espace_id: 'esp-a' }]);
  });
  await verifier('5 navigateur : lecture avec count=exact → Content-Range ; filtres in / ilike / is', async () => {
    const r1 = await appel('GET', '/rest/v1/chantiers?select=id,nom,code&order=code.asc&limit=2&offset=0', { ...NAV('lea'), Prefer: 'count=exact' });
    assert.equal(r1.statut, 200, JSON.stringify(r1.json));
    assert.equal(r1.entetes['Content-Range'], '0-1/4');
    const r2 = await appel('GET', '/rest/v1/chantiers?select=code&code=in.(A1,"A3")&nom=ilike.*chantier*&order=code.desc', NAV('lea'));
    assert.deepEqual(r2.json, [{ code: 'A3' }, { code: 'A1' }]);
  });
  await verifier('6 navigateur : favoris_os, tickets_n8n, journal_modifications refusés (liste blanche) ; table inconnue 404 ; colonne inconnue 400', async () => {
    for (const t of ['favoris_os', 'tickets_n8n', 'journal_modifications']) assert.equal((await appel('GET', `/rest/v1/${t}?limit=1`, NAV('lea'))).statut, 403, t);
    assert.equal((await appel('GET', '/rest/v1/pg_authid', N)).statut, 404);
    assert.equal((await appel('GET', '/rest/v1/chantiers?select=mot_de_passe', NAV('lea'))).statut, 400);
  });
  await verifier('7 navigateur : les 3 fonctions permises répondent (catalogue des fonctions réel), une autre est refusée', async () => {
    assert.equal((await appel('POST', '/rest/v1/rpc/lister_favoris_os', NAV('lea'), {})).statut, 200);
    const t = await appel('POST', '/rest/v1/rpc/demander_ticket_n8n', NAV('lea'), { p_usage: 'actions' });
    assert.equal(t.statut, 200, JSON.stringify(t.json));
    assert.ok(t.json !== null && t.json !== '', 'un ticket est rendu');
    assert.equal((await appel('POST', '/rest/v1/rpc/consommer_ticket', NAV('lea'), { p_ticket: 'x', p_usage: 'actions' })).statut, 403);
  });
  await verifier('8 n8n : fonction d\'installation refusée ; PATCH puis lecture en objet unique ; par où = n8n posé par la base', async () => {
    assert.equal((await appel('POST', '/rest/v1/rpc/poser_socle', N, {})).statut, 403);
    // « par_ou » envoyé par la requête : ignoré ; la base écrit la voie posée par la porte (app.par_ou = n8n, migration 012).
    const p = await appel('PATCH', `/rest/v1/chantiers?id=eq.${idA}&select=nom`, { ...N, Prefer: 'return=representation' }, { nom: 'Chantier A bis', par_ou: 'ecran' });
    assert.equal(p.statut, 200, JSON.stringify(p.json));
    const o = await appel('GET', `/rest/v1/chantiers?select=nom,par_ou&id=eq.${idA}`, { ...N, Accept: 'application/vnd.pgrst.object+json' });
    assert.deepEqual(o.json, { nom: 'Chantier A bis', par_ou: 'n8n' });
  });
  await verifier('9 navigateur : POST d\'une table refusé', async () => {
    assert.equal((await appel('POST', '/rest/v1/chantiers', NAV('lea'), { nom: 'x', code: 'Z' })).statut, 403);
  });

  // ———————————————— PR A6 : archiver et désarchiver par la porte (une porte par action), qui = e-mail vérifié, par où = la voie
  const admin = (sql) => { const x = psql('plan', ['-t', '-A', '-F', '|', '-c', sql]); if (x.status) throw new Error(x.stderr); return x.stdout.trim(); };
  const traces = (id) => admin(`select coalesce(i.archive_par, '') || '|' || coalesce(i.par_ou, '') || '|' || (i.archive_le is not null)::text from public.factures_identite i where i.id = '${id}'`);
  const journalArchivage = (id) => admin(`select string_agg(action || ':' || qui, ',' order by id) from public.journal_modifications where enregistrement_id = '${id}' and table_nom = 'factures'`);
  let fRefusee = null;
  let fAValider = null;
  await verifier('A6-0 préparation : n8n ajoute deux factures (vue factures) puis en refuse une (décision avec la personne)', async () => {
    const r1 = await enBaseN8n('POST', '/rest/v1/factures?select=id', { ...N, Prefer: 'return=representation' }, ['A6-1', 'A6-2'].map((numero) => ({ fournisseur: 'Fournisseur A6', numero, date_facture: '2026-11-02', montant_ht: 100, montant_tva: 20, montant_ttc: 120, extraction: { numero, fournisseur: { siren: '770000006' } } })));
    assert.equal(r1.statut, 201, JSON.stringify(r1.json));
    [fRefusee, fAValider] = r1.json.map((l) => l.id);
    const r2 = await enBaseN8n('PATCH', `/rest/v1/factures?id=eq.${fRefusee}`, N, { statut: 'refusee', motif_refus: 'Doublon pour l’essai A6', decide_par: 'lea@exemple.fr', decide_par_id: '00000000-0000-4000-8000-000000000a06' });
    assert.ok(r2.statut === 204 || r2.statut === 200, JSON.stringify(r2.json));
    assert.equal(admin(`select statut from public.factures where id = '${fRefusee}'`), 'refusee');
  });
  await verifier('A6-1 (117) l\'archivage n\'existe plus : la route /action/archiver_facture et l\'ancien appel RPC sont refusés, rien n\'est archivé, l\'assistant refuse l\'action', async () => {
    for (const nom of ['archiver_facture', 'desarchiver_facture']) {
      const r = await appel('POST', `/action/${nom}`, NAV('lea'), { facture_id: fRefusee });
      assert.ok(r.statut >= 400 && r.statut < 500, `${nom} : ${r.statut} ${JSON.stringify(r.json)}`);
      const rpc = await appel('POST', `/rest/v1/rpc/${nom}`, N, { p_facture_id: fRefusee, p_qui: 'n8n' });
      assert.ok(rpc.statut >= 400, `rpc ${nom} : ${rpc.statut}`);
    }
    assert.equal(traces(fRefusee).split('|')[2], 'false');
    assert.equal(traces(fAValider).split('|')[2], 'false');
    await assert.rejects(achats.executer({ voie: 'assistant_claude', email: 'lea@exemple.fr' }, { action: 'archiver_facture', facture_id: fRefusee }));
    assert.equal(traces(fRefusee).split('|')[2], 'false');
    assert.equal(admin(`select count(*) from public.factures where archivee_le is not null`), '0');
    assert.equal(journalArchivage(fRefusee).includes('archiver'), false);
  });
  // ———————————————— Gestes IBAN (iban_exact, iban_faux, iban_change, saisir_iban) RETIRÉS du produit le 12/12/2026 : la porte ne les connaît plus, pour aucune voie. Leurs fonctions
  // SQL restent installées (essayées par outils/base/tests/21, 26, 30, 35 et 39) ; ici, on vérifie qu'aucune voie de la porte n'y mène plus.
  const AIDES = path.join(RACINE_DEPOT, 'outils/base/tests/aides.inc');
  let i6 = null;
  const active = () => admin(`select coalesce(string_agg(id::text, ','), '') from public.ibans_confirmes where fournisseur_id = '${i6.four}' and revoque_le is null`);
  await verifier('I6-0 préparation : un fournisseur, sa facture acceptée et son IBAN vérifié (aides des tests, données inventées)', async () => {
    const x = psql('plan', ['-t', '-A', '-F', '|', '-f', AIDES, '-c', "select set_config('app.par_ou', 'ecran', false)", '-c',
      "select fournisseur_id || '|' || facture_id from pg_temp.peupler('esp-a', 'MARQI', '7700011')"]);
    if (x.status) throw new Error(x.stderr);
    const [four, facture] = x.stdout.trim().split('\n').at(-1).split('|');
    i6 = { four, facture, iban: 'FR7630006000011234567890189' };
    assert.match(active(), /^[0-9a-f-]{36}$/);
  });
  await verifier('I6-1 gestes IBAN retirés : « Action inconnue. » (404) pour l’écran et n8n, refusés aux assistants ; rien n’est écrit', async () => {
    const photo = () => admin(`select (select count(*) from public.ibans_confirmes) || '|' || (select count(*) from public.ibans_confirmes where revoque_le is not null) || '|' || (select count(*) from public.ibans_faux) || '|' || (select count(*) from public.ibans_saisis)`);
    const avant = photo();
    const id = active();
    for (const [action, corps] of [['iban_exact', { fournisseur_id: i6.four, iban: i6.iban, facture_id: i6.facture, reponse: 'M. Martin au 04 00 00 00 00' }],
      ['iban_faux', { fournisseur_id: i6.four, iban: i6.iban, reponse: 'Pas son compte' }], ['iban_change', { id, motif: 'Nouvelle banque' }],
      ['saisir_iban', { fournisseur_id: i6.four, iban: 'FR7619903000030000000000390' }]]) {
      for (const entetes of [NAV('lea'), N]) {
        const r = await appel('POST', `/action/${action}`, entetes, corps);
        assert.deepEqual([r.statut, r.json.code, r.json.message], [404, 'action_inconnue', 'Action inconnue.'], action);
      }
      for (const voie of ['assistant_claude', 'assistant_chatgpt']) {
        await assert.rejects(achats.executer({ voie, email: 'lea@exemple.fr' }, { action, ...corps }), (e) => e.statut === 404 && e.code === 'action_inconnue', `${voie} ${action}`);
      }
    }
    assert.equal(photo(), avant);
    assert.equal(active(), id, 'la vérification d’avant est intacte');
    await propre();
  });
  await verifier('I6-5 n8n : les fonctions IBAN restées dans la base sont refusées par /rpc (403) ; les tables et vues du circuit retiré ne se lisent plus depuis l’écran', async () => {
    for (const f of ['confirmer_iban', 'revoquer_iban', 'declarer_iban_faux', 'revoquer_iban_type', 'confirmer_iban_alerte', 'saisir_iban', 'enregistrer_iban_saisi']) assert.equal((await appel('POST', `/rest/v1/rpc/${f}`, N, { p_id: i6.four })).statut, 403, f);
    for (const t of ['ibans_confirmes', 'ibans_faux', 'ibans_saisis', 'v_ibans_saisis_etat', 'v_factures_ibans_arrivee']) {
      const nav = await appel('GET', `/rest/v1/${t}?select=*`, NAV('lea'));
      assert.deepEqual([nav.statut, nav.json.code], [403, 'lecture_refusee'], t);
    }
    assert.equal((await appel('GET', '/rest/v1/ibans_faux?select=iban', N)).statut, 200, 'n8n lit encore la table (inchangé)');
    await propre();
  });
  // ———————————————— PR A17 (migration 020) : les clés métier sous cadenas ; la base refuse pour toutes les voies, la porte rend le detail à n8n
  await verifier('K8 n8n : PATCH du SIRET d’une agence déjà rempli → 400 « cle_metier_figee » (rien ne change) ; libellé d’un article → même refus ; le nom de l’agence se modifie ; le service traduit', async () => {
    const ag = admin(`select id from public.etablissements_fournisseur where fournisseur_id = '${i6.four}' and siret is not null order by cree_le, id limit 1`);
    const siret = admin(`select siret from public.etablissements_fournisseur where id = '${ag}'`);
    assert.match(siret, /^[0-9]{14}$/);
    const r = await appel('PATCH', `/rest/v1/etablissements_fournisseur?id=eq.${ag}`, N, { siret: `${siret.slice(0, 9)}00020` });
    assert.equal(r.statut, 400, JSON.stringify(r.json));
    assert.deepEqual([r.json.code, r.json.details, r.json.message, r.json.hint], ['P0001', 'cle_metier_figee', 'Ce champ ne change plus après sa création.', null]);
    assert.equal(admin(`select siret from public.etablissements_fournisseur where id = '${ag}'`), siret, 'rien n’a changé');
    const art = admin(`select id from public.articles_fournisseur where fournisseur_id = '${i6.four}' order by cree_le, id limit 1`);
    const r2 = await appel('PATCH', `/rest/v1/articles_fournisseur?id=eq.${art}`, N, { designation: 'Autre libellé' });
    assert.deepEqual([r2.statut, r2.json?.details], [400, 'cle_metier_figee'], JSON.stringify(r2.json));
    const r3 = await appel('PATCH', `/rest/v1/etablissements_fournisseur?id=eq.${ag}`, N, { nom_agence: 'Agence renommée K8' });
    assert.ok(r3.statut === 200 || r3.statut === 204, JSON.stringify(r3.json));
    assert.equal(admin(`select nom_agence || '|' || siret from public.etablissements_fournisseur where id = '${ag}'`), `Agence renommée K8|${siret}`);
    assert.deepEqual(ab.DETAILS_REFUS.cle_metier_figee, [409, 'Ce champ ne change plus après sa création.']);
    assert.equal(admin('set app.espace_id = \'esp-a\'; select coalesce(string_agg(table_nom, \',\'), \'\') from public.controle_cles_metier()'), '', 'rien en attente (A40 : le code des chantiers est cadenassé par 025)');
    await propre();
  });
  // ———————————————— PR A18 (migration 021) : fiches fournisseur et agence, articles de référence ; les 5 actions par chaque voie (correction Fable 8)
  const dernierJournal = (table, id) => admin(`select action || '|' || qui || '|' || coalesce(par_ou, '') from public.journal_modifications where table_nom = '${table}' and enregistrement_id = '${id}' order by id desc limit 1`);
  await verifier('V5-1 écran : modifier_fournisseur (nom, e-mail) → la base écrit, le journal note l’e-mail et ecran ; e-mail invalide → 400 « Cette adresse e-mail n’est pas valide. »', async () => {
    const r = await appel('POST', '/action/modifier_fournisseur', NAV('lea'), { id: i6.four, champs: { nom: 'Fournisseur V5', email: 'compta@fournisseur.exemple.test' } });
    assert.deepEqual([r.statut, r.json], [200, { ok: true }], JSON.stringify(r.json));
    assert.equal(admin(`select nom || '|' || email from public.fournisseurs where id = '${i6.four}'`), 'Fournisseur V5|compta@fournisseur.exemple.test');
    assert.equal(dernierJournal('fournisseurs', i6.four), 'modification|lea@exemple.fr|ecran');
    const mauvais = await appel('POST', '/action/modifier_fournisseur', NAV('lea'), { id: i6.four, champs: { email: 'pas-une-adresse' } });
    assert.deepEqual([mauvais.statut, mauvais.json.code, mauvais.json.message], [400, 'email_invalide', 'Cette adresse e-mail n\'est pas valide.']);
    const siren = await appel('POST', '/action/modifier_fournisseur', NAV('lea'), { id: i6.four, champs: { siren: '123456782' } });
    assert.deepEqual([siren.statut, siren.json.code], [409, 'champ_non_modifiable']);
  });
  await verifier('A41-6d case « fournisseur d’essai » : Jérôme (écran) coche et décoche ; Léa (écran), n8n et l’assistant de Jérôme → 403 essai_reserve, rien d’écrit', async () => {
    const coche = await appel('POST', '/action/modifier_fournisseur', NAV('jerome'), { id: i6.four, champs: { essai: true } });
    assert.deepEqual([coche.statut, coche.json], [200, { ok: true }], JSON.stringify(coche.json));
    assert.equal(admin(`select essai from public.fournisseurs where id = '${i6.four}'`), 't');
    assert.equal(dernierJournal('fournisseurs', i6.four), 'modification|jerome@exemple.fr|ecran');
    for (const [qui, entetes] of [['Léa', NAV('lea')], ['n8n', N]]) {
      const r = await appel('POST', '/action/modifier_fournisseur', entetes, { id: i6.four, champs: { essai: false } });
      assert.deepEqual([r.statut, r.json?.code], [403, 'essai_reserve'], qui);
    }
    await assert.rejects(achats.executer({ voie: 'assistant_claude', email: 'jerome@exemple.fr' }, { action: 'modifier_fournisseur', id: i6.four, champs: { essai: false } }), (e) => e.code === 'essai_reserve');
    assert.equal(admin(`select essai from public.fournisseurs where id = '${i6.four}'`), 't', 'rien n’a bougé');
    const decoche = await appel('POST', '/action/modifier_fournisseur', NAV('jerome'), { id: i6.four, champs: { essai: false } });
    assert.equal(decoche.statut, 200, JSON.stringify(decoche.json));
    assert.equal(admin(`select essai from public.fournisseurs where id = '${i6.four}'`), 'f');
    await propre();
  });
  // ———————————————— Spec 13, PR 13a (migration 110) : « Ce fournisseur vend » par la porte d'action ; n8n refusé AVANT la base (B1) ; la vue de comptage lue par l'écran
  await verifier('13a-11 « vend » : écran services → 200 (journal ecran) ; null → 200 ; n8n /action → 403 personne_obligatoire avant la base (nom gardé) ; /rpc refusé ; « autre » → 400 ; assistant d’une personne accepté ; v_fournisseurs_effet_vend lue par l’écran → 200', async () => {
    const lireVend = () => admin(`select coalesce(vend, '-') from public.fournisseurs where id = '${i6.four}'`);
    const r = await appel('POST', '/action/modifier_fournisseur', NAV('lea'), { id: i6.four, champs: { vend: 'services' } });
    assert.deepEqual([r.statut, r.json], [200, { ok: true }], JSON.stringify(r.json));
    assert.equal(lireVend(), 'services');
    assert.equal(dernierJournal('fournisseurs', i6.four), 'modification|lea@exemple.fr|ecran');
    assert.equal(admin(`select (avant ->> 'vend') is null and (apres ->> 'vend') = 'services' from public.journal_modifications where table_nom = 'fournisseurs' and enregistrement_id = '${i6.four}' and action = 'modification' order by id desc limit 1`), 't');
    const n = await appel('POST', '/action/modifier_fournisseur', N, { id: i6.four, champs: { vend: 'materiaux' } });
    assert.deepEqual([n.statut, n.json?.code], [403, 'personne_obligatoire'], JSON.stringify(n.json));
    assert.equal(lireVend(), 'services', 'n8n : base inchangée');
    const nomN8n = await appel('POST', '/action/modifier_fournisseur', N, { id: i6.four, champs: { email: 'achats@fournisseur.exemple.test' } });
    assert.equal(nomN8n.statut, 200, `n8n garde le nom et l’e-mail : ${JSON.stringify(nomN8n.json)}`);
    assert.equal((await appel('POST', '/rest/v1/rpc/modifier_fournisseur', N, { p_id: i6.four, p_champs: { vend: 'materiaux' }, p_qui: 'n8n' })).statut, 403, '/rpc refusé à n8n');
    assert.equal(lireVend(), 'services');
    const autre = await appel('POST', '/action/modifier_fournisseur', NAV('lea'), { id: i6.four, champs: { vend: 'autre' } });
    assert.deepEqual([autre.statut, autre.json?.code], [400, 'champs_invalides'], JSON.stringify(autre.json));
    // B1 : un assistant au nom d'une personne passe le cadenas de 090 (aucun outil MCP ne l'expose).
    await achats.executer({ voie: 'assistant_claude', email: 'lea@exemple.fr' }, { action: 'modifier_fournisseur', id: i6.four, champs: { vend: 'les_deux' } });
    assert.equal(lireVend(), 'les_deux');
    const vide = await appel('POST', '/action/modifier_fournisseur', NAV('lea'), { id: i6.four, champs: { vend: null } });
    assert.deepEqual([vide.statut, vide.json], [200, { ok: true }], JSON.stringify(vide.json));
    assert.equal(lireVend(), '-', 'null : retour à « inconnu » (le « Annuler » d’un fournisseur non renseigné)');
    const v = await appel('GET', '/rest/v1/v_fournisseurs_effet_vend?select=fournisseur_id,articles_listes,articles_ranges,articles_retires_par_reglage&order=fournisseur_id', NAV('lea'));
    assert.equal(v.statut, 200, JSON.stringify(v.json));
    assert.ok(v.json.some((l) => l.fournisseur_id === i6.four && Number.isInteger(l.articles_listes)), JSON.stringify(v.json));
    assert.equal((await appel('GET', '/rest/v1/v_fournisseurs_effet_vend?select=fournisseur_id', N)).statut === 200, false, 'n8n ne lit pas la vue de comptage');
    await propre();
  });
  let agV5 = null;
  await verifier('V5-2 n8n : ajouter_agence (sans SIRET) → { ok, agence_id }, qui = n8n, par_ou = n8n ; la même agence une 2e fois → 409 « Cette agence existe déjà. » ; /rpc refusé', async () => {
    const r = await appel('POST', '/action/ajouter_agence', N, { fournisseur_id: i6.four, nom_agence: 'Agence V5', ville: 'Ville V5' });
    assert.equal(r.statut, 200, JSON.stringify(r.json));
    assert.match(r.json.agence_id, /^[0-9a-f-]{36}$/);
    agV5 = r.json.agence_id;
    assert.equal(dernierJournal('etablissements_fournisseur', agV5), 'creation|n8n|n8n');
    const encore = await appel('POST', '/action/ajouter_agence', N, { fournisseur_id: i6.four, nom_agence: ' agence  v5 ', ville: 'Ville V5' });
    assert.deepEqual([encore.statut, encore.json.code, encore.json.message], [409, 'agence_en_double', 'Cette agence existe déjà.']);
    for (const f of ['modifier_fournisseur', 'modifier_agence', 'ajouter_agence']) assert.equal((await appel('POST', `/rest/v1/rpc/${f}`, N, { p_id: i6.four })).statut, 403, f);
  });
  await verifier('NC-3/NC-6 (062) nom court : fournisseur et article fournisseur par l’écran (journal : avant/après et ecran) ; la désignation reste refusée ; n8n REFUSÉ sur /action/modifier_article_fournisseur (403 personne_obligatoire)', async () => {
    const art = admin(`select id from public.articles_fournisseur where fournisseur_id = '${i6.four}' order by cree_le, id limit 1`);
    const f = await appel('POST', '/action/modifier_fournisseur', NAV('lea'), { id: i6.four, champs: { nom_court: 'Court V5' } });
    assert.equal(f.statut, 200, JSON.stringify(f.json));
    assert.equal(admin(`select nom_court from public.fournisseurs where id = '${i6.four}'`), 'Court V5');
    assert.match(dernierJournal('fournisseurs', i6.four), /^modification\|/);
    const a = await appel('POST', '/action/modifier_article_fournisseur', NAV('lea'), { id: art, champs: { nom_court: 'Article V5' } });
    assert.equal(a.statut, 200, JSON.stringify(a.json));
    assert.equal(admin(`select nom_court from public.articles_fournisseur where id = '${art}'`), 'Article V5');
    assert.equal(dernierJournal('articles_fournisseur', art), 'modification|lea@exemple.fr|ecran');
    const des = await appel('POST', '/action/modifier_article_fournisseur', NAV('lea'), { id: art, champs: { designation: 'Autre' } });
    assert.equal(des.statut, 409, JSON.stringify(des.json));
    const long = await appel('POST', '/action/modifier_article_fournisseur', NAV('lea'), { id: art, champs: { nom_court: 'x'.repeat(25) } });
    assert.deepEqual([long.statut, long.json.code], [400, 'nom_court_trop_long']);
    const n = await appel('POST', '/action/modifier_article_fournisseur', N, { id: art, champs: { nom_court: 'Intrus' } });
    assert.deepEqual([n.statut, n.json.code], [403, 'personne_obligatoire']);
    assert.equal(admin(`select nom_court from public.articles_fournisseur where id = '${art}'`), 'Article V5');
    assert.equal((await appel('POST', '/rest/v1/rpc/modifier_article_fournisseur', N, { p_id: art })).statut, 403);
  });
  // ———————————————— 078 (fiche fournisseur, N1) : les contacts d'un fournisseur par la vraie porte ; n8n refusé ; la table jamais lue ni écrite en direct
  await verifier('N1-P1 (078) contacts : l’écran ajoute un contact (journal creation, ecran), le liste par la vue, le retire (desactivation) ; doublon refusé en français ; n8n 403 sur /action et /rpc ; la table refusée en direct', async () => {
    const avant = Number(admin(`select count(*) from public.contacts_fournisseur where fournisseur_id = '${i6.four}' and actif`));
    const a = await appel('POST', '/action/ajouter_contact_fournisseur', NAV('lea'), { fournisseur_id: i6.four, nom: 'Contact N1', telephone: '04 00 00 00 78', email: 'contact-n1@exemple.test' });
    assert.equal(a.statut, 200, JSON.stringify(a.json));
    const contact = a.json.contact_id;
    assert.match(contact, /^[0-9a-f-]{36}$/);
    assert.equal(dernierJournal('contacts_fournisseur', contact), 'creation|lea@exemple.fr|ecran');
    const vue = await appel('GET', `/rest/v1/v_contacts_fournisseur?select=id,nom,telephone,principal&fournisseur_id=eq.${i6.four}&order=principal.desc,id`, NAV('lea'));
    assert.equal(vue.statut, 200, JSON.stringify(vue.json));
    assert.ok(vue.json.some((c) => c.id === contact && c.nom === 'Contact N1' && c.principal === (avant === 0)), JSON.stringify(vue.json));
    const double = await appel('POST', '/action/ajouter_contact_fournisseur', NAV('lea'), { fournisseur_id: i6.four, telephone: '0400000078' });
    assert.deepEqual([double.statut, double.json.code, double.json.message], [409, 'contact_en_double', 'Ce fournisseur a déjà un contact avec cet e-mail ou ce téléphone.']);
    const n = await appel('POST', '/action/ajouter_contact_fournisseur', N, { fournisseur_id: i6.four, nom: 'Intrus' });
    assert.deepEqual([n.statut, n.json.code], [403, 'personne_obligatoire']);
    for (const f of ['ajouter_contact_fournisseur', 'retirer_contact_fournisseur']) assert.equal((await appel('POST', `/rest/v1/rpc/${f}`, N, { p_id: contact })).statut, 403, f);
    assert.equal((await appel('GET', '/rest/v1/contacts_fournisseur?select=id', NAV('lea'))).statut, 403, 'la table : jamais lue en direct');
    const r = await appel('POST', '/action/retirer_contact_fournisseur', NAV('lea'), { id: contact });
    assert.equal(r.statut, 200, JSON.stringify(r.json));
    assert.equal(admin(`select actif from public.contacts_fournisseur where id = '${contact}'`), 'f');
    assert.equal(dernierJournal('contacts_fournisseur', contact), 'desactivation|lea@exemple.fr|ecran');
    assert.equal(Number(admin(`select count(*) from public.contacts_fournisseur where fournisseur_id = '${i6.four}' and actif`)), avant);
  });
  // ———————————————— 234 (E5a) : l'agence d'un contact par la vraie porte (critère 34a) : la fonction au nom neuf, la clé de plus, la vue neuve ; n8n refusé
  await verifier('E5a-P1 (234) agence d’un contact : l’écran ajoute avec l’agence du fournisseur (journal creation puis modification), la vue neuve la rend ; agence d’un autre fournisseur ou inconnue refusée en français, rien d’écrit ; l’assistant la retire (assistant:claude) ; n8n 403', async () => {
    const actifs = () => Number(admin(`select count(*) from public.contacts_fournisseur where fournisseur_id = '${i6.four}' and actif`));
    const avant = actifs();
    const ag = admin(`select id from public.etablissements_fournisseur where fournisseur_id = '${i6.four}' and actif and fusionne_dans is null order by cree_le, id limit 1`);
    assert.match(ag, /^[0-9a-f-]{36}$/);
    const autre = await appel('POST', '/action/creer_agence', NAV('lea'), { nom_fournisseur: 'Fournisseur E5a Autre', nom_agence: 'Agence E5a', ville: 'Ville E5a' });
    assert.equal(autre.statut, 200, JSON.stringify(autre.json));
    const a = await appel('POST', '/action/ajouter_contact_fournisseur', NAV('lea'), { fournisseur_id: i6.four, email: 'contact-e5a@exemple.test', etablissement_id: ag });
    assert.equal(a.statut, 200, JSON.stringify(a.json));
    const contact = a.json.contact_id;
    assert.match(contact, /^[0-9a-f-]{36}$/);
    assert.equal(admin(`select etablissement_id from public.contacts_fournisseur where id = '${contact}'`), ag);
    assert.equal(admin(`select string_agg(action, ',' order by id) from public.journal_modifications where table_nom = 'contacts_fournisseur' and enregistrement_id = '${contact}' and action in ('creation', 'modification') and qui = 'lea@exemple.fr' and par_ou = 'ecran'`), 'creation,modification');
    const vue = await appel('GET', `/rest/v1/v_contacts_fournisseur_agence?select=id,email,principal,etablissement_id,agence_nom,agence_ville,agence_active&fournisseur_id=eq.${i6.four}&order=principal.desc,id`, NAV('lea'));
    assert.equal(vue.statut, 200, JSON.stringify(vue.json));
    const lu = vue.json.find((c) => c.id === contact);
    assert.deepEqual([lu?.etablissement_id, lu?.agence_active, typeof lu?.agence_nom], [ag, true, 'string'], JSON.stringify(vue.json));
    // Refus : l'agence d'un autre fournisseur, une agence inconnue ; rien n'est écrit (l'ajout est annulé avec le refus).
    const r1 = await appel('POST', '/action/ajouter_contact_fournisseur', NAV('lea'), { fournisseur_id: i6.four, nom: 'Refusé E5a', etablissement_id: autre.json.agence_id });
    assert.deepEqual([r1.statut, r1.json.code, r1.json.message], [409, 'agence_autre_fournisseur', 'Cette agence n’est pas une agence de ce fournisseur.']);
    const r2 = await appel('POST', '/action/modifier_contact_fournisseur', NAV('lea'), { id: contact, champs: { etablissement_id: '00000000-0000-4000-8000-00000000e5a0' } });
    assert.deepEqual([r2.statut, r2.json.code], [404, 'agence_introuvable']);
    assert.equal(Number(admin(`select count(*) from public.contacts_fournisseur where nom = 'Refusé E5a'`)), 0);
    assert.equal(admin(`select etablissement_id from public.contacts_fournisseur where id = '${contact}'`), ag, 'le lien n’a pas bougé');
    // n8n : jamais, ni par /action ni par /rpc ; ni la vue neuve.
    const n = await appel('POST', '/action/ajouter_contact_fournisseur', N, { fournisseur_id: i6.four, nom: 'Intrus', etablissement_id: ag });
    assert.deepEqual([n.statut, n.json.code], [403, 'personne_obligatoire']);
    for (const f of ['ajouter_contact_fournisseur_agence', 'contact_fournisseur_agence']) assert.equal((await appel('POST', `/rest/v1/rpc/${f}`, N, { p_fournisseur_id: i6.four, p_etablissement_id: ag })).statut, 403, f);
    assert.notEqual((await appel('GET', '/rest/v1/v_contacts_fournisseur_agence?select=id', N)).statut, 200, 'n8n ne lit pas la vue neuve');
    // L'assistant, par la même porte : retirer l'agence (null), puis retirer le contact.
    assert.deepEqual(await achats.executer({ voie: 'assistant_claude', email: 'Lea@Exemple.fr' }, { action: 'modifier_contact_fournisseur', id: contact, champs: { etablissement_id: null } }), { ok: true, contact_id: contact });
    assert.equal(admin(`select coalesce(etablissement_id::text, 'vide') from public.contacts_fournisseur where id = '${contact}'`), 'vide');
    assert.equal(dernierJournal('contacts_fournisseur', contact), 'modification|lea@exemple.fr|assistant:claude');
    assert.equal((await appel('POST', '/action/retirer_contact_fournisseur', NAV('lea'), { id: contact })).statut, 200);
    assert.equal(actifs(), avant);
  });
  await verifier('V5-3 assistant Claude : modifier_agence (ville, SIRET encore vide) → par_ou = assistant:claude ; SIRET rempli ensuite → 409 « Ce champ ne change plus après sa création. »', async () => {
    const siren = admin(`select siren from public.fournisseurs where id = '${i6.four}'`);
    assert.deepEqual(await achats.executer({ voie: 'assistant_claude', email: 'Lea@Exemple.fr' }, { action: 'modifier_agence', id: agV5, champs: { ville: 'Ville V5 bis', siret: `${siren}00099` } }), { ok: true });
    assert.equal(admin(`select ville || '|' || siret from public.etablissements_fournisseur where id = '${agV5}'`), `Ville V5 bis|${siren}00099`);
    assert.equal(dernierJournal('etablissements_fournisseur', agV5), 'modification|lea@exemple.fr|assistant:claude');
    await assert.rejects(achats.executer({ voie: 'assistant_claude', email: 'lea@exemple.fr' }, { action: 'modifier_agence', id: agV5, champs: { siret: `${siren}00098` } }),
      (e) => e.statut === 409 && e.message === 'Ce champ ne change plus après sa création.');
  });
  let refV5 = null;
  await verifier('V5-4 écran : creer_article_reference → { ok, article_reference_id } ; renommer_reference → nom changé, journal ecran ; nom déjà pris → 409 « Ce nom est déjà pris… »', async () => {
    const r = await appel('POST', '/action/creer_article_reference', NAV('lea'), { nom: 'Sable V5', unite_reference: 'kg' });
    assert.equal(r.statut, 200, JSON.stringify(r.json));
    refV5 = r.json.article_reference_id;
    assert.match(refV5, /^[0-9a-f-]{36}$/);
    const ren = await appel('POST', '/action/renommer_reference', NAV('lea'), { id: refV5, nom: 'Sable fin V5' });
    assert.deepEqual([ren.statut, ren.json], [200, { ok: true }]);
    assert.equal(admin(`select nom || '|' || unite_reference from public.articles_reference where id = '${refV5}'`), 'Sable fin V5|kg');
    assert.equal(dernierJournal('articles_reference', refV5), 'renommage|lea@exemple.fr|ecran');
    const pris = await appel('POST', '/action/renommer_reference', NAV('lea'), { id: refV5, nom: 'Ciment de référence MARQI' });
    assert.deepEqual([pris.statut, pris.json.code, pris.json.message], [409, 'nom_deja_pris', 'Ce nom est déjà pris par un autre article de référence.']);
  });
  await verifier('C2.7 unités (095) : rpc liste_unites (écran) contient planche ; creer_article_reference en « zorglub » → 400 unite_inconnue par l’écran ET par /rpc (n8n), sans texte de pg', async () => {
    const l = await appel('POST', '/rest/v1/rpc/liste_unites', NAV('lea'), {});
    assert.equal(l.statut, 200, JSON.stringify(l.json));
    assert.ok(Array.isArray(l.json) && l.json.includes('planche') && l.json.includes('u') && l.json.includes('m2'), JSON.stringify(l.json));
    const r = await appel('POST', '/action/creer_article_reference', NAV('lea'), { nom: 'Planche zorglub C2', unite_reference: 'zorglub' });
    assert.deepEqual([r.statut, r.json.code, r.json.message], [400, 'unite_inconnue', 'Unité inconnue : choisis-la dans la liste.'], JSON.stringify(r.json));
    assert.ok(!JSON.stringify(r.json).includes('articles_reference_unite_liste'));
    const n = await appel('POST', '/rest/v1/rpc/creer_article_reference', N, { p_nom: 'Planche zorglub C2 n8n', p_unite_reference: 'zorglub', p_qui: 'n8n' });
    assert.deepEqual([n.statut, n.json.code, n.json.message], [400, 'unite_inconnue', 'Unité inconnue : choisis-la dans la liste.'], JSON.stringify(n.json));
    const ok = await appel('POST', '/action/creer_article_reference', NAV('lea'), { nom: 'Planche de coffrage 27x200 C2', unite_reference: 'planche' });
    assert.equal(ok.statut, 200, JSON.stringify(ok.json));
    assert.equal(admin(`select unite_reference from public.articles_reference where id = '${ok.json.article_reference_id}'`), 'planche');
  });
  await verifier('V5-5 n8n et assistant ChatGPT : les deux actions des articles de référence par /action ; l’unité de référence ne change pas en direct (cadenas « par fonction » de 097, même pour n8n)', async () => {
    const r = await appel('POST', '/action/renommer_reference', N, { id: refV5, nom: 'Sable V5 n8n' });
    assert.equal(r.statut, 200, JSON.stringify(r.json));
    assert.equal(dernierJournal('articles_reference', refV5), 'renommage|n8n|n8n');
    const c = await achats.executer({ voie: 'assistant_chatgpt', email: 'lea@exemple.fr' }, { action: 'creer_article_reference', nom: 'Gravier V5', unite_reference: 't' });
    assert.match(c.article_reference_id, /^[0-9a-f-]{36}$/);
    assert.equal(admin(`select par_ou from public.articles_reference where id = '${c.article_reference_id}'`), 'assistant:chatgpt');
    const u = await appel('PATCH', `/rest/v1/articles_reference?id=eq.${refV5}`, N, { unite_reference: 'sac' });
    assert.deepEqual([u.statut, u.json?.details], [400, 'unite_hors_fonction'], JSON.stringify(u.json));
    assert.equal(admin(`select unite_reference from public.articles_reference where id = '${refV5}'`), 'kg');
    await propre();
  });
  await verifier('C3-1.9 (097) écran : ajouter une note puis la relire ; changer l’unité puis revenir ; « zorglub » refusé ; écriture directe refusée ; n8n refusé ; impact lu par /rpc', async () => {
    const c = await appel('POST', '/action/creer_article_reference', NAV('lea'), { nom: 'Tuile plate 165 C3', unite_reference: 'u' });
    assert.equal(c.statut, 200, JSON.stringify(c.json));
    const ref = c.json.article_reference_id;
    const n = await appel('POST', '/action/ajouter_note_article_reference', NAV('lea'), { article_reference_id: ref, texte: '  Contenu = 1 ÷ surface.\nLargeur à confirmer.  ' });
    assert.equal(n.statut, 200, JSON.stringify(n.json));
    assert.match(n.json.note_id, /^[0-9a-f-]{36}$/);
    const lu = await appel('GET', `/rest/v1/notes_articles_reference?select=id,texte,cree_par,par_ou&article_reference_id=eq.${ref}`, NAV('lea'));
    assert.equal(lu.statut, 200, JSON.stringify(lu.json));
    assert.deepEqual(lu.json, [{ id: n.json.note_id, texte: 'Contenu = 1 ÷ surface.\nLargeur à confirmer.', cree_par: 'lea@exemple.fr', par_ou: 'ecran' }]);
    const vide = await appel('POST', '/action/ajouter_note_article_reference', NAV('lea'), { article_reference_id: ref, texte: '   ' });
    assert.deepEqual([vide.statut, vide.json.code], [400, 'demande_invalide']);
    const direct = await appel('POST', '/rest/v1/notes_articles_reference', NAV('lea'), { article_reference_id: ref, texte: 'Directe' });
    assert.notEqual(direct.statut, 200, JSON.stringify(direct.json));
    assert.equal(admin(`select count(*) from public.notes_articles_reference where article_reference_id = '${ref}'`), '1');
    const nn = await appel('POST', '/action/ajouter_note_article_reference', N, { article_reference_id: ref, texte: 'Note de n8n' });
    assert.deepEqual([nn.statut, nn.json.code], [403, 'personne_obligatoire']);
    const imp = await appel('POST', '/rest/v1/rpc/unite_reference_impact', NAV('lea'), { p_id: ref });
    assert.equal(imp.statut, 200, JSON.stringify(imp.json));
    assert.deepEqual(imp.json, { articles: 0, ventes: 0, suggestions_ia: 0, decisions: 0, unite_changee_le: null });
    const m2 = await appel('POST', '/action/changer_unite_reference', NAV('lea'), { id: ref, unite_reference: 'm2' });
    assert.deepEqual([m2.statut, m2.json], [200, { ok: true }]);
    assert.equal(admin(`select unite_reference from public.articles_reference where id = '${ref}'`), 'm2');
    assert.equal(dernierJournal('articles_reference', ref), 'modification|lea@exemple.fr|ecran');
    const lue = await appel('GET', `/rest/v1/articles_reference?select=unite_reference,unite_changee_le&id=eq.${ref}`, NAV('lea'));
    assert.equal(lue.statut, 200, JSON.stringify(lue.json));
    assert.equal(lue.json[0].unite_reference, 'm2');
    assert.ok(lue.json[0].unite_changee_le, 'la date du changement est lisible par l’écran');
    const z = await appel('POST', '/action/changer_unite_reference', NAV('lea'), { id: ref, unite_reference: 'zorglub' });
    assert.deepEqual([z.statut, z.json.code, z.json.message], [400, 'unite_inconnue', 'Unité inconnue : choisis-la dans la liste.'], JSON.stringify(z.json));
    const retour = await appel('POST', '/action/changer_unite_reference', NAV('lea'), { id: ref, unite_reference: 'u' });
    assert.deepEqual([retour.statut, retour.json], [200, { ok: true }]);
    assert.equal(admin(`select unite_reference from public.articles_reference where id = '${ref}'`), 'u');
    const d = await appel('PATCH', `/rest/v1/articles_reference?id=eq.${ref}`, NAV('lea'), { unite_reference: 'kg' });
    assert.notEqual(d.statut, 200, JSON.stringify(d.json));
    const dn = await appel('PATCH', `/rest/v1/articles_reference?id=eq.${ref}`, N, { unite_reference: 'kg' });
    assert.deepEqual([dn.statut, dn.json?.details], [400, 'unite_hors_fonction'], JSON.stringify(dn.json));
    const un8n = await appel('POST', '/action/changer_unite_reference', N, { id: ref, unite_reference: 'kg' });
    assert.deepEqual([un8n.statut, un8n.json.code], [403, 'personne_obligatoire']);
    assert.equal(admin(`select unite_reference from public.articles_reference where id = '${ref}'`), 'u');
    await propre();
  });
  await verifier('V5-6 autre espace : le fournisseur, l’agence et l’article de A sont introuvables (404), rien ne change', async () => {
    espace = 'esp-b';
    const f = await appel('POST', '/action/modifier_fournisseur', NAV('lea'), { id: i6.four, champs: { nom: 'Vol' } });
    const a = await appel('POST', '/action/modifier_agence', NAV('lea'), { id: agV5, champs: { ville: 'Vol' } });
    const r = await appel('POST', '/action/renommer_reference', NAV('lea'), { id: refV5, nom: 'Vol' });
    espace = 'esp-a';
    assert.deepEqual([f.statut, f.json.code, a.statut, a.json.code, r.statut, r.json.code], [404, 'fournisseur_introuvable', 404, 'agence_introuvable', 404, 'reference_introuvable']);
    assert.equal(admin(`select nom from public.fournisseurs where id = '${i6.four}'`), 'Fournisseur V5');
    await propre();
  });
  await verifier('10 autre espace : ne voit rien de A, même avec un filtre espace_id ; ne peut pas modifier un chantier de A', async () => {
    espace = 'esp-b';
    const r1 = await appel('GET', '/rest/v1/chantiers?select=code', { ...NAV('lea'), Prefer: 'count=exact' });
    assert.deepEqual(r1.json, []);
    assert.deepEqual((await appel('GET', '/rest/v1/chantiers?select=code&espace_id=eq.esp-a', NAV('lea'))).json, []);
    const p = await appel('PATCH', `/rest/v1/chantiers?id=eq.${idA}&select=nom`, { ...N, Prefer: 'return=representation' }, { nom: 'vol' });
    assert.deepEqual(p.json, []);
  });
  await verifier('10b navigateur : le mode d\'emploi de la base (013) se lit par la porte, comme l\'écran Factures le lit (PR 2b) : « + » et cadenas des tables du volet', async () => {
    const o = await appel('GET', '/rest/v1/mode_emploi_objets?select=objet,creer,phrase_sans_creer&objet=in.(fournisseurs,chantiers,articles_fournisseur)&order=objet.asc', NAV('lea'));
    assert.equal(o.statut, 200, JSON.stringify(o.json));
    assert.ok(o.json.length >= 2 && o.json.every((x) => typeof x.creer === 'boolean'), JSON.stringify(o.json));
    const c = await appel('GET', '/rest/v1/mode_emploi_champs?select=objet,champ,modifiable,phrase_cadenas,archive_le&objet=in.(fournisseurs,chantiers,articles_fournisseur)&order=objet.asc,champ.asc', NAV('lea'));
    assert.equal(c.statut, 200, JSON.stringify(c.json));
    assert.ok(c.json.length > 0 && c.json.every((x) => x.modifiable === 'oui' || (x.phrase_cadenas ?? '').length >= 10), 'chaque champ cadenassé a sa phrase');
    assert.equal((await appel('POST', '/rest/v1/mode_emploi_objets', NAV('lea'), { objet: 'pirate', creer: true })).statut >= 400, true, 'écriture refusée');
    // 050 : chaque espace lit SA copie (mêmes lignes, autres identifiants) ; un espace jamais préparé lit un mode d'emploi vide ; le modèle n'est lu par personne.
    const URL_CHAMPS = '/rest/v1/mode_emploi_champs?select=id,espace_id,objet,champ,modifiable,phrase_cadenas&order=objet.asc,champ.asc';
    espace = 'esp-a';   // l'essai 10 a laissé l'espace B
    const deA = (await appel('GET', URL_CHAMPS, NAV('lea'))).json;
    assert.ok(deA.length > 400 && deA.every((x) => x.espace_id === 'esp-a'), `A ne lit que ses lignes (${deA.length} lignes)`);
    espace = 'esp-b';
    const deB = (await appel('GET', URL_CHAMPS, NAV('lea'))).json;
    assert.ok(deB.every((x) => x.espace_id === 'esp-b'), 'B ne lit que ses lignes');
    const sansId = (l) => JSON.stringify(l.map(({ objet, champ, modifiable, phrase_cadenas }) => [objet, champ, modifiable, phrase_cadenas]));
    assert.equal(sansId(deB), sansId(deA), 'même mode d’emploi dans les deux espaces');
    assert.equal(deB.some((x) => deA.some((y) => y.id === x.id)), false, 'aucune ligne partagée');
    assert.deepEqual((await appel('GET', `${URL_CHAMPS}&espace_id=eq.modele-base`, NAV('lea'))).json, [], 'le modèle ne se lit pas depuis un espace');
    espace = 'esp-c';
    assert.deepEqual((await appel('GET', URL_CHAMPS, NAV('lea'))).json, [], 'espace non préparé : mode d’emploi vide');
    assert.deepEqual((await appel('GET', '/rest/v1/mode_emploi_objets?select=objet', NAV('lea'))).json, [], 'espace non préparé : objets vides');
    espace = 'esp-a';
  });
  // ———————————————— PR A1 (migrations 022 et 023) : les gestes des Achats qui quittent n8n, par la porte ; qui = e-mail vérifié, par où = la voie
  const facture = (id) => admin(`select statut || '|' || coalesce(decide_par, '') || '|' || coalesce(chantier_id::text, '') || '|' || (decide_par_id is not distinct from public.personne_id(decide_par))::text from public.factures where id = '${id}'`);
  const parOuDecision = (id) => admin(`select par_ou from public.factures_decisions where facture_id = '${id}' order by rang desc limit 1`);
  const a1 = {};
  /** 23/12/2026 : l'action accepter_facture n'existe plus. La décision « elle compte » se pose ici comme la base la pose : decider_facture, sous le rôle `porte`, par la même transaction que la porte. */
  const poserDecision = async ({ facture_id: f, etablissement_id: ag, chantier_id: ch = null, alertes = null, motif = null }, { voie = 'navigateur', email = 'lea@exemple.fr' } = {}) => {
    await pb.creerAccesBase({ ouvrirConnexion: ouvrir }).dansTransaction(await configuration(), { voie, utilisateur: email.toLowerCase() }, false,
      async (cx) => cx.interroger("select public.decider_facture($1::uuid, 'accepter', $2::uuid, $3::uuid, $4::text, $5::jsonb, $6::text)", [f, ag, ch, motif, alertes?.length ? JSON.stringify(alertes) : null, email.toLowerCase()]));
  };
  const refusDecision = async (d, qui) => { try { await poserDecision(d, qui); } catch (e) { return e; } return null; };
  espace = 'esp-a'; // l'essai 10 a laissé l'espace B
  await verifier('A1-0 préparation : n8n ajoute trois factures « à valider » du fournisseur de I6 (vue factures)', async () => {
    const siren = admin(`select siren from public.fournisseurs where id = '${i6.four}'`);
    a1.ag = admin(`select id from public.etablissements_fournisseur where fournisseur_id = '${i6.four}' and actif and fusionne_dans is null order by cree_le, id limit 1`);
    const r = await enBaseN8n('POST', '/rest/v1/factures?select=id', { ...N, Prefer: 'return=representation' }, ['A1-1', 'A1-2', 'A1-3', 'A1-1b'].map((numero) => ({ fournisseur: 'Fournisseur A1', numero, date_facture: '2026-11-03', montant_ht: 100, montant_tva: 20, montant_ttc: 120, extraction: { numero, fournisseur: { siren } } })));
    assert.equal(r.statut, 201, JSON.stringify(r.json));
    [a1.f1, a1.f2, a1.f3, a1.f4] = r.json.map((l) => l.id);
    assert.match(a1.ag, /^[0-9a-f-]{36}$/);
  });
  await verifier('T29-1 (ancien A1-1) « Accepter » n’existe plus : la porte répond 404 action_inconnue (écran et assistants), rien ne change ; la décision posée par la base garde qui et par où ; deux fois → deja_traitee', async () => {
    const r = await appel('POST', '/action/accepter_facture', NAV('lea'), { facture_id: a1.f1, etablissement_id: a1.ag, chantier_id: idA });
    assert.deepEqual([r.statut, r.json.code], [404, 'action_inconnue'], JSON.stringify(r.json));
    await assert.rejects(achats.executer({ voie: 'assistant_claude', email: 'lea@exemple.fr' }, { action: 'accepter_facture', facture_id: a1.f1, etablissement_id: a1.ag, alertes: [] }), (e) => e.statut === 404 && e.code === 'action_inconnue');
    assert.equal(facture(a1.f1).split('|')[0], 'a_valider');
    await poserDecision({ facture_id: a1.f1, etablissement_id: a1.ag, chantier_id: idA });
    assert.equal(facture(a1.f1), `acceptee|lea@exemple.fr|${idA}|true`);
    assert.equal(parOuDecision(a1.f1), 'ecran');
    assert.equal((await refusDecision({ facture_id: a1.f1, etablissement_id: a1.ag }))?.detail, 'deja_traitee');
  });
  await verifier('A1-1b la base : une décision malgré une vraie alerte sans motif → motif_obligatoire (rien ne change) ; avec un motif → alertes et motif rangés', async () => {
    const alertes = [{ code: 'siret_nom', niveau: 'orange', message: 'Le nom lu ne correspond pas au SIRET.' }];
    assert.equal((await refusDecision({ facture_id: a1.f4, etablissement_id: a1.ag, alertes }))?.detail, 'motif_obligatoire');
    assert.equal(facture(a1.f4).split('|')[0], 'a_valider');
    await poserDecision({ facture_id: a1.f4, etablissement_id: a1.ag, alertes, motif: 'Vérifié avec le fournisseur par téléphone' });
    assert.equal(facture(a1.f4), 'acceptee|lea@exemple.fr||true');
    assert.equal(admin(`select acceptee_malgre_alerte::text || '|' || motif_acceptation || '|' || (alertes_a_la_decision -> 0 ->> 'code') from public.factures where id = '${a1.f4}'`),
      'true|Vérifié avec le fournisseur par téléphone|siret_nom');
  });
  await verifier('A1-2 écran : refuser_facture sans vrai motif → refus, rien ne change ; avec un motif → refusée, decide_par = l’e-mail', async () => {
    const court = await appel('POST', '/action/refuser_facture', NAV('lea'), { facture_id: a1.f2, motif: 'no' });
    assert.ok(court.statut >= 400 && court.statut < 500, JSON.stringify(court.json));
    assert.ok(!/decider_facture|raise|exception/i.test(JSON.stringify(court.json)), 'jamais le texte de pg');
    assert.equal(facture(a1.f2).split('|')[0], 'a_valider');
    const r = await appel('POST', '/action/refuser_facture', NAV('lea'), { facture_id: a1.f2, motif: 'Facture en double pour l’essai A1' });
    assert.deepEqual([r.statut, r.json], [200, { ok: true }], JSON.stringify(r.json));
    assert.equal(facture(a1.f2), 'refusee|lea@exemple.fr||true');
    assert.equal(parOuDecision(a1.f2), 'ecran');
  });
  await verifier('A1-5 assistants : rouvrir (ChatGPT) ; décision sans chantier (Claude) ; par_ou = assistant:chatgpt puis assistant:claude ; qui = l’e-mail de la connexion', async () => {
    assert.deepEqual(await achats.executer({ voie: 'assistant_chatgpt', email: 'Lea@Exemple.fr' }, { action: 'rouvrir_facture', facture_id: a1.f2, motif: 'Erreur de saisie A1' }), { ok: true });
    assert.equal(facture(a1.f2).split('|')[0], 'a_valider');
    assert.equal(parOuDecision(a1.f2), 'assistant:chatgpt');
    await poserDecision({ facture_id: a1.f3, etablissement_id: a1.ag }, { voie: 'assistant_claude' });
    assert.equal(facture(a1.f3), 'acceptee|lea@exemple.fr||true');
    assert.equal(parOuDecision(a1.f3), 'assistant:claude');
  });
  await verifier('A80-8 (041) la base, IBAN déclaré faux chez un autre fournisseur : sans l’alerte → iban_faux_ailleurs_non_confirme (rien ne change) ; avec « iban-partage » rouge et un motif → acceptée, par_ou = ecran ; assistant Claude : même refus, puis acceptée, par_ou = assistant:claude', async () => {
    // Une déclaration d'AVANT le 12/12/2026 (le geste n'existe plus) : posée par la fonction SQL restée installée. Le refus à l'acceptation, lui, est toujours dans le produit.
    const decl = psql('plan', ['-t', '-A', '-f', AIDES, '-c', "select set_config('app.par_ou', 'ecran', false)", '-c', "select pg_temp.entrer('esp-a', 'lea@exemple.fr')",
      '-c', `select public.declarer_iban_faux('${i6.four}', '${i6.iban}', null, 'Le gérant dit que ce n’est pas son compte', 'lea@exemple.fr')`]);
    if (decl.status) throw new Error(decl.stderr);
    assert.equal(admin(`select count(*) from public.ibans_faux where fournisseur_id = '${i6.four}' and iban = '${i6.iban}'`), '1');
    // Deux factures SANS SIREN lu, payables sur cet IBAN déclaré faux (pour le fournisseur de I6) : la règle 041 joue.
    const r0 = await enBaseN8n('POST', '/rest/v1/factures?select=id', { ...N, Prefer: 'return=representation' }, ['A80-E', 'A80-C'].map((numero) => ({ fournisseur: 'Fournisseur A80', numero, date_facture: '2026-11-30', montant_ht: 100, montant_tva: 20, montant_ttc: 120, extraction: { numero, iban: i6.iban } })));
    assert.equal(r0.statut, 201, JSON.stringify(r0.json));
    const [fe, fc] = r0.json.map((l) => l.id);
    assert.equal(admin(`select coalesce(fournisseur_siren, 'aucun') || '|' || iban_normalise from public.factures where id = '${fe}'`), `aucun|${i6.iban}`);
    const alertes = [{ code: 'iban-partage', niveau: 'rouge', message: 'IBAN partagé : Cet IBAN a été déclaré faux pour un fournisseur.' }];
    assert.equal((await refusDecision({ facture_id: fe, etablissement_id: a1.ag }))?.detail, 'iban_faux_ailleurs_non_confirme');
    assert.equal((await refusDecision({ facture_id: fe, etablissement_id: a1.ag, alertes: [{ ...alertes[0], niveau: 'orange' }], motif: 'Vérifié avec le fournisseur par téléphone' }))?.detail, 'iban_faux_ailleurs_non_confirme');
    assert.equal(facture(fe).split('|')[0], 'a_valider');
    await poserDecision({ facture_id: fe, etablissement_id: a1.ag, alertes, motif: 'Appelé le gérant au numéro de son site' });
    assert.equal(facture(fe), 'acceptee|lea@exemple.fr||true');
    assert.equal(parOuDecision(fe), 'ecran');
    assert.equal(admin(`select acceptee_malgre_alerte::text || '|' || motif_acceptation || '|' || (alertes_a_la_decision -> 0 ->> 'code') || '|' || (alertes_a_la_decision -> 0 ->> 'niveau') from public.factures where id = '${fe}'`),
      'true|Appelé le gérant au numéro de son site|iban-partage|rouge');
    const qui = { voie: 'assistant_claude' };
    assert.equal((await refusDecision({ facture_id: fc, etablissement_id: a1.ag }, qui))?.detail, 'iban_faux_ailleurs_non_confirme');
    assert.equal(facture(fc).split('|')[0], 'a_valider');
    await poserDecision({ facture_id: fc, etablissement_id: a1.ag, alertes, motif: 'La personne a appelé le gérant' }, qui);
    assert.equal(parOuDecision(fc), 'assistant:claude');
  });
  await verifier('A1-4 écran : relier_chantier → chantier écrit ; une 2e fois → refus traduit (jamais le texte de pg)', async () => {
    const r = await appel('POST', '/action/relier_chantier', NAV('lea'), { facture_id: a1.f3, chantier_id: idA });
    assert.deepEqual([r.statut, r.json], [200, { ok: true }], JSON.stringify(r.json));
    assert.equal(facture(a1.f3).split('|')[2], idA);
    const encore = await appel('POST', '/action/relier_chantier', NAV('lea'), { facture_id: a1.f3, chantier_id: idA });
    assert.equal(encore.statut, 409, JSON.stringify(encore.json));
    assert.ok(!/Liaison|raise|exception/.test(encore.json.message ?? ''), encore.json.message);
  });
  await verifier('A32 écran : changer_chantier → nouveau chantier, la décision ne bouge pas, journal (ancien, nouveau, qui, ecran) ; même chantier → 409 ; n8n → 403 ; A66 : ancien chantier périmé → 409 chantier_a_change, absent → 400', async () => {
    const c = await appel('POST', '/action/creer_chantier', NAV('lea'), { nom: 'Chantier A32' });
    assert.equal(c.statut, 200, JSON.stringify(c.json));
    const ch2 = c.json.chantier_id;
    const avant = facture(a1.f3);
    const decisions = admin(`select count(*) from public.factures_decisions where facture_id = '${a1.f3}'`);
    const r = await appel('POST', '/action/changer_chantier', NAV('lea'), { facture_id: a1.f3, ancien_chantier_id: idA, chantier_id: ch2 });
    assert.deepEqual([r.statut, r.json], [200, { ok: true }], JSON.stringify(r.json));
    assert.equal(facture(a1.f3), avant.replace(`|${idA}|`, `|${ch2}|`), 'seul le chantier change');
    assert.equal(admin(`select count(*) from public.factures_decisions where facture_id = '${a1.f3}'`), decisions, 'aucune décision ajoutée');
    assert.equal(admin(`select (avant ->> 'chantier_id') || '|' || (apres ->> 'chantier_id') || '|' || qui || '|' || coalesce(par_ou, '') from public.journal_modifications
      where table_nom = 'factures' and enregistrement_id = '${a1.f3}' and action = 'relier_chantier' order by id desc limit 1`), `${idA}|${ch2}|lea@exemple.fr|ecran`);
    const meme = await appel('POST', '/action/changer_chantier', NAV('lea'), { facture_id: a1.f3, ancien_chantier_id: ch2, chantier_id: ch2 });
    assert.deepEqual([meme.statut, meme.json.code, meme.json.message], [409, 'meme_chantier', ab.MESSAGES_GESTES.meme_chantier[1]]);
    const robot = await appel('POST', '/action/changer_chantier', N, { facture_id: a1.f3, ancien_chantier_id: ch2, chantier_id: idA });
    assert.deepEqual([robot.statut, robot.json.code], [403, 'personne_obligatoire']);
    assert.equal((await appel('POST', '/rest/v1/rpc/changer_chantier_facture', N, {})).statut, 403);
    // A66 (034) : un ancien chantier périmé (l'écran croit encore la facture sur idA) → 409 chantier_a_change, rien ne change, rien au journal.
    const lignesJournal = admin(`select count(*) from public.journal_modifications where enregistrement_id = '${a1.f3}'`);
    const perime = await appel('POST', '/action/changer_chantier', NAV('lea'), { facture_id: a1.f3, ancien_chantier_id: idA, chantier_id: idA });
    assert.deepEqual([perime.statut, perime.json.code, perime.json.message], [409, 'chantier_a_change', ab.MESSAGE_CHANTIER_A_CHANGE]);
    assert.equal(facture(a1.f3), avant.replace(`|${idA}|`, `|${ch2}|`), 'A66 : rien ne change');
    assert.equal(admin(`select count(*) from public.journal_modifications where enregistrement_id = '${a1.f3}'`), lignesJournal, 'A66 : rien au journal');
    // A66 : sans l'ancien chantier → 400 ancien_chantier_obligatoire, avant la base.
    const sans = await appel('POST', '/action/changer_chantier', NAV('lea'), { facture_id: a1.f3, chantier_id: idA });
    assert.deepEqual([sans.statut, sans.json.code], [400, 'ancien_chantier_obligatoire']);
    // Retour au chantier de départ (les essais suivants l'attendent), par l'assistant : par_ou = assistant.
    assert.deepEqual(await achats.executer({ voie: 'assistant', email: 'lea@exemple.fr' }, { action: 'changer_chantier', facture_id: a1.f3, ancien_chantier_id: ch2, chantier_id: idA }), { ok: true });
    assert.equal(facture(a1.f3), avant);
  });
  await verifier('A64-9 facture de test (036) : écran marque (journal ecran), 2e fois sans effet, vue v_factures_test lisible ; n8n → 403 ; assistant démarque (par_ou assistant:claude) ; fournisseur de test → par_fournisseur, démarquer → 409 test_par_fournisseur', async () => {
    const vue = async () => (await appel('GET', `/rest/v1/v_factures_test?select=marquee,par_fournisseur&facture_id=eq.${a1.f3}`, NAV('lea'))).json;
    const avant = facture(a1.f3);
    assert.deepEqual(await vue(), []);
    const r = await appel('POST', '/action/marquer_test_facture', NAV('lea'), { facture_id: a1.f3 });
    assert.deepEqual([r.statut, r.json], [200, { ok: true }], JSON.stringify(r.json));
    assert.deepEqual(await vue(), [{ marquee: true, par_fournisseur: false }]);
    assert.equal(dernierJournal('factures', a1.f3), 'modification|lea@exemple.fr|ecran');
    assert.equal(facture(a1.f3), avant, 'la décision et le chantier ne bougent pas');
    const lignesJournal = admin(`select count(*) from public.journal_modifications where enregistrement_id = '${a1.f3}'`);
    assert.equal((await appel('POST', '/action/marquer_test_facture', NAV('lea'), { facture_id: a1.f3 })).statut, 200);
    assert.equal(admin(`select count(*) from public.journal_modifications where enregistrement_id = '${a1.f3}'`), lignesJournal, 'déjà marquée : rien au journal');
    const robot = await appel('POST', '/action/demarquer_test_facture', N, { facture_id: a1.f3 });
    assert.deepEqual([robot.statut, robot.json.code], [403, 'personne_obligatoire']);
    assert.equal((await appel('POST', '/rest/v1/rpc/marquer_test_facture', N, {})).statut, 403);
    assert.deepEqual(await achats.executer({ voie: 'assistant_claude', email: 'lea@exemple.fr' }, { action: 'demarquer_test_facture', facture_id: a1.f3 }), { ok: true });
    assert.deepEqual(await vue(), []);
    assert.equal(dernierJournal('factures', a1.f3), 'modification|lea@exemple.fr|assistant:claude');
    // Q2 : un fournisseur coché « test » rend toutes ses factures de test ; on ne peut pas en démarquer une.
    assert.equal((await appel('POST', '/action/modifier_fournisseur', NAV('jerome'), { id: i6.four, champs: { essai: true } })).statut, 200);
    assert.deepEqual(await vue(), [{ marquee: false, par_fournisseur: true }]);
    const refus = await appel('POST', '/action/demarquer_test_facture', NAV('lea'), { facture_id: a1.f3 });
    assert.deepEqual([refus.statut, refus.json.code, refus.json.message], [409, 'test_par_fournisseur', ab.MESSAGES_TEST.test_par_fournisseur[1]]);
    assert.equal((await appel('POST', '/action/modifier_fournisseur', NAV('jerome'), { id: i6.four, champs: { essai: false } })).statut, 200);
    assert.deepEqual(await vue(), [], 'décoché : la facture redevient vraie');
  });
  await verifier('A1-4 / A1-6 n8n : creer_agence → { ok, agence_id, fournisseur_id, existait: false }, journal « n8n » ; creer_chantier et modifier_chantier signés n8n', async () => {
    const r = await appel('POST', '/action/creer_agence', N, { nom_fournisseur: 'Fournisseur A1 n8n', nom_agence: 'Agence A1', ville: 'Ville A1' });
    assert.equal(r.statut, 200, JSON.stringify(r.json));
    assert.match(r.json.agence_id, /^[0-9a-f-]{36}$/);
    assert.match(r.json.fournisseur_id, /^[0-9a-f-]{36}$/);
    assert.equal(r.json.existait, false);
    assert.equal(dernierJournal('etablissements_fournisseur', r.json.agence_id).split('|').slice(1).join('|'), 'n8n|n8n');
    const c = await appel('POST', '/action/creer_chantier', N, { nom: 'Chantier A1 n8n', client: 'Client A1' });
    assert.equal(c.statut, 200, JSON.stringify(c.json));
    a1.ch = c.json.chantier_id;
    assert.match(a1.ch, /^[0-9a-f-]{36}$/);
    assert.equal(admin(`select par_ou from public.chantiers where id = '${a1.ch}'`), 'n8n');
    const m = await appel('POST', '/action/modifier_chantier', N, { id: a1.ch, champs: { client: 'Client A1 bis' } });
    assert.deepEqual([m.statut, m.json], [200, { ok: true }], JSON.stringify(m.json));
    assert.equal(admin(`select client || '|' || par_ou from public.chantiers where id = '${a1.ch}'`), 'Client A1 bis|n8n');
  });
  await verifier('A1-4 écran : creer_chantier → chantier_id, par_ou = ecran ; modifier_chantier par l’assistant → par_ou = assistant', async () => {
    const c = await appel('POST', '/action/creer_chantier', NAV('lea'), { nom: 'Chantier A1 écran', budget_ht: 100 });
    assert.equal(c.statut, 200, JSON.stringify(c.json));
    assert.equal(admin(`select par_ou from public.chantiers where id = '${c.json.chantier_id}'`), 'ecran');
    assert.deepEqual(await achats.executer({ voie: 'assistant', email: 'lea@exemple.fr' }, { action: 'modifier_chantier', id: c.json.chantier_id, champs: { client: 'Client A1 assistant' } }), { ok: true });
    assert.equal(admin(`select client || '|' || par_ou from public.chantiers where id = '${c.json.chantier_id}'`), 'Client A1 assistant|assistant');
  });
  await verifier('A40 le code d’un chantier ne change jamais : /action/modifier_chantier avec un code → 409 avant la base (écran, n8n) ; écriture directe de n8n → 400 cle_metier_figee ; le reste se modifie', async () => {
    const code = admin(`select code from public.chantiers where id = '${a1.ch}'`);
    assert.match(code, /^CH-[0-9]{4,}$/, 'code donné par la base à la création');
    for (const qui of [NAV('lea'), N]) {
      const m = await appel('POST', '/action/modifier_chantier', qui, { id: a1.ch, champs: { code: 'CH-9999', client: 'Client A40' } });
      assert.deepEqual([m.statut, m.json?.code, m.json?.message], [409, 'chantier_code_fige', ab.MESSAGE_CODE_CHANTIER_FIGE], JSON.stringify(m.json));
    }
    const p = await appel('PATCH', `/rest/v1/chantiers?id=eq.${a1.ch}`, N, { code: 'CH-9998' });
    assert.deepEqual([p.statut, p.json?.details], [400, 'cle_metier_figee'], JSON.stringify(p.json));
    // Sans code (voie de l'assistant) : la modification passe ; le code reste celui donné par la base.
    let refus = null;
    try { await achats.executer({ voie: 'assistant', email: 'lea@exemple.fr' }, { action: 'modifier_chantier', id: a1.ch, champs: { client: 'Client A40' } }); } catch (e) { refus = e; }
    assert.equal(refus, null, 'sans code : la modification passe');
    assert.equal(admin(`select code || '|' || client from public.chantiers where id = '${a1.ch}'`), `${code}|Client A40`);
  });
  await verifier('A40 bis création : /action/creer_chantier accepte un code choisi (facultatif) ; ensuite il ne change plus', async () => {
    const c = await appel('POST', '/action/creer_chantier', NAV('lea'), { nom: 'Chantier A40 code choisi', code: 'A40-PORTE' });
    assert.equal(c.statut, 200, JSON.stringify(c.json));
    assert.equal(admin(`select code from public.chantiers where id = '${c.json.chantier_id}'`), 'A40-PORTE');
    const m = await appel('POST', '/action/modifier_chantier', NAV('lea'), { id: c.json.chantier_id, champs: { code: 'A40-AUTRE' } });
    assert.equal(m.statut, 409, JSON.stringify(m.json));
  });
  await verifier('A1-4 A57 articles (renversé par 040) + R1 : valider_rapprochement, dissocier (écran), suggestion de n8n refusée (assistant Claude) : l’article est libre, la PAIRE refusée est retenue (qui, par_ou = assistant:claude) ; puis retour en arrière (écran) ; valide_par = l’e-mail', async () => {
    const art = admin(`select id from public.articles_fournisseur where fournisseur_id = '${i6.four}' order by cree_le, id limit 1`);
    const v = await appel('POST', '/action/valider_rapprochement', NAV('lea'), { article_fournisseur_id: art, article_reference_id: refV5, coefficient: 2 });
    assert.deepEqual([v.statut, v.json], [200, { ok: true }], JSON.stringify(v.json));
    assert.equal(admin(`select article_reference_id || '|' || coefficient::text || '|' || valide_par from public.rapprochements_articles where article_fournisseur_id = '${art}'`), `${refV5}|2|lea@exemple.fr`);
    const d = await appel('POST', '/action/dissocier_rapprochement', NAV('lea'), { article_fournisseur_id: art });
    assert.deepEqual([d.statut, d.json], [200, { ok: true }], JSON.stringify(d.json));
    assert.equal(admin(`select count(*) from public.rapprochements_articles where article_fournisseur_id = '${art}'`), '0');
    // A81 (038) : la dissociation a désactivé refV5 (plus aucun rapprochement) ; une suggestion de n8n vers une référence désactivée est refusée,
    // rien n'est écrit. Puis la référence est remise active à la main (comme si un autre article l'avait reprise) pour la suite du parcours.
    assert.equal(admin(`select actif::text from public.articles_reference where id = '${refV5}'`), 'false');
    const inactive = await appel('POST', '/rest/v1/rpc/suggerer_rapprochement', N, { p_article_fournisseur_id: art, p_article_reference_id: refV5, p_coefficient: 1, p_qui: 'n8n' });
    assert.deepEqual([inactive.statut, inactive.json.details], [400, 'reference_inactive'], JSON.stringify(inactive.json));
    assert.equal(admin(`select count(*) from public.rapprochements_articles where article_fournisseur_id = '${art}'`), '0');
    admin(`select set_config('app.utilisateur', 'migration', false), set_config('app.espace_id', (select espace_id from public.articles_reference where id = '${refV5}'), false); update public.articles_reference set actif = true where id = '${refV5}'`);
    const s = await appel('POST', '/rest/v1/rpc/suggerer_rapprochement', N, { p_article_fournisseur_id: art, p_article_reference_id: refV5, p_coefficient: 1, p_qui: 'n8n' });
    assert.equal(s.statut, 200, JSON.stringify(s.json));
    assert.deepEqual(await achats.executer({ voie: 'assistant_claude', email: 'lea@exemple.fr' }, { action: 'refuser_suggestion', article_fournisseur_id: art }), { ok: true });
    // R1 (040, renverse A57) : la paire refusée est retenue (qui = l'e-mail de la connexion, par où = assistant:claude) ; plus de rapprochement : l'article est libre.
    assert.equal(admin(`select article_reference_id || '|' || refuse_par || '|' || par_ou from public.suggestions_refusees_tous where article_fournisseur_id = '${art}' and archive_le is null`),
      `${refV5}|lea@exemple.fr|assistant:claude`);
    assert.equal(admin(`select count(*) from public.rapprochements_articles where article_fournisseur_id = '${art}'`), '0');
    // R2 : n8n repropose la même paire : rien n'est écrit, sans erreur.
    const encoreN8n = await appel('POST', '/rest/v1/rpc/suggerer_rapprochement', N, { p_article_fournisseur_id: art, p_article_reference_id: refV5, p_coefficient: 1, p_qui: 'n8n' });
    assert.equal(encoreN8n.statut, 200, JSON.stringify(encoreN8n.json));
    assert.equal(admin(`select count(*) from public.rapprochements_articles where article_fournisseur_id = '${art}'`), '0');
    // A57 : refuser puis revenir en arrière (« Annuler » de la bulle) : la suggestion lue avant revient, suggérée par l'IA, même coefficient ; journal par l'écran.
    const p = await appel('POST', '/action/annuler_refus_suggestion', NAV('lea'), { article_fournisseur_id: art, article_reference_id: refV5, coefficient: 1 });
    assert.deepEqual([p.statut, p.json], [200, { ok: true }], JSON.stringify(p.json));
    assert.equal(admin(`select article_reference_id || '|' || coefficient::text || '|' || suggere_par_ia::text || '|' || (valide_le is null)::text from public.rapprochements_articles where article_fournisseur_id = '${art}'`), `${refV5}|1|true|true`);
    assert.equal(admin(`select count(*) from public.journal_modifications where action = 'reprise de suggestion' and qui = 'lea@exemple.fr' and apres ->> 'annulation_du_refus' = 'true' and enregistrement_id = '${art}'`), '1');
    // 040 : l'« Annuler » archive aussi le refus de la paire.
    assert.equal(admin(`select count(*) from public.suggestions_refusees_tous where article_fournisseur_id = '${art}' and archive_le is null`), '0');
    // Deux fois de suite : la suggestion est déjà revenue → 409 deja_rapproche (phrase de la porte, sans parler d'un bouton).
    const encore = await appel('POST', '/action/annuler_refus_suggestion', NAV('lea'), { article_fournisseur_id: art, article_reference_id: refV5, coefficient: 1 });
    assert.deepEqual([encore.statut, encore.json.code], [409, 'deja_rapproche'], JSON.stringify(encore.json));
    assert.match(encore.json.message, /la suggestion n’est pas revenue/);
    // Valeurs mal formées : refusées avant la base.
    const mauvais = await appel('POST', '/action/annuler_refus_suggestion', NAV('lea'), { article_fournisseur_id: art, article_reference_id: refV5, coefficient: 0 });
    assert.equal(mauvais.statut, 400, JSON.stringify(mauvais.json));
    // L'ancienne reprise reste à la porte (maison de Jérôme, assistants) : l'article a déjà sa suggestion (revenue) → 409, rien n'est écrit (renversé par 040 :
    // ce n'est plus « aucun refus », le refus a été archivé par l'annulation).
    const ancienne = await appel('POST', '/action/reprendre_suggestion', NAV('lea'), { article_fournisseur_id: art });
    assert.equal(ancienne.statut, 409, JSON.stringify(ancienne.json));
    // Relecture Fable : un autre coefficient que celui du dernier refus (journal) → 409 refus_introuvable, rien n'est écrit ; le bon revient ensuite.
    assert.deepEqual(await achats.executer({ voie: 'assistant_claude', email: 'lea@exemple.fr' }, { action: 'refuser_suggestion', article_fournisseur_id: art }), { ok: true });
    const autre = await appel('POST', '/action/annuler_refus_suggestion', NAV('lea'), { article_fournisseur_id: art, article_reference_id: refV5, coefficient: 3 });
    assert.deepEqual([autre.statut, autre.json.code], [409, 'refus_introuvable'], JSON.stringify(autre.json));
    assert.equal(admin(`select count(*) from public.rapprochements_articles where article_fournisseur_id = '${art}'`), '0');
    const bon = await appel('POST', '/action/annuler_refus_suggestion', NAV('lea'), { article_fournisseur_id: art, article_reference_id: refV5, coefficient: 1 });
    assert.deepEqual([bon.statut, bon.json], [200, { ok: true }], JSON.stringify(bon.json));
    a1.art = art;
  });
  // ———————————————— Refus mémorisé (migration 040) : « Oublier ce refus » (une personne seulement), la vue des refus lue par l'écran
  await verifier('R1 écran : /action/refuser_suggestion → la paire refusée est retenue, refuse_par = l’e-mail du jeton, par_ou = ecran ; la vue v_refus_rapprochements se lit par la porte', async () => {
    const r = await appel('POST', '/action/refuser_suggestion', NAV('lea'), { article_fournisseur_id: a1.art });
    assert.deepEqual([r.statut, r.json], [200, { ok: true }], JSON.stringify(r.json));
    assert.equal(admin(`select refuse_par || '|' || par_ou from public.suggestions_refusees_tous where article_fournisseur_id = '${a1.art}' and article_reference_id = '${refV5}' and archive_le is null`),
      'lea@exemple.fr|ecran');
    const v = await appel('GET', `/rest/v1/v_refus_rapprochements?select=article_fournisseur_id,article_reference_id,refuse_par,refuse_le,par_ou&article_fournisseur_id=eq.${a1.art}`, NAV('lea'));
    assert.equal(v.statut, 200, JSON.stringify(v.json));
    assert.deepEqual(v.json.map((l) => [l.article_reference_id, l.refuse_par, l.par_ou]), [[refV5, 'lea@exemple.fr', 'ecran']]);
    await propre();
  });
  await verifier('R6 écran : /action/oublier_refus_suggestion → 200, refus archivé, journal « archiver » signé lea et ecran ; 2e fois 409 refus_introuvable (phrase de la porte) ; n8n 403 (action et /rpc) ; clé en trop 400', async () => {
    const n = await appel('POST', '/action/oublier_refus_suggestion', N, { article_fournisseur_id: a1.art, article_reference_id: refV5 });
    assert.equal(n.statut, 403, JSON.stringify(n.json));
    assert.equal((await appel('POST', '/rest/v1/rpc/oublier_refus_suggestion', N, { p_article_fournisseur_id: a1.art, p_article_reference_id: refV5, p_qui: 'n8n' })).statut, 403);
    const trop = await appel('POST', '/action/oublier_refus_suggestion', NAV('lea'), { article_fournisseur_id: a1.art, article_reference_id: refV5, p_qui: 'pirate@exemple.fr' });
    assert.equal(trop.statut, 400, JSON.stringify(trop.json));
    const r = await appel('POST', '/action/oublier_refus_suggestion', NAV('lea'), { article_fournisseur_id: a1.art, article_reference_id: refV5 });
    assert.deepEqual([r.statut, r.json], [200, { ok: true }], JSON.stringify(r.json));
    assert.equal(admin(`select count(*) from public.suggestions_refusees_tous where article_fournisseur_id = '${a1.art}' and archive_le is null`), '0');
    assert.equal(admin(`select action || '|' || qui || '|' || coalesce(par_ou, '') || '|' || (apres ->> 'raison') from public.journal_modifications where table_nom = 'suggestions_refusees' and enregistrement_id = '${a1.art}' and action = 'archiver' order by id desc limit 1`),
      'archiver|lea@exemple.fr|ecran|oubli du refus');
    const encore = await appel('POST', '/action/oublier_refus_suggestion', NAV('lea'), { article_fournisseur_id: a1.art, article_reference_id: refV5 });
    assert.deepEqual([encore.statut, encore.json.code, encore.json.message], [409, 'refus_introuvable', ab.MESSAGES_GESTES.refus_introuvable[1]], JSON.stringify(encore.json));
    // Remise en état pour la suite : la suggestion revient (l'IA peut reproposer la paire oubliée). Le refus de R1 a laissé refV5 sans rapprochement,
    // donc désactivée (038) : on la remet active à la main, comme dans A57, avant la nouvelle suggestion.
    admin(`select set_config('app.utilisateur', 'migration', false), set_config('app.espace_id', (select espace_id from public.articles_reference where id = '${refV5}'), false); update public.articles_reference set actif = true where id = '${refV5}'`);
    const s = await appel('POST', '/rest/v1/rpc/suggerer_rapprochement', N, { p_article_fournisseur_id: a1.art, p_article_reference_id: refV5, p_coefficient: 1, p_qui: 'n8n' });
    assert.equal(s.statut, 200, JSON.stringify(s.json));
    assert.equal(admin(`select article_reference_id from public.rapprochements_articles where article_fournisseur_id = '${a1.art}'`), refV5);
    await propre();
  });
  // ———————————————— PR A43 b (migration 029) : défaire un groupe en un geste ; un groupe ne descend plus à 1 article (sur la VRAIE base, pas une fausse)
  const a43b = {};
  await verifier('A43b-0 préparation : un groupe de 2 articles validés par la porte (écran)', async () => {
    const x = psql('plan', ['-t', '-A', '-F', '|', '-f', AIDES, '-c', "select set_config('app.par_ou', 'ecran', false)", '-c', "select pg_temp.entrer('esp-a', 'lea@exemple.fr')",
      '-c', `select string_agg(public.article_pour_ligne('${i6.four}', 'REF-A43B-' || n, 'Sable A43b ' || n, 'kg', null, null, 'lea@exemple.fr', null)::text, ',' order by n) from generate_series(1, 2) n`]);
    if (x.status) throw new Error(x.stderr);
    a43b.arts = x.stdout.trim().split('\n').at(-1).split(',');
    assert.equal(a43b.arts.length, 2);
    const ref = await appel('POST', '/action/creer_article_reference', NAV('lea'), { nom: 'Sable du groupe A43b', unite_reference: 'kg' });
    assert.equal(ref.statut, 200, JSON.stringify(ref.json));
    a43b.ref = ref.json.article_reference_id;
    for (const art of a43b.arts) {
      const v = await appel('POST', '/action/valider_rapprochement', NAV('lea'), { article_fournisseur_id: art, article_reference_id: a43b.ref, coefficient: 1 });
      assert.deepEqual([v.statut, v.json], [200, { ok: true }], JSON.stringify(v.json));
    }
    assert.equal(admin(`select count(*) from public.rapprochements_articles where article_reference_id = '${a43b.ref}' and valide_le is not null`), '2');
  });
  await verifier('A43b-2 écran : /action/dissocier_rapprochement sur un groupe de 2 → 409 groupe_un_seul_article (phrase de la porte), rien ne change, rien au journal', async () => {
    const r = await appel('POST', '/action/dissocier_rapprochement', NAV('lea'), { article_fournisseur_id: a43b.arts[0] });
    assert.deepEqual([r.statut, r.json.code, r.json.message], [409, 'groupe_un_seul_article', ab.MESSAGES_GESTES.groupe_un_seul_article[1]], JSON.stringify(r.json));
    assert.ok(!/Dissociation|raise|exception|Annuler/.test(r.json.message), r.json.message);
    assert.equal(admin(`select count(*) from public.rapprochements_articles where article_reference_id = '${a43b.ref}' and valide_le is not null`), '2', 'les 2 restent rattachés');
    assert.equal(admin(`select count(*) from public.journal_modifications where table_nom = 'rapprochements_articles' and action = 'dissociation' and enregistrement_id in ('${a43b.arts.join("', '")}')`), '0');
    await propre();
  });
  await verifier('A60 écran (031) : /action/valider_rapprochement qui sort un article d’un groupe validé de 2 vers une autre référence → 409 groupe_un_seul_article, rien ne bouge', async () => {
    const avant = admin(`select count(*) from public.journal_modifications where table_nom = 'rapprochements_articles' and enregistrement_id in ('${a43b.arts.join("', '")}')`);
    const r = await appel('POST', '/action/valider_rapprochement', NAV('lea'), { article_fournisseur_id: a43b.arts[0], article_reference_id: refV5, coefficient: 1 });
    assert.deepEqual([r.statut, r.json.code, r.json.message], [409, 'groupe_un_seul_article', ab.MESSAGES_GESTES.groupe_un_seul_article[1]], JSON.stringify(r.json));
    assert.ok(!/Validation|raise|exception/.test(r.json.message), r.json.message);
    assert.equal(admin(`select count(*) from public.rapprochements_articles where article_reference_id = '${a43b.ref}' and valide_le is not null`), '2', 'les 2 restent rattachés');
    assert.equal(admin(`select count(*) from public.journal_modifications where table_nom = 'rapprochements_articles' and enregistrement_id in ('${a43b.arts.join("', '")}')`), avant, 'rien au journal');
    await propre();
  });
  await verifier('A43b-5 écran : /action/defaire_groupe avec un article en moins, ou un article en plus, que les validés → 409 groupe_a_relire, rien ne bouge', async () => {
    const autre = admin(`select id from public.articles_fournisseur where fournisseur_id = '${i6.four}' and id not in ('${a43b.arts.join("', '")}') order by cree_le, id limit 1`);
    for (const ids of [[a43b.arts[0]], [...a43b.arts, autre]]) {
      const r = await appel('POST', '/action/defaire_groupe', NAV('lea'), { article_reference_id: a43b.ref, article_fournisseur_ids: ids });
      assert.deepEqual([r.statut, r.json.code, r.json.message], [409, 'groupe_a_relire', ab.MESSAGES_GESTES.groupe_a_relire[1]], JSON.stringify(r.json));
    }
    assert.equal(admin(`select count(*) from public.rapprochements_articles where article_reference_id = '${a43b.ref}' and valide_le is not null`), '2', 'les 2 restent rattachés');
    assert.equal(admin(`select count(*) from public.journal_modifications where table_nom = 'rapprochements_articles' and action = 'dissociation' and enregistrement_id in ('${a43b.arts.join("', '")}')`), '0');
    await propre();
  });
  await verifier('A43b-1 écran : /action/defaire_groupe défait VRAIMENT le groupe de 2 en un appel : les 2 articles libres, 2 lignes « dissociation » signées lea et ecran, référence désactivée', async () => {
    const r = await appel('POST', '/action/defaire_groupe', NAV('lea'), { article_reference_id: a43b.ref, article_fournisseur_ids: [...a43b.arts].reverse() });
    assert.deepEqual([r.statut, r.json], [200, { ok: true }], JSON.stringify(r.json));
    assert.equal(admin(`select count(*) from public.rapprochements_articles where article_fournisseur_id in ('${a43b.arts.join("', '")}')`), '0', 'les 2 articles sont libres');
    for (const art of a43b.arts) assert.equal(dernierJournal('rapprochements_articles', art), 'dissociation|lea@exemple.fr|ecran', art);
    assert.equal(admin(`select actif::text from public.articles_reference where id = '${a43b.ref}'`), 'false');
    // Rien à défaire une 2e fois : refus traduit (la liste a changé).
    const encore = await appel('POST', '/action/defaire_groupe', NAV('lea'), { article_reference_id: a43b.ref, article_fournisseur_ids: a43b.arts });
    assert.deepEqual([encore.statut, encore.json.code], [409, 'rapprochement_introuvable'], JSON.stringify(encore.json));
    await propre();
  });
  // ———————————————— A75 (migration 035) : « Sans équivalent » (une personne seulement), et la vue « Poids € » lue par l'écran
  await verifier('A75-4.2 écran : /action/marquer_sans_equivalent → 200 + article_reference_id, rapprochement validé seul (coefficient 1), journal signé lea et ecran ; 2e fois 409 deja_rapproche ; clé en trop 400', async () => {
    const x = psql('plan', ['-t', '-A', '-f', AIDES, '-c', "select set_config('app.par_ou', 'ecran', false)", '-c', "select pg_temp.entrer('esp-a', 'lea@exemple.fr')",
      '-c', `select public.article_pour_ligne('${i6.four}', 'REF-A75-1', 'Tuyau A75', 'ml', null, null, 'lea@exemple.fr', null)`]);
    if (x.status) throw new Error(x.stderr);
    const art = x.stdout.trim().split('\n').at(-1);
    assert.match(art, /^[0-9a-f-]{36}$/);
    const r = await appel('POST', '/action/marquer_sans_equivalent', NAV('lea'), { article_fournisseur_id: art });
    assert.equal(r.statut, 200, JSON.stringify(r.json));
    assert.match(r.json.article_reference_id, /^[0-9a-f-]{36}$/);
    assert.equal(admin(`select nom || '|' || unite_reference from public.articles_reference where id = '${r.json.article_reference_id}'`), 'Tuyau A75|ml');
    assert.equal(admin(`select article_reference_id || '|' || coefficient::text || '|' || (valide_le is not null)::text || '|' || valide_par from public.rapprochements_articles where article_fournisseur_id = '${art}'`),
      `${r.json.article_reference_id}|1|true|lea@exemple.fr`);
    assert.equal(dernierJournal('rapprochements_articles', art), 'validation|lea@exemple.fr|ecran');
    assert.equal(dernierJournal('articles_reference', r.json.article_reference_id), 'creation|lea@exemple.fr|ecran');
    const encore = await appel('POST', '/action/marquer_sans_equivalent', NAV('lea'), { article_fournisseur_id: art });
    assert.deepEqual([encore.statut, encore.json.code, encore.json.message], [409, 'deja_rapproche', 'Cet article a déjà un rapprochement ou une suggestion (la liste a changé entre-temps) : recharge la liste.'], JSON.stringify(encore.json));
    const trop = await appel('POST', '/action/marquer_sans_equivalent', NAV('lea'), { article_fournisseur_id: art, p_qui: 'pirate@exemple.fr' });
    assert.deepEqual([trop.statut, trop.json.code], [400, 'demande_invalide'], JSON.stringify(trop.json));
    // Remis libre pour la suite (dissocier un article seul est permis, 029).
    const d = await appel('POST', '/action/dissocier_rapprochement', NAV('lea'), { article_fournisseur_id: art });
    assert.deepEqual([d.statut, d.json], [200, { ok: true }], JSON.stringify(d.json));
    await propre();
  });
  await verifier('A75-1 écran : la vue v_td_articles_poids se lit par la porte (colonnes nommées) ; n8n : /action/marquer_sans_equivalent 403 avant la base, /rpc 403', async () => {
    const v = await appel('GET', '/rest/v1/v_td_articles_poids?select=article_fournisseur_id,achete_ht_12_mois,nb_factures_12_mois,poids&order=article_fournisseur_id', NAV('lea'));
    assert.equal(v.statut, 200, JSON.stringify(v.json));
    assert.ok(Array.isArray(v.json) && v.json.length > 0);
    assert.ok(v.json.every((l) => ['A', 'B', 'C'].includes(l.poids)), JSON.stringify(v.json.slice(0, 3)));
    const n = await appel('POST', '/action/marquer_sans_equivalent', N, { article_fournisseur_id: a1.art });
    assert.deepEqual([n.statut, n.json.code], [403, 'personne_obligatoire'], JSON.stringify(n.json));
    assert.equal((await appel('POST', '/rest/v1/rpc/marquer_sans_equivalent', N, { p_article_fournisseur_id: a1.art, p_qui: 'n8n' })).statut, 403);
    await propre();
  });
  // ———————————————— 043 (idée 13) : décider d'une hausse (une personne seulement), lire l'état des hausses et l'historique par la porte
  await verifier('H-P6 écran : v_hausses_etat et v_decisions_hausses se lisent par la porte (colonnes nommées) ; la table decisions_hausses jamais en direct', async () => {
    const e = await appel('GET', '/rest/v1/v_hausses_etat?select=article_fournisseur_id,en_hausse,a_traiter,decision,prix_dernier,date_dernier&order=article_fournisseur_id', NAV('lea'));
    assert.equal(e.statut, 200, JSON.stringify(e.json));
    assert.ok(Array.isArray(e.json));
    // 132 : v_hausses_avant (131) reste lisible par la porte une version de plus (anciens écrans) ; v_hausses_passage est la source.
    const av = await appel('GET', '/rest/v1/v_hausses_avant?select=article_fournisseur_id,nb_dates,date_avant,prix_avant&order=article_fournisseur_id', NAV('lea'));
    assert.equal(av.statut, 200, JSON.stringify(av.json));
    assert.ok(Array.isArray(av.json));
    // 132 : la source du prix d'avant (v_hausses_passage : + date_passage) se lit aussi par la porte.
    const pa = await appel('GET', '/rest/v1/v_hausses_passage?select=article_fournisseur_id,nb_dates,date_avant,prix_avant,date_passage&order=article_fournisseur_id', NAV('lea'));
    assert.equal(pa.statut, 200, JSON.stringify(pa.json));
    assert.ok(Array.isArray(pa.json));
    const d = await appel('GET', '/rest/v1/v_decisions_hausses?select=id,decision,decide_par,archive_le&order=id', NAV('lea'));
    assert.equal(d.statut, 200, JSON.stringify(d.json));
    assert.notEqual((await appel('GET', '/rest/v1/decisions_hausses?select=id&order=id', NAV('lea'))).statut, 200);
    await propre();
  });
  await verifier('H-P7 écran : décider sur un article qui n’est pas en hausse → 409 pas_en_hausse, rien n’est écrit ; clé en trop 400 ; n8n 403 par /action et /rpc', async () => {
    const avant = admin('select count(*) from public.decisions_hausses');
    const r = await appel('POST', '/action/decider_hausse', NAV('lea'), { article_fournisseur_id: a1.art, decision: 'acceptee', date_prix_dernier: '2026-11-20', prix_dernier: 1 });
    assert.deepEqual([r.statut, r.json.code], [409, 'pas_en_hausse'], JSON.stringify(r.json));
    const trop = await appel('POST', '/action/decider_hausse', NAV('lea'), { article_fournisseur_id: a1.art, decision: 'acceptee', date_prix_dernier: '2026-11-20', prix_dernier: 1, p_qui: 'pirate@exemple.fr' });
    assert.deepEqual([trop.statut, trop.json.code], [400, 'demande_invalide'], JSON.stringify(trop.json));
    const n = await appel('POST', '/action/decider_hausse', N, { article_fournisseur_id: a1.art, decision: 'acceptee', date_prix_dernier: '2026-11-20', prix_dernier: 1 });
    assert.deepEqual([n.statut, n.json.code], [403, 'personne_obligatoire'], JSON.stringify(n.json));
    assert.equal((await appel('POST', '/rest/v1/rpc/decider_hausse', N, { p_article_fournisseur_id: a1.art, p_decision: 'acceptee', p_qui: 'n8n' })).statut, 403);
    assert.equal(admin('select count(*) from public.decisions_hausses'), avant, 'rien n’est écrit');
    await propre();
  });
  // ———————————————— 118 (NG1) : accepter plusieurs hausses d'un coup. Le jeu d'essai n'a pas de vraie hausse : on prouve ici les refus de la VRAIE porte devant une vraie base (rien n'est écrit) ;
  // l'acceptation de 6 articles, le tout ou rien et la trace sont prouvés par outils/base/tests/118_accepter_hausses.sql.
  await verifier('NG-P8 écran : accepter_hausses : un lot dont un article n’est pas en hausse → 409 pas_en_hausse avec l’article en cause, rien n’est écrit ; liste vide, doublon, clé en trop : 400 ; n8n 403', async () => {
    const avant = admin('select count(*) from public.decisions_hausses');
    const h = { article_fournisseur_id: a1.art, date_prix_dernier: '2026-11-20', prix_dernier: 1 };
    const r = await appel('POST', '/action/accepter_hausses', NAV('lea'), { hausses: [h] });
    assert.deepEqual([r.statut, r.json.code], [409, 'pas_en_hausse'], JSON.stringify(r.json));
    assert.deepEqual(r.json.details, { article_fournisseur_id: a1.art }, JSON.stringify(r.json));
    assert.deepEqual((await appel('POST', '/action/accepter_hausses', NAV('lea'), { hausses: [] })).json.code, 'liste_vide');
    assert.deepEqual((await appel('POST', '/action/accepter_hausses', NAV('lea'), { hausses: [h, h] })).json.code, 'doublon');
    assert.equal((await appel('POST', '/action/accepter_hausses', NAV('lea'), { hausses: [{ ...h, p_qui: 'pirate@exemple.fr' }] })).json.code, 'demande_invalide');
    assert.equal((await appel('POST', '/action/accepter_hausses', N, { hausses: [h] })).statut, 403);
    assert.equal(admin('select count(*) from public.decisions_hausses'), avant, 'rien n’est écrit');
    await propre();
  });
  // ———————————————— 048 (négociation des hausses) : noter le résultat d'une négociation (une personne seulement), lire les 4 vues par la porte
  let ng = null; // la décision « À négocier » (insérée par l'administrateur : aucune hausse réelle dans ce jeu d'essai) et le résultat noté par l'écran
  await verifier('NG-P1 écran : les 4 vues de 048 se lisent par la porte (colonnes nommées) ; la table resultats_decisions jamais en direct', async () => {
    for (const [vue, colonnes] of [['v_negociations', 'decision_id,etat,prix_avant,en_jeu_an'], ['v_negociations_totaux', 'total,nb_a_negocier,economies_an'], ['v_negociations_a_traiter', 'decision_id,en_retard'],
      ['v_resultats_decisions', 'id,decision_id,resultat,prix_obtenu,archive_le']]) {
      const r = await appel('GET', `/rest/v1/${vue}?select=${colonnes}&order=${colonnes.split(',')[0]}`, NAV('lea'));
      assert.equal(r.statut, 200, `${vue} : ${JSON.stringify(r.json)}`);
      assert.ok(Array.isArray(r.json), vue);
    }
    assert.notEqual((await appel('GET', '/rest/v1/resultats_decisions?select=id&order=id', NAV('lea'))).statut, 200);
    await propre();
  });
  await verifier('NG-P2 écran : noter « obtenu 90 » sur une décision À négocier à 100 € → 200 + resultat_id, prix avant copiés, lea et ecran ; (079) un refus : 409 refus_retire avant la base (plus de refus noté ; ni « pas une baisse ») ; décision inconnue 404 ; clé en trop 400', async () => {
    const x = psql('plan', ['-t', '-A', '-f', AIDES, '-c', "select set_config('app.par_ou', 'ecran', false)", '-c', "select pg_temp.entrer('esp-a', 'lea@exemple.fr')",
      '-c', "select set_config('app.hausse_par_fonction', 'oui', false)",
      '-c', `insert into public.decisions_hausses (article_fournisseur_id, decision, prix_decision, date_vue, decide_par) values ('${a1.art}', 'a_negocier', 100, '2026-11-20', 'lea@exemple.fr') returning id`]);
    if (x.status) throw new Error(x.stderr);
    const decision = x.stdout.trim().split('\n').at(-1);
    assert.match(decision, /^[0-9a-f-]{36}$/);
    const vue = await appel('GET', `/rest/v1/v_negociations?select=decision_id,etat,prix_avant,fournisseur&decision_id=eq.${decision}&order=decision_id`, NAV('lea'));
    assert.deepEqual([vue.statut, vue.json.map((l) => [l.etat, l.prix_avant])], [200, [['a_negocier', 100]]], JSON.stringify(vue.json));
    // 052 : « obtenu 100 € sur une décision à 100 € » n'est PLUS refusé (prix_pas_plus_bas supprimé : un prix convenu égal ou plus haut est un accord comme un autre) ;
    // 079 (N2-12) : plus de refus noté : « refuse » est refusé par la porte AVANT la base (409 refus_retire), avec ou sans prix.
    const inutile = await appel('POST', '/action/noter_resultat_decision', NAV('lea'), { decision_id: decision, resultat: 'refuse', prix_obtenu: 90 });
    assert.deepEqual([inutile.statut, inutile.json.code], [409, 'refus_retire'], JSON.stringify(inutile.json));
    const inconnue = await appel('POST', '/action/noter_resultat_decision', NAV('lea'), { decision_id: '00000000-0000-4000-8000-0000000000aa', resultat: 'obtenu', prix_obtenu: 90 });
    assert.deepEqual([inconnue.statut, inconnue.json.code], [404, 'decision_introuvable'], JSON.stringify(inconnue.json));
    // La preuve par la porte que « pas une baisse » n'existe plus : obtenu 100 € sur une décision à 100 € → 200 (un résultat est écrit, noté ici puis remplacé plus bas par 90 €).
    const egal = await appel('POST', '/action/noter_resultat_decision', NAV('lea'), { decision_id: decision, resultat: 'obtenu', prix_obtenu: 100 });
    assert.equal(egal.statut, 200, JSON.stringify(egal.json));
    assert.match(egal.json.resultat_id, /^[0-9a-f-]{36}$/);
    const trop = await appel('POST', '/action/noter_resultat_decision', NAV('lea'), { decision_id: decision, resultat: 'refuse', p_qui: 'pirate@exemple.fr' });
    assert.deepEqual([trop.statut, trop.json.code], [400, 'demande_invalide'], JSON.stringify(trop.json));
    assert.equal(admin(`select count(*) from public.resultats_decisions where decision_id = '${decision}'`), '1', 'seul « obtenu 100 € » est écrit : les refus n’ont rien écrit');
    const r = await appel('POST', '/action/noter_resultat_decision', NAV('lea'), { decision_id: decision, resultat: 'obtenu', prix_obtenu: 90, note: 'Accord par téléphone' });
    assert.equal(r.statut, 200, JSON.stringify(r.json));
    assert.match(r.json.resultat_id, /^[0-9a-f-]{36}$/);
    assert.equal(admin(`select resultat || '|' || prix_obtenu::text || '|' || prix_avant::text || '|' || saisi_par || '|' || par_ou from public.resultats_decisions where id = '${r.json.resultat_id}'`), 'obtenu|90|100|lea@exemple.fr|ecran');
    const apres = await appel('GET', `/rest/v1/v_negociations?select=etat,prix_obtenu,note&decision_id=eq.${decision}&order=decision_id`, NAV('lea'));
    assert.deepEqual(apres.json, [{ etat: 'negociee', prix_obtenu: 90, note: 'Accord par téléphone' }], JSON.stringify(apres.json));
    ng = { decision, resultat: r.json.resultat_id };
    await propre();
  });
  await verifier('NG-P2b accepter une hausse sans avoir vu la négociation ouverte → 409 negociation_ouverte (verrou et lecture sous le rôle porte) ; avec negociation_vue, la fonction de la base répond ; rien n’est écrit', async () => {
    const avant = admin('select count(*) from public.decisions_hausses where archive_le is null');
    const corps = { article_fournisseur_id: a1.art, decision: 'acceptee', date_prix_dernier: '2026-11-20', prix_dernier: 1 };
    const r = await appel('POST', '/action/decider_hausse', NAV('lea'), corps);
    assert.deepEqual([r.statut, r.json.code], [409, 'negociation_ouverte'], JSON.stringify(r.json));
    const lot = await appel('POST', '/action/accepter_hausses', NAV('lea'), { hausses: [{ article_fournisseur_id: a1.art, date_prix_dernier: '2026-11-20', prix_dernier: 1 }] });
    assert.deepEqual([lot.statut, lot.json.code, lot.json.details], [409, 'negociation_ouverte', { article_fournisseur_id: a1.art }], JSON.stringify(lot.json));
    const vu = await appel('POST', '/action/decider_hausse', NAV('lea'), { ...corps, negociation_vue: ng.decision });
    assert.ok(['pas_en_hausse', 'aucun_achat', 'prix_change'].includes(vu.json.code), JSON.stringify(vu.json));
    assert.equal(admin('select count(*) from public.decisions_hausses where archive_le is null'), avant, 'rien n’est écrit');
    await propre();
  });
  await verifier('NG-P3 n8n : /action/noter_resultat_decision 403 personne_obligatoire avant la base, /rpc 403, rien n’est écrit', async () => {
    const avant = admin('select count(*) from public.resultats_decisions');
    const n = await appel('POST', '/action/noter_resultat_decision', N, { decision_id: ng.decision, resultat: 'obtenu', prix_obtenu: 90 });
    assert.deepEqual([n.statut, n.json.code], [403, 'personne_obligatoire'], JSON.stringify(n.json));
    assert.equal((await appel('POST', '/rest/v1/rpc/noter_resultat_decision', N, { p_decision_id: ng.decision, p_resultat: 'refuse', p_qui: 'n8n' })).statut, 403);
    assert.equal(admin('select count(*) from public.resultats_decisions'), avant, 'rien n’est écrit');
    await propre();
  });
  await verifier('NG-P4 lecteur de l’espace refusé : un compte que la maison n’autorise pas ne lit aucune vue de 048 et ne note rien (403 acces_refuse, rien d’écrit) ; une personne autorisée d’un AUTRE espace : vues vides, noter → 404', async () => {
    const avant = admin('select count(*) from public.resultats_decisions');
    comptesRefuses.add('refuse@exemple.fr');
    try {
      for (const vue of ['v_negociations', 'v_negociations_a_traiter', 'v_negociations_totaux', 'v_resultats_decisions']) {
        const r = await appel('GET', `/rest/v1/${vue}?select=*&limit=1`, NAV('refuse'));
        assert.deepEqual([r.statut, r.json?.code], [403, 'acces_refuse'], vue);
      }
      const n = await appel('POST', '/action/noter_resultat_decision', NAV('refuse'), { decision_id: ng.decision, resultat: 'obtenu', prix_obtenu: 90 });
      assert.deepEqual([n.statut, n.json.code], [403, 'acces_refuse'], JSON.stringify(n.json));
    } finally { comptesRefuses.delete('refuse@exemple.fr'); }
    assert.equal(admin('select count(*) from public.resultats_decisions'), avant, 'rien n’est écrit');
    espace = 'esp-b';
    try {
      for (const vue of ['v_negociations', 'v_resultats_decisions']) {
        const r = await appel('GET', `/rest/v1/${vue}?select=decision_id&decision_id=eq.${ng.decision}&order=decision_id`, NAV('lea'));
        assert.deepEqual([r.statut, r.json], [200, []], vue);
      }
      const n = await appel('POST', '/action/noter_resultat_decision', NAV('lea'), { decision_id: ng.decision, resultat: 'obtenu', prix_obtenu: 90 });
      assert.deepEqual([n.statut, n.json.code], [404, 'decision_introuvable'], JSON.stringify(n.json));
    } finally { espace = 'esp-a'; }
    await propre();
  });
  await verifier('NG-P6 une note avec un caractère nul (\\u0000) : 400 demande_invalide à la porte (jamais une erreur de la base), rien d’écrit ; une note normale passe la même validation', async () => {
    const avant = admin('select count(*) from public.resultats_decisions');
    for (const note of ['a\u0000b', '\u0000']) {
      const n = await appel('POST', '/action/noter_resultat_decision', NAV('lea'), { decision_id: ng.decision, resultat: 'refuse', note });
      assert.deepEqual([n.statut, n.json.code], [400, 'demande_invalide'], JSON.stringify(n.json));
    }
    assert.equal(admin('select count(*) from public.resultats_decisions'), avant, 'rien n’est écrit');
    await propre();
  });
  await verifier('NG-P5 assistant Claude : un nouveau résultat (obtenu 95 €) → par_ou = assistant:claude, qui = l’e-mail de la connexion ; l’ancien résultat est archivé, rien n’est effacé ; un refus : 409 refus_retire (079) ; ChatGPT refusé si compte inconnu', async () => {
    await assert.rejects(achats.executer({ voie: 'assistant_claude', email: 'Lea@Exemple.fr' }, { action: 'noter_resultat_decision', decision_id: ng.decision, resultat: 'refuse', note: 'Finalement non' }),
      (e) => e.statut === 409 && e.code === 'refus_retire');
    assert.deepEqual(await achats.executer({ voie: 'assistant_claude', email: 'Lea@Exemple.fr' }, { action: 'noter_resultat_decision', decision_id: ng.decision, resultat: 'obtenu', prix_obtenu: 95, note: 'Finalement 95' }),
      { ok: true, resultat_id: admin(`select id from public.resultats_decisions where decision_id = '${ng.decision}' and archive_le is null`) });
    assert.equal(admin(`select resultat || '|' || saisi_par || '|' || par_ou || '|' || remplace_id from public.resultats_decisions where decision_id = '${ng.decision}' and archive_le is null`),
      `obtenu|lea@exemple.fr|assistant:claude|${ng.resultat}`);
    assert.equal(admin(`select count(*) from public.resultats_decisions where decision_id = '${ng.decision}'`), '3', 'les anciens restent dans l’historique (obtenu 100 € de NG-P2, obtenu 90 €, puis obtenu 95 €)');
    assert.equal(admin(`select (archive_le is not null)::text from public.resultats_decisions where id = '${ng.resultat}'`), 'true');
    await assert.rejects(achats.executer({ voie: 'assistant_chatgpt', email: 'inconnu@exemple.fr' }, { action: 'noter_resultat_decision', decision_id: ng.decision, resultat: 'obtenu', prix_obtenu: 90 }), { statut: 403 });
    await propre();
  });
  // ———————————————— 051 (négociation des hausses, partie 2) : le prix de référence, contester, noter le résultat, accepter le nouveau prix (une personne seulement)
  // v_prix_reference n'est PAS ouverte à l'écran (aucun écran ne la lit : retirée de LECTURES_NAVIGATEUR avec la PR des écrans) : l'administrateur du test la lit en direct.
  const VUES_051 = ['v_lignes_prix_reference', 'v_contestations', 'v_contestations_a_traiter', 'v_resultats_contestations'];
  let sp = null; // l'article, sa décision « À négocier » à 100 €, son résultat « obtenu 95 € » noté il y a 30 jours, la facture « à valider » d'il y a 3 jours à 100 €
  await verifier('S-P0 préparation : un article négocié à 95 € (résultat noté par l’écran, reculé de 30 jours par l’administrateur), une facture « à valider » de n8n à 100 € les 10', async () => {
    const x = psql('plan', ['-t', '-A', '-f', AIDES, '-c', "select set_config('app.par_ou', 'ecran', false)", '-c', "select pg_temp.entrer('esp-a', 'lea@exemple.fr')",
      '-c', `select public.article_pour_ligne('${i6.four}', 'REF-SP-1', 'Ciment essai SP', 'sac', null, null, 'lea@exemple.fr', null)`]);
    if (x.status) throw new Error(x.stderr);
    const art = x.stdout.trim().split('\n').at(-1);
    assert.match(art, /^[0-9a-f-]{36}$/);
    const y = psql('plan', ['-t', '-A', '-f', AIDES, '-c', "select set_config('app.par_ou', 'ecran', false)", '-c', "select pg_temp.entrer('esp-a', 'lea@exemple.fr')",
      '-c', "select set_config('app.hausse_par_fonction', 'oui', false)",
      '-c', `insert into public.decisions_hausses (article_fournisseur_id, decision, prix_decision, date_vue, decide_par) values ('${art}', 'a_negocier', 100, '2026-10-20', 'lea@exemple.fr') returning id`]);
    if (y.status) throw new Error(y.stderr);
    const decision = y.stdout.trim().split('\n').at(-1);
    const r = await appel('POST', '/action/noter_resultat_decision', NAV('lea'), { decision_id: decision, resultat: 'obtenu', prix_obtenu: 95 });
    assert.equal(r.statut, 200, JSON.stringify(r.json));
    // Le temps simulé : la garde force saisi_le à « maintenant » ; l'administrateur la coupe le temps d'une écriture (jamais dans une migration).
    const z = psql('plan', ['-c', 'alter table public.resultats_decisions disable trigger ab_resultats_decisions_garde',
      '-c', "select set_config('app.espace_id', 'esp-a', false), set_config('app.utilisateur', 'lea@exemple.fr', false)",
      '-c', `update public.resultats_decisions set saisi_le = now() - interval '30 days' where id = '${r.json.resultat_id}'`,
      '-c', 'alter table public.resultats_decisions enable trigger ab_resultats_decisions_garde']);
    if (z.status) throw new Error(z.stderr);
    const siren = admin(`select siren from public.fournisseurs where id = '${i6.four}'`);
    const jour = admin("select ((now() at time zone 'Europe/Paris')::date - 3)::text");
    const f = await enBaseN8n('POST', '/rest/v1/factures?select=id', { ...N, Prefer: 'return=representation' },
      { fournisseur: 'Fournisseur MARQI', numero: 'SP-1', date_facture: jour, montant_ht: 1106, montant_tva: 0, montant_ttc: 1106, extraction: { numero: 'SP-1', fournisseur: { siren } } });
    assert.equal(f.statut, 201, JSON.stringify(f.json));
    const facture051 = f.json[0].id;
    const l = await enBaseN8n('POST', '/rest/v1/rpc/remplacer_lignes_facture', N, { p_facture_id: facture051, p_qui: 'n8n', p_lignes: [
      { reference_fournisseur: 'REF-SP-1', designation: 'Ciment essai SP', quantite: 10, unite: 'sac', prix_unitaire_ht: 100, montant_ht: 1000, taux_tva: 20 },
      { reference_fournisseur: 'REF-SP-2', designation: 'Sable essai SP', quantite: 1, unite: 't', prix_unitaire_ht: 106, montant_ht: 106, taux_tva: 20 }] });
    assert.equal(l.statut, 200, JSON.stringify(l.json));
    const ligne = admin(`select id from public.lignes_facture where facture_id = '${facture051}' and position = 1`);
    const autreLigne = admin(`select id from public.lignes_facture where facture_id = '${facture051}' and position = 2`);
    sp = { art, decision, resultat: r.json.resultat_id, facture: facture051, ligne, autreLigne };
    await propre();
  });
  await verifier('S-P1 écran : les 4 vues de 051 lues par les écrans se lisent par la porte (colonnes nommées), v_prix_reference non (aucun écran ne la lit) ; la facture « à valider » a UNE ligne au-dessus du prix négocié (95 → 100 : +50 €) ; les deux tables jamais en direct', async () => {
    for (const [vue, colonnes] of [['v_lignes_prix_reference', 'ligne_id,facture_id,genre,prix_reference,prix_facture,ecart_montant'],
      ['v_contestations', 'contestation_id,etat,montant_demande'], ['v_contestations_a_traiter', 'contestation_id,facture_id'], ['v_resultats_contestations', 'id,contestation_id,resultat,montant_obtenu,archive_le']]) {
      const r = await appel('GET', `/rest/v1/${vue}?select=${colonnes}&order=${colonnes.split(',')[0]}`, NAV('lea'));
      assert.equal(r.statut, 200, `${vue} : ${JSON.stringify(r.json)}`);
      assert.ok(Array.isArray(r.json), vue);
    }
    assert.notEqual((await appel('GET', `/rest/v1/v_prix_reference?select=genre,prix_reference&article_fournisseur_id=eq.${sp.art}&order=genre`, NAV('lea'))).statut, 200, 'v_prix_reference n’est pas ouverte à l’écran');
    assert.equal(admin(`select genre || '|' || round(prix_reference, 2) || '|' || decision_id || '|' || resultat_id from public.v_prix_reference where article_fournisseur_id = '${sp.art}'`),
      `negocie|95.00|${sp.decision}|${sp.resultat}`);
    const d = await appel('GET', `/rest/v1/v_lignes_prix_reference?select=ligne_id,statut_facture,genre,prix_reference,prix_facture,quantite_facturee,ecart_unitaire,ecart_montant,ecart_pct&facture_id=eq.${sp.facture}&order=position`, NAV('lea'));
    assert.deepEqual(d.json, [{ ligne_id: sp.ligne, statut_facture: 'a_valider', genre: 'negocie', prix_reference: 95, prix_facture: 100, quantite_facturee: 10, ecart_unitaire: 5, ecart_montant: 50, ecart_pct: 5.26 }], JSON.stringify(d.json));
    for (const table of ['contestations', 'resultats_contestations']) assert.notEqual((await appel('GET', `/rest/v1/${table}?select=id&order=id`, NAV('lea'))).statut, 200, table);
    await propre();
  });
  await verifier('S-P2 écran : contester → 200 + contestation_id (50 € demandés, lea et ecran) ; 2e clic : la même ; prix changé 409 ; ligne sans dépassement 409 ; ligne inconnue 404 ; clé en trop 400 ; puis le résultat « avoir obtenu 50 € » (lea et ecran) ; sans montant 400 ; la facture n’est pas touchée', async () => {
    const change = await appel('POST', '/action/contester_prix_ligne', NAV('lea'), { ligne_id: sp.ligne, prix_facture: 99 });
    assert.deepEqual([change.statut, change.json.code], [409, 'prix_change'], JSON.stringify(change.json));
    const sans = await appel('POST', '/action/contester_prix_ligne', NAV('lea'), { ligne_id: sp.autreLigne, prix_facture: 106 });
    assert.deepEqual([sans.statut, sans.json.code, sans.json.message], [409, 'pas_de_depassement', 'Cette ligne n’est plus au-dessus du prix négocié : recharge la page.'], JSON.stringify(sans.json));
    const inconnue = await appel('POST', '/action/contester_prix_ligne', NAV('lea'), { ligne_id: '00000000-0000-4000-8000-0000000000ab', prix_facture: 100 });
    assert.deepEqual([inconnue.statut, inconnue.json.code], [404, 'ligne_introuvable'], JSON.stringify(inconnue.json));
    const trop = await appel('POST', '/action/contester_prix_ligne', NAV('lea'), { ligne_id: sp.ligne, prix_facture: 100, p_qui: 'pirate@exemple.fr' });
    assert.deepEqual([trop.statut, trop.json.code], [400, 'demande_invalide'], JSON.stringify(trop.json));
    assert.equal(admin('select count(*) from public.contestations'), '0', 'rien d’écrit par les refus');
    const r = await appel('POST', '/action/contester_prix_ligne', NAV('lea'), { ligne_id: sp.ligne, prix_facture: 100 });
    assert.equal(r.statut, 200, JSON.stringify(r.json));
    assert.match(r.json.contestation_id, /^[0-9a-f-]{36}$/);
    assert.equal(admin(`select prix_negocie::text || '|' || prix_facture::numeric(12,2)::text || '|' || quantite::numeric(12,2)::text || '|' || montant_demande::text || '|' || conteste_par || '|' || par_ou || '|' || resultat_decision_id from public.contestations where id = '${r.json.contestation_id}'`),
      `95|100.00|10.00|50.00|lea@exemple.fr|ecran|${sp.resultat}`);
    assert.equal(dernierJournal('contestations', r.json.contestation_id), 'creation|lea@exemple.fr|ecran');
    const encore = await appel('POST', '/action/contester_prix_ligne', NAV('lea'), { ligne_id: sp.ligne, prix_facture: 100 });
    assert.deepEqual([encore.statut, encore.json], [200, { ok: true, contestation_id: r.json.contestation_id }], JSON.stringify(encore.json));
    assert.equal(admin('select count(*) from public.contestations'), '1', '2e clic : une seule contestation');
    const vue = await appel('GET', `/rest/v1/v_contestations?select=etat,numero,prix_negocie,prix_facture,montant_demande,ecart_pct&contestation_id=eq.${r.json.contestation_id}&order=contestation_id`, NAV('lea'));
    assert.deepEqual(vue.json, [{ etat: 'contestee', numero: 'SP-1', prix_negocie: 95, prix_facture: 100, montant_demande: 50, ecart_pct: 5.26 }], JSON.stringify(vue.json));
    assert.equal((await appel('GET', '/rest/v1/v_contestations_a_traiter?select=contestation_id&order=contestation_id', NAV('lea'))).json.length, 1);
    // Le résultat.
    const manque = await appel('POST', '/action/noter_resultat_contestation', NAV('lea'), { contestation_id: r.json.contestation_id, resultat: 'avoir_obtenu' });
    assert.deepEqual([manque.statut, manque.json.code], [400, 'montant_manquant'], JSON.stringify(manque.json));
    const inutile = await appel('POST', '/action/noter_resultat_contestation', NAV('lea'), { contestation_id: r.json.contestation_id, resultat: 'refuse', montant_obtenu: 50 });
    assert.deepEqual([inutile.statut, inutile.json.code], [400, 'montant_inutile'], JSON.stringify(inutile.json));
    const absente = await appel('POST', '/action/noter_resultat_contestation', NAV('lea'), { contestation_id: '00000000-0000-4000-8000-0000000000ac', resultat: 'refuse' });
    assert.deepEqual([absente.statut, absente.json.code], [404, 'contestation_introuvable'], JSON.stringify(absente.json));
    assert.equal(admin('select count(*) from public.resultats_contestations'), '0', 'rien d’écrit par les refus');
    const res = await appel('POST', '/action/noter_resultat_contestation', NAV('lea'), { contestation_id: r.json.contestation_id, resultat: 'avoir_obtenu', montant_obtenu: 50, note: 'Avoir promis par téléphone' });
    assert.equal(res.statut, 200, JSON.stringify(res.json));
    assert.match(res.json.resultat_id, /^[0-9a-f-]{36}$/);
    assert.equal(admin(`select resultat || '|' || montant_obtenu::text || '|' || saisi_par || '|' || par_ou from public.resultats_contestations where id = '${res.json.resultat_id}'`), 'avoir_obtenu|50|lea@exemple.fr|ecran');
    const apres = await appel('GET', `/rest/v1/v_contestations?select=etat,montant_obtenu,note&contestation_id=eq.${r.json.contestation_id}&order=contestation_id`, NAV('lea'));
    assert.deepEqual(apres.json, [{ etat: 'avoir_obtenu', montant_obtenu: 50, note: 'Avoir promis par téléphone' }], JSON.stringify(apres.json));
    assert.equal(admin(`select statut::text from public.factures where id = '${sp.facture}'`), 'a_valider', 'la facture n’est pas touchée');
    // Le prix négocié reste : la ligne est toujours au-dessus.
    assert.equal((await appel('GET', `/rest/v1/v_lignes_prix_reference?select=ligne_id&facture_id=eq.${sp.facture}&order=position`, NAV('lea'))).json.length, 1);
    sp.contestation = r.json.contestation_id;
    sp.resultatContestation = res.json.resultat_id;
    await propre();
  });
  await verifier('S-P3 n8n : les trois actions 403 personne_obligatoire avant la base, /rpc 403, rien n’est écrit', async () => {
    const avant = admin("select (select count(*) from public.contestations) || '|' || (select count(*) from public.resultats_contestations) || '|' || (select count(*) from public.decisions_hausses)");
    for (const [action, corps, rpc] of [['contester_prix_ligne', { ligne_id: sp.ligne, prix_facture: 100 }, { p_ligne_id: sp.ligne, p_prix_vu: 100, p_qui: 'n8n' }],
      ['noter_resultat_contestation', { contestation_id: sp.contestation, resultat: 'refuse' }, { p_contestation_id: sp.contestation, p_resultat: 'refuse', p_qui: 'n8n' }],
      ['accepter_prix_ligne', { ligne_id: sp.ligne, prix_facture: 100 }, { p_ligne_id: sp.ligne, p_prix_vu: 100, p_qui: 'n8n' }]]) {
      const n = await appel('POST', `/action/${action}`, N, corps);
      assert.deepEqual([n.statut, n.json.code], [403, 'personne_obligatoire'], `${action} : ${JSON.stringify(n.json)}`);
      assert.equal((await appel('POST', `/rest/v1/rpc/${action}`, N, rpc)).statut, 403, action);
    }
    assert.equal(admin("select (select count(*) from public.contestations) || '|' || (select count(*) from public.resultats_contestations) || '|' || (select count(*) from public.decisions_hausses)"), avant, 'rien n’est écrit');
    await propre();
  });
  await verifier('S-P4 compte non autorisé : il ne lit aucune des 4 vues et n’écrit rien (403 acces_refuse) ; une personne autorisée d’un AUTRE espace : vues vides, contester et accepter → 404, noter → 404', async () => {
    const avant = admin("select (select count(*) from public.contestations) || '|' || (select count(*) from public.resultats_contestations) || '|' || (select count(*) from public.decisions_hausses)");
    comptesRefuses.add('refuse@exemple.fr');
    try {
      for (const vue of VUES_051) {
        const r = await appel('GET', `/rest/v1/${vue}?select=*&limit=1`, NAV('refuse'));
        assert.deepEqual([r.statut, r.json?.code], [403, 'acces_refuse'], vue);
      }
      for (const [action, corps] of [['contester_prix_ligne', { ligne_id: sp.ligne, prix_facture: 100 }], ['noter_resultat_contestation', { contestation_id: sp.contestation, resultat: 'refuse' }],
        ['accepter_prix_ligne', { ligne_id: sp.ligne, prix_facture: 100 }]]) {
        const n = await appel('POST', `/action/${action}`, NAV('refuse'), corps);
        assert.deepEqual([n.statut, n.json.code], [403, 'acces_refuse'], `${action} : ${JSON.stringify(n.json)}`);
      }
    } finally { comptesRefuses.delete('refuse@exemple.fr'); }
    espace = 'esp-b';
    try {
      for (const vue of ['v_lignes_prix_reference', 'v_contestations']) {
        const r = await appel('GET', `/rest/v1/${vue}?select=facture_id&facture_id=eq.${sp.facture}&order=facture_id`, NAV('lea'));
        assert.deepEqual([r.statut, r.json], [200, []], vue);
      }
      const c = await appel('POST', '/action/contester_prix_ligne', NAV('lea'), { ligne_id: sp.ligne, prix_facture: 100 });
      assert.deepEqual([c.statut, c.json.code], [404, 'ligne_introuvable'], JSON.stringify(c.json));
      const a = await appel('POST', '/action/accepter_prix_ligne', NAV('lea'), { ligne_id: sp.ligne, prix_facture: 100 });
      assert.deepEqual([a.statut, a.json.code], [404, 'ligne_introuvable'], JSON.stringify(a.json));
      const n = await appel('POST', '/action/noter_resultat_contestation', NAV('lea'), { contestation_id: sp.contestation, resultat: 'refuse' });
      assert.deepEqual([n.statut, n.json.code], [404, 'contestation_introuvable'], JSON.stringify(n.json));
    } finally { espace = 'esp-a'; }
    assert.equal(admin("select (select count(*) from public.contestations) || '|' || (select count(*) from public.resultats_contestations) || '|' || (select count(*) from public.decisions_hausses)"), avant, 'rien n’est écrit');
    await propre();
  });
  await verifier('S-P5 assistant Claude : un nouveau résultat (refusé) → par_ou = assistant:claude, l’ancien archivé ; « accepter le nouveau prix » → décision « acceptee » à 100 €, par_ou = assistant:claude, l’ancienne archivée, la ligne ne dépasse plus ; ChatGPT refusé si compte inconnu', async () => {
    assert.deepEqual(await achats.executer({ voie: 'assistant_claude', email: 'Lea@Exemple.fr' }, { action: 'noter_resultat_contestation', contestation_id: sp.contestation, resultat: 'refuse', note: 'Finalement non' }),
      { ok: true, resultat_id: admin(`select id from public.resultats_contestations where contestation_id = '${sp.contestation}' and archive_le is null`) });
    assert.equal(admin(`select resultat || '|' || saisi_par || '|' || par_ou || '|' || remplace_id from public.resultats_contestations where contestation_id = '${sp.contestation}' and archive_le is null`),
      `refuse|lea@exemple.fr|assistant:claude|${sp.resultatContestation}`);
    assert.equal(admin(`select count(*) from public.resultats_contestations where contestation_id = '${sp.contestation}'`), '2', 'l’ancien reste dans l’historique');
    assert.equal(admin(`select (archive_le is not null)::text from public.resultats_contestations where id = '${sp.resultatContestation}'`), 'true');
    await assert.rejects(achats.executer({ voie: 'assistant_chatgpt', email: 'inconnu@exemple.fr' }, { action: 'accepter_prix_ligne', ligne_id: sp.ligne, prix_facture: 100 }), { statut: 403 });
    const r = await achats.executer({ voie: 'assistant_claude', email: 'lea@exemple.fr' }, { action: 'accepter_prix_ligne', ligne_id: sp.ligne, prix_facture: 100 });
    assert.match(r.decision_id, /^[0-9a-f-]{36}$/);
    assert.equal(admin(`select decision || '|' || prix_decision::numeric(12,2)::text || '|' || decide_par || '|' || par_ou || '|' || remplace_id from public.decisions_hausses where id = '${r.decision_id}'`),
      `acceptee|100.00|lea@exemple.fr|assistant:claude|${sp.decision}`);
    assert.equal(admin(`select (archive_le is not null)::text from public.decisions_hausses where id = '${sp.decision}'`), 'true', 'l’ancienne décision est archivée');
    assert.equal(dernierJournal('decisions_hausses', r.decision_id), 'creation|lea@exemple.fr|assistant:claude');
    assert.equal(admin(`select genre || '|' || round(prix_reference, 2) from public.v_prix_reference where article_fournisseur_id = '${sp.art}'`), 'accepte|100.00');
    assert.deepEqual((await appel('GET', `/rest/v1/v_lignes_prix_reference?select=ligne_id&facture_id=eq.${sp.facture}&order=position`, NAV('lea'))).json, [], 'la ligne ne dépasse plus');
    const encore = await appel('POST', '/action/accepter_prix_ligne', NAV('lea'), { ligne_id: sp.ligne, prix_facture: 100 });
    assert.deepEqual([encore.statut, encore.json.code, encore.json.message], [409, 'pas_de_depassement', 'Cette ligne n’est plus au-dessus du prix de référence : recharge la page.'], JSON.stringify(encore.json));
    // La contestation reste telle quelle ; la facture n'a pas bougé.
    assert.equal(admin(`select count(*) from public.contestations where id = '${sp.contestation}'`), '1');
    assert.equal(admin(`select statut::text from public.factures where id = '${sp.facture}'`), 'a_valider');
    await propre();
  });
  // ———————————————— 044 (plan C8) : la période des Achats (écran seulement), les cartes et le réglage se lisent par la porte
  await verifier('PE-R1 écran : v_reglages_achats (24 sans réglage), v_hausses_cartes et v_hausses_a_traiter se lisent par la porte ; la table reglages_achats jamais en direct', async () => {
    const g = await appel('GET', '/rest/v1/v_reglages_achats?select=periode_mois&order=periode_mois', NAV('lea'));
    assert.deepEqual([g.statut, g.json], [200, [{ periode_mois: 24 }]], JSON.stringify(g.json));
    const c = await appel('GET', '/rest/v1/v_hausses_cartes?select=article_fournisseur_id,periode_mois,quantite_periode,surcout_an&order=article_fournisseur_id', NAV('lea'));
    assert.equal(c.statut, 200, JSON.stringify(c.json));
    assert.ok(Array.isArray(c.json) && c.json.every((l) => l.periode_mois === 24), JSON.stringify(c.json.slice(0, 3)));
    const t = await appel('GET', '/rest/v1/v_hausses_a_traiter?select=article_fournisseur_id&order=article_fournisseur_id', NAV('lea'));
    assert.equal(t.statut, 200, JSON.stringify(t.json));
    assert.notEqual((await appel('GET', '/rest/v1/reglages_achats?select=id&order=id', NAV('lea'))).statut, 200);
    await propre();
  });
  // ———————————————— 047 (C12) : le calcul du surcoût en deux montants se lit par la porte (les chiffres eux-mêmes sont prouvés par le test SQL 48)
  await verifier('PE-CS1 écran : v_hausses_calcul_surcout et v_hausses_surcout_lignes se lisent par la porte (200, colonnes nommées)', async () => {
    const c = await appel('GET', '/rest/v1/v_hausses_calcul_surcout?select=article_fournisseur_id,surcout_an,surcout_an_moyen,mois_couverts&order=article_fournisseur_id', NAV('lea'));
    assert.equal(c.statut, 200, JSON.stringify(c.json));
    assert.ok(Array.isArray(c.json), JSON.stringify(c.json));
    const l = await appel('GET', '/rest/v1/v_hausses_surcout_lignes?select=article_fournisseur_id,ligne_id,surcout_ligne,surcout_ligne_moyen&order=article_fournisseur_id,date_prix,ligne_id', NAV('lea'));
    assert.equal(l.statut, 200, JSON.stringify(l.json));
    assert.ok(Array.isArray(l.json), JSON.stringify(l.json));
    await propre();
  });
  // ———————————————— 049 (idée 33) : le surcoût par fournisseur et mois par mois se lit par la porte (les chiffres eux-mêmes sont prouvés par le test SQL 50)
  await verifier('PE-S33 écran et assistant : v_hausses_surcout_fournisseurs et v_hausses_surcout_mois se lisent par la porte (200, colonnes nommées)', async () => {
    const f = await appel('GET', '/rest/v1/v_hausses_surcout_fournisseurs?select=fournisseur_id,fournisseur,nb_articles_compares,surcout_an,surcout_an_moyen,mois_couverts&order=fournisseur_id', NAV('lea'));
    assert.equal(f.statut, 200, JSON.stringify(f.json));
    assert.ok(Array.isArray(f.json), JSON.stringify(f.json));
    const m = await appel('GET', '/rest/v1/v_hausses_surcout_mois?select=fournisseur_id,article_fournisseur_id,mois,surcout_mois,surcout_mois_moyen&order=mois,article_fournisseur_id', NAV('lea'));
    assert.equal(m.statut, 200, JSON.stringify(m.json));
    assert.ok(Array.isArray(m.json), JSON.stringify(m.json));
    await propre();
  });
  await verifier('PE-R2 écran : /action/regler_periode_achats 12 → la base écrit (qui, par où = ecran, journal « creation »), la vue dit 12 ; 24 → journal « modification » ; 36 → 400, rien ne change', async () => {
    const r = await appel('POST', '/action/regler_periode_achats', NAV('lea'), { periode_mois: 12 });
    assert.deepEqual([r.statut, r.json], [200, { ok: true }], JSON.stringify(r.json));
    const id = admin(`select id from public.reglages_achats where espace_id = '${espace}'`);
    assert.equal(admin(`select periode_mois || '|' || modifie_par || '|' || par_ou from public.reglages_achats where id = '${id}'`), '12|lea@exemple.fr|ecran');
    assert.equal(dernierJournal('reglages_achats', id), 'creation|lea@exemple.fr|ecran');
    const g = await appel('GET', '/rest/v1/v_reglages_achats?select=periode_mois&order=periode_mois', NAV('lea'));
    assert.deepEqual(g.json, [{ periode_mois: 12 }]);
    const r2 = await appel('POST', '/action/regler_periode_achats', NAV('lea'), { periode_mois: 24 });
    assert.equal(r2.statut, 200, JSON.stringify(r2.json));
    assert.equal(dernierJournal('reglages_achats', id), 'modification|lea@exemple.fr|ecran');
    const mauvais = await appel('POST', '/action/regler_periode_achats', NAV('lea'), { periode_mois: 36 });
    assert.deepEqual([mauvais.statut, mauvais.json.code], [400, 'demande_invalide'], JSON.stringify(mauvais.json));
    assert.equal(admin(`select periode_mois from public.reglages_achats where id = '${id}'`), '24');
    await propre();
  });
  await verifier('PE-R3 n8n : /action/regler_periode_achats 403 reglage_par_ecran avant la base, /rpc 403 ; assistants (service appelé directement) : 403, rien ne change', async () => {
    const avant = admin('select count(*) || \'|\' || coalesce(max(periode_mois)::text, \'\') from public.reglages_achats');
    const n = await appel('POST', '/action/regler_periode_achats', N, { periode_mois: 12 });
    assert.deepEqual([n.statut, n.json.code], [403, 'reglage_par_ecran'], JSON.stringify(n.json));
    assert.equal((await appel('POST', '/rest/v1/rpc/regler_periode_achats', N, { p_mois: 12, p_qui: 'n8n' })).statut, 403);
    for (const voie of ['assistant_claude', 'assistant_chatgpt', 'assistant']) {
      await assert.rejects(achats.executer({ voie, email: 'lea@exemple.fr' }, { action: 'regler_periode_achats', periode_mois: 12 }), { statut: 403, code: 'reglage_par_ecran' }, voie);
    }
    assert.equal(admin('select count(*) || \'|\' || coalesce(max(periode_mois)::text, \'\') from public.reglages_achats'), avant, 'rien ne change');
    await propre();
  });
  await verifier('A1-6 n8n : les gestes d’une personne refusés par /action (403 personne_obligatoire), rien n’est écrit ; decider_facture refusée par /rpc', async () => {
    for (const [action, corps] of [['refuser_facture', { facture_id: a1.f2, motif: 'Refus par n8n' }],
      ['rouvrir_facture', { facture_id: a1.f1, motif: 'Rouvrir par n8n' }], ['relier_chantier', { facture_id: a1.f1, chantier_id: idA }],
      ['valider_rapprochement', { article_fournisseur_id: a1.art, article_reference_id: refV5, coefficient: 1 }], ['refuser_suggestion', { article_fournisseur_id: a1.art }],
      ['reprendre_suggestion', { article_fournisseur_id: a1.art }], ['dissocier_rapprochement', { article_fournisseur_id: a1.art }],
      ['annuler_refus_suggestion', { article_fournisseur_id: a1.art, article_reference_id: refV5, coefficient: 1 }], // + A57
      ['defaire_groupe', { article_reference_id: refV5, article_fournisseur_ids: [a1.art] }],
      ['marquer_sans_equivalent', { article_fournisseur_id: a1.art }], // + A75
      ['oublier_refus_suggestion', { article_fournisseur_id: a1.art, article_reference_id: refV5 }], // + 040
      ['decider_hausse', { article_fournisseur_id: a1.art, decision: 'acceptee', date_prix_dernier: '2026-11-20', prix_dernier: 1 }], // + 043
      ['noter_resultat_decision', { decision_id: ng.decision, resultat: 'obtenu', prix_obtenu: 90 }], // + 048
      ['noter_appel_fournisseur', { fournisseur_id: a1.art, note: 'Appel par n8n' }], ['noter_contacts_groupes', { decision_ids: [ng.decision] }], ['annuler_contacts_groupes', { decision_ids: [ng.decision] }],
      ['accepter_hausses', { hausses: [{ article_fournisseur_id: a1.art, date_prix_dernier: '2026-11-20', prix_dernier: 1 }] }]]) { // + 079, 118
      const r = await appel('POST', `/action/${action}`, N, corps);
      assert.deepEqual([r.statut, r.json.code], [403, 'personne_obligatoire'], action);
    }
    assert.equal(facture(a1.f2).split('|')[0], 'a_valider');
    assert.equal(facture(a1.f1).split('|')[0], 'acceptee');
    for (const f of ['decider_facture', 'personne_id', 'fermer_voie_n8n', 'rouvrir_voie_n8n', 'defaire_groupe', 'annuler_refus_suggestion', 'marquer_sans_equivalent', 'oublier_refus_suggestion', 'noter_appel_fournisseur', 'noter_contacts_groupes', 'annuler_contacts_groupes', 'accepter_hausses']) assert.equal((await appel('POST', `/rest/v1/rpc/${f}`, N, {})).statut, 403, f);
    await propre();
  });
  await verifier('A1-7 (26/12/2026) sans la bascule non plus, n8n ne décide ni ne rouvre une facture : PATCH et /rpc/rouvrir_facture 403, rien ne change', async () => {
    const p = await appel('PATCH', `/rest/v1/factures?id=eq.${a1.f2}`, N, { statut: 'refusee', motif_refus: 'Ancienne voie A1-7' });
    assert.deepEqual([p.statut, p.json.code], [403, 'ecriture_refusee'], JSON.stringify(p.json));
    const r = await appel('POST', '/rest/v1/rpc/rouvrir_facture', N, { p_facture_id: a1.f2, p_motif: 'Ancienne voie A1-7', p_qui: 'lea@exemple.fr' });
    assert.deepEqual([r.statut, r.json.code], [403, 'fonction_refusee'], JSON.stringify(r.json));
    assert.equal(facture(a1.f2).split('|')[0], 'a_valider');
    await propre();
  });
  // ———————————————— A49 (migration 028) : créer un fournisseur avant sa première facture (personnes seulement). SIREN et IBAN d'essai inventés. Depuis le 12/12/2026, sans IBAN ni case « vérifié au téléphone ».
  await verifier('A49-R écran : creer_fournisseur → créé, sans IBAN ; un IBAN ou la case « vérifié au téléphone » envoyés → 400 (rien ne change) ; SIREN en double 409 avec l’identifiant ; n8n 403', async () => {
    const ibans = () => admin('select (select count(*) from public.ibans_confirmes) + (select count(*) from public.ibans_saisis)');
    const avant = ibans();
    for (const retire of [{ iban: 'FR7619904000040000000000480' }, { verifie_au_telephone: true }]) {
      const ancien = await appel('POST', '/action/creer_fournisseur', NAV('lea'), { siren: '123456782', nom: 'Fournisseur A49', ...retire });
      assert.deepEqual([ancien.statut, ancien.json.code], [400, 'demande_invalide'], JSON.stringify(ancien.json));
    }
    assert.equal(admin(`select count(*) from public.fournisseurs where siren = '123456782'`), '0');
    const r = await appel('POST', '/action/creer_fournisseur', NAV('lea'), { siren: '123456782', nom: 'Fournisseur A49', ville: 'Ville A49' });
    assert.equal(r.statut, 200, JSON.stringify(r.json));
    assert.match(r.json.fournisseur_id, /^[0-9a-f-]{36}$/);
    assert.equal('etat_iban' in r.json, false);
    assert.equal(ibans(), avant, 'aucun IBAN écrit');
    assert.equal(admin(`select nom || '|' || siren from public.fournisseurs where id = '${r.json.fournisseur_id}'`), 'Fournisseur A49|123456782');
    const double = await appel('POST', '/action/creer_fournisseur', NAV('lea'), { siren: '123 456 782', nom: 'Doublon A49' });
    assert.deepEqual([double.statut, double.json.code, double.json.details], [409, 'fournisseur_existe', r.json.fournisseur_id], JSON.stringify(double.json));
    const robot = await appel('POST', '/action/creer_fournisseur', N, { siren: '222222226', nom: 'Robot A49' });
    assert.deepEqual([robot.statut, robot.json.code], [403, 'personne_obligatoire']);
    await propre();
  });
  // Dernière partie : la bascule. fermer_voie_n8n() par psql (compte propriétaire), puis un NOUVEAU gestionnaire (catalogue relu, sans attendre 5 minutes).
  await verifier('A1-8 après fermer_voie_n8n() : fonction hors liste 403, colonne de décision 403, table hors liste 403 ; ajout et lignes d’une facture refusés (26/12/2026), n8n_executions passe ; /action de n8n encore permis', async () => {
    admin('select public.fermer_voie_n8n()');
    g = fabriquerGestionnaire();
    const rpc = await appel('POST', '/rest/v1/rpc/rouvrir_facture', N, { p_facture_id: a1.f1, p_motif: 'Après la bascule', p_qui: 'n8n' });
    assert.deepEqual([rpc.statut, rpc.json.code], [403, 'fonction_refusee'], JSON.stringify(rpc.json));
    const dec = await appel('PATCH', `/rest/v1/factures?id=eq.${a1.f2}`, N, { statut: 'refusee', motif_refus: 'Après la bascule' });
    assert.deepEqual([dec.statut, dec.json.code], [403, 'ecriture_refusee'], JSON.stringify(dec.json));
    assert.equal(facture(a1.f2).split('|')[0], 'a_valider', 'rien n’a changé');
    const ch = await appel('POST', '/rest/v1/chantiers', N, { nom: 'Après la bascule', code: 'A1-8' });
    assert.deepEqual([ch.statut, ch.json.code], [403, 'ecriture_refusee'], JSON.stringify(ch.json));
    const ajout = await appel('POST', '/rest/v1/factures?select=id', { ...N, Prefer: 'return=representation' }, { fournisseur: 'Fournisseur A1', numero: 'A1-8', montant_ht: 100, montant_tva: 20, montant_ttc: 120, statut: 'a_valider', extraction: { numero: 'A1-8' } });
    assert.deepEqual([ajout.statut, ajout.json.code], [403, 'ecriture_refusee'], JSON.stringify(ajout.json));
    const lignes = await appel('POST', '/rest/v1/rpc/remplacer_lignes_facture', N, { p_facture_id: a1.f1, p_lignes: [], p_qui: 'n8n' });
    assert.deepEqual([lignes.statut, lignes.json.code], [403, 'fonction_refusee'], JSON.stringify(lignes.json));
    const ex = await appel('POST', '/rest/v1/n8n_executions', N, { workflow_id: 'wf-a1', workflow_nom: 'Essai A1', execution_id: 'ex-a1-8', resultat: 'ok' });
    assert.ok(ex.statut === 201 || ex.statut === 204, JSON.stringify(ex.json));
    const c = await appel('POST', '/action/creer_chantier', N, { nom: 'Chantier A1-8 n8n' });
    assert.equal(c.statut, 200, JSON.stringify(c.json));
    // L'écran décide encore (par la porte) ; le journal note la personne vérifiée.
    const r = await appel('POST', '/action/refuser_facture', NAV('lea'), { facture_id: a1.f2, motif: 'Refus après la bascule' });
    assert.deepEqual([r.statut, r.json], [200, { ok: true }], JSON.stringify(r.json));
    assert.equal(facture(a1.f2), 'refusee|lea@exemple.fr||true');
    await propre();
  });
  await verifier('A1-8 retour arrière : rouvrir_voie_n8n() → une facture reste hors de portée de n8n (/rpc/rouvrir_facture 403, 26/12/2026)', async () => {
    admin('select public.rouvrir_voie_n8n()');
    g = fabriquerGestionnaire();
    const r = await appel('POST', '/rest/v1/rpc/rouvrir_facture', N, { p_facture_id: a1.f2, p_motif: 'Retour arrière A1-8', p_qui: 'lea@exemple.fr' });
    assert.deepEqual([r.statut, r.json.code], [403, 'fonction_refusee'], JSON.stringify(r.json));
    assert.equal(facture(a1.f2).split('|')[0], 'refusee');
    await propre();
  });
  // ———————————————— 052 (« À négocier ») : mettre une ligne à négocier, noter le contact, la somme remboursée (une personne seulement). v_discussions n'est PAS ouverte à l'écran
  // (aucun écran ne la lit encore : la PR des écrans l'ouvre) : l'administrateur du test la lit en direct. Scénarios ajoutés par la PR 1b (porte et service).
  let an = null; // l'article, sa décision « Acceptée » à 100 €, la facture « à valider » d'il y a 3 jours avec 10 sacs à 110 € (ligne au-dessus du prix de référence), la ligne à négocier
  await verifier('AN-P0 préparation : un article accepté à 100 €, une facture « à valider » de n8n avec 10 sacs à 110 € (+100 € : la ligne dépasse le prix de référence)', async () => {
    const x = psql('plan', ['-t', '-A', '-f', AIDES, '-c', "select set_config('app.par_ou', 'ecran', false)", '-c', "select pg_temp.entrer('esp-a', 'lea@exemple.fr')",
      '-c', `select public.article_pour_ligne('${i6.four}', 'REF-AN-1', 'Ciment essai AN', 'sac', null, null, 'lea@exemple.fr', null)`]);
    if (x.status) throw new Error(x.stderr);
    const art = x.stdout.trim().split('\n').at(-1);
    assert.match(art, /^[0-9a-f-]{36}$/);
    const y = psql('plan', ['-t', '-A', '-f', AIDES, '-c', "select set_config('app.par_ou', 'ecran', false)", '-c', "select pg_temp.entrer('esp-a', 'lea@exemple.fr')",
      '-c', "select set_config('app.hausse_par_fonction', 'oui', false)",
      '-c', `insert into public.decisions_hausses (article_fournisseur_id, decision, prix_decision, date_vue, decide_par) values ('${art}', 'acceptee', 100, '2026-10-20', 'lea@exemple.fr') returning id`]);
    if (y.status) throw new Error(y.stderr);
    const decision = y.stdout.trim().split('\n').at(-1);
    assert.match(decision, /^[0-9a-f-]{36}$/);
    const siren = admin(`select siren from public.fournisseurs where id = '${i6.four}'`);
    const jour = admin("select ((now() at time zone 'Europe/Paris')::date - 3)::text");
    const f = await enBaseN8n('POST', '/rest/v1/factures?select=id', { ...N, Prefer: 'return=representation' },
      { fournisseur: 'Fournisseur MARQI', numero: 'AN-1', date_facture: jour, montant_ht: 1100, montant_tva: 0, montant_ttc: 1100, extraction: { numero: 'AN-1', fournisseur: { siren } } });
    assert.equal(f.statut, 201, JSON.stringify(f.json));
    const facture = f.json[0].id;
    const l = await enBaseN8n('POST', '/rest/v1/rpc/remplacer_lignes_facture', N, { p_facture_id: facture, p_qui: 'n8n', p_lignes: [
      { reference_fournisseur: 'REF-AN-1', designation: 'Ciment essai AN', quantite: 10, unite: 'sac', prix_unitaire_ht: 110, montant_ht: 1100, taux_tva: 20 }] });
    assert.equal(l.statut, 200, JSON.stringify(l.json));
    const ligne = admin(`select id from public.lignes_facture where facture_id = '${facture}' and position = 1`);
    assert.equal(admin(`select round(prix_reference, 2) || '|' || prix_facture::numeric(12,2) || '|' || ecart_montant::numeric(12,2) from public.v_lignes_prix_reference where ligne_id = '${ligne}'`), '100.00|110.00|100.00');
    an = { art, decision, facture, ligne };
    await propre();
  });
  await verifier('AN-P1 écran : mettre à négocier → 200 + decision_id (lea et ecran) ; la ligne ouverte garde le prix de référence d’avant, la facture d’origine, 110 €, 10 sacs, 100 € demandés ; 2e clic : la même ; prix changé 409 ; ligne inconnue 404 ; clé en trop 400 ; la facture n’est pas touchée', async () => {
    const change = await appel('POST', '/action/mettre_a_negocier_ligne', NAV('lea'), { ligne_id: an.ligne, prix_facture: 109 });
    assert.deepEqual([change.statut, change.json.code], [409, 'prix_change'], JSON.stringify(change.json));
    const inconnue = await appel('POST', '/action/mettre_a_negocier_ligne', NAV('lea'), { ligne_id: '00000000-0000-4000-8000-0000000000ac', prix_facture: 110 });
    assert.deepEqual([inconnue.statut, inconnue.json.code], [404, 'ligne_introuvable'], JSON.stringify(inconnue.json));
    const trop = await appel('POST', '/action/mettre_a_negocier_ligne', NAV('lea'), { ligne_id: an.ligne, prix_facture: 110, p_qui: 'pirate@exemple.fr' });
    assert.deepEqual([trop.statut, trop.json.code], [400, 'demande_invalide'], JSON.stringify(trop.json));
    assert.equal(admin(`select count(*) from public.decisions_hausses where article_fournisseur_id = '${an.art}'`), '1', 'rien d’écrit par les refus');
    const r = await appel('POST', '/action/mettre_a_negocier_ligne', NAV('lea'), { ligne_id: an.ligne, prix_facture: 110 });
    assert.equal(r.statut, 200, JSON.stringify(r.json));
    assert.match(r.json.decision_id, /^[0-9a-f-]{36}$/);
    assert.equal(admin(`select decision || '|' || decide_par || '|' || par_ou || '|' || reference_gardee_decision_id || '|' || facture_origine_id || '|' || ligne_origine_id || '|' || prix_facture_origine::numeric(12,2) || '|' || quantite_origine::numeric(12,2) || '|' || ecart_demande::numeric(12,2) from public.decisions_hausses where id = '${r.json.decision_id}'`),
      `a_negocier|lea@exemple.fr|ecran|${an.decision}|${an.facture}|${an.ligne}|110.00|10.00|100.00`);
    assert.equal(dernierJournal('decisions_hausses', r.json.decision_id), 'creation|lea@exemple.fr|ecran');
    const encore = await appel('POST', '/action/mettre_a_negocier_ligne', NAV('lea'), { ligne_id: an.ligne, prix_facture: 110 });
    assert.deepEqual([encore.statut, encore.json], [200, { ok: true, decision_id: r.json.decision_id }], JSON.stringify(encore.json));
    assert.equal(admin(`select count(*) from public.decisions_hausses where article_fournisseur_id = '${an.art}' and archive_le is null`), '1', '2e clic : une seule ligne ouverte');
    assert.equal(admin(`select etat || '|' || round(prix_reference_garde, 2) from public.v_discussions where decision_id = '${r.json.decision_id}'`), 'a_negocier|100.00');
    assert.equal(admin(`select statut::text from public.factures where id = '${an.facture}'`), 'a_valider', 'la facture n’est pas touchée');
    an.negociation = r.json.decision_id;
    await propre();
  });
  await verifier('AN-P2 écran : « je l’ai contacté » → 200 + decision_id (lea) ; la date et la personne sont notées, l’état devient « en discussion » ; rejouable sans effet ; décision inconnue 404 ; clé en trop 400', async () => {
    const inconnue = await appel('POST', '/action/noter_contact_decision', NAV('lea'), { decision_id: '00000000-0000-4000-8000-0000000000ad' });
    assert.deepEqual([inconnue.statut, inconnue.json.code], [404, 'decision_introuvable'], JSON.stringify(inconnue.json));
    const trop = await appel('POST', '/action/noter_contact_decision', NAV('lea'), { decision_id: an.negociation, contacte_par: 'pirate@exemple.fr' });
    assert.deepEqual([trop.statut, trop.json.code], [400, 'demande_invalide'], JSON.stringify(trop.json));
    assert.equal(admin(`select (contacte_le is null)::text from public.decisions_hausses where id = '${an.negociation}'`), 'true', 'rien d’écrit par les refus');
    const r = await appel('POST', '/action/noter_contact_decision', NAV('lea'), { decision_id: an.negociation });
    assert.deepEqual([r.statut, r.json], [200, { ok: true, decision_id: an.negociation }], JSON.stringify(r.json));
    assert.equal(admin(`select contacte_par || '|' || (contacte_le is not null)::text from public.decisions_hausses where id = '${an.negociation}'`), 'lea@exemple.fr|true');
    assert.equal(admin(`select etat || '|' || contacte_par from public.v_discussions where decision_id = '${an.negociation}'`), 'en_discussion|lea@exemple.fr');
    const date = admin(`select contacte_le::text from public.decisions_hausses where id = '${an.negociation}'`);
    const encore = await appel('POST', '/action/noter_contact_decision', NAV('lea'), { decision_id: an.negociation });
    assert.deepEqual([encore.statut, encore.json], [200, { ok: true, decision_id: an.negociation }], JSON.stringify(encore.json));
    assert.equal(admin(`select contacte_le::text from public.decisions_hausses where id = '${an.negociation}'`), date, 'rejouée : la date du premier contact ne bouge pas');
    await propre();
  });
  await verifier('AN-P2b écran : la note de suivi → 200 + decision_id ; l’état reste « en discussion » ; remplacée par une autre ; clé en trop 400 ; note vide 400 ; décision inconnue 404', async () => {
    const r = await appel('POST', '/action/noter_suivi_decision', NAV('lea'), { decision_id: an.negociation, note: '3 déc. e-mail envoyé' });
    assert.deepEqual([r.statut, r.json], [200, { ok: true, decision_id: an.negociation }], JSON.stringify(r.json));
    assert.equal(admin(`select note_suivi || '|' || note_suivi_par || '|' || (note_suivi_le is not null)::text from public.decisions_hausses where id = '${an.negociation}'`), '3 déc. e-mail envoyé|lea@exemple.fr|true');
    assert.equal(admin(`select etat from public.v_discussions where decision_id = '${an.negociation}'`), 'en_discussion', 'la ligne garde son état');
    assert.equal(admin(`select note_suivi from public.v_discussions_suivi where decision_id = '${an.negociation}'`), '3 déc. e-mail envoyé', 'la vue de lecture la rend');
    const r2 = await appel('POST', '/action/noter_suivi_decision', NAV('lea'), { decision_id: an.negociation, note: '5 déc. rappelé' });
    assert.equal(r2.statut, 200, JSON.stringify(r2.json));
    assert.equal(admin(`select note_suivi from public.decisions_hausses where id = '${an.negociation}'`), '5 déc. rappelé', 'la note remplace la précédente');
    const trop = await appel('POST', '/action/noter_suivi_decision', NAV('lea'), { decision_id: an.negociation, note: 'x', note_par: 'pirate@exemple.fr' });
    assert.deepEqual([trop.statut, trop.json.code], [400, 'demande_invalide'], JSON.stringify(trop.json));
    for (const note of ['', '   ', 12]) {
      const v = await appel('POST', '/action/noter_suivi_decision', NAV('lea'), { decision_id: an.negociation, note });
      assert.equal(v.statut, 400, `${JSON.stringify(note)} : ${JSON.stringify(v.json)}`);
    }
    const inconnue = await appel('POST', '/action/noter_suivi_decision', NAV('lea'), { decision_id: '00000000-0000-4000-8000-0000000000ad', note: 'x' });
    assert.deepEqual([inconnue.statut, inconnue.json.code], [404, 'decision_introuvable'], JSON.stringify(inconnue.json));
    assert.equal(admin(`select note_suivi from public.decisions_hausses where id = '${an.negociation}'`), '5 déc. rappelé', 'rien d’écrit par les refus');
    // Une base sans 053 (503 pas_installe) : la porte lit la liste des fonctions une fois au départ ; ce cas est joué dans tests/base-porte-action.test.js (AN-S), pas ici.
    await propre();
  });
  await verifier('AN-P3 écran : un accord à 105 € avec 40 € remboursés → 200 + resultat_id, somme écrite, état « accord » ; sans somme : le corps de 048 marche encore ; une somme mal formée (négative, zéro, texte) 400 AVANT la base ; un refus avec une somme : 409 refus_retire (079)', async () => {
    const avantResultats = admin(`select count(*) from public.resultats_decisions where decision_id = '${an.negociation}'`);
    for (const somme of [-5, 0, '40']) {
      const m = await appel('POST', '/action/noter_resultat_decision', NAV('lea'), { decision_id: an.negociation, resultat: 'obtenu', prix_obtenu: 105, somme_remboursee: somme });
      assert.deepEqual([m.statut, m.json.code], [400, 'demande_invalide'], `${somme} : ${JSON.stringify(m.json)}`);
    }
    const inutile = await appel('POST', '/action/noter_resultat_decision', NAV('lea'), { decision_id: an.negociation, resultat: 'refuse', somme_remboursee: 40 });
    assert.deepEqual([inutile.statut, inutile.json.code], [409, 'refus_retire'], JSON.stringify(inutile.json)); // 079 : plus de refus noté
    assert.equal(admin(`select count(*) from public.resultats_decisions where decision_id = '${an.negociation}'`), avantResultats, 'rien d’écrit par les refus');
    const r = await appel('POST', '/action/noter_resultat_decision', NAV('lea'), { decision_id: an.negociation, resultat: 'obtenu', prix_obtenu: 105, somme_remboursee: 40, note: 'Remise et geste commercial' });
    assert.equal(r.statut, 200, JSON.stringify(r.json));
    assert.match(r.json.resultat_id, /^[0-9a-f-]{36}$/);
    assert.equal(admin(`select resultat || '|' || prix_obtenu::numeric(12,2) || '|' || somme_remboursee::numeric(12,2) || '|' || saisi_par || '|' || par_ou from public.resultats_decisions where id = '${r.json.resultat_id}'`), 'obtenu|105.00|40.00|lea@exemple.fr|ecran');
    assert.equal(admin(`select etat || '|' || prix_obtenu::numeric(12,2) || '|' || somme_remboursee::numeric(12,2) from public.v_discussions where decision_id = '${an.negociation}'`), 'accord|105.00|40.00');
    assert.equal(admin(`select somme_remboursee::numeric(12,2)::text from public.v_discussions_resultats where decision_id = '${an.negociation}' and archive_le is null`), '40.00');
    // Sans somme : le corps d'avant 052 marche encore ; le nouveau résultat remplace l'ancien (archivé, gardé), la somme repart à vide.
    const sans = await appel('POST', '/action/noter_resultat_decision', NAV('lea'), { decision_id: an.negociation, resultat: 'obtenu', prix_obtenu: 100 });
    assert.equal(sans.statut, 200, JSON.stringify(sans.json));
    assert.equal(admin(`select (somme_remboursee is null)::text from public.resultats_decisions where id = '${sans.json.resultat_id}'`), 'true');
    assert.equal(admin(`select (archive_le is not null)::text from public.resultats_decisions where id = '${r.json.resultat_id}'`), 'true', 'l’ancien résultat est archivé, pas effacé');
    await propre();
  });
  await verifier('AN-P4 n8n : /action des deux gestes 403 personne_obligatoire avant la base, /rpc 403 ; un compte que la maison n’autorise pas 403 ; une personne d’un AUTRE espace : ligne inconnue 404, décision inconnue 404 ; rien n’est écrit', async () => {
    const avant = admin("select (select count(*) from public.decisions_hausses) || '|' || (select count(*) from public.resultats_decisions)");
    for (const [action, corps, rpc] of [['mettre_a_negocier_ligne', { ligne_id: an.ligne, prix_facture: 110 }, { p_ligne_id: an.ligne, p_prix_vu: 110, p_qui: 'n8n' }],
      ['noter_contact_decision', { decision_id: an.negociation }, { p_decision_id: an.negociation, p_qui: 'n8n' }],
      ['noter_suivi_decision', { decision_id: an.negociation, note: 'x' }, { p_decision_id: an.negociation, p_note: 'x', p_qui: 'n8n' }]]) {
      const n = await appel('POST', `/action/${action}`, N, corps);
      assert.deepEqual([n.statut, n.json.code], [403, 'personne_obligatoire'], `${action} : ${JSON.stringify(n.json)}`);
      assert.equal((await appel('POST', `/rest/v1/rpc/${action}`, N, rpc)).statut, 403, action);
    }
    comptesRefuses.add('refuse@exemple.fr');
    try {
      for (const [action, corps] of [['mettre_a_negocier_ligne', { ligne_id: an.ligne, prix_facture: 110 }], ['noter_contact_decision', { decision_id: an.negociation }], ['noter_suivi_decision', { decision_id: an.negociation, note: 'x' }]]) {
        const n = await appel('POST', `/action/${action}`, NAV('refuse'), corps);
        assert.deepEqual([n.statut, n.json.code], [403, 'acces_refuse'], `${action} : ${JSON.stringify(n.json)}`);
      }
    } finally { comptesRefuses.delete('refuse@exemple.fr'); }
    espace = 'esp-b';
    try {
      const a = await appel('POST', '/action/mettre_a_negocier_ligne', NAV('lea'), { ligne_id: an.ligne, prix_facture: 110 });
      assert.deepEqual([a.statut, a.json.code], [404, 'ligne_introuvable'], JSON.stringify(a.json));
      const c = await appel('POST', '/action/noter_contact_decision', NAV('lea'), { decision_id: an.negociation });
      assert.deepEqual([c.statut, c.json.code], [404, 'decision_introuvable'], JSON.stringify(c.json));
      const sv = await appel('POST', '/action/noter_suivi_decision', NAV('lea'), { decision_id: an.negociation, note: 'x' });
      assert.deepEqual([sv.statut, sv.json.code], [404, 'decision_introuvable'], JSON.stringify(sv.json));
      const n = await appel('POST', '/action/noter_resultat_decision', NAV('lea'), { decision_id: an.negociation, resultat: 'obtenu', prix_obtenu: 90, somme_remboursee: 10 });
      assert.deepEqual([n.statut, n.json.code], [404, 'decision_introuvable'], JSON.stringify(n.json));
    } finally { espace = 'esp-a'; }
    assert.equal(admin("select (select count(*) from public.decisions_hausses) || '|' || (select count(*) from public.resultats_decisions)"), avant, 'rien n’est écrit');
    await propre();
  });
  await verifier('AN-P5 v_discussions et v_discussions_resultats sont lisibles par l’écran (PR 3a) ; les gestes de contestation restent en place (la ligne rouverte n’est plus au-dessus : 409, pas une erreur brute)', async () => {
    assert.equal((await appel('GET', '/rest/v1/v_discussions?select=decision_id&order=decision_id', NAV('lea'))).statut, 200, 'v_discussions');
    assert.equal((await appel('GET', '/rest/v1/v_discussions_resultats?select=decision_id&order=decision_id', NAV('lea'))).statut, 200, 'v_discussions_resultats');
    assert.equal((await appel('GET', '/rest/v1/v_discussions_suivi?select=decision_id&order=decision_id', NAV('lea'))).statut, 200, 'v_discussions_suivi');
    const c = await appel('POST', '/action/contester_prix_ligne', NAV('lea'), { ligne_id: an.ligne, prix_facture: 110 });
    assert.ok([200, 409].includes(c.statut) && (c.statut === 200 || /^[a-z_]+$/.test(c.json.code)), JSON.stringify(c.json));
    await propre();
  });
  // ———————————————— 156 et 137 (machine à calculer les hausses, PR 2a) : proposer, ouvrir, régler par la vraie porte ; les vues des carnets ; le passage du jour par la voie « routine ».
  await verifier('NP-P1 écran : proposer (100 €, puis 104 €) → 100 € et la date ; ouvrir → décision, réglage et carnet, le même coût ; ouvrir encore : deja_ouverte, rien d’écrit ; régler la date ; vues des carnets lisibles, les trois autres 403 ; n8n 403', async () => {
    const siren = admin(`select siren from public.fournisseurs where id = '${i6.four}'`);
    const ag = admin(`select id from public.etablissements_fournisseur where fournisseur_id = '${i6.four}' and archive_le is null order by id limit 1`);
    const chantier = admin("select id from public.chantiers where espace_id = 'esp-a' and statut = 'en_cours' order by id limit 1");
    const jour = (n) => admin(`select ((now() at time zone 'Europe/Paris')::date - ${n})::text`);
    const acheter = async (numero, date, quantite, prix, compte = true) => {
      const f = await enBaseN8n('POST', '/rest/v1/factures?select=id', { ...N, Prefer: 'return=representation' }, { fournisseur: 'Fournisseur MARQI', numero, date_facture: date, montant_ht: quantite * prix, montant_tva: 0,
        montant_ttc: quantite * prix, extraction: { numero, fournisseur: { siren } } });
      assert.equal(f.statut, 201, JSON.stringify(f.json));
      const l = await enBaseN8n('POST', '/rest/v1/rpc/remplacer_lignes_facture', N, { p_facture_id: f.json[0].id, p_qui: 'n8n', p_lignes: [
        { reference_fournisseur: 'REF-NP-1', designation: 'Ciment essai NP', quantite, unite: 'sac', prix_unitaire_ht: prix, montant_ht: quantite * prix, taux_tva: 20 }] });
      assert.equal(l.statut, 200, JSON.stringify(l.json));
      if (!compte) return f.json[0].id;
      await poserDecision({ facture_id: f.json[0].id, etablissement_id: ag, chantier_id: chantier });
      return f.json[0].id;
    };
    await acheter('NP-1', jour(40), 1, 100);
    await acheter('NP-2', jour(30), 2, 104);
    const f3 = await acheter('NP-3', jour(20), 5, 104);
    const art = admin("select id from public.articles_fournisseur where espace_id = 'esp-a' and reference = 'REF-NP-1'");
    const s = await appel('POST', '/action/suggerer_negociation', NAV('lea'), { article_fournisseur_id: art, facture_id: f3 });
    assert.deepEqual([s.statut, s.json.cas, s.json.prix_reference, s.json.date_reference, s.json.total_euros, s.json.nb_achats, s.json.facture_id], [200, 'proposition', 100, jour(30), 28, 2, f3], JSON.stringify(s.json));
    // 163 : ce que la fenêtre affiche : le numéro, la date et le prix de la facture, la quantité sur 12 mois (8) et l'enjeu (8 × 4 €) ; pas de négociation terminée : pas de plancher.
    assert.deepEqual([s.json.facture_numero, s.json.facture_date, s.json.facture_prix, s.json.quantite_12_mois, s.json.enjeu_an, s.json.date_plancher], ['NP-3', jour(20), 104, 8, 32, null], JSON.stringify(s.json));
    assert.equal(admin(`select count(*) from public.decisions_hausses where article_fournisseur_id = '${art}'`), '0', 'proposer n’écrit rien');
    const corps = { article_fournisseur_id: art, date_prix_dernier: jour(20), prix_dernier: 104, facture_id: f3 };
    const change = await appel('POST', '/action/ouvrir_negociation', NAV('lea'), { ...corps, prix_dernier: 103 });
    assert.deepEqual([change.statut, change.json.code], [409, 'prix_change'], JSON.stringify(change.json));
    const tard = await appel('POST', '/action/ouvrir_negociation', NAV('lea'), { ...corps, facture_id: null, date_reference: jour(1) });
    assert.deepEqual([tard.statut, tard.json.code], [409, 'aucun_achat_depuis'], JSON.stringify(tard.json));
    assert.match(tard.json.message, /^Aucun achat de cet article depuis le \d\d\/\d\d\/\d\d\.$/);
    assert.equal(admin(`select count(*) from public.decisions_hausses where article_fournisseur_id = '${art}'`), '0', 'un refus n’ouvre rien');
    const o = await appel('POST', '/action/ouvrir_negociation', NAV('lea'), corps);
    assert.deepEqual([o.statut, o.json.deja_ouverte, o.json.total_euros, o.json.prix_reference, o.json.facture_reliee_par], [200, false, 28, 100, 'personne'], JSON.stringify(o.json));
    const encore = await appel('POST', '/action/ouvrir_negociation', NAV('lea'), { ...corps, prix_reference: 98 });
    assert.deepEqual([encore.statut, encore.json], [200, { ...o.json, deja_ouverte: true }], JSON.stringify(encore.json));
    assert.equal(admin(`select count(*) from public.negociations_references where decision_id = '${o.json.decision_id}'`), '1');
    const regle = await appel('POST', '/action/regler_reference_negociation', NAV('lea'), { decision_id: o.json.decision_id, facture_id: f3, prix_reference: 98, origine_prix: 'prix_convenu' });
    assert.deepEqual([regle.statut, regle.json.prix_reference, regle.json.origine_reference, regle.json.total_euros], [200, 98, 'prix_convenu', 42], JSON.stringify(regle.json));
    assert.equal(admin(`select string_agg(distinct decide_par || '/' || par_ou, ',') from public.negociations_references where decision_id = '${o.json.decision_id}'`), 'lea@exemple.fr/ecran');
    // 161 : une facture qui ne compte pas encore se choisit et entre dans l'avoir ; rejetée, elle en sort et elle est refusée avec sa phrase.
    const f4 = await acheter('NP-4', jour(10), 1, 104, false);
    admin(`select set_config('app.espace_id', 'esp-a', false), set_config('app.utilisateur', 'lea@exemple.fr', false), set_config('app.par_ou', 'robot:routine', false); select public.relier_lignes_en_attente(200)`);
    const attente = await appel('POST', '/action/regler_reference_negociation', NAV('lea'), { decision_id: o.json.decision_id, facture_id: f4, date_reference: jour(30) });
    assert.deepEqual([attente.statut, attente.json.facture_id, attente.json.prix_reference, attente.json.total_euros], [200, f4, 100, 32], JSON.stringify(attente.json));
    admin(`select set_config('app.espace_id', 'esp-a', false), set_config('app.utilisateur', 'lea@exemple.fr', false), set_config('app.par_ou', 'ecran', false); select public.rejeter_facture('${f4}', 'erreur', 'Facture inventée rejetée', null, 'a_valider', 'lea@exemple.fr')`);
    const refus = await appel('POST', '/action/regler_reference_negociation', NAV('lea'), { decision_id: o.json.decision_id, facture_id: f4 });
    assert.deepEqual([refus.statut, refus.json.code], [409, 'facture_rejetee'], JSON.stringify(refus.json));
    const remis = await appel('POST', '/action/regler_reference_negociation', NAV('lea'), { decision_id: o.json.decision_id, facture_id: f3 });
    assert.deepEqual([remis.statut, remis.json.total_euros], [200, 28], JSON.stringify(remis.json));
    // 162 : « message copié » garde l'avoir du moment, l'écran le lit dans la vue ; « Annuler » l'enlève. L'enjeu par an est un nombre.
    const lireNego = async () => (await appel('GET', `/rest/v1/v_carnets_negociations?select=total_euros,copie_le,copie_total_euros,quantite_12_mois,enjeu_an&decision_id=eq.${o.json.decision_id}`, NAV('lea'))).json[0];
    const copie = await appel('POST', '/action/noter_contacts_groupes', NAV('lea'), { decision_ids: [o.json.decision_id] });
    assert.equal(copie.statut, 200, JSON.stringify(copie.json));
    const nego = await lireNego();
    assert.deepEqual([nego.copie_total_euros, typeof nego.copie_le, typeof nego.enjeu_an], [nego.total_euros, 'string', 'number'], JSON.stringify(nego));
    const defait = await appel('POST', '/action/annuler_contacts_groupes', NAV('lea'), { decision_ids: [o.json.decision_id], appel_id: copie.json.appel_id });
    assert.equal(defait.statut, 200, JSON.stringify(defait.json));
    assert.deepEqual([(await lireNego()).copie_le, (await lireNego()).copie_total_euros], [null, null]);
    for (const nom of ['v_carnets_hausses', 'v_carnets_hausses_fournisseurs', 'v_carnets_hausses_mois', 'v_carnets_negociations', 'carnets_hausses_lignes']) {
      const r = await appel('GET', `/rest/v1/${nom}?select=*`, NAV('lea'));
      assert.equal(r.statut, 200, `${nom} : ${JSON.stringify(r.json).slice(0, 200)}`);
      assert.ok(r.json.length > 0, `${nom} : des lignes`);
      assert.equal((await appel('GET', `/rest/v1/${nom}?select=*`, N)).statut, 403, `${nom} : n8n`);
    }
    for (const nom of ['v_carnets_hausses_ecarts', 'carnets_hausses', 'negociations_references', 'negociations_copies']) assert.equal((await appel('GET', `/rest/v1/${nom}?select=*`, NAV('lea'))).statut, 403, nom);
    for (const action of ['suggerer_negociation', 'ouvrir_negociation', 'regler_reference_negociation']) {
      const c = action === 'regler_reference_negociation' ? { decision_id: o.json.decision_id, facture_id: f3 } : (action === 'ouvrir_negociation' ? corps : { article_fournisseur_id: art });
      assert.equal((await appel('POST', `/action/${action}`, N, c)).statut, 403, action);
      assert.equal((await appel('POST', `/rest/v1/rpc/${action}`, N, {})).statut, 403, action);
    }
    await propre();
  });
  await verifier('NP-P2 le passage du jour (carnets-passage.js) sur la vraie base, rôle porte, voie robot:routine : un carnet abîmé est refait, la vue de contrôle est vide ; module éteint : rien', async () => {
    const cp = await import(pathToFileURL(path.join(RACINE_DEPOT, 'functions/src/base/carnets-passage.js')));
    const lignes = [];
    const service = cp.creerServiceCarnetsPassage({ lireConfiguration: configuration, ouvrirConnexion: ouvrir, lireModulesActifs: async () => ['achatsfactures'], journal: (e) => lignes.push(JSON.parse(cp.ligneDeJournalCarnets(e))) });
    assert.equal((await service.passage()).motif, 'ok');
    admin(`select set_config('app.espace_id', 'esp-a', false), set_config('app.utilisateur', 'lea@exemple.fr', false), set_config('app.par_ou', 'ecran', false), set_config('app.carnets_rangement', '1', false);
      update public.carnets_hausses set total_euros = 999 where id = (select c.id from public.carnets_hausses c join public.articles_fournisseur a on a.id = c.article_fournisseur_id where a.reference = 'REF-NP-1' and c.sorte = 'annuel' and c.archive_le is null order by c.date_depart limit 1)`);
    const r = await service.passage();
    assert.deepEqual([r.motif, r.refaits, r.restants, r.total], ['ok', 1, 0, 0], JSON.stringify(r));
    assert.deepEqual(lignes.map((l) => l.severity), ['INFO', 'INFO']);
    assert.equal((await cp.creerServiceCarnetsPassage({ lireConfiguration: configuration, ouvrirConnexion: ouvrir, lireModulesActifs: async () => [] }).passage()).motif, 'module_absent');
    await propre();
  });
  await verifier('NA-P1 assistant (PR 2b) sur la vraie base : « à négocier » en deux temps (rien d’écrit, puis ouverte), régler la référence, et les lectures du coût des hausses', async () => {
    const as = await import(pathToFileURL(path.join(RACINE_DEPOT, 'functions/src/base/assistant-achats.js')));
    const s = as.creerAssistantAchats({ lireConfiguration: configuration, ouvrirConnexion: ouvrir, estCompteAutorise: async (e) => e === 'lea@exemple.fr', lireConnexion: async () => ({}), lireAdresseN8n: async () => 'https://n8n.exemple.test',
      reseau: async () => { throw new Error('aucun réseau'); }, journal: () => {} });
    const jour = (n) => admin(`select ((now() at time zone 'Europe/Paris')::date - ${n})::text`);
    const four = admin("select fournisseur_id from public.articles_fournisseur where espace_id = 'esp-a' and reference = 'REF-NP-1'");
    const art = admin("select id from public.articles_fournisseur where espace_id = 'esp-a' and reference = 'REF-NP-1'");
    const compter = () => admin(`select count(*) from public.negociations_references n join public.decisions_hausses d on d.id = n.decision_id where d.article_fournisseur_id = '${art}'`);
    let reserves = 0;
    const commun = { email: 'lea@exemple.fr', voie: 'assistant_claude', reserver: async () => { reserves += 1; } };
    const vu = { ...commun, articleFournisseurId: art, decision: 'a_negocier', dateDernier: jour(20), prixDernier: 104 };
    const avant = compter();
    const p = await s.deciderHausse(vu);
    assert.deepEqual([p.ouverte, p.suggestion.cas, p.suggestion.factureNumero, p.suggestion.prixReference, p.suggestion.coutHausses, p.suggestion.dateReference, reserves, compter()], [false, 'proposition', 'NP-2', 100, 28, jour(30), 0, avant], JSON.stringify(p));
    const o = await s.deciderHausse({ ...vu, dateReference: jour(30) });
    assert.deepEqual([o.ouverte, o.dejaOuverte, typeof o.carnet.avoirDemande, typeof o.carnet.pourcentage, reserves, compter()], [true, true, 'number', 'number', 1, avant], JSON.stringify(o));
    const r = await s.reglerReferenceNegociation({ ...commun, decisionId: o.decisionId, dateReference: jour(30) });
    assert.deepEqual([r.carnet.avoirDemande, r.carnet.prixReference, r.carnet.pourcentage, r.carnet.factureNumero, r.carnet.factureRelieePar, r.carnet.dateReference, r.carnet.raison], [28, 100, 4, 'NP-2', 'date', jour(30), null], JSON.stringify(r));
    assert.match(r.message, /NP-2/);
    const n = (await s.listerNegociations({ ...commun, filtre: 'toutes', limite: 100 })).negociations.find((x) => x.decisionId === o.decisionId);
    assert.deepEqual(n.carnet, r.carnet);
    const h = (await s.listerHausses({ ...commun, filtre: 'toutes', limite: 100 })).hausses.find((x) => x.articleFournisseurId === art);
    assert.ok(h.coutHausses.length >= 2 && h.coutHausses.every((c) => /^\d{4}-01-01$/.test(c.depuis)) && h.coutHausses[0].depuis > h.coutHausses[1].depuis, JSON.stringify(h.coutHausses));
    const f = await s.listerCoutHaussesFournisseurs({ ...commun, fournisseurId: four });
    assert.ok(f.fournisseurs.length >= 1 && f.mois.length >= 1, JSON.stringify(f));
    const calcule = f.fournisseurs.find((x) => x.euros !== null);
    assert.equal(Math.round(f.mois.filter((m) => m.depuis === calcule.depuis).reduce((t, m) => t + m.euros, 0) * 100) / 100, calcule.euros, 'la somme des mois est le total');
    assert.ok((await s.listerCoutHaussesFournisseurs({ ...commun, depuis: calcule.depuis })).fournisseurs.every((x) => x.depuis === calcule.depuis));
    await propre();
  });
  await verifier('JN-P (063) journal des négociations : les trois gestes de l’écran ont écrit leurs lignes (contact, deux notes, deux résultats ; par où : ecran) ; la vue est lisible par l’écran, la table jamais en direct ; un autre espace ne voit rien', async () => {
    assert.equal(admin(`select string_agg(type || ':' || n, ',' order by type) from (select type, count(*) as n from public.journal_negociation where decision_id = '${an.negociation}' group by type) t`), 'contact:1,resultat:2,suivi:2');
    assert.equal(admin(`select count(*) from public.journal_negociation where decision_id = '${an.negociation}' and par_ou = 'ecran' and auteur = 'lea@exemple.fr' and not reprise`), '5');
    const v = await appel('GET', `/rest/v1/v_journal_negociation?select=type,texte,prix_obtenu&decision_id=eq.${an.negociation}&order=ecrit_le.desc`, NAV('lea'));
    assert.equal(v.statut, 200, JSON.stringify(v.json));
    assert.equal(v.json.length, 5);
    assert.equal((await appel('GET', '/rest/v1/journal_negociation?select=id&order=id', NAV('lea'))).statut, 403, 'la table n’est pas dans la liste de l’écran');
    espace = 'esp-b';
    try {
      const autre = await appel('GET', `/rest/v1/v_journal_negociation?select=id&decision_id=eq.${an.negociation}&order=id`, NAV('lea'));
      assert.deepEqual([autre.statut, autre.json], [200, []]);
    } finally { espace = 'esp-a'; }
    await propre();
  });
  // ———————————————— 079 (N2) : noter un appel pour tout un fournisseur, « message copié », « Annuler » un contact, par la vraie porte (écran).
  await verifier('N2-P1 écran : un appel (note + un prix PLUS CHER que le prix d’avant) ferme l’article au prix donné et note la note sur l’autre ; même appel_id dans le journal ; « message copié » puis « Annuler » le même jour (avec l’appel_id : les autres articles sont sautés)', async () => {
    const nouvelle = (ref) => {
      const x = psql('plan', ['-t', '-A', '-f', AIDES, '-c', "select set_config('app.par_ou', 'ecran', false)", '-c', "select pg_temp.entrer('esp-a', 'lea@exemple.fr')",
        '-c', `select public.article_pour_ligne('${i6.four}', '${ref}', 'Article essai ${ref}', 'sac', null, null, 'lea@exemple.fr', null)`]);
      if (x.status) throw new Error(x.stderr);
      const art = x.stdout.trim().split('\n').at(-1);
      const y = psql('plan', ['-t', '-A', '-f', AIDES, '-c', "select set_config('app.par_ou', 'ecran', false)", '-c', "select pg_temp.entrer('esp-a', 'lea@exemple.fr')",
        '-c', "select set_config('app.hausse_par_fonction', 'oui', false)",
        '-c', `insert into public.decisions_hausses (article_fournisseur_id, decision, prix_decision, date_vue, decide_par) values ('${art}', 'a_negocier', 100, '2026-11-20', 'lea@exemple.fr') returning id`]);
      if (y.status) throw new Error(y.stderr);
      return y.stdout.trim().split('\n').at(-1);
    };
    const [dx, dy] = [nouvelle('REF-N2-X'), nouvelle('REF-N2-Y')];
    const vide = await appel('POST', '/action/noter_appel_fournisseur', NAV('lea'), { fournisseur_id: i6.four, note: '   ' });
    assert.deepEqual([vide.statut, vide.json.code], [400, 'appel_vide'], JSON.stringify(vide.json));
    const r = await appel('POST', '/action/noter_appel_fournisseur', NAV('lea'), { fournisseur_id: i6.four, note: 'Appel du matin', prix: [{ decision_id: dx, prix: 130 }] });
    assert.equal(r.statut, 200, JSON.stringify(r.json));
    assert.match(r.json.appel_id, /^[0-9a-f-]{36}$/);
    const parId = new Map(r.json.articles.map((x) => [x.decision_id, x]));
    assert.deepEqual([parId.get(dx).ferme, parId.get(dx).prix, parId.get(dy).ferme], [true, 130, false]);
    assert.match(parId.get(dy).a_relancer_le, /^\d{4}-\d{2}-\d{2}$/);
    assert.equal(admin(`select resultat || '|' || prix_obtenu::numeric(12,2) || '|' || note from public.resultats_decisions where decision_id = '${dx}' and archive_le is null`), 'obtenu|130.00|Appel du matin');
    assert.equal(admin(`select etat || '|' || (contacte_le is not null)::text from public.v_discussions where decision_id = '${dy}'`), 'en_discussion|true');
    assert.equal(admin(`select count(distinct appel_id) || '|' || bool_and(appel_id = '${r.json.appel_id}')::text from public.journal_negociation where decision_id in ('${dx}', '${dy}') and appel_id is not null`), '1|true');
    // Annuler le contact de Y : une note a été écrite avec lui (même appel) → refusé.
    const non = await appel('POST', '/action/annuler_contacts_groupes', NAV('lea'), { decision_ids: [dy] });
    assert.deepEqual([non.statut, non.json.code], [409, 'annulation_impossible'], JSON.stringify(non.json));
    // « Message copié » sur Z (créé APRÈS l'appel : l'appel contacte toutes les négociations ouvertes du fournisseur) puis « Annuler » : Z redevient « À négocier »,
    // le journal garde le contact et l'annulation.
    const dz = nouvelle('REF-N2-Z');
    const c = await appel('POST', '/action/noter_contacts_groupes', NAV('lea'), { decision_ids: [dz] });
    assert.equal(c.statut, 200, JSON.stringify(c.json));
    assert.match(c.json.appel_id, /^[0-9a-f-]{36}$/);
    // M1 (relecture) : « Annuler » avec l'appel_id de « message copié » et Y dans la liste : Y (contacté par l'appel d'avant) est sauté, seul Z est annulé.
    const a = await appel('POST', '/action/annuler_contacts_groupes', NAV('lea'), { decision_ids: [dz, dy], appel_id: c.json.appel_id });
    assert.deepEqual([a.statut, a.json], [200, { ok: true }], JSON.stringify(a.json));
    assert.equal(admin(`select etat || '|' || (contacte_le is not null)::text from public.v_discussions where decision_id = '${dy}'`), 'en_discussion|true');
    assert.equal(admin(`select count(*) from public.journal_negociation where decision_id = '${dy}' and type = 'contact_annule'`), '0');
    assert.equal(admin(`select etat || '|' || (contacte_le is null)::text from public.v_discussions where decision_id = '${dz}'`), 'a_negocier|true');
    assert.equal(admin(`select string_agg(type, ',' order by ecrit_le, type) from public.journal_negociation where decision_id = '${dz}'`), 'contact,contact_annule');
    const v = await appel('GET', `/rest/v1/v_journal_negociation?select=type,appel_id,annule&decision_id=eq.${dz}&order=ecrit_le`, NAV('lea'));
    assert.equal(v.statut, 200, JSON.stringify(v.json));
    assert.deepEqual(v.json.map((x) => [x.type, x.annule]), [['contact', true], ['contact_annule', false]]);
    await propre();
  });
  // ———————————————— P8 (059) : les préférences par personne, contre la vraie base, par la vraie porte et le vrai rôle porte (données inventées, exemple.fr).
  await verifier('P8.1 écran : enregistrer, lire, retirer par la porte HTTP (le contenu jsonb part en JSON) ; la lecture rend les lignes de la personne seulement, dans l\'ordre', async () => {
    const e1 = await appel('POST', '/rest/v1/rpc/enregistrer_preference_personne', NAV('lea'), { p_genre: 'colonnes', p_type_liste: 'factures', p_cle: 'defaut', p_contenu: { colonnes: ['numero', 'montant'] } });
    assert.equal(e1.statut, 200, JSON.stringify(e1.json));
    assert.equal(e1.json, true);
    const e2 = await appel('POST', '/rest/v1/rpc/enregistrer_preference_personne', NAV('lea'), { p_genre: 'vue', p_type_liste: 'factures', p_cle: '<b>Mes impayés</b>', p_contenu: { nom: '<script>alert(1)</script>' } });
    assert.equal(e2.statut, 200, JSON.stringify(e2.json));
    const autre = await appel('POST', '/rest/v1/rpc/enregistrer_preference_personne', NAV('max'), { p_genre: 'vue', p_type_liste: 'factures', p_cle: 'À moi', p_contenu: { a: 1 } });
    assert.equal(autre.statut, 200, JSON.stringify(autre.json));
    const l = await appel('POST', '/rest/v1/rpc/lister_preferences_personnes', NAV('lea'), { p_type_liste: 'factures' });
    assert.equal(l.statut, 200, JSON.stringify(l.json));
    assert.deepEqual(l.json.map((x) => `${x.genre}/${x.cle}`), ['colonnes/defaut', 'vue/<b>Mes impayés</b>']);
    assert.deepEqual(l.json[0].contenu, { colonnes: ['numero', 'montant'] });
    assert.equal(l.json[1].contenu.nom, '<script>alert(1)</script>', 'le texte avec du code est rendu comme du texte');
    const lm = await appel('POST', '/rest/v1/rpc/lister_preferences_personnes', NAV('max'), { p_type_liste: 'factures' });
    assert.deepEqual(lm.json.map((x) => x.cle), ['À moi'], 'une autre personne ne voit pas les préférences de la première');
    assert.equal((await appel('POST', '/rest/v1/rpc/retirer_preference_personne', NAV('max'), { p_genre: 'vue', p_type_liste: 'factures', p_cle: '<b>Mes impayés</b>' })).json, false, 'retirer la clé d\'une autre personne ne retire rien');
    assert.equal((await appel('POST', '/rest/v1/rpc/retirer_preference_personne', NAV('lea'), { p_genre: 'vue', p_type_liste: 'factures', p_cle: '<b>Mes impayés</b>' })).json, true);
    assert.equal((await appel('POST', '/rest/v1/rpc/retirer_preference_personne', NAV('lea'), { p_genre: 'vue', p_type_liste: 'factures', p_cle: '<b>Mes impayés</b>' })).json, false);
    assert.deepEqual((await appel('POST', '/rest/v1/rpc/lister_preferences_personnes', NAV('lea'), { p_type_liste: 'factures' })).json.map((x) => x.cle), ['defaut']);
    assert.deepEqual((await appel('POST', '/rest/v1/rpc/lister_preferences_personnes', NAV('lea'), { p_type_liste: 'rien' })).json, [], 'un type de liste sans préférence : zéro ligne, pas une erreur');
    await propre();
  });
  await verifier('P8.7 refus clairs par la porte : contenu qui n\'est pas un objet, paramètre null JSON, genre inconnu → 400 avec le detail de la base ; jamais une liste vide', async () => {
    const mauvais = [[{ p_genre: 'vue', p_type_liste: 'factures', p_cle: 'x', p_contenu: [1, 2] }, 'preference_contenu_pas_objet'],
      [{ p_genre: 'vue', p_type_liste: 'factures', p_cle: 'x', p_contenu: null }, 'preference_parametre_vide'],
      [{ p_genre: 'vue', p_type_liste: null, p_cle: 'x', p_contenu: {} }, 'preference_parametre_vide'],
      [{ p_genre: 'inconnu', p_type_liste: 'factures', p_cle: 'x', p_contenu: {} }, 'preference_genre_inconnu']];
    for (const [corps, detail] of mauvais) {
      const r = await appel('POST', '/rest/v1/rpc/enregistrer_preference_personne', NAV('lea'), corps);
      assert.equal(r.statut, 400, JSON.stringify(r.json));
      assert.equal(r.json.details, detail);
    }
    const l = await appel('POST', '/rest/v1/rpc/lister_preferences_personnes', NAV('lea'), { p_type_liste: null });
    assert.equal(l.statut, 400);
    assert.equal(l.json.details, 'preference_parametre_vide');
    await propre();
  });
  await verifier('P8.12 n8n : refusé par la porte AVANT la base (403) ; même en passant par la voie du rôle n8n (robot_reflets), la base refuse (droit d\'exécuter retiré)', async () => {
    for (const f of ['lister_preferences_personnes', 'enregistrer_preference_personne', 'retirer_preference_personne']) {
      const r = await appel('POST', `/rest/v1/rpc/${f}`, N, { p_type_liste: 'factures', p_genre: 'vue', p_cle: 'x', p_contenu: {} });
      assert.equal(r.statut, 403, f);
    }
    const acces = pb.creerAccesBase({ ouvrirConnexion: ouvrir });
    const n8n = { voie: 'n8n', utilisateur: pb.UTILISATEUR_N8N };
    for (const sql of ["select * from public.lister_preferences_personnes('factures')", "select public.retirer_preference_personne('vue', 'factures', 'x')",
      "select public.enregistrer_preference_personne('vue', 'factures', 'x', '{}'::jsonb)", 'select count(*) from public.preferences_personnes']) {
      await assert.rejects(acces.dansTransaction(await configuration(), n8n, false, (cx) => cx.interroger(sql)), (e) => e.code === '42501', sql);
    }
    // Le robot du Courrier (une « personne » qui n'est pas une adresse, voie robot:courrier) : aucun droit non plus.
    const robot = { voie: 'robot_courrier', utilisateur: pb.UTILISATEUR_ROBOT_COURRIER };
    await assert.rejects(acces.dansTransaction(await configuration(), robot, false, (cx) => cx.interroger("select * from public.lister_preferences_personnes('factures')")), (e) => e.code === '42501');
    // Un assistant (rôle porte, voie assistant) : la base refuse (par où ≠ écran).
    const assistant = { voie: 'assistant_claude', utilisateur: 'lea@exemple.fr' };
    await assert.rejects(acces.dansTransaction(await configuration(), assistant, false, (cx) => cx.interroger("select * from public.lister_preferences_personnes('factures')")), (e) => e.code === 'P0001' && e.detail === 'preference_par_ecran');
    await propre();
  });
  await verifier('P8.9 droits vécus avec le vrai rôle porte : la table se lit, la colonne archive_le se met à jour, rien d\'autre ; pas de suppression', async () => {
    const acces = pb.creerAccesBase({ ouvrirConnexion: ouvrir });
    const nav = { voie: 'navigateur', utilisateur: 'lea@exemple.fr' };
    for (const sql of ["update public.preferences_personnes set contenu = '{}'::jsonb", "update public.preferences_personnes set utilisateur = 'max@exemple.fr'", 'delete from public.preferences_personnes', 'truncate public.preferences_personnes']) {
      await assert.rejects(acces.dansTransaction(await configuration(), nav, false, (cx) => cx.interroger(sql)), (e) => e.code === '42501', sql);
    }
    await propre();
  });
  await verifier('P8.10 deux enregistrements simultanés de la même clé par la même personne (deux connexions réelles) : aucun ne plante, une seule ligne active reste', async () => {
    const pool2 = new pg.Pool({ host: racine, port, user: 'porte_fn', database: 'plan', max: 2, types: creerTypes(pg.types) });
    const ouvrir2 = async () => { const c = await pool2.connect(); return { interroger: (s, v) => (v?.length ? c.query(s, v) : c.query(s)), liberer: (x) => c.release(x ? true : undefined) }; };
    try {
      const acces2 = pb.creerAccesBase({ ouvrirConnexion: ouvrir2 });
      const nav = { voie: 'navigateur', utilisateur: 'lea@exemple.fr' };
      const compte = () => adminCourrier("select count(*) filter (where archive_le is null) || '/' || count(*) from public.preferences_personnes where espace_id = 'esp-a' and utilisateur = 'lea@exemple.fr' and genre = 'vue' and type_liste = 'concurrence' and cle = 'x'");
      for (let tour = 1; tour <= 4; tour += 1) {
        // Le premier appel garde sa transaction ouverte 0,3 s après avoir écrit : le second arrive pendant ce temps et doit ATTENDRE le verrou, pas se heurter à l'unicité.
        const un = acces2.dansTransaction(await configuration(), nav, false, async (cx) => {
          await cx.interroger('select public.enregistrer_preference_personne($1, $2, $3, $4::jsonb)', ['vue', 'concurrence', 'x', JSON.stringify({ qui: `un-${tour}` })]);
          await cx.interroger('select pg_sleep(0.3)');
        });
        await new Promise((ok) => setTimeout(ok, 100));
        const deux = acces2.dansTransaction(await configuration(), nav, false, (cx) => cx.interroger('select public.enregistrer_preference_personne($1, $2, $3, $4::jsonb)', ['vue', 'concurrence', 'x', JSON.stringify({ qui: `deux-${tour}` })]));
        const issues = await Promise.allSettled([un, deux]);
        assert.deepEqual(issues.map((i) => i.status), ['fulfilled', 'fulfilled'], JSON.stringify(issues.map((i) => i.reason?.message)));
        assert.equal(compte().split('/')[0], '1', `tour ${tour} : une seule ligne active`);
        assert.equal(compte().split('/')[1], String(tour * 2), `tour ${tour} : rien n'est effacé (une ligne de plus par appel)`);
        const l = await appel('POST', '/rest/v1/rpc/lister_preferences_personnes', NAV('lea'), { p_type_liste: 'concurrence' });
        assert.equal(l.json.length, 1);
        assert.equal(l.json[0].contenu.qui, `deux-${tour}`, 'le dernier gagne');
      }
    } finally { await pool2.end(); }
    await propre();
  });
  // ———————————————— Essai à blanc (décision de Jérôme du 04/12/2026) : contre la VRAIE base. À blanc ne laisse AUCUNE ligne, dans AUCUNE table ; refus sans le champ du secret ;
  // refus pour chaque identité interdite. « jerome@exemple.fr » (jeton « jerome ») est l'adresse inventée qui joue le compte de Jérôme.
  let champABlanc = true;   // le champ `essai_a_blanc` du secret : présent (maison d'essai) ou absent (la vraie maison)
  const configurationAB = async () => pb.validerConfiguration(JSON.stringify({ instance: 'projet-essai:europe-west9:base', base: 'plan', utilisateur: 'porte_fn', mot_de_passe: 'x', espace, bucket: 'reserve-essai', cle_liens: 'k'.repeat(48), origines: [], ...(champABlanc ? { essai_a_blanc: true } : {}) }));
  const COMPTES_AB = ['jerome@exemple.fr'];
  const achatsAB = ab.creerServiceAchatsBase({ lireConfiguration: configurationAB, ouvrirConnexion: ouvrir, estCompteAutorise: async () => true, comptesEssai: COMPTES_AB });
  const actionsAB = ca.creerServiceCourrierActions({ lireConfiguration: configurationAB, ouvrirConnexion: ouvrir2, lireModulesActifs: async () => MODULES_C3, stockage: stockage4, comptesEssaiABlanc: COMPTES_AB });
  const gestionnaireAB = () => pb.creerGestionnaireBasePorte({
    serviceAchats: achatsAB, serviceCourrier: actionsAB, lireConfiguration: configurationAB, lireCleN8n: async () => cleN8n,
    verifierJeton: async (j) => ({ email: `${j}@exemple.fr`, email_verified: true, role: 'authenticated', espace_base: espace }),
    estCompteAutorise: async (e) => !comptesRefuses.has(e), ouvrirConnexion: ouvrir, stockage: {}, originesParDefaut: () => [], comptesEssaiABlanc: COMPTES_AB,
  });
  const AB = { 'X-Porte-Essai-A-Blanc': 'true' };
  // L'EMPREINTE de toute la base : le nombre de lignes de CHAQUE table du schéma public (journal compris), lu par le compte propriétaire (aucune sécurité par ligne ne le gêne).
  const empreinte = () => adminCourrier("select string_agg(c.relname || '=' || (xpath('/row/n/text()', query_to_xml(format('select count(*) as n from public.%I', c.relname), false, true, '')))[1]::text, ',' order by c.relname) "
    + "from pg_class c join pg_namespace n on n.oid = c.relnamespace where n.nspname = 'public' and c.relkind in ('r', 'p')");
  const dernierJournalEB = () => Number(adminCourrier('select coalesce(max(id), 0) from public.journal_modifications'));
  const avecPorteAB = async (fn) => { const espaceAvant = espace; espace = 'esp-a'; g = gestionnaireAB(); try { await fn(); } finally { g = fabriquerGestionnaire(); champABlanc = true; espace = espaceAvant; } };

  await verifier("EB-R1 à blanc (compte de Jérôme, maison ouverte) : creer_chantier répond { ok, chantier_id, a_blanc: true } et ne laisse AUCUNE ligne dans AUCUNE table ; le même appel sans l'en-tête écrit vraiment ; le compteur du journal a avancé malgré le rollback (trou de numérotation)", async () => {
    await avecPorteAB(async () => {
      const avant = empreinte();
      assert.ok(avant.includes('chantiers=') && avant.includes('journal_modifications='), 'l\'empreinte couvre bien les tables');
      const j0 = dernierJournalEB();
      const r = await appel('POST', '/action/creer_chantier', { ...NAV('jerome'), ...AB }, { nom: 'Chantier à blanc EB', budget_ht: 100 });
      assert.equal(r.statut, 200, JSON.stringify(r.json));
      assert.equal(r.json.ok, true);
      assert.equal(r.json.a_blanc, true);
      assert.match(String(r.json.chantier_id), /^[0-9a-f-]{36}$/, 'la base a bien fait le travail (elle rend l\'identifiant créé)');
      assert.equal(r.entetes['X-Porte-Essai-A-Blanc'], 'true');
      assert.equal(empreinte(), avant, 'aucune ligne de plus, dans aucune table');
      assert.equal(adminCourrier(`select count(*) from public.chantiers where id = '${r.json.chantier_id}' or nom = 'Chantier à blanc EB'`), '0');
      assert.equal(dernierJournalEB(), j0, 'aucune ligne de journal');
      await propre();
      // Le même appel SANS l'en-tête : il écrit (preuve que l'essai à blanc exerçait bien la vraie action).
      const v = await appel('POST', '/action/creer_chantier', NAV('jerome'), { nom: 'Chantier à blanc EB', budget_ht: 100 });
      assert.equal(v.statut, 200, JSON.stringify(v.json));
      assert.equal(v.json.a_blanc, undefined);
      assert.equal(adminCourrier(`select count(*) from public.chantiers where id = '${v.json.chantier_id}'`), '1');
      assert.notEqual(empreinte(), avant);
      // Limite connue (notée dans la PR) : les compteurs « generated always as identity » ne reviennent pas en arrière : la première vraie ligne du journal saute les numéros pris à blanc.
      const premier = Number(adminCourrier(`select min(id) from public.journal_modifications where id > ${j0}`));
      assert.ok(premier > j0 + 1, `trou de numérotation attendu après ${j0}, premier numéro réel : ${premier}`);
    });
    await propre();
  });
  await verifier('EB-R2 à blanc : une MODIFICATION ne change rien non plus (modifier_chantier : le nom reste), et une action refusée par la base à blanc rend le même refus', async () => {
    await avecPorteAB(async () => {
      const id = adminCourrier("select id from public.chantiers where nom = 'Chantier à blanc EB' and espace_id = 'esp-a' limit 1");
      const avant = empreinte();
      const etat = () => adminCourrier(`select nom || '/' || modifie_le from public.chantiers where id = '${id}'`);
      const e0 = etat();
      const r = await appel('POST', '/action/modifier_chantier', { ...NAV('jerome'), ...AB }, { id, champs: { nom: 'Renommé à blanc' } });
      assert.equal(r.statut, 200, JSON.stringify(r.json));
      assert.equal(r.json.a_blanc, true);
      assert.equal(etat(), e0);
      assert.equal(empreinte(), avant);
      const absent = await appel('POST', '/action/modifier_chantier', { ...NAV('jerome'), ...AB }, { id: '00000000-0000-4000-8000-0000000000ff', champs: { nom: 'x' } });
      const absentReel = await appel('POST', '/action/modifier_chantier', NAV('jerome'), { id: '00000000-0000-4000-8000-0000000000ff', champs: { nom: 'x' } });
      assert.equal(absent.statut, absentReel.statut);
      assert.equal(absent.json.code, absentReel.json.code);
      assert.equal(empreinte(), avant);
    });
    await propre();
  });
  await verifier('EB-R3 refus SANS le champ du secret (la vraie maison) : 403 essai_a_blanc_refuse pour le compte de Jérôme, aucune ligne, et rien n\'est fait « pour de vrai » à la place', async () => {
    await avecPorteAB(async () => {
      champABlanc = false;
      const avant = empreinte();
      for (const [methode, url, corps] of [['POST', '/action/creer_chantier', { nom: 'Chantier refusé EB' }], ['GET', '/rest/v1/factures?select=id&limit=1', undefined], ['POST', '/rest/v1/rpc/basculer_favori_os', { p_cle: 'eb:1' }]]) {
        const r = await appel(methode, url, { ...NAV('jerome'), ...AB }, corps);
        assert.equal(r.statut, 403, `${methode} ${url} ${JSON.stringify(r.json)}`);
        assert.equal(r.json.code, 'essai_a_blanc_refuse');
        assert.equal(r.entetes['X-Porte-Essai-A-Blanc'], undefined);
      }
      await assert.rejects(achatsAB.executer({ voie: 'navigateur', email: 'jerome@exemple.fr', aBlanc: true }, { action: 'creer_chantier', nom: 'Chantier refusé EB' }), (e) => e.statut === 403 && e.code === 'essai_a_blanc_refuse');
      const acces = pb.creerAccesBase({ ouvrirConnexion: ouvrir, comptesEssaiABlanc: COMPTES_AB });
      await assert.rejects(acces.dansTransaction(await configurationAB(), { voie: 'navigateur', utilisateur: 'jerome@exemple.fr', aBlanc: true }, false, (cx) => cx.interroger('select 1')), (e) => e.statut === 403 && e.code === 'essai_a_blanc_refuse');
      assert.equal(empreinte(), avant);
      assert.equal(adminCourrier("select count(*) from public.chantiers where nom = 'Chantier refusé EB'"), '0');
    });
    await propre();
  });
  await verifier('EB-R4 refus pour CHAQUE identité interdite (maison ouverte) : n8n, éditeur et lecteur d\'un client, compte hors de la maison, les trois voies d\'assistant, les robots ; aucune ligne', async () => {
    await avecPorteAB(async () => {
      const avant = empreinte();
      const corps = { nom: 'Chantier interdit EB' };
      // n8n (clé valide)
      let r = await appel('POST', '/action/creer_chantier', { ...N, ...AB }, corps);
      assert.equal(r.statut, 403, JSON.stringify(r.json)); assert.equal(r.json.code, 'essai_a_blanc_refuse');
      // éditeur d'un client (lea) et lecteur d'un client (max) : des comptes autorisés de la maison, mais pas celui de Jérôme
      for (const compte of ['lea', 'max']) {
        r = await appel('POST', '/action/creer_chantier', { ...NAV(compte), ...AB }, corps);
        assert.equal(r.statut, 403, compte); assert.equal(r.json.code, 'essai_a_blanc_refuse', compte);
        r = await appel('GET', '/rest/v1/factures?select=id&limit=1', { ...NAV(compte), ...AB });
        assert.equal(r.statut, 403, compte); assert.equal(r.json.code, 'essai_a_blanc_refuse', compte);
      }
      // un compte que la maison n'autorise pas : refusé avant même le mode
      comptesRefuses.add('intrus@exemple.fr');
      try {
        r = await appel('POST', '/action/creer_chantier', { ...NAV('intrus'), ...AB }, corps);
        assert.equal(r.statut, 403);
      } finally { comptesRefuses.delete('intrus@exemple.fr'); }
      // les trois voies d'assistant (appel du service comme le fait le serveur MCP), même au nom de Jérôme ; n8n et un client par le service
      for (const appelant of [{ voie: 'assistant', email: 'jerome@exemple.fr' }, { voie: 'assistant_claude', email: 'jerome@exemple.fr' }, { voie: 'assistant_chatgpt', email: 'jerome@exemple.fr' }, { voie: 'n8n' }, { voie: 'navigateur', email: 'lea@exemple.fr' }]) {
        await assert.rejects(achatsAB.executer({ ...appelant, aBlanc: true }, { action: 'creer_chantier', ...corps }), (e) => e.statut === 403 && e.code === 'essai_a_blanc_refuse', JSON.stringify(appelant));
      }
      // au plus bas : chaque voie qui n'est pas « écran + Jérôme » est refusée par dansTransaction, avant d'ouvrir la base
      const acces = pb.creerAccesBase({ ouvrirConnexion: ouvrir, comptesEssaiABlanc: COMPTES_AB });
      for (const appelant of [{ voie: 'n8n', utilisateur: 'n8n' }, { voie: 'assistant', utilisateur: 'jerome@exemple.fr' }, { voie: 'assistant_claude', utilisateur: 'jerome@exemple.fr' }, { voie: 'assistant_chatgpt', utilisateur: 'jerome@exemple.fr' },
        { voie: 'robot_courrier', utilisateur: pb.UTILISATEUR_ROBOT_COURRIER }, { voie: 'robot_lecture', utilisateur: pb.UTILISATEUR_ROBOT_LECTURE }, { voie: 'navigateur', utilisateur: 'lea@exemple.fr' }, { voie: 'navigateur', utilisateur: 'max@exemple.fr' }]) {
        await assert.rejects(acces.dansTransaction(await configurationAB(), { ...appelant, aBlanc: true }, false, (cx) => cx.interroger('select 1')), (e) => e.statut === 403 && e.code === 'essai_a_blanc_refuse', JSON.stringify(appelant));
      }
      // Courrier : un client par le service ; les actions refusées à blanc par la porte (annuaire)
      await assert.rejects(actionsAB.executer({ voie: 'navigateur', email: 'lea@exemple.fr', aBlanc: true }, { action: 'courrier_exporter' }), (e) => e.statut === 403 && e.code === 'essai_a_blanc_refuse');
      r = await appel('POST', '/action/chercher_entreprise', { ...NAV('jerome'), ...AB }, { numero: '123456789' });
      assert.equal(r.statut, 400); assert.equal(r.json.code, 'essai_a_blanc_impossible');
      // en-tête mal écrit : 400, rien n'est fait
      r = await appel('POST', '/action/creer_chantier', { ...NAV('jerome'), 'X-Porte-Essai-A-Blanc': 'oui' }, corps);
      assert.equal(r.statut, 400); assert.equal(r.json.code, 'essai_a_blanc_invalide');
      assert.equal(empreinte(), avant);
      assert.equal(adminCourrier("select count(*) from public.chantiers where nom = 'Chantier interdit EB'"), '0');
    });
    await propre();
  });
  await verifier('EB-R5 à blanc : lecture d\'une table et fonction de la base (préférence enregistrée puis annulée) ; rôle, espace et personne posés comme pour un vrai appel ; la connexion revient propre', async () => {
    await avecPorteAB(async () => {
      const avant = empreinte();
      const l = await appel('GET', '/rest/v1/chantiers?select=id,nom&limit=5', { ...NAV('jerome'), ...AB });
      assert.equal(l.statut, 200, JSON.stringify(l.json));
      assert.ok(Array.isArray(l.json) && l.json.length >= 1);
      assert.equal(l.entetes['X-Porte-Essai-A-Blanc'], 'true');
      const p = await appel('POST', '/rest/v1/rpc/enregistrer_preference_personne', { ...NAV('jerome'), ...AB }, { p_genre: 'vue', p_type_liste: 'essai_a_blanc', p_cle: 'x', p_contenu: { a: 1 } });
      assert.equal(p.statut, 200, JSON.stringify(p.json));
      assert.equal(adminCourrier("select count(*) from public.preferences_personnes where type_liste = 'essai_a_blanc'"), '0');
      const acces = pb.creerAccesBase({ ouvrirConnexion: ouvrir, comptesEssaiABlanc: COMPTES_AB });
      const x = await acces.dansTransaction(await configurationAB(), { voie: 'navigateur', utilisateur: 'jerome@exemple.fr', aBlanc: true }, false, async (cx) => (await cx.interroger(
        "select current_user as u, current_setting('app.espace_id') as e, current_setting('app.utilisateur') as q, current_setting('app.par_ou') as p")).rows[0]);
      assert.deepEqual(x, { u: 'porte', e: 'esp-a', q: 'jerome@exemple.fr', p: 'ecran' });
      assert.equal(empreinte(), avant);
    });
    await propre();
  });
  await verifier('EB-R6 Courrier à blanc : trier une pièce « Facture » répond comme un vrai tri (rangement réussi) mais ne laisse ni tri, ni scan, ni fiche, ni FICHIER recopié ; le vrai tri marche ensuite', async () => {
    await avecPorteAB(async () => {
      const piece = await deposer4('EB facture à blanc', 901);   // le dépôt est fait pour de vrai, par le robot (préparation de l'essai)
      const avant = empreinte();
      const fichiersAvant = [...fichiersCourrier.keys()].sort().join('|');
      const r = await appel('POST', '/action/courrier_trier', { ...NAV('jerome'), ...AB }, { piece_id: piece, etiquette: 'facture' });
      assert.equal(r.statut, 200, JSON.stringify(r.json));
      assert.equal(r.json.a_blanc, true);
      assert.equal(r.json.rangement.ok, true, JSON.stringify(r.json));
      assert.equal(r.json.rangement.texte_court, 'Rangé dans Factures');
      assert.equal(empreinte(), avant, 'ni tri, ni rangement, ni scan, ni fiche, ni journal');
      assert.equal([...fichiersCourrier.keys()].sort().join('|'), fichiersAvant, 'aucun fichier écrit');
      const ref = ids4(piece);
      assert.ok(!fichiersCourrier.has(`reserve-essai/factures/courrier/${ref}`));
      assert.equal(adminCourrier(`select count(*) from public.courrier_tris where piece_id = '${piece}'`), '0');
      // le vrai tri, ensuite : la pièce n'a pas été « consommée » par l'essai
      const v = await appel('POST', '/action/courrier_trier', NAV('jerome'), { piece_id: piece, etiquette: 'facture' });
      assert.equal(v.statut, 200, JSON.stringify(v.json));
      assert.equal(v.json.a_blanc, undefined);
      assert.equal(v.json.rangement.ok, true);
      assert.ok(fichiersCourrier.has(`reserve-essai/factures/courrier/${ref}`));
      assert.equal(adminCourrier(`select count(*) from public.courrier_tris where piece_id = '${piece}'`), '1');
    });
    await propre();
  });
  await verifier('EB-R7 à blanc : un contrôle DIFFÉRÉ de la base (contrainte « initially deferred », vérifiée d\'habitude au commit) est joué avant le rollback : même refus que le vrai appel ; sans faute, l\'essai passe et ne laisse rien', async () => {
    // Un schéma d'essai À PART (hors du schéma public, donc hors de l'empreinte), créé par le compte propriétaire : une clé étrangère différée.
    adminCourrier("create schema essai_eb; create table essai_eb.parents (id int primary key); create table essai_eb.enfants (id int primary key, parent_id int references essai_eb.parents (id) deferrable initially deferred); "
      + 'grant usage on schema essai_eb to porte; grant select, insert on essai_eb.parents, essai_eb.enfants to porte');
    const acces = pb.creerAccesBase({ ouvrirConnexion: ouvrir, comptesEssaiABlanc: COMPTES_AB });
    const jerome = { voie: 'navigateur', utilisateur: 'jerome@exemple.fr' };
    const orphelin = (cx) => cx.interroger('insert into essai_eb.enfants (id, parent_id) values (1, 99)');   // accepté sur le moment, refusé au contrôle différé
    const avant = empreinte();
    await assert.rejects(acces.dansTransaction(await configurationAB(), jerome, false, orphelin), (e) => e.code === '23503', 'le vrai appel est refusé au commit');
    await assert.rejects(acces.dansTransaction(await configurationAB(), { ...jerome, aBlanc: true }, false, orphelin), (e) => e.code === '23503', 'à blanc : le même refus, avant le rollback');
    const r = await acces.dansTransaction(await configurationAB(), { ...jerome, aBlanc: true }, false, async (cx) => { await cx.interroger('insert into essai_eb.parents (id) values (99)'); await orphelin(cx); return 'fait'; });
    assert.equal(r, 'fait');
    assert.equal(adminCourrier('select (select count(*) from essai_eb.parents) + (select count(*) from essai_eb.enfants)'), '0', 'rien n\'est resté');
    assert.equal(empreinte(), avant);
    await propre();
  });
  await verifier('11 fin : connexion toujours propre', propre);
  // ———————————————— Courrier, classement automatique (071) : une règle active classe la pièce à son arrivée, par la porte de « Valider », contre la vraie base.
  const stockageAuto = {
    ...stockage4,
    async memeContenu(bucket, prefixe, contenu) {
      const noms = [];
      for (const [k] of fichiersAuto) if (k.startsWith(prefixe) && (await stockage4.lire(bucket, k))?.contenu?.equals(contenu)) noms.push(k);
      return noms;
    },
  };
  const fichiersAuto = new Map();
  const ecrire4 = stockageAuto.ecrire;
  stockageAuto.ecrire = async (bucket, nom, contenu, o) => { await ecrire4.call(stockage4, bucket, nom, contenu, o); fichiersAuto.set(nom, true); };
  const evenementsAuto = [];
  let modulesAuto = MODULES_C3;
  const actionsAuto = ca.creerServiceCourrierActions({ lireConfiguration: configuration, ouvrirConnexion: ouvrir2, lireModulesActifs: async () => modulesAuto, stockage: stockageAuto, journal: (e) => evenementsAuto.push(e) });
  const depotAuto = (trierSeul = actionsAuto.trierSeul, journal = (e) => evenementsAuto.push(e)) => cb.creerServiceCourrier({
    ouvrirConnexion: ouvrir, lireConfiguration: configuration, lireModulesActifs: async () => modulesAuto, stockage: stockageAuto, bucket: 'reserve-essai', trierSeul, journal });
  const pdfAuto = (texte) => { const contenu = Buffer.from(`%PDF-1.7 auto ${texte}`); return { nom: `${texte}.pdf`, type: 'application/pdf', contenu, taille: contenu.length }; };
  const deposerSeul = (objet, pieces, service = depotAuto(), plus = {}) => service.deposer('1', courrierEmail({ messageId: `<${objet}@exemple.test>`, objet, pieces, ...plus }));
  const arriver = async (objet, pieces, service, plus) => { const r = await deposerSeul(objet, pieces, service, plus); await r.classer?.(); return r; };
  const etatAuto = (objet) => adminCourrier(`select coalesce(tri_etiquette, '-') || '/' || coalesce(tri_par, '-') || '/' || a_valider || '/' || coalesce(rangement_texte_court, rangement_erreur, '-') from public.v_courrier where objet = '${objet}' order by rang`);
  const compte = (sql) => Number(adminCourrier(sql));
  const regleAuto = async (debut, etiquette) => (await actionsAuto.executer(ecran3, { action: 'courrier_ajouter_regle', debut_objet: debut, etiquette })).regle_id;
  let regleF = null;
  await verifier("C8.1 Facture et BL : rangées dans Achats sans clic, par robot:courrier ; la facture attend la routine de lecture ; le journal dit la règle", async () => {
    regleF = await regleAuto('ZAUTOF', 'facture');
    await regleAuto('ZAUTOB', 'bl');
    await arriver('ZAUTOF 1', [pdfAuto('f1')]);
    await arriver('ZAUTOB 1', [pdfAuto('b1')]);
    assert.equal(etatAuto('ZAUTOF 1'), 'facture/robot:courrier/false/Rangé dans Factures');
    assert.equal(etatAuto('ZAUTOB 1'), 'bl/robot:courrier/false/Rangé comme BL');
    // le scan que la routine de lecture cherche (courriel:courrier, fiche à valider, pas encore lu)
    assert.equal(compte("select count(*) from public.factures_scans s join public.courrier_pieces p on s.source_ref = p.courriel_id || '/' || p.id join public.courrier_courriels c on c.id = p.courriel_id where c.objet = 'ZAUTOF 1' and s.source_nom = 'courriel:courrier' and s.facture_id is not null"), 1);
    assert.equal(adminCourrier(`select distinct t.par_ou from public.courrier_tris t where t.regle_id = '${regleF}'`), 'robot:courrier');
    assert.equal(compte(`select count(*) from public.journal_modifications where table_nom = 'courrier_tris' and qui = 'robot:courrier' and apres ->> 'regle_id' = '${regleF}'`), 1);
    assert.ok(evenementsAuto.some((e) => e.action === 'courrier_tri_automatique' && e.statut === 'ok' && e.regle_id === regleF));
    await propre();
  });
  await verifier("C8.2 autre étiquette active : triée seule ; étiquette inactive (module éteint) : reste à valider, sans tri", async () => {
    await regleAuto('ZAUTOS', 'sans_suite');
    await arriver('ZAUTOS 1', [pdfAuto('s1')]);
    assert.equal(etatAuto('ZAUTOS 1'), 'sans_suite/robot:courrier/false/-');
    modulesAuto = ['courrier'];
    try { await arriver('ZAUTOF 2', [pdfAuto('f2')]); } finally { modulesAuto = MODULES_C3; }
    assert.equal(etatAuto('ZAUTOF 2'), '-/-/true/-');
    await propre();
  });
  await verifier("C8.3 non PDF vers Factures, pièce non gardée, rangement en échec : à valider avec la raison ; une panne du classement ne fait jamais rater le dépôt", async () => {
    const png = Buffer.from('image inventée');
    await arriver('ZAUTOF png', [{ nom: 'photo.png', type: 'image/png', contenu: png, taille: png.length }]);
    assert.match(etatAuto('ZAUTOF png'), /^facture\/robot:courrier\/true\/Seuls les PDF/);
    await arriver('ZAUTOB png', [{ nom: 'bl.png', type: 'image/png', contenu: png, taille: png.length }]);
    assert.match(etatAuto('ZAUTOB png'), /^bl\/robot:courrier\/true\/Seuls les PDF/);
    await arriver('ZAUTOF deux', [pdfAuto('d1'), pdfAuto('d2')]);
    assert.deepEqual(etatAuto('ZAUTOF deux').split('\n'), Array(2).fill('facture/robot:courrier/false/Rangé dans Factures'));
    await arriver('ZAUTOS zip', [{ nom: 'a.zip', type: 'application/zip', contenu: png, taille: png.length }]);
    assert.equal(etatAuto('ZAUTOS zip'), '-/-/true/-');
    assert.equal(adminCourrier("select raison_non_gardee from public.v_courrier where objet = 'ZAUTOS zip'"), 'type_refuse');
    const casse = ca.creerServiceCourrierActions({ lireConfiguration: configuration, ouvrirConnexion: ouvrir2, lireModulesActifs: async () => modulesAuto, stockage: stockageVide });
    await arriver('ZAUTOF vide', [pdfAuto('f3')], depotAuto(casse.trierSeul));
    assert.match(etatAuto('ZAUTOF vide'), /^facture\/robot:courrier\/true\/.*introuvable/);
    const r = await arriver('ZAUTOF panne', [pdfAuto('f4')], depotAuto(async () => { throw Object.assign(new Error('détail secret'), { code: 'XX000' }); }));
    assert.equal(r.deja, false);
    assert.equal(etatAuto('ZAUTOF panne'), '-/-/true/-');
    assert.ok(evenementsAuto.some((e) => e.statut === 'erreur' && e.code === 'XX000') && !JSON.stringify(evenementsAuto).includes('secret'));
    await propre();
  });
  await verifier("C8.4 le bilan de la règle ne compte AUCUN tri automatique (la base impose juste = vrai : la vue les écarte) ; un tri à la main compte ; l'export dit « automatique »", async () => {
    const bilan = () => adminCourrier(`select nb_triees || '/' || nb_justes from public.v_courrier_regles_etat where regle_id = '${regleF}'`);
    assert.equal(bilan(), '0/0');
    assert.equal(adminCourrier(`select bool_and(juste)::text from public.courrier_tris where regle_id = '${regleF}'`), 'true');
    const echec = pieceDe('ZAUTOF png');
    const tri = adminCourrier(`select tri_id from public.v_courrier where piece_id = '${echec}'`);
    await actionsAuto.executer(ecran3, { action: 'courrier_trier', piece_id: echec, etiquette: 'sans_suite', tri_vu: tri });
    assert.equal(bilan(), '1/0');
    const x = await actionsAuto.executer(ecran3, { action: 'courrier_exporter' });
    assert.equal(x.pieces.find((p) => p.objet === 'ZAUTOF 1').justesse, 'automatique');
    await propre();
  });
  await verifier("C8.5 une pièce déjà arrivée n'est jamais reclassée : ni à l'ajout d'une règle (recalcul), ni par le dépôt rejoué, ni par le robot après 15 minutes (cadenas de la base)", async () => {
    await arriver('ZAUTOV vieux', [pdfAuto('v1')]);
    const regle = await regleAuto('ZAUTOV', 'facture');
    assert.equal(adminCourrier("select proposition || '/' || coalesce(tri_id::text, '-') from public.v_courrier where objet = 'ZAUTOV vieux'"), 'facture/-');
    assert.equal((await arriver('ZAUTOV vieux', [pdfAuto('v1')])).deja, true);
    assert.equal(etatAuto('ZAUTOV vieux'), '-/-/true/-');
    const piece = pieceDe('ZAUTOV vieux');
    adminCourrier(`alter table public.courrier_pieces disable trigger user; update public.courrier_pieces set cree_le = now() - interval '1 hour' where id = '${piece}'; alter table public.courrier_pieces enable trigger user`);
    await assert.rejects(actionsAuto.trierSeul(await configuration(), { piece_id: piece, etiquette: 'facture', regle_id: regle }, MODULES_C3), (e) => e.detail === 'tri_automatique_refuse');
    assert.equal(etatAuto('ZAUTOV vieux'), '-/-/true/-');
    await propre();
  });
  await verifier("C8.6 le même e-mail relevé deux fois ne range pas deux fois ; le même fichier déjà dans Achats : pas de seconde fiche", async () => {
    const avant = compte("select count(*) from public.factures_scans");
    assert.equal((await arriver('ZAUTOF 1', [pdfAuto('f1')])).deja, true);
    assert.equal(compte("select count(*) from public.factures_scans"), avant);
    await arriver('ZAUTOF bis', [pdfAuto('f1')]);
    assert.equal(etatAuto('ZAUTOF bis'), 'facture/robot:courrier/false/Rangé dans Factures');
    assert.equal(compte("select count(*) from public.factures_scans"), avant);
    await propre();
  });
  await verifier("C8.7 cadenas : robot_courrier n'a toujours aucun droit de trier ni de ranger ; la voie courrier_auto ne peut ni trier hors proposition, ni re-trier, ni ranger le tri d'une personne ; elle n'est pas une voie de /action", async () => {
    const acces = pb.creerAccesBase({ ouvrirConnexion: ouvrir });
    const robot = { voie: 'robot_courrier', utilisateur: pb.UTILISATEUR_ROBOT_COURRIER };
    const auto = { voie: 'courrier_auto', utilisateur: pb.UTILISATEUR_ROBOT_COURRIER };
    for (const sql of ['select 1 from public.courrier_tris limit 1', 'insert into public.courrier_tris default values', 'insert into public.courrier_rangements default values']) {
      await assert.rejects(acces.dansTransaction(await configuration(), robot, false, (cx) => cx.interroger(sql)), (e) => e.code === '42501', sql);
    }
    const libre = pieceDe('ZAUTOF 2');
    const trierBrut = (etiquette, colonnes) => acces.dansTransaction(cfg, auto, false, (cx) => cx.interroger(
      `insert into public.courrier_tris (courriel_id, piece_id, etiquette, proposition_id, etiquette_proposee, regle_id, juste) select x.courriel_id, x.piece_id, '${etiquette}', x.id, x.proposition, x.regle_id, ${colonnes} from public.courrier_propositions x where x.piece_id = '${libre}' order by x.ordre desc limit 1`));
    const cfg = await configuration();
    await assert.rejects(trierBrut('sans_suite', 'false'), (e) => e.detail === 'tri_automatique_refuse');
    const deja = pieceDe('ZAUTOS 1');
    await assert.rejects(acces.dansTransaction(cfg, auto, false, (cx) => cx.interroger(
      `insert into public.courrier_tris (courriel_id, piece_id, etiquette, proposition_id, etiquette_proposee, regle_id, juste) select courriel_id, piece_id, etiquette, proposition_id, etiquette_proposee, regle_id, juste from public.courrier_tris where piece_id = '${deja}'`)), (e) => e.detail === 'tri_automatique_refuse');
    const humain = adminCourrier(`select tri_id from public.v_courrier where piece_id = '${pieceDe('ZAUTOF png')}'`);
    await assert.rejects(acces.dansTransaction(cfg, auto, false, (cx) => cx.interroger(
      `insert into public.courrier_rangements (tri_id, geste, cible_module, erreur) values ('${humain}', 'range', 'achats', 'essai')`)), (e) => e.detail === 'tri_automatique_refuse');
    await assert.rejects(actionsAuto.executer({ voie: 'courrier_auto', email: 'lea@exemple.fr' }, { action: 'courrier_trier', piece_id: libre, etiquette: 'facture' }), (e) => e.code === 'voie_refusee');
    await propre();
  });

  await verifier("C8.8 authentification échouée : jamais classée seule, quelle que soit l'étiquette", async () => {
    for (const objet of ['ZAUTOF auth', 'ZAUTOS auth']) {
      const r = await deposerSeul(objet, [pdfAuto(objet)], undefined, { authentification: 'echouee' });
      assert.equal(r.classer, undefined);
      assert.equal(etatAuto(objet), '-/-/true/-');
    }
    await propre();
  });
  await verifier("C8.9 plafond par jour, compté sous verrou : deux classements au même instant pour une seule place, un seul rangé, l'autre à valider avec la raison", async () => {
    const duJour = compte("select count(*) from public.courrier_rangements where cree_par = 'robot:courrier' and erreur is null and cree_le >= date_trunc('day', now() at time zone 'Europe/Paris') at time zone 'Europe/Paris'");
    const borne = ca.creerServiceCourrierActions({ lireConfiguration: configuration, ouvrirConnexion: ouvrir2, lireModulesActifs: async () => modulesAuto, stockage: stockageAuto, plafondAuto: duJour + 1 });
    const a = await deposerSeul('ZAUTOF plafond a', [pdfAuto('pa')], depotAuto(borne.trierSeul));
    const b = await deposerSeul('ZAUTOF plafond b', [pdfAuto('pb')], depotAuto(borne.trierSeul));
    await Promise.all([a.classer(), b.classer()]);
    const etats = [etatAuto('ZAUTOF plafond a'), etatAuto('ZAUTOF plafond b')].sort();
    assert.equal(etats.filter((x) => x === 'facture/robot:courrier/false/Rangé dans Factures').length, 1, etats.join(' | '));
    assert.equal(etats.filter((x) => /true\/Plafond des classements automatiques/.test(x)).length, 1, etats.join(' | '));
    await propre();
  });
  await verifier("C8.10 cadenas : un tri « juste = vrai » est refusé pour une règle retirée, une pièce non gardée ou une authentification échouée ; le témoin intact passe", async () => {
    const acces = pb.creerAccesBase({ ouvrirConnexion: ouvrir });
    const cfg = await configuration();
    const brut = (piece) => acces.dansTransaction(cfg, { voie: 'courrier_auto', utilisateur: pb.UTILISATEUR_ROBOT_COURRIER }, false, (cx) => cx.interroger(
      `insert into public.courrier_tris (courriel_id, piece_id, etiquette, proposition_id, etiquette_proposee, regle_id, juste) select x.courriel_id, x.piece_id, x.proposition, x.id, x.proposition, x.regle_id, true from public.courrier_propositions x where x.piece_id = '${piece}' order by x.ordre desc limit 1`));
    const regle = await regleAuto('ZAUTOR', 'sans_suite');
    const neuve = async (objet) => { await deposerSeul(objet, [pdfAuto(objet)]); return pieceDe(objet); };
    const sansDeclencheurs = (table, sql) => adminCourrier(`alter table public.${table} disable trigger user; ${sql}; alter table public.${table} enable trigger user`);
    const nonGardee = await neuve('ZAUTOR non gardee');
    sansDeclencheurs('courrier_pieces', `update public.courrier_pieces set raison_non_gardee = 'type_refuse', fichier_path = null where id = '${nonGardee}'`);
    const echouee = await neuve('ZAUTOR auth');
    sansDeclencheurs('courrier_courriels', "update public.courrier_courriels set authentification = 'echouee' where objet = 'ZAUTOR auth'");
    for (const piece of [nonGardee, echouee]) await assert.rejects(brut(piece), (e) => e.detail === 'tri_automatique_refuse');
    await brut(await neuve('ZAUTOR temoin'));
    const retiree = await neuve('ZAUTOR retiree');
    await acces.dansTransaction(cfg, { voie: 'navigateur', utilisateur: 'lea@exemple.fr' }, false, (cx) => cx.interroger(
      `insert into public.courrier_regles_journal (regle_id, geste) values ('${regle}', 'retiree')`));
    await assert.rejects(brut(retiree), (e) => e.detail === 'tri_automatique_refuse');
    await propre();
  });

  await verifier("C8.11 expéditeur inconnu : jamais classé seul ; un « Sans suite » à la main n'autorise pas ; un vrai classement à la main autorise l'adresse exacte, sans la casse, jamais le domaine", async () => {
    const de = (adresse) => ({ expediteurBrut: adresse });
    const arrive = async (objet, adresse) => { await arriver(objet, [pdfAuto(objet)], undefined, de(adresse)); return etatAuto(objet); };
    const inconnu = (objet) => compte(`select count(*) from public.v_courrier_expediteurs_inconnus where piece_id = '${pieceDe(objet)}'`);
    const aLaMain = (objet, etiquette) => actionsAuto.executer(ecran3, { action: 'courrier_trier', piece_id: pieceDe(objet), etiquette });
    assert.equal(await arrive('ZAUTOF neuf 1', 'Neuf <nouveau@fournisseur.test>'), '-/-/true/-');
    assert.equal(inconnu('ZAUTOF neuf 1'), 1);
    await aLaMain('ZAUTOF neuf 1', 'sans_suite');
    assert.equal(await arrive('ZAUTOF neuf 2', 'nouveau@fournisseur.test'), '-/-/true/-');
    await aLaMain('ZAUTOF neuf 2', 'facture');
    assert.equal(await arrive('ZAUTOF neuf 3', '"Autre nom" <NOUVEAU@Fournisseur.test>'), 'facture/robot:courrier/false/Rangé dans Factures');
    assert.equal(await arrive('ZAUTOF neuf 4', 'autre@fournisseur.test'), '-/-/true/-');
    assert.equal(await arrive('ZAUTOF neuf 5', '"nouveau@fournisseur.test" <pirate@ailleurs.test>'), '-/-/true/-');
    assert.equal(await arrive('ZAUTOF neuf 6', 'nouveau@fournisseur.test, pirate@ailleurs.test'), '-/-/true/-');
    const cfg = await configuration();
    const acces = pb.creerAccesBase({ ouvrirConnexion: ouvrir });
    await assert.rejects(acces.dansTransaction(cfg, { voie: 'courrier_auto', utilisateur: pb.UTILISATEUR_ROBOT_COURRIER }, false, (cx) => cx.interroger(
      `insert into public.courrier_tris (courriel_id, piece_id, etiquette, proposition_id, etiquette_proposee, regle_id, juste) select x.courriel_id, x.piece_id, x.proposition, x.id, x.proposition, x.regle_id, true from public.courrier_propositions x where x.piece_id = '${pieceDe('ZAUTOF neuf 4')}' order by x.ordre desc limit 1`)), (e) => e.detail === 'tri_automatique_refuse');
    await propre();
  });

  // Moteur de règles, PR R0 (migration 088) : le réglage de l'IA, par le service du serveur sur une vraie base (rôle porte, sécurité par ligne, cadenas de la base).
  await verifier('R0 : réglage de l\'IA : manuel par défaut, auto par une personne à l\'écran, un assistant baisse mais ne monte pas, n8n lit sans écrire, journal par où', async () => {
    const rg = await import(pathToFileURL(path.join(RACINE_DEPOT, 'functions/src/base/regles-ia.js')));
    const serviceRegles = rg.creerServiceRegles({ lireConfiguration: configuration, ouvrirConnexion: ouvrir });
    espace = 'esp-a';
    const f = adminCourrier("select set_config('app.espace_id', 'esp-a', false), set_config('app.utilisateur', 'alice@exemple.test', false); insert into public.fournisseurs (nom) values ('Fournisseur R0') returning id").split('\n').find((l) => /^[0-9a-f]{8}-[0-9a-f-]{27}$/.test(l));
    assert.ok(f, 'fournisseur créé');
    const ecran = { voie: 'navigateur', email: 'lea@exemple.fr' };
    const arg = { module: 'achatsfactures', cible_type: 'fournisseur', cible_cle: f, case_code: 'agence' };
    const lu = async (voie = ecran) => (await serviceRegles.lire(voie, { module: arg.module, cible_type: arg.cible_type, cible_cle: f })).reglages.find((l) => l.case_code === 'agence');
    assert.equal((await lu()).mode, 'manuel');
    await serviceRegles.regler(ecran, { ...arg, mode: 'auto', mode_attendu: 'manuel' });
    const apres = await lu();
    assert.equal(apres.mode, 'auto');
    assert.equal(apres.cree_par, 'lea@exemple.fr');
    assert.equal(apres.par_ou, 'ecran');
    await assert.rejects(serviceRegles.regler({ voie: 'assistant', email: 'lea@exemple.fr', profil: 'complet' }, { ...arg, mode: 'auto', mode_attendu: 'manuel' }));
    await serviceRegles.regler({ voie: 'assistant', email: 'lea@exemple.fr', profil: 'complet' }, { ...arg, mode: 'manuel', mode_attendu: 'auto' });
    assert.equal((await lu()).par_ou, 'assistant');
    await assert.rejects(serviceRegles.regler({ voie: 'n8n', email: 'n8n' }, { ...arg, mode: 'sans_ia', mode_attendu: 'manuel' }));
    assert.equal((await lu({ voie: 'n8n', email: 'n8n' })).mode, 'manuel');
    await assert.rejects(serviceRegles.regler(ecran, { ...arg, mode: 'auto', mode_attendu: 'auto' }), (e) => e.code === 'a_change');
    espace = 'esp-b';
    assert.equal((await serviceRegles.lire(ecran, { module: arg.module, cible_type: arg.cible_type })).reglages.length, 0, 'un autre espace ne voit rien');
    espace = 'esp-a';
    await propre();
  });

  // Moteur de règles, PR R1 (migration 104) : l'état d'une facture d'après ses cases, sur une vraie base (rôle porte, sécurité par ligne, cadenas de la base).
  await verifier('R1 : rattrapage par la voie du robot des règles, chantier choisi = réponse « Où » (AF1), « a changé », agence par l\'acceptation, etatAffiche = la vue, n8n sans droit, ordre en bloc essai (lecture seule) puis réel puis annulé', async () => {
    const rc = await import(pathToFileURL(path.join(RACINE_DEPOT, 'functions/src/base/regles-ia-cases.js')));
    const rb = await import(pathToFileURL(path.join(RACINE_DEPOT, 'functions/src/base/regles-ia-bloc.js')));
    const ca = await import(pathToFileURL(path.join(RACINE_DEPOT, 'functions/src/base/cases-arrivee.js')));
    const ei = await import(pathToFileURL(path.join(RACINE_DEPOT, 'js/modules/achatsfactures/etat-ia.js')));
    espace = 'esp-a';
    const acces = pb.creerAccesBase({ ouvrirConnexion: ouvrir });
    const cases = rc.creerServiceReglesCases({ lireConfiguration: configuration, ouvrirConnexion: ouvrir });
    const uuid = (t) => t.split('\n').find((l) => /^[0-9a-f]{8}-[0-9a-f-]{27}$/.test(l));
    const f = uuid(adminCourrier("select set_config('app.espace_id', 'esp-a', false), set_config('app.utilisateur', 'n8n', false); set role robot_reflets; insert into public.factures (fournisseur, numero, montant_ht, montant_tva, montant_ttc) values ('Fournisseur R1', 'R1-PORTE', 100, 20, 120) returning id"));
    assert.ok(f, 'facture créée par le robot de n8n, sans case');
    assert.equal(adminCourrier(`select count(*) from public.propositions_ia where objet_cle = '${f}'`), '0');
    // La passe de rattrapage de la routine de lecture (même requête, même voie).
    const rattraper = async () => acces.dansTransaction(await configuration(), { voie: 'robot_regles', utilisateur: pb.UTILISATEUR_ROBOT_REGLES }, false, async (cx) => Number((await cx.interroger(ca.SQL_RATTRAPER_CASES, [200])).rows[0].n));
    assert.ok((await rattraper()) >= 1);
    assert.equal(adminCourrier(`select count(*) || '/' || min(par_ou) || '/' || min(cree_par) || '/' || min(declencheur) from public.propositions_ia where objet_cle = '${f}'`), '2/robot:regles/robot:regles/rattrapage');
    const ecran = { voie: 'navigateur', email: 'personne1@exemple.fr' };
    const lireEtat = async (id = f) => acces.dansTransaction(await configuration(), { voie: 'navigateur', utilisateur: 'personne1@exemple.fr' }, true, async (cx) => (await cx.interroger(
      'select statut, cases_attendues, cases_decidees, marquee_traitee from public.factures_etat_ia where facture_id = $1', [id])).rows[0]);
    assert.equal(ei.etatAffiche(await lireEtat()), 'À traiter');
    const vue = { valeur_affichee: null, proposition_attendue: null, pause_attendue: null };
    await cases.validerCases(ecran, { facture_id: f, cases: [{ case_code: 'chantier', valeur: idA, ...vue }] });
    assert.equal(ei.etatAffiche(await lireEtat()), 'En cours');
    assert.equal(adminCourrier(`select reponse || '/' || chantier_id || '/' || origine || '/' || cree_par || '/' || par_ou from public.affectations_achats where facture_id = '${f}' and question = 'ou' and niveau = 'facture'`),
      `chantier/${idA}/personne/personne1@exemple.fr/ecran`, 'le chantier choisi est la réponse « Où » de la facture (une seule vérité)');
    assert.equal(adminCourrier(`select count(*) from public.validations_ia v join public.propositions_ia p on p.id = v.proposition_id where p.objet_cle = '${f}'`), '0', 'sans proposition : rien à juger');
    const avant = adminCourrier(`select count(*) from public.affectations_achats where facture_id = '${f}'`);
    await assert.rejects(cases.validerCases(ecran, { facture_id: f, cases: [{ case_code: 'chantier', valeur: 'aucun', ...vue }] }), (e) => e.statut === 409 && e.code === 'a_change' && e.message === 'Cette facture vient de changer : recharge la page.');
    await assert.rejects(cases.validerCases(ecran, { facture_id: f, cases: [{ case_code: 'agence', valeur: a1.ag, ...vue }] }), (e) => e.code === 'agence_par_acceptation');
    assert.equal(adminCourrier(`select count(*) from public.affectations_achats where facture_id = '${f}'`), avant, 'rien n\'est écrit');
    // La décision posée par la base (decider_facture), sans chantier : la facture garde sa réponse « Où », et le chantier de la facture la suit (migration 167, décision du 23/12/2026).
    await poserDecision({ facture_id: f, etablissement_id: a1.ag }, { email: 'personne1@exemple.fr' });
    assert.equal(adminCourrier(`select coalesce(chantier_id::text, 'vide') from public.factures_identite where id = '${f}'`), idA, 'le chantier choisi est aussi celui de la facture');
    assert.equal(ei.etatAffiche(await lireEtat()), 'Traitée');
    // Une facture acceptée par n8n APRÈS l'installation, sans cases : le rattrapage pose les siennes ; agence choisie, chantier « à relier » = En cours.
    const g = uuid(adminCourrier("select set_config('app.espace_id', 'esp-a', false), set_config('app.utilisateur', 'n8n', false); set role robot_reflets; insert into public.factures (fournisseur, numero, montant_ht, montant_tva, montant_ttc) values ('Fournisseur R1', 'R1-PORTE-2', 100, 20, 120) returning id"));
    // L'ancien chemin de n8n (écriture du robot sur la vue des factures, comme avant le moteur) : acceptée sans passer par l'arrivée.
    adminCourrier(`select set_config('app.espace_id', 'esp-a', false), set_config('app.utilisateur', 'n8n', false); set role robot_reflets; update public.factures set statut = 'acceptee', etablissement_id = '${a1.ag}', decide_par = 'personne1@exemple.fr', decide_par_id = gen_random_uuid() where id = '${g}'`);
    assert.equal(adminCourrier(`select public.statut_facture_ia('${g}')`), 'acceptee');
    for (let i = 0; i < 20 && (await rattraper()) > 0; i += 1) { /* jusqu'au bout */ }
    assert.equal(adminCourrier(`select count(*) from public.propositions_ia where objet_cle = '${g}'`), '2');
    assert.equal(ei.etatAffiche(await lireEtat(g)), 'En cours', 'acceptée sans chantier = En cours (à relier)');
    // n8n : aucun droit sur les vues ni sur les portes.
    await assert.rejects(acces.dansTransaction(await configuration(), { voie: 'n8n', utilisateur: 'n8n' }, true, (cx) => cx.interroger('select 1 from public.factures_etat_ia limit 1')), (e) => e.code === '42501');
    await assert.rejects(acces.dansTransaction(await configuration(), { voie: 'n8n', utilisateur: 'n8n' }, false, (cx) => cx.interroger(`select public.assurer_cases_facture('${f}', 'arrivee')`)), (e) => e.code === '42501');
    // L'ordre en bloc : essai en lecture seule (rien d'écrit), puis réel avec l'empreinte, puis annulé ; Jérôme seul.
    const bloc = rb.creerServiceReglesBloc({ lireConfiguration: configuration, ouvrirConnexion: ouvrir, comptesTitulaires: ['jerome@exemple.fr'] });
    const jerome = { voie: 'navigateur', email: 'jerome@exemple.fr' };
    const aujourdhui = adminCourrier("select (now() at time zone 'Europe/Paris')::date");
    const marques = () => adminCourrier('select count(*) from public.marques_traitee_ia');
    const m0 = marques();
    const essai = await bloc.executer(jerome, { action: 'regles_bloc_essayer', acceptee_avant: aujourdhui });
    assert.equal(typeof essai.empreinte, 'string');
    assert.equal(marques(), m0, 'l\'essai n\'écrit rien');
    await assert.rejects(bloc.executer(ecran, { action: 'regles_bloc_essayer', acceptee_avant: aujourdhui }), (e) => e.code === 'reserve_jerome');
    await assert.rejects(bloc.executer(jerome, { action: 'regles_bloc_marquer', acceptee_avant: aujourdhui }), (e) => e.code === 'essai_obligatoire');
    await assert.rejects(bloc.executer(jerome, { action: 'regles_bloc_marquer', acceptee_avant: aujourdhui, empreinte: 'f'.repeat(32) }), (e) => e.code === 'essai_perime');
    const reel = await bloc.executer(jerome, { action: 'regles_bloc_marquer', acceptee_avant: aujourdhui, empreinte: essai.empreinte });
    assert.equal(reel.nombre, essai.nombre);
    assert.equal(Number(marques()), Number(m0) + reel.nombre);
    assert.equal(adminCourrier(`select count(*) from public.marques_traitee_ia where facture_id::text = '${f}'`), '0', 'une facture qui a ses cases est exclue');
    if (reel.nombre > 0) {
      assert.equal(adminCourrier(`select count(distinct cree_par || par_ou) || '/' || min(cree_par) || '/' || min(par_ou) from public.marques_traitee_ia where lot_id = '${reel.lot_id}'`), '1/jerome@exemple.fr/ecran');
      const annule = await bloc.executer(jerome, { action: 'regles_bloc_annuler', lot_id: reel.lot_id });
      assert.equal(annule.nombre, reel.nombre);
    }
    await propre();
  });

  // Spec 10, PR 10b (migration 114) : les lignes écrites par n8n sont reliées à leurs articles par la passe de la routine (voie « routine », vraie porte, vraie base).
  await verifier('E1 / E10 : passe des liens d’articles par la voie de la routine (robot:routine) ; n8n sans droit ; v_factures_liens_articles (voie de l’écran) ; l’écran lit v_articles_rejetes_seulement par la porte', async () => {
    const lc = await import(pathToFileURL(path.join(RACINE_DEPOT, 'functions/src/base/lecture-courrier.js')));
    espace = 'esp-a';
    const acces = pb.creerAccesBase({ ouvrirConnexion: ouvrir });
    const uuid = (t) => t.split('\n').find((l) => /^[0-9a-f]{8}-[0-9a-f-]{27}$/.test(l));
    const siren = admin(`select siren from public.fournisseurs where id = '${i6.four}'`);
    const f = uuid(adminCourrier(`select set_config('app.espace_id', 'esp-a', false), set_config('app.utilisateur', 'n8n', false); set role robot_reflets; insert into public.factures (fournisseur, numero, montant_ht, montant_tva, montant_ttc, extraction) values ('Fournisseur E', 'E-PORTE', 100, 20, 120, '{"numero": "E-PORTE", "fournisseur": {"siren": "${siren}"}}'::jsonb) returning id`));
    assert.ok(f, 'facture créée par le robot de n8n');
    adminCourrier(`select set_config('app.espace_id', 'esp-a', false), set_config('app.utilisateur', 'n8n', false); set role robot_reflets; select public.remplacer_lignes_facture('${f}', '[{"reference_fournisseur": "REF-E", "designation": "Article E porte", "quantite": 1, "unite": "u", "prix_unitaire_ht": 100, "montant_ht": 100, "taux_tva": 20}]'::jsonb, 'n8n', null)`);
    const liens = () => adminCourrier(`select count(*) from public.lignes_facture_lues l join public.lignes_facture_articles a on a.ligne_id = l.id and a.archive_le is null where l.facture_id = '${f}' and l.archive_le is null`);
    assert.equal(liens(), '0', 'n8n n’a pas le droit de créer un article : rien n’est tenté');
    // La vue des raisons, lue sous la voie de l'écran (rôle porte, sécurité par ligne) ; elle est dans la liste blanche de l'écran depuis la PR LF-d (bulle « Étiquette « Article » : – ⓘ »).
    const vue = await acces.dansTransaction(await configuration(), { voie: 'navigateur', utilisateur: 'lea@exemple.fr' }, true, async (cx) => (await cx.interroger(
      'select lignes_non_reliees, raison from public.v_factures_liens_articles where facture_id = $1', [f])).rows);
    assert.deepEqual(vue.map((x) => [Number(x.lignes_non_reliees), x.raison]), [[1, 'en_attente']]);
    const passe = async () => acces.dansTransaction(await configuration(), { voie: 'routine', utilisateur: pb.UTILISATEUR_ROUTINE }, false, async (cx) => {
      assert.equal((await cx.interroger(lc.SQL_LIENS_INSTALLES)).rows[0].installe, true);
      return Number((await cx.interroger(lc.SQL_RELIER_EN_ATTENTE, [lc.LIENS_ARTICLES_PAR_PASSAGE])).rows[0].n);
    });
    assert.ok((await passe()) >= 1);
    assert.equal(liens(), '1', 'la ligne est reliée par la passe');
    assert.equal(adminCourrier(`select qui || '/' || (apres ->> 'reliees') from public.journal_modifications where enregistrement_id = '${f}' and action = 'modification' and apres ->> 'quoi' = 'rattachement a l''arrivee' order by id desc limit 1`), 'robot:routine/1');
    assert.equal(await passe(), 0, 'idempotente');
    await assert.rejects(acces.dansTransaction(await configuration(), { voie: 'n8n', utilisateur: 'n8n' }, false, (cx) => cx.interroger(lc.SQL_RELIER_EN_ATTENTE, [50])), (e) => e.code === '42501');
    const cache = await appel('GET', '/rest/v1/v_articles_rejetes_seulement?select=article_fournisseur_id', NAV('lea'));
    assert.equal(cache.statut, 200, JSON.stringify(cache.json));
    await propre();
  });

  await pool2.end();
  await pool.end();
} catch (e) {
  echecs += 1;
  console.error(`ÉCHEC de préparation : ${e.message}`);
} finally {
  jetable.ranger();
}
console.log(echecs ? `\n${echecs} échec(s).` : '\nTout est vert.');
process.exit(echecs ? 1 : 0);
