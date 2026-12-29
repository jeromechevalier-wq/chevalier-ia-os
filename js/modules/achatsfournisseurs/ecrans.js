// ÉCRANS du module (étape 4B du temps de chargement, 05/12/2026) : tout ce qui dessine. Ce fichier est chargé à la demande par index.js (léger), au premier affichage
// d'un écran du module ou de ses réglages (js/os/ecrans-differes.js). La suite de cet en-tête décrit le module.
// Module Achats « Fournisseurs » (24/11/2026) : réservé à un seul compte (`seulJerome`, js/os/registre.js). Les fournisseurs et leurs IBAN sont LUS dans la base de l'espace ;
// confirmer ou révoquer un IBAN passe par les actions métier (ticket à usage unique). Routes : achatsfournisseurs/liste, et achatsfournisseurs/liste/<identifiant> pour la fiche d'un fournisseur (A67). Aucune donnée dans Firebase.
import { vider } from '../../os/ui.js';
import { naviguer, remplacerAdresse, requeteCourante } from '../../os/router.js';
import { MODE_EMULATEURS } from '../../os/firebase.js';
import { rendreEcran, lireAdresseFournisseurs, ROUTE_LISTE, ROUTE_NEGOCIATIONS } from './ecran.js';
import { ongletsPossibles } from '../achatscommun/onglets-possibles.js';
import { memoireFournisseurs } from './memoire.js';
import { reglagesExportFournisseurs, fichierFournisseurs, fichierDetailNegociations } from './export.js';
export { creerFournisseur } from './nouveau-fournisseur-geste.js'; // « + Nouveau › Fournisseur » (index.js)
import { sectionFournisseursTest } from '../achatscommun/fournisseurs-test-reglage.js';
import { donneesFiche } from './donnees.js';
import { zoneSauvegardesAchats } from '../achatscommun/sauvegarde.js';
import { noterCompte } from '../achatscommun/compte-lecteur.js';
import { posteDeFournisseur } from '../achatscommun/onglet-fournisseur-liens.js';
import { etatDeRequete, requeteDeEtat } from './adresse-etat.js';

// Feuille de style propre au module, ajoutée au premier affichage (index.html reste inchangé).
// A53 (29/11/2026) : la fiche d'un fournisseur est LA fiche commune des Achats ; sa mise en page (classes af-…) est dans css/achatsfactures-appli.css, chargée ici aussi
// (avec la marque de CE module : l'écran Factures garde son propre chargement).
function ajouterFeuille() {
  if (document.querySelector('link[data-achatsfournisseurs]')) return;
  for (const [nom, marque] of [['achatsfactures-appli', 'fiche'], ['achatsfournisseurs', '1']]) {
    const l = document.createElement('link');
    l.rel = 'stylesheet';
    l.href = new URL(`../../../css/${nom}.css`, import.meta.url).href;
    l.dataset.achatsfournisseurs = marque;
    document.head.append(l);
  }
}

/** Réglages du module : sa table dans la « Sauvegarde complète des achats » (.zip) et sa propre section d'export, repliée sous « Sauvegardes séparées ». */
export function reglages(page, ctx) {
  const zone = zoneSauvegardesAchats(page, { module: 'achatsfournisseurs', table: 'Fournisseurs', fabriquer: () => fichierFournisseurs() }, ctx);
  zoneSauvegardesAchats(page, { module: 'achatsfournisseurs', table: 'Détail des négociations', fabriquer: () => fichierDetailNegociations() }, ctx);
  reglagesExportFournisseurs(zone);
}

/** Réglages › Mes tests : les fournisseurs de test (porte existante `modifier_fournisseur`, par les données de la fiche). */
export function reglagesTests(zone, ctx = {}) {
  return sectionFournisseursTest(zone, { compte: ctx.compte, vivant: ctx.vivant, donnees: donneesFiche });
}

let montee = null;

function quitter() {
  montee?.();
  montee = null;
}

