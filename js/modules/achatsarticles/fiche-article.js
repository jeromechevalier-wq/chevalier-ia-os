// Fiche d'un article interne et article lu : les deux sous-onglets montés par le module Articles dans l'onglet d'un article (gabarit « onglets à deux niveaux », rang 3 sur 4, dessins validés le 05/12/2026).
//  - la FICHE (sous-onglet fixe « Fiche de l'article », route achatsarticles/article/<id>) : la phrase de conclusion, UN SEUL tableau de comparaison des fournisseurs (lettres A, B, C, moins cher, écart rouge
//    dès 5 %), puis « Résumé et détails » et la courbe des prix EN EUROS à l'unité ; un clic sur une ligne du tableau ouvre l'article lu en sous-onglet ; « Gérer les articles du groupe » (C3-2a, à la
//    place de « Modifier ») ouvre la MÊME fenêtre « Groupe » qu'avant ; C3-2a (15/12/2026) : crayons ✎ du nom et de l'unité de référence, bloc « Notes » (notes-article.js) ;
//  - l'ARTICLE LU (route achatsarticles/lu/<article interne>/<article du fournisseur>) : ce que le fournisseur a écrit sur ses factures (désignation, référence, unité, cadenas), son prix, et les factures où il
//    apparaît (quantité, chantier) ; un clic sur une facture l'ouvre en sous-onglet (monté par le module Factures).
//  - l'ARTICLE SEUL (route achatsarticles/seul/<article du fournisseur>, 07/12/2026) : un article jamais rapproché, dans son onglet, avec la présentation de l'article lu ; aucun bouton de rapprochement (il se
//    fait depuis le tableau de la liste).
// LECTURES : seulement par donnees.js (la liste des articles, les lignes d'achat de v_td_prix_lignes, le surcoût de v_hausses_cartes ; C3-2a : les notes et l'impact d'un changement d'unité).
// Écritures : le nom court et, sur l'article seul, l'oubli d'un refus ; C3-2a : le nom de l'article interne, son unité de référence (après confirmation) et une note ;
// C3-2b : le CONTENU de chaque article (crayon de la colonne « Contenu », après confirmation) : valider_rapprochement avec le coefficient 1 ÷ contenu (contenu.js).
// Les calculs sont dans fiche-article-logique.js. Les cas de chaque écran : chargement, accès à la base à renouveler, lecture impossible (« Réessayer »), article introuvable, et la fiche. Une donnée manquante : « – » et le ⓘ.
import { annoncerArticlesModifies, surArticlesModifies } from './articles-modifies.js';
import { dialogue, h, icone, iconeInfo, remplir, toast, valeurManquante } from '../../os/ui.js';
import { creerBlocRepliable } from '../../os/bloc-repliable.js';
import { lien, naviguer } from '../../os/router.js';
import { verifierAcces, obtenirBadge } from '../../os/acces-base.js';
import { memoireArticles } from './memoire.js';
import { cleBaseArticles } from './donnees.js';
import { cleInstantane, memesDonnees, texteRelectureImpossible } from '../achatscommun/instantanes.js';
import { creerFiche } from '../achatscommun/fiche.js';
import { bulleCadenas } from '../achatscommun/cadenas.js';
import { texteAcces, TEXTE_CHARGEMENT } from '../achatscommun/etat.js';
import { zoneCourbe } from '../achatscommun/courbe-groupe.js';
import { prixAvecUnite } from '../achatscommun/prix-unite.js';
import { lignePremierDernier, texteInfoCourbe, contenuContenu, contenuDepense, contenuEcart, contenuEnTrop, contenuFournisseur, contenuPrix, contenuPrixPaye, enTeteComparaison, euros0, eurosPrix, iconeInfoComparaison, ordreComparaison, pastilleLettre, tableauComparaison } from './tableau-groupe.js';
import { BOUTON_CONFIRMATION_CONTENU, PHRASES_CONFIRMATION_CONTENU, TEXTE_CONTENU_PERIME, TEXTE_CONTENU_RELECTURE, TITRE_CONFIRMATION_CONTENU, coefficientAEnvoyer, contenuInchange, deuxPrix, libellePrixAu, lienContenuChange, lireContenuSaisi, texteContenu } from './contenu.js';
import { premierDernier } from './comparaison-groupe-logique.js';
import { fenetrePeriode } from '../achatscommun/courbe-prix.js';
import { lireCalculsSurcout, lireDetailSurcout } from '../achatscommun/calcul-surcout-donnees.js';
import { lignesDeuxMontants, boutonVoirCalcul, detailAchats, TITRE_DEUX_MONTANTS_GROUPE } from '../achatscommun/calcul-surcout-vue.js';
import { moisLibelle, phraseCalcul, lireCalcul } from '../achatscommun/calcul-surcout.js';
import { calculsDuGroupe, villesParArticle } from './association.js';
import { resumeGroupe } from './surcout-groupe.js';
import { libelleAchete, periodeAchats } from '../achatscommun/periode.js';
import { chargeurDecisionFiche } from '../achatscommun/periode-base.js';
import { posteDeArticle, posteDeArticleSeul, titreSousLu } from '../achatscommun/onglet-article-liens.js';
import { ongletsPossibles, prixEtHaussesPossible } from '../achatscommun/onglets-possibles.js';
import { lireDonnees, lireLignesFiche, lireLignesAutomatiques, lireSurcoutsArticles, dictionnaireNomsCourts, lireImpactUnite } from './donnees.js';
import { lireEtatsArticles } from '../achatscommun/etat-articles-donnees.js';
import { etatLigne } from '../achatscommun/etat-articles.js';
import { pastilleEtat } from '../achatscommun/pastille-etat.js';
import { changerUniteReference, modifierNomCourtArticle, oublierRefus, renommerReference, validerRapprochement } from './actions.js';
import { blocNotesArticle } from './notes-article.js';
import { crayonGrise } from '../achatscommun/crayon.js';
import { chargeurUnitesBase, champUniteRepli, menuUniteAchat } from '../achatscommun/menu-unite.js';
import { libelleUniteMenu, normaliserUnite } from '../achatscommun/unite-achat.js';
import { badgeAvecBulle } from '../achatscommun/donnee-manquante.js';
import {
  AIDE_UNITE_REFERENCE, BOUTON_CONFIRMATION_UNITE, BULLE_IMPACT_NON_LU, MESSAGE_UNITE_LIEE_VENTE, RAISON_PAS_DISPONIBLE, TEXTE_COEF_AVANT_CHANGEMENT, TITRE_CONFIRMATION_UNITE,
  bulleCoefAvantChangement, controleNom, echecDefinitif, impactLisible, lienAvantChangementUnite, messageEcriture, nomSaisi, phrasesConfirmationUnite,
} from './fiche-crayons-logique.js';
import { LIMITE_NOM_COURT_ARTICLE, TEXTE_PAS_DE_NOM_COURT, AIDE_NOM_COURT, AVERTISSEMENT_DOUBLON_ARTICLE, RAISON_NOM_COURT_ABSENT, RAISON_NOM_COURT_SUPABASE, nomCourtArticlePris, normaliserSaisieNomCourt, compteurNomCourt } from '../achatscommun/noms-courts.js';
import { construireListe, statistiquesLignes, ligneRefus, messageErreur, refusParArticle, estNomDejaPris, LIBELLE_OUBLIER_REFUS, TEXTE_REFUS_OUBLIE, TEXTE_NOM_DEJA_PRIS } from './logique.js';
import { dateFr, nombreFr } from './formats.js';
import { ROUTE_LISTE } from './compteur-menu.js';
import {
  BULLES_FICHE_ARTICLE as BULLES, TEXTE_ARTICLE_INTROUVABLE, TEXTE_LECTURE_FICHE_IMPOSSIBLE, TEXTE_CHARGEMENT_FICHE, TEXTE_LU_INTROUVABLE,
  initialesArticle, lignesDeLu, modeleFiche, modeleLu, texteConclusion, texteInfoCourbeArticle, totalQuantites, TEXTE_SEUL_INTROUVABLE, BULLE_PAS_RAPPROCHE, BULLE_UNITES_MELANGEES, BULLE_SANS_VILLE,
} from './fiche-article-logique.js';

export const ECRAN_FICHE_ARTICLE = 'fiche-article';
export const ECRAN_ARTICLE_LU = 'article-lu';
/** L'adresse (sans « # ») qui ouvre la liste avec la fenêtre « Groupe » de cet article interne déjà ouverte (« Gérer les articles du groupe » de la fiche). */
export const adresseModifierGroupe = (refId) => `${ROUTE_LISTE}/groupe/${encodeURIComponent(String(refId))}`;

// Le tableau de comparaison est celui de la fenêtre « Groupe » (tableau-groupe.js : une seule implémentation) ; `pastilleLettre` reste exportée d'ici pour les écrans qui l'importaient.
export { pastilleLettre };

/** Lecture complète d'un article interne : la liste, les lignes d'achat et le surcoût, l'une APRÈS l'autre (jamais toutes en même temps vers la base). Les lignes ou le surcoût illisibles ne bloquent pas la fiche. */
export async function chargerFiche(refId, { lire = () => lireDonnees(undefined, { avecPoids: false, garderHorsArticles: true }), lireLignes = lireLignesFiche, lireSurcouts = lireSurcoutsArticles, lireCalculs = lireCalculsSurcout, lireAutomatiques = lireLignesAutomatiques } = {}) {
  const d = await lire();
  const liste = construireListe(d.articles, d.rapprochements, d.references, statistiquesLignes(d.lignes), null);
  const ids = liste.filter((x) => x.reference?.id === refId && x.rapprochement?.valide_le).map((x) => x.article.id);
  let lignes = null;
  let surcouts = null;
  try { lignes = await lireLignes(ids); } catch (e) { console.warn('Fiche article : achats illisibles', e?.code ?? e?.message); }
  try { surcouts = ids.length > 1 ? await lireSurcouts(ids) : new Map(); } catch (e) { console.warn('Fiche article : surcoût illisible', e?.code ?? e?.message); }
  // Les deux montants (dernier prix, prix moyen) : la vue de calcul (047), lue APRÈS le surcoût ; absente ou en échec, la fiche garde la ligne d'un seul montant (rien ne se perd).
  let calculs = null;
  if (surcouts instanceof Map && surcouts.size > 0) { try { calculs = await lireCalculs(ids); } catch (e) { console.warn('Fiche article : calcul du surcoût en deux montants indisponible', e?.code ?? e?.message); } }
  // Les articles reliés automatiquement (comptés par « Prix en hausse ») : null = illisibles, la fiche le dit.
  let automatiques = null;
  try { automatiques = (await lireAutomatiques(refId)).filter((l) => !ids.includes(l.article_fournisseur_id)); } catch (e) { console.warn('Fiche article : rapprochements automatiques illisibles', e?.code ?? e?.message); }
  return { liste, lignes, surcouts, calculs, automatiques };
}

