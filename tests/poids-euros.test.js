// « Poids € » (A75) : fonctions pures de js/os/poids-euros.js (le composant de la barre est vérifié par les tests e2e de l'écran Articles).
import assert from 'node:assert/strict';
import { test, describe } from 'node:test';
import { CLASSES_POIDS, comptesPoids, EXPLICATIONS_POIDS, passePoids, poidsDeDepart, texteComboPoids, TEXTE_POIDS_INDISPONIBLE } from '../js/os/poids-euros.js';

describe('A75-1.3 « Poids € » : fonctions pures', () => {
  test('A75-1.3 les trois classes, dans l’ordre, chacune avec sa phrase grise', () => {
    assert.deepEqual([...CLASSES_POIDS], ['A', 'B', 'C']);
    assert.match(EXPLICATIONS_POIDS.A, /premiers 80 %/);
    assert.match(EXPLICATIONS_POIDS.B, /15 % suivants/);
    assert.match(EXPLICATIONS_POIDS.C, /5 % restants et les articles sans achat/);
    assert.equal(TEXTE_POIDS_INDISPONIBLE, 'Pas encore possible avec cette base.');
  });
  test('A75-1.3 comptesPoids compte chaque classe ; une valeur inconnue ou absente est ignorée', () => {
    assert.deepEqual(comptesPoids(['A', 'A', 'B', 'C', 'x', null, undefined]), { A: 2, B: 1, C: 1 });
    assert.deepEqual(comptesPoids([]), { A: 0, B: 0, C: 0 });
    assert.deepEqual(comptesPoids(null), { A: 0, B: 0, C: 0 });
  });
  test('A75-1.3 passePoids : rien de coché = tout passe ; sinon seulement les classes cochées', () => {
    assert.equal(passePoids('C', []), true);
    assert.equal(passePoids('C', undefined), true);
    assert.equal(passePoids('A', ['A']), true);
    assert.equal(passePoids('B', ['A']), false);
    assert.equal(passePoids('B', ['A', 'B']), true);
  });
  test('A75-1.3 texteComboPoids : « tous » (rien ou tout coché), sinon les classes dans l’ordre A, B, C', () => {
    assert.equal(texteComboPoids([]), 'Poids € : tous');
    assert.equal(texteComboPoids(['A', 'B', 'C']), 'Poids € : tous');
    assert.equal(texteComboPoids(['A']), 'Poids € : A');
    assert.equal(texteComboPoids(['B', 'A']), 'Poids € : A, B');
    assert.equal(texteComboPoids(['C']), 'Poids € : C');
  });
  test('A75-1.2 poidsDeDepart : A s’il y a des articles A, sinon rien de coché (cas vide : tous les articles)', () => {
    assert.deepEqual(poidsDeDepart({ A: 3, B: 0, C: 1 }), ['A']);
    assert.deepEqual(poidsDeDepart({ A: 0, B: 0, C: 5 }), []);
    assert.deepEqual(poidsDeDepart(null), []);
  });
});
