// Module Pilotage : montage LÉGER (étape 4B du temps de chargement, 05/12/2026). Des graphiques (Apache ECharts) alimentés par une base de données, décrits par un réglage.
// Tout ce qui dessine (pilotage/pilotage[/<onglet>], les réglages) est dans ecrans.js, chargé quand on l'ouvre (js/os/ecrans-differes.js).
// Aucune donnée lue ni écrite par le navigateur : tout passe par la fonction `pilotageLire` du serveur (absente chez les clients pour l'instant).
import { creerEcransDifferes } from '../../os/ecrans-differes.js';
import { ETAPES_DEPLOIEMENT_PILOTAGE } from './deploiement.js';

const E = creerEcransDifferes(() => import('./ecrans.js'));
export const afficher = E.afficher;
export const reglages = E.reglages;
export const preparerReglages = E.preparerReglages; // la page Réglages l'attend avant de ranger les sections (js/os/reglages.js)

/** Page Réglages > Déploiement : la ligne qui dit que le Pilotage n'existe pas encore chez les clients. */
export function controlesDeploiement() {
  return { etapes: ETAPES_DEPLOIEMENT_PILOTAGE, verifier: null };
}

export const actionsRapides = []; // rien à créer depuis l'écran : le tableau se lit

export function demarrer() { /* rien à écouter : le navigateur ne lit aucune table de ce module */ }

export function arreter() {
  E.charges()?.arreterEcrans(); // l'écran monté ; rien à arrêter si aucun écran n'a été ouvert
}

/** Pas de recherche globale pour ce module. */
export function rechercher() {
  return { groupes: [] };
}