/** C3-2b (relecture Fable) : relit le lien d'UN article (même lecture que la liste et la fenêtre « Groupe ») juste avant d'écrire son contenu ; null s'il n'est plus là. */
export async function relireLienArticle(articleId, { lire = () => lireDonnees(undefined, { avecPoids: false, garderHorsArticles: true }) } = {}) {
  const d = await lire();
  return construireListe(d.articles, d.rapprochements, d.references, statistiquesLignes(d.lignes), null).find((y) => String(y.article.id) === String(articleId)) ?? null;
}

/** Lecture d'un article SEUL : la liste (sa ligne, ses refus) puis ses lignes d'achat ; des achats illisibles ne bloquent pas la fiche. `moi` : l'adresse connectée (« Refusé par toi »). */
export async function chargerSeul(articleId, { lire = () => lireDonnees(undefined, { avecPoids: false, garderHorsArticles: true }), lireLignes = lireLignesFiche, badge = obtenirBadge } = {}) {
  const d = await lire();
  const x = construireListe(d.articles, d.rapprochements, d.references, statistiquesLignes(d.lignes), null).find((y) => String(y.article.id) === articleId) ?? null;
  let lignes = null;
  try { lignes = x ? await lireLignes([x.article.id]) : []; } catch (e) { console.warn('Article fournisseur : achats illisibles', e?.code ?? e?.message); }
  const refus = x ? (refusParArticle(d.refus).get(x.article.id) ?? []) : [];
  let moi = '';
  if (refus.length) { try { moi = String((await badge())?.claims?.email ?? ''); } catch { moi = ''; } }
  return { x, lignes, refus, references: d.references, baseSupabase: d.baseSupabase === true, moi };
}

/** Un article seul vu comme un membre : lettre A, couleur 0 (il est seul). */
const membreSeul = (x) => ({
  id: x.article.id, lettre: 'A', rang: 0, fournisseur: x.fournisseur, designation: x.article.designation, fournisseurId: x.article.fournisseur_id ?? null, nomCourt: x.article.nom_court ?? null,
  designationAffichee: x.designationAffichee ?? x.article.designation, fournisseurAffiche: x.fournisseurAffiche ?? x.fournisseur, reference: x.article.reference ?? null, unite: x.article.unite ?? null,
});

/**
 * Monte la fiche, l'article lu ou l'article seul. `mode` : 'fiche' | 'lu' | 'seul' ; `articleId` : l'article du fournisseur (modes 'lu' et 'seul' ; en 'seul', `refId` est ce même identifiant). `poste` : le contexte de l'onglet donné par la coque (ou null : l'écran marche sans, les
 * lignes ne s'ouvrent pas en sous-onglets). Renvoie la fonction d'arrêt (une réponse tardive d'un écran quitté est ignorée). `charger` se remplace dans les tests.
 */
