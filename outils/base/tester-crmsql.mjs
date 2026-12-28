#!/usr/bin/env node
// Joue le VRAI service du répertoire cœur (functions/src/base/crmsql-base.js, PR C2) devant un PostgreSQL 17 JETABLE où TOUTES les migrations sont installées (120 comprise).
// Les tests de tests/crmsqlbase-service.test.js simulent `pg` ; ici, le répertoire réel : la garde « modifié entre-temps » à la milliseconde, les doublons, le SIREN, archiver et remettre,
// les étiquettes, l'espace neuf, le cloisonnement entre deux espaces, n8n refusé par la base, l'essai à blanc, la vitesse sur 5 000 fiches, le journal « qui a fait quoi » et la vraie simultanéité.
// Critères du brief C2 : C2.12 à C2.26 et C2.28. Lancé à part, HORS de la coche « Tests » de GitHub (comme tester-devisbase.mjs) :
//   node outils/base/tester-crmsql.mjs
// Prérequis : Postgres.app (PostgreSQL 17) ou PG_BIN ; `npm ci` dans functions/ (paquet `pg`). Même prudence que tester-devisbase.mjs : refuse PGHOST / DATABASE_URL, prise locale seulement
// (listen_addresses vide), arrêt par « pg_ctl stop -D » et effacement du seul dossier temporaire créé. Données INVENTÉES seulement (« Société A », personne-a@exemple.test).
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { performance } from 'node:perf_hooks';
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

const jetable = baseJetable.creer('pdb-', { bin: BIN });
const racine = jetable.dossier;
const D = path.join(racine, 'd');
const port = 55001 + Math.floor(Math.random() * 4900);
let echecs = 0;
let verts = 0;
const debutTotal = performance.now();

