// Module Automatisations (chantier 14, anciennement « journal » ; ne pas confondre avec l'écran « Journal » du CRM) : montage LÉGER (étape 4B du temps de chargement, 05/12/2026).
// Ce fichier ne garde que les données et la pastille « à valider » du menu. Tout ce qui dessine (automatisations/historique, automatisations/a-valider, les réglages) est dans
// ecrans.js, chargé quand on l'ouvre (js/os/ecrans-differes.js). Présent chez Jérôme (racine) et chez les clients qui l'ont activé.
import { creerEcransDifferes } from '../../os/ecrans-differes.js';
import * as D from './donnees.js';

const E = creerEcransDifferes(() => import('./ecrans.js'));
export const afficher = E.afficher;
export const reglages = E.reglages;
export const preparerReglages = E.preparerReglages; // la page Réglages l'attend avant de ranger les sections (js/os/reglages.js)

export const actionsRapides = []; // rien à créer depuis l'écran : l'historique se lit

export function demarrer({ compte, cheminBase = '' } = {}) {
  D.demarrer(compte, cheminBase);
}

export function arreter() {
  E.charges()?.arreterEcrans(); // l'écran monté ; rien à arrêter si aucun écran n'a été ouvert
  D.arreter();
}

/** Pastille « à valider » du menu (registre.js, champ `badge`) : la coque appelle ceci une fois, à son montage, et arrête l'écoute à sa fermeture. */
export function ecouterBadge(rappel) {
  return D.ecouterNombreAValider(rappel);
}

/** Pas de recherche globale pour ce module. */
export function rechercher() {
  return { groupes: [] };
}
