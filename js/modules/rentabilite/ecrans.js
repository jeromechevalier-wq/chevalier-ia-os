// ÉCRANS du module « Rentabilité chantier » : ce fichier est chargé à la demande par index.js (js/os/ecrans-differes.js), au premier affichage.
// Un seul écran : rentabilite/chantier/<identifiant> (la fiche d'un chantier). La liste des chantiers n'existe pas encore : une adresse sans identifiant dit « chantier introuvable ».
import { rendreFiche } from './fiche.js';
import { noterCompte } from '../achatscommun/compte-lecteur.js';

// Feuille de style propre au module, ajoutée au premier affichage (index.html reste inchangé).
function ajouterFeuille() {
  if (document.querySelector('link[data-rentabilite]')) return;
  const l = document.createElement('link');
  l.rel = 'stylesheet';
  l.href = new URL('../../../css/rentabilite.css', import.meta.url).href;
  l.dataset.rentabilite = '1';
  document.head.append(l);
}

let montee = null;

function quitter() {
  montee?.();
  montee = null;
}

export function afficher(conteneur, segs, ctx = {}) {
  quitter();
  ajouterFeuille();
  noterCompte(ctx?.compte); // un compte lecteur ne voit pas le bouton du vendu
  montee = rendreFiche(conteneur, { chantierId: segs[0] === 'chantier' && segs.length === 2 ? segs[1] : '' });
  conteneur.scrollTop = 0;
  return quitter;
}

/** Arrêt du module (index.js, `arreter`) : l'écran monté. */
export function arreterEcrans() { quitter(); }
