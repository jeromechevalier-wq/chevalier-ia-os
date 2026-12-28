// Le choix des tests de la base sur une PR (outils/base/choisir-tests.js), leur répartition, et le contrôle avant mise en ligne. Hors réseau, sans PostgreSQL.
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { readFileSync, readdirSync } from 'node:fs';
import { verdict } from '../scripts/base-complete-verte.mjs';

const { choisir, repartir, nombreDeParts, duSocle, instructions, PARTS_MAX, SOCLE } = createRequire(import.meta.url)('../outils/base/choisir-tests.js');
const BASE = new URL('../outils/base/', import.meta.url);
const lire = (d) => readdirSync(new URL(d, BASE)).filter((f) => f.endsWith('.sql')).sort().map((nom) => ({ nom, sql: readFileSync(new URL(`${d}/${nom}`, BASE), 'utf8') }));
const migrations = lire('migrations');
const tests = lire('tests');
const scripts = lire('scripts');
const noms = tests.map((t) => t.nom);
const vrai = (...changements) => choisir({ changements: changements.map(([statut, f]) => ({ statut, fichier: f.startsWith('.') ? f : `outils/base/${f}` })), migrations, tests, scripts });

// Une petite base inventée : une table, une vue qui la lit, une fonction qui lit la vue, un déclencheur, et beaucoup de tests sans rapport.
const petit = (sql, changements = [{ statut: 'A', fichier: 'outils/base/migrations/900_neuve.sql' }], plus = {}) => choisir({
  changements,
  migrations: [{ nom: '001_a.sql', sql: "create table t_a (id int);\ncreate view v_a as select * from t_a;\ncreate function f_a() returns int language sql as $$ select count(*) from v_a; $$;\ncreate function f_garde() returns trigger language plpgsql as $$ begin return new; end $$;\ncreate table t_b (id int);\ncreate trigger x before insert on t_b for each row execute function f_garde();" }, { nom: '900_neuve.sql', sql }],
  tests: [{ nom: '01_structure.sql', sql: '' }, { nom: '20_table.sql', sql: 'select t_a' }, { nom: '21_fonction.sql', sql: 'select f_a()' }, { nom: '22_t_b.sql', sql: 'insert into t_b' }, ...Array.from({ length: 20 }, (_, i) => ({ nom: `9${i}_autre.sql`, sql: 'select 1' }))],
  ...plus,
});

