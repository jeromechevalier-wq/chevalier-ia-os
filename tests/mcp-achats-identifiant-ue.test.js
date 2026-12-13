// Achats par l'assistant (13/12/2026) : un fournisseur de l'UE sans SIREN est reconnu par son n° de TVA ; « Doublon » et « SIRET du fournisseur » comme à l'écran (assistant-achats.js).
// Faux `pg` en mémoire (tests/_achats-essai.js) ; fournisseurs, numéros et montants INVENTÉS.
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { fausseBase, donneesDeBase, service, EMAIL, id, COLONNES_VUE_TEST } from './_achats-essai.js';

const TVA = 'PL1234567890';
const extraction = (tva) => ({ fournisseur: { nom: 'Exemple Sp. z o.o.', siret: null, siren: null, adresse: null, tva_ue: tva, tva }, origine_identifiant: 'tva_ue', numero: 'FX-1' });
const fac = (n, o = {}) => ({ id: id(n), fournisseur: 'Exemple Sp. z o.o.', fournisseur_siren: null, numero: 'FX-1', numero_normalise: 'FX-1', date_facture: '2026-03-30', montant_ht: 100, montant_ttc: 120,
  statut: 'a_valider', archivee_le: null, type_document: 'facture', chantier_id: null, extraction_erreur: null, created_at: '2026-03-30T10:00:00Z', extraction: extraction(TVA), ...o });
const base = (factures) => { const b = fausseBase({ donnees: { ...donneesDeBase(), factures, lignes_facture: [] }, colonnesEnPlus: COLONNES_VUE_TEST }); return service({ base: b }); };
const lire = (e, n) => e.s.lireFacture({ email: EMAIL, factureId: id(n) });
const ctl = (r, nom) => r.controles.find((c) => c.id === nom);

describe('assistant : fournisseur de l\'UE (n° de TVA)', () => {
  test('U1 lire_facture_achat : SIRET gris avec le n° de TVA, doublon rouge avec une facture acceptée de même n° de TVA, tvaUe rendu', async () => {
    const r = await lire(base([fac(701, { statut: 'acceptee' }), fac(702)]), 702);
    assert.equal(ctl(r, 'siret').etat, 'indisponible');
    assert.equal(ctl(r, 'siret').phrase, 'Fournisseur de l’UE : n° de TVA PL1234567890');
    assert.equal(ctl(r, 'doublon').etat, 'anomalie');
    assert.equal(r.facture.tvaUe, TVA);
    assert.equal(r.facture.origineIdentifiant, 'tva_ue');
  });
  test('U2 un autre n° de TVA (même nom) n\'est pas le même fournisseur : pas de doublon', async () => {
    const r = await lire(base([fac(701, { statut: 'acceptee', extraction: extraction('PL0987654321') }), fac(702)]), 702);
    assert.equal(ctl(r, 'doublon').etat, 'ok');
  });
  test('U3 B1 : ancienne facture acceptée sans n° de TVA lu (même nom, même numéro) : doublon rouge, jamais un faux « Aucun »', async () => {
    const r = await lire(base([fac(701, { statut: 'acceptee', extraction: { numero: 'FX-1' } }), fac(702)]), 702);
    assert.equal(ctl(r, 'doublon').etat, 'anomalie');
  });
});
