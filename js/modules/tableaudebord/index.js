// Module Maintenance (id technique « tableaudebord ») : montage LÉGER (étape 4B du temps de chargement, 05/12/2026) : les données seulement.
// Tout ce qui dessine (l'écran unique servi par tableaudebord/general, technique, finance, stocks, historique, et les réglages) est dans ecrans.js,
// chargé quand on l'ouvre (js/os/ecrans-differes.js).
import { creerEcransDifferes } from '../../os/ecrans-differes.js';
import * as D from './donnees.js';

const E = creerEcransDifferes(() => import('./ecrans.js'));
export const afficher = E.afficher;
export const reglages = E.reglages;
export const preparerReglages = E.preparerReglages; // la page Réglages l'attend avant de ranger les sections (js/os/reglages.js)

export const actionsRapides = []; // rien à créer depuis l'écran : le tableau de bord se lit

export function demarrer({ compte, cheminBase = '' } = {}) {
  D.demarrer(compte, cheminBase);
}

export function arreter() {
  E.charges()?.arreterEcrans(); // l'écran monté ; rien à arrêter si aucun écran n'a été ouvert
  D.arreter();
}

/** Pas de recherche globale pour ce module. */
export function rechercher() {
  return { groupes: [] };
}
