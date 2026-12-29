// Module Achats « Tableau de bord » : tout ce qui DESSINE (étape 4B du temps de chargement, 05/12/2026). Chargé à l'ouverture d'un écran du module ou de ses réglages :
// index.js (léger) le fait venir par js/os/ecrans-differes.js. Tout est LU dans la base de l'espace.
// 23/12/2026 : le tableau de bord est UNE page (une-page.js) ; l'ancien tableau de bord à six onglets est supprimé. « Prix et hausses » garde ses adresses.
// Routes : tableauachats/rapports (le rapport par catégorie, rapport.js), tableauachats/rapports/a-choisir (les factures de sa ligne jaune, rapport-a-choisir.js), tableauachats/tableau (la page), tableauachats/tableau/detail/<case> (le détail d'une case), tableauachats/tableau/prix et tableauachats/tableau/hausses… (« Prix et hausses »),
// tableauachats/prix-en-hausse… (menu « Prix en hausse »), tableauachats/negociations[…] (anciennes adresses). Réglages : la section « Sauvegarde » (six exports).
import { h, vider } from '../../os/ui.js';
import { naviguer, remplacerAdresse, lien, requeteCourante } from '../../os/router.js';
import { rendreEcran } from './ecran.js';
import { rendreTableauDeBord, oublierTableauDeBord } from './une-page.js';
import { rendreRapport } from './rapport.js';
import { rendreAChoisir } from './rapport-a-choisir.js';
import { caseDeSegments, ROUTE_TABLEAU } from './une-page-logique.js';
import { memoireTableau } from './memoire.js';
import { reglagesExportTableauAchats, fichierSauvegarde, fichierSauvegardePrix, fichierSauvegardeDecisions, fichierSauvegardeResultats, fichierSauvegardeContestations, fichierSauvegardeResultatsContestations } from './export.js';
import { zoneSauvegardesAchats } from '../achatscommun/sauvegarde.js';
import { FILTRE_HAUSSES } from './compteur-hausses.js';
import { decisionDuLien } from './negociations-logique.js';
import { lireEcranNegociations } from './donnees.js';
import { posteDeArticle, posteDeArticleSeul } from '../achatscommun/onglet-article-liens.js';
import { adresseNegociationsFournisseur } from '../achatscommun/onglet-fournisseur-liens.js';
import { demanderEvidence, oublierEvidence, poserAvisListe, AVIS_DECISION_INTROUVABLE } from '../achatscommun/negociation-evidence.js';
import { HAUSSES_A_VUES, adresseDeVue as adresseDeVueHausses, vueDeSegments as vueDeSegmentsHausses, estVueRetiree, AVIS_VUE_RETIREE } from './vues-hausses.js';
import { etatDepartDuPoste as etatDepartHausses, etatSansPastilleDiscussion, AVIS_DISCUSSION_EN_VUE } from './etat-hausses.js';
import { noterCompte } from '../achatscommun/compte-lecteur.js';
import { haussesAVues, etatGardeDeTest } from '../achatscommun/hausses-vues-branche.js';
import { etatDeRequete, requeteDeEtat } from './adresse-etat.js';

// Feuille de style propre au module, ajoutée au premier affichage (index.html reste inchangé).
function ajouterFeuille() {
  if (document.querySelector('link[data-tableauachats]')) return;
  const l = document.createElement('link');
  l.rel = 'stylesheet';
  l.href = new URL('../../../css/tableauachats.css', import.meta.url).href;
  l.dataset.tableauachats = '1';
  document.head.append(l);
}

// Page à vues de « Prix et hausses » (PR P9) : l'interrupteur et le crochet de test (émulateurs seulement) sont dans achatscommun/hausses-vues-branche.js.
const listeHaussesAVues = () => haussesAVues(HAUSSES_A_VUES);
/** N5 (11/12/2026) : l'ancien écran « Négociations » n'existe plus ; ses adresses mènent à la liste des négociations (menu « Négociations », Kanban). */
export const ROUTE_LISTE_NEGOCIATIONS = 'achatsfournisseurs/liste/negociations';
/** `tableauachats/tableau/prix` : « Prix et hausses » sans la pastille « À décider » (l'ancien onglet du tableau de bord, sans les autres onglets). */
export const SEGMENT_PRIX = 'prix';
const AVIS_VUE_INCONNUE_HAUSSES = 'Cette vue n’existe pas : la vue « À décider » est affichée.';
/** L'avis d'une vue d'adresse inconnue : la vue « Négociations » retirée a le sien, les autres le texte habituel. */
const avisDeVueInconnue = (famille) => (famille?.retiree ? AVIS_VUE_RETIREE : famille?.inconnue ? AVIS_VUE_INCONNUE_HAUSSES : null);

