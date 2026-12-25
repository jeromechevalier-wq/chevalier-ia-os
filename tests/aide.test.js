// L'aide de l'appli (js/aide/) : les articles, leurs images et ce que chacun voit. Aucun émulateur.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, statSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { ARTICLES, SECTIONS, IMAGES, articlesVisibles, suppressionPresente } from '../js/aide/articles.js';

const DOSSIER = fileURLToPath(new URL('../assets/aide/', import.meta.url));
const utilisees = () => ARTICLES.flatMap((a) => a.parties.flatMap((p) => p.etapes.map(([, image]) => image).filter(Boolean)));

test('aide : chaque image citée existe, chaque image du dossier sert, et elles restent légères', () => {
  const fichiers = readdirSync(DOSSIER).map((f) => f.replace(/\.webp$/, '')).sort();
  assert.deepEqual([...new Set(utilisees())].sort(), fichiers);
  assert.deepEqual(Object.keys(IMAGES).sort(), fichiers);
  const tailles = fichiers.map((f) => statSync(`${DOSSIER}${f}.webp`).size);
  assert.ok(Math.max(...tailles) <= 60_000, 'une image dépasse 60 Ko');
  assert.ok(tailles.reduce((a, b) => a + b, 0) <= 800_000, 'toutes les images dépassent 800 Ko');
});

test('aide : identifiants uniques, sections connues, articles liés existants, aucun article vide', () => {
  const ids = ARTICLES.map((a) => a.id);
  assert.equal(new Set(ids).size, ids.length);
  for (const a of ARTICLES) {
    assert.ok(SECTIONS.some((s) => s.id === a.section), a.id);
    assert.ok(!SECTIONS.some((s) => s.id === a.id), `${a.id} : même nom qu’une section`);
    for (const lie of a.lies) assert.ok(ids.includes(lie), `${a.id} -> ${lie}`);
    assert.ok(a.parties.length && a.parties.every((p) => p.etapes.length), a.id);
  }
});

test('aide : on ne voit que les articles de ses modules ; « Supprimer » seulement si la fonction est là', () => {
  assert.deepEqual([...new Set(articlesVisibles(['tresorerie']).map((a) => a.section))], ['tresorerie']);
  assert.equal(articlesVisibles(['devis']).length, 0);
  assert.equal(suppressionPresente({}), false);
  assert.equal(suppressionPresente({ supprimer_facture: 'supprimer_facture' }), true);
  const la = articlesVisibles(['achatsfactures']).some((a) => a.id === 'supprimer-une-piece');
  assert.equal(la, suppressionPresente());
});
