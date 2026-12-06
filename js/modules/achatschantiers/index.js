// Module Achats « Chantiers » (24/11/2026, PR 6) : montage LÉGER (étape 4B du temps de chargement, 05/12/2026). Réservé à un seul compte (`seulJerome`, js/os/registre.js).
// Tout ce qui dessine (liste et Kanban des chantiers, fenêtre d'un chantier, réglages) est dans ecrans.js, chargé quand on l'ouvre (js/os/ecrans-differes.js).
// Routes : achatschantiers/liste, et achatschantiers/liste/<id>. Les données vivent dans la base de l'espace (pas dans Firebase) : `demarrer` n'écoute rien.
import { rechercherAchats } from '../achatscommun/recherche-achats.js';
import { creerEcransDifferes } from '../../os/ecrans-differes.js';

const E = creerEcransDifferes(() => import('./ecrans.js'));
export const afficher = E.afficher;
export const reglages = E.reglages;
export const preparerReglages = E.preparerReglages; // la page Réglages l'attend avant de ranger les sections (js/os/reglages.js)

export const actionsRapides = []; // rien à créer depuis la coque : « + Chantier » est sur l'écran

export function demarrer() { /* aucune donnée Firebase à écouter : tout se lit dans la base de l'espace, à l'ouverture de l'écran */ }

export function arreter() {
  E.charges()?.arreterEcrans(); // l'écran monté ; rien à arrêter si aucun écran n'a été ouvert
}

export const typesRecherche = ['Chantiers'];

/** Recherche globale (H5) : les résultats viendront d'une porte du serveur, pas encore ouverte : en attendant, une ligne grise dit « pas encore disponible » (js/modules/achatscommun/recherche-achats.js). */
export function rechercher(saisie, options) {
  return rechercherAchats('Chantiers', saisie, options);
}