// A67 : #/achatsfournisseurs/liste/<identifiant> ouvre la fiche d'un fournisseur. Quand seule la fiche change (ouverte, refermée par « retour »), l'écran déjà monté
// n'est pas redessiné : il reçoit l'adresse (montrerFiche) et garde sa recherche, ses filtres et son tri.
// Onglets à deux niveaux (05/12/2026) : avec la coque d'onglets (`ctx.poste`), un clic de ligne ouvre l'onglet du fournisseur (le même que depuis Factures ou Négociations) et l'ancienne
// adresse `liste/<id>` y mène aussi ; sans coque, la fiche s'ouvre dans la page comme avant (repli : rien n'est perdu).
export function afficher(conteneur, segs, ctx = {}) {
  noterCompte(ctx?.compte); // étape 4 des hausses : un compte lecteur voit la date et le prix de référence d'une négociation, cases éteintes
  // Crochet de test (émulateurs seulement, comme window.__facturesAncienne) : `window.__fournisseursAncienne = true` rejoue l'ANCIENNE fiche dans la page (code gardé en repli) pour ses tests.
  const poste = MODE_EMULATEURS && window.__fournisseursAncienne === true ? null : (ctx?.poste ?? null);
  // `liste/negociations[/<id>]` : la même liste, filtrée sur les statuts « en cours » (entrée de menu « Négociations ») ; `liste[/<id>]` : sans ce filtre. `negociations` n'est jamais un fournisseur.
  const { valide, negociation, fiche, onglet } = lireAdresseFournisseurs(segs);
  if (!valide) {
    naviguer('achatsfournisseurs/liste', { remplacer: true });
    return quitter;
  }
  // 20/12/2026 : `liste/negociations/<id>` est l'écran Négociations ouvert sur ce fournisseur : il reste dans la page (jamais l'onglet de la fiche).
  if (fiche && !negociation && poste?.ouvrirOnglet && ongletsPossibles()) {
    // Ancienne adresse d'une fiche avec la coque : la liste se monte ici, l'adresse redevient celle de la liste, PUIS l'onglet du fournisseur s'ouvre (jamais de redirection d'un module à l'autre
    // pendant l'affichage : elle laissait un onglet « Fournisseurs » piégé et écrasait la fonction d'arrêt de l'écran).
    quitter();
    vider(conteneur);
    ajouterFeuille();
    const monte = rendreEcran(conteneur, { poste, negociation });
    montee = monte;
    remplacerAdresse(negociation ? ROUTE_NEGOCIATIONS : ROUTE_LISTE);
    setTimeout(() => {
      if (montee !== monte) return; // l'écran a déjà été quitté
      try { poste.ouvrirOnglet(posteDeFournisseur(fiche, null)); } catch (e) { console.warn('Fournisseurs : onglet non ouvert', e?.message); }
    }, 0);
    conteneur.scrollTop = 0;
    return quitter;
  }
  // AM3c : les réglages de la liste (tri, filtres, recherche, Kanban ou Liste) sont lus dans la requête de l'adresse. Au moins un réglage reconnu : l'adresse l'emporte ENTIÈREMENT (état gardé de
  // l'onglet et préférences oubliés) ; sinon l'écran d'avant. Une adresse de fiche n'en porte pas. Un écran déjà monté n'est remonté que si l'adresse dit autre chose que ce qu'il a lui-même écrit.
  const lue = fiche ? { reconnus: false } : etatDeRequete(requeteCourante(), negociation);
  if (lue.ignores?.length) console.warn('Adresse des fournisseurs : réglages ignorés :', lue.ignores.join(', '));
  const etatAdresse = lue.reconnus ? lue.etat : null;
  const venueDAilleurs = lue.reconnus && montee?.requeteEcrite && requeteDeEtat(lue.etat, negociation) !== montee.requeteEcrite();
  if (montee?.montrerFiche && montee.page && conteneur.firstChild === montee.page && !venueDAilleurs) {
    montee.regler?.(negociation, { avecFiche: Boolean(fiche) }); // le filtre de l'adresse, sans remonter l'écran (recherche, autres filtres et défilement gardés) ; AVANT la fiche : la vue décide de sa forme (fiche, ou négociations du fournisseur)
    montee.montrerFiche(fiche, onglet);
    return quitter;
  }
  quitter();
  vider(conteneur);
  ajouterFeuille();
  montee = rendreEcran(conteneur, { ficheInitiale: fiche, ongletInitial: onglet, poste, negociation, etatAdresse, etatDansAdresse: true });
  conteneur.scrollTop = 0;
  return quitter;
}

/** Arrêt du module (index.js, `arreter`) : l'écran monté. */
export function arreterEcrans() { quitter(); memoireFournisseurs.vider(); } // PERF1 · P1 : la mémoire des onglets est vidée (déconnexion, changement d'espace)
