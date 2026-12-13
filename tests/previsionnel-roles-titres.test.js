// Le rôle d'une rubrique d'après son titre (module Prévisionnel) : une seule famille reconnue, sinon on ne tranche pas (la question est posée). Accents, casse, pluriels, titres mixtes.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { roleDuTitre } from '../functions/src/base/previsionnel-gestes.js';

const CAS = [
  ["Chiffre d'Affaires", 'autre'], ['Achats', 'autre'], ['Impôts et taxes', 'autre'], ['Paiements fournisseurs', 'autre'],
  ['Cotisation foncière des entreprises', 'autre'], ['Cotisations et dons', 'autre'],
  ['Salaires bruts productifs', 'salaires_bruts'], ['SALAIRES BRUTS', 'salaires_bruts'], ['Rémunérations brutes', 'salaires_bruts'],
  ['Charges sociales patronales productives', 'charges_salaires'], ['CHARGES  SOCIALES', 'charges_salaires'], ['Charges salariales', 'charges_salaires'], ['URSSAF', 'charges_salaires'],
  ['Salaires administratifs et frais de déplacements', 'administratif'], ['Frais généraux', 'administratif'], ['FRAIS GÉNÉRAUX', 'administratif'],
  ['Masse salariale', undefined], ['Salaires nets', undefined], ['SALAIRES NETS', undefined],
  ['Salaires bruts et charges sociales', undefined], ['Salaires bruts chargés', undefined], ['Salaires bruts administratifs', undefined],
];
test('9.8 roleDuTitre : titre clair → son rôle, titre ambigu ou mixte → undefined (question posée), titre sans rapport → autre', () => {
  for (const [titre, attendu] of CAS) assert.equal(roleDuTitre(titre), attendu, titre);
});