function verifier(nom, fn) {
  return Promise.resolve().then(fn).then(() => { verts += 1; console.log(`ok   ${nom}`); }, (e) => { echecs += 1; console.log(`ÉCHEC ${nom} : ${e.message}`); });
}
const p95 = (valeurs) => [...valeurs].sort((a, b) => a - b)[Math.min(valeurs.length - 1, Math.ceil(valeurs.length * 0.95) - 1)];
/** Un SIREN valide (clé de Luhn) fabriqué à partir de 8 chiffres : jamais un vrai numéro. */
function siren(huit) {
  for (let c = 0; c < 10; c += 1) {
    const s = `${huit}${c}`;
    let t = 0;
    for (let i = 0; i < 9; i += 1) { let n = Number(s[8 - i]); if (i % 2 === 1) { n *= 2; if (n > 9) n -= 9; } t += n; }
    if (t % 10 === 0) return s;
  }
  throw new Error('siren');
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
  // Comme le plan C de Cloud SQL : un compte de connexion sans droit propre, membre des rôles porte et robot_reflets.
  r = psql('plan', ['-c', 'create role porte_fn login noinherit in role porte, robot_reflets']);
  if (r.status) throw new Error(r.stderr);

  const require = createRequire(path.join(RACINE_DEPOT, 'functions/package.json'));
  const pg = require('pg');
  const { creerTypes } = await import(pathToFileURL(path.join(RACINE_DEPOT, 'functions/src/pilotage/postgres.js')));
  const pb = await import(pathToFileURL(path.join(RACINE_DEPOT, 'functions/src/base/porte-base.js')));
  const cs = await import(pathToFileURL(path.join(RACINE_DEPOT, 'functions/src/base/crmsql-base.js')));
  const pool = new pg.Pool({ host: racine, port, user: 'porte_fn', database: 'plan', max: 8, types: creerTypes(pg.types) });
  // Le compte propriétaire (superutilisateur d'essai) : lecture des comptages et fabrication des données de vitesse seulement.
  const sa = new pg.Client({ host: racine, port, user: 'plan_admin', database: 'plan', types: creerTypes(pg.types) });
  await sa.connect();
  const admin = async (sql, valeurs) => (await sa.query(sql, valeurs)).rows;
  await admin("select set_config('app.utilisateur', 'admin@exemple.test', false), set_config('app.par_ou', 'ecran', false)");

  let mesure = null; // { base: ms cumulées des requêtes } pendant une mesure de vitesse
  const ouvrir = async () => {
    const c = await pool.connect();
    return {
      interroger: async (s, v) => {
        const t = performance.now();
        try { return await (v?.length ? c.query(s, v) : c.query(s)); } finally { if (mesure) mesure.base += performance.now() - t; }
      },
      liberer: (x) => c.release(x ? true : undefined),
    };
  };
  let espace = 'espace-a';
  const EMAIL_A = 'personne-a@exemple.test'; // l'écran
  const EMAIL_B = 'personne-b@exemple.test'; // l'assistant
  const COMPTES = [EMAIL_A, EMAIL_B];
  const evenements = [];
  const configurer = (essai) => async () => pb.validerConfiguration(JSON.stringify({
    instance: 'projet-essai:europe-west9:base', base: 'plan', utilisateur: 'porte_fn', mot_de_passe: 'x', espace, bucket: 'reserve-essai', cle_liens: 'k'.repeat(48), origines: [], ...(essai ? { essai_a_blanc: true } : {}),
  }));
  const creer = (essai) => cs.creerCrmsqlBase({ lireConfiguration: configurer(essai), ouvrirConnexion: ouvrir, estCompteAutorise: async (e) => COMPTES.includes(e), comptesEssaiABlanc: [EMAIL_A], journal: (e) => evenements.push(e) });
  const service = creer(false);
  const serviceBlanc = creer(true);
  const ecran = (email = EMAIL_A, extra = {}) => ({ voie: 'navigateur', email, mentions: { role: 'authenticated', espace_base: espace }, ...extra });
  // D2c : une fiche porte UN type, obligatoire à la création. Une demande de création sans `etiquettes` reçoit ici un type par défaut (Client entreprise / Client particulier) : les essais qui ne
  // portent pas sur le type n'ont ainsi pas à le répéter ; ceux qui portent sur le type envoient leur propre liste (`etiquettes` présent, même vide).
  const TYPE_PAR_DEFAUT = { creer_organisation: 'client_entreprise', creer_personne: 'client_particulier' };
  const typer = async (d) => {
    if (!TYPE_PAR_DEFAUT[d.action] || 'etiquettes' in d) return d;
    let id = (await admin('select id from public.crmsql_etiquettes where espace_id = $1 and code = $2', [espace, TYPE_PAR_DEFAUT[d.action]]))[0]?.id;
    if (!id) { await service.executer(ecran(), { action: 'chercher_fiches' }); id = (await admin('select id from public.crmsql_etiquettes where espace_id = $1 and code = $2', [espace, TYPE_PAR_DEFAUT[d.action]]))[0].id; }
    return { ...d, etiquettes: [id] };
  };
  const ex = async (demande, extra) => service.executer(ecran(EMAIL_A, extra), await typer(demande));
  const ass = async (demande, voie = 'assistant_claude', email = EMAIL_B) => service.executer({ voie, email }, await typer(demande));
  const blanc = (demande) => serviceBlanc.executer(ecran(EMAIL_A, { aBlanc: true }), demande);
  const ok = (x) => { assert.equal(x.ok, true, JSON.stringify(x)); return x; };
  const refus = (p, code) => assert.rejects(p, (e) => { assert.ok(e instanceof cs.ErreurCrmsqlBase, `${e?.name} ${e?.message}`); assert.equal(e.code, code, `attendu ${code}, reçu ${e.code}`); return true; });
  const dans = async (nomEspace, f) => { const avant = espace; espace = nomEspace; try { return await f(); } finally { espace = avant; } };

  const TABLES = ['crmsql_organisations', 'crmsql_personnes', 'crmsql_etiquettes', 'crmsql_personnes_etiquettes', 'crmsql_organisations_etiquettes'];
  /** Le nombre de lignes des cinq tables et du journal métier d'un espace (lu par le compte propriétaire). */
  async function comptes(e) {
    const t = [];
    for (const n of TABLES) t.push((await admin(`select count(*)::int as n from public.${n} where espace_id = $1`, [e]))[0].n);
    t.push((await admin("select count(*)::int as n from public.journal_modifications where espace_id = $1 and table_nom like 'crmsql\\_%'", [e]))[0].n);
    return t.join('/');
  }
  const journalDe = (id, table = 'crmsql_organisations') => admin('select action, qui, par_ou, apres from public.journal_modifications where table_nom = $1 and enregistrement_id = $2 order by id', [table, id]);
  const etiquetteDe = async (e, code) => (await admin('select id from public.crmsql_etiquettes where espace_id = $1 and code = $2', [e, code]))[0].id;
  const creerOrg = async (nom, extra = {}) => ok(await ex({ action: 'creer_organisation', nom, ...extra })).fiche;
  const creerPers = async (nom, extra = {}) => ok(await ex({ action: 'creer_personne', nom, ...extra })).fiche;
  const lire = async (genre, id) => ok(await ex({ action: 'lire_fiche', genre, id })).fiche;

  // ————————————————————————————————————————————— C2.13 créations
  let orgA = null;
  let persA = null;
  await verifier('C2.13 créations : organisation et personne avec étiquettes ; SIREN valide accepté, invalide refusé, en double refusé, le même SIREN accepté dans l\'autre espace', async () => {
    const liste = ok(await ex({ action: 'chercher_fiches' })); // espace neuf : pose les 5 types
    assert.equal(liste.etiquettes.length, 5);
    const client = liste.etiquettes.find((e) => e.code === 'client_entreprise');
    const particulier = liste.etiquettes.find((e) => e.code === 'client_particulier');
    const S = siren('12345678');
    orgA = await creerOrg('Société A', { siren: S, numero_tva: 'fr12 345678901', email: 'contact-a@exemple.test', telephone: '04 00 00 00 00', etiquettes: [client.id] });
    assert.equal(orgA.siren, S);
    assert.equal(orgA.numero_tva, 'FR12345678901');
    assert.deepEqual(orgA.etiquettes.map((e) => e.code), ['client_entreprise']);
    persA = await creerPers('Personne A', { organisation_id: orgA.id, etiquettes: [particulier.id] });
    await refus(ex({ action: 'creer_personne', nom: 'Personne Sans Type', etiquettes: [] }), 'type_obligatoire');
    await refus(ex({ action: 'creer_personne', nom: 'Personne Deux Types', etiquettes: [particulier.id, liste.etiquettes.find((e) => e.code === 'salarie').id] }), 'demande_invalide');   // deux types : refusé par le service avant la base (au plus UN élément)
    await refus(ex({ action: 'creer_personne', nom: 'Personne Type Orga', etiquettes: [client.id] }), 'type_incoherent');
    await refus(ex({ action: 'creer_organisation', nom: 'Société Type Personne', etiquettes: [particulier.id] }), 'type_incoherent');
    assert.deepEqual(persA.organisation, { id: orgA.id, nom: 'Société A', archivee: false });
    await refus(ex({ action: 'creer_organisation', nom: 'Société Z', siren: '123456789' }), 'siren_invalide');
    const e = await ex({ action: 'creer_organisation', nom: 'Société Y', siren: S }).catch((x) => x);
    assert.equal(e.code, 'siren_en_double');
    assert.deepEqual(e.details, { fiche_existante: { genre: 'organisation', id: orgA.id, nom: 'Société A', archivee: false } });
    await dans('espace-b', async () => { const b = await creerOrg('Société A', { siren: S }); assert.equal(b.siren, S); });
    // Une personne rattachée à une organisation archivée ou d'un autre espace : organisation_introuvable.
    const arch = await creerOrg('Société Archive');
    ok(await ex({ action: 'archiver_fiche', genre: 'organisation', id: arch.id }));
    await refus(ex({ action: 'creer_personne', nom: 'Personne X', organisation_id: arch.id }), 'organisation_introuvable');
    const autre = await dans('espace-b', () => creerOrg('Société B'));
    await refus(ex({ action: 'creer_personne', nom: 'Personne X', organisation_id: autre.id }), 'organisation_introuvable');
  });

  // ————————————————————————————————————————————— C2.21 la fiche rendue
  await verifier('C2.21 lire_fiche rend toutes les clés (null explicite), les étiquettes actives seulement, l\'organisation, archivee, modifie_le ISO à la milliseconde, utilisations null et sa raison', async () => {
    const cles = ['adresse', 'archivee', 'code_postal', 'cree_le', 'email', 'etiquettes', 'genre', 'id', 'modifie_le', 'nom', 'note', 'numero_tva', 'organisation', 'siren', 'telephone', 'type', 'utilisations', 'utilisations_raison', 'ville'];
    const o = await lire('organisation', orgA.id);
    assert.deepEqual(Object.keys(o).sort(), cles);
    assert.equal(o.organisation, null);
    assert.equal(o.adresse, null);
    assert.equal(o.archivee, false);
    assert.match(o.modifie_le, /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/);
    assert.equal(o.utilisations, null);
    assert.ok(o.utilisations_raison.length > 10);
    const p = await lire('personne', persA.id);
    assert.deepEqual(Object.keys(p).sort(), cles);
    const pMaj = await lire('personne', persA.id.toUpperCase());
    assert.deepEqual(pMaj.etiquettes, p.etiquettes, 'identifiant en majuscules : mêmes étiquettes');
    assert.equal(pMaj.id, persA.id);
    assert.deepEqual(p.organisation, { id: orgA.id, nom: 'Société A', archivee: false });
    assert.equal(p.siren, null);
    assert.equal(p.numero_tva, null);
    assert.deepEqual(p.etiquettes.map((e) => e.code), ['client_particulier']);
    assert.deepEqual(p.type, p.etiquettes[0], 'le type rendu est l\'unique étiquette');
    for (const e of p.etiquettes) assert.deepEqual(Object.keys(e).sort(), ['code', 'couleur', 'id', 'nom']);
  });

  // ————————————————————————————————————————————— C2.12 modifier
  await verifier('C2.12 modifier_fiche : la valeur rendue par lire_fiche est acceptée ; −1 ms et +1 ms refusées ; absente refusée ; rien de changé = modifiee faux et rien d\'écrit ; un vrai changement avance modifie_le', async () => {
    const avant = await lire('organisation', orgA.id);
    const demande = (modifie_le, champs) => ({ action: 'modifier_fiche', genre: 'organisation', id: orgA.id, champs, modifie_le });
    await refus(ex({ ...demande(avant.modifie_le, { ville: 'Ville A' }), modifie_le: undefined }), 'demande_invalide');
    await refus(ex(demande(new Date(Date.parse(avant.modifie_le) - 1).toISOString(), { ville: 'Ville A' })), 'modifie_entre_temps');
    await refus(ex(demande(new Date(Date.parse(avant.modifie_le) + 1).toISOString(), { ville: 'Ville A' })), 'modifie_entre_temps');
    const c0 = await comptes('espace-a');
    const rien = ok(await ex(demande(avant.modifie_le, { ville: null })));
    assert.equal(rien.modifiee, false);
    assert.equal(rien.fiche.modifie_le, avant.modifie_le);
    assert.equal(await comptes('espace-a'), c0, 'rien de changé : aucune ligne de journal ni de table');
    const change = ok(await ex(demande(avant.modifie_le, { ville: 'Ville A', note: 'Une note' })));
    assert.equal(change.modifiee, true);
    assert.equal(change.fiche.ville, 'Ville A');
    assert.ok(Date.parse(change.fiche.modifie_le) > Date.parse(avant.modifie_le));
    assert.equal(change.id, orgA.id);
    // L'ancienne valeur ne passe plus.
    await refus(ex(demande(avant.modifie_le, { ville: 'Autre' })), 'modifie_entre_temps');
    orgA = change.fiche;
  });
  await verifier('C2.12 bis modifier_fiche vers le nom d\'une autre fiche active du même genre : doublon_nom, puis succès avec confirmer_doublon (journal : « doublon de nom confirmé »)', async () => {
    const autre = await creerOrg('Société Autre');
    const e = await ex({ action: 'modifier_fiche', genre: 'organisation', id: autre.id, champs: { nom: 'société a' }, modifie_le: autre.modifie_le }).catch((x) => x);
    assert.equal(e.code, 'doublon_nom');
    assert.deepEqual(e.details.fiche_existante, { genre: 'organisation', id: orgA.id, nom: 'Société A', archivee: false });
    const r = ok(await ex({ action: 'modifier_fiche', genre: 'organisation', id: autre.id, champs: { nom: 'société a' }, modifie_le: autre.modifie_le, confirmer_doublon: true }));
    assert.equal(r.fiche.nom, 'société a');
    const j = await journalDe(autre.id);
    assert.ok(j.some((l) => l.action === 'modification' && l.apres?.raison === 'doublon de nom confirmé'), JSON.stringify(j));
  });

  // ————————————————————————————————————————————— C2.14 archiver et remettre
  await verifier('C2.14 archiver : plus modifiable, absente des listes par défaut, présente avec archivees:true ; deux fois = rien d\'écrit ; remettre la rend ; remettre un nom pris : doublon_nom puis succès confirmé', async () => {
    const f = await creerPers('Personne Archivable');
    const a1 = ok(await ex({ action: 'archiver_fiche', genre: 'personne', id: f.id }));
    assert.equal(a1.fiche.archivee, true);
    await refus(ex({ action: 'modifier_fiche', genre: 'personne', id: f.id, champs: { ville: 'Ville' }, modifie_le: a1.fiche.modifie_le }), 'fiche_archivee');
    await refus(ex({ action: 'poser_etiquettes', genre: 'personne', id: f.id, etiquettes: [] }), 'fiche_archivee');
    const defaut = ok(await ex({ action: 'chercher_fiches', texte: 'Archivable' }));
    assert.equal(defaut.total, 0);
    assert.equal(ok(await ex({ action: 'chercher_fiches', texte: 'Archivable', archivees: true })).total, 1);
    assert.ok(!ok(await ex({ action: 'choix_avec_qui', texte: 'Archivable' })).personnes.length);
    const c0 = await comptes('espace-a');
    const a2 = ok(await ex({ action: 'archiver_fiche', genre: 'personne', id: f.id }));
    assert.equal(a2.fiche.archivee, true);
    assert.equal(await comptes('espace-a'), c0, 'archiver deux fois de suite : rien d\'écrit la seconde fois');
    const r1 = ok(await ex({ action: 'remettre_fiche', genre: 'personne', id: f.id }));
    assert.equal(r1.fiche.archivee, false);
    assert.equal(ok(await ex({ action: 'chercher_fiches', texte: 'Archivable' })).total, 1);
    assert.equal(ok(await ex({ action: 'choix_avec_qui', texte: 'Archivable' })).personnes.length, 1);
    // Un nom pris par une fiche active : la remise est refusée, puis acceptée avec la confirmation.
    ok(await ex({ action: 'archiver_fiche', genre: 'personne', id: f.id }));
    await creerPers('Personne Archivable');
    const e = await ex({ action: 'remettre_fiche', genre: 'personne', id: f.id }).catch((x) => x);
    assert.equal(e.code, 'doublon_nom');
    assert.equal(e.details.fiche_existante.genre, 'personne');
    assert.equal(ok(await ex({ action: 'remettre_fiche', genre: 'personne', id: f.id, confirmer_doublon: true })).fiche.archivee, false);
    // Le « SIREN en double » ne se confirme jamais, même archivé.
    const o = await creerOrg('Société Siren', { siren: siren('87654321') });
    ok(await ex({ action: 'archiver_fiche', genre: 'organisation', id: o.id }));
    const s = await ex({ action: 'creer_organisation', nom: 'Société Siren Bis', siren: o.siren, confirmer_doublon: true }).catch((x) => x);
    assert.equal(s.code, 'siren_en_double');
    assert.deepEqual(s.details.fiche_existante, { genre: 'organisation', id: o.id, nom: 'Société Siren', archivee: true });
  });

  // ————————————————————————————————————————————— C2.15 étiquettes
  await verifier('C2.15 poser_etiquettes : UN type, remplace l\'ancien (lignes gardées, actif faux) ; deux fois le même type n\'écrit rien ; vide, deux types, type d\'un autre genre, étiquette inconnue ou d\'un autre espace refusés ; etiquettes absente refusée', async () => {
    const f = await creerOrg('Société Étiquetée');
    const entreprise = await etiquetteDe('espace-a', 'client_entreprise');
    const fournisseur = await etiquetteDe('espace-a', 'fournisseur');
    const organisme = await etiquetteDe('espace-a', 'organisme');
    const particulier = await etiquetteDe('espace-a', 'client_particulier');
    const r1 = ok(await ex({ action: 'poser_etiquettes', genre: 'organisation', id: f.id, etiquettes: [fournisseur] }));
    assert.deepEqual(r1.fiche.etiquettes.map((e) => e.code), ['fournisseur']);
    const r2 = ok(await ex({ action: 'poser_etiquettes', genre: 'organisation', id: f.id, etiquettes: [organisme] }));
    assert.deepEqual(r2.fiche.etiquettes.map((e) => e.code), ['organisme']);
    const c0 = await comptes('espace-a');
    ok(await ex({ action: 'poser_etiquettes', genre: 'organisation', id: f.id, etiquettes: [organisme] }));
    assert.equal(await comptes('espace-a'), c0, 'poser deux fois le même type : rien d\'écrit');
    await refus(ex({ action: 'poser_etiquettes', genre: 'organisation', id: f.id, etiquettes: [] }), 'type_obligatoire');
    await refus(ex({ action: 'poser_etiquettes', genre: 'organisation', id: f.id, etiquettes: [entreprise, organisme] }), 'demande_invalide');   // idem : le service refuse deux types ; `type_unique` ne se lève que par la base directe (testé dans tests/129_types_de_fiche.sql)
    await refus(ex({ action: 'poser_etiquettes', genre: 'organisation', id: f.id, etiquettes: [particulier] }), 'type_incoherent');
    assert.equal(await comptes('espace-a'), c0, 'les refus n\'ont rien écrit');
    assert.equal((await admin('select count(*)::int as n from public.crmsql_organisations_etiquettes where organisation_id = $1 and not actif', [f.id]))[0].n, 2, 'les lignes de lien restent, actif à faux');
    await refus(ex({ action: 'poser_etiquettes', genre: 'organisation', id: f.id, etiquettes: ['00000000-0000-4000-8000-000000000001'] }), 'etiquette_introuvable');
    const dB = await dans('espace-b', () => ex({ action: 'chercher_fiches' }));
    await refus(ex({ action: 'poser_etiquettes', genre: 'organisation', id: f.id, etiquettes: [dB.etiquettes[0].id] }), 'etiquette_introuvable');
    await refus(ex({ action: 'poser_etiquettes', genre: 'organisation', id: f.id }), 'demande_invalide');
  });

  // ————————————————————————————————————————————— C2.16 espace neuf
  await verifier('C2.16 espace neuf : les 5 types rendus ; un second appel n\'écrit rien ; une création marche sans avoir listé avant ; deux premiers appels simultanés : 5 types, jamais 10', async () => {
    await dans('espace-neuf1', async () => {
      assert.equal(await comptes('espace-neuf1'), '0/0/0/0/0/0');
      const c = ok(await ex({ action: 'choix_avec_qui' }));
      assert.deepEqual(c.etiquettes.map((e) => e.code).sort(), ['client_entreprise', 'client_particulier', 'fournisseur', 'organisme', 'salarie']);
      assert.deepEqual(c.etiquettes.map((e) => e.nom).sort(), ['Client entreprise', 'Client particulier', 'Fournisseur', 'Organisme', 'Salarié']);
      const apres = await comptes('espace-neuf1');
      ok(await ex({ action: 'choix_avec_qui' }));
      ok(await ex({ action: 'chercher_fiches' }));
      assert.equal(await comptes('espace-neuf1'), apres, 'un second appel n\'écrit aucune ligne (étiquettes et journal comptés)');
    });
    await dans('espace-neuf2', async () => {
      const f = await creerOrg('Société Neuve');
      assert.equal(f.nom, 'Société Neuve');
      assert.equal((await admin("select count(*)::int as n from public.crmsql_etiquettes where espace_id = 'espace-neuf2'"))[0].n, 5);
    });
    await dans('espace-neuf3', async () => {
      const [x, y] = await Promise.all([ex({ action: 'chercher_fiches' }), ex({ action: 'choix_avec_qui' })]);
      assert.equal(x.etiquettes.length, 5);
      assert.equal(y.etiquettes.length, 5);
      assert.equal((await admin("select count(*)::int as n from public.crmsql_etiquettes where espace_id = 'espace-neuf3'"))[0].n, 5);
    });
  });

  // ————————————————————————————————————————————— C2.17 les refus traduits, contre la vraie base
  await verifier('C2.17 les refus que la vraie base lève sont traduits par la carte (code, message sans identifiant ni valeur) ; un nom en alphabet cyrillique donne le message de nom_invalide', async () => {
    const f = await creerOrg('Société Refus');
    const cas = [
      ['nom_obligatoire', { action: 'creer_organisation', nom: '   ' }],
      ['nom_invalide', { action: 'creer_organisation', nom: 'Привет' }],
      ['texte_trop_long', { action: 'creer_organisation', nom: 'Société T', adresse: 'x'.repeat(501) }],
      ['siren_invalide', { action: 'creer_organisation', nom: 'Société S', siren: '12345' }],
      ['tva_invalide', { action: 'creer_organisation', nom: 'Société V', numero_tva: '!!' }],
      ['email_invalide', { action: 'creer_organisation', nom: 'Société E', email: 'pas-une-adresse' }],
      ['telephone_invalide', { action: 'creer_organisation', nom: 'Société P', telephone: 'abc' }],
      ['doublon_nom', { action: 'creer_organisation', nom: 'société refus' }],
      ['organisation_introuvable', { action: 'creer_personne', nom: 'Personne R', organisation_id: '00000000-0000-4000-8000-000000000002' }],
      ['fiche_introuvable', { action: 'lire_fiche', genre: 'organisation', id: '00000000-0000-4000-8000-000000000003' }],
      ['etiquette_introuvable', { action: 'creer_organisation', nom: 'Société G', etiquettes: ['00000000-0000-4000-8000-000000000004'] }],
      ['modifie_entre_temps', { action: 'modifier_fiche', genre: 'organisation', id: f.id, champs: { ville: 'V' }, modifie_le: '2020-01-01T00:00:00.000Z' }],
    ];
    for (const [code, demande] of cas) {
      const e = await ex(demande).catch((x) => x);
      assert.ok(e instanceof cs.ErreurCrmsqlBase, `${code} : ${e?.message}`);
      assert.equal(e.code, code);
      assert.equal(e.message, cs.REFUS_CRMSQL[code].message);
      assert.ok(!/[0-9a-f]{8}-[0-9a-f]{4}/.test(e.message) && !/Société|Personne|Привет/.test(e.message), e.message);
    }
    const g = ok(await ex({ action: 'archiver_fiche', genre: 'organisation', id: f.id }));
    await refus(ex({ action: 'modifier_fiche', genre: 'organisation', id: f.id, champs: { ville: 'V' }, modifie_le: g.fiche.modifie_le }), 'fiche_archivee');
    // nom_deja_pris : une étiquette LIBRE nommée comme une protégée, dans un espace où les six ne sont pas encore posées.
    await dans('espace-np', async () => {
      await admin("select set_config('app.espace_id', 'espace-np', false), set_config('app.crmsql_porte', '1', false)");
      await admin("insert into public.crmsql_etiquettes (nom) values ('Fournisseur')");
      await admin("select set_config('app.crmsql_porte', '', false), set_config('app.espace_id', '', false)");
      await refus(ex({ action: 'creer_organisation', nom: 'Société N' }), 'nom_deja_pris');
      assert.equal((await admin("select count(*)::int as n from public.crmsql_organisations where espace_id = 'espace-np'"))[0].n, 0);
    });
  });

  // ————————————————————————————————————————————— C2.19 cloisonnement
  await verifier('C2.19 cloisonnement : une fiche de l\'espace A est introuvable depuis B (lire, modifier, archiver, remettre, poser) ; les recherches et le choix de B ne montrent rien de A', async () => {
    await dans('espace-b', async () => {
      for (const [genre, id] of [['organisation', orgA.id], ['personne', persA.id]]) {
        await refus(ex({ action: 'lire_fiche', genre, id }), 'fiche_introuvable');
        await refus(ex({ action: 'modifier_fiche', genre, id, champs: { ville: 'Ville' }, modifie_le: orgA.modifie_le }), 'fiche_introuvable');
        await refus(ex({ action: 'archiver_fiche', genre, id }), 'fiche_introuvable');
        await refus(ex({ action: 'remettre_fiche', genre, id }), 'fiche_introuvable');
        await refus(ex({ action: 'poser_etiquettes', genre, id, etiquettes: [] }), 'fiche_introuvable');
      }
      const ch = ok(await ex({ action: 'chercher_fiches', texte: 'Personne A' }));
      assert.equal(ch.total, 0);
      const noms = new Set(ok(await ex({ action: 'chercher_fiches', limite: 100 })).fiches.map((f) => f.id));
      assert.ok(!noms.has(orgA.id) && !noms.has(persA.id));
      const choix = ok(await ex({ action: 'choix_avec_qui' }));
      assert.ok(![...choix.organisations, ...choix.personnes].some((f) => f.id === orgA.id || f.id === persA.id));
      const idsA = new Set((await admin("select id from public.crmsql_etiquettes where espace_id = 'espace-a'")).map((l) => l.id));
      assert.ok(!choix.etiquettes.some((e) => idsA.has(e.id)) && choix.etiquettes.length === 5);
    });
  });

  // ————————————————————————————————————————————— C2.22 chercher_fiches
  await verifier('C2.22 chercher_fiches : sans accents ni majuscules, par étiquette, par genre, avec pages ; ordre stable ; total correct ; signes seulement = zéro ; % et _ ne font pas joker', async () => {
    await dans('espace-r', async () => {
      const liste = ok(await ex({ action: 'chercher_fiches' }));
      const client = liste.etiquettes.find((e) => e.code === 'organisme');   // un type que les autres fiches de cet essai (typées par défaut) n'ont pas
      const e1 = await creerOrg('Électricité A', { etiquettes: [client.id] });
      await creerOrg('Plomberie B');
      await creerOrg('Prix_C 100%');
      await creerPers('Électricien Personne');
      assert.deepEqual(ok(await ex({ action: 'chercher_fiches', texte: 'élec' })).fiches.map((f) => f.nom), ['Électricien Personne', 'Électricité A']);
      assert.deepEqual(ok(await ex({ action: 'chercher_fiches', texte: 'ELECTRICITE' })).fiches.map((f) => f.id), [e1.id]);
      assert.equal(ok(await ex({ action: 'chercher_fiches', texte: 'élec', genre: 'organisation' })).total, 1);
      assert.equal(ok(await ex({ action: 'chercher_fiches', texte: 'élec', genre: 'personne' })).fiches[0].genre, 'personne');
      assert.deepEqual(ok(await ex({ action: 'chercher_fiches', etiquette_id: client.id })).fiches.map((f) => f.id), [e1.id]);
      assert.deepEqual(ok(await ex({ action: 'chercher_fiches', etiquette_code: 'organisme' })).fiches.map((f) => f.id), [e1.id]);
      for (const signes of ['---', '%', '_', '%%', ' - ']) {
        const z = ok(await ex({ action: 'chercher_fiches', texte: signes }));
        assert.equal(z.total, 0, `« ${signes} » ne trouve rien (aucun joker)`);
        assert.deepEqual(z.fiches, []);
      }
      assert.equal(ok(await ex({ action: 'chercher_fiches', texte: 'prix' })).total, 1);
      // Pages : 7 fiches mélangées (4 organisations, 3 personnes), ordre stable, pages disjointes.
      for (let i = 1; i <= 7; i += 1) { const nom = `Page ${String(i).padStart(2, '0')}`; if (i % 2) await creerOrg(nom); else await creerPers(nom); }
      const toutes = ok(await ex({ action: 'chercher_fiches', texte: 'page', limite: 100 }));
      assert.equal(toutes.total, 7);
      assert.deepEqual(toutes.fiches.map((f) => f.nom), ['Page 01', 'Page 02', 'Page 03', 'Page 04', 'Page 05', 'Page 06', 'Page 07']);
      const pages = [];
      for (const decalage of [0, 3, 6]) {
        const p = ok(await ex({ action: 'chercher_fiches', texte: 'page', limite: 3, decalage }));
        assert.equal(p.total, 7);
        assert.equal(p.limite, 3);
        assert.equal(p.decalage, decalage);
        pages.push(...p.fiches.map((f) => f.nom));
      }
      assert.deepEqual(pages, toutes.fiches.map((f) => f.nom));
      assert.deepEqual(ok(await ex({ action: 'chercher_fiches', texte: 'page', limite: 3, decalage: 3 })).fiches.map((f) => f.nom), ['Page 04', 'Page 05', 'Page 06']);
      const apresLaFin = ok(await ex({ action: 'chercher_fiches', texte: 'page', limite: 3, decalage: 20 }));
      assert.deepEqual([apresLaFin.fiches, apresLaFin.total], [[], 7], 'une page au-delà de la fin : vide, mais le total reste dit');
    });
  });

  // ————————————————————————————————————————————— C2.23 choix_avec_qui
  await verifier('CL-B choix_avec_qui avec organisation_id : seulement les personnes de cette organisation', async () => {
    const o = ok(await ex({ action: 'choix_avec_qui', limite: 1 })).organisations[0];
    const c = ok(await ex({ action: 'choix_avec_qui', organisation_id: '00000000-0000-4000-8000-0000000000ff' }));
    assert.deepEqual([c.fournisseurs.length, c.organisations.length, c.personnes.length], [0, 0, 0]);
    if (o) {
      const k = ok(await ex({ action: 'choix_avec_qui', organisation_id: o.id }));
      assert.deepEqual([k.fournisseurs.length, k.organisations.length], [0, 0]);
      assert.ok(k.personnes.every((p) => p.organisation?.id === o.id));
    }
  });
  await verifier('C2.23 choix_avec_qui : trois groupes ; fournisseurs en lecture seule (id, nom, nom court, SIREN) ; filtre d\'étiquette ; archivées exclues ; limite par groupe ; plus.<groupe> ; nom court cherché', async () => {
    await dans('espace-c', async () => {
      const vide = ok(await ex({ action: 'choix_avec_qui' }));
      assert.deepEqual([vide.fournisseurs, vide.organisations, vide.personnes], [[], [], []]);
      assert.deepEqual(vide.plus, { fournisseurs: false, organisations: false, personnes: false });
      const S = siren('55555555');
      await admin("select set_config('app.espace_id', 'espace-c', false)");
      const f1 = (await admin("insert into public.fournisseurs (nom, nom_court, siren) values ('Fournisseur Alpha', 'AlphaCourt', $1) returning id", [S]))[0].id;
      await admin("insert into public.fournisseurs (nom) values ('Fournisseur Beta')");
      const f3 = (await admin("insert into public.fournisseurs (nom) values ('Fournisseur Gamma Archivé') returning id"))[0].id;
      await admin('update public.fournisseurs set archive_le = now() where id = $1', [f3]);
      const avantF = JSON.stringify(await admin("select id, nom, nom_court, siren, modifie_le from public.fournisseurs where espace_id = 'espace-c' order by id"));
      const liste = ok(await ex({ action: 'chercher_fiches' }));
      const type = (code) => liste.etiquettes.find((e) => e.code === code).id;
      const oc = await creerOrg('Société Cliente', { etiquettes: [type('client_entreprise')] });
      await creerOrg('Société Libre', { etiquettes: [type('organisme')] });
      const pc = await creerPers('Personne Cliente', { organisation_id: oc.id, etiquettes: [type('client_particulier')] });
      await creerPers('Personne Libre', { etiquettes: [type('salarie')] });
      const oa = await creerOrg('Société Archivée');
      ok(await ex({ action: 'archiver_fiche', genre: 'organisation', id: oa.id }));
      const c = ok(await ex({ action: 'choix_avec_qui' }));
      assert.deepEqual(c.fournisseurs.map((f) => Object.keys(f).sort()), [['id', 'nom', 'nom_court', 'siren'], ['id', 'nom', 'nom_court', 'siren']]);
      assert.deepEqual(c.fournisseurs.map((f) => f.nom), ['Fournisseur Alpha', 'Fournisseur Beta']);
      assert.equal(c.fournisseurs[0].nom_court, 'AlphaCourt');
      assert.equal(c.fournisseurs[0].siren, S);
      assert.equal(c.fournisseurs[1].nom_court, null);
      assert.deepEqual(c.organisations.map((o) => o.nom), ['Société Cliente', 'Société Libre']);
      assert.deepEqual(c.personnes.map((p) => p.nom), ['Personne Cliente', 'Personne Libre']);
      assert.deepEqual(c.personnes[0].organisation, { id: oc.id, nom: 'Société Cliente', archivee: false });
      assert.equal(c.personnes[1].organisation, null);
      assert.equal(c.etiquettes.length, 5);
      assert.deepEqual(c.organisations.map((o) => o.type.code), ['client_entreprise', 'organisme'], 'chaque ligne rend son type');
      assert.deepEqual(c.personnes.map((p) => p.type.code), ['client_particulier', 'salarie']);
      assert.ok(c.organisations.every((o) => o.etiquettes.length === 1), 'une seule étiquette par fiche');
      const k = ok(await ex({ action: 'choix_avec_qui', etiquette_code: 'client_entreprise' }));
      assert.deepEqual(k.organisations.map((o) => o.id), [oc.id]);
      assert.deepEqual(k.personnes, []);
      assert.deepEqual(k.fournisseurs, [], 'un filtre autre que « fournisseur » ne lit pas les fournisseurs des Achats');
      const kp = ok(await ex({ action: 'choix_avec_qui', etiquette_code: 'client_particulier' }));
      assert.deepEqual(kp.personnes.map((p) => p.id), [pc.id]);
      assert.deepEqual(kp.organisations, []);
      const kf = ok(await ex({ action: 'choix_avec_qui', etiquette_code: 'fournisseur' }));
      assert.equal(kf.fournisseurs.length, 2, 'le filtre « fournisseur » garde les fournisseurs des Achats');
      assert.deepEqual(kf.organisations, []);
      await refus(ex({ action: 'choix_avec_qui', etiquette_code: 'tiers' }), 'demande_invalide');
      assert.equal(ok(await ex({ action: 'choix_avec_qui', texte: 'alphacourt' })).fournisseurs[0].id, f1);
      assert.equal(ok(await ex({ action: 'choix_avec_qui', texte: 'gamma' })).fournisseurs.length, 0, 'un fournisseur archivé n\'apparaît pas');
      const l1 = ok(await ex({ action: 'choix_avec_qui', limite: 1 }));
      assert.equal(l1.fournisseurs.length, 1);
      assert.equal(l1.organisations.length, 1);
      assert.equal(l1.personnes.length, 1);
      assert.deepEqual(l1.plus, { fournisseurs: true, organisations: true, personnes: true });
      assert.deepEqual(ok(await ex({ action: 'choix_avec_qui', limite: 2 })).plus, { fournisseurs: false, organisations: false, personnes: false });
      assert.equal(JSON.stringify(await admin("select id, nom, nom_court, siren, modifie_le from public.fournisseurs where espace_id = 'espace-c' order by id")), avantF, 'les fournisseurs ne sont jamais modifiés');
      await admin("select set_config('app.espace_id', '', false)");
    });
  });

  // ————————————————————————————————————————————— C2.26 journal
  await verifier('C2.26 chaque écriture laisse UNE ligne de journal explicite (creation, modification, archiver, desarchiver) en plus de la ligne du socle, avec par_ou et le « qui » ; le journal du serveur n\'a que action, statut, code, dureeMs', async () => {
    const f = await creerPers('Personne Journal');
    const g = ok(await ass({ action: 'modifier_fiche', genre: 'personne', id: f.id, champs: { ville: 'Ville J' }, modifie_le: f.modifie_le }, 'assistant_chatgpt')).fiche;
    ok(await ass({ action: 'archiver_fiche', genre: 'personne', id: f.id }, 'assistant'));
    ok(await ex({ action: 'remettre_fiche', genre: 'personne', id: f.id }));
    const j = await journalDe(f.id, 'crmsql_personnes');
    const explicites = j.filter((l) => ['creation', 'modification', 'archiver', 'desarchiver'].includes(l.action));
    assert.deepEqual(explicites.map((l) => l.action), ['creation', 'modification', 'archiver', 'desarchiver']);
    assert.deepEqual(explicites.map((l) => [l.qui, l.par_ou]), [[EMAIL_A, 'ecran'], [EMAIL_B, 'assistant:chatgpt'], [EMAIL_B, 'assistant'], [EMAIL_A, 'ecran']]);
    assert.ok(j.some((l) => l.action === 'insert') && j.filter((l) => l.action === 'update').length >= 3, `ligne du socle : ${JSON.stringify(j.map((l) => l.action))}`);
    assert.equal(g.ville, 'Ville J');
    const a = ok(await ass({ action: 'creer_organisation', nom: 'Société Assistant' }, 'assistant_claude')).fiche;
    assert.deepEqual((await journalDe(a.id)).filter((l) => l.action === 'creation').map((l) => [l.qui, l.par_ou]), [[EMAIL_B, 'assistant:claude']]);
    for (const e of evenements) {
      assert.deepEqual(Object.keys(e).filter((k) => !['action', 'statut', 'code', 'dureeMs'].includes(k)), []);
      assert.ok(!/@|Société|Personne|[0-9a-f]{8}-[0-9a-f]{4}/.test(JSON.stringify(e)), JSON.stringify(e));
    }
    assert.ok(evenements.some((e) => e.statut === 'refus') && evenements.some((e) => e.statut === 'ok'));
  });

  // ————————————————————————————————————————————— C2.20 n8n
  await verifier('C2.20 n8n : le service le refuse avant la base ; la base refuse l\'appel d\'une fonction crmsql_ et l\'écriture directe, même avec la marque du cadenas posée ; aucune ligne écrite', async () => {
    const avant = await comptes('espace-a');
    await refus(service.executer({ voie: 'n8n', email: 'n8n' }, { action: 'creer_organisation', nom: 'Société N8n' }), 'voie_refusee');
    const config = await configurer(false)();
    const acces = pb.creerAccesBase({ ouvrirConnexion: ouvrir });
    const n8n = (travail) => acces.dansTransaction(config, { voie: 'n8n', utilisateur: 'n8n' }, false, travail);
    await assert.rejects(n8n((cx) => cx.interroger(cs.SQL_ECRITURE.creer_organisation, ['Société N8n', null, null, null, null, null, null, null, null, [], false, 'n8n', null])), (e) => e.code === '42501');
    await assert.rejects(n8n(async (cx) => { await cx.interroger("select set_config('app.crmsql_porte', '1', true)"); await cx.interroger("insert into public.crmsql_organisations (nom) values ('Société N8n')"); }), (e) => e.code === '42501' || e.detail === 'fiche_par_bouton');
    // Le rôle porte lui-même ne peut pas écrire en direct sans les fonctions (le cadenas).
    const porte = pb.creerAccesBase({ ouvrirConnexion: ouvrir });
    await assert.rejects(porte.dansTransaction(config, { voie: 'navigateur', utilisateur: EMAIL_A }, false, (cx) => cx.interroger("insert into public.crmsql_organisations (nom) values ('Société Directe')")), (e) => e.detail === 'fiche_par_bouton');
    assert.equal(await comptes('espace-a'), avant);
    // n8n LIT seulement : l'accès en lecture reste (choix de la 120), l'écriture jamais.
    const lu = await n8n((cx) => cx.interroger('select count(*)::int as n from public.crmsql_organisations'));
    assert.ok(lu.rows[0].n >= 0);
  });

  // ————————————————————————————————————————————— C2.25 essai à blanc
  await verifier('C2.25 essai à blanc : les 9 actions rendent a_blanc et n\'écrivent rien (tables et journal comptés, espace neuf compris) ; sans l\'autorisation : essai_a_blanc_refuse', async () => {
    await dans('espace-bl', async () => {
      const f = await creerOrg('Société Blanche');
      const p = await creerPers('Personne Blanche');
      const arch = await creerPers('Personne Rangée');
      ok(await ex({ action: 'archiver_fiche', genre: 'personne', id: arch.id }));
      const client = await etiquetteDe('espace-bl', 'client_entreprise');
      const particulier = await etiquetteDe('espace-bl', 'client_particulier');
      const avant = await comptes('espace-bl');
      const demandes = [
        { action: 'choix_avec_qui' }, { action: 'lire_fiche', genre: 'organisation', id: f.id }, { action: 'chercher_fiches', texte: 'blanche' },
        { action: 'creer_organisation', nom: 'Société Blanche Neuve', etiquettes: [client] }, { action: 'creer_personne', nom: 'Personne Blanche Neuve', organisation_id: f.id, etiquettes: [particulier] },
        { action: 'modifier_fiche', genre: 'personne', id: p.id, champs: { ville: 'Ville B' }, modifie_le: p.modifie_le }, { action: 'archiver_fiche', genre: 'personne', id: p.id },
        { action: 'remettre_fiche', genre: 'personne', id: arch.id }, { action: 'poser_etiquettes', genre: 'personne', id: p.id, etiquettes: [await etiquetteDe('espace-bl', 'salarie')] },
      ];
      assert.deepEqual(demandes.map((d) => d.action).sort(), [...cs.ACTIONS_CRMSQL].sort());
      for (const d of demandes) {
        const x = ok(await blanc(d));
        assert.equal(x.a_blanc, true, d.action);
        assert.equal(await comptes('espace-bl'), avant, `${d.action} : rien d'écrit`);
      }
      // Un espace neuf, à blanc : les 5 types sont rendus, rien n'est écrit.
      await dans('espace-bl2', async () => {
        const x = ok(await blanc({ action: 'choix_avec_qui' }));
        assert.equal(x.etiquettes.length, 5);
        assert.equal(await comptes('espace-bl2'), '0/0/0/0/0/0');
        await refus(blanc({ action: 'creer_organisation', nom: 'Société Blanche' }), 'type_obligatoire');   // à blanc comme pour de vrai : un type est obligatoire
        assert.equal(await comptes('espace-bl2'), '0/0/0/0/0/0');
      });
      // Sans l'autorisation : le secret sans le champ, un autre compte, une voie d'assistant.
      await refus(service.executer(ecran(EMAIL_A, { aBlanc: true }), { action: 'lire_fiche', genre: 'organisation', id: f.id }), 'essai_a_blanc_refuse');
      await refus(serviceBlanc.executer(ecran(EMAIL_B, { aBlanc: true }), { action: 'lire_fiche', genre: 'organisation', id: f.id }), 'essai_a_blanc_refuse');
      await refus(serviceBlanc.executer({ voie: 'assistant', email: EMAIL_A, aBlanc: true }, { action: 'lire_fiche', genre: 'organisation', id: f.id }), 'essai_a_blanc_refuse');
      assert.equal(await comptes('espace-bl'), avant);
    });
  });

  // ————————————————————————————————————————————— C2.28 simultanéité
  await verifier('C2.28 deux créations SIMULTANÉES du même nom (deux connexions réelles) : une seule passe, l\'autre reçoit doublon_nom ; aucune erreur de contrainte brute ; ni repeatable read ni serializable', async () => {
    await dans('espace-sim', async () => {
      ok(await ex({ action: 'chercher_fiches' }));
      for (let i = 1; i <= 6; i += 1) {
        const genre = i % 2 ? 'creer_organisation' : 'creer_personne';
        const nom = `Simultanée ${i}`;
        const res = await Promise.allSettled([ex({ action: genre, nom }), ex({ action: genre, nom: nom.toLowerCase() })]);
        assert.equal(res.filter((x) => x.status === 'fulfilled').length, 1, JSON.stringify(res.map((x) => x.status)));
        const rej = res.find((x) => x.status === 'rejected').reason;
        assert.ok(rej instanceof cs.ErreurCrmsqlBase && rej.code === 'doublon_nom', `${rej?.code} ${rej?.message}`);
        const table = i % 2 ? 'crmsql_organisations' : 'crmsql_personnes';
        assert.equal((await admin(`select count(*)::int as n from public.${table} where espace_id = 'espace-sim' and nom ilike $1`, [nom]))[0].n, 1);
      }
      // Même SIREN en même temps : un seul passe (siren_en_double), jamais d'erreur de contrainte brute.
      const S = siren('99999999');
      const res = await Promise.allSettled([ex({ action: 'creer_organisation', nom: 'Siren Un', siren: S }), ex({ action: 'creer_organisation', nom: 'Siren Deux', siren: S })]);
      assert.equal(res.filter((x) => x.status === 'fulfilled').length, 1);
      assert.equal(res.find((x) => x.status === 'rejected').reason.code, 'siren_en_double');
    });
  });

  // ————————————————————————————————————————————— C2.24 vitesse (en DERNIER : 5 000 fiches fabriquées)
  await verifier('C2.24 vitesse sur 5 000 fiches : lire_fiche et chercher_fiches (texte tapé) p95 ≤ 150 ms côté base ; ouverture par le service (porte chaude) p95 ≤ 300 ms', async () => {
    await dans('espace-p', async () => {
      await admin("select set_config('app.espace_id', 'espace-p', false), set_config('app.crmsql_porte', '1', false)");
      await admin("insert into public.crmsql_organisations (nom) select 'Société ' || g || ' ' || md5(g::text) from generate_series(1, 2000) g");
      await admin("insert into public.crmsql_personnes (nom, organisation_id) select 'Personne ' || g || ' ' || md5((g + 7)::text), (select id from public.crmsql_organisations where espace_id = 'espace-p' order by id offset (g % 2000) limit 1) from generate_series(1, 3000) g");
      await admin("select set_config('app.crmsql_porte', '', false), set_config('app.espace_id', '', false)");
      assert.equal((await admin("select (select count(*) from public.crmsql_organisations where espace_id = 'espace-p') + (select count(*) from public.crmsql_personnes where espace_id = 'espace-p') as n"))[0].n, 5000);
      ok(await ex({ action: 'chercher_fiches', limite: 1 })); // pose les étiquettes et chauffe le catalogue
      const ids = (await admin("select id from public.crmsql_personnes where espace_id = 'espace-p' order by id limit 60")).map((l) => l.id);
      const mesurer = async (n, demande) => {
        const base = [];
        const chaud = [];
        for (let i = 0; i < n; i += 1) {
          mesure = { base: 0 };
          const t = performance.now();
          ok(await ex(demande(i)));
          chaud.push(performance.now() - t);
          base.push(mesure.base);
          mesure = null;
        }
        return { base: p95(base), chaud: p95(chaud) };
      };
      const lecture = await mesurer(50, (i) => ({ action: 'lire_fiche', genre: 'personne', id: ids[i] }));
      const mots = ['société 12', 'personne 3', 'elec', 'zzz', 'société 1999', 'personne 29'];
      const recherche = await mesurer(50, (i) => ({ action: 'chercher_fiches', texte: mots[i % mots.length], limite: 50 }));
      console.log(`     (p95 lire_fiche : ${lecture.base.toFixed(1)} ms côté base, ${lecture.chaud.toFixed(1)} ms porte chaude ; chercher_fiches texte tapé : ${recherche.base.toFixed(1)} ms côté base, ${recherche.chaud.toFixed(1)} ms porte chaude)`);
      assert.ok(lecture.base <= 150, `lire_fiche côté base : ${lecture.base} ms`);
      assert.ok(recherche.base <= 150, `chercher_fiches côté base : ${recherche.base} ms`);
      assert.ok(lecture.chaud <= 300, `lire_fiche porte chaude : ${lecture.chaud} ms`);
    });
  });

  await pool.end();
  await sa.end();
} catch (e) {
  echecs += 1;
  console.error(`ÉCHEC de préparation : ${e.message}`);
} finally {
  jetable.ranger();
}
console.log(`\n${verts} critère(s) vert(s), ${echecs} échec(s), ${((performance.now() - debutTotal) / 1000).toFixed(1)} s.`);
console.log(echecs ? 'Des échecs.' : 'Tout est vert.');
process.exit(echecs ? 1 : 0);
