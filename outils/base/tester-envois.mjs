#!/usr/bin/env node
// « Envoyer les achats » (L5-A) : le VRAI service (functions/src/base/tiers-envoi.js) devant un PostgreSQL 17 JETABLE où les migrations sont installées, avec le connecteur FACTICE.
// Aucun appel à un logiciel de chantier. Lancé à part, comme tester-porte.mjs : node outils/base/tester-envois.mjs (`npm ci` dans functions/).
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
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
const jetable = baseJetable.creer('pv-', { bin: BIN });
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
  faire('plan', ['-f', path.join(ICI, 'scripts', '209-decor-essai.sql')]);
  faire('plan', ['-c', 'create role porte_fn login noinherit in role porte, robot_tiers, robot_comptage']);
  const sql = (texte) => faire('plan', ['-t', '-A', '-c', `set app.espace_id = 'espace-a'; ${texte}`]);
  // Base jetable seulement : vieillir des lignes (les délais de 5 et 10 minutes).
  const vieillir = (table, minutes) => sql(`alter table public.${table} disable trigger user; update public.${table} set quand = quand - interval '${minutes} minutes'; alter table public.${table} enable trigger user;`);

  const require = createRequire(path.join(RACINE, 'functions/package.json'));
  const pg = require('pg');
  const de = (f) => import(pathToFileURL(path.join(RACINE, f)));
  const { creerTypes } = await de('functions/src/pilotage/postgres.js');
  const pb = await de('functions/src/base/porte-base.js');
  const { creerServiceEnvois } = await de('functions/src/base/tiers-envoi.js');
  const { creerConnecteurFactice } = await de('functions/src/base/connecteurs/envoi-factice.js');
  const pool = new pg.Pool({ host: racine, port, user: 'porte_fn', database: 'plan', max: 2, types: creerTypes(pg.types) });
  const ouvrir = async () => { const c = await pool.connect(); return { interroger: (s, v) => (v?.length ? c.query(s, v) : c.query(s)), liberer: (x) => c.release(x ? true : undefined) }; };
  const configuration = async () => pb.validerConfiguration(JSON.stringify({ instance: 'projet-essai:europe-west9:base', base: 'plan', utilisateur: 'porte_fn', mot_de_passe: 'x', espace: 'espace-a', bucket: 'reserve-essai', cle_liens: 'k'.repeat(48), origines: [] }));

  let jeu = {};
  const factice = creerConnecteurFactice({ scenario: (numero) => jeu[numero] ?? 'accepte' });
  let avance = 0;
  const fabriquer = (o = {}) => creerServiceEnvois({ lireConfiguration: configuration, ouvrirConnexion: ouvrir, lireModulesActifs: async () => ['rentabilite'],
    estCompteAutorise: async () => true, comptesTitulaires: async () => ['alice@exemple.test'], connecteurs: { factice }, maintenant: () => Date.now() + avance, ...o });
  const service = fabriquer();
  const moi = { voie: 'navigateur', email: 'alice@exemple.test' };
  const appeler = (action, corps = {}, qui = moi, s = service) => s.executer(qui, { action, ...corps });
  const refuse = async (promesse, code) => { await assert.rejects(promesse, (e) => { assert.equal(e.code, code, e.message); return true; }); };

  await essai('L5-23 sans connecteur : « pas branché », aucune écriture possible', async () => {
    const vide = fabriquer({ connecteurs: {} });
    const lu = await appeler('envois_lire', {}, moi, vide);
    assert.equal(lu.mode, 'autonome');
    await refuse(appeler('envois_recapitulatif', { parts: [] }, moi, vide), 'pas_branche');
  });
  await essai('L5-21 mode autonome : rien à lire, aucun envoi', async () => { assert.deepEqual(await appeler('envois_lire'), { mode: 'autonome' }); });
  sql("set app.utilisateur = 'alice@exemple.test'; set app.par_ou = 'ecran'; select public.regler_mode_rentabilite('relie', current_date - 1, 'alice@exemple.test')");

  await essai('date de départ : réservée au titulaire ; sans elle rien n’est proposé', async () => {
    assert.deepEqual((await appeler('envois_lire')).parts, []);
    await refuse(appeler('envois_regler_depart', { depuis_le: '2026-01-01' }, { voie: 'navigateur', email: 'bob@exemple.test' }), 'depart_reserve');
    await appeler('envois_regler_depart', { depuis_le: new Date(Date.now() - 30 * 86400000).toISOString().slice(0, 10) });
    assert.equal((await appeler('envois_lire')).peut_regler, true);
  });
  await refuse(appeler('envois_lire', {}, { voie: 'assistant', email: 'alice@exemple.test' }), 'voie_refusee');

  const partsDe = async (numero) => (await appeler('envois_lire')).parts.filter((p) => p.numero === numero).map((p) => ({ objet_id: p.objet_id, cle: p.cle }));
  const envoyer = async (parts, s = service) => {
    const recap = await appeler('envois_recapitulatif', { parts }, moi, s);
    return appeler('envois_lancer', { parts, empreinte: recap.empreinte, mots: recap.mots }, moi, s);
  };
  const dernier = async (numero) => (await appeler('envois_historique')).envois.filter((e) => e.numero === numero)[0];

  await essai('L5-01/02 la liste : les parts envoyables, et ce qui n’est pas proposé avec sa raison', async () => {
    const lu = await appeler('envois_lire');
    assert.equal(lu.parts.filter((p) => p.numero === 'F-1').length, 3);
    const raisons = Object.fromEntries(lu.pas_proposees.map((p) => [p.numero, p.raison]));
    assert.equal(raisons['F-3'], 'chantier_non_relie');
    assert.equal(raisons['F-4'], 'categorie');
    assert.equal(raisons['F-5'], 'controles');
    assert.ok(!lu.parts.some((p) => p.numero === 'F-VIEUX') && !raisons['F-VIEUX']);
  });
  await essai('249 la tâche choisie sur la facture part avec ses lignes, et se relit', async () => {
    sql(`set role robot_tiers; set app.utilisateur = 'robot:tiers'; set app.par_ou = 'robot:tiers';
      do $$ declare v_lot uuid; begin
        perform public.tiers_entrer_copie();
        v_lot := public.tiers_commencer_echange('factice', 'copie_nuit', 'nuit');
        perform public.tiers_ranger_objets(v_lot, 'taches', 'c-a', '[{"ref":"t1","chantier_ref":"c-a","nom":"Pose"}]'::jsonb, true);
        perform public.tiers_finir_echange(v_lot, 'reussi');
      end $$;`);
    const facture = (await appeler('envois_lire')).parts.find((p) => p.numero === 'F-1').objet_id;
    sql(`set role porte; set app.utilisateur = 'alice@exemple.test'; set app.par_ou = 'ecran'; select public.affecter_tache('${facture}', 'facture', null, null, null, 'tache', 't1', null, 'alice@exemple.test')`);
    assert.ok((await appeler('envois_lire')).parts.some((p) => p.numero === 'F-1' && p.tache_nom === 'Pose'));
  });
  await essai('L5-03 le récapitulatif n’écrit rien ; empreinte ou mots différents : refus, aucun appel', async () => {
    const parts = await partsDe('F-2');
    const recap = await appeler('envois_recapitulatif', { parts });
    assert.equal(recap.mots, 'Oui, envoyer cette ligne');
    assert.equal(recap.factures[0].numero, 'F-2');
    await refuse(appeler('envois_lancer', { parts, empreinte: 'autre' }), 'contenu_change');
    await refuse(appeler('envois_lancer', { parts, empreinte: recap.empreinte, mots: 'Oui, envoyer tout' }), 'contenu_change');
    assert.equal(sql('select count(*) from public.envois_lots'), '0');
    assert.equal(factice.ecritures.length, 0);
  });
  await essai('L5-04/10 envoi partiel puis le reste : F-1 puis F-1-2, une écriture par envoi, mots avec compte et jour', async () => {
    const parts = await partsDe('F-1');
    await envoyer(parts.slice(0, 2));
    let e = await dernier('F-1');
    assert.equal(e.etat, 'envoye_verifie');
    assert.ok(factice.ecritures.at(-1).charge.lignes.some((l) => l.tache === 't1'));
    assert.ok(e.parts.some((p) => p.tache_nom === 'Pose'));
    assert.match(factice.ecritures.at(-1).confirmation, /^Oui, envoyer ces 2 lignes \(alice@exemple\.test, le \d{4}-\d{2}-\d{2}\)$/);
    await envoyer(await partsDe('F-1'));
    e = await dernier('F-1');
    assert.equal(e.numero_envoye, 'F-1-2');
    assert.equal(factice.ecritures.length, 2);
  });
  await essai('L5-06/11 refusé : la phrase traduite, la facture revient, même numéro au réessai', async () => {
    jeu = { 'F-2': 'refuse' };
    const { lot_id } = await envoyer(await partsDe('F-2'));
    const etat = await appeler('envois_etat', { lot_id });
    assert.equal(etat.envois[0].etat, 'refuse');
    assert.match(etat.envois[0].message, /terminé/);
    assert.equal(etat.termine, true);
    assert.equal((await partsDe('F-2')).length, 1);
    assert.equal(sql("select resultat || ':' || raison from public.v_tiers_echanges where genre = 'envoi' order by ordre desc limit 1"), 'partiel:refus_du_logiciel');
  });
  await essai('L5-07/08/09/12 trouvé différent, sans réponse, introuvable : à vérifier, jamais renvoyé seul', async () => {
    jeu = { 'F-2': 'autre_montant', 'F-6': 'relecture_muette', 'F-7': 'introuvable' };
    const avant = factice.ecritures.length;
    const { lot_id } = await envoyer([...await partsDe('F-2'), ...await partsDe('F-6'), ...await partsDe('F-7')]);
    const par = Object.fromEntries((await appeler('envois_etat', { lot_id })).envois.map((e) => [e.numero, e]));
    assert.equal(factice.ecritures.length, avant + 3);
    assert.equal(par['F-2'].etat, 'a_verifier');
    assert.match(par['F-2'].ecart, /Montant : attendu 150,00 €, trouvé 60,00 €/);
    assert.equal(par['F-6'].sans_reponse, true);
    assert.equal(par['F-7'].introuvable, true);
    assert.equal(par['F-7'].reessayable, false);
    assert.equal((await partsDe('F-2')).length, 0);
    await refuse(appeler('envois_recapitulatif', { remplace: par['F-7'].envoi_id }).then((r) => appeler('envois_lancer', { remplace: par['F-7'].envoi_id, empreinte: r.empreinte, mots: r.mots })), 'reessai_refuse');
    assert.equal(factice.ecritures.length, avant + 3);
    // Vérifier de nouveau : relecture seule.
    jeu = {};
    const v = await appeler('envois_verifier', { envoi_id: par['F-2'].envoi_id });
    assert.equal(v.envoi.etat, 'envoye_verifie');
    assert.equal(factice.ecritures.length, avant + 3);
  });
  await essai('L5-33 réessayer : seulement après deux relectures à 5 minutes, mêmes parts, même numéro', async () => {
    jeu = { 'F-7': 'introuvable' };
    const e = await dernier('F-7');
    vieillir('envois_evenements', 6);
    await appeler('envois_verifier', { envoi_id: e.envoi_id });
    assert.equal((await dernier('F-7')).reessayable, true);
    jeu = {};
    // 249 : une tâche choisie APRÈS le premier envoi : le réessai part avec celle du moment (sans quoi « Les achats ont changé » en boucle).
    sql(`set role porte; set app.utilisateur = 'alice@exemple.test'; set app.par_ou = 'ecran'; select public.affecter_tache('${e.objet_id}', 'facture', null, null, null, 'tache', 't1', null, 'alice@exemple.test')`);
    const recap = await appeler('envois_recapitulatif', { remplace: e.envoi_id });
    assert.ok(recap.factures[0].parts.every((p) => p.tache_nom === 'Pose'));
    await appeler('envois_lancer', { remplace: e.envoi_id, empreinte: recap.empreinte, mots: recap.mots });
    const apres = await dernier('F-7');
    assert.equal(apres.etat, 'envoye_verifie');
    assert.equal(apres.numero_envoye, 'F-7');
    assert.ok(apres.parts.every((p) => p.tache_nom === 'Pose'));
    assert.ok(factice.ecritures.at(-1).charge.lignes.every((l) => l.tache === 't1'));
  });
  await essai('L5-19 sans réponse à l’écriture : la relecture tranche (créé = envoyé ; rien = introuvable)', async () => {
    // Des factures neuves pour ce cas.
    faire('plan', ['-f', path.join(ICI, 'scripts', '209-decor-essai-suite.sql')]);
    jeu = { 'F-8': 'ecrit_sans_repondre', 'F-9': 'sans_reponse' };
    await envoyer([...await partsDe('F-8'), ...await partsDe('F-9')]);
    assert.equal((await dernier('F-8')).etat, 'envoye_verifie');
    assert.equal((await dernier('F-9')).introuvable, true);
  });
  await essai('Stock : la part sans chantier part avec les autres, sous le nom « Stock », et se relit', async () => {
    jeu = {};
    // 221 : le chantier est relié, son nom est celui du logiciel de chantier.
    const lues = (await appeler('envois_lire')).parts.filter((p) => p.numero === 'F-13');
    assert.deepEqual(lues.map((p) => [p.cible_nom, p.cible_id === null]).sort(), [['Là-bas A', false], ['Stock', true]]);
    const parts = lues.map((p) => ({ objet_id: p.objet_id, cle: p.cle }));
    const recap = await appeler('envois_recapitulatif', { parts });
    assert.equal(recap.mots, 'Oui, envoyer ces 2 lignes');
    assert.equal(recap.total_ht, 470);
    await envoyer(parts);
    const e = await dernier('F-13');
    assert.equal(e.etat, 'envoye_verifie');
    assert.deepEqual(e.parts.map((p) => p.cible_nom).sort(), ['Là-bas A', 'Stock']);
    assert.deepEqual(factice.ecritures.at(-1).charge.lignes.map((l) => l.chantier).sort(), ['c-a', null]);
  });
  await essai('L5-28 deux clics en même temps : un seul lot, une seule écriture', async () => {
    jeu = {};
    const parts = await partsDe('F-10');
    const recap = await appeler('envois_recapitulatif', { parts });
    const avant = factice.ecritures.length;
    const corps = { parts, empreinte: recap.empreinte, mots: recap.mots };
    const r2 = await Promise.allSettled([appeler('envois_lancer', corps), appeler('envois_lancer', corps)]);
    assert.equal(r2.filter((x) => x.status === 'fulfilled').length, 1, JSON.stringify(r2.map((x) => x.reason?.code)));
    assert.equal(factice.ecritures.length, avant + 1);
  });
  await essai('L5-31 temps épuisé : ce qui n’a pas commencé est « pas partie » tout de suite', async () => {
    const lent = fabriquer({ budgetMs: 100_000, maintenant: () => Date.now() + avance, attendre: async () => {} });
    const parts = [...await partsDe('F-11'), ...await partsDe('F-12')];
    const origine = factice.ecrire;
    factice.ecrire = async (...a) => { avance += 60_000; return origine(...a); };
    const { lot_id } = await envoyer(parts, lent);
    factice.ecrire = origine;
    const etats = (await appeler('envois_etat', { lot_id })).envois.map((e) => e.etat).sort();
    assert.deepEqual(etats, ['envoye_verifie', 'non_parti']);
    avance = 0;
  });
  await essai('L5-32 un échange par envoi et par relecture, avec la personne ; aucun montant ni nom dans le détail', async () => {
    assert.equal(sql("select count(*) from public.v_tiers_echanges where genre in ('envoi', 'verification') and (lance_par <> 'personne' or qui <> 'alice@exemple.test' or resultat = 'en_cours')"), '0');
    assert.equal(sql("select count(*) from public.v_tiers_echanges where detail::text ~ '(Fournisseur|Chantier|montant)'"), '0');
  });
  await essai('panne après « appel lancé » : le lot continue, la facture touchée reste « à vérifier » ou est relue, rien n’est écrit deux fois', async () => {
    jeu = {};
    let casse = true;
    const panne = fabriquer({ ouvrirConnexion: async (c) => {
      const cx = await ouvrir(c);
      return { liberer: cx.liberer, interroger: (s, v) => {
        if (casse && s.includes('tiers_finir_echange')) { casse = false; return Promise.reject(new Error('panne')); }
        return cx.interroger(s, v);
      } };
    } });
    const parts = [...await partsDe('F-14'), ...await partsDe('F-15')];
    const avant = factice.ecritures.length;
    const { lot_id } = await envoyer(parts, panne);
    assert.equal(factice.ecritures.length, avant + 2);
    assert.deepEqual((await appeler('envois_etat', { lot_id })).envois.map((e) => e.etat), ['envoye_verifie', 'envoye_verifie']);
  });
  await essai('L5-B le vrai connecteur, devant un faux logiciel : verrou du renouvellement, charge, relecture, historique', async () => {
    const { creerBranchementEnvoi } = await de('functions/src/base/tiers-envoi-branchement.js');
    let secret = JSON.stringify({ connecteur: 'chantier_mcp', adresse: 'https://logiciel.exemple.test/mcp', client_id: 'appli', renouvellement: 'r0' });
    const achats = new Map();
    const json = (c) => new Response(JSON.stringify(c), { headers: { 'content-type': 'application/json' } });
    const fetchImpl = async (url, o = {}) => {
      const u = new URL(url);
      if (u.pathname.startsWith('/.well-known')) return json({ authorization_endpoint: `${u.origin}/a`, token_endpoint: `${u.origin}/t`, registration_endpoint: `${u.origin}/r` });
      if (u.pathname === '/t') return json({ access_token: 'acces', refresh_token: 'r1', expires_in: 3600 });
      const m = JSON.parse(o.body);
      if (!m.id) return new Response('', { status: 202 });
      if (m.method === 'initialize') return json({ jsonrpc: '2.0', id: m.id, result: {} });
      const { name, arguments: x } = m.params;
      let r;
      if (name === 'import-facture') {
        const crees = x.lignes.filter((l) => l.chantier).map((l) => {
          const id = `a${achats.size + 1}`;
          achats.set(id, { achat_affecte_id: id, chantier_id: l.chantier, tache_id: l.tache ?? null, prix_total: l.montant, categorie: l.categorie, id_facture: x.numero_facture });
          return { achat_affecte_id: id };
        });
        r = { error: null, achats_affectes: crees, entrees_stock: x.lignes.filter((l) => l.stock).map(() => ({})), ecart_facture: null };
      } else r = { achat_affecte: achats.get(x.achat_affecte) };
      return json({ jsonrpc: '2.0', id: m.id, result: { structuredContent: r } });
    };
    const reel = fabriquer({ connecteurs: {}, branchement: creerBranchementEnvoi({ lireSecret: async () => secret, ecrireSecret: async (_n, v) => { secret = v; }, adresseRetour: async () => 'https://nous.exemple.test/retour', fetchImpl }) });
    assert.deepEqual(await appeler('envois_connexion', {}, moi, reel), { reglee: true, connectee: true, peut_connecter: true });
    await refuse(appeler('envois_connecter', {}, { voie: 'navigateur', email: 'bob@exemple.test' }, reel), 'connexion_reservee');
    const lu = await appeler('envois_lire', {}, moi, reel);
    assert.ok(lu.parts.length, `aucune part restante : ${JSON.stringify(lu.pas_proposees)}`);
    const parts = lu.parts.filter((p) => p.objet_id === lu.parts[0].objet_id).map((p) => ({ objet_id: p.objet_id, cle: p.cle }));
    const { lot_id } = await envoyer(parts, reel);
    const etat = await appeler('envois_etat', { lot_id }, moi, reel);
    assert.deepEqual(etat.envois.map((e) => e.etat), ['envoye_verifie'], JSON.stringify(etat.envois));
    assert.equal(JSON.parse(secret).renouvellement, 'r1');
    assert.equal(sql("select count(*) from public.v_tiers_echanges where genre = 'renouvellement' and resultat = 'reussi'"), '1');
  });
  await pool.end();
} finally {
  jetable.ranger();
}
console.log(echecs ? `${echecs} essai(s) en échec` : 'Tout passe.');
process.exit(echecs ? 1 : 0);
