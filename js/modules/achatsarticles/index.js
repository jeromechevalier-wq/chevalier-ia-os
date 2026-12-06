// Module Achats « Articles » : montage LÉGER (étape 4B du temps de chargement, 05/12/2026). Réservé à un seul compte (`seulJerome`, js/os/registre.js).
// Ce fichier ne garde que le compteur du menu (suggestions de l'IA à valider). Tout ce qui dessine (l'écran achatsarticles/liste, les réglages) est dans ecrans.js,
// chargé quand on l'ouvre (js/os/ecrans-differes.js). Aucun autre module n'est importé (seul le code commun des Achats).
import { rechercherAchats } from '../achatscommun/recherche-achats.js';
import { creerEcransDifferes } from '../../os/ecrans-differes.js';
import { compterSuggestions } from './donnees.js';
import { CLE_COMPTEUR_ARTICLES, MOTS_COMPTEUR_ARTICLES } from './compteur-menu.js';

const E = creerEcransDifferes(() => import('./ecrans.js'));
export const afficher = E.afficher;
export const reglages = E.reglages;
export const preparerReglages = E.preparerReglages; // la page Réglages l'attend avant de ranger les sections (js/os/reglages.js)

export const actionsRapides = []; // rien à créer depuis l'écran : les articles viennent des factures

export function demarrer() { /* aucune donnée à écouter : tout est lu dans la base à l'ouverture de l'écran */ }

export function arreter() {
  E.charges()?.arreterEcrans(); // l'écran monté ; rien à arrêter si aucun écran n'a été ouvert
}

/** Compteur du menu par métiers (A21) : suggestions de l'IA à valider, ou null (lecture incomplète). Une erreur de lecture est levée (la coque n'affiche rien). */
export async function lireCompteurMenu(cle) {
  if (cle !== CLE_COMPTEUR_ARTICLES) return null;
  return compterSuggestions();
}

/** Mots du compteur du menu (A21) : « IA » devant le nombre. */
export function motsCompteurMenu(cle) {
  return cle === CLE_COMPTEUR_ARTICLES ? MOTS_COMPTEUR_ARTICLES : null;
}

export const typesRecherche = ['Articles'];

/** Recherche globale (H5) : les résultats viendront d'une porte du serveur, pas encore ouverte : en attendant, une ligne grise dit « pas encore disponible » (js/modules/achatscommun/recherche-achats.js). */
export function rechercher(saisie, options) {
  return rechercherAchats('Articles', saisie, options);
}
