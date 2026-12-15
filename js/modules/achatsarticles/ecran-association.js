// Fenêtre unique « Association » de l'écran Articles : vérifier une suggestion de l'IA, créer une association à partir d'articles cochés, ou modifier une association validée.
// Une association relie au moins DEUX articles de fournisseurs ; elle porte un article interne, nommé librement. Une ligne par article : case cochée à l'ouverture,
// fournisseur, ville(s) d'achat, référence exacte, désignation, dernier prix et contenu (propre à la ligne ; C3-2b : le champ « Contenu » remplace le « Coef. », le coefficient
// envoyé est 1 ÷ contenu, ou le coefficient d'origine EXACT si le contenu n'a pas été touché : contenu.js).
//
// Deux boutons seulement : « Annuler » et « Enregistrer ». « Enregistrer » écrit dans un ordre unique : (a) renomme l'article interne (ou le crée), (b) valide chaque article coché
// (un appel par article, ceux qui ne changent pas ne sont pas renvoyés), (c) EN DERNIER fait sortir les articles liés décochés : un lien validé est dissocié, une suggestion de l'IA est refusée
// (l'écran affiche ensuite un bandeau de 8 secondes ; aucun texte de la fenêtre n'en parle, règle de Jérôme du 29/11/2026). Association de 2 : décocher un ou deux articles la défait ; alors (a) et (b) sont sautés (on ne valide jamais ce qui va être dissocié).
//
// NE PAS ÉCRASER LE TRAVAIL D'UN COLLÈGUE : la liste est relue à l'ouverture et juste avant chaque écriture ; si un article n'est plus celui que la personne a vu, rien n'est envoyé.
// Panne en route : la fenêtre reste ouverte, ce qui est écrit le reste et n'est jamais renvoyé. Entrée n'envoie jamais rien (seuls les boutons agissent).
//
// D16 (30/11/2026), refait le 06/12/2026 (décision de Jérôme, Q3) : la fenêtre s'appelle « Groupe : <article interne> » (« Article : <désignation> » pour un article seul) ; elle reprend la présentation de la
// fiche d'un article : UN tableau de comparaison (tableau-groupe.js : lettre A, B, C, « Le moins cher », dernier prix, écart rouge dès 5 %, dépensé, en trop par an, plus la case « Garder » et le « Contenu »)
// puis la courbe des prix EN EUROS à l'unité (achatscommun/courbe-groupe.js), dans un bloc qui se replie. Les calculs sont ceux de la fiche (comparaison-groupe-logique.js, association.js).
// Chaque article a sa couleur et sa lettre (ordre : dépense sur la période de l'espace, 12 ou 24 mois, du plus gros au plus petit).
// Décocher un article retire tout de suite sa courbe et recalcule le moins cher et l'écart (rien n'est enregistré pour autant). Les prix se lisent à l'ouverture, avec les villes (une seule lecture).
//
// La fenêtre est construite UNE fois ; `actualiser()` met à jour les textes, les états grisés et les libellés sans refaire les champs (le focus ne saute jamais).
import { h, icone, iconeInfo, dialogue, toast, valeurManquante } from '../../os/ui.js';
import { phraseBulle } from '../achatscommun/donnee-manquante.js';
import {
  confirmationPrete, LIBELLE_OUBLIER_REFUS, ligneRefus, TEXTE_REFUS_OUBLIE, executerEnSerie, prixRamene, verifierCoefficient, memeNom, messageErreur, nomPropre, normaliserUnite, TEXTE_NOM_DEJA_PRIS,
  verifierNomReferenceGroupe, verifierNouvelleReference, pourcentFr, coefficientFr,
} from './logique.js';
import { articlesChanges, messageArticlesChanges, messageRegroupementInterrompu, relectureApresEchec, TEXTE_RELECTURE_IMPOSSIBLE } from './selection.js';
import {
  bandeEcartForte, bilanSurcoutGroupe, calculsDuGroupe, comparerPrix, effetsDesCases, estLienValide, phraseEnregistrement, RAISONS_GROUPE, RAISONS_MANQUE_GROUPE, LIBELLE_SURCOUT_GROUPE, BULLE_SURCOUT_GROUPE_NON_LU, estMembre, etatAssociation, texteComparaison, texteResultatEnregistrement, messageFinal, nomPropose, renommerSiBesoin, saisiesDepart, planEnregistrement,
  resumeDejaFait, texteConfirmationEnregistrement, estSansEquivalentDefait, BOUTON_SANS_EQUIVALENT_DEFAIT, TEXTE_PRIX_VILLES_INDISPONIBLES, TEXTE_AJOUT_A_ASSOCIATION_VALIDEE, TEXTE_CORRECTION_PRIX, TEXTE_CORRECTION_PRIX_PLURIEL,
  TEXTE_REFERENCE_ENREGISTREE_RELECTURE, TEXTE_RIEN_A_ENREGISTRER, texteReferenceExistante, uniteDeCreation, champUniteCreation,
} from './association.js';
import { ecritValides } from './relecture.js';
import { chargeurUnitesBase, champUniteRepli, menuUniteAchat } from '../achatscommun/menu-unite.js';
import { codeDansListe, libelleUniteMenu } from '../achatscommun/unite-achat.js';
import { villesParArticle } from './association.js';
import { blocNotesArticle } from './notes-article.js';
import { MESSAGE_UNITE_CHANGEE_FENETRE, lienAvantChangementUnite, texteRevalider, uniteReferenceChangee } from './fiche-crayons-logique.js';
import { lireImpactUnite } from './donnees.js';
import { premierDernier } from './comparaison-groupe-logique.js';
import { chiffresPrix, fenetrePeriode, seriesGroupe, lettreArticle } from '../achatscommun/courbe-prix.js';
import { BULLES_CHIFFRES, varCouleur, zoneCourbe } from '../achatscommun/courbe-groupe.js';
import { BULLES_FICHE_ARTICLE as BULLES_TABLEAU } from './fiche-article-logique.js';
import { creerBlocRepliable } from '../../os/bloc-repliable.js';
import { lignePremierDernier, texteInfoCourbe, contenuDepense, contenuEcart, contenuEnTrop, contenuFournisseur, contenuPrix, contenuPrixPaye, ecartDe, enTeteComparaison, enTropDe, iconeInfoComparaison, tableauComparaison } from './tableau-groupe.js';
import { TEXTE_CONTENU_INVALIDE, coefficientDepuisContenu, libellePrixAu, lireContenuSaisi, texteContenu } from './contenu.js';
import { periodeAchats } from '../achatscommun/periode.js';
import { lettresDuGroupe } from '../achatscommun/lettres.js';
import { RAISONS_SURCOUT, lireCalcul, moisLibelle, phraseCalcul } from '../achatscommun/calcul-surcout.js';
import { resumeGroupe as resumeDuGroupe } from './surcout-groupe.js';
import { TEXTE_VOIR_CALCUL, TITRE_DEUX_MONTANTS_GROUPE, detailAchats, lignesDeuxMontants } from '../achatscommun/calcul-surcout-vue.js';

let compteur = 0;
export const TEXTE_COURBE_SANS_COEF = 'Courbe masquée : contenu manquant';
export const TEXTE_ECART_DECOCHE = 'Article fournisseur décoché : il ne compte pas dans la comparaison.';
export const TEXTE_EN_TROP_SANS_ACHAT = 'Pas d’achat : pas de surcoût calculable.';
export const TEXTE_EN_TROP_APRES_ENREGISTRER = 'Se calculera après « Enregistrer » : l’article interne n’est pas encore enregistré tel quel.';
/** D12 (rang 4 des onglets) : les textes ajoutés au corps PARTAGÉ (fenêtre « Association » ET sous-onglet « Rapprochement » : une seule copie, cohérence entre écrans). Exemples chiffrés à 100 €. */
export const TITRE_RANGER_DANS = 'Ranger dans';
export const TEXTE_CONSEQUENCE = 'Une fois groupés, tu verras qui est le moins cher et ce que ça coûte par an.';
export const texteAlerteEcart = (pourcent) => `Écart de ${pourcentFr(pourcent)} : vérifie que c’est le même produit et la même quantité par unité avant d’enregistrer.`;
export const LIBELLE_ECART_ELEVE = 'écart élevé';
export const BULLE_ECART_MANQUE = 'Il faut au moins deux articles cochés avec un prix et un contenu pour comparer. Exemple : 100 € et 108 € donnent un écart de 8 %.';
export const BULLE_FOURNISSEURS_MANQUE = 'Aucun article n’est coché : coche au moins un article pour voir son fournisseur.';
/** Attente avant le second essai d'une lecture de l'ouverture (relecture de la liste, villes d'achat). */
export const ATTENTE_NOUVEL_ESSAI_MS = 1500;

/**
 * @param {object} o
 *  depart      : articles de la fenêtre à l'ouverture (membres de l'association et, au besoin, articles libres cochés) ;
 *  reference   : l'article interne de l'association ; null = création (nom à saisir) ;
 *  occupees    : identifiants des articles internes qui ont déjà des articles (un nouveau nom ne peut pas être l'un d'eux) ;
 *  nbArticlesDe(refId) : nombre d'articles reliés à cet article interne, lu dans la liste À JOUR (A45 : `occupees` est la photo de l'ouverture) ;
 *  references  : tous les articles internes ;
 *  relire(ids) : relit la liste sur le serveur et renvoie ces articles dans leur état du moment (lève une erreur si la lecture échoue) ;
 *  lireVilles(ids), renommer(id, nom),
 *  lirePrix(ids) -> lignes d'achat de v_td_prix_lignes (D16 : la courbe et les chiffres ; les villes en sont tirées, une seule lecture ; absent = lireVilles seul, sans courbe ni chiffres) ;
 *  chargerEcharts : remplace le chargement d'ECharts dans les tests ; creerReference(nom, unite) -> id, relireReferences() -> références, valider(id, refId, coefficient) ;
 *  sortir(sortants, apres) : fait sortir les articles (dissocier / refuser) puis ferme ; renvoie un message si une sortie a échoué (la fenêtre reste ouverte) ;
 *  surFerme()  : la fenêtre est fermée sans tout enregistrer ; surTermine(message, ids, ecrit, suite) : tout est enregistré (`ecrit` = ce que le serveur a confirmé, relecture.js ; `suite` = { referenceId, nom } de l'article interne écrit) ;
 *  refus       : 040, les refus en cours ({ parArticle, moi, membres, references }, voir pastilleRefus de selection.js) ; null = aucun ;
 *  oublierRefus(articleId, referenceId) : 040, « Autoriser l’IA à le reproposer » (agit tout de suite, sans attendre « Enregistrer ») ; null = pas de bouton (base Supabase) ;
 *  lireSurcouts(ids) : C9, Map id → ligne de v_hausses_cartes (le surcoût calculé par la base), lue APRÈS les prix ; absent ou en échec : la ligne du surcoût dit
 *                      « pas assez de données pour le calculer » (C12, cas G4 : on ne cache jamais une ligne) ;
 *  lireCalculs(ids) : C12, Map id → ligne de v_hausses_calcul_surcout (047), lue APRÈS le surcoût ; absente ou en échec : pas de ⓘ ;
 *  lireDetail(ids) : C12, les achats de v_hausses_surcout_lignes, lus au clic sur « Voir les achats → » seulement.
 *  mode        : 'fenetre' (défaut : la fenêtre « Association ») ou 'onglet' (le sous-onglet « Rapprochement » : même corps, monté dans une page, voir `monterAssociation`) ;
 *  libelleEnregistrer : le texte du bouton « Enregistrer » au repos (défaut « Enregistrer ») ; titreCorps : titre de l'en-tête du sous-onglet ;
 *  obtenirUnites : C2, chargeur de la liste des unités de la base (creerChargeurUnites, achatscommun/menu-unite.js), créé une fois par ouverture de l'écran ; absent = un chargeur neuf ;
 *  bloque()    : (sous-onglet) vrai tant qu'un AUTRE geste de l'onglet écrit (« Refuser la suggestion ») : « Enregistrer » et « Annuler » sont alors grisés et ne font rien ; surEtat() : appelé à chaque mise à jour de l'écran (le bouton « Refuser » suit).
 * @returns {{ fermer: () => void }}
 */
