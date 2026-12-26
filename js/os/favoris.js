// Les favoris de la personne (étoiles) pour les modules hors Achats (Devis 0.2) : ils passent par le socle, jamais par un fichier des Achats directement. Rien n'est recopié ici.
export { GENRE_ARTICLE_INTERNE, favorisEnTete } from '../modules/achatscommun/favoris.js';
export { chargerFavoris, estFavori, favorisConnus, marqueFavori, etoileFavori, surFavoris, garderFavoris, groupeMesFavoris } from '../modules/achatscommun/favoris-partages.js';
export { GENRE_ECHEANCE, GENRE_ECHEANCE_SALARIE, GENRE_ECHEANCE_OBJET } from '../modules/achatscommun/favoris.js';
