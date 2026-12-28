#!/usr/bin/env node
// Essai « ANCIENNE BASE » de la migration 050 (espace_id sur toutes les tables, 02/12/2026), sur des PostgreSQL 17 JETABLES, comme Cloud SQL :
// tout est joué par un compte d'administration NI superutilisateur NI BYPASSRLS (la sécurité par ligne forcée s'applique à lui).
//   1. base A = les migrations d'AVANT 050 (lues dans l'historique Git : git show <sha>:outils/base/migrations/…), jouées deux fois, puis des
//      lignes d'essai dans DEUX espaces (peupler() des aides d'avant : référentiels, factures, scans, décisions, journal) ;
//   2. gardes : 001 et 013 réécrites refusent de se jouer sur la base A (« jouer d'abord 050 ») ;
//   3. le FLUX D'INSTALLATION de 050, celui de la vraie base : un fichier pilote « begin; 050-avant ; 050 ; 001 … 050 ; 050-apres dans chaque
//      espace ; commit; », lancé par psql -X -v ON_ERROR_STOP=1 avec lock_timeout=5s ; d'abord une répétition à blanc (rollback).
//      « 001 … 050 » : les migrations qui existaient le jour de l'installation de 050, PAS celles d'après (ménage du 05/12/2026). La comparaison
//      050-apres refuse, à raison, un rejeu qui apporte d'autres migrations que 050 (leurs lignes de registre sont « en trop » : en-tête de
//      scripts/050-avant.sql, point 0). Les migrations d'après 050 s'installent ensuite, comme sur la vraie base : point 6 bis ;
//   4. données : aucune ligne d'un espace perdue ni changée (mêmes comptes, mêmes id, journal compris : 050 n'écrit rien dans un espace hors
//      registre et mode d'emploi) ; les lignes d'avant du registre et du mode d'emploi sont au modèle, MÊMES identifiants ; chaque espace a sa
//      copie exacte, lue sous le rôle porte ; déclencheurs actifs, sécurité par ligne forcée partout ;
//   5. empreinte du schéma (empreinte-schema.sql) de la base A installée = celle d'une base B neuve, à UNE différence connue près : la place
//      de la colonne espace_id dans les trois tables converties (ajoutée en dernier ; sur une base neuve elle vient avant les colonnes
//      ajoutées par les migrations suivantes). Sont mis de côté : le rang des colonnes de ces trois tables, et le corps (md5) des quatre fonctions de
//      CORPS_PROPRE_A_LA_BASE, différent exprès d'une base à l'autre (la forme des trois fonctions de date est contrôlée à la place) ;
//   6. le flux rejoué sur la base A installée ne change rien ;
//   6 bis. les migrations d'APRÈS 050, par le flux d'une installation suivante (rejeu complet 001 … dernière, une transaction) : aucune ligne
//      d'avant perdue ni changée, journal en ajout seul, les lignes d'avant du modèle gardent leur identifiant ; rejoué : rien ne change, à UNE exception
//      près : chaque rejeu de 120 repose cinq anciennes étiquettes que 129 retire aussitôt, soit exactement cinq lignes de journal par espace ;
//   7. les fichiers de tests d'aujourd'hui passent sur une copie de la base A installée (sauf 15, qui rejoue 010 à sa façon, et 51, qui part
//      d'une base sans aucun espace). Les tests écrits pour une base neuve (listes ALLUMES et SANS_FACTURE de E9) reçoivent l'état qu'ils
//      demandent : interrupteur « contrôles passés » allumé sur leur copie, ou base A sans aucune facture, installée par le même flux ;
//   8. RETOUR ARRIÈRE sur une copie de la base A juste après 050 (avant les migrations suivantes : 050-revenir ne défait que 050) :
//      050-revenir puis les migrations d'avant, en une transaction : empreinte du schéma (script d'avant)
//      IDENTIQUE à celle de la base A d'origine, mêmes données, mêmes lignes de structure (mêmes identifiants).
// Lit l'historique Git : PAS dans la coche des tests (lancé à la main, comme tester-renommage.mjs et tester-porte.mjs) :
//   node outils/base/tester-espace-partout.mjs [--depuis <sha>] [--garder] [--partie i/n]
// --partie (GitHub) : seuls les fichiers de tests de E9 sont répartis (part-essai.js) ; tout le reste est joué par chaque part.
// Par la file d'attente du Mac : ajouter « --blocage 0 » (la durée maximale reste) : le serveur jetable est détaché par pg_ctl, la file ne voit pas
// son travail et arrête à tort l'essai pendant E9 (tous les fichiers de tests, plusieurs dizaines de minutes).
// <sha> : le commit d'AVANT 050 (défaut 9803be45 : main avant la PR, migrations 001 à 049). Avec --garder, les empreintes avant / après sont
// écrites dans le dossier temporaire (empreinte-avant.txt, empreinte-apres.txt).
// Prudence : refuse PGHOST / PGHOSTADDR / DATABASE_URL ; prise locale seulement (listen_addresses vide) ; arrêt par « pg_ctl stop -D » ;
// efface seulement le dossier temporaire qu'il a créé. Aucune vraie base, aucun réseau.
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { scriptDuRejeu } from './liste-migrations.js';
import baseJetable from './base-jetable.js';
import partEssai from './part-essai.js';
import { sansAutovacuum } from './sans-autovacuum.js';

