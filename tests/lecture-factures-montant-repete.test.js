// Cadres d'un scan (23/12/2026) : le même montant écrit sur la ligne ET sur le titre de sa rubrique ou un sous-total. Module functions/src/base/lecture-factures/montant-repete.js.
// Exemples anonymes, pour ne rien casser ; la qualité se mesure sur les vrais scans, hors dépôt.
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { montantRepete } from '../functions/src/base/lecture-factures/montant-repete.js';
import { cadresDuScan } from '../functions/src/base/lecture-factures/ocr.js';

const rangee = (y, ...cellules) => cellules.map((t, i) => ({ t, cadre: { x: 0.05 + 0.15 * i, y, l: 0.12, h: 0.01 } }));
const hauteurs = (cadres) => Object.fromEntries(cadres.filter((c) => c.nature === 'ligne').map((c) => [c.position, c.y]));
const ligne = (position, reference_fournisseur, designation, quantite, prix_unitaire, montant_ht) => ({ position, reference_fournisseur, designation, quantite, prix_unitaire, montant_ht, ajoutee_a_la_main: false });

describe('le sous-total pris pour la ligne (montant de la ligne non lu par l\'OCR)', () => {
  const LIGNES = [ligne(1, 'AGENCE A', 'Heures normales - MARTIN Paul', 20, 30, 600), ligne(2, 'AGENCE A', 'Heures normales - DURAND Luc', 12.5, 40, 500)];
  const page = (rangeeDeLaLigne, ...ajouts) => [[
    rangee(0.20, 'MARTIN', 'Paul', 'Semaine 2026.05'), rangee(0.22, 'AGENCE A', 'Heures normales', '20,00', '30,00', '600,00'), rangee(0.24, 'MARTIN', 'Paul', '20,00', '600,00'),
    rangee(0.30, 'DURAND', 'Luc', 'Semaine 2026.05'), rangeeDeLaLigne, ...ajouts, rangee(0.36, 'DURAND', 'Luc', '12,50', '500,00')]];
  test('1. la rangée qui porte la référence et la quantité, plus haut, reprend le cadre ; l\'autre ligne ne bouge pas', () => {
    assert.deepEqual(hauteurs(cadresDuScan({ pages: page(rangee(0.32, 'AGENCE A', 'Heures normales', '12,50')), lignes: LIGNES })), { 1: 0.22, 2: 0.32 });
  });
  test('2. deux rangées possibles : aucun cadre', () => {
    assert.deepEqual(hauteurs(cadresDuScan({ pages: page(rangee(0.32, 'AGENCE A', 'Heures normales', '12,50'), rangee(0.34, 'AGENCE A', 'Heures normales', '12,50')), lignes: LIGNES })), { 1: 0.22 });
  });
  test('3. la rangée du dessus porte un autre montant, ou une autre quantité : rien ne bouge', () => {
    for (const r of [rangee(0.32, 'AGENCE A', 'Panier', '12,50', '75,00'), rangee(0.32, 'AGENCE A', 'Heures normales', '13,50')]) assert.equal(hauteurs(cadresDuScan({ pages: page(r), lignes: LIGNES }))[2], 0.36);
  });
  test('4. un cadre déjà rangé n\'est jamais touché ; deux lignes au même montant non plus', () => {
    const pages = page(rangee(0.32, 'AGENCE A', 'Heures normales', '12,50'));
    const cadres = [{ nature: 'ligne', position: 2, page: 1, x: 0.05, y: 0.36, largeur: 0.57, hauteur: 0.01 }];
    assert.equal(montantRepete({ pages, lignes: LIGNES, cadres, deja: cadres }), cadres);
    assert.equal(montantRepete({ pages, lignes: [...LIGNES, ligne(3, 'AGENCE B', 'Autre', 1, 500, 500)], cadres }), cadres);
    assert.equal(hauteurs(montantRepete({ pages, lignes: LIGNES, cadres }))[2], 0.32);
  });
});

describe('le titre de la rubrique pris pour la ligne', () => {
  const LIGNES = [ligne(1, null, 'Abonnement service (HT)', 1, 12, 12)];
  const titre = rangee(0.20, 'Abonnement service (HT)', 'Période', 'Prix unitaire HT', '12,00 €', 'Taux de TVA');
  test('5. le cadre descend sur la rangée du dessous, qui porte le même montant et un mot de la désignation', () => {
    assert.deepEqual(hauteurs(cadresDuScan({ pages: [[titre, rangee(0.22, 'Abonnement', 'du 01/07 au 31/07', '12,00 €/mois', '12,00 €', '20,00')]], lignes: LIGNES })), { 1: 0.22 });
  });
  test('6. dessous, un autre montant, un total ou rien : le cadre reste où il était', () => {
    for (const suite of [[rangee(0.22, 'Abonnement', '13,00 €')], [rangee(0.22, 'Total Abonnement', '12,00 €')], []]) {
      const pages = [[titre, ...suite]];
      const cadres = [{ nature: 'ligne', position: 1, page: 1, x: 0.05, y: 0.20, largeur: 0.72, hauteur: 0.01 }];
      assert.equal(montantRepete({ pages, lignes: LIGNES, cadres }), cadres);
    }
  });
  test('7. cas vides : aucune page, aucune ligne, aucun cadre', () => {
    assert.deepEqual(montantRepete({ pages: null, lignes: LIGNES, cadres: [] }), []);
    assert.deepEqual(montantRepete({ pages: [[]], lignes: [], cadres: [] }), []);
  });
});
