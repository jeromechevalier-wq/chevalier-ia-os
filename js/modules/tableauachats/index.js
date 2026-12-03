// Module Achats « Tableau de bord 2 » (25/11/2026) : réservé à un seul compte (`seulJerome`, js/os/registre.js). Six onglets de graphiques et de tableaux LUS dans la base de l'espace (lecture seule, rien n'est écrit).
// Route : tableauachats/tableau. Aucune donnée dans Firebase. Réglages : une section « Sauvegarde » (export des factures lues ; 043 : et des décisions sur les hausses).
import { vider } from '../../os/ui.js';
import { naviguer } from '../../os/router.js';
import { rendreEcran } from './ecran.js';
import { reglagesExportTableauAchats, fichierSauvegarde, fichierSauvegardeDecisions, fichierSauvegardeResultats, fichierSauvegardeContestations, fichierSauvegardeResultatsContestations } from './export.js';
import { zoneSauvegardesAchats } from '../achatscommun/sauvegarde.js';
import { compterHaussesATraiter } from './donnees.js';
import { CLE_COMPTEUR_HAUSSES, FILTRE_HAUSSES } from './compteur-hausses.js';
import { CLE_COMPTEUR_NEGOCIATIONS } from '../achatscommun/periode-base.js';
import { compterNegociations } from '../achatscommun/negociations-donnees.js';
import { rendreNegociations } from './negociations.js';
import { rechercheDuLien } from './negociations-logique.js';

// Feuille de style propre au module, ajoutée au premier affichage (index.html reste inchangé).
function ajouterFeuille() {
  if (document.querySelector('link[data-tableauachats]')) return;
  const l = document.createElement('link');
  l.rel = 'stylesheet';
  l.href = new URL('../../../css/tableauachats.css', import.meta.url).href;
  l.dataset.tableauachats = '1';
  document.head.append(l);
}

export const actionsRapides = []; // rien à créer depuis l'écran

/** Réglages du module : une seule section, « Sauvegarde » (export des factures lues). */
export function reglages(page, ctx) {
  const zone = zoneSauvegardesAchats(page, { module: 'tableauachats', table: 'Tableau de bord', fabriquer: () => fichierSauvegarde() }, ctx);
  // 043 (idée 13) : 2e table du module dans la sauvegarde complète, les décisions sur les hausses (jamais en échec : sans la vue, en-têtes seuls et un message).
  zoneSauvegardesAchats(page, { module: 'tableauachats', table: 'Décisions sur les hausses', fabriquer: () => fichierSauvegardeDecisions() }, ctx);
  // Négociation des hausses (048) : 3e table du module, les résultats des négociations (tout l'historique ; jamais en échec : sans la vue, en-têtes seuls et un message).
  zoneSauvegardesAchats(page, { module: 'tableauachats', table: 'Résultats des négociations', fabriquer: () => fichierSauvegardeResultats() }, ctx);
  // Négociation des hausses, partie 2 (051) : 4e et 5e tables du module, les contestations et l'historique de leurs résultats (jamais en échec : sans la vue, en-têtes seuls et un message).
  zoneSauvegardesAchats(page, { module: 'tableauachats', table: 'Contestations', fabriquer: () => fichierSauvegardeContestations() }, ctx);
  zoneSauvegardesAchats(page, { module: 'tableauachats', table: 'Résultats des contestations', fabriquer: () => fichierSauvegardeResultatsContestations() }, ctx);
  reglagesExportTableauAchats(zone);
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

export function afficher(conteneur, segs) {
  // Décision de Jérôme du 02/12/2026 : la fiche d'appel imprimable est retirée. Un ancien lien tableauachats/appel/<fournisseur> tombe sur « Prix et hausses » (jamais une page vide).
  if (segs[0] === 'appel') {
    quitter();
    naviguer('tableauachats/tableau/hausses', { remplacer: true });
    return quitter;
  }
  // Négociation des hausses : l'écran « Négociations » (entrée du menu des Achats) ; il n'est pas dans les onglets du Tableau de bord.
  if (segs[0] === 'negociations') {
    quitter();
    vider(conteneur);
    ajouterFeuille();
    montee = rendreNegociations(conteneur, { recherche: rechercheDuLien(segs) });
    conteneur.scrollTop = 0;
    return quitter;
  }
  if (segs[0] !== 'tableau') {
    naviguer('tableauachats/tableau', { remplacer: true });
    return quitter;
  }
  quitter();
  vider(conteneur);
  ajouterFeuille();
  // A21 et plan C8 : tableau/hausses = onglet « Prix et hausses » avec la pastille « À traiter » allumée.
  montee = rendreEcran(conteneur, { hausses: segs[1] === FILTRE_HAUSSES });
  conteneur.scrollTop = 0;
  return quitter;
}

/** Compteur du menu par métiers (A21, plan C8) : nombre de hausses à traiter, compté par la base. Une erreur de lecture est levée (la coque n'affiche rien). */
export async function lireCompteurMenu(cle) {
  if (cle === CLE_COMPTEUR_NEGOCIATIONS) return compterNegociations(); // « Négociations » : compté par la base, null si la vue n'existe pas encore (jamais un faux 0)
  if (cle !== CLE_COMPTEUR_HAUSSES) return null;
  return compterHaussesATraiter();
}

/** Pas de recherche globale pour ce module. */
export function rechercher() {
  return { groupes: [] };
}
