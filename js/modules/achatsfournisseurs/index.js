// Module Achats « Fournisseurs » (24/11/2026) : montage LÉGER (étape 4B du temps de chargement, 05/12/2026). Réservé à un seul compte (`seulJerome`, js/os/registre.js).
// Ce fichier ne garde que la ligne de la page Déploiement. Tout ce qui dessine (la liste, la fiche d'un fournisseur, les réglages) est dans ecrans.js, chargé quand on l'ouvre
// (js/os/ecrans-differes.js). Routes : achatsfournisseurs/liste, et achatsfournisseurs/liste/<identifiant> pour la fiche d'un fournisseur (A67). Aucune donnée dans Firebase.
import { rechercherAchats } from '../achatscommun/recherche-achats.js';
import { baseSupabaseConnue, RAISON_SUPABASE } from '../achatscommun/base-supabase.js';
import { creerEcransDifferes } from '../../os/ecrans-differes.js';
import { ETAPES_DEPLOIEMENT_ACHATS } from '../achatscommun/deploiement.js';

const E = creerEcransDifferes(() => import('./ecrans.js'));
export const afficher = E.afficher;
export const reglages = E.reglages;
export const preparerReglages = E.preparerReglages; // la page Réglages l'attend avant de ranger les sections (js/os/reglages.js)

/** Page Réglages > Déploiement : la ligne qui dit que les modules Achats n'existent pas chez les clients (une seule ligne pour les cinq modules, portée par celui-ci). */
export function controlesDeploiement() {
  return { etapes: ETAPES_DEPLOIEMENT_ACHATS, verifier: null };
}

/** Réglages › Mes tests : la liste des fournisseurs de test (titulaire seulement ; décision du 20/12/2026). Le fichier des écrans se charge à l'ouverture de la section. */
export function reglagesTests(zone, ctx) {
  import('./ecrans.js').then((m) => m.reglagesTests(zone, ctx), (e) => console.warn('Achats : fournisseurs de test non chargés', e?.message));
}

export const actionsRapides = [];
// « + Nouveau » (spec « bouton unique », 25/12/2026). Grisé avec sa raison chez Supabase, dès qu'un écran l'a appris.
export const creationsDuModule = [{
  id: 'fournisseur', libelle: 'Fournisseur', icone: 'building-2', desactive: baseSupabaseConnue, raison: RAISON_SUPABASE, action: E.action((m) => m.creerFournisseur()),
}];

export function demarrer() { /* aucune donnée à écouter : tout est lu dans la base à l'ouverture de l'écran */ }

export function arreter() {
  E.charges()?.arreterEcrans(); // l'écran monté ; rien à arrêter si aucun écran n'a été ouvert
}

export const typesRecherche = ['Fournisseurs'];

/** Recherche globale (H5) : les résultats viennent de la porte `rechercher_achats` du serveur (js/modules/achatscommun/recherche-achats.js). */
export function rechercher(saisie, options) {
  return rechercherAchats('Fournisseurs', saisie, options);
}
