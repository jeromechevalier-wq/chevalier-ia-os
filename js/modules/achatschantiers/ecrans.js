// ÉCRANS du module (étape 4B du temps de chargement, 05/12/2026) : tout ce qui dessine. Ce fichier est chargé à la demande par index.js (léger), au premier affichage
// d'un écran du module ou de ses réglages (js/os/ecrans-differes.js). La suite de cet en-tête décrit le module.
// Module Achats « Chantiers » (24/11/2026, PR 6) : réservé à un seul compte (`seulJerome`, js/os/registre.js). Liste et Kanban des chantiers lus dans la base de l'espace,
// fenêtre d'un chantier (budget, accepté, en attente, part du budget), création, modification, archivage et réouverture (par les actions métier), favoris, export.
// Routes : achatschantiers/liste, achatschantiers/liste/<id> (ce seul chantier, ouvert depuis une petite maison du village de l'accueil) et achatschantiers/chantier/<id> (la fiche du chantier,
// sous-onglet fixe de l'onglet d'un chantier : onglets à deux niveaux, 05/12/2026). Les données vivent dans la base de l'espace (pas dans Firebase) : `demarrer` n'écoute rien.
import { naviguer } from '../../os/router.js';
import { MODE_EMULATEURS } from '../../os/firebase.js';
import { rendreEcran } from './ecran.js';
import { memoireChantiers } from './memoire.js';
import { noterCompte } from '../achatscommun/compte-lecteur.js';
import { rendreFicheChantier } from './fiche-chantier.js';
import { reglagesExportChantiers, fichierChantiers } from './export.js';
import { zoneSauvegardesAchats } from '../achatscommun/sauvegarde.js';

// Feuille de style propre au module, ajoutée au premier affichage (index.html reste inchangé).
function ajouterFeuille() {
  if (document.querySelector('link[data-achatschantiers]')) return;
  const l = document.createElement('link');
  l.rel = 'stylesheet';
  l.href = new URL('../../../css/achatschantiers.css', import.meta.url).href;
  l.dataset.achatschantiers = '1';
  document.head.append(l);
  // La fiche du chantier est la fiche commune des Achats (mise en page af-… et ff-… dans css/achatsfactures-appli.css), chargée ici aussi, avec la marque de CE module.
  const f = document.createElement('link');
  f.rel = 'stylesheet';
  f.href = new URL('../../../css/achatsfactures-appli.css', import.meta.url).href;
  f.dataset.achatschantiersFiche = '1';
  document.head.append(f);
}

/** Réglages du module : sa table dans la « Sauvegarde complète des achats » (.zip) et sa propre section d'export, repliée sous « Sauvegardes séparées ». */
export function reglages(page, ctx) {
  reglagesExportChantiers(zoneSauvegardesAchats(page, { module: 'achatschantiers', table: 'Chantiers', fabriquer: () => fichierChantiers() }, ctx));
}

let montee = null;

function quitter() {
  montee?.();
  montee = null;
}

export function afficher(conteneur, segs, ctx = {}) {
  noterCompte(ctx?.compte); // un compte lecteur ne voit ni « + Chantier » ni « Modifier »
  // Crochet de test (émulateurs seulement, comme window.__fournisseursAncienne) : `window.__chantiersAncienne = true` rejoue l'ANCIENNE façon (un clic de ligne ouvre la fenêtre « Modifier ») pour ses tests.
  const poste = MODE_EMULATEURS && window.__chantiersAncienne === true ? null : (ctx?.poste ?? null);
  // La fiche d'un chantier : achatschantiers/chantier/<id> (un identifiant, rien d'autre ; plus long ou segment vide = adresse inconnue : la liste).
  if (segs[0] === 'chantier' && segs.length === 2 && segs[1] !== '') {
    quitter();
    ajouterFeuille();
    montee = rendreFicheChantier(conteneur, { chantierId: segs[1], poste });
    conteneur.scrollTop = 0;
    return quitter;
  }
  if (segs[0] !== 'liste') { naviguer('achatschantiers/liste', { remplacer: true }); return quitter; }
  quitter();
  ajouterFeuille();
  montee = rendreEcran(conteneur, { seul: segs[1] ?? null, poste });
  conteneur.scrollTop = 0;
  return quitter;
}

/** Arrêt du module (index.js, `arreter`) : l'écran monté. */
export function arreterEcrans() { quitter(); memoireChantiers.vider(); } // PERF1 · P1 : la mémoire des onglets est vidée (déconnexion, changement d'espace)
