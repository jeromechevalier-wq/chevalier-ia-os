// M23 (26/12/2026) : une facture rejetée porte le même mot, « Rejetée », partout à l'écran. La valeur en base (`refusee`) ne change pas.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { LIBELLE_STATUT, STATUTS, MOT_REJETEE } from '../js/modules/achatsfactures/logique.js';
import { LIBELLE_STATUT_FACTURE } from '../js/modules/achatscommun/factures-fournisseur.js';
import { STATUTS_FACTURE } from '../js/modules/achatscommun/recherche-achats.js';
import { ETATS_FACTURE } from '../js/modules/achatscommun/mots-sans-validation.js';
import { MOTS_AVANT } from '../js/modules/tableauachats/mots-factures.js';
import { motCompte } from '../js/modules/tableauachats/colonnes.js';
import { filtrerFactures } from '../js/modules/tableauachats/filtrage.js';

test('M23-2 liste, filtres, fiche fournisseur, recherche et tableau de bord disent « Rejetée »', () => {
  const mots = [MOT_REJETEE, LIBELLE_STATUT.refusee, LIBELLE_STATUT_FACTURE.refusee, STATUTS_FACTURE.refusee, ETATS_FACTURE.refusee,
    MOTS_AVANT.statuts.refusee, motCompte({ statut: 'refusee', statut_fr: 'Refusée' }).statut_fr];
  assert.deepEqual(mots, mots.map(() => 'Rejetée'));
  assert.equal(STATUTS.find((s) => s.id === 'refusee').titre, 'Rejetées');
});

test('M23-2 un filtre du tableau de bord gardé avec l’ancien mot retrouve les factures rejetées', () => {
  const l = [{ facture_id: '1', statut: 'refusee', statut_fr: 'Rejetée' }, { facture_id: '2', statut: 'acceptee', statut_fr: 'Comptée' }];
  assert.deepEqual(filtrerFactures(l, { statut: { type: 'liste', choix: ['Refusée'] } }).map((f) => f.facture_id), ['1']);
});
