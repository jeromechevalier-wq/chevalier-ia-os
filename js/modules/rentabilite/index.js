// Module « Rentabilité chantier » (24/12/2026) : montage LÉGER. Tout ce qui dessine (rentabilite/liste et rentabilite/chantier/<identifiant>) est dans ecrans.js, chargé quand on l'ouvre (js/os/ecrans-differes.js).
// Éteint par défaut (`surReglage`, `seulJerome`, js/os/registre.js) : monté seulement si le champ `modules` de la maison le liste. Les données vivent dans la base de l'espace.
import { creerEcransDifferes } from '../../os/ecrans-differes.js';
import { ETAPES_DEPLOIEMENT_RENTABILITE } from './deploiement.js';
import { noterCompte, compteLecteur } from '../achatscommun/compte-lecteur.js';
import { noterModeRelie, modeRelieConnu, noterCreationTiers, creationTiersConnue } from '../../os/badges.js';

const E = creerEcransDifferes(() => import('./ecrans.js'));
export const afficher = E.afficher;
export const reglages = E.reglages;
export const preparerReglages = E.preparerReglages; // la page Réglages l'attend avant de ranger les sections (js/os/reglages.js)

/** Page Réglages > Déploiement : ce qui n'existe pas chez les clients. */
export function controlesDeploiement() {
  return { etapes: ETAPES_DEPLOIEMENT_RENTABILITE, verifier: null };
}

export const actionsRapides = []; // rien dans la liste commune à l'espace
/** « + Nouveau » du menu « Chantier » (L6) : la grande fenêtre d'un chantier. Le module Chantiers propose la même (même `id` : une seule entrée). */
export const creationsDuModule = [{
  id: 'chantier', libelle: 'Chantier', icone: 'folder-kanban', visible: () => !compteLecteur() && (!modeRelieConnu() || creationTiersConnue()), // ni compte lecteur, ni espace relié sans création là-bas
  action: () => import('../achatscommun/chantier-creation.js').then((m) => m.creerDepuisLeMenu()),
}];

/** La ligne de menu « Heures de la semaine » (K16) : en mode autonome seulement (visibilite-heures.js, chargé après le menu). */
export function lireVisibiliteMenu() { return import('./visibilite-heures.js').then((m) => m.lireHeuresVisibles()); }

/** Aucune donnée Firebase à écouter : tout se lit dans la base de l'espace, à l'ouverture de l'écran. Le compte est retenu (lecteur ou non). */
export function demarrer({ compte = null } = {}) { noterCompte(compte); noterModeRelie(false); noterCreationTiers(false); }

export function arreter() {
  E.charges()?.arreterEcrans(); // l'écran monté ; rien à arrêter si aucun écran n'a été ouvert
}

export function rechercher() { return { groupes: [] }; }
