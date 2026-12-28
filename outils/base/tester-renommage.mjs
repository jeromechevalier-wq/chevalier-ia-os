#!/usr/bin/env node
// Essai « ANCIENNE BASE » du renommage en noms génériques (PR 7a, 28/11/2026 ; migration 018), sur des PostgreSQL 17 JETABLES, comme Cloud SQL :
// tout est joué par un compte d'administration NI superutilisateur NI BYPASSRLS (la sécurité par ligne forcée s'applique à lui).
//   1. base A = les migrations d'AVANT (lues dans l'historique Git : git show <sha>:outils/base/migrations/…), jouées deux fois, puis des
//      lignes d'essai dans DEUX espaces (espace-r1, espace-r2), dans toutes les familles de tables : référentiels, factures avec scans
//      et décisions, favoris (peupler() des tests d'avant), catalogue de vente avec une famille et un article de CHAQUE ancien type, un
//      article composé (« ouvrage ») avec des composants ACTIFS (le cas que la garde refuse), un composant retiré, un lien 016, un devis
//      brouillon avec des lignes de plusieurs types ;
//   2. gardes : 007, 014 et 015 réécrites refusent de se jouer sur la base A (« jouer d'abord 018 ») ;
//   3. le FLUX D'INSTALLATION, exactement celui de la base d'essai : un fichier pilote « begin; \i 018 ; \i 050 ; \i 001 … dernière ; contrôles ;
//      (depuis le 02/12/2026, une base d'avant 050 passe aussi par 050 avant le rejeu : registre et mode d'emploi reçoivent espace_id)
//      commit; », lancé par psql -X -v ON_ERROR_STOP=1 avec lock_timeout=5s ; durée et verrous tenus juste avant le commit ;
//   4. A3 : aucune ligne perdue (mêmes comptes et mêmes id dans chaque table, espace par espace), valeurs converties, composants intacts,
//      journal : rien d'effacé, une ligne par valeur convertie (qui = migration, par où = migration, dans le bon espace) ; déclencheurs
//      actifs et sécurité par ligne de nouveau forcée ;
//   5. A2 : empreinte du schéma (outils/base/empreinte-schema.sql) IDENTIQUE à celle d'une base B neuve (migrations d'aujourd'hui, deux passages),
//      au rang des colonnes des trois tables converties par 050 près (espace_id y est ajoutée en dernier ; voir tester-espace-partout.mjs) ;
//   6. A5 : le flux rejoué sur la base A déjà installée ne change rien (même empreinte du schéma, mêmes données ; au journal, cinq lignes par rejeu, voir A5.3) ;
//      Ménage du 05/12/2026 : (a) « aucune ligne perdue » se lit sur les tables d'AVANT (les migrations d'après 018 ajoutent des tables : ce
//      n'est pas une perte ; une table nouvelle doit exister aussi dans la base B neuve) ; (b) UN écart connu entre « un seul passage » et
//      « rejoué » (DROITS_AU_REJEU plus bas) : il est nommé, vérifié dans les deux sens, et rien d'autre n'est toléré ;
//   7. tous les fichiers de tests d'aujourd'hui (sauf 15, qui rejoue 010 à sa façon) passent sur une copie de la base A installée.
// Lit l'historique Git : PAS dans la coche des tests (lancé à la main, comme tester-porte.mjs et tester-devisbase.mjs) :
//   node outils/base/tester-renommage.mjs [--depuis <sha>] [--garder] [--partie i/n]
// --partie (GitHub) : seuls les fichiers de tests de A5.4 sont répartis (part-essai.js) ; tout le reste est joué par chaque part.
// <sha> : le commit d'AVANT la PR (défaut 2eb73ef9 : main après la PR 794, migrations 001 à 017).
// Prudence : refuse PGHOST / PGHOSTADDR / DATABASE_URL ; prise locale seulement (listen_addresses vide) ; arrêt par « pg_ctl stop -D » ;
// efface seulement le dossier temporaire qu'il a créé. Aucune vraie base, aucun réseau.
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { scriptDuRejeu } from './liste-migrations.js';
import { sansCorpsPropre, ecartsDeCorps } from './corps-propre.js';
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
const DEPUIS = iDepuis > 0 ? process.argv[iDepuis + 1] : '2eb73ef9';
if (!/^[0-9a-f]{7,40}$/.test(DEPUIS ?? '')) { console.error('--depuis attend un identifiant de commit (7 à 40 caractères hexadécimaux).'); process.exit(2); }
const GARDER = process.argv.includes('--garder');
const PARTIE = partEssai.lirePartie(process.argv);
const BIN = process.env.PG_BIN || path.join(os.homedir(), 'Applications/Postgres.app/Contents/Versions/17/bin');
for (const n of ['initdb', 'pg_ctl', 'psql']) if (!fs.existsSync(path.join(BIN, n))) { console.error(`Introuvable : ${path.join(BIN, n)}`); process.exit(2); }
const ENV = { PATH: process.env.PATH || '/usr/bin:/bin', HOME: os.homedir(), TMPDIR: os.tmpdir(), LC_ALL: 'C' };
const ADMIN = 'admin_cloudsql';
const ESPACES = ['espace-r1', 'espace-r2'];
const STRUCTURE = ['registre_tables', 'mode_emploi_objets', 'mode_emploi_champs'];
// 050 : le rang des colonnes de ces trois tables est la seule différence d'empreinte admise entre une base convertie et une base neuve.
const sansRang = (empreinte) => empreinte.split('\n').map((l) => l.replace(/^(colonne\|(?:registre_tables|mode_emploi_objets|mode_emploi_champs)\|)\d{3}\|/, '$1---|')).sort().join('\n');
const ANCIENS = { fourniture: 'type01', main_oeuvre: 'type02', ouvrage: 'compose', sous_traitance: 'type03', materiel: 'type04', divers: 'type05' };

