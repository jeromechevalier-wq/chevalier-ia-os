// AF1 (15/12/2026) : affecter une facture (« Où ? » et « Quoi ? », sur toute la facture, un bon de livraison ou une ligne). Les mots, l'ordre des menus et les messages des
// refus, écrits UNE fois ici. Fichier PUR, sans import : copié pour le serveur par scripts/preparer-fonctions.js (functions/partage/achats-affectation-mots.js), qui le lit
// pour ses réponses. Les listes fermées sont aussi dans la base (migration 100) : un test vérifie qu'elles disent la même chose, dans le même ordre.

/** Les deux questions posées à chaque endroit de la facture. */
export const QUESTIONS_AFFECTATION = Object.freeze(['ou', 'quoi']);
/** Les trois endroits : toute la facture, un bon de livraison (clé = son numéro), une ligne (clé = son identifiant). */
export const NIVEAUX_AFFECTATION = Object.freeze(['facture', 'bon', 'ligne']);
/** Les réponses rangées par la base. « comme_au_dessus » : l'endroit reprend la valeur d'au-dessus ; « a_choisir » : toute la facture, rien de choisi. */
export const REPONSES_AFFECTATION = Object.freeze(['chantier', 'stock', 'aucun', 'partage', 'categorie', 'comme_au_dessus', 'a_choisir']);
/** Où va une part d'un partage de ligne. */
export const DESTINATIONS_PART = Object.freeze(['chantier', 'stock', 'aucun']);
/** Un partage compte de 2 à 20 parts (la porte contrôle la forme ; la base refait tout). */
export const PARTS_MIN = 2;
export const PARTS_MAX = 20;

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
export const CODES_CATEGORIES = Object.freeze(CATEGORIES_AFFECTATION.map((c) => c.code));

/** Les mots de « Où ? » hors chantiers : « Aucun chantier » est toujours la PREMIÈRE entrée du menu, puis « Stock », puis les chantiers. */
export const MOTS_OU = Object.freeze({
  aucun: 'Aucun chantier',
  stock: 'Stock',
  partage: 'Partager',
  comme_au_dessus: '↺ Comme au-dessus',
  a_choisir: 'À choisir',
});
export const ORDRE_MENU_OU = Object.freeze(['aucun', 'stock']);

/** Le mot d'une catégorie (code inconnu : null, jamais un code brut affiché). */
export const motCategorie = (code) => CATEGORIES_AFFECTATION.find((c) => c.code === code)?.mot ?? null;

/** Les refus de la base (champ `detail`), traduits en français pour l'écran et l'assistant. Les refus de chantier gardent les textes existants (MESSAGES_GESTES du service). */
export const MESSAGES_AFFECTATION = Object.freeze({
  a_change: 'Cette facture vient de changer : recharge la page.',
  ligne_sans_quantite: 'Cette ligne n\'a pas de quantité : elle ne peut pas se partager.',
  partage_incomplet: 'Le partage doit compter au moins 2 parts, chacune plus grande que 0, et faire le total exact.',
  part_en_double: 'Le même chantier ne peut pas avoir deux parts.',
  categorie_inconnue: 'Cette catégorie n\'existe pas.',
  bon_inconnu: 'Ce bon de livraison n\'est pas sur cette facture.',
  ligne_inconnue: 'Cette ligne n\'existe plus : recharge la page.',
  facture_refusee: 'Cette facture est refusée : on ne l\'affecte pas.',
  facture_archivee: 'La facture est archivée, sors-la d\'abord des archives.',
  reponse_interdite: 'Cette réponse n\'est pas permise à cet endroit de la facture.',
  voie_refusee: 'Une facture s\'affecte par l\'écran ou par l\'assistant d\'une personne.',
  personne_obligatoire: 'Une facture est affectée par une personne : reconnecte-toi puis réessaie.',
  affectation_hors_fonction: 'Une facture s\'affecte seulement depuis sa fiche.',
  lignes_affectees_a_la_main: 'Une ligne ou un bon de cette facture a son propre chantier (ou sa propre catégorie) : remets-le sur « Comme au-dessus » pour relire.',
});
export const MESSAGE_AFFECTATION_PAS_INSTALLEE = 'L\'affectation par ligne n\'est pas encore installée dans cette base.';
