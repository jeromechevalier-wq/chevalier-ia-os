// Les essais de la base sur GitHub (outils/base/choisir-essais.js, .github/workflows/base-essais.yml). Hors réseau, sans PostgreSQL.
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { createRequire } from 'node:module';
import { cpSync, mkdtempSync, readFileSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { decider } from './niveau-de-test.js';

const { COPIES, DECOUPES, LONGS, PAR_PART, sources, choisir, repartir, lectures, tousLesEssais, DE_NUIT, ANCIENNE_BASE, PARTS_MAX } = createRequire(import.meta.url)('../outils/base/choisir-essais.js');
const lire = (f) => readFileSync(new URL(`../${f}`, import.meta.url), 'utf8');
const { lirePartie, maPart } = createRequire(import.meta.url)('../outils/base/part-essai.js');
const essais = tousLesEssais();
const dePr = essais.filter((e) => !DE_NUIT.includes(e));
const M = (...fichiers) => fichiers.map((fichier) => ({ statut: 'M', fichier }));

describe('choix des essais de la base', () => {
  test('tous les tester-*.mjs du dossier sont pris, sauf l\'installation (la nuit)', () => {
    const dossier = readdirSync(new URL('../outils/base/', import.meta.url)).filter((f) => /^tester-.*\.mjs$/.test(f)).sort();
    assert.deepEqual(essais, dossier);
    assert.deepEqual(DE_NUIT, ['tester-installer.mjs']);
    for (const e of [...DE_NUIT, ...ANCIENNE_BASE]) assert.ok(essais.includes(e), e);
    assert.deepEqual(choisir(M('outils/base/choisir-essais.js')).essais, dePr);
  });
  test('chaque essai respecte PG_BIN (la machine de GitHub n\'a pas Postgres.app)', () => {
    for (const e of essais) assert.match(lire(`outils/base/${e}`), /process\.env\.PG_BIN \|\|/, e);
  });
  test('un essai modifié : lui seul ; l\'installation modifiée : aucun essai de PR', () => {
    assert.deepEqual(choisir(M('outils/base/tester-porte.mjs')).essais, ['tester-porte.mjs']);
    assert.deepEqual(choisir(M('outils/base/tester-installer.mjs', 'outils/base/installer.js')).essais, []);
    assert.deepEqual(choisir(M('js/a.js', 'docs/x.md', 'outils/base/REGLES.md')).essais, []);
  });
  test('un module du serveur : les essais qui le chargent, même de loin', () => {
    const r = choisir(M('functions/src/base/previsionnel-base.js')).essais;
    assert.ok(r.includes('tester-previsionnel-porte.mjs') && !r.includes('tester-renommage.mjs'));
    assert.ok(lectures('tester-previsionnel-porte.mjs').fichiers.has('functions/src/previsionnel/balance.js'));
    assert.deepEqual(choisir(M('functions/src/base/porte-base.js')).essais, dePr.filter((e) => lectures(e).fichiers.has('functions/src/base/porte-base.js')));
  });
  test('functions/partage (fabriqué) : la source concerne les essais, et GitHub la fabrique avant de les jouer', () => {
    for (const e of dePr) for (const f of lectures(e).fichiers) if (f.startsWith('functions/partage/')) assert.ok(sources(f).length > 0, `${e} : source de ${f} inconnue (choisir-essais.js)`);
    assert.ok(choisir(M('js/modules/crm/recherche-texte.js')).essais.includes('tester-tresorerie-ecriture.mjs'));
    assert.ok(choisir(M('js/os/maison-modules.js')).essais.includes('tester-echeances.mjs'));
    assert.match(lire('.github/workflows/base-essais.yml'), /npm ci --prefix functions\n[^\n]*\n[^\n]*\n        run: node scripts\/preparer-fonctions\.js\n/);
  });
  test('la table des copies dit exactement ce que preparer-fonctions.js fabrique, et l\'écran non copié ne concerne aucun essai', (t) => {
    // Préparation jouée dans une COPIE du dépôt : le script efface puis refait functions/partage/modules/, que d'autres tests lisent en même temps.
    const racine = fileURLToPath(new URL('..', import.meta.url));
    const copie = mkdtempSync(join(tmpdir(), 'choix-essais-'));
    t.after(() => rmSync(copie, { recursive: true, force: true }));
    for (const d of ['js', 'scripts', 'functions/src', 'functions-plateforme/src']) cpSync(join(racine, d), join(copie, d), { recursive: true });
    for (const f of ['version.json', 'functions/package.json']) cpSync(join(racine, f), join(copie, f));
    execFileSync(process.execPath, ['scripts/preparer-fonctions.js'], { cwd: copie, stdio: 'ignore', env: { ...process.env, RESOURCE_DIR: '' } });
    const partage = pathToFileURL(join(copie, 'functions', 'partage', '/'));
    const aPlat = readdirSync(partage).filter((f) => /\.(js|json)$/.test(f)).sort();
    assert.deepEqual(aPlat, Object.keys(COPIES).sort());
    const sansImports = (t) => t.split('\n').filter((l) => !/\bfrom\s*'/.test(l)).join('\n');
    for (const [copie, source] of Object.entries(COPIES)) assert.equal(sansImports(readFileSync(new URL(copie, partage), 'utf8')), sansImports(lire(source)), `${copie} n'est pas la copie de ${source}`);
    const lus = new Set(dePr.flatMap((e) => [...lectures(e).fichiers]));
    for (const f of ['js/os/firebase.js', 'js/os/supabase.js', 'js/os/acces-base.js']) assert.ok(!lus.has(f), f);
  });
  test('les outils du choix et des workflows : tous ; un import non relié : tous ; un test SQL : ceux qui lisent tout le dossier', () => {
    for (const f of ['.github/workflows/tests.yml', '.github/workflows/tests-nuit.yml', 'tests/niveau-de-test.js', 'scripts/preparer-fonctions.js']) assert.deepEqual(choisir(M(f)).essais, dePr, f);
    for (const e of dePr) assert.deepEqual(lectures(e).inconnus, [], e);
    const options = { essais: ['tester-a.mjs', 'tester-b.mjs'], lire: (e) => ({ fichiers: new Set(), texte: '', inconnus: e === 'tester-b.mjs' ? ['x.js : ./absent.js'] : [] }) };
    assert.equal(choisir(M('js/a.js'), options).essais.length, 2);
    assert.equal(choisir(M('docs/x.md'), options).essais.length, 0);
    const r = choisir(M('outils/base/tests/01_structure.sql')).essais;
    for (const e of ['tester-espace-partout.mjs', 'tester-renommage.mjs']) assert.ok(r.includes(e), e);
  });
  test('un fichier SQL nommé par un essai', () => {
    assert.ok(choisir(M('outils/base/tests/99b_tresorerie_doublons.sql')).essais.includes('tester-tresorerie-doublons.mjs'));
    assert.ok(choisir(M('outils/base/scripts/122-revenir.sql')).essais.includes('tester-tresorerie-rejeu.mjs'));
  });
  test('une migration ajoutée : les essais des objets touchés et les essais « ancienne base »', () => {
    const options = {
      essais: ['tester-a.mjs', 'tester-b.mjs', ...ANCIENNE_BASE],
      lire: (e) => ({ fichiers: new Set(), texte: e === 'tester-a.mjs' ? 'select * from t_a' : '' }),
      migrations: [{ nom: '001.sql', sql: 'create table t_a (id int);' }, { nom: '900.sql', sql: 'alter table t_a add column b int;' }, { nom: '901.sql', sql: '-- rien' }],
    };
    const A = (nom) => [{ statut: 'A', fichier: `outils/base/migrations/${nom}` }];
    assert.deepEqual(choisir(A('900.sql'), options).essais, ['tester-a.mjs', ...ANCIENNE_BASE]);
    assert.equal(choisir(A('901.sql'), options).essais.length, options.essais.length, 'illisible : tous');
  });
  test('dans le doute, tous', () => {
    for (const c of [M('outils/base/migrations/001_x.sql'), M('functions/package-lock.json'), M('.github/workflows/base-essais.yml'),
      [{ statut: 'D', fichier: 'functions/src/base/x.js' }], [{ statut: 'D', fichier: 'outils/base/tests/x.sql' }]]) assert.deepEqual(choisir(c).essais, dePr, c[0].fichier);
  });
  test('chaque essai est dans une part exactement (un essai découpé : ses morceaux 1 à n), avec des délais qui tiennent dans celui du job', () => {
    const parts = repartir(dePr);
    const entiers = parts.filter((p) => !(p.essais in DECOUPES));
    assert.deepEqual(entiers.flatMap((p) => p.essais.split(' ')).sort(), dePr.filter((e) => !(e in DECOUPES)).sort());
    assert.ok(entiers.every((p) => p.args === ''));
    for (const [essai, n] of Object.entries(DECOUPES)) {
      assert.ok(LONGS.includes(essai) && n > 1, essai);
      assert.deepEqual(parts.filter((p) => p.essais === essai).map((p) => p.args), Array.from({ length: n }, (_, i) => `--partie ${i + 1}/${n}`), essai);
    }
    for (const p of parts) {
      const noms = p.essais.split(' ');
      assert.ok(noms.length <= PAR_PART && (noms.length === 1 || !noms.some((e) => LONGS.includes(e))), p.essais);
      assert.ok(noms.length * p.delai / 60 + 8 <= p.limite, p.essais);
    }
    assert.ok(parts.filter((p) => !LONGS.includes(p.essais)).length <= PARTS_MAX);
    assert.deepEqual(repartir([]), []);
    const yml = lire('.github/workflows/base-essais.yml');
    assert.match(yml, /timeout-minutes: \$\{\{ matrix\.limite \}\}/);
    assert.match(yml, /ARGS: \$\{\{ matrix\.args \}\}/);
    assert.match(yml, /timeout "\$DELAI" node "outils\/base\/\$e" \$ARGS /);
  });
});

describe('essais découpés : la liste des fichiers de tests jouée reste la même', () => {
  const fichiers = readdirSync(new URL('../outils/base/tests/', import.meta.url)).filter((f) => f.endsWith('.sql') && !f.startsWith('15_') && !f.startsWith('51_')).sort();
  for (const [essai, n] of Object.entries(DECOUPES)) {
    test(`${essai} : les ${n} parts réunies = tous les fichiers, chacun une fois`, () => {
      const parts = repartir([essai]).map((p) => maPart(fichiers, lirePartie(p.args.split(' '))));
      assert.equal(parts.length, n);
      assert.deepEqual(parts.flat().sort(), fichiers);
      // La liste répartie est bien celle que l'essai construit, et lui seul la filtre : sans --partie, tout est joué.
      const texte = lire(`outils/base/${essai}`);
      assert.match(texte, /const tests = fs\.readdirSync\(dossierTests\)\.filter\(\(f\) => f\.endsWith\('\.sql'\) && !f\.startsWith\('15_'\) && !f\.startsWith\('51_'\)\)\.sort\(\);/);
      assert.match(texte, /partEssai\.maPart\(tests, PARTIE\)/);
      assert.equal(maPart(fichiers, lirePartie(['node', essai])), fichiers);
    });
  }
  test('--partie mal écrit ou part vide : refus, jamais « rien à jouer » en silence', () => {
    for (const x of [['--partie'], ['--partie', '0/4'], ['--partie', '5/4'], ['--partie', 'a']]) assert.throws(() => lirePartie(x), /--partie/, x.join(' '));
    assert.throws(() => maPart(['a.sql'], lirePartie(['--partie', '2/2'])), /aucun fichier/);
  });
});

describe('les workflows des essais', () => {
  const yml = lire('.github/workflows/base-essais.yml');
  test('une PR qui concerne un essai lance le job ; les autres non', () => {
    const PR = { evenement: 'pull_request' };
    assert.equal(decider({ ...PR, changements: M('functions/src/base/porte-base.js') }).essais, true);
    assert.equal(decider({ ...PR, changements: M('outils/base/tester-installer.mjs') }).essais, false);
    assert.equal(decider({ ...PR, changements: M('js/a.js') }).essais, false);
  });
  test('un rouge rend « Tests » rouge', () => {
    const tests = lire('.github/workflows/tests.yml');
    assert.match(tests, /needs: \[[^\]]*essais-base\]/);
    assert.match(tests, /\[ "\$ESSAIS" = "success" \] \|\| \{[^\n]*exit 1; \}/);
    assert.match(yml, /if \[ -n "\$rouges" \]; then [^\n]*exit 1; fi/);
    assert.match(yml, /needs: \[choix, essais, installation\]\n    if: always\(\)/);
    assert.ok(!/continue-on-error/.test(yml));
  });
  test('aucun secret ; l\'installation une fois par nuit, jamais sur une PR', () => {
    assert.ok(!/secrets[.:]|github\.token|GH_TOKEN/.test(yml));
    assert.match(lire('.github/workflows/tests-nuit.yml'), /installation: \$\{\{ github\.event_name == 'schedule' \}\}/);
    assert.ok(!/\binstallation:/.test(lire('.github/workflows/tests.yml')));
  });
});