// Sans --garder, le dossier est effacé même après un échec (base-jetable.js).
const jetable = baseJetable.creer('prn-', { bin: BIN, garder: GARDER });
const racine = jetable.dossier;
const REJEU = path.join(racine, 'toutes_migrations.sql');   // le rejeu complet du test 56 (\i :toutes_migrations), comme tester.js
const D = path.join(racine, 'd');
const ANCIEN = path.join(racine, 'ancien');                         // migrations et aides d'avant, lues dans Git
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
// ÉCART CONNU (trouvé au ménage du 05/12/2026, à corriger par une migration suivante, voir .github/A-FAIRE.md) : 007 donne à `indicateurs` le droit
// de lancer TOUTES les fonctions qui existent au moment où elle passe. Les deux fonctions de déclencheur ci-dessous sont créées APRÈS 007 :
// 027 et 036 ne nomment pas `indicateurs` dans leur `grant`, alors que les autres fonctions de déclencheur le lui donnent (019, 020, 024, 028,
// 048, 052). À corriger par une migration suivante : soit deux `grant execute … to indicateurs` (usage du dépôt), soit deux `revoke` ; à
// trancher à ce moment-là. A2 bis échouera dans les deux cas, comme prévu. Résultat aujourd'hui :
// après UN seul passage des migrations, `indicateurs` n'a pas ce droit (f) ; dès le passage suivant (rejeu, ou base neuve jouée deux fois), il
// l'a (t). Sans effet réel : une fonction de déclencheur ne se lance pas à la main. Ces deux lignes de l'empreinte, et elles seules, sont
// comparées à part (A2 bis les vérifie dans les deux sens : le jour où une migration corrige l'écart, A2 bis échoue et cette exception se retire).
const DROITS_AU_REJEU = ['droit_fonction|essai_garde()|indicateurs|', 'droit_fonction|test_facture_garde()|indicateurs|'];
const estDroitAuRejeu = (l) => DROITS_AU_REJEU.some((d) => l.startsWith(d));
const sansDroitsAuRejeu = (empreinte) => empreinte.split('\n').filter((l) => !estDroitAuRejeu(l)).join('\n');
const droitsAuRejeu = (empreinte) => empreinte.split('\n').filter(estDroitAuRejeu).sort();
const egal = (trouve, attendu, quoi) => { if (JSON.stringify(trouve) !== JSON.stringify(attendu)) throw new Error(`${quoi} : attendu ${JSON.stringify(attendu)}, trouvé ${JSON.stringify(trouve)}`); };

