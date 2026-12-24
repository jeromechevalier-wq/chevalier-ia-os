// Les huit catégories de dépense d'un achat (« Quoi ? »), écrites UNE fois : l'étape d'une facture (achatsfactures/affectation-mots.js les réexporte) et le rapport des achats
// (tableauachats, 195) lisent cette liste. Fichier PUR, sans import : copié pour le serveur par scripts/preparer-fonctions.js (functions/partage/achats-categories.js).

/** Les huit catégories de « Quoi ? », mot pour mot celles de la spec, dans l'ordre des menus (codes = liste_categories_affectation() de la base). */
export const CATEGORIES_AFFECTATION = Object.freeze([
  Object.freeze({ code: 'materiaux', mot: 'Matériaux' }),
  Object.freeze({ code: 'fournitures', mot: 'Fournitures' }),
  Object.freeze({ code: 'outils', mot: 'Outils' }),
  Object.freeze({ code: 'equipements', mot: 'Équipements' }),
  Object.freeze({ code: 'engins', mot: 'Engins' }),
  Object.freeze({ code: 'locations', mot: 'Locations' }),
  Object.freeze({ code: 'sous_traitants', mot: 'Sous-traitants' }),
  Object.freeze({ code: 'autres', mot: 'Autres' }),
]);