/** Le garde de l'état de l'onglet : une erreur du magasin ne bloque jamais l'écran. */
function garderDe(poste) {
  return (etat) => { try { poste.garder(etat); } catch { /* l'état n'est pas gardé, l'écran marche */ } };
}

/** Réglages du module : une seule section, « Sauvegarde » (export des factures lues). */
export function reglages(page, ctx) {
  const zone = zoneSauvegardesAchats(page, { module: 'tableauachats', table: 'Tableau de bord', fabriquer: () => fichierSauvegarde() }, ctx);
  // 043 (idée 13) : 2e table du module dans la sauvegarde complète, les décisions sur les hausses (jamais en échec : sans la vue, en-têtes seuls et un message).
  zoneSauvegardesAchats(page, { module: 'tableauachats', table: 'Décisions sur les hausses', fabriquer: () => fichierSauvegardeDecisions() }, ctx);
  // Négociation des hausses (048) : 3e table du module, les résultats des négociations (tout l'historique ; jamais en échec : sans la vue, en-têtes seuls et un message).
  zoneSauvegardesAchats(page, { module: 'tableauachats', table: 'Résultats des négociations', fabriquer: () => fichierSauvegardeResultats() }, ctx);
  // Négociation des hausses, partie 2 (051) : 4e et 5e tables du module, les contestations et l'historique de leurs résultats (jamais en échec : sans la vue, en-têtes seuls et un message).
  zoneSauvegardesAchats(page, { module: 'tableauachats', table: 'Contestations', fabriquer: () => fichierSauvegardeContestations() }, ctx);
  zoneSauvegardesAchats(page, { module: 'tableauachats', table: 'Résultats des contestations', fabriquer: () => fichierSauvegardeResultatsContestations() }, ctx);
  zoneSauvegardesAchats(page, { module: 'tableauachats', table: 'Prix en hausse', fabriquer: () => fichierSauvegardePrix() }, ctx);
  reglagesExportTableauAchats(zone);
}

let montee = null;
let ouverture = 0; // l'ouverture d'une ancienne adresse de décision en cours (une réponse tardive d'un écran quitté est ignorée)
// Étape 3 : le nombre « à décider » de la première lecture des prix de l'écran ouvert par tableau/hausses (promesse posée par l'écran, vidée dès qu'elle est réglée ou que l'écran est quitté).
let nombreDeLEcran = null;
/** Pour le compteur du menu (index.js, `lireCompteurMenu`) : la promesse du nombre posée par l'écran ouvert, ou null. */
export const nombreAttenduDeLEcran = () => nombreDeLEcran;

function quitter() {
  montee?.();
  montee = null;
  nombreDeLEcran = null;
}

/** Arrêt du module (index.js, `arreter`) : l'écran monté. */
export function arreterEcrans() { quitter(); memoireTableau.vider(); oublierTableauDeBord(); } // PERF1 · P1 : la mémoire des onglets est vidée (déconnexion, changement d'espace)

export const ROUTE_PRIX_EN_HAUSSE = 'tableauachats/prix-en-hausse';
const adresseListe = (id) => (id === vueDeSegmentsHausses([], true).vue ? ROUTE_PRIX_EN_HAUSSE : `${ROUTE_PRIX_EN_HAUSSE}/${id}`);
// Les lignes dépliées de la liste, gardées le temps de la séance (retour depuis un onglet d'article).
const deplis = new Set();

