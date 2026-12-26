// Module Achats « Chantiers » (24/11/2026, PR 6) : montage LÉGER (étape 4B du temps de chargement, 05/12/2026). Réservé à un seul compte (`seulJerome`, js/os/registre.js).
// Tout ce qui dessine (liste et Kanban des chantiers, fenêtre d'un chantier, réglages) est dans ecrans.js, chargé quand on l'ouvre (js/os/ecrans-differes.js).
// Routes : achatschantiers/liste, et achatschantiers/liste/<id>. Les données vivent dans la base de l'espace (pas dans Firebase) : `demarrer` n'écoute rien.
import { rechercherAchats } from '../achatscommun/recherche-achats.js';
import { creerEcransDifferes } from '../../os/ecrans-differes.js';
import { noterModeRelie, modeRelieConnu, noterCreationTiers, creationTiersConnue } from '../../os/badges.js';

const E = creerEcransDifferes(() => import('./ecrans.js'));
export const afficher = E.afficher;
export const reglages = E.reglages;
export const preparerReglages = E.preparerReglages; // la page Réglages l'attend avant de ranger les sections (js/os/reglages.js)

// Le rôle du compte pour le « + Nouveau » ci-dessous, gardé ici : pas de fichier de plus au démarrage (les écrans le notent eux-mêmes, ecrans.js).
let lecteur = false;

export const actionsRapides = []; // rien dans la liste commune à l'espace : la création de chantier est celle du menu « Chantier », ci-dessous
/** « + Nouveau » du menu « Chantier » (L6) : la grande fenêtre d'un chantier. Le module Rentabilité propose la même (même `id` : une seule entrée). */
export const creationsDuModule = [{
  id: 'chantier', libelle: 'Chantier', icone: 'folder-kanban', visible: () => !lecteur && (!modeRelieConnu() || creationTiersConnue()), // ni compte lecteur, ni espace relié sans création là-bas
  action: () => import('../achatscommun/chantier-creation.js').then((m) => m.creerDepuisLeMenu()),
}];

// Aucune donnée Firebase à écouter : tout se lit dans la base de l'espace, à l'ouverture de l'écran. Le compte est retenu (lecteur ou non).
export function demarrer({ compte = null } = {}) { lecteur = compte?.role === 'lecteur'; noterModeRelie(false); noterCreationTiers(false); }

export function arreter() {
  E.charges()?.arreterEcrans(); // l'écran monté ; rien à arrêter si aucun écran n'a été ouvert
}

export const typesRecherche = ['Chantiers'];

/** Recherche globale (H5) : les résultats viennent de la porte `rechercher_achats` du serveur (js/modules/achatscommun/recherche-achats.js). */
export function rechercher(saisie, options) {
  return rechercherAchats('Chantiers', saisie, options);
}
