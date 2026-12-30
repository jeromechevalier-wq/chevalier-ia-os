#!/usr/bin/env node
// Joue la VRAIE fonction de lecture des factures de Courrier (functions/src/base/lecture-courrier.js, PR 7b) devant un PostgreSQL 17 JETABLE où le plan (outils/base/migrations, 058 comprise)
// est installé. Lancé à part, comme tester-porte.mjs :   node outils/base/tester-lecture.mjs
// L'IA et le stockage sont SIMULÉS (jamais le vrai service, jamais une vraie clé). Les courses 7b.14 et 7b.15 se jouent avec DEUX connexions réelles à la base (pool de 6), pas des doubles.
// Mêmes prudences que tester-porte.mjs : refuse PGHOST / DATABASE_URL, prise locale seulement, arrêt par « pg_ctl stop -D », effacement du seul dossier temporaire créé.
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
  console.error('Refus : PGHOST, PGHOSTADDR ou DATABASE_URL est défini. Ce script ne joue que sur une base jetable : retire ces variables.');
  process.exit(2);
}
const RACINE_DEPOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const BIN = process.env.PG_BIN || path.join(os.homedir(), 'Applications/Postgres.app/Contents/Versions/17/bin');
for (const n of ['initdb', 'pg_ctl', 'psql']) if (!fs.existsSync(path.join(BIN, n))) { console.error(`Introuvable : ${path.join(BIN, n)}`); process.exit(2); }
const ENV = { PATH: process.env.PATH || '/usr/bin:/bin', HOME: os.homedir(), TMPDIR: os.tmpdir(), LC_ALL: 'C' };
const lancer = (n, a, entree) => spawnSync(path.join(BIN, n), a, { encoding: 'utf8', env: ENV, ...(entree ? { input: entree } : {}) });

