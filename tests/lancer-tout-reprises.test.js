// lancer-tout.js n'affiche pas la sortie d'une série verte : les tests passés au 2e essai (« flaky ») doivent quand même être listés.
// De même, des séries en échec il ne montre que les 400 dernières lignes : les tests rouges de chaque étape ratée sont nommés à la fin (LT-4, LT-5).
// Le vrai lanceur et le vrai Playwright tournent sur une copie jetable ; seul `firebase emulators:exec` est remplacé (il exécute juste la commande). Aucun navigateur.
import { describe, test, after } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { chmodSync, copyFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const TESTS = fileURLToPath(new URL('.', import.meta.url));
const racine = mkdtempSync(join(tmpdir(), 'lanceur-reprises-'));
after(() => rmSync(racine, { recursive: true, force: true }));

const copie = join(racine, 'tests');
const modules = join(copie, 'node_modules');
mkdirSync(join(modules, '.bin'), { recursive: true });
mkdirSync(join(copie, 'e2e'));
for (const f of ['lancer-tout.js', 'ports.js', 'series.js']) copyFileSync(join(TESTS, f), join(copie, f));
for (const m of ['@playwright', 'playwright', 'playwright-core']) symlinkSync(join(TESTS, 'node_modules', m), join(modules, m));
symlinkSync(join(TESTS, 'node_modules/@playwright/test/cli.js'), join(modules, '.bin/playwright'));
writeFileSync(join(modules, '.bin/firebase'), '#!/bin/sh\nfor derniere; do :; done\nexec sh -c "$derniere"\n');
chmodSync(join(modules, '.bin/firebase'), 0o755);
writeFileSync(join(racine, 'firebase.json'), '{}');
// LT-6 : disque lent simulé, seulement pour le lanceur (chaque écriture dans un flux vers fichier arrive 300 ms plus tard).
const DISQUE_LENT = join(racine, 'disque-lent.cjs');
writeFileSync(DISQUE_LENT, `const fs = require('node:fs');
if (process.argv[1]?.endsWith('lancer-tout.js')) for (const n of ['write', 'writev']) {
  const vrai = fs[n];
  fs[n] = (...a) => setTimeout(() => vrai(...a), 300);
}
`);
// Étapes du palier rapide pour LT-4 : « logique » sort en TAP (GitHub, Node 22), « statique » en format spec (Mac, Node 24), « porte » tombe sans nommer de test.
// `bavarde` remplit plus de 400 lignes après les échecs, comme sur GitHub : le nom doit rester visible.
writeFileSync(join(copie, 'package.json'), JSON.stringify({ type: 'module', scripts: {
  preparer: 'node -e 0',
  // Le lanceur lit ces trois lignes avant de choisir le palier.
  ...Object.fromEntries(['storage', 'outil-client', 'automatisations'].map((n) => [`test:${n}`, 'firebase emulators:exec --only firestore "node -e 0"'])),
  'test:regles': 'node -e 0',
  'test:logique': 'node --test --test-reporter=tap logique.mjs',
  'test:statique': 'node --test --test-reporter=spec statique.mjs',
  'test:fonctions': 'npm run preparer && node bavarde.mjs',
  'test:porte': 'node porte.mjs',
} }));
writeFileSync(join(copie, 'series.json'), '{}');
writeFileSync(join(copie, 'logique.mjs'), `import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
describe('famille rouge', () => {
  test('TAP rouge #1 dans la famille', () => assert.equal('not ok 9 - faux nom', ''));
  test('voisin vert', () => {});
});
test('TAP rouge seul', () => assert.fail('boum'));
test('TAP pas encore fait', { todo: true }, () => assert.fail('todo'));
`);
writeFileSync(join(copie, 'statique.mjs'), `import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
describe('famille spec', () => { test('SPEC rouge', () => assert.fail('boum')); test('SPEC vert', () => {}); });
`);
writeFileSync(join(copie, 'bavarde.mjs'), "for (let i = 0; i < 500; i++) console.log('ligne ' + i);");
writeFileSync(join(copie, 'porte.mjs'), "console.error('panne sans nom de test'); process.exit(1);");
writeFileSync(join(copie, 'playwright.config.js'), "export default { testDir: './e2e', retries: 1, workers: 1, reporter: 'list' };\n");
const spec = (nom, corps) => writeFileSync(join(copie, 'e2e', `${nom}.spec.js`), `import { test, expect } from '@playwright/test';\n${corps}\n`);
spec('vert', "test('vert du premier coup', () => {});");
spec('reprise', "test('passe au deuxième essai', ({}, info) => { expect(info.retry).toBe(1); });");
spec('rouge', "test('toujours rouge', () => { expect(1).toBe(2); });");

/** Lance la copie du lanceur ; les ports ne servent pas, on prend juste un décalage dont aucun n'est pris. */
function lancer(...specs) {
  return lancerAvec(['--e2e', ...specs]);
}
function lancerAvec(args, plus = {}) {
  const env = { ...process.env, ...plus };
  delete env.NODE_TEST_CONTEXT; // sinon un « node --test » lancé depuis un test ne joue rien
  for (let d = 39; d > 30; d--) {
    // FORCE_COLOR : la liste doit être lue même dans une sortie en couleurs. TMPDIR : ne pas toucher aux dossiers d'une vraie suite.
    const r = spawnSync(process.execPath, ['lancer-tout.js', ...args], {
      cwd: copie, encoding: 'utf8', timeout: 90_000, env: { ...env, TESTS_DECALAGE: String(d), TMPDIR: racine, FORCE_COLOR: '1' },
    });
    if (r.status !== 2) return r;
  }
  throw new Error('aucun décalage libre entre 31 et 39');
}

const TITRE = /Passés seulement après reprise \(« flaky »\) : (\d+)\n(( {2}.*\n)+)/;

describe('lancer-tout.js : liste des tests passés après reprise', () => {
  test('LT-1 série verte : le test repris est listé, le code de sortie reste 0', () => {
    const r = lancer('e2e/vert', 'e2e/reprise');
    assert.equal(r.status, 0, r.stdout + r.stderr);
    const [, nombre, liste] = r.stdout.match(TITRE) ?? assert.fail(r.stdout);
    assert.equal(nombre, '1');
    assert.match(liste, /reprise\.spec\.js:\d+:\d+ › passe au deuxième essai\n$/);
    assert.match(r.stdout, /✔ Tout est vert/);
  });
  test('LT-2 sans reprise : aucune liste', () => {
    const r = lancer('e2e/vert');
    assert.equal(r.status, 0, r.stdout + r.stderr);
    assert.doesNotMatch(r.stdout, /flaky/);
  });
  test('LT-3 série en échec : code de sortie 1, le test rouge n\'est pas rangé avec les repris', () => {
    const r = lancer('e2e/rouge', 'e2e/reprise');
    assert.equal(r.status, 1, r.stdout + r.stderr);
    const [, nombre, liste] = r.stdout.match(TITRE) ?? assert.fail(r.stdout);
    assert.equal(nombre, '1');
    assert.doesNotMatch(liste, /rouge/);
  });
  test('LT-4 étapes en échec : la fin du journal nomme chaque test rouge, étape par étape', () => {
    const r = lancerAvec(['--rapide']);
    assert.equal(r.status, 1, r.stdout + r.stderr);
    assert.match(r.stdout, /\(échec : logique, statique, porte\)/);
    const bilan = r.stdout.split('Tests en échec, étape par étape')[1] ?? assert.fail(r.stdout.slice(-3000));
    const [, logique, statique, porte] = bilan.match(/noyau › logique :\n([\s\S]*?) {2}noyau › statique :\n([\s\S]*?) {2}noyau › porte :\n([\s\S]*)/) ?? assert.fail(bilan);
    assert.match(logique, /^ {4}famille rouge › TAP rouge #1 dans la famille \(logique\.mjs:\d+:\d+\)\n {4}TAP rouge seul \(logique\.mjs:\d+:\d+\)\n$/);
    assert.match(statique, /^ {4}SPEC rouge \(statique\.mjs:\d+:\d+\)\n$/);
    assert.match(porte, /aucun nom de test trouvé[\s\S]*panne sans nom de test/);
    assert.match(porte, /✖ ÉCHEC/);
  });
  test('LT-5 parcours navigateur rouge : nommé à la fin, sans le test repris', () => {
    const r = lancer('e2e/rouge', 'e2e/reprise');
    const bilan = r.stdout.split('Tests en échec, étape par étape')[1] ?? assert.fail(r.stdout);
    assert.match(bilan, /e2e › e2e :\n {4}.*rouge\.spec\.js:\d+:\d+ › toujours rouge\n/);
    assert.doesNotMatch(bilan.split('⚠')[0], /passe au deuxième essai/);
  });
  test('LT-6 écriture lente du journal : série verte reste verte, le test repris reste listé', () => {
    const r = lancerAvec(['--e2e', 'e2e/vert', 'e2e/reprise'], { NODE_OPTIONS: `--require ${JSON.stringify(DISQUE_LENT)}` });
    assert.equal(r.status, 0, r.stdout + r.stderr);
    assert.match(r.stdout.match(TITRE)?.[2] ?? assert.fail(r.stdout), /passe au deuxième essai/);
  });
  test('LT-7 fichier entier en échec : la fin du journal dit pourquoi', () => {
    writeFileSync(join(copie, 'plante.mjs'), "import { test } from 'node:test';\ntest('vert', () => {});\nprocess.on('exit', () => { console.error('cause du plantage'); process.exitCode = 3; });\n");
    const paquet = JSON.parse(readFileSync(join(copie, 'package.json'), 'utf8'));
    paquet.scripts['test:porte'] = 'node --test --test-reporter=tap plante.mjs';
    writeFileSync(join(copie, 'package.json'), JSON.stringify(paquet));
    const r = lancerAvec(['--rapide']);
    assert.equal(r.status, 1, r.stdout + r.stderr);
    const porte = r.stdout.split('Tests en échec, étape par étape')[1]?.split('noyau › porte :')[1] ?? assert.fail(r.stdout.slice(-3000));
    assert.match(porte, /plante\.mjs/);
    assert.match(porte, /# cause du plantage/);
    assert.match(porte, /exitCode: 3/);
  });
});
