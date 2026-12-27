// Lien d'appel des fiches : « +33 (0)6 … » est l'écriture courante d'un numéro français ; le 0 entre parenthèses ne se compose pas après l'indicatif.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as L from '../js/modules/crm/logique.js';

test('lienTel : le « (0) » après un indicatif est retiré, les autres numéros sont inchangés', () => {
  assert.equal(L.lienTel('+33 (0)6 12 34 56 78'), 'tel:+33612345678');
  assert.equal(L.lienTel('0033(0)4 92 00 00 00'), 'tel:0033492000000');
  assert.equal(L.lienTel('(0)6 12 34 56 78'), 'tel:0612345678');
  assert.equal(L.lienTel('06 12 34 56 78'), 'tel:0612345678');
});
