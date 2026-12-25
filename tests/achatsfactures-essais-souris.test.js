// Bugs relevés aux essais à la souris du 25/12/2026 (un test par bug ; le 1 est dans e2e/achatsfactures-essais-souris.spec.js). Données inventées.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { bulleChantier, BULLE_CHANTIERS_PAR_BON, BULLES_CASES } from '../js/modules/achatsfactures/vues.js';
import { quantiteUnite } from '../js/modules/achatscommun/contestations.js';
import { sansLieuRepete } from '../js/modules/regles/etoile-lien.js';

test('bug 2 : des chantiers choisis bon par bon : la case « Chantier » de la liste ne dit plus « aucun chantier »', () => {
  for (const statut of ['a_valider', 'acceptee']) assert.equal(bulleChantier({ statut, avancement: { chantiers: { pct: 48 } } }), BULLE_CHANTIERS_PAR_BON);
  assert.equal(bulleChantier({ statut: 'a_valider', avancement: { chantiers: { pct: 0 } } }), BULLES_CASES.chantier);
});

test('bug 4 : « rouleaux », « seaux » ; les autres pluriels ne changent pas', () => {
  assert.equal(quantiteUnite(12, 'rouleau'), '12 rouleaux');
  assert.equal(quantiteUnite(2, 'seau'), '2 seaux');
  assert.equal(quantiteUnite(1, 'rouleau'), '1 rouleau');
  assert.equal(quantiteUnite(3, 'sac'), '3 sacs');
  assert.equal(quantiteUnite(4, 'pneu'), '4 pneus');
  assert.equal(quantiteUnite(2, 'ROULEAU'), '2 ROULEAUX');
});

test('bug 5 : le code postal et la ville ne sont écrits qu’une fois dans le texte lu du dépôt', () => {
  assert.equal(sansLieuRepete('1 RUE DES ESSAIS CS1 04999 VILLE EXEMPLE 04999 VILLE EXEMPLE'), '1 RUE DES ESSAIS CS1 04999 VILLE EXEMPLE');
  assert.equal(sansLieuRepete('1 rue des essais 04999 VILLE'), '1 rue des essais 04999 VILLE');
  assert.equal(sansLieuRepete('SIRET 12345678200002'), 'SIRET 12345678200002');
  assert.equal(sansLieuRepete(null), null);
});