// Les lignes d'essai de la base A, écrites avec les ANCIENS noms (ouvrages_composants, ouvrage_id, types « fourniture »…), par les chemins
// normaux (rôle porte, une personne, par où = ecran ; peupler() des tests d'avant pour les Achats). Données INVENTÉES.
const SEMIS = `
\\ir aides.inc
select set_config('app.par_ou', 'ecran', false);
create or replace function pg_temp.catalogue(p_espace text, p_marque text, p_reference uuid) returns void language plpgsql as $$
declare
  v_f uuid; v_sous uuid; v_t text; v_a uuid; v_o uuid; v_o2 uuid; v_fo uuid; v_mo uuid; v_d uuid; v_s uuid;
begin
  perform pg_temp.entrer(p_espace, 'alice-' || lower(p_marque) || '@exemple.test');
  -- Une famille de premier niveau par type (anciens noms), une sous-famille sous la première.
  foreach v_t in array array['fourniture', 'main_oeuvre', 'ouvrage', 'sous_traitance', 'materiel', 'divers', 'texte'] loop
    insert into public.familles_articles (nom, type) values ('Famille ' || v_t || ' ' || p_marque, v_t) returning id into v_f;
    if v_t = 'fourniture' then
      insert into public.familles_articles (nom, parent_id) values ('Sous-famille ' || p_marque, v_f) returning id into v_sous;
    end if;
  end loop;
  -- Un article par type qui a un prix d'achat ; un texte ; deux articles composés (l'un avec des composants actifs, l'autre vide).
  foreach v_t in array array['fourniture', 'main_oeuvre', 'sous_traitance', 'materiel', 'divers'] loop
    insert into public.articles_vente (libelle, unite, prix_achat, type, famille_id)
    values ('Article ' || v_t || ' ' || p_marque, 'u', 10, v_t, case when v_t = 'fourniture' then v_sous end) returning id into v_a;
    if v_t = 'fourniture' then v_fo := v_a; elsif v_t = 'main_oeuvre' then v_mo := v_a; end if;
  end loop;
  insert into public.articles_vente (libelle, type) values ('Texte ' || p_marque, 'texte');
  insert into public.articles_vente (libelle, unite, type) values ('Ouvrage ' || p_marque, 'm2', 'ouvrage') returning id into v_o;
  insert into public.articles_vente (libelle, unite, type) values ('Ouvrage vide ' || p_marque, 'u', 'ouvrage') returning id into v_o2;
  insert into public.ouvrages_composants (ouvrage_id, composant_id, quantite, ordre) values (v_o, v_fo, 2.5, 1);
  insert into public.ouvrages_composants (ouvrage_id, composant_id, quantite, ordre) values (v_o, v_mo, 0.125, 2);
  insert into public.ouvrages_composants (ouvrage_id, composant_id, quantite, ordre, actif) values (v_o2, v_fo, 1, 1, true);
  -- Le lien 016 (prix d'achat réel) d'un article fourniture vers l'article de référence des Achats de peupler().
  insert into public.articles_vente_references (article_vente_id, article_reference_id, quantite_vente_par_reference) values (v_fo, p_reference, 25);
  -- Un devis brouillon : une section, des lignes de plusieurs types (dont un article composé et un texte).
  insert into public.devis (nom) values ('Devis ' || p_marque) returning id into v_d;
  insert into public.devis_sections (devis_id, titre) values (v_d, 'Section ' || p_marque) returning id into v_s;
  insert into public.devis_lignes (devis_id, section_id, type, unite, quantite, prix_achat, libelle, article_id)
  values (v_d, v_s, 'fourniture', 'u', 2, 10, 'Ligne fourniture ' || p_marque, v_fo),
         (v_d, v_s, 'ouvrage', 'm2', 1, 0, 'Ligne ouvrage ' || p_marque, v_o),
         (v_d, v_s, 'main_oeuvre', 'h', 3, 40, 'Ligne main d''oeuvre ' || p_marque, v_mo);
  insert into public.devis_lignes (devis_id, section_id, type, libelle) values (v_d, v_s, 'texte', 'Ligne texte ' || p_marque);
end $$;
do $$ declare f record; begin
  for f in select p.oid::regprocedure as sig from pg_proc p where p.pronamespace = pg_my_temp_schema() loop
    execute format('grant execute on function %s to public', f.sig);
  end loop;
end $$;
set role porte;
create temp table r1 as select * from pg_temp.peupler('espace-r1', 'MARQR1', '7800001');
select pg_temp.catalogue('espace-r1', 'MARQR1', (select reference_id from r1));
create temp table r2 as select * from pg_temp.peupler('espace-r2', 'MARQR2', '7900001');
select pg_temp.catalogue('espace-r2', 'MARQR2', (select reference_id from r2));
-- Un composant retiré (ligne inactive) dans espace-r2 : elle aussi doit survivre au renommage.
select pg_temp.entrer('espace-r2', 'alice-marqr2@exemple.test');
update public.ouvrages_composants set actif = false
 where ouvrage_id = (select id from public.articles_vente where libelle = 'Ouvrage vide MARQR2');
reset role;
`;

