// Créer un chantier chez le logiciel de chantier : les règles de l'écran (C1, C5 ; brief CREATION-CHANTIER).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { verifierSaisie, champsAEnvoyer, reponseDe, issueDePanne } from '../js/modules/achatscommun/creation-tiers.js';

const SAISIE = { nom: ' Extension ', client: 'Famille Exemple', adresse: '', date_debut: '2027-01-11', date_fin: '2027-02-26', vendu: '18 400,00', budget: '' };

test('C1 sans nom, client ou dates : rien ne part', () => {
  for (const vide of ['nom', 'client', 'date_debut', 'date_fin']) assert.ok(verifierSaisie({ ...SAISIE, [vide]: '' }), vide);
  assert.ok(verifierSaisie({ ...SAISIE, date_fin: '2027-01-01' }));
  assert.equal(verifierSaisie(SAISIE), null);
  assert.deepEqual(champsAEnvoyer(SAISIE), { nom: 'Extension', client: 'Famille Exemple', adresse: '', date_debut: '2027-01-11', date_fin: '2027-02-26', vendu_ht: 18400, budget_ht: null });
});
test('C5 une panne entre l’écran et le serveur n’est jamais un refus', () => {
  for (const e of [{}, { statut: 500 }, { statut: 503 }, { statut: 409, codeServeur: 'creation_deja_partie' }]) assert.equal(issueDePanne(e).issue, 'a_verifier');
  assert.equal(issueDePanne({ statut: 409, message: 'x' }).issue, 'rien_parti');
  assert.equal(reponseDe('a_verifier').ton, 'attente');
  assert.match(reponseDe('cree', { demande: { code: 'CH-0042' } }).texte, /\(CH-0042\)\.$/);
});
