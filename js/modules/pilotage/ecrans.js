// ÉCRANS du module (étape 4B du temps de chargement, 05/12/2026) : tout ce qui dessine. Ce fichier est chargé à la demande par index.js (léger), au premier affichage
// d'un écran du module ou de ses réglages (js/os/ecrans-differes.js). La suite de cet en-tête décrit le module.
// Module Pilotage : des graphiques (Apache ECharts) alimentés par une base de données, décrits par un réglage que Claude modifie à la demande de Jérôme.
// Un seul écran (pilotage/pilotage, puis /<onglet> si le réglage a des onglets). Aucune donnée lue ni écrite par le navigateur : tout passe par la fonction `pilotageLire` du serveur (absente chez les clients pour l'instant).
import { vider } from '../../os/ui.js';
import { naviguer } from '../../os/router.js';
import { rendreEcran } from './ecran.js';
import { reglagesExportPilotage } from './export.js';

// Feuille de style propre au module, ajoutée au premier affichage (index.html reste inchangé).
function ajouterFeuille() {
  if (document.querySelector('link[data-pilotage]')) return;
  const l = document.createElement('link');
  l.rel = 'stylesheet';
  l.href = new URL('../../../css/pilotage.css', import.meta.url).href;
  l.dataset.pilotage = '1';
  document.head.append(l);
}

/** Réglages du module : une seule section, « Sauvegarde » (export du réglage). */
export function reglages(page) {
  reglagesExportPilotage(page);
}

let montee = null;

function quitter() {
  montee?.();
  montee = null;
}

export function afficher(conteneur, segs) {
  if (segs[0] !== 'pilotage') {
    naviguer('pilotage/pilotage', { remplacer: true });
    return quitter;
  }
  ajouterFeuille();
  // Seul l'onglet change (même écran, même conteneur) : on ne remonte pas l'écran, pour rester en plein écran.
  if (montee?.monte?.()) { montee.changerOnglet(segs[1] || null); return quitter; }
  quitter();
  vider(conteneur);
  montee = rendreEcran(conteneur, { onglet: segs[1] || null }); // #/pilotage/pilotage/<onglet> : l'onglet est dans l'adresse (le routeur ne connaît pas « ? »)
  conteneur.scrollTop = 0;
  return quitter;
}

/** Arrêt du module (index.js, `arreter`) : l'écran monté. */
export function arreterEcrans() { quitter(); }