if (process.env.PGHOST || process.env.PGHOSTADDR || process.env.DATABASE_URL) {
  console.error('Refus : PGHOST, PGHOSTADDR ou DATABASE_URL est défini. Ce script ne joue que sur une base jetable : retire ces variables.');
  process.exit(2);
}
const ICI = path.dirname(fileURLToPath(import.meta.url));
const RACINE_DEPOT = path.join(ICI, '..', '..');
const iDepuis = process.argv.indexOf('--depuis');
const DEPUIS = iDepuis > 0 ? process.argv[iDepuis + 1] : '9803be45';
if (!/^[0-9a-f]{7,40}$/.test(DEPUIS ?? '')) { console.error('--depuis attend un identifiant de commit (7 à 40 caractères hexadécimaux).'); process.exit(2); }
const GARDER = process.argv.includes('--garder');
const PARTIE = partEssai.lirePartie(process.argv);
const BIN = process.env.PG_BIN || path.join(os.homedir(), 'Applications/Postgres.app/Contents/Versions/17/bin');
for (const n of ['initdb', 'pg_ctl', 'psql']) if (!fs.existsSync(path.join(BIN, n))) { console.error(`Introuvable : ${path.join(BIN, n)}`); process.exit(2); }
const ENV = { PATH: process.env.PATH || '/usr/bin:/bin', HOME: os.homedir(), TMPDIR: os.tmpdir(), LC_ALL: 'C' };
const ADMIN = 'admin_cloudsql';
const ESPACES = ['espace-e1', 'espace-e2'];
const MODELE = 'modele-base';
const STRUCTURE = ['registre_tables', 'mode_emploi_objets', 'mode_emploi_champs'];

// Sans --garder, le dossier est effacé même après un échec (base-jetable.js).
const jetable = baseJetable.creer('pep-', { bin: BIN, garder: GARDER });
const racine = jetable.dossier;
const REJEU = path.join(racine, 'toutes_migrations.sql');   // le rejeu complet du test 56 (\i :toutes_migrations), comme tester.js
const D = path.join(racine, 'd');
const ANCIEN = path.join(racine, 'ancien');                         // migrations, aides et empreinte d'avant, lues dans Git
const port = 55001 + Math.floor(Math.random() * 4900);
let echecs = 0;

