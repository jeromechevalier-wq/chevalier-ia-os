// Module « Devis 0.2.0 » (identifiant interne `devisbase`, PR 3a, 28/11/2026) : le catalogue de vente lu dans la base de l'espace (Cloud SQL) par la fonction devisBase.
// Déclaration : js/os/registre.js (`seulJerome`, `surReglage`, `incompatibles`) ; il ne s'allume que par le champ `modules` d'une maison, jamais avec Devis 0.1.0.
// Route : devisbase/catalogue (lecture seule en 3a). Les données vivent dans la base de l'espace (pas dans Firebase) : `demarrer` n'écoute rien ; le direct suit l'écran.
import { naviguer } from '../../os/router.js';
import { rendreEcran } from './ecran.js';
import { reglagesExportDevisBase } from './export.js';

// Feuille de style propre au module, ajoutée au premier affichage (index.html reste inchangé).
function ajouterFeuille() {
  if (document.querySelector('link[data-devisbase]')) return;
  const l = document.createElement('link');
  l.rel = 'stylesheet';
  l.href = new URL('../../../css/devisbase.css', import.meta.url).href;
  l.dataset.devisbase = '1';
  document.head.append(l);
}

export const actionsRapides = []; // rien à créer en 3a (lecture seule)

/** Réglages du module : la section « Sauvegarde du catalogue ». */
export function reglages(page) {
  reglagesExportDevisBase(page);
}

let montee = null;

export function demarrer() { /* aucune donnée Firebase à écouter au démarrage : le catalogue se lit à l'ouverture de l'écran */ }

function quitter() {
  montee?.();
  montee = null;
}

export function arreter() {
  quitter();
}

export function afficher(conteneur, segs) {
  if (segs[0] !== 'catalogue') { naviguer('devisbase/catalogue', { remplacer: true }); return quitter; }
  quitter();
  ajouterFeuille();
  montee = rendreEcran(conteneur);
  conteneur.scrollTop = 0;
  return quitter;
}

/** Pas de recherche globale pour ce module. */
export function rechercher() {
  return { groupes: [] };
}
