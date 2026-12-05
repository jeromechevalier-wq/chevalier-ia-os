// Module « Accès MCP » : montage LÉGER (étape 4B du temps de chargement, 05/12/2026) : les données seulement.
// Tout ce qui dessine (mcp/infos, la section des réglages) est dans ecrans.js, chargé quand on l'ouvre (js/os/ecrans-differes.js).
// Présent chez Jérôme (racine) comme chez les clients ; à la racine la page ne lit rien dans Firestore.
import { creerEcransDifferes } from '../../os/ecrans-differes.js';
import * as D from './donnees.js';

const E = creerEcransDifferes(() => import('./ecrans.js'));
export const afficher = E.afficher;
export const reglages = E.reglages;
export const preparerReglages = E.preparerReglages; // la page Réglages l'attend avant de ranger les sections (js/os/reglages.js)

export const actionsRapides = [];

export function demarrer({ compte, cheminBase = '' } = {}) {
  D.demarrer(compte, cheminBase); // '' = racine (Jérôme) : aucune lecture dans la base
}

export function arreter() {
  E.charges()?.arreterEcrans(); // l'écran monté ; rien à arrêter si aucun écran n'a été ouvert
  D.arreter();
}

/** Pas de recherche globale pour ce module. */
export function rechercher() {
  return { groupes: [] };
}