// Données d'un espace, vues par le compte d'administration (sécurité par ligne : il ne voit que l'espace posé ; les tables sans espace
// apparaissent dans chaque passage). Une ligne par table : nombre de lignes et empreinte des id. Plus les valeurs suivies (types, composants)
// et le journal. Fonction temporaire : rien n'est écrit dans la base.
const RELEVE = (espace, composants, colonneCompose) => `
select set_config('app.espace_id', '${espace}', false);
create or replace function pg_temp.releve() returns table(l text) language plpgsql as $f$
declare t record; v_n bigint; v_h text;
begin
  for t in select c.relname from pg_class c where c.relnamespace = 'public'::regnamespace and c.relkind in ('r', 'p') order by 1 loop
    execute format('select count(*), md5(coalesce(string_agg(to_jsonb(x)->>''id'', '','' order by to_jsonb(x)->>''id''), '''')) from public.%I x', t.relname) into v_n, v_h;
    l := format('table|%s|%s|%s', case t.relname when '${composants}' then 'COMPOSANTS' else t.relname end, v_n, v_h); return next;
  end loop;
end $f$;
select l from pg_temp.releve()
union all select format('type|familles_articles|%s|%s', id, type) from public.familles_articles
union all select format('type|articles_vente|%s|%s', id, type) from public.articles_vente
union all select format('type|devis_lignes|%s|%s', id, type) from public.devis_lignes
union all select format('composant|%s|%s|%s|%s|%s', id, ${colonneCompose}, composant_id, quantite, actif) from public.${composants}
union all select format('journal|%s|%s|%s|%s|%s|%s', id, table_nom, action, qui, par_ou, espace_id) from public.journal_modifications
order by 1;
`;
const releve = (base, espace, ancien) => sql(base, RELEVE(espace, ancien ? 'ouvrages_composants' : 'articles_vente_composants', ancien ? 'ouvrage_id' : 'article_compose_id')).split('\n').filter((l) => l && !l.startsWith('espace-'));

