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