/** Un clic dans la liste : l'article interne s'ouvre en onglet (ou l'article fournisseur seul) ; faux sans le module Articles (le détail s'ouvre alors sous le tableau, comme avant). */
function ouvrirArticleDe(poste) {
  return (g, article = null) => {
    if (!poste?.ouvrirOnglet || !document.querySelector('.menu a.menu-entree[data-chemin^="achatsarticles/"]')) return false;
    const cible = g.sansGroupe ? posteDeArticleSeul(g.articles[0].article_fournisseur_id, g.nom)
      : posteDeArticle(g.cle.slice('ref:'.length), g.nom, article && article.origine_rapprochement === 'valide' ? { lu: article.article_fournisseur_id } : null);
    try { poste.ouvrirOnglet(cible); return true; } catch { return false; }
  };
}

/**
 * AM3b : l'état de départ d'une liste « Prix et hausses » quand l'adresse porte des réglages (tri, filtres, recherche). L'adresse l'emporte : au moins un réglage reconnu = l'état de départ vient ENTIÈREMENT d'elle
 * (état gardé de l'onglet et conversion de l'ancienne pastille oubliés), sauf si l'état gardé dit la même chose (il garde alors ses courbes masquées, sa page et sa ligne ouverte : Retour retrouve tout).
 * Rend { etat: null } quand l'adresse ne porte rien de lisible (l'écran suit alors sa règle d'avant). Valeur inconnue : ignorée, avertissement en console.
 */
function etatDeLAdresse(requete, vueId, gardeBrute) {
  const lue = etatDeRequete(requete, vueId);
  if (lue.ignores.length) console.warn('Adresse de Prix et hausses : réglages ignorés :', lue.ignores.join(', '));
  if (!lue.reconnus) return { etat: null };
  const garde = etatDepartHausses(gardeBrute, vueId);
  return { etat: garde && requeteDeEtat(garde) === requeteDeEtat(lue.etat) ? garde : lue.etat };
}

/** Menu « Prix en hausse » (décision du 07/12/2026) : la liste des articles au gabarit à vues, les mêmes vues, filtres, colonnes, états et export que « Prix et hausses ». */
function afficherPrixEnHausse(conteneur, segs, poste) {
  quitter();
  vider(conteneur);
  ajouterFeuille();
  const famille = vueDeSegmentsHausses(segs, true);
  const requete = requeteCourante(); // AM3b : lue AVANT la réécriture d'un alias (sinon elle serait perdue) et reportée dans l'adresse canonique
  if (famille.inconnue || segs[0] === famille.vue && adresseListe(famille.vue) === ROUTE_PRIX_EN_HAUSSE) remplacerAdresse(adresseListe(famille.vue), { requete });
  const surPremierNombre = (promesse) => {
    nombreDeLEcran = promesse;
    promesse.then(() => { if (nombreDeLEcran === promesse) nombreDeLEcran = null; });
  };
  const dansAdresse = etatDeLAdresse(requete, famille.vue, etatSansPastilleDiscussion(poste?.etat ?? null).etat);
  const etatDepart = dansAdresse.etat ?? etatDepartHausses(etatSansPastilleDiscussion(poste?.etat ?? null).etat, famille.vue);
  montee = rendreEcran(conteneur, { hausses: true, surPremierNombre, liste: { deplis, ouvrir: ouvrirArticleDe(poste) }, vues: {
    aVues: true, vueId: famille.vue, surHausses: true, adresseDe: adresseListe, avis: avisDeVueInconnue(famille) ?? (segs.length === 0 && estVueRetiree(poste?.etat?.vue) ? AVIS_VUE_RETIREE : null),
    etatDepart, etatDansAdresse: true, surEtat: poste ? garderDe(poste) : null,
  } });
  conteneur.scrollTop = 0;
  return quitter;
}

