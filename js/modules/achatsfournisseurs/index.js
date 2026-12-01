// Module Achats « Fournisseurs » (24/11/2026) : réservé à un seul compte (`seulJerome`, js/os/registre.js). Les fournisseurs et leurs IBAN sont LUS dans la base de l'espace ;
// confirmer ou révoquer un IBAN passe par les actions métier (ticket à usage unique). Routes : achatsfournisseurs/liste, et achatsfournisseurs/liste/<identifiant> pour la fiche d'un fournisseur (A67). Aucune donnée dans Firebase.
import { vider } from '../../os/ui.js';
import { naviguer } from '../../os/router.js';
import { rendreEcran } from './ecran.js';
import { reglagesExportFournisseurs, fichierFournisseurs } from './export.js';
import { zoneSauvegardesAchats } from '../achatscommun/sauvegarde.js';
import { ETAPES_DEPLOIEMENT_ACHATS } from '../achatscommun/deploiement.js';

// Feuille de style propre au module, ajoutée au premier affichage (index.html reste inchangé).
// A53 (29/11/2026) : la fiche d'un fournisseur est LA fiche commune des Achats ; sa mise en page (classes af-…) est dans css/achatsfactures-appli.css, chargée ici aussi
// (avec la marque de CE module : l'écran Factures garde son propre chargement).
function ajouterFeuille() {
  if (document.querySelector('link[data-achatsfournisseurs]')) return;
  for (const [nom, marque] of [['achatsfactures-appli', 'fiche'], ['achatsfournisseurs', '1']]) {
    const l = document.createElement('link');
    l.rel = 'stylesheet';
    l.href = new URL(`../../../css/${nom}.css`, import.meta.url).href;
    l.dataset.achatsfournisseurs = marque;
    document.head.append(l);
  }
}

/** Page Réglages > Déploiement : la ligne qui dit que les modules Achats n'existent pas chez les clients (une seule ligne pour les cinq modules, portée par celui-ci). */
export function controlesDeploiement() {
  return { etapes: ETAPES_DEPLOIEMENT_ACHATS, verifier: null };
}

export const actionsRapides = []; // rien à créer depuis l'écran : les fournisseurs naissent des factures lues

/** Réglages du module : sa table dans la « Sauvegarde complète des achats » (.zip) et sa propre section d'export, repliée sous « Sauvegardes séparées ». */
export function reglages(page, ctx) {
  reglagesExportFournisseurs(zoneSauvegardesAchats(page, { module: 'achatsfournisseurs', table: 'Fournisseurs', fabriquer: () => fichierFournisseurs() }, ctx));
}

let montee = null;

export function demarrer() { /* aucune donnée à écouter : tout est lu dans la base à l'ouverture de l'écran */ }

export function arreter() {
  quitter();
}

function quitter() {
  montee?.();
  montee = null;
}

// A67 : #/achatsfournisseurs/liste/<identifiant> ouvre la fiche d'un fournisseur. Quand seule la fiche change (ouverte, refermée par « retour »), l'écran déjà monté
// n'est pas redessiné : il reçoit l'adresse (montrerFiche) et garde sa recherche, ses filtres et son tri.
export function afficher(conteneur, segs) {
  if (segs[0] !== 'liste' || segs.length > 2) {
    naviguer('achatsfournisseurs/liste', { remplacer: true });
    return quitter;
  }
  const fiche = segs[1] || null;
  if (montee?.montrerFiche && montee.page && conteneur.firstChild === montee.page) {
    montee.montrerFiche(fiche);
    return quitter;
  }
  quitter();
  vider(conteneur);
  ajouterFeuille();
  montee = rendreEcran(conteneur, { ficheInitiale: fiche });
  conteneur.scrollTop = 0;
  return quitter;
}

/** Pas de recherche globale pour ce module. */
export function rechercher() {
  return { groupes: [] };
}
