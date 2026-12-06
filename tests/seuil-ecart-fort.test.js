// Seuil « écart en rouge » (5 %), jugé sur la valeur arrondie à 0,1 % comme affichée : décision de Jérôme du 06/12/2026.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ecartFort, ecartArrondi, SEUIL_ECART_FORT } from '../js/modules/achatscommun/ecarts.js';

test('seuil à 5 %', () => assert.equal(SEUIL_ECART_FORT, 5));
test('4,95 % et 4,96 % (affichés 5,0 %) : rouge', () => { assert.equal(ecartFort(4.95), true); assert.equal(ecartFort(4.96), true); });
test('4,94 % (affiché 4,9 %) : pas rouge', () => assert.equal(ecartFort(4.94), false));
test('5 % et plus : rouge', () => { assert.equal(ecartFort(5), true); assert.equal(ecartFort(12), true); });
test('négatif, nul, absent : pas rouge', () => { for (const v of [-6, 0, null, undefined, NaN, '5']) assert.equal(ecartFort(v), false); });
test('arrondi à 0,1 %', () => { assert.equal(ecartArrondi(4.96), 5); assert.equal(ecartArrondi(null), null); });
