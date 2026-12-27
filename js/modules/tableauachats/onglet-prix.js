// Module Achats « Tableau de bord 2 » : onglet « Prix et hausses » : le tableau des articles achetés, une ligne par GROUPE (article interne ; un article fournisseur sans article interne garde sa ligne),
// puis, au clic sur une ligne, à droite, la liste des articles du groupe et la courbe de leurs prix en base 100 (le même composant que la fenêtre « Groupe » des Articles,
// js/modules/achatscommun/courbe-groupe.js), et en dessous le détail des achats. D16 (30/11/2026) : plus de courbe par agence.
// Lecture seule, sauf la zone de décision des cartes en hausse (043, idée 13 : boutons « Accepter la hausse du prix », « À négocier »), écrite par hausses.js, le seul fichier qui écrit. Les chiffres viennent de prix.js (recalculés sur la sélection) ; cet écran ne propose aucune modification des rapprochements : ses cases masquent seulement une courbe.
// A87 (dessin validé par Jérôme le 30/11/2026) : les mêmes pastilles que l'écran Articles (« À rapprocher », « ✦ Suggestions IA à valider », « Rapprochés », « Poids € : A ▾ »),
// « Hausses seulement » devient une pastille, « Cacher peu de données » devient un badge « Peu de données » sur la ligne, et trois colonnes Moins cher / Plus cher / Écart
// (sur le dernier prix de chaque article du groupe).
import { h, icone, iconeInfo, ouvrirMenu, remplir, toast, valeurManquante } from '../../os/ui.js';
import { comboPoids, comptesPoids, poidsDeDepart, TEXTE_POIDS_ERREUR, TEXTE_POIDS_INDISPONIBLE } from '../../os/poids-euros.js';
import { carte, pagination, PAR_PAGE, alerte, filtresBarre } from './composants.js';
import { nbFiltresActifs, valeursDistinctes } from './filtrage.js';
import { estFournisseurFavori } from '../achatscommun/favoris-partages.js';
import { formater } from './formats.js';
import { triSuivant } from './tri.js';
import { FILTRES_ETAT, comparerDerniersPrix, ecartFort, classeArticle, classeLigne, comptesEtats, TRI_DEFAUT, TRI_GROUPES_DEFAUT, chiffresCarte, filtrerArticles, trierArticles, achatsDe, agenceDe, chantierDe, enHausse, evolutionArticles, filtrerGroupes, filtrerLignesPrix, groupesPrix, lettreArticle, pontDe, seriesGroupe, trierGroupes, variationNulle } from './prix.js';
import { detailAVerifier, marquerArticles, pastilleAVerifier } from '../achatscommun/a-verifier.js';
import { fichierArticles } from './csv.js';
import { zoneDecision, confirmerDecision, envoyerDecision, noterDecision, allerContacter, CODES_PERIMES } from './hausses.js';
import { compteLecteur } from '../achatscommun/compte-lecteur.js';
import { piedCarte } from './carte-article.js';
import { negociationDe, libelleMoyenCourt, moisDeLaListe } from './negociations-logique.js';
import { etatsDesArticles, TITRE_COLONNE_ETAT, INFO_COLONNE_ETAT } from './etat-articles.js';
import { aTraiter, chiffresDeLaBase, filtresBloquent, phraseSurcout, etatZone, TEXTE_RETIRE_FILTRES } from './hausses-logique.js';
import { articleAvecReference } from '../achatscommun/a-negocier.js';
import { fenetrePeriode } from '../achatscommun/courbe-prix.js';
import { TEXTE_DECOCHER_CACHE, chiffresArticle, ligneReference, teteArticle, zoneCourbe } from '../achatscommun/courbe-groupe.js';
import { periodeAchats } from '../achatscommun/periode.js';
import { lettresDuGroupe } from '../achatscommun/lettres.js';
import { arrondiSurcout } from '../achatscommun/ecarts.js';
import { RAISONS_SURCOUT, etapesCalculSurcout, lireCalcul, montantsSurcout, raisonsHorsCalcul, raisonsSurcout } from '../achatscommun/calcul-surcout.js';
import { lireDetailSurcout } from '../achatscommun/calcul-surcout-donnees.js';
import { boutonVoirCalcul, bulleCalcul, detailAchats, lignesDeuxMontants, lectureDeuxMontants, surcoutNonLu } from '../achatscommun/calcul-surcout-vue.js';
import { badgeAvecBulle } from '../achatscommun/donnee-manquante.js';
import { boutonVue, phraseListe } from '../crm/barre-liste.js';
import { remplacerAdresse, segments } from '../../os/router.js';
import { requeteDeEtat } from './adresse-etat.js';
import { feuilleCommune } from '../achatscommun/feuille-commune.js';
import { VUES_HAUSSES, VUE_DE_L_ONGLET, vueParId, vueLisible, vueDEtatDeNegociation, etatLigneDeLaVue, idsDeLaVue, phraseHausses, adresseDeVue, filtresAjoutesEnListe, BULLE_VUE_ILLISIBLE, MOTS_EFFACER } from './vues-hausses.js';
import { etatInitial, etatValide, etatApresChangementDeVue, etatSansPastilleDiscussion, AVIS_DISCUSSION_EN_VUE } from './etat-hausses.js';
import { creerPreferencesListe } from '../achatscommun/preferences-listes-ecran.js';
import { estIdDeVuePerso } from '../achatscommun/preferences-listes.js';
import { prixAvecUnite } from '../achatscommun/prix-unite.js';
import { libellePrixAu } from '../achatscommun/unite-achat.js';

const COLONNES = [
  { cle: 'nom', titre: 'Article interne' }, { cle: 'depense', titre: 'Dépense', droite: true },
  { cle: 'prix_min', titre: 'Moins cher', droite: true }, { cle: 'prix_max', titre: 'Plus cher', droite: true }, { cle: 'ecart_pct', titre: 'Écart', droite: true },
  { cle: 'variation_pct', titre: 'Var.', droite: true }, { cle: 'etat_rang', titre: TITRE_COLONNE_ETAT },
];
/** A87 : raison des pastilles d'état grisées quand la table des rapprochements n'a pas pu être lue (le reste de l'onglet s'affiche). */
export const TEXTE_ETATS_INDISPONIBLES = 'État des rapprochements indisponible pour l’instant : clique sur « Actualiser ».';
/** A87 (relecture Fable 2) : chaque plafond de lecture est dit avec ce qu'il touche. */
export const TEXTE_ETATS_TRONQUES = 'L’état des rapprochements n’a pas pu être lu en entier : les nombres et le contenu des pastilles « À rapprocher », « Suggestions IA à valider » et « Rapprochés » peuvent être incomplets.';
export const TEXTE_POIDS_TRONQUE = 'Le « Poids » n’a pas pu être lu en entier : des articles sont comptés « Faible » par défaut.';
/** Raison des cases vides « Plus cher » / « Écart » (relecture Fable 7). */
export const RAISONS_VIDE = {
  seul: 'Un seul prix : rien à comparer.',
  coefficient: 'Un seul prix comparable (contenu manquant) : les autres articles de l’article interne n’ont pas de contenu dans l’unité de l’article interne.',
  unites: 'Prix non comparables : unités différentes et pas de contenu.',
  sans_prix: 'Pas de dernier prix.',
};
export const TEXTE_PEU_DE_DONNEES = 'Moins de 3 achats par article sur la sélection : la variation est peu fiable.';
export const TEXTE_PEU_DE_DONNEES_ARTICLE = 'Moins de 3 achats sur la sélection : la variation est peu fiable.';
/** P6 (règle du 02/12/2026) : article en hausse dont le surcoût n'a pas pu être lu (v_hausses_cartes illisible) : la boîte reste, « Surcoût sur un an : – ⓘ ». */
export const TEXTE_SURCOUT_NON_LU = 'Pas disponible pour l’instant : le calcul n’a pas pu être lu.';
export const AVERTISSEMENT_TRONQUE = 'Toutes les lignes d’achat n’ont pas pu être lues (les plus anciennes manquent) : les chiffres peuvent être incomplets.';
export const TEXTE_OUVRIR_ARTICLE = 'Un clic sur une ligne ouvre l’article : courbe des prix, factures et décision.';
export const TEXTE_CHOISIR_LIGNE = 'Clique sur une ligne pour voir la courbe des prix de ses articles.';
/** Plan C8 (dessin validé, point 3) : les longues explications de la courbe passent dans l'icône ⓘ à côté de son titre. */
export const texteNoteCourbe = (m = periodeAchats()) => `Courbe en base 100 sur les ${m} derniers mois : le moins cher des premiers prix des articles cochés vaut 100 %. Passe la souris sur un point pour voir le vrai prix. Prix d’un jour = montant de la ligne divisé par la quantité, en unité de l’article interne quand l’article est rapproché ; plusieurs achats le même jour : prix moyen, pondéré par les quantités.`;
export const texteInfoCourbe = (m = periodeAchats()) => `${TEXTE_DECOCHER_CACHE} ${texteNoteCourbe(m)}`;
/** Plan C8 (dessin validé, point 4) : la 2e colonne de prix seulement si un prix est converti (coefficient différent de 1). */
export const prixConverti = (achats) => achats.some((l) => Number.isFinite(l.coefficient) && l.coefficient > 0 && Math.abs(l.coefficient - 1) > 1e-9);
const nbArticles = (g) => (g.sansGroupe ? `sans article interne${g.articles[0]?.fournisseur ? ` · ${g.articles[0].fournisseur}` : ''}`
  : `${g.articles.length} ${g.articles.length === 1 ? 'article fournisseur' : 'articles fournisseurs'} · ${g.nb_fournisseurs} ${g.nb_fournisseurs === 1 ? 'fournisseur' : 'fournisseurs'}`);
export const TEXTE_VARIATION_NON_CALCULABLE = 'Variation non calculable : une seule date d’achat sur la sélection.';
/** A87 : un prix des colonnes « Moins cher » / « Plus cher » (dernier prix, avec son unité) et, dessous, le fournisseur ; vide = « – ⓘ » (règle du 02/12/2026 : la bulle dit pourquoi). */
function cellulePrix(point, raisonVide, libelle) {
  if (!point) return valeurManquante(raisonVide, libelle);
  return h('span', { class: 'ta-prix-bloc' }, h('span', {}, prixAvecUnite(point.prix, point.unite, { libelle })), h('small', { class: 'ta-prix-date ta-prix-fournisseur', title: point.fournisseur }, point.fournisseur));
}
/** « Prix en hausse » : la même case, avec la lettre du fournisseur sous le prix (la légende est sous le nom de l'article). */
function celluleLettre(point, raisonVide, libelle, lettre) {
  if (!point || !lettre) return cellulePrix(point, raisonVide, libelle);
  return h('span', { class: 'ta-prix-bloc' }, h('span', {}, prixAvecUnite(point.prix, point.unite, { libelle })), h('small', { class: 'ta-prix-date', title: point.fournisseur, dataset: { role: 'lettre' } }, lettre));
}
/** A87 : écart entre le plus cher et le moins cher ; « = 0 % » pour des prix égaux (comme Var.) ; en rouge à partir de SEUIL_ECART_FORT %. */
function celluleEcart(g) {
  if (g.ecart_pct === null) return valeurManquante(RAISONS_VIDE[g.raison_vide] ?? RAISONS_VIDE.seul, 'Écart');
  if (variationNulle(g.ecart_pct)) return h('span', { class: 'ta-neutre' }, '= 0 %');
  return h('span', { class: ecartFort(g.ecart_pct) ? 'ta-mauvais' : 'ta-neutre' }, `+${formater(g.ecart_pct, 'pourcent1')}`);
}

/** Variation du prix : une hausse est en rouge (elle coûte), une baisse en vert ; « – ⓘ » si elle n'est pas calculable (une seule date d'achat). */
function variation(pct) {
  if (pct === null) return valeurManquante(TEXTE_VARIATION_NON_CALCULABLE, 'Var.');
  if (variationNulle(pct)) return h('span', { class: 'ta-neutre' }, '= 0 %');
  return h('span', { class: pct > 0 ? 'ta-mauvais' : 'ta-bon' }, `${pct > 0 ? '▲ +' : '▼ −'}${formater(Math.abs(pct), 'pourcent1')}`);
}

