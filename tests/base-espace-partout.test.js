// Migration 050 (02/12/2026, décision de Jérôme) : TOUTES les tables de la base ont espace_id, registre et mode d'emploi compris.
// La preuve dans la base elle-même vit dans outils/base/tests/51_espace_id_partout.sql (catalogue de PostgreSQL, sur le Mac). Ici, des
// contrôles de TEXTE sur les fichiers de migration, qui tournent dans la coche « Tests » : ils arrêtent une PR qui remettrait une table
// sans espace, ou une écriture de structure hors de l'espace modèle. Aucun réseau, aucune base, aucune donnée.
import assert from 'node:assert/strict';
import { test, describe } from 'node:test';
import { readFileSync, readdirSync } from 'node:fs';
import { createRequire } from 'node:module';

const DOSSIER = new URL('../outils/base/migrations/', import.meta.url);
const FICHIERS = readdirSync(DOSSIER).filter((f) => f.endsWith('.sql')).sort();
const lire = (f) => readFileSync(new URL(f, DOSSIER), 'utf8');
// Le texte sans ses commentaires (« -- … » jusqu'à la fin de la ligne) : un commentaire peut citer l'ancienne écriture.
const code = (f) => lire(f).split('\n').map((l) => l.replace(/--.*$/, '')).join('\n');
const STRUCTURE = ['registre_tables', 'mode_emploi_objets', 'mode_emploi_champs'];

