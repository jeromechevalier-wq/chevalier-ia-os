// PR 4 des Négociations (06/12/2026) : un seul nom pour le même chiffre sur tous les écrans et les exports, « Surcoût sur un an ». Les noms techniques (en_jeu_an, enTrop) ne changent pas.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const RACINE = fileURLToPath(new URL('../js/', import.meta.url));
const ANCIENS = /En jeu (sur un an|\/ an|au dernier|au prix|: nature)|En trop (\/|par) an|Surcoût (\/|par) an/;

test('N33 aucun ancien nom du « Surcoût sur un an » dans un texte de js/ (écrans et exports)', () => {
  const trouves = readdirSync(RACINE, { recursive: true }).filter((f) => f.endsWith('.js')).flatMap((f) => readFileSync(RACINE + f, 'utf8').split('\n')
    .map((l, i) => ({ l: l.trim(), ou: `${f}:${i + 1}` }))
    .filter(({ l }) => !/^(\/\/|\*|\/\*)/.test(l)) // les commentaires ne sont pas lus par la personne
    .filter(({ l }) => ANCIENS.test(l.replace(/\s\/\/ .*$/, '')))
    .map(({ ou }) => ou));
  assert.deepEqual(trouves, []);
});