function construireAssociation({ depart, reference, occupees, nbArticlesDe, references, relire, lireVilles, lirePrix, chargerEcharts, renommer, creerReference, relireReferences, valider, sortir, surFerme, surTermine,
  refus = null, oublierRefus = null, lireSurcouts = null, lireCalculs = null, lireDetail = null, mode = 'fenetre', libelleEnregistrer = 'Enregistrer', bloque = () => false, surEtat = null, raisonIA = undefined, obtenirUnites = null, lireImpact = lireImpactUnite }) {
  const enOnglet = mode === 'onglet';
  const uid = `assoc${compteur += 1}`;
  const photo = depart; // la fenêtre travaille sur CETTE photo (la liste derrière peut se relire)
  const ids = photo.map((x) => x.article.id);
  let vus = photo;
  let refs = references;
  let idCree = null;
  let nom = reference?.nom ?? nomPropose(photo);
  let nomEnregistre = reference?.nom ?? '';
  let nomRefuse = null;
  const depuisCreation = uniteDeCreation(photo);
  // C2 : la liste des unités de la base (undefined : en cours de lecture ; null : illisible, repli sur le champ texte ; sinon la liste). Déjà lue par l'écran le plus souvent.
  const chargerUnites = obtenirUnites ?? chargeurUnitesBase();
  let unitesListe = chargerUnites.deja?.()?.unites;
  // L'unité qui partira à la création : un CODE de la liste (menu, ou unité commune connue), ou le texte tapé (repli) ; '' = rien de choisi.
  let unite = champUniteCreation(depuisCreation, unitesListe).valeur;
  // A44 : unité de l'article interne à l'ouverture (celle de l'article interne, sinon celle d'un article interne existant du même nom, sinon le champ « Unité »),
  // pour pré-remplir « Coef. » à 1 quand l'article du fournisseur a la même unité. Calculée UNE fois : le pré-remplissage ne suit pas les choix.
  // C2 : une unité lue hors de la liste ne pré-remplit plus rien (rien n'est choisi) ; liste illisible : l'unité lue, comme avant. Liste encore en lecture : recalculée
  // à son arrivée (recevoirUnites), pour que le pré-remplissage soit le même, liste déjà lue ou pas (relecture Fable de la PR 1150).
  const calculerUniteOuverture = () => reference?.unite_reference ?? (reference ? '' : verifierNouvelleReference(nom, depuisCreation.unite, refs)?.existante?.unite_reference)
    ?? (Array.isArray(unitesListe) ? codeDansListe(depuisCreation.unite, unitesListe) : depuisCreation.unite);
  let uniteOuverture = calculerUniteOuverture();
  let saisies = saisiesDepart(photo, uniteOuverture, reference?.id ?? null);
  let faits = [];
  let valides = []; // A45 : articles validés pendant cette ouverture, avec leur coefficient ({ id, coefficient }), pour que l'écran montre tout de suite l'état confirmé
  let dejaRapproches = false; // A45 : à l'ouverture, la liste relue montre ces articles déjà rapprochés ensemble (fenêtre ouverte depuis une liste périmée)
  const articlesDe = (id) => (nbArticlesDe ? nbArticlesDe(id) : occupees.includes(id) ? 1 : 0);
  let renommeFait = false;
  let enCours = false;
  let erreur = null;
  let info = null;
  let confirmer = false;
  let perime = false;
  let relecture = 'en_cours'; // 'en_cours' | 'faite' | 'echec'
  let confirmationVue = false; let erreurVue = null;
  let villes = null; // null (en cours) | 'erreur' | { id: [villes] }
  let prix = null; // D16 : null (en cours) | 'erreur' | { lignes, chiffres: Map(id -> chiffres sur la période), ordre: [ids] }
  let surcoutEnEchec = false; // la lecture du surcoût de la base a ÉCHOUÉ (la bulle dit « n'a pas pu être lu », pas « pas assez de données »)
  let cartesBase; // C9 / C12 : undefined (pas encore lu : « … ») | null (en échec ou pas de lecture : cas G4) | Map(id -> ligne de v_hausses_cartes)
  let calculsBase = null; // C12 : null (pas lu ou en échec : pas de ⓘ) | Map(id -> ligne de v_hausses_calcul_surcout)
  let lettresGroupe = null; // C12 : Map id -> { lettre, rang } (lettresDuGroupe), connue dès que les prix sont lus
  let cleBoite = '';
  let cleMontants = '';
  let envoi = false;
  let actif = true;
  // C3-2a (relecture Fable, point 1) : liens validés AVANT le dernier changement d'unité (lu par unite_reference_impact) : « Enregistrer » les renvoie avec leur coefficient,
  // la base remet leur date de validation (031 : valide_le = now() même à coefficient égal) et le badge « Coefficient d'avant le changement d'unité » de la fiche disparaît.
  let aRevalider = [];
  // L'unité de référence VUE à l'ouverture (copie : l'objet `reference` de la liste peut être relu entre-temps), comparée à la relecture juste avant d'écrire.
  const referenceOuverture = reference?.id ? { id: reference.id, unite_reference: reference.unite_reference } : null;
  let depuis = 0;
  let etaitEnConfirmation = false;
  let fermerFenetre = () => {};
  let titreFenetre = null;
  const titreDeLaFenetre = () => (photo.length === 1 && !reference ? `Article fournisseur : ${photo[0].designationAffichee ?? photo[0].article.designation}` : `Article interne : ${nom.trim() || reference?.nom || ''}`);

  // ---------------------------------------------------------------- éléments (construits une fois)
  const champNom = h('input', { class: 'champ', type: 'text', autocomplete: 'off', maxlength: 200, value: nom, 'aria-describedby': `${uid}-nom-message`, dataset: { role: 'assoc-nom' },
    oninput: (e) => { nom = e.target.value; erreur = null; info = null; confirmer = false; actualiser(); } });
  // C2 : « Unité de l'article interne » = une liste déroulante (liste de la base), à la même place, même étiquette ; repli : le champ texte d'avant et une ligne d'info.
  const etiquetteUnite = h('span', { class: 'etiquette' }, 'Unité de l’article interne');
  const blocUnite = h('label', { class: 'dg-champ-nom' }, etiquetteUnite);
  const poserChampUnite = () => {
    const quoi = champUniteCreation(depuisCreation, unitesListe);
    const surChoix = (v) => { unite = v; erreur = null; actualiser(); };
    if (quoi.menu === 'repli') {
      const r = champUniteRepli({ valeur: unite, max: 30, surSaisie: surChoix, attributs: { dataset: { role: 'assoc-unite' } } });
      blocUnite.replaceChildren(etiquetteUnite, r.champ, r.info);
    } else if (Array.isArray(unitesListe)) {
      blocUnite.replaceChildren(etiquetteUnite, menuUniteAchat({ depart: unite, unites: unitesListe, surChoix, attributs: { dataset: { role: 'assoc-unite' } } }));
    }
  };
  poserChampUnite();
  const messageNom = h('p', { id: `${uid}-nom-message`, class: 'aide' });
  const messageExistante = h('p', { class: 'aide', role: 'status' });
  const champs = h('fieldset', { class: 'champs-figes' });
  // C9 (dessin validé, points 1 et 2) : la bande de l'écart, rouge à partir de 5 % (même seuil que Prix et hausses), et en dessous le surcoût sur un an calculé par la base.
  const ligneEcart = h('span', { class: 'bandeau-ligne', dataset: { role: 'ecart-groupe' } });
  // C12 (PR 2, Q1 bis, Q8, Q12) : la ligne du surcoût n'est plus jamais cachée quand la bande est là (une raison courte à la place, cas G1 à G5), arrondie
  // (≈ 2 800 €), suivie du ⓘ ; le clic sur le ⓘ ouvre la boîte jaune sous la bande (euros exacts, les deux montants, les étapes, « Voir les achats → »).
  const texteSurcout = h('span', { dataset: { role: 'surcout-groupe-texte' } });
  const boiteGroupe = h('details', { class: 'cs-boite-groupe', dataset: { role: 'boite-groupe' }, hidden: true }, h('summary', {}, TITRE_DEUX_MONTANTS_GROUPE));
  const infoGroupe = h('button', { type: 'button', class: 'cs-info cs-info-bouton', 'aria-label': TEXTE_VOIR_CALCUL, title: TEXTE_VOIR_CALCUL, 'aria-expanded': 'false', hidden: true,
    dataset: { role: 'voir-calcul-groupe' }, onclick: () => { boiteGroupe.open = !boiteGroupe.open; } }, h('span', { 'aria-hidden': 'true' }, 'i'));
  boiteGroupe.addEventListener('toggle', () => { infoGroupe.setAttribute('aria-expanded', String(boiteGroupe.open)); });
  // Q54 (décision de Jérôme du 01/12) : les deux montants du groupe dans la bande (voir actualiserBoite) ; la bande devient un <div> (un <p> ne peut contenir la liste).
  const montantsGroupe = h('div', { dataset: { role: 'surcout-groupe-montants' }, hidden: true });
  const ligneSurcout = h('span', { class: 'bandeau-ligne', dataset: { role: 'surcout-groupe' }, hidden: true }, texteSurcout, ' ', infoGroupe, montantsGroupe);
  const blocComparaison = h('div', { class: 'bandeau-comparaison', role: 'status', hidden: true }, ligneEcart, ligneSurcout);
  // D12 (rang 4) : l'ALERTE d'écart (mot « Écart » et symbole, jamais la couleur seule) dès SEUIL_ECART_FORT (5 %, la même règle que la bande) et la phrase de conséquence « Une fois groupés, … » :
  // dans le corps partagé, donc aussi dans la fenêtre (cohérence entre écrans).
  const blocAlerteEcart = h('p', { class: 'dg-alerte-ecart', role: 'alert', hidden: true, dataset: { role: 'alerte-ecart' } });
  const blocConsequence = h('p', { class: 'aide dg-consequence', hidden: true, dataset: { role: 'consequence' } }, TEXTE_CONSEQUENCE);
  // Sous-onglet seulement (dessin C2) : le bloc « Détails » (nombre d'articles, fournisseurs en lettres, écart de prix avec « écart élevé »).
  const detailArticles = h('dd', { dataset: { role: 'detail-articles' } });
  const detailFournisseurs = h('dd', { dataset: { role: 'detail-fournisseurs' } });
  const detailEcart = h('dd', { dataset: { role: 'detail-ecart' } });
  // Dessins 9 à 11 : chaque bloc du sous-onglet se replie (<details>, HTML natif, ouvert au départ) ; l'alerte d'écart est DANS « Détails ».
  const blocRepliable = (role, titreBloc, ...contenu) => {
    const d = h('details', { class: 'dg-repliable', dataset: { role } }, h('summary', { class: 'etiquette dg-titre-section' }, titreBloc), h('div', { class: 'dg-repliable-corps' }, ...contenu));
    d.open = true;
    return d;
  };
  const blocDetails = enOnglet ? blocRepliable('details-rapprochement', 'Détails',
    h('dl', { class: 'dg-details-liste' }, h('div', {}, h('dt', {}, 'Articles fournisseurs'), detailArticles), h('div', {}, h('dt', {}, 'Fournisseurs'), detailFournisseurs), h('div', {}, h('dt', {}, 'Écart de prix'), detailEcart)), blocAlerteEcart) : null;
  // C9 (point 3) : UNE phrase au-dessus des boutons dit ce que fera « Enregistrer » (à la place des petites lignes « sera validé » de chaque carte).
  // Relecture Fable : dans le pied de la fenêtre (comme blocRien), sur sa propre ligne : toujours juste au-dessus des boutons, aussi sur téléphone (pied fixe).
  const blocEnregistrement = h('p', { class: 'aide dg-phrase-enregistrer', role: 'status', hidden: true, dataset: { role: 'phrase-enregistrer' }, style: { flexBasis: '100%', margin: '0' } });
  const blocVilles = h('p', { class: 'aide', role: 'status', hidden: true }, TEXTE_PRIX_VILLES_INDISPONIBLES);
  const blocMessage = h('p', { class: 'aide fa-message', 'aria-live': 'polite' });
  const blocConfirmation = h('p', { class: 'avertissement avertissement-fort', role: 'alert', hidden: true });
  const blocRelecture = h('p', { class: 'aide', role: 'status', hidden: true }, 'La liste n’a pas pu être relue à l’ouverture : elle le sera au moment d’enregistrer.');
  const blocInfo = h('p', { class: 'aide', role: 'status', hidden: true });
  const blocErreur = h('p', { class: 'erreur', role: 'alert', hidden: true });
  // A45 : pourquoi « Enregistrer » est grisé quand il n'y a rien à écrire, dit SOUS le bouton (pied de la fenêtre, sur toute la largeur).
  const blocRien = h('p', { class: 'aide', role: 'status', hidden: true, dataset: { role: 'assoc-rien' }, style: { flexBasis: '100%', margin: '0', textAlign: 'right' } }, TEXTE_RIEN_A_ENREGISTRER);
  const boutonRetour = h('button', { type: 'button', class: 'bouton bouton-secondaire', dataset: { action: 'assoc-retour' }, onclick: () => { if (bloque() === true) return; if (confirmer) { confirmer = false; actualiser(); } else fermerFenetre(); } }, 'Annuler');
  const boutonEnregistrer = h('button', { type: 'button', class: 'bouton bouton-principal', dataset: { action: 'assoc-enregistrer' }, onclick: () => { void enregistrer(); } }, libelleEnregistrer);

  const refusRestants = new Map([...(refus?.parArticle ?? new Map()).entries()].map(([k, v]) => [k, [...v]]));
  const lignes = new Map();
  let rangInitial = 0;
  const qui = (x) => `${x.designationAffichee ?? x.article.designation}, ${x.fournisseurAffiche ?? x.fournisseur}`; // 062 : ce qu'on voit (le vrai nom reste la donnée)
  // C3-2b : pour chaque ligne, le contenu affiché au départ et le coefficient (texte) dont il vient : un contenu NON touché renvoie ce coefficient tel quel (jamais recalculé).
  const departs = new Map();
  /** Pose le champ « Contenu » d'une ligne depuis un coefficient (texte de saisiesDepart) : c'est le nouveau départ de la ligne. */
  function poserContenu(id, coefficientTexte) {
    const v = verifierCoefficient(String(coefficientTexte ?? '')).valeur;
    const texte = v === undefined || v === null ? '' : texteContenu(v);
    departs.set(id, { texte, coefficient: String(coefficientTexte ?? '') });
    const l = lignes.get(id);
    if (l) l.coef.value = texte;
  }
  /** Le coefficient (texte) d'un contenu tapé : le départ tel quel s'il n'a pas changé ; 1 ÷ contenu (règle de C4) ; vide si rien n'est tapé ; « ? » (refusé) si la saisie est fausse. */
  function coefficientDeSaisie(id, texte) {
    const d = departs.get(id);
    if (d && d.texte !== '' && String(texte).trim() === d.texte.trim()) return d.coefficient;
    if (String(texte).trim() === '') return '';
    const lu = lireContenuSaisi(texte);
    const k = lu.erreur ? null : coefficientDepuisContenu(lu.valeur);
    return k === null ? '?' : coefficientFr(k);
  }
  const majSaisie = (id, morceau) => { erreur = null; info = null; confirmer = false; saisies = { ...saisies, [id]: { ...(saisies[id] ?? { coche: true, coefficient: '' }), ...morceau } }; actualiser(); };
  for (const x of photo) {
    const id = x.article.id;
    const coche = h('input', { type: 'checkbox', checked: true, 'aria-label': `Garder dans l’article interne : ${qui(x)}`, dataset: { role: 'assoc-coche' }, onchange: (e) => majSaisie(id, { coche: e.target.checked }) });
    // C3-2b : le champ montre le CONTENU (1 ÷ coefficient) ; `saisies` garde le coefficient (texte), seul lu par les calculs et l'envoi (coefficientDeSaisie).
    const coef = h('input', { class: 'champ champ-court', type: 'text', inputmode: 'decimal', autocomplete: 'off', 'aria-label': `Contenu de : ${qui(x)}`, 'aria-describedby': `${uid}-err-${id}`, value: '', dataset: { role: 'assoc-coef' }, oninput: (e) => majSaisie(id, { coefficient: coefficientDeSaisie(id, e.target.value) }) });
    const etiquetteCoef = h('label', { class: 'dg-champ' }, coef);
    const lieu = h('span', { class: 'aide dg-lieu' });
    const etats = h('span', { class: 'dg-etats' });
    const blocCoef = h('div', { class: 'dg-prix' });
    const err = h('span', { class: 'erreur dg-erreur-coef', id: `${uid}-err-${id}`, role: 'alert', hidden: true });
    // 040 : les refus en cours d'un article NON MEMBRE (article libre) : une ligne par refus, et « Autoriser l’IA à le reproposer ».
    const blocRefus = h('div', { class: 'dg-refus', hidden: true });
    // Fable 10 : courbe masquée quand son prix n'est pas dans l'unité de l'article interne (coefficient manquant, aucun prix en unité de référence).
    const noteCourbe = h('span', { class: 'aide dg-note-courbe', dataset: { role: 'courbe-masquee' }, hidden: true }, TEXTE_COURBE_SANS_COEF);
    // 06/12/2026 (Q3) : UNE ligne du tableau commun avec la fiche d'un article (tableau-groupe.js) : la case, puis les cellules de la fiche (fournisseur et sa lettre, désignation, dernier prix, écart,
    // dépensé, en trop par an), puis le coefficient. Les cellules se redessinent à chaque mise à jour (`actualiser`) ; la case et le champ du coefficient ne sont jamais refaits (le focus ne saute pas).
    const cFourn = h('td', {});
    const cDesig = h('td', { class: 'dg-col-designation' });
    const cPaye = h('td', { class: 'montant', hidden: true, dataset: { role: 'cellule-prix-paye' } }); // C3-2b : « Prix payé », seulement quand il y a deux prix
    const cPrix = h('td', { class: 'montant', dataset: { role: 'cellule-prix' } });
    const cEcart = h('td', { class: 'montant', dataset: { role: 'cellule-ecart' } });
    const cDepense = h('td', { class: 'montant', dataset: { role: 'cellule-depense' } });
    const cEnTrop = h('td', { class: 'montant', dataset: { role: 'cellule-en-trop' } });
    const refe = h('span', { class: 'cg-ref dg-refe', title: 'Référence et texte écrits par le fournisseur sur sa facture' }, [x.article.reference ? `Réf. ${x.article.reference}` : 'Sans référence', `« ${x.article.designation} »`].join(' · '));
    cDesig.append(refe, noteCourbe, blocRefus);
    const li = h('tr', { class: 'dg-ligne', dataset: { article: id } }, h('td', { class: 'dg-col-case' }, h('label', { class: 'dg-coche' }, coche)), cFourn, cDesig, cPaye, cPrix, cEcart, cDepense, cEnTrop, h('td', { class: 'dg-col-coef' }, blocCoef, err)); // le message d'erreur du contenu est SOUS son champ (et lu avec lui : aria-describedby)
    lignes.set(id, { x, li, coche, coef, etiquetteCoef, lieu, etats, blocCoef, err, noteCourbe, cFourn, cPaye, cPrix, cEcart, cDepense, cEnTrop, lettre: lettreArticle(rangInitial), rang: rangInitial });
    poserContenu(id, saisies[id].coefficient);
    if (!x.rapprochement) rendreRefus(id, blocRefus);
    rangInitial += 1;
  }

  // ---------------------------------------------------------------- 040 : refus en cours et « Autoriser l’IA à le reproposer »
  /** Refus encore affichés (une copie : un refus oublié disparaît de la fenêtre tout de suite). */
  function refusDe(id) { return refusRestants.get(id) ?? []; }
  function rendreRefus(id, bloc) {
    const liste = refusDe(id);
    bloc.hidden = liste.length === 0;
    bloc.replaceChildren(...liste.map((r) => {
      const message = h('span', { class: 'erreur', role: 'alert', hidden: true });
      const bouton = oublierRefus ? h('button', { type: 'button', class: 'bouton bouton-discret bouton-petit', dataset: { action: 'oublier-refus' },
        'aria-label': `${LIBELLE_OUBLIER_REFUS} : ${ligneRefus(r, refus)}`,
        onclick: async () => {
          if (bouton.disabled) return;
          bouton.disabled = true; message.hidden = true;
          try {
            await oublierRefus(id, r.article_reference_id);
            if (!actif) return;
            refusRestants.set(id, refusDe(id).filter((y) => y !== r));
            rendreRefus(id, bloc);
            toast(TEXTE_REFUS_OUBLIE, { duree: 6000 });
          } catch (e) {
            if (!actif) return;
            bouton.disabled = false;
            message.hidden = false; message.textContent = messageErreur(e);
          }
        } }, LIBELLE_OUBLIER_REFUS) : null;
      return h('p', { class: 'dg-refus-ligne', dataset: { refus: r.article_reference_id } }, h('span', { class: 'aide' }, ligneRefus(r, refus)), bouton, message);
    }));
  }
  const liste = h('tbody', {}, [...lignes.values()].map((l) => l.li));
  const courbe = zoneCourbe({ surReessayer: () => { void lireLesPrix(); }, charger: chargerEcharts, enEuro: true, sansTitre: true }); // la courbe EN EUROS à l'unité, comme la fiche d'un article (Q3 du 06/12/2026)
  courbe.chargement();
  // C2 : l'unité est écrite avec le mot du menu (« unité », « m² », « ml ») partout dans la fenêtre (décision de la session du 15/12/2026, cohérence avec le menu).
  const motUnite = (code) => (code ? libelleUniteMenu(code) : '');
  const uniteInfo = () => motUnite(reference?.unite_reference ?? uniteOuverture ?? '');
  // C3-2b : « Contenu » à la place de « Coef. » (même place, mêmes attributs de test) ; « Prix payé » se montre dès qu'un contenu tapé n'est pas 1.
  const enTete = enTeteComparaison({ avant: [h('th', { scope: 'col', class: 'dg-col-case' }, 'Garder')], apres: [h('th', { scope: 'col', class: 'dg-col-coef' }, 'Contenu')], avecPaye: true });
  const tableau = tableauComparaison({ classe: 'dg-lignes', role: 'tableau-groupe', etiquette: photo.length === 1 ? 'Article fournisseur' : 'Articles fournisseurs', corps: liste,
    entete: enTete });
  // Les deux blocs sont le composant commun (js/os/bloc-repliable.js), comme la fiche d'un article : ⓘ et résumé sur la ligne du titre, état ouvert / replié retenu.
  const blocTableauCommun = creerBlocRepliable({ ecran: 'groupe-articles', cle: 'comparaison', titre: enOnglet ? 'Articles à rapprocher' : photo.length === 1 ? 'Article fournisseur' : 'Comparaison des fournisseurs', ouvertParDefaut: true,
    role: enOnglet ? 'articles-a-rapprocher' : 'comparaison-groupe', classe: 'ff-bloc' });
  blocTableauCommun.mettre({ info: iconeInfoComparaison(uniteInfo()), corps: tableau });
  const blocTableau = blocTableauCommun.element;
  const blocCourbeCommun = creerBlocRepliable({ ecran: 'groupe-articles', cle: 'courbe', titre: enOnglet ? 'Courbe des prix' : 'Évolution des prix', ouvertParDefaut: true, role: 'courbe-prix', classe: 'ff-bloc' });
  // Le ⓘ de la courbe : le MÊME texte que le bloc « Évolution des prix » de la fiche d'un article.
  blocCourbeCommun.mettre({ info: iconeInfo(texteInfoCourbe(uniteInfo()), 'Évolution des prix'), corps: courbe.racine });
  const blocCourbe = blocCourbeCommun.element;
  blocCourbe.hidden = !lirePrix; // sans lecture des prix (appel d'avant D16), pas de courbe
  // « Premier → dernier prix (± x %) » par lettre : TOUJOURS visible, hors du bloc repliable de la courbe (rien ne se perd : c'étaient les chiffres des anciennes cartes).
  const zonePremierDernier = h('div', { dataset: { role: 'zone-premier-dernier' } });

  // C3-2a : les notes de l'article interne, dans « Ranger dans » d'un article interne EXISTANT seulement (un nouvel article n'a pas encore de notes : pas de bloc).
  const notesRanger = reference?.id ? blocNotesArticle({ refId: reference.id, role: 'notes-ranger-dans' }) : null;
  const contenuRanger = [h('div', { class: 'groupe-deux' }, h('label', { class: 'dg-champ-nom' }, h('span', { class: 'etiquette' }, 'Nom de l’article interne'), champNom), blocUnite), messageNom, messageExistante, notesRanger?.element].filter(Boolean);
  if (!enOnglet) {
    champs.append(h('div', { class: 'dg-nom' }, h('span', { class: 'etiquette dg-titre-section', dataset: { role: 'ranger-dans' } }, TITRE_RANGER_DANS), ...contenuRanger), blocTableau, zonePremierDernier);
  } else {
    // Sous-onglet (dessins 9 à 11) : à gauche « Ranger dans » puis « Détails » ; à droite la courbe ; le tableau commun avec la fiche prend toute la largeur au-dessus (06/12/2026, Q3 : sept colonnes ne tiennent pas dans une demi-colonne).
    const rangerDans = blocRepliable('ranger-dans-bloc', TITRE_RANGER_DANS, ...contenuRanger);
    rangerDans.querySelector('summary').dataset.role = 'ranger-dans';
    champs.append(blocTableau, zonePremierDernier, h('div', { class: 'dg-grille-onglet', dataset: { role: 'grille-rapprochement' } },
      h('div', { class: 'dg-colonne dg-colonne-gauche' }, rangerDans, blocDetails),
      h('div', { class: 'dg-colonne dg-colonne-droite' }, blocCourbe)));
  }
  // 090 (SIA) : pourquoi l'IA propose ce groupe, et avec quelle confiance (jamais cachée : sans raison gardée, « – » + ⓘ). `raisonIA` absent = ce n'est pas une suggestion : rien n'est ajouté.
  const MOTS_CONFIANCE = { haute: 'haute', moyenne: 'moyenne', basse: 'basse' };
  const blocRaison = raisonIA === undefined ? null : h('p', { class: 'aide raison-ia', dataset: { role: 'raison-ia' } }, h('b', {}, 'Pourquoi : '),
    raisonIA?.raison ? raisonIA.raison : valeurManquante('Aucune raison n’est gardée pour cette suggestion.', 'Pourquoi'),
    ' · ', h('b', {}, 'Confiance : '), MOTS_CONFIANCE[raisonIA?.confiance] ?? valeurManquante('La confiance n’est pas gardée pour cette suggestion.', 'Confiance'));
  const formulaire = h('form', { class: 'fenetre-association formulaire-rapprochement', onsubmit: (e) => e.preventDefault(),
    // Entrée n'envoie JAMAIS rien : pas de bouton d'envoi dans le formulaire, et l'envoi implicite est neutralisé. Seuls les boutons agissent.
    onkeydown: (e) => { if (e.key === 'Enter' && e.target.tagName === 'INPUT') e.preventDefault(); } },
  ...(blocRaison ? [blocRaison] : []), champs, blocComparaison, ...(enOnglet ? [] : [blocAlerteEcart]), blocConsequence, boiteGroupe, blocVilles, blocMessage, blocConfirmation, blocRelecture, blocInfo, blocErreur, ...(enOnglet ? [] : [blocCourbe])); // la courbe passe EN DERNIER (la bande, l'alerte, la confirmation et les erreurs restent sous le tableau)

  // ---------------------------------------------------------------- calculs (reprennent ceux du code d'origine)
  function calculer() {
    const refId = reference?.id ?? idCree;
    const etat = etatAssociation(photo, saisies, faits, vus, refId ?? null, aRevalider);
    // Le badge « Le moins cher » et la bande « Écart » comparent le MÊME dernier prix que la carte (dernier jour d'achat sur la période, ramené par le coefficient tapé) ;
    // sans achat sur la période (ou avant la lecture des prix), le dernier prix connu de la liste, comme avant.
    const derniersNets = prix && prix !== 'erreur' ? new Map([...prix.chiffres].map(([id, ch]) => [id, ch.prix_dernier])) : null;
    const comparaison = villes === 'erreur' ? null : comparerPrix(photo, saisies, derniersNets);
    const erreurNom = verifierNomReferenceGroupe(nom);
    const nomPris = nomRefuse !== null && memeNom(nomRefuse, nom);
    // Création : nom déjà porté par un article interne qui a des articles = refusé ; porté par un article interne sans article = réutilisé (son unité fait foi).
    const verifNouvelle = !reference && !idCree ? verifierNouvelleReference(nom, unite, refs, unitesListe) : null;
    const existante = verifNouvelle?.existante ?? null;
    const nbExistante = existante ? articlesDe(existante.id) : 0;
    const existantePrise = !!existante && nbExistante > 0;
    const problemeCreation = verifNouvelle?.erreur ?? (existantePrise ? TEXTE_NOM_DEJA_PRIS : null);
    const uniteRef = reference?.unite_reference ?? existante?.unite_reference ?? (idCree ? refs.find((r) => r.id === idCree)?.unite_reference : undefined) ?? unite.trim();
    // C2 : le champ se montre selon la liste des unités (champUniteCreation : unité commune et connue = pas de champ ; repli = toujours le champ texte).
    const uniteEditable = !reference && !idCree && !existante && champUniteCreation(depuisCreation, unitesListe).menu !== false;
    // D16 : courbes et chiffres des cartes au prix ramené par le coefficient TAPÉ (prix net × coefficient, la formule de la base et de « prixRamene »), en unité de l'article interne.
    const series = prix && prix !== 'erreur' ? seriesGroupe(prix.lignes, prix.ordre.map((id) => {
      const x = lignes.get(id).x;
      return { article_fournisseur_id: id, fournisseur: x.fournisseur, unite: x.article.unite, unite_reference: uniteRef, coefficient: coefficientTape(id) };
    }), lettresGroupe) : null;
    // Fable 10 : unités mélangées : un article sans coefficient tapé ni prix en unité de référence n'a pas sa courbe (son prix n'est pas dans l'unité du groupe).
    const sansCoef = series && uniteRef ? new Set(prix.ordre.filter((id) => coefficientTape(id) === null && !prix.lignes.some((y) => y.article_fournisseur_id === id && y.prix_unite_reference > 0))) : new Set();
    const ajoutAGroupeValide = photo.some((x) => estLienValide(x, refId ?? null)) && photo.some((x) => !estMembre(x, refId ?? null) && saisies[x.article.id]?.coche);
    const sortie = etat.sortants.length > 0;
    const confirmationRequise = sortie || (!etat.defaite && (etat.coefficientsChanges.length > 0 || ajoutAGroupeValide));
    const enConfirmation = confirmationRequise && confirmer;
    // C2 : rien ne part tant que la liste des unités n'est pas lue (ou déclarée illisible) : l'unité de création en dépend.
    const pret = relecture !== 'en_cours' && !perime && (!!reference || unitesListe !== undefined);
    const bloque = enCours || !pret;
    // Rien à écrire : association existante, nom inchangé, aucun article à valider, aucun coefficient changé, personne ne sort.
    const rienAEcrire = dejaRapproches || (!!refId && etat.aEnvoyer.length === 0 && !sortie && nomPropre(nom) === nomEnregistre);
    // Association défaite : le nom ne compte pas (rien n'est renommé ni créé).
    const peutEnregistrer = !bloque && etat.enregistrerPossible && (etat.defaite || (erreurNom === null && !nomPris && !problemeCreation)) && !rienAEcrire;
    const texteValidation = etat.defaite ? '' : etat.coefficientsChanges.length > 1 ? TEXTE_CORRECTION_PRIX_PLURIEL : etat.coefficientsChanges.length === 1 ? TEXTE_CORRECTION_PRIX : ajoutAGroupeValide ? TEXTE_AJOUT_A_ASSOCIATION_VALIDEE : '';
    // A75 (point 7) : l'encadré commence par le résultat final (« Après « Enregistrer » : groupe de N. »), puis le détail d'avant, inchangé.
    const texteConfirmation = [sortie ? texteResultatEnregistrement(etat) : '', sortie ? texteConfirmationEnregistrement(etat.sortants, etat.defaite, etat.defaite ? 0 : etat.aEnvoyer.filter((a) => a.suggestion).length) : '', texteValidation].filter(Boolean).join(' ');
    // C9 (point 2) : le surcoût de la base, seulement s'il compare exactement les mêmes prix que la bande ; C12 : sinon, la raison (bilanSurcoutGroupe).
    const surcout = bilanSurcoutGroupe({ comparaison, cartes: cartesBase, etat, xs: vus, saisies, refId: refId ?? null, periode: periodeAchats() });
    return { refId, etat, comparaison, surcout, series, sansCoef, erreurNom, nomPris, verifNouvelle, existante, nbExistante, existantePrise, problemeCreation, uniteRef, uniteEditable, sortie, confirmationRequise, enConfirmation, pret, rienAEcrire, peutEnregistrer, texteConfirmation };
  }

  // ---------------------------------------------------------------- affichage
  function actualiser() {
    if (!actif) return;
    const c = calculer();
    const { etat, comparaison } = c;
    champs.disabled = enCours || c.enConfirmation;
    const nomEnErreur = c.nomPris || (c.erreurNom && nom.trim());
    champNom.classList.toggle('invalide', !!nomEnErreur);
    if (nomEnErreur) champNom.setAttribute('aria-invalid', 'true'); else champNom.removeAttribute('aria-invalid');
    blocUnite.hidden = !c.uniteEditable;
    messageNom.className = nomEnErreur || c.problemeCreation ? 'erreur' : 'aide';
    if (c.nomPris) messageNom.setAttribute('role', 'alert'); else messageNom.removeAttribute('role');
    messageNom.textContent = dejaRapproches ? '' : c.nomPris ? TEXTE_NOM_DEJA_PRIS : c.problemeCreation ?? (c.erreurNom && nom.trim() ? c.erreurNom : c.uniteRef ? `Unité : ${motUnite(c.uniteRef)}.` : '');
    // A45 : « sans article : il sera réutilisé » seulement si l'article interne n'a VRAIMENT aucun article relié (liste à jour) ; sinon « existe déjà avec N articles ».
    messageExistante.hidden = !c.existante;
    messageExistante.textContent = c.existante ? texteReferenceExistante(c.existante, c.nbExistante) : '';

    // A58 : « validé » / « suggéré par l'IA » seulement pour un lien vers l'article interne de CETTE fenêtre (déjà rapprochés à l'ouverture : celui de la liste relue).
    const refBadges = dejaRapproches ? undefined : c.refId ?? null;
    const effets = effetsDesCases(etat);
    // 06/12/2026 (Q3) : le prix de chaque article ramené par le coefficient TAPÉ (prix net × coefficient, la formule de la base et de « prixRamene »), puis le moins cher, l'écart et le « en trop » :
    // les MÊMES calculs et les mêmes cellules que la fiche d'un article (comparaison-groupe-logique.js et tableau-groupe.js).
    const lectureEnCours = prix === null && !!lirePrix;
    const prixLus = prix && prix !== 'erreur';
    const prixDe = new Map();
    for (const [id, l] of lignes) {
      const k = coefficientTape(id);
      const net = prixLus ? prix.chiffres.get(id)?.prix_dernier ?? l.x.stats.dernierPrix : l.x.stats.dernierPrix; // la règle de comparerPrix : le dernier prix de la période, sinon celui de la liste
      prixDe.set(id, { k, p: k === null || net === null || net === undefined ? null : prixRamene(net, k), net: net ?? null });
    }
    const prixMin = comparaison ? Math.min(...comparaison.ids.map((id) => prixDe.get(id)?.p ?? Infinity)) : null;
    // C3-2b : deux prix dès qu'une ligne gardée a un contenu tapé différent de 1 (même règle que la fiche) ; l'en-tête du prix ramené dit son unité (« Prix au m² »).
    const deux = [...lignes.keys()].some((id) => (saisies[id] ?? { coche: true }).coche && prixDe.get(id).k !== null && Math.abs(prixDe.get(id).k - 1) > 1e-9) ? libellePrixAu(c.uniteRef) : null;
    if (enTete.payeTh) enTete.payeTh.hidden = !deux;
    enTete.prixTh.textContent = deux ?? 'Dernier prix';
    enTete.prixTh.closest('table')?.setAttribute('data-deux-prix', deux ? '1' : '0'); // la CSS resserre la désignation avec deux prix
    for (const [id, l] of lignes) {
      const s = saisies[id] ?? { coche: true, coefficient: '' };
      const fait = faits.includes(id);
      const xv = vus.find((v) => v.article.id === id) ?? l.x; // état relu : un article rapproché entre-temps se montre « validé »
      const err = etat.erreurs[id];
      const lieux = villes && villes !== 'erreur' ? villes[id] : undefined;
      const ls = lettresGroupe?.get(id);
      l.lettre = ls?.lettre ?? l.lettre; l.rang = ls?.rang ?? l.rang;
      const moinsCher = !!comparaison?.moinsChers.includes(id);
      const compare = !!comparaison?.ids.includes(id);
      l.li.classList.toggle('sortie', !s.coche);
      l.li.classList.toggle('fa-ligne-moins-cher', moinsCher);
      l.coche.checked = !!s.coche;
      l.coche.disabled = enCours || fait || perime;
      l.lieu.textContent = lieux && lieux.length > 0 ? ` · ${lieux.join(', ')}` : '';
      // A58 : « Enregistré » / « validé » / « suggéré par l'IA » (« Le moins cher » est dans la cellule commune avec la fiche).
      l.etats.replaceChildren(...[
        fait ? h('span', { class: 'badge badge-succes dg-etat' }, 'Enregistré')
          : estLienValide(xv, refBadges) ? h('span', { class: 'badge badge-succes dg-etat' }, 'validé')
            : estMembre(xv, refBadges) ? h('span', { class: 'badge badge-attention dg-etat' }, icone('sparkles', { taille: 12 }), 'suggéré par l’IA') : null,
      ].filter(Boolean));
      // C9 (point 3) : l'effet de la case n'est plus écrit sur la carte (une seule phrase au-dessus des boutons) ; il reste lisible sur la ligne (data-effet) pour les tests.
      const ef = fait ? null : effets.get(id) ?? null;
      if (ef) l.li.dataset.effet = ef.sorte; else delete l.li.dataset.effet;
      // Les cellules de la fiche. Pendant la lecture : « … » ; sans coefficient, le prix net dans l'unité de l'article du fournisseur (comme avant) ; une donnée absente : « – ⓘ » avec sa raison.
      const { p, net, k } = prixDe.get(id);
      const nonLu = prix === 'erreur';
      const chiffre = prixLus ? prix.chiffres.get(id) ?? null : null;
      const rangee = { lettre: l.lettre, rang: l.rang, fournisseur: l.x.fournisseur, fournisseurAffiche: l.x.fournisseurAffiche ?? l.x.fournisseur, designation: l.x.article.designation, designationAffichee: l.x.designationAffichee ?? l.x.article.designation, moinsCher, prix: p ?? (k === null ? net : null) };
      rangee.ecart = compare && !moinsCher ? ecartDe(p, prixMin) : null;
      rangee.depense = chiffre?.depense ?? null;
      let enTrop;
      if (cartesBase === undefined && lireSurcouts && compare && !moinsCher) enTrop = null;
      else if (c.surcout?.raison === 'G1' && !moinsCher) enTrop = { manque: true, lecture: false, g1: true };
      else enTrop = enTropDe({ id, moinsCher, compare, comparaison, cartes: cartesBase ?? null, refId: c.refId ?? null, periodeMois: periodeAchats() });
      rangee.enTrop = enTrop ?? { manque: true, lecture: false };
      // « n'a pas pu être lu » seulement si la lecture a VRAIMENT échoué (surcoutEnEchec ou prix en erreur) ; sinon la bulle dit pourquoi la donnée manque.
      if (rangee.enTrop.manque) rangee.enTrop = { ...rangee.enTrop, lecture: !!(rangee.enTrop.lecture && surcoutEnEchec) || nonLu };
      l.cFourn.replaceChildren(contenuFournisseur(rangee, [l.etats], [l.lieu]));
      l.cPaye.hidden = !deux;
      if (deux) l.cPaye.replaceChildren(lectureEnCours && net === null ? '…' : contenuPrixPaye({ prixNet: net, unite: l.x.article.unite }, nonLu ? BULLES_CHIFFRES.nonLu : BULLES_TABLEAU.prix));
      if (lectureEnCours && rangee.prix === null) l.cPrix.replaceChildren('…');
      else l.cPrix.replaceChildren(contenuPrix(rangee, nonLu ? BULLES_CHIFFRES.nonLu : BULLES_TABLEAU.prix, k === null ? l.x.article.unite : c.uniteRef, { ...(k === null || !c.uniteRef ? {} : { motUnite: motUnite(c.uniteRef) }), ...(deux ? { gras: k !== null, libelle: deux } : {}) }));
      l.cEcart.replaceChildren(!s.coche ? valeurManquante(TEXTE_ECART_DECOCHE, 'Écart') : contenuEcart(rangee, nonLu ? BULLES_CHIFFRES.nonLu : comparaison ? BULLES_TABLEAU.ecart : BULLE_ECART_MANQUE));
      l.cDepense.replaceChildren(lectureEnCours ? '…' : !lirePrix ? valeurManquante(BULLES_CHIFFRES.nonLu, 'Dépensé') : contenuDepense(rangee, nonLu ? BULLES_CHIFFRES.nonLu : BULLES_TABLEAU.depense));
      l.cEnTrop.replaceChildren(enTrop === null ? '…' : !s.coche ? valeurManquante(TEXTE_ECART_DECOCHE, 'Surcoût sur un an')
        : contenuEnTrop(rangee, { lecture: nonLu ? BULLES_CHIFFRES.nonLu : surcoutEnEchec ? BULLE_SURCOUT_GROUPE_NON_LU : BULLES_TABLEAU.surcoutNonLu, manque: rangee.enTrop.g1 ? (rangee.prix === null ? TEXTE_EN_TROP_SANS_ACHAT : TEXTE_EN_TROP_APRES_ENREGISTRER) : (comparaison ? BULLES_TABLEAU.surcout : BULLE_ECART_MANQUE) }));
      // Fable 8 : le champ du coefficient n'est retiré et remis que s'il doit changer (le remettre à chaque redessin lui faisait perdre le focus).
      if ((l.blocCoef.firstChild === l.etiquetteCoef) === fait) l.blocCoef.replaceChildren(...[fait ? null : l.etiquetteCoef].filter(Boolean));
      l.blocCoef.hidden = fait;
      l.coef.disabled = enCours || !s.coche;
      l.coef.classList.toggle('invalide', !!(err && s.coefficient.trim()));
      if (err && s.coefficient.trim()) l.coef.setAttribute('aria-invalid', 'true'); else l.coef.removeAttribute('aria-invalid');
      const errContenu = err ? TEXTE_CONTENU_INVALIDE : null; // C3-2b : une seule phrase, celle du contenu (les phrases du coefficient ne s'affichent plus)
      l.err.hidden = !(s.coche && errContenu);
      l.noteCourbe.hidden = !(s.coche && c.sansCoef.has(id));
      l.err.textContent = s.coche && errContenu ? errContenu : '';
    }

    // D16 : la courbe suit les cases (décocher retire la courbe et recalcule le 100, sans rien enregistrer).
    const masques = [...photo.filter((x) => !(saisies[x.article.id] ?? { coche: true }).coche).map((x) => x.article.id), ...c.sansCoef];
    if (c.series) courbe.dessiner(c.series, masques);
    // « Premier → dernier prix » par lettre : toujours visible, suit les cases et les coefficients comme la courbe.
    zonePremierDernier.replaceChildren(lignePremierDernier(c.series ? premierDernier(c.series, fenetrePeriode(), masques) : [], { lecture: lirePrix && prix === null, nonLu: prix === 'erreur' || (!lirePrix) }));
    // Fable 11 : le titre suit le nom tapé dans la fenêtre.
    if (titreFenetre) titreFenetre.textContent = titreDeLaFenetre();
    blocComparaison.hidden = !comparaison;
    blocComparaison.classList.toggle('bandeau-comparaison-fort', bandeEcartForte(comparaison));
    ligneEcart.textContent = comparaison ? texteComparaison(comparaison, motUnite(c.uniteRef)) : '';
    // D12 : l'alerte d'écart (même règle que la bande : 5 % affichés ou plus) et la phrase de conséquence (tant que le groupe n'est pas validé).
    const ecartEleve = bandeEcartForte(comparaison);
    blocAlerteEcart.hidden = !ecartEleve;
    blocAlerteEcart.replaceChildren(...(ecartEleve ? [icone('triangle-alert', { taille: 16 }), texteAlerteEcart(comparaison.pourcent)] : []));
    blocConsequence.hidden = photo.every((x) => estLienValide(x, c.refId ?? null)) && !!c.refId;
    if (blocDetails) {
      const gardes = photo.filter((x) => (saisies[x.article.id] ?? { coche: true }).coche);
      detailArticles.textContent = String(gardes.length);
      detailFournisseurs.replaceChildren(...(gardes.length === 0 ? [valeurManquante(BULLE_FOURNISSEURS_MANQUE, 'Fournisseurs')]
        : gardes.map((x) => {
          const { lettre: l, rang } = lignes.get(x.article.id); // la même lettre et le même rang que sur la ligne de l'article
          return h('span', { class: 'fa-lettre', style: { '--fa-couleur': varCouleur(rang) }, 'aria-label': `Fournisseur ${l}`, dataset: { role: 'lettre-detail', lettre: l } }, l);
        })));
      detailEcart.replaceChildren(...(comparaison ? [pourcentFr(comparaison.pourcent), ...(ecartEleve ? [' ', h('span', { class: 'badge badge-retard', dataset: { role: 'badge-ecart-eleve' } }, LIBELLE_ECART_ELEVE)] : [])]
        : [valeurManquante(BULLE_ECART_MANQUE, 'Écart de prix')]));
    }
    ligneSurcout.hidden = c.surcout === null;
    // Règle du 02/12/2026 : le surcoût qui MANQUE (G2, G3, G4 : pas assez de données) s'écrit « Surcoût sur un an : – ⓘ », la raison dans la bulle ; « se calculera
    // après « Enregistrer » » (G1) et « 0 € » (G5) sont des informations : elles restent écrites.
    const manqueGroupe = RAISONS_MANQUE_GROUPE.includes(c.surcout?.raison) ? RAISONS_GROUPE[c.surcout.raison] : null;
    texteSurcout.dataset.manque = manqueGroupe ? manqueGroupe.code : '';
    const lectureEnEchec = manqueGroupe?.code === 'G4' && cartesBase === null && surcoutEnEchec;
    texteSurcout.dataset.lecture = lectureEnEchec ? 'echec' : '';
    if (manqueGroupe) texteSurcout.replaceChildren(LIBELLE_SURCOUT_GROUPE, valeurManquante(lectureEnEchec ? BULLE_SURCOUT_GROUPE_NON_LU : phraseBulle(manqueGroupe.court), 'Surcoût sur un an'));
    else texteSurcout.textContent = c.surcout?.texte ?? '';
    actualiserBoite(c);
    // C9 (point 3) : la phrase de « Enregistrer » (lettres des cartes) ; cachée pendant l'envoi, et pendant la confirmation d'une SORTIE (l'encadré dit déjà tout, A45) ;
    // gardée pendant une confirmation sans sortie (coefficient corrigé, ajout à un groupe validé), où l'encadré ne parle pas des suggestions validées.
    const phrase = (c.enConfirmation && c.sortie) || enCours ? '' : phraseEnregistrement(effets, (id) => lignes.get(id)?.lettre ?? '', faits);
    blocEnregistrement.hidden = !phrase;
    blocEnregistrement.textContent = phrase;
    blocVilles.hidden = villes !== 'erreur';
    // A45 : un seul texte à la fois : pendant la confirmation, seul l'encadré parle ; « rien à enregistrer » est dit sous le bouton (blocRien).
    blocMessage.textContent = c.enConfirmation ? '' : etat.message || (c.rienAEcrire ? '' : etat.aide || texteRevalider(etat.aEnvoyer.filter((a) => aRevalider.includes(a.id)).length));
    blocRien.hidden = !(c.rienAEcrire && !enCours && !erreur && (dejaRapproches || etat.enregistrerPossible));
    blocConfirmation.hidden = !c.enConfirmation;
    blocConfirmation.replaceChildren(...(c.enConfirmation ? [icone('triangle-alert', { taille: 16 }), `${c.texteConfirmation} Tu confirmes ?`] : []));
    blocRelecture.hidden = !(relecture === 'echec' && !erreur);
    blocInfo.hidden = !info; blocInfo.textContent = info ?? '';
    blocErreur.hidden = !erreur; blocErreur.textContent = erreur ?? '';
    // La courbe est en dernier : la confirmation ou une erreur qui apparaît reste visible sans défiler.
    if (c.enConfirmation && !confirmationVue) blocConfirmation.scrollIntoView?.({ block: 'nearest' });
    if (erreur && erreur !== erreurVue) blocErreur.scrollIntoView?.({ block: 'nearest' });
    confirmationVue = !!c.enConfirmation; erreurVue = erreur ?? null;

    const autreGeste = bloque() === true; // « Refuser la suggestion » écrit : rien d'autre ne part en même temps
    boutonRetour.disabled = enCours || autreGeste;
    boutonRetour.textContent = c.enConfirmation ? 'Retour' : faits.length > 0 ? 'Fermer' : 'Annuler';
    boutonEnregistrer.disabled = !c.peutEnregistrer || autreGeste;
    boutonEnregistrer.className = `bouton ${c.enConfirmation && c.sortie ? 'bouton-danger' : 'bouton-principal'}`;
    if (enCours || relecture === 'en_cours') boutonEnregistrer.setAttribute('aria-busy', 'true'); else boutonEnregistrer.removeAttribute('aria-busy');
    boutonEnregistrer.textContent = enCours ? 'Enregistrement…' : relecture === 'en_cours' ? 'Relecture…' : c.enConfirmation ? (c.sortie ? (etat.defaite ? (estSansEquivalentDefait(etat.sortants, etat.defaite) ? BOUTON_SANS_EQUIVALENT_DEFAIT : 'Oui, défaire l’article interne') : 'Oui, enregistrer') : etat.coefficientsChanges.length > 0 ? 'Oui, corriger' : 'Oui, ajouter') : libelleEnregistrer;
    // Focus : pendant la confirmation le bouton cliqué change de rôle ; le focus va sur « Retour », puis revient sur « Enregistrer ».
    if (c.enConfirmation && !etaitEnConfirmation) { etaitEnConfirmation = true; boutonRetour.focus(); }
    else if (!c.enConfirmation && etaitEnConfirmation) { etaitEnConfirmation = false; boutonEnregistrer.focus(); }
    try { surEtat?.(); } catch { /* le bouton « Refuser » se corrigera à la prochaine mise à jour */ }
  }

  /** Relit juste avant d'écrire : renvoie false (et dit pourquoi) si un article a changé. */
  async function relireAvantEcrire() {
    let fraiches;
    try { fraiches = await relire(ids); } catch { throw new Error(TEXTE_RELECTURE_IMPOSSIBLE); }
    if (!actif) return false;
    const changes = articlesChanges(vus, fraiches, faits);
    if (changes.length > 0) { erreur = messageArticlesChanges(changes.length); confirmer = false; perime = true; return false; }
    // C3-2a (point 6 de la relecture de C3-1) : l'unité de référence a pu changer sur la fiche depuis l'ouverture : les coefficients saisis ne vaudraient plus rien.
    if (uniteReferenceChangee(fraiches, referenceOuverture)) { erreur = MESSAGE_UNITE_CHANGEE_FENETRE; confirmer = false; perime = true; return false; }
    return true;
  }

  async function enregistrer() {
    const c0 = calculer();
    if (!c0.peutEnregistrer || envoi || bloque() === true) return;
    if (c0.confirmationRequise && !confirmer) { depuis = Date.now(); confirmer = true; actualiser(); return; }
    if (c0.confirmationRequise && !confirmationPrete(depuis, Date.now())) return;
    envoi = true;
    enCours = true; erreur = null; info = null;
    actualiser();
    let renomme = renommeFait;
    let refFinale = c0.refId;
    // Ce que le serveur a confirmé (A45) : l'écran le montre tout de suite, puis relit jusqu'à le voir.
    const ecritConfirme = () => (refFinale && (valides.length > 0 || renomme)
      ? ecritValides(valides.map((v) => ({ ...v, referenceId: refFinale })), { id: refFinale, nom: nomEnregistre, unite_reference: c0.uniteRef }) : null);
    try {
      if (!(await relireAvantEcrire())) return;
      // Plan sur l'état RELU (vus) et les articles déjà écrits (faits), jamais sur la photo d'ouverture.
      const plan = planEnregistrement(photo, saisies, faits, vus, !!c0.refId && nomPropre(nom) !== nomEnregistre, c0.refId ?? null, aRevalider);
      let tousFaits = faits;
      let nbEcrits = 0;
      if (!plan.defaite) {
        // (a) Le nom : renommer l'article interne (rien d'autre ne part si le nom est pris), ou le créer.
        let id = c0.refId;
        if (id) {
          const rn = await renommerSiBesoin(renommer, id, nom, nomEnregistre);
          if (rn === 'nom_pris') { nomRefuse = nom; confirmer = false; setTimeout(() => champNom.focus(), 0); return; }
          if (rn === 'renomme') { nomEnregistre = nomPropre(nom); renommeFait = true; renomme = true; }
        } else if (c0.verifNouvelle) {
          const voulu = c0.verifNouvelle.ok ?? (c0.existante ? { nom: c0.existante.nom, unite_reference: c0.existante.unite_reference } : null);
          if (!voulu) throw new Error(c0.problemeCreation ?? 'Écris un nom pour l’article interne.');
          id = await creerReference(voulu.nom, voulu.unite_reference);
          let relues;
          try { relues = await relireReferences(); } catch { throw new Error(TEXTE_REFERENCE_ENREGISTREE_RELECTURE); }
          if (!actif) return;
          refs = relues;
          const creee = relues.find((r) => r.id === id);
          idCree = id; nomEnregistre = voulu.nom;
          // La base renvoie l'article interne existant si le nom était déjà pris : son unité peut être différente, les coefficients seraient faux.
          if (creee && normaliserUnite(creee.unite_reference) !== normaliserUnite(voulu.unite_reference)) {
            confirmer = false;
            info = `« ${creee.nom} » existait déjà avec l’unité « ${motUnite(creee.unite_reference)} » : vérifie les contenus, puis enregistre.`; // C3-2a : le mot du menu
            return;
          }
        }
        if (!id) throw new Error('Écris un nom pour l’article interne.');
        // (b) Les articles cochés, un appel chacun (les liens validés inchangés ne sont pas renvoyés).
        const r = await executerEnSerie(plan.valider, (l) => valider(l.id, id, l.coefficient));
        refFinale = id;
        valides = [...valides.filter((v) => !r.faits.some((l) => l.id === v.id)), ...r.faits.map((l) => ({ id: l.id, coefficient: l.coefficient }))];
        if (!actif) return;
        tousFaits = [...faits, ...r.faits.map((l) => l.id)];
        nbEcrits = plan.valider.length;
        if (r.echecs.length > 0) {
          faits = tousFaits; confirmer = false;
          // Ce qui vient d'être écrit change l'aspect des autres lignes : on repart de l'état relu.
          // A58 : même contrôle qu'avant le premier envoi (les articles déjà écrits mis à part) : un article changé ailleurs rend la fenêtre périmée.
          let changeAilleurs = null;
          try { const f = await relire(ids); if (actif) { const rel = relectureApresEchec(vus, f, tousFaits); vus = rel.vus; if (rel.perime) { perime = true; changeAilleurs = rel.message; } } } catch { /* la prochaine écriture relira */ }
          erreur = messageRegroupementInterrompu(tousFaits.length, tousFaits.length + r.echecs.length + r.nonTentes.length, r.echecs[0].element.designation, messageErreur(r.echecs[0].erreur)) + (changeAilleurs ? ` ${changeAilleurs}` : '');
          return;
        }
      }
      const message = renomme || nbEcrits > 0 ? messageFinal(renomme, nom, nbEcrits, c0.etat.nbCoches) : null;
      // (c) EN DERNIER, la sortie des articles décochés (la fenêtre se ferme, les bandeaux « Annuler » prennent le relais).
      if (plan.sortir.length > 0) {
        faits = tousFaits;
        const echec = await sortir(plan.sortir, { message, ids: tousFaits, dejaFait: resumeDejaFait(renomme, nbEcrits, nom), ecrit: plan.defaite ? null : ecritConfirme(), defaite: plan.defaite, referenceId: plan.defaite ? null : refFinale ?? null, nomReference: nomEnregistre });
        if (echec !== null && actif) {
          confirmer = false; erreur = echec;
          // Certains articles sont sortis : on repart de l'état relu.
          try { const f = await relire(ids); if (actif) vus = f; } catch { /* la prochaine écriture relira */ }
        }
        return;
      }
      actif = false;
      fermerFenetre(true);
      surTermine(messageFinal(renomme, nom, nbEcrits, c0.etat.nbCoches), tousFaits, ecritConfirme(), { referenceId: refFinale ?? null, nom: nomEnregistre }); // 4e argument : l'article interne écrit (le sous-onglet « Rapprochement » ouvre son onglet)
    } catch (e) {
      if (actif) { erreur = messageErreur(e); confirmer = false; }
    } finally {
      envoi = false;
      if (actif) { enCours = false; actualiser(); }
    }
  }

  // ---------------------------------------------------------------- ouverture
  const pied = [blocEnregistrement, boutonRetour, boutonEnregistrer, blocRien];
  if (!enOnglet) {
    dialogue({
      titre: titreDeLaFenetre(),
      contenu: formulaire,
      boutons: [],
      classe: 'dialogue-formulaire dialogue-association',
      peutFermer: () => !enCours,
      auMontage: ({ boite, fermer }) => {
        fermerFenetre = (force = false) => fermer(null, force);
        titreFenetre = boite.querySelector('h2');
        boite.querySelector('.dialogue-pied').append(...pied);
        actualiser();
      },
    }).then(() => { const encore = actif; actif = false; courbe.liberer(); notesRanger?.arreter(); if (encore) surFerme?.(); });
  } else {
    // Sous-onglet : pas de fenêtre ; « Annuler » (sans `force`) referme l'onglet par `surFerme`, la fin d'« Enregistrer » (`force`) laisse `surTermine` faire la suite. Le montage dans la page est fait par `monterAssociation`.
    fermerFenetre = (force = false) => { const encore = actif; actif = false; courbe.liberer(); notesRanger?.arreter(); if (encore && !force) surFerme?.(); };
    actualiser();
  }

  // Lectures de l'ouverture (défaut A37 du 29/11/2026) : l'une APRÈS l'autre (jamais toutes les lectures en même temps vers la base), et chacune réessayée UNE fois
  // après un court délai avant de dire « Villes indisponibles » ou « La liste n'a pas pu être relue ». Un échec reste dit : on ne le cache pas.
  const unNouvelEssai = async (lire) => {
    try { return await lire(); } catch (e) {
      if (!actif) throw e;
      await new Promise((ok) => { setTimeout(ok, ATTENTE_NOUVEL_ESSAI_MS); });
      if (!actif) throw e;
      return lire();
    }
  };
  /** D16 : lit les lignes d'achat de ces articles (UNE lecture : les villes en sont tirées), puis range les articles par dépense sur la période et dessine la courbe.
   *  `ouverture` : la lecture de l'ouverture est réessayée une fois (A37) ; « Réessayer » relit directement. */
  async function lireLesPrix(ouverture = false) {
    if (!actif) return;
    prix = null; courbe.chargement(); actualiser();
    try {
      const l = ouverture ? await unNouvelEssai(() => lirePrix(ids)) : await lirePrix(ids);
      if (!actif) return;
      villes = villesParArticle(l);
      prix = rangerPrix(l);
      // Fable 8 : ranger sans faire sauter le focus (une case ou un coefficient en cours de saisie le garde) ; rien à déplacer si l'ordre est déjà le bon.
      const avant = [...liste.children].map((li) => li.dataset.article);
      if (avant.join('|') !== prix.ordre.join('|')) {
        const focus = document.activeElement;
        for (const id of prix.ordre) liste.append(lignes.get(id).li);
        if (focus && focus !== document.activeElement && focus.isConnected) focus.focus({ preventScroll: true });
      }
    } catch (e) {
      console.warn('Association : prix illisibles', e?.code ?? e?.message);
      if (!actif) return;
      prix = 'erreur'; if (villes === null) villes = 'erreur'; courbe.erreur();
    }
    actualiser();
  }
  /** C9 (point 2) : lit le surcoût calculé par la base (v_hausses_cartes) APRÈS les prix (A37 : une lecture à la fois). Lecture de secours : en échec (vue absente,
   *  panne), pas de ligne du surcoût et rien d'autre ne change (la bande reste). */
  async function lireLesSurcouts() {
    // Relecture Fable : lu seulement pour un groupe déjà validé d'au moins 2 articles (sinon la base ne connaît pas le groupe : lecture inutile, la ligne dit G1).
    if (!actif) return;
    if (!lireSurcouts) { cartesBase = null; actualiser(); return; }
    // Relecture Fable de la PR 892 : pas de lecture : rien à attendre (jamais « … » qui resterait affiché).
    if (!reference || photo.length < 2 || !photo.every((x) => estLienValide(x, reference.id))) { cartesBase = null; actualiser(); return; }
    try { const m = await lireSurcouts(ids); if (actif) { cartesBase = m instanceof Map ? m : null; surcoutEnEchec = !(m instanceof Map); actualiser(); } } catch (e) {
      console.warn('Article interne : surcoût de la base indisponible', e?.code ?? e?.message);
      if (actif) { cartesBase = null; surcoutEnEchec = true; actualiser(); }
    }
    // C12 : les chiffres des deux montants (047), APRÈS le surcoût (A37 : une lecture à la fois) ; en échec ou sans la vue : pas de ⓘ, rien d'autre ne change.
    if (!actif || !lireCalculs || !(cartesBase instanceof Map)) return;
    try { const m = await lireCalculs(ids); if (actif) { calculsBase = m instanceof Map ? m : null; actualiser(); } } catch (e) {
      console.warn('Article interne : calcul du surcoût en deux montants indisponible', e?.code ?? e?.message);
    }
  }

  /**
   * C12 (PR 2 ; décision de Jérôme Q54 du 01/12 : bande à deux montants, comme la carte de Prix et hausses) : quand la base compare la même chose que la fenêtre
   * (pas de cas G1 à G5) et que la vue de calcul (047) a répondu, la bande montre tout de suite « Surcoût du groupe sur un an au même volume : » et les deux puces
   * (arrondies comme la carte : ≈, arrondiSurcout ; le détail par lettre entre parenthèses), suivies du ⓘ. Le ⓘ (fermé au départ) n'ouvre que le détail sous la
   * bande : « B est le moins cher : 0 € », les blocs par article, la phrase grise et « Voir les achats → ». Sans 047 : la ligne d'avant (« ≈ 2 800 € »). Lettres
   * pas encore connues (prix illisibles) : les montants sans le détail par lettre, et pas de ⓘ (relecture Fable de la PR 892). La bande et le détail sont refaits
   * seulement quand ce qu'ils montrent change (sinon le détail déjà ouvert se refermerait à chaque frappe ; le nom tapé n'y entre pas).
   */
  function actualiserBoite(c) {
    const { lignes: liste, horsDernier, horsMoyen } = calculsDuGroupe(calculsBase, photo.map((x) => x.article.id));
    const raisonBande = c.surcout?.raison ?? null;
    const lettresOk = lettresGroupe instanceof Map;
    const lettres = lettresOk ? lettresGroupe : new Map();
    const deux = !!c.surcout && raisonBande === null && liste.length > 0;
    const visible = !!c.surcout && liste.length > 0 && (raisonBande === null || raisonBande === 'G5') && lettresOk;
    texteSurcout.hidden = deux;
    montantsGroupe.hidden = !deux;
    const r = liste.length > 0 ? resumeGroupe(liste, horsDernier, horsMoyen, lettres) : null;
    const cleBande = deux ? JSON.stringify([r.montants, r.raisons, lettresOk ? r.suites : null, visible]) : '';
    if (cleBande !== cleMontants) {
      cleMontants = cleBande;
      montantsGroupe.replaceChildren(...(deux ? [lignesDeuxMontants({ titre: TITRE_DEUX_MONTANTS_GROUPE, montants: r.montants, mois: r.g.mois, raisons: r.raisons,
        suites: lettresOk ? r.suites : {}, info: visible ? infoGroupe : null })] : []));
    }
    // Hors bande à deux montants (G5 : « 0 € »), le ⓘ reste au bout de la ligne de texte.
    if (!deux && infoGroupe.parentNode !== ligneSurcout) ligneSurcout.append(infoGroupe);
    infoGroupe.hidden = !visible;
    if (!visible) { boiteGroupe.open = false; boiteGroupe.hidden = true; cleBoite = ''; return; }
    boiteGroupe.hidden = false;
    const cle = JSON.stringify([liste.map((x) => x.article_fournisseur_id), [...lettres].map(([id, l]) => `${id}:${l.lettre}`), raisonBande]);
    if (cle === cleBoite) return;
    cleBoite = cle;
    boiteGroupe.replaceChildren(boiteGroupe.firstChild, contenuBoite(liste, horsDernier, horsMoyen, lettres, r));
  }
  /** Les deux montants du groupe (calcul partagé avec la fiche d'un article : surcout-groupe.js). */
  const resumeGroupe = (liste, horsDernier, horsMoyen, lettres) => resumeDuGroupe(liste, horsDernier, horsMoyen, lettres, new Set(photo.map((x) => x.article.id)));
  function contenuBoite(liste, horsDernier, horsMoyen, lettres, r) {
    const g = r.g;
    const dansFenetre = new Set(photo.map((x) => x.article.id));
    const lettreDe = (id) => lettres.get(id)?.lettre ?? '';
    // Une ligne par article de la fenêtre (G6 : son moins cher est hors du groupe) ; jamais de ligne pour un article hors de la fenêtre.
    const lignesBloc = (b, hors) => (b?.lignes ?? []).filter((l) => dansFenetre.has(l.id))
      .map((l) => (hors.has(l.id) ? { ...l, texte: `${lettreDe(l.id)} : ${RAISONS_GROUPE.G6.texte}` } : l));
    const moinsChers = lignesBloc(g.dernier, horsDernier).filter((l) => !l.raison && l.montant === undefined);
    const bloc = (cle, titre, b, hors) => h('section', { class: 'cs-bloc', dataset: { role: `bloc-groupe-${cle}` } }, h('p', { class: 'cs-bloc-titre' }, titre),
      h('ul', { class: 'cs-lignes-groupe' }, lignesBloc(b, hors).map((l) => h('li', { dataset: { article: l.id } }, l.texte))));
    const premier = liste.find((x) => { const k = lireCalcul(x); return k && k.surcoutAn !== null && k.surcoutAnMoyen !== null; }) ?? liste[0];
    const ids = liste.map((x) => String(x.article_fournisseur_id));
    const nomGroupe = nom.trim() || reference?.nom || '';
    return h('div', { class: 'cs-boite-corps' },
      moinsChers.map((l) => h('p', { class: 'cs-moins-cher', dataset: { role: 'moins-cher-groupe' } }, l.texte)),
      bloc('dernier', 'Au dernier prix', g.dernier, horsDernier),
      bloc('moyen', g.mois !== null ? `Au prix moyen sur ${moisLibelle(g.mois)}` : 'Au prix moyen', g.moyen, horsMoyen),
      h('p', { class: 'cs-phrase', dataset: { role: 'phrase-grise' } }, phraseCalcul(premier)),
      // G6 (relecture Fable de la PR 892) : les achats d'un article hors d'un calcul n'ont pas de surcoût dans ce calcul (« — ») : le total de la période colle avec le
      // total sur un an de la boîte, et avec l'export.
      lireDetail ? detailAchats({ resume: 'Voir les achats →', titre: `Détail du calcul · ${nomGroupe}`, charger: () => lireDetail(ids).then((ls) => ls.map((l) => {
        const id = String(l.article_fournisseur_id);
        const sansA = horsDernier.has(id), sansB = horsMoyen.has(id);
        return sansA || sansB ? { ...l, ...(sansA ? { ecart_unitaire: null, surcout_ligne: null } : {}), ...(sansB ? { ecart_unitaire_moyen: null, surcout_ligne_moyen: null } : {}) } : l;
      })), calculs: liste, lettres,
        articles: new Map(photo.map((x) => [x.article.id, x.article.designation])), groupe: true, libelle: nomGroupe, jour: fenetrePeriode().au }) : null);
  }
  /** Chiffres de chaque article sur la période de l'espace (plan C8 : 12 ou 24 mois ; ceux de « Prix et hausses »), ordre des articles (dépense décroissante ; à égalité, l'ordre d'ouverture) et courbes. */
  function rangerPrix(l) {
    const f = fenetrePeriode();
    const dedans = l.filter((x) => x.date_prix >= f.du && x.date_prix <= f.au);
    const chiffres = new Map(photo.map((x) => [x.article.id, chiffresPrix(dedans.filter((y) => y.article_fournisseur_id === x.article.id))]).filter(([, c]) => c !== null));
    // C12 (règle commune des lettres, Q10 « par poids ») : l'ordre, la lettre ET la couleur viennent de lettresDuGroupe (achatscommun/lettres.js), comme dans Prix et
    // hausses : dépense sur la période de l'espace, à égalité le nom du fournisseur puis l'identifiant ; les articles hors du groupe enregistré (suggestions,
    // nouveaux) après, par la même règle.
    lettresGroupe = lettresDuGroupe(photo.map((x) => ({ article_fournisseur_id: x.article.id, fournisseur: x.fournisseur, horsGroupe: !(reference && estLienValide(x, reference.id)) })), l, f);
    const ordre = [...lettresGroupe.keys()];
    return { lignes: l, chiffres, ordre };
  }
  /** Coefficient tapé d'un article (null s'il est vide ou invalide). */
  function coefficientTape(id) {
    const v = saisies[id] ? verifierCoefficient(saisies[id].coefficient).valeur : undefined;
    return v === undefined || v === null || !(v > 0) ? null : v;
  }
  /**
   * C2 : la liste des unités arrive (ou est déclarée illisible : null). Le champ « Unité » se pose ; l'unité d'ouverture (A44) est recalculée et les « Coef. » que la personne
   * n'a pas touchés suivent (même pré-remplissage que si la liste avait déjà été lue) ; les ⓘ de la comparaison et de la courbe aussi.
   */
  function recevoirUnites(liste) {
    unitesListe = liste;
    unite = champUniteCreation(depuisCreation, unitesListe).valeur;
    const avant = uniteOuverture;
    uniteOuverture = calculerUniteOuverture();
    if (uniteOuverture !== avant && !dejaRapproches) {
      const anciennes = saisiesDepart(photo, avant, null);
      const nouvelles = saisiesDepart(photo, uniteOuverture, null);
      for (const [id, l] of lignes) {
        if (!saisies[id] || !nouvelles[id] || saisies[id].coefficient !== anciennes[id]?.coefficient) continue; // déjà tapé par la personne : gardé
        saisies[id] = { ...saisies[id], coefficient: nouvelles[id].coefficient };
        poserContenu(id, nouvelles[id].coefficient);
      }
      blocTableauCommun.mettre({ info: iconeInfoComparaison(uniteInfo()), corps: tableau });
      blocCourbeCommun.mettre({ info: iconeInfo(texteInfoCourbe(uniteInfo()), 'Évolution des prix'), corps: courbe.racine });
    }
    poserChampUnite();
    actualiser();
  }
  void (async () => {
    // C2 : la liste des unités (une seule lecture par ouverture de l'écran ; le plus souvent déjà lue : aucun appel), seulement pour une création, EN MÊME TEMPS que la
    // relecture des articles (relecture Fable de la PR 1150) ; le chargeur ne lève jamais (panne : { erreur }).
    if (!reference && unitesListe === undefined) void chargerUnites().then((r) => { if (actif) recevoirUnites(r?.unites ?? null); });
    // C3-2a : article interne existant : les liens validés avant le dernier changement d'unité (lecture à part ; en échec ou base sans 097 : rien à renvoyer, comme avant).
    if (reference?.id && lireImpact) {
      void Promise.resolve().then(() => lireImpact(reference.id)).then((r) => {
        if (!actif) return;
        const le = r?.etat === 'ok' ? r.impact?.unite_changee_le ?? null : null;
        aRevalider = photo.filter((x) => estLienValide(x, reference.id) && lienAvantChangementUnite(x.rapprochement?.valide_le, le)).map((x) => x.article.id);
        if (aRevalider.length > 0) actualiser();
      }).catch(() => {});
    }
    try {
      const fraiches = await unNouvelEssai(() => relire(ids));
      if (!actif) return;
      const changes = articlesChanges(photo, fraiches);
      // A45 : fenêtre ouverte depuis une liste pas encore à jour, et ces articles sont DÉJÀ rapprochés ensemble (le rapprochement vient d'être enregistré) :
      // rien à écrire, et on le dit (« Ces articles sont déjà rapprochés : rien à enregistrer. ») au lieu de « quelqu'un d'autre les a modifiés ».
      const memeGroupe = fraiches.length === photo.length && fraiches.length >= 2 && fraiches.every((x) => estLienValide(x) && x.rapprochement.article_reference_id === fraiches[0].rapprochement.article_reference_id);
      // Les articles internes vus dans la relecture (créés entre-temps) comptent pour les vérifications du nom.
      for (const x of fraiches) if (x.reference && !refs.some((r) => r.id === x.reference.id)) refs = [...refs, x.reference];
      if (changes.length > 0 && memeGroupe) {
        // La fenêtre montre l'association telle qu'elle est : son nom et les coefficients enregistrés (aucune erreur « Indique le coefficient » sur des lignes déjà faites).
        perime = true; dejaRapproches = true; vus = fraiches;
        saisies = saisiesDepart(fraiches, uniteOuverture);
        for (const id of lignes.keys()) poserContenu(id, saisies[id]?.coefficient ?? '');
        if (fraiches[0].reference?.nom) { nom = fraiches[0].reference.nom; champNom.value = nom; }
      }
      else if (changes.length > 0) { perime = true; erreur = messageArticlesChanges(changes.length); }
      relecture = 'faite';
    } catch (e) { console.warn('Association : relecture impossible à l’ouverture', e?.code ?? e?.message); if (actif) relecture = 'echec'; }
    if (actif) actualiser();
    if (!actif) return;
    if (lirePrix) { await lireLesPrix(true); await lireLesSurcouts(); return; }
    cartesBase = null; // sans lecture des prix (appel d'avant D16), pas de lecture du surcoût : la ligne dit G4 si la bande est là
    try { const v = await unNouvelEssai(() => lireVilles(ids)); if (actif) { villes = v; actualiser(); } } catch (e) {
      console.warn('Association : villes illisibles', e?.code ?? e?.message);
      if (actif) { villes = 'erreur'; actualiser(); }
    }
  })();

  return {
    fermer: () => { if (actif) { actif = false; fermerFenetre(true); } },
    // Pour le montage dans une page (sous-onglet) : le corps, les éléments du pied, et l'arrêt sans appeler `surFerme` (la page est quittée).
    formulaire, pied, titre: titreDeLaFenetre,
    // Vrai tant qu'« Enregistrer » écrit ou relit : « Refuser la suggestion » est alors grisé.
    occupe: () => enCours || envoi,
    actualiser: () => actualiser(),
    arreter: () => { if (actif) { actif = false; courbe.liberer(); notesRanger?.arreter(); } },
  };
}

