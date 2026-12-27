// Les demis exacts d'un montant de devis s'arrondissent vers le haut, même quand l'ordinateur les lit « juste en dessous ».
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { coefficientDepuisMontant, coefficientDepuisPourcentage, coefficientDepuisSaisie, prixVenteUnitaire, totauxDevis } from '../js/modules/devis/logique.js';

const devisDe = (prixAchat, extra = {}) => ({ statut: 'brouillon', modeMarge: 'majoration', marge: 0, sections: [{ id: 's', lignes: [{ id: 'l', quantite: 1, prixAchat, tauxTva: 20 }] }], ...extra });

describe('coefficient d’ajustement : demi exact', () => {
  test('par le montant : 48 € - 16,62 € donne 0,65375, donc 0,6538', () => {
    assert.equal(coefficientDepuisMontant(devisDe(48), -16.62).coefficient, 0.6538);
  });
  test('par le montant : 200 € + 0,01 € donne 1,00005, donc 1,0001', () => {
    assert.equal(coefficientDepuisMontant(devisDe(200), 0.01).coefficient, 1.0001);
  });
  test('par le pourcentage : 1,005 % donne 1,0101', () => {
    assert.equal(coefficientDepuisPourcentage(1.005).coefficient, 1.0101);
  });
  test('par le coefficient écrit : 1,00185 donne 1,0019', () => {
    assert.equal(coefficientDepuisSaisie(1.00185).coefficient, 1.0019);
  });
  test('hors demi, rien ne change', () => {
    assert.equal(coefficientDepuisMontant(devisDe(300), 100).coefficient, 1.3333);
    assert.equal(coefficientDepuisPourcentage(-5.5).coefficient, 0.945);
    assert.equal(coefficientDepuisSaisie(1.23456).coefficient, 1.2346);
    assert.equal(coefficientDepuisMontant(devisDe(100), -100).coefficient, null);
    assert.equal(coefficientDepuisPourcentage(-100).coefficient, null);
  });
});

describe('prix de vente en marge sur la vente : demi exact au centime', () => {
  test('16,74 € à 82,72 % de marge : 96,875 donne 96,88', () => {
    assert.equal(prixVenteUnitaire(16.74, 82.72, 'marge_vente'), 96.88);
  });
  test('1,41 € à 84,96 % de marge : 9,375 donne 9,38', () => {
    assert.equal(prixVenteUnitaire(1.41, 84.96, 'marge_vente'), 9.38);
  });
  test('un devis émis garde son prix figé', () => {
    const d = devisDe(16.74, { statut: 'en_attente_envoi', modeMarge: 'marge_vente', marge: 82.72 });
    d.sections[0].lignes[0].prixVente = 96.87;
    assert.equal(totauxDevis(d).totalHt, 96.87);
  });
});
