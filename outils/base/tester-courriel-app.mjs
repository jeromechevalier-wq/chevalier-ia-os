#!/usr/bin/env node
// Gabarit « fenêtre e-mail » (E3) : le VRAI service de l'écran (functions/src/base/courriel-app.js) devant un PostgreSQL 17 JETABLE où toutes les migrations sont installées (dont la 231).
// AUCUN e-mail ne part et aucune boîte n'est contactée : la fonction d'envoi est FAUSSE (elle note ce qu'on lui demande et rend ce que l'essai décide), le réglage de la boîte est inventé.
// E5 : le vrai usage « hausse_fournisseur » (contact noté, pièces d'un autre fournisseur ou d'un autre espace refusées) et la lecture `courriel_suivi`.
// Lancé à part, comme tester-envois.mjs : node outils/base/tester-courriel-app.mjs (`npm ci` dans functions/). Les cas sans base : tests/courriel-app.test.js.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath, pathToFileURL } from 'node:url';
import baseJetable from './base-jetable.js';

if (process.env.PGHOST || process.env.PGHOSTADDR || process.env.DATABASE_URL) {
  console.error('Refus : PGHOST, PGHOSTADDR ou DATABASE_URL est défini. Ce script ne joue que sur une base jetable.');
  process.exit(2);
}
const ICI = path.dirname(fileURLToPath(import.meta.url));
const RACINE = path.join(ICI, '..', '..');
const BIN = process.env.PG_BIN || path.join(os.homedir(), 'Applications/Postgres.app/Contents/Versions/17/bin');
const ENV = { PATH: process.env.PATH || '/usr/bin:/bin', HOME: os.homedir(), TMPDIR: os.tmpdir(), LC_ALL: 'C' };
const lancer = (n, a) => spawnSync(path.join(BIN, n), a, { encoding: 'utf8', env: ENV });
const jetable = baseJetable.creer('ce-', { bin: BIN });
const racine = jetable.dossier;
const D = path.join(racine, 'd');
const port = 55001 + Math.floor(Math.random() * 4900);
let echecs = 0;
const essai = async (nom, fn) => { try { await fn(); console.log(`ok   ${nom}`); } catch (e) { echecs += 1; console.log(`ÉCHEC ${nom} : ${e.stack ?? e.message}`); } };

