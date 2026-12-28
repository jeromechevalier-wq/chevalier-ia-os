// Temps d'attente GitHub Actions (31/10/2026) : voie « Docs », décision du niveau, paths-ignore du déploiement, mesure. Tout hors réseau.
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { decider, DOCS } from './niveau-de-test.js';

const RACINE = join(dirname(fileURLToPath(import.meta.url)), '..');
const lire = (f) => readFileSync(join(RACINE, f), 'utf8');
const PR = { evenement: 'pull_request' };

describe('1 déploiement Hosting : paths-ignore sûr', () => {
  const yml = lire('.github/workflows/firebase-hosting.yml');
  const bloc = yml.match(/paths-ignore:\n((?:\s+- '[^']+'\n)+)/);
  assert.ok(bloc, 'paths-ignore absent ou chemins sans guillemets simples');
  const ignores = [...bloc[1].matchAll(/- '([^']+)'/g)].map((m) => m[1]);
  const hosting = JSON.parse(lire('firebase.json')).hosting.ignore;
  test('1 paths-ignore présent, branches en liste « - main » conservées', () => {
    assert.ok(ignores.length >= 6, ignores.join(','));
    assert.match(yml, /branches:\s*\n\s*- main/);
    assert.ok(!ignores.some((x) => x.startsWith('tests')), 'tests/** n\'est pas ignoré');
  });
  test('1 chaque chemin ignoré est non servi (hosting.ignore) ou hors déploiement (.github/)', () => {
    for (const x of ignores) assert.ok(hosting.includes(x) || x.startsWith('.github/'), x);
  });
  test('1 la liste paths-ignore et la regex de la voie docs disent la même chose', () => {
    for (const x of ignores) assert.ok(DOCS.test(x.replace(/\/\*\*$/, '/x')), x);
  });
});

describe('2 decider : voie docs', () => {
  test('2 docs + wiki seuls => docs', () => {
    const r = decider({ ...PR, fichiers: ['docs/x.md', 'wiki/x.html'] });
    assert.deepEqual({ docs: r.docs, complet: r.complet, plateforme: r.plateforme }, { docs: true, complet: false, plateforme: '' });
  });
  test('2 docs + code => pas docs', () => assert.equal(decider({ ...PR, fichiers: ['docs/x.md', 'js/a.js'] }).docs, false));
  test('2 docs + firestore.rules => complet, pas docs', () => {
    const r = decider({ ...PR, fichiers: ['docs/x.md', 'firestore.rules'] });
    assert.equal(r.complet, true); assert.equal(r.docs, false);
  });
  test('2 étiquette tests-complets => complet', () => {
    const r = decider({ ...PR, etiquettes: 'a,tests-complets', fichiers: ['docs/x.md'] });
    assert.equal(r.complet, true); assert.equal(r.docs, false);
  });
  test('2 lancement manuel : coché => complet, décoché => rapide', () => {
    assert.equal(decider({ evenement: 'workflow_dispatch', completDemande: 'true' }).complet, true);
    assert.equal(decider({ evenement: 'workflow_dispatch', completDemande: 'false' }).complet, false);
    assert.equal(decider({ evenement: 'workflow_dispatch', completDemande: false }).docs, false);
  });
  test('2 aucun fichier => pas docs (rapide)', () => assert.equal(decider({ ...PR, fichiers: [] }).docs, false));
  test('2 le script de décision et le workflow sont des fichiers sensibles', () => {
    assert.equal(decider({ ...PR, fichiers: ['tests/niveau-de-test.js'] }).complet, true);
    assert.equal(decider({ ...PR, fichiers: ['.github/workflows/tests.yml'] }).complet, true);
    for (const f of ['series.js', 'series.json', 'lancer-serie.js']) assert.equal(decider({ ...PR, fichiers: [`tests/${f}`] }).complet, true, f);
  });
});

describe('3 decider : mêmes résultats que l\'ancien shell', () => {
  test('3 functions-plateforme seul => plateforme', () => assert.equal(decider({ ...PR, fichiers: ['functions-plateforme/x.js'] }).plateforme, 'true'));
  test('3 parcours ajouté => specs avec espace final', () => {
    const r = decider({ ...PR, fichiers: ['tests/e2e/a.spec.js'], fichiersAjoutesOuModifies: ['tests/e2e/a.spec.js', 'tests/x.test.js'] });
    assert.equal(r.specs, 'e2e/a.spec.js ');
    assert.equal(r.complet, false);
  });
  test('3 un essai des séries de la plateforme, ajouté ou modifié => plateforme', () => {
    for (const f of ['regles-storage', 'outil-client', 'automatisations-synchro']) {
      const fichiers = [`tests/${f}.test.js`];
      assert.equal(decider({ ...PR, fichiers, fichiersAjoutesOuModifies: fichiers }).plateforme, 'true', f);
    }
    assert.equal(decider({ ...PR, fichiers: ['tests/postes.test.js'], fichiersAjoutesOuModifies: ['tests/postes.test.js'] }).plateforme, '');
  });
  test('3 plateforme : pas en complet', () => assert.equal(decider({ ...PR, fichiers: ['functions-plateforme/x.js', 'firestore.rules'] }).plateforme, ''));
});

describe('4 tests.yml : la coche « Tests » et la voie Docs', () => {
  const yml = lire('.github/workflows/tests.yml');
  test('4 un job Docs, final dépend de docs, nom Tests unique et inchangé', () => {
    assert.match(yml, /\n    name: Docs\n/);
    assert.match(yml, /needs: \[niveau, rapide, docs, complet-navigateur, complet-sans-navigateur, base, essais-base\]/);
    assert.equal(yml.match(/^\s+name: Tests$/gm).length, 1);
    assert.match(yml, /name: Tests\n    needs:[^\n]*\n    if: always\(\)\n/);
    assert.match(yml, /types: \[opened, synchronize, reopened, labeled\]/);
  });
  test('4 Rapide exclut docs ; Docs ne tourne que si docs=true', () => {
    assert.match(yml, /if: needs\.niveau\.outputs\.complet != 'true' && needs\.niveau\.outputs\.docs != 'true'/);
    assert.match(yml, /if: needs\.niveau\.outputs\.docs == 'true'/);
    assert.match(yml, /npm run test:docs/);
  });
  test('4 le job niveau appelle le script testé', () => assert.match(yml, /run: node tests\/niveau-de-test\.js/));
  test('4 tests-nuit.yml inchangé : cron, déclenchement manuel, aucun job nommé Tests', () => {
    const nuit = lire('.github/workflows/tests-nuit.yml');
    assert.ok(nuit.includes("cron: '17 0 * * *'"));
    assert.match(nuit, /workflow_dispatch/);
    assert.ok(!/^\s+name: Tests$/m.test(nuit));
    assert.ok(!/GITHUB_STEP_SUMMARY/.test(nuit), 'pas de mesure dans tests-nuit.yml');
  });
});

describe('6 tests de la base sur GitHub (22/12/2026)', () => {
  const base = lire('.github/workflows/base.yml');
  const yml = lire('.github/workflows/tests.yml');
  const nuit = lire('.github/workflows/tests-nuit.yml');
  test('6 decider : une PR qui touche la base ou base.yml lance Base ; les autres non (ni la porte, ni un .md seul)', () => {
    assert.equal(decider({ ...PR, fichiers: ['outils/base/migrations/001_x.sql'] }).base, true);
    assert.equal(decider({ ...PR, fichiers: ['js/a.js', 'outils/base/tests/01_structure.sql'] }).base, true);
    assert.equal(decider({ ...PR, fichiers: ['outils/base/tester.js'] }).base, true);
    assert.equal(decider({ ...PR, fichiers: ['.github/workflows/base.yml'] }).base, true);
    // Aucun test SQL ne lit functions/src/base/ : ce dossier ne lance pas le passage entier.
    assert.equal(decider({ ...PR, fichiers: ['js/a.js', 'functions/src/base/porte-base.js'] }).base, false);
    // Un fichier .md de outils/base/ seul ne change aucun test ; avec une migration, Base tourne.
    assert.equal(decider({ ...PR, fichiers: ['outils/base/REGLES.md', 'outils/base/scripts/LISEZ.md'] }).base, false);
    assert.equal(decider({ ...PR, fichiers: ['outils/base/REGLES.md', 'outils/base/migrations/001_x.sql'] }).base, true);
    assert.equal(decider({ ...PR, fichiers: ['outils/base/REGLES.md'] }).docs, false);
    assert.equal(decider({ ...PR, fichiers: ['js/a.js', 'functions/src/autre/x.js', 'outils/autre/x.js'] }).base, false);
    assert.equal(decider({ ...PR, fichiers: ['docs/x.md'] }).base, false);
    assert.equal(decider({ ...PR, fichiers: [] }).base, false);
    assert.equal(decider({ evenement: 'workflow_dispatch', completDemande: 'true' }).base, false);
  });
  test('6 base.yml : les mêmes chemins que decider, lecture seule, aucun secret, PostgreSQL 17, rien de sauté', () => {
    const chemins = [...base.matchAll(/^      - '([^']+)'$/gm)].map((m) => m[1]);
    assert.deepEqual(chemins, ['outils/base/**', '!outils/base/**/*.md', '.github/workflows/base.yml']);
    // Un chemin « ! » est une exclusion : decider dit non pour lui, oui pour les autres.
    for (const c of chemins) assert.equal(decider({ ...PR, fichiers: [c.replace(/^!/, '').replace(/\*\*\/\*\.md$/, 'x/y.md').replace(/\*\*$/, 'x')] }).base, !c.startsWith('!'), c);
    assert.match(base, /\npermissions:\n  contents: read\njobs:/);
    assert.equal(base.match(/permissions:/g).length, 1, 'aucune autre permission');
    assert.ok(!/secrets\./.test(base) && !/github\.token|GH_TOKEN/.test(base), 'aucun secret ni jeton');
    assert.match(base, /PG_BIN: \/usr\/lib\/postgresql\/17\/bin/);
    assert.match(base, /node outils\/base\/tester\.js --tout-jouer \$OPTIONS/);
    // Le passage « comme Cloud SQL » fait foi (bloquant) ; le passage superutilisateur est joué mais non bloquant tant que 137 y est rouge.
    // Une clé absente = bloquant : seul le passage superutilisateur porte « non_bloquant ». Les deux listes de la matrice sont du JSON valide.
    assert.match(base, /continue-on-error: \$\{\{ matrix\.non_bloquant == true \}\}/);
    // La matrice vient de choisir-tests.js (contenu testé dans base-choix-tests.test.js) ; « Base » est rouge si le choix n'a pas réussi.
    assert.match(base, /include: \$\{\{ fromJSON\(needs\.choix\.outputs\.matrice\) \}\}/);
    assert.match(base, /fail-fast: false/);
    assert.match(base, /needs: \[choix, base\]\n    if: always\(\)/);
    assert.match(base, /if \[ "\$CHOIX" != "success" \]; then [^\n]*exit 1; fi\n\s+if \[ "\$RESULTAT" != "success" \]; then [^\n]*exit 1; fi/);
    assert.match(base, /--partie "\$PARTIE" \$\{LISTE:\+--liste "\$LISTE"\}/);
    // Sans « depuis » (main, nuit, à la main) : passage entier.
    assert.match(base, /depuis:\n\s+description:[^\n]*\n\s+type: string\n\s+required: false\n\s+default: ''\n/);
    assert.match(base, /passages:\n\s+description:[^\n]*\n\s+type: string\n\s+required: false\n\s+default: tous\n/);
    // Un rejeu pour lenteur laisse un avertissement, pas seulement une ligne du journal.
    assert.match(base, /LENTS=\$\(grep -c '\^  lent \(essai'[^\n]*\n[^\n]*-gt 0 \]; then echo "::warning /);
    assert.ok(!/--seul/.test(base), 'jamais --seul (réservé au travail sur le Mac)');
    assert.match(base, /workflow_call:/); assert.match(base, /workflow_dispatch:/); assert.match(base, /branches: \[main\]/);
    assert.ok(!/^\s+name: Tests$/m.test(base), 'aucun job nommé Tests');
    assert.ok(!/pull_request/.test(base), 'les PR passent par tests.yml (sinon deux lancements)');
  });
  test('6 tests.yml : Base tourne si base=true, sans secret transmis, et la coche Tests l\'attend', () => {
    // Sur une PR : le seul passage bloquant (le superutilisateur ne peut pas changer la coche). La nuit : les deux (aucune entrée « passages »).
    assert.match(yml, /\n  base:\n    name: Base\n    needs: niveau\n    if: needs\.niveau\.outputs\.base == 'true'\n    uses: \.\/\.github\/workflows\/base\.yml\n    with:\n      passages: bloquant\n      depuis: \$\{\{ needs\.niveau\.outputs\.complet != 'true' && github\.event\.pull_request\.base\.sha \|\| '' \}\}\n/);
    assert.ok(!/passages:|depuis:/.test(nuit), 'la nuit joue les deux passages, en entier');
    const script = lire('tests/niveau-de-test.js');
    assert.equal(script.match(/'diff', '--name-only', '--no-renames'/g).length, 2, 'un fichier déplacé compte pour ses deux noms');
    assert.match(script, /if \(pr && gitEnPanne\) \{\n[^\n]*\n\s+process\.exit\(1\);/);
    assert.ok(!/secrets: inherit/.test(yml) && !/secrets: inherit/.test(nuit));
    assert.match(yml, /base: \$\{\{ steps\.niveau\.outputs\.base \}\}/);
    assert.match(yml, /BASE: \$\{\{ needs\.base\.result \}\}/);
    assert.match(yml, /if \[ "\$BASE_NIVEAU" = "true" \]; then\n\s+\[ "\$BASE" = "success" \] \|\| \{[^\n]*exit 1; \}\n\s+else\n\s+\[ "\$BASE" = "skipped" \] \|\| \{[^\n]*exit 1; \}\n\s+fi/);
  });
  test('6 tests-nuit.yml : la base est jouée sur main et une nuit rouge de la base ouvre l\'alerte', () => {
    assert.match(nuit, /\n  nuit-base:\n    name: Nuit base\n    needs: changement\n    if: needs\.changement\.outputs\.lancer == 'true'\n    uses: \.\/\.github\/workflows\/base\.yml\n    with:\n      ref: main\n/);
    assert.match(nuit, /needs: \[nuit-navigateur, nuit-sans-navigateur, nuit-base, nuit-essais\]/);
    assert.match(nuit, /needs\.nuit-base\.result == 'failure' \|\| needs\.nuit-base\.result == 'cancelled'/);
  });
});

describe('5 mesure du temps', () => {
  test('5 jeton du workflow, jamais de secret, ne fait pas échouer la coche', () => {
    for (const f of ['tests.yml', 'firebase-hosting.yml']) {
      const yml = lire(`.github/workflows/${f}`);
      const etape = yml.slice(yml.indexOf('Mesurer'));
      assert.match(etape, /github\.token/, f);
      assert.match(etape, /continue-on-error: true/, f);
      assert.match(etape, /GITHUB_STEP_SUMMARY/, f);
      assert.match(etape, /actions\/runs\/\$GITHUB_RUN_ID\/jobs/, f);
      assert.ok(!/\$\{\{\s*secrets\./.test(etape), `${f} : la mesure n'utilise aucun secret`);
    }
    assert.match(lire('.github/workflows/tests.yml'), /permissions:\n      actions: read/);
  });
});
