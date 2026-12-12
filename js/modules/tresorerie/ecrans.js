// ÉCRANS du module Trésorerie (PR 3) : tout ce qui dessine. Chargé à la demande par index.js (léger), au premier affichage de l'écran (js/os/ecrans-differes.js).
// Module d'UN SEUL client (`seulJerome` et `surReglage`, js/os/registre.js) : monté seulement si le champ `modules` de la maison le liste, et seulement pour les comptes qui ont le droit
// (js/os/comptes-maison.js). Les données vivent dans la base de l'espace (pas dans Firebase) : `demarrer` n'écoute rien. Lecture seule dans cette version.
import { naviguer } from '../../os/router.js';
import { clientBase } from '../../os/acces-base.js';
import { rendreTableau } from './ecran-tableau.js';
import { rendreSocietes } from './ecran-societes.js';
import { rendreRepetitions } from './ecran-repetitions.js';
import { creerDonnees } from './donnees.js';
import { ROUTE_TABLEAU } from './logique.js';

// Feuille de style propre au module, ajoutée au premier affichage (index.html reste inchangé).
export function ajouterFeuille() {
  if (document.querySelector('link[data-tresorerie]')) return;
  const l = document.createElement('link');
  l.rel = 'stylesheet';
  l.href = new URL('../../../css/tresorerie.css', import.meta.url).href;
  l.dataset.tresorerie = 'tresorerie';
  document.head.append(l);
}

let montee = null;

function quitter() {
  montee?.();
  montee = null;
}

export function afficher(conteneur, segs) {
  const rendus = { tableau: rendreTableau, societes: rendreSocietes, repetitions: rendreRepetitions };
  if (segs.length !== 1 || !Object.hasOwn(rendus, segs[0])) { naviguer(ROUTE_TABLEAU, { remplacer: true }); return quitter; }
  quitter();
  ajouterFeuille();
  montee = rendus[segs[0]](conteneur, { donnees: creerDonnees({ client: clientBase }) });
  conteneur.scrollTop = 0;
  return quitter;
}

/** Arrêt du module (index.js, `arreter`) : l'écran monté. */
export function arreterEcrans() { quitter(); }
