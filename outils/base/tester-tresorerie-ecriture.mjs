#!/usr/bin/env node
// PR 4 : joue les VRAIES écritures de la trésorerie (functions/src/base/tresorerie-ecritures.js et tresorerie-base.js) devant un PostgreSQL 17 JETABLE où le plan (outils/base/migrations, dont 082
// et 083) est installé : chaque action appelle la vraie fonction de la base, qui écrit son historique ; les refus, le cloisonnement par espace, l'annulation (« Défaire ») et « + Facture » en une transaction.
// Lancé à part, comme tester-porte.mjs (pas dans la suite de tests) :   node outils/base/tester-tresorerie-ecriture.mjs
// Prérequis : Postgres.app (PostgreSQL 17) ou PG_BIN ; `npm ci` dans functions/ (paquet `pg`). Même prudence : refuse PGHOST / DATABASE_URL, prise locale seulement (listen_addresses vide),
// arrêt par « pg_ctl stop -D » et effacement du seul dossier temporaire créé. Données inventées (exemple.test, « Société A », 100 / 1 000 €).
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

const jetable = baseJetable.creer('tl-', { bin: BIN });
const racine = jetable.dossier;
const D = path.join(racine, 'd');
const port = 55001 + Math.floor(Math.random() * 4900);
let echecs = 0;
const verifier = (nom, fn) => Promise.resolve().then(fn).then(() => console.log(`ok   ${nom}`), (e) => { echecs += 1; { console.log(`ÉCHEC ${nom} : ${e.message}`); if (process.env.DEBUG_STACK) console.log(e.stack); }; });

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

  let societe = null;
  let ligne = null;
  let echeance = null;
  await verifier('W1 « + Facture » : société nouvelle + ligne + dépense qui revient, UNE transaction, historique écrit, par_ou = ecran', async () => {
    const r = await A('tresorerie_ajouter_ligne', { societe: { nom: 'Société A', sens: 'fournisseur' }, numero: 'F-1', date_piece: '2026-12-01', montant: 123456, date_echeance: '2026-12-31', moyen: 'virement', repetition: 'mois' });
    assert.equal(r.ok, true);
    societe = r.societe_id;
    ligne = r.id;
    echeance = r.echeance_id;
    assert.ok(societe && ligne && echeance);
    const t = await A('tresorerie_lire_tableau', { mois: '2026-12' });
    const l = t.lignes.find((x) => x.numero === 'F-1');
    assert.equal(l.montant, -123456);
    assert.deepEqual(await histo(ligne), ['creer_ligne', 'repetition']);   // PR 5 : la ligne devient la première occurrence de la dépense qui revient, et la base le note
    assert.equal((await lire('select par_ou from public.tresorerie_historique where ligne_id = $1', [ligne]))[0].par_ou, 'ecran');
  });
  await verifier('W2 une seconde ligne de même numéro : avertie par la base, jamais refusée ; la recherche de doublon la trouve', async () => {
    const r = await A('tresorerie_ajouter_ligne', { societe_id: societe, numero: 'F-1', date_piece: '2026-12-01', montant: 123456, date_echeance: '2027-01-31' });
    assert.equal(r.ok, true);
    assert.ok(r.avertissements.length >= 1);
    const d = await A('tresorerie_chercher_doublon', { societe_id: societe, nom: 'Société A', numero: 'F-1' });   // les deux : l'identifiant ET le nom (les lignes des Achats n'ont pas d'identifiant)
    assert.ok(d.doublons.length >= 2);
  });
  await verifier('W3 payer, changer la date, urgent : chaque geste écrit son historique, centimes exacts', async () => {
    await A('tresorerie_marquer_urgent', { ligne_id: ligne, urgent: true });
    await A('tresorerie_changer_date', { echeance_id: echeance, date: '2027-01-15' });
    const f = await A('tresorerie_lire_fenetre', {});
    const e = f.echeances.find((x) => x.ligne_id === ligne && !x.solde);
    assert.equal(e.urgent, true);
    assert.equal(e.montant, 123456);
    assert.equal(e.date_echeance, '2027-01-15');
    await A('tresorerie_regler', { echeance_id: e.echeance_id, date: '2026-12-15', moyen: 'virement' });
    const h = await histo(ligne);
    assert.deepEqual(h.slice(-3), ['urgent', 'changer_date', 'regler']);
  });
  await verifier('W4 « Défaire » : seul le DERNIER changement se défait ; la base refuse un autre', async () => {
    const h = (await A('tresorerie_lire_historique', { ligne_id: ligne })).entrees;
    const dernier = h.find((x) => x.defaisable);
    assert.equal(dernier.action, 'regler');
    const ancien = h.find((x) => x.action === 'urgent');
    await assert.rejects(A('tresorerie_defaire', { historique_id: ancien.id }), (e) => e.statut === 409 && e.code === 'defaire_impossible');
    await A('tresorerie_defaire', { historique_id: dernier.id });
    const apres = (await A('tresorerie_lire_historique', { ligne_id: ligne })).entrees;
    assert.equal(apres[0].action, 'defaire');
    assert.equal(apres.find((x) => x.id === dernier.id).defait, true);
  });
  await verifier('W5 payer en plusieurs fois : le total compare, la base avertit sans bloquer ; redécouper le reste', async () => {
    const r = await A('tresorerie_decouper', { ligne_id: ligne, parts: [{ date: '2026-12-20', montant: 50000 }, { date: '2027-01-20', montant: 50000 }] });
    assert.equal(r.ok, true);
    const f = await A('tresorerie_lire_fenetre', {});
    const parts = f.echeances.filter((x) => x.ligne_id === ligne);
    assert.equal(parts.length >= 2, true);
    // Redécouper le reste : la référence est la SOMME DES PARTS PAS ENCORE PAYÉES (jamais la part cliquée) ; un total qui ne tombe pas juste avertit (total_different), sans bloquer.
    // Le reste attendu par la base = le montant de la pièce moins ce qui est déjà payé (ici rien) ; l'écran le calcule comme la somme des parts pas payées d'une ligne bien découpée.
    const reste = parts[0].montant_piece - parts.filter((x) => x.regle_le !== null).reduce((a, x) => a + x.montant, 0);
    assert.ok(reste > 0);
    const faux = await A('tresorerie_redecouper_reste', { ligne_id: ligne, parts: [{ date: '2027-02-10', montant: 100 }, { date: '2027-03-10', montant: 100 }] });
    assert.ok(faux.avertissements.some((a) => a.code === 'total_different'), 'total faux : averti');
    const juste = await A('tresorerie_redecouper_reste', { ligne_id: ligne, parts: [{ date: '2027-02-10', montant: Math.floor(reste / 2) }, { date: '2027-03-10', montant: reste - Math.floor(reste / 2) }] });
    assert.ok(!juste.avertissements.some((a) => a.code === 'total_different'), 'total juste : aucun avertissement');
  });
  await verifier('W6 retirer exige un motif ; la ligne retirée sort du tableau et se lit dans « Retirées » ; la remettre la ramène', async () => {
    await assert.rejects(A('tresorerie_retirer_ligne', { ligne_id: ligne, raison: '   ' }), (e) => e.statut === 400);
    await A('tresorerie_retirer_ligne', { ligne_id: ligne, raison: 'Doublon' });
    const ret = await A('tresorerie_lire_retirees');
    assert.ok(ret.lignes.some((x) => x.ligne_id === ligne && x.raison === 'Doublon' && x.signe === -1 && x.montant === 123456));
    const t = await A('tresorerie_lire_tableau', { vue: 'sans_date' });
    assert.ok(!t.lignes.some((x) => x.ligne_id === ligne));
    await assert.rejects(A('tresorerie_marquer_urgent', { ligne_id: ligne, urgent: false }), (e) => e.statut === 409 && e.code === 'ligne_retiree');
    await A('tresorerie_remettre_ligne', { ligne_id: ligne });
    assert.ok(!(await A('tresorerie_lire_retirees')).lignes.some((x) => x.ligne_id === ligne));
  });
  await verifier('W7 délégation : marquer, payer par le client, retirer la marque', async () => {
    const f = await A('tresorerie_lire_fenetre', {});
    const e = f.echeances.find((x) => x.ligne_id === ligne && !x.solde);
    await A('tresorerie_delegation', { echeance_id: e.echeance_id, delegation: true });
    await A('tresorerie_delegation_payee', { echeance_id: e.echeance_id, date: '2026-12-20' });
    const apres = (await A('tresorerie_lire_fenetre', { echeance_id: e.echeance_id })).echeances.find((x) => x.echeance_id === e.echeance_id);
    assert.equal(apres.delegation, true);
    assert.equal(apres.delegation_payee_le, '2026-12-20');
  });
  await verifier('W8 corriger : une ligne saisie se corrige (montant, numéro) ; une ligne des Achats refuse le montant (champ_achats)', async () => {
    await A('tresorerie_corriger_ligne', { ligne_id: ligne, champs: { montant: 99999, numero: 'F-1b' } });
    const e = (await A('tresorerie_lire_fenetre', {})).echeances.find((x) => x.ligne_id === ligne);
    assert.equal(e.numero, 'F-1b');
    assert.equal(e.montant_piece, 99999);
    // Une ligne des Achats : numéro, montant, date, société et avoir se corrigent dans les Achats ; la date d'échéance et le moyen restent permis.
    await admin.query("select set_config('app.espace_id', 'esp-a', false), set_config('app.utilisateur', 'alice@exemple.test', false)");
    const acces = pb.creerAccesBase({ ouvrirConnexion: ouvrir });
    const fiche = (await admin.query("insert into public.factures (fournisseur, numero, date_facture, montant_ht, montant_tva, montant_ttc, extraction) values ('Fournisseur A', 'FA-1', '2026-12-01', 10, 0, 10, '{}'::jsonb) returning id")).rows[0].id;
    const achats = await acces.dansTransaction(await configuration(), { voie: 'navigateur', utilisateur: 'alice@exemple.test' }, false, async (cx) => (await cx.interroger('select public.tresorerie_ajouter_ligne_facture($1::uuid) as r', [fiche])).rows[0].r)
      .catch((x) => { throw new Error(`ajout de la ligne des Achats : ${x.message}`); });
    const ligneAchats = achats.id ?? achats.ligne_id;
    await assert.rejects(A('tresorerie_corriger_ligne', { ligne_id: ligneAchats, champs: { montant: 500 } }), (x) => x.statut === 409 && x.code === 'champ_achats');
    await A('tresorerie_corriger_ligne', { ligne_id: ligneAchats, champs: { date_echeance: '2027-01-15', moyen: 'virement' } });
  });
  await verifier('W9 un refus de la base est traduit (jamais son texte), l\'écriture est annulée en entier', async () => {
    const avant = (await lire('select count(*)::int as n from public.tresorerie_lignes'))[0].n;
    await assert.rejects(A('tresorerie_ajouter_ligne', { societe: { nom: 'Société A', sens: 'fournisseur' }, montant: 100 }), (e) => e.statut === 409 && e.code === 'societe_existe' && !/Société A/.test(e.message));
    assert.equal((await lire('select count(*)::int as n from public.tresorerie_lignes'))[0].n, avant);
  });
  await verifier('W10 cloisonnement : une ligne d\'un autre espace est introuvable, jamais modifiée', async () => {
    espace = 'esp-b';
    await assert.rejects(A('tresorerie_marquer_urgent', { ligne_id: ligne, urgent: true }), (e) => e.statut === 404);
    espace = 'esp-a';
  });
  await verifier('W11 la base ferme quand la personne n\'est pas dans tresorerie_acces : 403 sur chaque écriture', async () => {
    await assert.rejects(service.executer(NAV('bob@exemple.test'), { action: 'tresorerie_regler', echeance_id: echeance }), (e) => e.statut === 403 && e.code === 'tresorerie_droit_refuse');
  });
  await verifier('W12 corriger la date ou le moyen d\'un paiement : « payer » sur une échéance déjà payée change la date, sans la remettre à payer', async () => {
    const n = await A('tresorerie_ajouter_ligne', { societe_id: societe, numero: 'F-12', date_piece: '2026-12-01', montant: 5000, date_echeance: '2026-12-31' });
    await A('tresorerie_regler', { echeance_id: n.echeance_id, date: '2026-12-10', moyen: 'virement' });
    await A('tresorerie_regler', { echeance_id: n.echeance_id, date: '2026-12-11', moyen: 'cheque' });
    const e = (await A('tresorerie_lire_fenetre', { echeance_id: n.echeance_id })).echeances.find((x) => x.echeance_id === n.echeance_id);
    assert.equal(e.solde, true);
    assert.equal(e.regle_le, '2026-12-11');
    assert.equal(e.moyen, 'cheque');
  });
  // H1 (17/12/2026) : l'écran « Historique ». La règle « défaisable » de la porte globale = celle de la base (083) : une date lue posée par la routine APRÈS un paiement ne l'empêche pas
  // d'être défait ; un changement plus ancien de la même ligne sort « plus_recent » et la base le refuse.
  await verifier('H1-5 porte globale : regler suivi d\'une date lue de la routine reste défaisable (la base l\'accepte) ; un changement plus ancien sort plus_recent (la base le refuse)', async () => {
    const n = await A('tresorerie_ajouter_ligne', { societe: { nom: 'Société H', sens: 'fournisseur' }, numero: 'F-H1', date_piece: '2026-12-01', montant: 10000, date_echeance: '2026-12-31' });
    await A('tresorerie_marquer_urgent', { ligne_id: n.id, urgent: true });
    await A('tresorerie_regler', { echeance_id: n.echeance_id, date: '2026-12-10', moyen: 'virement' });
    // La routine pose une date lue (insertion directe du propriétaire, comme outils/base/tester-pont.mjs) : une entrée plus récente que le paiement.
    await admin.query("select set_config('app.espace_id', 'esp-a', false)");
    await admin.query("insert into public.tresorerie_historique (ligne_id, echeance_id, action, qui, quand, apres) values ($1, $2, 'date_lue', 'base', now(), '{\"date_lue\": \"2026-12-31\"}'::jsonb)", [n.id, n.echeance_id]);
    const jour = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Europe/Paris' }).format(new Date());
    const g = await A('tresorerie_lire_historique_global', { du: jour, au: jour, limite: 200 });
    const deLaLigne = g.entrees.filter((x) => x.ligne_id === n.id);
    assert.deepEqual(deLaLigne.map((x) => x.action).slice(0, 3), ['date_lue', 'regler', 'urgent']);
    const regler = deLaLigne.find((x) => x.action === 'regler');
    const urgent = deLaLigne.find((x) => x.action === 'urgent');
    assert.deepEqual([regler.defaisable, regler.raison], [true, null]);
    assert.deepEqual([urgent.defaisable, urgent.raison], [false, 'plus_recent']);
    assert.equal(regler.societe, 'Société H');
    assert.equal(regler.montant, 10000);
    assert.ok(regler.echeance_ouvrir);
    await assert.rejects(A('tresorerie_defaire', { historique_id: urgent.id }), (e) => e.statut === 409 && e.code === 'defaire_impossible');
    await A('tresorerie_defaire', { historique_id: regler.id });
    const apres = (await A('tresorerie_lire_historique_global', { du: jour, au: jour, limite: 200 })).entrees.filter((x) => x.ligne_id === n.id);
    assert.equal(apres[0].action, 'defaire');
    assert.equal(apres[0].defait_de.action, 'regler');
    assert.deepEqual([apres.find((x) => x.id === regler.id).defait, apres.find((x) => x.id === urgent.id).defaisable], [true, true]);
    // Même réponse que la lecture d'une ligne (la fenêtre « Modifier une facture ») pour le défaisable.
    const fenetre = (await A('tresorerie_lire_historique', { ligne_id: n.id })).entrees;
    for (const x of fenetre) assert.equal(apres.find((y) => y.id === x.id)?.defaisable, x.defaisable, x.action);
  });

  // ———————————————————————————————————————————————————————————————————————————————————————
  // D2a (TM.14) : « Ajouter un décaissement / un encaissement » : la porte `tresorerie_ajouter_mouvement` contre la VRAIE base (migrations 120 et 122). Données inventées.
  // ———————————————————————————————————————————————————————————————————————————————————————
  const jourParis = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Europe/Paris' }).format(new Date());
  const plus = (n) => { const d = new Date(`${jourParis}T00:00:00Z`); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };
  await admin.query("select set_config('app.espace_id', 'esp-a', false)");
  await admin.query('select public.crmsql_poser_etiquettes_protegees()');
  const etiq = async (code, esp = 'esp-a') => { await admin.query("select set_config('app.espace_id', $1, false)", [esp]); return (await admin.query('select id from public.crmsql_etiquettes where code = $1 and espace_id = $2', [code, esp])).rows[0].id; };
  const ETIQ_ORGA = await etiq('organisme');             // D2c : les cinq types ; un type d'organisation, un type de personne (le genre se déduit du type : plus de « genre » dans nouvelle_fiche)
  const ETIQ_PART = await etiq('client_particulier');
  const ETIQ_ENTR = await etiq('client_entreprise');
  await admin.query("select set_config('app.espace_id', 'esp-a', false)");
  const nbFiches = async () => (await lire("select (select count(*) from public.crmsql_organisations where espace_id = 'esp-a') + (select count(*) from public.crmsql_personnes where espace_id = 'esp-a') as n"))[0].n * 1;
  const nbLignes = async () => (await lire("select count(*)::int as n from public.tresorerie_lignes where espace_id = 'esp-a'"))[0].n;
  const M = (d) => A('tresorerie_ajouter_mouvement', d);
  // Une écriture directe dans le répertoire par le propriétaire de la base (semeur du test) : l'espace et la personne sont posés pour la transaction.
  const adminFiche = async (sql, valeurs, esp = 'esp-a') => {
    const c = await admin.connect();
    try {
      await c.query('begin');
      await c.query("select set_config('app.espace_id', $1, true), set_config('app.utilisateur', 'semeur@exemple.test', true), set_config('app.par_ou', 'ecran', true)", [esp]);
      const r = await c.query(sql, valeurs);
      await c.query('commit');
      return r;
    } catch (e) { await c.query('rollback').catch(() => {}); throw e; } finally { c.release(); }
  };
  const fournisseur = (await admin.query("insert into public.fournisseurs (espace_id, nom) values ('esp-a', 'Fournisseur A') returning id")).rows[0].id;
  const sortie = (qui, montant = 10000, echeance = plus(10)) => M({ sens: 'sortie', avec_qui: qui, montant, echeance });
  const ligneDe = async (id) => (await lire('select sens, fournisseur_id, personne_id, organisation_id, societe_id, facture_id, montant_ttc::text as montant, origine, avoir from public.tresorerie_lignes where id = $1', [id]))[0];
  let orgA = null;
  let persA = null;
  await verifier('TM.14a « + Créer » une organisation et le décaissement : UNE transaction, fiche et mouvement écrits, étiquette posée, par_ou = ecran, échéance rendue', async () => {
    const f0 = await nbFiches();
    const r = await M({ sens: 'sortie', nouvelle_fiche: { nom: 'Fiche A', etiquette_id: ETIQ_ORGA }, montant: 12345, echeance: plus(10) });
    assert.equal(r.ok, true);
    assert.ok(r.id && r.echeance_id);
    assert.deepEqual(Object.keys(r).sort(), ['avertissements', 'echeance_id', 'id', 'ok']);
    assert.equal(await nbFiches(), f0 + 1);
    const l = await ligneDe(r.id);
    assert.equal(l.sens, 'fournisseur');
    assert.equal(l.montant, '123.45');
    assert.equal(l.origine, 'saisie');
    assert.equal(l.societe_id, null);
    orgA = l.organisation_id;
    assert.ok(orgA);
    assert.equal((await lire('select count(*)::int as n from public.crmsql_organisations_etiquettes where organisation_id = $1 and etiquette_id = $2 and actif', [orgA, ETIQ_ORGA]))[0].n, 1);
    const e = await lire('select id, rang, date_saisie::text as d from public.tresorerie_echeances where ligne_id = $1 and remplacee_le is null', [r.id]);
    assert.deepEqual([e.length, e[0].id, e[0].rang, e[0].d], [1, r.echeance_id, 1, plus(10)]);
    const h = await lire('select action, par_ou from public.tresorerie_historique where ligne_id = $1', [r.id]);
    assert.deepEqual(h.map((x) => [x.action, x.par_ou]), [['creer_ligne', 'ecran']]);
  });
  await verifier('TM.14a « + Créer » une personne et l\'encaissement (sens entrée), avec une étiquette « Client »', async () => {
    const r = await M({ sens: 'entree', nouvelle_fiche: { nom: 'Fiche B', etiquette_id: ETIQ_PART }, montant: 100000, echeance: plus(5) });
    const l = await ligneDe(r.id);
    assert.equal(l.sens, 'client');
    persA = l.personne_id;
    assert.ok(persA && !l.organisation_id && !l.fournisseur_id);
    assert.equal(l.montant, '1000.00');
  });
  await verifier('TM.14a la fiche choisie (sans « + Créer ») : fournisseur des Achats, personne, organisation ; sens et clé justes ; rien d\'autre n\'est écrit', async () => {
    const f0 = await nbFiches();
    const a = await ligneDe((await sortie({ genre: 'fournisseur', id: fournisseur })).id);
    const b = await ligneDe((await M({ sens: 'entree', avec_qui: { genre: 'personne', id: persA }, montant: 5000, echeance: plus(3) })).id);
    const c = await ligneDe((await sortie({ genre: 'organisation', id: orgA })).id);
    assert.deepEqual([a.sens, a.fournisseur_id, a.personne_id, a.organisation_id], ['fournisseur', fournisseur, null, null]);
    assert.deepEqual([b.sens, b.personne_id, b.fournisseur_id, b.organisation_id], ['client', persA, null, null]);
    assert.deepEqual([c.sens, c.organisation_id, c.fournisseur_id, c.personne_id], ['fournisseur', orgA, null, null]);
    assert.equal(await nbFiches(), f0);
  });
  await verifier('TM.14a tout ou rien : le mouvement est refusé (montant 0, date absente, étiquette inconnue) → AUCUNE fiche, AUCUN mouvement ; chaque refus est traduit', async () => {
    const f0 = await nbFiches();
    const l0 = await nbLignes();
    const h0 = (await lire('select count(*)::int as n from public.journal_modifications'))[0].n;
    const nouvelle = { nom: 'Fiche Z', etiquette_id: ETIQ_ORGA };
    await assert.rejects(M({ sens: 'sortie', nouvelle_fiche: nouvelle, montant: 0, echeance: plus(1) }), (e) => e.statut === 400 && e.code === 'montant_invalide' && /supérieur à 0/.test(e.message));
    await assert.rejects(M({ sens: 'sortie', nouvelle_fiche: nouvelle, montant: 100 }), (e) => e.statut === 400 && e.code === 'date_obligatoire' && /échéance/.test(e.message));
    await assert.rejects(M({ sens: 'sortie', nouvelle_fiche: { ...nouvelle, etiquette_id: '00000000-0000-4000-8000-000000000000' }, montant: 100, echeance: plus(1) }), (e) => e.statut === 404 && e.code === 'etiquette_introuvable');
    await assert.rejects(M({ sens: 'sortie', nouvelle_fiche: { ...nouvelle, nom: '---' }, montant: 100, echeance: plus(1) }), (e) => e.statut === 400 && e.code === 'nom_invalide');
    assert.equal(await nbFiches(), f0, 'aucune fiche créée');
    assert.equal(await nbLignes(), l0, 'aucun mouvement');
    assert.equal((await lire('select count(*)::int as n from public.journal_modifications'))[0].n, h0, 'aucun journal');
  });
  await verifier('TM.14a refus de T1 traduits : avec_qui, fiche introuvable, fiche archivée, montant à trois décimales ; jamais un 500, jamais le texte brut', async () => {
    const inconnue = '11111111-1111-4111-8111-111111111111';
    await assert.rejects(sortie({ genre: 'personne', id: inconnue }), (e) => e.statut === 404 && e.code === 'fiche_introuvable' && /n'existe plus/.test(e.message));
    await assert.rejects(sortie({ genre: 'fournisseur', id: inconnue }), (e) => e.statut === 404 && e.code === 'fiche_introuvable');
    const arch = await M({ sens: 'sortie', nouvelle_fiche: { nom: 'Fiche Archivee', etiquette_id: ETIQ_ORGA }, montant: 100, echeance: plus(1) });
    const idArch = (await ligneDe(arch.id)).organisation_id;
    await adminFiche('select public.crmsql_archiver_organisation($1::uuid, $2::text, null)', [idArch, 'semeur@exemple.test']);
    const l0 = await nbLignes();
    await assert.rejects(sortie({ genre: 'organisation', id: idArch }), (e) => e.statut === 409 && e.code === 'fiche_archivee' && /archivée/.test(e.message));
    assert.equal(await nbLignes(), l0);
    await assert.rejects(M({ sens: 'sortie', montant: 100, echeance: plus(1) }), (e) => e.statut === 400 && e.code === 'demande_invalide');   // ni avec_qui ni nouvelle_fiche : refusé AVANT la base
    await assert.rejects(M({ sens: 'sortie', avec_qui: { genre: 'organisation', id: orgA }, nouvelle_fiche: { nom: 'Fiche Y', etiquette_id: ETIQ_ORGA }, montant: 100, echeance: plus(1) }), (e) => e.statut === 400 && e.code === 'demande_invalide');   // les deux : refusé
  });
  await verifier('TM.14a doublon de nom : 409 doublon_nom, details.fiche_existante = { genre, id } SANS nom ; rien n\'est créé ; « Créer quand même » (confirmer_doublon) crée la fiche ET le mouvement', async () => {
    const f0 = await nbFiches();
    const l0 = await nbLignes();
    const e = await M({ sens: 'sortie', nouvelle_fiche: { nom: 'fiche  a', etiquette_id: ETIQ_ORGA }, montant: 100, echeance: plus(1) }).catch((x) => x);
    assert.equal(e.statut, 409);
    assert.equal(e.code, 'doublon_nom');
    assert.deepEqual(e.details, { fiche_existante: { genre: 'organisation', id: orgA } });
    assert.ok(!/Fiche A/i.test(JSON.stringify([e.message, e.details])), 'aucun nom dans l\'erreur');
    assert.equal(await nbFiches(), f0);
    assert.equal(await nbLignes(), l0);
    const r = await M({ sens: 'sortie', nouvelle_fiche: { nom: 'fiche  a', etiquette_id: ETIQ_ORGA, confirmer_doublon: true }, montant: 100, echeance: plus(1) });
    assert.equal(await nbFiches(), f0 + 1);
    assert.equal(await nbLignes(), l0 + 1);
    assert.notEqual((await ligneDe(r.id)).organisation_id, orgA);
  });
  await verifier('TD.15 les cinq types : chaque type crée la fiche dans la bonne table (genre déduit du type) ; une clé « genre » est refusée ; une étiquette libre (sans code) = type_obligatoire ; doublon croisé personne / organisation = 409 avec le BON genre', async () => {
    const attendu = { client_particulier: 'personne', salarie: 'personne', client_entreprise: 'organisation', fournisseur: 'organisation', organisme: 'organisation' };
    for (const [code, genre] of Object.entries(attendu)) {
      const r = await M({ sens: 'sortie', nouvelle_fiche: { nom: `Type ${code}`, etiquette_id: await etiq(code) }, montant: 100, echeance: plus(2) });
      const l = await ligneDe(r.id);
      assert.deepEqual([l.personne_id !== null, l.organisation_id !== null], genre === 'personne' ? [true, false] : [false, true], code);
      const table = genre === 'personne' ? 'crmsql_personnes' : 'crmsql_organisations';
      assert.equal((await lire(`select count(*)::int as n from public.${table} where id = $1`, [l.personne_id ?? l.organisation_id]))[0].n, 1, `${code} : dans la table ${table}`);
      // TD.16 (base jetable) : la fenêtre « Modifier une facture » rend le type de la ligne, lu par la vraie requête SQL_TYPES_DES_LIGNES.
      const fen = await A('tresorerie_lire_fenetre', { echeance_id: r.echeance_id });
      const ligne = fen.echeances.find((e) => e.ligne_id === r.id);
      assert.ok(ligne, `${code} : la ligne est dans la fenêtre`);
      assert.equal(ligne.type?.code, code, `${code} : type rendu par la fenêtre`);
      assert.equal(ligne.type_raison, null);
    }
    // Un fournisseur des Achats (pas une fiche du répertoire) est lu « fournisseur » ; une ligne de l'ancien modèle (société) dit « ancien_modele ».
    const rf = await sortie({ genre: 'fournisseur', id: fournisseur });
    const fenF = await A('tresorerie_lire_fenetre', { echeance_id: rf.echeance_id });
    assert.equal(fenF.echeances.find((e) => e.ligne_id === rf.id)?.type?.code, 'fournisseur', 'fournisseur des Achats');
    const ancien = fenF.echeances.find((e) => e.type_raison === 'ancien_modele');
    if (ancien) assert.equal(ancien.type, null, 'ancien modèle : pas de type');
    await assert.rejects(M({ sens: 'sortie', nouvelle_fiche: { genre: 'organisation', nom: 'Fiche Genre', etiquette_id: ETIQ_ORGA }, montant: 100, echeance: plus(1) }), (e) => e.statut === 400 && e.code === 'demande_invalide');
    await adminFiche("do $$ begin perform set_config('app.crmsql_porte', '1', true); insert into public.crmsql_etiquettes (nom, couleur) values ('Libre D2c', '#3fbf7f'); end $$");
    const libre = (await lire("select id from public.crmsql_etiquettes where nom = 'Libre D2c' and espace_id = 'esp-a'"))[0].id;
    await assert.rejects(M({ sens: 'sortie', nouvelle_fiche: { nom: 'Fiche Libre', etiquette_id: libre }, montant: 100, echeance: plus(1) }), (e) => e.statut === 400 && e.code === 'type_obligatoire');
    // Doublon croisé : « Fiche B » est une PERSONNE ; une organisation du même nom est un doublon, et la fiche trouvée est dite « personne ».
    const x = await M({ sens: 'sortie', nouvelle_fiche: { nom: 'FICHE  b', etiquette_id: ETIQ_ORGA }, montant: 100, echeance: plus(1) }).catch((e) => e);
    assert.equal(x.statut, 409);
    assert.deepEqual([x.code, x.details.fiche_existante.genre, x.details.fiche_existante.id], ['doublon_nom', 'personne', persA]);
    assert.ok(!/Fiche B/i.test(JSON.stringify([x.message, x.details])), 'aucun nom dans l\'erreur');
    // Et l'inverse : « Fiche A » est une ORGANISATION ; une personne du même nom est un doublon, la fiche trouvée est dite « organisation ».
    const y = await M({ sens: 'sortie', nouvelle_fiche: { nom: 'fiche a', etiquette_id: ETIQ_PART }, montant: 100, echeance: plus(1) }).catch((e) => e);
    assert.deepEqual([y.statut, y.code, y.details.fiche_existante.genre, y.details.fiche_existante.id], [409, 'doublon_nom', 'organisation', orgA]);
    const z = await M({ sens: 'sortie', nouvelle_fiche: { nom: 'fiche a', etiquette_id: ETIQ_PART, confirmer_doublon: true }, montant: 100, echeance: plus(1) });
    assert.ok((await ligneDe(z.id)).personne_id, '« Créer quand même » crée la personne');
  });
  await verifier('TM.14a avec delegation : la fiche, le mouvement et la délégation en UNE transaction (délégation posée sur l\'échéance rendue) ; refusée pour un encaissement', async () => {
    const r = await M({ sens: 'sortie', nouvelle_fiche: { nom: 'Fiche D', etiquette_id: ETIQ_PART }, montant: 20000, echeance: plus(8), delegation: true });
    const e = (await lire('select delegation from public.tresorerie_echeances where id = $1', [r.echeance_id]))[0];
    assert.equal(e.delegation, true);
    assert.deepEqual((await histo(r.id)), ['creer_ligne', 'delegation']);
    await assert.rejects(M({ sens: 'entree', avec_qui: { genre: 'personne', id: persA }, montant: 100, echeance: plus(1), delegation: true }), (x) => x.statut === 400 && x.code === 'demande_invalide');
    // Une délégation qui échoue annule TOUT (ici : la personne en face est introuvable avant même la délégation ; on prouve l'inverse par la fiche créée ci-dessus : une seule fois).
    assert.equal((await lire("select count(*)::int as n from public.crmsql_personnes where nom = 'Fiche D'"))[0].n, 1);
  });
  await verifier('TM.14a les clés interdites (qui, espace, par_ou, voie) et inconnues sont refusées AVANT la base', async () => {
    for (const k of ['qui', 'espace', 'espace_id', 'par_ou', 'voie', 'societe_id', 'avoir']) {
      const v0 = await nbLignes();
      await assert.rejects(M({ sens: 'sortie', avec_qui: { genre: 'organisation', id: orgA }, montant: 100, echeance: plus(1), [k]: 'x' }), (e) => e.statut === 400 && e.code === 'demande_invalide', k);
      assert.equal(await nbLignes(), v0);
    }
    // N° et date de facture sont des clés permises (30/12/2026), mais leur forme reste contrôlée avant la base.
    const lignesAvant = await nbLignes();
    for (const mal of [{ numero: 12 }, { numero: 'x'.repeat(101) }, { date_piece: '2026-02-30' }]) {
      await assert.rejects(M({ sens: 'sortie', avec_qui: { genre: 'organisation', id: orgA }, montant: 100, echeance: plus(1), ...mal }), (e) => e.statut === 400 && e.code === 'demande_invalide', JSON.stringify(mal));
    }
    assert.equal(await nbLignes(), lignesAvant);
    await assert.rejects(M({ sens: 'sortie', avec_qui: { genre: 'societe', id: orgA }, montant: 100, echeance: plus(1) }), (e) => e.statut === 400);
    await assert.rejects(M({ sens: 'sortie', avec_qui: { genre: 'organisation', id: orgA }, montant: 10.5, echeance: plus(1) }), (e) => e.statut === 400);
    await assert.rejects(M({ sens: 'sortie', avec_qui: { genre: 'organisation', id: orgA }, montant: -100, echeance: plus(1) }), (e) => e.statut === 400);
    await assert.rejects(M({ sens: 'sortie', avec_qui: { genre: 'organisation', id: orgA }, montant: 100, echeance: '2026-02-30' }), (e) => e.statut === 400);
  });
  const pieceDe = async (id) => (await lire('select numero, date_piece::text as d from public.tresorerie_lignes where id = $1', [id]))[0];
  await verifier('TM.14a « + Créer » avec N° et date de facture : écrits sur le mouvement, dans la même transaction', async () => {
    const r = await M({ sens: 'sortie', avec_qui: { genre: 'organisation', id: orgA }, montant: 100, echeance: plus(1), numero: ' F-900 ', date_piece: '2026-12-01' });
    assert.deepEqual(await pieceDe(r.id), { numero: 'F-900', d: '2026-12-01' });
    assert.deepEqual(await histo(r.id), ['creer_ligne', 'corriger']);
  });
  await verifier('TM.14e deux espaces : une fiche (ou un fournisseur) de l\'autre espace = fiche_introuvable, rien d\'écrit ; une « + Créer » dans l\'autre espace y reste (même nom permis)', async () => {
    const l0 = await nbLignes();
    espace = 'esp-b';
    try {
      await assert.rejects(sortie({ genre: 'organisation', id: orgA }), (e) => e.statut === 404 && e.code === 'fiche_introuvable');
      await assert.rejects(sortie({ genre: 'personne', id: persA }), (e) => e.statut === 404 && e.code === 'fiche_introuvable');
      await assert.rejects(sortie({ genre: 'fournisseur', id: fournisseur }), (e) => e.statut === 404 && e.code === 'fiche_introuvable');
      // l'étiquette de l'espace a n'existe pas dans l'espace b : refusée, rien d'écrit
      await assert.rejects(M({ sens: 'sortie', nouvelle_fiche: { nom: 'Fiche X', etiquette_id: ETIQ_ORGA }, montant: 1, echeance: plus(1) }), (e) => e.statut === 404 && e.code === 'etiquette_introuvable');
      // les étiquettes protégées de l'espace b se posent à la première utilisation du répertoire
      await adminFiche('select public.crmsql_poser_etiquettes_protegees()', [], 'esp-b');
      const etiqB = (await adminFiche("select id from public.crmsql_etiquettes where code = 'organisme' and espace_id = 'esp-b'", [], 'esp-b')).rows[0].id;
      await M({ sens: 'sortie', nouvelle_fiche: { nom: 'Fiche A', etiquette_id: etiqB }, montant: 100, echeance: plus(1) });   // même nom que celle de l'espace a : pas un doublon
      assert.equal((await adminFiche("select count(*)::int as n from public.crmsql_organisations where nom = 'Fiche A' and espace_id = 'esp-b'", [], 'esp-b')).rows[0].n, 1);
    } finally { espace = 'esp-a'; }
    assert.equal(await nbLignes(), l0, 'rien dans l\'espace a');
    assert.equal((await lire("select count(*)::int as n from public.crmsql_organisations where nom = 'Fiche A' and espace_id = 'esp-a'"))[0].n, 1, 'une seule Fiche A dans l\'espace a');
  });
  await verifier('TM.14f le « qui » du journal des fiches = l\'e-mail VÉRIFIÉ de l\'appelant (jamais lu dans la demande)', async () => {
    const r = await M({ sens: 'sortie', nouvelle_fiche: { nom: 'Fiche Q', etiquette_id: ETIQ_ORGA }, montant: 100, echeance: plus(1) });
    const id = (await ligneDe(r.id)).organisation_id;
    const j = await lire("select qui, action from public.journal_modifications where table_nom = 'crmsql_organisations' and enregistrement_id = $1 order by 1", [id]);
    assert.ok(j.length >= 1 && j.every((x) => x.qui === 'alice@exemple.test'), JSON.stringify(j));
    await assert.rejects(M({ sens: 'sortie', nouvelle_fiche: { nom: 'Fiche R', etiquette_id: ETIQ_ORGA }, montant: 100, echeance: plus(1), qui: 'intrus@exemple.test' }), (e) => e.statut === 400);
    assert.equal((await lire("select count(*)::int as n from public.crmsql_organisations where nom = 'Fiche R'"))[0].n, 0);
  });

  // (b) Les gestes de « Modifier une facture » sur un mouvement du nouveau modèle, pour chacun des trois genres : chacun est PROUVÉ, puis son « défaire » ; les gestes refusés le sont par le service.
  const PERMIS = async (genre, id, nom) => {
    const r = await sortie({ genre, id }, 30000, plus(7));
    const ligne = r.id;
    const ech = r.echeance_id;
    const derniere = async () => (await A('tresorerie_lire_historique', { ligne_id: ligne })).entrees.find((x) => x.defaisable);
    const echeance = async () => (await lire('select date_saisie::text as d, regle_le::text as regle, moyen, delegation, delegation_payee_le::text as dp from public.tresorerie_echeances where id = $1', [ech]))[0];
    const fiche = async () => (await ligneDe(ligne));
    const ligneUrgent = async () => (await lire('select urgent, montant_ttc::text as m, archive_le is not null as retiree from public.tresorerie_lignes where id = $1', [ligne]))[0];
    // changer la date, puis défaire
    await A('tresorerie_changer_date', { echeance_id: ech, date: plus(20) });
    assert.equal((await echeance()).d, plus(20), `${nom} changer_date`);
    await A('tresorerie_defaire', { historique_id: (await derniere()).id });
    assert.equal((await echeance()).d, plus(7), `${nom} défaire changer_date`);
    // urgent
    await A('tresorerie_marquer_urgent', { ligne_id: ligne, urgent: true });
    assert.equal((await ligneUrgent()).urgent, true, `${nom} urgent`);
    await A('tresorerie_defaire', { historique_id: (await derniere()).id });
    assert.equal((await ligneUrgent()).urgent, false, `${nom} défaire urgent`);
    // payé / reçu, remettre à payer
    await A('tresorerie_regler', { echeance_id: ech, date: jourParis, moyen: 'virement' });
    assert.equal((await echeance()).regle, jourParis, `${nom} regler`);
    await A('tresorerie_remettre_a_payer', { echeance_id: ech });
    assert.equal((await echeance()).regle, null, `${nom} remettre à payer`);
    await A('tresorerie_defaire', { historique_id: (await derniere()).id });   // défait la remise à payer : redevient payé
    assert.equal((await echeance()).regle, jourParis, `${nom} défaire remettre_a_payer`);
    await A('tresorerie_remettre_a_payer', { echeance_id: ech });
    // corriger le montant, l'échéance et le moyen (PERMIS), puis défaire
    await A('tresorerie_corriger_ligne', { ligne_id: ligne, champs: { montant: 45000, date_echeance: plus(12), moyen: 'cheque' } });
    assert.equal((await ligneUrgent()).m, '450.00', `${nom} corriger montant`);
    assert.deepEqual([(await echeance()).d, (await echeance()).moyen], [plus(12), 'cheque'], `${nom} corriger échéance et moyen`);
    assert.equal((await fiche()).sens, 'fournisseur');
    await A('tresorerie_defaire', { historique_id: (await derniere()).id });
    assert.equal((await ligneUrgent()).m, '300.00', `${nom} défaire corriger`);
    assert.equal((await echeance()).d, plus(7), `${nom} défaire corriger (échéance)`);
    // couper en parts
    await A('tresorerie_decouper', { ligne_id: ligne, parts: [{ date: plus(7), montant: 10000 }, { date: plus(30), montant: 20000 }] });
    assert.equal((await lire('select count(*)::int as n from public.tresorerie_echeances where ligne_id = $1 and remplacee_le is null', [ligne]))[0].n, 2, `${nom} découper`);
    // « couper en parts » ne se défait pas (la liste ACTIONS_DEFAISABLES de la 083 ne le contient pas) : le service ne le propose pas, la base non plus. On le redécoupe.
    assert.equal((await derniere()), undefined, `${nom} : découper n'est pas défaisable`);
    await A('tresorerie_redecouper_reste', { ligne_id: ligne, parts: [{ date: plus(7), montant: 15000 }, { date: plus(30), montant: 15000 }] });
    assert.deepEqual((await lire('select montant::text as m from public.tresorerie_echeances where ligne_id = $1 and remplacee_le is null order by rang', [ligne])).map((x) => x.m), ['150.00', '150.00'], `${nom} redécouper`);
    // délégation, payée par le client
    const e1 = (await lire('select id from public.tresorerie_echeances where ligne_id = $1 and remplacee_le is null order by rang', [ligne]))[0].id;
    await A('tresorerie_delegation', { echeance_id: e1, delegation: true });
    assert.equal((await lire('select delegation from public.tresorerie_echeances where id = $1', [e1]))[0].delegation, true, `${nom} délégation`);
    await A('tresorerie_defaire', { historique_id: (await derniere()).id });
    assert.equal((await lire('select delegation from public.tresorerie_echeances where id = $1', [e1]))[0].delegation, false, `${nom} défaire délégation`);
    await A('tresorerie_delegation', { echeance_id: e1, delegation: true });
    await A('tresorerie_delegation_payee', { echeance_id: e1, date: jourParis });   // « payée par le client » : pas défaisable (la liste de la 083), mais permise
    assert.equal((await lire('select delegation_payee_le::text as d from public.tresorerie_echeances where id = $1', [e1]))[0].d, jourParis, `${nom} délégation payée`);
    // retirer, remettre, historique
    await A('tresorerie_retirer_ligne', { ligne_id: ligne, raison: 'Essai' });
    assert.equal((await ligneUrgent()).retiree, true, `${nom} retirer`);
    await A('tresorerie_defaire', { historique_id: (await derniere()).id });
    assert.equal((await ligneUrgent()).retiree, false, `${nom} défaire retirer`);
    await A('tresorerie_retirer_ligne', { ligne_id: ligne, raison: 'Essai' });
    await A('tresorerie_remettre_ligne', { ligne_id: ligne });
    assert.equal((await ligneUrgent()).retiree, false, `${nom} remettre`);
    assert.ok((await A('tresorerie_lire_historique', { ligne_id: ligne })).entrees.length >= 10);
    // N° et date de facture (PERMIS depuis le 30/12/2026) : posés, vidés, puis « Défaire » remet les valeurs.
    const piece = async () => (await lire('select numero, date_piece::text as d from public.tresorerie_lignes where id = $1', [ligne]))[0];
    await A('tresorerie_corriger_ligne', { ligne_id: ligne, champs: { numero: 'F-1', date_piece: '2026-12-01' } });
    assert.deepEqual(await piece(), { numero: 'F-1', d: '2026-12-01' }, `${nom} corriger numéro et date`);
    await A('tresorerie_corriger_ligne', { ligne_id: ligne, champs: { numero: null, date_piece: null } });
    assert.deepEqual(await piece(), { numero: null, d: null }, `${nom} vider numéro et date`);
    await A('tresorerie_defaire', { historique_id: (await derniere()).id });
    assert.deepEqual(await piece(), { numero: 'F-1', d: '2026-12-01' }, `${nom} défaire vider`);
    // refusés PAR LE SERVICE (aucune ligne ne change) : personne en face, avoir (même avec un numéro permis à côté), relier
    const avant = JSON.stringify([await fiche(), await piece()]);
    for (const champs of [{ societe_id: '11111111-1111-4111-8111-111111111111' }, { avoir: true }, { avoir: true, numero: 'F-2' }, { societe_id: '11111111-1111-4111-8111-111111111111', date_piece: '2026-12-03' }]) {
      await assert.rejects(A('tresorerie_corriger_ligne', { ligne_id: ligne, champs }), (e) => e.statut === 409 && e.code === 'geste_non_permis' && /pas encore possible sur ce mouvement/.test(e.message), `${nom} ${JSON.stringify(champs)}`);
    }
    await assert.rejects(A('tresorerie_relier', { ligne_achats_id: ligne, ligne_autre_id: '22222222-2222-4222-8222-222222222222' }), (e) => e.statut === 409 && e.code === 'geste_non_permis', `${nom} relier`);
    assert.equal(JSON.stringify([await fiche(), await piece()]), avant, `${nom} : rien n'a changé`);
    return ligne;
  };
  const lignesGestes = {};
  for (const [genre, id, nom] of [['fournisseur', null, 'fournisseur'], ['personne', null, 'personne'], ['organisation', null, 'organisation']]) {
    await verifier(`TM.14b gestes permis puis défaits, gestes refusés par le service : mouvement vers ${nom}`, async () => {
      const cle = genre === 'fournisseur' ? fournisseur : genre === 'personne' ? persA : orgA;
      lignesGestes[genre] = await PERMIS(genre, cle, nom);
    });
  }
  await verifier('TM.14b une ligne du VIEUX modèle garde toutes ses corrections (société, numéro, date de pièce) : le service n\'y touche pas', async () => {
    const x = await A('tresorerie_ajouter_ligne', { societe: { nom: 'Société V', sens: 'fournisseur' }, numero: 'F-V1', date_piece: '2026-12-01', montant: 5000, date_echeance: plus(9) });
    await A('tresorerie_corriger_ligne', { ligne_id: x.id, champs: { numero: 'F-V2', date_piece: '2026-12-02', avoir: true } });
    const l = await ligneDe(x.id);
    assert.equal(l.avoir, true);
    assert.equal(l.sens, null);
  });

  // (c) Les lectures directes adaptées : lignes retirées, historique global, sauvegarde complète LUE SOUS L'IDENTITÉ DU ROBOT DE COPIE : nom, sens et signe justes.
  await verifier('TM.14c lignes retirées, historique d\'une ligne, historique global : nom actuel de la fiche, sens et signe justes (sortie −, entrée +) pour les trois genres', async () => {
    const e = await M({ sens: 'entree', avec_qui: { genre: 'organisation', id: orgA }, montant: 7777, echeance: plus(4) });
    await A('tresorerie_retirer_ligne', { ligne_id: e.id, raison: 'Doublon' });
    await A('tresorerie_retirer_ligne', { ligne_id: lignesGestes.fournisseur, raison: 'Doublon' });
    await A('tresorerie_retirer_ligne', { ligne_id: lignesGestes.personne, raison: 'Doublon' });
    const ret = (await A('tresorerie_lire_retirees')).lignes;
    const de = (id) => ret.find((x) => x.ligne_id === id);
    assert.deepEqual([de(e.id).nom, de(e.id).signe, de(e.id).montant], ['Fiche A', 1, 7777]);
    assert.deepEqual([de(lignesGestes.fournisseur).nom, de(lignesGestes.fournisseur).signe], ['Fournisseur A', -1]);
    assert.deepEqual([de(lignesGestes.personne).nom, de(lignesGestes.personne).signe], ['Fiche B', -1]);
    const g = (await A('tresorerie_lire_historique_global', { du: jourParis, au: jourParis, limite: 200 })).entrees;
    const ent = g.find((x) => x.ligne_id === e.id && x.action === 'retirer');
    assert.deepEqual([ent.societe, ent.signe, ent.montant], ['Fiche A', 1, 7777]);
    const sortieG = g.find((x) => x.ligne_id === lignesGestes.fournisseur && x.action === 'retirer');
    assert.deepEqual([sortieG.societe, sortieG.signe], ['Fournisseur A', -1]);
    // le nom lu est celui d'AUJOURD'HUI (décision 58) : une fiche renommée se lit sous son nouveau nom
    const fiche = (await lire('select modifie_le from public.crmsql_organisations where id = $1', [orgA]))[0];
    await adminFiche('select public.crmsql_modifier_organisation($1::uuid, $2::jsonb, $3::timestamptz, false, $4::text, null)', [orgA, JSON.stringify({ nom: 'Fiche A renommée' }), fiche.modifie_le, 'semeur@exemple.test']);
    assert.equal((await A('tresorerie_lire_retirees')).lignes.find((x) => x.ligne_id === e.id).nom, 'Fiche A renommée');
    await A('tresorerie_remettre_ligne', { ligne_id: e.id });
  });
  await verifier('TM.14c sauvegarde complète : par l\'écran PUIS sous l\'identité du ROBOT DE COPIE (rôle porte) : les lignes retirées et l\'historique des trois genres portent le bon nom et le bon signe', async () => {
    const acces = pb.creerAccesBase({ ouvrirConnexion: ouvrir });
    const ROBOT = { voie: 'robot_copie', utilisateur: pb.UTILISATEUR_ROBOT_COPIE };
    const lu = await acces.dansTransaction(await configuration(), ROBOT, true, async (cx) => { await cx.interroger('select public.tresorerie_entrer_copie()'); return tb.lireDonneesSauvegarde(cx); }, null, { repeatableRead: true });
    const c = tb.complementsDepuis(lu.complements);
    const noms = c.retirees.lignes.map((x) => [x.nom, x.montant]);
    assert.ok(noms.some(([n]) => n === 'Fournisseur A') && noms.some(([n]) => n === 'Fiche B'), JSON.stringify(noms));
    assert.ok(c.retirees.lignes.filter((x) => x.nom === 'Fournisseur A').every((x) => x.montant < 0), 'une sortie est négative');
    const h = c.historique.lignes.filter((x) => x.action === 'creer_ligne').map((x) => x.societe);
    assert.ok(h.includes('Fournisseur A') && h.includes('Fiche B') && h.includes('Fiche A renommée'), JSON.stringify(h));
    const rows = lu.rows.filter((x) => x.nom === 'Fiche B');   // le tableau (vue de T1) lu par le robot : l'encaissement vers la personne
    assert.ok(rows.length >= 1 && rows.every((x) => x.sens === 'client'));
    const ecran = await acces.dansTransaction(await configuration(), { voie: 'navigateur', utilisateur: 'alice@exemple.test' }, true, (cx) => tb.lireDonneesSauvegarde(cx), null, { repeatableRead: true });
    assert.deepEqual(tb.complementsDepuis(ecran.complements).retirees.lignes.map((x) => x.nom).sort(), c.retirees.lignes.map((x) => x.nom).sort());
    const x = await service.executer(NAV('alice@exemple.test'), { action: 'tresorerie_exporter_excel', complet: true });
    assert.match(x.nom, /sauvegarde complète/);
  });
  await verifier('TM.14c le tableau, la fenêtre : un mouvement du nouveau modèle apparaît avec son nom, son sens et son signe (les vues de T1, lues telles quelles)', async () => {
    const t = await A('tresorerie_lire_tableau', { mois: plus(5).slice(0, 7) });   // le mois de l'échéance (plus(5)) : en fin de mois, ce n'est plus le mois en cours
    const f = t.lignes.filter((x) => x.nom === 'Fiche B' && x.sens === 'client');
    assert.ok(f.some((x) => x.montant === 100000), JSON.stringify(f.map((x) => [x.nom, x.sens, x.montant])));   // un encaissement : signe +
  });
  await admin.end();
  await pool.end();
} catch (e) {
  echecs += 1;
  console.error(e.message);
} finally {
  jetable.ranger();
}
console.log(echecs ? `${echecs} échec(s)` : 'Tout est bon.');
process.exit(echecs ? 1 : 0);
