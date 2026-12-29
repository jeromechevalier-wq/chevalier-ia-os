// 250 : « annuler le rejet » refusé parce qu'une autre copie compte déjà : la base donne un code, le serveur une phrase, la fiche rejetée la montre.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { REFUS_REJET } from '../functions/src/base/achats-base.js';
import { messageErreurAnnulation } from '../js/modules/achatsfactures/fiche-rejetee-logique.js';

test('250-3 : le code de la base a sa phrase, sans code technique', () => {
  const sql = readFileSync(new URL('../outils/base/migrations/250_rejetee_libere_numero.sql', import.meta.url), 'utf8');
  assert.match(sql, /detail = 'rejet_annule_doublon'/);
  const [statut, phrase] = REFUS_REJET.rejet_annule_doublon;
  assert.equal(statut, 409);
  assert.equal(phrase, 'Une autre facture de ce fournisseur, avec le même numéro, compte déjà : ce rejet reste. Si son numéro est mal lu, corrige-le, puis recommence.');
  assert.doesNotMatch(phrase, /deux factures différentes/);   // ce bouton n'existe pas sur un doublon ordinaire
  assert.doesNotMatch(phrase, /_/);
});

test('250-3 : la fiche rejetée montre la phrase du serveur', () => {
  const phrase = REFUS_REJET.rejet_annule_doublon[1];
  assert.ok(messageErreurAnnulation(Object.assign(new Error(phrase), { code: 'rejet_annule_doublon' })).includes(phrase));
});
