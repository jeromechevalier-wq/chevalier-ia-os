// Feuille de style propre au module Trésorerie, ajoutée au premier affichage (index.html reste inchangé). Rangée ici pour que l'écran ET la section « Sauvegarde » des Réglages s'en servent.
// La feuille commune façon Excel (css/feuille-excel.css, 15/12/2026) est chargée AVANT : css/tresorerie.css précise ensuite le dessin des cases (états, étiquettes, mentions).
import { ajouterFeuilleExcel } from '../../os/feuille-excel.js';
import { ajouterFeuilleCaseFiche } from '../../os/case-fiche/case-fiche.js';

export function ajouterFeuille() {
  ajouterFeuilleExcel();
  ajouterFeuilleCaseFiche();
  if (document.querySelector('link[data-tresorerie]')) return;
  const l = document.createElement('link');
  l.rel = 'stylesheet';
  l.href = new URL('../../../css/tresorerie.css', import.meta.url).href;
  l.dataset.tresorerie = 'tresorerie';
  document.head.append(l);
}