/** `court` : dans une colonne déjà nommée « Rapprochement », le badge dit seulement « Validé » ou « Automatique ». */
export function badgeRapprochement(origine, court = false) {
  if (origine === 'valide') return h('span', { class: 'ta-badge ta-badge-valide', title: 'Cet article est relié à un article interne, et ce lien a été validé.' }, court ? 'Validé' : 'Rapprochement validé');
  if (origine === 'automatique') return h('span', { class: 'ta-badge ta-badge-auto', title: 'Cet article est relié à un article interne par un rapprochement automatique, pas encore confirmé.' }, court ? 'Automatique' : 'Rapprochement automatique');
  return null;
}
const badgePeu = (g) => (g.peu_de_donnees ? badgeAvecBulle('Peu de données', TEXTE_PEU_DE_DONNEES, { classe: 'ta-badge-peu', role: 'badge-peu' }) : null);
export function signaux(a) {
  return h('span', { class: 'ta-badges' }, badgeRapprochement(a.origine_rapprochement),
    a.agences_differentes ? h('span', { class: 'ta-badge ta-badge-signal', title: `Acheté dans ${a.nb_agences} agences : le prix peut changer d’une agence à l’autre.` }, 'Agences différentes') : null,
    a.unites_differentes ? h('span', { class: 'ta-badge ta-badge-signal', title: 'Les factures n’écrivent pas toutes la même unité pour cet article : compare les prix avec prudence.' }, 'Unités différentes') : null,
    // Cas 6 tranché par Jérôme (02/12/2026) : le badge reste écrit ; le clic (ou le ⓘ) ouvre la bulle.
    a.peu_de_donnees ? badgeAvecBulle('Peu de données', TEXTE_PEU_DE_DONNEES_ARTICLE, { role: 'badge-peu-article' }) : null);
}

/** Les lettres des fournisseurs d'une ligne (règle commune, par dépense sur la période) : les mêmes dans la liste, le détail et la fiche. */
function lettresDeLigne(g, donnees, fenetre) {
  const membres = g.sansGroupe ? g.articles : (donnees.attributs ?? []).filter((x) => x.rapproche && `ref:${x.article_reference_id}` === g.cle);
  const pourLettres = [...membres, ...g.articles.filter((a) => !membres.some((m) => m.article_fournisseur_id === a.article_fournisseur_id))]
    .map((a) => ({ article_fournisseur_id: a.article_fournisseur_id, fournisseur: a.fournisseur, horsGroupe: !g.sansGroupe && a.origine_rapprochement !== 'valide' }));
  return lettresDuGroupe(pourLettres, donnees.lignes, fenetre);
}

/**
 * Détail d'un groupe : à droite du tableau, le titre, la liste de ses articles (case qui masque la courbe, pastille, lettre, fournisseur, référence, chiffres) et la courbe ;
 * en dessous, les rapprochements automatiques proposés et le détail des achats (avec la lettre de l'article).
 */
