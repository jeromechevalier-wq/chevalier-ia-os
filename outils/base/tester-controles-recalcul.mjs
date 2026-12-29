#!/usr/bin/env node
// Joue le VRAI recalcul du statut des contrôles (functions/src/base/controles-recalcul.js, PR A1b) devant un PostgreSQL 17 JETABLE où tout le plan (138 et 202 comprises) est installé :
// la suite d'une écriture, la porte `recalculer_controles` et le contrôle de nuit, avec les vrais rôles. Lancé à part :   node outils/base/tester-controles-recalcul.mjs
// Données inventées. Mêmes prudences que tester-lecture.mjs : refuse PGHOST / DATABASE_URL, prise locale seulement, effacement du seul dossier temporaire créé.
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
const RACINE = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const BIN = process.env.PG_BIN || path.join(os.homedir(), 'Applications/Postgres.app/Contents/Versions/17/bin');
for (const n of ['initdb', 'pg_ctl', 'psql']) if (!fs.existsSync(path.join(BIN, n))) { console.error(`Introuvable : ${path.join(BIN, n)}`); process.exit(2); }
const ENV = { PATH: process.env.PATH || '/usr/bin:/bin', HOME: os.homedir(), TMPDIR: os.tmpdir(), LC_ALL: 'C' };
const lancer = (n, a, entree) => spawnSync(path.join(BIN, n), a, { encoding: 'utf8', env: ENV, ...(entree ? { input: entree } : {}) });
const jetable = baseJetable.creer('pc-', { bin: BIN });
const racine = jetable.dossier;
const D = path.join(racine, 'd');
const port = 55001 + Math.floor(Math.random() * 4900);
let echecs = 0;
const verifier = (nom, fn) => Promise.resolve().then(fn).then(() => console.log(`ok   ${nom}`), (e) => { echecs += 1; console.log(`ÉCHEC ${nom} : ${e.message}`); });

