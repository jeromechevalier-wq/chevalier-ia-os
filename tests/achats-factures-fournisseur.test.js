// Verrou du bloc « Factures de ce fournisseur » : ses mots d'état, son montant et son rattachement à la fiche sont les mêmes que ceux de la liste Factures.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { LIBELLE_STATUT_FACTURE, BULLE_NON_LU, montantAffiche, idFicheDeFacture, COLONNES_FACTURES_DU_FOURNISSEUR } from '../js/modules/achatscommun/factures-fournisseur.js';
import { LIBELLE_STATUT, BULLES_FACTURE, eurosFacture, MARQUE_LECTURE_DIFFEREE } from '../js/modules/achatsfactures/logique.js';
import { ficheDeFacture, COLONNES_FACTURES } from '../js/modules/achatsfactures/donnees.js';
import { readFileSync } from 'node:fs';

test('mêmes mots, même montant, mêmes colonnes que la liste Factures', () => {
  assert.deepEqual(LIBELLE_STATUT_FACTURE, LIBELLE_STATUT);
  assert.equal(BULLE_NON_LU, BULLES_FACTURE.nonLu);
  for (const f of [{ montant_ttc: 100 }, { montant_ttc: 100, type_document: 'avoir' }]) assert.equal(montantAffiche(f), eurosFacture(f.montant_ttc, f));
  assert.equal(montantAffiche({ montant_ttc: null }), null);
  for (const c of COLONNES_FACTURES_DU_FOURNISSEUR) assert.ok(COLONNES_FACTURES.includes(c), c);
  assert.ok(readFileSync(new URL('../js/modules/achatscommun/factures-fournisseur-bloc.js', import.meta.url), 'utf8').includes(`'${MARQUE_LECTURE_DIFFEREE}'`));
});

test('même rattachement d’une facture à sa fiche que la liste Factures', () => {
  const fiches = [{ id: 'f1', siren: '100000001', nom: 'Un' }, { id: 'f2', siren: null, nom: 'Deux' }, { id: 'f3', siren: '300000003', nom: ' ' }];
  const agences = [{ id: 'a1', siret: '10000000100011', fournisseur_id: 'f2' }, { id: 'a2', siret: null, fournisseur_id: 'f2' }];
  for (const f of [{ fournisseur_siren: '100000001' }, { etablissement_id: 'a1' }, { etablissement_id: 'a2' }, { fournisseur_siren: '999999999', etablissement_id: 'a2' }, { fournisseur_siren: '300000003' }, {}]) {
    assert.equal(idFicheDeFacture(f, fiches, agences), ficheDeFacture(f, fiches, agences)?.id ?? null, JSON.stringify(f));
  }
});
