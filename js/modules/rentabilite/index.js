// Module « Rentabilité chantier » (24/12/2026) : montage LÉGER. Tout ce qui dessine (rentabilite/liste et rentabilite/chantier/<identifiant>) est dans ecrans.js, chargé quand on l'ouvre (js/os/ecrans-differes.js).
// Éteint par défaut (`surReglage`, `seulJerome`, js/os/registre.js) : monté seulement si le champ `modules` de la maison le liste. Les données vivent dans la base de l'espace.
import { creerEcransDifferes } from '../../os/ecrans-differes.js';
import { ETAPES_DEPLOIEMENT_RENTABILITE } from './deploiement.js';

const E = creerEcransDifferes(() => import('./ecrans.js'));
export const afficher = E.afficher;
export const reglages = E.reglages;
export const preparerReglages = E.preparerReglages; // la page Réglages l'attend avant de ranger les sections (js/os/reglages.js)

/** Page Réglages > Déploiement : ce qui n'existe pas chez les clients. */
export function controlesDeploiement() {
  return { etapes: ETAPES_DEPLOIEMENT_RENTABILITE, verifier: null };
}

export const actionsRapides = []; // rien à créer depuis le « + »

/** Aucune donnée Firebase à écouter : tout se lit dans la base de l'espace, à l'ouverture de l'écran. */
export function demarrer() {}

export function arreter() {
  E.charges()?.arreterEcrans(); // l'écran monté ; rien à arrêter si aucun écran n'a été ouvert
}

export function rechercher() { return { groupes: [] }; }