try {
  let r = lancer('initdb', ['-D', D, '-U', 'plan_admin', '--auth=trust', '-E', 'UTF8', '--locale=C', '--no-instructions']);
  if (r.status) throw new Error(r.stderr);
  r = lancer('pg_ctl', ['start', '-D', D, '-w', '-l', path.join(racine, 'log'), '-o', `-k "${racine}" -p ${port} -c listen_addresses='' -c fsync=off`]);
  if (r.status) throw new Error(r.stderr);
  const psql = (base, args, entree) => lancer('psql', ['-X', '-q', '-v', 'ON_ERROR_STOP=1', '-h', racine, '-p', String(port), '-U', 'plan_admin', '-d', base, ...args], entree);
  const jouer = (args, entree, base = 'plan') => { const x = psql(base, args, entree); if (x.status) throw new Error(x.stderr); return x.stdout.trim().split('\n').pop(); };
  jouer(['-c', 'create database plan'], null, 'postgres');
  const dossier = path.join(RACINE, 'outils/base/migrations');
  for (const f of fs.readdirSync(dossier).filter((x) => x.endsWith('.sql')).sort()) jouer(['-f', path.join(dossier, f)]);
  jouer(['-c', 'create role porte_fn login noinherit in role porte, robot_reflets, robot_courrier, robot_lecture']);
  jouer(['-c', "select public.preparer_espace('esp-a'); select public.preparer_espace('esp-vide');"]);
  const admin = (sql) => jouer(['-At'], `set app.espace_id = 'esp-a';\nset app.utilisateur = 'essai@exemple.test';\n${sql}`);

  const require = createRequire(path.join(RACINE, 'functions/package.json'));
  const pg = require('pg');
  const importer = (f) => import(pathToFileURL(path.join(RACINE, f)));
  const { creerTypes } = await importer('functions/src/pilotage/postgres.js');
  const pb = await importer('functions/src/base/porte-base.js');
  const rc = await importer('functions/src/base/controles-recalcul.js');
  const pool = new pg.Pool({ host: racine, port, user: 'porte_fn', database: 'plan', max: 3, types: creerTypes(pg.types) });
  const ouvrir = async () => { const c = await pool.connect(); return { interroger: (s, v) => (v?.length ? c.query(s, v) : c.query(s)), liberer: (x) => c.release(x ? true : undefined) }; };
  let espace = 'esp-a';
  const configuration = async () => pb.validerConfiguration(JSON.stringify({ instance: 'projet-essai:europe-west9:base', base: 'plan', utilisateur: 'porte_fn', mot_de_passe: 'x', espace, bucket: 'reserve-essai', cle_liens: 'k'.repeat(48), origines: [] }));
  const journal = [];
  const service = rc.creerServiceRecalculControles({ lireConfiguration: configuration, ouvrirConnexion: ouvrir, journal: (e) => journal.push(e), budgetMs: 20000, pauseMs: 0,
    lireIdentite: async () => ({ fiche: { raison_sociale: 'Entreprise Essai', siren: '552100554' }, ancien: null, incomplet: false }) });
  pb.brancherApresEcriture(service.apresEcriture);
  const acces = pb.creerAccesBase({ ouvrirConnexion: ouvrir });
  const N8N = { voie: 'n8n', utilisateur: 'n8n' };
  const nouvelle = async (numero, nom = 'Fournisseur Essai') => acces.dansTransaction(await configuration(), N8N, false, async (cx) => (await cx.interroger(
    "insert into public.factures (fournisseur, numero, date_facture, montant_ht, montant_tva, montant_ttc, extraction) values ($2, $1, date '2032-03-01', 100, 20, 120, '{\"fournisseur\":{\"siren\":\"732829320\"}}'::jsonb) returning id", [numero, nom])).rows[0].id);
  const file = () => Number(admin("select count(*) from public.factures_controles_a_refaire where archive_le is null and espace_id = 'esp-a'"));
  const statuts = () => JSON.parse(admin("select coalesce(json_agg(json_build_object('id', facture_id, 'etat', etat, 'pastille', pastille) order by facture_id), '[]') from public.factures_controles where archive_le is null and espace_id = 'esp-a'"));
  const nuit = () => service.controleDeNuit();

  await verifier('A1-13 espace vide : la nuit dit 0 contrôlée, 0 écart, sans erreur', async () => {
    espace = 'esp-vide';
    const n = await nuit();
    assert.deepEqual([n.motif, n.controlees, n.ecarts, n.manquants, n.en_trop], ['ok', 0, 0, 0, 0]);
    espace = 'esp-a';
  });
  let a; let b;
  const ECRAN = { voie: 'navigateur', utilisateur: 'personne@exemple.test' };
  const geste = async () => acces.dansTransaction(await configuration(), ECRAN, false, async () => null); // une écriture de l'écran, sans rien changer
  await verifier('A1-3 une facture arrivée par n8n attend dans la file ; la prochaine écriture de l’écran la contrôle (voie routine, vrais droits)', async () => {
    a = await nouvelle('F-A1B-1');
    assert.equal(statuts().length, 0, 'n8n ne calcule pas');
    assert.ok(file() > 0);
    await geste();
    assert.equal(statuts().length, 1, `journal : ${JSON.stringify(journal.slice(-3))}`);
    assert.equal(file(), 0);
  });
  await verifier('A1-4 une seconde facture du même fournisseur arrive : les deux sont contrôlées (la nuit, ensuite, prouve que tout le groupe est à jour)', async () => {
    b = await nouvelle('F-A1B-2', 'Fournisseur Essai Bis');
    assert.notEqual(b, a);
    await geste();
    assert.equal(statuts().length, 2);
    assert.equal(file(), 0);
  });
  await verifier('A1-14 la nuit : aucun écart après les recalculs', async () => {
    const n = await nuit();
    assert.deepEqual([n.motif, n.controlees, n.ecarts, n.manquants, n.en_trop], ['ok', 2, 0, 0, 0], JSON.stringify(journal.slice(-1)));
  });
  await verifier('A1-14 un statut faussé à la main : la nuit le signale, ne répare pas ; l’ouverture après une demande le répare', async () => {
    admin(`set session_replication_role = replica; update public.factures_controles set pastille = jsonb_set(pastille, '{texte}', '"faux"') where facture_id = '${a}'`);
    const n = await nuit();
    assert.deepEqual([n.motif, n.ecarts], ['ecart', 1]);
    assert.equal(journal.at(-1).severity, 'ERROR');
    assert.equal(statuts().find((x) => x.id === a).pastille.texte, 'faux', 'pas de réparation en silence');
    pb.brancherApresEcriture(null); // la demande reste dans la file, comme si le recalcul d'après écriture avait échoué
    await acces.dansTransaction(await configuration(), { voie: 'navigateur', utilisateur: 'personne@exemple.test' }, false, async (cx) => { await cx.interroger("select public.factures_controles_demander('toutes', null, 'serveur')"); });
    pb.brancherApresEcriture(service.apresEcriture);
    assert.equal(file(), 1);
    assert.equal((await nuit()).en_attente, 1, 'un écart expliqué par une demande en attente n’est pas compté');
    const bilan = await service.executer({ voie: 'navigateur', email: 'lecteur@exemple.test' }, { action: rc.ACTION_RECALCULER });
    assert.deepEqual(bilan, { traitees: 1, restantes: 0 });
    assert.notEqual(statuts().find((x) => x.id === a).pastille.texte, 'faux');
    assert.equal(file(), 0);
  });
  await verifier('202 une agence créée redemande un contrôle, traité après l’écriture', async () => {
    const avant = Number(admin("select count(*) from public.factures_controles_a_refaire where raison = 'fournisseur' and espace_id = 'esp-a'"));
    await acces.dansTransaction(await configuration(), { voie: 'navigateur', utilisateur: 'personne@exemple.test' }, false, async (cx) => {
      const f = (await cx.interroger("insert into public.fournisseurs (nom, siren) values ('Fournisseur Agence Essai', '732829320') returning id")).rows[0].id;
      await cx.interroger("insert into public.etablissements_fournisseur (fournisseur_id, siret, ville) values ($1, '73282932000017', 'Essaiville')", [f]);
    });
    assert.ok(Number(admin("select count(*) from public.factures_controles_a_refaire where raison = 'fournisseur' and espace_id = 'esp-a'")) > avant);
    assert.equal(file(), 0);
    const n = await nuit();
    assert.deepEqual([n.ecarts, n.manquants, n.en_trop], [0, 0, 0]);
  });
  await verifier('A1-7 une écriture annulée ne laisse aucune demande et ne recalcule rien', async () => {
    const lignes = journal.length;
    await assert.rejects(acces.dansTransaction(await configuration(), N8N, false, async (cx) => {
      await cx.interroger("insert into public.factures (fournisseur, numero, date_facture, montant_ttc) values ('X', 'F-ANNULEE', date '2032-03-01', 100)");
      throw new Error('annule');
    }), /annule/);
    assert.equal(file(), 0);
    assert.equal(journal.length, lignes);
    assert.equal(statuts().length, 2);
  });

  // ---------- A1-3 : UN contrôle par geste de la liste du brief, par la vraie porte des Achats : quelles demandes (portée, raison, cible), et pas plus.
  const { creerServiceAchatsBase } = await importer('functions/src/base/achats-base.js');
  const porte = creerServiceAchatsBase({ lireConfiguration: configuration, ouvrirConnexion: ouvrir, comptesEssai: ['personne@exemple.test'] });
  const agir = (action, champs = {}) => porte.executer({ voie: 'navigateur', email: 'personne@exemple.test' }, { action, ...champs });
  const sql = async (texte, valeurs = []) => acces.dansTransaction(await configuration(), ECRAN, false, async (cx) => (await cx.interroger(texte, valeurs)).rows);
  const noms = new Map();
  const nommer = (id, nom) => { noms.set(id, nom); return id; };
  const demandes = async (geste) => {
    const avant = Number(admin("select coalesce(max(numero), 0) from public.factures_controles_a_refaire where espace_id = 'esp-a'"));
    await geste();
    return JSON.parse(admin(`select coalesce(json_agg(json_build_array(portee, raison, coalesce(facture_id::text, cle, '')) order by numero), '[]') from public.factures_controles_a_refaire where espace_id = 'esp-a' and numero > ${avant}`))
      .map(([p, r, c]) => `${p}:${r}:${noms.get(c) ?? c}`).filter((x, i, t) => t.indexOf(x) === i).sort();
  };
  const unGeste = (nom, attendu, fn) => verifier(`A1-3 ${nom}`, async () => { assert.deepEqual(await demandes(fn), [...attendu].sort()); });
  const SIREN = '380129866';
  const facturee = async (nom, numero, { ttc = 120, date = '2032-04-01', iban = 'FR7630006000011234567890189' } = {}) => {
    const x = await acces.dansTransaction(await configuration(), N8N, false, async (cx) => {
      const id = (await cx.interroger("insert into public.factures (fournisseur, numero, date_facture, montant_ht, montant_tva, montant_ttc, fichier_path, extraction) values ('Fournisseur Gestes', $1, $2, $3, $4, $5, 'factures/essai-' || $1 || '.pdf', jsonb_build_object('numero', $1::text, 'iban', $6::text, 'fournisseur', jsonb_build_object('siren', $7::text))) returning id",
        [numero, date, ttc - 20, 20, ttc, iban, SIREN])).rows[0].id;
      await cx.interroger('select public.remplacer_lignes_facture($1, $2::jsonb, $3)', [id, JSON.stringify([{ reference_fournisseur: 'REF-1', designation: 'Article essai', quantite: 1, unite: 'u', prix_unitaire_ht: ttc - 20, montant_ht: ttc - 20, taux_tva: 20 }]), 'n8n']);
      return id;
    });
    return nommer(x, nom);
  };
  pb.brancherApresEcriture(null);
  await unGeste('creer_fournisseur', ['fournisseur:fournisseur:s:380129866'], () => agir('creer_fournisseur', { siren: SIREN, nom: 'Fournisseur Gestes' }));
  const refuse = (nom, code, fn) => verifier(`A1-3 ${nom} : refusé, aucune demande`, async () => { assert.deepEqual(await demandes(() => assert.rejects(fn(), (e) => e.code === code)), []); });
  const f1 = await facturee('F1', 'G-1'); const f2 = await facturee('F2', 'G-2', { ttc: 240 }); const f3 = await facturee('F3', 'G-3', { ttc: 360 });
  const four = (await sql('select id from public.fournisseurs where siren = $1', [SIREN]))[0].id; noms.set(four, 'FOUR');
  let ag2;
  await unGeste('ajouter_agence', ['toutes:fournisseur:'], async () => { ag2 = (await agir('ajouter_agence', { fournisseur_id: four, ville: 'Essaiville', nom_agence: 'Agence Essai' })).agence_id; });
  await unGeste('modifier_agence', ['toutes:fournisseur:'], () => agir('modifier_agence', { id: ag2, champs: { ville: 'Autreville' } }));
  await unGeste('creer_agence', ['toutes:fournisseur:'], () => agir('creer_agence', { siret: SIREN + '00010', nom_fournisseur: 'Fournisseur Gestes', ville: 'Essaiville' }));
  await unGeste('modifier_fournisseur nom', ['fournisseur:fournisseur:s:380129866'], () => agir('modifier_fournisseur', { id: four, champs: { nom: 'Fournisseur Gestes Deux' } }));
  await unGeste('modifier_fournisseur essai', ['fournisseur:fournisseur:s:380129866', 'toutes:fournisseur:'], () => agir('modifier_fournisseur', { id: four, champs: { essai: true } }));
  await unGeste('modifier_fournisseur essai non', ['fournisseur:fournisseur:s:380129866', 'toutes:fournisseur:'], () => agir('modifier_fournisseur', { id: four, champs: { essai: false } }));
  await unGeste('corriger_champ', ['facture:correction:F1', 'facture:facture:F1'], () => agir('corriger_champ', { facture_id: f1, champ: 'numero', valeur: 'G-1-BIS' }));
  const l1 = (await sql('select id from public.lignes_facture where facture_id = $1', [f1]))[0]?.id;
  await unGeste('corriger_ligne', ['facture:correction:F1', 'facture:lignes_corrigees:F1'], () => agir('corriger_ligne', { ligne_id: l1, champ: 'ligne_quantite', valeur: '2' }));
  await unGeste('lignes_semblables', [], () => agir('lignes_semblables', { ligne_id: l1 }));
  await refuse('ajouter_ligne (pas encore installé dans la base)', 'pas_installe', () => agir('ajouter_ligne', { facture_id: f1 }));
  await unGeste('revenir_valeur_lue', ['facture:correction:F1', 'facture:facture:F1'], () => agir('revenir_valeur_lue', { facture_id: f1, champ: 'numero' }));
  let iban;
  await unGeste('reconnaitre_iban', ['facture:iban_reconnu:F1'], async () => { iban = (await agir('reconnaitre_iban', { facture_id: f1 })).iban_reconnu_id; });
  await unGeste('retirer_iban_reconnu', ['facture:iban_reconnu:F1'], () => agir('retirer_iban_reconnu', { id: iban }));
  await unGeste('marquer_test', ['facture:facture:F1'], () => agir('marquer_test_facture', { facture_id: f1 }));
  await unGeste('demarquer_test', ['facture:facture:F1'], () => agir('demarquer_test_facture', { facture_id: f1 }));
  // 250 : un rejet libère le numéro (et l'annulation le reprend) : la fiche change, d'où la demande « facture:facture » en plus de « decision ».
  await unGeste('refuser_facture', ['facture:decision:F2', 'facture:facture:F2'], () => agir('refuser_facture', { facture_id: f2, motif: 'motif d essai' }));
  await refuse('rouvrir_facture (retiré)', 'reouverture_retiree', () => agir('rouvrir_facture', { facture_id: f2, motif: 'motif d essai' }));
  await unGeste('rejeter_facture', ['facture:decision:F3', 'facture:facture:F3'], () => agir('rejeter_facture', { facture_id: f3, motif_type: 'erreur', phrase: 'essai de rejet', ancien_statut_vu: 'a_valider' }));
  await unGeste('annuler_rejet', ['facture:decision:F3', 'facture:facture:F3'], () => agir('annuler_rejet_facture', { facture_id: f3, phrase: 'essai annulation' }));
  await unGeste('compter (ex accepter)', ['facture:decision:F1', 'facture:facture:F1'], () => sql('select public.factures_compter($1, $2, $3)', [f1, ag2, 'personne@exemple.test']));
  let ch1, ch2;
  await unGeste('creer_chantier', [], async () => { ch1 = (await agir('creer_chantier', { nom: 'Chantier A' })).chantier_id; ch2 = (await agir('creer_chantier', { nom: 'Chantier B' })).chantier_id; });
  await unGeste('relier_chantier', [], () => agir('relier_chantier', { facture_id: f1, chantier_id: ch1 }));
  await unGeste('changer_chantier', [], () => agir('changer_chantier', { facture_id: f1, ancien_chantier_id: ch1, chantier_id: ch2 }));
  await unGeste('affecter_facture', [], () => agir('affecter_facture', { facture_id: f1, question: 'ou', niveau: 'facture', reponse: 'chantier', chantier_id: ch1, chantier_id_vu: ch2 }));
  await sql("select public.regler_lecture_factures_moteur('notre_code', 'personne@exemple.test')"); // l'action d'écran n'existe plus (26/12/2026)
  let m;
  await unGeste('saisir_facture_main', ['facture:correction:M', 'facture:facture:M', 'facture:facture_a_la_main:M'], async () => { const r = await agir('saisir_facture_main', { fournisseur_id: four, montant_ttc: 500, date_facture: '2026-05-01' }); m = r.facture_id; noms.set(m, 'M'); });
  const r1 = await facturee('R1', 'G-9', { ttc: 500, date: '2026-05-02' });
  await unGeste('refuser_meme', ['facture:meme_facture:M', 'facture:meme_facture:R1'], () => agir('refuser_meme_facture', { manuelle_id: m, autre_id: r1 }));
  let m2; const s = await agir('saisir_facture_main', { fournisseur_id: four, montant_ttc: 700, date_facture: '2026-06-01' }); m2 = s.facture_id; noms.set(m2, 'M2');
  const r2 = await facturee('R2', 'G-10', { ttc: 700, date: '2026-06-03' });
  // 250 : la saisie prend le numéro de la facture reçue : les deux fiches changent.
  // Le PDF reçu vient de Courrier : posé par l'administrateur (déclencheurs coupés), ce que la porte fait à l'arrivée d'une pièce jointe.
  admin(`set session_replication_role = replica; update public.factures_scans set source_nom = 'courriel:courrier', piece_jointe = 'essai-r2' where facture_id = '${r2}'`);
  await unGeste('confirmer_meme', ['facture:correction:M2', 'facture:decision:R2', 'facture:facture:M2', 'facture:facture:R2', 'facture:meme_facture:M2', 'facture:meme_facture:R2', 'facture:scan:M2'], () => agir('confirmer_meme_facture', { manuelle_id: m2, autre_id: r2 }));
  // La lecture du PDF trouve une autre date que la saisie : un écart à trancher (ce que fait le robot de lecture).
  admin(`set session_replication_role = replica; insert into public.factures_scans (source_nom, source_ref, facture_id, fichier_path, piece_jointe, fournisseur, numero, date_facture, montant_ttc, type_document, extraction) select 'lecture:courrier', id || '/1', facture_id, fichier_path, piece_jointe, 'Fournisseur lu', 'G-10', date '2026-06-09', 700, 'facture', '{"numero":"G-10"}'::jsonb from public.factures_scans where facture_id = '${m2}' limit 1`);
  await unGeste('trancher', ['facture:correction:M2', 'facture:facture:M2'], () => agir('trancher_ecart_saisie_facture', { facture_id: m2, champ: 'date_facture', choix: 'pdf' }));

  // ---------- A1-5 : deux recalculs EN MÊME TEMPS (deux services, deux instances), sur la vraie base.
  await verifier('A1-5 deux recalculs en même temps : aucun en erreur, chaque demande traitée une fois, rien de perdu', async () => {
    while (file() > 0) await service.executer({ voie: 'navigateur', email: 'personne@exemple.test' }, { action: rc.ACTION_RECALCULER });
    const { calculerParDefaut } = await importer('functions/src/base/controles-factures.js');
    let enCours = 0; let ensemble = 0;
    const lent = async (...a) => { enCours += 1; ensemble = Math.max(ensemble, enCours); await new Promise((f) => setTimeout(f, 300)); try { return await calculerParDefaut(...a); } finally { enCours -= 1; } };
    const instance = () => rc.creerServiceRecalculControles({ lireConfiguration: configuration, ouvrirConnexion: ouvrir, journal: () => {}, budgetMs: 20000, calculer: lent,
      lireIdentite: async () => ({ fiche: { raison_sociale: 'Entreprise Essai', siren: '552100554' }, ancien: null, incomplet: false }) });
    await sql("select public.factures_controles_demander('toutes', null, 'serveur')");
    const closes = () => Number(admin("select count(*) from public.factures_controles_a_refaire where espace_id = 'esp-a' and archive_le is not null"));
    const avant = closes(); const attendues = file();
    const ecran = { voie: 'navigateur', email: 'personne@exemple.test' };
    await Promise.all([instance(), instance()].map((i) => i.executer(ecran, { action: rc.ACTION_RECALCULER })));
    assert.equal(ensemble, 1, 'le verrou de la base fait passer les calculs l’un après l’autre');
    assert.equal(file(), 0);
    assert.equal(closes() - avant, attendues);
    assert.deepEqual([(await nuit()).ecarts, (await nuit()).manquants], [0, 0]);
  });
  await verifier('A1-7 verrou tenu par un autre calcul : l’écriture ne l’attend pas, la demande reste', async () => {
    pb.brancherApresEcriture(service.apresEcriture);
    const c = await pool.connect();
    try {
      await c.query('begin');
      await c.query("select pg_advisory_xact_lock(hashtextextended('factures_controles_calcul:' || 'esp-a', 0))");
      const debut = Date.now();
      await sql("select public.factures_controles_demander('toutes', null, 'serveur')");
      assert.ok(Date.now() - debut < 1500, 'bien moins que les 20 s que l’ouverture attendrait');
      assert.ok(file() > 0);
    } finally { await c.query('rollback'); c.release(); pb.brancherApresEcriture(null); }
    await service.executer({ voie: 'navigateur', email: 'personne@exemple.test' }, { action: rc.ACTION_RECALCULER });
    assert.equal(file(), 0);
  });
  // ---------- isolement entre espaces : la même base, deux espaces.
  await verifier('isolement : un recalcul d’un espace ne prend, ne range et ne clôt rien de l’autre', async () => {
    const de = (espaceVu, requete) => Number(admin(`select count(*) from public.${requete} and espace_id = '${espaceVu}'`));
    const statutsA = JSON.stringify(statuts());
    espace = 'esp-vide';
    pb.brancherApresEcriture(null);
    await nouvelle('F-AUTRE-1');
    espace = 'esp-a';
    await sql("select public.factures_controles_demander('toutes', null, 'serveur')");
    const attenteAutre = de('esp-vide', 'factures_controles_a_refaire where archive_le is null');
    assert.ok(attenteAutre > 0);
    await service.executer({ voie: 'navigateur', email: 'personne@exemple.test' }, { action: rc.ACTION_RECALCULER });
    assert.equal(de('esp-vide', 'factures_controles_a_refaire where archive_le is null'), attenteAutre, 'la file de l’autre espace est intacte');
    assert.equal(de('esp-vide', 'factures_controles where archive_le is null'), 0, 'aucun statut rangé chez l’autre');
    espace = 'esp-vide';
    while (de('esp-vide', 'factures_controles_a_refaire where archive_le is null') > 0) await service.executer({ voie: 'navigateur', email: 'personne@exemple.test' }, { action: rc.ACTION_RECALCULER });
    espace = 'esp-a';
    assert.equal(de('esp-vide', 'factures_controles where archive_le is null'), 1);
    assert.equal(JSON.stringify(statuts().map((x) => x.id)), JSON.stringify(JSON.parse(statutsA).map((x) => x.id)), 'les statuts du premier espace ne changent pas');
  });
  await pool.end();
} catch (e) {
  echecs += 1;
  console.error(e.stack ?? e.message);
} finally {
  jetable.ranger();
}
console.log(echecs ? `${echecs} échec(s)` : 'Tout passe.');
process.exit(echecs ? 1 : 0);
