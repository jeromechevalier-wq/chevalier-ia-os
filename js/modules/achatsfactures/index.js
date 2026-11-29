// Module Achats « Factures » (25/11/2026, PR 8a et 8b) : réservé à un seul compte (`seulJerome`, js/os/registre.js). Liste et Kanban des factures lus dans la base de l'espace,
// pastilles de contrôle, archivage et désarchivage (par les actions métier), favoris, export, « + Facture », et la page « Examiner » d'une facture (PDF, contrôles, décision).
// Routes : achatsfactures/liste, achatsfactures/examiner/<id>, et « l'application Factures » (appli.js, 27/11/2026) : achatsfactures/pile (son accueil : une facture à valider après l'autre),
// achatsfactures/tableau (tableau de bord des factures) et achatsfactures/reglages (réglages des factures). Les données vivent dans la base de l'espace (pas dans Firebase) : `demarrer` n'écoute rien.
import { naviguer } from '../../os/router.js';
import { rendreEcran } from './ecran.js';
import { rendreExaminer } from './examiner.js';
import { rendreAppli } from './appli.js';
import { VUES_APPLI } from './logique-appli.js';
import { reglagesExportFactures, fichierFactures } from './export.js';
import { zoneSauvegardesAchats } from '../achatscommun/sauvegarde.js';
import { retenirCompteEssai } from '../achatscommun/essai.js';

// Feuille de style propre au module, ajoutée au premier affichage (index.html reste inchangé).
function ajouterFeuille() {
  if (document.querySelector('link[data-achatsfactures]')) return;
  for (const nom of ['achatsfactures', 'achatsfactures-appli']) {
    const l = document.createElement('link');
    l.rel = 'stylesheet';
    l.href = new URL(`../../../css/${nom}.css`, import.meta.url).href;
    l.dataset.achatsfactures = nom;
    document.head.append(l);
  }
}

export const actionsRapides = []; // rien à créer depuis la coque (« + Facture » est dans la barre de la liste)

/** Réglages du module : sa table dans la « Sauvegarde complète des achats » (.zip) et sa propre section d'export, repliée sous « Sauvegardes séparées ». */
export function reglages(page, ctx) {
  reglagesExportFactures(zoneSauvegardesAchats(page, { module: 'achatsfactures', table: 'Factures', fabriquer: () => fichierFactures() }, ctx));
}

let montee = null;

// Aucune donnée Firebase à écouter : tout se lit dans la base de l'espace, à l'ouverture de l'écran. A41 : le compte est retenu pour montrer (ou non) la case « fournisseur d'essai ».
export function demarrer({ compte = null } = {}) { retenirCompteEssai(compte); }

function quitter() {
  montee?.();
  montee = null;
}

export function arreter() {
  quitter();
}

export function afficher(conteneur, segs) {
  const examiner = segs[0] === 'examiner' && !!segs[1];
  const appli = VUES_APPLI.includes(segs[0]) && segs.length === 1;
  if (segs[0] !== 'liste' && !examiner && !appli) { naviguer('achatsfactures/liste', { remplacer: true }); return quitter; }
  quitter();
  ajouterFeuille();
  montee = examiner ? rendreExaminer(conteneur, decodeURIComponent(segs[1])) : appli ? rendreAppli(conteneur, segs[0]) : rendreEcran(conteneur);
  conteneur.scrollTop = 0;
  return quitter;
}

/** Pas de recherche globale pour ce module. */
export function rechercher() {
  return { groupes: [] };
}
