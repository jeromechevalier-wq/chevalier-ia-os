// Module « Prévisionnel » (PR 6) : montage LÉGER. Tout ce qui dessine (previsionnel/tableau) est dans ecrans.js, chargé quand on l'ouvre (js/os/ecrans-differes.js).
// Module d'UN SEUL client (`seulJerome` et `surReglage`, js/os/registre.js), éteint par défaut : monté seulement si le champ `modules` de la maison le liste. Les données vivent dans la base de l'espace.
// Aucune action rapide (« + »), aucune recherche. Réglages : la seule section « Sauvegarde » (PR 7). Jamais d'outil MCP : le tableau contient des salaires.
import { creerEcransDifferes } from '../../os/ecrans-differes.js';
import { reinitialiserEtat } from './etat.js';

const E = creerEcransDifferes(() => import('./ecrans.js'));
export const afficher = E.afficher;
export const reglages = E.reglages;
export const preparerReglages = E.preparerReglages; // la page Réglages l'attend avant de ranger les sections (js/os/reglages.js)

export const actionsRapides = []; // rien à créer depuis le menu dans cette version

/** Aucune donnée Firebase à écouter (la coque démarre ce module comme les autres, sans rien lui donner de plus). */
export function demarrer() {}

export function arreter() {
  E.charges()?.arreterEcrans(); // l'écran monté ; rien à arrêter si aucun écran n'a été ouvert
  reinitialiserEtat(); // le mois choisi et les groupes dépliés sont oubliés avec la session
}

export function rechercher() { return { groupes: [] }; }