try {
  let r = lancer('initdb', ['-D', D, '-U', 'plan_admin', '--auth=trust', '-E', 'UTF8', '--locale=C', '--no-instructions']);
  if (r.status) throw new Error(r.stderr);
  r = lancer('pg_ctl', ['start', '-D', D, '-w', '-l', path.join(racine, 'log'), '-o', `-k "${racine}" -p ${port} -c listen_addresses='' -c fsync=off`]);
  if (r.status) throw new Error(r.stderr);
  const psql = (base, args) => lancer('psql', ['-X', '-q', '-v', 'ON_ERROR_STOP=1', '-h', racine, '-p', String(port), '-U', 'plan_admin', '-d', base, ...args]);
  const faire = (base, args) => { const x = psql(base, args); if (x.status) throw new Error(`${args.join(' ')} : ${x.stderr}`); return x.stdout.trim(); };
  faire('postgres', ['-c', 'create database plan']);
  for (const f of fs.readdirSync(path.join(ICI, 'migrations')).filter((x) => x.endsWith('.sql')).sort()) faire('plan', ['-f', path.join(ICI, 'migrations', f)]);
  faire('plan', ['-c', "select public.preparer_espace('espace-a');"]);
  faire('plan', ['-c', 'create role porte_fn login noinherit in role porte']);
  const sql = (texte) => faire('plan', ['-t', '-A', '-c', `set app.espace_id = 'espace-a'; ${texte}`]);

  const require = createRequire(path.join(RACINE, 'functions/package.json'));
  const pg = require('pg');
  const de = (f) => import(pathToFileURL(path.join(RACINE, f)));
  const { creerTypes } = await de('functions/src/pilotage/postgres.js');
  const pb = await de('functions/src/base/porte-base.js');
  const { creerServiceCourrielApp, PLAFOND_JOUR } = await de('functions/src/base/courriel-app.js');
  const pool = new pg.Pool({ host: racine, port, user: 'porte_fn', database: 'plan', max: 2, types: creerTypes(pg.types) });
  let ouvertures = 0;
  const ouvrir = async () => { ouvertures += 1; const c = await pool.connect(); return { interroger: (s, v) => (v?.length ? c.query(s, v) : c.query(s)), liberer: (x) => c.release(x ? true : undefined) }; };
  const configuration = async () => pb.validerConfiguration(JSON.stringify({ instance: 'projet-essai:europe-west9:base', base: 'plan', utilisateur: 'porte_fn', mot_de_passe: 'x', espace: 'espace-a', bucket: 'reserve-essai', cle_liens: 'k'.repeat(48), origines: ['https://site-essai.web.app'] }));

  const BOITE = 'achats@entreprise-exemple.test';
  const REGLAGE = JSON.stringify({ hote: 'envoi.hote-exemple.test', port: 465, utilisateur: BOITE, mot_de_passe: 'faux', de: `Achats Exemple <${BOITE}>` });
  const TITULAIRE = 'alice@exemple.test';
  const AUTRE = 'bob@exemple.test';
  // La fausse fonction d'envoi : `suite` décide de chaque appel ({ echec: { code, avantContenu } } ou rien = accepté).
  const demandes = [];
  let suite = [];
  const envoyer = async (args) => {
    demandes.push(args);
    const s = suite.shift();
    if (s?.echec) throw Object.assign(new Error(s.echec.code), s.echec);
    return { acceptes: args.a.length + args.cc.length, rejetes: 0, refusees: [] };
  };
  // Un usage d'essai AVEC geste métier, sous un nom que la base connaît (le vrai usage arrive en E5) : ici le geste est décidé par l'essai.
  let geste = async () => null;
  const usageAvecGeste = { nom: 'hausse_fournisseur', peutEnvoyer: async () => true, cible: (c) => (typeof c?.sujet === 'string' ? { sujet: c.sujet } : null), controler: null, piecesAjoutees: true, geste: (cx, contexte) => geste(cx, contexte) };
  const { USAGES_COURRIEL } = await de('functions/src/base/courriel-usages.js');
  const journal = [];
  const service = creerServiceCourrielApp({ lireConfiguration: configuration, ouvrirConnexion: ouvrir, lireSecret: async () => REGLAGE, stockage: {}, estCompteAutorise: async () => true,
    outilsUsages: { estTitulaire: async (e) => e === TITULAIRE }, envoyer, usages: { ...USAGES_COURRIEL, hausse_fournisseur: usageAvecGeste }, journal: (e) => journal.push(e) });
  const moi = { voie: 'navigateur', email: TITULAIRE };
  const DEMANDE = (sur = {}) => ({ usage: 'essai', cible: {}, demande_id: randomUUID(), a: ['commercial@exemple.test'], cc: [], copie_a_moi: true, objet: 'Essai d’envoi', message: 'Bonjour,\nCeci est un essai.', pieces_proposees: [], pieces_ajoutees: [], renvoyer: false, ...sur });
  const appeler = (action, corps = {}, qui = moi) => service.executer(qui, { action, ...corps });
  const refuse = async (promesse, code) => { await assert.rejects(promesse, (e) => { assert.equal(e.code, code, e.message); return true; }); };
  const lignes = (colonnes, ou = 'true') => JSON.parse(sql(`select coalesce(json_agg(x order by reserve_le), '[]') from (select ${colonnes}, reserve_le from public.v_courriels_envois where ${ou}) x`));
  const compter = (table) => Number(sql(`select count(*) from public.${table}`));

  await essai('17 une autre voie que l’écran : refus sans ouvrir la base', async () => {
    for (const voie of ['assistant', 'n8n', 'routine', 'robot_courrier']) for (const action of ['courriel_etat', 'courriel_envoyer']) await refuse(appeler(action, DEMANDE(), { voie, email: TITULAIRE }), 'voie_refusee');
    assert.equal(ouvertures, 0);
  });
  await essai('état : boîte branchée, 50 e-mails restants, rien n’est écrit', async () => {
    assert.deepEqual(await appeler('courriel_etat', {}, { voie: 'navigateur', email: AUTRE }), { branche: true, de: BOITE, restant_aujourd_hui: PLAFOND_JOUR });
    assert.equal(compter('courriels_envois'), 0);
  });
  let premiere;
  await essai('envoi « essai » : une réservation, un envoi, une issue « parti » ; la trace ne garde ni objet ni texte', async () => {
    premiere = DEMANDE({ cc: ['compta@exemple.test'], pieces_ajoutees: [{ nom: 'devis.pdf', contenu: Buffer.from('%PDF-1.7 essai').toString('base64') }] });
    const rendu = await appeler('courriel_envoyer', premiere);
    assert.deepEqual([rendu.etat, rendu.refusees, rendu.metier], ['parti', [], 'aucun']);
    assert.equal(demandes.length, 1);
    assert.deepEqual([demandes[0].a, demandes[0].cc, demandes[0].idUnique, demandes[0].pieces.map((p) => p.nom), demandes[0].avecRefusees], [['commercial@exemple.test'], ['compta@exemple.test', BOITE], premiere.demande_id, ['devis.pdf'], true]);
    const [l] = lignes('usage, cible, destinataires, copies, etat, code, nb_pieces_ajoutees, nb_pieces_proposees, poids_total, geste_joue, reserve_par, demande_id');
    assert.deepEqual(l && { ...l, reserve_le: undefined }, { usage: 'essai', cible: {}, destinataires: ['commercial@exemple.test'], copies: ['compta@exemple.test', BOITE], etat: 'parti', code: null, nb_pieces_ajoutees: 1,
      nb_pieces_proposees: 0, poids_total: 14, geste_joue: false, reserve_par: TITULAIRE, demande_id: premiere.demande_id, reserve_le: undefined });
    assert.doesNotMatch(sql('select coalesce(json_agg(e), \'[]\')::text || (select coalesce(json_agg(i), \'[]\')::text from public.courriels_envois_issues i) from public.courriels_envois e'), /Essai d|Bonjour|devis\.pdf/);
    assert.equal((await appeler('courriel_etat')).restant_aujourd_hui, PLAFOND_JOUR - 1);
  });
  await essai('le même numéro de demande rejoué : `deja_parti`, aucun second envoi, aucune ligne de plus', async () => {
    const rendu = await appeler('courriel_envoyer', { ...premiere, objet: 'Autre objet' });
    assert.equal(rendu.etat, 'deja_parti');
    assert.match(rendu.parti_le, /^\d{4}-\d{2}-\d{2}T/);
    assert.deepEqual([demandes.length, compter('courriels_envois'), compter('courriels_envois_issues')], [1, 1, 1]);
  });
  await essai('`a_confirmer` : même usage, même sujet, mêmes destinataires dans les 10 minutes ; « Renvoyer quand même » repart', async () => {
    const rendu = await appeler('courriel_envoyer', DEMANDE({ a: ['COMMERCIAL@exemple.test'] }));
    assert.deepEqual(rendu, { etat: 'a_confirmer', minutes: 0 });
    assert.deepEqual([demandes.length, compter('courriels_envois')], [1, 1]);
    assert.equal((await appeler('courriel_envoyer', DEMANDE({ renvoyer: true }))).etat, 'parti');
    assert.deepEqual([demandes.length, compter('courriels_envois')], [2, 2]);
  });
  await essai('l’usage « essai » est réservé aux titulaires : refus avant la base ; un usage hors liste aussi', async () => {
    const avant = ouvertures;
    await refuse(appeler('courriel_envoyer', DEMANDE({ a: ['a1@exemple.test'] }), { voie: 'navigateur', email: AUTRE }), 'usage_refuse');
    await refuse(appeler('courriel_envoyer', DEMANDE({ usage: 'inconnu' })), 'usage_refuse');
    assert.deepEqual([ouvertures, demandes.length], [avant, 2]);
  });
  await essai('refus certain de la boîte (mot de passe) : `boite_refusee`, l’échec est noté et ne compte pas dans le plafond ; rejoué : même refus, aucun envoi', async () => {
    suite = [{ echec: { code: 'smtp_refuse', avantContenu: true } }];
    const d = DEMANDE({ a: ['a2@exemple.test'] });
    const restant = (await appeler('courriel_etat')).restant_aujourd_hui;
    await refuse(appeler('courriel_envoyer', d), 'boite_refusee');
    assert.deepEqual(lignes('etat, code', `demande_id = '${d.demande_id}'`).map((l) => [l.etat, l.code]), [['echec', 'boite_refusee']]);
    assert.equal((await appeler('courriel_etat')).restant_aujourd_hui, restant);
    const n = demandes.length;
    await refuse(appeler('courriel_envoyer', d), 'boite_refusee');
    assert.equal(demandes.length, n);
  });
  await essai('21 boîte injoignable avant le contenu : UN nouvel essai, même identifiant ; coupure pendant l’envoi : `incertain`, aucune issue, aucun nouvel essai', async () => {
    suite = [{ echec: { code: 'smtp_injoignable', avantContenu: true } }];
    let n = demandes.length;
    const d1 = DEMANDE({ a: ['a3@exemple.test'] });
    assert.equal((await appeler('courriel_envoyer', d1)).etat, 'parti');
    assert.deepEqual([demandes.length - n, demandes.at(-1).idUnique, demandes.at(-2).idUnique], [2, d1.demande_id, d1.demande_id]);
    suite = [{ echec: { code: 'smtp_injoignable', avantContenu: false } }];
    n = demandes.length;
    const d2 = DEMANDE({ a: ['a4@exemple.test'] });
    assert.deepEqual(await appeler('courriel_envoyer', d2), { etat: 'incertain' });
    assert.equal(demandes.length - n, 1);
    assert.deepEqual(lignes('etat, code, issue_le', `demande_id = '${d2.demande_id}'`).map((l) => [l.etat, l.code, l.issue_le]), [['en_cours', null, null]]);
    assert.deepEqual(await appeler('courriel_envoyer', d2), { etat: 'incertain' });
    assert.equal(demandes.length - n, 1);
    // Passé 10 minutes sans issue, la base le dit « incertain » (base jetable seulement : on vieillit la ligne).
    sql(`alter table public.courriels_envois disable trigger user; update public.courriels_envois set cree_le = cree_le - interval '11 minutes' where demande_id = '${d2.demande_id}'; alter table public.courriels_envois enable trigger user;`);
    assert.deepEqual(lignes('etat', `demande_id = '${d2.demande_id}'`).map((l) => l.etat), ['incertain']);
    assert.deepEqual(await appeler('courriel_envoyer', d2), { etat: 'incertain' });
  });
  await essai('geste métier joué : dans la même transaction que l’issue ; `metier: fait`, référence notée', async () => {
    const reference = randomUUID();
    let vu = null;
    geste = async (cx, contexte) => { vu = contexte; await cx.interroger('select 1'); return reference; };
    const d = DEMANDE({ usage: 'hausse_fournisseur', cible: { sujet: 's1', autre: 'ignoré' }, a: ['a5@exemple.test'] });
    const rendu = await appeler('courriel_envoyer', d, { voie: 'navigateur', email: AUTRE });
    assert.deepEqual([rendu.etat, rendu.metier], ['parti', 'fait']);
    const [l] = lignes('envoi_id, cible, etat, geste_joue, reference_metier, reserve_par', `demande_id = '${d.demande_id}'`);
    assert.deepEqual([l.cible, l.etat, l.geste_joue, l.reference_metier, l.reserve_par], [{ sujet: 's1' }, 'parti', true, reference, AUTRE]);
    assert.deepEqual([vu.cible, vu.qui, vu.envoiId, vu.partiLe], [{ sujet: 's1' }, AUTRE, l.envoi_id, rendu.parti_le]);
  });
  await essai('geste métier refusé par la base : transaction 2 annulée, transaction 3 « parti, geste non joué » ; l’écran reçoit `parti` et `metier: refuse`', async () => {
    sql('create table if not exists public.essai_geste (x int); grant insert, select on public.essai_geste to porte;');
    geste = async (cx) => { await cx.interroger('insert into public.essai_geste values (1)'); await cx.interroger('select 1/0'); return null; };
    const d = DEMANDE({ usage: 'hausse_fournisseur', cible: { sujet: 's2' }, a: ['a6@exemple.test'] });
    const n = demandes.length;
    const rendu = await appeler('courriel_envoyer', d);
    assert.deepEqual([rendu.etat, rendu.metier, demandes.length - n], ['parti', 'refuse', 1]);
    assert.deepEqual(lignes('etat, geste_joue, reference_metier', `demande_id = '${d.demande_id}'`).map((l) => [l.etat, l.geste_joue, l.reference_metier]), [['parti', false, null]]);
    assert.equal(compter('essai_geste'), 0, 'ce que le geste avait écrit est annulé avec lui');
    assert.equal((await appeler('courriel_envoyer', d)).etat, 'deja_parti');
  });
  // ———————————————— E5 : le VRAI usage « hausse_fournisseur » et la lecture `courriel_suivi`, devant la vraie base. Données inventées (aides des tests) ; la réserve des factures est fausse.
  const AIDES = path.join(ICI, 'tests', 'aides.inc');
  const peupler = (espace, marque, siren) => {
    const x = faire('plan', ['-t', '-A', '-F', '|', '-f', AIDES, '-c', "select set_config('app.par_ou', 'ecran', false)", '-c', `select fournisseur_id || '|' || facture_id || '|' || facture_refusee_id || '|' || article_id from pg_temp.peupler('${espace}', '${marque}', '${siren}')`]);
    const [four, facture, sansFichier, article] = x.split('\n').at(-1).split('|');
    return { four, facture, sansFichier, article };
  };
  // Un second fournisseur du même espace, sans facture : son agence, un article (les aides ne peuplent qu'un fournisseur par espace).
  const fournisseurSeul = (espace, marque, siren) => {
    const entree = ['-t', '-A', '-f', AIDES, '-c', "select set_config('app.par_ou', 'ecran', false)", '-c', `select pg_temp.entrer('${espace}', '${TITULAIRE}')`];
    const four = faire('plan', [...entree, '-c', `select a.entreprise_id from public.creer_agence_et_fournisseur(pg_temp.siren('${siren}') || '00012', null, 'Fournisseur ${marque}', 'Agence ${marque}', 'Ville ${marque}', '${TITULAIRE}') a`]).split('\n').at(-1);
    const article = faire('plan', [...entree, '-c', `select public.article_pour_ligne('${four}', 'REF-${marque}', 'Article essai ${marque}', 'sac', null, null, '${TITULAIRE}', null)`]).split('\n').at(-1);
    return { four, article };
  };
  // Une facture seule, avec un fichier, écrite par le robot dans cet espace (pour l'autre espace : elle ne doit jamais se lire depuis le premier).
  const factureSeule = (espace, marque) => faire('plan', ['-t', '-A', '-f', AIDES, '-c', "select set_config('app.par_ou', 'ecran', false)", '-c', `select pg_temp.entrer('${espace}', '${TITULAIRE}')`, '-c', `select pg_temp.robot('${TITULAIRE}')`,
    '-c', `insert into public.factures (fournisseur, numero, date_facture, montant_ht, montant_tva, montant_ttc, fichier_path, extraction) values ('Fournisseur ${marque}', 'F-9', date '2026-11-02', 100, 20, 120, 'factures/${marque}-9.pdf', '{}'::jsonb) returning id`]).split('\n').filter((l) => /^[0-9a-f-]{36}$/.test(l)).at(-1);
  const negociation = (espace, article) => faire('plan', ['-t', '-A', '-f', AIDES, '-c', "select set_config('app.par_ou', 'ecran', false)", '-c', `select pg_temp.entrer('${espace}', '${TITULAIRE}')`, '-c', "select set_config('app.hausse_par_fonction', 'oui', false)",
    '-c', `insert into public.decisions_hausses (article_fournisseur_id, decision, prix_decision, date_vue, decide_par) values ('${article}', 'a_negocier', 104, '2026-11-20', '${TITULAIRE}') returning id`]).split('\n').at(-1);
  const lusReserve = [];
  const journalVrai = [];
  let achatsFermes = false;
  const serviceVrai = creerServiceCourrielApp({ lireConfiguration: configuration, ouvrirConnexion: ouvrir, lireSecret: async () => REGLAGE, estCompteAutorise: async () => true,
    stockage: { lire: async (bucket, chemin) => { lusReserve.push([bucket, chemin]); return { contenu: Buffer.from('%PDF-1.7\nessai') }; } },
    outilsUsages: { estTitulaire: async (e) => e === TITULAIRE, achatsFermes: async () => achatsFermes }, envoyer, journal: (e) => journalVrai.push(e) });
  const vrai = (action, corps = {}, qui = { voie: 'navigateur', email: AUTRE }) => serviceVrai.executer(qui, { action, ...corps });
  let hausse = null;
  await essai('E5-0 préparation : deux fournisseurs dans l’espace, un dans un autre espace, chacun avec une facture et une négociation ouverte', async () => {
    sql("select public.preparer_espace('espace-b')");
    const [a, b, ailleurs] = [peupler('espace-a', 'HAUSSEA', '7700011'), fournisseurSeul('espace-a', 'HAUSSEB', '7700022'), { ...fournisseurSeul('espace-b', 'HAUSSEC', '7700033'), facture: factureSeule('espace-b', 'HAUSSEC') }];
    hausse = { a, b, ailleurs, da: negociation('espace-a', a.article), db: negociation('espace-a', b.article), dAilleurs: negociation('espace-b', ailleurs.article) };
    for (const v of [hausse.da, hausse.db, hausse.dAilleurs, a.facture, a.sansFichier, b.four, ailleurs.facture]) assert.match(v, /^[0-9a-f-]{36}$/);
  });
  const HAUSSE = (sur = {}) => DEMANDE({ usage: 'hausse_fournisseur', cible: { fournisseur_id: hausse.a.four, decision_ids: [hausse.da] }, a: ['commercial-hausse@exemple.test'], copie_a_moi: false, objet: 'Hausse de prix : demande d’avoir de 116,00 € HT', ...sur });
  await essai('31 (vraie base) une facture d’un autre fournisseur, d’un autre espace ou sans fichier : `piece_refusee`, rien n’est réservé, lu ni envoyé ; une négociation d’un autre fournisseur ou d’un autre espace : `usage_refuse`', async () => {
    const [n, envois] = [demandes.length, compter('courriels_envois')];
    for (const piece of [hausse.ailleurs.facture, hausse.a.sansFichier, randomUUID()]) await refuse(vrai('courriel_envoyer', HAUSSE({ pieces_proposees: [piece] })), 'piece_refusee');
    // La facture du fournisseur A proposée pour un e-mail au fournisseur B (même espace) : refusée.
    await refuse(vrai('courriel_envoyer', HAUSSE({ cible: { fournisseur_id: hausse.b.four, decision_ids: [hausse.db] }, pieces_proposees: [hausse.a.facture] })), 'piece_refusee');
    for (const ids of [[hausse.db], [hausse.da, hausse.db], [hausse.dAilleurs], [randomUUID()]]) await refuse(vrai('courriel_envoyer', HAUSSE({ cible: { fournisseur_id: hausse.a.four, decision_ids: ids } })), 'usage_refuse');
    achatsFermes = true;
    await refuse(vrai('courriel_envoyer', HAUSSE()), 'usage_refuse');
    await refuse(vrai('courriel_suivi', { usage: 'hausse_fournisseur', references: [randomUUID()] }), 'usage_refuse');
    achatsFermes = false;
    assert.deepEqual([demandes.length, compter('courriels_envois'), lusReserve.length], [n, envois, 0]);
    assert.equal(sql(`select count(*) from public.journal_negociation where decision_id = '${hausse.da}'`), '0', 'aucun contact noté');
  });
  await essai('30 et 32 (vraie base) l’e-mail part avec la facture du fournisseur ; le contact est noté par `noter_contacts_groupes` avec l’issue ; `courriel_suivi` rend cet envoi par sa référence, et rien pour un contact « copié »', async () => {
    const n = demandes.length;
    const d = HAUSSE({ pieces_proposees: [hausse.a.facture] });
    const rendu = await vrai('courriel_envoyer', d);
    assert.deepEqual([rendu.etat, rendu.metier, demandes.length - n], ['parti', 'fait', 1]);
    assert.deepEqual(lusReserve, [['reserve-essai', 'factures/factures/HAUSSEA-1.pdf']], 'le chemin vient de la base');
    assert.deepEqual(demandes.at(-1).pieces.map((x) => x.nom), ['Facture F-1.pdf']);
    const [l] = lignes('cible, etat, geste_joue, reference_metier, reserve_par', `demande_id = '${d.demande_id}'`);
    assert.deepEqual([l.cible, l.etat, l.geste_joue, l.reserve_par], [{ fournisseur_id: hausse.a.four, decision_ids: [hausse.da] }, 'parti', true, AUTRE]);
    assert.match(l.reference_metier, /^[0-9a-f-]{36}$/);
    assert.equal(sql(`select count(*) from public.journal_negociation where decision_id = '${hausse.da}' and type = 'contact' and appel_id = '${l.reference_metier}'`), '1', 'le contact du journal porte la référence de l’envoi');
    // Un contact noté par « Copier » chez l'autre fournisseur : sa référence n'a pas d'envoi.
    const copie = faire('plan', ['-t', '-A', '-f', AIDES, '-c', "select set_config('app.par_ou', 'ecran', false)", '-c', `select pg_temp.entrer('espace-a', '${AUTRE}')`, '-c', `select public.noter_contacts_groupes(array['${hausse.db}']::uuid[], '${AUTRE}')`]).split('\n').at(-1);
    assert.match(copie, /^[0-9a-f-]{36}$/);
    const suivi = await vrai('courriel_suivi', { usage: 'hausse_fournisseur', references: [copie, l.reference_metier] });
    assert.deepEqual(suivi, { envois: [{ reference: l.reference_metier, parti_le: rendu.parti_le, destinataires: ['commercial-hausse@exemple.test'] }] });
    // Écran seulement, et rien n'est écrit par la lecture.
    const envois = compter('courriels_envois');
    for (const voie of ['assistant', 'n8n', 'routine', 'robot_courrier']) await refuse(vrai('courriel_suivi', { usage: 'hausse_fournisseur', references: [l.reference_metier] }, { voie, email: AUTRE }), 'voie_refusee');
    assert.equal(compter('courriels_envois'), envois);
    // Le même jour, un second e-mail pour la même négociation : il part, la base ne renote pas le contact (pas de référence) ; « Remettre à À contacter » annule le contact, l'envoi reste lisible.
    const d2 = HAUSSE({ renvoyer: true });
    assert.deepEqual([(await vrai('courriel_envoyer', d2)).metier, lignes('reference_metier', `demande_id = '${d2.demande_id}'`)[0].reference_metier], ['fait', null]);
    faire('plan', ['-t', '-A', '-f', AIDES, '-c', "select set_config('app.par_ou', 'ecran', false)", '-c', `select pg_temp.entrer('espace-a', '${AUTRE}')`, '-c', `select public.annuler_contacts_groupes(array['${hausse.da}']::uuid[], '${AUTRE}', '${l.reference_metier}')`]);
    assert.equal((await vrai('courriel_suivi', { usage: 'hausse_fournisseur', references: [l.reference_metier] })).envois.length, 1, 'l’historique garde « e-mail envoyé »');
    assert.doesNotMatch(JSON.stringify(journalVrai), /@|exemple|Hausse de prix|Bonjour|Facture F-1|hote/);
  });
  await essai('31 (vraie base) une facture supprimée depuis l’écran : `piece_refusee`, rien n’est réservé, lu ni envoyé ; remise, elle repart', async () => {
    const facture = hausse.a.facture;
    const d = () => HAUSSE({ pieces_proposees: [facture], a: ['autre-destinataire@exemple.test'] });
    const geste = (appel) => faire('plan', ['-t', '-A', '-f', AIDES, '-c', "select set_config('app.par_ou', 'ecran', false)", '-c', `select pg_temp.entrer('espace-a', '${TITULAIRE}')`, '-c', `select ${appel}`]);
    const [n, envois, lus] = [demandes.length, compter('courriels_envois'), lusReserve.length];
    geste(`public.rejeter_facture('${facture}', 'erreur', 'Une phrase', null, public.statut_de_facture('${facture}')::text, '${TITULAIRE}')`);   // 251 : on rejette, puis on supprime
    geste(`public.supprimer_facture('${facture}', 'Essai', '${TITULAIRE}')`);
    await refuse(vrai('courriel_envoyer', d()), 'piece_refusee');
    assert.deepEqual([demandes.length, compter('courriels_envois'), lusReserve.length], [n, envois, lus]);
    geste(`public.remettre_facture('${facture}', '${TITULAIRE}')`);
    geste(`public.annuler_rejet_facture('${facture}', 'Une phrase', '${TITULAIRE}')`);   // 251 : elle revient rejetée
    assert.equal((await vrai('courriel_envoyer', d())).etat, 'parti');
  });
  await essai('18 une adresse ou un objet hors règle : refus avant la base, rien n’est réservé', async () => {
    const [avant, n] = [ouvertures, compter('courriels_envois')];
    await refuse(appeler('courriel_envoyer', DEMANDE({ objet: 'Objet\r\nBcc: x@exemple.test' })), 'texte_refuse');
    await refuse(appeler('courriel_envoyer', DEMANDE({ a: ['a@exemple.test\r\nBcc: x@exemple.test'] })), 'adresse_refusee');
    assert.deepEqual([ouvertures, compter('courriels_envois')], [avant, n]);
  });
  await essai('22 plafond du jour (50) : le 51e est refusé `plafond`, rien n’est envoyé ; les échecs ne comptent pas', async () => {
    geste = async () => null;
    let restant = (await appeler('courriel_etat')).restant_aujourd_hui;
    assert.ok(restant > 0 && restant < PLAFOND_JOUR);
    for (let i = 0; restant > 0; i += 1, restant -= 1) assert.equal((await appeler('courriel_envoyer', DEMANDE({ a: [`plafond-${i}@exemple.test`] }))).etat, 'parti');
    assert.equal((await appeler('courriel_etat')).restant_aujourd_hui, 0);
    const n = demandes.length;
    await refuse(appeler('courriel_envoyer', DEMANDE({ a: ['un-de-trop@exemple.test'] })), 'plafond');
    assert.equal(demandes.length, n);
    // Compte du seul jour de Paris : juste après minuit, l'envoi vieilli de 11 minutes par l'essai 21 est de la veille.
    assert.equal(Number(sql("select count(*) from public.v_courriels_envois where etat <> 'echec' and (reserve_le at time zone 'Europe/Paris')::date = (now() at time zone 'Europe/Paris')::date")), PLAFOND_JOUR);
  });
  await essai('23 le journal du service : une ligne par appel, sans adresse, objet, texte ni nom de fichier', async () => {
    assert.ok(journal.length > 60);
    assert.doesNotMatch(JSON.stringify(journal), /@|exemple|Essai d|Bonjour|devis|hote/);
  });
  await pool.end();
} finally {
  jetable.ranger();
}
console.log(echecs ? `${echecs} essai(s) en échec` : 'Tout passe.');
process.exit(echecs ? 1 : 0);