function detail(ctx, g, donnees, lignes, masques, { surFermer, surMasquer, filtres, surDecision, surPerime, surResultat = () => {} }) {
  const trier = (liste) => liste.sort((x, y) => y.date_prix.localeCompare(x.date_prix) || x.ligne_id.localeCompare(y.ligne_id));
  const achats = trier(g.articles.flatMap((a) => achatsDe(lignes, a.article_fournisseur_id)));
  // 043 (relecture Fable) : avec les filtres par défaut, les cartes et la courbe lisent la MÊME fenêtre que la base (même jour il y a N mois → aujourd'hui, fenetrePeriode ;
  // N = la période de l'espace, plan C8), pas la Période « 24 mois glissants » (qui commence au 1er du mois) : sinon une carte pouvait montrer une baisse sous des boutons
  // de hausse. Avec une autre Période ou un Chantier (on ne décide pas), rien ne change : la carte suit les filtres. Le détail des achats en dessous suit toujours les filtres.
  const parDefaut = !filtresBloquent(filtres);
  const pourCartes = !parDefaut ? achats
    : trier(g.articles.flatMap((a) => achatsDe(filtrerLignesPrix(donnees.lignes, { ...filtres, periode: undefined }), a.article_fournisseur_id)));
  // Premier, Dernier et Variation des cartes = ceux de la courbe (même prix en unité de référence, même fenêtre : la période de l'espace).
  const fenetre = fenetrePeriode();
  // C12 (règle commune des lettres, Q10 « par poids ») : la lettre ET la couleur de chaque article viennent de lettresDuGroupe (achatscommun/lettres.js) : dépense sur
  // la période de l'espace, sur les lignes NON filtrées, sur TOUT le groupe (même les articles cachés par un filtre) ; les liens pas encore validés (rapprochement
  // automatique) après, comme les suggestions de la fenêtre « Groupe » des Articles. La lettre ne bouge donc pas avec les filtres Période / Chantier, et elle est la
  // même que dans la fenêtre « Groupe ». L'ordre des cartes, lui, reste celui d'aujourd'hui (dépense sur la sélection).
  // Relecture Fable de la PR 892 : la fenêtre « Groupe » des Articles fait le même calcul sur les lignes qu'elle lit pour le groupe seul. Si la lecture des lignes de
  // cet onglet atteint son plafond (20 pages, l'écran le dit), les dépenses ici peuvent être incomplètes et une lettre peut alors différer entre les deux écrans.
  const lettres = lettresDeLigne(g, donnees, fenetre);
  const lettreDe = new Map([...lettres].map(([id, l]) => [id, l.lettre]));
  const rangDe = (id, i) => lettres.get(id)?.rang ?? i;
  const series = seriesGroupe(pourCartes, g.articles, lettres);
  // C9-6 (règle de Jérôme « cohérence entre les écrans ») : la phrase « 100 % = … » dans l'icône ⓘ du titre, comme dans la fenêtre « Groupe » des Articles.
  const courbe = zoneCourbe({ charger: ctx.chargerEcharts, info: texteInfoCourbe(), noteDansInfo: true });
  ctx.graphiques.push({ dispose: () => courbe.liberer() });
  const deuxPrix = prixConverti(achats);
  // C3-2b (Q3 de Jérôme, 15/12/2026) : « Prix net » devient « Prix payé » partout ; « Prix en unité de référence » devient « Prix au … » (le mot de l'unité de l'article interne).
  const prixAu = libellePrixAu(achats.find((l) => l.unite_reference)?.unite_reference ?? '');
  const ponts = g.articles.map((a) => pontDe(donnees.ponts, a.article_fournisseur_id)).filter((p) => p && !p.source_rapprochee);
  const titre = `${g.nom} · ${g.articles.length} ${g.articles.length === 1 ? 'article fournisseur' : 'articles fournisseurs'}`;
  // Plan C8 (décision 2) : avec les filtres par défaut, les chiffres des cartes viennent de la base (v_hausses_etat et v_hausses_cartes) ; sinon (ou sans ligne dans
  // ces vues : base en 043) le calcul d'avant, sur les lignes et la courbe.
  const etatDe = (id) => (donnees.hausses ?? []).find((x) => x.article_fournisseur_id === id) ?? null;
  const chiffres = g.articles.map((a, i) => ((parDefaut ? chiffresDeLaBase(etatDe(a.article_fournisseur_id), donnees.cartes?.get(a.article_fournisseur_id) ?? null, series[i]?.unite ?? '') : null)
    ?? chiffresCarte(a, series[i], pourCartes, fenetre))).map((c, i) => (g.articles[i].a_verifier ? { ...c, variation_pct: null, en_hausse: false, a_verifier: g.articles[i].a_verifier } : c));
  // Plan C8 (dessin validé, point 5) : la phrase du surcoût, sous la carte d'un article en hausse (base) quand un article de son groupe est moins cher.
  // C12 (PR 2, dessin validé le 01/12, diapo 1) : sous la 1re phrase, le surcoût en DEUX montants (au dernier prix d'abord, puis au prix moyen) et un seul ⓘ.
  // La boîte reste un <div> (un <p> ne peut contenir ni les puces ni un <details>) ; même classe, même style. Condition d'affichage inchangée (article en hausse).
  const surcout = (a) => {
    // Condition d'affichage élargie (décision de Jérôme du 01/12, point 6 de la relecture Fable de la PR 892) : la boîte s'affiche aussi pour un article qui n'a de
    // surcoût qu'au prix moyen (rien au dernier prix, au moins 1 € au prix moyen), même s'il n'est pas en hausse. Les autres cartes ne changent pas.
    const calc = lireCalcul(donnees.calculs?.get(String(a.article_fournisseur_id)) ?? null);
    const m = calc ? montantsSurcout(calc) : null;
    const moyenSeul = !!m && !(m.dernier?.arrondi > 0) && m.moyen?.arrondi > 0;
    const enHausse = etatDe(a.article_fournisseur_id)?.en_hausse === true;
    if (!enHausse && !moyenSeul) return null;
    // P6 (règle du 02/12/2026) : la base dit « en hausse » mais les chiffres des cartes (v_hausses_cartes) sont illisibles : la boîte ne disparaît plus. Si la vue de
    // calcul (047) a répondu avec un montant, elle montre les deux montants (sans la première phrase, qui a besoin des cartes) ; pendant sa lecture : « … » ;
    // « Surcoût sur un an : – ⓘ » seulement quand AUCUN montant n'est disponible.
    const sansCartes = enHausse && !donnees.cartes;
    const aUnMontant = !!m && Boolean(m.dernier || m.moyen);
    if (sansCartes && donnees.calculs !== undefined && !aUnMontant) return h('div', { class: 'ta-surcout', dataset: { role: 'surcout', etat: 'non-lu' } }, surcoutNonLu(TEXTE_SURCOUT_NON_LU));
    const c = donnees.cartes?.get(a.article_fournisseur_id) ?? null;
    // Relecture Fable de la PR 892 : un filtre (Fournisseur, Chantier, Période) peut retirer le moins cher de l'écran ; « plus cher que B » parlerait alors d'une carte
    // absente : on écrit « B · <fournisseur> », comme dans la bulle.
    const mc = c?.article_moins_cher_id ?? null;
    const visible = mc && g.articles.some((x) => x.article_fournisseur_id === mc);
    const lettre = !mc ? '' : visible ? lettreDe.get(mc) ?? '' : nomDe(mc, c.fournisseur_moins_cher);
    const p = enHausse ? phraseSurcout(c, { lettre, fournisseurCarte: a.fournisseur, premiereSeule: true }) : null;
    if (!p && !moyenSeul && !sansCartes) return null;
    return h('div', { class: 'ta-surcout', dataset: { role: 'surcout' } }, p ? h('span', { class: 'ta-surcout-phrase' }, p) : null, deuxMontants(a, c));
  };
  /** « A · Fournisseur Bleu » : le nom d'un article dans la bulle et le titre du détail (la lettre de la règle commune, puis le fournisseur). */
  const nomDe = (id, fournisseur) => [lettreDe.get(id), fournisseur].filter(Boolean).join(' · ');
  function deuxMontants(a, c) {
    const id = a.article_fournisseur_id;
    // Suite de la relecture Fable de la PR 892 (Q65) : la vue 047 est lue APRÈS l'affichage de l'onglet ; tant qu'elle n'a pas répondu (`undefined`), la boîte
    // garde sa place et dit « Surcoût sur un an : … » (même texte que la fenêtre « Groupe ») ; l'écran se redessine quand les deux montants arrivent.
    if (donnees.calculs === undefined) return lectureDeuxMontants();
    // Cas C5 : la vue de calcul ne répond pas (047 pas installée, panne) : le montant au dernier prix d'aujourd'hui (v_hausses_cartes), le prix moyen « pas
    // disponible pour l'instant », pas de ⓘ.
    if (!donnees.calculs) {
      const exact = Number.isFinite(c?.surcout_an) ? c.surcout_an : null;
      const dernier = exact !== null && arrondiSurcout(exact) > 0 ? { exact, arrondi: arrondiSurcout(exact) } : null;
      // Un écart réel dont le montant s'arrondit à 0 € : « moins de 1 € » (C2b), jamais « au prix du moins cher » (relecture Fable de la PR 892).
      const raison = dernier ? null : exact !== null && exact > 0 ? RAISONS_SURCOUT.C2b : RAISONS_SURCOUT.C2;
      return lignesDeuxMontants({ montants: { dernier, moyen: null }, raisons: { dernier: raison, moyen: RAISONS_SURCOUT.C5 } });
    }
    const brut = donnees.calculs.get(String(id)) ?? null;
    const calc = lireCalcul(brut);
    // La vue répond mais n'a pas l'article : il n'est plus cher dans aucun des deux calculs (raisons de calcul-surcout.js) ; rien à expliquer, pas de ⓘ.
    if (!calc) return lignesDeuxMontants({ montants: { dernier: null, moyen: null }, raisons: raisonsHorsCalcul({ aUnMoinsCher: Boolean(c?.article_moins_cher_id) }) });
    const etapes = etapesCalculSurcout(calc, {
      nomCarte: nomDe(id, a.fournisseur),
      nomMoinsCher: calc.moinsCherId ? nomDe(calc.moinsCherId, calc.fournisseurMoinsCher) : undefined,
      nomMoinsCherMoyen: calc.moinsCherMoyenId ? nomDe(calc.moinsCherMoyenId, calc.fournisseurMoinsCherMoyen) : undefined,
    });
    const n = calc.nbAchats ?? 0;
    const detail = detailAchats({
      resume: n === 1 ? 'Voir l’achat →' : `Voir les ${n} achats →`, titre: `Détail du calcul · ${nomDe(id, a.fournisseur)}`,
      charger: () => lireDetailSurcout([id]), calculs: [brut], lettres, articles: new Map([[id, a.designation || a.fournisseur]]), libelle: a.designation || a.fournisseur, jour: fenetre.au,
    });
    return lignesDeuxMontants({ montants: montantsSurcout(calc), mois: calc.mois, raisons: raisonsSurcout(calc), info: boutonVoirCalcul({ contenu: bulleCalcul(etapes, detail) }) });
  }
  // Les pastilles de chaque carte, gardées : la boîte du surcoût se place juste après (majSurcouts, à l'arrivée du calcul 047).
  const signauxDe = g.articles.map((a) => signaux(a));
  const cartes = g.articles.map((a, i) => {
    const cache = masques.includes(a.article_fournisseur_id);
    const coche = h('input', { type: 'checkbox', checked: !cache, 'aria-label': `Montrer la courbe de ${lettreDe.get(a.article_fournisseur_id) ?? lettreArticle(i)} : ${a.fournisseur}`, dataset: { role: 'masquer-courbe' },
      onchange: (e) => { carteLi.classList.toggle('cg-cache', !e.target.checked); surMasquer(a.article_fournisseur_id, !e.target.checked); courbe.dessiner(series, masquesActuels()); } });
    const carteLi = h('li', { class: `ta-prix-carte${cache ? ' cg-cache' : ''}`, dataset: { article: a.article_fournisseur_id } },
      h('label', { class: 'ta-prix-carte-tete' }, teteArticle({ coche, index: rangDe(a.article_fournisseur_id, i), lettre: lettreDe.get(a.article_fournisseur_id) ?? lettreArticle(i), fournisseur: a.fournisseur })),
      ligneReference(a.reference_fournisseur, a.designation),
      chiffresArticle(chiffres[i], { details: true }), signauxDe[i], surcout(a));
    // 043 (idée 13) : la décision sur la hausse, sous les pastilles (dessin validé), puis les liens du bas.
    const dernierAchat = achatsDe(pourCartes, a.article_fournisseur_id)[0] ?? null;
    const zone = zoneDecision({ articleId: a.article_fournisseur_id, carte: chiffres[i], hausses: donnees.hausses, filtres, surDecision, surPerime, surResultat, donnees, dernierAchat, fournisseurId: a.fournisseur_id, nom: articleAvecReference(a), fournisseur: a.fournisseur,
      negociation: (id, decisionId) => negociationDe(donnees.negociations ?? [], id, decisionId), libelleMoyen: () => libelleMoyenCourt(moisDeLaListe(donnees.negociations ?? [])) });
    // Vue des hausses absente : pas de zone de décision, les deux liens restent.
    if (zone) carteLi.append(zone, zone._pied); else carteLi.append(piedCarte({ ouverte: false, neg: null, dernierAchat, fournisseurId: a.fournisseur_id }));
    return carteLi;
  });
  const masquesActuels = () => g.articles.filter((a, i) => !cartes[i].querySelector('input').checked).map((a) => a.article_fournisseur_id);
  const panneau = h('section', { class: 'ta-prix-panneau', dataset: { role: 'detail-groupe', groupe: g.cle } },
    h('h3', { class: 'ta-prix-panneau-titre' }, titre),
    h('div', { class: 'ta-prix-panneau-corps' },
      h('div', { class: 'ta-prix-panneau-liste' }, h('ul', { class: 'ta-prix-cartes', 'aria-label': `Articles de ${g.nom}` }, cartes)),
      courbe.racine));
  const dessous = h('div', { class: 'ta-prix-dessous', dataset: { role: 'detail-achats' } },
    ...ponts.map((pont) => h('p', { class: 'ta-prix-pont', role: 'note' }, h('strong', {}, 'Rapprochement automatique'), pont.applique ? '' : ' proposé (pas encore utilisé dans les prix)', ` : ${pont.designation ? `« ${pont.designation} » : ` : ''}${pont.motif ?? 'article relié à un article du même fournisseur'}${pont.reference_cible ? ` (réf. ${pont.reference_cible})` : ''}. À confirmer dans l’écran des articles.`)),
    h('div', { class: 'ta-defile' }, h('table', { class: 'ta-tableau', dataset: { role: 'achats-article' } },
      h('caption', { class: 'ta-legende' }, `Détail des achats (${achats.length})`),
      h('thead', {}, h('tr', {}, h('th', { scope: 'col' }, 'Art.'), h('th', { scope: 'col' }, 'Date'), h('th', { scope: 'col' }, 'Agence'), h('th', { scope: 'col', class: 'ta-droite' }, 'Quantité'), h('th', { scope: 'col', class: 'ta-droite' }, deuxPrix ? 'Prix payé' : 'Prix'), deuxPrix ? h('th', { scope: 'col', class: 'ta-droite' }, prixAu) : null, h('th', { scope: 'col' }, 'Chantier'), h('th', { scope: 'col' }, 'Facture'))),
      h('tbody', {}, achats.map((l) => h('tr', {},
        h('td', { dataset: { libelle: 'Article fournisseur' } }, h('span', { class: 'cg-lettre' }, lettreDe.get(l.article_fournisseur_id) ?? '')),
        h('td', { dataset: { libelle: 'Date' } }, formater(l.date_prix, 'date')), h('td', { dataset: { libelle: 'Agence' } }, agenceDe(l)),
        h('td', { class: 'ta-droite', dataset: { libelle: 'Quantité' } }, `${formater(l.quantite, 'decimal2')}${l.unite ? ` ${l.unite}` : ''}`),
        // Plan C8 (point 4) : une seule colonne « Prix » (avec son unité) quand aucun prix n'est converti ; sinon « Prix payé » et « Prix au … » (C3-2b).
        h('td', { class: 'ta-droite', dataset: { libelle: deuxPrix ? 'Prix payé' : 'Prix' } }, prixAvecUnite(l.montant_ht / l.quantite, l.unite, { libelle: deuxPrix ? 'Prix payé' : 'Prix' })),
        deuxPrix ? h('td', { class: 'ta-droite', dataset: { libelle: prixAu } }, prixAvecUnite(l.prix_unite_reference, l.unite_reference, { libelle: prixAu })) : null,
        h('td', { dataset: { libelle: 'Chantier' } }, chantierDe(l)), h('td', { dataset: { libelle: 'Facture' } }, l.numero || 'Sans numéro')))))),
    h('p', { class: 'ta-rappel' }, h('button', { type: 'button', class: 'ta-fb-bouton', onclick: surFermer }, 'Fermer le détail')));
  /**
   * Relecture Fable de la PR 894 : à l'arrivée du calcul 047, SEULES les boîtes du surcoût des cartes ouvertes changent (« Surcoût sur un an : … » → les deux
   * montants, ou le repli C5). Une carte « prix moyen seul » (pas en hausse) reçoit sa boîte à ce moment-là. Le tableau, la courbe (et son ⓘ), les décisions en
   * cours (zoneDecision) et le focus ne bougent pas.
   */
  function majSurcouts() {
    g.articles.forEach((a, i) => {
      const li = cartes[i];
      const ancienne = li.querySelector(':scope > [data-role="surcout"]');
      const nouvelle = surcout(a);
      if (ancienne && nouvelle) ancienne.replaceWith(nouvelle);
      else if (ancienne) ancienne.remove();
      else if (nouvelle) signauxDe[i].after(nouvelle);
    });
  }
  /** Négociation des hausses : les négociations viennent d'arriver (ou ont changé) : seules les zones de décision des cartes sont redessinées (la courbe, le tableau et le focus ne bougent pas). */
  function majNegociations() { for (const li of cartes) li.querySelector(':scope > [data-role="hausse"]')?._redessiner?.(); }
  return { panneau, dessous, dessiner: () => courbe.dessiner(series, masques), majSurcouts, majNegociations };
}

/** PR P9 : l'objet d'état gardé (etat-hausses.js) rangé dans la mémoire de l'onglet (les mêmes champs que l'ancienne page ; « À décider » et « À négocier » n'y sont plus des pastilles). */
const memoireDepuisEtat = (e) => ({
  vue: e.vue, recherche: e.recherche, locaux: e.filtresAjoutes.fournisseurs.length ? { fournisseur: { type: 'liste', choix: [...e.filtresAjoutes.fournisseurs] } } : {}, hausses: e.filtresAjoutes.hausses,
  traiter: false, traiterParLeMenu: false, negocier: false, discussion: e.filtresAjoutes.discussion, filtreEtat: e.filtresAjoutes.etat, poids: [...e.filtresAjoutes.poids],
  tri: { cle: e.tri.critere, sens: e.tri.sens }, page: e.page, choisi: e.ligneOuverte, masques: JSON.parse(JSON.stringify(e.masques)),
});

