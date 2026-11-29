// A69 (29/11/2026) : le nom du client d'essai n'est écrit nulle part dans le dépôt (dépôt public).
// Parcourt tous les fichiers texte suivis par git et échoue en donnant le fichier et la ligne (jamais le nom).
// Le nom n'est connu que par son empreinte : voir tests/_nom-client-essai.js.
// Lancer : node --test tests/nom-client-essai.test.js
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { contientNomClientEssai } from './_nom-client-essai.js';

const RACINE = join(dirname(fileURLToPath(import.meta.url)), '..');
const BINAIRES = /\.(png|jpe?g|gif|webp|ico|bmp|tiff?|avif|heic|pdf|zip|gz|tgz|br|woff2?|ttf|otf|eot|mp3|mp4|m4a|wav|ogg|webm|mov|xlsx?|docx?|pptx?|odt|ods|sqlite|db|bin|wasm)$/i;
// Fichiers qui ont encore le droit de contenir le nom (aucun aujourd'hui).
const EXCEPTIONS = new Set([]);

test('NC1 aucun fichier texte suivi par git ne contient le nom du client d\'essai (comparé par empreinte)', () => {
  const fichiers = execFileSync('git', ['ls-files', '-z'], { cwd: RACINE, maxBuffer: 64 * 1024 * 1024 }).toString('utf8').split('\0').filter(Boolean);
  assert.ok(fichiers.length > 100, 'git ls-files doit lister le dépôt');
  const trouves = [];
  for (const f of fichiers) {
    if (BINAIRES.test(f) || f.split('/').includes('node_modules') || EXCEPTIONS.has(f)) continue;
    let contenu;
    try { contenu = readFileSync(join(RACINE, f)); } catch { continue; } // fichier supprimé mais pas encore commité
    if (contenu.includes(0)) continue; // binaire sans extension connue
    const texte = contenu.toString('utf8');
    if (!contientNomClientEssai(texte)) continue;
    texte.split('\n').forEach((ligne, i) => { if (contientNomClientEssai(ligne)) trouves.push(`${f}:${i + 1}`); });
  }
  assert.deepEqual(trouves, [], `le nom du client d'essai est écrit dans : ${trouves.join(', ')}`);
});

test("NC2 un texte ordinaire n'est pas signalé", () => {
  assert.equal(contientNomClientEssai('Un texte ordinaire sans client, devis 100 €.'), false);
  assert.equal(contientNomClientEssai(''), false);
  assert.equal(contientNomClientEssai(undefined), false);
});
