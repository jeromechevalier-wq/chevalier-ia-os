// Écran « Articles » (module Achats) : le dirigeant relie chaque article de ses fournisseurs à SON article interne, avec un coefficient. L'IA peut suggérer ; seul un humain valide.
// Lecture seule par la couche d'accès à la base (donnees.js) ; toute écriture passe par les actions métier (actions.js). La liste est relue après chaque écriture :
// A45 (29/11/2026) : l'écran montre TOUT DE SUITE ce que le serveur a confirmé, puis relit jusqu'à 3 fois tant que la lecture ne le montre pas (relecture.js, comme l'écran Examiner, A30).
//
// UNE SEULE LISTE de tous les articles : case à cocher à gauche, pastille de rapprochement à droite, filtres en un clic. Une barre d'action (en bas) apparaît dès qu'une case est cochée ;
// son seul bouton dépend de la sélection (selection.js) : « Rapprocher ces N articles » ou « Ajouter au groupe « … » » (deux groupes cochés : pas de bouton, un texte d'aide).
// Les cases ne sont jamais grisées. Sortir un article d'un groupe se fait dans la fenêtre du groupe (décocher puis « Enregistrer »), jamais dans la barre.
// « Tous les articles » est un tableau à DÉPLIER (07/12/2026) : une ligne par article interne d'au moins 2 articles validés (▸ / ▾), ses articles en retrait ; une ligne simple pour le reste (arbre.js).
// « Rapprochés » : le même tableau, avec les règles de filtre de lignesAssociations.
//
// L'écran est construit une fois ; `maj()` met à jour ce qui change (compteur, filtres, tableau, barre d'action) sans toucher au champ de recherche (le focus ne saute jamais).
// Vue table (A39, partie 2, règles validées le 29/11/2026) : chaque colonne du tableau affiché (une ligne par article, ou l'onglet « Rapprochés ») se filtre selon son type
// dans « Filtres » (filtres.js) ; l'entonnoir de chaque en-tête ouvre la fenêtre sur le groupe de sa colonne (en couleur quand elle est filtrée) ; chaque colonne se trie
// par son en-tête (re-clic = sens inverse). Pas de bouton « + » (table reflet, A36) : rien n'est ajouté.
import { GENRE_ARTICLE, GENRE_ARTICLE_INTERNE } from '../achatscommun/favoris.js';
import { chargerFavoris, estFavori, etoileFavori, garderFavoris, libellePastille, surFavoris } from '../achatscommun/favoris-partages.js';
import { h, icone, remplir, vider, toast, iconeInfo, valeurManquante, confirmer, dialogue } from '../../os/ui.js';
import { crayonGrise } from '../achatscommun/crayon.js';
import { feuilleCommune } from '../achatscommun/feuille-commune.js';
import { BULLE_ETIQUETTES_ABSENTES, MESSAGE_ARTICLE_QUITTE_LISTE, MESSAGE_ETIQUETTE_POSEE, MESSAGE_ETIQUETTE_REMISE, messageEtiquetteNonRemise, nomCrayonEtiquette, PHRASE_CHOIX_FOURNISSEUR,
  phraseRapprochee, phraseRefusEtiquette, phraseSansEtiquette, TITRE_FENETRE_ETIQUETTE } from '../achatscommun/nature-ligne.js';
import { ouManque } from '../achatscommun/donnee-manquante.js';
import { libelleAvecSurvol } from '../achatscommun/noms-courts.js';
import { entonnoirColonne } from '../../os/filtres-colonnes.js';
import { comboPoids, comptesPoids, poidsDeDepart, MOTS_POIDS, TEXTE_POIDS_CLASSES, TEXTE_POIDS_ERREUR, TEXTE_POIDS_INDISPONIBLE } from '../../os/poids-euros.js';
import { lien, naviguer, remplacerAdresse, segments } from '../../os/router.js';
import { etatDeRequete, requeteDeEtat } from './adresse-etat.js';
import { REQUETE_STANDARD } from './adresse-schema.js';
import { annoncerCompteur } from '../../os/badges.js';
import { CLE_COMPTEUR_ARTICLES, FILTRE_SUGGESTIONS, ROUTE_LISTE, filtreEncorePose } from './compteur-menu.js';
import { obtenirBadge, verifierAcces } from '../../os/acces-base.js';
import { memoireArticles } from './memoire.js';
import { cleBaseArticles } from './donnees.js';
import { cleInstantane, memesDonnees, texteRelectureImpossible } from '../achatscommun/instantanes.js';
import { barreListe, enteteListe, boutonVue } from '../crm/barre-liste.js';
import { creerPreferencesListe } from '../achatscommun/preferences-listes-ecran.js';
import { BULLE_VUE_ILLISIBLE } from '../achatscommun/vues-communes.js';
import { lireStatutsFournisseurs, LIBELLES_STATUT } from '../achatscommun/statuts-fournisseurs.js';
import { texteSansNouvelles, detailSansNouvelles } from '../achatscommun/negociations.js';
import { pastilleEtat } from '../achatscommun/pastille-etat.js';
import {
  TYPE_LISTE, VUE_TOUS, VUES_ARTICLES, vueArticles, COLONNES_ARTICLES, TEXTE_NEGOCIATIONS_ILLISIBLES, TEXTE_NEGOCIATIONS_EN_LECTURE, vueEtStatutsDAvant,
  BULLE_SANS_STATUT, CLASSES_STATUT, criteresDeTri, triConnu, triApresClic, statutsParArticle, filtrerNegociation, pastillesNegociation,
  retirerPastilleNegociation, trierAvecNegociation, TEXTE_FILTRE_ETAT_NON_APPLIQUE, bulleSansNouvelles, cellulesExport, avoirArticle, celluleExportAvoir, recentArticle, celluleExportRecent, filtresDeVue, etatValide,
} from './vue-negociations.js';
import { texteAcces, TEXTE_CHARGEMENT } from '../achatscommun/etat.js';
import {
  CODES_A_RELIRE, colonneFiltreeArticle, construireListe, CRITERES_ARTICLES_VIDES, DUREE_ANNULATION_MS, erreurEtatChange, executerEnSerie, filtrerArticles, fournisseursDe, lignesAssociations,
  messageAnnulationDissociationImpossible, messageAnnulationGroupe, messageErreur, messageRefusAnnule, nombreFiltresArticles, pastillesArticles, resultatClic, retirerPastille,
  statistiquesLignes, texteAucunResultat, TEXTE_ANNULATION_DISSOCIATION_CHANGE, TEXTE_DISSOCIE_ANNULABLE, TEXTE_TRONQUE, TEXTE_VIDE, MESSAGE_DISSOCIATION_ANNULEE,
  texteCompteur, texteRefusAnnulable, prixRamene, textePrixAssociation, texteReferencesAssociation, TRI_ARTICLES_DEFAUT, vueAssociationsActive,
  texteAchete, texteAcheteAssociation, TRI_ARTICLES_ACHETE, refusParArticle, BULLES_ARTICLES, manqueAchete,
} from './logique.js';
import { aUnRapprochement, analyserSelection, appliquerFiltreRapide, comptesFiltres, filtreRapideActif, FILTRES_RAPIDES, pastillesLigne, pastillesReference, taillesAvecSuggestions, taillesGroupes } from './selection.js';
import { messageAnnulationPartielle, messageSortieInterrompue, retirerDesBandeaux, TEXTE_ACTION_EN_COURS } from './association.js';
import { euros } from './formats.js';
import { libelleAchete } from '../achatscommun/periode.js';
import { avecUnite, prixAvecUnite } from '../achatscommun/prix-unite.js';
import { lireDonnees, lirePoids, lirePrixArticles, lireSurcoutsArticles, lireVilles, messageLecture } from './donnees.js';
import { TEXTE_COUT_EN_LECTURE, TITRE_COUT, anneeDeCout, anneesDesCouts, anneesManquantes, avecAutresDates, completerColonnes, coutArticle, coutGroupe, estCout, infoCoutArticle, triRetire, valeurCout } from '../achatscommun/cout-hausses-liste.js';
import { lireAnneesCouts, lireCoutsArticles } from '../achatscommun/cout-hausses-liste-donnees.js';
import { bandeauCout, celluleCout, sousTitreCout } from '../achatscommun/cout-hausses-liste-vue.js';
import { lireCalculsSurcout, lireDetailSurcout } from '../achatscommun/calcul-surcout-donnees.js';
import { TEXTE_CHARGEMENT_ARTICLES } from './logique.js';
import { PHRASE_ATTENTE_SUPABASE, PHRASE_ENCORE_EN_COURS, jouerPasse, resultatPasse, phraseCout, phraseAttente, phraseDejaEnCours, phraseErreurPasse, passeTenue, passeAbandonnee, PHRASE_ATTENTE_DEBUT, PHRASE_DEMANDE_ARRETEE_AILLEURS, PHRASE_VERIFIER, TEXTE_BOUTON_EN_COURS, TEXTE_PAS_UN_ARTICLE, TEXTE_INTERROMPUE, BULLE_COUT_CONVERTI, BULLE_COUT_INCONNU, POLL_ETAT_MS } from './suggestions-ia.js';
import { annulerRefusSuggestion, oublierRefus, creerArticleReference, demanderSuggestions, suggestionsParLaPorte, dissocierRapprochement, marquerSansEquivalent, renommerReference, validerRapprochement, choisirNatureArticle } from './actions.js';
import { remettreDissocie, remettreRefus, resultatDeSortie, sortirArticles } from './sorties.js';
import { cibleDeRapprochement } from './rapprochement-logique.js';
import { surArticlesModifies } from './articles-modifies.js';
import { noterOrigine } from './origine-rapprochement.js';
import { ouvrirAssociation } from './ecran-association.js';
import { chargeurUnitesBase } from '../achatscommun/menu-unite.js';
import { posteDeArticle, posteDeArticleSeul } from '../achatscommun/onglet-article-liens.js';
import { estLienValide, TEXTE_BADGE_MOINS_CHER } from './association.js';
import { ouvrirFiltres } from './filtres.js';
import { construireArbre, estSuggere, groupesDe, idsDansLeFiltre, moinsChersDe, ouvertDOffice, sansEquivalent, surPrixAffiche, texteFournisseursGroupe } from './arbre.js';
import { exporterListe } from './export.js';
import { TEXTES_AVOIR, lireAvoirsListe, celluleAvoirListe } from '../achatscommun/negociation-fournisseur-avoir.js';
import { TEXTES_COUT_RECENT, celluleCoutRecent, lireAnnuelsListe, suiviADecider } from '../achatscommun/negociation-cout-recent.js';
import { ecritDansListe, ecritHorsListe, ecritRefusOublie, ecritRepris, ecritSansEquivalent, ecritsEnchaines, ecritSortis, ecritValides, relireJusquaVoir } from './relecture.js';

export const TITRE = 'Articles';
// 30/11/2026 (Jérôme) : l'explication n'est plus un paragraphe sous le titre, mais une icône ⓘ juste après le titre (texte court, 20 mots au plus).
export const EXPLICATION = 'Relie les articles de tes fournisseurs qui sont le même produit, pour comparer leurs prix. L’IA propose, tu valides.';
/** A75 : texte du bandeau d'annulation (8 s) après « Sans équivalent ». */
export const TEXTE_SANS_EQUIVALENT_ANNULABLE = 'Marqué sans équivalent.';
/** A75 : « Annuler » de « Marqué sans équivalent. » a échoué (le message du serveur suit). */
export const messageSansEquivalentNonAnnule = (e) => `« Sans équivalent » n’a pas pu être annulé : ${messageErreur(e)}`;

const ICONES_ETAT = { connecte: 'circle-check', 'non-regle': 'link', reconnexion: 'triangle-alert', illisible: 'triangle-alert' };

/** L1 : largeurs FIXES des colonnes, les mêmes dans les trois vues et sans filtre (css/achatsarticles.css, `col[data-largeur]`) : changer de filtre ne fait plus bouger les colonnes. */
const largeursColonnes = (ids) => h('colgroup', {}, ids.map((id) => h('col', { dataset: { largeur: id } })));

/** A75 : pastilles d'une ligne dans leur conteneur (une seule ligne sur ordinateur, alignées au centre). La 1re reste le bouton `.pastille-rapprochement` (un seul par ligne). */
function pastillesDeLigne(pastilles, { etat = null, nom, ouvrirFiche }) {
  const [premiere, ...autres] = pastilles;
  return h('div', { class: 'pastilles-ligne' },
    h('button', { type: 'button', class: `badge pastille-rapprochement ${premiere.badge}`, title: premiere.infobulle ?? premiere.texte, dataset: { pastille: etat ?? premiere.sorte },
      'aria-label': `${premiere.etincelle ? 'Suggestion IA ' : ''}${premiere.texte}${premiere.infobulle ? ` (${premiere.infobulle})` : ''} : ouvrir ${nom}`, onclick: ouvrirFiche },
    premiere.etincelle ? icone('sparkles', { taille: 12 }) : null, h('span', { class: 'pastille-texte' }, premiere.texte)),
    autres.map((p) => (p.sorte === 'refus'
      // 040 : « Refusé par … » (gris discret) : son propre rendu ; un clic ouvre la fiche de l'article, comme la 1re pastille.
      ? h('button', { type: 'button', class: `badge ${p.badge} pastille-refus`, title: p.infobulle ?? null, dataset: { refus: p.texte },
        'aria-label': `${p.texte}${p.infobulle ? ` (${p.infobulle.replace(/\n/g, ' ; ')})` : ''} : ouvrir ${nom}`, onclick: ouvrirFiche }, p.texte)
      : h('button', { type: 'button', class: `badge ${p.badge} pastille-suggestions`, title: p.infobulle ?? null, dataset: { suggestions: p.texte.replace(/\D/g, '') },
        'aria-label': `Suggestion IA : ${p.texte} à valider, ouvrir ${nom}`, onclick: ouvrirFiche }, icone('sparkles', { taille: 12 }), p.texte))));
}

const BULLE_NOM_PROPOSE = 'Nom non renseigné : l’IA n’a pas donné de nom à cet article interne. Ouvre la ligne pour le nommer.';
const BULLE_ETAT_GROUPE = 'Un article interne n’a pas d’état à lui : déplie la ligne pour voir celui de chaque article fournisseur.';
const BULLE_AVOIR_GROUPE = 'Le montant se lit article par article : déplie la ligne pour voir celui de chaque article fournisseur.';

/** Carte d'état de l'accès (même rendu que celui des autres écrans Achats) quand la base n'est pas prête. `relancer(forcer)` relit l'accès. */
function carteEtat(zone, etat, relancer) {
  const enAlerte = etat === 'reconnexion' || etat === 'illisible';
  const bouton = (libelle, forcer = false) => h('button', { type: 'button', class: 'bouton bouton-secondaire', dataset: { action: 'reessayer' }, onclick: () => relancer(forcer) }, icone('refresh-cw', { taille: 16 }), libelle);
  remplir(zone, h('section', { class: 'carte-section', role: enAlerte ? 'alert' : 'status', dataset: { role: 'achats-etat', etat } },
    h('p', { class: enAlerte ? 'mon-espace-erreur' : '', style: { display: 'flex', alignItems: 'flex-start', flexWrap: 'nowrap', gap: 'var(--esp-4)' } },
      h('span', { style: { flex: 'none', display: 'inline-flex' } }, icone(ICONES_ETAT[etat] ?? 'triangle-alert', { taille: 18 })), h('span', { dataset: { role: 'achats-etat-texte' } }, texteAcces(etat))),
    etat === 'non-regle' ? h('a', { class: 'bouton bouton-secondaire', href: lien('reglages/base') }, icone('chevron-right', { taille: 16 }), 'Ouvrir la connexion à la base') : null,
    etat === 'reconnexion' ? bouton('Revérifier', true) : null,
    etat === 'illisible' ? bouton('Réessayer') : null));
}

/**
 * L'état gardé dans l'onglet de la liste, relu avec prudence : { criteres, tri, defilement } ou null (rien de gardé, ou illisible : le départ habituel). Jamais d'exception.
 */
export function departGarde(etat) {
  try {
    if (!etat || typeof etat !== 'object' || !etat.criteres || typeof etat.criteres !== 'object') return null;
    const criteres = { ...CRITERES_ARTICLES_VIDES, ...JSON.parse(JSON.stringify(etat.criteres)) };
    const t = triConnu(etat.tri) ? { critere: etat.tri.critere, sens: etat.tri.sens } : null;
    // Un état gardé de l'ancienne vue « Négociations » (retirée le 11/12/2026) s'ouvre sur « Articles » avec le filtre d'état « en cours » : mêmes lignes, rien ne se perd.
    const ancien = etat.vue === 'negociations';
    if (ancien) criteres.statuts = vueEtStatutsDAvant(etat.vue, criteres.statuts).statuts;
    const vues = VUES_ARTICLES.some((v) => v.id === etat.vue) || ancien ? { vue: VUE_TOUS, ...(typeof etat.perso === 'string' ? { perso: etat.perso } : {}) } : {};
    const deplis = etat.deplis && typeof etat.deplis === 'object' ? Object.fromEntries(Object.entries(etat.deplis).filter(([, v]) => typeof v === 'boolean').slice(0, 500)) : {};
    return { ...vues, ...(Object.keys(deplis).length ? { deplis } : {}), criteres, tri: t, defilement: Number.isFinite(etat.defilement) ? etat.defilement : 0, ...(typeof etat.requeteDepart === 'string' ? { requeteDepart: etat.requeteDepart } : {}), selection: Array.isArray(etat.selection) ? etat.selection.filter((i) => typeof i === 'string' || typeof i === 'number').slice(0, 500) : [] };
  } catch { return null; }
}

