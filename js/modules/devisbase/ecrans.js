// ÉCRANS du module (étape 4B du temps de chargement, 05/12/2026) : tout ce qui dessine. Ce fichier est chargé à la demande par index.js (léger), au premier affichage
// d'un écran du module ou de ses réglages (js/os/ecrans-differes.js). La suite de cet en-tête décrit le module.
// Module « Devis 0.2.0 » (identifiant interne `devisbase`, PR 3a, 28/11/2026) : le catalogue de vente lu dans la base de l'espace (Cloud SQL) par la fonction devisBase.
// Déclaration : js/os/registre.js (`seulJerome`, `surReglage`, `incompatibles`) ; il ne s'allume que par le champ `modules` d'une maison, jamais avec Devis 0.1.0.
// Route : devisbase/catalogue (lecture seule en 3a ; familles écrites dans Réglages en 3b-1). Les données vivent dans la base de l'espace (pas dans Firebase) : `demarrer` n'écoute rien ; le direct suit l'écran.
import { naviguer } from '../../os/router.js';
import { rendreEcran } from './ecran.js';
import { creerArticleCatalogue } from './creations.js';
import { reglagesExportDevisBase } from './export.js';
import { reglagesFamillesDevisBase } from './reglages-familles.js';

// Feuille de style propre au module, ajoutée au premier affichage (index.html reste inchangé).
function ajouterFeuille() {
  if (document.querySelector('link[data-devisbase]')) return;
  const l = document.createElement('link');
  l.rel = 'stylesheet';
  l.href = new URL('../../../css/devisbase.css', import.meta.url).href;
  l.dataset.devisbase = '1';
  document.head.append(l);
}

/** Réglages du module : « Familles d'articles » (PR 3b-1) puis « Sauvegarde du catalogue ». Rend la fonction qui arrête la section des familles (direct). */
export function reglages(page) {
  ajouterFeuille();
  const arret = reglagesFamillesDevisBase(page);
  reglagesExportDevisBase(page);
  return arret;
}

/** « + Nouveau › Article » (index.js) : la fiche « nouvel article », là où l'on est. */
export function creerArticle() {
  ajouterFeuille();
  return creerArticleCatalogue();
}

let montee = null;

function quitter() {
  montee?.();
  montee = null;
}

export function afficher(conteneur, segs) {
  if (segs[0] !== 'catalogue') { naviguer('devisbase/catalogue', { remplacer: true }); return quitter; }
  quitter();
  ajouterFeuille();
  montee = rendreEcran(conteneur);
  conteneur.scrollTop = 0;
  return quitter;
}

/** Arrêt du module (index.js, `arreter`) : l'écran monté. */
export function arreterEcrans() { quitter(); }
