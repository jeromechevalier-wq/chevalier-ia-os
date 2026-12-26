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
test('un titre par cas après « Vérifier » (textes du 26/12)', () => {
  const titre = (issue, plus) => reponseDe(issue, plus).titre;
  assert.equal(titre('a_verifier'), 'Le logiciel de chantier n’a pas répondu');
  assert.equal(titre('cree'), 'Chantier créé');
  assert.equal(titre('absent', { demande: { vides: 1 } }), 'Pas trouvé pour l’instant');
  assert.equal(titre('absent', { demande: { vides: 2 } }), 'Le chantier n’y est pas');
  assert.equal(titre('trop_tot'), 'Trop tôt pour le dire');
  assert.equal(titre('injoignable'), 'Vérification impossible pour l’instant');
  assert.equal(titre('nom_different'), 'Trouvé, mais sous un autre nom');
  assert.match(reponseDe('nom_different', { demande: { nom: 'Extension' } }).texte, /« Extension »/);
  assert.equal(titre('doublon'), 'Trouvé deux fois');
  assert.equal(titre('autre_identifiant'), 'Trouvé, mais impossible à relier');
  assert.equal(reponseDe('ferme', { vu: 'present' }).texte, 'Ne le recrée pas.');
  assert.equal(reponseDe('ferme', { vu: 'absent' }).texte, 'Tu peux le créer à nouveau avec « + Chantier ».');
});
