// lancer-tout.js n'affiche pas la sortie d'une série verte : les tests passés au 2e essai (« flaky ») doivent quand même être listés.
// Le vrai lanceur et le vrai Playwright tournent sur une copie jetable ; seul `firebase emulators:exec` est remplacé (il exécute juste la commande). Aucun navigateur.
import { describe, test, after } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { chmodSync, copyFileSync, mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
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
writeFileSync(join(copie, 'package.json'), JSON.stringify({ type: 'module', scripts: { preparer: 'node -e 0' } }));
writeFileSync(join(copie, 'playwright.config.js'), "export default { testDir: './e2e', retries: 1, workers: 1, reporter: 'list' };\n");
const spec = (nom, corps) => writeFileSync(join(copie, 'e2e', `${nom}.spec.js`), `import { test, expect } from '@playwright/test';\n${corps}\n`);
spec('vert', "test('vert du premier coup', () => {});");
spec('reprise', "test('passe au deuxième essai', ({}, info) => { expect(info.retry).toBe(1); });");
spec('rouge', "test('toujours rouge', () => { expect(1).toBe(2); });");

/** Lance la copie du lanceur ; les ports ne servent pas, on prend juste un décalage dont aucun n'est pris. */
function lancer(...specs) {
  for (let d = 39; d > 30; d--) {
    // FORCE_COLOR : la liste doit être lue même dans une sortie en couleurs. TMPDIR : ne pas toucher aux dossiers d'une vraie suite.
    const r = spawnSync(process.execPath, ['lancer-tout.js', '--e2e', ...specs], {
      cwd: copie, encoding: 'utf8', timeout: 90_000, env: { ...process.env, TESTS_DECALAGE: String(d), TMPDIR: racine, FORCE_COLOR: '1' },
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
});
