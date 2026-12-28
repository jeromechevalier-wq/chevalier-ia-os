// Captures des parcours : sur un poste, la copie de travail reste propre ; sur GitHub ou sur demande, rien ne change.
// Sans navigateur : un petit dépôt git jetable dans le dossier temporaire.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, utimesSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { preparerCaptures } from './e2e/captures-locales.js';

function depot() {
  const racine = mkdtempSync(join(tmpdir(), 'captures-locales-'));
  const env = Object.fromEntries(Object.entries(process.env).filter(([k]) => !k.startsWith('GIT_')));
  const git = (...args) => execFileSync('git', args, { cwd: racine, env, encoding: 'utf8' });
  mkdirSync(join(racine, 'e2e/captures/ecran'), { recursive: true });
  const ecrire = (f, texte) => writeFileSync(join(racine, f), texte);
  const lire = (f) => readFileSync(join(racine, f), 'utf8');
  git('init', '-q');
  ecrire('e2e/captures/ecran/a é.png', 'ancienne a');
  ecrire('e2e/captures/ecran/b.png', 'ancienne b');
  ecrire('autre.txt', 'ancien');
  git('add', '.');
  git('-c', 'user.name=essai', '-c', 'user.email=essai@exemple.test', '-c', 'commit.gpgsign=false', 'commit', '-qm', 'depart');
  return { racine, git, ecrire, lire };
}

test('CL1 une capture suivie réécrite est rangée à part et remise comme dans git', () => {
  const { racine, git, ecrire, lire } = depot();
  const finir = preparerCaptures({ racine, env: {} });
  ecrire('e2e/captures/ecran/a é.png', 'nouvelle a');
  ecrire('autre.txt', 'changé à la main');
  finir();
  assert.equal(lire('e2e/captures/ecran/a é.png'), 'ancienne a');
  assert.equal(lire('captures-locales/e2e/captures/ecran/a é.png'), 'nouvelle a');
  assert.equal(lire('autre.txt'), 'changé à la main');
  assert.doesNotMatch(git('status', '--porcelain'), /e2e\//);
});

test('CL2 une capture modifiée avant la série et non rejouée n’est pas touchée', () => {
  const { racine, ecrire, lire } = depot();
  ecrire('e2e/captures/ecran/b.png', 'retouche');
  utimesSync(join(racine, 'e2e/captures/ecran/b.png'), new Date(0), new Date(0));
  preparerCaptures({ racine, env: {} })();
  assert.equal(lire('e2e/captures/ecran/b.png'), 'retouche');
  assert.equal(existsSync(join(racine, 'captures-locales')), false);
});

test('CL3 sur GitHub ou avec CAPTURES_SUIVIES, rien n’est fait', () => {
  assert.equal(preparerCaptures({ env: { CI: 'true' } }), undefined);
  assert.equal(preparerCaptures({ env: { CAPTURES_SUIVIES: '1' } }), undefined);
});
