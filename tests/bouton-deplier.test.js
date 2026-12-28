// BD-3 : les mots « Déplier » / « Replier » des écrans passés à la brique ne sont écrits que dans js/os/bouton-deplier.js.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const RACINE = fileURLToPath(new URL('..', import.meta.url));
const DOSSIERS = ['js/modules/achatsfactures', 'js/modules/achatsarticles'];
/** Une chaîne écrite dans le code qui commence par le mot (les commentaires, qui citent les mots entre « », ne comptent pas). */
const EN_DUR = /['"`](Déplier|Replier)\b/;

test('BD-3 aucun « Déplier » ni « Replier » écrit en dur hors de la brique', () => {
  const fautes = DOSSIERS.flatMap((d) => readdirSync(`${RACINE}${d}`).filter((f) => f.endsWith('.js'))
    .flatMap((f) => readFileSync(`${RACINE}${d}/${f}`, 'utf8').split('\n').map((l, i) => (EN_DUR.test(l) && !l.trim().startsWith('//') && !l.trim().startsWith('*') ? `${d}/${f}:${i + 1}` : null)).filter(Boolean)));
  assert.deepEqual(fautes, []);
  assert.match(readFileSync(`${RACINE}js/os/bouton-deplier.js`, 'utf8'), EN_DUR);
});
