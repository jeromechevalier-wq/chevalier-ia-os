// Module Achats « Factures » (25/11/2026, PR 8a et 8b) : montage LÉGER (étape 4B du temps de chargement, 05/12/2026). Réservé à un seul compte (`seulJerome`, js/os/registre.js).
// Ce fichier ne garde que le compte retenu pour l'essai et le compteur du menu (« Factures à examiner »). Tout ce qui dessine (liste, page « Examiner », onglet d'un
// fournisseur, « l'application Factures », réglages) est dans ecrans.js, chargé quand on l'ouvre (js/os/ecrans-differes.js). Les routes sont décrites en tête d'ecrans.js.
// Les données vivent dans la base de l'espace (pas dans Firebase) : `demarrer` n'écoute rien.
import { rechercherAchats } from '../achatscommun/recherche-achats.js';
import { creerEcransDifferes } from '../../os/ecrans-differes.js';
import { retenirCompteEssai } from '../achatscommun/essai.js';
import { clientBase, actionsBase, connexionPrete } from '../../os/acces-base.js';
import { creerDonnees } from './donnees.js';
import { CLE_COMPTEUR_FACTURES, lireAExaminerPartage } from './compteur-menu.js';

const E = creerEcransDifferes(() => import('./ecrans.js'));
export const afficher = E.afficher;
export const reglages = E.reglages;
export const preparerReglages = E.preparerReglages; // la page Réglages l'attend avant de ranger les sections (js/os/reglages.js)

export const actionsRapides = []; // rien dans la liste commune à l'espace : les créations d'Achats sont celles du module, ci-dessous
let lecteur = false; // compte lecteur : « + Nouveau » ne propose pas « Facture » (retenu ici, sans fichier de plus au démarrage)
/** « + Nouveau » du menu Achats (23/12/2026). 233 : un bon de livraison se saisit à la main (même fenêtre que la facture) ; comme « Facture », pas pour un compte lecteur. */
export const creationsDuModule = [
  { id: 'facture', libelle: 'Facture', icone: 'file-text', action: E.action((m) => m.ouvrirAjoutFacture()), visible: () => !lecteur },
  { id: 'bon-de-livraison', libelle: 'Bon de livraison', icone: 'inbox', action: E.action((m) => m.ouvrirAjoutBon()), visible: () => !lecteur },
];

// Aucune donnée Firebase à écouter : tout se lit dans la base de l'espace, à l'ouverture de l'écran. A41 : le compte est retenu pour montrer (ou non) la case « fournisseur d'essai ».
export function demarrer({ compte = null } = {}) { retenirCompteEssai(compte); lecteur = compte?.role === 'lecteur'; }

export function arreter() {
  E.charges()?.arreterEcrans(); // l'écran monté ; rien à arrêter si aucun écran n'a été ouvert
}

/** Compteur du menu par métiers (A21) : factures à examiner (« à valider »), ou null (lecture incomplète). Une erreur de lecture est levée (la coque n'affiche rien). */
export async function lireCompteurMenu(cle) {
  if (cle !== CLE_COMPTEUR_FACTURES) return null;
  return lireAExaminerPartage(async () => {
    await connexionPrete();
    return creerDonnees({ client: clientBase, actions: actionsBase }).compterFacturesAValider();
  });
}

export const typesRecherche = ['Factures'];

/** Recherche globale (H5) : les résultats viennent de la porte `rechercher_achats` du serveur (js/modules/achatscommun/recherche-achats.js). */
export function rechercher(saisie, options) {
  return rechercherAchats('Factures', saisie, options);
}
