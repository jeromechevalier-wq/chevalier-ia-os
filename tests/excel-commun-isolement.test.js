// Noyau commun « fichier Excel » (functions/src/excel-commun/) : le Prévisionnel et la Trésorerie sont deux modules vendables seuls. Aucun des deux n'importe l'autre ;
// ils partagent seulement ce noyau (zip, XML, classeur, feuille, formules, erreurs), qui ne connaît aucun module métier. Verrou statique, lit les fichiers sans les exécuter.
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync, statSync, existsSync } from 'node:fs';
import { join, dirname, resolve, relative, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

const racine = resolve(dirname(fileURLToPath(import.meta.url)), '..');

function fichiers(dossier) {
  const chemin = join(racine, dossier);
  if (!existsSync(chemin)) return [];
  const sortie = [];
  for (const nom of readdirSync(chemin)) {
    const p = join(chemin, nom);
    if (statSync(p).isDirectory()) sortie.push(...fichiers(join(dossier, nom)));
    else if (/\.(js|mjs|cjs)$/.test(nom)) sortie.push(p);
  }
  return sortie;
}
const dansBase = (motif) => fichiers('functions/src/base').filter((p) => motif.test(p.split(sep).pop()));

const PREVISIONNEL = [...fichiers('functions/src/previsionnel'), ...dansBase(/^previsionnel-/), ...fichiers('js/modules/previsionnel')];
const TRESORERIE = [...dansBase(/^(tresorerie-|pont-tresorerie)/), ...fichiers('js/modules/tresorerie')];
const COMMUN = fichiers('functions/src/excel-commun');

/** Adresses importées (import … from, import(), require()) sous forme de chemins absolus ; les paquets et `node:` sont rendus tels quels. */
function imports(fichier) {
  const source = readFileSync(fichier, 'utf8');
  const bruts = [...source.matchAll(/(?:from\s+|import\s*\(\s*|require\s*\(\s*|^import\s+)['"]([^'"]+)['"]/gm)].map((m) => m[1]);
  return bruts.map((b) => (b.startsWith('.') ? resolve(dirname(fichier), b) : b));
}
const rel = (p) => relative(racine, p);
const estDans = (chemin, liste) => liste.some((f) => f === chemin);
const dossierDe = (chemin, dossier) => chemin.startsWith(join(racine, dossier) + sep);

function intrus(sources, interdit) {
  const trouves = [];
  for (const f of sources) for (const i of imports(f)) if (interdit(i)) trouves.push(`${rel(f)} -> ${i.startsWith(racine) ? rel(i) : i}`);
  return trouves;
}

describe('noyau commun Excel : deux modules indépendants', () => {
  test('les listes de fichiers ne sont pas vides (le verrou regarde bien quelque chose)', () => {
    assert.ok(COMMUN.length >= 6, 'excel-commun');
    assert.ok(PREVISIONNEL.length > 20, 'prévisionnel');
    assert.ok(TRESORERIE.length > 10, 'trésorerie');
  });

  test('(a) la Trésorerie n\'importe rien du Prévisionnel', () => {
    const interdit = (i) => estDans(i, PREVISIONNEL) || dossierDe(i, 'functions/src/previsionnel') || dossierDe(i, 'js/modules/previsionnel') || /(^|[\\/])previsionnel-[^\\/]*$/.test(i);
    assert.deepEqual(intrus(TRESORERIE, interdit), []);
  });

  test('(a) le Prévisionnel n\'importe rien de la Trésorerie', () => {
    const interdit = (i) => estDans(i, TRESORERIE) || dossierDe(i, 'js/modules/tresorerie') || /(^|[\\/])(tresorerie-|pont-tresorerie)[^\\/]*$/.test(i);
    assert.deepEqual(intrus(PREVISIONNEL, interdit), []);
  });

  test('(b) le noyau n\'importe que lui-même et des paquets : aucun module métier', () => {
    const interdit = (i) => i.startsWith(racine) && !dossierDe(i, 'functions/src/excel-commun');
    assert.deepEqual(intrus(COMMUN, interdit), []);
  });

  test('le zip et le XML d\'Excel ne vivent plus dans le Prévisionnel', () => {
    for (const nom of ['zip-classeur', 'xml', 'classeur', 'feuille', 'formules', 'erreurs']) {
      assert.ok(existsSync(join(racine, 'functions/src/excel-commun', `${nom}.js`)), `${nom} dans le noyau`);
      assert.ok(!existsSync(join(racine, 'functions/src/previsionnel', `${nom}.js`)), `${nom} plus dans le Prévisionnel`);
    }
  });
});