describe('050 : espace_id sur toutes les tables (contrôles de texte des migrations)', () => {
  test('E-1 des migrations sont bien lues (sinon ce test ne prouverait rien)', () => {
    assert.ok(FICHIERS.length >= 50, `${FICHIERS.length} fichiers`);
    assert.ok(FICHIERS.some((f) => f.startsWith('050_espace_id_partout')), '050 présente');
  });

  test('E-2 aucune migration ne pose une table SANS espace : poser_socle(…, false) est interdit', () => {
    for (const f of FICHIERS) {
      const appels = [...code(f).matchAll(/poser_socle\s*\(([^)]*)\)/g)].map((m) => m[1]);
      for (const a of appels) {
        const args = a.split(',').map((x) => x.trim());
        // La définition de la fonction (p_table text, p_avec_espace boolean default true, …) n'est pas un appel.
        if (/p_table\s+text/.test(a)) continue;
        assert.ok(args.length < 2 || !/^(false|null|f|'f'|0)$/i.test(args[1]), `${f} : poser_socle(${a}) pose une table sans espace_id`);
      }
    }
    // Et la fonction elle-même refuse « false » (détail table_sans_espace).
    assert.match(lire('001_socle.sql'), /if not coalesce\(p_avec_espace, false\) then\s+raise exception[^;]+detail = 'table_sans_espace'/);
  });

  test('E-3 les trois tables de structure sont créées avec leur espace, et leur unicité est par espace', () => {
    const m001 = code('001_socle.sql'); const m013 = code('013_mode_d_emploi.sql');
    assert.match(m001, /select public\.poser_socle\('registre_tables', true, false\);/);
    assert.match(m013, /select public\.poser_socle\('mode_emploi_objets', true, false\);/);
    assert.match(m013, /select public\.poser_socle\('mode_emploi_champs', true, false\);/);
    assert.match(m001, /add constraint registre_tables_un unique \(espace_id, nom_table\)/);
    assert.match(m013, /add constraint mode_emploi_objets_un unique \(espace_id, objet\)/);
    assert.match(m013, /add constraint mode_emploi_champs_un unique \(espace_id, objet, champ\)/);
    for (const f of FICHIERS) {
      assert.doesNotMatch(code(f), /on conflict \((nom_table|objet|objet, champ)\)/, `${f} : « on conflict » sans espace_id sur une table de structure`);
    }
  });

  test('E-4 toute migration qui écrit la structure le fait dans l’espace modèle : structure_debut() avant, structure_fin() après', () => {
    const ecrit = new RegExp(`^(insert into|update) public\\.(${STRUCTURE.join('|')})\\b|^select public\\.remplir_mode_emploi\\(\\)`, 'm');
    let vus = 0;
    for (const f of FICHIERS) {
      if (f.startsWith('018_')) continue;   // 018 ne s'applique qu'à une base d'avant 018, donc d'avant 050 (tables encore sans espace)
      const lignes = code(f).split('\n');
      const ecritures = lignes.map((l, i) => (ecrit.test(l) ? i : -1)).filter((i) => i >= 0);
      if (!ecritures.length) continue;
      vus += 1;
      const debut = lignes.findIndex((l) => /^select public\.structure_debut\(\);/.test(l));
      const fin = lignes.findLastIndex((l) => /^select public\.structure_fin\(\);/.test(l));
      assert.ok(debut >= 0 && fin > debut, `${f} : structure_debut() et structure_fin() attendus`);
      assert.ok(ecritures[0] > debut && ecritures.at(-1) < fin, `${f} : une écriture de structure est hors du cadre (ligne ${ecritures[0] + 1} ou ${ecritures.at(-1) + 1})`);
      assert.equal(lignes.filter((l) => /^select public\.structure_debut\(\);/.test(l)).length, lignes.filter((l) => /^select public\.structure_fin\(\);/.test(l)).length, `${f} : autant de débuts que de fins`);
    }
    assert.ok(vus >= 17, `${vus} migrations écrivent la structure`);
  });

  test('E-5 après 050, une migration qui écrit la structure se termine par preparer_espaces() (chaque espace reçoit sa copie)', () => {
    for (const f of FICHIERS.filter((x) => x.slice(0, 3) >= '050')) {
      const c = code(f);
      if (!/structure_debut\(\)/.test(c) && !f.startsWith('050_')) continue;
      assert.match(c, /^select public\.preparer_espaces\(\);/m, `${f} : « select public.preparer_espaces(); » attendu`);
      if (/structure_fin\(\)/.test(c)) assert.ok(c.lastIndexOf('select public.preparer_espaces();') > c.lastIndexOf('select public.structure_fin();'), `${f} : preparer_espaces() après structure_fin()`);
    }
  });

  test('E-6 l’espace modèle a le même nom dans 001 et dans 050 (050 le pose aussi, pour une base d’avant 050)', () => {
    const def = (t) => t.match(/create or replace function public\.espace_modele\(\) returns text\s+language sql immutable parallel safe as\s+\$\$ select '([a-z0-9-]+)'::text \$\$;/)?.[1];
    assert.equal(def(lire('001_socle.sql')), 'modele-base');
    assert.equal(def(lire('050_espace_id_partout.sql')), 'modele-base');
  });

  // T61 : le rejeu complet n'est plus une liste écrite. Il est construit depuis le dossier (liste-migrations.js), écrit par tester.js, joué par « \i ».
  const testSql = (nom) => readFileSync(new URL(`../outils/base/tests/${nom}`, import.meta.url), 'utf8');

  test('E-7 le test 51 rejoue TOUTES les migrations après le retour arrière (050 d’abord)', () => {
    const t51 = testSql('51_espace_id_partout.sql');
    assert.match(t51, /^\\ir \.\.\/migrations\/050_espace_id_partout\.sql\n\\i :toutes_migrations$/m);
    for (const s of ['050-avant.sql', '050-apres.sql', '050-revenir.sql']) assert.ok(t51.includes(`\\ir ../scripts/${s}`), `${s} joué par le test 51`);
  });

  test('E-7 bis le test 56 (Courrier PR 1, critère 1.8) rejoue TOUTES les migrations', () => {
    assert.match(testSql('56_rejeu_robot_courrier.sql'), /^\\i :toutes_migrations$/m);
  });

  test('E-7 ter la liste du rejeu porte chaque migration du dossier, dans l’ordre, et tester.js la donne aux tests', () => {
    const { scriptDuRejeu } = createRequire(import.meta.url)('../outils/base/liste-migrations.js');
    const chemins = FICHIERS.map((f) => `/depot/migrations/${f}`);
    assert.deepEqual([...scriptDuRejeu(chemins).matchAll(/^\\i '(.*)'$/gm)].map((m) => m[1]), chemins);
    const tester = readFileSync(new URL('../outils/base/tester.js', import.meta.url), 'utf8');
    assert.match(tester, /const migrations = fichiersSql\(path\.join\(ICI, 'migrations'\)\);/);
    assert.match(tester, /writeFileSync\(rejeu, scriptDuRejeu\(migrations\)\)/);
    assert.match(tester, /'-v', `toutes_migrations=\$\{rejeu\}`/);
  });

  test('E-8 les trois scripts de 050 existent et ne sont pas des migrations', () => {
    for (const s of ['050-avant.sql', '050-apres.sql', '050-revenir.sql']) {
      const t = readFileSync(new URL(`../outils/base/scripts/${s}`, import.meta.url), 'utf8');
      assert.match(t, /Ce n'est PAS une migration/, s);
    }
    assert.match(readFileSync(new URL('../outils/base/scripts/050-revenir.sql', import.meta.url), 'utf8'), /detail = 'espaces_differents'/);
  });
});