/** L'onglet. `etat` : mémoire de l'onglet (recherche, tri, page, groupe ouvert, courbes masquées) gardée d'un redessin à l'autre. */
export function rendrePrix(ctx, donnees, filtres) {
  // « Prix en hausse » (08/12/2026) : `ctx.liste` non null = la liste des articles ouverte par le menu (colonne « Article », lignes à déplier, un clic ouvre l'article en onglet).
  const liste = ctx.liste ?? null;
  const adresseVue = (id) => (vues.adresseDe ?? ((i) => adresseDeVue(i, vues.aVues)))(id);
  // PR P9 : `ctx.vues` non null = la page à vues (bouton « Vue ▾ », phrase, état gardé) ; null = l'onglet d'avant, à l'identique.
  const vues = ctx.vues ?? null;
  const depart = vues ? (etatValide(vues.etatDepart) ? vues.etatDepart : etatInitial(vues.vueId ?? VUE_DE_L_ONGLET)) : null;
  // `poids` : null tant que le choix de départ n'est pas posé (A si des articles sont A, comme Articles et le dessin) ; [] = tous.
  // Plan C8 (dessin validé, point 1) : ouvert depuis « Hausses de prix » du menu, la pastille « À décider » est allumée au départ (avant : « Hausses seulement »).
  let convertiDepart = false; // 06/12/2026 : un état d'avant avec « En discussion » allumée s'ouvre sur la vue « En discussion » (avis écrit)
  const etat = ctx.etatOnglet('prix', () => vues ? (() => { const r = etatSansPastilleDiscussion(depart); convertiDepart = r.converti; return memoireDepuisEtat(r.etat); })() : ({ recherche: '', locaux: {}, hausses: false, traiter: ctx.aTraiterAuDepart === true, traiterParLeMenu: ctx.aTraiterAuDepart === true, negocier: false, discussion: false, filtreEtat: null, poids: null, tri: TRI_GROUPES_DEFAUT, page: 0, choisi: null, masques: {} }));
  if (!etat.masques) etat.masques = {};
  if (vues && convertiDepart) vues.avis = AVIS_DISCUSSION_EN_VUE;
  // PR P8 (page à vues seulement) : les colonnes choisies et les vues enregistrées de la personne. L'objet vit aussi longtemps que l'écran (l'onglet se redessine entier à chaque changement) ;
  // la lecture est facultative et l'onglet ne l'attend pas.
  let prefs = null;
  let dessinPret = false; // vrai une fois le tableau prêt à être redessiné sur place (jamais dans le cas « aucun achat »)
  if (vues) {
    if (!vues.prefs) {
      vues.prefs = creerPreferencesListe({ typeListe: 'hausse', colonnes: COLONNES.map((c) => ({ id: c.cle, libelle: c.titre })), etatValide, nomsFournis: VUES_HAUSSES.map((v) => v.nom), lireEtat: () => vues.lireEtat(), raisonIllisible: BULLE_VUE_ILLISIBLE, pageDeDepart: 0, colonneTriee: () => vues.lireEtat().tri.critere, vueFournie: () => vueParId(vues.vueCourante()) });
      ctx.surArret?.(() => vues.prefs.arreter());
      void vues.prefs.charger();
    }
    prefs = vues.prefs;
    vues.lireEtat = () => etatCourant();
    vues.vueCourante = () => etat.vue;
    // Les préférences arrivées ou changées : le titre et le tableau sont refaits SUR PLACE (pas de redessin entier de l'onglet : l'avis d'une vue illisible, le détail ouvert et le focus restent).
    prefs.ecouter(() => { if (!racine.isConnected) return; majBoutonVue(); if (dessinPret) dessiner(false); });
  }
  /** Les colonnes du tableau : toutes dans l'ancien onglet ; dans la page à vues, celles que la personne a choisies, dans son ordre. */
  const colonnesAffichees = () => (prefs ? prefs.ids().map((id) => COLONNES.find((c) => c.cle === id)).filter(Boolean) : COLONNES)
    .map((c) => (liste && c.cle === 'nom' ? { ...c, titre: 'Article' } : c));
  if (vues && !vueLisible(etat.vue, donnees)) {
    vues.avis = `La vue « ${vueParId(etat.vue)?.nom ?? ''} » ne peut pas s’afficher pour le moment : la vue « ${vueParId(VUE_DE_L_ONGLET).nom} » est affichée.`;
    etat.vue = VUE_DE_L_ONGLET; etat.choisi = null; etat.page = 0; vues.avisIllisible = true; prefs.activer(null);
  } else if (vues?.avisIllisible) { vues.avis = null; vues.avisIllisible = false; } // l'avis M8 s'efface quand la vue est redevenue lisible (après « Actualiser »)
  const lirePoidsCourant = () => (ctx.poids ? ctx.poids() : { etat: 'absent', classes: null });
  const etats = donnees.etats ?? null;
  if (etat.tri && !COLONNES.some((c) => c.cle === etat.tri.cle)) etat.tri = TRI_GROUPES_DEFAUT;
  const lignes = filtrerLignesPrix(donnees.lignes, filtres);
  const tous = marquerArticles(evolutionArticles(lignes, donnees.attributs), donnees.aVerifier);
  const sansArticle = lignes.filter((l) => !l.article_fournisseur_id).length;
  const filtreHaut = nbFiltresActifs(filtres) > 0, chantierFiltre = Boolean(filtres.chantier);
  const incomplet = [donnees.tronque ? alerte(AVERTISSEMENT_TRONQUE) : null, donnees.etatsTronques ? alerte(TEXTE_ETATS_TRONQUES) : null];
  const zoneAvisPoids = h('div', { class: 'ta-prix-avis', dataset: { role: 'avis-poids' } });
  const racine = h('div', { class: 'ta-grille', dataset: { onglet: 'prix' } });
  // ---- PR P9 : la page à vues. Rien de ce bloc ne sert quand `vues` est null.
  const idsTous = () => tous.map((a) => a.article_fournisseur_id);
  let membresMemo = null; // les articles de la vue (sur la sélection du haut), recalculés après une décision ou l'arrivée des négociations
  const membresDeLaVue = () => (membresMemo ??= idsDeLaVue(etat.vue, idsTous(), { aTraiter: donnees.aTraiter, hausses: donnees.hausses, negociations: donnees.negociations }));
  const filtresAjoutesCourants = () => ({ fournisseurs: etat.locaux.fournisseur && etat.locaux.fournisseur.type === 'liste' ? etat.locaux.fournisseur.choix : [], poids: poidsEffectifBrut(), etat: etat.filtreEtat && etats ? etat.filtreEtat : null, hausses: etat.hausses, discussion: etat.discussion });
  function poidsEffectifBrut() { const p = lirePoidsCourant(); return p.etat === 'ok' && etat.poids ? etat.poids : []; }
  /** L'objet d'état O1 de ce qu'on voit : un objet simple (jamais une fonction), copié, qui survit à JSON. */
  function etatCourant() {
    return {
      typeListe: 'hausse', vue: etat.vue, filtresAjoutes: { fournisseurs: [...filtresAjoutesCourants().fournisseurs], poids: [...(etat.poids ?? [])], etat: etat.filtreEtat ?? null, hausses: etat.hausses === true, discussion: etat.discussion === true },
      recherche: etat.recherche, tri: { critere: etat.tri.cle, sens: etat.tri.sens }, page: etat.page, ligneOuverte: etat.choisi ?? null, masques: JSON.parse(JSON.stringify(etat.masques)),
    };
  }
  function notifierEtat() { if (vues && typeof vues.surEtat === 'function') { try { vues.surEtat(etatCourant()); } catch { /* l'état n'est pas gardé, l'écran marche */ } } synchroniserAdresse(); }
  // AM3b : l'état de la liste (vue du chemin, tri, filtres, recherche) dans l'adresse, sans entrée d'historique (même mécanique que les Factures). Écrit seulement quand la liste est dessinée (un lien reçu
  // garde ses réglages si la lecture échoue) ; la recherche attend 0,4 s après la dernière frappe (ou la sortie du champ, ou Entrée) ; rien n'est écrit par un écran quitté ou par une autre page.
  const adr = vues?.etatDansAdresse === true && vues.surHausses === true;
  if (adr && !vues.adr) {
    vues.adr = { minuterie: null, frappe: false, arrete: false };
    ctx.surArret?.(() => { vues.adr.arrete = true; if (vues.adr.minuterie !== null) { clearTimeout(vues.adr.minuterie); vues.adr.minuterie = null; } });
  }
  function ecrireAdresse() {
    if (!adr) return;
    const A = vues.adr;
    if (A.minuterie !== null) { clearTimeout(A.minuterie); A.minuterie = null; }
    if (A.arrete || vues.avisIllisible) return; // vue de remplacement (la vue demandée ne peut pas s'afficher) : l'adresse REÇUE reste, comme pour une base en panne
    const s = segments(); // l'adresse actuelle est-elle encore celle de la liste ? (jamais d'écriture par-dessus une autre page)
    if (s[0] !== 'tableauachats' || !(s[1] === 'prix-en-hausse' || (s[1] === 'tableau' && s[2] === 'hausses'))) return;
    remplacerAdresse(adresseVue(etat.vue), { requete: requeteDeEtat(etatCourant()) });
  }
  /** Écrit tout de suite une écriture d'adresse en attente (sortie du champ de recherche, Entrée). */
  function purgerAdresse() { if (adr && vues.adr.minuterie !== null) ecrireAdresse(); }
  function synchroniserAdresse() {
    if (!adr) return;
    const A = vues.adr;
    if (A.frappe) { A.frappe = false; if (A.minuterie !== null) clearTimeout(A.minuterie); A.minuterie = setTimeout(ecrireAdresse, 400); } else ecrireAdresse();
  }
  /** Le chiffre de chaque vue dans le menu : les articles de la vue sur la sélection du haut (le même nombre que « N articles » de la phrase sans filtre ajouté) ; « … » tant que les négociations ne sont pas lues ; rien pour « Tous les prix ». */
  const nombreDeVue = (v) => {
    if (v.id === 'tous' || !vueLisible(v, donnees)) return undefined;
    if (vueDEtatDeNegociation(v.id) && donnees.negociations === undefined) return '…';
    return idsDeLaVue(v.id, idsTous(), { aTraiter: donnees.aTraiter, hausses: donnees.hausses, negociations: donnees.negociations }).size;
  };
  const groupesDeVues = () => [{ titre: 'Vues fournies', vues: VUES_HAUSSES.map((v) => ({ id: v.id, nom: v.nom, nombre: nombreDeVue(v), lisible: vueLisible(v, donnees), raison: BULLE_VUE_ILLISIBLE })) }, prefs.groupeMesVues()];
  const focusBoutonVue = () => document.querySelector('.ta-grille[data-onglet="prix"] [data-action="ouvrir-vues"]')?.focus();
  /** PR P8 : une vue de la personne = sa vue fournie de départ, ses filtres (posés comme filtres ajoutés : la phrase les dit, le « ✕ » les retire), son tri et ses colonnes. */
  function ouvrirVuePerso(id) {
    const v = prefs.vuePerso(id);
    if (!v || prefs.active()?.id === id) return;
    prefs.activer(v);
    const r = etatSansPastilleDiscussion({ ...v.etat, masques: etatCourant().masques }); // une vue enregistrée avec l'ancienne pastille « En discussion » s'ouvre sur la vue du même nom
    Object.assign(etat, memoireDepuisEtat(r.etat));
    vues.avis = r.converti ? AVIS_DISCUSSION_EN_VUE : null;
    if (vues.surHausses) remplacerAdresse(adresseVue(etat.vue)); // l'adresse reste celle de la vue fournie de départ (une vue de la personne n'a pas d'adresse)
    notifierEtat();
    vues.surVue();
    focusBoutonVue();
  }
  function changerVue(id) {
    if (estIdDeVuePerso(id)) { ouvrirVuePerso(id); return; }
    if (!vueParId(id) || (id === etat.vue && !prefs.active())) return;
    prefs.activer(null);
    // Q5 : filtres ajoutés, recherche et groupe ouvert retirés, tri gardé. 06/12/2026 : jamais en silence : un avis dit ce qui a été retiré.
    const retires = [...filtresAjoutesEnListe(etatCourant().filtresAjoutes).map((f) => f.texte), ...(etat.recherche.trim() !== '' ? [`recherche « ${etat.recherche.trim()} »`] : [])];
    Object.assign(etat, memoireDepuisEtat(etatApresChangementDeVue(etatCourant(), id)));
    vues.avis = retires.length ? `Une seule vue à la fois : en changeant de vue, ce qui était ajouté a été retiré (${retires.join(', ')}).` : null;
    if (vues.surHausses) remplacerAdresse(adresseVue(id)); // aucune entrée d'historique en plus ; même famille d'adresses, même poste
    notifierEtat();
    vues.surVue();
    focusBoutonVue();
  }
  const zoneBoutonVue = vues ? h('span', { class: 'ta-bouton-vue', dataset: { role: 'bouton-vue' } }) : null;
  function majBoutonVue() {
    remplir(zoneBoutonVue, boutonVue({ nom: prefs.active()?.nom ?? vueParId(etat.vue)?.nom ?? '', groupes: groupesDeVues, courante: prefs.active()?.id ?? etat.vue, surChoix: changerVue,
      surEnregistrer: () => { void prefs.enregistrerNouvelle(); }, surRetirer: (id) => { void prefs.retirer(id); } }).querySelector('button'));
  }
  if (vues) majBoutonVue();
  const texteAvis = vues ? h('span', {}, vues.avis ?? '') : null;
  const avisVue = vues ? h('p', { class: 'ta-sous ta-avis-vue', role: 'status', hidden: !vues.avis, dataset: { role: 'vue-avis' } }, texteAvis,
    h('button', { type: 'button', class: 'phrase-retrait', 'aria-label': 'Fermer l’avis', dataset: { action: 'fermer-avis' }, onclick: () => effacerAvis() }, icone('x', { taille: 12 }))) : null;
  /** L'avis (changement de vue, conversion d'un ancien état) disparaît à la première action suivante (filtre, recherche, tri) ou par sa croix. « Actualiser » l'efface aussi (ecran.js). */
  function effacerAvis() { if (!vues || !vues.avis) return; vues.avis = null; vues.avisIllisible = false; avisVue.hidden = true; texteAvis.textContent = ''; }
  /** Un geste de la personne sur la liste : l'avis s'efface, puis la liste se redessine. */
  function agir(refaireOutils = true) { effacerAvis(); dessiner(refaireOutils); }
  const zonePhrase = vues ? h('div', { class: 'ta-phrase-vue', dataset: { role: 'zone-phrase' } }) : null;
  // PERF1 · P1 : « Données de HH:MM, relecture impossible. » (relecture d'arrière-plan ratée), texte d'aide sous la phrase du titre, comme sur les autres écrans.
  const avisRelecture = ctx.relecture ? h('p', { class: 'aide', role: 'status', dataset: { role: 'relecture-impossible' } }, ctx.relecture) : null;
  /** La phrase sous le titre. Les lignes comptées sont celles AFFICHÉES (la liste ne se redessine pas après une décision : le nombre baisse, la ligne reste). */
  function phraseDeLaVue(groupes, baseVide = false) {
    const membres = membresDeLaVue();
    const dansVue = (g) => g.articles.filter((a) => membres.has(a.article_fournisseur_id)).length;
    const lignesAffichees = groupes.filter((g) => dansVue(g) > 0);
    const n = lignesAffichees.reduce((t, g) => t + dansVue(g), 0);
    // 229 : sur « Prix en hausse » (à décider), une hausse à vérifier reste dans la liste mais n'est pas comptée.
    const horsCompte = etat.vue === 'a-traiter' ? lignesAffichees.map((g) => g.articles.filter((a) => a.a_verifier && membres.has(a.article_fournisseur_id)).length) : [];
    const nbAVerifier = horsCompte.reduce((t, x) => t + x, 0);
    const lignesComptees = lignesAffichees.filter((g, i) => !horsCompte[i] || horsCompte[i] < dansVue(g)).length;
    // M7 : « Négociations », « À négocier » et « En discussion » ont besoin des négociations, lues APRÈS l'affichage : sans ligne et sans elles, jamais « 0 ✓ ».
    if (n === 0 && !baseVide && donnees.negociations === undefined && (vueDEtatDeNegociation(etat.vue) || etat.discussion)) {
      const chargement = phraseListe({ parties: [{ texte: 'Chargement des négociations…' }] });
      chargement.setAttribute('role', 'status');
      chargement.dataset.role = 'phrase-chargement';
      return chargement;
    }
    const retirer = (f) => {
      if (f.cle === 'fournisseur') delete etat.locaux.fournisseur; else if (f.cle === 'poids') etat.poids = []; else if (f.cle === 'etat') etat.filtreEtat = null; else if (f.cle === 'hausses') etat.hausses = false; else if (f.cle === 'discussion') etat.discussion = false;
      etat.page = 0; agir(f.cle === 'fournisseur');
    };
    const effacer = (quoi) => {
      if (quoi === 'recherche') { etat.recherche = ''; champRecherche.value = ''; etat.page = 0; agir(false); return; }
      etat.locaux = {}; etat.hausses = false; etat.discussion = false; etat.filtreEtat = null; etat.poids = [];
      if (quoi === 'tout') { etat.recherche = ''; champRecherche.value = ''; }
      etat.page = 0; agir();
    };
    return phraseListe(phraseHausses({ vue: etat.vue, articles: n - nbAVerifier, groupes: lignesComptees, tri: { critere: etat.tri.cle, sens: etat.tri.sens }, filtresAjoutes: filtresAjoutesCourants(), recherche: etat.recherche, lignesVue: membres.size, complete: !donnees.tronque, baseVide, filtreHaut: filtresBloquent(filtres) }),
      { surRetirer: retirer, surBouton: effacer, motsBouton: MOTS_EFFACER });
  }
  const majPhrase = () => { membresMemo = null; remplir(zonePhrase, phraseDeLaVue(groupesAffiches)); };
  if (tous.length === 0) {
    ctx.exporter(null);
    if (vues) {
      // Aucun achat : aucun filtre ne peut rien cacher ; l'état gardé est vidé avant la phrase (jamais un « ✕ » qui appelle dessiner avant son initialisation).
      etat.locaux = {}; etat.hausses = false; etat.discussion = false; etat.filtreEtat = null; etat.poids = []; etat.recherche = '';
      remplir(zonePhrase, phraseDeLaVue([], true));
      const indication = chantierFiltre ? 'Élargis la période ou retire le filtre Chantier.' : filtreHaut ? 'Élargis la période.' : '';
      remplir(racine, incomplet, enListe(carte({ titre: liste ? 'Prix en hausse' : 'Prix et hausses', large: 'pleine', apres: zoneBoutonVue }, avisVue, zonePhrase, avisRelecture,
        indication ? h('p', { class: 'ta-tuile-vide', role: 'status', dataset: { role: 'tuile-vide' } }, indication) : null,
        sansArticle > 0 ? h('p', { class: 'ta-sous' }, `${sansArticle} ${sansArticle === 1 ? 'ligne de facture n’est reliée' : 'lignes de facture ne sont reliées'} à aucun article : elles ne peuvent pas être suivies ici.`) : null)));
      notifierEtat();
      return racine;
    }
    remplir(racine, incomplet, carte({ titre: 'Prix et hausses', large: 'pleine' },
      h('p', { class: 'ta-tuile-vide', role: 'status', dataset: { role: 'tuile-vide' } }, `Aucun achat sur cette sélection.${chantierFiltre ? ' Élargis la période ou retire le filtre Chantier.' : filtreHaut ? ' Élargis la période.' : ''}`),
      sansArticle > 0 ? h('p', { class: 'ta-sous' }, `${sansArticle} ${sansArticle === 1 ? 'ligne de facture n’est reliée' : 'lignes de facture ne sont reliées'} à aucun article : elles ne peuvent pas être suivies ici.`) : null));
    return racine;
  }
  const tousGroupes = groupesPrix(tous);
  const nbHausses = tousGroupes.filter(enHausse).length;
  const zoneOutils = h('div', { class: 'ta-prix-outils' });
  const zoneTable = h('div', { class: 'ta-prix-table' });
  const zoneDetail = h('div', { class: 'ta-prix-detail' });
  const zoneDessous = h('div', { class: 'ta-prix-dessous-zone' });
  // A87 (relecture Fable 10) : le tableau (six colonnes) prend toute la largeur ; le détail d'une ligne choisie s'ouvre DESSOUS, pleine largeur.
  const corps = h('div', { class: 'ta-prix-corps' }, zoneTable, zoneDetail);
  const champRecherche = h('input', { class: 'ta-fb-recherche ta-prix-recherche', type: 'search', placeholder: 'Recherche : article, référence, fournisseur', 'aria-label': 'Recherche dans les articles', value: etat.recherche, dataset: { role: 'recherche' },
    oninput: (e) => { etat.recherche = e.target.value; etat.page = 0; if (adr) vues.adr.frappe = true; agir(false); } });
  if (adr) { champRecherche.addEventListener('blur', purgerAdresse); champRecherche.addEventListener('keydown', (e) => { if (e.key === 'Enter') purgerAdresse(); }); }
  const fournisseursChoisis = () => (etat.locaux.fournisseur && etat.locaux.fournisseur.type === 'liste' ? etat.locaux.fournisseur.choix : []);
  const baseFiltree = () => { const f = fournisseursChoisis(); return f.length ? marquerArticles(evolutionArticles(filtrerLignesPrix(lignes, {}, { fournisseurs: f }), donnees.attributs), donnees.aVerifier) : tous; };
  // Relecture Fable 4 : les filtres EFFECTIFS (une pastille dont la lecture a échoué ou n'est pas finie n'agit pas, et ne s'affiche pas comme allumée).
  const etatEffectif = () => (etats ? etat.filtreEtat : null);
  const poidsEffectif = () => { const p = lirePoidsCourant(); return p.etat === 'ok' && etat.poids ? etat.poids : []; };
  const filtresLocaux = () => ({ recherche: etat.recherche, haussesSeulement: etat.hausses, etat: etatEffectif(), etats, poids: poidsEffectif(), classes: lirePoidsCourant().classes });
  // 043 (idée 13, règle 4 du dessin) : la pastille « À négocier » ne garde que les lignes qui ont un article dont la décision en cours est « À négocier ».
  // R9 (03/12/2026) : « À négocier » et « En discussion » suivent l'ÉTAT de la négociation (comme la colonne « État » et la table des négociations), plus la décision de la carte : avec les cinq états,
  // l'ancienne règle comptait aussi les accords et les refus. « À négocier » = fournisseur pas encore contacté ; « À décider » ne change pas de règle.
  const idsEtat = (cleEtat) => new Set([...etatsDesArticles(tous.map((a) => a.article_fournisseur_id), donnees.hausses, donnees.negociations)].filter(([, e]) => e === cleEtat).map(([id]) => id));
  const negocies = () => idsEtat('a_negocier');
  const enDiscussion = () => idsEtat('en_discussion');
  // Plan C8 : « À décider » garde les lignes qui ont un article de v_hausses_a_traiter (même nombre que le menu), encore à décider après les décisions de la session.
  const aTraiterIds = () => aTraiter(donnees.aTraiter, donnees.hausses, donnees.negociations);
  const garderNegocies = (liste, cle) => {
    let r = liste;
    // PR P9 : la page à vues garde les articles de LA vue, puis la pastille « En discussion » si elle est allumée (intersection, comme toutes les pastilles).
    if (vues) {
      const m = membresDeLaVue();
      r = r.filter((x) => cle(x).some((id) => m.has(id)));
      if (etat.discussion) { const d = enDiscussion(); r = r.filter((x) => cle(x).some((id) => d.has(id))); }
      return r;
    }
    // C6 : « À négocier » et « En discussion » allumées ensemble = la RÉUNION (OU) des deux, jamais l'intersection (un article n'est que dans un des deux états).
    if (etat.negocier || etat.discussion) {
      const n = etat.negocier ? negocies() : new Set(); const d = etat.discussion ? enDiscussion() : new Set();
      r = r.filter((x) => cle(x).some((id) => n.has(id) || d.has(id)));
    }
    if (etat.traiter && donnees.aTraiter) { const t = aTraiterIds(); r = r.filter((x) => cle(x).some((id) => t.has(id))); }
    return r;
  };
  // Colonne « État » (R2, 03/12/2026) : l'état de chaque ligne (articles de la ligne) est posé sur le groupe avant le tri, pour que la colonne se trie comme les autres.
  const etatDuGroupe = (g) => etatLigneDeLaVue(vues ? etat.vue : null, g.articles.map((a) => a.article_fournisseur_id), donnees.hausses, donnees.negociations);
  const calculer = () => trierGroupes(garderNegocies(filtrerGroupes(groupesPrix(baseFiltree()), filtresLocaux()), (g) => g.articles.map((a) => a.article_fournisseur_id)).map((g) => { g.etat_rang = etatDuGroupe(g)?.rang ?? null; return g; }), etat.tri);
  const toutEffacer = () => { etat.recherche = ''; champRecherche.value = ''; etat.locaux = {}; etat.hausses = false; etat.traiter = false; etat.traiterParLeMenu = false; etat.negocier = false; etat.discussion = false; etat.filtreEtat = null; etat.poids = []; if (!vues) ctx.surATraiter?.(false); agir(); };
  const boutonTout = h('button', { type: 'button', class: 'ta-lien', dataset: { action: 'tout-afficher' }, title: 'Retire les filtres et montre toutes les lignes', onclick: toutEffacer }, 'Voir toutes les lignes');
  // A87 : la rangée des pastilles (sous la recherche, comme le dessin) : trois filtres d'état, « Poids € », « Hausses seulement ».
  const comptes = comptesEtats(tousGroupes, etats);
  const zonePastilles = h('div', { class: 'ta-prix-pastilles filtres-rapides', role: 'group', 'aria-label': 'Filtrer les lignes', dataset: { role: 'pastilles-prix' } });
  const poids = comboPoids({ choisis: etat.poids ?? [], surChange: (classes) => { etat.poids = classes; etat.page = 0; agir(false); } });
  const comptesPoidsArticles = (p) => comptesPoids(p.classes ? tous.map((a) => classeArticle(p.classes, a.article_fournisseur_id)) : []);
  const majPoids = () => {
    const p = lirePoidsCourant();
    // Les nombres du panneau disent « N articles » (comme Articles) : ils comptent les articles de la sélection, pas les lignes.
    poids.maj({ choisis: poidsEffectif(), comptes: comptesPoidsArticles(p), enCours: p.etat === null || p.etat === 'calcul',
      desactive: p.etat === 'absent' || p.etat === 'erreur', raison: p.etat === 'erreur' ? TEXTE_POIDS_ERREUR : TEXTE_POIDS_INDISPONIBLE,
      reessayer: p.etat === 'erreur' && ctx.relirePoids ? () => ctx.relirePoids() : null });
  };
  // Les boutons sont créés UNE fois (le focus reste sur la pastille cliquée) ; dessinerPastilles ne change que leur état.
  const nombreEtat = (f) => (etats ? String(comptes[f.id]) : '–'); // le nombre d'une pastille d'état (ou « – » quand l'état des rapprochements n'a pas pu être lu : le ⓘ dit pourquoi)
  const boutonsEtat = FILTRES_ETAT.map((f) => h('button', { type: 'button', class: 'filtre-rapide', dataset: { filtre: f.id },
    'aria-disabled': etats ? 'false' : 'true', title: etats ? null : TEXTE_ETATS_INDISPONIBLES,
    onclick: () => { if (!etats) return; etat.filtreEtat = etat.filtreEtat === f.id ? null : f.id; etat.page = 0; agir(false); } },
  f.etincelle ? icone('sparkles', { taille: 14 }) : null, f.libelle, h('span', { class: 'filtre-rapide-nombre' }, nombreEtat(f))));
  // Cas 7 tranché par Jérôme (02/12/2026) : pas de ⓘ dans un bouton ; UN seul ⓘ, posé après les trois boutons, dit pourquoi leurs nombres manquent.
  const infoIndisponible = (nom) => iconeInfo(TEXTE_ETATS_INDISPONIBLES, nom); // le ⓘ qui dit pourquoi les nombres et les cases d'état manquent
  const infoEtats = etats ? null : h('span', { class: 'ta-prix-info-etats', dataset: { role: 'info-etats' } }, infoIndisponible('Nombres des filtres'));
  const boutonHausses = h('button', { type: 'button', class: 'filtre-rapide', dataset: { filtre: 'hausses', role: 'hausses' },
    onclick: () => { etat.hausses = !etat.hausses; etat.page = 0; agir(false); } },
  h('span', { 'aria-hidden': 'true', class: 'ta-mauvais' }, '▲'), 'Hausses seulement', h('span', { class: 'filtre-rapide-nombre' }, String(nbHausses)));
  // 043 : « À négocier (N) » dans la rangée d'A87, juste après « Hausses seulement », même style que les autres pastilles ; montrée dès qu'un article est « À négocier ».
  const nombreNegocier = h('span', { class: 'filtre-rapide-nombre' }, '0');
  const puceNegocier = h('button', { type: 'button', class: 'filtre-rapide', dataset: { filtre: 'negocier', role: 'a-negocier' }, title: 'Ne garder que les articles à négocier (fournisseur pas encore contacté).',
    onclick: () => { etat.negocier = !etat.negocier; etat.page = 0; dessiner(false); } },
  'À négocier', nombreNegocier);
  const nombreDiscussion = h('span', { class: 'filtre-rapide-nombre' }, '0');
  const puceDiscussion = h('button', { type: 'button', class: 'filtre-rapide', dataset: { filtre: 'en-discussion', role: 'en-discussion' }, title: 'Ne garder que les articles en discussion (fournisseur contacté, réponse attendue).',
    onclick: () => { etat.discussion = !etat.discussion; etat.page = 0; dessiner(false); } },
  'En discussion', nombreDiscussion);
  // Plan C8 (dessin validé, point 1) : « À décider N » juste après « Hausses seulement » (le menu « Hausses de prix » l'allume) ; cachée si la vue est illisible.
  const nombreTraiter = h('span', { class: 'filtre-rapide-nombre' }, '0');
  const puceTraiter = h('button', { type: 'button', class: 'filtre-rapide', dataset: { filtre: 'a-traiter', role: 'a-traiter' }, title: 'Ne garder que les hausses à décider (poids fort, sans décision à jour) : le nombre du menu « Prix en hausse »',
    onclick: () => { etat.traiter = !etat.traiter; etat.traiterParLeMenu = false; etat.page = 0; ctx.surATraiter?.(etat.traiter); dessiner(false); } },
  'À décider', nombreTraiter);
  /** Le compteur suit les décisions prises sur les cartes sans redessiner la liste ; la pastille se cache s'il n'y a rien « À négocier » (et qu'elle n'est pas active). */
  function majPuce() {
    // Le compteur suit le filtre Fournisseur de l'onglet (relecture Fable) : seulement les articles « À négocier » encore dans la liste filtrée.
    const visibles = new Set(baseFiltree().map((a) => a.article_fournisseur_id));
    const n = [...negocies()].filter((id) => visibles.has(id)).length;
    puceNegocier.hidden = !(n > 0 || etat.negocier);
    nombreNegocier.textContent = String(n);
    puceNegocier.setAttribute('aria-pressed', String(etat.negocier));
    const nd = [...enDiscussion()].filter((id) => visibles.has(id)).length;
    puceDiscussion.hidden = !(nd > 0 || etat.discussion);
    nombreDiscussion.textContent = String(nd);
    puceDiscussion.setAttribute('aria-pressed', String(etat.discussion));
    // « À décider » : même règle de compte (suit le filtre Fournisseur de l'onglet, décision de Jérôme du 30/11/2026, question 5 du plan).
    puceTraiter.hidden = !donnees.aTraiter;
    nombreTraiter.textContent = String([...aTraiterIds()].filter((id) => visibles.has(id)).length);
    puceTraiter.setAttribute('aria-pressed', String(Boolean(etat.traiter && donnees.aTraiter)));
  }
  // Vue illisible (base encore en 043, panne) : pas de pastille « À décider » du tout (rien de caché qui compterait).
  // 06/12/2026 (page à vues, dessin validé) : « En discussion » est une vue, plus une pastille. La rangée tient sur UNE ligne : quand la largeur ne suffit plus, les pastilles d'état (la dernière d'abord)
  // passent dans « Plus de filtres ▾ » (liste à cocher) ; « Poids € » et « Hausses seulement » restent visibles. Le calcul se fait sur la largeur réelle (ajusterPastilles), pas sur un nombre fixe.
  let dansPlus = []; // ids des pastilles d'état rangées dans « Plus de filtres » (dans l'ordre des pastilles)
  const nombrePlus = vues ? h('span', { class: 'filtre-rapide-nombre', dataset: { role: 'plus-nombre' } }) : null;
  const boutonPlus = vues ? h('button', { type: 'button', class: 'filtre-rapide', hidden: true, 'aria-haspopup': 'menu', 'aria-expanded': 'false', dataset: { filtre: 'plus', role: 'plus-de-filtres' }, title: 'Les autres filtres, en liste à cocher.', onclick: () => ouvrirPlus() },
    'Plus de filtres', nombrePlus, h('span', { 'aria-hidden': 'true' }, '▾')) : null;
  const casesPlus = new Map(); // id d'état -> { bouton, case } du menu ouvert
  let fermerPlus = null; // ferme le menu « Plus de filtres » ouvert
  function majPlus() {
    if (!vues) return;
    const cochees = dansPlus.filter((id) => etatEffectif() === id).length;
    nombrePlus.textContent = cochees > 0 ? String(cochees) : '';
    boutonPlus.dataset.actif = String(cochees > 0); // (pas d'aria-pressed : le bouton ouvre un menu)
    boutonPlus.hidden = dansPlus.length === 0;
    for (const [id, { bouton, caseEl }] of casesPlus) { const coche = etatEffectif() === id; bouton.setAttribute('aria-checked', String(coche)); caseEl.textContent = coche ? '✓' : ''; }
  }
  function ouvrirPlus() {
    const focusAvant = document.querySelector('#menu-plus-de-filtres')?.contains(document.activeElement) ? document.activeElement?.dataset?.filtre : null;
    casesPlus.clear();
    const items = FILTRES_ETAT.filter((f) => dansPlus.includes(f.id)).map((f) => {
      const caseEl = h('span', { class: 'menu-pop-case', 'aria-hidden': 'true' });
      // Un choix unique (un seul filtre d'état à la fois) présenté en cases : role menuitemradio.
      const bouton = h('button', { type: 'button', class: 'menu-pop-entree', role: 'menuitemradio', 'aria-checked': 'false', 'aria-disabled': etats ? 'false' : 'true', dataset: { filtre: f.id, role: 'plus-filtre' },
        onclick: () => { if (!etats) return; etat.filtreEtat = etat.filtreEtat === f.id ? null : f.id; etat.page = 0; agir(false); } },
      caseEl, f.etincelle ? icone('sparkles', { taille: 14 }) : null, f.libelle, h('span', { class: 'menu-pop-nombre' }, nombreEtat(f)));
      casesPlus.set(f.id, { bouton, caseEl });
      // Entrée grisée (état des rapprochements illisible) : le ⓘ à côté dit pourquoi (pas de ⓘ dans un bouton).
      return { noeud: etats ? bouton : h('div', { class: 'menu-vue-illisible', role: 'none' }, bouton, infoIndisponible(f.libelle)) };
    });
    fermerPlus = ouvrirMenu(boutonPlus, items, { id: 'menu-plus-de-filtres' });
    majPlus();
    if (focusAvant) casesPlus.get(focusAvant)?.bouton.focus(); // le focus clavier reste sur la même entrée quand la liste est refaite
  }
  function ajusterPastilles() {
    if (!vues || !racine.isConnected || zonePastilles.clientWidth === 0) return;
    const focusSurPlus = document.activeElement === boutonPlus;
    const poser = (ids) => { boutonsEtat.forEach((b, i) => { b.hidden = ids.includes(FILTRES_ETAT[i].id); }); boutonPlus.hidden = ids.length === 0; };
    const tient = () => zonePastilles.scrollWidth <= zonePastilles.clientWidth + 1;
    const dernierPremier = [...FILTRES_ETAT].reverse().map((f) => f.id);
    let n = 0;
    poser([]);
    while (!tient() && n < dernierPremier.length) { n += 1; poser(dernierPremier.slice(0, n)); }
    const avant = dansPlus.join();
    dansPlus = FILTRES_ETAT.map((f) => f.id).filter((id) => dernierPremier.slice(0, n).includes(id));
    const menuOuvert = Boolean(document.getElementById('menu-plus-de-filtres'));
    if (menuOuvert && dansPlus.length === 0) { fermerPlus?.(); } // plus rien à ranger : le menu se ferme
    else if (menuOuvert && avant !== dansPlus.join()) { ouvrirPlus(); return; } // la largeur a changé menu ouvert : la liste est refaite avec les bons filtres, le focus reste
    majPlus();
    if (focusSurPlus && !boutonPlus.hidden) boutonPlus.focus(); // « Plus de filtres » est redessiné : le focus clavier n'est pas perdu
  }
  if (vues && typeof ResizeObserver !== 'undefined') {
    const surveillant = new ResizeObserver(() => { if (!racine.isConnected) { surveillant.disconnect(); return; } ajusterPastilles(); });
    surveillant.observe(zonePastilles);
    document.fonts?.ready?.then(() => { if (racine.isConnected) ajusterPastilles(); });
  }
  const ligneDesPastilles = vues ? h('div', { class: 'ta-prix-pastilles-ligne' }, zonePastilles, boutonTout) : zonePastilles;
  if (vues) {
    zonePastilles.classList.add('ta-prix-pastilles-une-ligne');
    remplir(zonePastilles, ...boutonsEtat, infoEtats, poids.element, boutonHausses, boutonPlus);
  } else remplir(zonePastilles, ...boutonsEtat, infoEtats, poids.element, boutonHausses, ...(donnees.aTraiter ? [puceTraiter] : []), puceNegocier, puceDiscussion, boutonTout);
  /** « Prix en hausse » : le titre de la page est le bouton de vue (gabarit), avec le même ⓘ ; la tuile devient la page. */
  function enListe(tuile) {
    if (!liste) return tuile;
    const info = tuile.querySelector('h3 > :not(:first-child)') ?? tuile.querySelector('h3')?.lastElementChild;
    tuile.querySelector('.ta-tuile-tete, h3').replaceWith(h('div', { class: 'ta-liste-titre' }, h('h1', {}, zoneBoutonVue), info));
    if (liste.filtres) zonePhrase.after(liste.filtres); // « Période » et « Chantier » sous le titre et la phrase (même composant que le tableau de bord)
    return tuile;
  }
  function dessinerPastilles() {
    FILTRES_ETAT.forEach((f, i) => boutonsEtat[i].setAttribute('aria-pressed', String(etatEffectif() === f.id)));
    boutonHausses.setAttribute('aria-pressed', String(etat.hausses));
    majPuce();
    majPoids();
    ajusterPastilles();
  }
  if (ctx.ecouterPoids) ctx.ecouterPoids(() => { if (racine.isConnected) dessiner(false); });
  // Relecture Fable de la PR 894 : le calcul 047 arrive après l'affichage ; on ne redessine pas l'onglet (une décision en cours, la courbe, un ⓘ ouvert et le
  // focus seraient perdus) : seules les boîtes du surcoût du détail ouvert sont refaites.
  let detailOuvert = null;
  if (ctx.ecouterCalculs) ctx.ecouterCalculs(() => { if (racine.isConnected) detailOuvert?.majSurcouts(); });
  if (ctx.ecouterNegociations) ctx.ecouterNegociations(() => {
    if (!racine.isConnected) return;
    // PR P9 (h) : si les lignes affichées changent (vue « À négocier », pastille « En discussion »), l'onglet se redessine ; sinon seules la phrase, la colonne État et les pastilles se mettent à jour.
    if (vues) { membresMemo = null; if (!decisionFaite && signatureDeLAffichage(calculer()) !== signatureDessinee) { dessiner(false); return; } }
    detailOuvert?.majNegociations(); majEtatsColonne(); majPuce(); if (vues) majPhrase();
  });
  /** La pastille de la colonne « État » : un mot (jamais la couleur seule), « +N » si la ligne regroupe des articles dans un autre état, la bulle (title) qui détaille ; case vide sans état. */
  const pastilleEtatLigne = (e) => (e ? (feuilleCommune(), h('span', { class: `ta-hausse-pastille ${e.classe}`, title: e.bulle || null, dataset: { role: 'etat-pastille', etat: e.cle, plus: String(e.plus) } }, e.libelle)) : null);
  // ---- Parcours « hausse → message » (27/12/2026) : « Négocier » et « Ne pas négocier » sur les lignes à décider de « Prix en hausse ».
  const envoiLigne = new Set(); // articles dont la décision part : leurs deux boutons restent gris, même redessinés
  /** La ligne de la base, la négociation et les chiffres d'UN article, comme sa fiche les lit (decision-fiche.js). */
  function lireArticle(a) {
    const id = a.article_fournisseur_id;
    const hausse = (donnees.hausses ?? []).find((x) => x.article_fournisseur_id === id) ?? null;
    const achats = achatsDe(filtrerLignesPrix(donnees.lignes, { ...filtres, periode: undefined }), id).sort((x, y) => y.date_prix.localeCompare(x.date_prix) || x.ligne_id.localeCompare(y.ligne_id));
    const serie = seriesGroupe(achats, [a], new Map())[0];
    const carte = chiffresDeLaBase(hausse, donnees.cartes?.get(id) ?? null, serie?.unite ?? '') ?? chiffresCarte(a, serie, achats, fenetrePeriode());
    const neg = hausse ? negociationDe(donnees.negociations ?? [], id, hausse.decision_id ?? null) : null;
    return { hausse, neg, carte };
  }
  async function deciderLigne(a, decision, groupeDeBoutons) {
    const id = a.article_fournisseur_id;
    if (envoiLigne.has(id)) return;
    const { hausse, neg, carte } = lireArticle(a);
    if (!hausse) return;
    envoiLigne.add(id);
    const geler = (gris) => { for (const b of groupeDeBoutons.querySelectorAll('button')) b.disabled = gris; };
    geler(true);
    const liberer = () => { envoiLigne.delete(id); geler(false); majEtatsColonne(); };
    try {
      if (!(await confirmerDecision(decision, hausse, neg, carte?.unite ?? ''))) { liberer(); return; }
      const fait = await envoyerDecision({ decision, hausse, neg, articleId: id, nom: articleAvecReference(a), fournisseur: a.fournisseur, vivant: () => racine.isConnected });
      if (!fait) { liberer(); return; }
      envoiLigne.delete(id);
      noterDecision(donnees.hausses, id, decision, fait.r);
      if (!fait.fenetre) toast(decision === 'a_negocier' ? 'Négociation ouverte.' : 'Nouveau prix accepté.');
      majPuce(); majEtatsColonne(); decisionFaite = true; if (vues) majPhrase();
      ctx.recompterMenu?.(); ctx.relireNegociations?.(); ctx.recompterNegociations?.();
      if (fait.fenetre) allerContacter(a.fournisseur_id, fait.r);
    } catch (e) {
      liberer();
      toast(e?.message || 'La décision n’a pas pu être enregistrée.', { type: 'erreur' });
      if (CODES_PERIMES.includes(e?.code)) ctx.relirePrix?.();
    }
  }
  /**
   * La case « État » : la pastille ; dans la liste « Prix en hausse », les deux boutons à la place quand UN SEUL article de la ligne est à décider et que sa fiche montrerait les siens (même règle).
   * Sous un filtre qui empêche de décider : la pastille, la raison dans sa bulle.
   */
  function caseEtat(articles) {
    const etatDe = (liste_) => etatLigneDeLaVue(vues ? etat.vue : null, liste_.map((a) => a.article_fournisseur_id), donnees.hausses, donnees.negociations);
    const e = etatDe(articles);
    if (!liste || compteLecteur() || donnees.negociations === undefined) return pastilleEtatLigne(e);
    const aDecider = articles.filter((a) => etatDe([a])?.cle === 'a_traiter');
    if (aDecider.length !== 1) return pastilleEtatLigne(e);
    const a = aDecider[0];
    const { hausse, neg, carte } = lireArticle(a);
    const zone = etatZone({ hausse, carte, filtres, negociation: neg });
    if (zone.genre === 'filtres') return pastilleEtatLigne({ ...e, bulle: [e.bulle, TEXTE_RETIRE_FILTRES].filter(Boolean).join(' · ') });
    if (zone.genre !== 'boutons') return pastilleEtatLigne(e);
    const gris = envoiLigne.has(a.article_fournisseur_id);
    const boutons = h('span', { class: 'ta-decision-ligne', role: 'group', 'aria-label': `Décision sur la hausse : ${articleAvecReference(a)}`, title: e.bulle || null, dataset: { role: 'decision-ligne', article: a.article_fournisseur_id } });
    boutons.append(...[['a_negocier', 'Négocier'], ['acceptee', 'Ne pas négocier']].map(([decision, libelle]) => h('button', {
      type: 'button', class: 'bouton bouton-secondaire bouton-petit', disabled: gris, dataset: { action: 'decider-hausse-ligne', decision },
      onclick: (ev) => { ev.stopPropagation(); void deciderLigne(a, decision, boutons); },
    }, libelle)));
    return boutons;
  }
  /** Remet à jour les cases « État » SANS redessiner la liste (le détail ouvert, la courbe et le focus restent) : après une décision, un résultat, ou l'arrivée des négociations lues après l'affichage. */
  function majEtatsColonne() {
    // C4 : les articles de la LIGNE AFFICHÉE (le groupe filtré, comme au premier dessin), jamais ceux du groupe entier : même résultat avant et après l'arrivée des négociations, filtre Fournisseur posé.
    if (etat.tri.cle === 'etat_rang') { dessiner(false); return; } // trié par « État » : l'ordre peut changer, on retrie
    for (const tr of zoneTable.querySelectorAll('tr[data-groupe], tr[data-parent]')) {
      const g = groupesAffiches.find((x) => x.cle === (tr.dataset.groupe ?? tr.dataset.parent));
      const articles = tr.dataset.article ? g?.articles.filter((a) => a.article_fournisseur_id === tr.dataset.article) : g?.articles;
      const td = tr.querySelector('td[data-role="etat"]');
      if (articles?.length && td) remplir(td, caseEtat(articles));
    }
  }
  let groupesAffiches = [];
  let signatureDessinee = '';
  let decisionFaite = false; // M9 : après un geste de décision, la ligne reste jusqu'au prochain dessin ; l'arrivée des négociations ne redessine plus la liste
  const signatureDeLAffichage = (groupes) => { const m = membresDeLaVue(); return JSON.stringify([groupes.map((g) => g.cle), groupes.reduce((t, g) => t + g.articles.filter((a) => m.has(a.article_fournisseur_id)).length, 0), m.size]); };
  /** « Prix en hausse » : la case « Article » (▸ pour déplier, le nom, le nombre d'articles, la légende des lettres, « Peu de données »). */
  function celluleArticle(g, lettres, depliable, deplie) {
    const legende = g.articles.map((a) => ({ l: lettres.get(a.article_fournisseur_id), a })).sort((x, y) => (x.l?.rang ?? 99) - (y.l?.rang ?? 99));
    return h('td', { class: 'ta-prix-designation', dataset: { libelle: 'Article' } }, h('div', { class: 'ta-arbre-nom' },
      depliable ? h('button', { type: 'button', class: 'ta-triangle', 'aria-expanded': String(deplie), 'aria-label': `${deplie ? 'Replier' : 'Déplier'} : ${g.nom}`, dataset: { deplier: g.cle },
        onclick: () => { if (deplie) liste.deplis.delete(g.cle); else liste.deplis.add(g.cle); dessiner(false); zoneTable.querySelector(`[data-deplier="${CSS.escape(g.cle)}"]`)?.focus(); } }, icone(deplie ? 'chevron-down' : 'chevron-right', { taille: 16 }))
        : h('span', { class: 'ta-triangle-vide', 'aria-hidden': 'true' }),
      h('div', {}, h('button', { type: 'button', class: 'ta-lien-ligne', title: 'Ouvrir l’article' }, g.nom), h('small', { class: 'ta-prix-nb' }, nbArticles(g)),
        h('small', { class: 'ta-prix-nb', dataset: { role: 'legende' } }, legende.map(({ l, a }) => `${l?.lettre ?? '?'} = ${a.fournisseur}`).join(' · ')),
        badgePeu(g))));
  }
  /** Un article fournisseur d'une ligne dépliée : mêmes colonnes ; « Plus cher » et « Écart » n'ont pas de sens pour un seul article (case vide). */
  function sousLigne(g, a, lettres) {
    const point = comparerDerniersPrix([a], false).moins_cher;
    const lettre = lettres.get(a.article_fournisseur_id)?.lettre ?? '?';
    const cases = {
      nom: h('td', { class: 'ta-prix-designation' }, h('div', { class: 'ta-arbre-nom ta-arbre-enfant' }, h('span', { 'aria-hidden': 'true' }, '↳'),
        h('div', {}, h('button', { type: 'button', class: 'ta-lien-ligne', title: a.designation || a.fournisseur }, `${lettre} · ${a.designation || a.fournisseur}`)))),
      depense: h('td', { class: 'ta-droite' }, formater(a.depense, 'euros0')),
      prix_min: h('td', { class: 'ta-droite ta-prix-cellule' }, celluleLettre(point, RAISONS_VIDE.sans_prix, 'Moins cher', lettre)),
      prix_max: h('td', {}), ecart_pct: h('td', {}),
      variation_pct: h('td', { class: 'ta-droite' }, a.a_verifier ? pastilleAVerifier() : variation(a.variation_pct)),
      etat_rang: h('td', { class: 'ta-prix-etat', dataset: { role: 'etat' } }, caseEtat([a])),
    };
    if (a.a_verifier) cases.nom.append(detailAVerifier(a.a_verifier));
    return h('tr', { class: 'ta-ligne-cliquable ta-sous-ligne', dataset: { parent: g.cle, article: a.article_fournisseur_id }, onclick: (e) => { if (!e.target.closest('[data-role="decision-ligne"]')) liste.ouvrir(g, a); } }, colonnesAffichees().map((col) => cases[col.cle]));
  }
  function dessiner(refaireOutils = true) {
    membresMemo = null; decisionFaite = false;
    // Choix de départ du « Poids € » (une seule fois, dès que le poids est lu ; jamais après un choix de la personne).
    const pl = lirePoidsCourant();
    // Comme Articles : si la personne a déjà filtré, cherché ou ouvert une ligne avant l'arrivée du poids, rien ne saute (aucune classe cochée).
    // Vu en vrai par Jérôme (30/11/2026) : un filtre allumé au départ par le MENU (« Hausses de prix » → « À décider ») n'est pas un choix de la personne :
    // « Poids € » part quand même sur A, comme à l'ouverture normale.
    const aDejaChoisi = etat.hausses || etat.negocier || etat.discussion || (etat.traiter && !etat.traiterParLeMenu && Boolean(donnees.aTraiter)) || Boolean(etat.filtreEtat) || etat.recherche.trim() !== '' || fournisseursChoisis().length > 0 || Boolean(etat.choisi);
    if (etat.poids === null && pl.etat === 'ok') etat.poids = aDejaChoisi ? [] : poidsDeDepart(comptesPoidsArticles(pl));
    remplir(zoneAvisPoids, pl.etat === 'ok' && pl.tronque ? alerte(TEXTE_POIDS_TRONQUE) : null);
    const groupes = calculer();
    groupesAffiches = groupes;
    // Fable 6 : l'export garde ce qu'il exportait avant (un article par ligne, mêmes filtres, plus grosse dépense d'abord).
    ctx.exporter(fichierArticles(trierArticles(garderNegocies(filtrerArticles(baseFiltree(), filtresLocaux()), (a) => [a.article_fournisseur_id]), TRI_DEFAUT)));
    const pages = Math.max(1, Math.ceil(groupes.length / PAR_PAGE));
    etat.page = Math.min(etat.page, pages - 1);
    if (etat.choisi && !groupes.some((g) => g.cle === etat.choisi)) etat.choisi = null; // le détail se ferme si son groupe n'est plus dans la liste
    const filtreLocal = etat.recherche.trim() !== '' || fournisseursChoisis().length > 0 || etat.hausses || (etat.traiter && Boolean(donnees.aTraiter)) || etat.negocier || etat.discussion || Boolean(etatEffectif()) || poidsEffectif().length > 0;
    if (refaireOutils) {
      const defs = [{ id: 'fournisseur', libelle: 'Fournisseur', type: 'liste', options: valeursDistinctes(lignes.filter((l) => l.article_fournisseur_id).map((l) => l.fournisseur)), estFavori: estFournisseurFavori }];
      remplir(zoneOutils, champRecherche,
        filtresBarre({ defs, valeurs: etat.locaux, modifie: false, surReinit: () => {}, surChangement: (v) => { etat.locaux = v; etat.page = 0; agir(); }, sansRepli: true, etiquette: 'Filtre fournisseur' }),
        prefs?.bouton ?? null, ligneDesPastilles);
    }
    dessinerPastilles();
    // Page à vues : la place du lien est gardée (visibility) : cocher une pastille ne fait ni sauter la rangée ni disparaître la pastille sous la souris.
    if (vues) { boutonTout.style.visibility = filtreLocal ? '' : 'hidden'; boutonTout.disabled = !filtreLocal; } else boutonTout.style.display = filtreLocal ? '' : 'none';
    remplir(zoneTable, groupes.length === 0 ? (vues ? null : h('p', { class: 'ta-tuile-vide', role: 'status', dataset: { role: 'tuile-vide' } }, 'Aucun article avec ces filtres.')) : h('div', {},
      h('div', { class: 'ta-defile' }, h('table', { class: 'ta-tableau ta-prix-tableau', dataset: { role: 'articles' } },
        h('thead', {}, h('tr', {}, colonnesAffichees().map((col) => h('th', { scope: 'col', class: col.droite ? 'ta-droite' : '', 'aria-sort': etat.tri.cle === col.cle ? (etat.tri.sens === 'asc' ? 'ascending' : 'descending') : 'none' },
          h('button', { type: 'button', onclick: () => { etat.page = 0; etat.tri = triSuivant(etat.tri, col); agir(false); } }, `${col.titre}${etat.tri.cle === col.cle ? (etat.tri.sens === 'asc' ? ' ▲' : ' ▼') : ''}`), col.cle === 'etat_rang' ? iconeInfo(INFO_COLONNE_ETAT, col.titre) : null)))),
        h('tbody', {}, groupes.slice(etat.page * PAR_PAGE, (etat.page + 1) * PAR_PAGE).flatMap((g) => {
          const ouvert = g.cle === etat.choisi;
          const lettres = liste ? lettresDeLigne(g, donnees, fenetrePeriode()) : null;
          const lettreDe = (p) => (p ? lettres?.get(p.article_fournisseur_id)?.lettre ?? null : null);
          const depliable = Boolean(liste) && !g.sansGroupe && g.articles.length > 1;
          const deplie = depliable && liste.deplis.has(g.cle);
          const cases = {
            nom: liste ? celluleArticle(g, lettres, depliable, deplie) : h('td', { class: 'ta-prix-designation', dataset: { libelle: 'Article interne' } }, h('button', { type: 'button', class: 'ta-lien-ligne', 'aria-expanded': String(ouvert), title: ouvert ? 'Fermer le détail' : 'Voir la courbe et le détail des achats' }, g.nom), h('small', { class: 'ta-prix-date' }, nbArticles(g)),
              badgePeu(g)),
            depense: h('td', { class: 'ta-droite', dataset: { libelle: 'Dépense' } }, formater(g.depense, 'euros0')),
            prix_min: h('td', { class: 'ta-droite ta-prix-cellule', dataset: { libelle: 'Moins cher', role: 'moins-cher' } }, liste ? celluleLettre(g.moins_cher, RAISONS_VIDE[g.raison_vide] ?? RAISONS_VIDE.unites, 'Moins cher', lettreDe(g.moins_cher)) : cellulePrix(g.moins_cher, RAISONS_VIDE[g.raison_vide] ?? RAISONS_VIDE.unites, 'Moins cher')),
            prix_max: h('td', { class: 'ta-droite ta-prix-cellule', dataset: { libelle: 'Plus cher', role: 'plus-cher' } }, liste ? celluleLettre(g.plus_cher, RAISONS_VIDE[g.raison_vide] ?? RAISONS_VIDE.seul, 'Plus cher', lettreDe(g.plus_cher)) : cellulePrix(g.plus_cher, RAISONS_VIDE[g.raison_vide] ?? RAISONS_VIDE.seul, 'Plus cher')),
            ecart_pct: h('td', { class: 'ta-droite', dataset: { libelle: 'Écart', role: 'ecart' } }, celluleEcart(g)),
            variation_pct: h('td', { class: 'ta-droite', dataset: { libelle: 'Var.' } }, g.variation_pct === null && g.articles.some((a) => a.a_verifier) ? pastilleAVerifier() : variation(g.variation_pct)),
            etat_rang: h('td', { class: 'ta-prix-etat', dataset: { libelle: 'État', role: 'etat' } }, caseEtat(g.articles)),
          };
          const ligne = h('tr', { class: `ta-ligne-cliquable${ouvert ? ' ta-ligne-choisie' : ''}`, dataset: { groupe: g.cle }, onclick: (e) => { if (e.target.closest('[data-role="decision-ligne"]')) return; if (liste) { if (!e.target.closest('details, .ta-triangle') && liste.ouvrir(g)) return; if (e.target.closest('details, .ta-triangle')) return; } etat.choisi = ouvert ? null : g.cle; dessiner(false); if (etat.choisi) zoneDetail.scrollIntoView?.({ block: 'nearest' }); } },
            colonnesAffichees().map((col) => cases[col.cle]));
          // 229 : sous le nom, les deux libellés et les deux factures de chaque article à vérifier de la ligne.
          for (const a of g.articles) if (a.a_verifier && !deplie) ligne.querySelector('.ta-prix-designation')?.append(detailAVerifier(a.a_verifier));
          return deplie ? [ligne, ...g.articles.map((a) => sousLigne(g, a, lettres))] : ligne;
        })))),
      h('div', { class: 'ta-pied-tableau' }, h('span', {}, `${groupes.length} ${groupes.length === 1 ? 'ligne' : 'lignes'}${sansArticle > 0 ? ` · ${sansArticle} ${sansArticle === 1 ? 'ligne de facture sans article n’est pas comptée' : 'lignes de facture sans article ne sont pas comptées'}` : ''}`), pagination(etat.page, pages, (n) => { etat.page = n; dessiner(false); }))));
    if (vues) { remplir(zonePhrase, phraseDeLaVue(groupes)); signatureDessinee = signatureDeLAffichage(groupes); notifierEtat(); }
    // Le détail : les graphiques de l'ancien détail sont libérés avant d'en dessiner un nouveau.
    ctx.libererGraphiques();
    const groupe = etat.choisi ? groupes.find((g) => g.cle === etat.choisi) ?? null : null;
    detailOuvert = null;
    if (!groupe) { remplir(zoneDetail, h('p', { class: 'ta-sous ta-prix-choisir', role: 'status' }, liste ? TEXTE_OUVRIR_ARTICLE : TEXTE_CHOISIR_LIGNE)); remplir(zoneDessous); return; }
    const masques = etat.masques[groupe.cle] ?? [];
    const d = detail(ctx, groupe, donnees, lignes, masques, {
      filtres, surDecision: () => { majPuce(); majEtatsColonne(); decisionFaite = true; if (vues) majPhrase(); ctx.recompterMenu?.(); ctx.relireNegociations?.(); ctx.recompterNegociations?.(); },
      // Un résultat noté : la décision n'est plus « à décider » ni « à négocier » comme avant, les deux nombres du menu sont recomptés.
      surResultat: () => { decisionFaite = true; ctx.recompterNegociations?.(); ctx.recompterMenu?.(); return ctx.relireNegociations?.(); },
      // Refus « le prix a changé » ou « plus en hausse » : la carte n'est plus à jour, on relit les prix (le groupe ouvert le reste).
      surPerime: () => ctx.relirePrix?.(),
      surFermer: () => { etat.choisi = null; dessiner(false); },
      surMasquer: (id, cache) => { const m = new Set(etat.masques[groupe.cle] ?? []); if (cache) m.add(id); else m.delete(id); etat.masques[groupe.cle] = [...m]; notifierEtat(); },
    });
    remplir(zoneDetail, d.panneau);
    remplir(zoneDessous, d.dessous);
    d.dessiner();
    detailOuvert = d;
  }
  remplir(racine, incomplet, zoneAvisPoids, enListe(carte({ titre: 'Prix et hausses', aide: `Une ligne par article interne (les articles rapprochés ensemble) ; un article fournisseur sans article interne garde sa ligne. Factures comptées seulement, hors avoirs. Premier et dernier prix payé de la période choisie ; la variation les compare (pour un article interne : moyenne des variations de ses articles, pondérée par leur dépense). ${liste ? 'Clique sur une ligne pour ouvrir l’article : courbe, achats et décision, sur' : 'Clique sur une ligne pour voir la courbe de ses articles et le détail des achats. Dans le détail, les prix des cartes et la courbe portent sur'} les ${periodeAchats()} derniers mois (la période de l’espace).`, large: 'pleine', apres: zoneBoutonVue },
    ...(vues ? [avisVue, zonePhrase, avisRelecture] : [h('p', { class: 'ta-phrase', dataset: { role: 'resume' } }, `${tousGroupes.length} ${tousGroupes.length === 1 ? 'ligne' : 'lignes'} sur la sélection (articles internes et articles fournisseurs sans article interne), dont ${nbHausses} en hausse.`), avisRelecture]), zoneOutils,
    corps, zoneDessous)));
  dessinPret = true;
  dessiner();
  return racine;
}
