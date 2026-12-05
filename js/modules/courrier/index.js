// Module « Courrier » (V1, PR 8, 03/12/2026) : montage LÉGER (étape 4B du temps de chargement, 05/12/2026) : le compteur du menu et l'oubli de l'état à l'arrêt.
// Tout ce qui dessine (courrier/liste, courrier/tri/<identifiant>) est dans ecrans.js, chargé quand on l'ouvre (js/os/ecrans-differes.js). Réservé à un seul compte
// (`seulJerome`, js/os/registre.js) et monté seulement si le champ `modules` de la maison le liste. Les données vivent dans la base de l'espace (pas dans Firebase).
// Réglages (PR 9, 05/12/2026) : règles du tri, e-mails sans pièce jointe, étiquettes en lecture seule (reglages.js, via ecrans.js).
import { creerEcransDifferes } from '../../os/ecrans-differes.js';
import { clientBase, connexionPrete } from '../../os/acces-base.js';
import { creerDonnees } from './donnees.js';
import { reinitialiserEtat } from './etat.js';
import { CLE_COMPTEUR_COURRIER } from './logique.js';

const E = creerEcransDifferes(() => import('./ecrans.js'));
export const afficher = E.afficher;
export const reglages = E.reglages;
export const preparerReglages = E.preparerReglages; // la page Réglages l'attend avant de ranger les sections (js/os/reglages.js)

export const actionsRapides = []; // rien à créer depuis le menu : les pièces arrivent par e-mail

/** Aucune donnée Firebase à écouter (la coque démarre ce module comme les autres, sans rien lui donner de plus). */
export function demarrer() {}

export function arreter() {
  E.charges()?.arreterEcrans(); // l'écran monté ; rien à arrêter si aucun écran n'a été ouvert
  reinitialiserEtat(); // la loupe, la pastille et le tri choisis sont oubliés avec la session
}

/** Le nombre jaune du menu : les PIÈCES à valider (une pièce rangée en échec y reste), ou null si la clé n'est pas la sienne. Une erreur de lecture est levée (la coque n'affiche rien). */
export async function lireCompteurMenu(cle) {
  if (cle !== CLE_COMPTEUR_COURRIER) return null;
  await connexionPrete();
  return creerDonnees({ client: clientBase }).compterAValider();
}

export function rechercher() { return { groupes: [] }; }
