#!/usr/bin/env node
// Essai RÉEL du dépôt des comptes par l'assistant (spec du 28/12/2026) : le VRAI code du serveur (suggestions-comptes-depot.js et la passe suggestions-comptes.js) devant un PostgreSQL 17
// JETABLE (prise locale seulement, dossier temporaire, arrêté à la fin), rôle de la porte. Lancer : node outils/base/tester-depot-comptes.mjs
// Refuse de tourner si une vraie base est configurée. Données INVENTÉES (exemple.test, comptes « 9001xx »). Aucun service d'IA : aucun appel réseau.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath, pathToFileURL } from 'node:url';
import baseJetable from './base-jetable.js';

if (process.env.PGHOST || process.env.PGHOSTADDR || process.env.DATABASE_URL) { console.error('Refus : une vraie base est configurée.'); process.exit(2); }
const RACINE_DEPOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const BIN = process.env.PG_BIN || path.join(os.homedir(), 'Applications/Postgres.app/Contents/Versions/17/bin');
const ENV = { PATH: process.env.PATH || '/usr/bin:/bin', HOME: os.homedir(), TMPDIR: os.tmpdir(), LC_ALL: 'C' };
const lancer = (n, a) => spawnSync(path.join(BIN, n), a, { encoding: 'utf8', env: ENV, maxBuffer: 64 * 1024 * 1024 });
const jetable = baseJetable.creer('dc-', { bin: BIN });
const racine = jetable.dossier;
const D = path.join(racine, 'd');
const port = 55001 + Math.floor(Math.random() * 4900);
let echecs = 0;
const verifier = (nom, fn) => Promise.resolve().then(fn).then(() => console.log(`ok   ${nom}`), (e) => { echecs += 1; console.log(`ÉCHEC ${nom} : ${String(e.message).slice(0, 900)}`); });

