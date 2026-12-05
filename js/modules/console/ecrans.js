// ÉCRANS du module (étape 4B du temps de chargement, 05/12/2026) : tout ce qui dessine. Ce fichier est chargé à la demande par index.js (léger), au premier affichage
// d'un écran du module ou de ses réglages (js/os/ecrans-differes.js). La suite de cet en-tête décrit le module.
// Module Console (phase 0) : outil d'exploitation, RÉSERVÉ à Jérôme (CLAUDE.md, docs/console.md). Routes : console/vue, console/filet, console/conformite (28/11/2026).
// Chez Jérôme, les données sont à la racine de la base (console_filet). Le module n'est monté que pour son compte (js/main.js) ; le serveur recontrôle l'identité.
import { vider } from '../../os/ui.js';
import { naviguer } from '../../os/router.js';
import { rendreVue, rendreFilet, rendreConformite } from './ecran.js';
import { reglagesExportConsole } from './export.js';

/** Réglages du module : une seule section, « Sauvegarde » (export des données). */
export function reglages(page) {
  reglagesExportConsole(page);
}

let montee = null;

function quitter() {
  montee?.();
  montee = null;
}

export function afficher(conteneur, segs) {
  const ecran = segs[0];
  if (ecran !== 'vue' && ecran !== 'filet' && ecran !== 'conformite') {
    naviguer('console/vue', { remplacer: true });
    return quitter;
  }
  quitter();
  vider(conteneur);
  montee = (ecran === 'vue' ? rendreVue : ecran === 'conformite' ? rendreConformite : rendreFilet)(conteneur, segs.slice(1));
  conteneur.scrollTop = 0;
  return quitter;
}

/** Arrêt du module (index.js, `arreter`) : l'écran monté. */
export function arreterEcrans() { quitter(); }