/** La fenêtre « Association » (elle reste : repli sans onglets, et ouverte depuis la fenêtre « Groupe » / « Modifier »). Même corps que le sous-onglet « Rapprochement » (`monterAssociation`). */
export function ouvrirAssociation(options) {
  const a = construireAssociation({ ...options, mode: 'fenetre' });
  return { fermer: a.fermer };
}

/**
 * Le sous-onglet « Rapprochement » (rang 4 des onglets à deux niveaux, dessins C2 / C2b / C3) : le MÊME corps que la fenêtre (mêmes lectures, mêmes écritures, mêmes textes), monté dans `conteneur` au lieu d'une fenêtre.
 * `options` : celles de `ouvrirAssociation` plus
 *  titre        : le titre de l'en-tête (« Nouvel article » ou le nom de l'article interne) ; sousTitre : « Rapprochement · suggestion de l'IA » ;
 *  suggestion   : vrai si l'IA a proposé ce groupe (bandeau bleu + « Refuser la suggestion » ; sinon un seul « Annuler », pas de bandeau) ;
 *  refuser()    : « Refuser la suggestion » confirmé : rend une promesse, ne lève jamais d'exception de contrôle (une panne est dite dans l'onglet, rien n'est perdu) ;
 *  surFerme()   : « Annuler » (rien n'est écrit, aucune suggestion refusée).
 * Rend { arreter } (la page est quittée : une réponse tardive est ignorée).
 */
