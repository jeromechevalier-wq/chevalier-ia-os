// Feuille de style propre au module Trésorerie, ajoutée au premier affichage (index.html reste inchangé). Rangée ici pour que l'écran ET la section « Sauvegarde » des Réglages s'en servent.
export function ajouterFeuille() {
  if (document.querySelector('link[data-tresorerie]')) return;
  const l = document.createElement('link');
  l.rel = 'stylesheet';
  l.href = new URL('../../../css/tresorerie.css', import.meta.url).href;
  l.dataset.tresorerie = 'tresorerie';
  document.head.append(l);
}
