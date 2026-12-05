// ÉCRANS du module (étape 4B du temps de chargement, 05/12/2026) : tout ce qui dessine. Ce fichier est chargé à la demande par index.js (léger), au premier affichage
// d'un écran du module ou de ses réglages (js/os/ecrans-differes.js). La suite de cet en-tête décrit le module.
// Module Maintenance (id technique « tableaudebord ») : UN SEUL écran (saisie d'une date ou d'une valeur par la fonction du serveur, bloc replié « Historique des saisies »),
// état des indicateurs de surveillance (clés, sauvegardes, plus tard finances, stocks).
// Routes servies : tableaudebord/general, technique, finance, stocks, historique : elles ouvrent toutes le même écran (signets, liens existants) et descendent au bloc concerné. Présent à la racine et chez les clients qui l'ont activé ; les données se lisent sous le chemin de base de la coque.
import { vider } from '../../os/ui.js';
import { naviguer } from '../../os/router.js';
import { rendreTableau } from './ecran.js';
import { reglagesExportMaintenance } from './export.js';

const ECRANS = ['general', 'technique', 'finance', 'stocks', 'historique'];

// Feuille de style propre au module, ajoutée au premier affichage (index.html reste inchangé).
function ajouterFeuille() {
  if (document.querySelector('link[data-tableaudebord]')) return;
  const l = document.createElement('link');
  l.rel = 'stylesheet';
  l.href = new URL('../../../css/tableaudebord.css', import.meta.url).href;
  l.dataset.tableaudebord = '1';
  document.head.append(l);
}

/** Réglages du module : seulement « Sauvegarde » (aucun autre réglage pour l'instant). */
export function reglages(page) {
  reglagesExportMaintenance(page);
}

let montee = null;
let ecranMonte = '';

function quitter() {
  montee?.quitter?.();
  montee = null;
  ecranMonte = '';
}

export function afficher(conteneur, segs) {
  const ecran = segs[0];
  if (!ECRANS.includes(ecran)) {
    naviguer('tableaudebord/general', { remplacer: true });
    return quitter;
  }
  if (montee && conteneur.firstChild) { // déjà monté : un seul écran, on change seulement de bloc
    ecranMonte = ecran;
    montee.quitter.aller?.(ecran);
    return quitter;
  }
  ajouterFeuille();
  quitter();
  vider(conteneur);
  montee = { quitter: rendreTableau(conteneur, ecran) };
  ecranMonte = ecran;
  conteneur.scrollTop = 0;
  return quitter;
}

/** Arrêt du module (index.js, `arreter`) : l'écran monté. */
export function arreterEcrans() { quitter(); }