/** Monte l'écran dans `conteneur`. Rend la fonction d'arrêt (une réponse tardive d'un écran quitté est ignorée). */
/** `seul` (H5, décision 12 du 05/12/2026) : identifiant d'un article (adresse `achatsarticles/liste/<id>`, ouverte depuis un résultat de la recherche globale) : la liste ne montre que cette ligne, sans filtre ni départ « Poids € », avec une pastille qui ramène à toute la liste. */
/** `poste` : l'onglet de travail donné par la coque (onglets à deux niveaux) : un clic de ligne d'un article groupé ouvre l'ONGLET de l'article ; sans lui, la fenêtre « Groupe » comme avant (repli). Il garde aussi la recherche, les filtres, le tri et le défilement de la liste (`poste.garder`).
 *  `ouvrirGroupe` : identifiant d'un article interne (adresse `achatsarticles/liste/groupe/<id>`, « Modifier » de la fiche) : la fenêtre « Groupe » s'ouvre dès la première lecture, puis l'adresse redevient celle de la liste. */
/** `filtre` (A21) : dernier segment de l'adresse (`suggestions` = filtre « Suggestions IA à valider » déjà allumé, ouvert depuis « Articles à grouper » du menu). */
export function rendreEcran(conteneur, { lire: lireTout = lireDonnees, lireLePoids = lirePoids, lireLesVilles = lireVilles, lireLesPrix = lirePrixArticles, lireLesSurcouts = lireSurcoutsArticles, lireLesCouts = lireCoutsArticles, lireLesAnnees = lireAnneesCouts, lireLesCalculs = lireCalculsSurcout, lireLeDetail = lireDetailSurcout, lireLesStatuts = () => lireStatutsFournisseurs(null, new Date(), { consommateur: 'articles' }), lireLesAvoirs = lireAvoirsListe, lireLesAnnuels = lireAnnuelsListe, chargerEcharts, filtre = null, seul = null, poste = null, ouvrirGroupe = null, ongletArticle = true, ongletRapprochement = true, memoire = memoireArticles, requete = '' } = {}) {
  let vivant = true;
  // PERF1 · P1 : le dernier état lu de la liste (mémoire du module), montré tout de suite au retour dans l'onglet ; la liste est relue en arrière-plan.
  const cleMemoire = () => cleInstantane({ cleBase: cleBaseArticles }, 'articles-liste');
  const instantane = memoire?.retrouver(cleMemoire()) ?? null;
  // C2 : la liste des unités de la base (menu « Unité de l'article interne » de la fenêtre d'un groupe), lue une fois par ouverture de l'écran, dès son ouverture
  // (une petite fonction de la base) : la fenêtre la trouve déjà lue. Un échec se retente à la fenêtre suivante.
  const obtenirUnites = chargeurUnitesBase();
  void obtenirUnites();
  // Toutes les lectures de l'écran (premier chargement, relectures après une action, fenêtre « Association ») SANS la vue lente du « Poids € » :
  // elle est lue à part (chargerPoids), une fois, et ses chiffres sont gardés (le poids ne change que quand des factures sont acceptées).
  const lire = () => lireTout(undefined, { avecPoids: false });
  /** « Poids € » : null (pas encore lu) | 'calcul' | 'ok' | 'absent' (la vue n'existe pas pour cette base) | 'erreur' (panne passagère, « Réessayer »). */
  let poidsEtat = null;
  let poidsLu = { poids: null, tronque: false };
  // « Coût de la hausse depuis le 01/01/.. » : les carnets annuels des dates AFFICHÉES (colonnes et tri), lus après l'affichage de la liste (puis après chaque écriture qui la relit, et quand une autre date est cochée).
  // undefined = en lecture, sinon { lecture, lignes, lues (années lues), annees (années que la base connaît) }.
  let couts;
  let numeroCouts = 0;
  let anneesDemandees = null; // celles de la dernière lecture lancée ; null = aucune
  const anneesAffichees = () => [...new Set([...prefs.ids(), tri.critere].map(anneeDeCout).filter(Boolean))].sort((a, b) => b - a);
  const COLONNES = [...COLONNES_ARTICLES]; // les dates plus anciennes s'y ajoutent à la lecture
  const ajouterColonnes = () => { completerColonnes(COLONNES, couts); for (const c of COLONNES) if (c.cout) c.classe = 'col-montant'; };
  const coutDeLArticle = (x, annee) => coutArticle(couts, x.article.id, annee);
  // « Rapprochés » : la ligne parent ne compte que les articles VALIDÉS, comme ses prix et « Acheté ».
  const coutDuGroupe = (g, annee) => coutGroupe(couts, (vueAssociationsActive(criteres) ? g.articles.filter((x) => !estSuggere(x)) : g.articles).map((x) => x.article.id), annee);
  const valeurCoutArticle = (x, annee) => valeurCout(coutDeLArticle(x, annee));
  const valeurCoutGroupe = (g, annee) => valeurCout(coutDuGroupe(g, annee));
  /**
   * Lit les carnets. Au départ (et à « Réessayer ») : « … » le temps de la lecture ; relecture silencieuse après une écriture : les anciens chiffres restent affichés
   * jusqu'à l'arrivée des nouveaux. Ne lève jamais d'erreur.
   */
  async function chargerCouts(silencieux = false) {
    const mien = ++numeroCouts;
    const ep = memoire?.epoque();
    const annees = anneesDemandees = anneesAffichees();
    let r = null, connues = couts?.annees ?? [];
    if (!silencieux || couts === undefined) { couts = undefined; maj(); }
    try { r = await lireLesCouts(annees); if (r?.lecture === 'ok' && !connues.length) connues = await lireLesAnnees(); } catch { r = null; }
    if (!vivant || mien !== numeroCouts) return;
    if (silencieux && couts?.lecture === 'ok' && !anneesManquantes(couts, annees).length && r?.lecture !== 'ok' && r?.lecture !== 'trop') return; // PERF1 · P1 : une relecture ratée garde les montants affichés
    const nouveau = { ...(r ?? { lecture: 'panne', lignes: [] }), annees: connues };
    const pareil = silencieux && memesDonnees(nouveau, couts);
    if (!pareil) { couts = nouveau; ajouterColonnes(); }
    garderInstantane(ep);
    if (!pareil) maj();
  }
  // ---------------------------------------------------------------- état
  let donnees = null;
  let chargement = true;
  let erreur = null;
  // Onglets à deux niveaux : la recherche, les filtres, le tri et le défilement sont gardés dans l'onglet de la liste et repris au retour (un état illisible = départ habituel).
  // « liste/groupe/<id> » n'est qu'une adresse de passage : la liste reprend quand même son état. Rang 4 : « liste/suggestions » (Articles à grouper) reprend le sien aussi (recherche, filtres, tri, défilement,
  // départ « Poids € » déjà posé) au retour d'un onglet de rapprochement, tant que le filtre « Suggestions IA à valider » que l'adresse demande est encore allumé dans l'état gardé (sinon l'adresse l'emporte).
  const gardeBrute = seul === null ? departGarde(poste?.etat) : null;
  const gardeCandidate = gardeBrute && (filtre === null || (filtre === FILTRE_SUGGESTIONS && filtreEncorePose(gardeBrute.criteres))) ? gardeBrute : null;
  // AM3d : la liste seule (`achatsarticles/liste`, sans filtre d'adresse) lit ses réglages dans l'adresse (tri, filtres, recherche). L'adresse l'emporte : au moins un réglage reconnu = l'état de départ vient ENTIÈREMENT d'elle
  // (état gardé de l'onglet oublié), sauf si l'état gardé dit la même chose (il garde alors ses lignes dépliées, ses cases cochées et son défilement : Retour retrouve tout). Valeur inconnue : ignorée, avertissement en console.
  const lueAdresse = requete && filtre === null && seul === null && ouvrirGroupe === null ? etatDeRequete(requete) : null;
  if (lueAdresse?.ignores.length) console.warn('Adresse des Articles : réglages ignorés :', lueAdresse.ignores.join(', '));
  const dansAdresse = lueAdresse?.reconnus === true;
  const gardeDepart = dansAdresse && !(gardeCandidate && requeteDeEtat(gardeCandidate.criteres, gardeCandidate.tri ?? TRI_ARTICLES_DEFAUT) === requeteDeEtat(lueAdresse.criteres, lueAdresse.tri)) ? null : gardeCandidate;
  let defilementRepris = false;
  let retourVersArticle = null; // { id, nom } : la fenêtre « Groupe » a été ouverte par « Modifier » d'une fiche d'article ; sa fermeture ramène à cet onglet
  let dernierDefilement = Number.isFinite(gardeDepart?.defilement) ? gardeDepart.defilement : 0; // la DERNIÈRE position vue : garderEtat ne réécrit jamais celle du montage
  let criteres = gardeDepart ? gardeDepart.criteres : dansAdresse ? lueAdresse.criteres : filtre === FILTRE_SUGGESTIONS ? appliquerFiltreRapide(CRITERES_ARTICLES_VIDES, 'suggere') : CRITERES_ARTICLES_VIDES;
  let filtreAdresse = !dansAdresse && filtreEncorePose(criteres); // filtre venu de l'adresse : éteint, l'adresse redevient celle de la liste sans filtre
  let tri = gardeDepart?.tri ?? (dansAdresse ? lueAdresse.tri : TRI_ARTICLES_DEFAUT);
  let selection = gardeDepart?.selection ? [...gardeDepart.selection] : []; // les cases cochées reviennent avec la liste (rang 4) ; celles d'articles déjà rapprochés sont retirées au premier chargement
  // Les lignes d'article interne ouvertes ou fermées À LA MAIN (identifiant → vrai / faux), gardées dans l'onglet ; sans choix : repliée, sauf si la recherche ou le fournisseur l'ouvre (ouvertDOffice).
  let deplis = new Map(Object.entries(gardeDepart?.deplis ?? {}));
  let cleOuverture = null; // recherche et filtres d'articles : quand ils changent, les fermetures à la main sont oubliées (une nouvelle recherche rouvre)
  // Page à vues (07/12/2026). Une adresse (suggestions, un seul article, un groupe) ouvre toujours la vue « Articles ».
  const adresse = filtre !== null || seul !== null || ouvrirGroupe !== null;
  let vueId = !adresse && gardeDepart?.vue ? gardeDepart.vue : VUE_TOUS;
  let persoAttendu = !adresse ? (gardeDepart?.perso ?? null) : null;
  // Les statuts de négociation : la même lecture que la liste des fournisseurs (une seule règle). undefined = en lecture | null = illisible | Map article → { statut, inactivite }.
  let statuts;
  let numeroStatuts = 0;
  // « Avoir envisageable » : une seule lecture pour toute la liste, faite à la demande (`undefined` = pas encore lue) et refaite avec les statuts.
  let avoirs;
  let lectureAvoirs = null;
  let numeroAvoirs = 0;
  function lancerAvoirs() {
    const mien = ++numeroAvoirs;
    lectureAvoirs = (async () => {
      let r;
      try { r = await lireLesAvoirs(); } catch { r = { lecture: 'panne' }; }
      if (!vivant || mien !== numeroAvoirs) return;
      avoirs = r;
      maj();
    })();
    return lectureAvoirs;
  }
  const assurerAvoirs = () => lectureAvoirs ?? lancerAvoirs();
  const valeurAvoirArticle = (x) => (avoirs && statuts instanceof Map ? avoirArticle(statuts, avoirs, x).total : null);
  // « Coût de la hausse récente » : les carnets des négociations ouvertes et les coûts des hausses « à décider », lus seulement quand la colonne, le tri ou l'export en ont besoin.
  const suivi = suiviADecider({ lire: lireLesAnnuels, surLu: () => { if (vivant) maj(); } });
  const assurerRecents = () => (statuts instanceof Map ? suivi.assurer(statuts, [...statuts].filter(([, s]) => s.statut === 'a_decider').map(([id]) => id)) : Promise.resolve());
  const recentLu = () => suivi.lus() !== undefined;
  const valeurRecentArticle = (x) => (recentLu() && statuts instanceof Map ? recentArticle(statuts, suivi.ouverts(), suivi.lus(), x).total : null);
  async function chargerStatuts() {
    const mien = ++numeroStatuts;
    const ep = memoire?.epoque();
    if (lectureAvoirs) void lancerAvoirs();
    suivi.perimer();
    if (statuts === null) { statuts = undefined; maj(); }
    let r = null;
    try { r = await lireLesStatuts(); } catch (e) { console.warn('Articles : négociations indisponibles', e?.code ?? e?.message); }
    if (!vivant || mien !== numeroStatuts) return;
    if (r === null && statuts instanceof Map) return; // PERF1 · P1 : une relecture ratée garde les négociations affichées (« Réessayer » seulement sans rien à montrer)
    const nouveaux = statutsParArticle(r ?? null);
    const pareil = statuts instanceof Map && memesDonnees(nouveaux, statuts);
    if (!pareil) statuts = nouveaux;
    garderInstantane(ep);
    if (!pareil) maj();
  }
  const prefs = creerPreferencesListe({ typeListe: TYPE_LISTE, colonnes: COLONNES, etatValide, nomsFournis: VUES_ARTICLES.map((v) => v.nom), lireEtat: () => etatCourant(), raisonIllisible: BULLE_VUE_ILLISIBLE, depart: instantane?.valeur?.prefs ?? null,
    colonneTriee: () => COLONNES.find((c) => c.tri === tri.critere)?.id ?? null, vueFournie: () => vueArticles(vueId) });
  const colonnesAffichees = () => prefs.ids().map((id) => COLONNES.find((c) => c.id === id)).filter(Boolean);
  const etatCourant = () => ({ typeListe: TYPE_LISTE, vue: vueId, filtresAjoutes: filtresDeVue(criteres), recherche: criteres.recherche, tri: { critere: tri.critere, sens: tri.sens }, page: null, ligneOuverte: null });
  /** Quitter une de mes vues retire ses filtres (la recherche reste) et remet le tri et le départ de la vue fournie visée. */
  function quitterVuePerso() {
    if (!prefs.active()) return;
    prefs.activer(null);
    criteres = { ...CRITERES_ARTICLES_VIDES, recherche: criteres.recherche };
    tri = TRI_ARTICLES_DEFAUT;
    departPose = false;
    utilisateurAChange = criteres.recherche !== '';
  }
  function choisirVue(id) {
    sortirDuSeul();
    const perso = prefs.vuePerso(id);
    persoAttendu = null; // un choix fait pendant la lecture des vues enregistrées l'emporte
    quitterVuePerso();
    if (perso) {
      prefs.activer(perso);
      criteres = { ...CRITERES_ARTICLES_VIDES, ...JSON.parse(JSON.stringify(perso.etat.filtresAjoutes)), recherche: criteres.recherche };
      // Une vue enregistrée depuis l'ancienne vue « Négociations » s'ouvre sur « Articles » avec le filtre d'état « en cours ».
      criteres.statuts = vueEtStatutsDAvant(perso.etat.vue, criteres.statuts).statuts;
      tri = triRetire(perso.etat.tri) ? TRI_ARTICLES_DEFAUT : { ...perso.etat.tri }; // un tri retiré (« Surcoût sur un an ») : celui de départ
      utilisateurAChange = true;
    }
    poserDepart();
    maj();
  }
  let verrou = false; // garde-fou immédiat (double clic avant que l'écran ne se mette à jour)
  let suggestionsEnCours = false;
  // 090 (SIA) : la passe de suggestions par la porte du serveur. `passeAffichee` = la dernière passe lue (ici ou lancée ailleurs) ; `passeAilleurs` = une demande tenue par une autre fenêtre ou personne.
  let passeAffichee = null; let passeAilleurs = null; let arretDemande = false; let attenteAncienne = false; let minuteurEtat = 0;
  let erreurAction = '';
  let resultatIA = null;
  let fenetre = null;
  /** Bandeaux « Annuler » encore visibles : leurs identifiants sont retirés quand un article est validé ou repris entre-temps (« Annuler » donnerait une erreur fantôme). */
  const bandeaux = new Set();
  /** A75 : le filtre et le tri de départ du « Poids € » ne se posent qu'UNE fois, au premier chargement réussi (jamais aux relectures ni après un choix de la personne). */
  let departPose = false;
  /** AM3d : la requête du départ « Poids € » tel qu'il a été posé (gardée avec l'onglet) : tant que l'état est celui-là, l'adresse reste nue (le départ du logiciel n'est jamais écrit dans l'adresse). */
  // Une adresse qui dit la liste standard en toutes lettres (REQUETE_STANDARD) la garde : redevenue nue, le rechargement reposerait le départ « Poids € ».
  let requeteDepart = gardeDepart?.requeteDepart ?? (dansAdresse && requeteDeEtat(lueAdresse.criteres, lueAdresse.tri) === '' ? REQUETE_STANDARD : null);
  /** Vrai dès que la personne touche à la recherche, aux filtres (en un clic, fenêtre, pastilles, « Tout effacer », « Tout afficher », Poids €) ou au tri :
   *  le départ « Poids € » ne se pose plus (un booléen, pas une comparaison d'objets : « Tout afficher » remet le même objet vide). */
  // Garde l'état de la liste dans son onglet (recherche, filtres, tri, défilement) ; la vue d'un seul article ou l'ouverture d'un groupe (adresses de passage) n'écrasent jamais l'état de la liste.
  const garderEtat = (avecDefilement = false) => {
    if (seul !== null || ouvrirGroupe !== null || !poste?.garder) return;
    if (avecDefilement) dernierDefilement = Math.max(0, Math.round(conteneur.scrollTop));
    try { poste.garder({ vue: vueId, ...((prefs.active()?.id ?? persoAttendu) ? { perso: prefs.active()?.id ?? persoAttendu } : {}), criteres: JSON.parse(JSON.stringify(criteres)), tri: { critere: tri.critere, sens: tri.sens }, defilement: dernierDefilement, ...(requeteDepart !== null ? { requeteDepart } : {}), selection: [...selection], ...(deplis.size ? { deplis: Object.fromEntries(deplis) } : {}) }); } catch { /* l'état de l'onglet n'est pas gardé : la liste marche quand même */ }
  };
  // Mode « seul » (ouvert depuis la recherche globale) : un geste sur la recherche ou sur un filtre rend la liste entière (l'adresse redevient celle de la liste), sans remonter l'écran.
  const sortirDuSeul = () => { if (seul === null) return; seul = null; remplacerAdresse(ROUTE_LISTE); };
  let utilisateurAChange = filtreAdresse || seul !== null || gardeDepart !== null || dansAdresse; // A21 : un filtre venu de l'adresse est un choix ; le départ « Poids € » ne le remplace pas
  // AM3d : l'état de la liste (tri, filtres, recherche) dans l'adresse, sans entrée d'historique (même mécanique que les Factures). Écrit seulement quand la liste est dessinée et que la personne a agi (ou que l'adresse
  // portait des réglages) : l'adresse nue reste nue tant que rien n'a changé (le départ « Poids € » n'y est jamais écrit) ; un lien reçu garde ses réglages si la lecture échoue. La recherche attend 0,4 s après la dernière
  // frappe (ou la sortie du champ, ou Entrée) ; rien n'est écrit par une autre adresse (fiche d'un article, suggestions, un seul article).
  const adr = { minuterie: null, frappe: false };
  function ecrireAdresse() {
    if (adr.minuterie !== null) { clearTimeout(adr.minuterie); adr.minuterie = null; }
    if (!vivant || !utilisateurAChange || seul !== null || ouvrirGroupe !== null || chargement || erreur || !donnees) return;
    const s = segments();
    if (s.length !== 2 || s[0] !== 'achatsarticles' || s[1] !== 'liste') return; // jamais d'écriture par-dessus une autre page
    const r = requeteDeEtat(criteres, tri);
    // Départ « Poids € » posé puis retour à la liste standard : ce choix s'écrit, sinon le rechargement reposerait le départ.
    remplacerAdresse(ROUTE_LISTE, { requete: r === requeteDepart ? '' : r || (requeteDepart === null ? '' : REQUETE_STANDARD) });
  }
  function synchroniserAdresse() {
    if (adr.frappe) { adr.frappe = false; if (adr.minuterie !== null) clearTimeout(adr.minuterie); adr.minuterie = setTimeout(ecrireAdresse, 400); } else ecrireAdresse();
  }
  const surChampRecherche = (e) => { if (adr.minuterie !== null && e.target?.matches?.('input[type="search"]') && (e.type === 'focusout' || e.key === 'Enter')) ecrireAdresse(); };
  conteneur.addEventListener('focusout', surChampRecherche);
  conteneur.addEventListener('keydown', surChampRecherche);

  // ---------------------------------------------------------------- éléments fixes
  const compteur = h('span', { class: 'compteur-liste', 'aria-live': 'polite' });
  const boutonExporter = h('button', { type: 'button', class: 'bouton bouton-secondaire', disabled: true, dataset: { action: 'exporter-articles' }, onclick: () => exporter() }, icone('download', { taille: 16 }), 'Exporter');
  async function exporter() {
    if (statuts instanceof Map && (avoirs === undefined || !suivi.aJour(statuts))) { boutonExporter.disabled = true; await Promise.all([assurerAvoirs(), assurerRecents()]); if (!vivant) return; boutonExporter.disabled = false; }
    // Le fichier porte toutes les dates connues, même les colonnes cachées : celles qui ne sont pas à l'écran se lisent maintenant.
    let tous = couts;
    const autres = anneesManquantes(couts, anneesDesCouts(couts));
    if (autres.length) {
      boutonExporter.disabled = true;
      let r = null;
      try { r = await lireLesCouts(autres); } catch { r = null; }
      if (!vivant) return;
      boutonExporter.disabled = false;
      tous = avecAutresDates(tous, r);
    }
    exporterListe(affiches(), { couts: { annees: anneesDesCouts(tous), coutDe: (x, annee) => coutArticle(tous, x.article.id, annee) }, negociationDe: (x) => cellulesExport(statuts, x), poidsDe: (x) => MOTS_POIDS[x.poids?.classe] ?? '', avoirDe: (x) => celluleExportAvoir(statuts, avoirs, x), recentDe: (x) => celluleExportRecent(statuts, suivi.ouverts(), suivi.lus(), x) });
  }
  const boutonSuggestions = h('button', { type: 'button', class: 'bouton bouton-principal', disabled: true, dataset: { action: 'demander-suggestions' }, onclick: () => demander() }, icone('sparkles', { taille: 16 }), 'Demander des suggestions à l’IA');
  // A36 (décision de Jérôme du 29/11/2026) : table reflet des factures des fournisseurs, pas de bouton « + » (on n'y crée rien à la main).
  const zoneTitre = h('div', { class: 'titre-avec-aide zone-titre-vue' });
  const entete = enteteListe({ titre: zoneTitre, compteur, actions: [boutonExporter, boutonSuggestions] });
  const zoneStatuts = h('div', { class: 'bandeau-surcout', role: 'status', hidden: true, dataset: { role: 'negociations-panne' } });
  const texteAttente = h('span', { dataset: { role: 'attente-ia' } }, PHRASE_ATTENTE_DEBUT);
  const boutonArreter = h('button', { type: 'button', class: 'bouton bouton-secondaire bouton-petit', dataset: { action: 'arreter-ia' }, hidden: true, onclick: () => { arretDemande = true; boutonArreter.disabled = true; texteAttente.textContent = 'Arrêt demandé : l’étape en cours se termine d’abord.'; } }, 'Arrêter');
  const blocSuggestions = h('div', { class: 'aide bandeau-ia', role: 'status', hidden: true }, icone('sparkles', { taille: 16 }), texteAttente, boutonArreter);
  const blocIA = h('div', { class: 'bandeau-ia', role: 'status', hidden: true });
  const blocErreurAction = h('p', { class: 'erreur', role: 'alert', hidden: true });
  const blocTronque = h('p', { class: 'erreur', role: 'alert', hidden: true }, TEXTE_TRONQUE);
  const zoneEtat = h('div', { dataset: { role: 'zone-etat' } });
  // PERF1 · P1 : la relecture d'arrière-plan a échoué ; le dernier état lu reste affiché, avec son heure.
  const blocRelecture = h('p', { class: 'aide', role: 'status', hidden: true, dataset: { role: 'relecture-impossible' } });
  const zoneVide = h('div', { class: 'etat-vide carte-section', role: 'status', hidden: true });
  const zoneTableau = h('div', { class: 'zone-affaires' });
  const barreAction = h('div', { class: 'barre-action-articles', role: 'region', 'aria-label': 'Articles cochés', hidden: true });
  const page = h('div', { class: 'page page-affaires page-rapprochements', dataset: { module: 'achats', ecran: 'articles' } });

  // occupe: false : ouvre une fenêtre et attend l'utilisateur (la fenêtre travaille, pas ce bouton)
  const boutonFiltres = h('button', { occupe: false, type: 'button', class: 'bouton bouton-secondaire', dataset: { action: 'ouvrir-filtres' }, onclick: () => ouvrirLesFiltres() });
  const groupeRapides = h('div', { class: 'filtres-rapides', role: 'group', 'aria-label': 'Filtrer les articles' });
  const zonePastilles = h('div', { class: 'pastilles-actives' });
  // A75 : liste « Poids € » (classes A / B / C), créée UNE fois, à côté des filtres en un clic ; `maj()` la met à jour.
  const poids = comboPoids({ choisis: [], surChange: (classes) => { sortirDuSeul(); utilisateurAChange = true; criteres = { ...criteres, poids: classes }; maj(); } });
  const vuesEtPoids = h('div', { class: 'vues-et-poids' }, groupeRapides, poids.element);
  const selecteurTri = h('select', { class: 'champ champ-tri', 'aria-label': 'Trier par', dataset: { role: 'tri' },
    onchange: (e) => { const c = criteresDeTri().find((x) => x.id === e.target.value); if (c) { utilisateurAChange = true; tri = { critere: c.id, sens: c.sens }; maj(); } } });
  const boutonSens = h('button', { type: 'button', class: 'bouton-icone bouton-tri-sens', dataset: { action: 'sens-tri' }, onclick: () => { utilisateurAChange = true; tri = { critere: tri.critere, sens: tri.sens === 'asc' ? 'desc' : 'asc' }; maj(); } });
  const barre = barreListe({
    recherche: { placeholder: 'Rechercher un article', libelleAria: 'Rechercher un article', valeur: criteres.recherche, surSaisie: (v) => { sortirDuSeul(); utilisateurAChange = true; criteres = { ...criteres, recherche: v }; adr.frappe = true; maj(); } },
    elements: { filtres: boutonFiltres, colonnes: prefs.bouton, vues: vuesEtPoids, pastilles: zonePastilles },
    tri: h('div', { class: 'selecteur-tri' }, selecteurTri, boutonSens),
  });
  // Coût des hausses non lu (panne, ou liste trop longue) : la liste reste affichée, un vrai bouton « Réessayer » relance cette seule lecture.
  const blocCouts = h('div', { class: 'zone-bandeau-cout', hidden: true });
  const zoneContenu = h('div', { dataset: { role: 'zone-contenu' }, hidden: true }, barre.element, blocCouts, zoneStatuts, zoneVide, zoneTableau, barreAction);

  page.append(entete,
    blocSuggestions, blocIA, blocErreurAction, blocTronque, blocRelecture, zoneEtat, zoneContenu);
  vider(conteneur);
  conteneur.append(page);

  // ---------------------------------------------------------------- calculs
  const listeDe = (d) => construireListe(d.articles, d.rapprochements, d.references, statistiquesLignes(d.lignes), poidsEtat === 'ok' ? poidsLu.poids : null);
  const liste = () => (donnees ? listeDe(donnees) : []);
  // 040 : l'adresse de la personne connectée (« Refusé par toi ») ; vide tant qu'elle n'est pas lue (la pastille dit alors le prénom).
  let moi = '';
  // PERF1 · P1 : l'instantané (s'il y en a un) remet tout de suite la liste, le « Poids € », le coût des hausses et les négociations de la visite d'avant.
  let luA = null; // heure de la dernière lecture réussie de la liste
  let epoqueLecture; // l'époque des écritures notée au départ de la lecture principale (relecture Fable : une lecture partie avant une écriture n'est jamais rangée)
  /** `ep` : l'époque notée au départ d'une lecture secondaire (poids, coût des hausses, négociations) ; elle doit être celle de la lecture principale. */
  function garderInstantane(ep) {
    if (!donnees || !memoire) return;
    if (ep !== undefined && ep !== epoqueLecture) return;
    memoire.garder(cleMemoire(), { donnees, poidsEtat: poidsEtat === 'ok' || poidsEtat === 'absent' ? poidsEtat : null, poidsLu, couts: couts?.lecture === 'ok' || couts?.lecture === 'trop' ? couts : undefined,
      statuts: statuts instanceof Map ? statuts : undefined, moi, prefs: prefs.instantane() ?? instantane?.valeur?.prefs ?? null }, { epoque: epoqueLecture, lueA: luA });
  }
  function montrerRelecture(ratee) {
    blocRelecture.hidden = !ratee || !donnees;
    blocRelecture.textContent = ratee && donnees ? texteRelectureImpossible(luA) : '';
  }
  if (instantane) {
    const v = instantane.valeur;
    donnees = v.donnees; poidsEtat = v.poidsEtat; poidsLu = v.poidsLu ?? poidsLu; couts = v.couts; anneesDemandees = couts?.lues ?? null; ajouterColonnes(); statuts = v.statuts; moi = v.moi ?? '';
    luA = instantane.quand; // l'heure de la lecture principale de la visite d'avant
    epoqueLecture = memoire.epoque();
    chargement = false;
    poserDepart();
  }
  // 040 : les refus en cours de la lecture, pour la pastille « Refusé par … » et la fenêtre Association. Les noms des membres de l'espace ne sont pas lus
  // ici (module à un seul compte, sans identifiant d'espace) : le prénom vient de l'adresse (prenomDe, repli b).
  const contexteRefus = () => ({ parArticle: refusParArticle(donnees?.refus), moi, membres: null, references: donnees?.references ?? [] });
  /** Les articles que l'écran retient, à plat (l'export) : les lignes du tableau qui ne sont pas grisées « hors filtre ». */
  function affiches() {
    const toute = liste();
    if (seul !== null) return toute.filter((x) => String(x.article.id) === String(seul));
    const ids = idsDansLeFiltre(arbre(toute));
    return trierAvecNegociation(toute.filter((x) => ids.has(x.article.id)), tri, statuts, valeurCoutArticle, valeurAvoirArticle, valeurRecentArticle);
  }
  /** « Mes favoris » : l'article du fournisseur est en favori, ou l'article interne auquel il est relié (lien validé). */
  const articleEnFavori = (x) => estFavori(GENRE_ARTICLE, x.article.id) || Boolean(x.reference && estLienValide(x, x.reference.id) && estFavori(GENRE_ARTICLE_INTERNE, x.reference.id));
  /** Les lignes de premier niveau du tableau à déplier. « Rapprochés » : les lignes retenues sont celles de lignesAssociations (mêmes règles de filtre qu'avant). */
  function arbre(toute) {
    const outils = { liste: toute, tri, statuts, valeurCoutArticle, valeurCoutGroupe, valeurAvoirArticle, valeurRecentArticle };
    if (seul !== null) return construireArbre({ ...outils, entier: false, passants: toute.filter((x) => String(x.article.id) === String(seul)) });
    const parAssociation = vueAssociationsActive(criteres);
    // En « Rapprochés », « Article » et « Acheté » portent sur l'article interne (lignesAssociations) : pas une seconde fois article par article. « Prix » porte sur le prix affiché de chaque ligne.
    const criteresArticles = parAssociation ? { ...criteres, article: '', acheteDe: '', acheteA: '' } : criteres;
    return construireArbre({ ...outils, passants: filtrerNegociation(filtrerArticles(garderFavoris(surPrixAffiche(toute), criteres, articleEnFavori), criteresArticles), statuts, criteres),
      associations: parAssociation ? lignesAssociations(toute, criteres, tri) : null });
  }
  function majTitre() {
    const perso = prefs.active();
    const cle = JSON.stringify([perso?.id ?? vueId, perso?.nom ?? '']);
    // Le bouton n'est refait que si son nom change : un menu ouvert ne se retrouve pas sans bouton à chaque lecture.
    if (zoneTitre.dataset.cle === cle) return;
    zoneTitre.dataset.cle = cle;
    remplir(zoneTitre, boutonVue({ nom: perso?.nom ?? vueArticles(vueId).nom, courante: perso?.id ?? vueId, surChoix: choisirVue,
      groupes: () => [{ titre: 'Vues fournies', vues: VUES_ARTICLES.map((v) => ({ id: v.id, nom: v.nom, lisible: true, })) }, prefs.groupeMesVues()],
      surEnregistrer: () => { void prefs.enregistrerNouvelle(); }, surRetirer: (id) => { void prefs.retirer(id); } }), iconeInfo(EXPLICATION, 'articles'));
  }

  // ---------------------------------------------------------------- affichage
  function maj() {
    if (!vivant) return;
    const toute = liste();
    const prete = !chargement && !erreur && !!donnees;
    if (prete && !donnees.tronque) annoncerCompteur(CLE_COMPTEUR_ARTICLES, comptesFiltres(toute).suggere); // le compteur du menu suit la liste lue (A21)
    if (filtreAdresse && !filtreEncorePose(criteres)) { filtreAdresse = false; remplacerAdresse(ROUTE_LISTE); }
    synchroniserAdresse();
    const avecDonnees = prete && toute.length > 0;
    boutonExporter.disabled = !avecDonnees;
    boutonSuggestions.disabled = suggestionsEnCours || !!passeAilleurs || chargement || !!erreur || !donnees;
    boutonSuggestions.setAttribute('aria-busy', suggestionsEnCours ? 'true' : 'false');
    remplir(boutonSuggestions, icone('sparkles', { taille: 16 }), suggestionsEnCours || passeAilleurs ? TEXTE_BOUTON_EN_COURS : 'Demander des suggestions à l’IA');
    majTitre();
    compteur.textContent = avecDonnees ? texteCompteur(toute) : '';
    blocSuggestions.hidden = !suggestionsEnCours && !passeAilleurs;
    boutonArreter.hidden = !suggestionsEnCours || !passeAffichee;
    if (passeAilleurs && !suggestionsEnCours) texteAttente.textContent = phraseDejaEnCours(passeAilleurs, moi);
    else if (suggestionsEnCours && passeAffichee) texteAttente.textContent = arretDemande ? 'Arrêt demandé : l’étape en cours se termine d’abord.' : phraseAttente(passeAffichee);
    else if (suggestionsEnCours) texteAttente.textContent = attenteAncienne ? PHRASE_ATTENTE_SUPABASE : PHRASE_ATTENTE_DEBUT;
    blocIA.hidden = resultatIA === null;
    blocErreurAction.hidden = !erreurAction; blocErreurAction.textContent = erreurAction;
    // « Réessayer » seulement quand une nouvelle lecture peut aider (panne) ; liste trop longue : rien à réessayer (même règle que Fournisseurs).
    const bandeau = estCout(tri.critere) || prefs.ids().some(estCout) ? bandeauCout(couts, () => chargerCouts()) : null;
    blocCouts.hidden = !bandeau;
    remplir(blocCouts, bandeau);
    blocTronque.hidden = !(donnees?.tronque || (poidsEtat === 'ok' && poidsLu.tronque));

    // Chargement, erreur ou liste vide : un message à la place du contenu.
    if (chargement) remplir(zoneEtat, h('div', { class: 'chargement-bloc', role: 'status', dataset: { etat: 'chargement' } }, h('span', { class: 'rond-chargement' }), h('span', { class: 'aide' }, TEXTE_CHARGEMENT_ARTICLES)));
    else if (erreur) remplir(zoneEtat, h('div', { class: 'carte-section', role: 'alert', dataset: { etat: 'erreur' } }, h('p', { class: 'erreur' }, erreur),
      h('button', { type: 'button', class: 'bouton bouton-secondaire', dataset: { action: 'reessayer' }, onclick: () => charger() }, icone('refresh-cw', { taille: 16 }), 'Réessayer')));
    else if (prete && toute.length === 0) remplir(zoneEtat, h('div', { class: 'etat-vide carte-section', role: 'status', dataset: { etat: 'vide' } }, h('p', {}, TEXTE_VIDE)));
    else if (!donnees) { /* la carte d'état de l'accès reste affichée */ } else vider(zoneEtat);
    zoneContenu.hidden = !avecDonnees;
    page.classList.toggle('avec-barre', avecDonnees && analyserSelection(toute, selection).type !== 'aucune');
    if (!avecDonnees) return;

    // Barre : filtres en un clic (avec leur nombre), « Filtres », pastilles, tri.
    const n = nombreFiltresArticles(criteres) + pastillesNegociation(criteres).length;
    remplir(boutonFiltres, icone('funnel', { taille: 16 }), 'Filtres', n > 0 ? h('span', { class: 'compteur-filtres' }, String(n)) : null);
    const comptes = comptesFiltres(toute);
    const actif = filtreRapideActif(criteres);
    remplir(groupeRapides, FILTRES_RAPIDES.map((f) => h('button', { type: 'button', class: 'filtre-rapide', 'aria-pressed': String(actif === f.id), dataset: { filtre: f.id },
      onclick: () => { sortirDuSeul(); utilisateurAChange = true; criteres = appliquerFiltreRapide(criteres, f.id); maj(); } },
    f.etincelle ? icone('sparkles', { taille: 14 }) : null, f.libelle, h('span', { class: 'filtre-rapide-nombre' }, String(comptes[f.id])))));
    // A75 : « Poids € » : nombres sur toute la liste ; grisée avec sa raison quand la base ne le calcule pas (base Supabase, migration 035 pas installée).
    // Pendant le calcul (la liste est déjà là) : « Poids € : calcul… », grisé, sans phrase dessous ; panne passagère : sa phrase et « Réessayer ».
    poids.maj({ choisis: criteres.poids ?? [], comptes: comptesPoids(toute.map((x) => x.poids?.classe)), enCours: poidsEtat === null || poidsEtat === 'calcul',
      desactive: poidsEtat === 'absent' || poidsEtat === 'erreur', raison: poidsEtat === 'erreur' ? TEXTE_POIDS_ERREUR : TEXTE_POIDS_INDISPONIBLE,
      reessayer: poidsEtat === 'erreur' ? () => { void chargerPoids(); } : null });
    const parAssociation = vueAssociationsActive(criteres);
    const pastilles = [...pastillesArticles(criteres, parAssociation).filter((p) => actif === null || p.cle !== 'etats'), ...pastillesNegociation(criteres)];
    const uneLigne = seul !== null ? liste().find((x) => String(x.article.id) === String(seul)) : null;
    remplir(zonePastilles,
      seul !== null ? h('span', { class: 'pastille-filtre', dataset: { role: 'pastille-article-seul' } }, uneLigne ? `Article fournisseur : ${uneLigne.designationAffichee}` : 'Article fournisseur : introuvable',
        h('button', { type: 'button', class: 'pastille-retrait', 'aria-label': 'Voir tous les articles', onclick: () => naviguer(ROUTE_LISTE) }, icone('x', { taille: 12 }))) : null,
      pastilles.map((p) => h('span', { class: 'pastille-filtre', dataset: { pastille: `${p.cle}-${p.valeur}` } }, libellePastille(p),
      h('button', { type: 'button', class: 'pastille-retrait', 'aria-label': `Retirer le filtre : ${p.libelle}`, onclick: () => { utilisateurAChange = true; criteres = p.cle === 'statuts' || p.cle === 'aRelancer' ? retirerPastilleNegociation(criteres, p) : retirerPastille(criteres, p); maj(); } }, icone('x', { taille: 12 })))),
    pastilles.length > 1 ? h('button', { type: 'button', class: 'bouton bouton-discret bouton-petit', onclick: () => { utilisateurAChange = true; criteres = { ...CRITERES_ARTICLES_VIDES, recherche: criteres.recherche }; maj(); } }, 'Tout effacer') : null);
    // A39 : les critères « de colonne seulement » (menu: false) ne sont proposés que s'ils sont le critère courant (clic sur l'en-tête de leur colonne).
    remplir(selecteurTri, criteresDeTri().filter((o) => o.id === tri.critere || (o.menu !== false && (o.id !== 'nouvelles' || prefs.ids().includes('nouvelles')))).map((o) => h('option', { value: o.id }, `Trier par : ${o.libelle}`)));
    selecteurTri.value = tri.critere;
    const croissant = tri.sens === 'asc';
    boutonSens.title = `Sens du tri : ${croissant ? 'croissant' : 'décroissant'}`;
    boutonSens.setAttribute('aria-label', `Sens du tri : ${croissant ? 'croissant' : 'décroissant'}. Inverser le sens`);
    remplir(boutonSens, icone(croissant ? 'arrow-up' : 'arrow-down', { taille: 16 }));

    // Tableau : à déplier.
    const lignes = arbre(toute);
    const nb = lignes.length;
    // Un filtre d'état posé sans les statuts (en lecture ou illisibles) : la liste reste entière, le bandeau le dit.
    const filtreEnAttente = pastillesNegociation(criteres).length > 0 && !(statuts instanceof Map);
    zoneStatuts.hidden = !(filtreEnAttente || (statuts === null && (prefs.ids().some((id) => id === 'negociation' || id === 'nouvelles' || id === 'avoir' || id === 'recent'))));
    if (!zoneStatuts.hidden) remplir(zoneStatuts, h('span', { class: 'aide' }, [statuts === null ? TEXTE_NEGOCIATIONS_ILLISIBLES : TEXTE_NEGOCIATIONS_EN_LECTURE, filtreEnAttente ? TEXTE_FILTRE_ETAT_NON_APPLIQUE : ''].filter(Boolean).join(' ')),
      statuts !== null ? null : h('button', { type: 'button', class: 'bouton bouton-secondaire', dataset: { action: 'reessayer-negociations' }, onclick: () => chargerStatuts() }, icone('refresh-cw', { taille: 16 }), 'Réessayer'));
    const toutVoir = h('button', { type: 'button', class: 'bouton bouton-secondaire', dataset: { action: 'tout-afficher' }, title: 'Retire les filtres et montre toutes les lignes', onclick: () => { utilisateurAChange = true; criteres = CRITERES_ARTICLES_VIDES; maj(); } }, 'Voir toutes les lignes');
    const vide = nb === 0 ? [h('p', {}, texteAucunResultat(criteres)), (donnees?.horsArticles ?? 0) > 0 && String(criteres.recherche ?? '').trim() ? h('p', { class: 'aide', dataset: { role: 'aucun-frais' } }, TEXTE_PAS_UN_ARTICLE) : null, toutVoir] : null;
    zoneVide.hidden = !vide;
    if (vide) remplir(zoneVide, vide);
    if (nb === 0) vider(zoneTableau);
    else remplir(zoneTableau, tableauArticles(lignes, toute));
    majCoches();
    if (anneesDemandees && anneesAffichees().some((a) => !anneesDemandees.includes(a))) void chargerCouts(true); // une date de plus est montrée ou triée
    if (tri.critere === 'avoir' || prefs.ids().includes('avoir')) void assurerAvoirs();
    if (tri.critere === 'recent' || prefs.ids().includes('recent')) void assurerRecents();
    majBarreAction();
    garderEtat();
    if (!defilementRepris) { defilementRepris = true; const d = gardeDepart?.defilement; if (Number.isFinite(d) && d > 0) conteneur.scrollTop = d; } // position de défilement reprise une seule fois
  }

  /**
   * A39 : en-têtes d'un tableau. Chaque en-tête porte le bouton de tri (clic = trier, re-clic = sens inverse) et, à côté, l'entonnoir qui ouvre « Filtres » sur le groupe
   * de la colonne (en couleur quand la colonne est filtrée). Cliquer l'entonnoir ne trie pas.
   */
  function entetes(colonnes, parAssociation) {
    return colonnes.map((c) => h('th', { scope: 'col', class: c.classe ?? '', dataset: { colonne: c.id }, 'aria-sort': tri.critere === c.tri ? (tri.sens === 'asc' ? 'ascending' : 'descending') : 'none' },
      h('div', { class: 'entete-colonne' },
        h('button', { type: 'button', class: 'tri', dataset: { tri: c.tri }, onclick: () => { utilisateurAChange = true; tri = triApresClic(tri, c.tri); maj(); } },
          c.cout ? TITRE_COUT : c.libelle, tri.critere === c.tri ? icone(tri.sens === 'asc' ? 'arrow-up' : 'arrow-down', { taille: 12 }) : null),
        c.id === 'avoir' ? iconeInfo(TEXTES_AVOIR.colonne, c.libelle) : c.id === 'recent' ? iconeInfo(TEXTES_COUT_RECENT.infoArticle, c.libelle) : c.cout ? [iconeInfo(infoCoutArticle(c.cout), c.libelle), h('span', { class: 'sr-only', role: 'status', dataset: { role: 'cout-statut' } }, couts === undefined ? TEXTE_COUT_EN_LECTURE : '')]
          : [c.id === 'poids' ? iconeInfo(TEXTE_POIDS_CLASSES, c.libelle, { roleTexte: 'info-poids' }) : null, entonnoirColonne({ colonne: c.id, libelle: c.libelle, filtree: c.id === 'negociation' ? (criteres.statuts?.length ?? 0) > 0 : c.id === 'nouvelles' ? criteres.aRelancer === true : colonneFiltreeArticle(criteres, c.id, parAssociation), auClic: (colonne) => { void ouvrirLesFiltres(colonne); } })]),
      c.cout ? sousTitreCout(c.cout) : null));
  }

  /** La case « Dernier prix HT » d'un article validé : le prix ramené à l'unité de l'article interne (comme la fiche), le prix facturé dessous s'il diffère, « le moins cher ». */
  function prixValide(x, moinsCher) {
    const net = x.stats.dernierPrix;
    const ramene = prixRamene(net, x.rapprochement.coefficient);
    // Décision du 07/12/2026 : le prix dit son unité (celle de l'article interne), le prix facturé dessous dit la sienne, avec la même fonction.
    return [ramene !== null ? prixAvecUnite(ramene, x.reference.unite_reference, { libelle: 'Dernier prix HT' }) : ouManque(euros(ramene), BULLES_ARTICLES.prix, 'Dernier prix HT'),
      ramene !== null && Math.abs(ramene - net) > 1e-9 ? h('span', { class: 'aide arbre-sous', dataset: { role: 'prix-facture' } }, 'facturé ', prixAvecUnite(net, x.article.unite, { libelle: 'Prix facturé' })) : null,
      // Un moins cher qui n'est qu'une suggestion de l'IA le dit : « à valider » (il compte dans la comparaison, l'outil avertit sans bloquer).
      moinsCher ? h('span', { class: 'arbre-sous' }, h('span', { class: 'badge badge-succes', dataset: { role: 'moins-cher' } }, TEXTE_BADGE_MOINS_CHER.toLowerCase()),
        estSuggere(x) ? [' ', h('span', { class: 'badge badge-attention', dataset: { role: 'moins-cher-a-valider' } }, 'à valider')] : null) : null];
  }

  /** `noeuds` : les lignes de premier niveau (arbre.js). */
  function tableauArticles(noeuds, toute) {
    const tailles = taillesGroupes(toute), taillesSuggestions = taillesAvecSuggestions(toute);
    const refus = contexteRefus();
    const colonnes = colonnesAffichees();
    const groupes = groupesDe(toute);
    const parAssociation = vueAssociationsActive(criteres);
    const cle = JSON.stringify([criteres.recherche, criteres.article, criteres.fournisseurs]);
    if (cleOuverture !== null && cle !== cleOuverture) for (const [id, v] of deplis) { if (!v) deplis.delete(id); }
    cleOuverture = cle;

    // L'étoile suit la fiche que la ligne ouvre : l'article interne d'un « Sans équivalent », sinon l'article du fournisseur.
    const etoileArticle = (x, enfant) => (!enfant && sansEquivalent(x, groupes) ? etoileFavori(GENRE_ARTICLE_INTERNE, x.reference.id, x.reference.nom) : etoileFavori(GENRE_ARTICLE, x.article.id, x.designationAffichee));
    const nomArticle = (x, enfant, hors) => {
      const interne = !enfant && sansEquivalent(x, groupes);
      const nom = interne ? x.reference.nom : x.designationAffichee;
      return [h('button', { type: 'button', class: 'lien-ligne', 'aria-label': `Ouvrir : ${x.designationAffichee}`, onclick: () => (enfant && estSuggere(x) ? ouvrirArticleLu(x) : ouvrir(x)) },
        h('span', { class: 'cellule-nom', title: interne ? x.article.designation : libelleAvecSurvol(x.article.nom_court, x.article.designation).titre || null }, nom)),
      // « Sans équivalent » : la ligne porte le nom de l'article interne ; la désignation du fournisseur reste écrite dessous quand elle diffère.
      interne && x.designationAffichee !== nom ? h('span', { class: 'aide arbre-sous' }, x.designationAffichee) : null,
      x.article.reference ? h('span', { class: 'aide' }, ` · réf. ${x.article.reference}`) : null,
      x.article.unite?.trim() ? h('span', { class: 'aide' }, ` · ${x.article.unite.trim()}`) : null,
      hors ? h('span', { class: 'aide arbre-sous', dataset: { role: 'hors-filtre' } }, 'hors filtre') : null];
    };
    const cellules = {
      article: (x, enfant, o) => h('td', { dataset: { libelle: 'Article fournisseur' } },
        h('div', { class: `arbre-nom${enfant ? ' arbre-enfant' : ''}` },
          h('span', { class: 'arbre-marge', 'aria-hidden': 'true' }, enfant ? '↳' : ''), h('div', {}, nomArticle(x, enfant, o.hors)), h('span', { class: 'arbre-gestes' }, etoileArticle(x, enfant), crayonEtiquette(x)))),
      fournisseur: (x) => h('td', { dataset: { libelle: 'Fournisseur' }, title: libelleAvecSurvol(x.article.fournisseurs?.nom_court, x.fournisseur).titre || null }, x.fournisseurAffiche),
      prix: (x, enfant, o) => h('td', { class: 'montant', dataset: { libelle: 'Dernier prix HT', role: 'prix-article' } }, (x.etat === 'valide' && x.reference && estLienValide(x, x.reference.id)) || estSuggere(x) ? prixValide(x, o.moinsCher) : (prixAvecUnite(x.stats.dernierPrix, x.article.unite, { libelle: 'Dernier prix HT' }) ?? ouManque(euros(x.stats.dernierPrix), BULLES_ARTICLES.prix, 'Dernier prix HT'))),
      achete: (x) => h('td', { class: 'montant cellule-achete', dataset: { libelle: libelleAchete() } }, h('span', { class: 'texte-achete' }, acheteOuManque(texteAchete(x)))),
      poids: (x) => celluleDePoids(x.poids?.classe ?? null),
      // Ligne dépliée : le groupe est déjà dit par la ligne parent ; la case reste vide.
      rapprochement: (x, enfant) => h('td', { class: 'cellule-pastille', dataset: { libelle: 'Rapprochement' } },
        enfant ? (estSuggere(x) ? celluleSuggestion(x) : null) : pastillesDeLigne(pastillesLigne(x, tailles, taillesSuggestions, refus), { etat: x.etat, nom: x.designationAffichee, ouvrirFiche: () => ouvrir(x) })),
      negociation: (x) => h('td', { dataset: { libelle: 'État de la négociation', role: 'etat-negociation' } }, celluleEtat(x)),
      nouvelles: (x) => h('td', { dataset: { libelle: 'Sans nouvelles depuis', role: 'sans-nouvelles' } }, celluleNouvelles(x)),
      recent: (x) => h('td', { class: 'montant', dataset: { libelle: TEXTES_COUT_RECENT.libelle, role: 'recent-liste-article' } }, celluleRecent(x)),
      avoir: (x) => h('td', { class: 'montant', dataset: { libelle: TEXTES_AVOIR.libelle, role: 'avoir-liste-article' } }, celluleAvoir(x)),
    };

    const caseCout = (c, cout, role) => h('td', { class: 'montant col-cout', dataset: { libelle: c.libelle, role, annee: c.cout } }, celluleCout(cout, c.cout));
    function ligneArticle(x, { enfant = false, hors = false, moinsCher = false, debutSuggestions = false } = {}) {
      const id = x.article.id;
      const coche = selection.includes(id);
      const association = !enfant && sansEquivalent(x, groupes) ? x.reference.id : null;
      const suggestion = enfant && estSuggere(x);
      return h('tr', { class: `ligne-liste ligne-statique${enfant ? ' ligne-enfant' : ''}${suggestion ? ' ligne-suggestion' : ''}${suggestion && debutSuggestions ? ' ligne-suggestion-debut' : ''}${hors ? ' ligne-hors-filtre' : ''}${coche ? ' ligne-cochee' : ''}`, dataset: { article: id, ...(association ? { association } : {}), ...(enfant ? { parent: x.reference.id } : {}) },
        tabIndex: 0, 'aria-label': `Ouvrir : ${x.designationAffichee}, ${x.fournisseurAffiche}`, onclick: surOuverture(() => (suggestion ? ouvrirArticleLu(x) : ouvrir(x))), onkeydown: surOuverture(() => (suggestion ? ouvrirArticleLu(x) : ouvrir(x))) },
        h('td', { class: 'cellule-coche' }, h('label', { class: 'coche-article' }, h('input', { type: 'checkbox', checked: coche, 'aria-label': `Cocher : ${x.designationAffichee}, ${x.fournisseurAffiche}`, onchange: () => bascule(id) }))),
        colonnes.map((c) => (c.cout ? caseCout(c, coutDeLArticle(x, c.cout), 'cout-article') : cellules[c.id](x, enfant, { hors, moinsCher }))));
    }

    function ligneGroupe(noeud, ouvert) {
      const g = noeud.groupe;
      const ouvrirGroupeLigne = () => ouvrirLigneAssociation(g, toute);
      const nomManquant = !g.nom?.trim();
      const nomGroupe = nomManquant ? 'nom non renseigné' : g.nom;
      const cellulesGroupe = {
        article: () => h('td', { dataset: { libelle: 'Article interne' } }, h('div', { class: 'arbre-nom' },
          h('button', { type: 'button', class: 'arbre-triangle', 'aria-expanded': String(ouvert), 'aria-label': `${ouvert ? 'Replier' : 'Déplier'} : ${nomGroupe}`, dataset: { deplier: g.referenceId },
            onclick: () => deplier(g.referenceId, !ouvert) }, icone(ouvert ? 'chevron-down' : 'chevron-right', { taille: 16 })),
          h('div', {}, h('button', { type: 'button', class: 'lien-ligne', 'aria-label': `Ouvrir l’article interne : ${nomGroupe}`, onclick: ouvrirGroupeLigne }, h('span', { class: 'cellule-nom' }, nomManquant ? valeurManquante(BULLE_NOM_PROPOSE, 'Nom de l’article interne') : h('b', {}, g.nom))),
            g.references.length > 0 ? h('span', { class: 'aide association-refs' }, texteReferencesAssociation(g)) : null), h('span', { class: 'arbre-gestes' }, etoileFavori(GENRE_ARTICLE_INTERNE, g.referenceId, nomGroupe)))),
        fournisseur: () => h('td', { dataset: { libelle: 'Fournisseurs' }, title: g.fournisseursAffiches.join(', ') }, texteFournisseursGroupe(g)),
        prix: () => h('td', { class: 'montant', dataset: { libelle: 'Dernier prix HT', role: 'prix-association' } }, g.prixMin !== null ? [avecUnite(textePrixAssociation(g), g.articles[0].reference.unite_reference, { libelle: 'Dernier prix HT' }),
          // Le prix le plus bas est celui d'une suggestion : le signe « à valider » se voit aussi sur la ligne parent repliée (dessin du 06/12/2026).
          g.moinsCherSuggere ? h('span', { class: 'arbre-sous' }, h('span', { class: 'badge badge-attention', title: 'Le prix le plus bas est celui d’une suggestion de l’IA, pas encore validée', dataset: { role: 'moins-cher-a-valider-parent' } }, 'à valider')) : null] : ouManque(textePrixAssociation(g), BULLES_ARTICLES.prixGroupe, 'Dernier prix HT')),
        achete: () => h('td', { class: 'montant cellule-achete', dataset: { libelle: libelleAchete() } }, h('span', { class: 'texte-achete' }, acheteOuManque(texteAcheteAssociation(g)))),
        poids: () => celluleDePoids(g.classe ?? null),
        // A75 : même règle que les lignes d'articles (pastillesReference) : « Article interne · N », puis « ✨ N suggestions » s'il en reste.
        rapprochement: () => h('td', { class: 'cellule-pastille', dataset: { libelle: 'Rapprochement' } },
          // Un article interne PROPOSÉ (aucun article validé) : la seule pastille « ✨ N suggestions » (décision prise seul, pas de « Article interne · N » : rien n'est validé).
          pastillesDeLigne(pastillesReference({ nom: g.nom, nbValides: g.nbValides, nbSuggeres: g.nbSuggeres, avecNom: false }).filter((p) => g.nbValides > 0 || p.sorte === 'suggestions'), { nom: `l’article interne ${nomGroupe}`, ouvrirFiche: ouvrirGroupeLigne })),
        negociation: () => h('td', { dataset: { libelle: 'État de la négociation', role: 'etat-negociation' } }, valeurManquante(BULLE_ETAT_GROUPE, 'État de la négociation')),
        nouvelles: () => h('td', { dataset: { libelle: 'Sans nouvelles depuis', role: 'sans-nouvelles' } }, valeurManquante(BULLE_ETAT_GROUPE, 'Sans nouvelles depuis')),
        recent: () => h('td', { class: 'montant', dataset: { libelle: TEXTES_COUT_RECENT.libelle, role: 'recent-liste-association' } }, valeurManquante(BULLE_AVOIR_GROUPE, TEXTES_COUT_RECENT.libelle)),
        avoir: () => h('td', { class: 'montant', dataset: { libelle: TEXTES_AVOIR.libelle, role: 'avoir-liste-association' } }, valeurManquante(BULLE_AVOIR_GROUPE, TEXTES_AVOIR.libelle)),
      };
      return h('tr', { class: 'ligne-liste ligne-statique ligne-association', dataset: { association: g.referenceId }, tabIndex: 0, 'aria-label': `Ouvrir l’article interne : ${nomGroupe}`,
        onclick: surOuverture(ouvrirGroupeLigne), onkeydown: surOuverture(ouvrirGroupeLigne) },
        h('td', { class: 'cellule-coche' }, h('label', { class: 'coche-article' }, h('input', { type: 'checkbox', 'aria-label': `Cocher les articles de : ${nomGroupe}`, dataset: { groupe: g.referenceId, membres: JSON.stringify(noeud.enfants.map((x) => x.article.id)) },
          onchange: (e) => {
            basculeGroupe(noeud.enfants.map((x) => x.article.id), e.target.checked);
            // Rien de coché sans qu'on le voie : les lignes « hors filtre » se montrent.
            if (e.target.checked && !ouvert && noeud.horsFiltre.size > 0) { deplier(g.referenceId, true); [...zoneTableau.querySelectorAll('input[data-groupe]')].find((c) => c.dataset.groupe === g.referenceId)?.focus({ preventScroll: true }); }
          } }))),
        colonnes.map((c) => (c.cout ? caseCout(c, coutDuGroupe(g, c.cout), 'cout-association') : cellulesGroupe[c.id]())));
    }

    const corps = noeuds.flatMap((n) => {
      if (n.type === 'article') return [ligneArticle(n.x)];
      const ouvert = deplis.get(n.id) ?? (seul !== null || ouvertDOffice(n, criteres));
      const moinsChers = moinsChersDe(n.groupe);
      return [ligneGroupe(n, ouvert), ...(ouvert ? n.enfants.map((x, k) => ligneArticle(x, { enfant: true, hors: n.horsFiltre.has(x.article.id), moinsCher: moinsChers.has(x.article.id), debutSuggestions: estSuggere(x) && (k === 0 || !estSuggere(n.enfants[k - 1])) })) : [])];
    });
    const enTetes = colonnes.map((c) => (c.id === 'article' ? { ...c, libelle: 'Article' } : c));
    return h('div', { class: 'zone-tableau' }, h('table', { class: `tableau tableau-articles tableau-liste-unique tableau-arbre` }, largeursColonnes(['coche', ...colonnes.map((c) => (c.cout ? 'cout' : c.id))]),
      h('thead', {}, h('tr', {}, h('th', { scope: 'col', class: 'col-coche' }, h('span', { class: 'sr-only' }, 'Cocher')), entetes(enTetes, parAssociation))),
      h('tbody', {}, corps)));
  }

  /** Sous-ligne d'une suggestion : « À valider » puis les deux gestes sur la ligne (dessin validé du 06/12/2026). Un clic sur un bouton n'ouvre pas la ligne. */
  function celluleSuggestion(x) {
    const nom = `${x.designationAffichee}, ${x.fournisseurAffiche}`;
    return h('div', { class: 'pastilles-ligne suggestion-gestes' },
      // Le même bouton-pastille que les autres lignes (un clic ouvre le rapprochement), dit « À valider » : le groupe est déjà dit par la ligne parent.
      pastillesDeLigne([{ sorte: 'a_valider', texte: 'À valider', badge: 'badge-attention', etincelle: false, infobulle: 'Suggestion de l’IA, pas encore validée' }], { etat: 'suggere', nom: x.designationAffichee, ouvrirFiche: () => ouvrirArticleLu(x) }),
      h('span', { class: 'suggestion-boutons' },
        h('button', { type: 'button', class: 'bouton bouton-petit bouton-principal', dataset: { action: 'accepter-suggestion' }, 'aria-label': `Accepter la suggestion : ${nom}`, onclick: () => accepterSuggestion(x) }, 'Accepter'),
        h('button', { type: 'button', class: 'bouton bouton-petit bouton-secondaire', dataset: { action: 'refuser-suggestion' }, 'aria-label': `Refuser la suggestion : ${nom}`, onclick: () => refuserSuggestionLigne(x) }, 'Refuser')));
  }
  /** Pendant une écriture, les boutons Accepter / Refuser sont grisés (aucun clic perdu en silence) ; la liste relue les remet. */
  function griserGestes(actif) {
    for (const b of zoneTableau.querySelectorAll('[data-action="accepter-suggestion"], [data-action="refuser-suggestion"]')) { b.disabled = actif; b.setAttribute('aria-busy', actif ? 'true' : 'false'); }
  }
  /** Une erreur de geste se dit là où la personne regarde : un message flottant (visible même au bas d'une longue liste) en plus du bloc en haut de l'écran. */
  function direErreurGeste(texte) { ecrireErreurAction(texte); toast(texte, { type: 'erreur', duree: 10000 }); }
  /** « Accepter » : la même action que la validation du rapprochement (même article interne, même coefficient), puis la liste se relit. Erreur : le message du serveur. */
  async function accepterSuggestion(x) {
    if (!x?.rapprochement || !x.reference) return;
    if (verrou) { toast(TEXTE_ACTION_EN_COURS, { type: 'erreur', duree: 6000 }); return; }
    verrou = true;
    griserGestes(true);
    ecrireErreurAction('');
    const v = { id: x.article.id, referenceId: x.reference.id, coefficient: Number(x.rapprochement.coefficient) };
    try {
      await validerRapprochement(v.id, v.referenceId, v.coefficient);
      if (!vivant) return;
      toast('Suggestion acceptée.', { duree: 6000 });
      void chargerApres(ecritValides([v]));
    } catch (e) {
      if (vivant) { direErreurGeste(messageErreur(e)); relireSiBesoin(e); }
    } finally {
      verrou = false;
      if (vivant) griserGestes(false);
    }
  }
  /**
   * « Refuser » : le refus habituel, avec son bandeau « Annuler » de 8 secondes. Si ce refus laisserait UNE seule suggestion cachée sous un article interne qui n'a aucun article validé
   * (donc plus de groupe), la même confirmation que la fenêtre « Association » : les DEUX suggestions sont refusées, d'un seul geste et d'un seul « Annuler ».
   */
  async function refuserSuggestionLigne(x) {
    if (!x?.rapprochement) return;
    if (verrou) { toast(TEXTE_ACTION_EN_COURS, { type: 'erreur', duree: 6000 }); return; }
    const groupe = x.reference ? groupesDe(liste()).get(x.reference.id) : null;
    let items = [{ action: 'refuser', x }];
    if (groupe && groupe.nbValides === 0 && groupe.nb === 2) {
      const autre = groupe.articles.find((y) => y.article.id !== x.article.id);
      if (!(await confirmer('Refuser les suggestions', 'L’article interne sera défait : les 2 suggestions de l’IA sont refusées. Tu confirmes ?', { libelleOk: 'Refuser les 2', danger: true }))) return;
      if (autre) items = [...items, { action: 'refuser', x: autre }];
    }
    griserGestes(true);
    try {
      const m = await sortir(items, null, { garderSelection: true });
      if (m) direErreurGeste(m);
    } catch (e) { if (vivant) direErreurGeste(messageErreur(e)); }
    finally { if (vivant) griserGestes(false); }
  }

  /** Le triangle seul déplie ou replie ; le focus reste dessus (clavier). */
  function deplier(id, ouvert) {
    deplis.set(id, ouvert);
    maj();
    [...zoneTableau.querySelectorAll('[data-deplier]')].find((b) => b.dataset.deplier === id)?.focus({ preventScroll: true });
  }

  const lectureStatuts = () => h('span', { class: 'aide', role: 'status', title: TEXTE_NEGOCIATIONS_EN_LECTURE }, '…');
  function celluleEtat(x) {
    if (statuts === undefined) return lectureStatuts();
    const l = statuts?.get(String(x.article.id));
    if (!l) return valeurManquante(statuts === null ? TEXTE_NEGOCIATIONS_ILLISIBLES : BULLE_SANS_STATUT, 'État');
    return pastilleEtat({ cle: l.statut, libelle: LIBELLES_STATUT[l.statut], classe: CLASSES_STATUT[l.statut], plus: 0 }, { role: 'statut-article' });
  }
  function celluleRecent(x) {
    if (statuts === null) return valeurManquante(TEXTE_NEGOCIATIONS_ILLISIBLES, TEXTES_COUT_RECENT.libelle);
    return celluleCoutRecent(statuts === undefined || !recentLu() ? null : recentArticle(statuts, suivi.ouverts(), suivi.lus(), x));
  }
  function celluleAvoir(x) {
    if (statuts === null) return valeurManquante(TEXTE_NEGOCIATIONS_ILLISIBLES, TEXTES_AVOIR.libelle);
    if (statuts === undefined || avoirs === undefined) return lectureStatuts();
    return celluleAvoirListe(avoirArticle(statuts, avoirs, x));
  }
  /** « 5 jours » ou « ⚠ 9 jours · à relancer » (à partir de 7 jours), la dernière nouvelle dessous (mêmes mots que la liste des fournisseurs). */
  function celluleNouvelles(x) {
    if (statuts === undefined) return lectureStatuts();
    const l = statuts?.get(String(x.article.id)) ?? null;
    const i = l?.inactivite;
    if (!i) return valeurManquante(bulleSansNouvelles(statuts, l), 'Sans nouvelles depuis');
    return [h('span', { class: `sn-jours${i.aRelancer ? ' sn-relancer' : ''}`, dataset: { role: 'nouvelles-jours' } }, texteSansNouvelles(i)),
      h('span', { class: 'aide sn-detail', dataset: { role: 'nouvelles-detail' } }, detailSansNouvelles(i))];
  }

  /** Colonne « Poids » : « Fort », « Moyen » ou « Faible » ; poids pas lu : « … », ou « – ⓘ » avec la même raison que « Acheté ». */
  function celluleDePoids(classe) {
    let contenu = MOTS_POIDS[classe];
    if (!contenu) {
      const m = manqueAchete(poidsEtat, TEXTE_POIDS_INDISPONIBLE);
      contenu = m.attente ? h('span', { class: 'aide', role: 'status', title: 'Lecture du « Poids »…' }, '…') : ouManque('—', m.bulle, 'Poids');
    }
    return h('td', { class: 'cellule-poids', dataset: { libelle: 'Poids', role: 'poids-article', ...(MOTS_POIDS[classe] ? { poids: classe } : {}) } }, contenu);
  }

  /**
   * « Acheté (12 mois) » : le montant ; sans montant, « … » pendant la lecture du « Poids € », sinon « – ⓘ » dont la bulle dit la vraie raison (base sans Poids : la même
   * phrase que le filtre « Poids € » ; erreur de lecture : « n'a pas pu être lu »).
   */
  function acheteOuManque(texte) {
    if (texte !== '—') return texte;
    const m = manqueAchete(poidsEtat, TEXTE_POIDS_INDISPONIBLE);
    return m.attente ? h('span', { class: 'aide', role: 'status', title: 'Lecture du « Poids »…', dataset: { role: 'achete-lecture' } }, '…') : ouManque('—', m.bulle, libelleAchete());
  }

  /** Barre d'action : seulement avec une case cochée ; un bouton (ou un texte d'aide), jamais de case grisée. */
  function majBarreAction() {
    const analyse = analyserSelection(liste(), selection);
    const sansBarre = analyse.type === 'aucune';
    barreAction.hidden = sansBarre;
    page.classList.toggle('avec-barre', !sansBarre);
    if (sansBarre) { vider(barreAction); return; }
    // A75 : UN article libre coché : l'aide et le bouton « Sans équivalent » (grisé avec sa raison sur une base Supabase : la porte seule sait le faire).
    const sansPorte = donnees?.baseSupabase === true;
    remplir(barreAction,
      h('span', { class: 'baa-texte', 'aria-live': 'polite' }, analyse.phrase),
      analyse.type === 'impossible'
        ? h('span', { class: 'baa-aide aide', role: 'status' }, analyse.aide)
        : analyse.type === 'sans_equivalent'
          ? [h('span', { class: 'baa-aide aide', role: 'status' }, analyse.aide),
            h('button', { type: 'button', class: `bouton bouton-secondaire${sansPorte ? ' desactive' : ''}`, 'aria-disabled': sansPorte ? 'true' : null, dataset: { action: 'sans-equivalent' },
              onclick: () => (sansPorte ? undefined : marquerSansEquivalentCoche(analyse.coches[0])) }, analyse.libelle),
            sansPorte ? h('span', { class: 'aide baa-raison', dataset: { role: 'raison-sans-equivalent' } }, TEXTE_POIDS_INDISPONIBLE) : null]
          : h('button', { type: 'button', class: 'bouton bouton-principal', dataset: { action: 'ouvrir-association' }, onclick: () => ouvrirDepuisBarre(analyse) }, analyse.libelle),
      h('button', { type: 'button', class: 'bouton bouton-discret', dataset: { action: 'tout-decocher' }, onclick: () => { selection = []; maj(); } }, 'Tout décocher'));
  }

  // ---------------------------------------------------------------- gestes
  /** Cocher / décocher : seules les cases et la barre changent (le tableau n'est pas refait : le focus clavier reste sur la case). */
  function bascule(id) {
    selection = selection.includes(id) ? selection.filter((i) => i !== id) : [...selection, id];
    apresCoche();
  }
  /** La case d'un article interne coche (ou décoche) tous les articles qu'il a sous lui dans ce tableau, dépliés ou non. */
  function basculeGroupe(ids, coche) {
    selection = coche ? [...selection, ...ids.filter((i) => !selection.includes(i))] : selection.filter((i) => !ids.includes(i));
    apresCoche();
  }
  function apresCoche() { majCoches(); majBarreAction(); garderEtat(); }
  function majCoches() {
    for (const tr of zoneTableau.querySelectorAll('tr[data-article]')) {
      const coche = selection.includes(tr.dataset.article);
      tr.classList.toggle('ligne-cochee', coche);
      const c = tr.querySelector('input[type=checkbox]');
      if (c) c.checked = coche;
    }
    for (const c of zoneTableau.querySelectorAll('input[data-groupe]')) {
      const ids = JSON.parse(c.dataset.membres);
      const n = ids.filter((i) => selection.includes(i)).length;
      c.checked = n === ids.length;
      c.indeterminate = n > 0 && n < ids.length; // case partielle
      c.closest('tr').classList.toggle('ligne-cochee', n > 0);
    }
  }
  /**
   * Ouvre la fiche au clic sur la ligne (ou Entrée sur la ligne qui a le focus), même motif que Chantiers et Factures (A36, règle « fiche = vue table » du 29/11/2026).
   * Un clic sur la case, un bouton (nom, pastille, « Reprendre ») ou un lien garde son action propre : la case coche, les boutons font leur geste.
   */
  function surOuverture(ouvrirFiche) {
    return (e) => { if (e.type === 'click' ? !e.target.closest('a, button, input, label, .cellule-coche') : (e.key === 'Enter' && e.target === e.currentTarget)) ouvrirFiche(); };
  }
  /**
   * Clic sur la ligne, le nom ou la pastille : un article déjà en association ouvre SON association (tous ses articles) ; un article libre (A36) ouvre sa fiche,
   * la fenêtre « Association » avec lui seul (fournisseur, villes, référence, prix). Pour le rapprocher : sa case à cocher, puis « Rapprocher ces N articles ».
   */
  /**
   * Onglets à deux niveaux : un article GROUPÉ (au moins un lien validé vers un article interne) ouvre l'ONGLET de cet article interne (le même quel que soit l'écran d'arrivée) ; la fenêtre « Groupe » reste derrière
   * « Modifier » de la fiche. Un article libre ouvre son propre onglet (ci-dessous) ; une simple suggestion de l'IA n'a pas d'article interne validé : la fenêtre ou le rapprochement s'ouvre, c'est là qu'on valide. Sans coque d'onglets, ou en
   * cas d'erreur de la coque : la fenêtre comme avant (repli, rien ne se perd).
   */
  function ouvrirOngletArticle(reference) {
    if (!ongletArticle || !poste?.ouvrirOnglet || !reference) return false;
    try { garderEtat(true); poste.ouvrirOnglet(posteDeArticle(reference.id, reference.nom)); return true; } catch (e) { console.warn('Articles : onglet non ouvert', e?.message); return false; }
  }
  /** Un article jamais rapproché ouvre SON onglet (07/12/2026) ; même repli que ci-dessus : sans coque ou en cas d'erreur, la fenêtre comme avant. */
  function ouvrirOngletSeul(x) {
    if (!ongletArticle || !poste?.ouvrirOnglet) return false;
    try { garderEtat(true); poste.ouvrirOnglet(posteDeArticleSeul(x.article.id, x.designationAffichee ?? x.article.designation)); return true; } catch (e) { console.warn('Articles : onglet non ouvert', e?.message); return false; }
  }
  /** Clic sur la sous-ligne d'une suggestion (décision Q2 du 06/12/2026) : l'article LU, tel qu'il est sur les factures (comme un article jamais rapproché). Le Rapprochement s'ouvre par la ligne parent ou sa pastille. */
  function ouvrirArticleLu(x) {
    erreurAction = ''; blocErreurAction.hidden = true;
    if (!ouvrirOngletSeul(x)) ouvrirLaFenetre(null, [x]);
  }
  function ouvrir(x) {
    erreurAction = '';
    if (aUnRapprochement(x) && x.reference) {
      const ref = x.reference;
      if (estLienValide(x, ref.id) && ouvrirOngletArticle(ref)) { blocErreurAction.hidden = true; return; }
      ouvrirRapprochement(ref, liste().filter((y) => aUnRapprochement(y) && y.reference?.id === ref.id));
    } else if (!ouvrirOngletSeul(x)) ouvrirLaFenetre(null, [x]);
    blocErreurAction.hidden = true;
  }
  /**
   * Rang 4 des onglets à deux niveaux : un RAPPROCHEMENT de plusieurs articles (« Rapprocher ces N articles », « Ajouter au groupe », une suggestion de l'IA) ouvre son onglet, un seul par groupe d'articles :
   * l'onglet de l'article interne quand son groupe est déjà validé (sous-onglet « Rapprochement » en plus de sa fiche), sinon un onglet « Nouvel article » (étiquette « à créer »). Un article seul, ou sans coque
   * d'onglets (ou en cas d'erreur de la coque, ou avec le crochet de test de l'ancienne façon) : la fenêtre « Association » comme avant (repli, rien ne se perd).
   */
  function ouvrirRapprochement(reference, depart) {
    if (!ongletRapprochement || !poste?.ouvrirOnglet) { ouvrirLaFenetre(reference, depart); return; }
    try {
      // La MÊME fonction que « Suivant » (rapprochement-logique.js) : mêmes lignes, même jeton, onglet de l'article quand un lien est validé.
      const c = cibleDeRapprochement(reference, depart);
      if (!c) { ouvrirLaFenetre(reference, depart); return; }
      garderEtat(true);
      noterOrigine(c.jeton, poste); // « Annuler » et la fin du travail ramènent à CETTE liste (Articles à grouper ou Articles)
      poste.ouvrirOnglet(c.cible);
    } catch (e) { console.warn('Articles : onglet du rapprochement non ouvert', e?.message); ouvrirLaFenetre(reference, depart); }
  }
  function ouvrirLigneAssociation(l, toute) {
    erreurAction = ''; blocErreurAction.hidden = true;
    const ref = l.articles[0]?.reference;
    if (ref) {
      if (l.articles.some((x) => estLienValide(x, ref.id)) && ouvrirOngletArticle(ref)) return;
      // Aucun article validé (article interne proposé par l'IA) : le sous-onglet « Rapprochement », comme le clic sur une suggestion seule.
      ouvrirRapprochement(ref, toute.filter((y) => aUnRapprochement(y) && y.reference?.id === ref.id));
    }
  }
  /** Les deux gestes de la barre : « Rapprocher ces N articles » (création) et « Ajouter au groupe » (l'association existante + les articles libres cochés). */
  function ouvrirDepuisBarre(analyse) {
    erreurAction = ''; blocErreurAction.hidden = true;
    if (analyse.type === 'ajouter') ouvrirRapprochement(analyse.groupes[0].reference, [...analyse.groupes[0].membres, ...analyse.libres]);
    else if (analyse.type === 'rapprocher') ouvrirRapprochement(null, analyse.libres);
  }

  async function ouvrirLesFiltres(groupe = null) {
    const nouveaux = await ouvrirFiltres({ criteres, fournisseurs: fournisseursDe(liste()), parAssociation: vueAssociationsActive(criteres), avecPoids: true, raisonPoids: poidsEtat === 'ok' ? '' : poidsEtat === 'erreur' ? TEXTE_POIDS_ERREUR : TEXTE_POIDS_INDISPONIBLE, groupe: typeof groupe === 'string' ? groupe : null,
      // Les groupes « État de la négociation » et « Sans nouvelles depuis » : quand leur colonne est affichée ou déjà filtrée.
      avecNegociation: pastillesNegociation(criteres).length > 0 || prefs.ids().some((id) => id === 'negociation' || id === 'nouvelles') });
    if (nouveaux && vivant) { sortirDuSeul(); utilisateurAChange = true; criteres = nouveaux; maj(); }
  }

  /** Retire des articles des bandeaux « Annuler » (validés ou rapprochés entre-temps). */
  function retirerDuBandeau(ids) {
    retirerDesBandeaux(bandeaux, ids);
  }

  /** Une erreur qui dit que la liste a changé (suggestion disparue, article supprimé…) : on relit, sans fermer le message. */
  function relireSiBesoin(e) { if (e && e.code && CODES_A_RELIRE.includes(e.code)) void charger(true); }

  function ecrireErreurAction(texte) { erreurAction = texte; blocErreurAction.hidden = !texte; blocErreurAction.textContent = texte; }

  let numeroLecture = 0; // une réponse tardive d'une lecture plus ancienne est ignorée
  async function charger(silencieux = false) {
    const mien = ++numeroLecture;
    if (!silencieux) { chargement = true; maj(); }
    // « Poids € » : lu EN MÊME TEMPS mais à part (la liste n'attend pas la vue lente), au premier chargement ou après une panne ; jamais aux relectures.
    if (!silencieux && (poidsEtat === null || poidsEtat === 'erreur')) void chargerPoids();
    if (!silencieux && numeroCouts === 0) void chargerCouts();
    if (!silencieux && numeroStatuts === 0) void chargerStatuts(); // une seule fois ; ensuite seulement par « Réessayer »
    let reconnexion = false;
    let pareil = false; // PERF1 · P1 : une relecture qui rend les mêmes données ne redessine rien (aucun clignotement)
    const ep = memoire?.epoque();
    try {
      const lues = await lire(); if (mien !== numeroLecture || !vivant) return;
      epoqueLecture = ep;
      pareil = silencieux && !erreur && !chargement && memesDonnees(lues, donnees);
      if (!pareil) donnees = lues;
      erreur = null; luA = Date.now(); montrerRelecture(false);
      if (selection.length > 0) { const connus = new Set((lues.articles ?? []).map((a) => String(a.id))); selection = selection.filter((i) => connus.has(String(i))); } // un article disparu ne reste pas coché
      poserDepart();
      garderInstantane();
    } catch (e) {
      if (mien !== numeroLecture || !vivant) return;
      if (e?.code === 'reconnexion') reconnexion = true;
      else if (!silencieux) erreur = messageLecture(e);
      else montrerRelecture(true); // relecture d'arrière-plan ratée : le dernier état reste, avec son heure
    }
    chargement = false;
    if (reconnexion) { donnees = null; memoire?.oublier(cleMemoire()); montrerRelecture(false); carteEtat(zoneEtat, 'reconnexion', demarrer); }
    if (!pareil) maj();
    if (silencieux && !reconnexion) { void chargerStatuts(); void chargerCouts(true); } // relecture après une écriture : les montants suivent (anciens chiffres gardés pendant la lecture)
  }

  /**
   * A75 (décision de Jérôme du 30/11) : au PREMIER chargement réussi seulement, « Poids € : A » coché et tri « Acheté » du plus grand au plus petit,
   * si le poids se lit et qu'il y a des articles A ; sinon l'écran d'avant, à l'identique (rien de coché, tri par désignation).
   * La liste s'affiche avant le poids : le départ se pose quand LES DEUX sont là, et seulement si la personne n'a touché ni aux filtres, ni à la
   * recherche, ni au tri entre-temps, et qu'aucune case n'est cochée (sinon son choix reste, rien ne saute, la ligne cochée ne disparaît pas).
   */
  function poserDepart() {
    if (departPose || !donnees || poidsEtat !== 'ok') return;
    departPose = true;
    if (utilisateurAChange || selection.length > 0) return;
    const depart = poidsDeDepart(comptesPoids(liste().map((x) => x.poids?.classe)));
    criteres = { ...criteres, poids: depart };
    tri = TRI_ARTICLES_ACHETE;
    requeteDepart = requeteDeEtat(criteres, tri);
  }

  let numeroPoids = 0;
  /** Lit le « Poids € » (vue lente) et le range ; l'écran se met à jour quand il arrive. Ne lève jamais d'erreur (lirePoids rend son état). */
  async function chargerPoids({ silencieux = false } = {}) {
    const mien = ++numeroPoids;
    const ep = memoire?.epoque();
    // PERF1 · P1 (relecture Fable) : variante silencieuse au retour depuis l'instantané : pas d'état « calcul », valeur gardée si la lecture échoue, redessin seulement si changé.
    const silence = silencieux && (poidsEtat === 'ok' || poidsEtat === 'absent');
    if (!silence) { poidsEtat = 'calcul'; maj(); }
    let r;
    try { r = await lireLePoids(); } catch { r = null; }
    if (!vivant || mien !== numeroPoids) return;
    const etat = ['ok', 'absent', 'erreur'].includes(r?.etat) ? r.etat : 'erreur';
    if (silence && etat === 'erreur') return;
    const lu = { poids: etat === 'ok' ? r.poids : null, tronque: !!r?.tronque };
    const pareil = silence && etat === poidsEtat && memesDonnees(lu, poidsLu);
    if (!pareil) { poidsLu = lu; poidsEtat = etat; }
    poserDepart();
    garderInstantane(ep);
    if (!pareil) maj();
  }

  /**
   * A45 : relecture après une écriture RÉUSSIE. `ecrit` = { attendu, corriger } (relecture.js) : l'écran montre tout de suite l'état confirmé (compteurs, pastilles, barre),
   * puis relit jusqu'à voir l'écriture ; si la lecture ne la montre toujours pas, il garde l'état confirmé (jamais l'ancien). Sans `ecrit` : relecture simple.
   */
  async function chargerApres(ecrit) {
    if (!ecrit) { await charger(true); return; }
    if (donnees && vivant) { donnees = ecrit.corriger(donnees); maj(); }
    const mien = ++numeroLecture;
    const ep = memoire?.epoque();
    try {
      const lues = await relireJusquaVoir(lire, ecrit, { encore: () => vivant && mien === numeroLecture });
      if (!lues || mien !== numeroLecture || !vivant) return;
      epoqueLecture = ep;
      donnees = lues; erreur = null; luA = Date.now(); montrerRelecture(false);
      garderInstantane();
    } catch (e) {
      if (mien !== numeroLecture || !vivant) return;
      // Relecture impossible : l'état confirmé reste affiché (la lecture suivante remettra tout à jour).
      if (e?.code === 'reconnexion') { donnees = null; memoire?.oublier(cleMemoire()); montrerRelecture(false); chargement = false; carteEtat(zoneEtat, 'reconnexion', demarrer); maj(); return; }
      console.warn('Articles : relecture impossible après une écriture', e?.code ?? e?.message);
    }
    chargement = false;
    maj();
    void chargerCouts(true); // les montants suivent la liste relue (anciens chiffres gardés pendant la lecture)
  }

  async function demander() {
    if (suggestionsEnCours || passeAilleurs) return;
    suggestionsEnCours = true; arretDemande = false; boutonArreter.disabled = false; passeAffichee = null; ecrireErreurAction(''); resultatIA = null; maj();
    let porte = null;
    try { porte = await suggestionsParLaPorte(); } catch { porte = null; }
    try {
      attenteAncienne = !porte; maj();
      if (porte) await demanderParLaPorte(porte);
      else {
        // Base Supabase : le service n8n d'avant, à l'identique (même phrase d'attente qu'avant).
        const r = await demanderSuggestions();
        if (!vivant) return;
        afficherResultatIA(resultatClic(r).texte);
        await charger(true);
      }
    } catch (e) {
      if (!vivant) return;
      const phrase = phraseErreurPasse(e?.code);
      ecrireErreurAction(phrase ?? resultatClic(undefined, e, messageErreur(e)).texte);
      void charger(true); // une partie a pu être écrite avant l'erreur : on relit la liste
    }
    suggestionsEnCours = false; passeAffichee = null; attenteAncienne = false;
    maj();
  }
  /** 090 : une passe par la porte (suggestions-ia.js joue les vagues) ; le résultat reste affiché avec son coût. */
  async function demanderParLaPorte(porte) {
    const { passe, issue, triees } = await jouerPasse({ api: porte, arretDemande: () => arretDemande, surProgres: (p) => { if (!vivant) return; passeAffichee = p; maj(); } });
    if (!vivant) return;
    if (issue === 'ailleurs') { passeAilleurs = passe && passe.etat === 'en_cours' ? passe : null; if (passeAilleurs) surveillerPasseAilleurs(porte); else ecrireErreurAction(PHRASE_DEMANDE_ARRETEE_AILLEURS); return; }
    if (issue === 'interrompue') { ecrireErreurAction(TEXTE_INTERROMPUE); await charger(true); return; }
    afficherResultatIA(resultatPasse(passe, { triees }));
    await charger(true);
  }
  /** Une autre fenêtre (ou personne) a lancé une demande : on relit son état toutes les 5 s (au plus 10 minutes) ; le bouton reste grisé tant qu'elle tient. */
  function surveillerPasseAilleurs(porte, essais = 0) {
    clearTimeout(minuteurEtat);
    minuteurEtat = setTimeout(async () => {
      if (!vivant) return;
      let lue = null;
      try { lue = (await porte.etat(passeAilleurs?.id))?.passe ?? null; } catch { lue = null; }
      if (!vivant) return;
      if (lue && passeTenue(lue) && essais < 120) { passeAilleurs = lue; maj(); surveillerPasseAilleurs(porte, essais + 1); return; }
      passeAilleurs = null;
      if (lue && passeTenue(lue)) ecrireErreurAction(PHRASE_ENCORE_EN_COURS);
      else if (lue && !passeAbandonnee(lue)) afficherResultatIA(resultatPasse(lue)); else ecrireErreurAction(PHRASE_DEMANDE_ARRETEE_AILLEURS);
      maj(); void charger(true);
    }, POLL_ETAT_MS);
  }
  /** Au chargement : une demande déjà en cours (autre fenêtre) grise le bouton et le dit. Un échec de lecture ne gêne jamais l'écran. */
  async function verifierPasseEnCours() {
    let porte = null;
    try { porte = await suggestionsParLaPorte(); } catch { porte = null; }
    if (!porte || !vivant) return;
    let lue = null;
    try { lue = (await porte.etat())?.passe ?? null; } catch { lue = null; }
    if (!vivant || !lue || !passeTenue(lue) || suggestionsEnCours) return;
    passeAilleurs = lue; maj(); surveillerPasseAilleurs(porte);
  }
  /** Le résultat du clic reste affiché jusqu'à « Fermer » (le clic peut durer plusieurs minutes : un message de 6 s passerait inaperçu). */
  function afficherResultatIA(r) {
    const lignes = typeof r === 'string' ? [r] : r.lignes;
    resultatIA = lignes.join(' ');
    const cout = typeof r === 'string' ? null : r.cout;
    remplir(blocIA, icone('sparkles', { taille: 16 }),
      h('span', { dataset: { role: 'resultat-ia' } }, lignes.map((l, k) => h('span', { class: 'ligne-ia', style: 'display:block' }, l)),
        cout ? h('span', { class: 'ligne-ia', style: 'display:block', dataset: { role: 'cout-ia' } }, phraseCout(cout), ' ', cout.euros === null ? iconeInfo(BULLE_COUT_INCONNU, 'Coût') : iconeInfo(BULLE_COUT_CONVERTI, 'Coût')) : null,
        typeof r !== 'string' && r.verifier ? h('span', { class: 'ligne-ia', style: 'display:block' }, PHRASE_VERIFIER) : null),
      h('button', { type: 'button', class: 'bouton bouton-secondaire bouton-petit', dataset: { action: 'fermer-ia' }, onclick: () => { resultatIA = null; blocIA.hidden = true; } }, 'Fermer'));
    blocIA.hidden = false;
  }

  /** Relit toute la liste sur le serveur (l'écran se met à jour) et renvoie ces articles dans leur état du moment. Lève une erreur si la lecture échoue. */
  async function relireLignes(ids) {
    const d = await lire();
    if (vivant) { donnees = d; erreur = null; maj(); }
    const fraiche = listeDe(d);
    return ids.flatMap((id) => fraiche.filter((x) => x.article.id === id));
  }

  /**
   * Dernière étape d'« Enregistrer » dans la fenêtre « Association » : chaque article qui sort passe par l'action qui lui convient (un lien validé est dissocié, une suggestion de l'IA est refusée),
   * l'un après l'autre. La fenêtre se ferme ; les bandeaux « Annuler » (8 s) prennent le relais, UN par sorte de geste. Une panne arrête la série : ce qui est fait est dit.
   * A43 b : groupe défait (`apres.defaite`) avec au moins 2 liens validés d'une même référence → UN appel defaire_groupe pour eux (la base les dissocie ensemble ou pas du tout),
   * puis les suggestions de l'IA refusées une par une. Base Supabase (defaire_groupe inconnu) : la série d'avant.
   */
  async function sortir(items, apres, { garderSelection = false } = {}) {
    if (items.length === 0) return null;
    // Un « Annuler » de bandeau est en cours : on le dit (la fenêtre reste ouverte) au lieu de ne rien faire.
    if (verrou) throw new Error(TEXTE_ACTION_EN_COURS);
    verrou = true;
    ecrireErreurAction('');
    const r = await sortirArticles(items, apres?.defaite === true);
    verrou = false;
    if (!vivant) return null;
    // Articles déjà validés pendant ce même « Enregistrer » : plus rien à annuler pour eux dans un ancien bandeau, et le message final est dit.
    if (apres) { retirerDuBandeau(apres.ids); if (apres.message && r.echecs.length === 0) toast(apres.message, { duree: 6000 }); }
    const { dissocies: lignesDissociees, refuses: lignesRefusees, sortis } = resultatDeSortie(r.faits); // UNE copie, partagée avec le sous-onglet « Rapprochement » (sorties.js)
    const dissocies = r.faits.filter((s) => s.action === 'dissocier');
    const refuses = r.faits.filter((s) => s.action === 'refuser');
    if (dissocies.length > 0) bandeauDissocie({ libelle: dissocies[0].x.reference?.nom ?? dissocies[0].x.article.designation, items: lignesDissociees });
    // A57 : la suggestion lue JUSTE AVANT le refus (même article interne, même coefficient) : c'est elle que « Annuler » remet (la base ne garde plus de refus).
    if (refuses.length > 0) bandeauRefus({ libelle: refuses[0].x.reference?.nom ?? refuses[0].x.article.designation, items: lignesRefusees });
    if (r.echecs.length === 0 && !garderSelection) selection = [];
    void chargerApres(ecritsEnchaines(apres?.ecrit ?? null, sortis.length > 0 ? ecritSortis(sortis) : null));
    if (r.echecs.length > 0) {
      // Une sortie a échoué : la fenêtre RESTE OUVERTE (on dit ce qui est fait et ce qui n'a pas pu sortir), la personne réessaie ou ferme.
      return messageSortieInterrompue(r.faits.length, items.length, r.echecs[0].element.x.article.designation, messageErreur(r.echecs[0].erreur), apres?.dejaFait ?? '');
    }
    fenetre?.fermer(); fenetre = null; if (!garderSelection) selection = []; maj();
    return null;
  }

  /** Bandeau « Suggestion refusée : l'article est libre. [Annuler] » (8 s) : les articles refusés d'un seul geste (un article, ou tout un groupe), avec la suggestion lue avant. */
  function bandeauRefus(a) {
    bandeaux.add(a);
    toast(texteRefusAnnulable(a.items.length, donnees?.refusGarde === true), { duree: DUREE_ANNULATION_MS, action: { libelle: 'Annuler', surClic: () => { bandeaux.delete(a); if (a.items.length > 0) void annulerRefus(a); } } });
  }
  function bandeauDissocie(d) {
    bandeaux.add(d);
    toast(TEXTE_DISSOCIE_ANNULABLE, { duree: DUREE_ANNULATION_MS, action: { libelle: 'Annuler', surClic: () => { bandeaux.delete(d); void annulerDissociation(d); } } });
  }

  /** « Annuler » cliqué pendant qu'une autre écriture part : le message s'est fermé au clic ; on le dit et on le repropose (sinon l'annulation serait perdue sans un mot). */
  function reproposerPlusTard(proposer) { toast(TEXTE_ACTION_EN_COURS, { type: 'erreur', duree: 6000 }); proposer(); }

  /**
   * « Annuler » du bandeau (jamais bloqué par un autre envoi) : A57, la suggestion lue juste avant le refus revient (même article interne, même coefficient,
   * suggérée par l'IA) ; toutes sont essayées même si l'une échoue.
   */
  async function annulerRefus(a) {
    ecrireErreurAction('');
    const r = await remettreRefus(a.items); // UNE copie, partagée avec le sous-onglet « Rapprochement » (sorties.js) : ce que le serveur a confirmé revient dans `r.ecrit`
    if (!vivant) return;
    if (!r.erreur) toast(r.texte, { duree: 6000 });
    else {
      // Une ligne dont l'état a changé (rapprochée entre-temps) n'est pas réessayée ; les autres reviennent dans le bandeau (nouveau minuteur de 8 s).
      // Règle de Jérôme (A45) : aucun message ne parle du bandeau « Annuler ».
      ecrireErreurAction(r.texte);
      if (r.aReessayer.length > 0) bandeauRefus({ items: r.aReessayer, libelle: a.libelle });
    }
    void chargerApres(r.ecrit);
  }


  /**
   * « Annuler » de « Dissocié. » : revalide les MÊMES liens (même article interne, même coefficient). Le serveur remplace un rapprochement existant sans prévenir :
   * la liste est relue juste avant, et si quelqu'un a rapproché un de ces articles entre-temps, rien n'est envoyé.
   */
  async function annulerDissociation(d) {
    // Tous ses articles ont été revalidés entre-temps (retirerDesBandeaux) : plus rien à remettre.
    if (d.items.length === 0) return;
    if (verrou) { reproposerPlusTard(() => bandeauDissocie(d)); return; }
    verrou = true;
    ecrireErreurAction('');
    let ecrit = null;
    try {
      // Relecture impossible : rien n'est envoyé (on ne sait pas si un article a un nouveau rapprochement) et on le dit ; une liste qui a changé : rien n'est écrasé (sorties.js, commun avec le sous-onglet).
      const r = await remettreDissocie(d.items, relireLignes);
      ecrit = r.ecrit;
      if (vivant) { if (!r.erreur) toast(r.texte, { duree: 6000 }); else { ecrireErreurAction(r.texte); relireSiBesoin(r.erreurBrute); } }
    } finally {
      verrou = false;
    }
    if (vivant) void chargerApres(ecrit);
  }

  /**
   * LF-c (16/12/2026) : le crayon ✎ « Article » d'une ligne d'article de fournisseur (simple ou dépliée ; jamais sur la ligne d'un article interne). Un clic n'ouvre pas la fiche
   * et ne coche pas la ligne (surOuverture ignore les boutons). Base Supabase, ou étiquettes illisibles : crayon grisé, bulle « Pas encore possible avec cette base. ».
   */
  function crayonEtiquette(x) {
    const nom = nomCrayonEtiquette(x.designationAffichee);
    if (donnees?.baseSupabase === true || donnees?.naturesLues !== true) {
      const b = crayonGrise(BULLE_ETIQUETTES_ABSENTES, nom, { action: 'etiquette-article' });
      b.classList.add('crayon-etiquette');
      return b;
    }
    // occupe: false : ouvre une fenêtre et attend l'utilisateur (la fenêtre travaille, pas ce bouton)
    return h('button', { occupe: false, type: 'button', class: 'bouton-icone crayon crayon-etiquette', 'aria-label': nom, title: 'Étiquette « Article »', dataset: { action: 'etiquette-article' },
      onclick: () => ouvrirEtiquette(x) }, icone('pencil', { taille: 14 }));
  }

  /**
   * LF-c : fenêtre « Étiquette de l’article » : la même rangée que le crayon d'une ligne de facture (LF-a : case + pilule « Article », mêmes phrases).
   * Case changée + « Enregistrer » : UN appel à la porte (`choisir_nature`, 'frais' pour « pas un article », valeur de stockage jamais affichée). Retirée : l'article quitte la liste,
   * message avec « Annuler » (8 s) qui remet l'étiquette. Refus : phrase rouge dans la fenêtre, qui reste ouverte. Case inchangée : « Enregistrer » grisé, rien n'est envoyé.
   * Article rangé dans un article interne (validé, « sans équivalent ») ou en suggestion de l'IA, case cochée : grisée avec la phrase commune (A-9 de LF-a).
   */
  async function ouvrirEtiquette(x) {
    if (verrou) { toast(TEXTE_ACTION_EN_COURS, { type: 'erreur', duree: 6000 }); return; }
    feuilleCommune();
    const id = x.article.id;
    const sans = donnees?.pasArticles instanceof Map ? donnees.pasArticles.get(id) ?? null : null;
    const initiale = !sans;
    // Même règle que la liste (donnees.js, `dejaTraites`) et que la facture (LF-a) : toute ligne de rapprochement de cet article (validée, « sans équivalent »,
    // suggestion de l'IA, même seule) grise la case cochée.
    const lien = (donnees?.rapprochements ?? []).find((r) => r.article_fournisseur_id === id);
    const grisee = initiale && (aUnRapprochement(x) || !!lien);
    const nomInterne = x.reference?.nom ?? (donnees?.references ?? []).find((r) => r.id === lien?.article_reference_id)?.nom;
    let saisie = initiale;
    let boutons = [];
    const erreurFenetre = h('p', { class: 'erreur', role: 'alert', dataset: { erreur: 'etiquette' }, hidden: true });
    const phrases = h('div', { class: 'corr-etiquette-phrases' });
    const majFenetre = () => {
      const raison = !saisie && sans ? phraseSansEtiquette(sans) : null;
      phrases.replaceChildren(...[
        grisee ? h('p', { class: 'aide', dataset: { role: 'etiquette-rapprochee' } }, phraseRapprochee(nomInterne)) : null,
        raison ? h('p', { class: 'aide', dataset: { role: 'raison-sans-etiquette' } }, raison) : null,
        h('p', { class: 'aide', dataset: { role: 'etiquette-portee' } }, PHRASE_CHOIX_FOURNISSEUR)].filter(Boolean));
      if (boutons[1]) boutons[1].disabled = saisie === initiale;
    };
    const coche = h('input', { type: 'checkbox', disabled: grisee, 'aria-label': 'Étiquette « Article »', dataset: { role: 'saisie-etiquette' },
      onchange: (e) => { saisie = e.target.checked; erreurFenetre.hidden = true; majFenetre(); } });
    coche.checked = initiale;
    const contenu = h('div', { class: 'fenetre-etiquette', dataset: { role: 'fenetre-etiquette' } },
      h('p', { class: 'fe-ligne', title: x.article.designation, dataset: { role: 'designation-etiquette' } }, x.designationAffichee),
      h('p', { class: 'aide fe-ligne', title: x.fournisseur, dataset: { role: 'fournisseur-etiquette' } }, x.fournisseur),
      h('div', { class: 'corr-etiquette', dataset: { role: 'rangee-etiquette' } }, h('span', { class: 'etiquette' }, 'Étiquette'),
        h('div', { class: 'corr-etiquette-choix' }, h('label', { class: 'corr-etiquette-case' }, coche, h('span', { class: 'etiquette-article' }, 'Article')), phrases, erreurFenetre)));
    let fait = null;
    const enregistrer = async () => {
      if (saisie === initiale || verrou) return saisie === initiale;
      verrou = true;
      for (const b of boutons) b.disabled = true;
      coche.disabled = true;
      try {
        await choisirNatureArticle(id, saisie ? 'article' : 'frais');
        fait = saisie;
        return true;
      } catch (e) {
        erreurFenetre.textContent = phraseRefusEtiquette(e); erreurFenetre.hidden = false;
        relireSiBesoin(e);
        return false;
      } finally {
        verrou = false;
        if (fait === null) { boutons[0].disabled = false; coche.disabled = grisee; majFenetre(); }
      }
    };
    // Sous Entrée, comme le crayon d'une facture : « Enregistrer ».
    contenu.addEventListener('keydown', (e) => { if (e.key === 'Enter' && e.target.tagName !== 'BUTTON' && !boutons[1]?.disabled) { e.preventDefault(); boutons[1].click(); } });
    await dialogue({ titre: TITRE_FENETRE_ETIQUETTE, contenu, classe: 'dialogue-etiquette-article',
      boutons: [{ libelle: 'Annuler', valeur: null }, { libelle: 'Enregistrer', valeur: true, style: 'principal', desactive: true, avantFermeture: enregistrer }],
      auMontage: ({ boutons: b }) => { boutons = b; b[1].dataset.action = 'enregistrer-etiquette'; majFenetre(); },
      peutFermer: () => !verrou });
    if (fait === null || !vivant) return;
    if (fait === false) {
      // L'article quitte la liste (et ses compteurs, menu compris) ; « Annuler » le remet tel qu'il était lu.
      const article = (donnees?.articles ?? []).find((a) => a.id === id) ?? x.article;
      const lignes = (donnees?.lignes ?? []).filter((l) => l.article_fournisseur_id === id);
      selection = selection.filter((s) => s !== id);
      proposerAnnulation(MESSAGE_ARTICLE_QUITTE_LISTE, article, lignes);
      void chargerApres(ecritHorsListe(id));
    } else {
      toast(MESSAGE_ETIQUETTE_POSEE, { duree: 6000 });
      const article = (donnees?.articles ?? []).find((a) => a.id === id) ?? x.article;
      void chargerApres(ecritDansListe(article));
    }
  }
  /** LF-c : le message avec « Annuler » (8 s) après un retrait ; reproposé quand « Annuler » échoue (comme bandeauRefus après un annulerRefus raté). */
  function proposerAnnulation(texte, article, lignes) {
    let annule = false;
    toast(texte, { duree: DUREE_ANNULATION_MS, action: { libelle: 'Annuler', surClic: () => { if (!annule) { annule = true; void remettreEtiquette(article, lignes); } } } });
  }
  /** LF-c : « Annuler » du retrait : l'étiquette « Article » revient (choix d'une personne : « article »), l'article revient dans la liste. */
  async function remettreEtiquette(article, lignes) {
    ecrireErreurAction('');
    let ecrit = null;
    try {
      await choisirNatureArticle(article.id, 'article');
      ecrit = ecritDansListe(article, lignes);
      if (vivant) toast(MESSAGE_ETIQUETTE_REMISE, { duree: 6000 });
    } catch (e) {
      // L'erreur est dite, et « Annuler » est reproposé (nouveau minuteur de 8 s) pour réessayer.
      if (vivant) { ecrireErreurAction(messageEtiquetteNonRemise(e)); proposerAnnulation(MESSAGE_ARTICLE_QUITTE_LISTE, article, lignes); relireSiBesoin(e); }
      return;
    }
    if (vivant) void chargerApres(ecrit);
  }

  /**
   * A75 : « Sans équivalent » sur UN article libre coché : un seul appel (porte), puis bandeau « Marqué sans équivalent. » avec « Annuler » (8 s).
   * L'article quitte « À rapprocher » et apparaît dans « Rapprochés » avec la pastille grise. Erreur : le message du serveur, la liste relue si elle a changé.
   */
  async function marquerSansEquivalentCoche(x) {
    if (verrou || !x) return;
    verrou = true;
    ecrireErreurAction('');
    const id = x.article.id;
    try {
      const r = await marquerSansEquivalent(id);
      if (!vivant) return;
      selection = [];
      const referenceId = r?.article_reference_id ?? null;
      const b = { libelle: x.article.designation, items: [{ id, referenceId: referenceId ?? '', coefficient: 1 }] };
      bandeauSansEquivalent(b);
      void chargerApres(referenceId ? ecritSansEquivalent(id, referenceId, x.article.designation, x.article.unite) : null);
    } catch (e) {
      if (vivant) { ecrireErreurAction(messageErreur(e)); relireSiBesoin(e); }
    } finally {
      verrou = false;
    }
  }
  function bandeauSansEquivalent(b) {
    bandeaux.add(b);
    toast(TEXTE_SANS_EQUIVALENT_ANNULABLE, { duree: DUREE_ANNULATION_MS, action: { libelle: 'Annuler', surClic: () => { bandeaux.delete(b); void annulerSansEquivalent(b); } } });
  }
  /** A75 : « Annuler » de « Marqué sans équivalent. » : dissocie l'article (l'action qui existe déjà ; la base désactive l'article interne). N'est PAS annulerDissociation (qui revalide). */
  async function annulerSansEquivalent(b) {
    if (b.items.length === 0) return;
    if (verrou) { reproposerPlusTard(() => bandeauSansEquivalent(b)); return; }
    verrou = true;
    ecrireErreurAction('');
    const { id } = b.items[0];
    let ecrit = null;
    try {
      await dissocierRapprochement(id);
      ecrit = ecritSortis([{ id, action: 'dissocier' }]);
    } catch (e) {
      if (vivant) { ecrireErreurAction(messageSansEquivalentNonAnnule(e)); relireSiBesoin(e); }
    } finally {
      verrou = false;
    }
    if (vivant) void chargerApres(ecrit);
  }

  function ouvrirLaFenetre(reference, depart) {
    fenetre?.fermer();
    const tailles = taillesAvecSuggestions(liste());
    // 090 : si l'IA a proposé ce groupe, sa raison et sa confiance (premier article du groupe qui en a une ; « – » + ⓘ sinon). Pas une suggestion : rien.
    const suggeres = (depart ?? []).filter((x) => x.etat === 'suggere');
    const raisonIA = suggeres.length === 0 ? undefined : (suggeres.map((x) => donnees?.raisons?.get(x.article.id)).find((r) => r?.raison) ?? {});
    fenetre = ouvrirAssociation({
      raisonIA, depart, reference, occupees: [...tailles.keys()], references: donnees.references,
      // A45 : nombre d'articles reliés à un article interne, lu dans la liste À JOUR (elle est relue à l'ouverture de la fenêtre).
      nbArticlesDe: (refId) => taillesAvecSuggestions(liste()).get(refId) ?? 0,
      // D16 : les lignes d'achat (courbe, chiffres et villes, en une lecture).
      relire: relireLignes, lireVilles: (ids) => lireLesVilles(ids), lirePrix: (ids) => lireLesPrix(ids), lireSurcouts: (ids) => lireLesSurcouts(ids),
      // C12 : les chiffres des deux montants (047, filtrés sur les articles de la fenêtre) et, au clic sur « Voir les achats → », les achats du calcul.
      lireCalculs: (ids) => lireLesCalculs(ids), lireDetail: (ids) => lireLeDetail(ids), chargerEcharts,
      renommer: async (refId, nom) => { await renommerReference(refId, nom); },
      creerReference: async (nom, unite) => (await creerArticleReference(nom, unite)).article_reference_id, obtenirUnites,
      relireReferences: async () => { const d = await lire(); if (vivant) { donnees = d; maj(); } return d.references; },
      valider: async (id, refId, k) => { try { await validerRapprochement(id, refId, k); } catch (e) { relireSiBesoin(e); throw e; } },
      sortir,
      // 040 : les refus en cours (lignes « Refusé par … » et bouton « Autoriser l’IA à le reproposer », qui agit tout de suite). Pas de bouton sur la base Supabase.
      refus: contexteRefus(),
      oublierRefus: donnees.baseSupabase === true ? null : async (af, refId) => {
        await oublierRefus(af, refId);
        if (vivant) void chargerApres(ecritRefusOublie(af, refId));
      },
      // Fermer relit la liste : des articles ont pu être écrits avant un envoi en échec.
      surFerme: () => { fenetre = null; void charger(true); revenirALArticle(); },
      // A45 : cases décochées, message « N articles rapprochés. », état confirmé montré tout de suite, puis relecture jusqu'à le voir.
      surTermine: (message, ids, ecrit) => {
        fenetre = null; selection = [];
        try { retirerDuBandeau(ids); } catch (e) { console.warn('Articles : bandeaux', e?.message); }
        toast(message, { duree: 6000 });
        void chargerApres(ecrit ?? null);
        revenirALArticle();
      },
    });
  }
  /** « Modifier » de la fiche d'un article : à la fermeture de la fenêtre « Groupe » (Enregistrer ou Annuler), la personne revient à l'onglet de l'article, relu par sa fiche. */
  function revenirALArticle() {
    const r = retourVersArticle;
    retourVersArticle = null;
    if (!r || !ongletArticle || !poste?.ouvrirOnglet) return;
    try { poste.ouvrirOnglet(posteDeArticle(r.id, r.nom)); } catch (e) { console.warn('Articles : retour à l’article impossible', e?.message); }
  }

  // ---------------------------------------------------------------- démarrage : l'accès à la base d'abord, puis la lecture
  async function demarrer(forcer = false) {
    // PERF1 · P1 : avec un instantané, la liste est déjà affichée : ni rond ni texte de chargement, la lecture se fait en arrière-plan.
    const enArrierePlan = !!donnees && !forcer;
    if (!enArrierePlan) remplir(zoneEtat, h('div', { class: 'chargement-bloc', role: 'status', dataset: { etat: 'chargement' } }, h('span', { class: 'rond-chargement' }), h('span', { class: 'aide' }, TEXTE_CHARGEMENT)));
    let etat = 'illisible';
    try { etat = (await verifierAcces(forcer)).etat; } catch (e) { console.warn('Accès à la base : vérification impossible', e?.code ?? e?.message); }
    if (!vivant) return;
    if (etat !== 'connecte') { chargement = false; donnees = null; memoire?.oublier(cleMemoire()); montrerRelecture(false); carteEtat(zoneEtat, etat, demarrer); maj(); return; }
    // 040 : qui est connecté (« Refusé par toi »), lu AVANT la liste (le badge vient d'être vérifié) : aucun nouvel affichage après coup, qui
    // gênerait une fenêtre déjà ouverte. Sans badge lisible : rien (la pastille dit alors le prénom tiré de l'adresse).
    try { moi = String((await obtenirBadge())?.claims?.email ?? ''); } catch { moi = ''; }
    if (!vivant) return;
    prefs.charger();
    void chargerFavoris();
    if (enArrierePlan) void chargerPoids({ silencieux: true }); // relecture Fable : le « Poids € » est relu aussi au retour (en silence s'il était déjà là)
    await charger(enArrierePlan);
    // « Modifier » de la fiche d'un article : la fenêtre « Groupe » s'ouvre dès que la liste est lue, puis l'adresse redevient celle de la liste (jamais un onglet piégé sur l'adresse de passage).
    if (ouvrirGroupe !== null && vivant) {
      const ref = ouvrirGroupe;
      ouvrirGroupe = null;
      remplacerAdresse(ROUTE_LISTE);
      const membres = donnees ? liste().filter((y) => aUnRapprochement(y) && y.reference?.id === ref) : [];
      retourVersArticle = { id: ref, nom: membres[0]?.reference?.nom ?? null };
      if (membres.length > 0) ouvrirLaFenetre(membres[0].reference, membres);
      else { retourVersArticle = null; toast('Article interne introuvable : il a peut-être été défait ou la liste n’a pas pu être lue.', { duree: 6000 }); } // le « Modifier » de la fiche ne reste jamais sans réponse ; la liste reste là, l'onglet de l'article aussi
      garderEtat();
    }
  }
  // « Colonnes », « Mes vues » : l'écran se redessine ; une de mes vues gardée dans l'onglet est reprise dès qu'elle est lue (filtres et tri viennent de l'onglet).
  prefs.ecouter((quoi) => {
    if (!vivant) return;
    if (persoAttendu) { const v = prefs.vuePerso(persoAttendu); if (v) { prefs.activer(v); persoAttendu = null; } }
    if (quoi === 'vue-retiree') criteres = { ...CRITERES_ARTICLES_VIDES, recherche: criteres.recherche };
    delete zoneTitre.dataset.cle;
    garderInstantane(); // relecture Fable : les colonnes et vues lues ou changées suivent dans l'instantané
    maj();
  });
  majTitre();
  // PERF1 · P1 : l'instantané se dessine juste après le montage (après la remise à zéro du défilement faite par ecrans.js, pour que la position gardée soit reprise).
  if (instantane) queueMicrotask(() => { if (vivant) maj(); });
  void demarrer(false).then(() => verifierPasseEnCours());
  // La position de défilement est gardée dans l'onglet (au plus une fois par image) pour être reprise au retour.
  let imageDefilement = 0;
  const surDefilement = () => { if (!poste || imageDefilement) return; imageDefilement = requestAnimationFrame(() => { imageDefilement = 0; if (vivant) garderEtat(true); }); };
  if (poste) conteneur.addEventListener('scroll', surDefilement, { passive: true });
  // Rang 4 : le sous-onglet « Rapprochement » (autre onglet, qui peut rester ouvert) écrit, refuse ou annule un refus, puis le dit par le signal « articles modifiés » : la liste se relit (sans cela elle resterait
  // périmée jusqu'au prochain rechargement) et décoche les articles qui viennent d'être traités.
  const arretCompteur = surArticlesModifies((ids) => {
    if (!vivant) return;
    if (ids.length > 0) selection = selection.filter((i) => !ids.includes(String(i)));
    void charger(true);
  });
  const sansFavoris = surFavoris(() => { if (vivant && criteres.favoris === 'oui') maj(); }); // le filtre « Mes favoris » suit les étoiles
  return () => { vivant = false; sansFavoris(); clearTimeout(minuteurEtat); if (adr.minuterie !== null) clearTimeout(adr.minuterie); conteneur.removeEventListener('focusout', surChampRecherche); conteneur.removeEventListener('keydown', surChampRecherche); prefs.arreter(); arretCompteur(); fenetre?.fermer(); fenetre = null; conteneur.removeEventListener('scroll', surDefilement); if (imageDefilement) cancelAnimationFrame(imageDefilement); };
}
