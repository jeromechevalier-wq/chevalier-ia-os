#!/usr/bin/env node
// Joue les VRAIES requêtes de lecture du service des Visites (functions/src/base/visites-base.js) devant un PostgreSQL 17 JETABLE où TOUTES les migrations sont installées.
// Les tests de tests/visites-service.test.js simulent `pg`. Lancé à part, HORS de la coche « Tests » de GitHub : node outils/base/tester-visites.mjs
// Prérequis : Postgres.app ou PG_BIN ; `npm ci` dans functions/. Prise locale seulement, données INVENTÉES.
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
const DEPOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const BIN = process.env.PG_BIN || path.join(os.homedir(), 'Applications/Postgres.app/Contents/Versions/17/bin');
const ENV = { PATH: process.env.PATH || '/usr/bin:/bin', HOME: os.homedir(), TMPDIR: os.tmpdir(), LC_ALL: 'C' };
const lancer = (n, a) => spawnSync(path.join(BIN, n), a, { encoding: 'utf8', env: ENV });
const jetable = baseJetable.creer('pv-', { bin: BIN });
const racine = jetable.dossier;
const D = path.join(racine, 'd');
const port = 55001 + Math.floor(Math.random() * 4900);
let pool;
try {
  let r = lancer('initdb', ['-D', D, '-U', 'plan_admin', '--auth=trust', '-E', 'UTF8', '--locale=C', '--no-instructions']);
  if (r.status) throw new Error(r.stderr);
  r = lancer('pg_ctl', ['start', '-D', D, '-w', '-l', path.join(racine, 'log'), '-o', `-k "${racine}" -p ${port} -c listen_addresses='' -c fsync=off`]);
  if (r.status) throw new Error(r.stderr);
  const psql = (base, args) => lancer('psql', ['-X', '-q', '-v', 'ON_ERROR_STOP=1', '-h', racine, '-p', String(port), '-U', 'plan_admin', '-d', base, ...args]);
  r = psql('postgres', ['-c', 'create database plan']);
  if (r.status) throw new Error(r.stderr);
  const dossier = path.join(DEPOT, 'outils/base/migrations');
  for (const f of fs.readdirSync(dossier).filter((x) => x.endsWith('.sql')).sort()) {
    r = psql('plan', ['-f', path.join(dossier, f)]);
    if (r.status) throw new Error(`${f} : ${r.stderr}`);
  }
  r = psql('plan', ['-c', 'create role porte_fn login noinherit in role porte']);
  if (r.status) throw new Error(r.stderr);

  const require = createRequire(path.join(DEPOT, 'functions/package.json'));
  const pg = require('pg');
  const importer = (f) => import(pathToFileURL(path.join(DEPOT, 'functions/src', f)));
  const { creerTypes } = await importer('pilotage/postgres.js');
  const pb = await importer('base/porte-base.js');
  const vb = await importer('base/visites-base.js');
  const cs = await importer('base/crmsql-base.js');
  pool = new pg.Pool({ host: racine, port, user: 'porte_fn', database: 'plan', max: 4, types: creerTypes(pg.types) });
  const ouvrir = async () => { const c = await pool.connect(); return { interroger: (s, v) => (v?.length ? c.query(s, v) : c.query(s)), liberer: (x) => c.release(x ? true : undefined) }; };
  const EMAIL = 'personne-a@exemple.test';
  const lireConfiguration = async () => pb.validerConfiguration(JSON.stringify({
    instance: 'projet-essai:europe-west9:base', base: 'plan', utilisateur: 'porte_fn', mot_de_passe: 'x', espace: 'espace-a', bucket: 'reserve-essai', cle_liens: 'k'.repeat(48), origines: [],
  }));
  const rangees = new Map();
  const service = vb.creerVisitesBase({
    lireConfiguration, ouvrirConnexion: ouvrir, moduleAllume: async () => true, estCompteAutorise: async () => true, lireConnexion: async () => ({ adresseBase: 'https://base.exemple.test' }),
    stockage: { ecrire: async (b, n, contenu) => { rangees.set(n, contenu); }, lire: async (b, n) => (rangees.has(n) ? { contenu: rangees.get(n) } : null) },
  });
  const assistant = service;
  const fiches = cs.creerCrmsqlBase({ lireConfiguration, ouvrirConnexion: ouvrir, estCompteAutorise: async () => true });
  const ecran = { voie: 'navigateur', email: EMAIL, mentions: { role: 'authenticated', espace_base: 'espace-a' } };
  const ex = (d) => service.executer(ecran, d);
  const fiche = (d) => fiches.executer(ecran, d);
  const uuid = () => crypto.randomUUID();

  const types = (await fiche({ action: 'chercher_fiches' })).etiquettes;
  const type = (code) => types.find((e) => e.code === code).id;
  const personne = (await fiche({ action: 'creer_personne', nom: 'Client Essai', adresse: '3 rue du Test', code_postal: '75000', ville: 'Paris', etiquettes: [type('client_particulier')] })).fiche;
  const societe = (await fiche({ action: 'creer_organisation', nom: 'Société Essai', etiquettes: [type('client_entreprise')] })).fiche;
  await fiche({ action: 'creer_organisation', nom: 'Fournisseur Essai', etiquettes: [type('fournisseur')] });

  const visite = uuid(); const demande = uuid(); const texte = uuid(); const photo = uuid();
  const client = { client_genre: 'personne', client_id: personne.id };
  await ex({ action: 'envoyer', visite_id: visite, element_id: texte, genre: 'texte', texte: 'Toiture à refaire', demande_id: demande, adresse: '12 rue Essai', ...client });
  const JPEG = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3]).toString('base64');
  await ex({ action: 'envoyer', visite_id: visite, element_id: photo, genre: 'photo', photo: JPEG });
  await ex({ action: 'envoyer', visite_id: visite, element_id: uuid(), genre: 'localisation', latitude: 43.8, longitude: 5.8 });

  const clients = (await ex({ action: 'lister_clients' })).clients;
  assert.deepEqual(clients.map((c) => c.nom), ['Client Essai', 'Société Essai']);   // le visité d'abord ; le fournisseur jamais
  assert.deepEqual((await ex({ action: 'lister_clients', texte: 'societe' })).clients.map((c) => c.id), [societe.id]);
  assert.deepEqual((await ex({ action: 'lister_demandes', ...client })).demandes, [{ demande_id: demande, adresse: '12 rue Essai', etat: 'en_cours', nb_visites: 1 }]);
  const jour = new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Paris' }).format(new Date());
  const liste = await ex({ action: 'lister_visites', texte: 'rue essai', jour_debut: jour, jour_fin: jour });
  assert.equal(liste.total, 1);
  assert.deepEqual([liste.visites[0].jour, liste.visites[0].client_nom, liste.visites[0].nb_textes, liste.visites[0].nb_photos, liste.visites[0].nb_localisations], [jour, 'Client Essai', 1, 1, 1]);
  assert.equal((await ex({ action: 'lister_visites', texte: 'introuvable' })).total, 0);
  const lue = await ex({ action: 'lire_visite', visite_id: visite });
  assert.deepEqual(lue.elements.map((e) => e.genre), ['texte', 'photo', 'localisation']);
  assert.deepEqual([lue.elements[2].latitude, lue.elements[2].longitude], [43.8, 5.8]);
  assert.equal((await ex({ action: 'lire_photo', element_id: photo })).photo, JPEG);
  // L'assistant (218) : même porte, texte remis au propre à l'ajout, correction sous verrou, original intact.
  const claude = { voie: 'assistant_claude', email: EMAIL, profil: 'complet' };
  const ia = (d) => assistant.executer(claude, d);
  const propre = uuid();
  await ia({ action: 'envoyer', visite_id: visite, element_id: propre, genre: 'texte', texte: 'La fenêtre est à remplacer.', texte_origine: ' faut remplacer la fenêtre ' });
  await assert.rejects(ia({ action: 'corriger_texte', element_id: propre, texte: 'x', texte_avant: 'pas le bon' }), (e) => e.code === 'texte_change');
  await ia({ action: 'corriger_texte', element_id: propre, texte: 'Remplacer la fenêtre.', texte_avant: 'La fenêtre est à remplacer.' });
  assert.deepEqual(await ia({ action: 'lire_texte_origine', element_id: propre }), { ok: true, texte: 'Remplacer la fenêtre.', texte_origine: 'faut remplacer la fenêtre' });
  assert.equal((await ia({ action: 'lire_visite', visite_id: visite })).elements.find((e) => e.element_id === propre).corrige, true);
  assert.deepEqual((await ia({ action: 'lister_clients', client_id: societe.id })).clients.map((c) => c.id), [societe.id]);
  assert.match((await ia({ action: 'lire_photo', element_id: photo })).lien, /\/storage\/v1\/object\/sign\/visites\/espace-a\//);
  // Le texte d'origine ne se lit plus : élément retiré, puis visite archivée.
  const retire = uuid(); const garde = uuid();
  for (const element_id of [retire, garde]) await ex({ action: 'envoyer', visite_id: visite, element_id, genre: 'texte', texte: 'à relire' });
  await ex({ action: 'retirer_element', element_id: retire });
  await assert.rejects(ia({ action: 'lire_texte_origine', element_id: retire }), (e) => e.code === 'element_introuvable');
  assert.equal((await ia({ action: 'lire_texte_origine', element_id: garde })).texte, 'à relire');
  // La lecture du PDF (`lire_pour_pdf`) : élément retiré et localisation absents, adresse de la fiche du client, autre espace refusé.
  const pourPdf = vb.creerVisitesBase({ lireConfiguration, ouvrirConnexion: ouvrir, moduleAllume: async () => true, actions: [vb.ACTION_PDF] });
  const lirePdf = () => pourPdf.executer(ecran, { action: vb.ACTION_PDF, visite_id: visite });
  const duPdf = await lirePdf();
  assert.deepEqual(duPdf.elements.map((e) => e.element_id), [texte, photo, propre, garde]);
  assert.equal(duPdf.elements[1].chemin, `visites/espace-a/${visite}/${photo}.jpg`);
  assert.deepEqual(duPdf.client, { adresse: '3 rue du Test', code_postal: '75000', ville: 'Paris' });
  assert.deepEqual([duPdf.visite.client_nom, duPdf.visite.faite_par, duPdf.visite.numero], ['Client Essai', EMAIL, 1]);
  const ailleurs = vb.creerVisitesBase({ lireConfiguration: async () => ({ ...(await lireConfiguration()), espace: 'espace-b' }), ouvrirConnexion: ouvrir, moduleAllume: async () => true, actions: [vb.ACTION_PDF] });
  await assert.rejects(ailleurs.executer({ ...ecran, mentions: { role: 'authenticated', espace_base: 'espace-b' } }, { action: vb.ACTION_PDF, visite_id: visite }), (e) => e.code === 'visite_introuvable');
  r = psql('plan', ['-c', `begin; select set_config('app.espace_id', 'espace-a', true), set_config('app.visites_porte', '1', true), set_config('app.utilisateur', 'personne-a@exemple.test', true), set_config('app.par_ou', 'ecran', true); update public.visites set archive_le = now(), archive_par = 'personne-a@exemple.test' where id = '${visite}'; commit;`]);
  if (r.status) throw new Error(r.stderr);
  await assert.rejects(ia({ action: 'lire_texte_origine', element_id: garde }), (e) => e.code === 'element_introuvable');
  await assert.rejects(lirePdf(), (e) => e.code === 'visite_introuvable');
  r = psql('plan', ['-c', `begin; select set_config('app.espace_id', 'espace-a', true), set_config('app.visites_porte', '1', true), set_config('app.utilisateur', 'personne-a@exemple.test', true), set_config('app.par_ou', 'ecran', true); update public.visites set archive_le = null, archive_par = null where id = '${visite}'; commit;`]);
  if (r.status) throw new Error(r.stderr);
  // La visite change de demande : l'ancienne, vidée, n'est plus proposée.
  const neuve = uuid();
  await ex({ action: 'changer_demande', visite_id: visite, demande_id: neuve, ...client });
  assert.deepEqual((await ex({ action: 'lister_demandes', ...client })).demandes.map((d) => d.demande_id), [neuve]);
  // « Les derniers clients visités d'abord » : une nouvelle visite sur une demande ANCIENNE remet son client en tête.
  const ancien = (await fiche({ action: 'creer_personne', nom: 'Zed Essai', etiquettes: [type('client_particulier')] })).fiche;
  const recent = (await fiche({ action: 'creer_personne', nom: 'Yan Essai', etiquettes: [type('client_particulier')] })).fiche;
  const passer = (c, demandeId) => ex({ action: 'envoyer', visite_id: uuid(), element_id: uuid(), genre: 'texte', texte: 'Passage', demande_id: demandeId, client_genre: 'personne', client_id: c.id });
  const demandeAncienne = uuid();
  await passer(ancien, demandeAncienne);
  await passer(recent, uuid());
  await passer(ancien, demandeAncienne);
  assert.deepEqual((await ex({ action: 'lister_clients' })).clients.slice(0, 2).map((c) => c.nom), ['Zed Essai', 'Yan Essai']);
  console.log('Vert : les lectures du service des Visites sur une vraie base.');
} catch (e) {
  console.error(e);
  process.exitCode = 1;
} finally {
  await pool?.end();
  jetable.ranger();
}