export function afficher(conteneur, segs, ctx = {}) {
  noterCompte(ctx?.compte); // étape 4 des hausses : un compte lecteur voit la date et le prix de référence d'une négociation, cases éteintes
  const poste = ctx?.poste ?? null;
  // Décision de Jérôme du 02/12/2026 : la fiche d'appel imprimable est retirée. Un ancien lien tableauachats/appel/<fournisseur> tombe sur « Prix et hausses » (jamais une page vide).
  if (segs[0] === 'appel') {
    quitter();
    naviguer('tableauachats/tableau/hausses', { remplacer: true });
    return quitter;
  }
  // N5 : l'ancien écran « Négociations » est retiré. `negociations`, `negociations/<vue>` et `negociations/dev…` ouvrent la liste des négociations ; `negociations/decision/<id>` ouvre la fiche du
  // fournisseur de cette décision (sa ligne en évidence) ; une décision introuvable ou illisible : la liste avec son avis. Un signet ou un onglet gardé ne casse jamais.
  if (segs[0] === 'negociations') {
    quitter();
    const decision = decisionDuLien(segs);
    if (!decision) { naviguer(ROUTE_LISTE_NEGOCIATIONS, { remplacer: true }); return quitter; }
    const mien = ++ouverture;
    const ouvrirDecision = async () => {
      vider(conteneur);
      conteneur.append(h('p', { class: 'aide', role: 'status', dataset: { role: 'decision-lecture' } }, 'Lecture de la négociation…'));
      let fournisseurId = null;
      try {
        const lues = await lireEcranNegociations();
        fournisseurId = (lues?.negociations ?? []).find((l) => String(l.decision_id) === decision)?.fournisseur_id ?? null;
      } catch (e) {
        console.warn('Ancienne adresse d\u2019une négociation : lecture impossible', e?.code ?? e?.message);
        if (mien !== ouverture) return;
        // Lecture échouée : on ne dit PAS « pas retrouvée » (elle existe peut-être) ; message d'erreur et « Réessayer ».
        vider(conteneur);
        conteneur.append(h('div', { class: 'etat-vide carte-section', role: 'alert', dataset: { etat: 'erreur', role: 'decision-erreur' } },
          h('p', { class: 'mon-espace-erreur' }, 'Impossible de lire les négociations pour retrouver celle-ci.'),
          h('button', { type: 'button', class: 'bouton bouton-secondaire', dataset: { action: 'reessayer-decision' }, onclick: () => { void ouvrirDecision(); } }, 'Réessayer'),
          h('a', { class: 'ct-lien', href: lien(ROUTE_LISTE_NEGOCIATIONS) }, 'Voir la liste des négociations')));
        return;
      }
      if (mien !== ouverture) return; // l'écran a été quitté pendant la lecture
      if (fournisseurId) { demanderEvidence(decision); naviguer(adresseNegociationsFournisseur(fournisseurId), { remplacer: true }); return; } // 20/12/2026 : la ligne mise en évidence est dans l'écran Négociations du fournisseur (plus dans sa fiche)
      oublierEvidence();
      poserAvisListe(AVIS_DECISION_INTROUVABLE);
      naviguer(ROUTE_LISTE_NEGOCIATIONS, { remplacer: true });
    };
    void ouvrirDecision();
    return () => { ouverture += 1; quitter(); };
  }
  if (segs[0] === 'prix-en-hausse') return afficherPrixEnHausse(conteneur, segs.slice(1), poste);
  // 203 : la liste des factures comptées dans la ligne jaune du rapport (avant la route `rapports`, plus large).
  if (segs[0] === 'rapports' && segs[1] === 'a-choisir') {
    quitter();
    ajouterFeuille();
    montee = rendreAChoisir(conteneur);
    conteneur.scrollTop = 0;
    return quitter;
  }
  // 195 : le rapport des achats par catégorie, en lecture seule (menu « Rapports »).
  if (segs[0] === 'rapports') {
    quitter();
    ajouterFeuille();
    montee = rendreRapport(conteneur);
    conteneur.scrollTop = 0;
    return quitter;
  }
  if (segs[0] !== 'tableau') {
    naviguer(ROUTE_TABLEAU, { remplacer: true });
    return quitter;
  }
  // 23/12/2026 : le tableau de bord, UNE page (une-page.js). `tableau` : la page ; `tableau/detail/<case>` : le détail d'une case. L'ancien tableau de bord à onglets est supprimé.
  // « Prix et hausses » garde ses adresses : `tableau/hausses…` (pastille « À décider », vues) et `tableau/prix` (toute la liste, l'ancien onglet). Toute autre adresse : la page.
  const estPrix = segs[1] === FILTRE_HAUSSES || (segs[1] === SEGMENT_PRIX && segs.length === 2);
  if (!estPrix) {
    const caseId = caseDeSegments(segs.slice(1));
    if (caseId === undefined) { quitter(); naviguer(ROUTE_TABLEAU, { remplacer: true }); return quitter; }
    quitter();
    montee = rendreTableauDeBord(conteneur, { caseId });
    conteneur.scrollTop = 0;
    return quitter;
  }
  quitter();
  vider(conteneur);
  ajouterFeuille();
  // A21 et plan C8 : tableau/hausses = onglet « Prix et hausses » avec la pastille « À décider » allumée.
  const surPremierNombre = (promesse) => {
    nombreDeLEcran = promesse;
    promesse.then(() => { if (nombreDeLEcran === promesse) nombreDeLEcran = null; });
  };
  const surHausses = segs[1] === FILTRE_HAUSSES;
  const aVuesHausses = listeHaussesAVues();
  const devHausses = surHausses && segs[2] === 'dev';
  // Interrupteur faux et adresse qui n'est pas `hausses/dev…` : l'ANCIENNE page, strictement inchangée.
  if (!aVuesHausses && !devHausses) {
    montee = rendreEcran(conteneur, { hausses: surHausses, surPremierNombre });
  } else {
    // B1 : la page à vues reste dans la famille d'adresses où elle a été montée (la clé du poste ne change pas, l'état gardé survit). Sur `hausses…` : la vue de l'adresse ; sur `tableau` : aucune vue d'adresse.
    const famille = surHausses ? vueDeSegmentsHausses(segs.slice(2), aVuesHausses) : null;
    const requete = requeteCourante(); // AM3b : lue AVANT la réécriture d'un alias, reportée dans l'adresse canonique
    if (famille && !famille.canonique) remplacerAdresse(adresseDeVueHausses(famille.vue, aVuesHausses), { requete }); // alias ou vue inconnue : adresse canonique, sans entrée d'historique
    // 06/12/2026 : un état gardé d'avant avec la pastille « En discussion » devient la vue « En discussion » ; l'adresse suit (sinon elle dirait une autre vue, et un rechargement y reviendrait).
    // Crochet de test (émulateurs seulement, hausses-vues-branche.js) : il peut tenir lieu d'état gardé du poste.
    const gardeBrute = etatGardeDeTest() || poste?.etat || null;
    const conversion = etatSansPastilleDiscussion(gardeBrute);
    let vueAdresse = famille ? famille.vue : null;
    // L'adresse gagne (comme avant) : la conversion ne vaut que si l'adresse n'a pas de vue ou dit la même vue que l'état gardé ; sinon la vue de l'adresse s'applique normalement (etatDepartDuPoste).
    // AM3b : des réglages dans l'adresse l'emportent sur tout (état gardé, conversion de l'ancienne pastille) ; hors de la liste (`tableau` sans `hausses`), l'adresse n'a rien à dire.
    const dansAdresse = famille ? etatDeLAdresse(requete, famille.vue, conversion.etat) : { etat: null };
    const convertirIci = !dansAdresse.etat && conversion.converti && famille && (!famille.vue || famille.vue === gardeBrute?.vue);
    if (convertirIci) { vueAdresse = 'en-discussion'; remplacerAdresse(adresseDeVueHausses('en-discussion', aVuesHausses), { requete }); }
    const etatDepart = dansAdresse.etat ?? etatDepartHausses(conversion.converti && famille && !convertirIci ? gardeBrute : conversion.etat, vueAdresse);
    montee = rendreEcran(conteneur, { hausses: surHausses, surPremierNombre, vues: {
      aVues: aVuesHausses, vueId: vueAdresse ?? (etatDepart?.vue ?? null), surHausses, avis: !dansAdresse.etat && conversion.converti && (!famille || convertirIci) ? AVIS_DISCUSSION_EN_VUE : avisDeVueInconnue(famille) ?? (famille && segs.slice(2).length === 0 && estVueRetiree(gardeBrute?.vue) ? AVIS_VUE_RETIREE : null), etatDepart, etatDansAdresse: Boolean(famille), surEtat: poste ? garderDe(poste) : null,
    } });
  }
  conteneur.scrollTop = 0;
  return quitter;
}
