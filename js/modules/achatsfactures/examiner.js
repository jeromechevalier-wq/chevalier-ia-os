// Page « Examiner » d'une facture (module Achats « Factures », PR 8b) : le PDF à gauche, les champs, les lignes, « Nos contrôles » et la décision à droite. PR A d'Achats (03/12/2026) : plus de score sur 100, plus d'information d'e-mail : l'écran est le même quel que soit le canal d'arrivée (D35, D37, D38).
// Sur téléphone : une page à la fois (deux onglets, « Facture » et « Vérifications »), jamais de défilement horizontal.
// LECTURES : seulement par le client de la base (donnees-examiner.js) ; ÉCRITURES (enregistrer l'agence, rejeter, annuler le rejet, créer une agence, rouvrir, relier, changer de chantier) : seulement par la couche des actions métier ; n8n garde les règles.
// Une lecture porte un numéro : la réponse d'une lecture plus récente (ou d'un écran quitté) est ignorée. La page est relue après chaque écriture. Trois cas partout : chargement, cas vide (facture introuvable), cas d'erreur avec « Réessayer ».
import { garderDefilement } from '../../os/hauteur-retenue.js';
import { h, icone, iconeInfo, remplir, confirmer, toast, lirePreference, ecrirePreference, valeurManquante, zoneSuppression } from '../../os/ui.js';
import { lien, naviguer } from '../../os/router.js';
import { clientBase, actionsBase, verifierAcces, obtenirBadge } from '../../os/acces-base.js';
import { MODE_EMULATEURS } from '../../os/firebase.js';
import { CODES_A_RECHARGER } from '../../os/actions-metier.js';
import { annoncer } from '../../os/bonnes-nouvelles.js';
import { annoncerCompteur } from '../../os/badges.js';
import { fournirClients } from '../achatscommun/clients-chantiers.js';
import { relireApresDecision } from './compteur-menu.js';
import { creerDonnees, ficheDeFacture, nomCourtDeFacture } from './donnees.js';
import { enteteListe } from '../crm/barre-liste.js';
import { creerDonneesExaminer, lireContenuFiche } from './donnees-examiner.js';
import { creerZonePdf } from './pdf-lecteur.js';
import { creerCadreJoindre } from './joindre-pdf.js';
import { colonnesUtiles, bonsDe, intertitres, aDesBonsLisibles, BULLE_BL_NON_RELEVE, prixImprime, fraisImprime, aDeuxPrix, lectureQuiColle } from './lignes-facture.js';
import { TEXTES_REPERES, indexerReperes, rangeeReperable, etatReperes, rangeesCliquables, cadresDeLignesPermis, cadresDeChamp, sansCadreDeLigne, estEcoContribution, CHAMPS_REPERABLES, cadresDeLigne, cadresDeBon, cadresAPoser, cadresDeLigneEtDeSonBon, premiereLigneDuBon, ligneDuBon, autresLignesDuBon, statutReperes, bulleReperes, etiquetteLigne, etiquetteBon, phraseReperes } from './reperes-facture.js';
import { chargement as chargementListe, etatErreur, etatVide } from './composants.js';
import { marquerIbanAcquittes, aUnIbanAComparer, controlerFacture, problemeLecture, synthese, sirenDe, tvaUeDe, numeroFournisseurAffiche, controlesApresDecision, factureDeFournisseurEssai, acquittable, EXPLICATION_OBLIGATOIRE, constatDe, normaliserRaison, saisieSansNumero } from './controles.js';
import { etiquetteTest } from '../achatscommun/essai.js';
import { modeTestAllume, surModeTest } from '../../os/mode-test.js';
import { demanderSuppression, direSupprime, MOTS_SUPPRESSION } from './suppression.js';
import { chargerIdentiteEspace } from '../achatscommun/identite-espace.js';
import { enDepassement, enDiscussion, petitsBandeaux, bandeauxFacture, depassementsParLigne, mentionLigne, confirmationAccepter, messagePrixAccepte, corpsLigne, TITRE_ACCEPTER_PRIX, MESSAGE_A_NEGOCIER, MESSAGE_DEJA_A_NEGOCIER, TEXTES as TEXTES_NEGOCIER, discussionEnCours, negociationEnCoursOuverte, discussionTerminee, sansNouvelleNegociation, prixConvenuDuBandeau, articleAvecReference, PHRASE_CLOTURE, TITRE_CLORE } from '../achatscommun/a-negocier.js';
import { fenetreResultat } from '../achatscommun/fenetre-resultat.js';
import { fenetreOuvrirNegociation, messageOuverture, TEXTES_OUVRIR } from '../achatscommun/fenetre-ouvrir-negociation.js';
import { recompterNegociations, recompterHaussesATraiter } from '../achatscommun/periode-base.js';
import { dessinerBandeauxPrix } from './bandeau-prix.js';
import { champOuTiret } from './courriel.js';
import { ouManque, valeurManque } from '../achatscommun/donnee-manquante.js';
import { alerteNomFournisseur, offreLiaison, PHRASE_PAS_ALLUME, MESSAGE_ROUVERTE, MESSAGE_RELIEE, CODES_LIAISON_PERIMEE,
  BULLE_AGENCE_MANQUANTE, MENTION_REPRISE, TEXTE_CONFIRMATION,
  offreChangementChantier, MESSAGE_CHANTIER_CHANGE, RAISON_CHANGEMENT_SUPABASE, PHRASE_MEME_CHANTIER, CODES_CHANGEMENT_PERIME } from './decision.js';
import { filtrerOptions, optionsChantiers, optionsAgences, agenceRetenue, champsAgenceDepuis, decouperSurligne, libelleAgence, repriseProposable, phraseChantierFerme, libelleChantier } from './agences.js';
import { GENRE_CHANTIER, GENRE_ENTREPRISE, favorisEnTete } from '../achatscommun/favoris.js';
import { chargerFavoris, estFavori, marqueFavori } from '../achatscommun/favoris-partages.js';
import { fenetreControles, fenetreMotif, fenetreAgence, fenetreNouveauChantier, fenetreLiaison, fenetreChangementChantier, fenetreAction, MESSAGE_PAR_DEFAUT } from './fenetres.js';
import { partDepuisPosition, bornerPart, lirePartMemorisee, PAS_CLAVIER, PART_MIN, PART_MAX, CLE_STOCKAGE, doitEmpiler } from './separateur.js';
import { dessinerEtatAcces, PHRASE_TEST_PAR_FOURNISSEUR, TEXTE_CONFIRMER_TEST, TEXTE_CONFIRMER_PLUS_TEST } from './ecran.js';
import { navigateurDocuments } from '../achatscommun/navigateur-documents.js';
import { creerSuiviLecture, saisieEnCours, TEXTE_LECTURE_LONGUE } from './suivi-lecture.js';
import { euros, eurosFacture, dateFr, dateHeureFr, estAvoir, nomFournisseur, nomFournisseurAffiche, nomLuDifferent, DUREE_MESSAGE, DUREE_ANNULATION, BULLES_FACTURE, lecturePasFinie } from './logique.js';
// Spec 10, PR 10c : « ✕ Rejeter » (fenêtre commune fenetre-rejet.js), la facture suivante et la vignette « Annuler » de 8 s.
import { fenetreRejet } from './fenetre-rejet.js';
import { TEXTES_REJET, PHRASE_MAX, DUREE_ERREUR_ANNULATION, corpsRejet, motifEnTexte, factureApresRejet, nomFactureRejetee, texteVignetteRejet, texteOuvrir, texteRemise } from './rejet-logique.js';
import { ordreAutour, encoreATraiter, ouvrirParLaListe, retirerDeOrdre, annoncerFactureRemise, surFactureRemise } from './suite-factures.js';
import { adresseFacture } from './onglets-liens.js';
import { TEXTES_MEME, phraseConfirmee, bilanDefaire, messageRefusDefaire } from './meme-facture-logique.js'; // 198 (R9d)
import { adresseDeVue } from './vues.js';
import { bulleEtatEtiquettes, LIBELLE_ETAT_ETIQUETTES } from '../achatscommun/nature-ligne.js';
import { feuilleCommune } from '../achatscommun/feuille-commune.js';
// LF-d (16/12/2026) : dans CE tableau, l'unité s'écrit une fois, dans « Qté » (« 33,6 m »), et plus dans les prix (exception écrite dans docs/consignes-ui.md).
import { libelleUniteAchat, BULLE_UNITE_NON_LUE } from '../achatscommun/unite-achat.js';
import { quantiteUnite } from '../achatscommun/contestations.js';
import { formater } from '../achatscommun/formats-prix.js';
import { creerCorrections } from './corrections.js';
import { creerGestesDoublon } from './doublon-gestes.js';
import { creerHistoriqueFacture } from './historique-facture.js';
import { creerContactLu } from './contact-lu-vue.js';
import { compteLecteur } from '../achatscommun/compte-lecteur.js';
import { alerteComptee } from './pastilles.js';
import { dessinerBandeauControles } from './bandeau-controles.js';
import { direNonRelie, preparerCaseClient } from '../achatscommun/chantier-client.js';
import { lireContactsFournisseur } from '../achatscommun/negociation-fournisseur-donnees.js';
import { creerGestesNegociation } from '../achatscommun/negociation-fournisseur-gestes.js';
import { dessinIban, messageRefusIban } from './iban-reconnu.js';
import { emplacementEcheances } from '../achatscommun/echeances-liees.js';
import { dessinAjoutNom, messageRefusNom, montreNomLu, BULLE_TITRE_DESTINATAIRE } from './nom-entreprise.js';
import { remplacerAliasEcran } from '../../os/comptes-maison.js';
import { BULLE_SIREN, BULLE_LIGNE_VIDE, BULLE_AJOUTEE, correctionEnVigueur } from './corrections-logique.js';
// AF3b (16/12/2026) : l'étape « Chantiers » (ronds, toute la facture, bon par bon), dans ses propres fichiers.
import { creerEtapeChantiers } from './affectation-etape.js';
import { creerEtapeBons } from './bl-etape.js';
import { creerDonneesBl } from './bl-donnees.js';
import { MOTS_BL, blAffichable } from './bl-logique.js';
import { creerDonneesAffectation } from './affectation-donnees.js';
// PERF1 · P5 : la page d'une facture vite (réserve de lectures, appel unique, instantané, chargement qui survit à l'écran) : page-rapide.js.
import { creerPageRapide } from './page-rapide.js';
// Spec 10, PR 10d : l'étiquette d'état (etatAffiche), la fiche d'une facture rejetée (bandeau, cases grisées) et « Annuler le rejet ».
// A4 « fiche sans Rouvrir » (22/12/2026, brief FICHE-SANS-ROUVRIR, PR B1a) : étape « 1 · Contrôles », phrase « compte depuis le … », case « Agence » de « La facture », plus de carte « Décision ».
import { resumeControles, phraseComptage, etiquetteDuTitre, valeurCaseAgence, crayonAgencePossible, auteurDeLAgence, TEXTES_FICHE_COMPTE, DUREE_AGENCE_CHANGEE } from './fiche-sans-rouvrir-logique.js';
import { niveauPastille, passeLesControles, pourquoiPasEncore } from './pastilles.js';
// « Plus de validation » (PR B2, 23/12/2026) : tout ce qui suit l'interrupteur de l'espace (`allume()`) ; éteint, la fiche est celle d'avant.
import { lireInterrupteur, oublierInterrupteur, TEXTES_SANS_VALIDATION } from '../achatscommun/sans-validation.js';
import { MOTS_ETAPE } from './affectation-mots.js';
// La liste de choix unique (23/12/2026) : la case « Agence » se branche sur le gabarit commun (liste, quatre états, coche verte, étoile et trois réglages de l'IA).
import { caseChoix, etatDeChoix, sousCase, ouvrirListe } from '../regles/liste-choix.js';
import { creerReglageIA } from '../regles/etoile.js';
import { creerDonneesRegles, estAbsent } from '../regles/donnees.js';
import { creerEtoilesLiens } from '../regles/etoile-lien.js';
import { TEXTES_ETOILE, TEXTES_LIEN_IA } from '../regles/textes.js';
import { dessinPoint, TEXTES_ACQUITTER } from './points-acquittes.js';
import { PHRASE_ACCEPTEE } from './corrections-logique.js';
import { etatDeFiche, motEtatDeFiche, bandeauRejet, titreBandeauRejet, texteOriginal, valeurCaseRejetee, phraseAnnulationValide, messageErreurAnnulation, texteFinAnnulation, ecritRejetAnnule, TEXTES_FICHE_REJETEE } from './fiche-rejetee-logique.js';

const MESSAGE_LECTURE = 'Impossible de charger cette facture. Vérifie ta connexion, puis réessaie.';
const MESSAGE_AFFICHAGE = 'Impossible d’afficher cette facture. Réessaie.';
const MESSAGE_INTROUVABLE = 'Cette facture est introuvable : elle a peut-être été retirée.';
const ICONE_ETAT = { ok: 'circle-check', alerte: 'triangle-alert', anomalie: 'circle-x', indisponible: 'info' };
const TEXTE_ETAT = { ok: 'Tout va bien', alerte: 'À vérifier', anomalie: 'Anomalie', indisponible: 'Non vérifié' };
const messageDe = (e) => (e instanceof Error && e.message ? e.message : MESSAGE_PAR_DEFAUT);
/** A30 (29/11/2026) : après une écriture RÉUSSIE, la relecture peut encore rendre la facture d'avant (le service qui écrit a répondu « ok » avant que la lecture voie le changement).
 *  On relit alors encore, après ces délais (ms) ; si rien n'a changé, la page garde ce que le serveur a confirmé (jamais l'ancien état). */
export const DELAIS_RELECTURE_MS = [300, 700, 1500];
const attendre = (ms) => new Promise((r) => { setTimeout(r, ms); });
// Ce que chaque geste réussi change dans la facture (A30) : `attendu` = la lecture le montre déjà ; `corriger` = l'appliquer à la facture lue. Jamais l'identité : `decide_par` reste celui lu.
/** Relier à un chantier. */
export const ecritReliee = (chantier) => ({
  attendu: (f) => f.chantier_id === chantier.id,
  corriger: (f) => ({ ...f, chantier_id: chantier.id, chantiers: chantier.nom ? { nom: chantier.nom } : f.chantiers ?? null }),
});
/** Rouvrir : la facture redevient « à valider » (la base remet aussi agence et chantier à vide). */
export const ECRIT_ROUVERTE = Object.freeze({
  attendu: (f) => f.statut === 'a_valider',
  corriger: (f) => ({ ...f, statut: 'a_valider', date_decision: null, decide_par: null, chantier_id: null, chantiers: null, etablissement_id: null, motif_refus: null, acceptee_malgre_alerte: false, motif_acceptation: null }),
});
/** Refuser (page seule, hors de la pile). */
export const ecritRefusee = (motif) => ({
  attendu: (f) => f.statut === 'refusee',
  corriger: (f) => ({ ...f, statut: 'refusee', motif_refus: motif ?? f.motif_refus ?? null }),
});
const nombre = (n) => (typeof n === 'number' && Number.isFinite(n) ? n.toLocaleString('fr-FR', { maximumFractionDigits: 3 }) : '—');
/** A21 : le chiffre du menu suit chaque écriture réussie (jamais attendu, jamais bloquant). Hors de la page : la vignette du rejet s'en sert aussi après l'arrêt de la page. */
const relireCompteurMenu = () => { void relireApresDecision(() => creerDonnees({ client: clientBase, actions: actionsBase }).compterFacturesAValider(), annoncerCompteur); };
/** Spec 10 (C7) : la vue ouverte après un rejet quand il n'y a pas de facture suivante : « À traiter ou en cours » (aujourd'hui la vue `a-controler`, renommée par la PR de la liste). */
export const VUE_APRES_REJET = 'a-controler';
// « Marquer comme test » sur la page d'une facture (29/12/2026, seulement en Mode test) : les mots de la liste.
const TEXTES_TEST = Object.freeze({
  marquer: 'Marquer comme test', demarquer: 'Ce n’est plus un test',
  marquee: 'Facture marquée « test »', demarquee: 'Ce n’est plus une facture de test',
});
/**
 * Spec 10, PR 10c (C7, dessin 4) : la vignette « ✓ Facture <nom> rejetée · Annuler » pendant 8 s (le message commun de ui.js, comme les autres vignettes « Annuler »).
 * Elle survit à la page (la facture suivante est déjà ouverte) : « Annuler » annule le rejet par la porte, avec la phrase fixe du journal, puis « Remis en place » et le lien « Ouvrir <nom> » ;
 * on reste sur la page ouverte. Une annulation ratée : message rouge 6 s (la facture reste rejetée, rien n'est perdu).
 */
export function vignetteRejet(id, nom, { avaitChoix = false, annuler = (factureId, phrase, options) => creerDonneesExaminer({ client: clientBase, actions: actionsBase }).annulerRejet(factureId, phrase, options) } = {}) {
  toast(texteVignetteRejet(nom), { duree: DUREE_ANNULATION, action: { libelle: 'Annuler', surClic: async () => {
    let reponse;
    try { reponse = await annuler(id, TEXTES_REJET.annulationPhrase, { avaitChoix }); } catch (e) {
      console.warn('Rejet : annulation impossible', e?.code ?? e?.message);
      toast(TEXTES_REJET.annulationErreur, { type: 'erreur', duree: DUREE_ERREUR_ANNULATION });
      return;
    }
    relireCompteurMenu();
    annoncerFactureRemise(id); // relecture Fable (6) : la liste des factures, ou la fiche de cette facture, si elle est à l'écran, se relit (la ligne revient)
    toast(texteRemise(reponse), { duree: DUREE_MESSAGE, lien: { href: lien(adresseFacture(id)), libelle: texteOuvrir(nom) } }); // C11 : la réponse dit si l'agence ou le chantier d'avant a disparu
  } } });
}
// M16 : quand la ligne se corrige, la bulle d'une case vide dit quoi faire.
const BULLE_QUANTITE = 'Cette ligne n’a pas de quantité lue : clique ✎ pour la saisir.';
const BULLE_PRIX = 'Cette ligne n’a pas de prix lu : clique ✎ pour le saisir.';

/**
 * Monte la page dans `conteneur` pour la facture `factureId`. Renvoie la fonction d'arrêt.
 * `options` (vue « Valider à la suite », pile.js) : `actionsTete` = éléments ajoutés à droite de l'en-tête (compteur, « Passer ») ;
 * `surDecision()` = appelée après un refus (rejet) RÉUSSI, à la place de la relecture de la page (la pile montre alors la facture suivante).
 * Un échec garde la page telle quelle, avec son message, comme sans `options`.
 * `surOccupation(vrai/faux)` = prévenue quand une écriture commence ou finit (la pile désactive alors « Passer » : quitter la page en pleine décision perdrait le résultat).
 * `surPerimee()` = la facture n'est plus à valider ici (déjà traitée par quelqu'un d'autre) : le message est montré en toast, puis la pile relit sa liste.
 * `focusTitre` = poser le focus clavier sur le titre (h1) dès que la facture est affichée (la pile, après une décision ou « Passer »).
 * Application Factures (27/11/2026) : `surDecision({ decision, facture, message })` reçoit la décision prise ('refusee') et la facture ; c'est la pile qui dit le message (avec « Annuler ») ;
 * `sansRetour` = pas de flèche vers la liste ; `titreTete(f)` = contenu du titre (le nom du fournisseur devient un bouton qui ouvre sa fiche) ;
 * `surRendu({ etat, f })` = appelée après chaque dessin (etat : 'chargement' | 'acces' | 'erreur' | 'introuvable' | 'ok').
 * `memoirePdf` (A16, 22/12/2026) = { lire(factureId, chemin), garder(factureId, chemin, vue) } : la vue du PDF (page, zoom, position) gardée dans l'onglet de travail (memoire-pdf-onglet.js) ;
 * elle porte aussi `etape` = { lire(factureId), garder(factureId, etape) } (23/12/2026) : l'étape ouverte (Contrôles, Chantiers, Catégories) quand on quitte l'onglet ;
 * une vue gardée pour CETTE facture et CE fichier l'emporte sur l'ouverture à la page du numéro. Sans elle, rien ne change.
 * La fonction d'arrêt renvoyée porte aussi `relire()` : une relecture silencieuse de la facture (voir en bas du fichier).
 */