const lancer = (n, a, plus = {}) => baseJetable.siInterrompu(spawnSync(path.join(BIN, n), a, { encoding: 'utf8', env: { ...ENV, ...plus }, maxBuffer: 64 * 1024 * 1024 }));
const git = (args) => {
  const r = spawnSync('git', args, { cwd: RACINE_DEPOT, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
  if (r.status) throw new Error(`git ${args.join(' ')} : ${r.stderr}`);
  return r.stdout;
};
const psqlEn = (qui, base, args, plus = {}) => lancer('psql', ['-X', '-q', '-v', 'ON_ERROR_STOP=1', '-h', racine, '-p', String(port), '-U', qui, '-d', base, '-v', `toutes_migrations=${REJEU}`, ...args],
  { PGOPTIONS: '-c client_min_messages=warning', ...plus });
const sqlSuper = (texte) => exiger(psqlEn('plan_admin', 'postgres', ['-At', '-c', texte]), texte);
// Autovacuum éteint quand le fichier joué rejoue toutes les migrations en une transaction (sans-autovacuum.js).
const psql = (base, args, plus) => sansAutovacuum(sqlSuper, args.includes('-f') ? args[args.indexOf('-f') + 1] : null, () => psqlEn(ADMIN, base, args, plus));
const exiger = (r, quoi) => { if (r.status !== 0) throw new Error(`${quoi} :\n${r.stderr}${r.stdout}`); return r.stdout; };
const sql = (base, texte) => exiger(psql(base, ['-At', '-c', texte]), texte.slice(0, 80)).trim();
const jouer = (base, fichier) => exiger(psql(base, ['-f', fichier]), `${base} ${path.basename(fichier)}`);
const copier = (modele, nom) => sql('postgres', `create database ${nom} template ${modele}`);
function verifier(nom, fn) {
  try { fn(); console.log(`ok   ${nom}`); } catch (e) { echecs += 1; console.log(`ÉCHEC ${nom} : ${e.message}`); }
}
const egal = (trouve, attendu, quoi) => { if (JSON.stringify(trouve) !== JSON.stringify(attendu)) throw new Error(`${quoi} : attendu ${JSON.stringify(attendu).slice(0, 400)}, trouvé ${JSON.stringify(trouve).slice(0, 400)}`); };

// Les lignes d'essai de la base A, par les chemins normaux (rôle porte, une personne ; peupler() des tests d'avant). Données INVENTÉES.
const SEMIS = `
\\ir aides.inc
select set_config('app.par_ou', 'ecran', false);
set role porte;
create temp table e1 as select * from pg_temp.peupler('${ESPACES[0]}', 'MARQE1', '7810001');
create temp table e2 as select * from pg_temp.peupler('${ESPACES[1]}', 'MARQE2', '7820001');
reset role;
`;

// Données d'un espace, vues par le compte d'administration (sécurité par ligne : il ne voit que l'espace posé). Une ligne par table hors
// structure : nombre de lignes et empreinte des id ; plus chaque ligne du journal. Fonction temporaire : rien n'est écrit dans la base.
const RELEVE = (espace) => `
select set_config('app.espace_id', '${espace}', false);
create or replace function pg_temp.releve() returns table(l text) language plpgsql as $f$
declare t record; v_n bigint; v_h text;
begin
  for t in select c.relname from pg_class c where c.relnamespace = 'public'::regnamespace and c.relkind in ('r', 'p')
            and c.relname not in ('registre_tables', 'mode_emploi_objets', 'mode_emploi_champs') order by 1 loop
    execute format('select count(*), md5(coalesce(string_agg(to_jsonb(x)->>''id'' || coalesce(to_jsonb(x)->>''modifie_le'', ''''), '','' order by to_jsonb(x)->>''id''), '''')) from public.%I x', t.relname) into v_n, v_h;
    l := format('table|%s|%s|%s', t.relname, v_n, v_h); return next;
  end loop;
end $f$;
select l from pg_temp.releve()
union all select format('journal|%s|%s|%s|%s|%s|%s', id, table_nom, action, qui, par_ou, espace_id) from public.journal_modifications
order by 1;
`;
const releve = (base, espace) => sql(base, RELEVE(espace)).split('\n').filter((l) => l && !l.startsWith('espace-'));
// Les lignes de structure : « table|clé|id|contenu » (contenu sans id, espace, ni « qui, quand, par où » ; l'archivage par oui / non).
// espace = null : base d'avant 050 (tables sans espace) ; sinon l'espace est posé (sous le rôle demandé) et filtré.
const STRUCTURE_SQL = (espace, role) => `
${espace ? `select set_config('app.espace_id', '${espace}', false);` : ''}
${role ? `set role ${role};` : ''}
${STRUCTURE.map((t, i) => `select '${t}|' || ${['x.nom_table', 'x.objet', "x.objet || '.' || x.champ"][i]} || '|' || x.id || '|' ||
  ((to_jsonb(x) - array['id', 'espace_id', 'cree_le', 'cree_par', 'modifie_le', 'modifie_par', 'archive_le', 'archive_par', 'par_ou']) || jsonb_build_object('archive', x.archive_le is not null))::text
  from public.${t} x ${espace ? `where x.espace_id = '${espace}'` : ''}`).join('\nunion all\n')}
order by 1;
`;
const structure = (base, espace, role = null) => sql(base, STRUCTURE_SQL(espace, role)).split('\n').filter((l) => STRUCTURE.some((t) => l.startsWith(`${t}|`)));
const sansId = (lignes) => lignes.map((l) => { const p = l.split('|'); return [p[0], p[1], ...p.slice(3)].join('|'); }).sort();
const ids = (lignes) => lignes.map((l) => l.split('|').slice(0, 3).join('|')).sort();
// Les deux différences attendues de contenu entre avant et après 050 (les mêmes que scripts/050-apres.sql).
const attendu = (lignes) => lignes
  .filter((l) => !(l.startsWith('mode_emploi_champs|') && STRUCTURE.some((t) => l.startsWith(`mode_emploi_champs|${t}.espace_id|`))))
  .map((l) => (STRUCTURE.some((t) => l.startsWith(`registre_tables|${t}|`)) ? l.replace(/"explication": "[^"]*"/, '"explication": "…"') : l));
// Les fonctions dont le CORPS est propre à chaque base, exprès. sans_validation_actif (182) : l'interrupteur « contrôles passés », allumé sur une base
// neuve, éteint sur une base qui avait déjà des factures. Les trois autres (104, 114, 139) : créées une seule fois avec l'heure d'installation de leur base.
const DATES_D_INSTALLATION = ['r1_installee_le', 'liens_arrivee_installee_le', 'bl_lecture_depuis'];
const CORPS_PROPRE_A_LA_BASE = ['sans_validation_actif', ...DATES_D_INSTALLATION];
// Seul leur md5 est masqué : le reste de leur ligne (retour, definer, volatilité, réglages, langue) reste comparé.
const sansCorpsPropre = (empreinte) => empreinte.replace(new RegExp(`^(fonction\\|(?:${CORPS_PROPRE_A_LA_BASE.join('|')})\\(\\)\\|.*?\\|md5=)[0-9a-f]+`, 'gm'), '$1---');
// Ce que leur md5 ne dit plus : le corps des trois fonctions de date est « select '<date et heure>'::timestamptz », et rien d'autre.
const datesMalFormees = (base) => DATES_D_INSTALLATION.filter((f) => sql(base,
  `select count(*) from pg_proc where pronamespace = 'public'::regnamespace and proname = '${f}' and prosrc ~ $x$^\\s*select\\s+'\\d{4}-\\d\\d-\\d\\d \\d\\d:\\d\\d:\\d\\d(\\.\\d+)?[+-]\\d\\d(:\\d\\d)?'::timestamptz\\s*;?\\s*$$x$`) !== '1');
// L'installation suivante rejouée (E12) : la seule différence de données admise, par espace. 120 repose cinq anciennes étiquettes, 129 les retire aussitôt.
function egalAuxCinqEtiquettesPres(apres, avant, espace) {
  const la = new Set(apres); const ici = new Set(avant);
  const compteJournal = (x) => Number(x.find((l) => l.startsWith('table|journal_modifications|'))?.split('|')[2]);
  egal(avant.filter((l) => !la.has(l) && !l.startsWith('table|journal_modifications|')), [], `${espace} : lignes perdues ou changées`);
  const plus = apres.filter((l) => !ici.has(l) && !l.startsWith('table|journal_modifications|'));
  const forme = new RegExp(`^journal\\|\\d+\\|crmsql_etiquettes\\|insert\\|migration\\|\\|${espace}$`);
  egal(plus.filter((l) => !forme.test(l)), [], `${espace} : lignes en plus d'une autre forme`);
  egal(plus.length, 5, `${espace} : nombre de lignes de journal en plus`);
  egal(compteJournal(apres) - compteJournal(avant), 5, `${espace} : compte du journal`);
  const etiquettes = (x) => x.filter((l) => l.startsWith('table|crmsql_etiquettes|'));
  egal(etiquettes(avant).length, 1, `${espace} : ligne de compte des étiquettes`);
  egal(etiquettes(apres), etiquettes(avant), `${espace} : aucune ancienne étiquette ne reste`);
}
// Le rang des colonnes des trois tables converties, seule autre différence d'empreinte admise entre une base convertie et une base neuve.
const sansRang = (empreinte) => empreinte.split('\n').map((l) => l.replace(/^(colonne\|(?:registre_tables|mode_emploi_objets|mode_emploi_champs)\|)\d{3}\|/, '$1---|')).sort();

function principal() {
  const debutTotal = Date.now();
  // ———— Les migrations, les aides et l'empreinte d'AVANT, lues dans l'historique Git (jamais le dossier de travail).
  fs.mkdirSync(path.join(ANCIEN, 'migrations'), { recursive: true });
  fs.mkdirSync(path.join(ANCIEN, 'tests'), { recursive: true });
  const anciennes = git(['ls-tree', '--name-only', `${DEPUIS}:outils/base/migrations/`]).split('\n').filter((f) => f.endsWith('.sql')).sort();
  if (!anciennes.length || anciennes.some((f) => f.startsWith('050'))) throw new Error(`${DEPUIS} : migrations d'avant introuvables (ou 050 déjà là)`);
  for (const f of anciennes) fs.writeFileSync(path.join(ANCIEN, 'migrations', f), git(['show', `${DEPUIS}:outils/base/migrations/${f}`]));
  fs.writeFileSync(path.join(ANCIEN, 'tests', 'aides.inc'), git(['show', `${DEPUIS}:outils/base/tests/aides.inc`]));
  fs.writeFileSync(path.join(ANCIEN, 'empreinte-schema.sql'), git(['show', `${DEPUIS}:outils/base/empreinte-schema.sql`]));
  fs.writeFileSync(path.join(ANCIEN, 'tests', 'semis.sql'), SEMIS);
  const dossierNeuf = path.join(ICI, 'migrations');
  const neuves = fs.readdirSync(dossierNeuf).filter((f) => f.endsWith('.sql')).sort();
  const n050 = neuves.find((f) => f.startsWith('050'));
  if (!n050) throw new Error('050 introuvable dans outils/base/migrations');
  // Les migrations du jour de l'installation de 050 (001 à 050) : celles que le flux de 050 rejoue. Celles d'après s'installent ensuite (rejeu complet).
  const jusqua050 = neuves.filter((f) => f.slice(0, 3) <= '050');
  const dApres050 = neuves.filter((f) => f.slice(0, 3) > '050');
  if (jusqua050.at(-1) !== n050) throw new Error('la dernière migration du flux de 050 devrait être 050');
  console.log(`Base A : ${anciennes.length} migrations de ${DEPUIS} ; base B : ${neuves.length} migrations d'aujourd'hui (flux de 050 : 001 à 050 ; puis ${dApres050.length} migration(s) d'après 050).`);

  // ———— Serveur jetable et compte d'administration « comme Cloud SQL ».
  exiger(lancer('initdb', ['-D', D, '-U', 'plan_admin', '--auth=trust', '-E', 'UTF8', '--locale=C', '--no-instructions']), 'initdb');
  exiger(lancer('pg_ctl', ['start', '-D', D, '-w', '-t', '60', '-l', path.join(racine, 'log'), '-o', `-k "${racine}" -p ${port} -c listen_addresses='' -c fsync=off -c log_min_messages=warning`]), 'démarrage');
  exiger(psqlEn('plan_admin', 'postgres', ['-c', `create role ${ADMIN} login createrole createdb nosuperuser nobypassrls noreplication`]), 'compte');
  egal(sql('postgres', 'select rolsuper::text || rolbypassrls::text from pg_roles where rolname = current_user'), 'falsefalse', 'compte ni superutilisateur ni BYPASSRLS');

  // ———— Base B : les migrations d'aujourd'hui, deux passages (comme tester.js).
  sql('postgres', 'create database base_b');
  for (let passe = 0; passe < 2; passe += 1) for (const f of neuves) jouer('base_b', path.join(dossierNeuf, f));
  const empreinteB = exiger(psql('base_b', ['-At', '-f', path.join(ICI, 'empreinte-schema.sql')]), 'empreinte B');

  // ———— Base A : les migrations d'avant, deux passages, puis les lignes d'essai.
  sql('postgres', 'create database base_a');
  for (let passe = 0; passe < 2; passe += 1) for (const f of anciennes) jouer('base_a', path.join(ANCIEN, 'migrations', f));
  sql('base_a', 'grant porte, robot_reflets, indicateurs to current_user with set true, inherit false');
  copier('base_a', 'base_vide');   // la même base d'avant SANS aucune ligne d'essai, pour les tests de E9 qui demandent une base sans facture
  jouer('base_a', path.join(ANCIEN, 'tests', 'semis.sql'));
  const empreinteAvant = exiger(psql('base_a', ['-At', '-f', path.join(ANCIEN, 'empreinte-schema.sql')]), 'empreinte A avant');
  const avant = Object.fromEntries(ESPACES.map((e) => [e, releve('base_a', e)]));
  const structureAvant = structure('base_a', null);
  copier('base_a', 'base_a_origine');
  verifier('E0 la base A d\'avant : des factures et un journal dans deux espaces ; registre et mode d\'emploi remplis, sans espace_id', () => {
    for (const e of ESPACES) {
      const f = avant[e].find((l) => l.startsWith('table|factures_identite|'));
      if (!f || f.split('|')[2] === '0') throw new Error(`${e} : pas de facture`);
      if (avant[e].filter((l) => l.startsWith('journal|')).length < 10) throw new Error(`${e} : journal presque vide`);
    }
    for (const t of STRUCTURE) if (structureAvant.filter((l) => l.startsWith(`${t}|`)).length < 30) throw new Error(`${t} : presque vide`);
    egal(sql('base_a', "select count(*) from pg_attribute where attname = 'espace_id' and attrelid in ('public.registre_tables'::regclass, 'public.mode_emploi_objets'::regclass, 'public.mode_emploi_champs'::regclass)"), '0', 'colonnes espace_id');
  });

  // ———— Gardes : 001 et 013 réécrites refusent la base A.
  verifier('E1 001 et 013 réécrites refusent de se jouer sur une base d\'avant 050 (« jouer d\'abord 050 »)', () => {
    for (const f of neuves.filter((x) => /^(001|013)_/.test(x))) {
      const nom = `garde_${f.slice(0, 3)}`;
      copier('base_a', nom);
      const g = psql(nom, ['-f', path.join(dossierNeuf, f)]);
      if (g.status === 0 || !/jouer d'abord 050/.test(g.stderr)) throw new Error(`${f} aurait dû refuser : ${g.stderr.slice(0, 300)}`);
    }
  });

  // ———— Le flux d'installation (fichier pilote), chronométré, verrous relevés juste avant la fin.
  const pilote = (fin, espaces = ESPACES) => {
    const lignes = ['\\set ON_ERROR_STOP on', 'begin;',
      `\\i ${path.join(ICI, 'scripts', '050-avant.sql')}`,
      `\\i ${path.join(dossierNeuf, n050)}`, ...jusqua050.map((f) => `\\i ${path.join(dossierNeuf, f)}`),
      ...[MODELE, ...espaces].flatMap((e) => [`select set_config('app.espace_id', '${e}', true);`, `\\i ${path.join(ICI, 'scripts', '050-apres.sql')}`]),
      "select set_config('app.espace_id', '', true);",
      "select 'VERROU|' || mode || '|' || count(*) from pg_locks where pid = pg_backend_pid() and locktype = 'relation' group by mode order by mode;",
      "select 'VERROU_EXCLUSIF_TABLES|' || count(*) from pg_locks l join pg_class c on c.oid = l.relation where l.pid = pg_backend_pid() and l.mode = 'AccessExclusiveLock' and c.relkind in ('r', 'p');",
      `${fin};`];
    const p = path.join(racine, `pilote-${fin}-${espaces.length}.sql`);
    fs.writeFileSync(p, `${lignes.join('\n')}\n`);
    return p;
  };
  // Une installation SUIVANTE (les migrations d'après 050) : le rejeu complet, de 001 à la dernière, en une transaction (« tout rejeu va jusqu'à la dernière »).
  const piloteSuite = () => {
    const p = path.join(racine, 'pilote-suite.sql');
    fs.writeFileSync(p, `${['\\set ON_ERROR_STOP on', 'begin;', ...neuves.map((f) => `\\i ${path.join(dossierNeuf, f)}`), 'commit;'].join('\n')}\n`);
    return p;
  };
  const OPTIONS = { PGOPTIONS: '-c client_min_messages=warning -c lock_timeout=5s' };
  copier('base_a', 'base_a_blanc');
  const blanc = psql('base_a_blanc', ['-At', '-f', pilote('rollback')], OPTIONS);
  verifier('E2 répétition à blanc (même flux, comparaison avant / après comprise, terminé par rollback) : propre, et rien n\'a changé', () => {
    exiger(blanc, 'répétition à blanc');
    egal(releve('base_a_blanc', ESPACES[0]), avant[ESPACES[0]], 'données après rollback');
    egal(structure('base_a_blanc', null), structureAvant, 'registre et mode d\'emploi après rollback');
  });
  const debut = Date.now();
  const flux = psql('base_a', ['-At', '-f', pilote('commit')], OPTIONS);
  const duree = Date.now() - debut;
  exiger(flux, 'flux d\'installation');
  const verrous = flux.stdout.split('\n').filter((l) => l.startsWith('VERROU'));
  console.log(`Flux d'installation sur la base A : ${duree} ms (base jetable, quelques dizaines de lignes par table).`);
  console.log(`Verrous tenus juste avant le commit : ${verrous.map((l) => l.replace(/^VERROU(_EXCLUSIF_TABLES)?\|/, (m, x) => (x ? 'tables en AccessExclusive : ' : ''))).join(' ; ')}`);

  // ———— Données.
  const apres = Object.fromEntries(ESPACES.map((e) => [e, releve('base_a', e)]));
  verifier('E3 aucune ligne d\'un espace perdue ni changée : mêmes tables, mêmes lignes, mêmes id, même « modifié le », même journal (050 n\'y écrit rien)', () => {
    for (const e of ESPACES) egal(apres[e], avant[e], `${e} : données`);
  });
  const modeleApres = structure('base_a', MODELE);
  verifier('E4 les lignes d\'avant du registre et du mode d\'emploi sont au modèle : mêmes identifiants, même contenu (aux deux différences attendues près)', () => {
    const idsAvant = new Set(ids(structureAvant));
    const idsApres = ids(modeleApres);
    for (const l of idsAvant) if (!idsApres.includes(l)) throw new Error(`ligne d'avant absente du modèle (ou identifiant changé) : ${l}`);
    const nouvelles = idsApres.filter((l) => !idsAvant.has(l));
    egal(nouvelles.map((l) => l.split('|').slice(0, 2).join('|')).sort(), STRUCTURE.map((t) => `mode_emploi_champs|${t}.espace_id`).sort(), 'seules lignes nouvelles : espace_id des trois tables');
    egal(sansId(attendu(modeleApres)), sansId(attendu(structureAvant)), 'contenu du modèle = contenu d\'avant');
  });
  verifier('E5 chaque espace a sa copie exacte du modèle, lue sous le rôle porte ; ses lignes sont les siennes ; un espace inconnu ne lit rien', () => {
    sql('base_a', 'grant porte, robot_reflets, indicateurs to current_user with set true, inherit false');
    const vus = new Set(ids(modeleApres).map((l) => l.split('|')[2]));
    for (const e of ESPACES) {
      const copie = structure('base_a', e, 'porte');
      egal(sansId(copie), sansId(modeleApres), `${e} : copie = modèle`);
      for (const l of ids(copie)) { const id = l.split('|')[2]; if (vus.has(id)) throw new Error(`${e} : identifiant partagé avec un autre espace : ${l}`); vus.add(id); }
    }
    egal(sql('base_a', "select set_config('app.espace_id', 'espace-inconnu', false); set role porte; select (select count(*) from public.registre_tables) + (select count(*) from public.mode_emploi_objets) + (select count(*) from public.mode_emploi_champs)").split('\n').pop(), '0', 'espace inconnu');
    egal(sql('base_a', "set role porte; select (select count(*) from public.registre_tables) + (select count(*) from public.mode_emploi_objets) + (select count(*) from public.mode_emploi_champs)"), '0', 'sans espace');
  });
  verifier('E6 tous les déclencheurs actifs ; sécurité par ligne forcée et espace_id obligatoire sur TOUTES les tables', () => {
    egal(sql('base_a', "select count(*) from pg_trigger g join pg_class c on c.oid = g.tgrelid where c.relnamespace = 'public'::regnamespace and not g.tgisinternal and g.tgenabled <> 'O'"), '0', 'déclencheurs coupés');
    egal(sql('base_a', "select coalesce(string_agg(c.relname, ','), '') from pg_class c where c.relnamespace = 'public'::regnamespace and c.relkind in ('r', 'p') and not (c.relrowsecurity and c.relforcerowsecurity and exists (select 1 from pg_attribute a where a.attrelid = c.oid and a.attname = 'espace_id' and a.attnotnull and not a.attisdropped))"), '', 'tables sans espace ou sans sécurité forcée');
  });

  // ———— Le même flux rejoué sur la base déjà installée ne change rien (état « juste après 050 »).
  const empreinte050 = exiger(psql('base_a', ['-At', '-f', path.join(ICI, 'empreinte-schema.sql')]), 'empreinte A après 050');
  verifier('E8 le flux rejoué sur la base A déjà installée : même schéma, mêmes données, mêmes lignes de structure (modèle et espaces), aucune ligne de journal', () => {
    const copieAvant = Object.fromEntries(ESPACES.map((e) => [e, ids(structure('base_a', e))]));
    exiger(psql('base_a', ['-At', '-f', pilote('commit')], OPTIONS), 'second flux');
    egal(exiger(psql('base_a', ['-At', '-f', path.join(ICI, 'empreinte-schema.sql')]), 'empreinte A bis'), empreinte050, 'schéma');
    for (const e of ESPACES) { egal(releve('base_a', e), apres[e], `${e} : données`); egal(ids(structure('base_a', e)), copieAvant[e], `${e} : mêmes lignes de structure`); }
    egal(structure('base_a', MODELE), modeleApres, 'modèle');
  });

  // ———— La base A « juste après 050 » est mise de côté pour le retour arrière (E10) : 050-revenir ne défait que 050, pas les migrations d'après.
  copier('base_a', 'base_a_050');

  // ———— Les migrations d'APRÈS 050, par le flux d'une installation suivante (rejeu complet, une transaction).
  let apresSuite = null; let modeleSuite = null;
  verifier(`E11 les ${dApres050.length} migration(s) d'après 050 (rejeu complet 001 → dernière, une transaction) : aucune ligne d'avant perdue ni changée, journal en ajout seul, les lignes d'avant du modèle gardent leur identifiant`, () => {
    exiger(psql('base_a', ['-At', '-f', piloteSuite()], OPTIONS), 'installation des migrations d\'après 050');
    apresSuite = Object.fromEntries(ESPACES.map((e) => [e, releve('base_a', e)]));
    for (const e of ESPACES) {
      const la = new Set(apresSuite[e]);
      // Chaque table d'avant est là, avec les mêmes lignes (mêmes id, même « modifié le ») ; chaque ligne du journal d'avant est là, inchangée.
      // Les tables et les lignes de journal NOUVELLES (celles des migrations d'après 050) ne sont pas une perte : elles sont seulement comptées.
      // (La ligne de compte du journal lui-même est mise de côté : le journal grossit, c'est attendu ; ses lignes d'avant sont vérifiées une à une.)
      for (const l of apres[e]) if (!l.startsWith('table|journal_modifications|') && !la.has(l)) throw new Error(`${e} : ligne perdue ou changée par une migration d'après 050 : ${l}`);
      const tablesAvant = new Set(apres[e].filter((l) => l.startsWith('table|')).map((l) => l.split('|')[1]));
      const nouvelles = apresSuite[e].filter((l) => l.startsWith('table|') && !tablesAvant.has(l.split('|')[1])).map((l) => l.split('|')[1]);
      // Une table nouvelle est une table d'aujourd'hui (elle existe aussi dans la base B neuve), jamais une table sortie d'ailleurs.
      for (const t of nouvelles) egal(sql('base_b', `select to_regclass('public.${t}') is not null`), 't', `${e} : table nouvelle ${t} connue de la base neuve`);
      // Une ligne de journal NOUVELLE ne parle que d'une table nouvelle (ex. les étiquettes de départ du Courrier) : une migration d'après 050 n'écrit pas dans une table d'avant.
      const avantSuite = new Set(apres[e]);
      for (const l of apresSuite[e]) if (l.startsWith('journal|') && !avantSuite.has(l) && !nouvelles.includes(l.split('|')[2])) throw new Error(`${e} : ligne de journal nouvelle sur une table d'avant : ${l}`);
      const journal = (x) => x.filter((l) => l.startsWith('journal|')).length;
      if (e === ESPACES[0]) console.log(`     (${nouvelles.length} table(s) nouvelle(s), ${journal(apresSuite[e]) - journal(apres[e])} ligne(s) de journal en plus dans ${e})`);
    }
    modeleSuite = structure('base_a', MODELE);
    const idsSuite = new Set(ids(modeleSuite));
    for (const l of ids(modeleApres)) if (!idsSuite.has(l)) throw new Error(`ligne du modèle perdue (ou identifiant changé) par une migration d'après 050 : ${l}`);
    sql('base_a', 'grant porte, robot_reflets, indicateurs to current_user with set true, inherit false');
    for (const e of ESPACES) egal(sansId(structure('base_a', e, 'porte')), sansId(modeleSuite), `${e} : copie = modèle, après les migrations d'après 050`);
  });
  verifier('E6 bis après les migrations d\'après 050 : tous les déclencheurs actifs ; sécurité par ligne forcée et espace_id obligatoire sur TOUTES les tables', () => {
    egal(sql('base_a', "select count(*) from pg_trigger g join pg_class c on c.oid = g.tgrelid where c.relnamespace = 'public'::regnamespace and not g.tgisinternal and g.tgenabled <> 'O'"), '0', 'déclencheurs coupés');
    egal(sql('base_a', "select coalesce(string_agg(c.relname, ','), '') from pg_class c where c.relnamespace = 'public'::regnamespace and c.relkind in ('r', 'p') and not (c.relrowsecurity and c.relforcerowsecurity and exists (select 1 from pg_attribute a where a.attrelid = c.oid and a.attname = 'espace_id' and a.attnotnull and not a.attisdropped))"), '', 'tables sans espace ou sans sécurité forcée');
  });

  // ———— Même schéma par les deux chemins : la base A à jour (050, puis les migrations d'après) et la base B neuve (au rang des colonnes des trois tables converties près).
  const empreinteA = exiger(psql('base_a', ['-At', '-f', path.join(ICI, 'empreinte-schema.sql')]), 'empreinte A');
  verifier(`E7 empreinte du schéma : base A installée par le flux = base B neuve (${empreinteB.split('\n').length - 1} lignes), au rang des colonnes des trois tables converties et au corps des quatre fonctions propres à la base près`, () => {
    for (const base of ['base_a', 'base_b']) egal(datesMalFormees(base), [], `${base} : fonctions de date d'une autre forme`);
    const neuves = new Set(sansCorpsPropre(empreinteB).split('\n'));
    const brut = sansCorpsPropre(empreinteA).split('\n').filter((l) => !neuves.has(l));
    for (const l of brut) if (!/^colonne\|(registre_tables|mode_emploi_objets|mode_emploi_champs)\|\d{3}\|/.test(l)) throw new Error(`différence inattendue : ${l}`);
    const a = sansRang(sansCorpsPropre(empreinteA)); const b = sansRang(sansCorpsPropre(empreinteB));
    if (JSON.stringify(a) === JSON.stringify(b)) { console.log(`     (${brut.length} lignes « colonne » diffèrent seulement par leur rang)`); return; }
    const sa = new Set(a); const sb = new Set(b);
    throw new Error(`différences\n  seulement dans A : ${a.filter((l) => !sb.has(l)).slice(0, 15).join('\n    ')}\n  seulement dans B : ${b.filter((l) => !sa.has(l)).slice(0, 15).join('\n    ')}`);
  });
  if (GARDER) {
    fs.writeFileSync(path.join(racine, 'empreinte-avant.txt'), empreinteAvant);
    fs.writeFileSync(path.join(racine, 'empreinte-apres.txt'), empreinteA);
    fs.writeFileSync(path.join(racine, 'empreinte-neuve.txt'), empreinteB);
  }
  {
    const av = new Set(empreinteAvant.split('\n')); const ap = new Set(empreinteA.split('\n'));
    const genre = (l) => l.split('|')[0];
    const compte = (lignes) => Object.entries(lignes.reduce((m, l) => ({ ...m, [genre(l)]: (m[genre(l)] ?? 0) + 1 }), {})).map(([g, n]) => `${g} ${n}`).join(', ');
    console.log(`Empreinte avant → base à jour : lignes disparues : ${compte([...av].filter((l) => l && !ap.has(l)))} ; lignes nouvelles : ${compte([...ap].filter((l) => l && !av.has(l)))}`);
  }

  verifier('E12 l\'installation suivante rejouée sur la base A à jour : même schéma, mêmes lignes de structure (modèle et espaces), mêmes données sauf cinq lignes de journal par espace (étiquettes de 120 reposées puis retirées par 129)', () => {
    if (!apresSuite) throw new Error('E11 n\'a pas abouti');
    const copieAvant = Object.fromEntries(ESPACES.map((e) => [e, ids(structure('base_a', e))]));
    exiger(psql('base_a', ['-At', '-f', piloteSuite()], OPTIONS), 'second rejeu complet');
    egal(exiger(psql('base_a', ['-At', '-f', path.join(ICI, 'empreinte-schema.sql')]), 'empreinte A ter'), empreinteA, 'schéma');
    for (const e of ESPACES) { egalAuxCinqEtiquettesPres(releve('base_a', e), apresSuite[e], e); egal(ids(structure('base_a', e)), copieAvant[e], `${e} : mêmes lignes de structure`); }
    egal(structure('base_a', MODELE), modeleSuite, 'modèle');
  });

  // ———— Les tests d'aujourd'hui sur une copie de la base A installée.
  // Ces tests sont écrits pour une base NEUVE (tester.js) ; la base A est une base qui avait déjà des factures, et deux de ses états leur manquent :
  //   - ALLUMES : ils demandent l'interrupteur « contrôles passés » allumé. 182 l'allume d'office sur une base neuve et le laisse ÉTEINT, exprès, sur une
  //     base qui a des factures. Leur copie de la base A (avec ses données) est donc allumée par la commande écrite dans l'en-tête de 145, le geste prévu
  //     pour un espace existant ;
  //   - SANS_FACTURE : ils demandent une base où aucune facture n'a été rangée (182 : « CP-1 : base neuve » ; 146 compte les articles repris de TOUS les
  //     espaces, ceux des données d'essai compris). Ils sont joués sur la base d'avant SANS données, passée par le même flux 050 puis les suivantes.
  const ALLUMES = ['137_carnets_hausses.sql', '189_facture_main_compte.sql', '191_facture_main_oui_comptee.sql', '193_meme_facture_hors_taxe.sql',
    '194_joindre_pdf_facture_main.sql', '194_joindre_pdf_tresorerie.sql',
    '196_facture_main_controles.sql', '198_deux_factures_differentes.sql'];
  const SANS_FACTURE = ['146_carnets_reprise_par_espace.sql', '182_controles_passes_base_neuve.sql'];
  const ALLUMAGE = 'create or replace function public.sans_validation_actif() returns boolean language sql stable parallel safe as $f$ select true $f$';
  exiger(psql('base_vide', ['-At', '-f', pilote('commit', [])], OPTIONS), 'flux de 050 sur la base sans données');
  exiger(psql('base_vide', ['-At', '-f', piloteSuite()], OPTIONS), 'migrations d\'après 050 sur la base sans données');
  sql('base_vide', 'grant porte, robot_reflets, indicateurs, robot_courrier, robot_lecture, robot_tiers, robot_comptage to current_user with set true, inherit false');
  // Comme tester.js et tester-renommage.mjs : le compte qui joue les tests peut prendre les cinq rôles (robot_courrier : 054 ; robot_lecture : 058).
  sql('base_a', 'grant porte, robot_reflets, indicateurs, robot_courrier, robot_lecture, robot_tiers, robot_comptage to current_user with set true, inherit false');
  const dossierTests = path.join(ICI, 'tests');
  const dossierMigrations = path.join(ICI, 'migrations');
  fs.writeFileSync(REJEU, scriptDuRejeu(fs.readdirSync(dossierMigrations).filter((f) => f.endsWith('.sql')).sort().map((f) => path.join(dossierMigrations, f))));
  const tests = fs.readdirSync(dossierTests).filter((f) => f.endsWith('.sql') && !f.startsWith('15_') && !f.startsWith('51_')).sort();
  const miens = partEssai.maPart(tests, PARTIE);
  if (PARTIE) console.log(`Part ${PARTIE.texte} : ${miens.length} fichiers de tests sur ${tests.length}. ${miens.join(' ')}`);
  verifier(`E9 les ${miens.length} fichiers de tests d'aujourd'hui (sauf 15 et 51) passent sur la base A installée`, () => {
    const rates = [];
    for (const f of [...ALLUMES, ...SANS_FACTURE]) if (!tests.includes(f)) rates.push(`${f} : cité dans ALLUMES ou SANS_FACTURE mais introuvable`);
    egal(sql('base_a', 'select public.sans_validation_actif()'), 'f', 'base A (qui avait des factures) : interrupteur éteint');
    egal(sql('base_vide', 'select public.sans_validation_actif()'), 't', 'base sans données : interrupteur allumé par 182');
    miens.forEach((f, i) => {
      const nom = `essai_t${i}`;
      copier(SANS_FACTURE.includes(f) ? 'base_vide' : 'base_a', nom);
      if (ALLUMES.includes(f)) sql(nom, ALLUMAGE);
      if (i && i % 20 === 0) console.log(`     (E9 : ${i} fichiers joués sur ${miens.length})`);   // où en est-on : E9 est long
      const t = psql(nom, ['-f', path.join(dossierTests, f)]);
      if (t.status) rates.push(`${f} : ${(t.stderr || t.stdout).split('\n').find((l) => /ERROR|ERREUR/.test(l)) ?? t.stderr.slice(0, 200)}`);
      sql('postgres', `drop database ${nom}`);
    });
    if (rates.length) throw new Error(rates.join('\n  '));
  });

  // ———— Retour arrière, sur une copie : 050-revenir puis les migrations d'avant, en une transaction.
  verifier('E10 retour arrière (050-revenir puis les migrations d\'avant, une transaction) : schéma IDENTIQUE à la base A d\'origine, mêmes données, mêmes lignes de structure', () => {
    copier('base_a_050', 'base_a_retour');   // l'état juste après 050 : 050-revenir ne défait que 050
    const p = path.join(racine, 'pilote-retour.sql');
    fs.writeFileSync(p, `${['\\set ON_ERROR_STOP on', 'begin;', `\\i ${path.join(ICI, 'scripts', '050-revenir.sql')}`,
      ...anciennes.map((f) => `\\i ${path.join(ANCIEN, 'migrations', f)}`), 'commit;'].join('\n')}\n`);
    exiger(psql('base_a_retour', ['-At', '-f', p], OPTIONS), 'retour arrière');
    const e = exiger(psql('base_a_retour', ['-At', '-f', path.join(ANCIEN, 'empreinte-schema.sql')]), 'empreinte retour');
    if (e !== empreinteAvant) {
      const a = new Set(e.split('\n')); const b = new Set(empreinteAvant.split('\n'));
      throw new Error(`schéma différent\n  seulement après le retour : ${[...a].filter((l) => !b.has(l)).slice(0, 10).join('\n    ')}\n  seulement à l'origine : ${[...b].filter((l) => !a.has(l)).slice(0, 10).join('\n    ')}`);
    }
    for (const esp of ESPACES) egal(releve('base_a_retour', esp), avant[esp], `${esp} : données`);
    egal(ids(structure('base_a_retour', null)), ids(structureAvant), 'lignes de structure : les mêmes, mêmes identifiants');
    egal(sansId(structure('base_a_retour', null)), sansId(structureAvant), 'contenu de la structure');
    // Et l'on peut réinstaller ensuite (le flux d'installation repasse sur la base revenue en arrière).
    exiger(psql('base_a_retour', ['-At', '-f', pilote('commit')], OPTIONS), 'réinstallation après le retour');
    egal(sansRang(exiger(psql('base_a_retour', ['-At', '-f', path.join(ICI, 'empreinte-schema.sql')]), 'empreinte réinstallée')), sansRang(empreinte050), 'schéma réinstallé');
  });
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
console.log(echecs ? `\n${echecs} échec(s).` : '\nTout est vert : essai « ancienne base » de 050 (installation, comparaison avant / après, retour arrière).');
process.exit(echecs ? 1 : 0);