const jetable = baseJetable.creer('pl-', { bin: BIN });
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
  r = psql('postgres', ['-c', 'create database plan']);
  if (r.status) throw new Error(r.stderr);
  const dossier = path.join(RACINE_DEPOT, 'outils/base/migrations');
  for (const f of fs.readdirSync(dossier).filter((x) => x.endsWith('.sql')).sort()) {
    r = psql('plan', ['-f', path.join(dossier, f)]);
    if (r.status) throw new Error(`${f} : ${r.stderr}`);
  }
  // Depuis 182 une base neuve naît allumée ; ces essais prouvent le comportement d'une base existante éteinte (ranger avant les contrôles).
  r = psql('plan', ['-f', path.join(RACINE_DEPOT, 'outils/base/tests/interrupteur-eteint.inc')]);
  if (r.status) throw new Error(r.stderr);
  // « plan_139 » : la même base arrêtée AVANT la migration 140 (relire par le code toute facture). Le serveur y garde le comportement d'avant : les essais 070, 072 et M16-11 le jouent là.
  r = psql('postgres', ['-c', 'create database plan_139']);
  if (r.status) throw new Error(r.stderr);
  for (const f of fs.readdirSync(dossier).filter((x) => x.endsWith('.sql') && x.slice(0, 3) < '140').sort()) {
    r = psql('plan_139', ['-f', path.join(dossier, f)]);
    if (r.status) throw new Error(`plan_139, ${f} : ${r.stderr}`);
  }
  r = psql('plan_139', ['-c', "select public.preparer_espace('esp-a'); select public.preparer_espace('esp-m');"]);
  if (r.status) throw new Error(r.stderr);
  r = psql('plan', ['-c', 'create role porte_fn login noinherit in role porte, robot_reflets, robot_courrier, robot_lecture']);
  if (r.status) throw new Error(r.stderr);
  r = psql('plan', ['-c', "select public.preparer_espace('esp-a'); select public.preparer_espace('esp-b'); select public.preparer_espace('esp-c'); select public.preparer_espace('esp-d'); select public.preparer_espace('esp-e'); select public.preparer_espace('esp-f'); select public.preparer_espace('esp-g'); select public.preparer_espace('esp-h'); select public.preparer_espace('esp-i'); select public.preparer_espace('esp-j'); select public.preparer_espace('esp-m');"]);
  if (r.status) throw new Error(r.stderr);

  const require = createRequire(path.join(RACINE_DEPOT, 'functions/package.json'));
  const pg = require('pg');
  const { creerTypes } = await import(pathToFileURL(path.join(RACINE_DEPOT, 'functions/src/pilotage/postgres.js')));
  const pb = await import(pathToFileURL(path.join(RACINE_DEPOT, 'functions/src/base/porte-base.js')));
  const ab = await import(pathToFileURL(path.join(RACINE_DEPOT, 'functions/src/base/achats-base.js')));
  const lc = await import(pathToFileURL(path.join(RACINE_DEPOT, 'functions/src/base/lecture-courrier.js')));
  const { pdf } = await import(pathToFileURL(path.join(RACINE_DEPOT, 'tests/_pdf-essai.js')));
  const { REGLES_FOURNISSEURS } = await import(pathToFileURL(path.join(RACINE_DEPOT, 'functions/src/base/lecture-factures/fournisseurs/index.js')));
  const pool = new pg.Pool({ host: racine, port, user: 'porte_fn', database: 'plan', max: 6, types: creerTypes(pg.types) });
  const pool139 = new pg.Pool({ host: racine, port, user: 'porte_fn', database: 'plan_139', max: 6, types: creerTypes(pg.types) });
  let base = 'plan';
  /** Joue un essai sur la base d'avant la migration 140. */
  const avant140 = (fn) => async () => { base = 'plan_139'; try { await fn(); } finally { base = 'plan'; } };
  const ouvrir = async () => { const c = await (base === 'plan' ? pool : pool139).connect(); return { interroger: (s, v) => (v?.length ? c.query(s, v) : c.query(s)), liberer: (x) => c.release(x ? true : undefined) }; };
  let espace = 'esp-a';
  let configurationAbsente = false;
  const configuration = async () => {
    if (configurationAbsente) throw new pb.ConfigurationAbsente('absente (essai)');
    return pb.validerConfiguration(JSON.stringify({ instance: 'projet-essai:europe-west9:base', base, utilisateur: 'porte_fn', mot_de_passe: 'x', espace, bucket: 'reserve-essai', cle_liens: 'k'.repeat(48), origines: [] }));
  };
  const admin = (sql) => { const x = psql(base, ['-At'], sql); if (x.status) throw new Error(x.stderr); return x.stdout.trim().split('\n').pop(); };

  // ————— Les doubles : stockage, IA, secret, journal (jamais le vrai service).
  const fichiers = new Map();
  const pannes = new Set();
  const stockage = { async lire(bucket, nom) { if (pannes.has(nom)) throw new Error('stockage en panne (essai)'); const c = fichiers.get(`${bucket}/${nom}`); return c ? { contenu: c, contentType: 'application/pdf' } : null; } };
  const TEXTE = 'Facture FA Fournisseur Exemple SARL Total TTC 120,00 EUR (inventé pour les essais)';
  const PDF_TEXTE = Buffer.from(pdf({ texte: TEXTE }));
  const ia = { appels: 0, porte: null, mode: 'ok', cles: [], compteur: 0, controles: 0, refus: null, pendant: null, delais: [] };
  const reponseIA = () => {
    ia.compteur += 1;
    return JSON.stringify({ fournisseur: 'Fournisseur Exemple SARL', numero: `FA-2026-${String(1000 + ia.compteur)}`, date: '2026-11-15', echeance: null, iban: null, total_ht: 100, total_tva: 20, total_ttc: 120, siret: '12345678200010',
      lignes: [{ designation: 'Tube cuivre 16 mm (inventé)', reference: 'TC16', quantite: 10, unite: 'm', prix_unitaire_ht: 6, total_ht: 60 }, { designation: 'Raccord laiton (inventé)', quantite: 4, unite: 'u', prix_unitaire_ht: 10, total_ht: 40 }] });
  };
  const creerClient = ({ cle }) => { ia.cles.push(cle); return { async sonder() {
    ia.controles += 1;
    return ia.refus ? { refus: ia.refus, appel: null } : { refus: null, appel: { id: `ctl-${randomUUID()}`, cout_dollars: 0.00001, jetons_entree: 5, jetons_sortie: 1 } };
  }, async completer({ modele, delaiMs }) {
    ia.appels += 1;
    ia.delais.push(delaiMs);
    if (ia.pendant) ia.pendant();
    if (ia.porte) await ia.porte;
    if (ia.suite?.length) ia.mode = ia.suite.shift();
    if (ia.mode === 'panne') throw new Error('OpenRouter a répondu 503.');
    if (ia.mode === 'refus429') { const e = new Error('OpenRouter a répondu 429.'); e.statut = 429; throw e; }
    if (ia.mode === 'refus401') { const e = new Error('OpenRouter a répondu 401.'); e.statut = 401; throw e; }
    return { texte: ia.mode === 'illisible' ? 'ceci n\'est pas du JSON' : (ia.reponse ?? reponseIA()), jetons_entree: 1000, jetons_sortie: 200, cout_dollars: 0.01, duree_ms: 5, id: `gen-essai-${ia.appels}-${randomUUID().slice(0, 8)}`, modele };
  } }; };
  const journal = [];
  const service = lc.creerServiceLecture({ lireConfiguration: configuration, ouvrirConnexion: ouvrir, stockage, lireSecret: async () => 'cle-fausse-de-test', modele: 'exemple/modele-de-lecture', creerClient, journal: (e) => journal.push(e),
    chercherEntreprise: async () => ({ disponible: true, trouve: true, actif: true, nom: 'ENTREPRISE INVENTEE' }) });
  const ECRAN = { voie: 'navigateur', email: 'lea@exemple.test' };

  // ————— Les fiches : un scan « courriel:courrier » comme le range la porte d'Achats (rôle porte, voie de l'écran), et son fichier.
  function nouveauScan({ esp = espace, source = 'courriel:courrier', fichier = PDF_TEXTE, panne = false } = {}) {
    const ref = `${randomUUID()}/${randomUUID()}`;
    const chemin = `courrier/${ref}`;
    if (panne) pannes.add(`factures/${chemin}`);
    if (fichier) fichiers.set(`reserve-essai/factures/${chemin}`, fichier);
    const sortie = admin(`select set_config('app.espace_id', '${esp}', false), set_config('app.utilisateur', 'alice@exemple.test', false), set_config('app.par_ou', 'ecran', false);
      ${source === 'courriel:courrier' ? 'set role porte;' : ''}
      insert into public.factures_scans (source_nom, source_ref, fichier_path, piece_jointe, extraction_erreur) values ('${source}', '${ref}', '${chemin}', '${ref}', 'lecture non branchée')
      returning id || '|' || facture_id;`);
    const [id, fiche] = sortie.split('|');
    return { id, fiche, ref };
  }
  const nb = (sql) => Number(admin(sql));
  const lecturesDe = (id) => nb(`select count(*) from public.factures_scans where source_nom = 'lecture:courrier' and left(source_ref, 36) = '${id}'`);
  const commencees = (id) => nb(`select count(*) from public.factures_lectures_courrier where scan_id = '${id}'`);
  const lignesDe = (fiche) => nb(`select count(*) from public.lignes_facture_lues where facture_id = '${fiche}' and archive_le is null`);
  const coutsDe = (fiche) => nb(`select count(*) from public.couts_ia where cle_fiche = '${fiche}'`);
  const remettre = () => { ia.appels = 0; ia.porte = null; ia.mode = 'ok'; journal.length = 0; };
  const insererAncienne = (id, essai, minutes) => admin(`select set_config('app.espace_id', '${espace}', false), set_config('app.utilisateur', 'robot:lecture', false), set_config('app.par_ou', 'robot:lecture', false);
    insert into public.factures_lectures_courrier (scan_id, essai, geste, le) values ('${id}', ${essai}, 'commencee', clock_timestamp() - interval '${minutes} minutes'); select 1`);

  // ————— 7b.1, 7b.3, 7b.5, 7b.9, 7b.11 : une lecture de bout en bout
  await verifier('7b.1 (7b.3, 7b.5, 7b.9, 7b.11) une facture venue de Courrier : la routine lit son PDF, la fiche créée au tri reçoit ses lignes ; 2 PDF → 2 fiches', async () => {
    remettre();
    const a = nouveauScan(); const b = nouveauScan();
    assert.notEqual(a.fiche, b.fiche, '2 PDF → 2 fiches');
    const avant = admin(`select to_jsonb(s)::text from public.factures_scans s where id = '${a.id}'`);
    const bilan = await service.routine();
    assert.equal(bilan.lus, 2, JSON.stringify(bilan));
    assert.equal(ia.appels, 2);
    for (const x of [a, b]) {
      assert.equal(lignesDe(x.fiche), 2, '7b.1 : la fiche reçoit ses lignes');
      assert.equal(lecturesDe(x.id), 1, '7b.3 : un scan de lecture ajouté');
      assert.equal(admin(`select source_ref from public.factures_scans where source_nom = 'lecture:courrier' and facture_id = '${x.fiche}'`), `${x.id}/1`, '7b.9 : source_ref = <scan du tri>/<essai>');
      assert.equal(admin(`select (fichier_path = '${`courrier/${x.ref}`}' and piece_jointe = '${x.ref}' and email_expediteur is null)::text from public.factures_scans where source_nom = 'lecture:courrier' and facture_id = '${x.fiche}'`), 'true', '7b.9 : pièce jointe recopiée, aucun expéditeur');
      assert.equal(admin(`select par_ou from public.factures_scans where source_nom = 'lecture:courrier' and facture_id = '${x.fiche}'`), 'robot:lecture', '7b.11 : par où = robot:lecture');
      assert.equal(admin(`select par_ou from public.lignes_facture_lues where facture_id = '${x.fiche}' and archive_le is null limit 1`), 'robot:lecture');
      assert.equal(commencees(x.id), 1, '7b.14 : une seule lecture commencée');
      assert.equal(admin(`select (courriel_id is null and cle_fiche = '${x.fiche}' and piece_jointe = '${x.ref}' and workflow = 'lecture-factures' and source_nom = 'openrouter' and etape = 'lecture' and par_ou = 'robot:lecture' and cout_eur = 0.009 and taux_usd_eur = 0.9)::text from public.couts_ia where cle_fiche = '${x.fiche}'`), 'true', '7b.5 : ligne de coût');
      assert.equal(coutsDe(x.fiche), 1);
    }
    assert.equal(admin(`select to_jsonb(s)::text from public.factures_scans s where id = '${a.id}'`), avant, '7b.3 : le scan d\'origine n\'est jamais modifié');
    assert.equal(ia.cles[0], 'cle-fausse-de-test');
    const second = await service.routine();
    assert.equal(second.rien, true, 'rejouée : rien de plus à lire');
    assert.equal(ia.appels, 2);
  });

  await verifier('7b.2 (7b.9) lecture ratée : un scan « lecture:courrier » avec extraction_erreur, aucune ligne, plus de nouvel essai ; une réponse illisible coûte quand même sa ligne', async () => {
    remettre(); ia.mode = 'illisible';
    const a = nouveauScan();
    await service.routine();
    assert.equal(lecturesDe(a.id), 1);
    assert.match(admin(`select extraction_erreur from public.factures_scans where source_nom = 'lecture:courrier' and facture_id = '${a.fiche}'`), /illisible/);
    assert.equal(lignesDe(a.fiche), 0);
    assert.equal(coutsDe(a.fiche), 2, 'principal puis secours');
    await service.routine();
    assert.equal(ia.appels, 2, 'plus aucun essai');
    // Un fichier qui n'est pas un PDF lisible : lecture ratée SANS appel à l'IA.
    remettre(); ia.mode = 'ok';
    const b = nouveauScan({ fichier: Buffer.from('%PDF-1.7 abîmé (inventé)') });
    await service.routine();
    assert.equal(ia.appels, 0);
    assert.match(admin(`select extraction_erreur from public.factures_scans where source_nom = 'lecture:courrier' and facture_id = '${b.fiche}'`), /Lecture impossible/);
  });

  await verifier('7b.7 une facture venue de Courrier va à notre moteur, quel que soit un ancien réglage (aucune ligne : « n8n » avant 217, « notre_code » après)', async () => {
    remettre();
    const a = nouveauScan();
    await service.routine();
    assert.equal(lecturesDe(a.id), 1, 'lue sans aucun réglage posé');
  });

  await verifier('069 un PDF à deux documents : une fiche chacun avec ses lignes ; rejoué, rien de doublé ; un document déjà connu n\'est pas ajouté', async () => {
    remettre();
    const SIREN = (await import(pathToFileURL(path.join(RACINE_DEPOT, 'functions/src/base/lecture-factures/fournisseurs/simc.js')))).default.sirens[0];
    const doc = (numero) => [['SAS MATERIAUX | SIMC SAS', `RCS VILLE | ${SIREN} 00011`, `11111 | ${numero} | 30 AVRIL | 2026 | 31/05/26 | 1`, 'Ref.art. | Designation | Quantite | UF | Prix net Montant HT Tva',
      '1001 SAC INVENTE | 10 U | 10,00 | 100,00 | 1', `TOTAL HT = 100,00`, '11111 | (1) TVA | 20.00%x | 100,00= | 20,00 TVA=20,00', `${numero} | 120,00 EUR`]];
    const deux = Buffer.from(pdf({ rangees: [...doc('900000001'), ...doc('900000002')] }));
    const a = nouveauScan({ fichier: deux });
    const bilan = await service.routine();
    assert.equal(bilan.lus, 1, JSON.stringify(bilan));
    assert.equal(ia.appels, 0, 'lecture par code');
    const fiches = () => admin("select string_agg(numero_normalise || ':' || id, ',' order by numero_normalise) from public.factures_identite where numero_normalise in ('900000001', '900000002')");
    const [un, second] = fiches().split(',').map((x) => x.split(':')[1]);
    assert.equal(un, a.fiche);
    assert.equal(lignesDe(un), 1); assert.equal(lignesDe(second), 1);
    assert.equal(admin(`select string_agg(distinct extraction -> 'annuaire' ->> 'denomination', ',') from public.factures_scans where source_nom = 'lecture:courrier' and facture_id in ('${un}', '${second}')`), 'ENTREPRISE INVENTEE', 'annuaire rangé avec chaque document');
    assert.equal(admin(`select source_ref from public.factures_scans where facture_id = '${second}'`), `${a.id}/1/2`);
    assert.equal(admin(`select count(*) from public.factures where id = '${second}'`), '1', 'la seconde fiche est visible');
    assert.equal((await service.routine()).rien, true, 'rejouée : rien');
    const b = nouveauScan({ fichier: deux });
    await service.routine();
    assert.equal(lecturesDe(b.id), 1, 'le second envoi : sa fiche (doublon signalé par le contrôle), aucun document suivant ajouté');
    assert.equal(nb("select count(*) from public.factures_identite where numero_normalise = '900000002'"), 1);
  });

  // ————— 070 : relire une facture « À valider » lue par un moteur plus ancien (sans BL ni prix imprimés).
  await verifier('070 relecture (base d\'avant 140) : les BL sont ajoutés par un scan de plus, rien d\'autre ne change ; refus (identité, décidée, archivée, corrigée, lecture différente) sans rien écrire', avant140(async () => {
    remettre();
    const SIREN = (await import(pathToFileURL(path.join(RACINE_DEPOT, 'functions/src/base/lecture-factures/fournisseurs/simc.js')))).default.sirens[0];
    const relecteur = lc.creerServiceLecture({ lireConfiguration: configuration, ouvrirConnexion: ouvrir, stockage, lireSecret: async () => { throw new Error('aucune clé ne doit être lue'); }, creerClient,
      comptesRelecture: ['Admin@exemple.test'], journal: (e) => journal.push(e) });
    const ADMIN = { voie: 'navigateur', email: 'admin@exemple.test' };
    const doc = (numero) => Buffer.from(pdf({ rangees: [['SAS MATERIAUX | SIMC SAS', `RCS VILLE | ${SIREN} 00011`, `11111 | ${numero} | 30 AVRIL | 2026 | 31/05/26 | 1`, 'Ref.art. | Designation | Quantite | UF | Prix net Montant HT Tva',
      '02/04 BL No | 5550-001 (0001) V/commande essai | Chantier : exemple', '1001 SAC INVENTE | 10 U | 10,00 | 100,00 | 1', 'TOTAL HT = 100,00', '11111 | (1) TVA | 20.00%x | 100,00= | 20,00 TVA=20,00', `${numero} | 120,00 EUR`]] }));
    // Une facture comme la rangeait l'ancien moteur : scan du robot de recopie, avec expéditeur, analyse sans relevés, ses lignes.
    const ancienne = (numero, { ht = 100, ligne = 100 } = {}) => {
      const chemin = `ancien/${randomUUID()}.pdf`;
      fichiers.set(`reserve-essai/factures/${chemin}`, doc(numero));
      const contexte = `select set_config('app.espace_id', '${espace}', false), set_config('app.utilisateur', 'n8n', false), set_config('app.par_ou', 'n8n', false); set role robot_reflets;`;
      const fiche = admin(`${contexte}
        insert into public.factures_scans (source_nom, source_ref, email_message_id, email_expediteur, fichier_path, fournisseur, numero, date_facture, montant_ht, montant_tva, montant_ttc, extraction)
        values ('courriel', '${chemin}', '<${numero}@exemple.test>', 'compta@exemple.test', '${chemin}', 'Fournisseur Inventé', '${numero}', '2026-04-30', ${ht}, 20, 120, '{"iban": null, "garde": "oui", "eco_unitaires": {"1": 0.5}}') returning facture_id;`);
      admin(`${contexte} select public.remplacer_lignes_facture('${fiche}', '[{"designation": "SAC INVENTE", "quantite": 10, "montant_ht": ${ligne}}]'::jsonb, 'n8n');`);
      return fiche;
    };
    const relire = (fiche, qui = ADMIN) => relecteur.executer(qui, { action: 'achats_lancer_lecture_courrier', fiche_id: fiche, relire: true });
    const scans = (fiche) => nb(`select count(*) from public.factures_scans where facture_id = '${fiche}'`);
    const vue = (fiche) => admin(`select set_config('app.espace_id', '${espace}', false); select (to_jsonb(f) - 'extraction')::text from public.factures f where id = '${fiche}'`);
    const lignes = (fiche) => admin(`select string_agg(to_jsonb(l)::text, ',') from public.lignes_facture_lues l where facture_id = '${fiche}'`);
    const refuse = async (fiche, code, qui) => { const n = scans(fiche); await assert.rejects(relire(fiche, qui), (e) => e.code === code, code); assert.equal(scans(fiche), n, `${code} : rien d'écrit`); };

    const controles = ia.controles;
    const f = ancienne('900000101');
    const avant = vue(f); const lignesAvant = lignes(f);
    const ancien = admin(`select to_jsonb(s)::text from public.factures_scans s where facture_id = '${f}'`);
    await refuse(f, 'relecture_reservee', ECRAN);
    assert.deepEqual(await relire(f), { ok: true, bons: 1 });
    assert.equal(scans(f), 2, 'un scan de plus');
    assert.equal(vue(f), avant, 'montants, expéditeur, statut, agence, chantier : inchangés');
    assert.equal(lignes(f), lignesAvant, 'les lignes ne sont pas touchées');
    assert.equal(admin(`select to_jsonb(s)::text from public.factures_scans s where facture_id = '${f}' and source_nom = 'courriel'`), ancien, 'l\'ancienne analyse est conservée');
    assert.equal(admin(`select (extraction -> 'bons' -> 0 ->> 'numero') || '|' || (extraction ->> 'garde') || '|' || par_ou from public.factures_scans where facture_id = '${f}' and source_nom = 'relecture:facture'`), '5550-001|oui|robot:lecture');
    assert.equal(admin(`select qui || '|' || par_ou from public.journal_modifications where table_nom = 'factures_scans' and apres ->> 'relecture_de' = '${f}'`), 'admin@exemple.test|robot:lecture', 'journal : qui, par où');
    assert.equal(admin(`select (extraction -> 'eco_unitaires' ->> '1') || '|' || (extraction -> 'lignes_lues')::text from public.factures_scans where facture_id = '${f}' and source_nom = 'relecture:facture'`), '0.5|[100]', 'un relevé ancien absent de la nouvelle lecture est gardé');
    assert.equal(coutsDe(f), 0); assert.equal(ia.appels + (ia.controles - controles), 0, 'aucune IA');
    await refuse(f, 'rien_a_ajouter');

    await refuse(ancienne('900000102', { ligne: 90 }), 'lecture_differente');
    await refuse(ancienne('900000103', { ht: 99 }), 'lecture_differente');
    const decidee = ancienne('900000104');
    admin(`select set_config('app.espace_id', '${espace}', false), set_config('app.utilisateur', 'lea@exemple.test', false), set_config('app.par_ou', 'ecran', false);
      insert into public.factures_decisions (facture_id, decision, decide_par, decide_par_id, motif_refus) values ('${decidee}', 'refuser', 'lea@exemple.test', gen_random_uuid(), 'essai'); select 1`);
    await refuse(decidee, 'facture_decidee');
    const archivee = ancienne('900000105');
    admin(`select set_config('app.espace_id', '${espace}', false), set_config('app.utilisateur', 'lea@exemple.test', false), set_config('app.par_ou', 'ecran', false);
      insert into public.factures_decisions (facture_id, decision, decide_par, decide_par_id, motif_refus) values ('${archivee}', 'refuser', 'lea@exemple.test', gen_random_uuid(), 'essai');
      set session_replication_role = replica; update public.factures_identite set archive_le = now(), archive_par = 'lea@exemple.test' where id = '${archivee}'; select 1`);   // une archivée d'avant la 117, qui refuse tout nouvel archivage
    await refuse(archivee, 'facture_archivee');
    const corrigee = ancienne('900000106');
    admin(`select set_config('app.espace_id', '${espace}', false), set_config('app.utilisateur', 'lea@exemple.test', false), set_config('app.par_ou', 'ecran', false);
      insert into public.factures_corrections (facture_id, champ, valeur) values ('${corrigee}', 'fournisseur', 'Corrigé'); select 1`);
    await refuse(corrigee, 'facture_corrigee');
    await refuse(randomUUID(), 'fiche_introuvable');

    // Le cadenas seul, sous robot_lecture : chaque écart est refusé ; la copie exacte est acceptée.
    const COLONNES = ['source_ref', 'facture_id', 'courriel_id', 'email_message_id', 'email_expediteur', 'piece_jointe', 'fichier_path', 'fournisseur', 'numero', 'date_facture', 'montant_ht', 'montant_tva', 'montant_ttc', 'type_document', 'extraction'];
    const forcer = (fiche, change = {}, { premier = false, role = 'robot_lecture' } = {}) => psql(base, ['-At'], `select set_config('app.espace_id', '${espace}', false), set_config('app.utilisateur', 'robot:lecture', false), set_config('app.par_ou', 'robot:lecture', false); set role ${role};
      insert into public.factures_scans (source_nom, ${COLONNES.join(', ')})
      select 'relecture:facture', ${COLONNES.map((c) => change[c] ?? (c === 'source_ref' ? "s.facture_id || '/' || s.id" : `s.${c}`)).join(', ')}
        from public.factures_scans s where s.facture_id = '${fiche}' order by s.rang ${premier ? 'asc' : 'desc'} limit 1;`);
    const refusee = (r, quoi) => assert.match(r.stderr, /compléter le scan affiché/, quoi);
    const g = ancienne('900000107');
    refusee(forcer(g, { montant_ht: '1' }), 'montant');
    refusee(forcer(g, { email_expediteur: "'autre@exemple.test'" }), 'expéditeur');
    refusee(forcer(g, { email_message_id: "'<autre@exemple.test>'" }), 'identifiant du message');
    refusee(forcer(g, { courriel_id: 'gen_random_uuid()' }), 'courriel');
    refusee(forcer(g, { extraction: `s.extraction || '{"garde": "non"}'` }), 'clé hors relevés');
    refusee(forcer(g, { extraction: `'[1]'::jsonb` }), 'analyse qui n\'est pas un objet');
    refusee(forcer(g, { source_ref: `'${f}/' || s.id` }), 'référence d\'une autre fiche');
    refusee(forcer(decidee), 'facture décidée');
    const h = ancienne('900000108');
    admin(`set session_replication_role = replica; update public.factures_identite set archive_le = now(), archive_par = 'lea@exemple.test' where id = '${h}'; select 1`);
    refusee(forcer(h), 'facture archivée');
    refusee(forcer(corrigee), 'facture corrigée');
    for (const role of ['porte', 'robot_reflets']) {
      const r = psql(base, ['-At'], `select set_config('app.espace_id', '${espace}', false), set_config('app.utilisateur', 'lea@exemple.test', false), set_config('app.par_ou', 'ecran', false); set role ${role};
        insert into public.factures_scans (source_nom, source_ref) values ('relecture:facture', '${g}/${g}');`);
      assert.match(r.stderr, /ne s'écrit que par le rôle de lecture/, role);
    }
    assert.equal(scans(g), 1);
    const accepte = forcer(g);
    assert.equal(accepte.status, 0, accepte.stderr);
    assert.equal(scans(g), 2, 'la copie exacte est acceptée');
    refusee(forcer(g, {}, { premier: true }), 'copie d\'un scan qui n\'est pas le dernier');
    assert.equal(scans(g), 2);
  }));

  // ————— 072 : une ligne oubliée par l'ancienne lecture.
  await verifier('072 relecture (base d\'avant 140) : les lignes sont remplacées quand les anciennes ne font pas le HT ; associations reportées (jamais au hasard), journal ; chaque refus n\'écrit rien', avant140(async () => {
    remettre();
    const SIREN = (await import(pathToFileURL(path.join(RACINE_DEPOT, 'functions/src/base/lecture-factures/fournisseurs/simc.js')))).default.sirens[0];
    const relecteur = lc.creerServiceLecture({ lireConfiguration: configuration, ouvrirConnexion: ouvrir, stockage, lireSecret: async () => { throw new Error('aucune clé'); }, creerClient,
      comptesRelecture: ['admin@exemple.test'], journal: (e) => journal.push(e) });
    const doc = (numero) => Buffer.from(pdf({ rangees: [['SAS MATERIAUX | FOURNISSEUR INVENTE', `RCS VILLE | ${SIREN} 00011`, `11111 | ${numero} | 30 AVRIL | 2026 | 31/05/26 | 1`, 'Ref.art. | Designation | Quantite | UF | Prix net Montant HT Tva',
      '02/04 BL No | 5550-001 (0001) V/commande essai | Chantier : exemple', '1001 SAC INVENTE | 10 U | 9,00 | 90,00 | 1', '1002 VIS INVENTEE | 1 U | 10,00 | 10,00 | 1', 'TOTAL HT = 100,00', '11111 | (1) TVA | 20.00%x | 100,00= | 20,00 TVA=20,00', `${numero} | 120,00 EUR`]] }));
    const contexte = (role = 'robot_reflets') => `select set_config('app.espace_id', '${espace}', false), set_config('app.utilisateur', 'n8n', false), set_config('app.par_ou', 'n8n', false); set role ${role};`;
    const nom = (await import(pathToFileURL(path.join(RACINE_DEPOT, 'functions/src/base/lecture-factures/moteur.js')))).lireFacture;
    const modeleLu = (await nom({ fichier: { nom: 'f.pdf', octets: new Uint8Array(doc('900000200')) }, modele: 'aucun', modeleSecours: 'aucun', client: {}, espace: null }));
    const [l1, l2] = modeleLu.lignes;
    assert.equal(modeleLu.lignes.length, 2, 'le PDF d\'essai se lit en 2 lignes');
    const ancienne = (numero, lignes = [l1]) => {
      const chemin = `ancien/${randomUUID()}.pdf`;
      fichiers.set(`reserve-essai/factures/${chemin}`, doc(numero));
      const extraction = JSON.stringify({ fournisseur: modeleLu.scan.extraction.fournisseur, eco_unitaires: { 1: 0.5 } });
      const fiche = admin(`${contexte()}
        insert into public.factures_scans (source_nom, source_ref, fichier_path, fournisseur, numero, date_facture, montant_ht, montant_tva, montant_ttc, extraction)
        values ('courriel', '${chemin}', '${chemin}', '${modeleLu.scan.fournisseur}', '${numero}', '${modeleLu.scan.date_facture}', 100, 20, 120, '${extraction.replaceAll("'", "''")}') returning facture_id;`);
      admin(`${contexte()} select public.remplacer_lignes_facture('${fiche}', '${JSON.stringify(lignes).replaceAll("'", "''")}'::jsonb, 'n8n');`);
      return fiche;
    };
    const relire = (fiche) => relecteur.executer({ voie: 'navigateur', email: 'admin@exemple.test' }, { action: 'achats_lancer_lecture_courrier', fiche_id: fiche, relire: true });
    const etat = (fiche) => `${nb(`select count(*) from public.factures_scans where facture_id = '${fiche}'`)}|${admin(`select string_agg(id::text, ',' order by "position") from public.lignes_facture_lues where facture_id = '${fiche}' and archive_le is null`)}`;
    const refuse = async (fiche, code) => { const n = etat(fiche); await assert.rejects(relire(fiche), (e) => e.code === code, code); assert.equal(etat(fiche), n, `${code} : rien d'écrit`); };
    const lier = (fiche) => admin(`select set_config('app.espace_id', '${espace}', false), set_config('app.utilisateur', 'lea@exemple.test', false), set_config('app.par_ou', 'ecran', false);
      with f as (insert into public.fournisseurs (nom) values ('Fournisseur ' || gen_random_uuid()) returning id),
           a as (insert into public.articles_fournisseur (fournisseur_id, designation, unite) select id, 'Article inventé', 'U' from f returning id)
      select public.lier_ligne_article((select l.id from public.lignes_facture_lues l where l.facture_id = '${fiche}' and l."position" = 1 and l.archive_le is null), a.id) from a;
      select article_fournisseur_id from public.lignes_facture where facture_id = '${fiche}' and "position" = 1`);

    const f = ancienne('900000201');
    const article = lier(f);
    assert.deepEqual(await relire(f), { ok: true, bons: 1, lignes_remplacees: { avant: 1, apres: 2 } });
    assert.equal(lignesDe(f), 2);
    assert.equal(admin(`select string_agg("position" || ':' || coalesce(article_fournisseur_id::text, '-'), ',' order by "position") from public.lignes_facture where facture_id = '${f}'`), `1:${article},2:-`, 'association reportée');
    assert.equal(nb(`select count(*) from public.lignes_facture_lues where facture_id = '${f}' and archive_le is not null`), 1, 'ancienne ligne archivée');
    assert.equal(admin(`select lignes_etat from public.factures where id = '${f}'`), 'lues');
    assert.equal(admin(`select coalesce(extraction ->> 'eco_unitaires', 'aucun') from public.factures_scans where facture_id = '${f}' and source_nom = 'relecture:facture'`), 'aucun');
    assert.equal(nb(`select count(*) from public.journal_modifications where qui = 'admin@exemple.test' and (apres ->> 'relecture_de' = '${f}' and apres -> 'lignes_remplacees' ->> 'apres' = '2')`), 1);
    assert.equal(nb(`select count(*) from public.journal_modifications where enregistrement_id = '${f}' and action = 'remplacement des lignes' and qui = 'admin@exemple.test'`), 1);

    await refuse(ancienne('900000202', [{ ...l1, montant_ht: 100 }]), 'lecture_differente');
    const g = ancienne('900000203', [{ ...l1, designation: 'Libellé que la nouvelle lecture ne donne pas' }]);
    const perdu = lier(g);
    // Depuis 114, plus de refus « association_non_reportable » : les lignes sont remplacées, et le lien n'est JAMAIS posé sur une ligne qui n'a pas le même contenu.
    assert.deepEqual((await relire(g)).lignes_remplacees, { avant: 1, apres: 2 });
    assert.equal(lignesDe(g), 2);
    assert.equal(nb(`select count(*) from public.lignes_facture where facture_id = '${g}' and article_fournisseur_id = '${perdu}'`), 0, 'association non reportable : pas reportée au hasard');
    const forcee = (sql) => admin(`set session_replication_role = replica; ${sql}; select 1`);
    const h = ancienne('900000204');
    forcee(`insert into public.decisions_hausses (espace_id, article_fournisseur_id, decision, prix_decision, date_vue, decide_par, facture_origine_id, cree_par, modifie_par)
      values ('${espace}', '${lier(h)}', 'a_negocier', 1, '2026-04-30', 'lea@exemple.test', '${h}', 'lea@exemple.test', 'lea@exemple.test')`);
    await refuse(h, 'ligne_avec_saisie');
    const c = ancienne('900000207');
    forcee(`insert into public.contestations (espace_id, ligne_id, facture_id, article_fournisseur_id, resultat_decision_id, prix_negocie, prix_facture, quantite, montant_demande, conteste_par, cree_par, modifie_par)
      select '${espace}', l.id, l.facture_id, '${lier(c)}', gen_random_uuid(), 1, 2, 1, 1, 'lea@exemple.test', 'lea@exemple.test', 'lea@exemple.test' from public.lignes_facture_lues l where l.facture_id = '${c}'`);
    await refuse(c, 'ligne_avec_saisie');
    const d = ancienne('900000205');
    admin(`select set_config('app.espace_id', '${espace}', false), set_config('app.utilisateur', 'lea@exemple.test', false), set_config('app.par_ou', 'ecran', false);
      insert into public.factures_decisions (facture_id, decision, decide_par, decide_par_id, motif_refus) values ('${d}', 'refuser', 'lea@exemple.test', gen_random_uuid(), 'essai'); select 1`);
    await refuse(d, 'facture_decidee');
    // La fonction seule, sous robot_lecture : elle refait chaque contrôle en base.
    const appeler = (fiche, lignes) => psql(base, ['-At'], `${contexte('robot_lecture')} select public.relecture_remplacer_lignes('${fiche}', '${JSON.stringify(lignes).replaceAll("'", "''")}'::jsonb, 'admin@exemple.test');`);
    const scanRelu = (fiche) => { const x = psql(base, ['-At'], `${contexte('robot_lecture')} insert into public.factures_scans (source_nom, source_ref, facture_id, courriel_id, email_message_id, email_expediteur, piece_jointe, fichier_path, fournisseur, numero, date_facture, montant_ht, montant_tva, montant_ttc, type_document, extraction, extraction_erreur)
      select 'relecture:facture', s.facture_id || '/' || s.id, s.facture_id, s.courriel_id, s.email_message_id, s.email_expediteur, s.piece_jointe, s.fichier_path, s.fournisseur, s.numero, s.date_facture, s.montant_ht, s.montant_tva, s.montant_ttc, s.type_document, s.extraction, s.extraction_erreur from public.factures_scans s where s.facture_id = '${fiche}';`); assert.equal(x.status, 0, `${admin(`select numero from public.factures where id = '${fiche}'`)} ${x.stderr}`); };
    const non = (fiche, lignes, motif, quoi) => { const n = etat(fiche); assert.match(appeler(fiche, lignes).stderr, motif, quoi); assert.equal(etat(fiche), n, `${quoi} : rien d'écrit`); };
    const j = ancienne('900000206');
    non(j, [l1, l2], /ne se remplacent pas/, 'sans scan de relecture');
    scanRelu(j);
    non(j, [l1], /ne se remplacent que si/, 'les nouvelles ne font pas le HT');
    const juste = ancienne('900000208', [l1, l2]); scanRelu(juste);
    non(juste, [l1, l2], /ne se remplacent que si/, 'les anciennes font déjà le HT');
    const arch = ancienne('900000209'); scanRelu(arch);
    forcee(`update public.factures_identite set archive_le = now(), archive_par = 'lea@exemple.test' where id = '${arch}'`);
    non(arch, [l1, l2], /ne se remplacent pas/, 'archivée');
    const corr = ancienne('900000210'); scanRelu(corr);
    forcee(`insert into public.factures_corrections (espace_id, facture_id, champ, valeur, cree_par, modifie_par) values ('${espace}', '${corr}', 'fournisseur', 'X', 'lea@exemple.test', 'lea@exemple.test')`);
    non(corr, [l1, l2], /ne se remplacent pas/, 'corrigée');
    for (const decision of ['accepter', 'refuser']) {
      const x = ancienne(decision === 'accepter' ? '900000211' : '900000212'); scanRelu(x);
      forcee(`insert into public.factures_decisions (espace_id, facture_id, decision, decide_par, decide_par_id, motif_refus, cree_par, modifie_par) values ('${espace}', '${x}', '${decision}', 'lea@exemple.test', gen_random_uuid(), ${decision === 'refuser' ? "'essai'" : 'null'}, 'lea@exemple.test', 'lea@exemple.test')`);
      non(x, [l1, l2], /ne se remplacent pas/, decision);
    }
    assert.equal(appeler(j, [l1, l2]).status, 0, 'conditions réunies : accepté');
    assert.equal(lignesDe(j), 2);
  }));

  // ————— 140 : la même demande sur la base d'aujourd'hui (relire par le code toute facture).
  await verifier('140 relecture depuis l\'écran : BL ajoutés sans toucher aux lignes ; ligne oubliée retrouvée, association reportée ; en-tête différent = gardée, aucun scan écrit', async () => {
    remettre();
    const SIREN = (await import(pathToFileURL(path.join(RACINE_DEPOT, 'functions/src/base/lecture-factures/fournisseurs/simc.js')))).default.sirens[0];
    const { lireFacture } = await import(pathToFileURL(path.join(RACINE_DEPOT, 'functions/src/base/lecture-factures/moteur.js')));
    const relecteur = lc.creerServiceLecture({ lireConfiguration: configuration, ouvrirConnexion: ouvrir, stockage, lireSecret: async () => { throw new Error('aucune clé'); }, creerClient,
      comptesRelecture: ['admin@exemple.test'], journal: (e) => journal.push(e) });
    const doc = (numero) => Buffer.from(pdf({ rangees: [['SAS MATERIAUX | FOURNISSEUR INVENTE', `RCS VILLE | ${SIREN} 00011`, `11111 | ${numero} | 30 AVRIL | 2026 | 31/05/26 | 1`, 'Ref.art. | Designation | Quantite | UF | Prix net Montant HT Tva',
      '02/04 BL No | 5550-001 (0001) V/commande essai | Chantier : exemple', '1001 SAC INVENTE | 10 U | 9,00 | 90,00 | 1', '1002 VIS INVENTEE | 1 U | 10,00 | 10,00 | 1', 'TOTAL HT = 100,00', '11111 | (1) TVA | 20.00%x | 100,00= | 20,00 TVA=20,00', `${numero} | 120,00 EUR`]] }));
    const lu = await lireFacture({ fichier: { nom: 'f.pdf', octets: new Uint8Array(doc('900000300')) }, modele: 'aucun', modeleSecours: 'aucun', client: {}, espace: null });
    const [l1, l2] = lu.lignes;
    const contexte = `select set_config('app.espace_id', '${espace}', false), set_config('app.utilisateur', 'n8n', false), set_config('app.par_ou', 'n8n', false); set role robot_reflets;`;
    const ancienne = (numero, lignes, { ht = 100, fournisseur = lu.scan.fournisseur, analyse = { fournisseur: lu.scan.extraction.fournisseur } } = {}) => {
      const chemin = `ancien/${randomUUID()}.pdf`;
      fichiers.set(`reserve-essai/factures/${chemin}`, doc(numero));
      const extraction = JSON.stringify({ ...analyse, garde: 'oui' });
      const fiche = admin(`${contexte}
        insert into public.factures_scans (source_nom, source_ref, fichier_path, fournisseur, numero, date_facture, montant_ht, montant_tva, montant_ttc, extraction)
        values ('courriel', '${chemin}', '${chemin}', '${fournisseur.replaceAll("'", "''")}', '${numero}', '${lu.scan.date_facture}', ${ht}, 20, 120, '${extraction.replaceAll("'", "''")}') returning facture_id;`);
      admin(`${contexte} select public.remplacer_lignes_facture('${fiche}', '${JSON.stringify(lignes).replaceAll("'", "''")}'::jsonb, 'n8n');`);
      return fiche;
    };
    const relire = (fiche) => relecteur.executer({ voie: 'navigateur', email: 'admin@exemple.test' }, { action: 'achats_lancer_lecture_courrier', fiche_id: fiche, relire: true });
    const scans = (fiche) => nb(`select count(*) from public.factures_scans where facture_id = '${fiche}'`);
    const lignes = (fiche) => admin(`select string_agg(to_jsonb(l)::text, ',' order by l."position") from public.lignes_facture_lues l where facture_id = '${fiche}'`);
    const garde = async (fiche, code, phrase) => { const avant = [scans(fiche), lignes(fiche)]; await assert.rejects(relire(fiche), (e) => e.code === code && phrase.test(e.message), code); assert.deepEqual([scans(fiche), lignes(fiche)], avant, `${code} : rien d'écrit`); };

    const f = ancienne('900000301', [l1, l2]);
    const avant = lignes(f);
    assert.deepEqual(await relire(f), { ok: true, bons: 1, resultat: 'completee', raisons: [], signalements: [] });
    assert.equal(scans(f), 2, 'un scan de plus');
    assert.equal(lignes(f), avant, 'les lignes ne sont pas touchées');
    assert.equal(admin(`select (extraction -> 'bons' -> 0 ->> 'numero') || '|' || (extraction ->> 'garde') || '|' || par_ou from public.factures_scans where facture_id = '${f}' and source_nom = 'relecture:facture'`), '5550-001|oui|robot:lecture');
    await garde(f, 'rien_a_ajouter', /./);

    const g = ancienne('900000302', [l1]);
    const article = admin(`select set_config('app.espace_id', '${espace}', false), set_config('app.utilisateur', 'lea@exemple.test', false), set_config('app.par_ou', 'ecran', false);
      with f as (insert into public.fournisseurs (nom) values ('Fournisseur ' || gen_random_uuid()) returning id),
           a as (insert into public.articles_fournisseur (fournisseur_id, designation, unite) select id, 'Article inventé', 'U' from f returning id)
      select public.lier_ligne_article((select l.id from public.lignes_facture_lues l where l.facture_id = '${g}' and l."position" = 1 and l.archive_le is null), a.id) from a;
      select article_fournisseur_id from public.lignes_facture where facture_id = '${g}' and "position" = 1`);
    assert.deepEqual(await relire(g), { ok: true, bons: 1, lignes_remplacees: { avant: 1, apres: 2 }, resultat: 'lignes_remplacees', raisons: [], signalements: [] });
    assert.equal(lignesDe(g), 2);
    assert.equal(admin(`select article_fournisseur_id from public.lignes_facture where facture_id = '${g}' and "position" = 1`), article, 'association reportée');

    await garde(ancienne('900000303', [l1, l2], { ht: 99 }), 'relecture_gardee', /les totaux, la date ou le fournisseur lus diffèrent/);
    await garde(ancienne('900000304', [l1, l2], { fournisseur: 'Un Autre Fournisseur (inventé)', analyse: {} }), 'relecture_gardee', /les totaux, la date ou le fournisseur lus diffèrent/);
    assert.equal(ia.appels, 0, 'aucune IA');
  });

  // ————— 7b.13 : l'écran lance la lecture sans attendre la routine
  await verifier('7b.13 l\'action de l\'écran lit la fiche tout de suite (routine suspendue), par robot:lecture ; refusée : autre espace, fiche hors Courrier ; déjà lue : ne fait rien, sans erreur', async () => {
    remettre();
    const a = nouveauScan();
    assert.equal(lecturesDe(a.id), 0, 'avant : aucune lecture (la routine n\'a pas tourné)');
    const rep = await service.executer(ECRAN, { action: 'achats_lancer_lecture_courrier', fiche_id: a.fiche });
    assert.deepEqual(rep, { ok: true }, 'rien à afficher');
    assert.equal(lecturesDe(a.id), 1);
    assert.equal(lignesDe(a.fiche), 2);
    assert.equal(admin(`select par_ou from public.factures_scans where source_nom = 'lecture:courrier' and facture_id = '${a.fiche}'`), 'robot:lecture', 'jamais la voie de l\'écran');
    assert.equal(admin(`select declencheur from public.couts_ia where cle_fiche = '${a.fiche}'`), 'manuel');
    const appels = ia.appels;
    assert.deepEqual(await service.executer(ECRAN, { action: 'achats_lancer_lecture_courrier', fiche_id: a.fiche }), { ok: true }, 'déjà lue : sans erreur');
    assert.equal(ia.appels, appels, 'déjà lue : aucun appel de plus');
    // Une fiche d'un autre espace est invisible.
    const autre = nouveauScan({ esp: 'esp-b' });
    await assert.rejects(service.executer(ECRAN, { action: 'achats_lancer_lecture_courrier', fiche_id: autre.fiche }), (e) => e.statut === 404 && e.code === 'fiche_introuvable');
    assert.equal(lecturesDe(autre.id), 0);
    // Une fiche qui n'est pas venue de Courrier (dépôt à la main) est refusée.
    const main = nouveauScan({ source: 'depot' });
    await assert.rejects(service.executer(ECRAN, { action: 'achats_lancer_lecture_courrier', fiche_id: main.fiche }), (e) => e.statut === 404);
    assert.equal(ia.appels, appels);
  });

  // ————— 7b.14 : la course, deux connexions réelles, aucune transaction pendant l'IA
  await verifier('7b.14 l\'action et la routine au même instant : UNE lecture commencée, UN scan, UN jeu de lignes, UN appel IA, une ligne de coût ; aucune transaction ouverte pendant l\'IA ; rejouée : rien ne double', async () => {
    remettre();
    espace = 'esp-d';
    try {
      const a = nouveauScan();
      let ouvrirIA; ia.porte = new Promise((res) => { ouvrirIA = res; });
      const action = service.executer(ECRAN, { action: 'achats_lancer_lecture_courrier', fiche_id: a.fiche });
      const routine = service.routine();
      for (let i = 0; i < 100 && ia.appels < 1; i += 1) await new Promise((res) => setTimeout(res, 50));
      assert.equal(ia.appels, 1, 'un premier appel IA est parti');
      await new Promise((res) => setTimeout(res, 400));   // laisse au second lecteur le temps de passer son tour
      assert.equal(nb("select count(*) from pg_stat_activity where usename = 'porte_fn' and state like 'idle in transaction%'"), 0, 'aucune transaction ouverte pendant l\'appel à l\'IA');
      assert.equal(nb("select count(*) from pg_locks where locktype = 'advisory' and granted"), 0, 'aucun verrou tenu pendant l\'appel à l\'IA');
      ouvrirIA();
      await Promise.all([action, routine]);
      assert.equal(ia.appels, 1, 'un seul appel IA');
      assert.equal(commencees(a.id), 1, 'une seule lecture commencée');
      assert.equal(lecturesDe(a.id), 1, 'un seul scan de lecture');
      assert.equal(lignesDe(a.fiche), 2, 'un seul jeu de lignes');
      assert.equal(nb(`select count(*) from public.lignes_facture_lues where facture_id = '${a.fiche}'`), 2, 'aucune ligne archivée : rien n\'a été écrit deux fois');
      assert.equal(coutsDe(a.fiche), 1, 'une ligne de coût par étape');
      await service.executer(ECRAN, { action: 'achats_lancer_lecture_courrier', fiche_id: a.fiche });
      await service.routine();
      assert.equal(ia.appels, 1, 'rejouée : rien ne double');
      // L'unicité de la base : une seconde ligne pour le même (scan, essai) est refusée.
      assert.throws(() => admin(`select set_config('app.espace_id', 'esp-d', false), set_config('app.utilisateur', 'robot:lecture', false), set_config('app.par_ou', 'robot:lecture', false); insert into public.factures_lectures_courrier (scan_id, essai, geste) values ('${a.id}', 1, 'commencee')`), /duplicate|unique|dupliqu/i);
    } finally { espace = 'esp-a'; }
  });

  // ————— 7b.15 et 7b.15 bis : l'écran absent ; essai suivant ; plafond
  await verifier('7b.15 « Valider » sans seconde action : le scan reste sans lecture, la routine le lit à son passage ; une lecture commencée de plus de 8 minutes sans résultat → essai suivant (/2) ; de moins de 8 minutes → elle attend', async () => {
    remettre();
    espace = 'esp-e';
    try {
      const a = nouveauScan();
      assert.equal(lecturesDe(a.id), 0, 'sans seconde action : le scan reste sans lecture');
      await service.routine();
      assert.equal(lecturesDe(a.id), 1, 'la routine le lit');
      const b = nouveauScan();
      insererAncienne(b.id, 1, 1);        // commencée il y a 1 minute : en cours
      await service.routine();
      assert.equal(lecturesDe(b.id), 0, 'une lecture de moins de 8 minutes est en cours : on attend');
      assert.equal(commencees(b.id), 1);
      remettre();
      const c = nouveauScan();
      insererAncienne(c.id, 1, 10);       // commencée il y a 10 minutes, sans résultat
      await service.routine();
      assert.equal(commencees(c.id), 2, 'l\'essai suivant est commencé');
      assert.equal(admin(`select source_ref from public.factures_scans where source_nom = 'lecture:courrier' and facture_id = '${c.fiche}'`), `${c.id}/2`);
      assert.equal(lignesDe(c.fiche), 2);
    } finally { espace = 'esp-a'; }
  });

  await verifier('7b.15 bis plafond de 3 essais : la routine n\'appelle plus l\'IA, écrit un scan en erreur, puis plus rien', async () => {
    remettre();
    espace = 'esp-c';
    try {
      const a = nouveauScan();
      for (const n of [1, 2, 3]) insererAncienne(a.id, n, 500 - n);
      const couts = nb("select count(*) from public.couts_ia where etape <> 'controle'");
      await service.routine();
      assert.equal(ia.appels, 0, 'aucun appel à l\'IA');
      assert.equal(nb("select count(*) from public.couts_ia where etape <> 'controle'"), couts, 'aucune ligne de coût de lecture de plus');
      assert.equal(lecturesDe(a.id), 1);
      assert.match(admin(`select extraction_erreur from public.factures_scans where source_nom = 'lecture:courrier' and facture_id = '${a.fiche}'`), /trois essais/);
      await service.routine();
      assert.equal(ia.appels, 0);
      assert.equal(lecturesDe(a.id), 1, 'plus aucun essai ensuite');
      assert.equal(commencees(a.id), 3);
    } finally { espace = 'esp-a'; }
  });

  await verifier('7b.15 (IA en panne) un appel à l\'IA qui échoue n\'écrit rien : la ligne commencée reste, la lecture reprendra', async () => {
    remettre(); ia.mode = 'panne';
    const a = nouveauScan();
    const bilan = await service.routine();
    assert.equal(bilan.a_reessayer, 1, JSON.stringify(bilan));
    assert.equal(lecturesDe(a.id), 0);
    assert.equal(commencees(a.id), 1);
    assert.equal(coutsDe(a.fiche), 0);
    // Tant que l'essai a moins de 8 minutes, un autre passage ne rappelle pas l'IA.
    ia.mode = 'ok';
    await service.routine();
    assert.equal(lecturesDe(a.id), 0, 'moins de 8 minutes : en cours');
  });

  await verifier('secours : DeepSeek illisible puis Haiku en panne → aucune lecture, mais le coût du premier appel est noté ; DeepSeek illisible puis Haiku bon → deux lignes de coût', async () => {
    remettre(); espace = 'esp-f';
    try {
      const a = nouveauScan();
      ia.suite = ['illisible', 'panne'];
      await service.routine();
      assert.equal(lecturesDe(a.id), 0); assert.equal(coutsDe(a.fiche), 1);
      const b = nouveauScan();
      ia.suite = ['illisible', 'ok'];
      const bilan = await service.routine();
      assert.equal(bilan.secours, 1, JSON.stringify(bilan));
      assert.equal(lecturesDe(b.id), 1); assert.equal(coutsDe(b.fiche), 2);
    } finally { espace = 'esp-a'; ia.suite = null; }
  });

  await verifier('clé ou crédit refusé au contrôle : aucun essai consommé, aucun appel de lecture, la facture est lue quand le service revient', async () => {
    remettre(); espace = 'esp-g';
    try {
      const a = nouveauScan();
      ia.refus = 402;
      for (let i = 0; i < 4; i += 1) assert.equal((await service.routine()).restants, 1);
      await assert.rejects(service.executer(ECRAN, { action: 'achats_lancer_lecture_courrier', fiche_id: a.fiche }), (e) => e.code === 'lecture_non_reglee');
      assert.deepEqual([ia.appels, commencees(a.id), lecturesDe(a.id)], [0, 0, 0]);
      ia.refus = null; ia.delais = [];
      await service.routine();
      assert.deepEqual([lecturesDe(a.id), commencees(a.id)], [1, 1]);
      assert.deepEqual(ia.delais, [120_000], 'délais de la routine');
      assert.ok(nb("select count(*) from public.couts_ia where espace_id = 'esp-g' and etape = 'controle' and cle_fiche is null") >= 1, 'le contrôle a sa ligne de coût');
      const b = nouveauScan();
      ia.delais = [];
      await service.executer(ECRAN, { action: 'achats_lancer_lecture_courrier', fiche_id: b.fiche });
      assert.deepEqual(ia.delais, [35_000], 'délais de l\'écran');
    } finally { espace = 'esp-a'; ia.refus = null; }
  });

  await verifier('facture décidée pendant la lecture : ni scan ni lignes, le coût reste noté', async () => {
    remettre(); espace = 'esp-h';
    try {
      const a = nouveauScan();
      ia.pendant = () => admin(`select set_config('app.espace_id', 'esp-h', false), set_config('app.utilisateur', 'alice@exemple.test', false), set_config('app.par_ou', 'ecran', false);
        insert into public.factures_decisions (facture_id, decision, decide_par, decide_par_id, motif_refus) values ('${a.fiche}', 'refuser', 'alice@exemple.test', gen_random_uuid(), 'essai (inventé)'); select 1`);
      await service.routine();
      assert.equal(admin(`select set_config('app.espace_id', 'esp-h', false); select public.statut_de_facture('${a.fiche}')`), 'refusee');
      assert.deepEqual([lecturesDe(a.id), lignesDe(a.fiche), coutsDe(a.fiche)], [0, 0, 1]);
    } finally { espace = 'esp-a'; ia.pendant = null; }
  });

  await verifier('port et remise : les lignes s\'écrivent (montant négatif compris), la somme est juste, seules les vraies lignes ont une quantité (donc un prix)', async () => {
    remettre(); espace = 'esp-i';
    try {
      ia.reponse = JSON.stringify({ fournisseur: 'Fournisseur Exemple SARL', numero: 'FA-FRAIS', date: '2026-11-15', total_ht: 100, total_tva: 20, total_ttc: 120,
        lignes: [{ designation: 'Tube (inventé)', quantite: 10, unite: 'm', prix_unitaire_ht: 9.8, total_ht: 98 }, { designation: 'Port', frais: true, quantite: 1, total_ht: 12 }, { designation: 'Remise', frais: true, total_ht: -10 }] });
      const a = nouveauScan();
      await service.routine();
      assert.equal(lignesDe(a.fiche), 3);
      assert.equal(nb(`select count(*) from public.lignes_facture_lues where facture_id = '${a.fiche}' and quantite > 0 and montant_ht > 0`), 1);
      assert.equal(admin(`select set_config('app.espace_id', 'esp-i', false); select lignes_etat from public.factures where id = '${a.fiche}'`), 'lues');
    } finally { espace = 'esp-a'; ia.reponse = null; }
  });

  await verifier('23/12 numéro déjà porté par une autre facture du même fournisseur (vraie base) : un appel court le relit ; la même facture reçue deux fois ne le déclenche pas', async () => {
    remettre();
    const lue = (o) => JSON.stringify({ fournisseur: 'Fournisseur Exemple SARL', numero: '77001', date: '2026-11-16', total_ht: 100, total_tva: 20, total_ttc: 120, siret: '12345678200010', lignes: [{ designation: 'Tube (inventé)', total_ht: 100 }], ...o });
    const lire = async (...reponses) => {
      const s = nouveauScan({ fichier: Buffer.from(pdf({ texte: 'Facture FA-88002 client 77001 Fournisseur Exemple SARL Total TTC 240,00 EUR (essai)' })) });
      const suite = [...reponses]; const avant = ia.appels;
      ia.pendant = () => { ia.reponse = suite.shift() ?? null; };
      try { await service.routine(); } finally { ia.pendant = null; ia.reponse = null; }
      return { ...s, appels: ia.appels - avant, numero: admin(`select numero from public.factures_scans where source_nom = 'lecture:courrier' and left(source_ref, 36) = '${s.id}'`) };
    };
    const un = await lire(lue());
    assert.deepEqual([un.appels, un.numero], [1, '77001']);
    const meme = await lire(lue());
    assert.deepEqual([meme.appels, meme.numero], [1, '77001']);
    const autre = await lire(lue({ date: '2026-11-20', total_ht: 200, total_tva: 40, total_ttc: 240, lignes: [{ designation: 'Tube (inventé)', total_ht: 200 }] }), JSON.stringify({ numero: 'FA-88002', numero_client: '77001' }));
    assert.deepEqual([autre.appels, autre.numero], [2, 'FA-88002']);
    assert.equal(coutsDe(autre.fiche) >= 2, true);
  });

  await verifier('7b.15 bis : un 401 arrête le passage : les lectures déjà parties (10 à la fois) finissent, aucune autre ne part, un seul essai consommé chacune', async () => {
    remettre(); admin("select public.preparer_espace('esp-401')"); espace = 'esp-401'; ia.mode = 'refus401';
    try {
      const tous = Array.from({ length: lc.LECTURES_EN_PARALLELE + 2 }, () => nouveauScan());
      const bilan = await service.routine();
      assert.equal(ia.appels, lc.LECTURES_EN_PARALLELE, 'un seul appel par lecture déjà partie, sans modèle de secours : le passage s\'arrête au refus');
      assert.equal(bilan.a_reessayer, lc.LECTURES_EN_PARALLELE, JSON.stringify(bilan));
      assert.equal(bilan.restants, 2, JSON.stringify(bilan));
      const essais = tous.map((x) => commencees(x.id));
      assert.deepEqual([essais.filter((n) => n === 1).length, essais.filter((n) => n === 0).length], [lc.LECTURES_EN_PARALLELE, 2], 'un seul essai consommé par lecture partie, aucun pour les autres');
    } finally { espace = 'esp-a'; ia.mode = 'ok'; }
  });

  // ————— 7b.16 : routine inerte, une transaction par scan
  await verifier('7b.16 routine inerte : sans base, sans scan, sans modèle : fin sans erreur et une ligne « lecture : rien à lire »', async () => {
    remettre();
    configurationAbsente = true;
    try { const b = await service.routine(); assert.equal(b.rien, true); } finally { configurationAbsente = false; }
    assert.equal(journal.at(-1).message, 'lecture : rien à lire');
    remettre();
    espace = 'esp-c'; // aucun scan à lire dans cet espace (tous déjà lus)
    try { const b = await service.routine(); assert.equal(b.rien, true); assert.equal(b.motif, 'aucun_scan'); } finally { espace = 'esp-a'; }
    assert.equal(journal.at(-1).message, 'lecture : rien à lire');
    const sansModele = lc.creerServiceLecture({ lireConfiguration: configuration, ouvrirConnexion: ouvrir, stockage, lireSecret: async () => 'x', modele: '', creerClient, journal: (e) => journal.push(e) });
    remettre();
    const b = await sansModele.routine();
    assert.equal(b.motif, 'modele_non_choisi');
    assert.equal(ia.appels, 0);
    await assert.rejects(sansModele.executer(ECRAN, { action: 'achats_lancer_lecture_courrier', fiche_id: randomUUID() }), (e) => e.code === 'lecture_non_reglee');
  });

  await verifier('7b.16 une transaction par scan : trois scans, le deuxième échoue → le premier et le troisième sont lus, le deuxième reste sans lecture', async () => {
    remettre();
    espace = 'esp-b';
    try {
      const un = nouveauScan();
      const deux = nouveauScan({ panne: true });
      const trois = nouveauScan();
      const bilan = await service.routine();
      assert.equal(bilan.erreurs, 1, JSON.stringify(bilan));
      assert.equal(lecturesDe(un.id), 1); assert.equal(lecturesDe(trois.id), 1); assert.equal(lecturesDe(deux.id), 0);
      assert.equal(lignesDe(un.fiche), 2); assert.equal(lignesDe(trois.fiche), 2);
    } finally { espace = 'esp-a'; }
  });

  // ————— PR 1035 : attentes de 8 min, 1 h, 6 h ; ajout direct (même fichier, plafond), sur une vraie base
  await verifier('1035 attentes entre essais : le 2e attend 1 h, le 3e attend 6 h avant le scan en erreur', async () => {
    remettre(); admin("select public.preparer_espace('esp-w')"); espace = 'esp-w';
    try {
      const a = nouveauScan(); insererAncienne(a.id, 1, 500); insererAncienne(a.id, 2, 30);
      await service.routine();
      assert.deepEqual([commencees(a.id), lecturesDe(a.id)], [2, 0], '30 min après le 2e essai : attend');
      const b = nouveauScan(); insererAncienne(b.id, 1, 500); insererAncienne(b.id, 2, 70);
      await service.routine();
      assert.deepEqual([commencees(b.id), lecturesDe(b.id)], [3, 1], '70 min : 3e essai');
      const c = nouveauScan(); for (const [n, m] of [[1, 900], [2, 800], [3, 300]]) insererAncienne(c.id, n, m);
      await service.routine();
      assert.equal(lecturesDe(c.id), 0, '5 h après le 3e essai : attend');
      const d = nouveauScan(); for (const [n, m] of [[1, 900], [2, 800], [3, 400]]) insererAncienne(d.id, n, m);
      await service.routine();
      assert.equal(lecturesDe(d.id), 1, 'plus de 6 h : scan en erreur');
      assert.match(admin(`select extraction_erreur from public.factures_scans where source_nom = 'lecture:courrier' and facture_id = '${d.fiche}'`), /trois essais/);
    } finally { espace = 'esp-a'; }
  });
  await verifier('1035 ajout direct : une fiche, le même fichier ne la double pas, 61e ajout de l’heure refusé', async () => {
    admin("select public.preparer_espace('esp-x')"); espace = 'esp-x';
    try {
      admin(`select set_config('app.espace_id', 'esp-x', false), set_config('app.utilisateur', 'alice@exemple.test', false), set_config('app.par_ou', 'ecran', false); select public.regler_lecture_factures_moteur('notre_code', 'alice@exemple.test')`);
      const aj = await import(pathToFileURL(path.join(RACINE_DEPOT, 'functions/src/base/ajout-facture.js')));
      const ajout = aj.creerServiceAjout({ lireConfiguration: configuration, ouvrirConnexion: ouvrir, lireSecret: async () => 'cle-fausse-de-test',
        stockage: { async ecrire(bucket, nom, contenu) { fichiers.set(`${bucket}/${nom}`, contenu); }, async memeContenu(bucket, prefixe, contenu) { return [...fichiers].filter(([k, v]) => k.startsWith(`${bucket}/${prefixe}`) && v.equals(contenu)).map(([k]) => k.slice(bucket.length + 1)); } } });
      const appelant = { voie: 'navigateur', utilisateur: 'lea@exemple.test' };
      const fichier = (i) => Buffer.concat([PDF_TEXTE, Buffer.from(`\n% essai ${i}\n%%EOF\n`)]);
      const un = await ajout.ajouter({ appelant, octets: fichier(0), nom: 'f.pdf' });
      assert.equal(un.etat, 'ajoutee');
      assert.deepEqual([(await ajout.ajouter({ appelant, octets: fichier(0), nom: 'f.pdf' })).etat], ['doublon']);
      for (let i = 1; i < 60; i += 1) assert.equal((await ajout.ajouter({ appelant, octets: fichier(i), nom: 'f.pdf' })).etat, 'ajoutee');
      await assert.rejects(ajout.ajouter({ appelant, octets: fichier(60), nom: 'f.pdf' }), (e) => e.code === 'trop_d_ajouts');
      // 250 (décision du 29/12/2026) : le même PDF renvoyé après un rejet fait une facture neuve « à traiter » ; renvoyé encore, il la retrouve. 251 : supprimée (donc rejetée d'abord), pareil ; seule une supprimée d'avant 251, qui garde son numéro, est annoncée comme telle.
      const autre = { voie: 'navigateur', utilisateur: 'paul@exemple.test' };
      const geste = (sql) => admin(`select set_config('app.espace_id', 'esp-x', false), set_config('app.utilisateur', 'paul@exemple.test', false), set_config('app.par_ou', 'ecran', false); set role porte; ${sql}`);
      const rejeter = (f) => geste(`select public.rejeter_facture('${f}', 'erreur', 'Essai de rejet', null, 'a_valider', 'paul@exemple.test', gen_random_uuid()) ->> 'statut'`);
      const envoyer = () => ajout.ajouter({ appelant: autre, octets: fichier(0), nom: 'f.pdf' });
      const vus = [un.factureId];
      for (const tour of [1, 2]) {
        rejeter(vus.at(-1));
        const r = await envoyer();
        assert.deepEqual([r.etat, vus.includes(r.factureId)], ['ajoutee', false], `renvoi ${tour} : une facture neuve`);
        assert.equal(geste(`select statut from public.factures where id = '${r.factureId}'`), 'a_valider', 'à traiter');
        assert.deepEqual(await envoyer().then((x) => [x.etat, x.factureId]), ['doublon', r.factureId], 'pas rejetée : déjà là');
        vus.push(r.factureId);
      }
      assert.equal(geste(`select statut from public.factures where id = '${vus[0]}'`), 'refusee', 'la rejetée ne bouge pas');
      const supprimer = (f) => { rejeter(f); geste(`select public.supprimer_facture('${f}', null, 'paul@exemple.test')`); };
      assert.throws(() => geste(`select public.supprimer_facture('${vus.at(-1)}', null, 'paul@exemple.test')`), /Rejette d'abord/, '251 : à traiter, elle ne se supprime pas');
      supprimer(vus.at(-1));
      const neuve = await envoyer();
      assert.deepEqual([neuve.etat, vus.includes(neuve.factureId)], ['ajoutee', false], '251 : supprimée : une facture neuve');
      assert.equal(geste(`select statut from public.factures where id = '${neuve.factureId}'`), 'a_valider', '251 : à traiter');
      vus.push(neuve.factureId);
      supprimer(neuve.factureId);
      // Une supprimée d'avant 251 : son numéro est encore gardé (posé ici directement, la base ne sait plus le faire).
      admin(`begin; alter table public.factures_identite disable trigger user; update public.factures_identite set fournisseur_siren = '123456782', numero_normalise = 'ANCIENNE-251' where id = '${neuve.factureId}'; alter table public.factures_identite enable trigger user; commit`);
      assert.deepEqual(await envoyer().then((x) => [x.etat, x.factureId, x.supprimee]), ['doublon', vus.at(-1), true], 'supprimée d\'avant 251 : dite, jamais refaite');
    } finally { espace = 'esp-a'; }
  });

  await verifier('069 un scan « document suivant » sur une facture qui existe déjà est refusé par la base', async () => {
    const [id, chemin, numero, siret] = admin("select o.id || '|' || o.fichier_path || '|' || l.numero || '|' || (l.extraction -> 'fournisseur' ->> 'siret') from public.factures_scans l join public.factures_scans o on o.source_nom = 'courriel:courrier' and o.facture_id = l.facture_id where l.source_nom = 'lecture:courrier' and l.espace_id = 'esp-a' and l.extraction -> 'fournisseur' ->> 'siret' is not null and l.numero is not null limit 1").split('|');
    assert.throws(() => admin(`select set_config('app.espace_id', 'esp-a', false), set_config('app.utilisateur', 'robot:lecture', false), set_config('app.par_ou', 'robot:lecture', false); set role robot_lecture;
      insert into public.factures_scans (source_nom, source_ref, fichier_path, piece_jointe, numero, extraction) values ('lecture:courrier', '${id}/1/9', '${chemin}', 'x', '${numero}', '{"numero":"${numero}","fournisseur":{"siret":"${siret}"}}'::jsonb)`), /existe déjà/);
  });

  // ————— 11/12/2026 : la limite du jour, sur la vraie base (compte du jour de Paris, verrou entre lectures parallèles, essai rendu sur un 429)
  const reserve = new Map();
  const stockageLimite = {
    async lire(bucket, nom) { if (nom.startsWith('lecture-factures/')) return reserve.has(nom) ? { contenu: reserve.get(nom) } : null; return stockage.lire(bucket, nom); },
    async ecrire(bucket, nom, contenu, { remplacer }) { if (!remplacer && reserve.has(nom)) { const { ErreurPorte } = await import(pathToFileURL(path.join(RACINE_DEPOT, 'functions/src/base/porte-requetes.js'))); throw new ErreurPorte(409, 'Duplicate', 'déjà là'); } reserve.set(nom, contenu); },
  };
  let limiteEssai = 3;
  let avance = 0;   // l'horloge du service, avancée en même temps que les dates de la base sont reculées
  const limite = lc.creerServiceLecture({ lireConfiguration: configuration, ouvrirConnexion: ouvrir, stockage: stockageLimite, lireSecret: async () => 'cle-fausse-de-test', modele: 'exemple/modele-de-lecture', creerClient, journal: (e) => journal.push(e), lireLimiteJour: async () => limiteEssai, maintenant: () => Date.now() + avance });
  const totalLues = (liste) => liste.reduce((t, x) => t + lecturesDe(x.id), 0);

  await verifier('limite du jour : 8 factures partent ensemble, 3 sont lues, les autres n\'ont aucun essai ; un message ; le lendemain la lecture reprend', async () => {
    remettre(); reserve.clear(); admin("select public.preparer_espace('esp-lj')"); espace = 'esp-lj';
    try {
      const l = Array.from({ length: 8 }, () => nouveauScan());
      const un = await limite.routine();
      assert.deepEqual([un.lus, un.restants, ia.appels], [3, 5, 3], JSON.stringify(un));
      assert.equal(l.reduce((t, x) => t + commencees(x.id), 0), 3);
      await limite.routine();
      assert.equal(ia.appels, 3);
      assert.equal(journal.filter((e) => e.statut === 'alerte').length, 1);
      const etat = await limite.executer(ECRAN, { action: 'achats_lancer_lecture_courrier', etat: true });
      assert.deepEqual([etat.limite_atteinte, etat.en_attente.length], [true, 5]);
      const attend = l.find((x) => !lecturesDe(x.id));
      await limite.executer(ECRAN, { action: 'achats_lancer_lecture_courrier', fiche_id: attend.fiche });
      assert.deepEqual([ia.appels, commencees(attend.id)], [3, 0], 'l\'écran suit la même limite');
      // « Le lendemain » : les lectures commencées et écrites sont vieillies d'un jour.
      admin("alter table public.factures_lectures_courrier disable trigger user; alter table public.factures_scans disable trigger user; update public.factures_lectures_courrier set le = le - interval '1 day' where espace_id = 'esp-lj'; update public.factures_scans set cree_le = cree_le - interval '1 day' where espace_id = 'esp-lj'; alter table public.factures_lectures_courrier enable trigger user; alter table public.factures_scans enable trigger user; select 1");
      avance += 86_400_000;
      await limite.routine();
      assert.deepEqual([ia.appels, totalLues(l)], [6, 6]);
    } finally { espace = 'esp-a'; }
  });

  await verifier('429 sur la vraie base : un seul appel, l\'essai rendu est repris avec le même numéro', async () => {
    remettre(); reserve.clear(); limiteEssai = 50; admin("select public.preparer_espace('esp-429')"); espace = 'esp-429';
    try {
      const a = nouveauScan();
      ia.mode = 'refus429';
      const un = await limite.routine();
      assert.deepEqual([ia.appels, un.restants, commencees(a.id), lecturesDe(a.id)], [1, 1, 1, 0], JSON.stringify(un));
      ia.mode = 'ok';
      admin("alter table public.factures_lectures_courrier disable trigger user; update public.factures_lectures_courrier set le = le - interval '9 minutes' where espace_id = 'esp-429'; alter table public.factures_lectures_courrier enable trigger user; select 1");
      avance += 9 * 60_000;
      await limite.routine();
      assert.deepEqual([commencees(a.id), lecturesDe(a.id)], [1, 1]);
      assert.equal(admin(`select source_ref from public.factures_scans where source_nom = 'lecture:courrier' and facture_id = '${a.fiche}'`), `${a.id}/1`);
    } finally { espace = 'esp-a'; ia.mode = 'ok'; }
  });

  // ————— M16 (074 et 075) : les portes de la correction à la main, l'assistant, la lecture et la relecture devant la VRAIE base.
  const aa = await import(pathToFileURL(path.join(RACINE_DEPOT, 'functions/src/base/assistant-achats.js')));
  const portes = ab.creerServiceAchatsBase({ lireConfiguration: configuration, ouvrirConnexion: ouvrir, estCompteAutorise: async () => true, journal: (e) => journal.push(e) });
  const assistant = aa.creerAssistantAchats({ lireConfiguration: configuration, ouvrirConnexion: ouvrir, estCompteAutorise: async () => true, lireConnexion: async () => null, lireAdresseN8n: async () => '', journal: (e) => journal.push(e) });
  const ecran = (demande) => portes.executer(ECRAN, demande);
  const idLignes = (fiche) => admin(`select set_config('app.espace_id', 'esp-m', false); select string_agg(id::text, ',' order by "position") from public.lignes_facture_detail where facture_id = '${fiche}'`).split(',');
  const poserLignes = (fiche) => admin(`select set_config('app.espace_id', 'esp-m', false), set_config('app.utilisateur', 'n8n', false), set_config('app.par_ou', 'n8n', false); set role robot_reflets;
    select public.remplacer_lignes_facture('${fiche}', '[{"designation": "Tube (inventé)", "reference": "TC16", "quantite": 10, "prix_unitaire_ht": 6, "montant_ht": 60}, {"designation": "Tube bis (inventé)", "reference": "TC16", "quantite": 4, "prix_unitaire_ht": 10, "montant_ht": 40}]'::jsonb, 'n8n');`);

  await verifier('M16-1, M16-2, M16-3, M16-7 les portes devant la vraie base : en-tête et lignes corrigés, avertissements, lot, « par où », champs d\'écran refusés à l\'assistant, ajout pas encore installé', async () => {
    espace = 'esp-m'; remettre();
    const s1 = nouveauScan();
    assert.equal((await service.routine()).lus, 1);
    const r = await ecran({ action: 'corriger_champ', facture_id: s1.fiche, champ: 'montant_ht', valeur: '110' });
    assert.ok(r.avertissements.includes('somme_lignes_ne_fait_pas_ht') && r.avertissements.includes('ht_tva_ttc_ecart'), JSON.stringify(r));
    const a = await assistant.corrigerFacture({ email: ECRAN.email, voie: 'assistant_claude', factureId: s1.fiche, champ: 'fournisseur', valeur: 'Fournisseur Corrigé (inventé)' });
    assert.equal(a.ok, true);
    assert.equal(admin(`select set_config('app.espace_id', 'esp-m', false); select par_ou from public.v_corrections_facture where facture_id = '${s1.fiche}' and champ = 'fournisseur'`), 'assistant:claude');
    await assert.rejects(assistant.corrigerFacture({ email: ECRAN.email, voie: 'assistant_claude', factureId: s1.fiche, champ: 'numero', valeur: 'X-1' }), (e) => e.code === 'champ_ecran_seulement' && /crayon/.test(e.message));
    assert.equal((await ecran({ action: 'corriger_champ', facture_id: s1.fiche, champ: 'siret', valeur: '732 829 320 00074' })).ok, true);

    const [l1, l2] = idLignes(s1.fiche);
    await ecran({ action: 'corriger_ligne', ligne_id: l2, champ: 'ligne_reference', valeur: 'TC16' });
    const semblables = await ecran({ action: 'lignes_semblables', ligne_id: l1 });
    assert.equal(semblables.nombre, 1, JSON.stringify(semblables));
    const lot = await ecran({ action: 'corriger_ligne', ligne_id: l1, champ: 'ligne_designation', valeur: 'Tube cuivre corrigé (inventé)', appliquer_meme_code: true });
    assert.equal(lot.lignes_touchees, 2, JSON.stringify(lot));
    assert.ok(lot.lot_id);
    await assert.rejects(ecran({ action: 'ajouter_ligne', facture_id: s1.fiche }), (e) => e.code === 'pas_installe' && /Ajouter une ligne/.test(e.message));

    // M16-13 et M16-17 : l'assistant lit la valeur corrigée, la valeur lue, le SIREN affiché.
    const fiche = await assistant.lireFacture({ email: ECRAN.email, factureId: s1.fiche });
    assert.equal(fiche.facture.fournisseur, 'Fournisseur Corrigé (inventé)');
    assert.equal(fiche.facture.siret, '73282932000074');
    assert.equal(fiche.facture.siren, '732829320');
    assert.equal(fiche.lignes[0].designation, 'Tube cuivre corrigé (inventé)');
    assert.match(fiche.lignes[0].valeursLues.designation, /Tube cuivre 16 mm/);
    assert.ok(fiche.corrections.some((c) => c.champ === 'fournisseur' && /Fournisseur Exemple/.test(c.valeurLue)), JSON.stringify(fiche.corrections));
    const liste = await assistant.listerFactures({ email: ECRAN.email });
    assert.equal(liste.factures.find((f) => f.id === s1.fiche).corrigee, true);
    const histo = await assistant.lireCorrections({ email: ECRAN.email, depuis: '2020-01-01', jusqua: '2099-12-31', champ: 'fournisseur' });
    assert.equal(histo.total, 1, JSON.stringify(histo));
    assert.equal(histo.parMois[0].corrections, 1);
    assert.equal((await assistant.lireCorrections({ email: ECRAN.email, fournisseur: 'inconnu' })).total, 0);
    assert.equal((await assistant.lireCorrections({ email: ECRAN.email, jusqua: '2001-01-01' })).message, aa.MESSAGE_AUCUNE_CORRECTION);

    // M16-11 sur la base d'aujourd'hui (le refus « facture corrigée » d'avant 140 est l'essai suivant).
    const relecteur = lc.creerServiceLecture({ lireConfiguration: configuration, ouvrirConnexion: ouvrir, stockage, lireSecret: async () => 'cle-fausse-de-test', creerClient, comptesRelecture: ['admin@exemple.test'], journal: (e) => journal.push(e) });
    const relire = () => relecteur.executer({ voie: 'navigateur', email: 'admin@exemple.test' }, { action: 'achats_lancer_lecture_courrier', fiche_id: s1.fiche, relire: true });
    // Depuis 140, une facture corrigée peut être demandée : ici seule une IA saurait lire le PDF, elle est gardée telle quelle, corrections comprises.
    const gardee = async () => {
      const photo = () => admin(`select set_config('app.espace_id', 'esp-m', false); select (select count(*) from public.factures_scans where facture_id = '${s1.fiche}') || '|' || (select to_jsonb(f)::text from public.factures f where id = '${s1.fiche}') || '|' || (select string_agg(to_jsonb(d)::text, ',' order by d."position") from public.lignes_facture_detail d where d.facture_id = '${s1.fiche}')`);
      const avant = photo();
      await assert.rejects(relire(), (e) => e.code === 'relecture_gardee' && /seule une IA saurait lire ce PDF/.test(e.message));
      assert.equal(photo(), avant, 'rien ne change, corrections comprises');
    };
    await gardee();
    await ecran({ action: 'revenir_valeur_lue', facture_id: s1.fiche, lot_id: lot.lot_id });
    await ecran({ action: 'revenir_valeur_lue', facture_id: s1.fiche, ligne_id: l2, champ: 'ligne_reference' }).catch((e) => assert.equal(e.code, 'rien_a_annuler'));
    await gardee();
    for (const champ of ['montant_ht', 'fournisseur', 'siret']) await ecran({ action: 'revenir_valeur_lue', facture_id: s1.fiche, champ: champ === 'siret' ? 'siret' : champ });
    await relire().then(() => {}, (e) => assert.notEqual(e.code, 'facture_corrigee', e.message));
  });

  await verifier('M16-11 (base d\'avant 140) pas de relecture tant qu\'une correction est en vigueur ; annulée, la facture se relit de nouveau', avant140(async () => {
    espace = 'esp-m'; remettre();
    const s1 = nouveauScan();
    assert.equal((await service.routine()).lus, 1);
    await ecran({ action: 'corriger_champ', facture_id: s1.fiche, champ: 'montant_ht', valeur: '110' });
    await ecran({ action: 'corriger_champ', facture_id: s1.fiche, champ: 'fournisseur', valeur: 'Fournisseur Corrigé (inventé)' });
    await ecran({ action: 'corriger_champ', facture_id: s1.fiche, champ: 'siret', valeur: '732 829 320 00074' });
    const [l1, l2] = idLignes(s1.fiche);
    await ecran({ action: 'corriger_ligne', ligne_id: l2, champ: 'ligne_reference', valeur: 'TC16' });
    const lot = await ecran({ action: 'corriger_ligne', ligne_id: l1, champ: 'ligne_designation', valeur: 'Tube cuivre corrigé (inventé)', appliquer_meme_code: true });
    assert.equal(lot.lignes_touchees, 2, JSON.stringify(lot));
    const relecteur = lc.creerServiceLecture({ lireConfiguration: configuration, ouvrirConnexion: ouvrir, stockage, lireSecret: async () => 'cle-fausse-de-test', creerClient, comptesRelecture: ['admin@exemple.test'], journal: (e) => journal.push(e) });
    const relire = () => relecteur.executer({ voie: 'navigateur', email: 'admin@exemple.test' }, { action: 'achats_lancer_lecture_courrier', fiche_id: s1.fiche, relire: true });
    await assert.rejects(relire(), (e) => e.code === 'facture_corrigee' && e.message === 'Facture corrigée à la main : annule les corrections pour la relire.');
    await ecran({ action: 'revenir_valeur_lue', facture_id: s1.fiche, lot_id: lot.lot_id });
    await ecran({ action: 'revenir_valeur_lue', facture_id: s1.fiche, ligne_id: l2, champ: 'ligne_reference' }).catch((e) => assert.equal(e.code, 'rien_a_annuler'));
    await assert.rejects(relire(), (e) => e.code === 'facture_corrigee', 'les corrections d\'en-tête restent');
    for (const champ of ['montant_ht', 'fournisseur', 'siret']) await ecran({ action: 'revenir_valeur_lue', facture_id: s1.fiche, champ: champ === 'siret' ? 'siret' : champ });
    await relire().then(() => {}, (e) => assert.notEqual(e.code, 'facture_corrigee', e.message));
  }));

  await verifier('M16-9, M16-10 des lignes corrigées à la main : la lecture garde son scan sans les remplacer, passe à la facture suivante et ne recommence pas ; l\'appel de n8n est refusé avec son code', async () => {
    espace = 'esp-m'; remettre();
    const s1 = nouveauScan();
    poserLignes(s1.fiche);
    const [l1] = idLignes(s1.fiche);
    await ecran({ action: 'corriger_ligne', ligne_id: l1, champ: 'ligne_quantite', valeur: 12 });
    const s2 = nouveauScan();
    const bilan = await service.routine();
    assert.equal(bilan.lus, 2, JSON.stringify(bilan));
    assert.equal(lecturesDe(s1.id), 1, 'le scan est enregistré');
    assert.equal(admin(`select set_config('app.espace_id', 'esp-m', false); select string_agg(designation, ' | ' order by "position") from public.lignes_facture_detail where facture_id = '${s1.fiche}'`), 'Tube (inventé) | Tube bis (inventé)', 'les lignes ne sont pas remplacées');
    assert.equal(lecturesDe(s2.id), 1, 'la facture suivante est lue');
    assert.equal(lignesDe(s2.fiche), 2);
    assert.ok(journal.some((e) => e.code === 'lignes_corrigees_a_la_main' && e.message === 'lignes non remplacées : corrigées à la main'));
    assert.ok(!JSON.stringify(journal).includes('Tube (inventé)'), 'aucune valeur dans le journal');
    const appels = ia.appels;
    await service.routine();
    assert.equal(ia.appels, appels, 'pas de nouvel essai');
    assert.throws(() => poserLignes(s1.fiche), /corrigées à la main|lignes_corrigees_a_la_main/);
  });

  await verifier('429 au 2e essai : repris après 8 minutes (pas 1 h), au plus 5 fois, ensuite l\'essai compte', async () => {
    remettre(); reserve.clear(); limiteEssai = 50; admin("select public.preparer_espace('esp-rendu')"); espace = 'esp-rendu';
    let decalage = 0;   // la marque se date avec l'horloge du service, les essais avec celle de la base : les deux avancent ensemble
    const s = lc.creerServiceLecture({ lireConfiguration: configuration, ouvrirConnexion: ouvrir, stockage: stockageLimite, lireSecret: async () => 'cle-fausse-de-test', modele: 'exemple/modele-de-lecture', creerClient, journal: (e) => journal.push(e), maintenant: () => Date.now() + decalage });
    const neufMinutes = () => { decalage += 9 * 60_000; admin("alter table public.factures_lectures_courrier disable trigger user; update public.factures_lectures_courrier set le = le - interval '9 minutes' where espace_id = 'esp-rendu'; alter table public.factures_lectures_courrier enable trigger user; select 1"); };
    try {
      const a = nouveauScan(); insererAncienne(a.id, 1, 500);
      ia.mode = 'refus429';
      await s.routine();
      assert.deepEqual([commencees(a.id), ia.appels], [2, 1]);
      await s.routine();
      assert.equal(ia.appels, 1, 'rendu depuis moins de 8 minutes : en cours');
      for (let i = 2; i <= 6; i += 1) { neufMinutes(); await s.routine(); assert.deepEqual([commencees(a.id), ia.appels], [2, i], `reprise ${i}`); }
      neufMinutes(); await s.routine();
      assert.equal(ia.appels, 6, 'le 6e refus compte : le 2e essai attend son heure');
    } finally { espace = 'esp-a'; ia.mode = 'ok'; }
  });

  // ————— RF : la relecture à fond (migration 089) contre la vraie base : un cas nominal, et DEUX factures au même numéro relues EN MÊME TEMPS (doublon croisé : la base en laisse passer une seule, sans fusion).
  const rfm = await import(pathToFileURL(path.join(RACINE_DEPOT, 'functions/src/base/relecture-fond.js')));
  const moteur = await import(pathToFileURL(path.join(RACINE_DEPOT, 'functions/src/base/lecture-factures/moteur.js')));
  const accesRf = pb.creerAccesBase({ ouvrirConnexion: ouvrir });
  const ROBOT_RF = { voie: 'robot_lecture', utilisateur: 'robot:lecture' };
  // `autre` (facultatif, SI2) : un autre nom de fournisseur ou un autre SIRET dans la réponse simulée de l'IA.
  const reponseRf = (numero, avecSiret, lignes, autre = {}) => JSON.stringify({ fournisseur: autre.nom ?? 'Fournisseur Fond SARL', numero, date: '2026-11-15', total_ht: 100, total_tva: 20, total_ttc: 120,
    ...(avecSiret ? { siret: autre.siret ?? '12345678200010' } : {}), lignes });
  const L1 = [{ designation: 'Tube (inventé)', quantite: 2, unite: 'm', prix_unitaire_ht: 30, total_ht: 60 }, { designation: 'Raccord (inventé)', quantite: 4, unite: 'u', prix_unitaire_ht: 10, total_ht: 40 }];
  const L2 = [{ designation: 'Tube (inventé)', reference: 'TB1', quantite: 2, unite: 'm', prix_unitaire_ht: 30, total_ht: 60 }, { designation: 'Raccord (inventé)', quantite: 4, unite: 'u', prix_unitaire_ht: 10, total_ht: 40 }];
  const relireFond = async (fiche, version = 1) => {
    const config = await configuration();
    return rfm.relireAFond({ lireFacture: moteur.lireFacture, acces: accesRf, robot: ROBOT_RF, config, factureId: fiche, version, stockage, identite: { siren: '356000000', siret: null, noms: ['Client Exemple'] },
      client: creerClient({ cle: 'cle-fausse-de-test' }), modele: 'exemple/modele-de-lecture', modeleSecours: 'exemple/modele-de-lecture', delais: lc.DELAIS_IA_ROUTINE });
  };
  await verifier('RF.1 la relecture à fond complète le SIREN, remplace les lignes (anciennes archivées), note le coût, ne touche ni la décision ni le scan d\'origine', async () => {
    remettre(); espace = 'esp-i';
    try {
      ia.reponse = reponseRf('RF-1', false, L1);
      const a = nouveauScan();
      await service.routine();
      assert.equal(lignesDe(a.fiche), 2);
      assert.equal(admin(`select coalesce(fournisseur_siren, 'vide') from public.factures_identite where id = '${a.fiche}'`), 'vide');
      const avant = admin(`select to_jsonb(s)::text from public.factures_scans s where facture_id = '${a.fiche}' and source_nom = 'lecture:courrier'`);
      ia.reponse = reponseRf('RF-1', true, L2);
      const r = await relireFond(a.fiche);
      assert.equal(r.ecrit, true);
      assert.equal(r.siren, 'complete');
      assert.equal(admin(`select fournisseur_siren from public.factures_identite where id = '${a.fiche}'`), '123456782');
      assert.equal(nb(`select count(*) from public.factures_scans where facture_id = '${a.fiche}' and source_nom = 'relecture:fond' and source_ref = '${a.fiche}/fond-1' and par_ou = 'robot:lecture'`), 1);
      assert.equal(lignesDe(a.fiche), 2);
      assert.equal(nb(`select count(*) from public.lignes_facture_lues where facture_id = '${a.fiche}' and archive_le is not null`), 2, 'anciennes lignes archivées, jamais effacées');
      assert.equal(nb(`select count(*) from public.lignes_facture_lues where facture_id = '${a.fiche}' and archive_le is null and reference_fournisseur = 'TB1'`), 1);
      assert.equal(nb(`select count(*) from public.couts_ia where cle_fiche = '${a.fiche}' and workflow = 'relecture-fond'`), 1);
      assert.equal(admin(`select to_jsonb(s)::text from public.factures_scans s where facture_id = '${a.fiche}' and source_nom = 'lecture:courrier'`), avant, 'le scan d\'origine n\'est jamais modifié');
      await assert.rejects(relireFond(a.fiche), (e) => e.raison === 'deja_relue', 'une seule fois par version');
      assert.equal(ia.appels > 0, true);
    } finally { espace = 'esp-a'; ia.reponse = null; }
  });

  await verifier('RF.2 deux factures au même numéro, relues en même temps : une seule reçoit le SIREN, l\'autre est refusée « doublon », aucune fusion, aucune erreur de plus', async () => {
    remettre(); espace = 'esp-i';
    try {
      ia.reponse = reponseRf('RF-D', false, L1);
      const a = nouveauScan(); const b = nouveauScan();
      await service.routine();
      assert.equal(lignesDe(a.fiche), 2); assert.equal(lignesDe(b.fiche), 2);
      ia.reponse = reponseRf('RF-D', true, L2);
      const sorties = await Promise.allSettled([relireFond(a.fiche), relireFond(b.fiche)]);
      const ok = sorties.filter((x) => x.status === 'fulfilled');
      const refus = sorties.filter((x) => x.status === 'rejected');
      assert.equal(ok.length, 1, JSON.stringify(sorties.map((x) => x.status === 'rejected' ? x.reason?.raison ?? x.reason?.message : 'ok')));
      assert.equal(refus.length, 1);
      assert.equal(refus[0].reason.raison, 'doublon');
      assert.equal(nb(`select count(*) from public.factures_scans where source_nom = 'relecture:fond' and facture_id in ('${a.fiche}', '${b.fiche}')`), 1);
      assert.equal(nb(`select count(*) from public.factures_identite where id in ('${a.fiche}', '${b.fiche}') and fournisseur_siren is null`), 1, 'l\'autre fiche garde ses clés, aucune fusion');
      assert.equal(nb(`select count(*) from public.couts_ia where cle_fiche in ('${a.fiche}', '${b.fiche}') and workflow = 'relecture-fond'`), 2, 'les deux appels payés sont notés');
    } finally { espace = 'esp-a'; ia.reponse = null; }
  });

  // ————— Brique A (migration 105) : le lien coût ↔ lecture écrit par le VRAI code, sur la vraie base.
  const hf = await import(pathToFileURL(path.join(RACINE_DEPOT, 'functions/src/base/historique-facture.js')));
  const liensDe = (fiche) => admin(`select coalesce(string_agg(coalesce(lecture_ref, 'vide'), ',' order by copie_le, id), '') from public.couts_ia where cle_fiche = '${fiche}'`);
  await verifier('A.4 chaque appel payé d\'une lecture porte le lien vers SA lecture (secours compris, relecture à fond comprise) ; le contrôle d\'avant lecture n\'a pas de lien', async () => {
    remettre(); espace = 'esp-n';
    admin("select public.preparer_espace('esp-n')");
    try {
      ia.reponse = reponseRf('HF-1', false, L1);
      const a = nouveauScan();
      ia.suite = ['illisible', 'ok'];
      await service.routine();
      ia.suite = null;
      const ref = admin(`select source_ref from public.factures_scans where source_nom = 'lecture:courrier' and facture_id = '${a.fiche}'`);
      assert.equal(ref, `${a.id}/1`);
      assert.equal(liensDe(a.fiche), `${ref},${ref}`, 'les deux appels (premier modèle illisible, puis secours) sont liés à la lecture');
      assert.equal(nb("select count(*) from public.couts_ia where espace_id = 'esp-n' and etape = 'controle' and lecture_ref is not null"), 0, 'le contrôle d\'avant lecture : jamais de lien');
      assert.ok(nb("select count(*) from public.couts_ia where espace_id = 'esp-n' and etape = 'controle'") >= 1);
      ia.reponse = reponseRf('HF-1', true, L2);
      const config = await configuration();
      await rfm.relireAFond({ lireFacture: moteur.lireFacture, acces: accesRf, robot: ROBOT_RF, config, factureId: a.fiche, version: 1, stockage, identite: { siren: '356000000', siret: null, noms: ['Client Exemple'] },
        client: creerClient({ cle: 'cle-fausse-de-test' }), modele: 'exemple/modele-de-lecture', modeleSecours: 'exemple/modele-de-lecture', delais: lc.DELAIS_IA_ROUTINE });
      assert.equal(nb(`select count(*) from public.couts_ia where cle_fiche = '${a.fiche}' and workflow = 'relecture-fond' and lecture_ref = '${a.fiche}/fond-1'`), 1, 'relecture à fond : lien = source_ref de son scan');
      assert.equal(nb(`select count(*) from public.factures_scans where facture_id = '${a.fiche}' and source_ref = '${a.fiche}/fond-1'`), 1);
      // La vue : la lecture a ses deux appels et son coût, la relecture à fond le sien ; rien de « non relié ».
      assert.equal(admin(`select genre || ':' || resultat || ':' || nb_appels || ':' || cout_relie from public.v_historique_facture where espace_id = 'esp-n' and facture_id = '${a.fiche}' and genre = 'lecture'`), 'lecture:lue:2:true');
      assert.equal(admin(`select nb_appels || ':' || cout_relie from public.v_historique_facture where espace_id = 'esp-n' and facture_id = '${a.fiche}' and genre = 'relecture_fond'`), '1:true');
      assert.equal(admin(`select cout_non_relie_eur::text from public.v_historique_facture_total where espace_id = 'esp-n' and facture_id = '${a.fiche}'`), '0');
    } finally { espace = 'esp-a'; ia.suite = null; ia.reponse = null; }
  });
  // ————— C3d : un scan déjà rangé relu avec la consigne de son fournisseur (relecture-facture.js avec `ia`, relecture-scan-lot.js). Joué AVANT les essais 105 et 111, qui rejouent leur migration et remettent donc un cadenas plus ancien que 140. Aucun appel réel : l'IA est fausse, le PDF et les lectures inventés.
  await verifier('C3d un scan relu avec sa consigne devant la vraie base : l\'essai n\'écrit que ses coûts, le pour de bon remplace les lignes, la correction d\'une personne reste, les liens sont comptés juste, la seconde fois est gratuite', async () => {
    remettre(); espace = 'esp-j';
    try {
      const module = async (f) => import(pathToFileURL(path.join(RACINE_DEPOT, 'functions/src/base', f)));
      const rf = await module('relecture-facture.js'); const lot = await module('relecture-scan-lot.js');
      const { lireFacture } = await module('lecture-factures/moteur.js');
      const SIREN = (await module('lecture-factures/fournisseurs/index.js')).REGLES_FOURNISSEURS.find((x) => x.id === 'lafarge').sirens[0];
      const acces = pb.creerAccesBase({ ouvrirConnexion: ouvrir });
      const config = await configuration();
      const routine = { voie: 'routine', utilisateur: 'robot:routine' };
      const L = (n, plus = {}) => ({ designation: `PRODUIT INVENTE ${n}`, reference: `REF-${n}`, quantite: 2, unite: 'U', prix_unitaire_ht: 25, total_ht: 50, taux_tva: 20, ...plus });
      const lu = (numero, lignes = [L(1), L(2)]) => ({ fournisseur: 'Fournisseur Exemple', siret: `${SIREN}00011`, siren: SIREN, numero, date: '2026-06-30', total_ht: 100, total_tva: 20, total_ttc: 120, destinataire: { nom: 'Client Exemple', siren: '999999999' }, lignes });
      const personne = `select set_config('app.espace_id', 'esp-j', false), set_config('app.utilisateur', 'lea@exemple.test', false), set_config('app.par_ou', 'ecran', false);`;
      const frn = admin(`${personne} insert into public.fournisseurs (nom, siren) values ('Fournisseur Exemple', '${SIREN}') returning id`);
      // Un scan rangé par une lecture de l'IA SANS consigne : deux lignes, ni quantité ni prix, chacune reliée à son article (la clé d'un lien comprend l'unité).
      const scan = (numero, refs = ['REF-1', 'REF-2']) => {
        const chemin = `ancien/${randomUUID()}.pdf`;
        fichiers.set(`reserve-essai/factures/${chemin}`, Buffer.from(pdf({ texte: '' })));
        const contexte = `select set_config('app.espace_id', 'esp-j', false), set_config('app.utilisateur', 'n8n', false), set_config('app.par_ou', 'n8n', false);`;
        const f = admin(`${contexte} set role robot_reflets; insert into public.factures_scans (source_nom, source_ref, email_message_id, fichier_path, fournisseur, numero, date_facture, montant_ht, montant_tva, montant_ttc, extraction)
          values ('courriel', '${chemin}', '<${numero}@exemple.test>', '${chemin}', 'Fournisseur Exemple', '${numero}', '2026-06-30', 100, 20, 120, '{"lecture": "ia", "fournisseur": {"siren": "${SIREN}"}}') returning facture_id;`);
        admin(`${contexte} set role robot_reflets; select public.remplacer_lignes_facture('${f}', '${JSON.stringify(refs.map((x, i) => ({ designation: `PRODUIT INVENTE ${i + 1}`, reference_fournisseur: x, unite: 'U', montant_ht: 50, taux_tva: 20 })))}'::jsonb, 'n8n');`);
        admin(`${personne} update public.factures_identite set fournisseur_id = '${frn}' where id = '${f}' and fournisseur_id is null; select 1`);
        return f;
      };
      const relier = (f) => admin(`select set_config('app.espace_id', 'esp-j', false), set_config('app.utilisateur', 'robot:routine', false), set_config('app.par_ou', 'robot:routine', false); set role porte; select public.relier_lignes_relues('${f}')`);
      let vus = 0;
      const relire = (f, mode, reponses, essaiDe = null) => { const suite = [...(reponses ?? [])]; return rf.relireParCode({ lireFacture, acces, robot: lot.ROBOT_SCANS, routine, config, factureId: f, qui: 'lea@exemple.test', parOu: 'lot', stockage, versionRegles: 'abcdef012345',
        espace: { siren: '999999999', siret: null, noms: ['Client Exemple'] }, ecrire: mode === 'pour_de_bon',
        ia: lot.iaPourScan({ mode, modele: 'essai/un', modeleSecours: 'essai/deux', empreinteAttendue: essaiDe?.empreinte ?? null, lectureEssai: essaiDe ? JSON.parse(JSON.stringify(essaiDe.lecture_essai)) : null,
          client: { async completer({ modele }) { vus += 1; return { texte: JSON.stringify(suite.shift()), cout_dollars: 0.01, jetons_entree: 10, jetons_sortie: 5, id: `gen-c3d-${randomUUID()}`, modele }; } } }) }); };
      const nombre = (sql, v, c) => acces.dansTransaction(config, lot.ROBOT_SCANS, true, async (cx) => (await cx.interroger(sql, v)).rows[0][c]);
      const depense = () => nombre(lot.SQL_DEPENSE_SCANS, [lot.COUT_INCONNU_EUR], 'total');
      const photo = (f) => admin(`select jsonb_build_object('scans', (select md5(jsonb_agg(to_jsonb(s) order by s.id)::text) from public.factures_scans s where facture_id = '${f}'),
        'lignes', (select md5(jsonb_agg(to_jsonb(l) order by l.id)::text) from public.lignes_facture_lues l where facture_id = '${f}'), 'liens', (select count(*) from public.lignes_facture_articles), 'articles', (select count(*) from public.articles_fournisseur),
        'journal', (select jsonb_object_agg(t, n) from (select table_nom as t, count(*) as n from public.journal_modifications where espace_id = 'esp-j' and table_nom <> 'couts_ia' group by 1) x))`);   // le journal note aussi chaque ligne de coût (déclencheur de la base) : c'est la seule écriture permise
      const lignes = (f) => admin(`select set_config('app.espace_id', 'esp-j', false); select string_agg(concat_ws('/', position, quantite::float8, prix_unitaire_ht::float8, montant_ht::float8), ' ' order by position) from public.lignes_facture where facture_id = '${f}'`);
      const reliees = (f) => nb(`select count(*) from public.lignes_facture_articles a join public.lignes_facture_lues l on l.id = a.ligne_id where l.facture_id = '${f}' and l.archive_le is null and a.archive_le is null`);

      assert.equal(Number(await depense()), 0, 'aucune ligne de coût : zéro');
      assert.equal(await nombre(lot.SQL_MOYENNE_SCANS, [], 'moyenne'), null, 'aucune ligne de coût : moyenne inconnue');
      const f = scan('700000001'); relier(f);
      assert.equal(reliees(f), 2, 'deux lignes reliées à leur article');
      const avant = photo(f);
      const compte = await relire(f, 'compter', []);
      assert.deepEqual([compte.relisible, compte.sans_appel, vus], [true, undefined, 0], JSON.stringify(compte));
      const essai = await relire(f, 'essai', [lu('700000001'), lu('700000001')]);
      assert.deepEqual([essai.resultat, essai.ecrit, essai.liens_articles], ['lignes_remplacees', false, { avant: 2, reportes: 2 }], JSON.stringify(essai));
      assert.equal(photo(f), avant, 'essai : ni scan, ni ligne, ni lien, ni article, et rien au journal hors les coûts');
      assert.equal(admin(`select string_agg(etape || ':' || (lecture_ref is null)::text || ':' || (cout_eur > 0)::text, ',' order by etape) from public.couts_ia where workflow = '${lot.WORKFLOW_SCAN}' and cle_fiche = '${f}'`), 'lecture:true:true,lecture_regle:true:true');
      // La même référence de coût deux fois : ignorée. Un coût inconnu compte 0,02.
      const debutTotal = Number(await depense());
      assert.ok(debutTotal > 0);
      for (let i = 0; i < 2; i += 1) await lot.noterCoutScan({ acces, config, robot: lot.ROBOT_SCANS, factureId: f, appel: { etape: 'lecture', modele: 'essai/un', id: null, cout_eur: null }, rang: 1, debut: 'essai-inconnu' });
      assert.equal(Math.round((Number(await depense()) - debutTotal) * 1e6) / 1e6, 0.02);
      assert.ok(Number(await nombre(lot.SQL_MOYENNE_SCANS, [], 'moyenne')) > 0);

      const bon = await relire(f, 'pour_de_bon', null, essai);
      assert.deepEqual([bon.resultat, bon.ecrit, bon.liens_a_refaire ?? false], ['lignes_remplacees', true, false], JSON.stringify(bon));
      assert.equal(vus, 2, 'le pour de bon n\'appelle pas l\'IA : il écrit la lecture de l\'essai');
      assert.equal(lignes(f), '1/2/25/50 2/2/25/50');
      assert.equal(reliees(f), essai.liens_articles.reportes, 'les liens annoncés par l\'essai sont ceux de la base');
      assert.equal(admin(`select (apres ->> 'relecture_par') || '|' || qui from public.journal_modifications where enregistrement_id = '${f}' and apres ->> 'relecture_par' is not null`), 'ia_regle|lea@exemple.test');
      const apres = vus;
      const seconde = await relire(f, 'pour_de_bon', null, essai);
      assert.deepEqual([seconde.sans_appel, vus], ['deja_relue', apres], 'la seconde fois : aucun appel');

      // La quantité corrigée par une personne reste ; l'autre ligne est remplacée.
      const g = scan('700000002'); relier(g);
      const l2 = admin(`select id from public.lignes_facture_lues where facture_id = '${g}' and position = 2 and archive_le is null`);
      admin(`${personne} set role porte; select public.corriger_ligne('${l2}', 'ligne_quantite', '7')`);
      const e2 = await relire(g, 'essai', [lu('700000002'), lu('700000002')]);
      const b2 = await relire(g, 'pour_de_bon', null, e2);
      assert.deepEqual([b2.resultat, b2.ecrit, b2.lignes_gardees], ['lignes_remplacees', true, [{ position: 2, raison: 'correction' }]], JSON.stringify(b2));
      assert.equal(lignes(g), '1/2/25/50 2/7/50');

      // Le libellé relu est différent (sans la mention d'éco-contribution, par exemple) mais la référence est la même : la base rend le même article, le travail de la personne ne perd rien.
      const travailler = (ref) => admin(`${personne} set role porte; update public.articles_fournisseur set nature_choisie = 'article' where fournisseur_id = '${frn}' and reference = '${ref}'; select 1`);
      const articles = (f) => admin(`select string_agg(ar.reference, ' ' order by l.position) from public.lignes_facture_lues l join public.lignes_facture_articles a on a.ligne_id = l.id and a.archive_le is null join public.articles_fournisseur ar on ar.id = a.article_fournisseur_id where l.facture_id = '${f}' and l.archive_le is null`);
      const nouveau = (n, ref) => L(n, { designation: `LIBELLE CHANGE ${n}`, reference: ref });
      const r1 = scan('700000006', ['REF-61', 'REF-62']); relier(r1); travailler('REF-61');
      const nbArticles = nb('select count(*) from public.articles_fournisseur');
      const lu6 = lu('700000006', [nouveau(1, 'REF-61'), nouveau(2, 'REF-62')]);
      const e6 = await relire(r1, 'essai', [lu6, lu6]);
      assert.deepEqual([e6.resultat, e6.raisons, e6.liens_articles], ['lignes_remplacees', [], { avant: 2, reportes: 0 }], JSON.stringify(e6));
      const b6 = await relire(r1, 'pour_de_bon', null, e6);
      assert.deepEqual([b6.ecrit, articles(r1), nb('select count(*) from public.articles_fournisseur')], [true, 'REF-61 REF-62', nbArticles], JSON.stringify(b6));
      // L'article travaillé avait deux lignes, la relecture n'en donne plus qu'une : gardée.
      const r2 = scan('700000007', ['REF-71', 'REF-71']); relier(r2); travailler('REF-71');
      const lu7 = lu('700000007', [nouveau(1, 'REF-71'), nouveau(2, 'REF-72')]);
      assert.deepEqual((await relire(r2, 'essai', [lu7, lu7])).raisons, ['article_travaille']);
      // Relecture Fable du 23/12 : les trois cas où la base ne referait pas le lien ne sont jamais dits « retrouvés » (la vraie requête, sous la voie de la routine).
      const r3 = scan('700000008', ['REF-81', 'REF-82']); relier(r3); travailler('REF-81');
      const retrouves = async (libelle = 'LIBELLE CHANGE 1') => (await acces.dansTransaction(config, routine, true, async (cx) => (await cx.interroger(rf.SQL_LIENS_RELUS,
        [r3, JSON.stringify([{ reference_fournisseur: 'REF-81', designation: libelle, unite: 'U' }, { reference_fournisseur: 'REF-82', designation: 'LIBELLE CHANGE 2', unite: 'U' }]), []])).rows)).map((x) => x.retrouve === true).sort();
      const identite = (sql) => admin(`${personne} update public.factures_identite set ${sql} where id = '${r3}'; select 1`);
      const statut3 = () => admin(`select set_config('app.espace_id', 'esp-j', false); select public.statut_de_facture('${r3}')`);
      assert.deepEqual([statut3(), await retrouves()], ['a_valider', [true, true]]);
      assert.deepEqual([await retrouves(''), await retrouves(null), await retrouves(' - ')], [[false, true], [false, true], [false, true]], '(a) libellé vide');
      // (c) facture à traiter : le SIREN de la facture ne désigne aucun fournisseur, ou un autre que celui de l'article (plusieurs : impossible, la base n'a qu'un fournisseur par SIREN dans un espace).
      identite("fournisseur_siren = '111111118'");
      assert.deepEqual(await retrouves(), [false, false], '(c) aucun fournisseur');
      admin(`${personne} insert into public.fournisseurs (nom, siren) values ('Fournisseur Voisin', '111111118') returning id`);
      assert.deepEqual(await retrouves(), [false, false], '(c) un autre fournisseur');
      identite(`fournisseur_siren = '${SIREN}'`);
      assert.deepEqual(await retrouves(), [true, true]);
      // (b) facture acceptée : le fournisseur rangé sur la facture compte seul, jamais son SIREN.
      admin(`${personne} do $$ declare a record; begin select * into a from public.creer_agence_et_fournisseur('${SIREN}00011', null, 'Fournisseur Exemple', 'Agence Exemple', 'Ville Exemple', 'lea@exemple.test') x;
        perform public.decider_facture('${r3}', 'accepter', a.agence_id, null, null, null, 'lea@exemple.test'); end $$; select 1`);
      assert.deepEqual([statut3(), await retrouves()], ['acceptee', [true, true]]);
      // L'identité d'une facture décidée est figée : cet état ancien ne se fabrique que sur la base jetable, sans ses gardes.
      admin(`${personne} set session_replication_role = replica; update public.factures_identite set fournisseur_id = null where id = '${r3}'; select 1`);
      assert.deepEqual(await retrouves(), [false, false], '(b) acceptée, fournisseur connu par son SIREN seulement');

      // Un article dont une personne a choisi la nature, et dont la référence n'est plus relue : gardée, rien d'écrit que la fiche d'enquête.
      const h = scan('700000003', ['REF-1', 'REF-PERSONNE']); relier(h);
      admin(`${personne} set role porte; update public.articles_fournisseur set nature_choisie = 'article' where fournisseur_id = '${frn}' and reference = 'REF-PERSONNE'; select 1`);
      const e3 = await relire(h, 'essai', [lu('700000003'), lu('700000003')]);
      assert.deepEqual([e3.raisons, e3.liens_articles], [['article_travaille'], { avant: 2, reportes: 1 }], JSON.stringify(e3));
      const lignesH = lignes(h);
      const b3 = await relire(h, 'pour_de_bon', null, e3);
      assert.deepEqual([b3.raisons, b3.ecrit, lignes(h) === lignesH], [['article_travaille'], false, true]);
      const n3 = vus;
      assert.deepEqual([(await relire(h, 'essai', [])).sans_appel, vus], ['deja_relue', n3], 'la fiche d\'enquête suffit à ne plus payer');

      // Relecture Fable du 23/12 : une ligne qui porte un cadre jaune n'est jamais remplacée (rien ne reposerait ce cadre sur un scan) : gardée « recul », le cadre reste sur sa ligne.
      const k = scan('700000004'); relier(k);
      admin(`select set_config('app.espace_id', 'esp-j', false), set_config('app.utilisateur', 'robot:lecture', false), set_config('app.par_ou', 'robot:lecture', false); set role robot_lecture;
        select public.factures_noter_reperes('${k}', '[{"nature": "ligne", "position": 1, "page": 1, "x": 0.1, "y": 0.3, "largeur": 0.8, "hauteur": 0.02}]'::jsonb, false)`);
      const cadresVivants = () => nb(`select count(*) from public.factures_reperes r join public.lignes_facture_lues l on l.id = r.ligne_id where r.facture_id = '${k}' and r.archive_le is null and l.archive_le is null`);
      assert.equal(cadresVivants(), 1, 'un cadre jaune sur la première ligne');
      const e4 = await relire(k, 'essai', [lu('700000004'), lu('700000004')]);
      assert.deepEqual([e4.raisons, e4.cadres_a_perdre, e4.ecrit], [['recul'], 1, false], JSON.stringify(e4));
      const lignesK = lignes(k);
      const b4 = await relire(k, 'pour_de_bon', null, e4);
      assert.deepEqual([b4.raisons, b4.cadres_a_perdre, b4.ecrit, lignes(k) === lignesK, cadresVivants()], [['recul'], 1, false, true, 1], JSON.stringify(b4));
    } finally { espace = 'esp-a'; }
  });

  // ————— 23/12/2026 : les scans de TOUS les fournisseurs, facture décidée comprise, puis leurs cadres (cadres-scans-lot.js). IA, OCR, PDF et lectures inventés ; vraies requêtes, vrais rôles.
  await verifier('tous les scans devant la vraie base : facture décidée relue sans consigne de fournisseur, en-tête corrigé jamais envoyé à l\'IA, puis cadres (essai, pour de bon, défaire), coûts comptés', async () => {
    remettre(); espace = 'esp-j';
    try {
      const module = async (f) => import(pathToFileURL(path.join(RACINE_DEPOT, 'functions/src/base', f)));
      const rf = await module('relecture-facture.js'); const lot = await module('relecture-scan-lot.js'); const cs = await module('cadres-scans-lot.js'); const refaire = await module('factures-reperes-refaire.js');
      const { lireFacture } = await module('lecture-factures/moteur.js'); const { MOTIF_ECO } = await module('lecture-factures/eco-contribution.js'); const { SQL_REPERES_LOT } = await module('factures-reperes-lot.js');
      const acces = pb.creerAccesBase({ ouvrirConnexion: ouvrir }); const config = await configuration(); const qui = 'lea@exemple.test';
      const personne = "select set_config('app.espace_id', 'esp-j', false), set_config('app.utilisateur', 'lea@exemple.test', false), set_config('app.par_ou', 'ecran', false);";
      const contexte = "select set_config('app.espace_id', 'esp-j', false), set_config('app.utilisateur', 'n8n', false), set_config('app.par_ou', 'n8n', false);";
      const AUTRE = '123456782';   // aucun fournisseur à consigne
      const DEUX = [{ designation: 'PRODUIT INVENTE 1', reference_fournisseur: 'REF-1', montant_ht: 60, taux_tva: 20 }, { designation: 'PRODUIT INVENTE 2', reference_fournisseur: 'REF-2', montant_ht: 40, taux_tva: 20 }];
      const scan = (numero, rangees = DEUX) => {
        const chemin = `ancien/${randomUUID()}.pdf`;
        fichiers.set(`reserve-essai/factures/${chemin}`, Buffer.from(pdf({ texte: '' })));
        const f = admin(`${contexte} set role robot_reflets; insert into public.factures_scans (source_nom, source_ref, email_message_id, fichier_path, fournisseur, numero, date_facture, montant_ht, montant_tva, montant_ttc, extraction)
          values ('courriel', '${chemin}', '<${numero}@exemple.test>', '${chemin}', 'Fournisseur Autre', '${numero}', '2026-06-30', 100, 20, 120, '{"lecture": "ia", "fournisseur": {"siren": "${AUTRE}"}}') returning facture_id;`);
        admin(`${contexte} set role robot_reflets; select public.remplacer_lignes_facture('${f}', '${JSON.stringify(rangees)}'::jsonb, 'n8n');`);
        return f;
      };
      const L = (n, q, p) => ({ designation: `PRODUIT INVENTE ${n}`, reference: `REF-${n}`, quantite: q, unite: 'U', prix_unitaire_ht: p, total_ht: q * p, taux_tva: 20 });
      const lu = (numero) => ({ fournisseur: 'Fournisseur Autre', siret: `${AUTRE}00011`, siren: AUTRE, numero, date: '2026-06-30', total_ht: 100, total_tva: 20, total_ttc: 120, destinataire: { nom: 'Client Exemple', siren: '999999999' }, lignes: [L(1, 2, 30), L(2, 4, 10)] });
      let vus = 0;
      const relire = (f, mode, reponse, essaiDe = null, bonsSeulement = false) => rf.relireParCode({ lireFacture, acces, robot: lot.ROBOT_SCANS, routine: { voie: 'routine', utilisateur: 'robot:routine' }, config, factureId: f, qui, parOu: 'lot', stockage, versionRegles: 'abcdef012345',
        espace: { siren: '999999999', siret: null, noms: ['Client Exemple'] }, ecrire: mode === 'pour_de_bon', ia: lot.iaPourScan({ mode, modele: 'essai/un', modeleSecours: 'essai/deux', empreinteAttendue: essaiDe?.empreinte ?? null, lectureEssai: essaiDe ? JSON.parse(JSON.stringify(essaiDe.lecture_essai)) : null, tousFournisseurs: true, bonsSeulement,
          client: { async completer({ modele }) { vus += 1; return { texte: JSON.stringify(reponse), cout_dollars: 0.01, jetons_entree: 10, jetons_sortie: 5, id: `gen-tous-${randomUUID()}`, modele }; } } }) });
      const unNombre = (voie, sql, v, c) => acces.dansTransaction(config, voie, true, async (cx) => (await cx.interroger(sql, v)).rows[0][c]);
      const liste = (voie, sql, v) => acces.dansTransaction(config, voie, true, async (cx) => (await cx.interroger(sql, v)).rows.map((x) => x.id));

      // Une facture DÉCIDÉE (agence choisie).
      const f = scan('700000101');
      admin(`${personne} do $$ declare a record; begin select * into a from public.creer_agence_et_fournisseur('${AUTRE}00011', null, 'Fournisseur Autre', 'Agence Autre', 'Ville Autre', 'lea@exemple.test') x;
        perform public.decider_facture('${f}', 'accepter', a.agence_id, null, null, null, 'lea@exemple.test'); end $$; select 1`);
      const statut = () => admin(`select set_config('app.espace_id', 'esp-j', false); select public.statut_de_facture('${f}')`);
      assert.equal(statut(), 'acceptee');
      assert.ok((await liste(lot.ROBOT_SCANS, lot.SQL_SCANS_CANDIDATS, [])).includes(f), 'choisie par la sélection');
      const essai = await relire(f, 'essai', lu('700000101'));
      assert.deepEqual([essai.resultat, essai.ecrit, vus], ['lignes_remplacees', false, 1], JSON.stringify(essai));
      const bon = await relire(f, 'pour_de_bon', null, essai);
      assert.deepEqual([bon.resultat, bon.ecrit, statut()], ['lignes_remplacees', true, 'acceptee'], JSON.stringify(bon));
      assert.equal(admin(`select set_config('app.espace_id', 'esp-j', false); select string_agg(concat_ws('/', position, quantite::float8, prix_unitaire_ht::float8, montant_ht::float8), ' ' order by position) from public.lignes_facture where facture_id = '${f}'`), '1/2/30/60 2/4/10/40');
      assert.deepEqual([(await relire(f, 'pour_de_bon', null, essai)).sans_appel, vus], ['deja_relue', 1]);
      // Un en-tête corrigé par une personne : aucun appel.
      const g = scan('700000102');
      admin(`${personne} set role porte; select public.corriger_champ('${g}', 'montant_tva', '19', 'erreur_de_lecture', 'lea@exemple.test')`);
      assert.deepEqual([(await relire(g, 'essai', null)).sans_appel, vus], ['touchee_par_une_personne', 1]);

      // Le numéro corrigé (cadres du numéro) : la vraie requête sous le vrai rôle de lecture ; jamais corrigé, ou un autre champ corrigé = null.
      const numero = (id) => acces.dansTransaction(config, refaire.ROBOT_REFAIRE, true, (cx) => refaire.numeroCorrige(cx, id));
      assert.equal(await numero(g), null);
      admin(`${personne} set role porte; select public.corriger_champ('${g}', 'numero', '700000199', 'erreur_de_lecture', 'lea@exemple.test')`);
      assert.equal(await numero(g), '700000199');
      // Facture de situation (lignes 20 à 32 du journal du 23/12) : la ligne rangée garde son prix, « déjà facturé » s'ajoute, et ses cadres sont reposés à l'identique sur la ligne réécrite.
      const encadrer = (id) => admin(`select set_config('app.espace_id', 'esp-j', false), set_config('app.utilisateur', 'robot:lecture', false), set_config('app.par_ou', 'robot:lecture', false); set role robot_lecture;
        select public.factures_noter_reperes('${id}', '[{"nature": "ligne", "position": 1, "page": 1, "x": 0.1, "y": 0.4, "largeur": 0.8, "hauteur": 0.02}, {"nature": "facture", "position": 1, "page": 1, "x": 0.123456, "y": 0.05, "largeur": 0.2, "hauteur": 0.02}]'::jsonb, false)`);
      const cadresDe = (id) => admin(`select string_agg(concat_ws('/', r.nature, l.position, r.page, r.x, r.y, r.largeur, r.hauteur), ' ' order by r.nature) from public.factures_reperes r join public.lignes_facture_lues l on l.id = r.ligne_id where r.facture_id = '${id}' and r.archive_le is null and l.archive_le is null`);
      const lignesDe2 = (id) => admin(`select set_config('app.espace_id', 'esp-j', false); select string_agg(concat_ws('/', position, designation, quantite::float8, unite, prix_unitaire_ht::float8, montant_ht::float8), ' ; ' order by position) from public.lignes_facture where facture_id = '${id}'`);
      const s1 = scan('700000104', [{ designation: 'Phase inventée', quantite: 65, unite: '%', prix_unitaire_ht: 1000, montant_ht: 650 }]);
      encadrer(s1);
      const cadresAvant = cadresDe(s1);
      const situation = { ...lu('700000104'), lignes: [{ designation: 'Phase inventée', quantite: 65, unite: '%', prix_unitaire_ht: 10, total_ht: 650 }], deja_facture: [{ designation: 'Cumul précédent', total_ht: 550 }] };
      const eS = await relire(s1, 'essai', situation);
      assert.deepEqual([eS.resultat, eS.ecrit], ['lignes_remplacees', false], JSON.stringify(eS));
      const bS = await relire(s1, 'pour_de_bon', null, eS);
      assert.deepEqual([bS.ecrit, lignesDe2(s1), cadresDe(s1)], [true, '1/Phase inventée/65/%/1000/650 ; 2/Cumul précédent/-550', cadresAvant], JSON.stringify(bS));
      // « Bons seulement » (lignes 94 et 95) : les bons se rangent, aucune ligne ni aucun cadre ne change.
      const s2 = scan('700000105');
      encadrer(s2);
      const [lignes2, cadres2] = [lignesDe2(s2), cadresDe(s2)];
      const avecBon = { ...lu('700000105'), lignes: lu('700000105').lignes.map((l) => ({ ...l, bon_livraison: '900001' })) };
      assert.equal((await relire(s2, 'essai', avecBon)).sans_appel, 'cadres_poses');
      const eB = await relire(s2, 'essai', avecBon, null, true);
      const bB = await relire(s2, 'pour_de_bon', null, eB, true);
      assert.deepEqual([bB.resultat, bB.ecrit, bB.bons, lignesDe2(s2) === lignes2, cadresDe(s2) === cadres2], ['completee', true, 1, true, true], JSON.stringify(bB));
      assert.equal(vus, 3);
      vus = 1;

      // Les cadres de la facture décidée : la ligne 1 en a déjà un, la ligne 2 non.
      admin(`select set_config('app.espace_id', 'esp-j', false), set_config('app.utilisateur', 'robot:lecture', false), set_config('app.par_ou', 'robot:lecture', false); set role robot_lecture;
        select public.factures_noter_reperes('${f}', '[{"nature": "ligne", "position": 1, "page": 1, "x": 0.1, "y": 0.7, "largeur": 0.8, "hauteur": 0.02}]'::jsonb, false)`);
      assert.deepEqual([(await relire(scan('700000103'), 'compter', null)).relisible, vus], [true, 1]);
      // Le réglage de lecture : le rôle de lecture n'y a pas droit (essai du 23/12/2026), la voie routine le lit.
      await assert.rejects(liste(refaire.ROBOT_REFAIRE, 'select public.moteur_lecture_factures() as id', []), /permission denied/);
      const phrase = await cs.raisonPasPret({ acces, config });
      assert.ok(phrase === null || /pas faite par notre code/.test(phrase), String(phrase));
      const aFaire = () => liste(refaire.ROBOT_REFAIRE, cs.SQL_A_ENCADRER, [MOTIF_ECO]);
      assert.ok((await aFaire()).includes(f), 'encadrée en partie : à faire');
      const mot = (t, x, y) => ({ t, cadre: { x, y, l: 0.1, h: 0.015 } });
      const ocr = async () => [[[mot('60,00', 0.8, 0.7)], [mot('40,00', 0.8, 0.254)]]];
      const client = { n: 0, async completer() { this.n += 1; return { texte: JSON.stringify({ rangees: [{ page: 1, box_2d: [250, 100, 270, 900], cellules: ['REF-2', '40,00'] }] }), cout_dollars: 0.02, jetons_entree: 1, jetons_sortie: 1, id: `gen-cadres-${randomUUID()}`, modele: 'essai/vision' }; } };
      const depense = () => unNombre(refaire.ROBOT_REFAIRE, cs.SQL_DEPENSE_CADRES, [cs.COUT_PRUDENT_EUR], 'total');
      const avant = Number(await depense());
      const lancer = (mode, essais = new Map(), plus = {}) => { const id = mode === 'pour_de_bon' ? refaire.nouveauLot('script') : null; return cs.encadrerScansLot({ ids: [f], mode, plafondEur: 10, essais, lot: id, depense, encadrer: ({ factureId, permis, essai: e }) => cs.encadrerScan({ acces, config, stockage, factureId, mode, qui, lot: id, client, permis, essai: e,
        source: 'essai - achats', lireOCR: ocr, trier: async () => ({ genre: 'pdf_scanne', tri: { pages: 1 } }), ...plus }) }); };
      const actifs = () => admin(`select string_agg(r.nature || l.position || ':' || r.y::float8, ' ' order by l.position) from public.factures_reperes r join public.lignes_facture_lues l on l.id = r.ligne_id where r.facture_id = '${f}' and r.archive_le is null`);
      const e1 = await lancer('essai');
      assert.deepEqual([e1.arret, e1.lignes[0].lecture, e1.lignes[0].sans_cadre, client.n, actifs()], ['fin', 'essai', 0, 1, 'ligne1:0.7'], JSON.stringify(e1));
      assert.ok(Number(await depense()) > avant, 'le coût de l\'essai est compté');
      const b1 = await lancer('pour_de_bon', cs.lireEssaiCadres(JSON.stringify(e1)).essais);
      assert.deepEqual([b1.lignes[0].lecture, client.n, b1.lignes[0].archives_ids, actifs()], ['rangee', 1, [], 'ligne1:0.7 ligne2:0.25'], JSON.stringify(b1));
      assert.ok(!(await aFaire()).includes(f), 'toutes les lignes ont leur cadre : plus à faire');
      const defaite = await refaire.defaireCadresFacture({ acces, config, factureId: f, poses: b1.lignes[0].poses, archivesIds: [], ecrire: true, qui, parOu: 'script', lot: refaire.nouveauLot('script'), lotDefait: b1.lot });
      assert.deepEqual([defaite.lecture, actifs()], ['defaite', 'ligne1:0.7']);
      // Effacer un ancien essai de l'écran : la vraie requête, sous la vraie voie, puis les cadres (aucun essai dans cet espace : rien à faire, sans erreur).
      assert.equal((await cs.effacerEssaiEcran({ acces, config, ecrire: true, qui, lot: refaire.nouveauLot('script') })).arret, 'vide');
      // Coût inconnu : compté au prix prudent. L'estimation de l'écran : une requête que la base accepte.
      const d0 = Number(await depense());
      await cs.noterCoutCadres({ acces, config, factureId: f, nbLignes: 2, source: 'essai - achats' });
      assert.equal(Math.round((Number(await depense()) - d0) * 1e6) / 1e6, cs.COUT_PRUDENT_EUR);
      assert.equal(typeof (await unNombre({ voie: 'navigateur', utilisateur: qui }, SQL_REPERES_LOT.cout_connu, [], 'total')), 'number');
    } finally { espace = 'esp-a'; }
  });

  // ————— T56 (23/12/2026) : les cadres d'un scan posés à la réception (cadres-scans-reception.js) : la vraie lecture, puis la vraie requête de choix, les vrais rôles, le vrai coût. IA, OCR et réserve inventés.
  await verifier('T56 un scan reçu et lu : la routine des cadres le choisit, pose ses cadres, range UN coût « planifie » ; plafond atteint : rien de payé, la facture reste lue ; une facture d\'avant la date de départ n\'est pas choisie', async () => {
    remettre(); espace = 'esp-n';
    try {
      const module = async (f) => import(pathToFileURL(path.join(RACINE_DEPOT, 'functions/src/base', f)));
      const rs = await module('cadres-scans-reception.js'); const cs = await module('cadres-scans-lot.js'); const { ErreurPorte } = await module('porte-requetes.js');
      const reserve = { lire: stockage.lire, async ecrire(b, nom, contenu, { remplacer }) { if (!remplacer && fichiers.has(`${b}/${nom}`)) throw new ErreurPorte(409, 'deja_la', 'déjà là'); fichiers.set(`${b}/${nom}`, contenu); } };
      admin(`select set_config('app.espace_id', 'esp-n', false), set_config('app.utilisateur', 'alice@exemple.test', false), set_config('app.par_ou', 'ecran', false); select public.regler_lecture_factures_moteur('notre_code', 'alice@exemple.test')`);
      const depuis = admin('select clock_timestamp()');
      const a = nouveauScan();
      await service.routine();
      assert.equal(lignesDe(a.fiche), 2, 'reçue et lue');
      const mot = (t, x, y) => ({ t, cadre: { x, y, l: 0.1, h: 0.015 } });
      const vus = { appels: 0, codes: [] };
      const fabrique = (plafond, plus = {}) => rs.creerRoutineCadresScans({ lireConfiguration: configuration, ouvrirConnexion: ouvrir, stockage: reserve, lireSecret: async () => 'cle-fausse-de-test', donnees: { document: async () => ({ reperes_ia_plafond_eur: plafond }) }, depuis, journal: (e) => vus.codes.push(`${e.code}/${e.motif ?? ''}`),
        creerClient: () => ({ async completer() { vus.appels += 1; return { texte: JSON.stringify({ rangees: [{ page: 1, box_2d: [250, 100, 270, 900], cellules: ['Tube cuivre 16 mm (inventé)', 'TC16', '10', '6,00', '60,00'] }, { page: 1, box_2d: [300, 100, 320, 900], cellules: ['Raccord laiton (inventé)', '4', '10,00', '40,00'] }] }), cout_dollars: 0.02, jetons_entree: 1, jetons_sortie: 1, id: `gen-reception-${randomUUID()}`, modele: 'essai/vision' }; } }),
        lireOCR: async () => [[[mot('60,00', 0.8, 0.254)], [mot('40,00', 0.8, 0.304)]]], trier: async () => ({ genre: 'pdf_scanne', tri: { pages: 1 } }), ...plus });
      const cadres = () => nb(`select count(*) from public.factures_reperes where facture_id = '${a.fiche}' and nature = 'ligne' and archive_le is null`);
      const payes = () => admin(`select count(*) || '/' || coalesce(min(declencheur), '') from public.couts_ia where piece_jointe = '${a.fiche}' and workflow = 'reperes-factures'`);
      assert.equal((await fabrique(1, { depuis: '2999-01-01T00:00:00Z' }).passage()).motif, 'aucun_scan', 'lue avant la date de départ : pas choisie');
      await cs.noterCoutCadres({ acces: pb.creerAccesBase({ ouvrirConnexion: ouvrir }), config: await configuration(), factureId: randomUUID(), nbLignes: 1, source: 'essai - achats' });   // une dépense passée, au coût inconnu (0,06 €)
      const plein = await fabrique(0.1).passage();
      assert.deepEqual([plein.arret, vus.appels, payes(), lignesDe(a.fiche)], ['plafond', 0, '0/', 2], JSON.stringify([plein, vus]));
      // Le plafond est PAR MOIS, heure de Paris : la vraie requête, à la dernière seconde de ce mois, puis à la première du suivant.
      const [fin, debut] = admin(`select to_char((date_trunc('month', now() at time zone 'Europe/Paris') + interval '1 month') at time zone 'Europe/Paris' at time zone 'UTC' - interval '1 second', 'YYYY-MM-DD"T"HH24:MI:SS"Z"') || '|' || to_char((date_trunc('month', now() at time zone 'Europe/Paris') + interval '1 month') at time zone 'Europe/Paris' at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"')`).split('|');
      const duMois = async (t) => pb.creerAccesBase({ ouvrirConnexion: ouvrir }).dansTransaction(await configuration(), cs.ROUTINE, true, async (cx) => (await cx.interroger(rs.SQL_DEPENSE_DU_MOIS, [cs.COUT_PRUDENT_EUR, t])).rows[0].total);
      assert.deepEqual([await duMois(fin), await duMois(debut)], [cs.COUT_PRUDENT_EUR, 0]);
      const bon = await fabrique(0.1, { maintenant: () => Date.parse(debut) }).passage();   // le mois suivant : elle reprend seule, même plafond
      assert.deepEqual([bon.vues, bon.posees, vus.appels, cadres(), payes()], [1, 1, 1, 2, '1/planifie'], JSON.stringify([bon, vus]));
      assert.equal((await fabrique(10).passage()).motif, 'aucun_scan', 'plus rien à faire');
      assert.equal(admin(`select qui from public.journal_modifications where enregistrement_id = '${a.fiche}' and apres ->> 'demandee_par_ou' = 'reception' limit 1`), 'robot:lecture');
    } finally { espace = 'esp-a'; }
  });

  await verifier('A.5 base sans le repère : la lecture écrit ses coûts SANS lien, comme avant ; 105 rejouée : la lecture suivante est liée', async () => {
    remettre(); espace = 'esp-n';
    try {
      admin('drop function public.historique_facture(); select 1');
      hf.oublierLienCouts();   // en vrai, le serveur ne garde que le « oui » et la fonction ne disparaît jamais : on simule une base sans 105
      const a = nouveauScan();
      await service.routine();
      assert.equal(lecturesDe(a.id), 1, 'la lecture marche');
      assert.equal(liensDe(a.fiche), 'vide', 'coût écrit sans lien');
      const r = psql('plan', ['-f', path.join(RACINE_DEPOT, 'outils/base/migrations/105_historique_facture.sql')]);
      if (r.status) throw new Error(r.stderr);
      const b = nouveauScan();
      await service.routine();
      assert.equal(liensDe(b.fiche), `${b.id}/1`, 'après 105 rejouée, le lien revient');
    } finally { espace = 'esp-a'; }
  });

  // ————— 111 : la relecture d'identité contre la vraie base (le cadenas, le recalage de la fiche, le doublon, l'essai), par le VRAI service, l'IA et le stockage simulés.
  const rim = await import(pathToFileURL(path.join(RACINE_DEPOT, 'functions/src/base/relecture-identite.js')));
  {   // A.5 vient de rejouer 105 (sa vue d'avant) : « après un rejeu de 105, rejouer 111 », comme en vrai.
    const r = psql('plan', ['-f', path.join(RACINE_DEPOT, 'outils/base/migrations/111_relecture_identite.sql')]);
    if (r.status) throw new Error(r.stderr);
  }
  const relireIdent = async (fiche, essai = false) => {
    const config = await configuration();
    return rim.relireIdentite({ lireFacture: moteur.lireFacture, acces: accesRf, config, factureId: fiche, demandeePar: 'personne@exemple.test', stockage, identite: { siren: '356000000', siret: null, noms: ['Client Exemple'] },
      client: creerClient({ cle: 'cle-fausse-de-test' }), modele: 'exemple/modele-de-lecture', modeleSecours: 'exemple/modele-de-lecture', delais: lc.DELAIS_IA_ROUTINE, essai });
  };
  await verifier('111.1 la relecture d\'identité ajoute le SIREN par un scan « relecture:identite » (la fiche se recale), note le coût lié, une ligne d\'historique ; une seconde fois : « deja_identifiee »', async () => {
    remettre(); espace = 'esp-i';
    try {
      ia.reponse = reponseRf('ID-1', false, L1);
      const a = nouveauScan();
      await service.routine();
      assert.equal(admin(`select coalesce(fournisseur_siren, 'vide') from public.factures_identite where id = '${a.fiche}'`), 'vide');
      const affiche = admin(`select id from public.factures_scans where facture_id = '${a.fiche}' order by rang desc limit 1`);
      const lignesAvant = lignesDe(a.fiche);
      ia.reponse = reponseRf('ID-1', true, L2);
      const r = await relireIdent(a.fiche);
      assert.equal(r.ecrit, true);
      assert.equal(r.siren, '123456782');
      assert.equal(admin(`select fournisseur_siren from public.factures_identite where id = '${a.fiche}'`), '123456782', 'la fiche reçoit le SIREN par le recalage existant');
      assert.equal(nb(`select count(*) from public.factures_scans where facture_id = '${a.fiche}' and source_nom = 'relecture:identite' and source_ref = '${a.fiche}/${affiche}' and par_ou = 'robot:lecture'`), 1);
      assert.equal(lignesDe(a.fiche), lignesAvant, 'les lignes ne bougent pas');
      assert.equal(nb(`select count(*) from public.couts_ia where cle_fiche = '${a.fiche}' and workflow = 'relecture-identite' and lecture_ref = '${a.fiche}/${affiche}'`), 1, 'coût lié au scan écrit');
      assert.equal(admin(`select genre || ':' || resultat || ':' || cout_relie from public.v_historique_facture where facture_id = '${a.fiche}' and genre = 'relecture_identite'`), 'relecture_identite:lue:true');
      assert.equal(nb(`select count(*) from public.journal_modifications where apres ->> 'relecture_identite_de' = '${a.fiche}' and qui = 'robot:lecture'`), 1);
      await assert.rejects(relireIdent(a.fiche), (e) => e.raison === 'deja_identifiee');
    } finally { espace = 'esp-a'; ia.reponse = null; }
  });
  await verifier('111.2 essai : la même chaîne, AUCUN scan écrit, la fiche reste sans SIREN, le coût payé est noté sans lien', async () => {
    remettre(); espace = 'esp-i';
    try {
      ia.reponse = reponseRf('ID-2', false, L1);
      const a = nouveauScan();
      await service.routine();
      ia.reponse = reponseRf('ID-2', true, L2);
      const r = await relireIdent(a.fiche, true);
      assert.deepEqual([r.ecrit, r.essai, r.siren], [false, true, '123456782']);
      assert.equal(nb(`select count(*) from public.factures_scans where facture_id = '${a.fiche}' and source_nom = 'relecture:identite'`), 0);
      assert.equal(admin(`select coalesce(fournisseur_siren, 'vide') from public.factures_identite where id = '${a.fiche}'`), 'vide');
      assert.equal(nb(`select count(*) from public.couts_ia where cle_fiche = '${a.fiche}' and workflow = 'relecture-identite' and lecture_ref is null`), 1);
    } finally { espace = 'esp-a'; ia.reponse = null; }
  });
  await verifier('111.3 doublon : une autre fiche a déjà ce SIREN et ce numéro : refus « doublon » avec son id, rien d\'écrit, aucune fusion', async () => {
    remettre(); espace = 'esp-i';
    try {
      ia.reponse = reponseRf('ID-3', true, L1);
      const a = nouveauScan();
      await service.routine();
      assert.equal(admin(`select fournisseur_siren from public.factures_identite where id = '${a.fiche}'`), '123456782');
      ia.reponse = reponseRf('ID-3', false, L1);
      const b = nouveauScan();
      await service.routine();
      assert.equal(admin(`select coalesce(fournisseur_siren, 'vide') from public.factures_identite where id = '${b.fiche}'`), 'vide');
      ia.reponse = reponseRf('ID-3', true, L1);
      await assert.rejects(relireIdent(b.fiche), (e) => e.raison === 'doublon' && e.autre === a.fiche);
      assert.equal(nb(`select count(*) from public.factures_scans where facture_id = '${b.fiche}' and source_nom = 'relecture:identite'`), 0);
      assert.equal(admin(`select coalesce(fournisseur_siren, 'vide') from public.factures_identite where id = '${b.fiche}'`), 'vide', 'l\'autre fiche garde ses clés');
    } finally { espace = 'esp-a'; ia.reponse = null; }
  });

  // ————— SI2 (A, 16/12/2026) : nom relu différent, SIREN DÉJÀ CONNU pour ce nom = accepté ; jamais vu, ou connu seulement par une facture de test, archivée ou refusée = refus. SIRET inventés (Luhn juste).
  const lirePar = async (numero, siret = null) => { ia.reponse = reponseRf(numero, Boolean(siret), L1, { siret }); const a = nouveauScan(); await service.routine(); return a.fiche; };
  const relireAutreNom = (fiche, numero, siret, essai = false) => { ia.reponse = reponseRf(numero, true, L1, { nom: 'Societe Tout Autre Nom', siret }); return relireIdent(fiche, essai); };
  const sirenDe = (fiche) => admin(`select coalesce(fournisseur_siren, 'vide') from public.factures_identite where id = '${fiche}'`);
  const dansEspace = (sql) => admin(`select set_config('app.espace_id', '${espace}', false), set_config('app.utilisateur', 'lea@exemple.test', false), set_config('app.par_ou', 'ecran', false); ${sql}; select 1`);
  await verifier('111.4 (SI2-14) nom relu différent : SIREN déjà sur une autre facture au même nom = écrit (siren_deja_connu) ; SIREN jamais vu = « fournisseur_different » ; une facture de test, archivée ou refusée ne rend pas un SIREN connu', async () => {
    remettre(); espace = 'esp-i';
    try {
      const a = await lirePar('ID-41', '41000000400011');
      assert.equal(sirenDe(a), '410000004', 'la 1re facture a son SIREN');
      const b = await lirePar('ID-42');
      assert.equal(sirenDe(b), 'vide');
      const r = await relireAutreNom(b, 'ID-42', '41000000400011');
      assert.deepEqual([r.ecrit, r.siren, r.siren_deja_connu], [true, '410000004', true]);
      assert.equal(sirenDe(b), '410000004', 'la fiche reçoit le SIREN');
      assert.equal(admin(`select fournisseur from public.factures_scans where facture_id = '${b}' order by rang desc limit 1`), 'Fournisseur Fond SARL', 'le nom enregistré ne change pas');
      assert.equal(nb(`select count(*) from public.journal_modifications where apres ->> 'relecture_identite_de' = '${b}' and apres ->> 'siren_deja_connu' = 'true'`), 1);
      const c = await lirePar('ID-43');
      await assert.rejects(relireAutreNom(c, 'ID-43', '41000001200014'), (e) => e.raison === 'fournisseur_different', 'SIREN jamais vu');
      assert.equal(sirenDe(c), 'vide');
      assert.equal(nb(`select count(*) from public.factures_scans where facture_id = '${c}' and source_nom = 'relecture:identite'`), 0);
      // Les filtres de SQL_SIREN_CONNU, sur la vraie base : à chaque fois, un ESSAI prouve d'abord que le SIREN est connu, puis l'état est posé et le refus revient.
      const etats = [
        ['test', '41000002000017', (f) => dansEspace(`select public.marquer_test_facture('${f}', true, 'lea@exemple.test')`)],
        // Archivée SEULE (la base n'archive qu'une facture décidée : les déclencheurs sont coupés, comme en 7b.12, pour que seul le filtre « archive_le » joue).
        ['archivée', '41000003800019', (f) => admin(`set session_replication_role = replica; update public.factures_identite set archive_le = now(), archive_par = 'lea@exemple.test' where id = '${f}'; select 1`)],
        ['refusée', '41000004600012', (f) => dansEspace(`insert into public.factures_decisions (facture_id, decision, decide_par, decide_par_id, motif_refus) values ('${f}', 'refuser', 'lea@exemple.test', gen_random_uuid(), 'essai')`)],
      ];
      for (const [k, [etat, siret, poser]] of etats.entries()) {
        const premiere = await lirePar(`ID-5${k}A`, siret);
        assert.equal(sirenDe(premiere), siret.slice(0, 9), `${etat} : la 1re facture a son SIREN`);
        const x = await lirePar(`ID-5${k}X`);
        const essai = await relireAutreNom(x, `ID-5${k}X`, siret, true);
        assert.deepEqual([essai.ecrit, essai.siren_deja_connu], [false, true], `${etat} : avant, le SIREN est connu`);
        poser(premiere);
        await assert.rejects(relireAutreNom(x, `ID-5${k}X`, siret), (e) => e.raison === 'fournisseur_different', `${etat} : ne rend pas le SIREN connu`);
        assert.equal(sirenDe(x), 'vide', `${etat} : rien d'écrit`);
        if (etat === 'refusée') assert.equal(admin(`select coalesce(archive_le::text, 'vide') from public.factures_identite where id = '${premiere}'`), 'vide', 'refusée SEULE (pas archivée) : seul le filtre « refusee » a joué');
      }
    } finally { espace = 'esp-a'; ia.reponse = null; }
  });

  await verifier('111.5 (SI2) numéro enregistré avec un espace, relu sans espace : le document est retrouvé, le SIREN écrit', async () => {
    remettre(); espace = 'esp-i';
    try {
      const f = await lirePar('ID 61');
      assert.equal(admin(`select numero_normalise from public.factures_identite where id = '${f}'`), 'ID-61');
      ia.reponse = reponseRf('ID61', true, L1, { siret: '41000005300018' });
      const r = await relireIdent(f);
      assert.deepEqual([r.ecrit, r.siren], [true, '410000053']);
      assert.equal(sirenDe(f), '410000053');
    } finally { espace = 'esp-a'; ia.reponse = null; }
  });

  // ————— 191 (brief A3, lot 2) : la SEULE lecture permise sur une facture décidée, le PDF rattaché par « Oui » à une saisie à la main qui compte.
  // Espace ALLUMÉ, le temps de ces essais (l'interrupteur est remis éteint ensuite, comme au début de ce fichier).
  // Les essais 111 ci-dessus rejouent 111 seule, qui remet l'ancien cadenas des scans : 151, la dernière à le définir, est rejouée comme sur une vraie base.
  { const x = psql('plan', ['-f', path.join(RACINE_DEPOT, 'outils/base/migrations/151_relecture_depot.sql')]); if (x.status) throw new Error(x.stderr); }
  const oui191 = async (nomEspace, fn) => {
    remettre(); admin(`select public.preparer_espace('${nomEspace}')`); espace = nomEspace;
    admin('create or replace function public.sans_validation_actif() returns boolean language sql stable parallel safe as $$ select true $$; select 1');
    const personne = (sql) => admin(`select set_config('app.espace_id', '${nomEspace}', false), set_config('app.utilisateur', 'jerome@exemple.test', false), set_config('app.par_ou', 'ecran', false); set role porte; ${sql}`);
    try {
      personne("select public.regler_lecture_factures_moteur('notre_code', 'jerome@exemple.test')");
      const four = personne(`select fournisseur_id from public.etablissements_fournisseur where id = '${personne("select agence_id from public.creer_agence_et_fournisseur(null, '123456782', 'Fournisseur Fond SARL', 'Agence unique', null, 'jerome@exemple.test')")}'`);
      // Une saisie qui compte, la facture arrivée et lue, « Oui » : rend la saisie et le scan du « Oui ».
      let jour = 10;   // une autre date à chaque saisie : le même montant le même jour serait « déjà saisie »
      const rattacher = async (numero) => {
        jour += 1;
        const saisie = personne(`select public.factures_saisir_main('${four}', 120, date '2026-11-${jour}', null, 90) ->> 'facture_id'`);
        // 196 : la base ne fait plus compter une saisie toute seule ; le serveur le fait quand les contrôles passent. Ce geste joue son rôle.
        assert.equal(personne(`select public.factures_compter('${saisie}', (select id from public.etablissements_fournisseur where fournisseur_id = '${four}'), 'jerome@exemple.test') ->> 'comptee'`), 'true', 'le serveur fait compter');
        assert.equal(personne(`select public.statut_de_facture('${saisie}')`), 'acceptee', 'la saisie compte');
        ia.reponse = reponseRf(numero, true, L1);
        const recue = nouveauScan();
        await service.routine();
        assert.equal(lecturesDe(recue.id), 1);
        const r = JSON.parse(personne(`select public.factures_confirmer_meme('${saisie}', '${recue.fiche}')`));
        assert.deepEqual([r.ok, r.compte, r.lecture], [true, true, 'en_attente']);
        const scan = personne(`select scan_id from public.factures_meme_confirmes where manuelle_id = '${saisie}'`);
        fichiers.set(`reserve-essai/factures/${personne(`select fichier_path from public.factures_scans where id = '${scan}'`)}`, PDF_TEXTE);
        return { saisie, scan, recue };
      };
      await fn({ rattacher, personne });
    } finally {
      admin('create or replace function public.sans_validation_actif() returns boolean language sql stable parallel safe as $$ select false $$; select 1');
      espace = 'esp-a'; ia.reponse = null; ia.suite = null; ia.mode = 'ok';
    }
  };

  await verifier('191 A3-15 le PDF du « Oui » est lu une fois sur la saisie qui compte : ses lignes et leurs liens, sans changer la décision ni le montant ; une seconde passe n\'écrit ni ne paie rien ; une autre facture décidée n\'est pas lue', () => oui191('esp-oui', async ({ rattacher, personne }) => {
    const { saisie, scan } = await rattacher('OUI-1');
    const decision = () => admin(`select string_agg(to_jsonb(d)::text, ',' order by rang) from public.factures_decisions d where facture_id = '${saisie}'`);
    const avant = decision();
    // Une AUTRE facture décidée, jamais lue : son scan ne doit pas partir à l'IA.
    const autre = nouveauScan();
    insererAncienne(autre.id, 1, 5000);   // déjà essayée : l'exception de la 069 (autres documents du PDF) ne joue plus
    personne(`insert into public.factures_decisions (facture_id, decision, decide_par, decide_par_id, motif_refus) values ('${autre.fiche}', 'refuser', 'jerome@exemple.test', gen_random_uuid(), 'essai')`);
    ia.appels = 0;
    const etat = await service.executer(ECRAN, { action: lc.ACTION ?? 'achats_lancer_lecture_courrier', etat: true });
    assert.deepEqual(etat.en_attente, [saisie], 'l\'écran sait que ce PDF attend sa lecture');
    const bilan = await service.routine();
    assert.deepEqual([bilan.lus, ia.appels], [1, 1], JSON.stringify(bilan));
    assert.equal(lecturesDe(scan), 1); assert.equal(lecturesDe(autre.id), 0, 'l\'autre facture décidée n\'est pas lue');
    assert.equal(lignesDe(saisie), 2);
    assert.equal(nb(`select count(*) from public.lignes_facture_articles la join public.lignes_facture_lues l on l.id = la.ligne_id where l.facture_id = '${saisie}' and la.archive_le is null`), 2, 'les liens d\'articles, au même passage');
    assert.equal(admin(`select l.par_ou from public.lignes_facture_lues l where l.facture_id = '${saisie}' limit 1`), 'robot:lecture');
    assert.equal(decision(), avant, 'la décision n\'a pas bougé');
    assert.equal(personne(`select statut::text || ' ' || montant_ht || ' ' || montant_ttc from public.factures where id = '${saisie}'`), 'acceptee 90.00 120.00', 'le montant saisi reste');
    assert.equal(coutsDe(saisie), 1);
    const second = await service.routine();
    assert.equal(second.rien, true, JSON.stringify(second));
    assert.deepEqual([ia.appels, lignesDe(saisie), coutsDe(saisie), lecturesDe(scan)], [1, 2, 1, 1], 'la seconde passe n\'écrit et ne paie rien');
  }));

  await verifier('191 A3-15 trois essais : le 2e puis le 3e se font sur la saisie qui compte ; ensuite le plafond ferme, sans appel ni ligne ; une lecture en erreur garde la saisie', () => oui191('esp-ouib', async ({ rattacher, personne }) => {
    const x = await rattacher('OUI-2');
    ia.appels = 0;
    insererAncienne(x.scan, 1, 10);
    await service.routine();
    assert.deepEqual([commencees(x.scan), ia.appels, lignesDe(x.saisie)], [2, 1, 2], '2e essai');
    const y = await rattacher('OUI-3');
    ia.appels = 0;
    for (const n of [1, 2, 3]) insererAncienne(y.scan, n, 5000 - n);
    await service.routine();
    assert.deepEqual([ia.appels, lignesDe(y.saisie), lecturesDe(y.scan)], [0, 0, 1], 'plafond');
    assert.match(admin(`select extraction_erreur from public.factures_scans where source_nom = 'lecture:courrier' and facture_id = '${y.saisie}'`), /trois essais/);
    const z = await rattacher('OUI-4');
    ia.reponse = null; ia.mode = 'illisible';
    await service.routine();
    assert.deepEqual([lecturesDe(z.scan), lignesDe(z.saisie)], [1, 0], 'illisible : fermée');
    for (const f of [y.saisie, z.saisie]) assert.equal(personne(`select statut::text || ' ' || montant_ttc from public.factures where id = '${f}'`), 'acceptee 120.00', 'la saisie compte toujours');
    ia.mode = 'ok'; ia.appels = 0;
    assert.equal((await service.routine()).rien, true); assert.equal(ia.appels, 0);
  }));

  await verifier('191 A3-15 un lien d\'article qui échoue n\'annule ni la lecture ni les lignes : il est repris au plus une fois par jour, sans relire le PDF', () => oui191('esp-ouic', async ({ rattacher }) => {
    const { saisie, scan } = await rattacher('OUI-5');
    const corps = Buffer.from(admin("select encode(convert_to(pg_get_functiondef('public.lier_ligne_article(uuid, uuid)'::regprocedure), 'UTF8'), 'hex')"), 'hex').toString();
    const liens = () => nb(`select count(*) from public.lignes_facture_articles la join public.lignes_facture_lues l on l.id = la.ligne_id where l.facture_id = '${saisie}' and la.archive_le is null`);
    ia.appels = 0;
    admin("create or replace function public.lier_ligne_article(p_ligne_id uuid, p_article_fournisseur_id uuid) returns void language plpgsql as $$ begin raise exception 'panne inventée'; end $$; select 1");
    try { await service.routine(); } finally { admin(`${corps}; select 1`); }
    assert.deepEqual([lecturesDe(scan), lignesDe(saisie), liens(), ia.appels], [1, 2, 0, 1]);
    assert.ok(journal.some((e) => e.action === 'liens_articles_saisies' && e.code === 'liens_a_refaire'), 'l\'échec est au journal');
    const echecsNotes = () => nb(`select count(*) from public.journal_modifications where enregistrement_id = '${saisie}' and apres ->> 'raison' = 'lien_en_erreur'`);
    assert.equal(echecsNotes(), 1);
    await service.routine();
    assert.deepEqual([liens(), echecsNotes()], [0, 1], 'le même jour : pas de nouvel essai toutes les deux minutes');
    admin(`alter table public.journal_modifications disable trigger user; update public.journal_modifications set quand = quand - interval '25 hours' where enregistrement_id = '${saisie}' and apres ->> 'raison' = 'lien_en_erreur'; alter table public.journal_modifications enable trigger user; select 1`);
    await service.routine();
    assert.deepEqual([liens(), ia.appels, lecturesDe(scan)], [2, 1, 1], 'le lendemain : repris, sans relire');
  }));

  await verifier('191 un droit manquant sur scan_du_oui_a_lire n\'éteint pas la lecture : code clair au journal, les autres factures sont lues, le PDF du « Oui » attend ; droit rendu, il est lu', () => oui191('esp-ouid', async ({ rattacher }) => {
    const { saisie, scan } = await rattacher('OUI-6');
    const dits = () => journal.filter((e) => e.code === 'oui_droit_manquant').length;
    admin('revoke execute on function public.scan_du_oui_a_lire(uuid) from robot_lecture; select 1');
    try {
      ia.reponse = reponseRf('OUI-7', true, L1);
      const autre = nouveauScan();
      const n = dits();
      const bilan = await service.routine();
      assert.equal(bilan.lus, 1, JSON.stringify(bilan));
      assert.deepEqual([lecturesDe(autre.id), lecturesDe(scan)], [1, 0]);
      assert.ok(dits() > n, 'le journal nomme le droit manquant');
      const etat = await service.executer(ECRAN, { action: lc.ACTION ?? 'achats_lancer_lecture_courrier', etat: true });
      assert.deepEqual(etat.en_attente, []);
      // Le bouton de l'écran, sur la saisie elle-même : le scan passe par scanDuOui, sans erreur brute ni lecture.
      ia.appels = 0;
      assert.equal((await service.executer(ECRAN, { action: lc.ACTION ?? 'achats_lancer_lecture_courrier', fiche_id: saisie })).ok, true);
      assert.deepEqual([ia.appels, lecturesDe(scan), lignesDe(saisie)], [0, 0, 0]);
    } finally { admin('grant execute on function public.scan_du_oui_a_lire(uuid) to robot_lecture; select 1'); }
    // Pendant la panne, ce scan a été traité comme celui de toute facture décidée (un essai sans IA, 069) : droit rendu, il est lu à l'essai suivant, passé le délai habituel.
    assert.equal(commencees(scan), 1);
    admin(`alter table public.factures_lectures_courrier disable trigger user; update public.factures_lectures_courrier set le = le - interval '1 day' where scan_id = '${scan}'; alter table public.factures_lectures_courrier enable trigger user; select 1`);
    ia.reponse = reponseRf('OUI-6', true, L1);
    await service.routine();
    assert.deepEqual([lecturesDe(scan), lignesDe(saisie), ia.appels], [1, 2, 1], 'droit rendu : lu');
  }));

  // ————— 198 (brief R9d) : après « Ce sont deux factures différentes », la routine ne relit jamais le scan caché ; la saisie n'a plus de numéro (preuve 2).
  // 250 (décision du 29/12/2026) : entre le « Oui » et ce clic, la saisie porte le numéro du PDF, qu'elle compte ou non. (Avant : celle qui compte restait sans numéro.)
  await verifier('R9d-L1 « deux factures différentes » : la saisie qui compte porte le numéro du PDF, puis le perd au clic et garde son seul SIREN ; la routine ne relit pas le scan caché (lu ou pas encore lu avant le clic), sans appel payé', () => oui191('esp-r9d', async ({ rattacher, personne }) => {
    const cles = (id) => admin(`select coalesce(numero_normalise, '-') || ' ' || coalesce(fournisseur_siren, '-') from public.factures_identite where id = '${id}'`);
    const defaire = (x) => JSON.parse(personne(`select public.factures_defaire_meme('${x.saisie}', '${x.recue.fiche}')`));
    const sirenAttendu = '- 123456782';   // preuve 2 : numéro vide, et le seul SIREN du fournisseur
    // Lu avant le clic : lignes posées, puis archivées ; la routine ne les repose pas.
    const x = await rattacher('R9D-1');
    assert.deepEqual([cles(x.saisie), cles(x.recue.fiche)], ['R9D-1 123456782', '- 123456782'], '250 : dès le « Oui », la saisie a le numéro, la reçue ne l\'a plus');
    ia.appels = 0;
    await service.routine();
    assert.deepEqual([ia.appels, lignesDe(x.saisie)], [1, 2], 'le PDF du « Oui » est lu');
    assert.equal(cles(x.saisie), 'R9D-1 123456782', `saisie qui compte, après lecture : ${cles(x.saisie)}`);
    assert.equal(defaire(x).lignes_archivees, 2);
    assert.equal(cles(x.recue.fiche), 'R9D-1 123456782', 'la facture reçue reprend son numéro');
    assert.equal(cles(x.saisie), sirenAttendu, `après le clic : ${cles(x.saisie)}`);
    ia.appels = 0;
    await service.routine();
    assert.deepEqual([ia.appels, lecturesDe(x.scan), nb(`select count(*) from public.lignes_facture_lues where facture_id = '${x.saisie}' and archive_le is null`)], [0, 1, 0], 'scan caché : ni relu, ni lignes reposées');
    // Pas encore lu au moment du clic : la routine ne le lira pas. Autre espace : la facture reçue ci-dessus compte désormais, au même montant.
  }));
  await verifier('R9d-L1 « deux factures différentes » avant la lecture : la routine ne liste plus le scan caché ; saisie « à traiter » : le numéro du PDF, puis aucune clé après le clic', () => oui191('esp-r9e', async ({ rattacher, personne }) => {
    const cles = (id) => admin(`select coalesce(numero_normalise, '-') || ' ' || coalesce(fournisseur_siren, '-') from public.factures_identite where id = '${id}'`);
    const defaire = (x) => JSON.parse(personne(`select public.factures_defaire_meme('${x.saisie}', '${x.recue.fiche}')`));
    const y = await rattacher('R9D-2');
    assert.equal(defaire(y).ok, true);
    ia.appels = 0;
    await service.routine();
    assert.deepEqual([ia.appels, lecturesDe(y.scan)], [0, 0], 'scan caché jamais lu : la routine ne le liste plus');
    // Saisie « à traiter » (deux agences) pendant la lecture : 250, elle porte aussi le numéro du PDF.
    personne(`select agence_id from public.creer_agence_et_fournisseur(null, '123456782', 'Fournisseur Fond SARL', 'Agence deux', null, 'jerome@exemple.test')`);
    const four = personne(`select fournisseur_id from public.factures_identite where id = '${y.saisie}'`);
    const m = personne(`select public.factures_saisir_main('${four}', 120, date '2026-12-02', null, 90) ->> 'facture_id'`);
    ia.reponse = reponseRf('R9D-3', true, L1);
    const recue = nouveauScan();
    await service.routine();
    assert.equal(JSON.parse(personne(`select public.factures_confirmer_meme('${m}', '${recue.fiche}')`)).compte, false, 'à traiter : agence à choisir');
    assert.equal(cles(m), 'R9D-3 123456782', `250 : dès le « Oui » : ${cles(m)}`);
    const scan = personne(`select scan_id from public.factures_meme_confirmes where manuelle_id = '${m}'`);
    fichiers.set(`reserve-essai/factures/${personne(`select fichier_path from public.factures_scans where id = '${scan}'`)}`, PDF_TEXTE);
    await service.routine();
    assert.equal(cles(m), 'R9D-3 123456782', `saisie à traiter, après lecture : ${cles(m)}`);
    assert.equal(defaire({ saisie: m, recue }).ok, true);
    assert.equal(cles(m), '- -', `saisie à traiter, après le clic : ${cles(m)}`);   // elle ne compte pas : aucune clé
    ia.appels = 0;
    assert.equal((await service.routine()).rien, true, 'rien à relire');
    assert.equal(ia.appels, 0);
  }));

  await verifier('R9d-1 (C9) les contrôles de la facture reçue (controlerFacture, par l\'assistant) sont les mêmes avant le « Oui » et après le clic ; la saisie ne la désigne plus', () => oui191('esp-r9f', async ({ personne }) => {
    const as = await import(pathToFileURL(path.join(RACINE_DEPOT, 'functions/src/base/assistant-achats.js')));
    const assistant = as.creerAssistantAchats({ lireConfiguration: configuration, ouvrirConnexion: ouvrir, estCompteAutorise: async () => true, lireConnexion: async () => ({}),
      lireAdresseN8n: async () => 'https://n8n.exemple.test', reseau: async () => { throw new Error('aucun réseau'); }, journal: () => {} });
    const lire = (factureId) => assistant.lireFacture({ email: 'jerome@exemple.test', voie: 'assistant_claude', factureId });
    const four = personne('select fournisseur_id from public.etablissements_fournisseur order by cree_le limit 1');
    const m = personne(`select public.factures_saisir_main('${four}', 120, date '2026-11-20', null, 90) ->> 'facture_id'`);
    ia.reponse = reponseRf('R9D-C9', true, L1);
    const recue = nouveauScan();
    await service.routine();
    const avant = await lire(recue.fiche);
    assert.ok(avant.controles.length >= 5, 'les contrôles sont bien calculés');
    assert.equal(JSON.parse(personne(`select public.factures_confirmer_meme('${m}', '${recue.fiche}')`)).ok, true);
    const scan = personne(`select scan_id from public.factures_meme_confirmes where manuelle_id = '${m}'`);
    fichiers.set(`reserve-essai/factures/${personne(`select fichier_path from public.factures_scans where id = '${scan}'`)}`, PDF_TEXTE);
    await service.routine();
    assert.equal(lignesDe(m), 2, 'les lignes du PDF sont sur la saisie');
    assert.equal(JSON.parse(personne(`select public.factures_defaire_meme('${m}', '${recue.fiche}')`)).ok, true);
    const apres = await lire(recue.fiche);
    assert.deepEqual([apres.controles, apres.synthese, apres.alertes], [avant.controles, avant.synthese, avant.alertes]);
    assert.equal((await lire(m)).controles.some((c) => c.autreFactureId === recue.fiche), false, 'la saisie n\'a aucun point qui désigne la facture reçue');
  }));

  // ————— 194 (brief R13) : « Joindre le PDF » à une saisie à la main qui compte, lu par la VRAIE routine. 151 (rejouée plus haut) retire la branche du cadenas : 194 est rejouée.
  { const x = psql('plan', ['-f', path.join(RACINE_DEPOT, 'outils/base/migrations/194_joindre_pdf_facture_main.sql')]); if (x.status) throw new Error(x.stderr); }
  const joindre194 = (personne, jour) => {
    const four = personne(`select fournisseur_id from public.etablissements_fournisseur order by cree_le desc, id limit 1`);
    const saisie = personne(`select public.factures_saisir_main('${four}', 120, date '2026-11-${jour}', null, 100) ->> 'facture_id'`);
    assert.equal(personne(`select public.factures_compter('${saisie}', (select id from public.etablissements_fournisseur where fournisseur_id = '${four}'), 'jerome@exemple.test') ->> 'comptee'`), 'true');
    const ref = `${saisie}/${randomUUID()}`;
    fichiers.set(`reserve-essai/factures/courrier/${ref}`, PDF_TEXTE);
    const r = JSON.parse(personne(`select public.factures_joindre_pdf('${saisie}', '${ref}', 'facture.pdf')`));
    assert.deepEqual([r.ok, r.compte, r.lecture], [true, true, 'en_attente']);
    return { saisie, scan: personne(`select scan_id from public.factures_pdf_joints where facture_id = '${saisie}'`) };
  };

  await verifier('R13-L1 le PDF joint à une saisie qui compte est lu une fois : lignes et liens posés, décision et montant saisis intacts ; une seconde passe n\'écrit ni ne paie rien ; une autre facture décidée n\'est pas lue', () => oui191('esp-r13', async ({ personne }) => {
    const { saisie, scan } = joindre194(personne, 11);
    const decision = () => admin(`select string_agg(to_jsonb(d)::text, ',' order by rang) from public.factures_decisions d where facture_id = '${saisie}'`);
    const avant = decision();
    const autre = nouveauScan();
    insererAncienne(autre.id, 1, 5000);
    personne(`insert into public.factures_decisions (facture_id, decision, decide_par, decide_par_id, motif_refus) values ('${autre.fiche}', 'refuser', 'jerome@exemple.test', gen_random_uuid(), 'essai')`);
    ia.reponse = reponseRf('R13-1', true, L1);
    ia.appels = 0;
    const etat = await service.executer(ECRAN, { action: lc.ACTION ?? 'achats_lancer_lecture_courrier', etat: true });
    assert.deepEqual(etat.en_attente, [saisie], 'l\'écran sait que ce PDF attend sa lecture');
    const bilan = await service.routine();
    assert.deepEqual([bilan.lus, ia.appels], [1, 1], JSON.stringify(bilan));
    assert.deepEqual([lecturesDe(scan), lecturesDe(autre.id), lignesDe(saisie), coutsDe(saisie)], [1, 0, 2, 1]);
    assert.equal(nb(`select count(*) from public.lignes_facture_articles la join public.lignes_facture_lues l on l.id = la.ligne_id where l.facture_id = '${saisie}' and la.archive_le is null`), 2);
    assert.equal(decision(), avant);
    assert.equal(personne(`select statut::text || ' ' || montant_ht || ' ' || montant_ttc from public.factures where id = '${saisie}'`), 'acceptee 100.00 120.00');
    const second = await service.routine();
    assert.equal(second.rien, true, JSON.stringify(second));
    assert.deepEqual([ia.appels, lignesDe(saisie), coutsDe(saisie)], [1, 2, 1]);
  }));

  await verifier('R13-L2 le PDF joint illisible : la saisie compte toujours, rien n\'est posé, on ne recommence pas', () => oui191('esp-r13b', async ({ personne }) => {
    const { saisie, scan } = joindre194(personne, 12);
    ia.mode = 'illisible'; ia.appels = 0;
    await service.routine();
    assert.deepEqual([lecturesDe(scan), lignesDe(saisie)], [1, 0]);
    assert.equal(personne(`select statut::text || ' ' || montant_ttc from public.factures where id = '${saisie}'`), 'acceptee 120.00');
    ia.mode = 'ok'; ia.appels = 0;
    assert.equal((await service.routine()).rien, true); assert.equal(ia.appels, 0);
  }));

  await verifier('R13-U4 un PDF joint dont le code sépare deux documents (joint avant le contrôle d\'envoi) : lu par la VRAIE routine, aucune autre fiche', () => oui191('esp-r13c', async ({ personne }) => {
    const { saisie, scan } = joindre194(personne, 13);
    const doc = (numero) => ['SAS MATERIAUX | FOURNISSEUR INVENTE', `RCS VILLE | ${REGLES_FOURNISSEURS[0].sirens[0]} 00011`, `11111 | ${numero} | 30 AVRIL | 2026 | 31/05/26 | 1`, 'Ref.art. | Designation | Quantite | UF | Prix net Montant HT Tva',
      '1001 SAC INVENTE | 1 U | 100,00 | 100,00 | 1', 'TOTAL HT = 100,00 TOTAL HT EC = 0,00', '11111 | (1) TVA | 20.00%x | 100,00= | 20,00 TVA=20,00', `${numero} | 120,00 EUR`];
    fichiers.set(`reserve-essai/factures/${personne(`select fichier_path from public.factures_scans where id = '${scan}'`)}`, Buffer.from(pdf({ rangees: [doc('900000071'), doc('900000072')] })));
    const fiches = () => nb('select count(*) from public.factures_identite');
    const avant = fiches();
    ia.appels = 0;
    const bilan = await service.routine();
    assert.deepEqual([bilan.lus, ia.appels, lecturesDe(scan), fiches() - avant], [1, 0, 1, 0], JSON.stringify(bilan));
    assert.equal(personne(`select statut::text || ' ' || montant_ttc from public.factures where id = '${saisie}'`), 'acceptee 120.00');
    assert.equal(personne(`select extraction -> 'documents_non_saisis' -> 0 ->> 'numero' from public.factures_scans where source_nom = 'lecture:courrier' and left(source_ref, 36) = '${scan}'`), '900000072');
    // L'autre chemin : la saisie est rejetée avant la lecture (facture décidée) ; les documents suivants ne sont pas créés non plus.
    const rejetee = joindre194(personne, 14);
    fichiers.set(`reserve-essai/factures/${personne(`select fichier_path from public.factures_scans where id = '${rejetee.scan}'`)}`, Buffer.from(pdf({ rangees: [doc('900000073'), doc('900000074')] })));
    personne(`select public.rejeter_facture('${rejetee.saisie}', 'erreur', 'Essai du test', null, 'acceptee', 'jerome@exemple.test', null)`);
    const avantRejet = fiches();
    await service.routine();
    assert.deepEqual([ia.appels, fiches() - avantRejet], [0, 0]);
  }));

  // 191 R1 : deux connexions réelles. La seconde ATTEND la première (verrou du fournisseur), et une seule des deux factures compte, dans les deux ordres.
  await verifier('191 R1 saisie à la main et comptage de la facture reçue au même instant, deux connexions, deux ordres : la seconde attend, une seule compte', () => oui191('esp-ouie', async ({ personne }) => {
    const four = personne("select id from public.fournisseurs where siren = '123456782'");
    const agence = personne(`select id from public.etablissements_fournisseur where fournisseur_id = '${four}'`);
    const ouvrirPorte = async () => {
      const c = await pool.connect();
      await c.query('begin'); await c.query('set local role porte');
      await c.query("select set_config('app.espace_id', 'esp-ouie', true), set_config('app.utilisateur', 'jerome@exemple.test', true), set_config('app.par_ou', 'ecran', true)");
      return c;
    };
    const attend = async (c) => { for (let i = 0; i < 100; i += 1) { if (nb(`select count(*) from pg_locks where pid = ${c.processID} and not granted`) > 0) return true; await new Promise((f) => setTimeout(f, 50)); } return false; };
    for (const [ordre, ttc, jour] of [['saisie d\'abord', 240, 21], ['comptage d\'abord', 360, 22]]) {
      // La facture reçue ne dit pas son SIREN : seule son agence, choisie au comptage, dit le fournisseur. Sans verrou, chaque transaction ignorerait l'autre et les DEUX compteraient.
      const ht = ttc / 1.2;
      ia.reponse = JSON.stringify({ ...JSON.parse(reponseRf(`R1-${ttc}`, false, [{ designation: 'Tube (inventé)', quantite: 1, unite: 'u', prix_unitaire_ht: ht, total_ht: ht }], { nom: 'Nom jamais vu' })), total_ht: ht, total_tva: ttc - ht, total_ttc: ttc });
      const recue = nouveauScan();
      await service.routine();
      assert.equal(Number(personne(`select montant_ttc from public.factures where id = '${recue.fiche}'`)), ttc);
      const un = await ouvrirPorte(); const deux = await ouvrirPorte();
      try {
        const saisir = async (c) => {   // 196 : la saisie puis, comme le serveur, son comptage dans la même transaction
          const r = (await c.query('select public.factures_saisir_main($1, $2, $3::date, null, $4) as r', [four, ttc, `2026-11-${jour}`, ttc / 1.2])).rows[0].r;
          if (r.raison !== 'controles_a_passer') return r;
          const k = (await c.query('select public.factures_compter($1, $2, $3) as r', [r.facture_id, agence, 'jerome@exemple.test'])).rows[0].r;
          return { ...r, compte: k.comptee };
        };
        const compter = (c) => c.query('select public.factures_compter($1, $2, $3) as r', [recue.fiche, agence, 'jerome@exemple.test']).then((x) => x.rows[0].r);
        const [premier, second] = ordre.startsWith('saisie') ? [saisir, compter] : [compter, saisir];
        const r1 = await premier(un);
        let fini = false;
        const p2 = second(deux).then((x) => { fini = true; return x; });
        p2.catch(() => {});
        assert.equal(await attend(deux), true, `${ordre} : la seconde attend`);
        assert.equal(fini, false);
        await un.query('commit');
        const r2 = await p2;
        await deux.query('commit');
        const [s, k] = ordre.startsWith('saisie') ? [r1, r2] : [r2, r1];
        const comptent = personne(`select count(*) from public.factures where montant_ttc = ${ttc} and statut = 'acceptee'`);
        assert.equal(Number(comptent), 1, `${ordre} : une seule compte`);
        const saisieDabord = ordre.startsWith('saisie');
        assert.deepEqual([s.compte, k.comptee, (saisieDabord ? k : s).raison], [saisieDabord, !saisieDabord, 'meme_facture_a_trancher'], `${ordre} : ${JSON.stringify([s, k])}`);
      } finally { for (const c of [un, deux]) { await c.query('rollback').catch(() => {}); await c.query('reset role').catch(() => {}); c.release(true); } }
    }
  }));

  // ————— 196 (brief A4) : le VRAI serveur (porte des Achats + contexte de l'assistant, comme index.js). Le « Non » doit éteindre « Doublon » AU COMPTAGE aussi (relecture de la PR 1484).
  await verifier('196 après « Non, ce sont deux factures », par le vrai serveur : la saisie compte dans la même transaction, et la facture reçue sans numéro n\'a plus de « Doublon »', () => oui191('esp-oui196', async ({ personne }) => {
    const aa = await import(pathToFileURL(path.join(RACINE_DEPOT, 'functions/src/base/assistant-achats.js')));
    const acces = { lireConfiguration: configuration, ouvrirConnexion: ouvrir, estCompteAutorise: async () => true, journal: (e) => journal.push(e) };
    const assistant = aa.creerAssistantAchats({ ...acces, lireConnexion: async () => null, lireAdresseN8n: async () => '' });
    const portes = ab.creerServiceAchatsBase({ ...acces, controlesFacture: { contexte: (...a) => assistant.contexteComptage(...a), lireIdentite: async () => null } });
    const ecran = (demande) => portes.executer({ voie: 'navigateur', email: 'jerome@exemple.test' }, demande);
    const four = personne("select id from public.fournisseurs where siren = '123456782'");
    const agence = personne(`select id from public.etablissements_fournisseur where fournisseur_id = '${four}'`);
    ia.reponse = reponseRf(null, true, L1);   // la facture reçue : sans numéro, 120 € TTC, le 15/11
    const recue = nouveauScan();
    await service.routine();
    const saisie = await ecran({ action: 'saisir_facture_main', fournisseur_id: four, montant_ttc: 120, montant_ht: 100, date_facture: '2026-11-15' });
    assert.equal(saisie.raison, 'meme_facture_a_trancher', JSON.stringify(saisie));
    const non = await ecran({ action: 'refuser_meme_facture', manuelle_id: saisie.facture_id, autre_id: recue.fiche });
    assert.deepEqual([non.compte, non.raison], [true, null], JSON.stringify(non));
    assert.equal(personne(`select public.statut_de_facture('${saisie.facture_id}')`), 'acceptee');
    const r = await ecran({ action: 'choisir_agence_facture', facture_id: recue.fiche, agence_id: agence });
    assert.ok([null, 'controles'].includes(r.raison), `les contrôles ont tourné : ${JSON.stringify(r)}`);
    assert.deepEqual((r.points ?? []).filter((p) => p.code === 'doublon'), [], JSON.stringify(r));
  }));

  await verifier('7b.11 la connexion revient propre après la lecture', async () => {
    const c = await pool.connect();
    try { const x = (await c.query("select current_user as u, coalesce(current_setting('app.espace_id', true), '') as e")).rows[0]; assert.deepEqual(x, { u: 'porte_fn', e: '' }); } finally { c.release(); }
  });

  await pool.end();
  await pool139.end();
} catch (e) {
  echecs += 1;
  console.error(`ÉCHEC de préparation : ${e.stack ?? e.message}`);
} finally {
  jetable.ranger();
}
console.log(echecs ? `\n${echecs} échec(s).` : '\nTout est vert.');
process.exit(echecs ? 1 : 0);
