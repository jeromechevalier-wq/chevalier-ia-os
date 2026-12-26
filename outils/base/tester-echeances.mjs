#!/usr/bin/env node
// Joue les VRAIES portes du module « Échéances » (functions/src/base/echeances-base.js) devant un PostgreSQL 17 JETABLE où le plan (outils/base/migrations, dont 211) est
// installé : chaque action contre les vraies fonctions, les vraies vues et la vraie sécurité par ligne (E1A-T1 : sans « confirme », rien n'est écrit ; E1A-T2 : la trace
// d'ouverture avant le contenu). Lancé à part, hors coche :   node outils/base/tester-echeances.mjs
// Prérequis : Postgres.app (PostgreSQL 17) ou PG_BIN ; `npm ci` dans functions/ (paquet `pg`). Refuse PGHOST / DATABASE_URL ; prise locale seulement ; données inventées.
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

const jetable = baseJetable.creer('ec-', { bin: BIN });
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
  const ec = await import(pathToFileURL(path.join(RACINE_DEPOT, 'functions/src/base/echeances-base.js')));
  const pool = new pg.Pool({ host: racine, port, user: 'porte_fn', database: 'plan', max: 4, types: creerTypes(pg.types) });
  const ouvrir = async () => { const c = await pool.connect(); return { interroger: (s, v) => (v?.length ? c.query(s, v) : c.query(s)), liberer: (x) => c.release(x ? true : undefined) }; };
  const configuration = async () => pb.validerConfiguration(JSON.stringify({ instance: 'projet-essai:europe-west9:base', base: 'plan', utilisateur: 'porte_fn', mot_de_passe: 'x', espace: 'esp-a', bucket: 'reserve-essai', cle_liens: 'k'.repeat(48), origines: ['https://site-essai.web.app'] }));
  const QUI = 'bureau@exemple.fr';
  const PDF = Buffer.concat([Buffer.from('%PDF-1.7\n'), Buffer.alloc(91, 65)]);
  const fichiers = new Map();
  let lectures = 0;
  const stockage = {
    async ecrire(b, nom, contenu) { if (fichiers.has(nom)) throw Object.assign(new Error('dup'), { code: 'Duplicate' }); fichiers.set(nom, Buffer.from(contenu)); },
    async lire(b, nom) { lectures += 1; const f = fichiers.get(nom); return f ? { contenu: f, contentType: 'application/pdf' } : null; },
  };
  const journal = [];
  const service = ec.creerServiceEcheances({
    lireConfiguration: configuration, ouvrirConnexion: ouvrir, stockage, estCompteAutorise: async (e) => e === QUI,
    lireReglageModules: async () => ({ etat: 'present', brut: ['echeances'] }), modulesActifs: (b) => b, journal: (e) => journal.push(e),
    adresseBase: async () => 'https://porte.exemple.test',
  });
  // Le compteur du menu, par la vraie porte des compteurs et la vraie vue des états.
  const cm = await import(pathToFileURL(path.join(RACINE_DEPOT, 'functions/src/base/compteurs-menu.js')));
  const compteurs = cm.creerServiceCompteursMenu({ lireConfiguration: configuration, ouvrirConnexion: ouvrir, comptesTitulaires: [QUI], lireReglageModules: async () => ({ etat: 'present', brut: ['echeances'] }) });
  const compteurMenu = async () => (await compteurs.executer({ voie: 'navigateur', email: QUI }, { action: 'compteurs_menu', cles: ['echeances.a-traiter'] })).compteurs['echeances.a-traiter'];
  const appeler = (action, demande = {}, appelant = { voie: 'navigateur', email: QUI }) => service.executer(appelant, { ...demande, action });
  const ecrire = async (action, demande = {}) => { const r = await appeler(action, { ...demande, confirme: true }); assert.equal(r.ecrit, true, `${action} : ${JSON.stringify(r)}`); return r; };
  const refuse = async (promesse, code) => { try { await promesse; } catch (e) { assert.equal(e.code, code, e.message); return; } assert.fail(`refus ${code} attendu`); };
  const compter = (table) => Number(psql('plan', ['-A', '-t', '-c', `select count(*) from public.${table} where espace_id = 'esp-a'`]).stdout.trim());
  const jour = (plus) => new Date(Date.now() + plus * 86_400_000).toISOString().slice(0, 10);
  // Un salarié et un fournisseur inventés, par les gestes du répertoire.
  r = psql('plan', ['-c', `set role porte; select set_config('app.espace_id','esp-a',false), set_config('app.utilisateur','${QUI}',false), set_config('app.par_ou','ecran',false);
    select public.crmsql_poser_etiquettes_protegees();
    select public.crmsql_creer_personne('Salarié A', null, null, null, null, null, null, null, array[(select id from public.crmsql_etiquettes where code = 'salarie')], false, '${QUI}');
    insert into public.fournisseurs (siren, nom, statut) values ('732829320', 'Sous-traitant A', 'a_verifier');
    insert into public.fournisseurs (siren, nom, statut) values ('500000005', 'Ancien Fournisseur', 'a_verifier');
    update public.fournisseurs set archive_le = now() where siren = '500000005';`]);
  if (r.status) throw new Error(r.stderr);
  const ids = {};
  await verifier('les listes se posent à la première lecture du catalogue', async () => {
    const c = await appeler('echeances_lire_catalogue');
    assert.equal(c.familles.length, 11);
    const docs = c.familles.flatMap((f) => f.documents);
    assert.equal(docs.length, 88);
    ids.visite = docs.find((d) => d.sorte === 'salarie' && d.attendu_pour_tous && c.familles.find((f) => f.sans_note).documents.includes(d)).id;
    ids.ct = docs.find((d) => d.sorte === 'vehicule_engin' && d.actif).id;
    ids.st = docs.find((d) => d.sorte === 'sous_traitant' && d.actif).id;
    ids.entreprise = docs.find((d) => d.sorte === 'entreprise' && d.actif).id;
    const liste = await appeler('echeances_lire_liste');
    assert.equal(liste.aucune_fiche, true);
    assert.ok(liste.manquants.length >= 1);
    ids.personne = (await appeler('echeances_chercher_cible', { sorte: 'salarie', texte: 'salarie a' })).cibles[0].id;
    const st = (await appeler('echeances_chercher_cible', { sorte: 'sous_traitant', texte: 'sous-traitant a' })).cibles[0];
    assert.equal(st.sous_traitant, false);
    ids.fournisseur = st.id;
    const tous = await appeler('echeances_chercher_cible', { sorte: 'sous_traitant', texte: '' });
    assert.deepEqual([tous.archives, tous.cibles.map((x) => x.nom)], [[], ['Sous-traitant A']]);
    assert.deepEqual((await appeler('echeances_chercher_cible', { sorte: 'sous_traitant', texte: 'ancien' })).archives, ['Ancien Fournisseur']);
  });
  await verifier('compteur du menu : aucune échéance, inconnu (jamais 0)', async () => { assert.equal(await compteurMenu(), null); });
  await verifier('E1A-T1 sans « confirme », rien n\'est écrit ; avec, la fiche existe', async () => {
    const demande = { document_id: ids.entreprise, date_fin: jour(10), note: 'Note inventée' };
    const essai = await appeler('echeances_ajouter', demande);
    assert.equal(essai.ecrit, false);
    assert.equal(essai.recapitulatif.date_fin, demande.date_fin);
    assert.equal(compter('echeances_fiches'), 0);
    ids.fiche = (await ecrire('echeances_ajouter', demande)).id;
    assert.equal(compter('echeances_fiches'), 1);
    await refuse(appeler('echeances_ajouter', { ...demande, confirme: true }), 'deja_en_cours');
  });
  await verifier('corriger, renouveler, retirer, remettre, lire la fiche et son historique', async () => {
    const m = await appeler('echeances_modifier', { fiche_id: ids.fiche, champs: { rappel_jours: 45 } });
    assert.equal(m.recapitulatif.apres.rappel_jours, 45);
    assert.notEqual(m.recapitulatif.avant.rappel_jours, 45);
    await ecrire('echeances_modifier', { fiche_id: ids.fiche, champs: { rappel_jours: 45 } });
    await ecrire('echeances_retirer', { fiche_id: ids.fiche });
    assert.ok((await appeler('echeances_lire_liste', { retirees: true })).fiches.some((x) => x.id === ids.fiche && x.etat === 'retiree'));
    await ecrire('echeances_remettre', { fiche_id: ids.fiche });
    const n = (await ecrire('echeances_renouveler', { fiche_id: ids.fiche, date_fin: jour(400) })).id;
    const f = await appeler('echeances_lire_fiche', { fiche_id: n });
    assert.equal(f.historique.length, 1);
    assert.equal(f.historique[0].id, ids.fiche);
    ids.fiche = n;
    assert.equal(typeof (await appeler('echeances_compteur')).a_traiter, 'number');
  });
  await verifier('les fichiers : joindre, ouvrir (E1A-T2), retirer, remettre', async () => {
    const demande = { fiche_id: ids.fiche, nom: 'piece.pdf', contenu: PDF.toString('base64') };
    assert.equal((await appeler('echeances_joindre_fichier', demande)).ecrit, false);
    assert.equal(fichiers.size, 0);
    assert.equal(compter('echeances_fichiers'), 0);
    const { fichier_id: id } = await ecrire('echeances_joindre_fichier', demande);
    assert.equal(fichiers.size, 1);
    const avant = compter('echeances_ouvertures');
    const lu = await appeler('echeances_lire_fichier', { fichier_id: id });
    assert.equal(lu.contenu, PDF.toString('base64'));
    assert.equal(compter('echeances_ouvertures'), avant + 1);
    await ecrire('echeances_retirer_fichier', { fichier_id: id });
    await ecrire('echeances_remettre_fichier', { fichier_id: id });
    assert.equal(fichiers.size, 1);
    assert.ok(lectures === 1);
  });
  await verifier('les réglages : famille, document, activation, objet', async () => {
    const famille = (await ecrire('echeances_creer_famille', { nom: 'Famille inventée' })).id;
    const doc = (await ecrire('echeances_creer_document', { famille_id: famille, nom: 'Document inventé', sorte: 'materiel_local' })).id;
    await ecrire('echeances_regler_document', { document_id: doc, champs: { rappel_jours: 60 } });
    await ecrire('echeances_activer', { genre: 'document', id: doc, actif: false });
    await ecrire('echeances_activer', { genre: 'famille', id: famille, actif: false });
    const objet = (await ecrire('echeances_creer_objet', { nom: 'Utilitaire 1', type: 'vehicule', plaque: 'AA-000-AA' })).id;
    await ecrire('echeances_regler_objet', { objet_id: objet, champs: { nom: 'Utilitaire 2' } });
    await ecrire('echeances_ajouter', { document_id: ids.ct, cible_id: objet, date_fin: jour(-1) });
    const o = (await appeler('echeances_lire_objets')).objets.find((x) => x.id === objet);
    assert.equal(o.nom, 'Utilitaire 2');
    assert.equal(o.a_traiter.length, 1);
  });
  await verifier('un caractère de contrôle dans un nom : refus propre (400), jamais 500', async () => {
    try { await appeler('echeances_creer_famille', { nom: 'Famille\u0007bis', confirme: true }); assert.fail('refus attendu'); }
    catch (e) { assert.equal(e.statut, 400, `${e.statut} ${e.code}`); }
  });
  await verifier('les salariés : liste, dossier, « pas concerné », poste ; pas de note de santé', async () => {
    await refuse(appeler('echeances_ajouter', { document_id: ids.visite, cible_id: ids.personne, date_fin: jour(30), note: 'x', confirme: true }), 'note_interdite');
    await ecrire('echeances_ajouter', { document_id: ids.visite, cible_id: ids.personne, date_fin: jour(300) });
    await ecrire('echeances_regler_dossier', { personne_id: ids.personne, poste: 'Poste inventé' });
    const d = await appeler('echeances_lire_dossier_salarie', { personne_id: ids.personne });
    assert.equal(d.poste, 'Poste inventé');
    const autre = d.familles.flatMap((f) => f.documents).find((x) => x.attendu && !x.fiche);
    await ecrire('echeances_poser_non_concerne', { document_id: autre.id, cible_id: ids.personne });
    await ecrire('echeances_remettre_concerne', { document_id: autre.id, cible_id: ids.personne });
    assert.equal((await appeler('echeances_lire_salaries')).salaries.length, 1);
  });
  await verifier('sous-traitant : une échéance expirée ressort pour le fournisseur ; n\'est pas coché pour autant', async () => {
    await ecrire('echeances_ajouter', { document_id: ids.st, cible_id: ids.fournisseur, date_fin: jour(-5) });
    const alerte = () => appeler('echeances_alerte_fournisseur', { fournisseur_id: ids.fournisseur });
    assert.deepEqual(await alerte(), { sous_traitant: false, expires: [] });
    const c = psql('plan', ['-c', `set role porte; select set_config('app.espace_id','esp-a',false), set_config('app.utilisateur','${QUI}',false), set_config('app.par_ou','ecran',false);
      select public.modifier_fournisseur('${ids.fournisseur}', '{"sous_traitant": true}'::jsonb, '${QUI}', null);`]);
    assert.equal(c.status, 0, c.stderr);
    const a = await alerte();
    assert.deepEqual([a.sous_traitant, a.expires.length], [true, 1]);
    const bloc = await appeler('echeances_alerte_fournisseur', { fournisseur_id: ids.fournisseur, avec_fiches: true });
    assert.deepEqual(bloc.fiches.map((x) => [x.concerne.id, x.etat]), [[ids.fournisseur, 'expire']]);
  });
  await verifier('réglage de l\'e-mail, export sans contenu ni trace d\'ouverture, assistant', async () => {
    await ecrire('echeances_regler_courriel', { actif: true, adresses: [QUI] });
    const reg = await appeler('echeances_lire_reglages');
    assert.deepEqual([reg.courriel_actif, reg.adresses, reg.branche], [true, [QUI], false]);
    const x = await appeler('echeances_exporter');
    assert.ok(x.echeances_fiches.length >= 1);
    assert.ok(!Object.hasOwn(x, 'echeances_ouvertures'));
    const assistant = { voie: 'assistant', email: QUI, profil: 'ecriture' };
    assert.equal(typeof (await appeler('echeances_compteur', {}, assistant)).a_traiter, 'number');
    assert.equal((await appeler('echeances_creer_famille', { nom: 'Par l\'assistant', confirme: true }, assistant)).ecrit, true);
    assert.ok(!JSON.stringify(journal).includes('inventé'));
  });
  await verifier('E5-3 : par l\'assistant, « qui » = l\'e-mail et « par où » = la voie de l\'assistant', async () => {
    const assistant = { voie: 'assistant_claude', email: QUI, profil: 'ecriture' };
    const { id } = await appeler('echeances_creer_famille', { nom: 'Par Claude', confirme: true }, assistant);
    const lu = psql('plan', ['-A', '-t', '-c', `select cree_par || '|' || par_ou from public.echeances_familles where id = '${id}'`]).stdout.trim();
    assert.equal(lu, `${QUI}|assistant:claude`);
  });
  await verifier('E5-10 : lien d\'un fichier présent ; retiré, aucun lien et aucune trace d\'ouverture de plus', async () => {
    const assistant = { voie: 'assistant_claude', email: QUI, profil: 'ecriture' };
    const [fiche] = (await appeler('echeances_lire_liste')).fiches;
    const { fichier_id: id } = await ecrire('echeances_joindre_fichier', { fiche_id: fiche.id, nom: 'lien.pdf', contenu: Buffer.concat([PDF, Buffer.from('lien')]).toString('base64') });
    assert.match((await appeler('echeances_lien_fichier', { fichier_id: id }, assistant)).lien, /token=/);
    await ecrire('echeances_retirer_fichier', { fichier_id: id });
    const avant = compter('echeances_ouvertures');
    await refuse(appeler('echeances_lien_fichier', { fichier_id: id }, assistant), 'fichier_introuvable');
    assert.equal(compter('echeances_ouvertures'), avant);
  });
  await verifier('la routine de l\'e-mail sur la vraie base : envoi unique par semaine, aucun salarié, des nombres seulement', async () => {
    const mail = await import(pathToFileURL(path.join(RACINE_DEPOT, 'functions/src/base/echeances-courriel.js')));
    await ecrire('echeances_ajouter', { document_id: ids.ct, cible_id: (await ecrire('echeances_creer_objet', { nom: 'Utilitaire 3', type: 'vehicule', plaque: 'BB-000-BB' })).id, date_fin: jour(-2) });
    const partis = [];
    const routine = mail.creerServiceCourrielEcheances({
      lireConfiguration: configuration, ouvrirConnexion: ouvrir, lireModulesActifs: async () => ['echeances'],
      lireSecret: async () => JSON.stringify({ hote: 'envoi.exemple.fr', port: 465, utilisateur: 'u', mot_de_passe: 'm', de: 'robot@exemple.fr' }),
      envoyer: async (x) => { partis.push(x); return { acceptes: 1, rejetes: 0 }; }, maintenant: () => Date.parse('2030-01-07T06:05:00Z'),
    });
    const enPanne = mail.creerServiceCourrielEcheances({
      lireConfiguration: configuration, ouvrirConnexion: ouvrir, lireModulesActifs: async () => ['echeances'],
      lireSecret: async () => JSON.stringify({ hote: 'envoi.exemple.fr', port: 465, utilisateur: 'u', mot_de_passe: 'm', de: 'robot@exemple.fr' }),
      envoyer: async () => { throw Object.assign(new Error('refus'), { code: 'smtp_refuse' }); }, maintenant: () => Date.parse('2030-01-07T06:05:00Z'),
    });
    assert.equal((await enPanne.passage()).motif, 'echec');
    assert.equal(compter('echeances_envois'), 0, 'rien parti : aucune trace');
    assert.deepEqual(await routine.passage(), { motif: 'envoye' });
    assert.deepEqual(await routine.passage(), { motif: 'deja_envoye' });
    assert.equal(partis.length, 1);
    assert.deepEqual(partis[0].a, [QUI]);
    assert.ok(partis[0].texte.includes('Utilitaire 3'));
    assert.ok(!partis[0].texte.includes('Salarié A') && !partis[0].objet.includes('Salarié'));
    assert.equal(compter('echeances_envois'), 1);
  });
  await verifier('compteur du menu : le nombre des lignes « à traiter », puis 0 quand il n\'en reste aucune', async () => {
    const aTraiter = async () => (await appeler('echeances_lire_liste')).fiches.filter((f) => f.a_traiter);
    const lignes = await aTraiter();
    assert.ok(lignes.length > 0);
    assert.equal(await compteurMenu(), lignes.length);
    for (const f of lignes) await ecrire('echeances_retirer', { fiche_id: f.id });
    assert.equal((await aTraiter()).length, 0);
    assert.equal(await compteurMenu(), 0);
  });
  await pool.end();
} catch (e) {
  echecs += 1;
  console.error(e.message);
} finally {
  jetable.ranger();
}
console.log(echecs ? `${echecs} échec(s)` : 'Tout est bon.');
process.exit(echecs ? 1 : 0);
