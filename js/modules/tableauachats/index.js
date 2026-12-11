// Module Achats « Tableau de bord 2 » (25/11/2026) : montage LÉGER (étape 4B du temps de chargement, 05/12/2026). Réservé à un seul compte (`seulJerome`, js/os/registre.js).
// Ce fichier ne garde que les compteurs du menu (« Prix et hausses », « Négociations »). Tout ce qui dessine (onglets du tableau de bord, « Négociations », réglages) est dans
// ecrans.js, chargé quand on l'ouvre (js/os/ecrans-differes.js). Aucune donnée dans Firebase : tout est lu dans la base de l'espace.
import { creerEcransDifferes } from '../../os/ecrans-differes.js';
import { compterHaussesATraiter } from './donnees.js';
import { CLE_COMPTEUR_HAUSSES } from './compteur-hausses.js';
import { fournirDecisionFiche, CLE_COMPTEUR_NEGOCIATIONS, CLE_COMPTEUR_FOURNISSEURS_NEGOCIATIONS, lireNegociationsPartage } from '../achatscommun/periode-base.js';
import { annoncerCompteur } from '../../os/badges.js';
import { compterNegociations } from '../achatscommun/negociations-donnees.js';

// La fiche d'un article (module Articles) montre la décision sur le prix : ce module pose son chargeur (aucun module n'importe un autre).
fournirDecisionFiche(() => import('./decision-fiche.js'));

const E = creerEcransDifferes(() => import('./ecrans.js'));
export const afficher = E.afficher;
export const reglages = E.reglages;
export const preparerReglages = E.preparerReglages; // la page Réglages l'attend avant de ranger les sections (js/os/reglages.js)

export const actionsRapides = []; // rien à créer depuis l'écran

export const DELAI_ATTENTE_NOMBRE_MS = 10000;

export function demarrer() { /* aucune donnée à écouter : tout est lu dans la base à l'ouverture de l'écran */ }

export function arreter() {
  E.charges()?.arreterEcrans(); // l'écran monté ; rien à arrêter si aucun écran n'a été ouvert
}

/** Compteur du menu par métiers (A21, plan C8) : nombre de hausses à décider, compté par la base. Une erreur de lecture est levée (la coque n'affiche rien). */
export async function lireCompteurMenu(cle) {
  if (cle === CLE_COMPTEUR_NEGOCIATIONS) return lireNegociationsPartage(() => compterNegociations()); // « Négociations » : compté par la base, null si la vue n'existe pas encore (jamais un faux 0)
  if (cle === CLE_COMPTEUR_FOURNISSEURS_NEGOCIATIONS) { // entrée « Négociations » : les fournisseurs de son filtre ; null si illisible (chargé à la demande : le montage reste léger)
    const { lireStatutsFournisseurs, nombreFournisseursEnCours } = await import('../achatscommun/statuts-fournisseurs.js');
    return nombreFournisseursEnCours(await lireStatutsFournisseurs(null, new Date(), { sansJournal: true, consommateur: 'menu' }));
  }
  if (cle !== CLE_COMPTEUR_HAUSSES) return null;
  // Étape 3 : écran ouvert par tableau/hausses et première lecture des prix en cours : il annonce lui-même ce nombre (même vue que la pastille « À décider »), pas de seconde lecture.
  // Au moindre doute (lecture ratée, vue absente, liste coupée, accès non réglé, écran quitté avant la fin) : on compte comme avant, et on annonce le résultat (le menu a peut-être abandonné entre-temps).
  // Un écran du module est en train d'arriver (ecrans.js demandé, pas encore là : page rechargée sur tableau/hausses) : on l'attend, c'est lui qui pose le nombre.
  if (E.enCours()) await E.charger().catch(() => null);
  const attendu = E.charges()?.nombreAttenduDeLEcran() ?? null;
  if (attendu) {
    // Décision prise seul : au bout de 10 s sans nombre de l'écran, le menu compte comme avant (un menu sans nombre est pire qu'un nombre en retard).
    let minuteur;
    const trop = new Promise((r) => { minuteur = setTimeout(() => r(null), DELAI_ATTENTE_NOMBRE_MS); });
    const n = await Promise.race([attendu, trop]).finally(() => clearTimeout(minuteur));
    if (Number.isInteger(n) && n >= 0) return n;
    const compte = await compterHaussesATraiter();
    annoncerCompteur(CLE_COMPTEUR_HAUSSES, compte);
    return compte;
  }
  return compterHaussesATraiter();
}

/** Pas de recherche globale pour ce module. */
export function rechercher() {
  return { groupes: [] };
}
