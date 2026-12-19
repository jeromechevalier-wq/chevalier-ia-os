// Fabrique des factures FICTIVES pour les repères (PR 12c-1) : chaque rangée du tableau est posée à une hauteur CHOISIE, cellule par cellule (page de 595 × 842, origine en bas à gauche).
// Aucun vrai document : « Fournisseur 1 », références et montants inventés (arrondis, supérieurs à 100 €).
import { pdfLibre, PAGE } from './_previsionnel-reperage-pdf.js';

export { pdfLibre, PAGE };
/** Une ligne de tableau : référence, désignation, quantité, montant HT (écrits à des colonnes fixes). */
export const ligne = (y, ref, designation, quantite, montant) => [
  ...(ref ? [{ x: 40, y, t: ref }] : []), { x: 110, y, t: designation }, { x: 330, y, t: quantite }, { x: 480, y, t: montant },
];
/** Une rangée d'un seul morceau (en-tête de bon, chantier, total, report). */
export const texte = (y, t, x = 40) => [{ x, y, t }];
/** Les fractions attendues d'une rangée posée à `y` points : le haut de la page est 0. */
export const hautFraction = (y) => (PAGE.hauteur - y) / PAGE.hauteur;
/** Un PDF dont chaque page est une liste de rangées (`ligne`, `texte`, ...) : les rangées sont mises à plat, comme l'attend `pdfLibre`. */
export const pdfDeRangees = (pages, options = {}) => pdfLibre(pages.map((p) => p.flat()), options);
