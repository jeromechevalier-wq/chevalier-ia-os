// ÉCRANS du module (étape 4B du temps de chargement, 05/12/2026) : tout ce qui dessine. Ce fichier est chargé à la demande par index.js (léger), au premier affichage
// d'un écran du module ou de ses réglages (js/os/ecrans-differes.js). La suite de cet en-tête décrit le module.
// Module Achats « Articles » : relier les articles des fournisseurs à ses articles internes (rapprochements, coefficients, suggestions de l'IA).
// Réservé à un seul compte (`seulJerome`, js/os/registre.js). Routes : achatsarticles/liste, achatsarticles/article/<id> (la fiche d'un article interne, onglets à deux niveaux), achatsarticles/lu/<id>/<article du fournisseur> achatsarticles/seul/<article du fournisseur> (jamais rapproché) et achatsarticles/rapprochement/[<id>/]<jeton> (le sous-onglet « Rapprochement »). Lecture par js/os/acces-base.js (donnees.js), écritures par les actions métier (actions.js).
// Réglages > Achats > « Sauvegarde » : export de tous les articles (règle du 27/10/2026). Aucun autre module n'est importé (seuls le code commun des Achats et la barre de liste commune).
import { naviguer, requeteCourante } from '../../os/router.js';
import { MODE_EMULATEURS } from '../../os/firebase.js';
import { rendreEcran } from './ecran.js';
import { rendreFicheArticle, rendreArticleLu, rendreArticleSeul } from './fiche-article.js';
import { rendreRapprochement } from './rapprochement.js';
import { FILTRE_SUGGESTIONS } from './compteur-menu.js';
import { lireDonnees } from './donnees.js';
import { reglagesExportArticles, fichierArticles } from './export.js';
import { zoneSauvegardesAchats } from '../achatscommun/sauvegarde.js';
import { reglagesPeriodeAchats } from '../achatscommun/reglage-periode.js';
import { adresseNegociationsFournisseur } from '../achatscommun/onglet-fournisseur-liens.js';
import { memoireArticles } from './memoire.js';
import { noterCompte } from '../achatscommun/compte-lecteur.js';

// Feuille de style propre au module, ajoutée au premier affichage (index.html reste inchangé).
function ajouterFeuille() {
  if (document.querySelector('link[data-achatsarticles]')) return;
  const l = document.createElement('link');
  l.rel = 'stylesheet';
  l.href = new URL('../../../css/achatsarticles.css', import.meta.url).href;
  l.dataset.achatsarticles = '1';
  document.head.append(l);
}

/**
 * Réglages du module : la période de comparaison des prix de l'espace (plan C8, 044 : 12 ou 24 mois) ; sa table dans la « Sauvegarde complète des achats » (.zip) et sa
 * propre section d'export, repliée sous « Sauvegardes séparées ».
 */
export function reglages(page, ctx) {
  const zone = zoneSauvegardesAchats(page, { module: 'achatsarticles', table: 'Articles', fabriquer: () => fichierArticles({ lire: () => lireDonnees(undefined, { garderHorsArticles: true }) }) }, ctx);
  reglagesPeriodeAchats(page); // après la carte de sauvegarde, qui reste en haut
  reglagesExportArticles(zone, { lire: () => lireDonnees(undefined, { garderHorsArticles: true }) });
}

let montee = null;
const quitter = () => { montee?.(); montee = null; };

/** Feuille de style de la fiche : la mise en page commune des fiches des Achats (af-… et ff-…), avec la marque de CE module. */
function ajouterFeuilleFiche() {
  if (document.querySelector('link[data-achatsarticles-fiche]')) return;
  const f = document.createElement('link');
  f.rel = 'stylesheet';
  f.href = new URL('../../../css/achatsfactures-appli.css', import.meta.url).href;
  f.dataset.achatsarticlesFiche = '1';
  document.head.append(f);
}

