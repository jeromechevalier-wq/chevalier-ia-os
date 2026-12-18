// Le SUIVI DES MIGRATIONS (migration 119, décision de Jérôme du 18/12/2026) : tout ce qui se vérifie SANS base (la coche « Tests » n'a pas de PostgreSQL).
// L'essai sur une base jetable du Mac : node outils/base/tester-installer.mjs (I-20 à I-28) et node outils/base/tester.js (tests/119_suivi_migrations.sql).
// Aucun réseau, aucune base, aucun secret, aucune donnée réelle.
import assert from 'node:assert/strict';
import { test, describe } from 'node:test';
import { readFileSync, writeFileSync, mkdtempSync, rmSync, readdirSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { tmpdir } from 'node:os';
import path from 'node:path';
import installeur from '../outils/base/installer.js';
import suivi from '../outils/base/suivi-migrations.js';
import rattrapage from '../outils/base/rattrapage-suivi-migrations.js';
import etatCli from '../outils/base/etat-migrations.js';
import commandeManuelle from '../outils/base/commande-installation-manuelle.js';

const { ecrireScript, preparerPlan, Refus } = installeur;
const DOSSIER = new URL('../outils/base/migrations/', import.meta.url).pathname;
const BASE = 'chevalier_ia_demoessai_db';
const DEBUT = ['--base', BASE, '--espace', 'demoessai'];
const H = (c) => c.repeat(64);

describe('suivi des migrations : empreinte et liste des fichiers', () => {
  test('SM-U1 l\'empreinte est le SHA-256 du contenu du fichier, stable', () => {
    const d = mkdtempSync(path.join(tmpdir(), 'sm-'));
    try {
      const f = path.join(d, '001_essai.sql');
      writeFileSync(f, 'select 1;\n');
      const attendu = createHash('sha256').update('select 1;\n').digest('hex');
      assert.equal(suivi.empreinteFichier(f), attendu);
      assert.equal(suivi.empreinteFichier(f), attendu, 'deux lectures : la même');
      writeFileSync(f, 'select 2;\n');
      assert.notEqual(suivi.empreinteFichier(f), attendu, 'le contenu change : l\'empreinte change');
      writeFileSync(path.join(d, 'pas_une_migration.sql'), 'x');
      assert.throws(() => suivi.listerMigrations(d), /Nom de migration inattendu/);
    } finally { rmSync(d, { recursive: true, force: true }); }
  });

  test('SM-U2 toutes les migrations du dépôt sont listées dans l\'ordre, avec leur empreinte ; 119 est là', () => {
    const l = suivi.listerMigrations();
    assert.equal(l.length, readdirSync(DOSSIER).filter((f) => f.endsWith('.sql')).length);
    assert.deepEqual(l.map((x) => x.fichier), [...l.map((x) => x.fichier)].sort());
    for (const m of l) { assert.match(m.empreinte, /^[0-9a-f]{64}$/); assert.equal(m.numero, Number(m.fichier.slice(0, 3))); }
    assert.ok(l.some((m) => m.fichier === suivi.FICHIER_SOCLE && m.numero === 119));
    assert.equal(new Set(l.map((m) => m.numero)).size, l.length, 'un numéro n\'est jamais pris deux fois');
  });
});

describe('suivi des migrations : comparer et afficher l\'état', () => {
  const fichiers = [{ numero: 1, fichier: '001_a.sql', empreinte: H('a') }, { numero: 2, fichier: '002_b.sql', empreinte: H('b') }, { numero: 3, fichier: '003_c.sql', empreinte: H('c') }, { numero: 4, fichier: '004_d.sql', empreinte: H('d') }];
  const ligne = (numero, fichier, empreinte, installateur = 'installateur') => ({ numero, fichier, empreinte, installateur, installeLe: installateur === 'rattrapage' ? '' : '18/12/2026 10:00', nbInstallations: 1 });

  test('SM-U3 installée / absente / modifiée / inconnue', () => {
    const c = suivi.comparer(fichiers, [ligne(1, '001_a.sql', H('a')), ligne(2, '002_b.sql', H('x')), ligne(4, '004_d.sql', H('d'), 'rattrapage'), ligne(9, '009_fantome.sql', H('f'))]);
    assert.deepEqual(c.elements.map((e) => `${e.numero}:${e.statut}`), ['1:installee', '2:modifiee', '3:absente', '4:installee', '9:inconnue']);
    assert.deepEqual(c.resume, { installee: 2, absente: 1, modifiee: 1, inconnue: 1, rattrapage: 1 });
    // Un fichier renommé (même numéro, autre nom) = une ligne inconnue ET un fichier absent : rien n'est deviné.
    const r = suivi.comparer(fichiers.slice(0, 1), [ligne(1, '001_autre.sql', H('a'))]);
    assert.deepEqual(r.elements.map((e) => e.statut).sort(), ['absente', 'inconnue']);
  });

  test('SM-U4 l\'affichage : les anomalies, le résumé, la table absente ; les installées seulement avec --tout', () => {
    const c = suivi.comparer(fichiers, [ligne(1, '001_a.sql', H('a')), ligne(2, '002_b.sql', H('x'))]);
    const texte = suivi.formaterEtat('chevalier_ia_demo_db', c).join('\n');
    assert.match(texte, /002  MODIFIÉE depuis l'installation/);
    assert.match(texte, /003  ABSENTE/);
    assert.doesNotMatch(texte, /001  installée/);
    assert.match(texte, /Résumé : 1 installée\(s\) \(dont 0 par rattrapage, date inconnue\), 2 absente\(s\), 1 modifiée\(s\), 0 inconnue\(s\)/);
    assert.match(suivi.formaterEtat('b', c, { tout: true }).join('\n'), /001  installée/);
    assert.match(suivi.formaterEtat('b', c, { tableAbsente: true }).join('\n'), /migration 119 n'est pas installée/);
    assert.match(suivi.formaterEtat('b', suivi.comparer(fichiers, [ligne(1, '001_a.sql', H('a'), 'rattrapage')]), { tout: true }).join('\n'), /001  installée — rattrapage, date inconnue/);
  });

  test('SM-U5 la lecture d\'une base : table absente, lignes lues, erreur de connexion lisible', () => {
    const faux = (reponses) => (base, args, entree) => reponses.shift()(entree);
    const absent = suivi.lireSuivi(faux([() => ({ status: 0, stdout: 'f\n', stderr: '' })]), 'b');
    assert.deepEqual(absent, { tableAbsente: true, lignes: [] });
    const lu = suivi.lireSuivi(faux([() => ({ status: 0, stdout: 't\n', stderr: '' }), () => ({ status: 0, stdout: `5|005_x.sql|${H('a')}|rattrapage||1\n`, stderr: '' })]), 'b');
    assert.deepEqual(lu.lignes, [{ numero: 5, fichier: '005_x.sql', empreinte: H('a'), installateur: 'rattrapage', installeLe: '', nbInstallations: 1 }]);
    assert.throws(() => suivi.lireSuivi(faux([() => ({ status: 2, stdout: '', stderr: 'psql: connection refused\nautre' })]), 'b'), /connection refused/);
  });
});

describe('suivi des migrations : l\'installateur', () => {
  const migrations = readdirSync(DOSSIER).filter((f) => f.endsWith('.sql')).sort().map((f) => `/depot/migrations/${f}`);
  const empreintes = Object.fromEntries(migrations.map((f, i) => [f, createHash('sha256').update(String(i)).digest('hex')]));

  test('SM-U6 écriture DANS la même transaction : un begin, une fin, 119 jouée d\'abord, puis chaque migration suivie de SA ligne', () => {
    for (const fin of ['rollback', 'commit']) {
      const s = ecrireScript(migrations, { avecCompte: true, fin, suivi: { version: 'abc123def456', empreintes } });
      const lignes = s.trimEnd().split('\n');
      assert.equal(lignes[1], 'begin;');
      assert.equal(lignes[lignes.length - 1], `${fin};`);
      assert.equal((s.match(/^(begin|commit|rollback);$/gm) || []).length, 2, 'une seule transaction');
      const sources = [...s.matchAll(/^\\i '(.*)'$/gm)].map((m) => m[1]);
      assert.equal(sources[0], '/depot/migrations/119_suivi_migrations.sql', 'la table de suivi d\'abord');
      assert.deepEqual(sources.slice(1), migrations, 'puis toutes les migrations, dans l\'ordre');
      assert.ok(s.indexOf('\\i ') > s.indexOf("current_database() !~ '^chevalier_ia_[a-z0-9]{3,11}essai_db$'"), 'la garde du nom reste avant tout');
      // Chaque \i est encadré : horloge avant, enregistrement juste après, avec le bon numéro, le bon nom et la bonne empreinte.
      migrations.forEach((f) => {
        const nom = path.basename(f); const n = Number(nom.slice(0, 3));
        const motif = `select clock_timestamp()::text as suivi_debut \\gset\n\\i '${f}'\nselect outillage.suivi_enregistrer(${n}, '${nom}', '${empreintes[f]}', :'suivi_debut'::timestamptz, 'abc123def456', 'installateur');\n`;
        assert.ok(s.includes(motif), nom);
      });
      // La preuve finale (une ligne par migration) est AVANT la fin de la transaction.
      assert.ok(s.indexOf('le suivi des migrations est incomplet') > s.lastIndexOf('suivi_enregistrer('));
      assert.ok(s.indexOf('le suivi des migrations est incomplet') < s.lastIndexOf(`${fin};`));
      assert.doesNotMatch(s, /delete\s+from|truncate|drop\s+(schema|table)/i);
    }
  });

  test('SM-U7 sans suivi, le script est celui d\'avant ; un suivi mal formé est refusé', () => {
    const sans = ecrireScript(migrations, { avecCompte: false, fin: 'rollback' });
    assert.doesNotMatch(sans, /suivi_enregistrer|outillage/);
    assert.deepEqual([...sans.matchAll(/^\\i '(.*)'$/gm)].map((m) => m[1]), migrations);
    const ok = { version: null, empreintes };
    assert.match(ecrireScript(migrations, { avecCompte: false, fin: 'commit', suivi: ok }), /, null, 'installateur'\);\n/, 'version absente : null');
    assert.throws(() => ecrireScript(migrations, { avecCompte: false, fin: 'commit', suivi: { version: null, empreintes: { ...empreintes, [migrations[0]]: 'x\'; drop table y; --' } } }), /suivi/);
    assert.throws(() => ecrireScript(migrations, { avecCompte: false, fin: 'commit', suivi: { version: 'a\'b', empreintes } }), /version/);
    assert.throws(() => ecrireScript(migrations.filter((f) => !f.includes('119_')), { avecCompte: false, fin: 'commit', suivi: ok }), /119_suivi_migrations/);
    assert.throws(() => ecrireScript(['/depot/migrations/Mauvais Nom.sql', ...migrations], { avecCompte: false, fin: 'commit', suivi: { version: null, empreintes: { ...empreintes, '/depot/migrations/Mauvais Nom.sql': H('a') } } }));
  });

  test('SM-U8 --etat : lecture seule, jamais avec une option qui écrit ; le nom de base reste celui d\'une base d\'essai', () => {
    assert.equal(preparerPlan([...DEBUT, '--etat']).etat, true);
    assert.equal(preparerPlan(DEBUT).etat, false);
    for (const plus of [['--pour-de-bon'], ['--creer'], ['--remise-a-zero'], ['--compte', 'porte_fn'], ['--voisine-reelle', 'achats'], ['--couper-les-connexions']]) {
      assert.throws(() => preparerPlan([...DEBUT, '--etat', ...plus]), Refus, plus.join(' '));
    }
    assert.throws(() => preparerPlan(['--base', 'achats', '--espace', 'demoessai', '--etat']), Refus, 'l\'installateur ne lit pas une vraie base : c\'est etat-migrations.js');
    const source = readFileSync(new URL('../outils/base/installer.js', import.meta.url), 'utf8');
    assert.match(source, /creerPsql\(trouverPsql\(env\), cx, env, \{ lectureSeule: true \}\)/);
    assert.match(source, /default_transaction_read_only=on/);
  });

  test('SM-U9 le programme d\'état des vraies bases : seulement des noms de bases de Chevalier IA OS, lecture seule', () => {
    for (const ok of ['achats', 'chevalier_ia_maison01_db', 'chevalier_ia_maison02_db', 'chevalier_ia_demoessai_db']) assert.equal(etatCli.verifierNomBaseSuivi(ok), ok);
    for (const mauvais of ['postgres', 'template1', '', 'achats ', 'Achats', 'chevalier_ia_x_db', 'chevalier_ia_maison01_db; drop database achats', 'chevalier_ia_a-b_db', undefined, 42]) {
      assert.throws(() => etatCli.verifierNomBaseSuivi(mauvais), Refus, String(mauvais));
    }
    assert.deepEqual(etatCli.lireArgumentsEtat(['--base', 'achats', '--tout']), { base: 'achats', connexionFichier: undefined, tout: true });
    for (const args of [[], ['--base'], ['--base', 'achats', '--ecrire'], ['--base', 'achats', '--base', 'achats'], ['--base', 'postgres']]) assert.throws(() => etatCli.lireArgumentsEtat(args), Refus, args.join(' '));
    const source = readFileSync(new URL('../outils/base/etat-migrations.js', import.meta.url), 'utf8');
    assert.match(source, /lectureSeule: true/);
    assert.doesNotMatch(source, /creerPsql\(trouverPsql\(env\), cx, env\)(?!,)/, 'jamais de session qui écrit');
  });
});

describe('suivi des migrations : le rattrapage', () => {
  test('SM-U10 les objets créés par un fichier (tables, vues, fonctions, déclencheurs, colonnes, index, types), commentaires ignorés', () => {
    const sql = `-- create table public.dans_un_commentaire (x int);
/* create table public.dans_un_bloc (x int); */
create table if not exists public.alpha (x int);
create or replace view public.v_beta as select 1;
create materialized view gamma as select 1;
create or replace function public.delta(a int) returns int language sql as 'select 1';
create trigger t_eps before insert on public.alpha for each row execute function public.delta();
alter table public.alpha add column if not exists zeta text;
create unique index if not exists i_eta on public.alpha (x);
create type public.theta as enum ('a');
create temp table pas_compte (x int);
create table outillage.iota (x int);`;
    const o = rattrapage.extraireObjets(sql).map((x) => `${x.genre}:${x.schema}.${x.nom}${x.table ? `@${x.table}` : ''}${x.colonne ? `.${x.colonne}` : ''}`).sort();
    assert.deepEqual(o, ['col:public.alpha@alpha.zeta', 'func:public.delta', 'idx:public.i_eta@alpha', 'table:outillage.iota', 'table:public.alpha', 'trig:public.t_eps@alpha', 'type:public.theta', 'view:public.gamma', 'view:public.v_beta'].sort());
  });

  test('SM-U11 un objet qu\'une migration plus récente (ou la même, plus bas) retire n\'est pas à vérifier', () => {
    const f = (numero, sql) => ({ numero, fichier: `${String(numero).padStart(3, '0')}_x.sql`, empreinte: H('a'), sql });
    const fichiers = [
      f(1, 'create table public.a (x int); create view public.v1 as select 1; create function public.fn() returns int language sql as \'select 1\'; alter table public.a add column c int;'),
      f(2, 'drop view if exists public.v1; alter table public.a drop column c;'),
      f(3, 'create table public.b (x int); create index i_b on public.b (x); drop index i_b; create table public.temp1 (x int); drop table public.temp1;'),
      f(4, 'create table public.d (x int); drop table public.d; create table public.d (x int);'),
    ];
    const noms = (i) => rattrapage.objetsAVerifier(fichiers, i).map((o) => `${o.genre}:${o.nom}${o.colonne ? `.${o.colonne}` : ''}`).sort();
    assert.deepEqual(noms(0), ['func:fn', 'table:a']);
    assert.deepEqual(noms(2), ['table:b']);
    assert.deepEqual(noms(3), ['table:d'], 'recréé après le drop : à vérifier');
    // Un « drop table » d'une migration plus récente retire aussi les colonnes, déclencheurs et index de cette table.
    assert.deepEqual(rattrapage.objetsAVerifier([f(1, 'create table public.a (x int); alter table public.a add column c int; create index i_a on public.a (x);'), f(2, 'drop table public.a;')], 0), []);
  });

  test('SM-U12 le classement : suivie, à enregistrer (tous présents), incomplète (un manque), non vérifiable, acceptée', () => {
    const f = (numero, sql) => ({ numero, fichier: `${String(numero).padStart(3, '0')}_x.sql`, empreinte: H('a'), sql });
    const fichiers = [f(1, 'create table public.a (x int);'), f(2, 'create table public.b (x int); create table public.c (x int);'), f(3, 'create table public.d (x int);'), f(4, 'grant select on public.a to porte;'), f(5, 'create table public.e (x int);')];
    const verification = rattrapage.lireVerification(['001|table|public|a|||true', '002|table|public|b|||true', '002|table|public|c|||false', '003|table|public|d|||true'].join('\n'));
    const c = rattrapage.classer(fichiers, new Set(['5|005_x.sql']), verification, new Set());
    assert.deepEqual(c.map((x) => `${x.numero}:${x.etat}`), ['1:a_enregistrer', '2:incomplete', '3:a_enregistrer', '4:non_verifiable', '5:suivie']);
    assert.match(c[1].manquants[0], /table public\.c/);
    assert.equal(rattrapage.classer(fichiers, new Set(), verification, new Set([4]))[3].etat, 'acceptee');
    assert.equal(rattrapage.classer(fichiers, new Set(), verification, new Set([2]))[1].etat, 'incomplete', 'on n\'accepte pas une migration dont un objet manque');
    // Aucune ligne lue pour une migration qui a des objets : jamais enregistrée par défaut.
    assert.equal(rattrapage.classer([f(1, 'create table public.a (x int);')], new Set(), {}, new Set())[0].etat, 'incomplete');
  });

  test('SM-U13 la requête de lecture : seulement un select, des identifiants sûrs ; le script d\'écriture : une transaction, jamais de date, jamais d\'écrasement', () => {
    const q = rattrapage.sqlVerification([{ ref: '073', genre: 'table', schema: 'public', nom: 'a' }, { ref: '073', genre: 'trig', schema: 'public', nom: 't', table: 'a' }]);
    assert.match(q, /^with veut/);
    assert.doesNotMatch(q, /\b(insert\s+into|update\s+\w|delete\s+from|drop\s+\w|alter\s+\w)/i);
    for (const mauvais of [{ ref: '073', genre: 'table', schema: 'public', nom: 'a\'; drop table x; --' }, { ref: '07', genre: 'table', schema: 'public', nom: 'a' }, { ref: '073', genre: 'autre', schema: 'public', nom: 'a' }]) {
      assert.throws(() => rattrapage.sqlVerification([mauvais]), /objet invalide/);
    }
    const s = rattrapage.ecrireScriptRattrapage([{ numero: 7, fichier: '007_x.sql', empreinte: H('a'), etat: 'acceptee', objets: 0 }, { numero: 8, fichier: '008_y.sql', empreinte: H('b'), etat: 'a_enregistrer', objets: 12 }]);
    assert.equal((s.match(/^begin;$/gm) || []).length, 1); assert.equal((s.match(/^commit;$/gm) || []).length, 1);
    assert.match(s, /suivi_rattraper\(7, '007_x\.sql', 'a{64}', 'rattrapage : acceptée sans preuve \(décision humaine\)'\)/);
    assert.match(s, /suivi_rattraper\(8, '008_y\.sql', 'b{64}', 'rattrapage : 12 objet\(s\) vérifié\(s\) présent\(s\)'\)/);
    assert.doesNotMatch(s, /installe_le|now\(\)|clock_timestamp|update|delete|truncate/i, 'aucune date inventée, aucun écrasement');
    assert.throws(() => rattrapage.ecrireScriptRattrapage([{ numero: 7, fichier: '007_x.sql', empreinte: 'pas-un-sha', etat: 'a_enregistrer', objets: 1 }]));
    assert.throws(() => rattrapage.ecrireScriptRattrapage([{ numero: 7, fichier: '7; drop.sql', empreinte: H('a'), etat: 'a_enregistrer', objets: 1 }]));
  });

  test('SM-U17 la preuve du rattrapage : seulement ce qu\'un fichier crée POUR LA PREMIÈRE FOIS (un « create or replace » d\'un objet déjà créé plus tôt ne prouve rien)', () => {
    const f = (numero, sql) => ({ numero, fichier: `${String(numero).padStart(3, '0')}_x.sql`, empreinte: H('a'), sql });
    const fichiers = [
      f(1, 'create table public.a (x int); create view public.v as select 1; create function public.fn() returns int language sql as \'select 1\';'),
      f(2, 'create or replace view public.v as select 2; create or replace function public.fn() returns int language sql as \'select 2\';'),
      f(3, 'create or replace view public.v as select 3; create table public.b (x int);'),
    ];
    const noms = (i) => rattrapage.objetsAVerifier(fichiers, i).map((o) => `${o.genre}:${o.nom}`).sort();
    assert.deepEqual(noms(0), ['func:fn', 'table:a', 'view:v']);
    assert.deepEqual(noms(1), [], 'que des remplacements : aucune preuve (non vérifiable, --accepter)');
    assert.deepEqual(noms(2), ['table:b'], 'la vue remplacée ne compte pas, la table neuve compte');
    // Au 18/12/2026, sur les vraies migrations : les 15 qui ne font que remplacer deviennent non vérifiables (21 au total avec les 6 d\'avant).
    const reels = suivi.listerMigrations().map((m) => ({ ...m, sql: readFileSync(m.chemin, 'utf8') }));
    const sansPreuve = reels.filter((m, i) => rattrapage.objetsAVerifier(reels, i).length === 0).map((m) => m.numero);
    for (const n of [7, 10, 18, 26, 31, 32, 34, 37, 38, 39, 42, 45, 46, 54, 60, 64, 65, 76, 95, 99, 102]) assert.ok(sansPreuve.includes(n), `${n} non vérifiable`);
    assert.ok(sansPreuve.length >= 21, `${sansPreuve.length} migrations sans preuve`);
  });

  test('SM-U18 le rattrapage sur une vraie base exige --confirmer <nom exact> ; sur une base d\'essai, non', () => {
    const vraie = ['--base', 'chevalier_ia_demo_db'];
    assert.equal(rattrapage.lireArgumentsRattrapage(vraie).ecrire, false, 'lire ne demande rien');
    assert.throws(() => rattrapage.lireArgumentsRattrapage([...vraie, '--ecrire']), Refus);
    assert.throws(() => rattrapage.lireArgumentsRattrapage([...vraie, '--ecrire', '--confirmer', 'chevalier_ia_autre_db']), Refus);
    assert.throws(() => rattrapage.lireArgumentsRattrapage([...vraie, '--confirmer', 'chevalier_ia_demo_db']), Refus, '--confirmer seul (sans --ecrire)');
    assert.equal(rattrapage.lireArgumentsRattrapage([...vraie, '--ecrire', '--confirmer', 'chevalier_ia_demo_db']).ecrire, true);
    assert.equal(rattrapage.lireArgumentsRattrapage(['--base', 'chevalier_ia_demoessai_db', '--ecrire']).ecrire, true, 'base d\'essai : sans confirmation');
  });

  test('SM-U19 la commande d\'installation à la main : lecture seule, une transaction (le fichier PUIS l\'inscription « manuel »), nom de base et numéro contrôlés', () => {
    const { args, appel, m } = commandeManuelle.argumentsPsql({ migration: '119', base: 'chevalier_ia_demo_db' });
    assert.ok(args.includes('-1'), 'une seule transaction');
    assert.ok(args.indexOf('-f') < args.indexOf('-c'), 'le fichier d\'abord, l\'inscription ensuite');
    assert.equal(args[args.indexOf('-f') + 1], m.chemin);
    assert.match(appel, new RegExp(`^select outillage\\.suivi_enregistrer\\(119, '119_suivi_migrations\\.sql', '${m.empreinte}', null, (null|'[0-9a-f]{12}(\\+modifie)?'), 'manuel'\\);$`));
    const texte = commandeManuelle.texteCommande({ migration: '119', base: 'chevalier_ia_demo_db' });
    assert.match(texte, /^psql -h "\$HOTE"/m);
    assert.doesNotMatch(texte, /PGPASSWORD=\S/, 'aucun secret');
    for (const mauvais of [{ migration: '119', base: 'postgres' }, { migration: 'x', base: 'achats' }, { migration: '999', base: 'achats' }, { migration: undefined, base: 'achats' }]) {
      assert.throws(() => commandeManuelle.argumentsPsql(mauvais), Refus);
    }
    assert.throws(() => commandeManuelle.lireArgumentsCommande(['--migration', '119', '--force']), Refus);
    const source = readFileSync(new URL('../outils/base/commande-installation-manuelle.js', import.meta.url), 'utf8');
    assert.doesNotMatch(source, /spawn|exec|child_process|writeFile|appendFile/, 'ce programme imprime, il n\'exécute ni n\'écrit rien');
  });

  test('SM-U20 la version de l\'outil : le commit, avec « +modifie » si des fichiers de outils/base sont modifiés sans commit ; sans git, null', () => {
    const v = suivi.versionOutil();
    assert.ok(v === null || /^[0-9a-f]{7,40}(\+modifie)?$/.test(v), String(v));
    const d = mkdtempSync(path.join(tmpdir(), 'sm-'));
    try { assert.equal(suivi.versionOutil(d), null, 'hors dépôt : pas de version'); } finally { rmSync(d, { recursive: true, force: true }); }
  });

  test('SM-U14 les arguments : lecture seule par défaut, --ecrire explicite, --accepter des numéros seulement, nom de base contrôlé', () => {
    const a = rattrapage.lireArgumentsRattrapage(['--base', 'chevalier_ia_demo_db']);
    assert.equal(a.ecrire, false); assert.equal(a.accepter.size, 0);
    const b = rattrapage.lireArgumentsRattrapage(['--base', 'achats', '--accepter', '007,010', '--ecrire', '--confirmer', 'achats']);
    assert.equal(b.ecrire, true); assert.deepEqual([...b.accepter], [7, 10]);
    for (const args of [[], ['--base', 'postgres'], ['--base', 'achats', '--force'], ['--base', 'achats', '--accepter', 'sept'], ['--base', 'achats', '--accepter', '7'], ['--base', 'achats', '--accepter', '007;010'],
      ['--base', 'achats', '--accepter', '007', '--accepter', '010'], ['--base', 'achats', '--ecrire=1']]) {
      assert.throws(() => rattrapage.lireArgumentsRattrapage(args), Refus, args.join(' '));
    }
    const source = readFileSync(new URL('../outils/base/rattrapage-suivi-migrations.js', import.meta.url), 'utf8');
    assert.match(source, /if \(!plan\.ecrire\) \{[\s\S]*LECTURE SEULE[\s\S]*return 0;/, 'sans --ecrire, le programme s\'arrête avant toute écriture');
    assert.ok(source.indexOf('LECTURE SEULE') < source.indexOf('creerPsql(psqlExe, cx, env);'), 'la session qui écrit n\'est ouverte qu\'après');
    assert.match(source, /creerPsql\(psqlExe, cx, env, \{ lectureSeule: true \}\)/);
  });
});

describe('suivi des migrations : la migration 119 elle-même', () => {
  const sql = readFileSync(new URL('../outils/base/migrations/119_suivi_migrations.sql', import.meta.url), 'utf8');
  const code = sql.split('\n').filter((l) => !/^\s*--/.test(l)).join('\n');

  test('SM-U15 aucun droit accordé : pas de grant, des revoke pour public et les cinq rôles ; un schéma à part ; pas de suppression', () => {
    assert.doesNotMatch(code, /\bgrant\b/i, 'aucun grant dans 119');
    for (const r of ['porte', 'robot_reflets', 'indicateurs', 'robot_courrier', 'robot_lecture']) assert.match(code, new RegExp(`'${r}'`));
    assert.match(code, /revoke all on schema outillage from public/);
    assert.match(code, /revoke all on outillage\.suivi_migrations from public/);
    assert.match(code, /create table if not exists outillage\.suivi_migrations/);
    assert.doesNotMatch(code, /public\.suivi_migrations/);
    assert.match(code, /before delete on outillage\.suivi_migrations/);
    assert.match(code, /before truncate on outillage\.suivi_migrations/);
    assert.match(code, /installe_le is not null or installateur = 'rattrapage'/, 'une date inconnue est réservée au rattrapage');
    assert.match(code, /installateur in \('installateur', 'manuel', 'rattrapage'\)/, 'trois sources');
    assert.match(code, /pg_get_userbyid\(c\.relowner\) <> current_user/, 'garde de début : même propriétaire que les tables');
  });

  test('SM-U16 elle ne dépend d\'aucune autre migration, est rejouable, et ne touche à rien d\'existant', () => {
    assert.doesNotMatch(code, /to_regclass\('public|public\./, 'rien de public');
    assert.doesNotMatch(code, /\b(drop\s+(table|schema|view|column)|alter\s+table\s+public|delete\s+from|update\s+public|insert\s+into\s+public)/i);
    assert.doesNotMatch(code, /espace_id|registre_tables/);
    // Pas de prénom ni d'adresse personnelle dans ce que la base porte (règle de Jérôme du 01/12/2026).
    assert.doesNotMatch(sql, /jérôme chevalier|jerome\.chevalier|@gmail|@chevalier-ia/i);
  });
});