let pool = null;
try {
  let r = lancer('initdb', ['-D', D, '-U', 'plan_admin', '--auth=trust', '-E', 'UTF8', '--locale=C', '--no-instructions']);
  if (r.status) throw new Error(r.stderr);
  r = lancer('pg_ctl', ['start', '-D', D, '-w', '-l', path.join(racine, 'log'), '-o', `-k "${racine}" -p ${port} -c listen_addresses='' -c fsync=off`]);
  if (r.status) throw new Error(r.stderr);
  const psql = (base, args) => lancer('psql', ['-X', '-q', '-v', 'ON_ERROR_STOP=1', '-h', racine, '-p', String(port), '-U', 'plan_admin', '-d', base, ...args]);
  const lire = (sql) => { const x = psql('plan', ['-At', '-c', sql]); if (x.status) throw new Error(x.stderr); return x.stdout.trim(); };
  r = psql('postgres', ['-c', 'create database plan']);
  if (r.status) throw new Error(r.stderr);
  const dossier = path.join(RACINE_DEPOT, 'outils/base/migrations');
  for (const f of fs.readdirSync(dossier).filter((x) => x.endsWith('.sql')).sort()) {
    r = psql('plan', ['-f', path.join(dossier, f)]);
    if (r.status) throw new Error(`${f} : ${r.stderr}`);
  }
  r = psql('plan', ['-f', path.join(RACINE_DEPOT, 'outils/base/tests/interrupteur-eteint.inc')]);
  if (r.status) throw new Error(r.stderr);
  r = psql('plan', ['-c', "create role porte_fn login noinherit in role porte, robot_reflets, robot_courrier, robot_lecture; select public.preparer_espace('esp-a');"]);
  if (r.status) throw new Error(r.stderr);

  // Le décor : des comptes avec leur phrase d'aide, un fournisseur, une facture de cinq lignes (dont un code qui porte deux désignations), par les chemins normaux.
  const semis = path.join(racine, 'semis.sql');
  fs.writeFileSync(semis, `
\\ir ${path.join(RACINE_DEPOT, 'outils/base/tests/aides.inc')}
select pg_temp.entrer('esp-a', 'alice@exemple.test');
select set_config('app.par_ou', 'ecran', false);
select public.charger_comptes('[{"numero":"900100","libelle":"LIBELLE-INTERDIT","utile":true,"aide_ia":"Phrase inventée un"},{"numero":"900200","libelle":"Autre","utile":true,"aide_ia":"Phrase inventée deux"}]'::jsonb);
do $f$ declare v text; s text := pg_temp.siren('7510001'); x record; v_f uuid; v_role text := current_user; begin
  for n in 0..99 loop v := s || '000' || lpad(n::text, 2, '0'); exit when public.luhn_valide(v); end loop;
  select * into x from public.creer_agence_et_fournisseur(v, s, 'Fournisseur A', 'Agence A', 'Ville', 'alice@exemple.test');
  perform set_config('app.par_ou', '', false);
  perform pg_temp.robot('n8n');
  insert into public.factures (fournisseur, numero, date_facture, montant_ht, montant_tva, montant_ttc, type_document, extraction)
    values ('Fournisseur A', 'F-1', current_date - 3, 500, 0, 500, 'facture', jsonb_build_object('numero', 'F-1', 'fournisseur', jsonb_build_object('siren', s), 'lignes_lues', '[100,100,100,100,100]'::jsonb))
    returning id into v_f;
  perform public.remplacer_lignes_facture(v_f, (select jsonb_agg(jsonb_strip_nulls(jsonb_build_object('reference_fournisseur', c, 'designation', d, 'quantite', 1, 'unite', 'sac', 'prix_unitaire_ht', 100, 'montant_ht', 100, 'taux_tva', 20)) order by i)
      from (values (1, null, 'Sac un'), (2, null, 'Sac deux'), (3, null, 'Sac trois'), (4, 'R9', 'Sac quatre'), (5, 'R9', 'Sac cinq')) t(i, c, d)), 'n8n');
  perform pg_temp.redevenir(v_role, 'alice@exemple.test');
end $f$;
`);
  r = psql('plan', ['-f', semis]);
  if (r.status) throw new Error(`semis : ${r.stderr}`);

  const require = createRequire(path.join(RACINE_DEPOT, 'functions/package.json'));
  const pg = require('pg');
  const importer = (f) => import(pathToFileURL(path.join(RACINE_DEPOT, f)));
  const { creerTypes } = await importer('functions/src/pilotage/postgres.js');
  const pb = await importer('functions/src/base/porte-base.js');
  const { creerServiceDepotComptes, ACTION_DEPOT_COMPTES } = await importer('functions/src/base/suggestions-comptes-depot.js');
  const { creerServiceSuggestionsComptes, ACTION_SUGGESTIONS_COMPTES } = await importer('functions/src/base/suggestions-comptes.js');
  pool = new pg.Pool({ host: racine, port, user: 'porte_fn', database: 'plan', max: 1, types: creerTypes(pg.types) });
  const ouvrirConnexion = async () => { const c = await pool.connect(); return { interroger: (sql, v) => c.query(sql, v), liberer: (e) => c.release(e) }; };
  const lireConfiguration = async () => pb.validerConfiguration(JSON.stringify({ instance: 'projet-essai:europe-west9:base', base: 'plan', utilisateur: 'porte_fn', mot_de_passe: 'x', espace: 'esp-a', bucket: 'reserve-essai', cle_liens: 'k'.repeat(48), origines: [] }));
  const PROPRIO = 'proprio@exemple.test';
  const deps = { lireConfiguration, ouvrirConnexion, comptesProprietaire: [PROPRIO] };
  const depot = creerServiceDepotComptes(deps);
  const passe = creerServiceSuggestionsComptes({ ...deps, lireSecret: async () => { throw new Error('la clé ne doit pas être lue'); } });
  const qui = (email, profil = 'complet') => ({ voie: 'assistant_claude', email, profil });
  const lireListe = (email = PROPRIO) => depot.executer(qui(email), { action: ACTION_DEPOT_COMPTES, etape: 'lire' });
  const deposer = (email, extra) => depot.executer(qui(email), { action: ACTION_DEPOT_COMPTES, etape: 'deposer', ...extra });
  const geste = (email, etape, id) => passe.executer(qui(email), { action: ACTION_SUGGESTIONS_COMPTES, etape, passe_id: id, ...(etape === 'arreter' || etape === 'continuer' ? {} : { confirmation: 'OUI' }) });
  const refuse = (code) => (e) => e.code === code;
  const suggerees = () => Number(lire("select set_config('app.espace_id', 'esp-a', false); select count(*) from public.v_comptes_facture where source = 'suggestion'").split('\n').pop());

  let ids = {};
  await verifier('1 lire : les cinq désignations et les comptes avec leur phrase, sans libellé', async () => {
    const l = await lireListe('employe@exemple.test');
    assert.equal(l.total, 5);
    assert.deepEqual(l.comptes.map((c) => c.numero), ['900100', '900200']);
    assert.ok(!JSON.stringify(l).includes('LIBELLE-INTERDIT'));
    ids = Object.fromEntries(l.designations.map((d) => [d.designation, d.id]));
  });
  let depotId = null;
  await verifier('2 un autre compte autorisé dépose un premier lot : passe à l’essai, coût 0, rien à l’écran ; identifiant inconnu et numéro hors liste écartés', async () => {
    const d = await deposer('employe@exemple.test', { confirmation: 'OUI', reponses: [{ id: ids['Sac un'], numero: '900100', surete: 0.9 }, { id: ids['Sac quatre'], numero: '900100', surete: 0.9 }, { id: 'ffffffffffff', numero: '900100', surete: 0.9 }, { id: ids['Sac un'], numero: '900200', surete: 0.9 }] });
    depotId = d.passe_id;
    assert.deepEqual(d.lot, { recues: 4, rangees: 2, inattendues: 0, inconnues: 1, doubles: 1, articles_ranges: 1 });
    assert.equal(d.passe.etat, 'essai');
    assert.equal(d.passe.modele, 'claude-code-assistant');
    assert.equal(Number(d.passe.cout_eur), 0);
    assert.equal(Number(d.passe.engage_eur), 0);
    assert.equal(suggerees(), 0);
    const l = await lireListe('employe@exemple.test');
    assert.equal(l.depot_ouvert, depotId);
    assert.equal(l.total, 3, 'les désignations déjà rangées ne sont plus listées');
  });
  await verifier('3 un autre ne peut pas compléter ce dépôt ; pas de mise en service avant la fin, ni par un autre compte', async () => {
    await assert.rejects(deposer('curieux@exemple.test', { passe_id: depotId, reponses: [{ id: ids['Sac deux'], numero: '900100', surete: 0.9 }] }), refuse('passe_d_un_autre'));
    await assert.rejects(geste(PROPRIO, 'mettre_en_service', depotId), refuse('passe_en_cours'));
    await assert.rejects(geste('employe@exemple.test', 'mettre_en_service', depotId), refuse('reserve_jerome'));
    await assert.rejects(geste(PROPRIO, 'continuer', depotId), refuse('passe_de_l_assistant'));
  });
  await verifier('4 dernier lot et fin : le code à deux désignations est reporté quand les deux sont là ; désaccord = rien', async () => {
    const d = await deposer('employe@exemple.test', { passe_id: depotId, terminer: true, reponses: [{ id: ids['Sac deux'], numero: '900200', surete: 0.8 }, { id: ids['Sac trois'], numero: '999999', surete: 0.95 }, { id: ids['Sac cinq'], numero: '900200', surete: 0.9 }] });
    assert.equal(d.passe.marche, 'terminee');
    assert.equal(d.lot.articles_ranges, 3);
    assert.equal(d.lot.inattendues, 1, 'numéro hors de la liste');
    assert.equal(lire("select issue from public.suggestions_comptes_reponses where niveau = 'article' and cle like 'c:%'"), 'desaccord');
    await assert.rejects(deposer('employe@exemple.test', { passe_id: depotId, terminer: true }), refuse('passe_finie'));
  });
  await verifier('5 mise en service par le propriétaire : propositions, jamais de validation ; retrait : retour à l’état d’avant', async () => {
    await geste(PROPRIO, 'mettre_en_service', depotId);
    assert.equal(suggerees(), 2, 'Sac un (0,90) et Sac deux (0,80)');
    assert.equal(lire('select count(*) from public.comptes_factures'), '0');
    await geste(PROPRIO, 'retirer', depotId);
    assert.equal(suggerees(), 0);
    assert.equal((await lireListe()).total, 5);
  });
  await verifier('6 lot entièrement inconnu : rien n’est écrit, aucune passe ne naît', async () => {
    const avant = lire('select count(*) from public.suggestions_comptes_passes');
    await assert.rejects(deposer(PROPRIO, { confirmation: 'OUI', reponses: [{ id: 'ffffffffffff', surete: 0.5 }] }), refuse('aucune_reponse_connue'));
    assert.equal(lire('select count(*) from public.suggestions_comptes_passes'), avant);
  });
  await verifier('7 les comptes autres que le propriétaire : 3 dépôts par jour ; le propriétaire passe encore', async () => {
    const un = { confirmation: 'OUI', terminer: true };
    for (const nom of ['Sac un', 'Sac deux']) await deposer('employe@exemple.test', { ...un, reponses: [{ id: ids[nom], numero: '900100', surete: 0.9 }] });
    await assert.rejects(deposer('employe@exemple.test', { ...un, reponses: [{ id: ids['Sac trois'], surete: 0.5 }] }), refuse('trop_de_depots'));
    await deposer(PROPRIO, { ...un, reponses: [{ id: ids['Sac trois'], surete: 0.5 }] });
  });
  await verifier('8 pas de dépôt pendant une passe payante en cours : elle reste intacte', async () => {
    const id = lire("select set_config('app.espace_id', 'esp-a', false), set_config('app.utilisateur', 'proprio@exemple.test', false), set_config('app.par_ou', 'assistant:claude', false); select public.suggestions_comptes_lancer('modele-inventé', 2, 30, 'proprio@exemple.test')").split('\n').pop();
    await assert.rejects(deposer(PROPRIO, { confirmation: 'OUI', reponses: [{ id: ids['Sac quatre'], surete: 0.5 }] }), refuse('passe_payante_en_cours'));
    assert.equal(lire(`select marche from public.suggestions_comptes_passes where id = '${id}'`), 'en_cours');
    await assert.rejects(deposer(PROPRIO, { passe_id: id, reponses: [{ id: ids['Sac quatre'], surete: 0.5 }] }), refuse('passe_d_un_autre'));
    // Une passe payante laissée en plan (bail expiré) ne bloque pas : on la remet tenue pour la suite.
    const bail = (quand) => lire(`alter table public.suggestions_comptes_passes disable trigger user; update public.suggestions_comptes_passes set bail_expire_le = now() + interval '${quand}' where id = '${id}'; alter table public.suggestions_comptes_passes enable trigger user`);
    bail('-1 minute');
    const libre = await deposer(PROPRIO, { confirmation: 'OUI', terminer: true, reponses: [{ id: ids['Sac quatre'], surete: 0.5 }] });
    assert.equal(libre.passe.marche, 'terminee');
  });

  await verifier('9 un gros lot (120 réponses, rangées par 50) ; un dépôt interrompu est clos au dépôt suivant, ce qui est reporté reste', async () => {
    const gros = path.join(racine, 'gros.sql');
    fs.writeFileSync(gros, `
\\ir ${path.join(RACINE_DEPOT, 'outils/base/tests/aides.inc')}
select pg_temp.entrer('esp-a', 'alice@exemple.test');
do $f$ declare v_f uuid; v_role text := current_user; begin
  perform set_config('app.par_ou', '', false);
  perform pg_temp.robot('n8n');
  insert into public.factures (fournisseur, numero, date_facture, montant_ht, montant_tva, montant_ttc, type_document, extraction)
    select 'Fournisseur A', 'F-2', current_date - 2, 12000, 0, 12000, 'facture', jsonb_build_object('numero', 'F-2', 'fournisseur', f.extraction -> 'fournisseur', 'lignes_lues', (select jsonb_agg(100) from generate_series(1, 120)))
      from public.factures f where f.numero = 'F-1' returning id into v_f;
  perform public.remplacer_lignes_facture(v_f, (select jsonb_agg(jsonb_build_object('designation', 'Article ' || i, 'quantite', 1, 'unite', 'sac', 'prix_unitaire_ht', 100, 'montant_ht', 100, 'taux_tva', 20) order by i) from generate_series(1, 120) i), 'n8n');
  perform pg_temp.redevenir(v_role, 'alice@exemple.test');
end $f$;
`);
    const x = psql('plan', ['-f', gros]);
    if (x.status) throw new Error(x.stderr);
    const liste = (await lireListe()).designations.filter((d) => d.designation.startsWith('Article '));
    assert.equal(liste.length, 120);
    const d = await deposer(PROPRIO, { confirmation: 'OUI', reponses: liste.map((l) => ({ id: l.id, numero: '900100', surete: 0.9 })) });
    assert.equal(d.lot.rangees, 120);
    assert.equal(d.lot.articles_ranges, 120);
    assert.equal(Number(d.passe.engage_eur), 0);
    lire(`alter table public.suggestions_comptes_passes disable trigger user; update public.suggestions_comptes_passes set bail_expire_le = now() - interval '1 minute' where id = '${d.passe_id}'; alter table public.suggestions_comptes_passes enable trigger user`);
    const tard = await deposer(PROPRIO, { passe_id: d.passe_id, terminer: true });
    assert.equal(tard.arret, 'abandonnee');
    assert.equal(lire(`select marche from public.suggestions_comptes_passes where id = '${d.passe_id}'`), 'abandonnee', 'la clôture est validée');
    await deposer(PROPRIO, { confirmation: 'OUI', terminer: true, reponses: [{ id: ids['Sac quatre'], surete: 0.5 }] });
    assert.equal(lire(`select marche from public.suggestions_comptes_passes where id = '${d.passe_id}'`), 'abandonnee');
    await geste(PROPRIO, 'mettre_en_service', d.passe_id);
    assert.equal(suggerees(), 120);
  });
} catch (e) {
  echecs += 1;
  console.log(`ÉCHEC préparation : ${String(e.message).slice(0, 2000)}`);
} finally {
  if (pool) await pool.end().catch(() => {});
  lancer('pg_ctl', ['stop', '-D', D, '-m', 'immediate']);
  jetable.ranger();
  console.log(echecs === 0 ? '\nTout est vert.' : `\n${echecs} échec(s).`);
  process.exit(echecs === 0 ? 0 : 1);
}
