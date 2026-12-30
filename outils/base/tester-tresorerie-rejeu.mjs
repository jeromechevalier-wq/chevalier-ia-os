#!/usr/bin/env node
// Essai « BASE D'AVANT » de la 122 (PR T1, 19/12/2026), sur un PostgreSQL 17 JETABLE, comme Cloud SQL (compte d'administration NI superutilisateur NI BYPASSRLS).
//   1. base A = les migrations d'AVANT (dernier commit d'avant la 122 : 082 D'ORIGINE, sans la 122), jouées deux fois, puis des lignes d'essai de l'ancien modèle dans DEUX espaces
//      (une société cliente, une société fournisseur, une ligne facture des Achats, une ligne à la main « société ET facture ») ;
//   2. T1-2  : avant la 122 la règle « société OU facture » existe, après elle n'existe plus ; la 122 se joue sur la base A sans erreur ;
//   3. T1-9  : lecture avant / après des lignes d'avant IDENTIQUE (vue, prévision, semaines, comptes), la ligne « société ET facture » n'empêche rien ;
//   4. T1-12 : colonnes de la vue tresorerie_v_echeances (noms, types, ordre) identiques avant / après ; les autres vues de la trésorerie n'ont pas changé ;
//   5. T1-18 : comptes de toutes les tables identiques avant / après (hors registre, mode d'emploi, journal) ; droits des tables et des fonctions identiques,
//      sauf la fonction neuve ;
//   6. T1-1  : un mouvement du nouveau modèle est écrit par la fonction ; REJEU COMPLET (toutes les migrations d'aujourd'hui, 082 reprise comprise) deux fois :
//      le mouvement est intact, l'empreinte du schéma (empreinte-schema.sql) est IDENTIQUE à celle d'une base neuve ;
//   7. T1-17 : le retour arrière (scripts/122-revenir.sql) remet mot pour mot la vue d'avant, retire le droit de la fonction, GARDE colonnes et lignes ;
//      rejouer la 122 remet tout ; après un rejeu de 007 seul, rejouer la 122 referme l'exécution des robots.
// Lit l'historique Git : PAS dans la coche « Tests » (lancé à la main, comme tester-renommage.mjs) :
//   node outils/base/tester-tresorerie-rejeu.mjs [--depuis <commit>] [--garder]      (défaut : origin/main)
// Prudence : refuse PGHOST / PGHOSTADDR / DATABASE_URL ; prise locale seulement ; arrêt par « pg_ctl stop -D » ; n'efface que le dossier temporaire créé ici.
// Données INVENTÉES seulement (Société A, exemple.test).
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import baseJetable from './base-jetable.js';
import { sansCorpsPropre, ecartsDeCorps } from './corps-propre.js';

if (process.env.PGHOST || process.env.PGHOSTADDR || process.env.DATABASE_URL) {
  console.error('Refus : PGHOST, PGHOSTADDR ou DATABASE_URL est défini. Ce script ne joue que sur une base jetable : retire ces variables.');
  process.exit(2);
}
const ICI = path.dirname(fileURLToPath(import.meta.url));
const RACINE_DEPOT = path.join(ICI, '..', '..');
const iDepuis = process.argv.indexOf('--depuis');
const DEPUIS = iDepuis > 0 ? process.argv[iDepuis + 1] : '21f609cef';   // dernier commit AVANT la 122 (« origin/main » la contient depuis sa fusion)
if (!/^[0-9a-zA-Z/._-]{2,80}$/.test(DEPUIS ?? '')) { console.error('--depuis attend un commit ou une référence Git.'); process.exit(2); }
const GARDER = process.argv.includes('--garder');
const BIN = process.env.PG_BIN || path.join(os.homedir(), 'Applications/Postgres.app/Contents/Versions/17/bin');
for (const n of ['initdb', 'pg_ctl', 'psql']) if (!fs.existsSync(path.join(BIN, n))) { console.error(`Introuvable : ${path.join(BIN, n)}`); process.exit(2); }
const ENV = { PATH: process.env.PATH || '/usr/bin:/bin', HOME: os.homedir(), TMPDIR: os.tmpdir(), LC_ALL: 'C' };
const ADMIN = 'admin_cloudsql';
const ESPACES = ['espace-r1', 'espace-r2'];
const FONCTION = 'public.tresorerie_ajouter_mouvement(text, uuid, uuid, uuid, numeric, date)';
const ROBOTS = ['robot_reflets', 'indicateurs', 'robot_courrier', 'robot_lecture'];
// Tables dont les lignes changent légitimement quand une migration passe (elles décrivent la base elle-même).
const TABLES_DE_STRUCTURE = ['registre_tables', 'mode_emploi_objets', 'mode_emploi_champs', 'journal_modifications'];
// ÉCART CONNU des droits au rejeu (voir tester-renommage.mjs) : deux lignes de l'empreinte, comparées à part dans cet essai-là ; ici, base A et base B ont toutes deux
// été rejouées, donc elles doivent être égales sans exception : on les laisse comparer comme le reste.