export function rendreExaminer(conteneur, factureId, options = {}) {
  const { actionsTete = [], navigateur = null, surDecision = null, surOccupation = null, surPerimee = null, sansRetour = false, titreTete = null, surRendu = null, surAgenceCreee = null, memoirePdf = null } = options;
  let focusAPoser = !!options.focusTitre;
  feuilleCommune(); // LF-a : la feuille commune (pilule « Article ») est chargée dès l'ouverture, avant le premier dessin du tableau
  let vivant = true;
  let etatAcces = 'chargement'; // chargement | connecte | non-regle | reconnexion | illisible
  let lecture = 'chargement'; // chargement | ok | introuvable | erreur
  let numeroLecture = 0;
  let d = null; // { f, lignes, meme, chantiers, agences, noteListes }
  // PR 12c-2 : le repère choisi par un clic sur une rangée du tableau « Les lignes » ou sur le titre d'un bon : { type: 'ligne' | 'bon', ligneId, etiquette }. Les cadres se retrouvent à chaque dessin d'après `d.reperes` (jamais relus).
  // A9 (22/12/2026) : un SEUL choix pour toute la fiche, aux étapes aussi (Chantiers, Catégories), Rien de choisi : le numéro de la facture est surligné par défaut (décision du 22/12, 9 h 40).
  let repereChoisi = null;
  let numeroOuvertPour = null;   // la facture dont la visionneuse a déjà été ouverte sur la page de son numéro
  let peutEtreAncienne = false;
  let relectureLongue = false; // la relecture qui suit une correction a dépassé son plafond : phrase + « Réessayer » (corrections.js, relireOccupe)
  let occupe = false;
  let onglet = 'facture';
  let part = lirePartMemorisee(lirePreference(CLE_STOCKAGE, ''));
  let choixChantier = null; // { id, libelle }
  let choixAgence = null;
  let agenceDevinee = false;
  let agenceSansIa = false; // réglage de l'IA de la case « Agence » pour ce fournisseur : « sans IA »
  const regles = options.donneesRegles ?? creerDonneesRegles();
  // 068 : agence et chantier repris de la décision d'avant la réouverture (proposition : rien n'est enregistré). `repriseFaite` : la proposition n'est posée qu'une fois
  // tant que la facture reste « à valider », et seulement quand sa lecture ET les deux listes ont réussi (sinon la relecture suivante réessaie).
  // `agenceTouchee` : un champ que la personne a changé ou vidé n'est jamais rempli par la reprise.
  let agenceReprise = false;
  let chantierRepris = false;
  let repriseFaite = false;
  let agenceTouchee = false;
  let erreurDecision = '';
  // 198 (R9d) : « Ce sont deux factures différentes » : le refus de la porte (sous le bouton) et, après un clic réussi, la réponse gardée tant que cette facture reste à l'écran.
  let erreurMeme = '';
  let memeFaite = null; // { factureId, saisieId, reponse }
  // 23/12/2026 (liste de choix unique) : l'agence choisie que la base n'a pas pu enregistrer (base sans la migration 175) : elle part alors avec la facture, comme avant.
  let agenceVidee = false; // la personne a remis « À choisir » : l'agence devinée ne revient pas sous ses yeux tant que la fiche reste ouverte
  let agencePropose = null; // 177 : { facture, id } : ce que la fiche proposait avant tout geste (id null : rien) ; la porte le range pour les compteurs des Réglages
  let agenceLocale = null;
  let agenceEnCours = false; // l'écriture de l'agence est partie : sa case est occupée
  // Lecture en cours (08/12/2026) : la page se met à jour toute seule (suivi-lecture.js) ; `lectureLongue` : 5 minutes passées, on attend « Vérifier ».
  let lectureLongue = false;
  const suivi = creerSuiviLecture({ verifier: () => verifierLecture(), surDelaiDepasse: () => { lectureLongue = true; rendre(); } });
  /** Lecture légère : rien n'est redessiné tant que la lecture n'est pas finie, ni pendant une écriture ou une saisie (le motif, le chantier et l'agence choisis sont gardés par la relecture). */
  async function verifierLecture({ demandee = false } = {}) {
    if (!vivant || occupe || etatAcces !== 'connecte' || lecture !== 'ok' || !d || !racine.isConnected) return;
    const f = await donnees().lireFacture(factureId);
    if (!vivant || !f || lecturePasFinie(f)?.etat === 'en_cours' || occupe) return;
    if (!demandee && saisieEnCours(racine)) return;
    await charger(true);
  }
  /** Le suivi tourne tant que la fiche montrée est « Lecture en cours » ; dès qu'elle ne l'est plus, il s'arrête. */
  function reglerSuivi() {
    if (lecture !== 'ok' || !d) return;
    if (lecturePasFinie(d.f)?.etat !== 'en_cours') { suivi.arreter(); lectureLongue = false; return; }
    if (!lectureLongue) suivi.demarrer();
  }
  /** « Vérifier » : on regarde tout de suite, et le suivi repart pour 5 minutes. */
  function reprendreSuivi() {
    lectureLongue = false; rendre();
    void verifierLecture({ demandee: true }).catch((e) => console.warn('Facture : vérification de la lecture', e?.code ?? e?.message));
  }
  /** La phrase du haut : un petit rond qui tourne pendant la lecture ; après 5 minutes, le constat et « Vérifier ». */
  function ligneDeLecture(f, probleme) {
    // « L'humain a le dernier mot » : sur une saisie à la main, un PDF joint douteux ne bloque rien ; bandeau jaune (celui de R9d), jamais rouge, et la personne décide.
    if (f.saisie_pdf_douteux === true) {
      if (f.statut === 'refusee') return null;
      return h('div', { class: 'bandeau-meme bandeau-meme-a-defaire', role: 'status', dataset: { role: 'probleme-lecture' } },
        h('p', {}, h('b', {}, `${probleme ?? 'Ce PDF ne ressemble pas à une facture'}.`), ' ',
          f.statut === 'acceptee' ? 'Cette facture compte avec ce que tu as tapé. À toi de voir : garde-la ou rejette-la.'
            : 'Elle n’est pas bloquée : elle peut compter avec ce que tu as tapé. À toi de voir : compte-la ou rejette-la.'));
    }
    if (!probleme || f.saisie_sans_pdf === true) return null; // une saisie sans PDF n'a rien à analyser
    const enCours = lecturePasFinie(f)?.etat === 'en_cours';
    if (enCours && lectureLongue) {
      return h('p', { class: 'aide suivi-lecture', role: 'status', dataset: { role: 'probleme-lecture' } }, h('span', {}, TEXTE_LECTURE_LONGUE),
        h('button', { type: 'button', class: 'bouton bouton-secondaire bouton-petit', dataset: { action: 'verifier-lecture' }, onclick: reprendreSuivi }, 'Vérifier'));
    }
    const attend = lecturePasFinie(f)?.etat === 'en_attente';   // limite du jour : une explication, pas une panne
    return h('p', { class: enCours ? 'aide suivi-lecture' : attend ? 'aide' : 'erreur', role: 'alert', dataset: { role: 'probleme-lecture' } },
      enCours ? h('span', { class: 'rond-lecture', 'aria-hidden': 'true', dataset: { role: 'rond-lecture' } }) : null, probleme);
  }
  let zonePdf = null;
  let cheminPdf = undefined;
  let cadreJoindre = null;   // 194 : « Joindre le PDF » (saisie à la main sans PDF)
  const sansSonPdf = (f) => f.saisie_sans_pdf === true && !f.fichier_path;
  // « À négocier » (051 et 052) : l'alarme « plus cher que le prix de référence » de cette facture. `prix` : { depassements, discussions, lecture, panne } ou null (rien lu) ;
  // `lettres` : Map fournisseur → { lettre, depense } (vide si les dépenses n'ont pas pu être lues) ; `moi` : l'adresse de la personne connectée (« par toi »).
  let prix = null;
  let lettres = new Map();
  let moi = '';
  let erreurPrix = '';
  let erreurPrixArticle = null; // l'article du dernier geste sur un prix : sa phrase d'erreur suit son bandeau
  // A2-3 : « Je reconnais ce nouvel IBAN » / « Ne plus reconnaître cet IBAN » : un seul appel à la fois (bouton éteint), le message d'un refus sous le bouton.
  let ibanEnCours = false;
  let ibanErreur = '';
  // A1 : « Accepter ce nom » (ligne « Destinataire ») : `peutNom` = réponse de la porte alias_client_lire (null : pas encore de réponse ; 'panne' : pas de réponse), une seule
  // demande par page ; `nomOuvert` : l'avertissement est déplié (premier clic sur un nom risqué) ; `nomDemande` : la demande des droits est partie.
  let peutNom = null;
  let nomDemande = false;
  let nomEnCours = false;
  let nomErreur = '';
  let nomOuvert = false;
  // R4, R5 (02/12/2026) : `numeroControle` : le dernier contrôle du prix LANCÉ (c'est lui qui fait foi, même si une relecture plus récente de la facture a échoué avant de
  // lancer le sien) ; `prixEnCours` : le premier contrôle de la page tourne encore (une seule ligne le dit : « Contrôle du prix en cours… » ; N3-A : plus de place réservée pour un bandeau entier).
  let numeroControle = 0;
  let prixEnCours = false;
  /** Nom complet caché d'un bouton de décision : il COMMENCE par le texte visible (« Rejeter la facture F-0001 »). Sans numéro lu : pas d'aria-label inventé. */
  function nomCompletFacture(texte) {
    const n = d?.f?.numero;
    if (!n) return null;
    if (/ la facture$/.test(texte)) return `${texte} ${n}`; // « Rejeter la facture » (bouton de la ligne des étapes) : « Rejeter la facture 123 », le texte affiché puis le numéro
    return /^Rejeter$/.test(texte) ? `${texte} la facture ${n}` : `${texte}, facture ${n}`;
  }
  /** Une écriture commence ou finit : la pile (option `surOccupation`) en est prévenue. */
  function poserOccupe(v) {
    if (occupe === v) return;
    occupe = v;
    if (!v && comptageAVerifier) queueMicrotask(() => { void compterSiPret(); });
    try { surOccupation?.(v); } catch (e) { console.warn('Pile : occupation non transmise', e?.message); }
  }
  /** La facture n'est plus à valider ici : message en toast, puis la pile relit sa liste (option `surPerimee`). */
  function quitterPerimee(message) {
    poserOccupe(false); erreurDecision = '';
    if (!vivant) return;
    if (message) toast(message, { type: 'erreur', duree: DUREE_MESSAGE });
    surPerimee();
  }
  const rapide = creerPageRapide(factureId, { clientBase, sousOuvert: options.sousOuvert, peutRedessiner: () => !occupe && !saisieEnCours(racine) && !corrections.enSaisie(),
    redessiner: () => { if (vivant) void charger(true); }, enEchec: () => { if (vivant && d) { peutEtreAncienne = true; rendre(); } } });
  const donnees = () => creerDonneesExaminer({ client: rapide.client(clientBase()), actions: actionsBase() });
  // M16 : corriger à la main ce qui a été lu (crayons, saisie, avertissements, historique : corrections.js). Après chaque écriture la fiche est relue.
  const corrections = creerCorrections({
    // `rouvrir` : sur une facture REJETÉE, « Annuler le rejet » (la porte rouvrir_facture vide agence et chantier : jamais pour un rejet).
    d: () => d, occupe: () => occupe, poserOccupe, vivant: () => vivant, redessiner: () => rendre(), relire: () => relireJusquauBout().then((r) => { demanderComptage(); return r; }), sansValidation: () => allume(),
    relectureTropLongue: () => { relectureLongue = true; }, delaiRelectureMax: () => (MODE_EMULATEURS && Number(window.__delaiRelectureMaxMs)) || undefined, rouvrir: () => { void (d?.f?.statut === 'refusee' ? annulerLeRejet() : rouvrir()); },
    gestes: () => donnees().gestesDeCorrection(),
    // LF-a : la case « Article » du crayon (porte `suggestions_articles`, étape `choisir_nature`).
    choisirNature: (articleId, nature) => donnees().choisirNatureArticle(articleId, nature),
    // SIREN ou SIRET corrigé : une agence qui n'avait été que devinée est proposée de nouveau, d'après le numéro corrigé.
    surSirenCorrige: () => { if (agenceDevinee) { choixAgence = null; agenceDevinee = false; } },
    // A21 : les trois boutons sous l'alerte « porte déjà ce numéro » (doublon-gestes.js).
    rangeeDoublon: (autreId) => gestesDoublon.rangee(autreId),
  });
  // A21 (dessin v3 du 22/12/2026) : « Comparer les deux factures », « Garder celle-ci », « Rejeter celle-ci » sous l'alerte ; « Comparer » seul dans « Nos contrôles » (28/12).
  const gestesDoublon = creerGestesDoublon({
    d: () => d, occupe: () => occupe, poserOccupe, vivant: () => vivant, redessiner: () => { if (vivant) rendre(); }, relire: () => relireJusquauBout().then((r) => { demanderComptage(); return r; }), donnees: () => donnees(),
    ecrireRejet: (corps) => ecrireRejet(corps), suiteDuRejet: (f, code, phrase) => suiteDuRejet(f, code, phrase),
    apresGarder: (f, autre) => { relireCompteurMenu(); vignetteRejet(autre.id, nomFactureRejetee(nomFournisseurAffiche(f), autre.numero), { avaitChoix: !!(autre.etablissement_id || autre.chantier_id) }); },
    lecteur: () => compteLecteur(), sousOuvert: typeof options.sousOuvert === 'function' ? options.sousOuvert : undefined,
  });
  // Brique A (105) : le bloc « Historique » (arrivée, lectures de l'IA, modèle, coût), lu à part de la facture : une panne ne bloque jamais la fiche.
  const historique = creerHistoriqueFacture({ client: () => rapide.client(clientBase()) });
  // AF3b : l'étape « Chantiers », lue à part de la facture (une panne ne bloque jamais la fiche). Sur une base sans la migration 100, la fiche reste celle d'avant.
  // `reprise` : le chantier d'avant la réouverture (068) est proposé sous « Toute la facture » (« Reprendre »), au lieu d'être posé dans un champ.
  // Étape « Bons de livraison » (23/12/2026) : « Voir le BL » montre le scan À LA PLACE de la facture, dans la même colonne ; le lecteur de la facture reste en place, caché : il garde sa page et son zoom.
  let blVu = null;
  let zoneBl = null;
  function montrerBl(bl) {
    zoneBl?.arreter(); zoneBl = null;
    blVu = bl;
    if (bl?.fichier_path && blAffichable(bl)) zoneBl = creerZonePdf({ chemin: bl.fichier_path, lienPdf: (c) => donnees().lienPdf(c), pageEntiere: true, nom: { zone: 'Bon de livraison en PDF', page: 'du bon de livraison' } });
    if (bl) onglet = 'facture'; // petit écran : la colonne du document passe devant
    rendre();
  }
  // Les bons arrivent parfois après la page : jamais de redessin sous une saisie en cours (il attend qu'elle soit quittée, comme le navigateur « ‹ N sur M › »).
  let bonsEnAttente = false;
  function redessinerBons() {
    if (!(vivant && lecture === 'ok' && d)) return;
    if (!saisieEnCours(racine)) { rendre(); return; }
    if (bonsEnAttente) return;
    bonsEnAttente = true;
    setTimeout(() => { bonsEnAttente = false; redessinerBons(); }, 400);
  }
  const etapeBons = creerEtapeBons({ donnees: () => creerDonneesBl({ client: clientBase(), clientPage: rapide.client(clientBase()), actions: actionsBase() }), redessiner: redessinerBons, lecture: () => compteLecteur(),
    voirBl: (bl) => montrerBl(bl), blVu: () => blVu,
    explique: () => Boolean(d && lePoint('bons_deja_factures')?.acquitte), apresGeste: () => relireBonsAilleurs() });
  const etape = creerEtapeChantiers({
    bons: etapeBons,
    donnees: () => creerDonneesAffectation({ client: rapide.client(clientBase()), actions: actionsBase() }), redessiner: () => { void redessinerApresEtape(); },
    creerChantier: () => creerUnChantier(), reprise: () => (chantierRepris && choixChantier && d?.f?.statut === 'a_valider' ? choixChantier : null),
    actionFiche: () => boutonDesEtapes(), repere: () => repereEtape, controles: () => resumeDesControles(),
    moi: () => moi, // A10 : « validée par toi »
    relireFacture: () => relireChantierDeLaFacture(), fermeture: () => fermetureDesEtapes(), autresPropositions: () => propositionDAgence(),
    memoire: memoirePdf?.etape ?? null, // 23/12/2026 : l'étape ouverte, gardée dans l'onglet
  });
  // Relecture Opus du 17/12 (constat 2) : un geste de l'étape « Chantiers » change l'état calculé (104 : case « chantier ») ; l'étiquette d'état est relue avant de redessiner,
  // sinon elle resterait périmée jusqu'à la relecture suivante. Lecture en échec : `lireEtatIa` rend null (mot de repli), jamais d'erreur.
  // La page est redessinée tout de suite (comme avant : l'étape et le défilement ne bougent pas), puis une seconde fois seulement si l'état relu a changé.
  async function redessinerApresEtape() {
    if (!(lecture === 'ok' && d)) return;
    rendre();
    const id = d.f?.id;
    const avant = d.etatIa;
    let etatIa = avant;
    try { const dn = donnees(); if (typeof dn.lireEtatIa === 'function') etatIa = await dn.lireEtatIa(id); } catch (e) { console.warn('État de la facture : relecture impossible', e?.message); }
    if (!vivant || !(lecture === 'ok' && d) || d.f?.id !== id || d.etatIa !== avant) return;
    if (JSON.stringify(etatIa ?? null) === JSON.stringify(avant ?? null)) return;
    d = { ...d, etatIa };
    rendre();
  }
  // Courrier V1, PR 8 (critère 8.9) : le navigateur « ‹ N sur M › » est le SEUL ajout de cet écran (option `navigateur` : lecture de la liste des factures à valider, navigateur.js).
  // Il est lu une fois, après l'affichage de la facture (jamais avant), et une lecture en échec n'ajoute rien.
  let navFactures = null;
  let navInfo = null; // spec 10 (C7) : la liste d'où l'on vient (`ids`, dans son ordre), pour ouvrir la facture suivante après un rejet
  let navLue = false;
  async function chargerNavigateur() {
    if (!navigateur || navLue) return;
    navLue = true;
    const n = await navigateur();
    if (!vivant || !n) return;
    navInfo = n;
    // Les flèches sont éteintes pendant une écriture ET tant qu'un choix n'est pas validé (agence choisie à la main) : on ne perd jamais ce qui est saisi.
    const choixNonValides = () => Boolean(d?.f?.statut === 'a_valider' && agenceLocale);
    navFactures = navigateurDocuments(n, { enCours: () => occupe || choixNonValides() || corrections.enSaisie() });
    // PERF1 · P5 : après un retour immédiat, on peut déjà écrire quand le navigateur arrive : la page n'est redessinée qu'une fois la saisie quittée.
    const afficherNav = () => { if (!vivant) return; if (saisieEnCours(racine)) { setTimeout(afficherNav, 400); return; } rendre(); };
    afficherNav();
  }

  const racine = h('div', { class: 'page page-examiner page-achats-factures', dataset: { module: 'achats', role: 'examiner' } });
  conteneur.replaceChildren(racine);
  const retour = sansRetour ? null : h('a', { class: 'bouton-icone retour-liste', href: lien('achatsfactures/liste'), 'aria-label': 'Retour aux factures', dataset: { action: 'retour-liste' } }, icone('chevron-left', { taille: 18 }));

  // ------------------------------------------------------------ lecture
  async function verifier(forcer = false, enArrierePlan = false) {
    if (!enArrierePlan) { etatAcces = 'chargement'; lecture = 'chargement'; rendre(); }
    let etat = 'illisible';
    try { etat = (await verifierAcces(forcer)).etat; } catch (e) { console.warn('Accès à la base : vérification impossible', e?.code ?? e?.message); }
    if (!vivant) return;
    etatAcces = etat;
    if (etat === 'connecte') await charger(enArrierePlan); else rendre();
  }

  /** Lit la facture (obligatoire), puis le reste (facultatif : un échec rend le contrôle concerné « non vérifié », jamais vert). `silencieux` : relecture après une écriture.
   *  `ecrit` (A30) = { attendu(f), corriger(f) } après une écriture réussie : tant que la facture lue ne montre pas le changement (`attendu`), on la relit (DELAIS_RELECTURE_MS),
   *  puis on lui applique ce que le serveur a confirmé (`corriger`).
   *  C4 (02/12/2026) : le contrôle du prix (051) ne retarde JAMAIS l'affichage de la page : il part dès que la facture est lue, EN MÊME TEMPS que les autres lectures (R4),
   *  la page s'affiche sans l'attendre, le bandeau arrive ensuite (appliquerPrix).
   *  `attendrePrix` : seulement après un geste sur le prix (à négocier, accepter le nouveau prix, noter un résultat), où le bandeau à jour EST ce que la personne attend. */
  let messageErreur = MESSAGE_LECTURE; // gardé : un redessin ultérieur (le navigateur « N sur M ») montre le même message
  let derniereLecture = null; // la promesse de la dernière lecture lancée (relireJusquauBout)
  function charger(silencieux, ecrit = null, options = {}) {
    const p = chargerUneFois(silencieux, ecrit, options);
    derniereLecture = p;
    return p;
  }
  /** Relecture après une correction : si une autre lecture démarre pendant celle-ci (elle arrête la première), on attend la DERNIÈRE (relecture Fable de la PR 1311). */
  async function relireJusquauBout() {
    let p = charger(true);
    for (;;) { await p; if (!vivant || p === derniereLecture) return; p = derniereLecture; }
  }
  async function chargerUneFois(silencieux, ecrit = null, options = {}) {
    const lecturePage = lirePage(silencieux, ecrit, options);
    const n = numeroLecture; // pris par `lirePage` avant sa première attente
    try { await lecturePage; } catch (e) { if (vivant && n === numeroLecture) enPanne(e); }
  }
  /** Filet : une erreur imprévue (lecture, calcul ou dessin) donne un message et « Réessayer », jamais un « Chargement… » sans fin. */
  function enPanne(e) {
    console.error('Facture : chargement ou affichage impossible', e);
    d = null; lecture = 'erreur'; messageErreur = MESSAGE_AFFICHAGE;
    remplir(racine, retour, etatErreur(messageErreur, () => charger(false)));
    surRendu?.({ etat: 'erreur', f: null });
  }
  async function lirePage(silencieux, ecrit = null, { attendrePrix = false } = {}) {
    const n = ++numeroLecture;
    if (!silencieux) { lecture = 'chargement'; rendre(); }
    await rapide.avantLecture();
    if (!vivant || n !== numeroLecture) return;
    const dn = donnees();
    const interrupteurLu = lireInterrupteur(clientBase()); // PR B2 : ne lève jamais ; gardé 5 minutes
    let f;
    let etatCorrection = null;
    try {
      f = await dn.lireFacture(factureId);
      for (const ms of ecrit ? DELAIS_RELECTURE_MS : []) {
        if (!f || ecrit.attendu(f)) break;
        await attendre(ms);
        if (!vivant || n !== numeroLecture) return;
        rapide.jeter();
        f = await dn.lireFacture(factureId);
      }
      etatCorrection = f?.etatCorrection ?? null;
      if (f && ecrit && !ecrit.attendu(f)) f = ecrit.corriger(f);
    } catch (e) {
      if (!vivant || n !== numeroLecture) return;
      if (e?.code === 'reconnexion') { etatAcces = 'reconnexion'; rendre(); return; }
      console.warn('Facture : lecture impossible', e?.code ?? e?.message);
      if (silencieux && d) { peutEtreAncienne = true; rendre(); return; }
      lecture = 'erreur'; messageErreur = MESSAGE_LECTURE; rendre(); return;
    }
    if (!vivant || n !== numeroLecture) return;
    if (!f) { d = null; lecture = 'introuvable'; rendre(); return; }
    // A10 : l'adresse de la personne connectée, pour « validée par toi » sous un bon (lue une fois, sans attendre ; un échec laisse « par <début de l'adresse> »).
    if (!moi) void obtenirBadge().then((b) => { if (!moi) moi = String(b?.claims?.email ?? ''); }).catch(() => {});
    // R4 : le contrôle du prix part avec la page (il ne lève jamais). Première lecture de la page : rien de l'ancienne lecture n'est montré, une ligne
    // dit que le contrôle tourne ; relecture silencieuse : le bandeau déjà affiché reste jusqu'au nouveau.
    const c = ++numeroControle;
    if (!silencieux) { prix = null; lettres = new Map(); prixEnCours = true; }
    const siren = f.fournisseur_siren ?? sirenDe(f.extraction);
    const gestesAvant = gestesAcquittement;
    const pointsAvant = () => (d?.f?.id === f.id && gestesAvant !== gestesAcquittement ? d.pointsAcquittes : null);
    // La liste des factures de test : lue UNE fois par chargement (« IBAN connu » et « Même contenu » s'en servent). Mêmes conditions et mêmes replis qu'avant.
    let testsTousLus = null;
    const lireTestsTous = () => (testsTousLus ??= dn.lireTestFacture(null));
    const aMarquer = (voisines) => Array.isArray(voisines) && typeof dn.lireTestFacture === 'function' && voisines.some((a) => a.statut === 'acceptee');
    const lectureLignes = dn.listerLignes(f.id);
    const lectureVoisines = siren ? dn.listerMemeFournisseur(siren, f.id) : tvaUeDe(f.extraction) && typeof dn.listerMemeTvaUe === 'function' ? dn.listerMemeTvaUe(tvaUeDe(f.extraction), f.fournisseur, f.id) : Promise.resolve([]);
    const essentielles = Promise.allSettled([
      lectureLignes,
      lectureVoisines,
      dn.listerChantiers(), dn.listerAgences(),
      typeof dn.listerEssais === 'function' ? dn.listerEssais() : Promise.resolve(null),
      typeof dn.lireTestFacture === 'function' ? dn.lireTestFacture(f.id) : Promise.resolve(null),
      f.statut === 'a_valider' && !repriseFaite && typeof dn.lireReprise === 'function' ? dn.lireReprise(f.id) : Promise.resolve(null), chargerIdentiteEspace(),
      typeof dn.lireNomsCourts === 'function' ? dn.lireNomsCourts() : Promise.resolve(null),
      typeof dn.lireCorrectionsFacture === 'function' && etatCorrection ? dn.lireCorrectionsFacture({ id: f.id, etatCorrection }) : Promise.resolve(null),
      typeof dn.lireNaturesLignes === 'function' ? dn.lireNaturesLignes(f.id) : Promise.resolve(null),
      // A2-2 : les IBAN reconnus de CE fournisseur (SIREN affiché, sinon TVA de l'UE) ; absents ou illisibles : liste vide, le contrôle d'avant.
      // A2-3 : la même lecture, avec `lisible` (la vue a été lue sur une base qui la porte) : sans elle, aucun bouton.
      typeof dn.lireIbansReconnusAvecEtat === 'function' ? dn.lireIbansReconnusAvecEtat(siren ? { siren } : tvaUeDe(f.extraction) ? { tvaUe: tvaUeDe(f.extraction) } : null)
        : typeof dn.listerIbansReconnus === 'function' ? dn.listerIbansReconnus(siren ? { siren } : tvaUeDe(f.extraction) ? { tvaUe: tvaUeDe(f.extraction) } : null).then((liste) => ({ liste, lisible: false })) : Promise.resolve({ liste: [], lisible: false }),
      // Spec 10, PR 10d : l'état calculé (étiquette d'état, C8) et, pour une facture rejetée, son rejet (bandeau, C9). Aucune des deux ne lève ; absentes : mot de repli, bandeau sans motif.
      typeof dn.lireEtatIa === 'function' ? dn.lireEtatIa(f.id) : Promise.resolve(null),
      f.statut === 'refusee' && typeof dn.lireRejet === 'function' ? dn.lireRejet(f.id) : Promise.resolve(null),
      // PR 12c-2 : les repères (cadres du PDF) lus avec la page, une seule requête ; lecture manquante (table absente, panne) : liste vide, sans erreur ni nouvel essai.
      typeof dn.lireReperes === 'function' ? dn.lireReperes(f.id) : Promise.resolve(null),
      // A4 : « Cette facture compte … depuis le … » (vue 145) ; ne lève jamais (absente ou panne : « Depuis le – ⓘ »). Une facture rejetée n'en a pas besoin.
      f.statut !== 'refusee' && typeof dn.lireComptage === 'function' ? dn.lireComptage(f.id) : Promise.resolve(null),
      // FOU1 : facture sans SIREN : les factures de l'espace au même numéro (« Doublon ») ; undefined : rien à chercher ; en échec : null (contrôle non fait).
      typeof dn.listerMemeNumero === 'function' ? dn.listerMemeNumero(f).catch((e) => { console.warn('Facture : lecture des factures de même numéro impossible', e?.code ?? e?.message); return null; }) : Promise.resolve(undefined),
      // Acquitter 2 : les points acquittés en vigueur ; ne lève jamais (vue absente ou panne : `lisible` faux, les points restent allumés, aucun bouton).
      typeof dn.lirePointsAcquittes === 'function' ? dn.lirePointsAcquittes(f.id) : Promise.resolve(null),
      // 175 : qui a posé l'agence du moment (« validée par toi » sous la case) ; ne lève jamais (vue absente : l'agence ne s'enregistre pas encore tout de suite).
      f.statut !== 'refusee' && typeof dn.lireAgencePosee === 'function' ? dn.lireAgencePosee(f.id) : Promise.resolve(null),
      // 177 : l'agence que la mémoire propose pour ce dépôt (ou ce SIRET) ; ne lève jamais (vue absente : les propositions d'avant).
      f.statut === 'a_valider' && typeof dn.lireAgenceLue === 'function' ? dn.lireAgenceLue(f.id) : Promise.resolve(null),
      // 178 : l'étoile du texte qui désigne l'agence ; ne lève jamais (vue absente : le réglage par fournisseur d'avant).
      f.statut !== 'refusee' && typeof dn.lireLiensAgence === 'function' ? dn.lireLiensAgence(f.id) : Promise.resolve(null),
      // 179 : les bons déjà sur une autre facture ; undefined (vue absente) : pas de contrôle ; null (panne) : contrôle non fait.
      typeof dn.lireBonsDejaFactures === 'function' ? dn.lireBonsDejaFactures(f.id) : Promise.resolve(undefined),
      // 198 : le bandeau « Cette facture ne compte pas » (seulement pour une facture qui ne compte pas) ; ne lève jamais.
      f.statut !== 'acceptee' && typeof dn.lireMemeConfirmee === 'function' ? dn.lireMemeConfirmee(f.id) : Promise.resolve(null),
      // 29/12/2026 : les factures au point « IBAN » acquitté (elles ne prouvent pas leur IBAN) ; seulement quand cette facture a un IBAN à comparer.
      typeof dn.lireIbansAcquittes === 'function' && aUnIbanAComparer(f) ? dn.lireIbansAcquittes() : Promise.resolve(undefined)]);
    // La file ne laisse partir que 3 lectures à la fois, dans l'ordre des demandes : le contrôle du prix se range donc derrière les lectures ci-dessus, mais SANS attendre leurs réponses (R4 :
    // une seule lecture lente ne doit pas retarder l'alerte de prix). Historique et bons de livraison passent APRÈS tout ce que la page attend ; tout de suite si les réponses sont déjà en
    // réserve (appel unique, retour immédiat : aucun réseau), ou si l'appelant attend le contrôle du prix.
    const controle = lirePrixSur(dn, f);
    if (!attendrePrix) void controle.then((prixLu) => appliquerPrix(prixLu, c));
    // Dès que les voisines sont là : la liste des factures de test (la page l'attend) prend sa place dans la file DEVANT l'étape « Chantiers » (5 lectures ou plus, que la page n'attend pas).
    // Réponses déjà en réserve : l'étape part tout de suite, comme avant.
    const lancerEtape = () => { if (vivant) void etape.charger(f, { silencieux }); };
    if (rapide.servie()) lancerEtape();
    else void lectureVoisines.then((voisines) => { if (aMarquer(voisines)) lireTestsTous().catch(() => {}); }, () => {}).then(lancerEtape); // chaque lecteur garde son propre repli, plus bas
    let suiteLancee = false;
    const lancerLaSuite = () => {
      if (suiteLancee) return;
      suiteLancee = true;
      void historique.charger(f.id, { silencieux });
      void etapeBons.charger(f);
    };
    if (attendrePrix || rapide.servie()) lancerLaSuite();
    const [li, me, ch, ag, es, te, rp, qui, nc, co, nl, ir, ei, rj, rpr, cpt, mn, pa, ap, al, lia, ba, mm, ia] = await essentielles;
    if (!vivant || n !== numeroLecture) return;
    if (attendrePrix) {
      const prixLu = await controle;
      if (!vivant || n !== numeroLecture) return;
      if (c === numeroControle) { prix = prixLu.prix; lettres = prixLu.lettres; prixEnCours = false; }
    }
    const val = (r) => (r.status === 'fulfilled' ? r.value : null);
    const correction = val(co);
    // M16 : `toutesLignes` = ce que la fiche montre (lignes vides et ajoutées comprises) ; `lignes` = celles qui comptent (sans les lignes vides), pour les contrôles.
    const toutesLignes = correction?.lignes ?? val(li);
    // « IBAN connu » ne compte pas les factures de test : on les marque sur les voisines acceptées (lecture en échec : voisines inchangées).
    let voisinesLues = marquerIbanAcquittes(val(me), ia.status === 'fulfilled' ? ia.value : null);
    let testsIllisibles = false; // liste des factures de test illisible : aucun SIREN repris sur une preuve (contrôle « SIRET du fournisseur »)
    if (aMarquer(voisinesLues)) {
      const testsEnLecture = lireTestsTous().catch(() => null);
      lancerLaSuite();
      const testsTous = await testsEnLecture;
      testsIllisibles = !testsTous?.has;
      if (testsTous?.has) voisinesLues = voisinesLues.map((a) => (testsTous.has(a.id) ? { ...a, test: true } : a));
    }
    lancerLaSuite();
    const contenu = await lireContenuFiche(typeof dn.lireTestFacture === 'function' ? { ...dn, lireTestFacture: (id) => (id === null ? lireTestsTous() : dn.lireTestFacture(id)) } : dn, f, voisinesLues, me.status === 'rejected');
    // Contrôles 0 : fournisseur de 500 factures ou plus (voisines null, lecture réussie) : le « Doublon » lit seulement les factures de même numéro (ou même TTC et même date) ;
    // lecture en échec ou encore coupée : null (contrôle non fait, comme avant). Absente de l'accès : undefined (comme avant).
    // A4 : une saisie sans PDF et sans numéro compare le TTC et la date, avec ou sans SIREN.
    const memesDoublon = saisieSansNumero(f) ? await dn.listerMemeSaisie(f).catch((e) => { console.warn('Facture : lecture des saisies semblables impossible', e?.code ?? e?.message); return null; }) : me.status === 'fulfilled' && me.value === null && typeof dn.listerMemeCleDoublon === 'function' ? await dn.listerMemeCleDoublon(f).catch((e) => { console.warn('Facture : lecture ciblée du doublon impossible', e?.code ?? e?.message); return null; }) : undefined;
    const interrupteur = await interrupteurLu;
    if (!vivant || n !== numeroLecture) return;
    d = { f, testsIllisibles, memeConfirmee: val(mm), sansValidation: interrupteur.allume, etatIa: val(ei), rejet: val(rj), comptage: interrupteur.panne ? { etat: 'panne' } : val(cpt), contenu, correction, toutesLignes, natures: val(nl)?.parLigne instanceof Map ? val(nl) : { etat: 'absente', parLigne: new Map() }, lignes: correction?.lignes ? correction.lignes.filter((l) => !l.ligne_vide) : val(li), meme: voisinesLues, ...(memesDoublon !== undefined ? { memesDoublon } : {}), memesNumeroSansSiren: val(mn), pointsAcquittes: pointsAvant() ?? val(pa) ?? { liste: [], lisible: false }, bonsAilleurs: val(ba), essais: val(es), tests: val(te), agencePosee: val(ap), agenceLue: val(al), chantiers: val(ch), agences: val(ag), memeEnEchec: me.status === 'rejected', identite: val(qui), nomsCourts: val(nc), ibansReconnus: Array.isArray(val(ir)?.liste) ? val(ir).liste : [], reconnaissanceLisible: val(ir)?.lisible === true, reperes: Array.isArray(val(rpr)) ? indexerReperes(val(rpr), toutesLignes) : null };   // CAD : null = la lecture des cadres a échoué (jamais confondu avec « aucun cadre »)
    // Le repère choisi ne vaut que pour une ligne encore affichée (lignes remplacées depuis : plus de cadre, jamais celui d'une autre ligne).
    // CAD : une case de l'en-tête (« champ ») n'est attachée à aucune ligne : ce choix survit à la relecture.
    if (repereChoisi && repereChoisi.type !== 'champ' && !(toutesLignes ?? []).some((l) => l.id && String(l.id) === repereChoisi.ligneId)) repereChoisi = null;
    etoileAgence.mettre(val(lia), { nouvelle: etoileAgenceDe !== f.id }); etoileAgenceDe = f.id;
    d.f = nommer(d.f);
    ibanErreur = ''; // la ligne a été relue : l'ancien message ne vaut plus
    // A2-3 : « par toi » (l'adresse de la personne connectée) ; une lecture qui échoue laisse `moi` vide (le texte dit alors « par <début de l'adresse> »).
    if (!moi && (d.ibansReconnus.length || d.pointsAcquittes.liste.length)) { try { moi = String((await obtenirBadge()).claims?.email ?? ''); } catch { moi = ''; } if (!vivant || n !== numeroLecture) return; }
    lecture = 'ok'; peutEtreAncienne = false; relectureLongue = false;
    // Suggestion d'agence : seulement si la personne n'a encore rien choisi (et que son choix existe encore sinon).
    if (choixAgence && d.agences && !d.agences.some((a) => a.id === choixAgence.id)) { choixAgence = null; agenceReprise = false; }
    if (choixChantier && d.chantiers && !d.chantiers.some((c) => c.id === choixChantier.id)) { choixChantier = null; chantierRepris = false; }
    // 175 : l'agence enregistrée dans la base fait foi (une autre personne a pu la changer) ; seul un choix que la base n'a pas pu garder passe avant.
    if (agenceLocale && (f.statut !== 'a_valider' || agenceLocale !== choixAgence?.id)) agenceLocale = null;
    if (f.statut === 'a_valider' && f.etablissement_id && !agenceLocale && d.agences) {
      const a = d.agences.find((x) => x.id === f.etablissement_id);
      choixAgence = a ? { id: a.id, libelle: libelleAgence(a) } : null;
      agenceDevinee = false; agenceReprise = false; agenceVidee = false;
    }
    if (f.statut !== 'a_valider') { repriseFaite = false; agenceReprise = false; chantierRepris = false; agenceTouchee = false; agenceVidee = false; }
    else if (!repriseFaite && rp.status === 'fulfilled' && d.agences && d.chantiers) {
      repriseFaite = true;
      // Lecture en échec (base sans 068, refus, panne) : la page marche comme d'habitude. Après une réouverture sur la même page, la proposition remplace les choix d'avant la décision.
      const { agence, chantier } = repriseProposable(rp.value, d.agences, d.chantiers, f.extraction);
      if (agence && !agenceTouchee && !f.etablissement_id) { choixAgence = { id: agence.id, libelle: libelleAgence(agence) }; agenceDevinee = false; agenceReprise = true; }
      if (chantier) { choixChantier = { id: chantier.id, libelle: libelleChantier(chantier) }; chantierRepris = true; }
    }
    if (!choixAgence && !agenceVidee && d.agences && f.statut === 'a_valider') {
      // 177 : l'agence déjà choisie pour ce dépôt chez ce fournisseur passe avant la déduction ; étoile « sans IA » sur ce texte : rien n'est proposé.
      const lue = f.etablissement_id ? null : d.agenceLue?.ligne;
      const retenue = lue?.agence_proposee_id && d.agences.some((x) => x.id === lue.agence_proposee_id) ? lue.agence_proposee_id : null;
      const id = lue?.raison === 'sans_ia' ? null : retenue ?? agenceRetenue(f, d.agences, d.meme); // B1a : la même règle que la liste et le serveur
      const a = id ? d.agences.find((x) => x.id === id) : null;
      if (a) { choixAgence = { id: a.id, libelle: libelleAgence(a) }; agenceDevinee = !f.etablissement_id; }
    }
    if (f.statut === 'a_valider' && !f.etablissement_id && (agencePropose?.facture !== f.id || agenceProposee())) agencePropose = { facture: f.id, id: agenceDevinee || agenceReprise ? choixAgence?.id ?? null : null };
    // A4 (Décision prise seul n° 2) : à l'arrivée sur la facture, l'étape « Contrôles » s'ouvre d'office s'il reste au moins un point (une fois par facture ouverte).
    etape.proposerControles(f.id, resumeDesControles()?.etat === 'points');
    rendre();
    rapide.ranger();
    void chargerNavigateur();
  }

  /** La facture avec sa fiche fournisseur et son nom court, comme dans la liste (`rattacher`). Agences ou fiches illisibles ou coupées : le nom lu, comme avant. */
  function nommer(f) {
    const fiches = d?.agences?.fiches;
    if (!fiches) return f;
    const { nom_court_fournisseur: _ancien, ...base } = f;
    return { ...base, fiche_fournisseur: ficheDeFacture(f, fiches, d.agences), ...nomCourtDeFacture(f, fiches, d.agences, d.nomsCourts) };
  }

  /** lirePrix qui ne lève jamais : une erreur imprévue vaut une panne (la phrase « Le contrôle du prix de référence n'a pas pu être fait », jamais « rien à signaler »). */
  async function lirePrixSur(dn, f) {
    try { return await lirePrix(dn, f); } catch (e) {
      console.warn('Facture : contrôle du prix de référence impossible', e?.code ?? e?.message);
      return { prix: { depassements: [], discussions: [], lecture: 'ok', panne: true, discussionsFacture: [], negociationsFacture: [], lectureFacture: 'ok' }, lettres: new Map() };
    }
  }
  /**
   * C4 : le résultat du contrôle du prix arrive, pendant ou après l'affichage de la page. Il est appliqué s'il vient du DERNIER contrôle lancé (R5 : une relecture
   * silencieuse plus récente qui a échoué avant de lancer le sien ne le fait pas perdre : sinon la page resterait sans bandeau ET sans phrase d'erreur). La page n'est
   * redessinée que si ce qu'elle montre change ; s'il n'y a rien à montrer, la ligne « Contrôle du prix en cours… » est seulement retirée (une saisie en cours n'est pas dérangée ;
   * N3-A : la zone d'attente ne fait qu'UNE ligne, la page ne remonte donc que de cette ligne, plus de 184 px).
   */
  function appliquerPrix(prixLu, c) {
    if (!vivant || c !== numeroControle) return;
    const avant = signaturePrix();
    prix = prixLu.prix; lettres = prixLu.lettres; prixEnCours = false;
    if (lecture !== 'ok' || !d) return; // la page n'est pas encore dessinée : elle le sera avec ce résultat
    if (signaturePrix() !== avant) { rendre(); return; }
    racine.querySelector('[data-role="controle-prix-en-cours"]')?.remove();
  }
  /** Ce que le contrôle du prix fait VOIR sur la page (vide s'il n'y a ni ligne au-dessus du prix, ni panne). */
  const signaturePrix = () => (prix && (prix.panne || prix.depassements.length || prix.discussionsFacture?.length || prix.lectureFacture === 'panne') ? JSON.stringify([prix, [...lettres]]) : '');
  /**
   * « À négocier » : les lignes de la facture au-dessus du prix de référence et l'état de la négociation de leurs articles (deux lectures : la facture s'ouvre toujours).
   * Vue des lignes absente (base sans 051) : rien, sans erreur. Panne des lignes : `panne` vrai (l'écran le dit, jamais un bandeau faux). État de la négociation : `lecture` vaut
   * 'ok', 'absente' (base sans 052 : « – » ⓘ, les boutons restent) ou 'panne'. Les lettres des fournisseurs ne sont lues que s'il y a quelque chose à montrer.
   */
  async function lirePrix(dn, f) {
    if (typeof dn.lireDepassements !== 'function') return { prix: null, lettres: new Map() };
    let de;
    try { de = { lignes: (await dn.lireDepassements(f.id)).lignes }; } catch (e) { de = { erreur: e }; }
    const panne = Boolean(de.erreur);
    if (panne) console.warn('Facture : contrôle du prix de référence impossible', de.erreur?.code ?? de.erreur?.message);
    const depassements = panne ? [] : de.lignes.map(enDepassement).filter(Boolean);
    let discussions = [];
    let lecture = 'ok';
    if (depassements.length) {
      try {
        const r = await dn.lireDiscussions([...new Set(depassements.map((x) => x.article_fournisseur_id))]);
        if (r.absente) lecture = 'absente'; else discussions = r.lignes.map(enDiscussion).filter(Boolean);
      } catch (e) { lecture = 'panne'; console.warn('Facture : état des négociations illisible', e?.code ?? e?.message); }
    }
    // Petits bandeaux : les négociations NÉES de cette facture (v_discussions filtrée sur la facture) pour les articles qui ne sonnent plus, avec leur désignation, fournisseur et unité
    // (v_negociations, même decision_id). Base sans 052 : rien à montrer (sans erreur) ; lecture en panne : « – » ⓘ avec sa phrase.
    let discussionsFacture = [];
    let negociationsFacture = [];
    let lectureFacture = 'ok';
    if (typeof dn.lireDiscussionsDeFacture === 'function') {
      try {
        const r = await dn.lireDiscussionsDeFacture(f.id);
        if (r.absente) lectureFacture = 'absente';
        else {
          discussionsFacture = r.lignes.map(enDiscussion).filter(Boolean);
          const petits = petitsBandeaux(discussionsFacture, bandeauxFacture(depassements, discussions, f.id), []);
          if (petits.length) negociationsFacture = (await dn.lireNegociations(petits.map((x) => x.discussion.decision_id))).lignes;
        }
      } catch (e) { lectureFacture = 'panne'; discussionsFacture = []; negociationsFacture = []; console.warn('Facture : négociations de la facture illisibles', e?.code ?? e?.message); }
    }
    // Étape 8 des hausses : « Avoir demandé » des négociations ouvertes montrées ici (le total de leur carnet). Rien d'ouvert : rien n'est lu.
    const ouvertes = [...new Set([...depassements.map((x) => discussionEnCours(discussions, x.article_fournisseur_id)), ...discussionsFacture].filter(negociationEnCoursOuverte).map((x) => x.decision_id))];
    const avoirsEnLecture = ouvertes.length && typeof dn.lireAvoirs === 'function' ? dn.lireAvoirs(ouvertes) : null;
    let lues = new Map();
    const presents = [...new Map([...depassements, ...negociationsFacture].filter((x) => x.fournisseur_id).map((x) => [x.fournisseur_id, { fournisseur_id: x.fournisseur_id, fournisseur: x.fournisseur }])).values()];
    if (presents.length) {
      try { const r = await dn.lireLettres(presents); if (r?.fiables) lues = r.lettres; } catch (e) { console.warn('Facture : lettres des fournisseurs illisibles', e?.code ?? e?.message); }
      if (!moi) { try { moi = String((await obtenirBadge()).claims?.email ?? ''); } catch { moi = ''; } }
    }
    const avoirs = await avoirsEnLecture;
    return { prix: { depassements, discussions, lecture, panne, discussionsFacture, negociationsFacture, lectureFacture, avoirs }, lettres: lues };
  }

  // ------------------------------------------------------------ morceaux de page
  // A41 : l'identité de l'espace (réglages de la maison) pour « Destinataire » ; la case « fournisseur d'essai » pour « SIRET ».
  const essaiDe = (f) => factureDeFournisseurEssai(f, d?.essais ?? null);
  // A64 : l'étiquette [TEST] de la facture : lue dans v_factures_test (036) ; sans la vue, son fournisseur de test (affichage seulement).
  const estFactureTest = (f) => (d?.tests ? d.tests.has(f.id) : essaiDe(f));
  // B1a : l'agence du contrôle : à traiter, celle de la case « Agence » (choisie par la personne ou proposée ; vidée : aucune) ; décidée, celle de la base.
  const agenceDuControle = () => (d.f.statut === 'a_valider' ? choixAgence?.id : d.f.etablissement_id) ?? null;
  const controlesDe = () => controlerFacture(d.f, d.meme, d.lignes, d.identite ?? null, { fournisseurEssai: essaiDe(d.f), ibansReconnus: d.ibansReconnus ?? [], agences: d.agences ?? null, agenceChoisie: agenceDuControle(), ...(d.memesDoublon !== undefined ? { memesDoublon: d.memesDoublon } : {}), memesNumeroSansSiren: d.memesNumeroSansSiren, pointsAcquittes: d.pointsAcquittes?.liste, bonsAilleurs: d.bonsAilleurs, testsIllisibles: d.testsIllisibles, ...(d.contenu ? { contenu: { ...d.contenu, lignes: d.lignes, test: estFactureTest(d.f) } } : {}) });
  // Règle du 02/12/2026 (« – » suivi d'un ⓘ) : un champ que la lecture n'a pas trouvé montre « – ⓘ » ; `bulle` dit pourquoi (par défaut : « Non lu sur la facture. »).
  const ligneChamp = (libelle, valeur, cle, bulle = lecturePasFinie(d?.f)?.bulle ?? BULLES_FACTURE.nonLu) => h('div', { class: 'champ-lu', dataset: { champ: cle } }, h('span', { class: 'etiquette' }, libelle), h('span', { class: 'valeur-lue' }, ouManque(valeur, bulle, libelle)));

  // Un seul taux sur toutes les lignes : dit une fois ici, la colonne TVA du tableau n'existe pas.
  const libelleTva = () => { const t = colonnesUtiles(d.lignes ?? []).tauxUnique; return t === null ? 'TVA' : `TVA (${nombre(t)} %)`; };

  /** Le champ « Fournisseur » : le nom de la fiche (sinon le nom lu), l'étiquette [TEST], et en petit le nom lu quand il diffère. */
  function valeurFournisseur(f) {
    // Nom corrigé à la main : la page montre le nom CORRIGÉ, la fiche rattachée est dite en petit (la valeur lue est dite par la case elle-même).
    const saisi = Boolean(correctionEnVigueur(d.correction?.historique, 'fournisseur'));
    const lu = saisi ? null : nomLuDifferent(f);
    const fiche = saisi && nomLuDifferent(f) ? f.fiche_fournisseur.nom : null;
    const petit = (role, texte) => h('small', { class: 'aide', style: { display: 'block' }, dataset: { role } }, texte);
    return [saisi ? nomFournisseur(f) : f.fiche_fournisseur?.nom ?? nomFournisseur(f), estFactureTest(f) ? [' ', etiquetteTest()] : null,
      lu ? petit('nom-lu', `lu sur la facture : ${lu}`) : null, fiche ? petit('fiche-rattachee', `fiche fournisseur : ${fiche}`) : null].flat().filter(Boolean);
  }

  // B3 : le contact du fournisseur lu sur la facture, proposé à l'ajout (la porte des contacts, la même que l'écran Négociations). Contacts lus après l'affichage.
  const contactLu = creerContactLu({ lireContacts: (id) => lireContactsFournisseur(id), ajouterContact: (corps) => creerGestesNegociation().ajouterContact(corps), estLecteur: compteLecteur, vivant: () => vivant });

  function blocChamps(f) {
    const nonLu = lecturePasFinie(f)?.bulle ?? BULLES_FACTURE.nonLu;
    // Un champ avec son crayon (M16) ; la donnée manquante garde son « – ⓘ ».
    const corrigeable = (libelle, valeur, cle, champ, bulle = nonLu) => corrections.champEntete({ cle, champ, libelle, valeur: ouManque(valeur, bulle, libelle), clic: clicDuChamp(cle) });
    const fiche = d.correction?.fiche ?? null;
    // Sans SIRET écrit : le SIREN lu ailleurs (mentions légales, n° de TVA) ou, pour un fournisseur de l'UE, son n° de TVA ; sinon « – ⓘ ». Même lecture que le contrôle « SIRET du fournisseur » (controles.js).
    const numero = numeroFournisseurAffiche(f, fiche);
    return h('section', { class: 'carte-section examiner-bloc', dataset: { bloc: 'champs' } }, h('h2', {}, 'La facture'), corrections.bandeau(),
      h('div', { class: 'champs-lus' },
        corrigeable('Fournisseur', valeurFournisseur(f), 'fournisseur', 'fournisseur'), caseAgence(), corrigeable('Numéro', valeurDuChamp('numero', f), 'numero', 'numero'),
        corrigeable('Date', valeurDuChamp('date', f), 'date', 'date_facture'), corrigeable('Total HT', valeurDuChamp('ht', f), 'ht', 'montant_ht'),
        corrigeable(libelleTva(), valeurDuChamp('tva', f), 'tva', 'montant_tva'), corrigeable('Total TTC', valeurDuChamp('ttc', f), 'ttc', 'montant_ttc'),
        corrigeable(fiche ? 'SIREN / SIRET' : 'SIRET lu', champOuTiret(numero), 'siret', 'siren', fiche ? lecturePasFinie(f)?.bulle ?? BULLE_SIREN : nonLu),
        corrigeable('Type', estAvoir(f) ? 'Avoir' : 'Facture', 'type', 'type_document'),
        ligneChamp('Reçue le', f.created_at ? dateHeureFr(f.created_at) : '—', 'recue', BULLES_FACTURE.recue)),
      contactLu(f, lecturePasFinie(f)?.bulle ?? null),
      estAvoir(f) ? h('p', { class: 'aide' }, 'C’est un avoir : les montants sont comptés en négatif.') : null, phraseRepere('carte'));
  }
  /** Ce que montre une case cliquable de la carte (« — » ou vide : la valeur manque, la case écrit « – ⓘ »). */
  function valeurDuChamp(cle, f) {
    if (cle === 'numero') return champOuTiret(f.numero);
    return cle === 'date' ? dateFr(f.date_facture) : eurosFacture(f[CHAMPS_REPERABLES[cle].champ], f);
  }
  /** CAD : ce qui rend une case de la carte cliquable (numéro, date, totaux), ou null pour les autres cases. Mêmes gestes que les rangées du tableau. */
  function clicDuChamp(cle) {
    const r = CHAMPS_REPERABLES[cle];
    if (!r) return null;
    const choix = { type: 'champ', cle, etiquette: r.etiquette };
    return { actif: repereActif('champ', cle), nom: TEXTES_REPERES.voirChamp, onclick: (e) => { if (!surCelluleCliquable(e)) voirRepere(choix); }, onkeydown: (e) => touchesRepere(e, choix) };
  }

  /** LF-a (16/12/2026) : une ligne dont l'article est un article porte la petite étiquette grise « Article » ; les autres n'ont rien (ni mot, ni ⓘ, ni bouton). Elle compte toujours dans le total. */
  function etiquetteArticle(l) {
    const n = l.id ? d.natures?.parLigne?.get(l.id) : null;
    return n?.article === true ? h('span', { class: 'etiquette-article', dataset: { role: 'etiquette-article' } }, 'Article') : null;
  }
  /** LF-a : sous « Les lignes », « Étiquette « Article » : – ⓘ » quand on ne peut pas dire, pour au moins une ligne, si c'est un article (jamais un tableau muet qui ferait croire « aucun article »). */
  function etatEtiquettes(lignes) {
    if (!Array.isArray(lignes) || !lignes.length) return null;
    const comptees = lignes.filter((l) => !l.ligne_vide && !l.ajoutee_a_la_main); // une ligne ajoutée à la main n'a rien de lu : elle n'est reliée à aucun article, sans que ce soit un manque
    const natures = d.natures ?? { etat: 'absente', parLigne: new Map() };
    const inconnues = comptees.filter((l) => { const n = l.id ? natures.parLigne.get(l.id) : null; return !n || n.article === null; }).length;
    // LF-d : la raison de la vue de 114 ne vaut que si une ligne COMPTÉE n'a pas d'article (une ligne ajoutée à la main ou ignorée n'en a jamais).
    const sansArticle = comptees.some((l) => !(l.id && natures.parLigne.get(l.id)?.articleId));
    const bulle = bulleEtatEtiquettes({ etat: natures.etat, inconnues, total: comptees.length, raisonLiens: sansArticle ? natures.raisonLiens ?? null : null, lueLe: d.f.created_at ?? null });
    return bulle ? h('p', { class: 'aide etat-etiquettes', dataset: { role: 'etat-etiquettes' } }, LIBELLE_ETAT_ETIQUETTES, valeurManquante(bulle, 'Étiquette « Article »')) : null;
  }
  /**
   * LE GABARIT « Les lignes » (27/12/2026, décision « la facture doit avoir la même tête partout, comme dans le PDF ») : ce tableau est dessiné à TOUTES les étapes, avec les mêmes colonnes, les mêmes
   * titres de bons et les mêmes lignes, dans l'ordre du PDF. L'étape ouverte ne donne que ce qu'elle ajoute (`ext`, rendu par `etape.extension(d)` ; null : aucune étape, ou « Contrôles ») :
   *   `bloc`, `titre` : le nom du bloc (`data-bloc`) et son titre ; `vide` : sa phrase quand aucune ligne n'est lue ; `avant`, `apres` : ce qui se lit au-dessus et au-dessous du tableau (`apres` peut être une fonction, appelée une fois le tableau dessiné) ;
   *   `bon(bon)` : la ligne « BL n° … » → { classe, dataset, titre (à côté du titre), gauche (sous le titre), droite (la case de l'étape), dessous, surClic() (avant le cadre du bon) } ou null ; `autres()` : pareil pour « Autres lignes » ;
   *   `ligne(l)` : une ligne → { classe, dataset, classeSous, datasetSous, sous (la case de la ligne, dans une rangée de plus sous elle ; vide : rien), surClic() (le clic sur la ligne : l'étape note, la fiche redessine) } ou null.
   * Une étape n'ajoute jamais de colonne et ne recopie jamais ce tableau.
   */
  function blocLignes(ext = null) {
    feuilleCommune(); // LF-a : la pilule « Article » est dans la feuille commune des Achats
    // Le prix unitaire d'une ligne au-dessus du prix de référence est en rouge, avec dessous « réf. 95,00 € » (« Remise » et « TVA » seulement quand elles ont du sens (lignes-facture.js).
    const audessus = depassementsParLigne(prix?.depassements);
    const lignes = d.toutesLignes;
    // Comme sur le PDF : « Prix un. » et « Prix net » quand la facture porte les deux, sinon une seule colonne (le prix enregistré reste le prix net).
    const lu = lectureQuiColle(d.f.extraction, lignes); // lignes relues depuis : ni bons ni prix imprimés (une correction à la main ne les retire pas)
    const nbLues = (lignes ?? []).filter((l) => !l.ajoutee_a_la_main).length;
    const deuxPrix = aDeuxPrix(lu, lignes);
    const nomPrix = deuxPrix ? 'Prix net HT' : 'Prix unitaire HT';
    // M16 : quand la ligne se corrige, la bulle d'une case vide dit quoi faire.
    const peutCorriger = Boolean(d.correction?.lignes);
    // Une ligne ignorée ou ajoutée à la main le dit UNE fois (à côté de sa désignation) : ses cases vides n'ont pas chacune leur ⓘ.
    const muette = (l, valeur = null) => (l.ligne_vide || l.ajoutee_a_la_main) && (valeur === null || valeur === undefined || valeur === '—');
    // LF-d (LF-2) : un prix de ce tableau s'écrit sans « / unité » (l'unité est dans « Qté », sur la même ligne) ; le nombre ne se coupe jamais. Prix absent : null.
    const prixSeul = (p) => { const t = formater(p, 'prix'); return t === '' ? null : h('span', { class: 'prix-nombre' }, t); };
    const celluleCatalogue = (l) => { const p = prixImprime(lu, 'prix_catalogue', l.position); return h('td', { class: 'montant', dataset: { libelle: 'Prix un. HT', role: 'prix-catalogue' } }, prixSeul(p) ?? '—'); };
    const cellulePrix = (l) => {
      const dep = l.id ? audessus.get(l.id) : null;
      const efface = l.champs_corriges?.includes('ligne_prix_unitaire_ht');
      // éco-contribution : le montant unitaire imprimé ; taxes et gasoil d'un fournisseur qui les imprime (`frais_imprimes`) : leur prix imprimé. Jamais à la place d'une valeur corrigée ou d'une ligne ajoutée.
      const prix = l.prix_unitaire_ht ?? (efface || l.ajoutee_a_la_main ? null : prixImprime(lu, 'eco_unitaires', l.position) ?? fraisImprime(lu, l.position)?.prix_unitaire_ht ?? null);
      if (!dep) return h('td', { class: 'montant', dataset: { libelle: nomPrix } }, prixSeul(prix) ?? (l.ligne_vide || l.ajoutee_a_la_main ? '—' : peutCorriger ? ouManque(euros(prix), BULLE_PRIX, nomPrix) : ouManque(euros(prix), BULLES_FACTURE.nonLu, nomPrix)));
      return h('td', { class: 'montant ct-prix-depasse', dataset: { libelle: nomPrix, role: 'prix-depasse' } }, h('span', { class: 'ct-prix-rouge' }, prixSeul(l.prix_unitaire_ht) ?? euros(l.prix_unitaire_ht)),
        h('span', { class: 'ct-prix-mention', dataset: { role: 'prix-mention' } }, mentionLigne(dep, l)));
    };
    // LF-d (LF-3, décision du 16/12) : la désignation n'est JAMAIS coupée (2 ou 3 lignes s'il le faut) ; l'étiquette « Article » la suit, sur sa dernière ligne, comme le dessin.
    const texteDesignation = (l, pilule) => (champOuTiret(l.designation) === '—' ? ouManque('—', BULLES_FACTURE.nonLu, 'Désignation')
      : h('span', { class: 'designation-texte', dataset: { role: 'designation' } }, String(l.designation).trim(), pilule));
    const celluleDesignation = (l) => {
      const pilule = etiquetteArticle(l);
      const avecTexte = !((l.ligne_vide || l.ajoutee_a_la_main) && !l.designation) && champOuTiret(l.designation) !== '—';
      const rangee = h('div', { class: 'designation-rangee' }, (l.ligne_vide || l.ajoutee_a_la_main) && !l.designation ? null : texteDesignation(l, avecTexte ? pilule : null),
        l.ajoutee_a_la_main && !l.ligne_vide ? h('small', { class: 'aide corr-mention', dataset: { role: 'ligne-ajoutee' } }, 'ajoutée à la main', iconeInfo(BULLE_AJOUTEE, 'Ligne ajoutée à la main')) : null,
        l.ligne_vide ? h('small', { class: 'aide corr-mention', dataset: { role: 'ligne-ignoree' } }, 'ligne ignorée', iconeInfo(BULLE_LIGNE_VIDE, 'Ligne ignorée')) : null,
        avecTexte ? null : pilule);
      return h('td', { dataset: { libelle: 'Désignation' } }, rangee);
    };
    // LF-d (LF-1) : la quantité et son unité, une fois, traduite comme dans Articles (« 33,6 m », « 3 unités ») ; unité absente : le nombre puis l'ⓘ commun (sauf ligne ajoutée ou ignorée).
    const celluleQuantite = (l) => {
      const u = libelleUniteAchat(l.unite);
      // Une unité que la table ne traduit pas et écrite en majuscules (« PAL », « BT ») est un code imprimé : jamais de « s » ajouté (« 4 PAL »).
      if (u && u === String(l.unite).trim() && /\p{Lu}/u.test(u) && u === u.toUpperCase()) return `${quantiteUnite(l.quantite, '')} ${u}`;
      if (u) return quantiteUnite(l.quantite, u);
      return muette(l) ? quantiteUnite(l.quantite, '') : h('span', { class: 'qte-sans-unite' }, quantiteUnite(l.quantite, ''), ' ', iconeInfo(BULLE_UNITE_NON_LUE, 'Qté : unité'));
    };
    // Taxes et gasoil (ligne « hors articles ») : la quantité IMPRIMÉE (`frais_imprimes`), seule (le PDF n'imprime pas d'unité), quand la ligne n'en a pas, sauf valeur corrigée ou ligne ajoutée à la main.
    const quantiteImprimee = (l) => ((l.quantite === null || l.quantite === undefined) && !l.ajoutee_a_la_main && !l.champs_corriges?.includes('ligne_quantite')
      ? fraisImprime(lu, l.position)?.quantite ?? null : null);
    const utiles = colonnesUtiles(d.lignes ?? []);
    const colonnes = ['Réf.', 'Désignation', 'Qté', deuxPrix ? 'Prix un. HT' : null, nomPrix, utiles.remise ? 'Remise' : null, 'Total HT', utiles.tva ? 'TVA' : null].filter(Boolean);
    const avecCrayon = true;
    const nbColonnes = colonnes.length + (avecCrayon ? 1 : 0);
    const bons = bonsDe(lu, nbLues);
    // Une ligne ajoutée à la main après le dernier bon n'est pas une ligne de ce bon : « Autres lignes » au-dessus d'elle aussi (le même titre à toutes les étapes).
    const titres = intertitres(bons, (lignes ?? []).length);
    // PR 12c-2 : le titre d'un bon est cliquable (cadre du numéro de BL et de la ligne du chantier) quand les lignes enregistrées sont celles qui ont été lues ; « Autres lignes » ne l'est pas.
    const rangsBons = (position) => (titres.get(position) ?? []).map((t, j) => {
      const bon = bons.filter((b) => b.premiere_ligne === position)[j] ?? null;
      const ligneBon = bon && lu !== null ? ligneDuBon(lignes, bon) : null;
      const reperable = Boolean(ligneBon?.id);
      const choix = reperable ? { type: 'bon', ligneId: String(ligneBon.id), etiquette: etiquetteBon(bon), autresLignes: autresLignesDuBon(lignes, bon) } : null;
      // Le gabarit : ce que l'étape ajoute sur la ligne du bon (sa case à droite, ses phrases sous le titre) ; le titre, lui, ne change jamais.
      const plus = (bon ? ext?.bon?.(bon) : ext?.autres?.()) ?? null;
      const contenu = plus ? [h('div', { class: 'lignes-bon-etape' },
        h('div', { class: 'lignes-bon-gauche' }, h('div', { class: 'lignes-bon-titre' }, h('span', { dataset: { role: 'titre-bon' } }, t), plus.titre ?? null), plus.gauche ?? null),
        plus.droite ? h('div', { class: 'lignes-bon-droite etape-cases' }, plus.droite) : null), plus.dessous ?? null] : t;
      return h('tr', { class: `${reperable ? `ligne-bon ligne-reperable${repereActif('bon', choix.ligneId) ? ' repere-actif' : ''}` : 'ligne-bon'}${plus?.classe ? ` ${plus.classe}` : ''}`, dataset: { role: 'bon', ...(bon ? {} : { groupe: 'autres' }), ...(reperable ? { bonLigneId: choix.ligneId } : {}), ...(plus?.dataset ?? {}) },
        ...(reperable ? { 'aria-current': repereActif('bon', choix.ligneId) ? 'true' : null, tabIndex: 0, 'aria-label': TEXTES_REPERES.voirBon, onclick: (e) => { if (!surCelluleCliquable(e) && !dansUneCaseDEtape(e)) { plus?.surClic?.(); voirRepere(choix); } }, onkeydown: (e) => { if (e.target === e.currentTarget && (e.key === 'Enter' || e.key === ' ')) plus?.surClic?.(); touchesRepere(e, choix); } }
          // Un titre sans cadre à montrer (« Autres lignes », bon dont la ligne n'est pas retrouvée) : le geste de l'étape se fait quand même.
          : plus?.surClic ? { onclick: (e) => { if (!surCelluleCliquable(e) && !dansUneCaseDEtape(e)) plus.surClic(); } } : {}) },
      h('th', { scope: 'colgroup', colspan: String(nbColonnes) }, contenu));
    });
    const blNonReleve = !bons.length && lignes?.length && aDesBonsLisibles(d.f)
      ? h('p', { class: 'bl-non-releve', dataset: { role: 'bl-non-releve' } }, 'Numéros de BL : ', ouManque('—', BULLE_BL_NON_RELEVE, 'Numéros de BL')) : null;
    // PR 12c-2 : une rangée LUE est cliquable (pas de bouton ni de colonne de plus) : un cadre jaune sur le PDF. Une ligne ajoutée à la main ou ignorée : rangée non cliquable. Aucun cadre (lignes changées depuis la lecture, facture sans cadres, éco-contribution…) : rangée cliquable quand même, « Ligne n : – ⓘ » dit pourquoi.
    // C7 (22/12/2026) : la clic-abilité d'une LIGNE suit l'état des repères (`etatReperes`, même fonction pour les étapes) ; les bons et les prix imprimés restent derrière `lectureQuiColle`.
    const cliquables = rangeesCliquables(etatDesReperes());
    // Le gabarit : ce que l'étape ajoute à une ligne. Un clic sur la ligne pose le cadre (comme toujours) ET montre la case de la ligne (l'étape le note, la fiche redessine).
    const plusDe = new Map();
    const plusLigne = (l) => { if (!plusDe.has(l)) plusDe.set(l, ext?.ligne?.(l) ?? null); return plusDe.get(l); };
    const clicLigne = (l, e) => {
      if (surCelluleCliquable(e) || dansUneCaseDEtape(e)) return;
      const reperable = rangeeReperable(l, cliquables);
      const montre = plusLigne(l)?.surClic;
      montre?.();
      if (reperable) voirRepere({ type: 'ligne', ligneId: String(l.id), etiquette: etiquetteLigne(l) });
      if (montre) rendre(); // la case de la ligne apparaît (ou se cache) sous elle
    };
    const toucheLigne = (l, e) => {
      if (e.target !== e.currentTarget || (e.key !== 'Enter' && e.key !== ' ')) return;
      const montre = plusLigne(l)?.surClic;
      montre?.();
      if (rangeeReperable(l, cliquables)) touchesRepere(e, { type: 'ligne', ligneId: String(l.id), etiquette: etiquetteLigne(l) }); else e.preventDefault();
      // La page est redessinée : le focus clavier revient sur la même ligne.
      if (montre) { rendre(); racine.querySelector(`[data-gabarit="lignes"] tr[data-ligne="${l.position}"]`)?.focus({ preventScroll: true }); }
    };
    const seClique = (l) => rangeeReperable(l, cliquables) || Boolean(plusLigne(l)?.surClic);
    const rang = (l) => corrections.rangSaisie(l, nbColonnes) ?? h('tr', { class: [l.ligne_vide ? 'ligne-vide' : null, seClique(l) ? 'ligne-reperable' : null, rangeeReperable(l, cliquables) && repereActif('ligne', String(l.id)) ? 'repere-actif' : null, plusLigne(l)?.classe ?? null].filter(Boolean).join(' ') || null,
      dataset: { ligne: String(l.position), ...(rangeeReperable(l, cliquables) ? { ligneId: String(l.id) } : {}), ...(plusLigne(l)?.dataset ?? {}) },
      ...(seClique(l) ? { 'aria-current': rangeeReperable(l, cliquables) && repereActif('ligne', String(l.id)) ? 'true' : null, tabIndex: 0, 'aria-label': rangeeReperable(l, cliquables) ? TEXTES_REPERES.voirLigne : null, onclick: (e) => clicLigne(l, e),
        onkeydown: (e) => toucheLigne(l, e) } : {}) },
      // « Remise » : une ligne SANS remise n'est pas une donnée manquante (décision du 02/12/2026) : « — » comme avant, pas un ⓘ par ligne.
      h('td', { dataset: { libelle: 'Réf.' } }, l.ligne_vide || l.ajoutee_a_la_main ? champOuTiret(l.reference_fournisseur) : ouManque(champOuTiret(l.reference_fournisseur), BULLES_FACTURE.nonLu, 'Réf.')), celluleDesignation(l),
      h('td', { dataset: { libelle: 'Qté' } }, quantiteImprimee(l) !== null ? quantiteUnite(quantiteImprimee(l), '') : nombre(l.quantite) === '—' ? muette(l) ? '—' : [ouManque('—', peutCorriger ? BULLE_QUANTITE : BULLES_FACTURE.nonLu, 'Qté'), libelleUniteAchat(l.unite) ? ` ${libelleUniteAchat(l.unite)}` : null] : celluleQuantite(l)), deuxPrix ? celluleCatalogue(l) : null, cellulePrix(l),
      utiles.remise ? h('td', { dataset: { libelle: 'Remise' } }, l.remise_pct ? `${nombre(l.remise_pct)} %` : '—') : null, h('td', { class: 'montant', dataset: { libelle: 'Total HT' } }, muette(l, l.montant_ht) ? '—' : ouManque(euros(l.montant_ht), BULLES_FACTURE.nonLu, 'Total HT')),
      utiles.tva ? h('td', { dataset: { libelle: 'TVA' } }, l.taux_tva === null || l.taux_tva === undefined ? muette(l) ? '—' : ouManque('—', BULLES_FACTURE.nonLu, 'TVA') : `${nombre(l.taux_tva)} %`) : null,
      corrections.celluleCrayon(l));
    // Étape 8 des hausses : « Au-dessus du prix convenu » se lit sous SA ligne.
    const rangBandeau = (l) => { const bandeau = l.id ? bandeauxPage.sous.get(String(l.id)) : null; return bandeau ? h('tr', { class: 'rang-bandeau-prix', dataset: { role: 'rang-bandeau-prix' } }, h('td', { colspan: String(nbColonnes) }, bandeau)) : null; };
    // Le gabarit : la case de la ligne, dans une rangée de plus sous elle (jamais une colonne de plus : le tableau garde les colonnes du PDF).
    const rangEtape = (l) => {
      const sous = [plusLigne(l)?.sous ?? null].flat(Infinity).filter(Boolean);
      return sous.length ? h('tr', { class: `rang-etape${plusLigne(l)?.classeSous ? ` ${plusLigne(l).classeSous}` : ''}`, dataset: { role: 'rang-etape', pour: String(l.position), ...(plusLigne(l)?.datasetSous ?? {}) } }, h('td', { colspan: String(nbColonnes) }, h('div', { class: 'rang-etape-contenu etape-cases' }, sous))) : null;
    };
    const corps = lignes === null
      ? h('p', { class: 'erreur', role: 'alert', dataset: { etat: 'lignes-illisibles' } }, 'Les lignes n’ont pas pu être lues. Le contrôle des lignes n’est pas fait : regarde le PDF.')
      : lignes.length === 0
        ? h('p', { class: 'aide', dataset: { etat: 'lignes-vides' } }, ext?.vide ?? 'Aucune ligne lue sur cette facture.')
        : h('div', { class: 'zone-tableau' }, h('table', { class: 'tableau tableau-lignes' },
          h('thead', {}, h('tr', {}, colonnes.map((t) => h('th', { scope: 'col' }, t)), avecCrayon ? h('th', { scope: 'col', class: 'corr-cellule', 'aria-label': 'Corriger' }) : null)),
          h('tbody', {}, lignes.flatMap((l, i) => [...rangsBons(i + 1), rang(l), rangEtape(l), rangBandeau(l)]))));
    const phrase = phraseRepere('tableau');
    return h('section', { class: `carte-section examiner-bloc${ext?.classe ? ` ${ext.classe}` : ''}`, dataset: { bloc: ext?.bloc ?? 'lignes', gabarit: 'lignes' } }, h('h2', {}, ext?.titre ?? 'Les lignes'), lignes === null ? null : etatEtiquettes(lignes), blNonReleve,
      ext?.avant ?? null, corps, lignes === null ? null : phrase, lignes === null ? null : corrections.sousLeTableau(), typeof ext?.apres === 'function' ? ext.apres() : ext?.apres ?? null);
  }
  /** Un clic dans la case d'une étape (sa liste, sa recherche, sa confirmation) ne pose pas de cadre. */
  const dansUneCaseDEtape = (e) => Boolean(e.target?.closest?.('.etape-rangee-case, .compte-droite, .etape-case-zone, [data-role="menu-case"], [role="dialog"], .bl-confirmation, .bl-recherche'));

  // ------------------------------------------------------------ PR 12c-2 : le cadre jaune
  /** Les cadres du repère choisi, d'après les repères lus avec la page (aucune lecture, aucun appel). Aucun repère choisi, ou aucun cadre rangé : liste vide. */
  function cadresChoisis() {
    if (!repereChoisi || !d) return [];
    if (repereChoisi.type === 'champ') return cadresDeChamp(d.reperes, repereChoisi.cle);
    if (repereChoisi.type === 'bon') return cadresDeBon(d.reperes, repereChoisi.ligneId, repereChoisi.autresLignes);
    if (!cadresDeLignesPermis(etatDesReperes())) return [];   // C7 : lignes qui ne sont plus celles qui ont été lues : aucun cadre
    // A9 (D10) : une ligne, et le numéro de son bon s'il est sur la page JUSTE AVANT.
    return cadresDeLigneEtDeSonBon(d.reperes, repereChoisi.ligneId, premiereDuBonDe(repereChoisi.ligneId));
  }
  /** Les cadres qui décident de la phrase (« cadre posé » ou ⓘ) : ceux du choix SEUL (le numéro d'un bon posé à côté d'une ligne ne fait jamais dire « cadre posé » pour la ligne). */
  function cadresDuStatut() {
    if (!repereChoisi || !d) return [];
    if (repereChoisi.type === 'champ') return cadresDeChamp(d.reperes, repereChoisi.cle);
    if (repereChoisi.type === 'bon') return cadresDeBon(d.reperes, repereChoisi.ligneId, repereChoisi.autresLignes);
    return cadresDeLignesPermis(etatDesReperes()) ? cadresDeLigne(d.reperes, repereChoisi.ligneId) : [];
  }
  /** C7 : l'état des repères de la facture affichée (`etatReperes` : colle, sans_empreinte_prouve, incoherent, lecture_changee, aucun_repere). */
  function etatDesReperes() {
    if (!d) return 'aucun_repere';
    const toutes = d.toutesLignes ?? [];
    return etatReperes(d.f?.extraction, toutes, d.reperes, lectureQuiColle(d.f?.extraction, toutes) !== null);
  }
  /** A9 : la première ligne du bon qui contient la ligne `ligneId` (lignes qui collent à la lecture seulement), ou null. */
  function premiereDuBonDe(ligneId) {
    const lignes = d?.toutesLignes ?? [];
    const lu = lectureQuiColle(d?.f?.extraction, lignes);
    if (!lu) return null;
    const l = lignes.find((x) => x.id && String(x.id) === String(ligneId));
    return premiereLigneDuBon(lignes, bonsDe(lu, lignes.filter((x) => !x.ajoutee_a_la_main).length), l)?.id ?? null;
  }
  /** Pose sur le lecteur les cadres du choix, et seulement eux ; rien de choisi : le cadre du numéro de la facture (décision du propriétaire du 22/12, 9 h 40). Même liste que la dernière fois : rien n'est redessiné ni rouvert. */
  function poserCadres() {
    if (!zonePdf) return;
    // L'ouverture sur la page du numéro ne vaut qu'au premier affichage de CETTE facture : une ligne désélectionnée ne ramène pas le lecteur au numéro.
    const factureId = d?.f?.id ?? null;
    const { liste, ouvrir, page } = cadresAPoser(d?.reperes, cadresChoisis(), Boolean(repereChoisi), factureId !== null && numeroOuvertPour !== factureId);
    if (factureId !== null) numeroOuvertPour = factureId;
    zonePdf.poserReperes(liste, { ouvrir, page });
  }
  /** `id` : l'identifiant de la ligne (ligne, bon) ou la clé de la case (champ de l'en-tête). */
  const repereActif = (type, id) => repereChoisi?.type === type && (type === 'champ' ? repereChoisi.cle : repereChoisi.ligneId) === id;
  /** A9 : les rangées des étapes (Chantiers, Catégories) se cliquent comme celles du tableau « Les lignes » : la fiche leur donne ces rappels (l'étape ne lit rien de plus). */
  const repereEtape = {
    choixLigne: (l) => (l?.id && rangeeReperable(l, rangeesCliquables(etatDesReperes())) ? { type: 'ligne', ligneId: String(l.id), etiquette: etiquetteLigne(l) } : null),
    choixBon: (bon) => {
      const lu = lectureQuiColle(d?.f?.extraction, d?.toutesLignes ?? []);
      const l = bon && lu !== null ? ligneDuBon(d.toutesLignes, bon) : null;
      return l?.id ? { type: 'bon', ligneId: String(l.id), etiquette: etiquetteBon(bon), autresLignes: autresLignesDuBon(d.toutesLignes, bon) } : null;
    },
    voir: (choix) => voirRepere(choix),
    actif: (choix) => Boolean(choix) && repereActif(choix.type, choix.ligneId),
    touches: (e, choix) => touchesRepere(e, choix),
    cliquable: (e) => surCelluleCliquable(e),
    phrase: () => phraseRepere('tableau'),
  };
  /**
   * La phrase du choix (« Ligne 3 : cadre posé sur la facture. ») ; rien de choisi : pas de phrase (le numéro surligné par défaut n'en a pas). `place` : 'tableau' (sous les lignes, sous les étapes) dit tout choix ;
   * 'carte' (sous « La facture ») ne dit que le choix d'une case de la carte : une phrase qui apparaîtrait au-dessus du tableau ferait descendre la rangée sous le pointeur au moment du clic.
   */
  function phraseRepere(place) {
    const p = h('p', { class: 'aide repere-phrase', role: 'status', dataset: { role: 'repere-phrase', place } });
    remplirPhraseRepere(p);
    return p;
  }
  /** Un clic sur le crayon, un ⓘ, un lien ou un champ ne pose pas de cadre. */
  const surCelluleCliquable = (e) => Boolean(e.target?.closest?.('button, a, input, select, textarea, label, [role="tooltip"]'));
  function touchesRepere(e, choix) {
    if (e.target !== e.currentTarget || (e.key !== 'Enter' && e.key !== ' ')) return;
    e.preventDefault();
    voirRepere(choix);
  }
  /** Le clic : le cadre est posé tout de suite sur le lecteur (le fichier n'est jamais rouvert) ; la rangée ou la case active et les phrases sont mises à jour sur place. */
  function voirRepere(choix) {
    if (!vivant || !d) return;
    repereChoisi = choix;
    zonePdf?.poserReperes([], { ouvrir: false });   // un second clic sur la même rangée ramène le lecteur au cadre (la même liste ne rouvre pas la page)
    poserCadres();
    // Une seule marque « active » pour toute la fiche : rangées du tableau, rangées des étapes (une part = sa ligne), cases de la carte « La facture ».
    for (const el of racine.querySelectorAll('tr.ligne-reperable[data-ligne-id], tr.ligne-reperable[data-bon-ligne-id], .champ-reperable[data-champ]')) {
      const actif = el.dataset.champ ? repereActif('champ', el.dataset.champ) : el.dataset.bonLigneId ? repereActif('bon', el.dataset.bonLigneId) : repereActif('ligne', el.dataset.ligneId);
      el.classList.toggle('repere-actif', actif);
      if (actif) el.setAttribute('aria-current', 'true'); else el.removeAttribute('aria-current');
    }
    for (const phrase of racine.querySelectorAll('.repere-phrase[data-place]')) remplirPhraseRepere(phrase);
  }
  /** CAD : ce que l'élément choisi dit de lui-même, pour nommer la bonne raison (`statutReperes`). */
  function quoiChoisi() {
    const nonCharges = d.reperes === null;
    if (repereChoisi.type === 'champ') return { champ: true, nonCharges, valeurAbsente: valeurManque(valeurDuChamp(repereChoisi.cle, d.f)) };
    const l = repereChoisi.type === 'ligne' ? (d.toutesLignes ?? []).find((x) => x.id && String(x.id) === repereChoisi.ligneId) : null;
    return { nonCharges, eco: estEcoContribution(l?.valeur_lue_designation ?? l?.designation), sansCadres: sansCadreDeLigne(d.reperes) };
  }
  /** « Ligne 3 : cadre posé sur la facture. » ; sans cadre : « Ligne 3 : » suivi du composant commun « – ⓘ », dont la bulle dit pourquoi. */
  function remplirPhraseRepere(p) {
    if (!d || !repereChoisi || (p.dataset.place === 'carte' && repereChoisi.type !== 'champ')) { p.hidden = true; p.replaceChildren(); delete p.dataset.statut; return; }
    const statut = statutReperes(cadresDuStatut(), d.f?.extraction, etatDesReperes(), quoiChoisi());
    const bulle = bulleReperes(statut, lecturePasFinie(d.f)?.bulle ?? BULLES_FACTURE.nonLu);
    const valeurLue = repereChoisi.type === 'champ' && Boolean(correctionEnVigueur(d.correction?.historique, CHAMPS_REPERABLES[repereChoisi.cle].champ));
    p.hidden = false;
    p.dataset.statut = statut;
    p.replaceChildren(phraseReperes(repereChoisi.etiquette, statut, { valeurLue }), ...(bulle ? [' ', valeurManquante(bulle, repereChoisi.etiquette)] : []));
  }

  /** A2-3 : le clic « Je reconnais ce nouvel IBAN » : la facture seule part à la porte ; puis relecture SILENCIEUSE (la ligne passe au vert, la page ne remonte pas). Un refus : sa phrase sous le bouton, l'avertissement reste orange. */
  const CODES_IBAN_A_RELIRE = new Set(['facture_introuvable', 'deja_retire', 'cle_fournisseur_differente']);
  async function geste(ecrire) {
    if (occupe || ibanEnCours || !d || etatAcces !== 'connecte') return; // `occupe` : une relecture tourne (une 2e lecture l'arrêterait)
    ibanEnCours = true; ibanErreur = ''; rendre();
    try { await ecrire(); } catch (e) {
      ibanEnCours = false; ibanErreur = messageRefusIban(e);
      if (!vivant) return;
      if (CODES_IBAN_A_RELIRE.has(e?.code)) { ibanErreur = ''; await charger(true); return; } // le serveur dit « recharge la page »
      rendre(); return;
    }
    ibanEnCours = false;
    if (vivant) { await charger(true); demanderComptage(); }
  }
  const reconnaitreIban = () => geste(() => donnees().reconnaitreIban(d.f.id));
  const retirerIbanReconnu = () => {
    const id = controlesDe().find((x) => x.id === 'iban')?.reconnaissanceId;
    return id ? geste(() => donnees().retirerIbanReconnu(id)) : undefined;
  };

  /** A1 : la porte dit-elle que ce compte peut accepter un nom ? Demandé une fois, dès qu'une ligne « Nom lu » s'affiche ; sans réponse : « – ⓘ Pas disponible pour l'instant ». */
  function demanderPeutNom() {
    if (nomDemande) return;
    nomDemande = true;
    clientBase().action('alias_client_lire', {}).then((r) => { peutNom = r?.peut_modifier === true; })
      .catch((e) => { peutNom = 'panne'; console.warn('Examiner : droits sur les noms de l’entreprise illisibles', e?.codeServeur ?? e?.code); })
      .finally(() => { if (vivant && d) rendre(); });
  }
  /** Ces refus disent « la facture ou la liste a changé » : l'identité est relue, la ligne montre la bonne phrase (ou passe au vert). */
  const CODES_NOM_A_RELIRE = new Set(['alias_avertissement_different', 'alias_rien_a_accepter', 'alias_liste_changee']);
  /**
   * A1 : « Accepter ce nom » (ou « Accepter quand même ») : la porte relit la facture et prend elle-même le nom ; l'écran n'envoie que la facture et l'avertissement qu'il a montré.
   * Puis la mémoire de l'écran et l'identité des contrôles voient le nom aussitôt : cette facture et toutes celles à ce nom passent au vert, sans recharger.
   */
  async function accepterNomEntreprise(avertissement) {
    if (nomEnCours || !d) return;
    nomEnCours = true; nomErreur = ''; rendre();
    try {
      const r = await clientBase().action('alias_client_accepter', { type: 'nom', facture_id: d.f.id, ...(avertissement ? { avertissement } : {}) });
      if (Array.isArray(r?.alias)) remplacerAliasEcran(r.alias);
      d.identite = await chargerIdentiteEspace();
      nomOuvert = false;
    } catch (e) {
      nomErreur = messageRefusNom(e);
      const code = e?.codeServeur ?? e?.code;
      if (CODES_NOM_A_RELIRE.has(code)) {
        try {
          const r = await clientBase().action('alias_client_lire', {});
          if (Array.isArray(r?.alias)) remplacerAliasEcran(r.alias);
        } catch { /* la liste reste celle de la mémoire */ }
        d.identite = await chargerIdentiteEspace();
        nomOuvert = false;
      }
    }
    nomEnCours = false;
    if (vivant) { rendre(); demanderComptage(); }
  }

  /** Avertissement « Accepter ce nom » déplié : le focus clavier va sur « Annuler » (la touche Entrée annule ; retouche du 22/12/2026, aucun bouton mis en avant). */
  function poserFocusAnnulerNom() {
    queueMicrotask(() => { if (vivant) conteneur.querySelector('[data-action="annuler-accepter-nom"]')?.focus({ preventScroll: true }); });
  }

  // ------------------------------------------------------------ Acquitter un point (Acquitter 2, dessins pages 03 à 13)
  let acquitEnCours = false; // une écriture à la fois : un double clic n'écrit qu'une fois
  let gestesAcquittement = 0; // une relecture partie avant un geste ne remet pas l'ancien état
  let acquitErreur = null; // { controle, texte }
  let raisonOuverte = null; // { controle, texte, erreur } : le champ « Raison (facultative) » ouvert, avec ce qui est déjà tapé
  const peutAcquitter = () => d.pointsAcquittes?.lisible === true && d.f.statut !== 'refusee' && !compteLecteur();
  const lePoint = (id) => controlesDe().find((c) => c.id === id) ?? null;
  /** Le constat d'un point, acquitté ou non : celui de son état d'origine. */
  const constatDuPoint = (c) => constatDe(c.acquitte ? { ...c, etat: c.etatConstate } : c);
  /** Ce qui dépend des contrôles, redessiné sur place : la carte, le nombre de « 1 · Contrôles », « Ta décision ». La page n'est ni rechargée ni remontée. */
  function suivreAcquittements() { majControles(); majDecision(); demanderComptage(); }
  const poserFocus = (selecteur) => queueMicrotask(() => { if (vivant) racine.querySelector(`#nos-controles ${selecteur}`)?.focus({ preventScroll: true }); });

  /** Écrit (`ecrire`), relit les acquittements de la facture, redessine sur place. Rend vrai si c'est écrit. `local` : la ligne à garder si la relecture échoue (le geste, lui, est fait). */
  async function gesteAcquittement(factureId, ecrire, local) {
    if (acquitEnCours) return false;
    acquitEnCours = true; acquitErreur = null;
    const ici = () => vivant && d?.f?.id === factureId;
    if (ici()) majControles();
    try {
      await ecrire();
      gestesAcquittement += 1;
      const lus = typeof donnees().lirePointsAcquittes === 'function' ? await donnees().lirePointsAcquittes(factureId).catch(() => null) : null;
      if (!moi) { try { moi = String((await obtenirBadge()).claims?.email ?? ''); } catch { /* « par <compte> » */ } }
      if (ici()) d.pointsAcquittes = lus?.lisible ? lus : { liste: local(d.pointsAcquittes?.liste ?? []), lisible: true };
      return true;
    } catch (e) {
      console.warn('Examiner : acquittement impossible', e?.codeServeur ?? e?.code ?? e?.message);
      return false;
    } finally {
      acquitEnCours = false;
      if (ici()) suivreAcquittements();
    }
  }
  /** Un geste de l'étape « Bons de livraison » (179) : le contrôle « facturé deux fois ? » est relu et redessiné sur place. */
  async function relireBonsAilleurs() {
    const id = d?.f?.id;
    if (!id || typeof donnees().lireBonsDejaFactures !== 'function') return;
    const lus = await donnees().lireBonsDejaFactures(id);
    if (!vivant || d?.f?.id !== id) return;
    d.bonsAilleurs = lus;
    suivreAcquittements();
  }
  const ligneLocale = (corps) => (liste) => [...liste.filter((x) => x.controle !== corps.controle), { ...corps, id: null, cree_le: new Date().toISOString(), cree_par: moi, par_ou: 'ecran' }];
  const erreurDuPoint = (id) => { acquitErreur = { controle: id, texte: TEXTES_ACQUITTER.erreur }; if (vivant && d) majControles(); };

  async function acquitter(id) {
    const c = lePoint(id);
    if (acquitEnCours || occupe || !c || !acquittable(c)) return;
    const f = d.f;
    const corps = { facture_id: f.id, controle: id, ...constatDuPoint(c), raison: null };
    if (!(await gesteAcquittement(f.id, () => donnees().acquitterPoint(corps), ligneLocale(corps)))) { erreurDuPoint(id); return; }
    toast(TEXTES_ACQUITTER.toast, { duree: DUREE_ANNULATION, action: { libelle: 'Annuler', surClic: () => annulerAcquittement(f.id, id) } });
    if (!vivant || d?.f?.id !== f.id) return;
    if (id !== 'document') { raisonOuverte = { controle: id, texte: '', erreur: '' }; majControles(); poserFocus('[data-champ="raison-acquittement"]'); }
  }
  /** « Annuler » de la vignette (8 s) et « Annuler l'acquittement » de la ligne : le même geste, écrit dans l'historique ; le point se rallume tel qu'il est. */
  async function annulerAcquittement(factureId, id) {
    if (acquitEnCours) return;
    if (raisonOuverte?.controle === id) raisonOuverte = null;
    const fait = await gesteAcquittement(factureId, () => donnees().annulerAcquittement(factureId, id), (liste) => liste.filter((x) => x.controle !== id));
    const ici = vivant && d?.f?.id === factureId;
    if (fait) { if (ici) poserFocus(`[data-controle="${id}"] [data-action="acquitter"]`); return; }
    if (ici) erreurDuPoint(id); else toast(TEXTES_ACQUITTER.erreur, { type: 'erreur' });
  }
  /** La raison : un nouveau geste « acquitter » du même constat (les gestes d'avant restent dans l'historique). Champ vide : rien d'écrit. */
  async function enregistrerRaison() {
    const id = raisonOuverte?.controle;
    const c = id ? lePoint(id) : null;
    if (acquitEnCours || !c || !(c.acquitte || (EXPLICATION_OBLIGATOIRE.includes(id) && acquittable(c)))) return;
    const raison = normaliserRaison(raisonOuverte.texte);
    if (!raison && !c.acquitte) { raisonOuverte.erreur = TEXTES_ACQUITTER.pourquoiVide; majControles(); poserFocus('[data-champ="raison-acquittement"]'); return; }
    if (!raison) { raisonOuverte = null; majControles(); return; }
    const corps = { facture_id: d.f.id, controle: id, ...constatDuPoint(c), raison };
    if (await gesteAcquittement(d.f.id, () => donnees().acquitterPoint(corps), ligneLocale(corps))) {
      raisonOuverte = null;
      if (!c.acquitte) toast(TEXTES_ACQUITTER.toast, { duree: DUREE_ANNULATION, action: { libelle: 'Annuler', surClic: () => annulerAcquittement(corps.facture_id, id) } });
    }
    else if (raisonOuverte) raisonOuverte.erreur = TEXTES_ACQUITTER.erreur;
    if (vivant && d) majControles();
  }
  /** Le doublon de même numéro : « Corriger le numéro » = le crayon de la case « N° » de « La facture ». */
  function corrigerNumeroDuPoint() {
    const crayon = racine.querySelector('[data-champ-corrige="numero"][data-action="corriger"]');
    if (!crayon) return;
    crayon.scrollIntoView({ block: 'center' });
    crayon.click();
  }
  function pointDe(c, brut) {
    const id = c.id;
    return dessinPoint(c, {
      peut: peutAcquitter(), moi, enCours: acquitEnCours || occupe, erreur: acquitErreur?.controle === id ? acquitErreur.texte : '', raison: raisonOuverte?.controle === id ? raisonOuverte : null,
      acquittable: acquittable(brut), crayonNumero: !corrections.raisonEntete(), rejetable: d.f.statut === 'a_valider' || (d.f.statut === 'acceptee' && !donnees().estSupabase()),
    }, {
      acquitter: () => acquitter(id), annuler: () => annulerAcquittement(d.f.id, id), enregistrerRaison, corrigerNumero: corrigerNumeroDuPoint, rejeter: () => rejeter('doublon'),
      ouvrirRaison: () => { raisonOuverte = { controle: id, texte: '', erreur: '' }; majControles(); poserFocus('[data-champ="raison-acquittement"]'); },
      surTexte: (v) => { if (raisonOuverte) raisonOuverte.texte = v; },
      fermerRaison: () => { raisonOuverte = null; majControles(); poserFocus(`[data-controle="${id}"] [data-action="${EXPLICATION_OBLIGATOIRE.includes(id) ? 'acquitter' : 'ajouter-raison'}"]`); },
    });
  }

  function blocControles(tous) {
    // Facture qui compte déjà ou refusée : les mêmes contrôles, sans les conseils d'avant la décision (correction du 28/11/2026).
    const decidee = d.f.statut !== 'a_valider';
    const controles = decidee ? controlesApresDecision(tous) : tous;
    const ligne = (c, i) => {
      const point = pointDe(c, tous[i]);
      const autre = c.autreFactureId ?? (c.id === 'doublon' && !c.acquitte ? c.autreId : null); // dessins pages 11 et 11b : le lien aussi sur la ligne « Doublon »
      // A2-3 : seule la ligne « IBAN » ajoute son détail et son geste (dessin validé du 15/12/2026) ; décidée ou non, la facture montre le même détail.
      const iban = dessinIban(c, { lisible: d.reconnaissanceLisible === true, moi, enCours: ibanEnCours, erreur: ibanErreur }, { reconnaitre: reconnaitreIban, retirer: retirerIbanReconnu, acote: point.gestes });
      const nomLu = montreNomLu(c) && !c.acquitte; // un nom acquitté pour cette facture : plus de « Accepter ce nom » sur la ligne verte
      if (nomLu && c.nomAAccepter) demanderPeutNom();
      const ajoutNom = !nomLu ? null : dessinAjoutNom(c, { peut: peutNom, enCours: nomEnCours, erreur: nomErreur, ouvert: nomOuvert },
        { accepter: accepterNomEntreprise, ouvrir: () => { nomOuvert = true; nomErreur = ''; rendre(); poserFocusAnnulerNom(); }, annuler: () => { nomOuvert = false; nomErreur = ''; rendre(); } });
      // 28/12/2026 : un soupçon de doublon (lignes « Doublon » et « Doublon probable ») a le même « Comparer » que l'alerte « même numéro » ; acquitté, plus de soupçon.
      const comparer = autre && !c.acquitte && (c.id === 'doublon' || c.id === 'doublon_contenu') ? gestesDoublon.comparaison(autre, c.id) : null;
      return h('li', { class: `controle controle-${c.etat}`, dataset: { controle: c.id, etat: c.etat } },
        h('span', { class: 'controle-icone', 'aria-hidden': 'true' }, icone(ICONE_ETAT[c.etat] ?? 'info', { taille: 18 })),
        h('span', { class: 'controle-texte' }, h('b', {}, c.titre), nomLu ? [' ', iconeInfo(BULLE_TITRE_DESTINATAIRE, c.titre)] : point.bulleTitre ? [' ', iconeInfo(point.bulleTitre, c.titre)] : null, h('span', { class: 'controle-etat' }, ` · ${point.mot ?? TEXTE_ETAT[c.etat] ?? c.etat}`), h('span', { class: 'controle-phrase' }, iban.phrase ?? c.phrase, c.bulle ? [' ', iconeInfo(c.bulle, c.titre)] : null,
          autre ? [' ', h('a', { href: lien(`achatsfactures/examiner/${autre}`), dataset: { role: 'autre-facture' } }, 'Ouvrir l’autre facture')] : null), comparer, point.detail, iban.detail, ajoutNom), iban.acote ? null : point.gestes); // IBAN (dessin page 10) : « Acquitter » à côté de « Je reconnais ce nouvel IBAN »
    };
    // Acquitter 2 (dessin page 07) : seulement quand on SAIT que le point est nouveau : la facture compte et un point déjà acquitté s'est rallumé.
    const apresCoup = d.f.statut === 'acceptee' && tous.some((c) => c.acquitteAutreConstat);
    return h('section', { class: 'carte-section examiner-bloc', dataset: { bloc: 'controles' }, id: 'nos-controles' },
      h('h2', {}, 'Nos contrôles'), h('p', { class: 'aide', dataset: { role: 'synthese' } }, synthese(controles, decidee)), ligneComptage(),
      apresCoup ? h('p', { class: 'controle-apres-coup', dataset: { role: 'point-apres-coup' } }, TEXTES_ACQUITTER.apresCoup) : null,
      h('ul', { class: 'liste-controles' }, controles.map(ligne), corrections.controlesEnPlus()),
      d.memeEnEchec ? h('p', { class: 'erreur', role: 'alert' }, 'Historique du fournisseur illisible : contrôles liés non faits') : null,
      h('button', { type: 'button', class: 'bouton bouton-secondaire', dataset: { action: 'nos-controles' }, onclick: () => fenetreControles() }, icone('info', { taille: 16 }), 'Nos contrôles anti-arnaque'));
  }

  /** B1a : après un choix d'agence, la carte « Nos contrôles » et le nombre du bouton « 1 · Contrôles » suivent, sans redessiner la page (PDF, défilement et saisies gardés). */
  function majControles() {
    if (!vivant || lecture !== 'ok' || !d) return;
    racine.querySelector('#nos-controles')?.replaceWith(blocControles(controlesDe()));
    racine.querySelector('[data-role="zone-controle-allume"]')?.replaceWith(bandeauControles());
    const ronds = racine.querySelector('[data-role="etape-ronds"]');
    const neufs = ronds ? etape.ronds(d) : null;
    if (neufs) ronds.replaceWith(neufs);
  }

  /** 29/12/2026 (dessin validé) : « Cette facture compte, mais un contrôle est allumé. » en haut de la fiche. Lignes illisibles, ou base qui dit « ne compte pas » : aucun bandeau. */
  function bandeauControles() {
    const lisible = Array.isArray(d.lignes) && !(d.comptage?.etat === 'ok' && d.comptage.comptee !== true);
    // « Rejeter la facture » : les mêmes conditions que le bouton existant (blocDejaDecidee) ; compte lecteur : aucun geste d'écriture.
    const rejetable = !donnees().estSupabase() && !compteLecteur();
    return dessinerBandeauControles(lisible ? alerteComptee(d.f, controlesDe()) : null, {
      voir: () => { onglet = 'verifications'; etape.voirControles(); },
      rejeter: rejetable ? () => rejeter() : null, occupe, nomRejeter: rejetable ? nomCompletFacture(TEXTES_REJET.titre) : '',
    });
  }

  /** A4 (dessin page 02) : « Cette facture compte dans les prix et les budgets depuis le JJ/MM/AAAA. » ; ne compte pas : la phrase courte ; vue illisible ou absente : « Depuis le – ⓘ ». */
  function ligneComptage() {
    const p = phraseComptage(d.f, d.comptage, dateFr, { allume: allume(), points: allume() ? pasEncore()?.points ?? 0 : 0 });
    if (!p) return null;
    return h('p', { class: 'phrase-comptage', dataset: { role: 'phrase-comptage', etat: p.texte ? 'lue' : 'manque' } }, p.texte ?? [`${p.prefixe} `, valeurManquante(p.bulle, p.prefixe)]);
  }

  /**
   * A4 : le résumé du bouton « 1 · Contrôles » : le même calcul que la pastille de la liste (niveauPastille), comme pour une facture à traiter (le nombre ne dépend pas de la
   * décision). Calcul impossible : « – ⓘ » (« Contrôles non faits : recharge la page. »), jamais « 0 à vérifier ». null tant que la facture n'est pas lue.
   */
  function resumeDesControles() {
    if (lecture !== 'ok' || !d?.f) return null;
    try { const r = resumeControles(niveauPastille(controlesDe(), { ...d.f, statut: 'a_valider' }), MOTS_ETAPE.controlesNonFaits); return d.f.statut === 'a_valider' ? r : { ...r, decidee: true }; } catch (e) {
      console.warn('Facture : résumé des contrôles impossible', e?.message);
      return { etat: 'nonFait', bulle: MOTS_ETAPE.controlesNonFaits };
    }
  }

  // ------------------------------------------------------------ la case « Agence » de « La facture » (A4, dessin page 07)
  let zoneCaseAgence = null;
  function caseAgence() {
    zoneCaseAgence = h('div', { class: 'champ-lu case-agence', dataset: { champ: 'agence' } });
    majCaseAgence();
    return zoneCaseAgence;
  }
  // Le réglage de l'IA de cette case, par fournisseur (étoile à côté de « Agence ») : le même gabarit que l'étape « Chantiers ». « Sans IA » : l'agence devinée n'est ni montrée ni retenue.
  const reglageAgence = creerReglageIA({ donnees: () => regles, caseCode: 'agence', variante: 'case', titre: TEXTES_FICHE_COMPTE.agence, lectureSeule: () => compteLecteur(),
    surChangement: (mode) => { const avant = agenceSansIa; agenceSansIa = mode === 'sans_ia'; if (avant !== agenceSansIa && agenceDevinee && vivant && lecture === 'ok' && d) rendre(); } });
  // 178 (23/12/2026) : l'étoile du texte qui désigne l'agence, à droite de la case ; elle remplace le réglage par fournisseur dès que la base la porte. Changée : la fiche est relue
  // (ce que la base propose a pu changer).
  let etoileAgenceDe = null; // la facture dont l'étoile est montrée : une autre facture oublie le choix en attente
  const etoileAgence = creerEtoilesLiens({ fournisseur: () => d?.f?.nom_court_fournisseur || d?.f?.fiche_fournisseur?.nom || d?.f?.fournisseur || '',
    valeur: (l) => { const a = d?.agences?.find((x) => x.id === l.choix_id); return a ? libelleAgence(a) : null; }, regler: (id, mode, modeVu) => donnees().reglerModeLien(id, mode, modeVu), redessiner: () => { if (vivant && lecture === 'ok' && d) rendre(); }, lecture: () => compteLecteur(),
    surChangement: () => { rapide.jeter(); return vivant && lecture === 'ok' && d ? charger(true) : null; } });
  const agenceEteinte = () => (etoileAgence.present() ? etoileAgence.eteinte('facture') : agenceSansIa);
  /** L'agence vient d'être enregistrée : le lien né de ce choix prend l'étoile choisie avant. */
  async function suivreLeLienAgence(f, agenceId) {
    if (!etoileAgence.present()) return;
    const liens = await donnees().lireLiensAgence(f.id);
    if (!liens || !vivant || d?.f?.id !== f.id) return;
    etoileAgence.mettre(liens);
    await etoileAgence.apresChoix([{ endroit: 'facture', choixId: agenceId }]);
  }
  /** L'agence retenue ou proposée que l'écran montre (null : « À choisir »). */
  const agenceMontree = () => (agenceDevinee && agenceEteinte() ? null : choixAgence);
  /** L'agence montrée est seulement PROPOSÉE (devinée d'après la facture, ou celle d'avant la réouverture). */
  const agenceProposee = () => Boolean(agenceMontree() && (agenceDevinee || agenceReprise));
  /** 177 : ce que la fiche proposait pour cette facture (identifiant ou « aucune ») ; null : la base n'a pas la mémoire, ou l'agence était déjà enregistrée (une correction : la base sait). */
  const proposeeALaPorte = (f) => (d.agenceLue?.etat !== 'ok' || f.etablissement_id || agencePropose?.facture !== f.id ? null : (agenceEteinte() ? null : agencePropose.id) ?? 'aucune');
  /** La base sait enregistrer l'agence d'une facture qui ne compte pas encore (migration 175). Lecture en panne : on essaie, la porte dira. */
  const agenceEnregistrable = () => typeof donnees().poserAgence === 'function' && d.agencePosee?.etat !== 'absente';
  /** Pour « ✓ Valider les propositions (n) » : l'agence proposée, quand une coche verte peut l'enregistrer. */
  const propositionDAgence = () => (d?.f?.statut === 'a_valider' && agenceProposee() && d.agences && !compteLecteur() && agenceEnregistrable() ? [{ valider: () => validerAgence(choixAgence) }] : []);

  /** La liste ouverte : la proposition en premier, puis « À choisir » (`aChoisir`, seulement si la case peut être vidée), les favoris, les autres agences, « + Créer une agence » en bas. `choisir(agence)` reçoit { id, libelle }. */
  function ouvrirListeAgences(zone, { choisir, aChoisir = null, proposee = null, actuelle = null, pied = null }) {
    const T = TEXTES_FICHE_COMPTE;
    const surligne = (texte, saisie) => decouperSurligne(texte, saisie).map((x) => (x.trouve ? h('b', {}, x.texte) : x.texte));
    ouvrirListe(zone, { libelle: 'Agence du fournisseur', recherche: { texte: T.chercherAgence, role: 'chercher-agence' }, aucun: T.aucuneAgence, pied, aChoisir, entrees: (saisie) => {
      const { options } = favorisPuisAutres(optionsAgences(d.agences ?? [], d.f.statut === 'a_valider' ? d.f : null), GENRE_ENTREPRISE, saisie);
      const entree = (o, plus = {}) => ({ texte: [o.favori ? marqueFavori() : null, surligne(o.libelle, saisie)], sousTitre: o.detail, role: 'entree-agence', choisir: () => choisir({ id: o.id, libelle: o.libelle }), marque: o.id === actuelle ? TEXTES_ETOILE.choixActuel : null, roleMarque: 'choix-actuel', ...plus });
      const tete = proposee ? options.find((o) => o.id === proposee.id) : null;
      const autres = options.filter((o) => o !== tete);
      return [tete ? entree(tete, { role: 'entree-proposee', marque: agenceReprise ? T.avantReouverture : T.lueSurLaFacture, roleMarque: 'marque-proposee' }) : null,
        tete && autres.length ? { separation: true } : null,
        ...autres.flatMap((o) => [entree(o), o.finFavoris ? { separation: true, role: 'fin-favoris' } : null]),
        { creer: true, texte: T.creerAgence, role: 'creer-agence', choisir: async () => {
          const a = await creerUneAgence();
          if (!a) return;
          // APRÈS le choix, réussi ou non : ce crochet remplace la page (l'onglet d'un fournisseur sans fiche devient celui de la fiche). Avant, il coupait l'enregistrement en route (essais du 25/12).
          try { await choisir(a); } finally {
            if (surAgenceCreee) { try { surAgenceCreee({ agenceId: a.id }); } catch (e) { console.warn('Examiner : suite de la création de l’agence', e?.message); } }
          }
        } }];
    } });
  }
  // ------------------------------------------------------------ « plus de validation » (PR B2), interrupteur de l'espace allumé seulement
  const allume = () => d?.sansValidation === true;
  /** Pourquoi la facture ne se range pas encore ({ code, phrase, points }), ou null : la fonction partagée avec la liste, le serveur et l'assistant. */
  function pasEncore() { try { return pourquoiPasEncore(d.f, controlesDe()); } catch (e) { console.warn('Facture : contrôles illisibles', e?.message); return { code: 'controle_non_fait', phrase: MOTS_ETAPE.controlesNonFaits, points: 0 }; } }
  /** La phrase des étapes 2 à 4 fermées ; null : ouvertes (interrupteur éteint, facture qui compte, facture rejetée : la règle `assignations_ouvertes` de la base). */
  function fermetureDesEtapes() {
    if (!allume() || d.f.statut !== 'a_valider') return null;
    return pasEncore()?.phrase ?? TEXTES_SANS_VALIDATION.agenceAEnregistrer;
  }
  let comptageAVerifier = false; // un geste de la personne vient de changer les contrôles : on regarde si la facture peut compter (jamais à la simple ouverture de la page)
  let agenceConfirmee = null; // l'agence que la personne a ENREGISTRÉE elle-même (identifiant) ; seule elle peut partir après le dernier point, jamais une agence proposée ou un choix annulé
  /** L'agence retenue vient d'un geste de la personne sur elle, ou la base l'a déjà (elle n'est alors pas « écrite » : elle y est). */
  const agenceVoulue = () => !!choixAgence && (choixAgence.id === agenceConfirmee || choixAgence.id === d.f.etablissement_id);
  let agenceMessage = ''; // sous la case « Agence » : le refus de la porte
  let agenceAvis = ''; // sous la case « Agence » d'une facture qui vient de compter : le nom lu n'est pas celui du fournisseur de l'agence
  function demanderComptage() {
    if (!allume() || d.f.statut !== 'a_valider') return;
    comptageAVerifier = true;
    if (!occupe) queueMicrotask(() => { void compterSiPret(); });
  }
  /** Le dernier point vient de passer et la personne a déjà enregistré l'agence : la facture compte, sans autre geste (FS-22). Agence seulement PROPOSÉE : rien n'est écrit, la fiche demande de la vérifier. La porte recalcule tout ; ici on évite seulement un appel inutile. */
  async function compterSiPret() {
    if (!comptageAVerifier || occupe || acquitEnCours || !vivant || lecture !== 'ok' || !d) return;
    comptageAVerifier = false;
    if (!allume() || d.f.statut !== 'a_valider' || !agenceVoulue() || compteLecteur() || !passeLesControles(controlesDe(), d.f)) return;
    await choisirAgence({ parPersonne: choixAgence.id === agenceConfirmee || (Boolean(moi) && auteurDeLAgence(d.f, d.agencePosee) === moi) });
  }
  /** La porte `choisir_agence_facture` avec `choixAgence`. `parPersonne` : la personne a choisi ou confirmé CETTE agence (les pièces du village, jamais pour une agence seulement proposée). */
  async function choisirAgence({ parPersonne }) {
    const f = d.f;
    const id = choixAgence.id;
    poserOccupe(true); agenceMessage = ''; majDecision();
    let r;
    try { r = await donnees().choisirAgence(f.id, id); } catch (e) {
      poserOccupe(false);
      if (!vivant || d?.f?.id !== f.id) return;
      agenceMessage = messageDe(e);
      if (CODES_A_RECHARGER.has(e?.code)) await charger(true); else majDecision();
      return;
    }
    if (r?.comptee !== true) {
      if (r?.raison === 'pas_allume') oublierInterrupteur();
      poserOccupe(false);
      if (!vivant || d?.f?.id !== f.id) return;
      agenceMessage = r?.message ?? MESSAGE_PAR_DEFAUT;
      // Refus « controles » : la base n'a PAS gardé l'agence ; elle reste choisie ici et repart au dernier point passé. Tout autre refus : la page n'est plus à jour.
      if (r?.raison === 'controles') { majDecision(); majControles(); } else await charger(true);
      return;
    }
    if (parPersonne && r.deja !== true) annoncerFactureValidee(f.id);
    if (!vivant) { relireCompteurMenu(); return; }
    choixAgence = null; agenceConfirmee = null; agenceLocale = null; agenceDevinee = false; agenceReprise = false; choixChantier = null;
    agenceAvis = r.avertissements?.[0]?.message ? TEXTES_SANS_VALIDATION.nomDifferent : '';
    d = { ...d, comptage: { etat: 'ok', comptee: true, comptee_le: r.deja ? d.comptage?.comptee_le ?? null : new Date().toISOString() } };
    await apresEcriture(TEXTES_SANS_VALIDATION.comptee, { attendu: (x) => x.statut === 'acceptee', corriger: (x) => ({ ...x, statut: 'acceptee', etablissement_id: id, acceptee_malgre_alerte: false, motif_refus: null }) });
  }
  /**
   * L'agence choisie dans la liste, ou la proposition validée par la coche verte, d'une facture qui ne compte pas encore : elle s'enregistre TOUT DE SUITE (porte `poser_agence`, 175) ;
   * la facture ne compte pas pour autant. Interrupteur allumé et contrôles passés : la facture compte alors sans autre geste. Refusée : la case revient comme avant, le refus est dessous.
   * Base sans 175 : l'agence est retenue ici et part avec la facture, comme avant (la case le dit). Rend vrai si elle est enregistrée.
   */
  async function validerAgence(choix) {
    if (occupe || !d || d.f.statut !== 'a_valider' || !choix || compteLecteur()) return false;
    const f = d.f;
    const avant = { choixAgence, agenceDevinee, agenceReprise, agenceTouchee, agenceConfirmee, agenceLocale, agenceVidee };
    agenceVidee = false; choixAgence = { id: choix.id, libelle: choix.libelle }; agenceDevinee = false; agenceReprise = false; agenceTouchee = true; agenceConfirmee = choix.id; agenceLocale = null; agenceMessage = ''; erreurDecision = '';
    const deja = String(choix.id) === String(f.etablissement_id ?? '');
    let enregistree = deja;
    if (!deja && agenceEnregistrable()) {
      agenceEnCours = true; poserOccupe(true); majDecision();
      try {
        const r = await donnees().poserAgence(f.id, f.etablissement_id ?? null, choix.id, proposeeALaPorte(f));
        agenceEnCours = false;
        rapide.jeter(); // la page gardée en réserve montre l'agence d'avant
        if (!vivant || d?.f?.id !== f.id) { poserOccupe(false); return true; }
        const id = r?.agence_id ?? choix.id; // agence fusionnée entre-temps : sa cible
        const a = d.agences?.find((x) => x.id === id);
        choixAgence = { id, libelle: a ? libelleAgence(a) : choix.libelle }; agenceConfirmee = id;
        if (!moi) { try { moi = String((await obtenirBadge()).claims?.email ?? ''); } catch { /* le texte dit alors seulement que l'agence est validée */ } }
        d = { ...d, f: { ...d.f, etablissement_id: id }, agencePosee: { etat: 'ok', ligne: { facture_id: f.id, etablissement_id: id, pose_par: moi || null, pose_le: new Date().toISOString() } } };
        d.f = nommer(d.f);
        await suivreLeLienAgence(f, id);
        if (!vivant || d?.f?.id !== f.id) { poserOccupe(false); return true; }
        enregistree = true;
        poserOccupe(false);
      } catch (e) {
        agenceEnCours = false; poserOccupe(false);
        if (!vivant || d?.f?.id !== f.id) return false;
        if (!estAbsent(e)) {
          ({ choixAgence, agenceDevinee, agenceReprise, agenceTouchee, agenceConfirmee, agenceLocale, agenceVidee } = avant);
          agenceMessage = messageDe(e);
          if (e?.code === 'a_change' || CODES_A_RECHARGER.has(e?.code)) await charger(true); else rendre();
          return false;
        }
        d = { ...d, agencePosee: { etat: 'absente', ligne: null } };
      }
    }
    if (!enregistree) agenceLocale = choixAgence.id;
    if (allume() && (!enregistree || passeLesControles(controlesDe(), d.f))) { await choisirAgence({ parPersonne: true }); return enregistree; }
    rendre();
    return enregistree;
  }
  /** « À choisir » vide la case d'une facture qui ne compte pas encore. Non quand la base a déjà l'agence et ne sait pas la retirer (sans 175). */
  const agenceVidable = () => !d.f.etablissement_id || (agenceEnregistrable() && typeof donnees().retirerAgence === 'function');
  /**
   * « À choisir » dans la liste : l'agence enregistrée est retirée TOUT DE SUITE (porte `retirer_agence`, 175). Une agence seulement proposée, ou retenue ici (base sans 175), n'est pas
   * dans la base : rien à écrire. Refusée : la case reste comme avant, le refus est dessous.
   */
  async function remettreAgenceAChoisir() {
    if (occupe || !d || d.f.statut !== 'a_valider' || compteLecteur() || !agenceVidable()) return;
    const f = d.f;
    agenceMessage = ''; erreurDecision = '';
    if (f.etablissement_id) {
      agenceEnCours = true; poserOccupe(true); majDecision();
      try { await donnees().retirerAgence(f.id, f.etablissement_id); } catch (e) {
        agenceEnCours = false; poserOccupe(false);
        if (!vivant || d?.f?.id !== f.id) return;
        agenceMessage = messageDe(e);
        if (e?.code === 'a_change' || CODES_A_RECHARGER.has(e?.code)) await charger(true); else rendre();
        return;
      }
      agenceEnCours = false; poserOccupe(false);
      rapide.jeter(); // la page gardée en réserve montre l'agence d'avant
      if (!vivant || d?.f?.id !== f.id) return;
      d = { ...d, f: nommer({ ...d.f, etablissement_id: null }), agencePosee: { etat: 'ok', ligne: null } };
    }
    choixAgence = null; agenceDevinee = false; agenceReprise = false; agenceTouchee = true; agenceConfirmee = null; agenceLocale = null; agenceVidee = true;
    rendre();
  }
  /** Ce qui reste sous « Nos contrôles » d'une facture qui ne compte pas : plus de « Ta décision » ; « Rejeter la facture » seulement si la barre des étapes ne le porte pas. */
  function blocSansValidation() {
    const rejeter = etape.porteAction() || compteLecteur() ? null : boutonRejeter();
    const listes = d.agences && d.chantiers ? null : h('p', { class: 'erreur', role: 'alert', dataset: { etat: 'listes-illisibles' } }, d.agences ? TEXTES_SANS_VALIDATION.chantiersIllisibles : TEXTES_SANS_VALIDATION.listesIllisibles, ' ',
      h('button', { type: 'button', class: 'bouton bouton-secondaire', disabled: occupe, dataset: { action: 'reessayer-listes' }, onclick: () => (occupe ? null : charger(true)) }, icone('refresh-cw', { taille: 16 }), 'Réessayer'));
    // Interrupteur éteint : rien ne peut faire compter la facture, la fiche le dit (illisible : la phrase du comptage montre déjà « – ⓘ »).
    const eteint = allume() || d.comptage?.etat === 'panne' ? null : h('p', { class: 'aide', dataset: { role: 'pas-allume' } }, PHRASE_PAS_ALLUME);
    return [listes, eteint, erreurDecision ? h('p', { class: 'erreur', role: 'alert', dataset: { erreur: 'decision' } }, `⚠ ${erreurDecision}`) : null, rejeter ? h('div', { class: 'actions-decision' }, rejeter) : null].filter(Boolean);
  }

  /**
   * La case « Agence » (gabarit de la liste de choix unique, dessin du 23/12/2026) : « À choisir », « proposée » en pointillés avec sa coche verte, « validée » au bord gris fin.
   * Facture qui compte : choisir une autre agence la change tout de suite (porte `changer_agence`, 143). Facture rejetée : la case grisée « non modifiable ».
   */
  function majCaseAgence() {
    if (!zoneCaseAgence || !d) return;
    const f = d.f;
    const T = TEXTES_FICHE_COMPTE;
    if (f.statut === 'refusee') {
      // Comme sur la fiche rejetée d'avant (spec 10, C10 : mêmes mots, mêmes bulles).
      const gardee = f.etablissement_id ? d.agences?.find((a) => a.id === f.etablissement_id) ?? null : null;
      const v = valeurCaseRejetee(f.etablissement_id, gardee ? libelleAgence(gardee) : null, TEXTES_FICHE_REJETEE.agenceIllisible);
      remplir(zoneCaseAgence, h('span', { class: 'etiquette' }, T.agence, ' ', h('span', { class: 'badge-cadre', dataset: { role: 'non-modifiable' } }, TEXTES_FICHE_REJETEE.nonModifiable)),
        h('span', { class: 'corr-valeur' }, h('span', { class: 'valeur-grisee', dataset: { role: 'valeur-gardee' } }, v.texte ?? valeurManquante(v.manque, T.agence))));
      return;
    }
    const compte = f.statut !== 'a_valider';
    const lecteur = compteLecteur();
    reglageAgence.aFaire(false); // remis plus bas s'il y a une agence à valider
    const obligatoire = !compte && !allume() ? h('span', { class: 'badge-cadre', dataset: { role: 'badge-cadre' } }, 'obligatoire') : null;
    const parLien = etoileAgence.present();
    let titre;
    if (parLien) {
      const lu = etoileAgence.texte('facture');
      titre = h('span', { class: 'etiquette case-ia-titre' }, T.agence, obligatoire ? [' ', obligatoire] : null, lu ? h('small', { class: 'aide', dataset: { role: 'texte-lu' } }, ' ', TEXTES_LIEN_IA.lu(lu)) : null);
    } else {
      reglageAgence.complement(obligatoire);
      reglageAgence.exemple(agenceProposee() ? choixAgence.libelle : null);
      reglageAgence.pour(f.fiche_fournisseur?.id ?? null, f.nom_court_fournisseur || f.fiche_fournisseur?.nom || f.fournisseur || '');
      reglageAgence.redessiner();
      titre = reglageAgence.element;
    }
    const etoile = parLien ? etoileAgence.etoile('facture', { bloque: occupe }) : null;
    /** Sous la case : « rien de lu sur la facture », le choix en attente, la question. */
    const sousLEtoile = (valeurId) => etoileAgence.sous('facture', { valeurId });
    const message = agenceMessage ? h('p', { class: 'erreur', role: 'alert', dataset: { erreur: 'agence' } }, agenceMessage) : null;
    const avis = (texte) => h('p', { class: 'corr-avertissement-compte', role: 'note', dataset: { role: 'agence-nom-different' } }, icone('triangle-alert', { taille: 16 }), ' ', texte);
    const auteur = auteurDeLAgence(f, d.agencePosee);
    if (compte) {
      const v = valeurCaseAgence(f, d.agences, libelleAgence);
      // Pas d'agence, liste illisible ou compte qui ne change rien : la valeur seule, comme avant.
      const corps = crayonAgencePossible(f, d.agences, lecteur)
        ? [caseChoix({ etat: 'valide', texte: v.texte ?? '–', role: 'case-agence', roleTexte: 'agence-facture', nom: T.agence, desactive: occupe, enCours: agenceEnCours, etoile,
          surOuvrir: (zone) => ouvrirListeAgences(zone, { choisir: (a) => changerLAgence(a), actuelle: f.etablissement_id,
            pied: h('p', { class: 'corr-avertissement-compte', role: 'note', dataset: { role: 'avertissement-compte' } }, icone('triangle-alert', { taille: 16 }), ' ', PHRASE_ACCEPTEE) }) }), v.texte ? null : iconeInfo(v.manque, T.agence)]
        : [h('span', { class: 'valeur-lue', dataset: { role: 'agence-facture' } }, v.texte ?? valeurManquante(v.manque, T.agence))];
      remplir(zoneCaseAgence, titre, h('div', { class: 'case-agence-ligne' }, corps), f.etablissement_id && v.texte ? sousCase('valide', { auteur, moi }) : null, sousLEtoile(f.etablissement_id), message, allume() && agenceAvis ? avis(agenceAvis) : null);
      return;
    }
    const montree = agenceMontree();
    if (!Array.isArray(d.agences)) { // liste illisible : rien à choisir (message + « Réessayer » sous la fiche)
      remplir(zoneCaseAgence, titre, h('div', { class: 'case-agence-ligne' }, h('span', { class: 'valeur-lue', dataset: { role: 'agence-facture' } }, valeurManquante(T.bulleAgenceIllisible, T.agence))), message);
      return;
    }
    const proposee = agenceProposee() ? montree : null;
    const etat = etatDeChoix({ valeur: proposee ? null : montree, auteur, proposition: proposee });
    // Agence posée par l'automatique, contrôles passés, « plus de validation » allumé : faire compter la facture reste le geste d'une personne (145) ; la coche le porte.
    const aCompter = etat === 'auto' && allume() && !pasEncore();
    reglageAgence.aFaire(!lecteur && !occupe && (etat !== 'auto' && etat !== 'valide' || aCompter));
    const laCase = caseChoix({ etat, texte: montree?.libelle ?? T.aChoisir, role: 'case-agence', roleTexte: 'agence-facture', nom: T.agence, desactive: occupe || lecteur, enCours: agenceEnCours,
      surOuvrir: (zone) => ouvrirListeAgences(zone, { choisir: (a) => validerAgence(a), aChoisir: agenceVidable() ? () => remettreAgenceAChoisir() : null, proposee, actuelle: proposee ? null : montree?.id ?? null }),
      coche: (proposee || aCompter) && !lecteur ? { valeur: montree.libelle, toujours: aCompter, desactive: occupe, enCours: agenceEnCours, onclick: () => validerAgence(montree) } : null, etoile });
    const a = montree ? d.agences.find((x) => x.id === montree.id) : null;
    const nomDifferent = allume() && a ? alerteNomFournisseur(f.fournisseur, a.fournisseur?.nom) : null; // avertissement seulement : il ne bloque pas
    const S = TEXTES_SANS_VALIDATION;
    const aide = agenceLocale ? { role: 'agence-en-attente', texte: allume() ? S.agenceEnAttente : T.pasEncoreEnregistree }
      : proposee && agenceReprise ? { role: 'agence-reprise', texte: MENTION_REPRISE }
        : etat === 'valide' && allume() && pasEncore() ? { role: 'agence-en-attente', texte: S.agenceEnregistree } : null;
    // Validée, mais l'auteur ne se lit pas (vue absente ou en panne) : rien n'est dit, plutôt qu'un auteur inventé.
    const sous = etat === 'propose' || (!agenceLocale && etat !== 'a_choisir' && auteur) ? sousCase(etat, { auteur, moi }) : null;
    remplir(zoneCaseAgence, titre, h('div', { class: 'case-agence-ligne' }, laCase, montree ? null : iconeInfo(allume() ? S.sansAgence : BULLE_AGENCE_MANQUANTE, T.agence)), sous,
      aide ? h('p', { class: 'aide', dataset: { role: aide.role } }, aide.texte) : null, sousLEtoile(montree?.id ?? null), nomDifferent ? avis(S.nomDifferent) : null, message);
  }
  /** Une autre agence choisie sur une facture qui compte : la porte `changer_agence` (143), puis la fiche relue et la fenêtre « Agence changée. » (8 s). Refusée : la phrase sous la case. */
  async function changerLAgence(choix) {
    if (occupe || !d || !choix) return;
    const f = d.f;
    const id = choix.id;
    agenceMessage = ''; agenceAvis = '';
    if (String(id) === String(f.etablissement_id)) { majCaseAgence(); return; } // rien de changé : rien à écrire
    agenceEnCours = true; poserOccupe(true); majCaseAgence();
    try { await donnees().changerAgence(f.id, f.etablissement_id ?? null, id); } catch (e) {
      agenceEnCours = false; poserOccupe(false);
      if (!vivant) return;
      agenceMessage = messageDe(e);
      if (e?.code === 'a_change' || CODES_A_RECHARGER.has(e?.code)) await charger(true); else majCaseAgence();
      return;
    }
    agenceEnCours = false;
    await apresEcriture(null, { attendu: (x) => String(x.etablissement_id) === String(id), corriger: (x) => ({ ...x, etablissement_id: id }) });
    if (vivant && d?.f?.id === f.id && await etoileAgence.apresChoix([{ endroit: 'facture', choixId: id }])) majCaseAgence();
    if (vivant) toast(TEXTES_FICHE_COMPTE.agenceChangee, { duree: DUREE_AGENCE_CHANGEE });
  }

  // ------------------------------------------------------------ décision
  /** Les choix d'une liste, favoris de la personne EN HAUT (avant la coupe des longues listes : un favori n'est jamais caché), puis la recherche. */
  function favorisPuisAutres(options, genre, saisie) {
    const r = filtrerOptions(favorisEnTete(options, (o) => estFavori(genre, o.cleFavori)), saisie);
    return { ...r, options: favorisEnTete(r.options, (o) => o.favori === true) };
  }
  function fournirChantiers(saisie) {
    const { options, tronque } = favorisPuisAutres(optionsChantiers(d.chantiers ?? []), GENRE_CHANTIER, saisie);
    return { resultats: options.map((o) => ({ id: o.id, libelle: o.libelle, favori: o.favori, finFavoris: o.finFavoris, sousTitre: [o.grise, o.detail].filter(Boolean).join(' · ') || undefined,
      segments: decouperSurligne(o.libelle, saisie).map((s) => ({ texte: s.texte, fort: s.trouve })) })), tronque };
  }

  /** Crée un chantier (fenêtre « Nouveau chantier », action `creer_chantier`), relit la liste et renvoie le chantier créé : il est choisi aussitôt. */
  async function creerUnChantier() {
    let saisi = null;
    const caseClient = await preparerCaseClient({ client: clientBase, actions: actionsBase });
    if (!vivant) return null;
    const r = await fenetreNouveauChantier({
      caseClient: caseClient?.element ? caseClient : null,
      fournirClient: fournirClients(() => d.chantiers ?? []),
      executer: async (champs) => {
        saisi = champs;
        try { return await donnees().creerChantier(champs); } catch (e) { if (CODES_A_RECHARGER.has(e?.code)) void charger(true); throw e; }
      },
    });
    if (!r?.ok) return null;
    try { d.chantiers = await donnees().listerChantiers(); } catch { /* la liste sera relue à la prochaine lecture */ }
    const id = r.resultat?.chantier_id;
    const c = id !== undefined && id !== null ? d.chantiers?.find((x) => String(x.id) === String(id)) : d.chantiers?.find((x) => x.nom === saisi?.nom?.trim());
    if (!c) { void charger(true); return null; } // créé mais introuvable dans la liste relue : l'écran est relu, rien n'est choisi à tort
    if (vivant) toast(`Chantier ajouté : ${c.nom ?? saisi?.nom ?? ''}`.trim(), { duree: DUREE_MESSAGE }); // comme le « + Chantier » du volet
    if (vivant) direNonRelie(r.nonRelie);
    return { id: c.id, libelle: libelleChantier(c) };
  }

  async function creerUneAgence() {
    const r = await fenetreAgence({
      champsInitiaux: champsAgenceDepuis(d.f.extraction),
      executer: async (champs) => {
        try { return await donnees().creerAgence(champs); } catch (e) { if (CODES_A_RECHARGER.has(e?.code)) void charger(true); throw e; }
      },
    });
    if (!r?.ok) return null;
    const id = r.resultat?.agence_id;
    if (!id) return null;
    try { d.agences = await donnees().listerAgences(); } catch { /* la liste sera relue à la prochaine lecture */ }
    // La fiche qui vient d'être créée nomme la facture tout de suite (titre et cadre), après que le champ « Agence » a pris son choix.
    const avant = nomFournisseurAffiche(d.f);
    d.f = nommer(d.f);
    if (nomFournisseurAffiche(d.f) !== avant) setTimeout(rendre, 0);
    const a = d.agences?.find((x) => x.id === id);
    return { id, libelle: a ? libelleAgence(a) : nomFournisseurAffiche(d.f) };
  }

  let zoneDecision = null;
  function blocDecision() {
    // Conteneur des gestes qui restent (« Rejeter », « Relier », messages d'erreur) et du bandeau d'une facture rejetée ; `majDecision` choisit son habillage.
    zoneDecision = h('section', { class: 'cadres-decision', dataset: { bloc: 'decision' } });
    majDecision();
    return zoneDecision;
  }

  function majDecision() {
    if (!zoneDecision || !d) return;
    const f = d.f;
    if (f.statut === 'refusee') { zoneDecision.className = 'cadres-decision'; remplir(zoneDecision, ...blocRejetee(f)); return; } // spec 10 (C9, C10) : bandeau rouge puis cases grisées
    // A4 « fiche sans Rouvrir » : plus de carte « Décision » ; il ne reste que les boutons d'avant (« Rejeter », « Relier », « Changer de chantier »), sous « La facture ».
    if (f.statut !== 'a_valider') { const b = blocDejaDecidee(f); zoneDecision.className = b.length ? 'actions-apres-decision' : ''; remplir(zoneDecision, ...b); return; }
    // Facture à contrôler : aucun geste de validation, rien à la place (décision du 23/12/2026 : « Accepter » n'existe plus, que l'interrupteur soit allumé ou non).
    majCaseAgence(); const b = blocSansValidation(); zoneDecision.className = b.length ? 'actions-apres-decision' : ''; remplir(zoneDecision, ...b);
  }

  /** Spec 10 (C8) : l'étiquette d'état, la même en tête de la fiche et dans le bloc « Décision » : le mot de etatAffiche et sa couleur ; statut inconnu : « – » et sa bulle ⓘ. */
  function badgeEtat(role = null) {
    const e = etatDeFiche(d.f, d.etatIa);
    const attrs = role ? { dataset: { role } } : {};
    return e.explication ? h('span', attrs, valeurManquante(e.explication, 'État')) : h('span', { class: `badge ${e.classe}`, ...attrs }, e.mot);
  }

  /**
   * Spec 10, PR 10d (C9, C10, dessin 3 validé le 15/12/2026) : la fiche d'une facture REJETÉE. Le bandeau rouge (motif, auteur, date, original d'un doublon, explication,
   * « Annuler le rejet ») puis les deux cases « Agence du fournisseur » et « Chantier », grisées : la valeur gardée, sinon « – » et sa bulle ⓘ. Le reste de la fiche ne change pas.
   */
  function blocRejetee(f) {
    const b = bandeauRejet(f, d.rejet);
    const t = titreBandeauRejet(b, dateFr);
    const T = TEXTES_FICHE_REJETEE;
    const chantierGarde = f.chantier_id ? d.chantiers?.find((c) => c.id === f.chantier_id) ?? null : null;
    const uneCase = (cle, libelle, v) => h('div', { class: 'case-rejetee', dataset: { case: cle } },
      h('h2', {}, libelle, ' ', h('span', { class: 'badge-cadre', dataset: { role: 'non-modifiable' } }, T.nonModifiable)),
      h('p', { class: 'valeur-grisee', dataset: { role: 'valeur-gardee' } }, v.texte ?? valeurManquante(v.manque, libelle)));
    return [
      h('section', { class: 'carte-section bandeau-rejet', dataset: { role: 'bandeau-rejet' } },
        h('p', { class: 'bandeau-rejet-titre', dataset: { role: 'rejet-titre' } }, icone('x', { taille: 16 }), h('b', {}, t.fort), t.suite),
        b.original ? h('p', { dataset: { role: 'rejet-original' } }, `${T.original} `,
          h('a', { href: lien(adresseFacture(b.original.id)), dataset: { action: 'ouvrir-original' } }, texteOriginal(b.original), ' ', icone('external-link', { taille: 14 }))) : null,
        h('p', { dataset: { role: 'rejet-explication' } }, `${T.explication} `, b.phrase ?? valeurManquante(T.sansExplication, 'Explication')),
        erreurDecision ? h('p', { class: 'erreur', role: 'alert', dataset: { erreur: 'decision' } }, `⚠ ${erreurDecision}`) : null,
        etape.porteAction() ? null : h('div', { class: 'actions-decision' },
          h('button', { type: 'button', class: 'bouton bouton-secondaire', disabled: occupe, dataset: { action: 'annuler-rejet' }, onclick: () => annulerLeRejet() }, icone('rotate-ccw', { taille: 16 }), T.annuler))),
      // A4 : la case « Agence » grisée est passée dans « La facture » (case « Agence », même rendu) ; ici ne reste que « Chantier ».
      h('section', { class: 'carte-section cadre-decision cases-rejetees', dataset: { role: 'cases-rejetees' } },
        // Relecture Fable de la PR 1215 (18/12/2026) : comme « Chantier : » d'une facture décidée, la case lit la destination de l'étape « Chantiers » (Frais généraux, Stock, plusieurs chantiers) ;
        // `f.chantier_id` seul disait « rien à affecter » à tort. Ancien cadre (base sans la migration 100) : la valeur de l'identité, comme avant.
        uneCase('chantier', T.chantier, (() => {
          if (etape.enErreur()) return { manque: T.chantierIllisible };
          const gardee = etape.ancienCadre() ? null : etape.destinationGardee(d);
          return gardee ? { texte: gardee } : valeurCaseRejetee(f.chantier_id, chantierGarde ? libelleChantier(chantierGarde) : f.chantiers?.nom ?? null, T.chantierIllisible);
        })())),
    ];
  }

  /**
   * A4 « fiche sans réouverture » (22/12/2026, brief §3.6) : la carte « Décision » d'une facture qui compte est retirée (titre, badge, « le … par … », motif, « Chantier : »,
   * et son bouton de réouverture). Il ne reste que les boutons qui n'ont pas d'autre place : « Rejeter la facture » quand la ligne des étapes ne le porte pas, « Relier à un
   * chantier » et « Changer de chantier » seulement sur une base sans l'étape « Chantiers ». Rien à montrer :
   * liste vide (aucune carte). Le chemin de réouverture reste dans le code : le crayon de la référence ou de l'unité d'une ligne y mène (jusqu'à B1b).
   */
  function blocDejaDecidee(f) {
    // 23/12/2026 (décision du propriétaire) : on relie et on change de chantier avec les listes de l'étape « Chantiers » ; « Relier » et « Changer de chantier » ne restent que sur une base sans ces listes.
    const lia = etape.ancienCadre() ? offreLiaison(f) : 'aucune';
    const chg = etape.ancienCadre() ? offreChangementChantier(f, { supabase: donnees().estSupabase() }) : 'aucune';
    const rejeter = f.statut === 'acceptee' && !donnees().estSupabase() && !etape.porteAction() && !compteLecteur();
    const relierOk = lia === 'bouton' && !compteLecteur();
    const changerOk = chg !== 'aucune' && !compteLecteur();
    // Base sans l'étape « Chantiers » (migration 100) : le cadre « Chantier » reste (brief §3.6) ; pour une facture qui compte, c'est la ligne « Chantier : … » d'avant
    // (sinon le chantier ne se lirait plus nulle part). Avec l'étape, le chantier se lit à l'étape.
    const chantierAncien = f.statut === 'acceptee' && etape.ancienCadre();
    if (!rejeter && !relierOk && !changerOk && !erreurDecision && !chantierAncien) return [];
    return [
      chantierAncien ? h('p', { dataset: { role: 'chantier-decide' } }, h('b', {}, 'Chantier : '), f.chantiers?.nom ?? 'Aucun chantier') : null,
      erreurDecision ? h('p', { class: 'erreur', role: 'alert', dataset: { erreur: 'decision' } }, `⚠ ${erreurDecision}`) : null,
      h('div', { class: 'actions-decision' },
        rejeter ? boutonRejeter() : null, // spec 10 (C1) : « ✕ Rejeter » aussi sur une facture qui compte ; base Supabase (sans la porte) : l'ancien refus ne vaut que pour une facture à valider
        relierOk ? h('button', { type: 'button', class: 'bouton bouton-secondaire', disabled: occupe, dataset: { action: 'relier' }, onclick: relier }, icone('link', { taille: 16 }), 'Relier à un chantier') : null,
        changerOk ? h('button', { type: 'button', class: 'bouton bouton-secondaire', disabled: occupe || chg === 'grise', title: chg === 'grise' ? RAISON_CHANGEMENT_SUPABASE : null,
          dataset: { action: 'changer-chantier' }, onclick: changerChantier }, icone('arrow-right-left', { taille: 16 }), 'Changer de chantier') : null),
      changerOk && chg === 'grise' ? h('p', { class: 'aide', dataset: { role: 'raison-changement' } }, icone('info', { taille: 14 }), ' ', RAISON_CHANGEMENT_SUPABASE) : null,
    ];
  }

  // ------------------------------------------------------------ actions (écritures par la couche des actions ; la page est relue après)
  /** Rejet réussi : dans la pile, on passe à la facture suivante (aucune relecture) ; sinon la page est relue. */
  /** A21 : le nombre « Factures en cours » du menu suit chaque écriture réussie de la page (jamais attendu, jamais bloquant). */
  const majCompteurMenu = relireCompteurMenu;

  async function decisionFaite(message, decision, ecrit) {
    if (!surDecision) { await apresEcriture(message, ecrit); return; }
    majCompteurMenu(); // dans la pile (la page est remplacée par la suivante, apresEcriture n'est pas appelé)
    erreurDecision = '';
    if (!vivant) { poserOccupe(false); return; }
    poserOccupe(true); majDecision(); // la pile remplace cette page par la facture suivante : les boutons restent éteints d'ici là (jamais deux décisions sur la même facture)
    surDecision({ decision, facture: d.f, message });
  }

  /** Écriture réussie. `ecrit` (A30) = { attendu, corriger } : la page montre TOUT DE SUITE ce que le serveur a confirmé, puis relit la facture (voir `charger`). */
  async function apresEcriture(message, ecrit = null) {
    majCompteurMenu();
    navFactures?.arreter(); navFactures = null; navInfo = null; navLue = false; // le navigateur est relu avec la facture (la liste des factures à valider a changé)
    poserOccupe(false); erreurDecision = '';
    if (ecrit && d && vivant) { d = { ...d, f: ecrit.corriger(d.f), etatIa: null, rejet: null }; rendre(); } // l'état et le rejet d'avant ne valent plus : mot de repli jusqu'à la relecture
    await charger(true, ecrit);
    if (vivant && message) toast(message, { duree: DUREE_MESSAGE });
  }

  /** Fin d'une écriture faite dans une fenêtre : si le serveur dit que la facture a changé (`perime`), le message reste affiché hors de la fenêtre et la page est relue. */
  async function finEcriture(r, message, ecrit) {
    if (r.resultat?.perime) { poserOccupe(false); await charger(true); return; }
    await apresEcriture(message, ecrit);
  }

  const annoncerFactureValidee = (id) => annoncer('facture-validee', { id });
  /** Spec 10 (C1) : le bouton « ✕ Rejeter » de « Ta décision » (à la place de « Refuser » et « Refuser : c'est un doublon »). */
  // occupe: false : rejeter() attend la fenêtre « Rejeter la facture » ; c'est elle (ses boutons d'envoi) qui est occupée pendant l'écriture, pas ce bouton.
  const boutonRejeter = () => h('button', { type: 'button', class: 'bouton bouton-secondaire', disabled: occupe, occupe: false, exclusifs: 'decision', 'aria-label': nomCompletFacture(TEXTES_REJET.bouton), dataset: { action: 'rejeter' }, onclick: () => rejeter() },
    icone('x', { taille: 16 }), TEXTES_REJET.bouton);

  /**
   * Liste des factures, ligne 66 (20/12/2026) : le bouton posé à DROITE de la ligne des étapes. « Rejeter la facture », ou « Annuler le rejet » sur une facture rejetée :
   * même fenêtre et même porte que les boutons d'avant (rejeter, annulerLeRejet), qui ne restent dans leur carte que si la ligne des étapes ne se dessine pas (lecture en cours ou en échec,
   * base sans la migration 100). Bouton normal (pas jaune). Le rôle de la personne n'est pas connu de cet écran (comme pour les autres boutons de la fiche) : pour un compte en lecture seule, c'est la porte qui refuse.
   */
  function boutonDesEtapes() {
    if (!d?.f) return null;
    const f = d.f;
    if (f.statut === 'refusee') return h('button', { type: 'button', class: 'bouton bouton-secondaire', disabled: occupe, dataset: { action: 'annuler-rejet' }, onclick: () => annulerLeRejet() }, icone('rotate-ccw', { taille: 16 }), TEXTES_FICHE_REJETEE.annuler);
    if (f.statut !== 'a_valider' && !(f.statut === 'acceptee' && !donnees().estSupabase())) return null;
    return h('button', { type: 'button', class: 'bouton bouton-secondaire', disabled: occupe, occupe: false, exclusifs: 'decision', 'aria-label': nomCompletFacture(TEXTES_REJET.titre), dataset: { action: 'rejeter' }, onclick: () => rejeter() },
      icone('x', { taille: 16 }), TEXTES_REJET.titre);
  }

  /**
   * Spec 10, PR 10c (C2 à C7) : la fenêtre « Rejeter la facture », puis (hors de la pile) la facture suivante de la liste d'où l'on vient (« ‹ n sur N › », lue AVANT le rejet),
   * ou la liste « À traiter ou en cours » s'il n'en reste pas ou si on n'est pas venu d'une liste ; enfin la vignette « Annuler » de 8 s. Dans la pile : `surDecision`, comme avant.
   * C6 : motif « Doublon » et contrôle « Doublon » qui a trouvé une facture : elle part comme original ; si la base la refuse (`original_invalide`), le rejet repart sans elle.
   */
  /** `motif` : déjà coché à l'ouverture (Acquitter 2 : « doublon », depuis la ligne du doublon). */
  async function rejeter(motif = null) {
    if (occupe || !d) return;
    const f = d.f;
    const controles = controlesDe();
    // Acquitter 2 : un doublon acquitté (vert) reste proposé comme motif : on lit son état d'origine.
    const trouve = (id) => controles.find((c) => c.id === id && ['anomalie', 'alerte'].includes(c.etatConstate ?? c.etat)) ?? null;
    const doublonNumero = trouve('doublon');
    const r = await fenetreRejet({
      f, motif, doublonVu: !!(doublonNumero || trouve('doublon_contenu')), lireNumeroOriginalDe: () => donnees().lireNumeroOriginalDe(f.id),
      executer: async ({ code, phrase }) => {
        poserOccupe(true); // la pile désactive « Passer » pendant l'écriture
        try {
          const corps = corpsRejet({ f, code, phrase, autreId: doublonNumero?.autreId ?? null });
          try { await ecrireRejet(corps); } catch (e) {
            if (e?.code === 'deja_traitee' && surPerimee) return { perime: messageDe(e) }; // dans la pile : la facture n'y est plus (comme avant le rejet), on passe à la suivante
            throw e;
          }
        } finally { poserOccupe(false); }
        return { code, phrase };
      },
    });
    if (!r?.ok) return;
    if (r.resultat?.perime) { if (vivant) quitterPerimee(r.resultat.perime); return; }
    await suiteDuRejet(f, r.resultat?.code, r.resultat?.phrase);
  }

  /** L'écriture d'un rejet (porte `rejeter_facture`) : un original que la base n’admet pas (`original_invalide`) repart sans lui. Commun à la fenêtre et aux gestes du doublon (A21). */
  async function ecrireRejet(corps) {
    try { return await donnees().rejeter(corps); } catch (e) {
      if (!corps.original_id || e?.code !== 'original_invalide') throw e;
      const { original_id: _sans, ...sansOriginal } = corps;
      return donnees().rejeter(sansOriginal);
    }
  }

  /**
   * Après un rejet réussi de la facture affichée : dans la pile, `surDecision` ; sinon la facture suivante (ou la liste), le compteur du menu et la vignette « Annuler » de 8 s.
   * Une seule suite, pour la fenêtre « Rejeter la facture » et pour « Rejeter celle-ci » de l'alerte du doublon (A21).
   */
  async function suiteDuRejet(f, code, phrase) {
    if (surDecision) { await decisionFaite('Facture rejetée', 'refusee', ecritRefusee(motifEnTexte(code, phrase))); return; }
    // Relecture Fable (11) : l'ordre est lu APRÈS la fenêtre (il a pu arriver pendant qu'elle était ouverte) ; d'abord celui de la vue d'où l'on a ouvert la ligne (suite-factures.js), sinon « ‹ n sur N › ».
    const ids = ordreAutour(f.id)?.ids ?? navInfo?.ids.filter((x) => x === f.id || !navInfo.finies?.has(x)) ?? null;
    const suivante = factureApresRejet(ids && encoreATraiter(ids, f.id), f.id);
    retirerDeOrdre(f.id);
    relireCompteurMenu();
    vignetteRejet(f.id, nomFactureRejetee(nomFournisseurAffiche(f), f.numero), { avaitChoix: !!(f.etablissement_id || f.chantier_id) });
    if (!vivant) return; // relecture Fable (7) : la page a été quittée pendant l'écriture : compteur et vignette quand même, pas de navigation
    if (suivante && ouvrirParLaListe(suivante)) return; // la suivante, par le même chemin qu'un clic sur sa ligne (onglet du fournisseur, facture seule…)
    naviguer(suivante ? adresseFacture(suivante) : adresseDeVue(VUE_APRES_REJET));
  }

  async function rouvrir() {
    if (occupe) return;
    const r = await fenetreMotif({
      titre: 'Rouvrir la facture', consigne: `${TEXTE_CONFIRMATION} Explique pourquoi tu la rouvres.`, libelle: 'Rouvrir',
      executer: async (motif) => {
        try { await donnees().rouvrir(d.f.id, motif); } catch (e) { if (e?.code === 'deja_traitee' || e?.code === 'facture_introuvable') { erreurDecision = messageDe(e); return { perime: true }; } throw e; }
        return { perime: false };
      },
    });
    if (!vivant || !r?.ok) return;
    await finEcriture(r, MESSAGE_ROUVERTE, ECRIT_ROUVERTE);
  }

  async function relier() {
    if (occupe) return;
    const r = await fenetreLiaison({
      fournir: fournirChantiers, phraseFerme: (id) => phraseChantierFerme(d.chantiers?.find((c) => c.id === id) ?? {}),
      executer: async (chantierId) => {
        try { await donnees().relier(d.f.id, chantierId); } catch (e) { if (CODES_LIAISON_PERIMEE.has(e?.code)) { erreurDecision = messageDe(e); return { perime: true }; } if (CODES_A_RECHARGER.has(e?.code)) void charger(true); throw e; }
        return { perime: false, chantierId };
      },
    });
    if (!vivant || !r?.ok) return;
    const id = r.resultat?.chantierId;
    await finEcriture(r, MESSAGE_RELIEE, id ? ecritReliee({ id, nom: d?.chantiers?.find((c) => c.id === id)?.nom ?? null }) : null);
  }

  /**
   * 23/12/2026 : après un choix sur « Toute la facture », la base écrit aussi le chantier de la facture (migration 167) : on relit CE champ seulement (l'agence ou le motif en
   * cours de saisie ne bougent pas), sinon le geste suivant enverrait un « chantier vu » périmé. Lecture en échec : la valeur d'avant reste, la porte dira « a changé ».
   */
  async function relireChantierDeLaFacture() {
    const id = d?.f?.id;
    if (!vivant || !id) return;
    rapide.jeter();
    try {
      const f = await donnees().lireFacture(id);
      if (vivant && f && d?.f?.id === id) d = { ...d, f: { ...d.f, chantier_id: f.chantier_id ?? null, chantiers: f.chantiers ?? null } };
    } catch (e) { console.warn('Facture : relecture du chantier impossible', e?.code ?? e?.message); }
  }

  /** A32 : le nom affiché d'un chantier (liste des chantiers, sinon le nom lu sur la facture). */
  const nomChantier = (id) => { const c = d?.chantiers?.find((x) => x.id === id); return c ? libelleChantier(c) : (id === d?.f?.chantier_id ? d?.f?.chantiers?.nom : null) ?? 'Chantier inconnu'; };

  /** A32 : changer le chantier d'une facture déjà reliée. Le même choix de chantier que pour relier, puis une confirmation (ancien, nouveau) ; la décision ne change pas. */
  async function changerChantier() {
    if (occupe || !d) return;
    const ancienId = d.f.chantier_id;
    const choix = await fenetreLiaison({
      titre: 'Changer de chantier', libelle: 'Continuer', consigne: 'Choisis le nouveau chantier de cette facture.', fournir: fournirChantiers,
      phraseFerme: (id) => (id === ancienId ? PHRASE_MEME_CHANTIER : phraseChantierFerme(d.chantiers?.find((c) => c.id === id) ?? {})),
      executer: async (chantierId) => chantierId,
    });
    if (!vivant || !choix?.ok || !d) return;
    const nouveauId = choix.resultat;
    const r = await fenetreChangementChantier({
      ancien: nomChantier(ancienId), nouveau: nomChantier(nouveauId),
      executer: async () => {
        try { await donnees().changerChantier(d.f.id, ancienId, nouveauId); } catch (e) { if (CODES_CHANGEMENT_PERIME.has(e?.code)) { erreurDecision = messageDe(e); return { perime: true }; } if (CODES_A_RECHARGER.has(e?.code)) void charger(true); throw e; }
        return { perime: false };
      },
    });
    if (!vivant || !r?.ok) return;
    const c = d?.chantiers?.find((x) => x.id === nouveauId);
    await finEcriture(r, MESSAGE_CHANTIER_CHANGE, ecritReliee({ id: nouveauId, nom: c?.nom ?? null }));
  }

  /**
   * Spec 10, PR 10d (C11) : la fenêtre « Annuler le rejet » (une phrase de 3 à 500 caractères), par la porte `annuler_rejet`. Elle reste ouverte si la porte refuse (message rouge) ;
   * réussie : la fiche montre tout de suite la facture remise, se relit, puis dit « Rejet annulé : la facture est « <état> » » (ou la phrase de la porte si l'agence ou le chantier d'avant a disparu).
   */
  async function annulerLeRejet() {
    if (occupe || !d) return;
    const f = d.f;
    const T = TEXTES_FICHE_REJETEE;
    let champ = null;
    const r = await fenetreAction({
      titre: T.titreAnnulation, classe: 'dialogue-formulaire dialogue-annuler-rejet', libelle: [icone('rotate-ccw', { taille: 16 }), T.annuler], libelleRetour: T.garder, style: 'principal',
      contenu: (majBouton) => {
        champ = h('textarea', { class: 'champ', rows: 3, maxlength: PHRASE_MAX, 'aria-label': T.pourquoi, dataset: { champ: 'phrase-annulation' }, oninput: majBouton });
        return [h('p', { dataset: { role: 'consigne-annulation' } }, T.consigneAnnulation),
          h('label', { class: 'bloc-champ' }, h('span', {}, h('b', {}, T.pourquoi), ' ', h('span', { class: 'aide' }, T.pourquoiAide)), champ)];
      },
      pret: () => !!champ && phraseAnnulationValide(champ.value),
      executer: async () => {
        poserOccupe(true);
        try { return await donnees().annulerRejet(f.id, champ.value.trim(), { avaitChoix: !!(f.etablissement_id || f.chantier_id) }); } finally { poserOccupe(false); }
      },
      messageErreur: (e) => messageErreurAnnulation(e, MESSAGE_PAR_DEFAUT),
    });
    if (!r?.ok) return;
    const reponse = r.resultat ?? null;
    if (!vivant) { annoncerFactureRemise(f.id); relireCompteurMenu(); return; } // page quittée pendant l'écriture : la liste ou la fiche à l'écran se relit, le compteur aussi
    poserOccupe(true); annoncerFactureRemise(f.id); // la liste des factures, si elle est à l'écran, se relit ; cette page-ci se relit juste en dessous (une seule fois)
    await apresEcriture(null, ecritRejetAnnule(reponse));
    demanderComptage(); // FS-25
    if (vivant) toast(texteFinAnnulation(reponse, d ? motEtatDeFiche(d.f, d.etatIa) : null), { duree: DUREE_MESSAGE });
  }

  // ------------------------------------------------------------ « À négocier » : mettre à négocier, accepter le nouveau prix, noter le résultat
  const PHRASE_DETAILS_ILLISIBLES = 'L’accord valable jusqu’au et la note déjà enregistrés n’ont pas pu être lus : ferme cette fenêtre et recharge la page, sinon ils seraient effacés.';
  /** Les refus de la porte qui disent que la page n'est plus à jour : elle est relue. */
  const CODES_PRIX_PERIMES = new Set(['pas_de_depassement', 'facture_rejetee', 'prix_change', 'pas_en_hausse', 'aucun_achat', 'ligne_introuvable', 'decision_introuvable', 'decision_changee', 'pas_a_negocier', 'resultat_deja_note']);
  /** Après un geste réussi : le message, le nombre jaune « Négociations » (et « Hausses de prix » quand le prix de référence a changé), puis la page relue. */
  async function apresGestePrix(message, { hausses = false } = {}) {
    erreurPrix = '';
    void recompterNegociations();
    if (hausses) void recompterHaussesATraiter();
    await charger(true, null, { attendrePrix: true });
    if (vivant && message) toast(message, { duree: DUREE_MESSAGE });
  }
  /**
   * « À négocier » (étape 3c, 23/12/2026) : la fenêtre « Ouvrir la négociation », cette facture déjà choisie et, si le bandeau montre un prix convenu, ce prix. Rien n'est écrit avant son bouton ;
   * rien n'est envoyé au fournisseur ; la facture n'est pas touchée. Un refus : sa phrase sous le bandeau, la page reste utilisable. Base pas encore à jour : le geste d'avant
   * (mettre_a_negocier_ligne), sans fenêtre.
   */
  async function mettreANegocier(alarme) {
    if (occupe || !d) return;
    const factureId = d.f.id;
    const discussion = discussionEnCours(prix?.discussions, alarme.article_fournisseur_id);
    poserOccupe(true); erreurPrix = ''; erreurPrixArticle = alarme.article_fournisseur_id; rendre();
    let reponse = null;
    try {
      const gestes = creerGestesNegociation();
      const r = await fenetreOuvrirNegociation({ articleId: alarme.article_fournisseur_id, factureId, cible: corpsLigne(alarme), nom: articleAvecReference(alarme), fournisseur: alarme.fournisseur,
        terminee: discussionTerminee(discussion), prixConvenu: prixConvenuDuBandeau(alarme, d.lignes), suggerer: gestes.suggerer, ouvrir: gestes.ouvrir, vivant: () => vivant });
      if (r?.ok === false) throw r.erreur;
      if (r?.ok) { poserOccupe(false); await apresGestePrix(messageOuverture(r.resultat)); return; }
      if (r === null || sansNouvelleNegociation(discussion, factureId)) { // fermée sans rien écrire ; ou l'ancienne porte rendrait la négociation terminée sans rien ouvrir
        poserOccupe(false);
        if (vivant) { rendre(); if (r) toast(TEXTES_OUVRIR.pasEncore); }
        return;
      }
      reponse = await donnees().mettreANegocier(corpsLigne(alarme));
    } catch (e) {
      poserOccupe(false); erreurPrix = messageDe(e);
      if (CODES_PRIX_PERIMES.has(e?.code)) await charger(true, null, { attendrePrix: true }); else rendre();
      return;
    }
    poserOccupe(false);
    // Le serveur rend la décision déjà connue (rien n'est écrit) : jamais « mis à négocier » dans ce cas, on dit la vérité.
    const connue = reponse?.decision_id && (prix?.discussions ?? []).some((x) => x.decision_id === reponse.decision_id);
    await apresGestePrix(connue ? MESSAGE_DEJA_A_NEGOCIER : MESSAGE_A_NEGOCIER);
  }
  /** « Ne pas négocier » : une confirmation (le prix facturé devient le prix de référence), puis l'action accepter_prix_ligne. La facture n'est pas touchée. */
  async function accepterPrix(alarme) {
    if (occupe || !d) return;
    const clot = negociationEnCoursOuverte(discussionEnCours(prix?.discussions, alarme.article_fournisseur_id));
    if (!(await confirmer(clot ? TITRE_CLORE : TITRE_ACCEPTER_PRIX, clot ? `${confirmationAccepter(alarme)} ${PHRASE_CLOTURE}` : confirmationAccepter(alarme), { libelleOk: clot ? TITRE_CLORE : TITRE_ACCEPTER_PRIX }))) return;
    if (!vivant) return;
    poserOccupe(true); erreurPrix = ''; erreurPrixArticle = alarme.article_fournisseur_id; rendre();
    try { await donnees().accepterPrix(corpsLigne(alarme)); } catch (e) {
      poserOccupe(false); erreurPrix = messageDe(e);
      if (CODES_PRIX_PERIMES.has(e?.code)) await charger(true, null, { attendrePrix: true }); else rendre();
      return;
    }
    poserOccupe(false);
    await apresGestePrix(messagePrixAccepte(alarme), { hausses: true });
  }
  /** « Noter le résultat » (et « changer ») : la fenêtre commune, puis l'action noter_resultat_decision. */
  async function noterResultat(bandeau) {
    if (occupe || !d || !bandeau?.discussion) return;
    let refus = false;
    // « changer » : la date de fin et la note déjà notées vivent dans v_negociations ; sans elles la fenêtre les effacerait en silence. Lecture ratée : la fenêtre le dit et ne peut pas enregistrer.
    let details = null;
    let detailsErreur = '';
    if (bandeau.discussion.etat === 'accord' || bandeau.discussion.etat === 'refusee') {
      try {
        const lu = await donnees().lireNegociations([bandeau.discussion.decision_id]);
        details = lu.lignes.find((x) => String(x.decision_id) === String(bandeau.discussion.decision_id)) ?? null;
        if (!details) detailsErreur = PHRASE_DETAILS_ILLISIBLES;
      } catch (e) { detailsErreur = PHRASE_DETAILS_ILLISIBLES; console.warn('Facture : détails du résultat illisibles', e?.code ?? e?.message); }
      if (!vivant) return;
    }
    const r = await fenetreResultat({ discussion: bandeau.discussion, alarme: bandeau.alarme, factureId: d.f.id, details, detailsErreur,
      ecrire: async (corps) => { try { return await donnees().noterResultat(corps); } catch (e) { refus = CODES_PRIX_PERIMES.has(e?.code); throw e; } },
      // La note seule (053) : même traitement des refus (la facture relit les négociations après un refus qui dit « la ligne a changé »).
      ecrireSuivi: async (corps) => { try { return await donnees().noterSuivi(corps); } catch (e) { refus = CODES_PRIX_PERIMES.has(e?.code); throw e; } } });
    if (!vivant) return;
    if (r?.ok) { await apresGestePrix(r.resultat?.suivi ? TEXTES_NEGOCIER.noteEnregistree : TEXTES_NEGOCIER.resultatEnregistre); return; }
    if (refus) await charger(true, null, { attendrePrix: true });
  }
  /** Les bandeaux du dessin en cours : { haut, sous } ; `sous` est posé par le tableau « Les lignes ». */
  let bandeauxPage = { haut: null, sous: new Map() };
  const bandeauxPrix = () => dessinerBandeauxPrix({ prix, enCours: prixEnCours, factureId: d.f.id, fournisseurFacture: d.f.fiche_fournisseur?.id ?? '', statut: d.f.statut, lettres, moi, occupe, erreur: erreurPrix, erreurArticle: erreurPrixArticle,
    lignesVisibles: new Set((d.toutesLignes ?? []).filter((l) => l.id).map((l) => String(l.id))),
    gestes: { aNegocier: (a) => { void mettreANegocier(a); }, accepter: (a) => { void accepterPrix(a); }, noterResultat: (b) => { void noterResultat(b); } } });

  // ------------------------------------------------------------ dessin de la page
  function barrePdf(f) {
    if (sansSonPdf(f)) {   // 194 : pas de lecteur, le cadre « Joindre le PDF » à sa place
      zonePdf?.arreter(); zonePdf = null; cheminPdf = undefined;
      if (cadreJoindre?.factureId !== f.id) cadreJoindre = creerCadreJoindre({ factureId: f.id, actions: () => actionsBase(), surJoint: () => charger(true) });
      return cadreJoindre.dessiner(!compteLecteur() && f.statut !== 'refusee');
    }
    if (cheminPdf !== f.fichier_path || !zonePdf) {
      zonePdf?.arreter();
      cheminPdf = f.fichier_path;
      // PR 12c-2 : le lecteur porte un calque de cadres (sans eux, rien ne change) ; A9 : il défile jusqu'au cadre d'un clic.
      // A16 : la vue laissée dans cet onglet (même facture, même fichier) est reprise ; la page du numéro ne s'ouvre alors pas par-dessus.
      const chemin = f.fichier_path ?? null;
      const vueGardee = chemin && f.id !== null && f.id !== undefined ? memoirePdf?.lire?.(f.id, chemin) ?? null : null;
      if (vueGardee) numeroOuvertPour = f.id;
      const surVue = chemin && memoirePdf?.garder ? (vue) => memoirePdf.garder(f.id, chemin, vue) : null;
      zonePdf = creerZonePdf({ chemin, lienPdf: (c) => donnees().lienPdf(c), pageEntiere: true, reperes: [], defilerAuCadre: true, vueDepart: vueGardee, surVue });
    }
    poserCadres();   // même liste que la dernière fois : rien n'est redessiné ni rouvert ; au premier affichage, le lecteur s'ouvre sur la page du numéro de la facture (sans cadre)
    return zonePdf.element;
  }

  /** La colonne de gauche : la facture ; ou, après « Voir le BL », le scan du bon avec « Facture | BL n° » et le retour. Le BL se referme quand l'étape « Bons de livraison » n'est plus ouverte. */
  function colonneDocument(f) {
    const facture = barrePdf(f);
    if (blVu && etape.etapeOuverte() !== 'bons') { zoneBl?.arreter(); zoneBl = null; blVu = null; }
    if (!blVu) return facture;
    const nomBl = blVu.numero ? `BL ${blVu.numero}` : 'BL sans numéro lu';
    const retourFacture = () => montrerBl(null);
    const telecharger = async () => {
      try { const url = await donnees().lienPdf(blVu.fichier_path); h('a', { href: url, target: '_blank', rel: 'noopener', download: blVu.nom_fichier || nomBl }).click(); } catch { toast(MOTS_BL.blIllisible, { type: 'erreur' }); }
    };
    return [h('div', { class: 'bl-colonne', dataset: { role: 'colonne-bl' } },
      h('div', { class: 'bl-colonne-tete' },
        h('button', { type: 'button', class: 'bouton bouton-secondaire bouton-petit', dataset: { action: 'revoir-facture' }, onclick: retourFacture }, MOTS_BL.revenir),
        h('b', { dataset: { role: 'nom-du-bl' } }, nomBl)),
      zoneBl ? zoneBl.element : h('div', { class: 'pdf-indispo', role: 'status', dataset: { etat: 'bl-pas-affichable' } }, h('p', {}, h('b', {}, MOTS_BL.nAffichePas)),
        blVu.fichier_path ? h('button', { type: 'button', class: 'bouton bouton-secondaire', dataset: { action: 'telecharger-bl' }, onclick: telecharger }, icone('download', { taille: 16 }), MOTS_BL.telecharger) : null)),
    h('div', { class: 'bl-facture-cachee', hidden: true }, facture)];
  }

  // E3 : l'alerte d'un sous-traitant dont un document est expiré. Information seule (ni contrôle, ni statut, ni compteur), lue une fois par facture ouverte.
  let alerteEcheances = { cle: null, element: null };
  function alerteSousTraitant(f) {
    const agence = d.agences?.find((a) => a.id === f.etablissement_id);
    const fournisseurId = agence?.fournisseur_id ?? (f.fournisseur_siren ? d.agences?.fiches?.find((x) => x.siren === f.fournisseur_siren)?.id : null);
    if (!fournisseurId) return null;
    const cle = `${f.id}|${fournisseurId}`;
    if (alerteEcheances.cle !== cle) alerteEcheances = { cle, element: emplacementEcheances('alerte-echeances', (m, element) => m.poserAlerte(element, fournisseurId)) };
    return alerteEcheances.element;
  }

  function panneau(f) {
    const controles = controlesDe();
    const probleme = problemeLecture(f);
    // A4 « fiche sans Rouvrir » (brief §3.2) : la carte « Nos contrôles » se montre dans l'étape « Contrôles », juste sous la barre et avant « La facture » ; sans barre
    // (base sans la migration 100), elle reste à sa place d'avant. Les boutons qui restent d'une facture qui compte (« Relier », « Changer de chantier ») vont sous « La facture ».
    const lignes = blocLignes(etape.ouverte() ? etape.extension(d) : null);
    const sansBarre = etape.controlesVisibles() && etape.etapeOuverte() !== 'controles';
    const enTete = etape.etapeOuverte() === 'controles' ? blocControles(controles) : null;
    const decision = f.statut === 'acceptee' ? [blocChamps(f), blocDecision()] : [blocDecision(), blocChamps(f)];
    return h('div', { class: 'examiner-panneau', dataset: { role: 'panneau-verifications' } },
      ligneDeLecture(f, probleme), alerteSousTraitant(f), enTete,
      ...decision, lignes, sansBarre ? blocControles(controles) : null, corrections.historique(), historique.element);
  }

  let observateurLargeur = null;

  function dessinerPoignee(grille) {
    const poignee = h('div', { class: 'examiner-separateur', role: 'separator', 'aria-orientation': 'vertical', tabIndex: 0, 'aria-label': 'Largeur de la facture', 'aria-valuemin': String(PART_MIN), 'aria-valuemax': String(PART_MAX), dataset: { role: 'separateur' } });
    const poser = (p) => { part = bornerPart(p, grille.clientWidth); grille.style.setProperty('--part-facture', `${part}%`); poignee.setAttribute('aria-valuenow', String(Math.round(part))); };
    const fin = () => { ecrirePreference(CLE_STOCKAGE, String(part)); };
    poignee.addEventListener('pointerdown', (e) => {
      poignee.setPointerCapture?.(e.pointerId);
      const bouge = (m) => { const r = grille.getBoundingClientRect(); poser(partDepuisPosition(m.clientX, r.left, r.width)); };
      const relache = () => { poignee.removeEventListener('pointermove', bouge); poignee.removeEventListener('pointerup', relache); poignee.removeEventListener('pointercancel', relache); fin(); };
      poignee.addEventListener('pointermove', bouge); poignee.addEventListener('pointerup', relache); poignee.addEventListener('pointercancel', relache);
      e.preventDefault();
    });
    poignee.addEventListener('keydown', (e) => {
      if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return;
      e.preventDefault(); poser(bornerPart(part, grille.clientWidth) + (e.key === 'ArrowRight' ? PAS_CLAVIER : -PAS_CLAVIER)); fin();
    });
    // La largeur de la page décide (menu ouvert ou replié compris) ; la part choisie n'est pas écrasée par un passage dans une fenêtre étroite.
    observateurLargeur?.disconnect();
    observateurLargeur = new ResizeObserver(() => {
      if (!grille.clientWidth) return;
      grille.toggleAttribute('data-empile', doitEmpiler(grille.clientWidth));
      const p = bornerPart(part, grille.clientWidth);
      grille.style.setProperty('--part-facture', `${p}%`); poignee.setAttribute('aria-valuenow', String(Math.round(p)));
    });
    observateurLargeur.observe(grille);
    return poignee;
  }

  /**
   * 198 (R9d, dessin du 24/12/2026) : sur la fiche de la facture reçue, entre les étapes et le PDF. Jaune tant que la base dit `a_defaire` (un clic, sans fenêtre de
   * confirmation) ; vert après le clic. Aucune règle ici.
   */
  function bandeauMeme() {
    const voir = (id) => h('a', { href: lien(adresseFacture(id)), dataset: { action: 'voir-saisie' } }, TEXTES_MEME.voir);
    if (memeFaite && memeFaite.factureId === d.f.id) {
      const b = bilanDefaire(memeFaite.reponse, { recueCompte: d.f.statut === 'acceptee' });
      return h('section', { class: 'bandeau-meme bandeau-meme-fait', role: 'status', dataset: { role: 'bandeau-meme-fait' } }, icone('check', { taille: 18 }),
        h('div', { class: 'bandeau-meme-texte' }, h('p', { class: 'bandeau-meme-titre' }, b.titre), b.lignes.map((t) => h('p', {}, t))), voir(memeFaite.saisieId));
    }
    const l = d.memeConfirmee;
    if (!l) return null;
    return h('section', { class: 'bandeau-meme bandeau-meme-a-defaire', dataset: { role: 'bandeau-meme' } },
      h('div', { class: 'bandeau-meme-texte' }, h('p', { class: 'bandeau-meme-titre' }, TEXTES_MEME.titre), h('p', {}, `${phraseConfirmee(l)} `, voir(l.manuelle_id)),
        erreurMeme ? h('p', { class: 'bandeau-meme-refus', role: 'alert', dataset: { erreur: 'meme' } }, `⚠ ${erreurMeme}`) : null),
      h('div', { class: 'bandeau-meme-action' },
        h('button', { type: 'button', class: 'bouton bouton-principal', disabled: occupe, dataset: { action: 'defaire-meme' }, onclick: () => defaireLaMeme(l) }, TEXTES_MEME.bouton),
        h('p', { class: 'aide' }, TEXTES_MEME.sousBouton)));
  }

  async function defaireLaMeme(l) {
    if (occupe || !d) return;
    const factureId = d.f.id;
    poserOccupe(true); erreurMeme = ''; rendre();
    let reponse;
    try { reponse = await donnees().defaireMeme(l.manuelle_id, l.autre_id); } catch (e) {
      erreurMeme = messageRefusDefaire(e, MESSAGE_PAR_DEFAUT);
      poserOccupe(false); if (vivant) rendre();
      return;
    }
    annoncerFactureRemise(factureId);
    if (!vivant) { relireCompteurMenu(); return; } // page quittée pendant l'écriture : la liste à l'écran se relit, le compteur aussi
    memeFaite = { factureId, saisieId: l.manuelle_id, reponse };
    d = { ...d, memeConfirmee: null };
    await apresEcriture(null);
    demanderComptage();
  }

  // ---- 29/12/2026 : « Supprimer » tout en bas (facture rejetée seulement, 251 ; et seulement là où la liste le propose : base qui a les pièces supprimées, compte qui écrit) et « Marquer comme test » en haut (Mode test).
  const pied = h('div', { dataset: { zone: 'pied-facture' } });
  let suppression = null; // null : pas encore demandé ; true : installée ; false : absente
  function lireSuppression() {
    if (suppression !== null || etatAcces !== 'connecte' || lecture !== 'ok') return;
    suppression = false;
    creerDonnees({ client: rapide.client(clientBase()), actions: actionsBase }).chargerSupprimes() // rendue par l'appel unique `page_facture` (lectures-page.js)
      .then((lues) => { suppression = lues !== null; if (vivant) majPied(); })
      .catch((e) => { suppression = null; console.warn('Facture : suppression non proposée', e?.code ?? e?.message); });
  }
  function majPied() {
    remplir(pied, suppression && d && lecture === 'ok' && d.f.statut === 'refusee' && !compteLecteur() ? zoneSuppression({ libelle: MOTS_SUPPRESSION.supprimer, action: 'supprimer-facture', surClic: () => supprimerFacture() }) : null);
  }
  async function supprimerFacture() {
    if (occupe || !d) return;
    const f = d.f;
    const corps = await demanderSuppression('facture', [nomFournisseurAffiche(f), f.numero].filter(Boolean).join(' · '));
    if (!corps || !vivant) return;
    const dn = creerDonnees({ client: clientBase, actions: actionsBase });
    poserOccupe(true);
    try { await dn.supprimerFacture(f.id, corps); } catch (e) {
      poserOccupe(false);
      toast(e instanceof Error && e.message ? e.message : MESSAGE_PAR_DEFAUT, { type: 'erreur' });
      return;
    }
    retirerDeOrdre(f.id);
    relireCompteurMenu();
    direSupprime('facture', async () => { await dn.remettrePiece({ objet_type: 'facture', objet_id: f.id }); relireCompteurMenu(); annoncerFactureRemise(f.id); });
    if (vivant) naviguer('achatsfactures/liste');
  }
  function boutonTest() {
    if (!modeTestAllume() || !d?.tests || compteLecteur()) return null;
    const test = d.tests.has(d.f.id);
    const parFournisseur = test && d.tests.get(d.f.id)?.parFournisseur === true;
    return [h('button', { type: 'button', class: 'bouton bouton-secondaire', disabled: occupe || parFournisseur, title: parFournisseur ? PHRASE_TEST_PAR_FOURNISSEUR : null, dataset: { action: 'marquer-test' }, onclick: () => basculerTest() },
      icone('tag', { taille: 16 }), test ? TEXTES_TEST.demarquer : TEXTES_TEST.marquer),
    parFournisseur ? h('span', { class: 'aide', dataset: { role: 'raison-test' } }, PHRASE_TEST_PAR_FOURNISSEUR) : null];
  }
  async function basculerTest() {
    if (occupe || !d?.tests) return;
    const f = d.f;
    const voulu = !d.tests.has(f.id);
    if (f.statut === 'acceptee') {
      const libelle = voulu ? TEXTES_TEST.marquer : TEXTES_TEST.demarquer;
      if (!(await confirmer(`${libelle} ?`, voulu ? TEXTE_CONFIRMER_TEST : TEXTE_CONFIRMER_PLUS_TEST, { libelleOk: libelle })) || !vivant) return;
    }
    poserOccupe(true);
    try { await creerDonnees({ client: clientBase, actions: actionsBase }).marquerTest(f.id, voulu); } catch (e) {
      poserOccupe(false);
      toast(e instanceof Error && e.message ? e.message : MESSAGE_PAR_DEFAUT, { type: 'erreur' });
      if (vivant) await charger(true); // comme sur la liste : après un refus, on relit
      return;
    }
    poserOccupe(false);
    relireCompteurMenu();
    if (!vivant) return;
    await charger(true);
    toast(voulu ? TEXTES_TEST.marquee : TEXTES_TEST.demarquee, { duree: DUREE_MESSAGE });
  }

  function rendre() {
    if (!vivant) return;
    try { garderDefilement(racine, dessiner); } catch (err) { enPanne(err); return; }
    reglerSuivi();
    lireSuppression();
    majPied();
    surRendu?.({ etat: etatAcces === 'chargement' || (etatAcces === 'connecte' && lecture === 'chargement') ? 'chargement' : etatAcces !== 'connecte' ? 'acces' : lecture === 'ok' && d ? 'ok' : lecture === 'erreur' ? 'erreur' : 'introuvable', f: lecture === 'ok' && d ? d.f : null });
  }

  function dessiner() {
    const titre = d ? nomFournisseurAffiche(d.f) : 'Facture';
    const tete = enteteListe({ titre: h('h1', options.focusTitre ? { tabIndex: -1, dataset: { role: 'titre-facture' } } : {}, d && titreTete ? titreTete(d.f) : titre), retour, actions: [...(boutonTest() ?? []), ...actionsTete, ...(navFactures ? [navFactures.element] : [])],
      // A4 : une seule étiquette reste en haut de la fiche, « Rejetée » (plus de « À traiter », « En cours » ni « Traitée »).
      compteur: d ? h('span', { class: 'compteur-liste' }, etiquetteDuTitre(d.f) ? badgeEtat('statut') : null, d.f.numero ? `${etiquetteDuTitre(d.f) ? ' ' : ''}N° ${d.f.numero}` : '',
        sansSonPdf(d.f) ? h('span', { class: 'badge badge-a-reclamer', dataset: { role: 'facture-a-reclamer' } }, 'Facture à réclamer') : null) : null });
    if (etatAcces === 'chargement' || (etatAcces === 'connecte' && lecture === 'chargement')) { remplir(racine, tete, chargementListe()); return; }
    if (etatAcces !== 'connecte') { const z = h('div', {}); dessinerEtatAcces(z, etatAcces, (forcer) => verifier(forcer)); remplir(racine, tete, z); return; }
    if (lecture === 'erreur') { remplir(racine, tete, etatErreur(messageErreur, () => charger(false))); return; }
    if (lecture === 'introuvable' || !d) { remplir(racine, tete, etatVide(MESSAGE_INTROUVABLE, { action: h('a', { class: 'bouton bouton-secondaire', href: lien('achatsfactures/liste') }, 'Retour aux factures') })); return; }
    const grille = h('div', { class: 'examiner', dataset: { onglet, role: 'examiner-grille' }, style: { '--part-facture': `${part}%` } });
    const onglets = h('div', { class: 'examiner-onglets', role: 'tablist', 'aria-label': 'Partie de la page' }, [['facture', 'Facture'], ['verifications', 'Vérifications']].map(([id, lib]) => h('button', {
      type: 'button', role: 'tab', class: `examiner-onglet${onglet === id ? ' actif' : ''}`, 'aria-selected': String(onglet === id), dataset: { onglet: id },
      onclick: () => { onglet = id; grille.dataset.onglet = id; onglets.querySelectorAll('[role="tab"]').forEach((b) => { const a = b.dataset.onglet === id; b.classList.toggle('actif', a); b.setAttribute('aria-selected', String(a)); }); },
    }, lib)));
    bandeauxPage = bandeauxPrix();
    grille.append(h('div', { class: 'examiner-pdf', dataset: { role: 'colonne-pdf' } }, colonneDocument(d.f)), dessinerPoignee(grille), panneau(d.f));
    if (focusAPoser) { focusAPoser = false; queueMicrotask(() => { if (vivant) tete.querySelector('h1')?.focus(); }); }
    remplir(racine, tete, peutEtreAncienne ? h('p', { class: 'aide', role: 'status' }, 'La page n’a pas pu être relue : elle n’est peut-être pas à jour. Recharge-la pour la rafraîchir.') : null,
      relectureLongue && !peutEtreAncienne ? h('p', { class: 'aide', role: 'status', dataset: { etat: 'relecture-longue' } }, 'La page met trop de temps à se relire : ce qui vient d’être enregistré l’est bien, mais la page n’est peut-être pas à jour. ',
        h('button', { type: 'button', class: 'bouton bouton-secondaire bouton-petit', disabled: occupe, dataset: { action: 'reessayer-relecture' }, onclick: () => (occupe ? null : charger(true)) }, icone('refresh-cw', { taille: 14 }), 'Réessayer')) : null, bandeauControles(), bandeauxPage.haut, etape.ronds(d), bandeauMeme(), onglets, grille, pied);
    zoneBl?.retablirPosition();
    zonePdf?.retablirPosition();   // A9 (D6) : la feuille du PDF reposée dans la grille neuve garde sa page, son zoom et sa position
    corrections.apresDessin(racine);
  }

  const instant = rapide.retourImmediat();
  if (!instant) rendre();
  void verifier(false, instant);
  void chargerFavoris();
  // Relecture Fable (6) : « Annuler » d'un rejet a remis CETTE facture en place pendant qu'elle est à l'écran : elle se relit.
  const sansModeTest = surModeTest(() => { if (vivant && d) rendre(); });
  const sansRemise = surFactureRemise((id) => { if (vivant && !occupe && d?.f?.id === id) void charger(true); });
  const arreter = () => { vivant = false; sansRemise(); sansModeTest(); gestesDoublon.arreter(); rapide.arreter(); suivi.arreter(); etape.arreter(); etapeBons.arreter(); observateurLargeur?.disconnect(); zoneBl?.arreter(); zonePdf?.arreter(); navFactures?.arreter(); };
  /** Relecture SILENCIEUSE (un fournisseur, un chantier ou un IBAN vient de changer ailleurs) : les contrôles se recalculent, le chantier, l'agence et le motif déjà choisis sont gardés
   *  s'ils existent encore, et le focus clavier n'est pas déplacé. Rien pendant qu'une décision s'écrit. Renvoie false si rien n'a été relu. */
  arreter.relire = () => { if (!vivant || occupe || etatAcces !== 'connecte') return false; void charger(true); return true; };
  return arreter;
}
