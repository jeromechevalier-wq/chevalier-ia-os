// Le message de fin après l'ajout d'une facture (js/modules/achatsfactures/ajout-messages.js) : le même depuis la liste et depuis « + Nouveau » du menu.
import test from 'node:test';
import assert from 'node:assert/strict';
import { messageAjout, MESSAGE_AJOUT_A_LIRE, MESSAGE_AJOUT_TEST, MESSAGE_AJOUT_TEST_IMPOSSIBLE, MESSAGE_AJOUT_TEST_A_COMPLETER, MESSAGE_LECTURE_A_COMPLETER } from '../js/modules/achatsfactures/ajout-messages.js';
import { MESSAGE_DEJA_CONNUE } from '../js/modules/achatsfactures/upload.js';
import { TEXTES_SANS_VALIDATION } from '../js/modules/achatscommun/sans-validation.js';

test('1 chaque cas a son message', () => {
  const lue = { lectureReussie: true };
  assert.equal(messageAjout({ dejaConnue: true }), MESSAGE_DEJA_CONNUE);
  assert.equal(messageAjout({ lectureEnAttente: true }), MESSAGE_AJOUT_A_LIRE);
  assert.equal(messageAjout({ lectureEnAttente: true }, { allume: true }), TEXTES_SANS_VALIDATION.ajouteeALire);
  assert.equal(messageAjout(lue), 'Facture ajoutée : elle est dans « Factures en cours »');
  assert.equal(messageAjout(lue, { allume: true }), TEXTES_SANS_VALIDATION.ajoutee);
  assert.equal(messageAjout({}), 'Facture ajoutée : la lecture automatique est à compléter');
});
test('2 en mode test, le marquage et la lecture ratée sont dits', () => {
  assert.equal(messageAjout({ lectureReussie: true }, { test: true }), MESSAGE_AJOUT_TEST);
  assert.equal(messageAjout({ lectureReussie: true }, { test: true, allume: true }), TEXTES_SANS_VALIDATION.ajouteeTest);
  assert.equal(messageAjout({}, { test: true }), MESSAGE_AJOUT_TEST_A_COMPLETER);
  assert.equal(messageAjout({ lectureReussie: true }, { test: false }), MESSAGE_AJOUT_TEST_IMPOSSIBLE);
  assert.equal(messageAjout({}, { test: false }), `${MESSAGE_AJOUT_TEST_IMPOSSIBLE} ${MESSAGE_LECTURE_A_COMPLETER}`);
});