// Sans --garder, le dossier est effacé même après un échec (base-jetable.js).
const jetable = baseJetable.creer('ptr-', { bin: BIN, garder: GARDER });
const racine = jetable.dossier;
const D = path.join(racine, 'd');
const ANCIEN = path.join(racine, 'ancien');
const port = 55001 + Math.floor(Math.random() * 4900);
let echecs = 0;

const lancer = (n, a, plus = {}) => baseJetable.siInterrompu(spawnSync(path.join(BIN, n), a, { encoding: 'utf8', env: { ...ENV, ...plus }, maxBuffer: 64 * 1024 * 1024 }));
const git = (args) => {
  const r = spawnSync('git', args, { cwd: RACINE_DEPOT, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
  if (r.status) throw new Error(`git ${args.join(' ')} : ${r.stderr}`);
  return r.stdout;
};
const psqlEn = (qui, base, args, plus = {}) => lancer('psql', ['-X', '-q', '-v', 'ON_ERROR_STOP=1', '-h', racine, '-p', String(port), '-U', qui, '-d', base, ...args],
  { PGOPTIONS: '-c client_min_messages=warning', ...plus });
const psql = (base, args, plus) => psqlEn(ADMIN, base, args, plus);
const exiger = (r, quoi) => { if (r.status !== 0) throw new Error(`${quoi} :\n${r.stderr}${r.stdout}`); return r.stdout; };
const sql = (base, texte) => exiger(psql(base, ['-At', '-c', texte]), texte.slice(0, 80)).trim();
const jouer = (base, fichier) => exiger(psql(base, ['-f', fichier]), `${base} ${path.basename(fichier)}`);
const copier = (modele, nom) => sql('postgres', `create database ${nom} template ${modele}`);
function verifier(nom, fn) {
  try { fn(); console.log(`ok   ${nom}`); } catch (e) { echecs += 1; console.log(`ÉCHEC ${nom} : ${e.message}`); }
}
const egal = (trouve, attendu, quoi) => { if (JSON.stringify(trouve) !== JSON.stringify(attendu)) throw new Error(`${quoi} : attendu ${JSON.stringify(attendu)}, trouvé ${JSON.stringify(trouve)}`); };

// Un script SQL joué en tant que porte, devant un espace et une personne listée ; seules les lignes « R|… » de la sortie sont gardées.
const ENTETE = (espace, qui) => `
\\ir aides.inc
create or replace function pg_temp.facture_achats(p_nom text, p_num text, p_ttc numeric, p_type text) returns uuid language plpgsql as $$
declare v_role text := current_user; v_qui text := current_setting('app.utilisateur'); v_f uuid;
begin
  perform pg_temp.robot('n8n');
  insert into public.factures (fournisseur, numero, date_facture, montant_ht, montant_tva, montant_ttc, type_document, extraction)
  values (p_nom, p_num, date '2026-11-02', p_ttc, case when p_ttc is null then null else 0 end, p_ttc, p_type,
          jsonb_build_object('numero', p_num, 'fournisseur', jsonb_build_object('siren', pg_temp.siren('7400001'))))
  returning id into v_f;
  perform pg_temp.redevenir(v_role, v_qui);
  return v_f;
end $$;
do $$ declare f record; begin
  for f in select p.oid::regprocedure as sig from pg_proc p where p.pronamespace = pg_my_temp_schema() loop
    execute format('grant execute on function %s to public', f.sig);
  end loop;
end $$;
select set_config('app.par_ou', 'ecran', false);
select pg_temp.entrer('${espace}', 'migration');
`;
const ecrireScript = (nom, texte) => { const f = path.join(ANCIEN, 'tests', nom); fs.writeFileSync(f, texte); return f; };
const jouerEnPorte = (base, espace, qui, corps, nom = 'script.sql') => {
  const f = ecrireScript(nom, `${ENTETE(espace, qui)}\nset role porte;\nselect pg_temp.entrer('${espace}', '${qui}');\n${corps}\nreset role;\n`);
  const sortie = exiger(psql(base, ['-At', '-f', f]), `${base} ${nom}`);
  return sortie.split('\n').filter((l) => l.startsWith('R|'));
};

// Les lignes d'essai de l'ancien modèle (avant la 122), par les fonctions de la porte ; une ligne à la main « société ET facture » (permise par l'ancienne règle).
const SEMIS = (espace, marque) => `
select pg_temp.entrer('${espace}', 'migration');
insert into public.tresorerie_acces (utilisateur) values ('alice@exemple.test');
set role porte;
select pg_temp.entrer('${espace}', 'alice@exemple.test');
do $$
declare v_s uuid; v_c uuid; v_l uuid; v_f uuid; v_g uuid;
begin
  v_s := (public.tresorerie_creer_societe('Société A ${marque}', 'fournisseur') ->> 'id')::uuid;
  v_c := (public.tresorerie_creer_societe('Société C ${marque}', 'client') ->> 'id')::uuid;
  perform public.tresorerie_ajouter_ligne(v_s, 'F-1', public.tresorerie_aujourdhui(), 100, false, public.tresorerie_aujourdhui() + 5, 'virement', false);
  perform public.tresorerie_ajouter_ligne(v_s, 'F-2', public.tresorerie_aujourdhui(), 40, true, public.tresorerie_aujourdhui() + 9, null, false);
  perform public.tresorerie_ajouter_ligne(v_c, 'C-1', public.tresorerie_aujourdhui(), 250, false, public.tresorerie_aujourdhui() + 2, null, false);
  v_f := pg_temp.facture_achats('Fournisseur A ${marque}', 'FA-${marque}', 90, 'facture');
  v_l := (public.tresorerie_ajouter_ligne_facture(v_f) ->> 'id')::uuid;
  -- la ligne à la main : une société ET une facture (l'ancienne règle disait « OU » sans l'interdire)
  perform set_config('app.tresorerie_porte', '1', false);
  v_g := pg_temp.facture_achats('Fournisseur B ${marque}', 'FB-${marque}', null, 'facture');
  insert into public.tresorerie_lignes (societe_id, facture_id, montant_ttc, avoir) values (v_c, v_g, null, false);
  perform set_config('app.tresorerie_porte', '', false);
end $$;
reset role;
`;
const LECTURE = `
select 'R|vue|' || count(*) || '|' || md5(coalesce(string_agg(x::text, '|' order by x::text), '')) from public.tresorerie_v_echeances x;
select 'R|prevision|' || count(*) || '|' || md5(coalesce(string_agg(x::text, '|' order by x::text), '')) from public.tresorerie_v_prevision x;
select 'R|semaines|' || count(*) || '|' || md5(coalesce(string_agg(x::text, '|' order by x::text), '')) from public.tresorerie_v_semaines x;
select 'R|dates_lues|' || count(*) || '|' || md5(coalesce(string_agg(x::text, '|' order by x::text), '')) from public.tresorerie_v_dates_lues x;
select 'R|lignes|' || (select count(*) from public.tresorerie_lignes) || '|' || (select count(*) from public.tresorerie_echeances) || '|' || (select count(*) from public.tresorerie_societes)
       || '|' || (select count(*) from public.tresorerie_historique);
select 'R|ancien|' || count(*) || '|' || md5(coalesce(string_agg(x::text, '|' order by x::text), ''))
  from (select l.id, l.societe_id, l.facture_id, l.montant_ttc, l.avoir, l.origine from public.tresorerie_lignes l where true) x;
`;
const lire = (base) => Object.fromEntries(ESPACES.map((e) => [e, jouerEnPorte(base, e, 'alice@exemple.test', LECTURE, 'lecture.sql')]));

// Le relevé de toutes les tables publiques d'un espace (nombre de lignes) par le compte d'administration ; les tables de la trésorerie sont lues en porte (règle restrictive).
const COMPTES = (espace) => `
select set_config('app.espace_id', '${espace}', false);
create or replace function pg_temp.comptes() returns table(l text) language plpgsql as $f$
declare t record; v_n bigint;
begin
  for t in select c.relname from pg_class c where c.relnamespace = 'public'::regnamespace and c.relkind in ('r', 'p') and c.relname not like 'tresorerie\\_%' order by 1 loop
    execute format('select count(*) from public.%I', t.relname) into v_n;
    l := format('R|table|%s|%s', t.relname, v_n); return next;
  end loop;
end $f$;
select l from pg_temp.comptes();
`;
const comptes = (base) => Object.fromEntries(ESPACES.map((e) => {
  const f = ecrireScript('comptes.sql', COMPTES(e));
  const admin = exiger(psql(base, ['-At', '-f', f]), 'comptes').split('\n').filter((l) => l.startsWith('R|table|')
    && !TABLES_DE_STRUCTURE.includes(l.split('|')[2]));
  const tres = jouerEnPorte(base, e, 'alice@exemple.test', LECTURE, 'comptes-tres.sql').filter((l) => l.startsWith('R|lignes|'));
  return [e, [...admin, ...tres]];
}));
const DROITS = `
select 'tab|' || c.relname || '|' || coalesce(array_to_string(c.relacl, ','), '') from pg_class c where c.relnamespace = 'public'::regnamespace and c.relkind in ('r', 'v', 'p') order by 1;
select 'fn|' || p.oid::regprocedure || '|' || coalesce(array_to_string(p.proacl, ','), '') from pg_proc p where p.pronamespace = 'public'::regnamespace order by 1;
`;
const droits = (base, sans) => exiger(psql(base, ['-At', '-c', DROITS]), 'droits').split('\n').filter((l) => l && !(sans && l.includes('tresorerie_ajouter_mouvement'))).sort();
const colonnesVue = (base) => sql(base, "select string_agg(attname || ':' || format_type(atttypid, atttypmod), ',' order by attnum) from pg_attribute where attrelid = 'public.tresorerie_v_echeances'::regclass and attnum > 0 and not attisdropped");
const definitionsVues = (base) => sql(base, "select string_agg(c.relname || '=' || md5(pg_get_viewdef(c.oid)), ',' order by c.relname) from pg_class c where c.relnamespace = 'public'::regnamespace and c.relkind = 'v' and c.relname like 'tresorerie\\_v\\_%' and c.relname <> 'tresorerie_v_echeances'");
const md5Vue = (base) => sql(base, "select md5(pg_get_viewdef('public.tresorerie_v_echeances'::regclass))");
const aLaRegle = (base) => sql(base, "select count(*) from pg_constraint where conrelid = 'public.tresorerie_lignes'::regclass and conname = 'tresorerie_lignes_societe_ou_facture'");
const peutExecuter = (base, role) => sql(base, `select has_function_privilege('${role}', '${FONCTION}', 'execute')`);
// Les fonctions « …_installee_le() » (r1, liens à l'arrivée) portent la date de l'installation dans leur corps : leur empreinte dépend du jour où chaque base a été faite,
// pas du schéma. Elles sont retirées de la comparaison (rien d'autre).
const empreinte = (base) => exiger(psql(base, ['-At', '-f', path.join(ICI, 'empreinte-schema.sql')]), `empreinte ${base}`).split('\n').filter((l) => !/^fonction\|[a-z0-9_]+_installee_le\(\)\|/.test(l)).join('\n');

function principal() {
  const debutTotal = Date.now();
  fs.mkdirSync(path.join(ANCIEN, 'migrations'), { recursive: true });
  fs.mkdirSync(path.join(ANCIEN, 'tests'), { recursive: true });
  const anciennes = git(['ls-tree', '--name-only', `${DEPUIS}:outils/base/migrations/`]).split('\n').filter((f) => f.endsWith('.sql')).sort();
  if (!anciennes.length || anciennes.some((f) => f.startsWith('122'))) throw new Error(`${DEPUIS} : migrations d'avant introuvables (ou 122 déjà là)`);
  for (const f of anciennes) fs.writeFileSync(path.join(ANCIEN, 'migrations', f), git(['show', `${DEPUIS}:outils/base/migrations/${f}`]));
  fs.writeFileSync(path.join(ANCIEN, 'tests', 'aides.inc'), git(['show', `${DEPUIS}:outils/base/tests/aides.inc`]));
  const dossierNeuf = path.join(RACINE_DEPOT, 'outils', 'base', 'migrations');
  const neuves = fs.readdirSync(dossierNeuf).filter((f) => f.endsWith('.sql')).sort();
  const n122 = neuves.find((f) => f.startsWith('122'));
  const n007 = neuves.find((f) => f.startsWith('007'));
  const n082 = neuves.find((f) => f.startsWith('082'));
  const n129 = neuves.find((f) => f.startsWith('129'));   // D2c : types de fiche ; redéfinit la vue des échéances et se rejoue après 122
  if (!n129) throw new Error('129 introuvable dans outils/base/migrations');
  if (!n122 || !n007 || !n082) throw new Error('007, 082 ou 122 introuvable dans outils/base/migrations');
  const ancienne082 = fs.readFileSync(path.join(ANCIEN, 'migrations', n082), 'utf8');
  const nouvelle082 = fs.readFileSync(path.join(dossierNeuf, n082), 'utf8');
  if (ancienne082 === nouvelle082) throw new Error('la 082 d\'aujourd\'hui est identique à celle d\'avant : la reprise R7 manque');
  console.log(`Base A : ${anciennes.length} migrations de ${DEPUIS} (082 d'origine) ; base B : ${neuves.length} migrations d'aujourd'hui.`);

  let r = lancer('initdb', ['-D', D, '-U', 'plan_admin', '--auth=trust', '-E', 'UTF8', '--locale=C', '--no-instructions']);
  exiger(r, 'initdb');
  exiger(lancer('pg_ctl', ['start', '-D', D, '-w', '-t', '60', '-l', path.join(racine, 'log'), '-o', `-k "${racine}" -p ${port} -c listen_addresses='' -c fsync=off -c autovacuum=off -c log_min_messages=warning`]), 'démarrage');
  exiger(psqlEn('plan_admin', 'postgres', ['-c', `create role ${ADMIN} login createrole createdb nosuperuser nobypassrls noreplication`]), 'compte');
  egal(sql('postgres', 'select rolsuper::text || rolbypassrls::text from pg_roles where rolname = current_user'), 'falsefalse', 'compte ni superutilisateur ni BYPASSRLS');

  // ———— Base B : neuve, deux passages.
  sql('postgres', 'create database base_b');
  for (let passe = 0; passe < 2; passe += 1) for (const f of neuves) jouer('base_b', path.join(dossierNeuf, f));
  const empreinteB = empreinte('base_b');

  // ———— Base A : l'état d'avant (082 d'origine), deux passages, puis les lignes de l'ancien modèle.
  sql('postgres', 'create database base_a');
  for (let passe = 0; passe < 2; passe += 1) for (const f of anciennes) jouer('base_a', path.join(ANCIEN, 'migrations', f));
  sql('base_a', `grant porte, ${ROBOTS.join(', ')} to current_user with set true, inherit false`);
  ESPACES.forEach((e, i) => jouer('base_a', ecrireScript(`semis${i}.sql`, `${ENTETE(e, 'migration')}\n${SEMIS(e, `R${i + 1}`)}`)));
  const viewAvant = md5Vue('base_a');
  const colonnesAvant = colonnesVue('base_a');
  const vuesAvant = definitionsVues('base_a');
  const lectureAvant = lire('base_a');
  const comptesAvant = comptes('base_a');
  const droitsAvant = droits('base_a', true);
  const colonnesLignesAvant = sql('base_a', "select string_agg(attname, ',' order by attnum) from pg_attribute where attrelid = 'public.tresorerie_lignes'::regclass and attnum > 0 and not attisdropped");
  verifier('T1-2 la base d\'avant a la règle « société OU facture » (082 d\'origine) et PAS la colonne personne_id', () => {
    egal(aLaRegle('base_a'), '1', 'la règle d\'avant');
    if (/personne_id/.test(colonnesLignesAvant)) throw new Error('personne_id existe déjà avant la 122');
    for (const e of ESPACES) if (!lectureAvant[e].some((l) => l.startsWith('R|ancien|') && !l.startsWith('R|ancien|0|'))) throw new Error(`${e} : aucune ligne d'essai`);
  });
  verifier('T1-9 la base d\'avant contient une ligne « société ET facture » faite à la main', () => {
    for (const e of ESPACES) {
      const n = jouerEnPorte('base_a', e, 'alice@exemple.test', "select 'R|les_deux|' || count(*) from public.tresorerie_lignes where societe_id is not null and facture_id is not null;", 'les-deux.sql');
      egal(n, ['R|les_deux|1'], `${e} : lignes société ET facture`);
    }
  });

  // ———— La 122 sur la base A (comme l'installation : un fichier, une fois).
  const f122 = path.join(dossierNeuf, n122);
  copier('base_a', 'base_a_blanc');
  jouer('base_a_blanc', f122);
  jouer('base_a', f122);
  verifier('T1-2 après la 122 la règle « société OU facture » n\'existe plus, les colonnes neuves sont là (personne_id en premier des quatre)', () => {
    egal(aLaRegle('base_a'), '0', 'la règle d\'avant retirée');
    const col = sql('base_a', "select string_agg(attname, ',' order by attnum) from pg_attribute where attrelid = 'public.tresorerie_lignes'::regclass and attnum > 0 and not attisdropped");
    egal(col, `${colonnesLignesAvant},personne_id,sens,fournisseur_id,organisation_id`, 'colonnes de tresorerie_lignes');
  });
  verifier('T1-9 la lecture des lignes d\'avant est IDENTIQUE avant / après (vue, prévision, semaines, dates lues, comptes, contenu), dans les deux espaces', () => {
    egal(lire('base_a'), lectureAvant, 'lecture');
  });
  verifier('T1-12 la vue garde les mêmes colonnes (noms, types, ordre) ; les autres vues de la trésorerie n\'ont pas changé', () => {
    egal(colonnesVue('base_a'), colonnesAvant, 'colonnes de tresorerie_v_echeances');
    egal(definitionsVues('base_a'), vuesAvant, 'définitions des autres vues');
    if (md5Vue('base_a') === viewAvant) throw new Error('la vue n\'a pas été redéfinie par la 122');
  });
  verifier('T1-18 aucune ligne perdue ni ajoutée dans aucune table (hors registre, mode d\'emploi, journal) ; droits des tables et des fonctions identiques sauf la fonction neuve', () => {
    egal(comptes('base_a'), comptesAvant, 'comptes');
    egal(droits('base_a', true), droitsAvant, 'droits');
    egal(droits('base_a', false).filter((l) => l.includes('tresorerie_ajouter_mouvement')).length, 1, 'la fonction neuve existe, une fois');
    egal(peutExecuter('base_a', 'porte'), 't', 'porte exécute la fonction');
    for (const ro of ROBOTS) egal(peutExecuter('base_a', ro), 'f', `${ro} n'exécute pas la fonction`);
    egal(peutExecuter('base_a_blanc', 'porte'), 't', 'copie de contrôle');
  });

  // ———— Un mouvement du nouveau modèle, par la fonction.
  const ecrire = `
select pg_temp.entrer('${ESPACES[0]}', 'alice@exemple.test');
do $$
declare v_p uuid; v_m jsonb;
begin
  v_p := public.crmsql_creer_personne('Personne A', null, null, null, null, null, null, null, '{}', false, 'alice@exemple.test');
  v_m := public.tresorerie_ajouter_mouvement('fournisseur', null, v_p, null, 120, public.tresorerie_aujourdhui() + 6);
  perform set_config('app.t1_personne', v_p::text, false);
  perform set_config('app.t1_ligne', v_m ->> 'id', false);
end $$;
select 'R|mouvement|' || current_setting('app.t1_ligne');
`;
  const mouvement = jouerEnPorte('base_a', ESPACES[0], 'alice@exemple.test', ecrire, 'ecrire.sql')[0];
  const LIRE_MOUVEMENT = `
select 'R|neuf|' || count(*) || '|' || coalesce(string_agg(l.sens || '|' || l.montant_ttc || '|' || (l.personne_id is not null) || '|' || (select count(*) from public.tresorerie_echeances e where e.ligne_id = l.id), ';'), '')
  from public.tresorerie_lignes l where l.sens is not null;
select 'R|neuf_vue|' || count(*) || '|' || coalesce(string_agg(v.nom || '|' || v.sens || '|' || v.montant_signe, ';'), '') from public.tresorerie_v_echeances v where v.sens is not null and v.societe_id is null and v.facture_id is null;
`;
  const neufAvant = jouerEnPorte('base_a', ESPACES[0], 'alice@exemple.test', LIRE_MOUVEMENT, 'neuf.sql');
  verifier('T1-1 le mouvement du nouveau modèle est écrit et se lit (sens, montant, nom, une échéance)', () => {
    if (!mouvement || !mouvement.startsWith('R|mouvement|')) throw new Error('mouvement non écrit');
    egal(neufAvant, ['R|neuf|1|fournisseur|120.00|true|1', 'R|neuf_vue|1|Personne A|fournisseur|-120.00'], 'lecture du mouvement');
  });

  // ———— T1-1 : le REJEU COMPLET avec le mouvement dedans (082 reprise comprise), deux fois.
  copier('base_a', 'base_a_avant_rejeu');
  const lectureAvantRejeu = lire('base_a');
  for (let passe = 1; passe <= 2; passe += 1) {
    for (const f of neuves) jouer('base_a', path.join(dossierNeuf, f));
    verifier(`T1-1 rejeu complet n° ${passe} (toutes les migrations, 082 reprise) : aucune erreur, le mouvement est intact, les lignes d'avant aussi`, () => {
      egal(jouerEnPorte('base_a', ESPACES[0], 'alice@exemple.test', LIRE_MOUVEMENT, 'neuf.sql'), neufAvant, 'le mouvement après le rejeu');
      egal(lire('base_a'), lectureAvantRejeu, 'lecture après le rejeu');
      egal(aLaRegle('base_a'), '0', 'la vieille règle ne revient pas');
    });
  }
  verifier('T1-1 l\'empreinte du schéma de la base A rejouée est IDENTIQUE à celle d\'une base neuve (base B)', () => {
    egal(ecartsDeCorps(sql, 'base_a', 'f'), [], 'base A (qui avait des factures ou des données) : fonctions propres à la base');
    egal(ecartsDeCorps(sql, 'base_b', 't'), [], 'base B neuve : fonctions propres à la base');
    const a = sansCorpsPropre(empreinte('base_a')); const b = sansCorpsPropre(empreinteB);
    if (a === b) return;
    const sa = new Set(a.split('\n')); const sb = new Set(b.split('\n'));
    const seulA = [...sa].filter((l) => !sb.has(l)).slice(0, 15); const seulB = [...sb].filter((l) => !sa.has(l)).slice(0, 15);
    throw new Error(`différences\n  seulement dans A : ${seulA.join('\n    ')}\n  seulement dans B : ${seulB.join('\n    ')}`);
  });
  verifier('T1-1 la vue après le rejeu est celle de la 122 (même texte que juste après la première installation)', () => {
    egal(md5Vue('base_a'), md5Vue('base_b'), 'texte de la vue (celle d\'une base neuve : la 129 a repris la vue de la 122)');
  });

  // ———— T1-17 : retour arrière sur une copie.
  copier('base_a', 'base_rev');
  const md5Neuve = md5Vue('base_rev');
  const colonnesLignes = sql('base_rev', "select string_agg(attname, ',' order by attnum) from pg_attribute where attrelid = 'public.tresorerie_lignes'::regclass and attnum > 0 and not attisdropped");
  const nbLignes = jouerEnPorte('base_rev', ESPACES[0], 'alice@exemple.test', "select 'R|n|' || count(*) from public.tresorerie_lignes;", 'n.sql');
  // D2c : l'ordre des retours arrière est 129, puis 122 (jamais l'inverse).
  exiger(psql('base_rev', ['-1', '-f', path.join(ICI, 'scripts', '129-revenir.sql')]), 'retour arrière 129');
  exiger(psql('base_rev', ['-1', '-f', path.join(ICI, 'scripts', '122-revenir.sql')]), 'retour arrière');
  verifier('T1-17 le retour arrière remet mot pour mot la vue d\'avant, retire le droit de la fonction, GARDE les colonnes et les lignes', () => {
    egal(md5Vue('base_rev'), viewAvant, 'texte de la vue d\'avant');
    egal(colonnesVue('base_rev'), colonnesAvant, 'colonnes de la vue');
    egal(peutExecuter('base_rev', 'porte'), 'f', 'porte n\'exécute plus la fonction');
    egal(sql('base_rev', "select string_agg(attname, ',' order by attnum) from pg_attribute where attrelid = 'public.tresorerie_lignes'::regclass and attnum > 0 and not attisdropped"), colonnesLignes, 'colonnes de tresorerie_lignes gardées');
    egal(jouerEnPorte('base_rev', ESPACES[0], 'alice@exemple.test', "select 'R|n|' || count(*) from public.tresorerie_lignes;", 'n.sql'), nbLignes, 'aucune ligne effacée');
    egal(aLaRegle('base_rev'), '0', 'la vieille règle n\'est pas reposée');
  });
  exiger(psql('base_rev', ['-1', '-f', path.join(ICI, 'scripts', '129-revenir.sql')]), 'retour arrière 129 rejoué');
  exiger(psql('base_rev', ['-1', '-f', path.join(ICI, 'scripts', '122-revenir.sql')]), 'retour arrière rejoué');
  jouer('base_rev', f122);
  jouer('base_rev', path.join(dossierNeuf, n129));
  jouer('base_rev', path.join(dossierNeuf, neuves.find((f) => f.startsWith('199'))));   // APRÈS 122 et 129 : rejouer 199
  jouer('base_rev', path.join(dossierNeuf, neuves.find((f) => f.startsWith('200'))));   // puis 200 (il reprend le découpage de 199)
  jouer('base_rev', path.join(dossierNeuf, neuves.find((f) => f.startsWith('252'))));   // puis 252 (il reprend « Défaire » de 199)
  verifier('T1-17 rejouer la 122 après le retour arrière remet la vue et le droit ; le mouvement se lit de nouveau', () => {
    egal(md5Vue('base_rev'), md5Neuve, 'texte de la vue de la 122');
    egal(peutExecuter('base_rev', 'porte'), 't', 'porte exécute de nouveau la fonction');
    egal(jouerEnPorte('base_rev', ESPACES[0], 'alice@exemple.test', LIRE_MOUVEMENT, 'neuf.sql'), neufAvant, 'le mouvement');
  });
  copier('base_a', 'base_007');
  jouer('base_007', path.join(dossierNeuf, n007));
  jouer('base_007', f122);
  jouer('base_007', path.join(dossierNeuf, n129));
  jouer('base_007', path.join(dossierNeuf, neuves.find((f) => f.startsWith('199'))));
  jouer('base_007', path.join(dossierNeuf, neuves.find((f) => f.startsWith('200'))));
  jouer('base_007', path.join(dossierNeuf, neuves.find((f) => f.startsWith('252'))));
  verifier('T1-17 après un rejeu de 007 seul, rejouer la 122 referme l\'exécution des quatre robots et laisse porte', () => {
    for (const ro of ROBOTS) egal(peutExecuter('base_007', ro), 'f', `${ro} après 007 puis 122`);
    egal(peutExecuter('base_007', 'porte'), 't', 'porte');
  });
  verifier('T1-1 la 082 d\'avant et celle d\'aujourd\'hui ne diffèrent que par la reprise R7 (une ligne retirée, sept ajoutées)', () => {
    const d = spawnSync('diff', [path.join(ANCIEN, 'migrations', n082), path.join(dossierNeuf, n082)], { encoding: 'utf8' }).stdout.split('\n');
    egal([d.filter((l) => l.startsWith('< ')).length, d.filter((l) => l.startsWith('> ')).length], [1, 7], 'lignes retirées / ajoutées');
  });
  // ———— T60 (199) : payer AVANT d'installer 199, installer, puis défaire et laisser la routine noter les montants (C6 sans clé, C12, C13 à l'installation, C15).
  const f199 = path.join(dossierNeuf, neuves.find((f) => f.startsWith('199')));
  sql('postgres', 'create database base_199');
  for (const f of neuves.filter((x) => !x.startsWith('199') && !x.startsWith('200') && !x.startsWith('252'))) jouer('base_199', path.join(dossierNeuf, f));
  sql('base_199', `grant porte, ${ROBOTS.join(', ')} to current_user with set true, inherit false`);
  const E = ESPACES[0];
  jouer('base_199', ecrireScript('semis199.sql', `${ENTETE(E, 'migration')}\n${SEMIS(E, 'T60')}`));
  const ECH = (num) => `(select v.echeance_id from public.tresorerie_v_echeances v where v.numero = '${num}')`;
  jouerEnPorte('base_199', E, 'alice@exemple.test', `
do $$ begin
  perform public.tresorerie_regler(${ECH('F-1')}, public.tresorerie_aujourdhui(), 'virement');
  perform public.tresorerie_regler(${ECH('F-2')}, public.tresorerie_aujourdhui(), 'cheque');
  perform public.tresorerie_remettre_a_payer(${ECH('F-2')});
  perform public.tresorerie_regler(${ECH('FA-T60')}, public.tresorerie_aujourdhui(), 'virement');   -- payée avant 199 : non figée à l'installation
end $$;`, 'payer.sql');
  const avant199 = lire('base_199');
  const colonnes199 = colonnesVue('base_199');
  jouer('base_199', f199);
  verifier('C12 (199) avant / après la migration sur une base avec des données : mêmes lignes, mêmes montants, mêmes colonnes de la vue', () => {
    egal(lire('base_199'), avant199, 'lecture');
    egal(colonnesVue('base_199'), colonnes199, 'colonnes');
  });
  const ETAT = (num) => `select 'R|' || (e.regle_le is not null) || '|' || coalesce(e.montant_regle::text, '-') from public.tresorerie_echeances e where e.id = ${ECH(num)};`;
  verifier('C6 (199, sans clé) défaire un « Remettre à payer » écrit AVANT 199 : la ligne redevient payée, sans montant inventé', () => {
    const r = jouerEnPorte('base_199', E, 'alice@exemple.test', `
do $$ begin
  perform public.tresorerie_defaire((select h.id from public.tresorerie_historique h where h.action = 'remettre_a_payer' order by h.ordre desc limit 1));
end $$;
${ETAT('F-2')}`, 'defaire199.sql');
    egal(r, ['R|true|-'], 'payée ; ligne saisie à la main : aucun montant noté');
  });
  const ROUTINE = `
select set_config('app.utilisateur', 'robot:routine', false), set_config('app.par_ou', 'robot:routine', false);
select 'R|liste|' || count(*) from public.tresorerie_pont_a_figer();
do $$ declare r record; begin for r in select cible_id from public.tresorerie_pont_a_figer() loop perform public.tresorerie_pont_figer(r.cible_id); end loop; end $$;
select 'R|apres|' || count(*) from public.tresorerie_pont_a_figer();
`;
  verifier('C13 (199, installation) une ligne des Achats payée et non notée est notée par la routine, une seule fois', () => {
    egal(jouerEnPorte('base_199', E, 'alice@exemple.test', ROUTINE, 'routine.sql'), ['R|liste|1', 'R|apres|0'], 'liste avant / après');
    egal(jouerEnPorte('base_199', E, 'alice@exemple.test', ETAT('FA-T60'), 'etat.sql'), ['R|true|90.00'], 'montant noté');
  });
  const figes199 = () => jouerEnPorte('base_199', E, 'alice@exemple.test', "select 'R|' || coalesce(string_agg(e.id || ':' || e.montant_regle, ',' order by e.id), '') from public.tresorerie_echeances e where e.montant_regle is not null;", 'figes.sql');
  const avantRejeu199 = figes199();
  for (const prefixe of ['082', '122', '129', '199', '252']) jouer('base_199', path.join(dossierNeuf, neuves.find((f) => f.startsWith(prefixe))));
  verifier('C15 (199) rejeu de 082, 122, 129 puis 199 : aucune erreur, montants notés intacts, vue de 199', () => {
    egal(figes199(), avantRejeu199, 'montants notés');
    egal(md5Vue('base_199'), md5Vue('base_b'), 'texte de la vue');
  });
  // ———— T60 lot B (200) : rejeu de 101 et 199 puis 200, et retour arrière joué deux fois puis 200 (B15).
  const f200 = path.join(dossierNeuf, neuves.find((f) => f.startsWith('200')));
  const corps200 = () => sql('base_199', "select md5(string_agg(pg_get_functiondef(p.oid), '' order by p.proname)) from pg_proc p where p.pronamespace = 'public'::regnamespace and p.proname in ('tresorerie_decouper_interne', 'tresorerie_reporter_paiement')")
    + sql('base_199', "select md5(pg_get_viewdef('public.tresorerie_v_meme_payee'::regclass)) || has_function_privilege('porte', 'public.tresorerie_reporter_paiement(uuid,uuid)', 'execute')");
  jouer('base_199', f200);
  const avant200 = corps200();
  for (const prefixe of ['101', '199', '200', '252']) jouer('base_199', path.join(dossierNeuf, neuves.find((f) => f.startsWith(prefixe))));
  for (let n = 0; n < 2; n += 1) exiger(psql('base_199', ['-1', '-f', path.join(ICI, 'scripts', '200-revenir.sql')]), `retour arrière 200, passage ${n + 1}`);
  verifier('B15 (200) après 200-revenir.sql : la vue n\'existe plus, les montants notés restent intacts', () => {
    egal(sql('base_199', "select to_regclass('public.tresorerie_v_meme_payee') is null"), 't', 'vue');
    egal(figes199(), avantRejeu199, 'montants notés');
  });
  jouer('base_199', f200);
  verifier('B15 (200) rejeu de 101, 199 puis 200, et 200 après son retour arrière : mêmes fonctions, même vue, même droit', () => {
    egal(corps200(), avant200, 'fonctions, vue et droit');
    egal(figes199(), avantRejeu199, 'montants notés');
  });
  // ———— 252 : retour arrière joué deux fois, puis 252 : la colonne et les notes restent, « Corriger » retrouve la note.
  const connaitNote = () => sql('base_199', "select position('note_trop_longue' in prosrc) > 0 from pg_proc where oid = 'public.tresorerie_corriger_ligne(uuid,jsonb)'::regprocedure");
  for (let n = 0; n < 2; n += 1) exiger(psql('base_199', ['-1', '-f', path.join(ICI, 'scripts', '252-revenir.sql')]), `retour arrière 252, passage ${n + 1}`);
  verifier('252 après 252-revenir.sql : la colonne reste, « Corriger » ne connaît plus la note', () => {
    egal(sql('base_199', "select count(*) from pg_attribute where attrelid = 'public.tresorerie_lignes'::regclass and attname = 'note' and not attisdropped"), '1', 'colonne');
    egal(connaitNote(), 'f', 'fonction');
  });
  jouer('base_199', path.join(dossierNeuf, neuves.find((f) => f.startsWith('252'))));
  verifier('252 rejouée après son retour arrière : « Corriger » connaît de nouveau la note', () => egal(connaitNote(), 't', 'fonction'));
  console.log(`Durée totale de l'essai : ${Math.round((Date.now() - debutTotal) / 1000)} s.`);
}

try {
  principal();
} catch (e) {
  echecs += 1;
  console.error(`\n${e.message}`);
} finally {
  if (!jetable.ranger()) echecs += 1;
}
console.log(echecs ? `\n${echecs} échec(s).` : '\nTout est vert : essai « base d\'avant » de la 122 (T1-1, T1-2, T1-9, T1-12, T1-17, T1-18).');
process.exit(echecs ? 1 : 0);
