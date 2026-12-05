// Module Console (phase 0) : montage LÉGER (étape 4B du temps de chargement, 05/12/2026). Outil d'exploitation, RÉSERVÉ à Jérôme (CLAUDE.md, docs/console.md).
// Tout ce qui dessine (console/vue, console/filet, console/conformite, les réglages) est dans ecrans.js, chargé quand on l'ouvre (js/os/ecrans-differes.js).
// Chez Jérôme, les données sont à la racine de la base (console_filet). Le module n'est monté que pour son compte (js/main.js) ; le serveur recontrôle l'identité.
import { creerEcransDifferes } from '../../os/ecrans-differes.js';
import * as D from './donnees.js';

const E = creerEcransDifferes(() => import('./ecrans.js'));
export const afficher = E.afficher;
export const reglages = E.reglages;
export const preparerReglages = E.preparerReglages; // la page Réglages l'attend avant de ranger les sections (js/os/reglages.js)

export const actionsRapides = []; // rien à créer depuis l'écran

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