function monter(conteneur, { refId, articleId = null, poste = null, mode, chargerDonnees = mode === 'seul' ? chargerSeul : chargerFiche, lireEtats = lireEtatsArticles, memoire = memoireArticles, lireImpact = lireImpactUnite, relireLien = relireLienArticle }) {
  const id = String(refId);
  let vivant = true;
  // PERF1 · P1 : le dernier état lu de cette fiche (mémoire du module), montré tout de suite au retour dans l'onglet, puis relu en arrière-plan.
  const cleMemoire = () => cleInstantane({ cleBase: cleBaseArticles }, `articles-${mode}-${id}-${articleId ?? ''}`);
  const instantane = memoire?.retrouver(cleMemoire()) ?? null;
  let luA = null;
  let etat = 'chargement'; // chargement | acces | erreur | introuvable | ok
  let etatAcces = 'chargement';
  let lu = null; // { liste, lignes, surcouts }
  let modele = null;
  let numeroLecture = 0;
  let etats = null; // { hausses, negociations } : l'état (Prix et hausses) des articles de la fiche, lu APRÈS le premier dessin (jamais avant : la fiche ne l'attend pas) ; null tant qu'il n'est pas lu
  let numeroEtats = 0;
  let blocCmp = null;
  let contenuCmp = null;
  let nomPose = null;
  let courbe = null;
  let zoneDecision = null; // { cle, element } : la décision sur le prix, gardée d'un redessin à l'autre tant que les articles de la fiche ne changent pas
  // C3-2a : les crayons de la fiche. Le bloc « Notes » est créé UNE fois (gardé d'un redessin à l'autre) ; `impactLu` : la lecture de unite_reference_impact (la date du dernier
  // changement d'unité marque les liens d'avant ; une base sans 097 grise le crayon) ; `crayonOuvert` : 'nom' | 'unite' | null. Une relecture qui arrive pendant une saisie
  // ne redessine pas la fiche (la saisie serait perdue) : elle attend la fermeture du crayon (`aRedessiner`).
  let notesBloc = null;
  let etatNotes = null;
  let impactLu = null; // null (pas encore lu) | { etat: 'ok' | 'definitif' | 'passager', impact }
  let numeroImpact = 0;
  let crayonOuvert = null;
  let aRedessiner = false;
  let slotsUnite = [];
  let cellulesContenu = []; // C3-2b : les cellules « Contenu » du tableau (crayons)
  let chargerUnites = null;
  const editionOuverte = () => crayonOuvert !== null || notesBloc?.enEdition() === true;
  /** « Accepter le nouveau prix », « À négocier », « Contacter le fournisseur » : la zone du module « Prix et hausses » (achatscommun/periode-base.js) ; rien sans ce module. */
  function blocDecision(membres) {
    const charger = chargeurDecisionFiche();
    if (!charger || !prixEtHaussesPossible()) return null;
    const bloc = creerBlocRepliable({ ecran: mode === 'fiche' ? ECRAN_FICHE_ARTICLE : ECRAN_ARTICLE_LU, cle: 'decision', titre: 'Décision sur le prix', ouvertParDefaut: true, role: 'bloc-decision', classe: 'ff-bloc' });
    const cle = membres.map((m) => m.id).join('|');
    if (zoneDecision?.cle !== cle) {
      const element = h('div', {}, h('p', { class: 'aide', role: 'status' }, TEXTE_CHARGEMENT));
      zoneDecision = { cle, element };
      charger().then(({ zoneDecisionFiche }) => {
        if (!vivant || zoneDecision?.element !== element) return;
        element.replaceChildren(zoneDecisionFiche({ surChange: () => { void chargerEtats(); },
          membres: membres.map((m) => ({ id: m.id, fournisseurId: m.fournisseurId, entete: h('h4', {}, pastilleLettre(m.lettre, m.rang), ' ', m.fournisseurAffiche ?? m.fournisseur, h('span', { class: 'aide' }, ` · ${m.designation}`)) })) }));
      }).catch((e) => { console.warn('Fiche article : décision non chargée', e?.message); element.replaceChildren(h('p', { class: 'aide', role: 'alert' }, 'La décision sur le prix n’a pas pu être chargée.')); });
    }
    bloc.mettre({ corps: mode === 'fiche' && modele.automatiquesNonLus ? [h('p', { class: 'aide', role: 'alert', dataset: { role: 'automatiques-non-lus' } }, 'Les articles rapprochés automatiquement n’ont pas pu être lus. ',
      h('button', { type: 'button', class: 'bouton bouton-secondaire bouton-petit', dataset: { action: 'reessayer-automatiques' }, onclick: () => { void charger(true); } }, 'Réessayer')), zoneDecision.element] : zoneDecision.element });
    return bloc.element;
  }
  /** « Détail des achats » de tous les fournisseurs de l'article interne : la lettre, la date, la facture (un clic l'ouvre en sous-onglet). */
  function blocAchats() {
    const bloc = creerBlocRepliable({ ecran: ECRAN_FICHE_ARTICLE, cle: 'achats', titre: 'Détail des achats', ouvertParDefaut: true, role: 'bloc-achats', classe: 'ff-bloc' });
    if (lu.lignes === null) { bloc.mettre({ resume: valeurManquante(BULLES.achatsNonLus, 'Factures'), corps: h('p', { class: 'aide', role: 'status' }, 'Les achats n’ont pas pu être lus.') }); return bloc.element; }
    const toutes = [...new Map([...lu.lignes, ...modele.lignesAutomatiques].map((l) => [l.ligne_id, l])).values()];
    const lignes = [...modele.membres, ...modele.automatiques].flatMap((m) => lignesDeLu(toutes, m.id).map((l) => ({ ...l, m }))).sort((a, b) => b.date.localeCompare(a.date) || String(a.id).localeCompare(String(b.id)));
    if (!lignes.length) { bloc.mettre({ corps: h('p', { class: 'aide' }, valeurManquante(BULLES.depense, 'Factures'), ' Aucun achat de cet article.') }); return bloc.element; }
    const ouvrable = sousOngletsPossibles();
    bloc.mettre({ resume: String(lignes.length), corps: h('div', { class: 'zone-tableau' }, h('table', { class: 'tableau fa-table', dataset: { role: 'achats-article-interne' } },
      h('thead', {}, h('tr', {}, h('th', { scope: 'col' }, 'Art.'), h('th', { scope: 'col' }, 'Date'), h('th', { scope: 'col' }, 'Facture'), h('th', { scope: 'col', class: 'montant' }, 'Qté'), h('th', { scope: 'col' }, 'Chantier'), h('th', { scope: 'col', class: 'montant' }, 'Prix HT'))),
      h('tbody', {}, lignes.map((l) => {
        const ouvrir = ouvrable && l.facture ? () => ouvrirDansOnglet({ facture: l.facture }) : null;
        return h('tr', { class: 'ligne-liste', dataset: { ligne: l.id, facture: l.facture ?? '' }, ...(ouvrir ? { tabIndex: 0, 'aria-label': `Ouvrir la facture ${l.numero || ''}`.trim(), onclick: surLigne(ouvrir), onkeydown: surLigne(ouvrir) } : {}) },
          h('td', {}, pastilleLettre(l.m.lettre, l.m.rang)), h('td', {}, dateFr(l.date)), h('td', {}, l.numero || valeurManquante('Numéro non lu sur la facture.', 'Numéro')),
          h('td', { class: 'montant' }, l.quantite > 0 ? `${nombreFr(l.quantite, 3)}${l.unite ? ` ${l.unite}` : ''}` : valeurManquante(BULLES.quantite, 'Quantité')),
          h('td', {}, l.chantier || valeurManquante(BULLES.chantier, 'Chantier')),
          h('td', { class: 'montant' }, l.prix === null ? valeurManquante(BULLES.prixSansQuantite, 'Prix') : prixAvecUnite(l.prix, l.unite, { libelle: 'Prix' })));
      })))) });
    return bloc.element;
  }
  const corps = h('div', { class: mode === 'fiche' ? 'fiche-article' : 'fiche-article article-lu', dataset: { role: mode === 'fiche' ? 'fiche-article-corps' : 'article-lu-corps' } });
  // PERF1 · P1 : la relecture d'arrière-plan a échoué ; la fiche lue reste affichée, avec son heure.
  const blocRelecture = h('p', { class: 'aide', role: 'status', hidden: true, dataset: { role: 'relecture-impossible' } });
  const montrerRelecture = (ratee) => { blocRelecture.hidden = !ratee; blocRelecture.textContent = ratee ? texteRelectureImpossible(luA) : ''; };
  conteneur.replaceChildren(h('div', { class: 'page page-fiche-article', dataset: { role: mode === 'fiche' ? 'onglet-article' : mode === 'seul' ? 'onglet-article-seul' : 'onglet-article-lu', module: 'achats' } }, blocRelecture, corps));
  const sousOngletsPossibles = () => Boolean(poste?.ouvrirOnglet) && ongletsPossibles();

  /** Donne à l'onglet du haut le vrai nom de l'article interne (une seule fois par nom) ; au sous-onglet, son titre (« A · désignation »). Une erreur de la coque ne gêne jamais l'écran. */
  function nommer(nom, titreSous = null) {
    const n = typeof nom === 'string' ? nom.trim() : '';
    try { if (n && n !== nomPose && poste?.nommer) { poste.nommer(n); nomPose = n; } } catch (e) { console.warn('Fiche article : titre non changé', e?.message); }
    try { if (titreSous) poste?.nommerSous?.(titreSous); } catch (e) { console.warn('Fiche article : titre du sous-onglet non changé', e?.message); }
  }

  async function charger(silencieux = false) {
    const numero = ++numeroLecture; // une lecture plus récente rend celle-ci caduque
    if (!silencieux) { etat = 'chargement'; dessiner(); }
    let acces = 'illisible';
    try { acces = (await verifierAcces(false)).etat; } catch (e) { console.warn('Accès à la base : vérification impossible', e?.code ?? e?.message); }
    if (!vivant || numero !== numeroLecture) return;
    etatAcces = acces;
    if (acces !== 'connecte') { etat = 'acces'; memoire?.oublier(cleMemoire()); montrerRelecture(false); dessiner(); return; }
    let recu;
    const ep = memoire?.epoque();
    try {
      recu = await chargerDonnees(id);
    } catch (e) {
      if (!vivant || numero !== numeroLecture) return;
      if (e?.code === 'reconnexion') { etatAcces = 'reconnexion'; etat = 'acces'; memoire?.oublier(cleMemoire()); montrerRelecture(false); dessiner(); return; }
      console.warn('Fiche article : lecture impossible', e?.code ?? e?.message);
      if (!silencieux || modele === null) { etat = 'erreur'; dessiner(); } else montrerRelecture(true); // relecture ratée : la fiche lue reste, avec son heure
      return;
    }
    if (!vivant || numero !== numeroLecture) return;
    luA = Date.now(); epoqueLecture = ep; montrerRelecture(false);
    // PERF1 · P1 : une relecture qui rend les mêmes données ne redessine rien (aucun clignotement) ; seuls les états des fournisseurs sont relus.
    if (silencieux && etat === 'ok' && memesDonnees(recu, lu)) { garderInstantane(); if (modele && mode === 'fiche') { void chargerEtats(); void chargerImpact(); relireNotes(); } return; }
    lu = recu;
    appliquer(silencieux);
  }

  /** Range le dernier état lu de la fiche dans la mémoire du module (PERF1 · P1). */
  let epoqueLecture; // l'époque des écritures au départ de la lecture principale (relecture Fable)
  function garderInstantane(ep) {
    if (!lu || etat !== 'ok' || (ep !== undefined && ep !== epoqueLecture)) return;
    memoire?.garder(cleMemoire(), { lu, etats }, { epoque: epoqueLecture, lueA: luA });
  }

  /** Calcule la fiche à partir de `lu` et la dessine. */
  function appliquer(silencieux) {
    if (silencieux) zoneDecision = null; // les articles ont changé (nom court, coefficient, rapprochement) : la décision est relue
    if (mode === 'seul') {
      // Rapproché (lien VALIDÉ) pendant que l'onglet était ouvert : l'onglet devient celui de l'article interne. Une simple suggestion ne change rien.
      const x = lu.x;
      if (x?.rapprochement?.valide_le && x.reference && versArticleInterne(x)) return;
      modele = x ? { nom: x.designationAffichee ?? x.article.designation, membres: [membreSeul(x)] } : null;
      etat = modele ? 'ok' : 'introuvable';
      garderInstantane();
      dessiner();
      return;
    }
    modele = modeleFiche({ liste: lu.liste, refId: id, lignes: lu.lignes ?? [], surcouts: lu.surcouts, fenetre: fenetrePeriode(), periodeMois: periodeAchats(), automatiques: lu.automatiques });
    etat = modele ? 'ok' : 'introuvable';
    garderInstantane();
    // C3-2a : une saisie est ouverte (nom, unité, note) : la fiche sera redessinée à sa fermeture, jamais sous les doigts de la personne.
    if (silencieux && etat === 'ok' && mode === 'fiche' && editionOuverte()) { aRedessiner = true; return; }
    dessiner();
    if (modele && mode === 'fiche') { void chargerEtats(); void chargerImpact(); if (silencieux) relireNotes(); }
  }

  /** C3-2a (relecture Fable, point 11) : une relecture de la fiche relit aussi les notes, sauf pendant qu'une note s'écrit. */
  function relireNotes() { if (notesBloc && !notesBloc.enEdition()) void notesBloc.relire(); }

  /** Redessine le tableau de comparaison (états, impact lus) ; pas pendant la saisie d'un contenu (C3-2b : le champ serait perdu), il le sera à la fermeture du crayon. */
  function remettreComparaison() {
    if (!(blocCmp?.element?.isConnected && contenuCmp)) return;
    if (String(crayonOuvert ?? '').startsWith('contenu:')) { aRedessiner = true; return; }
    blocCmp.mettre(contenuCmp());
  }

  /** C3-2a : un crayon se ferme ; une relecture arrivée pendant la saisie est dessinée maintenant. */
  function finEdition() {
    if (!vivant || editionOuverte() || !aRedessiner) return;
    aRedessiner = false;
    dessiner();
    if (modele && mode === 'fiche' && etat === 'ok') { void chargerEtats(); void chargerImpact(); }
  }

  /** C3-2a : ce que touche un changement d'unité (097), lu APRÈS le premier dessin : la date du dernier changement marque les liens d'avant ; une base sans 097 grise le crayon. */
  async function chargerImpact() {
    const n = ++numeroImpact;
    let r;
    try { r = await lireImpact(id); } catch { r = { etat: 'passager', impact: null }; }
    if (!vivant || n !== numeroImpact) return;
    impactLu = r?.etat === 'ok' && !impactLisible(r.impact) ? { etat: 'passager', impact: null } : r;
    remettreComparaison();
    majUnites();
  }

  function versArticleInterne(x) {
    const cible = posteDeArticle(x.reference.id, x.reference.nom, { lu: x.article.id });
    try {
      if (poste?.ouvrirOnglet) poste.ouvrirOnglet({ ...cible, remplacerParCelui: true, remplacerHistorique: true }); else naviguer(cible.adresse, { remplacer: true });
      return true;
    } catch (e) { console.warn('Article fournisseur : onglet de l’article interne non ouvert', e?.message); return false; }
  }

  /** L'état de chaque fournisseur (Prix et hausses), lu après le premier dessin : le tableau se remplit en place à l'arrivée. Une lecture lente ou en panne ne bloque jamais la fiche ; ne lève jamais. */
  async function chargerEtats() {
    // Sans le module Prix et hausses dans l'espace (décision du 06/12/2026) : aucune pastille et aucune lecture de hausses ; ce n'est pas une donnée manquante, rien n'est écrit à la place.
    if (!prixEtHaussesPossible()) { remettreComparaison(); return; }
    const numero = ++numeroEtats;
    const ep = memoire?.epoque();
    const ids = (modele?.membres ?? []).map((m) => m.id);
    let r = null;
    try { r = await lireEtats(ids); } catch (e) { r = (e?.code === 'reconnexion' && etats) ? null : { hausses: null, negociations: null }; // reconnexion : on garde les états déjà lus ; sinon « – ⓘ » (jamais un silence qui passe pour « rien à décider »)
      if (e?.code !== 'reconnexion') console.warn('Fiche article : états illisibles', e?.code ?? e?.message); }
    if (!vivant || numero !== numeroEtats || !r) return;
    etats = r;
    garderInstantane(ep);
    remettreComparaison();
  }

  // ------------------------------------------------------------ pièces communes
  const avatar = (nom) => h('span', { class: 'avatar-initiales avatar-organisation ff-avatar', style: { '--taille': '52px' }, 'aria-hidden': 'true' }, initialesArticle(nom));

  function ouvrirDansOnglet(cible) {
    try { poste.ouvrirOnglet(posteDeArticle(id, modele.nom, cible)); } catch (e) { console.warn('Fiche article : onglet non ouvert', e?.message); }
  }
  const surLigne = (ouvrir) => (e) => { if (e.type === 'click' ? !e.target.closest('a, button') : (e.key === 'Enter' && e.target === e.currentTarget)) ouvrir(); };

  /** « Gérer les articles du groupe » (C3-2a, à la place de « Modifier ») : la liste s'ouvre avec la fenêtre « Groupe » de cet article interne (la fenêtre est celle d'avant, avec toutes ses
   *  fonctions : « Garder » pour retirer un article, « Coef. ») ; la fiche se relit au retour. */
  function modifierGroupe() {
    naviguer(adresseModifierGroupe(id)); // une PAGE (la liste avec sa fenêtre « Groupe ») : aucun onglet n'est créé pour une liste (décision du 06/12/2026)
  }
  // Bouton SECONDAIRE (décision Q4 de Jérôme, 15/12/2026) : la fiche n'a plus de bouton principal ; renommer = le crayon du titre.
  const boutonGerer = () => h('button', { type: 'button', class: 'bouton bouton-secondaire', dataset: { action: 'gerer-groupe' }, onclick: modifierGroupe }, 'Gérer les articles du groupe');

  // ------------------------------------------------------------ C3-2a : le crayon du NOM de l'article interne (à droite du titre)
  /** Le titre et son crayon ; ✎ ouvre le champ sur place : Entrée enregistre (sans changement : aucun envoi), Échap annule ; vide ou pris : refusé, la saisie reste. */
  function titreAvecCrayon() {
    const zone = h('div', { class: 'fa-titre-ligne', dataset: { role: 'titre-ligne' } });
    const lecture = () => {
      remplir(zone, h('h2', { tabIndex: -1, dataset: { role: 'fiche-titre' } }, modele.nom),
        h('button', { type: 'button', class: 'af-crayon', 'aria-label': 'Renommer l’article interne', title: 'Renommer l’article interne', disabled: crayonOuvert !== null, dataset: { action: 'renommer-article' }, onclick: edition }, icone('pencil', { taille: 14 })));
    };
    function edition() {
      if (crayonOuvert !== null) return;
      crayonOuvert = 'nom'; majCrayons();
      const champ = h('input', { type: 'text', class: 'champ fa-champ-nom', value: modele.nom, maxLength: 200, 'aria-label': 'Nom de l’article interne', autocomplete: 'off', dataset: { champ: 'nom-article' } });
      const erreur = h('p', { class: 'erreur', role: 'alert', hidden: true, dataset: { erreur: 'nom-article' } });
      let occupe = false;
      const fermer = () => { if (occupe) return; crayonOuvert = null; lecture(); majCrayons(); finEdition(); };
      const enregistrer = async () => {
        if (occupe) return;
        const nom = nomSaisi(champ.value);
        if (nom === modele.nom) { fermer(); return; } // Entrée sans changement : aucun appel
        const probleme = controleNom(champ.value);
        if (probleme) { erreur.textContent = probleme; erreur.hidden = false; champ.focus(); return; }
        occupe = true; champ.disabled = true; erreur.hidden = true;
        try {
          await renommerReference(id, nom);
          if (!vivant) return;
          occupe = false; modele.nom = nom;
          fermer(); nommer(nom);
          annoncerArticlesModifies(); // la fiche (titre, onglet) et la liste se relisent
        } catch (e) {
          if (!vivant) return;
          occupe = false; champ.disabled = false;
          erreur.textContent = estNomDejaPris(e) ? TEXTE_NOM_DEJA_PRIS : messageEcriture(e); erreur.hidden = false; champ.focus();
        }
      };
      champ.addEventListener('keydown', (e) => {
        if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); fermer(); }
        if (e.key === 'Enter' && !e.isComposing) { e.preventDefault(); void enregistrer(); }
      });
      remplir(zone, h('div', { class: 'fa-champ-crayon' }, champ,
        h('span', { class: 'groupe-boutons' },
          h('button', { type: 'button', class: 'bouton bouton-secondaire bouton-petit', dataset: { action: 'annuler-nom-article' }, onclick: fermer }, 'Annuler'),
          h('button', { type: 'button', class: 'bouton bouton-principal bouton-petit', dataset: { action: 'enregistrer-nom-article' }, onclick: () => { void enregistrer(); } }, 'Enregistrer')),
        erreur));
      champ.focus(); champ.select();
    }
    lecture();
    return { element: zone, lecture };
  }

  // ------------------------------------------------------------ C3-2a : le crayon de l'UNITÉ DE RÉFÉRENCE (sous le titre ET dans le Résumé : deux places, le même geste)
  /** Pourquoi le crayon de l'unité est grisé (base sans 097, ou base Supabase), ou null. */
  const raisonUnite = () => (etatNotes === 'definitif' || impactLu?.etat === 'definitif' ? RAISON_PAS_DISPONIBLE : null);
  const motUnite = (code) => (code ? libelleUniteMenu(code) : '');
  /** Redessine les places de l'unité et les crayons (un seul crayon ouvert à la fois). */
  function majUnites() { for (const s of slotsUnite) if (s.element.isConnected && !s.enEdition()) s.lecture(); }
  let titreCourant = null;
  function majCrayons() { majUnites(); if (crayonOuvert !== 'nom') titreCourant?.lecture(); if (!String(crayonOuvert ?? '').startsWith('contenu:')) rafraichirCrayonsContenu(); }

  /** Une place de l'unité : « m² ✎ », ou le menu des unités quand ✎ est cliqué. `place` : 'titre' | 'resume'. */
  function placeUnite(place) {
    const zone = h('span', { class: 'fa-unite', dataset: { role: 'unite-reference', place } });
    let ouverte = false;
    const lecture = () => {
      const pourquoi = raisonUnite();
      const valeur = modele.unite ? h('span', { class: 'fa-unite-valeur', dataset: { role: 'unite-valeur' } }, motUnite(modele.unite)) : valeurManquante('Unité non renseignée sur l’article interne.', 'Unité de référence');
      const crayon = pourquoi ? crayonGrise(pourquoi, 'Unité de référence', { action: 'modifier-unite' })
        : h('button', { type: 'button', class: 'af-crayon', 'aria-label': 'Changer l’unité de référence', title: 'Changer l’unité de référence', disabled: crayonOuvert !== null, dataset: { action: 'modifier-unite' }, onclick: edition }, icone('pencil', { taille: 14 }));
      remplir(zone, valeur, crayon);
    };
    async function edition() {
      if (crayonOuvert !== null || raisonUnite()) return;
      crayonOuvert = 'unite'; ouverte = true; majCrayons();
      const erreur = h('p', { class: 'erreur', role: 'alert', hidden: true, dataset: { erreur: 'unite' } });
      const montrer = (m) => { erreur.textContent = m ?? ''; erreur.hidden = !m; };
      let choisie = modele.unite ?? '';
      let occupe = false;
      const fermer = () => { if (occupe) return; ouverte = false; crayonOuvert = null; majCrayons(); lecture(); finEdition(); };
      const ok = h('button', { type: 'button', class: 'bouton bouton-principal bouton-petit', dataset: { action: 'enregistrer-unite' }, onclick: () => { void enregistrer(); } }, 'Enregistrer');
      const non = h('button', { type: 'button', class: 'bouton bouton-secondaire bouton-petit', dataset: { action: 'annuler-unite' }, onclick: fermer }, 'Annuler');
      const touches = (e) => {
        if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); fermer(); }
        if (e.key === 'Enter' && !e.isComposing && e.target.tagName !== 'BUTTON') { e.preventDefault(); void enregistrer(); }
      };
      const champZone = h('span', { class: 'fa-unite-champ' }, h('span', { class: 'aide', role: 'status' }, 'Chargement des unités…'));
      // Un article relié au catalogue de vente : le refus s'affiche d'avance (aucune confirmation), « Enregistrer » grisé. L'impact est RELU à l'ouverture du crayon
      // (relecture Fable, point 7) : un lien de vente posé depuis l'ouverture de la fiche est vu tout de suite.
      let liee = false;
      const marquerLiee = () => { liee = impactLu?.etat === 'ok' && Number(impactLu.impact?.ventes) > 0; if (liee) { montrer(MESSAGE_UNITE_LIEE_VENTE); ok.disabled = true; } };
      marquerLiee();
      /** Base sans 097 découverte en route (relecture Fable, point 8) : on le DIT (message court), puis le crayon se grise. */
      const indisponible = () => { impactLu = { etat: 'definitif', impact: null }; occupe = false; fermer(); toast(RAISON_PAS_DISPONIBLE); };
      remplir(zone, h('span', { class: 'fa-unite-edition', dataset: { role: 'unite-edition' } }, champZone,
        h('span', { class: 'groupe-boutons' }, non, ok),
        h('small', { class: 'aide af-champ-aide', dataset: { role: 'aide-unite' } }, AIDE_UNITE_REFERENCE), erreur));
      async function enregistrer() {
        if (occupe || ok.disabled) return;
        const code = String(choisie ?? '').trim();
        if (!code) { montrer('Choisis l’unité dans la liste.'); return; }
        if (normaliserUnite(code) === normaliserUnite(modele.unite ?? '')) { fermer(); return; } // sans changement : aucun appel
        occupe = true; ok.disabled = true; non.disabled = true; montrer(null);
        const libere = () => { occupe = false; ok.disabled = false; non.disabled = false; };
        try {
          // Avant l'envoi : ce que touche le changement (lu à neuf), puis la confirmation.
          const r = await lireImpact(id);
          if (!vivant) return;
          if (r?.etat === 'definitif') { indisponible(); return; }
          if (r?.etat !== 'ok' || !impactLisible(r.impact)) { libere(); montrer(BULLE_IMPACT_NON_LU); return; }
          impactLu = r;
          if (Number(r.impact.ventes) > 0) { occupe = false; non.disabled = false; montrer(MESSAGE_UNITE_LIEE_VENTE); return; }
          const phrases = phrasesConfirmationUnite({ ancienne: motUnite(modele.unite), nouvelle: motUnite(code), impact: r.impact });
          const oui = await dialogue({
            titre: TITRE_CONFIRMATION_UNITE, classe: 'dialogue-confirmation-unite',
            contenu: h('div', { dataset: { role: 'confirmation-unite' } }, phrases.map((p) => h('p', {}, p))),
            boutons: [{ libelle: 'Annuler', valeur: false }, { libelle: BOUTON_CONFIRMATION_UNITE, valeur: true, style: 'principal' }],
          });
          if (!vivant) return;
          if (oui !== true) { libere(); return; }
          await changerUniteReference(id, code);
          if (!vivant) return;
          occupe = false; modele.unite = code;
          fermer();
          toast(`Unité de référence : ${motUnite(code)}.`);
          void chargerImpact(); // la date du changement : les liens validés avant sont marqués tout de suite
          annoncerArticlesModifies(); // la fiche (prix « au … ») et la liste se relisent
        } catch (e) {
          if (!vivant) return;
          libere();
          if (echecDefinitif(e)) { indisponible(); return; }
          montrer(messageEcriture(e));
        }
      }
      // La liste des unités de la base (C2) : un chargeur par fiche ; illisible : le champ texte d'avant (la base reste le juge).
      chargerUnites ??= chargeurUnitesBase();
      const [r, ri] = await Promise.all([chargerUnites(), lireImpact(id).catch(() => ({ etat: 'passager', impact: null }))]);
      if (!vivant || !ouverte) return;
      if (ri?.etat === 'definitif') { indisponible(); return; }
      if (ri?.etat === 'ok' && impactLisible(ri.impact)) { impactLu = ri; marquerLiee(); }
      const attributs = { 'aria-label': 'Unité de référence', dataset: { champ: 'unite-reference' }, onkeydown: touches };
      if (Array.isArray(r?.unites)) {
        const menu = menuUniteAchat({ valeur: modele.unite ?? '', unites: r.unites, surChoix: (v) => { choisie = v; if (!liee) montrer(null); }, attributs });
        choisie = menu.value; remplir(champZone, menu); menu.focus();
      } else {
        const repli = champUniteRepli({ valeur: modele.unite ?? '', surSaisie: (v) => { choisie = v; }, attributs });
        remplir(champZone, repli.champ, repli.info); repli.champ.focus();
      }
    }
    lecture();
    const s = { element: zone, lecture, enEdition: () => ouverte };
    slotsUnite.push(s);
    return zone;
  }

  /** Lien validé avant le dernier changement d'unité : le badge « Coefficient d’avant le changement d’unité » (sa bulle dit quoi faire). */
  function marqueAvantChangement(r) {
    const le = impactLu?.etat === 'ok' ? impactLu.impact?.unite_changee_le : null;
    if (!lienAvantChangementUnite(r.valideLe, le)) return null;
    return h('span', { class: 'fa-coef-avant' }, ' ', badgeAvecBulle(TEXTE_COEF_AVANT_CHANGEMENT, bulleCoefAvantChangement(le), { role: 'coef-avant-changement' }));
  }

  // ------------------------------------------------------------ C3-2b : le crayon du CONTENU de chaque article (colonne « Contenu » du tableau)
  /**
   * La cellule « Contenu » : « 1,59 m² ✎ » ; ✎ ouvre le champ sur place (le clic ne va jamais jusqu'à la ligne : l'article lu ne s'ouvre pas). Entrée sans changement : aucun envoi ;
   * un contenu changé : la confirmation (deux phrases), puis valider_rapprochement (mise à jour sur place du lien, journal) avec le coefficient de coefficientAEnvoyer ; la fiche se relit.
   */
  function celluleContenu(r) {
    const td = h('td', { class: 'montant fa-col-contenu', dataset: { role: 'cellule-contenu' } });
    const arret = (e) => e.stopPropagation();
    const lecture = () => {
      const crayon = h('button', { type: 'button', class: 'af-crayon', 'aria-label': `Changer le contenu : ${r.designation}`, title: 'Changer le contenu', disabled: crayonOuvert !== null,
        dataset: { action: 'modifier-contenu', membre: r.id }, onclick: (e) => { e.stopPropagation(); edition(); }, onkeydown: arret }, icone('pencil', { taille: 14 }));
      remplir(td, contenuContenu(r, modele.unite, crayon));
    };
    function edition() {
      if (crayonOuvert !== null) return;
      crayonOuvert = `contenu:${r.id}`; majCrayons(); rafraichirCrayonsContenu();
      const texteOrigine = texteContenu(r.coefficient);
      const champ = h('input', { type: 'text', class: 'champ champ-court fa-champ-contenu', inputmode: 'decimal', value: texteOrigine, autocomplete: 'off', 'aria-label': `Contenu : ${r.designation}`, dataset: { champ: 'contenu', membre: r.id } });
      const erreur = h('p', { class: 'erreur', role: 'alert', hidden: true, dataset: { erreur: 'contenu' } });
      let occupe = false;
      const fermer = () => { if (occupe) return; crayonOuvert = null; lecture(); majCrayons(); rafraichirCrayonsContenu(); finEdition(); };
      const montrer = (m) => { erreur.textContent = m ?? ''; erreur.hidden = !m; };
      const enregistrer = async () => {
        if (occupe) return;
        if (contenuInchange(r.coefficient, champ.value)) { fermer(); return; } // sans changement (comparé EN NOMBRE) : aucun appel
        const lu2 = lireContenuSaisi(champ.value);
        if (lu2.erreur) { montrer(lu2.erreur); champ.focus(); return; }
        const coefficient = coefficientAEnvoyer({ coefficientOrigine: r.coefficient, texteSaisi: champ.value }); // la même règle que la fenêtre « Groupe »
        if (coefficient === null) { montrer(lireContenuSaisi('').erreur); return; }
        occupe = true; champ.disabled = true; montrer(null);
        const libere = () => { occupe = false; champ.disabled = false; };
        try {
          const oui = await dialogue({
            titre: TITRE_CONFIRMATION_CONTENU, classe: 'dialogue-confirmation-contenu',
            contenu: h('div', { dataset: { role: 'confirmation-contenu' } }, PHRASES_CONFIRMATION_CONTENU.map((p) => h('p', {}, p))),
            boutons: [{ libelle: 'Annuler', valeur: false }, { libelle: BOUTON_CONFIRMATION_CONTENU, valeur: true, style: 'principal' }],
          });
          if (!vivant) return;
          if (oui !== true) { libere(); champ.focus(); return; }
          // Avant d'écrire : le lien relu (article interne, contenu, unité) doit être celui qu'on a vu, sinon rien n'est écrit et la fiche se relit.
          let relu;
          try { relu = await relireLien(r.id); } catch { if (!vivant) return; libere(); montrer(TEXTE_CONTENU_RELECTURE); champ.focus(); return; }
          if (!vivant) return;
          if (lienContenuChange(relu, { refId: id, coefficient: r.coefficient, unite: modele.unite })) { libere(); montrer(TEXTE_CONTENU_PERIME); annoncerArticlesModifies(); return; }
          await validerRapprochement(r.id, id, coefficient);
          if (!vivant) return;
          libere(); r.coefficient = coefficient;
          fermer();
          toast('Contenu enregistré.');
          annoncerArticlesModifies(); // la fiche (prix, écarts, surcoûts recalculés par la base) et la liste se relisent
        } catch (e) {
          if (!vivant) return;
          libere();
          montrer(messageEcriture(e)); champ.focus();
        }
      };
      champ.addEventListener('keydown', (e) => {
        e.stopPropagation(); // jamais jusqu'à la ligne (Entrée ouvrirait l'article lu)
        if (e.key === 'Escape') { e.preventDefault(); fermer(); }
        if (e.key === 'Enter' && !e.isComposing) { e.preventDefault(); void enregistrer(); }
      });
      remplir(td, h('span', { class: 'fa-champ-crayon fa-contenu-edition', onclick: arret }, h('span', { class: 'fa-contenu-champ' }, champ, modele.unite ? h('span', { class: 'aide' }, ` ${motUnite(modele.unite)}`) : null),
        h('span', { class: 'groupe-boutons' },
          h('button', { type: 'button', class: 'bouton bouton-secondaire bouton-petit', dataset: { action: 'annuler-contenu' }, onclick: fermer }, 'Annuler'),
          h('button', { type: 'button', class: 'bouton bouton-principal bouton-petit', dataset: { action: 'enregistrer-contenu' }, onclick: () => { void enregistrer(); } }, 'Enregistrer')),
        erreur));
      champ.focus(); champ.select();
    }
    lecture();
    cellulesContenu.push({ td, lecture, id: r.id });
    return td;
  }
  /** Les crayons « Contenu » des autres lignes se grisent pendant une saisie (un seul crayon ouvert à la fois). */
  function rafraichirCrayonsContenu() { for (const c of cellulesContenu) if (c.td.isConnected && crayonOuvert !== `contenu:${c.id}`) c.lecture(); }

  // ------------------------------------------------------------ la fiche
  /** L'unité des prix de la fiche : celle de l'article interne ; un article seul n'a que la sienne. */
  const uniteDuPrix = () => modele.unite ?? modele.membres[0]?.unite ?? '';
  /** La phrase de conclusion (dessin B2), ou « – ⓘ » avec sa raison. */
  function conclusion() {
    const c = modele.conclusion;
    if (c.manque) return h('p', { class: 'fa-conclusion', dataset: { role: 'conclusion', manque: '1' } }, valeurManquante(BULLES.conclusion, 'Conclusion'), ' Pas assez de données pour comparer.');
    const rangDe = (l) => modele.membres.find((m) => m.lettre === l)?.rang ?? 0;
    const prixU = prixAvecUnite(c.prix, uniteDuPrix(), { libelle: 'Prix' });
    const morceaux = c.egal
      ? ['Les fournisseurs sont au même prix (', prixU, ').']
      : [pastilleLettre(c.lettre, rangDe(c.lettre)), ' est le moins cher (', prixU, ').',
        ...(c.total ? [` Au même volume, tu paies ${c.partiel ? 'au moins ' : ''}≈ ${euros0(c.total)} de trop par an chez `, ...c.autres.flatMap((l, i) => [i > 0 ? ' et ' : '', pastilleLettre(l, rangDe(l))]), '.']
          : c.manqueSurcout ? [' Surcoût sur un an : ', valeurManquante(lu.surcouts === null ? BULLES.surcoutNonLu : BULLES.surcout, 'Surcoût sur un an'), '.'] : [])];
    return h('p', { class: 'fa-conclusion', role: 'status', 'aria-label': texteConclusion(c, modele.unite), dataset: { role: 'conclusion' } }, ...morceaux);
  }

  /** UN SEUL tableau de comparaison des fournisseurs (D8), celui de la fenêtre « Groupe » (tableau-groupe.js) : lettre et nom, désignation, dernier prix, écart, dépensé sur la période, en trop par an. Un clic sur une ligne ouvre l'article lu. */
  function blocComparaison() {
    const bloc = creerBlocRepliable({ ecran: ECRAN_FICHE_ARTICLE, cle: 'comparaison', titre: 'Comparaison des fournisseurs', ouvertParDefaut: true, role: 'bloc-comparaison', classe: 'ff-bloc' });
    const ouvrable = Boolean(poste?.ouvrirOnglet);
    /** Sous le nom : UNE pastille, l'état de l'article dans Prix et hausses (même règle, mêmes mots, mêmes couleurs : achatscommun/etat-articles.js) ; rien sans état (ce n'est pas une donnée manquante) ;
     *  « – ⓘ » seulement quand la lecture des hausses a échoué et qu'aucune négociation ne dit l'état. Pas encore lu : rien (la fiche est déjà affichée). */
    const pastilleDe = (r) => {
      if (!etats || !prixEtHaussesPossible()) return [];
      const e = etatLigne([r.id], etats.hausses ?? [], etats.negociations ?? []);
      if (e) return [h('span', { class: 'fa-etat' }, pastilleEtat(e))];
      if (etats.hausses === null) return [h('span', { class: 'fa-etat' }, h('span', { dataset: { role: 'etat-fournisseur-manquant' } }, valeurManquante(BULLES.etatIllisible, 'État')))];
      return [];
    };
    contenuCmp = () => {
      cellulesContenu = [];
      // C3-2b : deux prix dès qu'un contenu n'est pas 1 (« Prix payé » puis « Prix au … ») ; sinon une seule colonne « Dernier prix », comme avant. La colonne « Contenu » est toujours là.
      const deux = deuxPrix(modele.membres) ? libellePrixAu(modele.unite) : null;
      const info = iconeInfoComparaison(modele.unite, ouvrable, { avecEtats: prixEtHaussesPossible(), etatsNonLus: Boolean(etats) && etats.negociations === null, deux });
      // Le moins cher en premier (dessin B2), puis par prix croissant ; sans prix, à la fin (l'ordre des lettres reste celui de la dépense).
      const lignes = ordreComparaison(modele.membres).map((r) => {
        const ouvrir = () => ouvrirDansOnglet({ lu: r.id });
        return h('tr', { class: `ligne-liste${r.moinsCher ? ' fa-ligne-moins-cher' : ''}`, dataset: { membre: r.id, lettre: r.lettre, moinsCher: r.moinsCher ? '1' : '0' },
          ...(ouvrable ? { tabIndex: 0, 'aria-label': `Ouvrir l’article lu : ${r.designation}, ${r.fournisseur}`, onclick: surLigne(ouvrir), onkeydown: surLigne(ouvrir) } : {}) },
        h('td', {}, contenuFournisseur(r, pastilleDe(r))),
        h('td', {}, r.designation, marqueAvantChangement(r)),
        ...(deux ? [h('td', { class: 'montant' }, contenuPrixPaye(r, BULLES.prix)), celluleContenu(r), h('td', { class: 'montant' }, contenuPrix(r, BULLES.prix, uniteDuPrix(), { gras: true, libelle: deux }))]
          : [h('td', { class: 'montant' }, contenuPrix(r, BULLES.prix, uniteDuPrix())), celluleContenu(r)]),
        h('td', { class: 'montant' }, contenuEcart(r, BULLES.ecart)),
        h('td', { class: 'montant' }, contenuDepense(r, BULLES.depense)),
        h('td', { class: 'montant' }, contenuEnTrop(r, { lecture: BULLES.surcoutNonLu, manque: BULLES.surcout })));
      });
      bloc.element.dataset.etats = !prixEtHaussesPossible() ? 'absent' : etats ? 'lus' : 'attente'; // les tests attendent « lus » avant de contrôler l'absence de pastille
      return { info, corps: [
        tableauComparaison({ entete: enTeteComparaison({ deux, contenu: true }), corps: h('tbody', {}, lignes) }),
        h('p', { class: 'aide' }, ouvrable ? 'Un clic sur une ligne ouvre l’article lu du fournisseur.' : '')] };
    };
    bloc.mettre(contenuCmp());
    blocCmp = bloc;
    return bloc.element;
  }

  /**
   * La case « Surcoût / an » du Résumé (dessin B3) : le MÊME chiffre que la conclusion (un seul calcul, fiche-article-logique.js) ; quand la vue de calcul (047) a répondu, les DEUX montants comme la fenêtre
   * « Groupe » (au dernier prix, au prix moyen, le ⓘ avec la phrase grise), la ligne « Calcul : … », « Voir les achats → » et « Voir dans Prix et hausses ». Sinon la ligne d'un seul montant, comme avant.
   */
  function valeurSurcout() {
    const s = modele.resume.surcout;
    const unSeul = s.valeur > 0 ? `${s.partiel ? 'au moins ' : ''}≈ ${euros0(s.valeur)} au dernier prix` : euros0(0);
    const ids = modele.membres.map((m) => m.id);
    const { lignes: liste, horsDernier, horsMoyen } = calculsDuGroupe(lu.calculs instanceof Map ? lu.calculs : null, ids);
    if (!(lu.calculs instanceof Map) || liste.length === 0 || modele.bilan?.raison !== null) return h('span', { dataset: { role: 'surcout-valeur' } }, unSeul);
    const r = resumeGroupe(liste, horsDernier, horsMoyen, modele.lettres, new Set(ids));
    const premier = liste.find((x) => { const k = lireCalcul(x); return k && k.surcoutAn !== null && k.surcoutAnMoyen !== null; }) ?? liste[0];
    const info = boutonVoirCalcul({ contenu: [h('p', { class: 'cs-phrase', dataset: { role: 'phrase-grise' } }, phraseCalcul(premier))] });
    const detail = r.g.dernier?.detail ?? null;
    const nomGroupe = modele.nom;
    return h('div', { class: 'fa-surcout', dataset: { role: 'surcout-valeur', deux: '1' } },
      lignesDeuxMontants({ titre: s.partiel ? 'Au moins, sur un an au même volume :' : TITRE_DEUX_MONTANTS_GROUPE.replace('de l’article interne ', ''), montants: r.montants, mois: r.g.mois, raisons: r.raisons, suites: r.suites, info }),
      detail ? h('p', { class: 'aide', dataset: { role: 'calcul-ligne' } }, `Calcul : ${detail}`) : null,
      detailAchats({ resume: 'Voir les achats →', titre: `Détail du calcul · ${nomGroupe}`, calculs: liste, lettres: modele.lettres, groupe: true, libelle: nomGroupe, jour: fenetrePeriode().au,
        articles: new Map(modele.membres.map((m) => [m.id, m.designation])),
        charger: () => lireDetailSurcout(ids).then((ls) => ls.map((l) => {
          const id = String(l.article_fournisseur_id);
          const sansA = horsDernier.has(id), sansB = horsMoyen.has(id);
          return sansA || sansB ? { ...l, ...(sansA ? { ecart_unitaire: null, surcout_ligne: null } : {}), ...(sansB ? { ecart_unitaire_moyen: null, surcout_ligne_moyen: null } : {}) } : l;
        })) }),
      prixEtHaussesPossible() ? h('a', { class: 'fc-lien', href: lien('tableauachats/tableau'), dataset: { action: 'voir-prix-hausses' } }, 'Voir dans Prix et hausses →') : null);
  }

  function lignesResume() {
    const r = modele.resume;
    const manque = (bulle) => ({ valeur: '—', manque: bulle });
    const lecture = lu.lignes === null;
    const lettreRang = (l) => modele.membres.find((m) => m.lettre === l)?.rang ?? 0;
    return [
      // C3-2a : « Unité » devient « Unité de référence », avec son crayon (la même place que sous le titre).
      { cle: 'unite', libelle: 'Unité de référence', valeur: placeUnite('resume') },
      { cle: 'groupe', libelle: 'Article interne', valeur: h('span', { class: 'badge badge-succes' }, `Article interne · ${r.groupe} articles fournisseurs`) },
      { cle: 'prix-moyen', libelle: `Prix moyen ${periodeAchats()} mois`, ...(r.prixMoyen === null ? manque(lecture ? BULLES.surcoutNonLu : BULLES.moyen) : { valeur: prixAvecUnite(r.prixMoyen, uniteDuPrix(), { libelle: 'Prix moyen' }) }) },
      { cle: 'plus-bas', libelle: 'Plus bas', ...(r.plusBas ? { valeur: h('span', {}, prixAvecUnite(r.plusBas.prix, uniteDuPrix(), { libelle: 'Plus bas' }), ' ', pastilleLettre(r.plusBas.lettre, lettreRang(r.plusBas.lettre))) } : manque(lecture ? BULLES.surcoutNonLu : BULLES.depense)) },
      { cle: 'dernier', libelle: 'Dernier prix', ...(r.dernier ? { valeur: h('span', {}, prixAvecUnite(r.dernier.prix, uniteDuPrix(), { libelle: 'Dernier prix' }), ' ', pastilleLettre(r.dernier.lettre, lettreRang(r.dernier.lettre))) } : manque(lecture ? BULLES.surcoutNonLu : BULLES.depense)) },
      { cle: 'achete', libelle: libelleAchete(), ...(r.achete ? { valeur: h('span', {}, euros0(r.achete.montant), ' · ', h('span', { dataset: { role: 'quantite' } }, `${nombreFr(r.achete.quantite, 2)}${modele.unite ? ` ${modele.unite}` : ''}`)) } : manque(lecture ? BULLES.surcoutNonLu : BULLES.depense)) },
      { cle: 'surcout', libelle: 'Surcoût sur un an', ...(!r.surcout || r.surcout.valeur === null ? manque(lu.surcouts === null ? BULLES.surcoutNonLu : BULLES.surcout) : { valeur: valeurSurcout() }) },
    ];
  }

  function dessinerFiche() {
    courbe?.liberer();
    courbe = zoneCourbe({ surReessayer: () => { void charger(true); }, enEuro: true, sansTitre: true });
    courbe.chargement();
    // La courbe dans un bloc repliable (dessin B3) : comme les autres blocs de la fiche, ouvert au départ, l'état est gardé par la coque.
    const zonePremierDernier = lignePremierDernier(lu.lignes === null ? [] : premierDernier(modele.series, fenetrePeriode(), []), { nonLu: lu.lignes === null });
    const blocCourbe = creerBlocRepliable({ ecran: ECRAN_FICHE_ARTICLE, cle: 'courbe', titre: 'Évolution des prix', ouvertParDefaut: true, role: 'bloc-courbe', classe: 'ff-bloc fa-bloc-courbe' });
    blocCourbe.mettre({ info: iconeInfo(texteInfoCourbe(modele.unite), 'Évolution des prix'), corps: courbe.racine });
    slotsUnite = [];
    crayonOuvert = null; // un redessin ferme les crayons du nom et de l'unité (il n'arrive jamais pendant une saisie : voir appliquer)
    titreCourant = titreAvecCrayon();
    // Le bloc « Notes » (C3-2a) : créé une fois, gardé d'un redessin à l'autre (sa lecture et une saisie en cours ne se perdent pas).
    notesBloc ??= blocNotesArticle({ refId: id, surEtat: (e) => { etatNotes = e; majUnites(); }, surEdition: (ouvert) => { if (!ouvert) finEdition(); } });
    const fiche = creerFiche({
      lignes: lignesResume(),
      actionsLecture: [boutonGerer()],
      disposition: {
        ecran: ECRAN_FICHE_ARTICLE,
        groupes: [{ cle: 'resume', titre: 'Résumé et détails', lignes: ['unite', 'groupe', 'prix-moyen', 'plus-bas', 'dernier', 'achete', 'surcout'] }],
        entete: (barre) => h('header', { class: 'ff-tete' }, avatar(modele.nom),
          h('div', { class: 'ff-titre' }, titreCourant.element, h('p', { class: 'aide' }, 'Fiche de l’article · article interne'),
            h('p', { class: 'fa-unite-ligne', dataset: { role: 'unite-ligne' } }, h('span', { class: 'aide' }, 'Unité de référence : '), placeUnite('titre'))),
          h('div', { class: 'ff-actions' }, barre)),
        bandeau: h('div', { class: 'fa-haut' }, conclusion(), blocComparaison(), zonePremierDernier, notesBloc.element),
        gauche: [],
        droite: [blocCourbe.element],
      },
    });
    fiche.element.append(...[blocDecision([...modele.membres, ...modele.automatiques]), blocAchats()].filter(Boolean)); // pleine largeur, SOUS les deux colonnes
    remplir(corps, fiche.element);
    if (lu.lignes === null) courbe.erreur(); else courbe.dessiner([...modele.series, ...modele.seriesAutomatiques], []);
    nommer(modele.nom);
  }

  // ------------------------------------------------------------ 062 : la ligne « Nom court » de l'article fournisseur (seule ligne modifiable : la désignation, la référence et l'unité gardent leur cadenas)
  /** Lecture : la valeur ou « – ⓘ » ; « Modifier le nom court » ouvre le champ (24 caractères, compteur, aide, doublon dans le MÊME fournisseur) ; grisé avec sa raison si la base n'a pas la colonne. */
  function ligneNomCourt(m) {
    const dd = h('dd', { dataset: { role: 'nom-court-article' } });
    const ligneEl = h('div', { class: 'af-fiche-ligne', dataset: { ligne: 'nom-court' } }, h('dt', {}, 'Nom court'), dd);
    let dico = null;
    let enEdition = false;
    const raison = () => (dico?.supabase ? RAISON_NOM_COURT_SUPABASE : dico?.articlesAbsent ? RAISON_NOM_COURT_ABSENT : null);
    const fournisseurDe = (aid) => modele?.membres.find((x) => x.id === aid)?.fournisseurId ?? dico?.articleFournisseur?.get(aid) ?? null; // un article hors du groupe : son fournisseur est lu avec le dictionnaire
    function lecture() {
      enEdition = false;
      const pourquoi = raison();
      const crayon = h('button', { type: 'button', class: 'af-crayon', 'aria-label': 'Modifier le nom court', title: pourquoi ?? 'Modifier le nom court', disabled: Boolean(pourquoi), dataset: { action: 'modifier-nom-court' }, onclick: edition }, icone('pencil', { taille: 14 }));
      remplir(dd, m.nomCourt ? h('span', { class: 'af-valeur', dataset: { valeur: 'nom-court' } }, m.nomCourt) : valeurManquante(TEXTE_PAS_DE_NOM_COURT, 'Nom court'), crayon,
        pourquoi ? h('small', { class: 'aide af-champ-aide', dataset: { role: 'raison-nom-court' } }, pourquoi) : null);
    }
    function edition() {
      enEdition = true;
      const champ = h('input', { type: 'text', class: 'af-champ-fiche', value: m.nomCourt ?? '', placeholder: 'Sans nom court', maxLength: LIMITE_NOM_COURT_ARTICLE, 'aria-label': 'Nom court', autocomplete: 'off', spellcheck: false, dataset: { champ: 'nom-court' } });
      const compteur = h('span', { class: 'af-champ-compteur', 'aria-hidden': 'true', dataset: { role: 'compteur-nom-court' } });
      const avertissement = h('small', { class: 'af-champ-avertissement', role: 'status', hidden: true, dataset: { role: 'avertissement-nom-court' } });
      const erreur = h('p', { class: 'erreur', role: 'alert', hidden: true, dataset: { erreur: 'nom-court' } });
      const maj = () => {
        compteur.textContent = compteurNomCourt(champ.value, LIMITE_NOM_COURT_ARTICLE);
        const pris = nomCourtArticlePris(normaliserSaisieNomCourt(champ.value), m.id, m.fournisseurId, dico, fournisseurDe);
        avertissement.textContent = pris ? `Attention : ${AVERTISSEMENT_DOUBLON_ARTICLE.charAt(0).toLowerCase()}${AVERTISSEMENT_DOUBLON_ARTICLE.slice(1)}` : '';
        avertissement.hidden = !pris;
      };
      champ.addEventListener('input', maj); maj();
      let occupe = false;
      const enregistrer = async () => {
        if (occupe) return;
        const valeur = normaliserSaisieNomCourt(champ.value);
        if (valeur === (m.nomCourt ?? null)) { lecture(); return; }
        occupe = true; champ.disabled = true; erreur.hidden = true;
        try {
          await modifierNomCourtArticle(m.id, valeur);
          if (!vivant) return;
          m.nomCourt = valeur;
          void charger(true); // la fiche se relit : titres et tableaux montrent le nouveau nom
        } catch (e) {
          occupe = false; champ.disabled = false;
          erreur.textContent = e instanceof Error && e.message ? e.message : 'Le nom court n’a pas été enregistré. Réessaie dans un instant.'; erreur.hidden = false;
        }
      };
      champ.addEventListener('keydown', (e) => { if (e.key === 'Enter' && !e.isComposing) { e.preventDefault(); void enregistrer(); } if (e.key === 'Escape') lecture(); });
      remplir(dd, h('span', { class: 'af-champ-groupe' }, h('span', { class: 'af-champ-avec-compteur' }, champ, compteur),
        h('small', { class: 'aide af-champ-aide', dataset: { role: 'aide-nom-court' } }, AIDE_NOM_COURT), avertissement, erreur,
        h('span', { class: 'groupe-boutons' },
          h('button', { type: 'button', class: 'bouton bouton-secondaire', dataset: { action: 'annuler-nom-court' }, onclick: lecture }, 'Annuler'),
          h('button', { type: 'button', class: 'bouton bouton-principal', dataset: { action: 'enregistrer-nom-court' }, onclick: () => { void enregistrer(); } }, 'Enregistrer'))));
      champ.focus();
    }
    lecture();
    void dictionnaireNomsCourts().then((d) => { dico = d; if (vivant && !enEdition) lecture(); });
    return ligneEl;
  }

  // ------------------------------------------------------------ l'article lu et l'article seul
  /** 040 : une ligne par refus en cours (quel rapprochement, par qui, quand) et le bouton qui autorise l'IA à le reproposer (absent sur la base Supabase). */
  function blocRefus(m) {
    if (!lu.refus.length) return null;
    const contexte = { moi: lu.moi, membres: null, references: lu.references };
    return h('div', { class: 'dg-refus fa-refus', dataset: { role: 'refus-article' } }, lu.refus.map((r) => {
      const message = h('span', { class: 'erreur', role: 'alert', hidden: true });
      const bouton = lu.baseSupabase ? null : h('button', { type: 'button', class: 'bouton bouton-secondaire bouton-petit', dataset: { action: 'oublier-refus' }, 'aria-label': `${LIBELLE_OUBLIER_REFUS} : ${ligneRefus(r, contexte)}`,
        onclick: async () => {
          if (bouton.disabled) return;
          bouton.disabled = true; message.hidden = true;
          try {
            await oublierRefus(m.id, r.article_reference_id);
            toast(TEXTE_REFUS_OUBLIE, { duree: 6000 });
            annoncerArticlesModifies(); // cette fiche et la liste se relisent
          } catch (e) { bouton.disabled = false; message.hidden = false; message.textContent = messageErreur(e); }
        } }, LIBELLE_OUBLIER_REFUS);
      return h('p', { class: 'dg-refus-ligne', dataset: { refus: r.article_reference_id } }, h('span', { class: 'aide' }, ligneRefus(r, contexte)), bouton, message);
    }));
  }

  /** Les lignes de prix du résumé (mêmes libellés et formats que la fiche de l'article interne, sans pastille : un seul article). */
  function lignesPrix(m, c) {
    const nonLu = lu.lignes === null;
    const melange = c.unitesMelangees;
    const manque = (bulle, libelle) => valeurManquante(nonLu ? BULLES.achatsNonLus : bulle, libelle);
    const l = (cle, libelle, valeur, role = null) => h('div', { class: 'af-fiche-ligne', dataset: { ligne: cle } }, h('dt', {}, libelle), h('dd', {}, h('span', { class: 'af-valeur', dataset: role ? { role } : {} }, valeur)));
    const moyen = `Prix moyen ${periodeAchats()} mois`;
    const quantite = (q) => (q === null ? valeurManquante(BULLE_UNITES_MELANGEES, 'Quantité achetée') : h('span', { dataset: { role: 'quantite' } }, `${nombreFr(q, 2)}${c.unite ? ` ${c.unite}` : ''}`));
    return [
      l('prix-moyen', moyen, !nonLu && c.prixMoyen !== null ? prixAvecUnite(c.prixMoyen, c.unite, { libelle: moyen }) : manque(melange ? BULLE_UNITES_MELANGEES : BULLES.moyen, moyen)),
      l('plus-bas', 'Plus bas', !nonLu && c.plusBas !== null ? prixAvecUnite(c.plusBas, c.unite, { libelle: 'Plus bas' }) : manque(melange ? BULLE_UNITES_MELANGEES : BULLES.depense, 'Plus bas')),
      l('dernier', 'Dernier prix', !nonLu && c.dernier ? h('span', {}, prixAvecUnite(c.dernier.prix, c.unite, { libelle: 'Dernier prix' }), ` · le ${dateFr(c.dernier.date)}`) : manque(melange ? BULLE_UNITES_MELANGEES : lu.lignes?.some((x) => x.article_fournisseur_id === m.id) ? BULLES.depense : BULLES.prix, 'Dernier prix'), 'dernier-prix-lu'),
      l('achete', libelleAchete(), !nonLu && c.achete ? h('span', {}, euros0(c.achete.montant), ' · ', quantite(c.achete.quantite)) : manque(BULLES.depense, libelleAchete())),
    ];
  }

  function dessinerLu() {
    const seul = mode === 'seul';
    const m = modele.membres.find((x) => x.id === (seul ? lu.x.article.id : articleId));
    courbe?.liberer();
    courbe = null;
    if (!m) { remplir(corps, h('div', { class: 'etat-vide carte-section', role: 'status', dataset: { etat: 'vide', role: 'lu-introuvable' } }, h('p', {}, TEXTE_LU_INTROUVABLE))); nommer(modele.nom); return; }
    const lignesLu = lignesDeLu(lu.lignes ?? [], m.id);
    const total = totalQuantites(lignesLu);
    const chiffres = modeleLu({ lignes: lu.lignes ?? [], article: m, fenetre: fenetrePeriode() });
    const cadenas = (cle, libelle) => bulleCadenas(BULLES.referenceLue, libelle, cle);
    // Chaque champ dit lui-même ce qui manque (« Référence non lue », « Désignation non lue », « Unité non lue »).
    const NON_LU = { designation: 'Désignation non lue sur la facture.', reference: 'Référence non lue sur la facture.', unite: 'Unité non lue sur la facture.' };
    const ligne = (cle, libelle, valeur, cad = false) => h('div', { class: 'af-fiche-ligne', dataset: { ligne: cle } }, h('dt', {}, libelle),
      h('dd', { class: cad ? 'af-avec-cadenas' : null }, valeur === null || valeur === '' ? valeurManquante(NON_LU[cle] ?? `${libelle} non lu sur la facture.`, libelle) : h('span', { class: 'af-valeur' }, valeur), cad ? cadenas(cle, libelle) : null));
    const villes = lu.lignes === null ? null : (villesParArticle(lu.lignes)[m.id] ?? []);
    const resume = creerBlocRepliable({ ecran: ECRAN_ARTICLE_LU, cle: 'resume', titre: 'Résumé et détails', ouvertParDefaut: true, role: 'bloc-resume-lu', classe: 'ff-bloc' });
    resume.mettre({ corps: h('dl', { class: 'af-fiche-dl' },
      ligne('designation', 'Désignation', m.designation, true), ligneNomCourt(m), ligne('reference', 'Référence', m.reference, true), ligne('unite', 'Unité', m.unite, true),
      ligne('fournisseur', 'Fournisseur', h('span', { class: 'fa-fournisseur' }, pastilleLettre(m.lettre, m.rang), h('span', { title: m.fournisseurAffiche !== m.fournisseur ? m.fournisseur : null }, m.fournisseurAffiche ?? m.fournisseur))),
      ligne('article-interne', 'Article interne', seul ? valeurManquante(BULLE_PAS_RAPPROCHE, 'Article interne') : `${modele.nom} · ${texteContenu(m.coefficient) ? `contient ${texteContenu(m.coefficient)}${modele.unite ? ` ${motUnite(modele.unite)}` : ''}` : 'contenu inconnu'}`),
      seul ? ligne('villes', 'Villes d’achat', villes?.length ? villes.join(', ') : valeurManquante(villes === null ? BULLES.achatsNonLus : BULLE_SANS_VILLE, 'Villes d’achat')) : null,
      lignesPrix(m, chiffres)) });
    courbe = zoneCourbe({ surReessayer: () => { void charger(true); }, enEuro: true, sansTitre: true });
    courbe.chargement();
    const blocCourbe = creerBlocRepliable({ ecran: ECRAN_ARTICLE_LU, cle: 'courbe', titre: 'Évolution des prix', ouvertParDefaut: true, role: 'bloc-courbe', classe: 'ff-bloc fa-bloc-courbe' });
    const melange = lu.lignes !== null && chiffres.unitesMelangees; // des unités différentes : ni courbe ni « Premier → dernier prix », « – ⓘ »
    const sansPrix = (role) => h('p', { class: role === 'premier-dernier' ? 'aide fa-premier-dernier' : 'aide', dataset: { role } }, role === 'premier-dernier' ? h('b', {}, 'Premier → dernier prix : ') : null, valeurManquante(BULLE_UNITES_MELANGEES, role === 'premier-dernier' ? 'Premier et dernier prix' : 'Évolution des prix'));
    blocCourbe.mettre({ info: iconeInfo(texteInfoCourbeArticle(chiffres.unite), 'Évolution des prix'), corps: melange ? sansPrix('courbe-unites-melangees') : courbe.racine });
    const zonePremierDernier = !seul ? null : melange ? sansPrix('premier-dernier') : lignePremierDernier(lu.lignes === null ? [] : premierDernier(chiffres.series, fenetrePeriode(), []), { nonLu: lu.lignes === null });
    const ouvrable = sousOngletsPossibles();
    const factures = creerBlocRepliable({ ecran: ECRAN_ARTICLE_LU, cle: 'factures', titre: 'Factures où il apparaît', ouvertParDefaut: true, role: 'bloc-factures-lu', classe: 'ff-bloc' });
    const infoFactures = iconeInfo(`Les achats de cet article sur les factures acceptées, du plus récent au plus ancien.${ouvrable ? ' Un clic ouvre la facture dans un sous-onglet.' : ''}`, 'Factures où il apparaît');
    if (lu.lignes === null) {
      factures.mettre({ info: infoFactures, resume: valeurManquante(BULLES.achatsNonLus, 'Factures'), corps: h('p', { class: 'aide', role: 'status', dataset: { role: 'achats-non-lus' } }, 'Les achats n’ont pas pu être lus. ',
        h('button', { type: 'button', class: 'bouton bouton-secondaire bouton-petit', dataset: { action: 'reessayer' }, onclick: () => { void charger(true); } }, 'Réessayer')) });
    } else if (lignesLu.length === 0) {
      factures.mettre({ info: infoFactures, resume: valeurManquante(BULLES.depense, 'Factures'), corps: h('p', { class: 'aide', dataset: { role: 'aucune-facture-lu' } }, valeurManquante(BULLES.depense, 'Factures'), ' Aucun achat de cet article.') });
    } else {
      const surFacture = (l) => { if (!l.facture) return null; return () => { try { poste.ouvrirOnglet(seul ? posteDeArticleSeul(m.id, modele.nom, { facture: l.facture }) : posteDeArticle(id, modele.nom, { facture: l.facture })); } catch (e) { console.warn('Article fournisseur : facture non ouverte', e?.message); } }; };
      factures.mettre({ info: infoFactures, resume: String(lignesLu.length), corps: [
        h('div', { class: 'zone-tableau' }, h('table', { class: 'tableau fa-table', dataset: { role: 'factures-lu' } },
          h('thead', {}, h('tr', {}, h('th', { scope: 'col' }, 'N°'), h('th', { scope: 'col' }, 'Date'), h('th', { scope: 'col', class: 'montant' }, 'Qté'), h('th', { scope: 'col' }, 'Chantier'), h('th', { scope: 'col', class: 'montant' }, 'Prix HT'))),
          h('tbody', {}, lignesLu.map((l) => {
            const ouvrir = ouvrable ? surFacture(l) : null;
            return h('tr', { class: 'ligne-liste', dataset: { ligne: l.id, facture: l.facture ?? '' }, ...(ouvrir ? { tabIndex: 0, 'aria-label': `Ouvrir la facture ${l.numero || ''}`.trim(), onclick: surLigne(ouvrir), onkeydown: surLigne(ouvrir) } : {}) },
              h('td', {}, l.numero || valeurManquante('Numéro non lu sur la facture.', 'Numéro')),
              h('td', {}, dateFr(l.date)),
              h('td', { class: 'montant' }, l.quantite > 0 ? `${nombreFr(l.quantite, 3)}${l.unite ? ` ${l.unite}` : ''}` : valeurManquante(BULLES.quantite, 'Quantité')),
              h('td', { dataset: { role: 'chantier-ligne' } }, l.chantier || valeurManquante(BULLES.chantier, 'Chantier')),
              h('td', { class: 'montant' }, l.prix === null ? valeurManquante(BULLES.prixSansQuantite, 'Prix') : prixAvecUnite(l.prix, l.unite, { libelle: 'Prix' })));
          })))),
        total ? h('p', { class: 'aide', dataset: { role: 'total-quantites' } }, `${nombreFr(total.total, 3)}${total.unite ? ` ${total.unite}` : ''} en tout.`) : null] });
    }
    const fiche = creerFiche({
      lignes: [],
      disposition: {
        ecran: ECRAN_ARTICLE_LU, groupes: [],
        entete: () => h('header', { class: 'ff-tete' }, avatar(`${m.lettre} ${m.designation}`),
          h('div', { class: 'ff-titre' }, h('h2', { tabIndex: -1, dataset: { role: 'fiche-titre' } }, pastilleLettre(m.lettre, m.rang), ' ', m.designation), h('p', { class: 'aide' }, `Article fournisseur sur les factures de ${m.fournisseurAffiche ?? m.fournisseur}`)), // l'en-tête garde la VRAIE désignation (nom court en dessous, dans la fiche)
          h('div', { class: 'ff-actions' })),
        bandeau: seul ? blocRefus(m) : null, gauche: [resume.element], droite: [blocCourbe.element, zonePremierDernier],
      },
    });
    fiche.element.append(...[blocDecision([m]), factures.element].filter(Boolean)); // pleine largeur, SOUS les deux colonnes
    remplir(corps, fiche.element);
    if (lu.lignes === null) courbe.erreur(); else if (!melange) courbe.dessiner(chiffres.series, []);
    if (seul) nommer(modele.nom);
    else nommer(modele.nom, titreSousLu(m.lettre, m.designationAffichee ?? m.designation)); // le titre de l'onglet montre le nom court (jamais l'adresse de l'onglet)
  }

  function dessiner() {
    if (!vivant) return;
    if (etat !== 'ok') crayonOuvert = null; // C3-2a (relecture Fable, point 9) : la fiche n'est plus là, aucun crayon ne reste « ouvert »
    if (etat === 'chargement') { remplir(corps, h('div', { class: 'chargement-bloc', role: 'status', dataset: { etat: 'chargement' } }, h('span', { class: 'rond-chargement' }), h('span', { class: 'aide' }, etatAcces === 'chargement' ? TEXTE_CHARGEMENT : TEXTE_CHARGEMENT_FICHE))); return; }
    if (etat === 'acces') {
      remplir(corps, h('section', { class: 'carte-section', role: 'alert', dataset: { role: 'achats-etat', etat: etatAcces } }, h('p', { class: 'mon-espace-erreur' }, texteAcces(etatAcces)),
        h('button', { type: 'button', class: 'bouton bouton-secondaire', dataset: { action: 'reessayer' }, onclick: () => { void charger(false); } }, icone('refresh-cw', { taille: 16 }), 'Réessayer')));
      return;
    }
    if (etat === 'erreur') {
      remplir(corps, h('div', { class: 'etat-vide carte-section', role: 'alert', dataset: { etat: 'erreur' } }, h('p', { class: 'mon-espace-erreur' }, icone('triangle-alert', { taille: 18 }), TEXTE_LECTURE_FICHE_IMPOSSIBLE),
        h('button', { type: 'button', class: 'bouton bouton-secondaire', dataset: { action: 'reessayer' }, onclick: () => { void charger(false); } }, icone('refresh-cw', { taille: 16 }), 'Réessayer')));
      return;
    }
    if (etat === 'introuvable') {
      remplir(corps, h('div', { class: 'etat-vide carte-section', role: 'status', dataset: { etat: 'vide', role: 'article-introuvable' } }, h('p', {}, mode === 'seul' ? TEXTE_SEUL_INTROUVABLE : TEXTE_ARTICLE_INTROUVABLE),
        h('a', { class: 'fc-lien', href: lien(ROUTE_LISTE), dataset: { action: 'vers-liste' } }, 'Voir tous les articles →')));
      return;
    }
    if (mode === 'fiche') dessinerFiche(); else dessinerLu();
  }

  // PERF1 · P1 : avec un instantané, la fiche de la visite d'avant s'affiche tout de suite (aucun rond) ; elle est relue en arrière-plan.
  if (instantane?.valeur?.lu) {
    lu = instantane.valeur.lu; etats = instantane.valeur.etats ?? null; luA = instantane.quand; epoqueLecture = memoire.epoque(); etatAcces = 'connecte';
    appliquer(false);
    void charger(true);
  } else {
    dessiner();
    void charger(false);
  }
  // Rang 4 : le sous-onglet « Rapprochement » (ou la liste) a écrit : la fiche se relit en silence (son compteur d'articles reliés change).
  const arretModifies = surArticlesModifies(() => { if (vivant) void charger(true); });
  return () => { vivant = false; arretModifies(); courbe?.liberer(); notesBloc?.arreter(); };
}

/** Le sous-onglet fixe « Fiche de l'article » (route achatsarticles/article/<id>). */
export const rendreFicheArticle = (conteneur, { refId, poste = null, chargerDonnees, lireEtats } = {}) => monter(conteneur, { refId, poste, mode: 'fiche', chargerDonnees, lireEtats });
/** Le sous-onglet d'un article lu (route achatsarticles/lu/<article interne>/<article du fournisseur>). */
export const rendreArticleLu = (conteneur, { refId, articleId, poste = null, chargerDonnees } = {}) => monter(conteneur, { refId, articleId: String(articleId), poste, mode: 'lu', chargerDonnees });
/** L'onglet d'un article seul, jamais rapproché (route achatsarticles/seul/<article du fournisseur>). */
export const rendreArticleSeul = (conteneur, { articleId, poste = null, chargerDonnees } = {}) => monter(conteneur, { refId: articleId, articleId: String(articleId), poste, mode: 'seul', chargerDonnees });
