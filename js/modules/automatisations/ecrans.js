// ÉCRANS du module (étape 4B du temps de chargement, 05/12/2026) : tout ce qui dessine. Ce fichier est chargé à la demande par index.js (léger), au premier affichage
// d'un écran du module ou de ses réglages (js/os/ecrans-differes.js). La suite de cet en-tête décrit le module.
// Module Automatisations (chantier 14, anciennement « journal » ; ne pas confondre avec l'écran « Journal » du CRM) : historique des exécutions
// des workflows n8n, en lecture seule (automatisations/historique), et file « À valider » des propositions des workflows (automatisations/a-valider). Présent chez Jérôme (racine) et chez les clients qui l'ont activé.
import { vider } from '../../os/ui.js';
import { naviguer } from '../../os/router.js';
import { rendreHistorique } from './ecran.js';
import { rendreAValider } from './a-valider.js';
import { reglagesExportAutomatisations } from './export.js';

// Feuille de style propre au module, ajoutée au premier affichage (index.html du CRM reste inchangé).
function ajouterFeuille() {
  if (document.querySelector('link[data-automatisations]')) return;
  const l = document.createElement('link');
  l.rel = 'stylesheet';
  l.href = new URL('../../../css/automatisations.css', import.meta.url).href;
  l.dataset.automatisations = '1';
  document.head.append(l);
}

/** Réglages du module : seulement « Sauvegarde » (aucun autre réglage pour l'instant). */
export function reglages(page) {
  reglagesExportAutomatisations(page);
}

let montee = null;

function quitter() {
  montee?.quitter?.();
  montee = null;
}

export function afficher(conteneur, segs) {
  const ecran = segs[0] === 'a-valider' ? 'a-valider' : segs[0] === 'historique' ? 'historique' : null;
  if (!ecran) {
    naviguer('automatisations/historique', { remplacer: true });
    return quitter;
  }
  if (montee && montee.ecran === ecran && conteneur.firstChild) return quitter;
  ajouterFeuille();
  quitter();
  vider(conteneur);
  montee = { ecran, quitter: (ecran === 'a-valider' ? rendreAValider : rendreHistorique)(conteneur) };
  conteneur.scrollTop = 0;
  return quitter;
}

/** Arrêt du module (index.js, `arreter`) : l'écran monté. */
export function arreterEcrans() { quitter(); }