describe('choix des tests de la base', () => {
  test('dans le doute, tout', () => {
    for (const c of [['M', 'tester.js'], ['M', 'choisir-tests.js'], ['M', 'installer.js'], ['A', 'base-jetable.js'], ['M', '.github/workflows/base.yml'], ['M', 'tests/aides.inc'], ['M', 'tests/00_aides.sql'],
      ['M', 'migrations/004_factures.sql'], ['D', 'migrations/004_factures.sql'], ['D', 'tests/10_listes_fermees.sql'], ['M', 'tests/a-activer/03_qui_verifie.sql'], ['M', 'a-activer/003_qui_verifie.sql'], ['A', 'inconnu.txt'], ['A', 'migrations/999_absente.sql']]) {
      assert.equal(vrai(c).tout, true, c.join(' '));
      assert.equal(vrai(['M', 'tests/97_notes_unite_reference.sql'], c).tout, true, `même mêlé à un test : ${c.join(' ')}`);
    }
    assert.equal(vrai().tout, true, 'aucun changement reconnu');
    assert.equal(vrai(['M', 'REGLES.md']).tout, true);
  });
  test('un test modifié : lui et le socle', () => {
    const r = vrai(['M', 'tests/97_notes_unite_reference.sql']);
    assert.equal(r.tout, false);
    assert.deepEqual(r.fichiers, noms.filter((n) => duSocle(n) || n === '97_notes_unite_reference.sql'));
  });
  test('chaque préfixe du socle désigne au moins un fichier', () => {
    for (const p of SOCLE) assert.ok(noms.some((n) => n.startsWith(p)), p);
  });
  test('un script : les tests qui le rejouent', () => {
    const r = vrai(['M', 'scripts/106-revenir.sql']);
    if (!r.tout) assert.ok(r.fichiers.includes('106_vues_legeres.sql'));
  });
  test('un programme .mjs : le socle ; aucun test SQL ni tester.js ne lit un .mjs ou un .sh', () => {
    assert.deepEqual(vrai(['M', 'tester-porte.mjs']).fichiers, noms.filter(duSocle));
    for (const t of [...tests, ...scripts, ...migrations]) assert.ok(!/^\s*\\(?:i|ir|include|include_relative|!)\s*\S*\.(?:mjs|sh)\b/m.test(t.sql), t.nom);
    const requis = [...readFileSync(new URL('tester.js', BASE), 'utf8').matchAll(/require\('(\.[^']+)'\)/g)].map((m) => m[1]);
    assert.deepEqual(requis, ['./choisir-tests.js', './liste-migrations.js', './base-jetable.js', './sans-autovacuum.js']);
  });
  test('une migration : les tests des objets touchés et de ce qui en dépend', () => {
    assert.deepEqual(petit('alter table t_a add column b int;').fichiers, ['01_structure.sql', '20_table.sql', '21_fonction.sql']);
    assert.deepEqual(petit('create or replace view v_a as select 1;').fichiers, ['01_structure.sql', '21_fonction.sql']);
    assert.deepEqual(petit('create or replace function f_garde() returns trigger language plpgsql as $$ begin return null; end $$;').fichiers, ['01_structure.sql', '22_t_b.sql'], 'la table du déclencheur');
    assert.deepEqual(petit("do $$ begin execute format('alter table %I add c int', 't_b'); end $$;").fichiers, ['01_structure.sql', '22_t_b.sql'], 'noms écrits dans le bloc');
    assert.deepEqual(petit('revoke all on t_b from public;').fichiers, ['01_structure.sql', '22_t_b.sql']);
    // Une aide appelée par la fonction d'un déclencheur : les tests de la table du déclencheur sont joués (relecture du 23/12/2026).
    const avecAide = (sql) => [{ nom: '001_a.sql', sql: "create function f_aide() returns int language sql as $$ select 1 $$;\ncreate function f_garde() returns trigger language plpgsql as $$ begin perform f_aide(); return new; end $$;\ncreate table t_b (id int);\ncreate trigger x before insert on t_b for each row execute function f_garde();" }, { nom: '900_neuve.sql', sql }];
    const aide = 'create or replace function f_aide() returns int language sql as $$ select 2 $$;';
    assert.deepEqual(petit(aide, undefined, { migrations: avecAide(aide) }).fichiers, ['01_structure.sql', '22_t_b.sql'], 'la table du déclencheur, par une aide');
  });
  test('une migration illisible ou un objet partagé : tout', () => {
    assert.equal(petit("do $$ declare r record; begin for r in select relname from pg_class loop execute format('alter table %I', r.relname); end loop; end $$;").tout, true);
    assert.equal(petit('-- rien').tout, true);
    assert.equal(petit('alter table t_a add column b int;', undefined, { tests: [{ nom: '20_x.sql', sql: 't_a' }, { nom: '21_x.sql', sql: 't_a' }, { nom: '22_x.sql', sql: '' }] }).tout, true);
  });
  test('les instructions ne sont pas coupées dans un corps, un texte ou un commentaire', () => {
    assert.equal(instructions("select ';'; -- a ; b\ncreate function f() as $x$ a; b; $x$; /* ; */ select 1").length, 3);
  });
  // La vraie épreuve : pour ces migrations, les tests qu'il a fallu adapter à la main dans la même PR (relevé Git du 22/12/2026) sont retrouvés.
  test('vraies migrations : les tests adaptés dans la même PR sont choisis', () => {
    for (const [mig, attendus] of [['153_reperes_bon_entier.sql', ['133_reperes_numero_facture.sql']], ['154_reperes_champs_facture.sql', ['130_factures_reperes_passages.sql', '133_reperes_numero_facture.sql', '153_reperes_bon_entier.sql']],
      ['146_carnets_reprise_par_espace.sql', ['137_carnets_hausses.sql']], ['131_hausse_sans_seuil.sql', ['45_hausses_traitees.sql', '49_negociations.sql', '52_prix_reference.sql', '66_regle_etat_negociation.sql', '73_references_fourre_tout.sql']]]) {
      const r = vrai(['A', `migrations/${mig}`]);
      for (const a of attendus) assert.ok(r.tout || r.fichiers.includes(a), `${mig} : ${a}`);
    }
  });
});

describe('répartition', () => {
  test('chaque fichier est joué une fois exactement, quelle que soit la répartition', () => {
    for (const n of [1, 2, 3, 5, 8]) {
      const parts = repartir(noms, n);
      assert.equal(parts.length, n);
      assert.ok(parts.every((p) => p.length > 0));
      assert.deepEqual(parts.flat().sort(), [...noms].sort());
      assert.deepEqual(repartir([...noms].reverse(), n), parts, 'même résultat sur chaque machine');
    }
    assert.equal(nombreDeParts(noms), PARTS_MAX);
    assert.equal(nombreDeParts(['x.sql']), 1);
  });
});

describe('avant une mise en ligne : scripts/base-complete-verte.mjs', () => {
  const p = (fini, resultat) => ({ fini, resultat, commit: 'a'.repeat(40), lien: 'x' });
  test('aucun passage, ou seulement annulé : non', () => {
    assert.equal(verdict([]).ok, false);
    assert.equal(verdict([p('2026-12-22T01:00:00Z', 'cancelled')]).ok, false);
  });
  test('le dernier passage terminé décide', () => {
    assert.equal(verdict([p('2026-12-22T01:00:00Z', 'success')]).ok, true);
    assert.equal(verdict([p('2026-12-22T01:00:00Z', 'success'), p('2026-12-23T01:00:00Z', 'failure')]).ok, false);
    assert.equal(verdict([p('2026-12-23T01:00:00Z', 'success'), p('2026-12-22T01:00:00Z', 'failure')]).ok, true);
    assert.equal(verdict([p('2026-12-22T01:00:00Z', 'timed_out')]).ok, false);
  });
  test('le déploiement de la production le contrôle avant de publier', () => {
    const yml = readFileSync(new URL('../.github/workflows/serveur-production-deploiement.yml', import.meta.url), 'utf8');
    const i = yml.indexOf('base-complete-verte.mjs" "$COMMIT"');
    assert.ok(i > 0 && i < yml.indexOf('- name: Publier en production'));
  });
});