export function monterAssociation(conteneur, { titre, sousTitre = 'Rapprochement', suggestion = false, refuser = null, ...options }) {
  let confirmation = false;
  let refusEnCours = false;
  let pret = false;
  // « Refuser » et « Enregistrer » n'écrivent jamais en même temps : l'un grise l'autre (et « Annuler ») tant qu'il travaille.
  const a = construireAssociation({ ...options, mode: 'onglet', libelleEnregistrer: 'Enregistrer le rapprochement', bloque: () => refusEnCours, surEtat: () => { if (pret) majRefus(); } });
  const [blocEnregistrement, boutonRetour, boutonEnregistrer, blocRien] = a.pied;
  const avatar = h('span', { class: 'avatar-initiales avatar-organisation ff-avatar', style: { '--taille': '52px' }, 'aria-hidden': 'true' }, '+');
  const messageRefus = h('p', { class: 'erreur', role: 'alert', hidden: true, dataset: { role: 'refus-erreur' } });
  const boutonRefuser = suggestion && refuser ? h('button', { type: 'button', class: 'bouton bouton-secondaire', dataset: { action: 'refuser-suggestion' }, onclick: () => { confirmation = true; majRefus(); } }, 'Refuser la suggestion') : null;
  const nbArticles = options.depart.length;
  const blocConfirmationRefus = h('div', { class: 'avertissement avertissement-fort dg-refus-confirmation', role: 'alertdialog', 'aria-label': 'Refuser cette suggestion', hidden: true, dataset: { role: 'refus-confirmation' } },
    h('b', {}, 'Refuser cette suggestion ?'), ` Les ${nbArticles} articles resteront dans la liste. `,
    h('button', { type: 'button', class: 'bouton bouton-secondaire bouton-petit', dataset: { action: 'refus-annuler' }, onclick: () => { confirmation = false; majRefus(); } }, 'Annuler'),
    h('button', { type: 'button', class: 'bouton bouton-principal bouton-petit', dataset: { action: 'refus-confirmer' }, onclick: () => { void faireRefuser(); } }, 'Refuser'));
  function majRefus() {
    blocConfirmationRefus.hidden = !confirmation;
    const occupe = refusEnCours || a.occupe();
    if (boutonRefuser) boutonRefuser.disabled = occupe;
    for (const b of blocConfirmationRefus.querySelectorAll('button')) b.disabled = occupe;
  }
  async function faireRefuser() {
    if (refusEnCours || !refuser) return;
    if (a.occupe()) return; // « Enregistrer » écrit : on ne refuse pas en même temps
    refusEnCours = true; messageRefus.hidden = true; majRefus(); a.actualiser();
    try { await refuser(); } catch (e) { messageRefus.hidden = false; messageRefus.textContent = messageErreur(e); confirmation = false; } finally { refusEnCours = false; majRefus(); a.actualiser(); }
  }
  const bandeauIA = suggestion ? h('p', { class: 'dg-bandeau-ia', role: 'status', dataset: { role: 'bandeau-suggestion-ia' } }, icone('sparkles', { taille: 16 }), h('b', {}, 'Suggestion de l’IA : '), `ces ${nbArticles} articles semblent être le même produit. Vérifie, puis enregistre ou refuse.`) : null;
  const entete = h('header', { class: 'ff-tete dg-entete-onglet' }, avatar,
    h('div', { class: 'ff-titre' }, h('h2', { tabIndex: -1, dataset: { role: 'rapprochement-titre' } }, titre), h('p', { class: 'aide', dataset: { role: 'rapprochement-sous-titre' } }, `${sousTitre} · ${suggestion ? 'suggestion de l’IA' : 'choisi par toi'}`)),
    h('div', { class: 'ff-actions dg-actions-onglet' }, boutonRefuser, boutonRetour, boutonEnregistrer));
  const page = h('div', { class: 'page page-rapprochement-onglet', dataset: { role: 'onglet-rapprochement', module: 'achats' } },
    entete, bandeauIA, blocConfirmationRefus, messageRefus, a.formulaire, h('div', { class: 'dg-pied-onglet' }, blocEnregistrement, blocRien));
  conteneur.replaceChildren(page);
  pret = true;
  majRefus();
  return { arreter: a.arreter, fermer: a.fermer };
}
