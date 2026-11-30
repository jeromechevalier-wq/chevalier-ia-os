// Module Achats « Tableau de bord 2 » (25/11/2026) : réservé à un seul compte (`seulJerome`, js/os/registre.js). Six onglets de graphiques et de tableaux LUS dans la base de l'espace (lecture seule, rien n'est écrit).
// Route : tableauachats/tableau. Aucune donnée dans Firebase. Réglages : une section « Sauvegarde » (export des factures lues ; 043 : et des décisions sur les hausses).
import { vider } from '../../os/ui.js';
import { naviguer } from '../../os/router.js';
import { rendreEcran } from './ecran.js';
import { reglagesExportTableauAchats, fichierSauvegarde, fichierSauvegardeDecisions } from './export.js';
import { zoneSauvegardesAchats } from '../achatscommun/sauvegarde.js';
import { lirePrix } from './donnees.js';
import { CLE_COMPTEUR_HAUSSES, FILTRE_HAUSSES, compteurHausses, lirePrixPourMenu } from './hausses-nouvelles.js';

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

export function afficher(conteneur, segs, { compte = null } = {}) {
  if (segs[0] !== 'tableau') {
    naviguer('tableauachats/tableau', { remplacer: true });
    return quitter;
  }
  quitter();
  vider(conteneur);
  ajouterFeuille();
  // A21 : tableau/hausses = onglet « Prix et hausses » avec « Hausses seulement » coché ; le compte sert à retenir la date de visite (compteur du menu).
  montee = rendreEcran(conteneur, { hausses: segs[1] === FILTRE_HAUSSES, uid: compte?.uid ?? null });
  conteneur.scrollTop = 0;
  return quitter;
}

/** Compteur du menu par métiers (A21) : nouvelles hausses depuis la dernière visite de ce compte, ou null (lecture incomplète). Une erreur de lecture est levée. */
export async function lireCompteurMenu(cle, { compte = null } = {}) {
  if (cle !== CLE_COMPTEUR_HAUSSES) return null;
  return compteurHausses(await lirePrixPourMenu(lirePrix), compte?.uid ?? null); // lecture reprise par l'écran s'il s'ouvre dans la minute
}

/** Pas de recherche globale pour ce module. */
export function rechercher() {
  return { groupes: [] };
}
