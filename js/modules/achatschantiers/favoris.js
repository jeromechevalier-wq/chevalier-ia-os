// Favoris de chantier (étoiles, par personne) du module Achats « Chantiers » : la logique est commune aux Achats depuis le 23/12/2026 (achatscommun/favoris.js).
import { GENRE_CHANTIER, favorisDeReponse } from '../achatscommun/favoris.js';
export * from '../achatscommun/favoris.js';

/** Favoris de chantier lus dans la réponse de la base : seulement le genre « chantier » avec une clé texte (le reste est ignoré). Une réponse qui n'est pas une liste donne une liste vide. */
export const favorisDeChantiers = (reponse) => favorisDeReponse(reponse).filter((f) => f.genre === GENRE_CHANTIER);
