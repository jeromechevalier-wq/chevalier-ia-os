// ÉCRANS du module Prévisionnel (PR 6) : tout ce qui dessine. Chargé à la demande par index.js (léger), au premier affichage de l'écran (js/os/ecrans-differes.js).
// Module d'UN SEUL client (`seulJerome` et `surReglage`, js/os/registre.js) : monté seulement si le champ `modules` de la maison le liste. Les données vivent dans la base de l'espace
// (pas dans Firebase) : `demarrer` n'écoute rien. La personne est contrôlée par le serveur à chaque appel : un compte non listé voit « Cet écran est réservé aux personnes autorisées. ».
import { naviguer } from '../../os/router.js';
import { clientBase } from '../../os/acces-base.js';
import { rendreTableau } from './ecran-tableau.js';
import { creerDonnees } from './donnees.js';
import { reglagesExportPrevisionnel } from './export.js';
import { ROUTE_TABLEAU } from './logique.js';
import { ajouterFeuilleExcel } from '../../os/feuille-excel.js';

// Feuilles de style ajoutées au premier affichage (index.html reste inchangé) : le cadre repliable du commun (`cadre-suspects`, css/achatsfournisseurs.css) et celle du module.
// La feuille commune façon Excel (css/feuille-excel.css, PR C du 15/12/2026) est chargée AVANT : css/previsionnel.css garde ensuite l'aspect du tableau du Prévisionnel.
export function ajouterFeuille() {
  ajouterFeuilleExcel();
  if (document.querySelector('link[data-previsionnel]')) return;
  for (const nom of ['achatsfournisseurs', 'achatsfactures', 'previsionnel']) {   // « achatsfactures » : les styles du lecteur de PDF (.pdf-*), partagés avec le Courrier
    const l = document.createElement('link');
    l.rel = 'stylesheet';
    l.href = new URL(`../../../css/${nom}.css`, import.meta.url).href;
    l.dataset.previsionnel = nom;
    document.head.append(l);
  }
}

let montee = null;

function quitter() {
  montee?.();
  montee = null;
}

export function afficher(conteneur, segs) {
  if (segs[0] !== 'tableau' || segs.length !== 1) { naviguer(ROUTE_TABLEAU, { remplacer: true }); return quitter; }
  quitter();
  ajouterFeuille();
  montee = rendreTableau(conteneur, { donnees: creerDonnees({ client: clientBase }) });
  conteneur.scrollTop = 0;
  return quitter;
}

/** Arrêt du module (index.js, `arreter`) : l'écran monté. */
export function arreterEcrans() { quitter(); }

/** Réglages du module (PR 7) : une seule section, « Sauvegarde » (le zip de toutes les données et du dernier fichier Excel rempli). */
export function reglages(page) {
  reglagesExportPrevisionnel(page);
}