export function afficher(conteneur, segs, ctx = {}) {
  noterCompte(ctx?.compte); // la fiche d'un article (décision sur le prix) cache ses boutons à un compte lecteur
  // Crochet de test (émulateurs seulement, comme window.__chantiersAncienne) : `window.__articlesAncienne = true` rejoue l'ANCIENNE façon (un clic de ligne ouvre la fenêtre « Groupe ») pour ses tests.
  // Le crochet ne coupe QUE la décision du clic de ligne (ongletArticle:false) : `poste` reste donné, la liste garde son état (recherche, filtres, tri, défilement) comme en production.
  const ongletArticle = !(MODE_EMULATEURS && window.__articlesAncienne === true);
  const poste = ctx?.poste ?? null;
  // Même crochet pour le rang 4 : `window.__rapprochementAncien = true` rejoue l'ANCIENNE façon (« Rapprocher ces N articles » ouvre la fenêtre « Association »). Il ne coupe QUE la décision du clic.
  const ongletRapprochement = !(MODE_EMULATEURS && (window.__rapprochementAncien === true || window.__articlesAncienne === true)); // « l'ancienne façon » des articles rejoue aussi la fenêtre pour un rapprochement
  // Un rapprochement d'articles : achatsarticles/rapprochement/<jeton> (« Nouvel article », sous-onglet fixe « Rapprochement ») ou achatsarticles/rapprochement/<article interne>/<jeton> (sous-onglet de l'onglet de l'article).
  if (segs[0] === 'rapprochement' && (segs.length === 2 || segs.length === 3) && segs.slice(1).every((s) => s !== '')) {
    quitter();
    ajouterFeuille(); ajouterFeuilleFiche();
    const [refId, jeton] = segs.length === 3 ? [segs[1], segs[2]] : [null, segs[1]];
    montee = rendreRapprochement(conteneur, { refId, jeton, poste });
    conteneur.scrollTop = 0;
    return quitter;
  }
  // La fiche d'un article interne : achatsarticles/article/<id> ; un article lu : achatsarticles/lu/<article interne>/<article du fournisseur> (plus long ou segment vide = adresse inconnue : la liste).
  if (segs[0] === 'article' && segs.length === 2 && segs[1] !== '') {
    quitter();
    ajouterFeuille(); ajouterFeuilleFiche();
    montee = rendreFicheArticle(conteneur, { refId: segs[1], poste });
    conteneur.scrollTop = 0;
    return quitter;
  }
  if (segs[0] === 'lu' && segs.length === 3 && segs[1] !== '' && segs[2] !== '') {
    quitter();
    ajouterFeuille(); ajouterFeuilleFiche();
    montee = rendreArticleLu(conteneur, { refId: segs[1], articleId: segs[2], poste });
    conteneur.scrollTop = 0;
    return quitter;
  }
  // Un article jamais rapproché : achatsarticles/seul/<article du fournisseur>.
  if (segs[0] === 'seul' && segs.length === 2 && segs[1] !== '') {
    quitter();
    ajouterFeuille(); ajouterFeuilleFiche();
    montee = rendreArticleSeul(conteneur, { articleId: segs[1], poste });
    conteneur.scrollTop = 0;
    return quitter;
  }
  if (segs[0] !== 'liste') { naviguer('achatsarticles/liste', { remplacer: true }); return quitter; }
  // N5 (11/12/2026) : la vue « Négociations » des Articles est retirée ; un signet `liste/negociations` ouvre la liste des négociations (Kanban), `liste/negociations/<fournisseur>` la fiche de ce fournisseur.
  if (segs[1] === 'negociations') {
    naviguer(segs[2] ? adresseNegociationsFournisseur(segs.slice(2).join('/')) : 'achatsfournisseurs/liste/negociations', { remplacer: true }); // 20/12/2026 : les négociations de ce fournisseur (plus sa fiche)
    return quitter;
  }
  ajouterFeuille();
  quitter();
  // A21 : liste/suggestions = filtre « Suggestions IA à valider » allumé. H5 (décision 12) : liste/<identifiant d'article> = cette seule ligne (clic sur un résultat de la recherche globale).
  // `liste/groupe/<article interne>` (« Gérer les articles du groupe » de la fiche d'un article, ex-« Modifier ») : la liste s'ouvre avec la fenêtre « Groupe » de cet article, puis redevient `liste`.
  const groupe = segs[1] === 'groupe' && segs.length === 3 && segs[2] !== '' ? segs[2] : null;
  const seul = !groupe && segs[1] && segs[1] !== FILTRE_SUGGESTIONS && segs[1] !== 'groupe' ? segs[1] : null;
  montee = rendreEcran(conteneur, { filtre: seul || groupe ? null : (segs[1] ?? null), seul, poste, ouvrirGroupe: groupe, ongletArticle, ongletRapprochement, requete: segs.length === 1 ? requeteCourante() : '' });
  conteneur.scrollTop = 0;
  return quitter;
}

/** Arrêt du module (index.js, `arreter` : déconnexion, changement d'espace) : l'écran monté, et la mémoire des onglets (PERF1 · P1) est vidée. */
export function arreterEcrans() { quitter(); memoireArticles.vider(); }