function principal() {
  const debutTotal = Date.now();
  // ———— Les migrations et les aides d'AVANT, lues dans l'historique Git (jamais le dossier de travail).
  fs.mkdirSync(path.join(ANCIEN, 'migrations'), { recursive: true });
  fs.mkdirSync(path.join(ANCIEN, 'tests'), { recursive: true });
  const anciennes = git(['ls-tree', '--name-only', `${DEPUIS}:outils/base/migrations/`]).split('\n').filter((f) => f.endsWith('.sql')).sort();
  if (!anciennes.length || anciennes.some((f) => f.startsWith('018'))) throw new Error(`${DEPUIS} : migrations d'avant introuvables (ou 018 déjà là)`);
  for (const f of anciennes) fs.writeFileSync(path.join(ANCIEN, 'migrations', f), git(['show', `${DEPUIS}:outils/base/migrations/${f}`]));
  fs.writeFileSync(path.join(ANCIEN, 'tests', 'aides.inc'), git(['show', `${DEPUIS}:outils/base/tests/aides.inc`]));
  fs.writeFileSync(path.join(ANCIEN, 'tests', 'semis.sql'), SEMIS);
  const dossierNeuf = path.join(RACINE_DEPOT, 'outils', 'base', 'migrations');
  const neuves = fs.readdirSync(dossierNeuf).filter((f) => f.endsWith('.sql')).sort();
  const n018 = neuves.find((f) => f.startsWith('018'));
  if (!n018) throw new Error('018 introuvable dans outils/base/migrations');
  const n050 = neuves.find((f) => f.startsWith('050'));
  if (!n050) throw new Error('050 introuvable dans outils/base/migrations');
  console.log(`Base A : ${anciennes.length} migrations de ${DEPUIS} ; base B : ${neuves.length} migrations d'aujourd'hui.`);

  // ———— Serveur jetable et compte d'administration « comme Cloud SQL ».
  let r = lancer('initdb', ['-D', D, '-U', 'plan_admin', '--auth=trust', '-E', 'UTF8', '--locale=C', '--no-instructions']);
  exiger(r, 'initdb');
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
  jouer('base_a', path.join(ANCIEN, 'tests', 'semis.sql'));
  const avant = Object.fromEntries(ESPACES.map((e) => [e, releve('base_a', e, true)]));
  verifier('A3.0 la base A contient ce que la garde refuse (composé avec composants actifs), chaque ancien type, deux espaces', () => {
    for (const e of ESPACES) {
      const types = new Set(avant[e].filter((l) => l.startsWith('type|articles_vente|')).map((l) => l.split('|')[3]));
      for (const t of [...Object.keys(ANCIENS), 'texte']) if (!types.has(t)) throw new Error(`${e} : pas d'article ${t}`);
      const fam = new Set(avant[e].filter((l) => l.startsWith('type|familles_articles|')).map((l) => l.split('|')[3]));
      for (const t of [...Object.keys(ANCIENS), 'texte']) if (!fam.has(t)) throw new Error(`${e} : pas de famille ${t}`);
      if (avant[e].filter((l) => l.startsWith('composant|') && l.endsWith('|t')).length < 2) throw new Error(`${e} : pas de composants actifs`);
      const factures = avant[e].find((l) => l.startsWith('table|factures_identite|'));
      if (!factures || factures.split('|')[2] === '0') throw new Error(`${e} : pas de facture`);
    }
  });

  // ———— Gardes : 007, 014 et 015 réécrites refusent la base A.
  verifier('A5.1 007, 014 et 015 réécrites refusent de se jouer sur une base qui a les anciens noms (« jouer d\'abord 018 »)', () => {
    for (const f of neuves.filter((x) => /^(007|014|015)_/.test(x))) {
      const nom = `garde_${f.slice(0, 3)}`;
      copier('base_a', nom);
      const g = psql(nom, ['-f', path.join(dossierNeuf, f)]);
      if (g.status === 0 || !/jouer d'abord 018/.test(g.stderr)) throw new Error(`${f} aurait dû refuser : ${g.stderr.slice(0, 300)}`);
    }
  });

  // ———— Le flux d'installation (fichier pilote), chronométré, verrous relevés juste avant le commit.
  const pilote = (fin) => {
    const lignes = ['\\set ON_ERROR_STOP on', 'begin;', `\\i ${path.join(dossierNeuf, n018)}`, `\\i ${path.join(dossierNeuf, n050)}`, ...neuves.map((f) => `\\i ${path.join(dossierNeuf, f)}`),
      "select 'VERROU|' || mode || '|' || count(*) from pg_locks where pid = pg_backend_pid() and locktype = 'relation' group by mode order by mode;",
      "select 'VERROU_EXCLUSIF_TABLES|' || count(*) from pg_locks l join pg_class c on c.oid = l.relation where l.pid = pg_backend_pid() and l.mode = 'AccessExclusiveLock' and c.relkind in ('r', 'p');",
      `${fin};`];
    const p = path.join(racine, `pilote-${fin}.sql`);
    fs.writeFileSync(p, `${lignes.join('\n')}\n`);
    return p;
  };
  // Répétition à blanc (rollback) sur une copie, puis le vrai flux (commit).
  copier('base_a', 'base_a_blanc');
  const blanc = psql('base_a_blanc', ['-At', '-f', pilote('rollback')], { PGOPTIONS: '-c client_min_messages=warning -c lock_timeout=5s' });
  verifier('A5.2 répétition à blanc (même flux terminé par rollback) : propre, et rien n\'a changé', () => {
    exiger(blanc, 'répétition à blanc');
    egal(releve('base_a_blanc', ESPACES[0], true), avant[ESPACES[0]], 'données après rollback');
    egal(sql('base_a_blanc', "select to_regclass('public.ouvrages_composants') is not null"), 't', 'table d\'avant toujours là');
  });
  const debut = Date.now();
  const flux = psql('base_a', ['-At', '-f', pilote('commit')], { PGOPTIONS: '-c client_min_messages=warning -c lock_timeout=5s' });
  const duree = Date.now() - debut;
  exiger(flux, 'flux d\'installation');
  const verrous = flux.stdout.split('\n').filter((l) => l.startsWith('VERROU'));
  console.log(`Flux d'installation sur la base A : ${duree} ms (base jetable, quelques dizaines de lignes par table).`);
  console.log(`Verrous tenus juste avant le commit : ${verrous.map((l) => l.replace(/^VERROU(_EXCLUSIF_TABLES)?\|/, (m, x) => (x ? 'tables en AccessExclusive : ' : ''))).join(' ; ')}`);

  // ———— A3 : données.
  const apres = Object.fromEntries(ESPACES.map((e) => [e, releve('base_a', e, false)]));
  verifier('A3.1 aucune ligne perdue : chaque table (et la table renommée) a les mêmes lignes et les mêmes id, espace par espace (journal : seulement des ajouts)', () => {
    for (const e of ESPACES) {
      const tables = (x) => Object.fromEntries(x.filter((l) => l.startsWith('table|')).map((l) => { const [, t, n, h] = l.split('|'); return [t, [n, h]]; }));
      const ta = tables(avant[e]); const tb = tables(apres[e]);
      // Les tables d'AVANT sont toutes là (aucune perdue) ; les migrations d'après 018 en ajoutent (Achats, Courrier, préférences…) : une table
      // nouvelle doit être une table d'aujourd'hui (elle existe aussi dans la base B neuve), jamais une table sortie d'ailleurs.
      egal(Object.keys(ta).filter((t) => !Object.hasOwn(tb, t)), [], `${e} : tables d'avant disparues`);
      for (const t of Object.keys(tb).filter((x) => !Object.hasOwn(ta, x))) egal(sql('base_b', `select to_regclass('public.${t}') is not null`), 't', `${e} : table nouvelle ${t} connue de la base neuve`);
      // 050 : le registre et le mode d'emploi, communs avant, sont devenus une copie par espace (autres lignes, autres id) : vérifiés par tester-espace-partout.mjs.
      for (const t of Object.keys(ta)) if (t !== 'journal_modifications' && !STRUCTURE.includes(t)) egal(tb[t], ta[t], `${e} : ${t}`);
    }
  });
  verifier('A3.2 valeurs converties selon la table des noms (familles, articles, lignes de devis), une famille et un article de chaque ancien type', () => {
    for (const e of ESPACES) {
      const attendu = avant[e].filter((l) => l.startsWith('type|')).map((l) => { const p = l.split('|'); p[3] = ANCIENS[p[3]] ?? p[3]; return p.join('|'); }).sort();
      egal(apres[e].filter((l) => l.startsWith('type|')).sort(), attendu, `${e} : types`);
    }
  });
  verifier('A3.3 composants intacts (article_compose_id = ancien ouvrage_id, mêmes quantités, lignes retirées comprises)', () => {
    for (const e of ESPACES) egal(apres[e].filter((l) => l.startsWith('composant|')), avant[e].filter((l) => l.startsWith('composant|')), `${e} : composants`);
  });
  verifier('A3.4 journal : rien d\'effacé ; une ligne par valeur convertie, qui = migration, par où = migration, action update, dans le bon espace', () => {
    for (const e of ESPACES) {
      const ja = avant[e].filter((l) => l.startsWith('journal|'));
      const jb = apres[e].filter((l) => l.startsWith('journal|'));
      const anciens = new Set(ja);
      for (const l of ja) if (!jb.includes(l)) throw new Error(`${e} : ligne de journal perdue ou changée : ${l}`);
      // Courrier PR 2 (055, critère 2.16) : la migration pose les trois étiquettes de départ dans chaque espace qui existe ; leurs lignes de journal (table courrier_etiquettes,
      // action insert) ne sont pas des valeurs converties : seules celles-là sont écartées, toute autre ligne inattendue fait toujours échouer le test.
      const etiquetteDeDepart = (l) => { const [, , table, action] = l.split('|'); return table === 'courrier_etiquettes' && action === 'insert'; };
      // Répertoire des fiches (120, puis 129) : les étiquettes de départ, posées dans chaque espace qui existe. Écartées elles aussi, mais COMPTÉES : exactement dix ajouts par espace.
      const etiquetteDeFiche = (l) => { const [, , table, action, qui] = l.split('|'); return table === 'crmsql_etiquettes' && action === 'insert' && qui === 'migration'; };
      egal(jb.filter((l) => !anciens.has(l) && etiquetteDeFiche(l)).length, 10, `${e} : étiquettes de départ des fiches`);
      const nouvelles = jb.filter((l) => !anciens.has(l) && !etiquetteDeDepart(l) && !etiquetteDeFiche(l));
      const convertis = avant[e].filter((l) => l.startsWith('type|') && ANCIENS[l.split('|')[3]]).length;
      egal(nouvelles.length, convertis, `${e} : une ligne de journal par valeur convertie`);
      for (const l of nouvelles) {
        const [, , table, action, qui, parOu, espace] = l.split('|');
        if (!['familles_articles', 'articles_vente', 'devis_lignes'].includes(table) || action !== 'update' || qui !== 'migration' || parOu !== 'migration' || espace !== e) {
          throw new Error(`${e} : ligne de journal inattendue : ${l}`);
        }
      }
    }
  });
  verifier('A3.5 tous les déclencheurs actifs (tgenabled = O) et la sécurité par ligne de nouveau forcée sur les tables touchées', () => {
    egal(sql('base_a', "select count(*) from pg_trigger g join pg_class c on c.oid = g.tgrelid where c.relnamespace = 'public'::regnamespace and not g.tgisinternal and g.tgenabled <> 'O'"), '0', 'déclencheurs coupés');
    egal(sql('base_a', "select string_agg(relname, ',' order by relname) from pg_class where relnamespace = 'public'::regnamespace and relname in ('journal_modifications', 'familles_articles', 'articles_vente', 'articles_vente_composants', 'devis', 'devis_lignes') and not relforcerowsecurity"), '', 'sécurité par ligne non forcée');
  });

  // ———— A2 : même schéma par les deux chemins.
  const empreinteA = exiger(psql('base_a', ['-At', '-f', path.join(ICI, 'empreinte-schema.sql')]), 'empreinte A');
  verifier(`A2 empreinte du schéma identique : base A installée par le flux = base B neuve (${empreinteB.split('\n').length - 1} lignes)`, () => {
    egal(ecartsDeCorps(sql, 'base_a', 'f'), [], 'base A (qui avait des factures) : fonctions propres à la base');
    egal(ecartsDeCorps(sql, 'base_b', 't'), [], 'base B neuve : fonctions propres à la base');
    const forme = (x) => sansRang(sansCorpsPropre(sansDroitsAuRejeu(x)));
    if (forme(empreinteA) === forme(empreinteB)) return;
    const a = new Set(forme(empreinteA).split('\n')); const b = new Set(forme(empreinteB).split('\n'));
    const seulA = [...a].filter((l) => !b.has(l)).slice(0, 15); const seulB = [...b].filter((l) => !a.has(l)).slice(0, 15);
    throw new Error(`différences\n  seulement dans A : ${seulA.join('\n    ')}\n  seulement dans B : ${seulB.join('\n    ')}`);
  });

  verifier('A2 bis l\'écart connu des droits au rejeu : après UN passage, indicateurs ne peut pas lancer essai_garde() ni test_facture_garde() (f) ; dans la base B neuve (deux passages), si (t) ; rien d\'autre', () => {
    egal(droitsAuRejeu(empreinteA), DROITS_AU_REJEU.map((d) => `${d}f`).sort(), 'base A après un passage');
    egal(droitsAuRejeu(empreinteB), DROITS_AU_REJEU.map((d) => `${d}t`).sort(), 'base B neuve (deux passages)');
  });

  // ———— A5 : le même flux rejoué sur la base déjà installée ne change rien.
  verifier('A5.3 le flux rejoué sur la base A déjà installée : même schéma, mêmes données, sauf les cinq lignes de journal des étiquettes reposées à chaque rejeu', () => {
    exiger(psql('base_a', ['-At', '-f', pilote('commit')], { PGOPTIONS: '-c client_min_messages=warning -c lock_timeout=5s' }), 'second flux');
    const bis = exiger(psql('base_a', ['-At', '-f', path.join(ICI, 'empreinte-schema.sql')]), 'empreinte A bis');
    egal(sansDroitsAuRejeu(bis), sansDroitsAuRejeu(empreinteA), 'schéma (à l\'écart connu des droits au rejeu près)');
    // Après ce rejeu, la base A a exactement le schéma de la base B neuve, écart connu compris (les deux ont vu passer 007 après 027 et 036).
    egal(sansRang(sansCorpsPropre(bis)), sansRang(sansCorpsPropre(empreinteB)), 'schéma après le rejeu = base B neuve');
    // Et un rejeu de plus ne change plus RIEN, sans aucune exception.
    exiger(psql('base_a', ['-At', '-f', pilote('commit')], { PGOPTIONS: '-c client_min_messages=warning -c lock_timeout=5s' }), 'troisième flux');
    egal(exiger(psql('base_a', ['-At', '-f', path.join(ICI, 'empreinte-schema.sql')]), 'empreinte A ter'), bis, 'schéma au troisième passage');
    // Seule différence de données admise (la même que E12 de tester-espace-partout.mjs) : chaque rejeu de 120 repose cinq anciennes étiquettes que 129 retire aussitôt,
    // soit exactement cinq lignes de journal par rejeu et par espace ; deux rejeux ici, donc dix. Tout le reste est identique, étiquettes comprises.
    for (const e of ESPACES) {
      const plusTard = releve('base_a', e, false);
      const horsJournal = (x) => x.filter((l) => !l.startsWith('journal|') && !l.startsWith('table|journal_modifications|'));
      egal(horsJournal(plusTard), horsJournal(apres[e]), `${e} : données`);
      const avantRejeu = new Set(apres[e].filter((l) => l.startsWith('journal|')));
      egal([...avantRejeu].filter((l) => !plusTard.includes(l)), [], `${e} : lignes de journal perdues ou changées`);
      const plus = plusTard.filter((l) => l.startsWith('journal|') && !avantRejeu.has(l));
      egal(plus.filter((l) => !new RegExp(`^journal\\|\\d+\\|crmsql_etiquettes\\|insert\\|migration\\|\\|${e}$`).test(l)), [], `${e} : lignes de journal en plus d'une autre forme`);
      egal(plus.length, 10, `${e} : lignes de journal en plus après deux rejeux`);
    }
  });

  // ———— Les tests d'aujourd'hui sur une copie de la base A installée (sauf 15, qui rejoue 010 à sa façon). robot_courrier : 054 (test 55) ; robot_tiers : 207 (tester.js).
  sql('base_a', 'grant porte, robot_reflets, indicateurs, robot_courrier, robot_lecture, robot_tiers, robot_comptage to current_user with set true, inherit false');
  // 182 et 146 partent d'une base SANS facture ni achat : ils se jouent sur une base d'avant restée vide, mise à jour par le même flux.
  sql('postgres', 'create database base_vide');
  for (let passe = 0; passe < 2; passe += 1) for (const f of anciennes) jouer('base_vide', path.join(ANCIEN, 'migrations', f));
  exiger(psql('base_vide', ['-At', '-f', pilote('commit')], { PGOPTIONS: '-c client_min_messages=warning -c lock_timeout=5s' }), 'flux sur la base vide');
  const dossierTests = path.join(ICI, 'tests');
  const dossierMigrations = path.join(ICI, 'migrations');
  fs.writeFileSync(REJEU, scriptDuRejeu(fs.readdirSync(dossierMigrations).filter((f) => f.endsWith('.sql')).sort().map((f) => path.join(dossierMigrations, f))));
  const tests = fs.readdirSync(dossierTests).filter((f) => f.endsWith('.sql') && !f.startsWith('15_') && !f.startsWith('51_')).sort();   // 51 part d'une base sans aucun espace
  // Deux listes NOMMÉES, les seuls fichiers qui ne se jouent pas sur la base remplie telle qu'installée (interrupteur de 145 éteint) :
  //  - ceux qui posent « base neuve allumée » (182) ou comptent une facture sans l'allumer : joués sur la base remplie, APRÈS le geste du propriétaire (en-tête de 145) ;
  //  - 146 et 182, qui comptent sur aucune facture ni achat existants : joués sur la base d'avant vide, mise à jour.
  // Ces dix fichiers ne sont donc PAS prouvés sur une base remplie interrupteur éteint ; 146 et 182 ne le sont sur aucune base remplie.
  const SUR_VIDE = ['146_carnets_reprise_par_espace.sql', '182_controles_passes_base_neuve.sql'];
  const ALLUMES = ['137_carnets_hausses.sql', '189_facture_main_compte.sql', '191_facture_main_oui_comptee.sql', '193_meme_facture_hors_taxe.sql', '194_joindre_pdf_facture_main.sql',
    '194_joindre_pdf_tresorerie.sql', '196_facture_main_controles.sql', '198_deux_factures_differentes.sql'];
  let rang = 0;
  const miens = new Set(partEssai.maPart(tests, PARTIE));
  if (PARTIE) console.log(`Part ${PARTIE.texte} : ${miens.size} fichiers de tests sur ${tests.length}. ${[...miens].join(' ')}`);
  const jouerTests = (nom, modele, liste) => verifier(nom, () => {
    const rates = [];
    for (const f of liste) {
      if (!tests.includes(f)) { rates.push(`${f} : fichier introuvable`); continue; }
      if (!miens.has(f)) continue;   // joué par une autre part
      const copie = `essai_t${rang++}`;
      copier(modele, copie);
      const t = psql(copie, ['-f', path.join(dossierTests, f)]);
      if (t.status) rates.push(`${f} : ${(t.stderr || t.stdout).split('\n').find((l) => /ERROR|ERREUR/.test(l)) ?? t.stderr.slice(0, 200)}`);
    }
    if (rates.length) throw new Error(rates.join('\n  '));
  });
  const eteints = tests.filter((f) => !SUR_VIDE.includes(f) && !ALLUMES.includes(f));
  verifier('A5.4 base A (qui avait des factures) : l\'interrupteur de 145 reste éteint après l\'installation', () => egal(sql('base_a', 'select public.sans_validation_actif()'), 'f', 'interrupteur'));
  jouerTests(`A5.4 les ${eteints.filter((f) => miens.has(f)).length} fichiers de tests passent sur la base A installée, interrupteur éteint`, 'base_a', eteints);
  jouerTests(`A5.4 les ${SUR_VIDE.filter((f) => miens.has(f)).length} fichiers qui veulent une base sans facture passent sur la base d'avant vide, mise à jour`, 'base_vide', SUR_VIDE);
  sql('base_a', 'create or replace function public.sans_validation_actif() returns boolean language sql stable parallel safe as $f$ select true $f$');
  jouerTests(`A5.4 les ${ALLUMES.filter((f) => miens.has(f)).length} fichiers qui veulent l'interrupteur allumé passent sur la base A installée`, 'base_a', ALLUMES);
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
console.log(echecs ? `\n${echecs} échec(s).` : '\nTout est vert : essai « ancienne base » du renommage (A2, A3, A5).');
process.exit(echecs ? 1 : 0);
