// ÉCRANS du module (étape 4B du temps de chargement, 05/12/2026) : tout ce qui dessine. Ce fichier est chargé à la demande par index.js (léger), au premier affichage
// d'un écran du module ou de ses réglages (js/os/ecrans-differes.js). La suite de cet en-tête décrit le module.
// Module Achats « Articles » : relier les articles des fournisseurs à ses articles internes (rapprochements, coefficients, suggestions de l'IA).
// Réservé à un seul compte (`seulJerome`, js/os/registre.js). Route : achatsarticles/liste. Lecture par js/os/acces-base.js (donnees.js), écritures par les actions métier (actions.js).
// Réglages > Achats > « Sauvegarde » : export de tous les articles (règle du 27/10/2026). Aucun autre module n'est importé (seuls le code commun des Achats et la barre de liste commune).
import { naviguer } from '../../os/router.js';
import { rendreEcran } from './ecran.js';
import { FILTRE_SUGGESTIONS } from './compteur-menu.js';
import { lireDonnees } from './donnees.js';
import { reglagesExportArticles, fichierArticles } from './export.js';
import { zoneSauvegardesAchats } from '../achatscommun/sauvegarde.js';
import { reglagesPeriodeAchats } from '../achatscommun/reglage-periode.js';

// Feuille de style propre au module, ajoutée au premier affichage (index.html reste inchangé).
function ajouterFeuille() {
  if (document.querySelector('link[data-achatsarticles]')) return;
  const l = document.createElement('link');
  l.rel = 'stylesheet';
  l.href = new URL('../../../css/achatsarticles.css', import.meta.url).href;
  l.dataset.achatsarticles = '1';
  document.head.append(l);
}

/**
 * Réglages du module : la période de comparaison des prix de l'espace (plan C8, 044 : 12 ou 24 mois) ; sa table dans la « Sauvegarde complète des achats » (.zip) et sa
 * propre section d'export, repliée sous « Sauvegardes séparées ».
 */
export function reglages(page, ctx) {
  const zone = zoneSauvegardesAchats(page, { module: 'achatsarticles', table: 'Articles', fabriquer: () => fichierArticles({ lire: () => lireDonnees() }) }, ctx);
  reglagesPeriodeAchats(page); // après la carte de sauvegarde, qui reste en haut
  reglagesExportArticles(zone, { lire: () => lireDonnees() });
}

let montee = null;
const quitter = () => { montee?.(); montee = null; };

export function afficher(conteneur, segs) {
  if (segs[0] !== 'liste') { naviguer('achatsarticles/liste', { remplacer: true }); return quitter; }
  ajouterFeuille();
  quitter();
  // A21 : liste/suggestions = filtre « Suggestions IA à valider » allumé. H5 (décision 12) : liste/<identifiant d'article> = cette seule ligne (clic sur un résultat de la recherche globale).
  const seul = segs[1] && segs[1] !== FILTRE_SUGGESTIONS ? segs[1] : null;
  montee = rendreEcran(conteneur, { filtre: seul ? null : (segs[1] ?? null), seul });
  conteneur.scrollTop = 0;
  return quitter;
}

/** Arrêt du module (index.js, `arreter`) : l'écran monté. */
export function arreterEcrans() { quitter(); }
