// Service des Achats d'une maison (PR A6, 28/11/2026) : les ACTIONS des Achats qui écrivent dans la base Cloud SQL passent par CE service, une porte par action
// (règle de Jérôme du 28/11/2026 : « n8n = seulement le pont ; une porte par action, commune à l'écran, au MCP (ChatGPT, Claude) et à n8n ; la règle métier est
// derrière la porte, écrite une seule fois ; la base note qui a agi et par où »). Modèle : base/devis-base.js.
// Qui l'appelle :
//  - la porte (basePorte, route POST /action/<nom> de porte-base.js) : voie `navigateur` (écran, jeton Firebase vérifié par la porte) ou `n8n` (clé X-Porte-Cle) ;
//  - le serveur MCP d'une maison (base/assistant-achats.js), DANS SON PROPRE PROCESSUS : voies `assistant`, `assistant_claude`, `assistant_chatgpt`
//    (choisies d'après l'acteur du jeton OAuth vérifié, mcp/voie-assistant.js), jamais par HTTP.
// Même transaction que la porte (creerAccesBase de porte-base.js) : begin → set local role de la voie (ROLES) → espace du SECRET, app.utilisateur = la personne,
// app.par_ou = PAR_OU de la voie → travail → commit. L'espace ne vient JAMAIS de la demande.
// Qui : l'e-mail VÉRIFIÉ (navigateur et assistants) ; UTILISATEUR_N8N (« n8n ») pour n8n. Ce « qui » est aussi passé en p_qui de la fonction SQL : jamais une valeur
// venue de la demande (toute clé autre que celles de l'action est refusée).
// Garde-fous (chacun verrouillé par un test : tests/base-porte-action.test.js, tests/mcp-achats-decision.test.js, et outils/base/tester-porte.mjs contre un vrai PostgreSQL) :
//  1. voies : liste fermée (VOIES_ACHATSBASE) ; voies d'assistant : e-mail parmi les comptes autorisés de la maison (estCompteAutorise injecté), FERMÉ par défaut,
//     contrôlé avant de lire la configuration et avant d'ouvrir la base ;
//  2. actions : liste fermée (ACTIONS_ACHATSBASE) ; ajouter une action = UNE ligne de DEFINITIONS + ses tests (A18 : fiches fournisseur et agence, articles de référence ;
//     A1 du 29/11/2026 : accepter, refuser, rouvrir, relier, créer une agence, créer et modifier un chantier, les 4 gestes des articles, qui quittent n8n ;
//     A32 du 29/11/2026 : changer le chantier d'une facture déjà reliée, sans la rouvrir, porte seulement : n8n ne le fait pas ;
//     A43 b du 29/11/2026 : défaire tout un groupe d'articles en un geste ;
//     A57 du 29/11/2026 : revenir en arrière juste après le refus d'une suggestion ; 040 du 30/11/2026 : « Oublier ce refus » ;
//     043 du 30/11/2026 (idée 13) : décider d'une hausse de prix, Acceptée ou À négocier ; « Changer de fournisseur » retiré le 30/11/2026 ;
//     048 du 01/12/2026 (négociation des hausses, partie 1) : noter le résultat d'une négociation, Obtenu (nouveau prix, date de fin facultative) ou Refusé ;
//     051 du 02/12/2026 (négociation des hausses, partie 2) : contester le prix d'une ligne de facture plus cher que le prix négocié, noter le résultat de la
//     contestation (avoir obtenu ou refusé), accepter le nouveau prix depuis une facture (il devient le prix de référence)) ;
//     074 et 075 (M16, 11/12/2026) : corriger à la main ce qui a été lu (champ d'en-tête, champ d'une ligne, ajout d'une ligne, retour à la valeur lue) : définitions,
//     contrôles de forme et phrases dans base/achats-correction.js ;
//     une action « personne » (IBAN, décisions sur une facture, rapprochements) est refusée à n8n AVANT la base (décision de Jérôme du 29/11/2026 :
//     n8n n'accepte ni ne refuse une facture) ;
//  3. demande : clés permises seulement, chaque valeur contrôlée (uuid, texte de 3 à 500 caractères, nombre, date, alertes…) AVANT d'ouvrir la base ;
//  4. la RÈGLE reste dans la base (fonctions SQL de 005, 019, 021, 022, 026 : facture « à valider », agence, chantier, doublon…) : ce fichier n'en recopie aucune ;
//     le SQL est fabriqué par porte-requetes.js (sqlRpc : nom contrôlé par le catalogue, valeurs en paramètres) ;
//  5. erreurs traduites par le code `detail` de la base (carte fermée DETAILS_REFUS), jamais le texte de `pg` ;
//  6. journal : action, statut, code, durée ; jamais d'e-mail, d'identifiant, de valeur ni de message de `pg`.
// Ce fichier n'importe ni `pg` ni le connecteur Cloud SQL (seul base/cloudsql.js les charge). Absent chez les clients (pas de Cloud SQL), comme basePorte.
import { creerAccesBase, ConfigurationAbsente, UTILISATEUR_N8N, exigerEssaiABlanc, refusEssaiABlancImpossible } from './porte-base.js';
import { HAUSSES_LOT_MAX } from '../coeur/hausses-lot.js';
import { MESSAGE_CHANTIER_INFOS_RELIE, MESSAGE_CHANTIER_NOM_RELIE, ErreurPorte, sqlRpc, resultatRpc, estUniteInconnue, MESSAGE_UNITE_INCONNUE, MESSAGE_CHANTIER_MODE_RELIE } from './porte-requetes.js';
/** C2 : la phrase d'une unité hors liste (écrite dans porte-requetes.js, la même sur la voie /rpc). */
export { MESSAGE_UNITE_INCONNUE };
import { ErreurConnexionBase } from './cloudsql.js';
import { preparerReconnaissance, lecteurPreparation } from './ibans-reconnus.js';
import { MESSAGE_ACHATS_RESERVES } from './echeances-erreurs.js';
import {
  MESSAGE_PERSONNES_RESERVEES, MESSAGE_PERSONNES_PAS_INSTALLEES, ACTIONS_QUI_CHOISISSENT_UN_CHANTIER, ACTIONS_SUR_UN_LIEN, personnesInstallees, lienDePersonne, marquerPropositionVue,
  lirePersonnesFacture, lirePersonnesRetenues,
} from './achats-personnes.js';
import {
  essayerDeCompter, compterApresSaisie, compterEssai, reponseComptage, reponseEssaiComptage, nombresEssaiPourJournal, identiteAttendueEssai, sansValidationActif, comptageInstalle, RefusComptage, agenceRefusee,
  MESSAGES_PAS_COMPTEE, MESSAGE_PAS_COMPTEE, MESSAGE_COMPTAGE_PAS_INSTALLE, MESSAGE_COMPTAGE_PAS_BRANCHE, MESSAGE_REOUVERTURE_RETIREE, MESSAGE_ESSAI_COMPTAGE_RESERVE, MESSAGE_ESSAI_LECTURE_PARTIELLE,
} from './compter-facture.js';
import { MESSAGES_CASES } from './regles-ia-cases.js';
import { ErreurLecturePartielle } from '../../partage/modules/achatsfactures/statut-controles.js';
import { CONTROLES_ACQUITTABLES, EXPLICATION_OBLIGATOIRE, ETATS_CONSTATES, CONSTAT_MAX, RAISON_ACQUITTEMENT_MAX, normaliserConstat, normaliserRaison } from '../../partage/achats-controles.js';
import {
  DEFINITIONS_CORRECTION, MESSAGES_CORRECTION, VOIES_CORRECTION, DETAILS_PAS_INSTALLE, phraseOuCliquer, phraseLigneSansDesignation, reponseCorrection,
} from './achats-correction.js';
import {
  QUESTIONS_AFFECTATION, NIVEAUX_AFFECTATION, REPONSES_AFFECTATION, DESTINATIONS_PART, PARTS_MIN, PARTS_MAX, MESSAGES_AFFECTATION, MESSAGE_AFFECTATION_PAS_INSTALLEE,
  REPONSES_TACHE, MESSAGES_TACHE, MESSAGE_TACHE_PAS_INSTALLEE,
} from '../../partage/achats-affectation-mots.js';

export const MESSAGE_ACCES_REFUSE = 'Accès à la base refusé.';
export const MESSAGE_PAS_BRANCHEE = 'La base n\'est pas encore branchée.';
export const MESSAGE_SOUCI = 'La base a un souci, réessaie dans un instant.';
export const MESSAGE_DEMANDE_INVALIDE = 'Demande invalide.';
export const MESSAGE_ACTION_INCONNUE = 'Action inconnue.';
export const MESSAGE_REFUS_BASE = 'La base a refusé la demande.';
/** 052 : la base de cette maison n'a pas encore la mise à jour « À négocier ». */
export const MESSAGE_A_NEGOCIER_PAS_INSTALLE = 'Ce geste n’est pas encore installé dans la base de cette maison (la mise à jour « À négocier » n’est pas encore faite).';
/** 156 (machine à calculer les hausses, PR 2a) : proposer, ouvrir et régler une négociation avec sa date et son prix de référence. */
export const MESSAGE_NEGOCIATION_PAS_INSTALLEE = 'Ouvrir une négociation avec sa date et son prix de référence n’est pas encore installé dans la base de cette maison.';
/** Une facture rejetée ne se conteste ni ne se négocie (refus levé par la base) : la même phrase pour toutes les portes qui le rencontrent. */
export const MESSAGE_FACTURE_REJETEE_NEGOCIATION = 'Cette facture est rejetée : annule le rejet avant de négocier ou de contester un prix.';
/** D'où vient le prix de référence qu'une personne donne : tapé, ou convenu avec le fournisseur (liste fermée de la base, 137). */
export const ORIGINES_PRIX_NEGOCIATION = Object.freeze(['tape', 'prix_convenu']);
/** 053 : la base de cette maison n'a pas encore la note de suivi (la note seule, sans résultat). */
export const MESSAGE_SUIVI_PAS_INSTALLE = 'La note seule n’est pas encore installée dans la base de cette maison.';
/** 078 : la base de cette maison n'a pas encore les contacts des fournisseurs. */
/** 136 (AF5a) : base sans la migration des noms de chantiers lus. */
export const MESSAGE_NOMS_CHANTIERS_PAS_INSTALLES = 'Les noms de chantiers lus ne sont pas encore installés dans la base de cette maison.';
export const MESSAGE_CONTACTS_PAS_INSTALLES = 'Les contacts des fournisseurs ne sont pas encore installés dans la base de cette maison.';
/** 234 : l'agence d'un contact demandée à une base qui n'a pas encore la migration (le contact s'ajoute et se modifie toujours sans agence). */
export const MESSAGE_AGENCE_CONTACT_PAS_INSTALLEE = 'L’agence d’un contact n’est pas encore installée dans la base de cette maison : enregistre le contact sans agence.';
/** 234 : la fonction qui ajoute un contact AVEC son agence ; c'est aussi le repère de la migration (présente dans le catalogue = la base connaît l'agence d'un contact). */
export const FONCTION_CONTACT_AVEC_AGENCE = 'ajouter_contact_fournisseur_agence';
/** 079 : la base de cette maison n'a pas encore « noter un appel » ni « Annuler » un contact. */
export const MESSAGE_APPEL_PAS_INSTALLE = 'La note d’appel n’est pas encore installée dans la base de cette maison.';
/** 118 (NG1) : la base de cette maison n'a pas encore « accepter plusieurs hausses d'un coup ». */
export const MESSAGE_HAUSSES_PAS_INSTALLE = 'Accepter plusieurs hausses d’un coup n’est pas encore installé dans la base de cette maison.';
/** 118 : le lot a dépassé le délai de la porte (code Postgres 57014) : rien n'est accepté. */
export const MESSAGE_HAUSSES_TROP_LONG = 'Trop de hausses d’un coup : accepte-les en plusieurs fois.';
export const MESSAGE_HAUSSES_VIDE = 'Aucune hausse à accepter.';
export const MESSAGE_HAUSSES_TROP = `Pas plus de ${HAUSSES_LOT_MAX} hausses à la fois.`;
export const MESSAGE_HAUSSES_DOUBLON = 'Un article est deux fois dans la liste.';
/** 118 : le plafond d'un lot vit dans coeur/hausses-lot.js (la base refait le même contrôle) ; ré-exporté pour les tests. */
export { HAUSSES_LOT_MAX };
/** 079 (décision de Jérôme du 11/12/2026) : plus de refus noté ; le dernier prix facturé se note s'il ne baisse pas. La base garde « refuse » pour les anciennes données. */
export const MESSAGE_REFUS_RETIRE = 'Il n’y a plus de refus : note le prix que tu vas payer (le dernier prix facturé s’il ne baisse pas).';
/** 079 : un appel sans note ni prix. */
export const MESSAGE_APPEL_VIDE = 'Écris une note ou un prix avant d’enregistrer.';
export const MESSAGE_SOMME_PAS_INSTALLEE = 'La somme remboursée n’est pas encore installée dans la base de cette maison : note le résultat sans cette somme.';
export const MESSAGE_ACCES_BASE = 'Accès refusé par la base.';
export const MESSAGE_INTROUVABLE = 'Facture introuvable.';
export const MESSAGE_PERSONNE = 'Ce geste demande une personne.';
/** 044 : la période des Achats. */
export const MESSAGE_PERIODE_INCONNUE = 'Période inconnue : 12 ou 24 mois.';
/** 093 (A2-2) : reconnaître ou retirer un IBAN reconnu : par le bouton de l'écran des factures, jamais par n8n ni par un assistant. */
export const MESSAGE_IBAN_PAR_ECRAN = 'Un IBAN se reconnaît (et se retire) seulement avec le bouton de l’écran des factures, par une personne.';
/** 093 : la base de cette maison n'a pas encore les IBAN reconnus. */
export const MESSAGE_IBANS_RECONNUS_PAS_INSTALLES = 'Les IBAN reconnus ne sont pas encore installés dans la base de cette maison.';
// 097 (C3-1, 15/12/2026) : les notes d'un article interne et le changement de son unité de référence. Base sans 097 : « pas disponible ».
export const MESSAGE_NOTES_PAS_INSTALLE = 'Pas disponible sur cette base pour l’instant (mise à jour à installer).';
export const MESSAGE_UNITE_PAS_INSTALLE = MESSAGE_NOTES_PAS_INSTALLE;
/** 097 : une note d'article interne, 1 à 2 000 caractères après les blancs du bord. */
export const NOTE_ARTICLE_MAX = 2000;
/** 097 : les blancs retirés au BORD d'une note, la MÊME liste que la base (btrim de ajouter_note_article_reference) : espace, tabulation, retours à la ligne, espaces insécables. */
export const BLANCS_BORD_NOTE = ' \t\r\n\u00a0\u202f';
const BORDS_NOTE = /^[ \t\r\n\u00a0\u202f]+|[ \t\r\n\u00a0\u202f]+$/g;
export const rognerNoteArticle = (v) => v.replace(BORDS_NOTE, '');
export const MESSAGE_UNITE_LIEE_VENTE = 'Cet article interne est relié à un article du Catalogue de vente (module Devis) : retire d’abord le lien dans le module Devis.';
export const MESSAGE_REGLAGE_PAR_ECRAN = 'La période des achats se règle seulement depuis l’écran Réglages des Achats.';
// A17 (migration 020) : une clé métier sous cadenas (SIRET d'une agence déjà rempli, article du fournisseur, SIREN connu). La colonne (hint de la base) n'est jamais montrée.
export const MESSAGE_CLE_FIGEE = 'Ce champ ne change plus après sa création.';
// A40 (décision de Jérôme du 29/11/2026) : le code d'un chantier (CH-0001…) est donné par la base et ne change jamais. La porte refuse la clé `code` de
// modifier_chantier AVANT la base (toutes les voies : écran, assistants, n8n) ; la base le refuse aussi (migration 025, cle_metier_figee, même phrase ici).
export const MESSAGE_CODE_CHANTIER_FIGE = 'Le code d’un chantier ne change jamais : il est donné à sa création.';
// 210 : en mode relié, le statut d'un chantier relié est celui du logiciel de chantier (toutes les voies ; la base le refuse).
export const MESSAGE_CHANTIER_STATUT_RELIE = 'Le statut vient du logiciel de chantier : il se change là-bas.';
// 12/12/2026 : les gestes IBAN (« L'IBAN est exact », « L'IBAN est faux », « a changé d'IBAN », saisie à la main) sont RETIRÉS (l'IBAN n'est plus qu'une information) :
// leurs fonctions SQL (migrations 005, 019, 024, 028, 033, 037) restent installées, jamais appelées. Seuls restent les refus communs ci-dessous.
export const MESSAGES_IBAN = Object.freeze({
  qui_obligatoire: [403, MESSAGE_PERSONNE],
  fournisseur_introuvable: [404, 'Fournisseur introuvable.'],
  fournisseur_sans_siren: [409, 'Ce fournisseur n\'a pas de SIREN connu.'],
  facture_fournisseur_different: [409, 'Cette facture n\'est pas celle de ce fournisseur.'],
});
/** A49 (028) : créer un fournisseur avant sa première facture. Mots proposés (à valider par Jérôme). */
export const MESSAGE_FOURNISSEUR_EXISTE = 'Ce fournisseur existe déjà (même SIREN) : ouvre sa fiche.';
export const MESSAGES_CREATION = Object.freeze({
  siren_obligatoire: [400, 'Indique le SIREN (9 chiffres) ou le SIRET (14 chiffres).'],
  siren_invalide: [400, 'Ce SIREN n\'est pas valide : vérifie-le chiffre par chiffre.'],
  fournisseur_existe: [409, MESSAGE_FOURNISSEUR_EXISTE],
});
// A18 (021) : modifier un fournisseur ou une agence, ajouter une agence, créer ou renommer un article de référence.
export const MESSAGE_NOM_PRIS = 'Ce nom est déjà pris par un autre article de référence.';
// A41 (29/11/2026) : la case « fournisseur d'essai » (champ `essai` de modifier_fournisseur, migration 027) : SEUL le compte de Jérôme, par l'écran, la coche ou la décoche.
// Contrôle de l'IDENTITÉ de l'appelant, côté serveur, à CHAQUE appel (même règle que modifier_reglages_devis, CLAUDE.md du 09/11/2026) : un éditeur ou un lecteur d'un client,
// le jeton n8n et tout assistant (même celui de Jérôme) sont refusés AVANT d'ouvrir la base. Liste injectée (`comptesEssai`, functions/src/index.js : COMPTES_BASE) ; vide = personne.
// A64 (30/11/2026) : un seul mot, « test » (la case s'appelle « Fournisseur de test » à l'écran ; le champ technique reste `essai`).
export const MESSAGE_ESSAI_RESERVE = 'Seul l’administrateur peut marquer un fournisseur de test.';
/** 177 : l'étoile d'un lien « texte lu → choix » se règle par le titulaire seul, à l'écran. */
export const MESSAGE_LIEN_IA_PAR_ECRAN = 'Ce réglage se change à l’écran.';
export const MESSAGE_COMPTES_PAS_INSTALLES = 'Les comptes des factures ne sont pas encore installés dans la base de cette maison.';
/** 190 : la mémoire des catégories. */
export const MESSAGE_CATEGORIES_PAR_ECRAN = 'Une catégorie retenue se règle à l’écran, par une personne.';
export const MESSAGE_CATEGORIES_PAS_INSTALLEES = 'La mémoire des catégories n’est pas encore installée dans cette base.';
export const MESSAGE_PAS_DE_BL_PAR_ECRAN = '« Aucun BL » se règle à l’écran, par une personne.';
export const MESSAGE_PAS_DE_BL_PAS_INSTALLE = 'La mémoire de « Aucun BL » n’est pas encore installée dans cette base.';
export const MESSAGE_COMPTES_PAR_ECRAN = 'Un compte se choisit à l’écran, par une personne.';
export const MESSAGE_LIENS_IA_PAS_INSTALLES = 'Le réglage de l’IA par texte lu n’est pas encore installé dans la base de cette maison.';
// 138 (A1a) : l'interrupteur des contrôles des factures (« ecran » : l'écran calcule lui-même, défaut ; « statut » : la liste lit le statut rangé). Règle :
// voie de l'écran ET compte du titulaire (liste `comptesEssai`), contrôlé ICI avant la base ; la base refait la voie (app.par_ou = 'ecran').
/** 187 (rentabilité d'un chantier) : le vendu et le mode de l'espace. */
export const MESSAGE_RENTABILITE_PAS_INSTALLEE = 'Ce geste n’est pas encore installé dans la base (migration 187).';
export const MESSAGE_MODE_RENTABILITE_RESERVE = 'Seul l’administrateur de l’appli change le mode.';
export const MODES_RENTABILITE = Object.freeze(['autonome', 'relie']);
/** 208 (mode autonome) : taux horaires et heures de la semaine. */
export const MESSAGE_HEURES_PAS_INSTALLEES = 'Ce geste n’est pas encore installé dans la base (migration 208).';
export const MESSAGE_HEURES_PAR_ECRAN = 'Les heures et les taux se saisissent à l’écran, par une personne.';
/** 208 : bornes d'un envoi d'heures et d'un taux (la base refait tout). */
export const HEURES_CASES_MAX = 700;
const TAUX_MAX = 1000; // exclu
const CLES_CASE_HEURES = Object.freeze(['personne_id', 'chantier_id', 'jour', 'heures']);
const VENDU_MAX = 10_000_000_000; // exclu : la colonne garde 10 chiffres avant la virgule
export const MESSAGE_CONTROLES_SOURCE_RESERVE = 'Seul l’administrateur peut changer la source des contrôles des factures.';
export const MESSAGE_CONTROLES_SOURCE_INCONNUE = 'Source inconnue : ecran ou statut.';
/** 138 : les sources possibles (liste fermée de la base, liste_controles_sources()). */
export const SOURCES_CONTROLES = Object.freeze(['ecran', 'statut']);
/** 159 (AG1b) : la base de cette maison n'a pas encore « compléter le SIREN d'une fiche ». */
export const MESSAGE_SIREN_PAS_INSTALLE = 'Compléter le SIREN d’une fiche n’est pas disponible sur cette base pour l’instant (mise à jour à installer).';
export const MESSAGE_SANS_SIREN_AGENCE = 'Ce fournisseur n\'a pas de SIREN connu : ajoute l\'agence sans SIRET.';
export const MESSAGES_FICHES = Object.freeze({
  champ_non_modifiable: [409, MESSAGE_CLE_FIGEE],
  sous_traitant_reserve: [403, 'Cocher « sous-traitant » se fait par une personne, avec le module Échéances.'],   // 211
  champs_invalides: [400, MESSAGE_DEMANDE_INVALIDE],
  nom_obligatoire: [400, 'Le nom est obligatoire.'],
  nom_trop_long: [400, 'Le nom est trop long (200 caractères au maximum).'],
  nom_court_trop_long: [400, 'Le nom court est trop long (14 caractères au maximum pour un fournisseur, 24 pour un article fournisseur).'],
  texte_trop_long: [400, 'Un texte est trop long (200 caractères au maximum).'],
  email_invalide: [400, 'Cette adresse e-mail n\'est pas valide.'],
  agence_introuvable: [404, 'Agence introuvable.'],
  agence_inactive: [409, 'Cette agence n\'est plus active.'],
  agence_en_double: [409, 'Cette agence existe déjà.'],
  agence_non_identifiable: [400, 'Sans SIRET, indique le nom de l\'agence.'],
  siret_invalide: [400, 'Le SIRET doit avoir 14 chiffres.'],
  code_postal_invalide: [400, 'Le code postal doit avoir 5 chiffres.'], // 149 : modifier_agence et creer_agence_avec_code_postal
  siret_siren_different: [400, 'Le SIRET doit commencer par le SIREN du fournisseur.'],
  nom_deja_pris: [409, MESSAGE_NOM_PRIS],
  reference_introuvable: [404, 'Article de référence introuvable.'],
  // A41 (027) : la case « fournisseur d'essai » ne se change que par l'écran (garde de la base, en plus du contrôle de l'identité ici).
  essai_reserve: [403, MESSAGE_ESSAI_RESERVE],
  // 110 : « ce que vend le fournisseur » : le cadenas de la base (090) refuse tout appelant qui n'est pas une personne (sinon : « refus_base » 400).
  personne_obligatoire: [403, MESSAGE_PERSONNE],
});

// A1 (29/11/2026) : les refus des gestes qui quittent n8n, avec LES PHRASES QUE n8n RENDAIT (relevées dans ses deux workflows le 29/11/2026 : l'écran ne change pas).
// 409 pour un refus de la règle (comme n8n), 400 pour une demande mal formée. Les phrases que n8n n'avait pas sont « proposées » (mots à valider par Jérôme).
export const MESSAGE_DEJA_TRAITEE = 'Cette facture a déjà été traitée.';
export const MESSAGE_DOUBLON_ACCEPTEE = 'Une facture de ce fournisseur avec ce numéro compte déjà.';
export const MESSAGE_ARTICLE_INTROUVABLE = 'Cet article ou cet article de référence n’existe pas (ou plus) : recharge la liste puis réessaie.';
export const MESSAGE_AGENCE_NON_CREEE = 'Cette agence n’a pas pu être créée : vérifie le SIRET et le SIREN.';
/** A66 (034) : le chantier d'une facture a changé depuis la lecture de l'appelant (jamais de mention d'un bouton : l'assistant le lit aussi). */
export const MESSAGE_CHANTIER_A_CHANGE = 'Le chantier de cette facture a changé entre-temps : relis la facture avant de la déplacer.';
export const MESSAGE_ANCIEN_CHANTIER_OBLIGATOIRE = 'Indique le chantier actuel de la facture, lu juste avant de la déplacer.';
/** A64 (036) : la facture d'un fournisseur de test reste une facture de test (aucune mention d'un bouton : l'assistant le lit aussi). */
export const MESSAGE_TEST_PAR_FOURNISSEUR = 'Cette facture est celle d\'un fournisseur de test : elle reste une facture de test.';
export const MESSAGE_TEST_RESERVE = 'Une facture se marque « test » seulement par son menu.';
export const MESSAGES_TEST = Object.freeze({
  test_par_fournisseur: [409, MESSAGE_TEST_PAR_FOURNISSEUR],
  test_reserve: [403, MESSAGE_TEST_RESERVE],
});
export const MESSAGES_GESTES = Object.freeze({
  deja_traitee: [409, MESSAGE_DEJA_TRAITEE],
  doublon_deja_acceptee: [409, MESSAGE_DOUBLON_ACCEPTEE],
  article_introuvable: [409, MESSAGE_ARTICLE_INTROUVABLE],
  agence_non_creee: [409, MESSAGE_AGENCE_NON_CREEE],
  agence_obligatoire: [409, 'Choisis l’agence du fournisseur avant de compter la facture.'],
  chantier_obligatoire: [409, 'Choisis un chantier.'],
  chantier_introuvable: [409, 'Ce chantier n’existe pas : choisis un autre chantier.'],
  chantier_termine: [409, 'Ce chantier est terminé : choisis un autre chantier.'],
  chantier_suspendu: [409, 'Ce chantier est suspendu : choisis un autre chantier ou réactive-le d’abord.'],
  chantier_archive: [409, 'Ce chantier est archivé : choisis un autre chantier.'],
  decideur_manquant: [409, 'Ton identité n’a pas pu être vérifiée : reconnecte-toi puis réessaie.'],
  rattachement_impossible: [409, 'Les lignes de la facture n’ont pas pu être rattachées aux articles du fournisseur. Réessaie ; si cela continue, préviens l’assistance.'],
  facture_decidee_figee: [409, 'Cette facture compte déjà ou est rejetée : rouvre-la d’abord pour la modifier.'],
  facture_non_decidee: [409, 'Cette facture n’est pas encore décidée : il n’y a rien à rouvrir.'],
  liaison_facture_non_acceptee: [409, 'Seule une facture qui compte se relie à un chantier après coup.'],
  facture_deja_reliee: [409, 'Cette facture est déjà reliée à un chantier. Pour la changer, utilise « Changer de chantier ».'],
  // A32 (026) : changer le chantier d'une facture déjà reliée.
  facture_sans_chantier: [409, 'Cette facture n’a pas encore de chantier : relie-la d’abord à un chantier.'],
  meme_chantier: [409, 'C’est déjà le chantier de cette facture : choisis-en un autre.'],
  // A66 (034) : l'ancien chantier lu par l'appelant n'est plus celui de la facture (quelqu'un l'a changé entre-temps) ; ou il manque.
  chantier_a_change: [409, MESSAGE_CHANTIER_A_CHANGE],
  ancien_chantier_obligatoire: [400, MESSAGE_ANCIEN_CHANTIER_OBLIGATOIRE],
  chantier_nom_obligatoire: [409, 'Le nom du chantier est obligatoire.'],
  chantier_code_obligatoire: [409, 'Le code du chantier ne peut pas être vide.'],
  chantier_code_deja_pris: [409, 'Ce code de chantier est déjà utilisé : choisis-en un autre.'],
  chantier_statut_invalide: [409, 'Ce statut de chantier n’existe pas.'],
  chantier_budget_invalide: [409, 'Le budget du chantier doit être un nombre positif ou nul.'],
  chantier_champ_inconnu: [409, 'Une information du chantier n’est pas reconnue.'],
  chantier_champs_invalides: [409, 'Les informations du chantier sont invalides.'],
  chantier_date_fin_incoherente: [409, 'La date de fin réelle ne se met que sur un chantier terminé.'],
  suggestion_introuvable: [409, 'Cette suggestion n’existe plus (la liste a changé entre-temps) : recharge la liste.'],
  rapprochement_deja_valide: [409, 'Ce rapprochement est déjà validé : il ne se refuse pas. Corrige-le si besoin.'],
  refus_introuvable: [409, 'Cette suggestion refusée n’existe plus (la liste a changé entre-temps) : recharge la liste.'],
  deja_rapproche: [409, 'Cet article a déjà un rapprochement : la suggestion refusée ne peut pas être reprise. Recharge la liste.'],
  rapprochement_introuvable: [409, 'Cet article n’a plus de rapprochement (la liste a changé entre-temps) : recharge la liste.'],
  rapprochement_non_valide: [409, 'Ce rapprochement n’est pas encore validé : il n’y a rien à dissocier. Tu peux refuser la suggestion à la place.'],
  // A43 b (029) : un groupe ne reste jamais avec un seul article.
  groupe_a_relire: [409, 'Le groupe a changé depuis l’ouverture de la fenêtre. Rouvre-le pour voir ses articles à jour.'],
  groupe_un_seul_article: [409, 'Un groupe garde toujours au moins deux articles : celui-ci ne peut pas en sortir seul. Pour le sortir, défais tout le groupe d’abord (décoche tous ses articles, puis « Oui, défaire le groupe »), puis rapproche ses articles comme tu veux.'],
  // Proposées (n8n n'en avait pas : mots à valider par Jérôme, docs/lexique.md).
  unite_differente: [409, 'Cet article de référence existe déjà avec une autre unité.'],
  alertes_invalides: [400, 'Les alertes envoyées ne sont pas valides : recharge la page puis réessaie.'],
  decision_inconnue: [400, 'Décision inconnue : accepter ou refuser.'],
});
/** A80 (041) : la base refuse encore l'acceptation d'une facture dont l'IBAN est dans la liste des IBAN déclarés FAUX pour un autre fournisseur (déclarés avant le 12/12/2026 ; plus rien ne l'alimente), sauf alerte « iban-partage » rouge que l'écran n'envoie plus : un blocage qui subsiste tant que 041-revenir.sql n'est pas passé sur la base (à trancher par Jérôme, voir la PR). */
export const MESSAGE_IBAN_FAUX_AILLEURS = 'Cet IBAN a été déclaré faux pour un autre fournisseur : la facture ne peut pas compter.';
/** Le motif obligatoire : même code, une phrase par geste (rouvrir : celle de n8n ; refuser : celle de l'écran, proposée). */
export const MESSAGES_MOTIF = Object.freeze({
  rouvrir_facture: Object.freeze([409, 'Explique pourquoi tu rouvres la facture (de 3 à 500 caractères).']),
  refuser_facture: Object.freeze([409, 'Explique pourquoi tu refuses la facture (de 3 à 500 caractères).']),
});

/**
 * 113 (spec 10, PR 10a) : rejeter une facture (4 motifs) et annuler le rejet. Les motifs, les statuts « vus » et les refus de la base, en français (aucun code montré).
 */
export const MOTIFS_REJET = Object.freeze(['fraude', 'erreur', 'pas_une_facture', 'doublon']);
export const STATUTS_VUS_REJET = Object.freeze(['a_valider', 'acceptee', 'refusee']);
export const MESSAGE_REJET_PAS_INSTALLE = 'Ce geste n’est pas encore installé dans la base de cette maison.';
/** 206 : la suppression avec trace. */
export const MESSAGE_SUPPRESSION_PAS_INSTALLEE = 'Supprimer n’est pas encore installé dans la base de cette maison.';
export const MESSAGES_SUPPRESSION = Object.freeze({
  deja_supprimee: [409, 'C’est déjà supprimé : recharge la page.'],
  pas_supprimee: [409, 'Ce n’est pas (ou plus) supprimé : recharge la page.'],
  facture_supprimee: [409, 'Cette facture est supprimée : remets-la d’abord.'],
});
export const REFUS_REJET = Object.freeze({
  motif_inconnu: [400, 'Choisis un motif : fraude, erreur, ce n’est pas une facture, ou doublon.'],
  motif_obligatoire: [409, 'Écris une phrase pour expliquer (de 3 à 500 caractères).'],
  phrase_invalide: [400, 'La phrase doit faire de 3 à 500 caractères.'],
  deja_rejetee: [409, 'Cette facture est déjà rejetée.'],
  a_change: [409, 'Cette facture vient de changer : recharge la page.'],
  original_invalide: [409, 'La facture d’origine choisie ne convient pas : choisis une autre facture de cet espace, qui n’est pas rejetée.'],
  facture_non_rejetee: [409, 'Cette facture n’est pas rejetée : il n’y a rien à annuler.'],
  rejet_annule_doublon: [409, 'Une autre facture de ce fournisseur, avec le même numéro, compte déjà : ce rejet reste. Si son numéro est mal lu, corrige-le, puis recommence.'], // 250
  decideur_manquant: [403, 'Ce geste demande une personne connue de cet espace.'],
  qui_obligatoire: [403, 'Ce geste demande une personne.'],
});
/**
 * 143 (corriger sans rouvrir, PR 1) : changer l'agence d'une facture dont l'agence est validée. Les refus de la base, une phrase chacun (aucun code montré).
 * ligne_sans_designation (phrase avec le numéro de la ligne) et rattachement_impossible : les phrases communes.
 */
export const MESSAGE_CHANGER_AGENCE_PAS_INSTALLE = 'Changer l’agence d’une facture validée n’est pas encore installé dans la base de cette maison.';
export const REFUS_CHANGER_AGENCE = Object.freeze({
  voie_refusee: [403, 'L’agence d’une facture se change à l’écran ou par l’assistant d’une personne.'],
  qui_obligatoire: [403, 'Ce geste demande une personne.'],
  agence_obligatoire: [400, 'Choisis la nouvelle agence.'],
  agence_pas_encore_validee: [409, 'L’agence de cette facture n’est pas encore validée : choisis-la dans la fiche.'],
  facture_rejetee: [409, 'Cette facture est rejetée : annule d’abord le rejet.'],
  a_change: [409, 'Cette facture vient de changer : recharge la page.'],
  meme_agence: [409, 'C’est déjà l’agence de cette facture.'],
  agence_introuvable: [409, 'Cette agence n’existe pas : choisis-en une autre.'],
  agence_inactive: [409, 'Cette agence n\'est plus active.'],
  iban_faux_ailleurs_non_confirme: [409, 'Cet IBAN a été déclaré faux pour un autre fournisseur : l’agence n’a pas été changée.'],
  doublon_meme_numero: [409, 'Une autre facture de ce fournisseur porte déjà ce numéro : l’agence n’a pas été changée.'],
});
/**
 * 175 (liste de choix unique, 23/12/2026) : enregistrer tout de suite l'agence d'une facture qui ne compte pas encore. Les refus de la base, une phrase chacun.
 */
export const MESSAGE_POSER_AGENCE_PAS_INSTALLE = 'Enregistrer l’agence avant la fin des contrôles n’est pas encore installé dans la base de cette maison.';
export const REFUS_POSER_AGENCE = Object.freeze({
  voie_refusee: [403, 'L’agence d’une facture se choisit à l’écran ou par l’assistant d’une personne.'],
  qui_obligatoire: [403, 'Ce geste demande une personne.'],
  facture_rejetee: [409, 'Cette facture est rejetée : annule d’abord le rejet.'],
  agence_deja_validee: [409, 'Cette facture compte déjà : recharge la page pour changer son agence.'],
  a_change: [409, 'Cette facture vient de changer : recharge la page.'],
  agence_introuvable: [409, 'Cette agence n’existe pas : choisis-en une autre.'],
  agence_inactive: [409, 'Cette agence n\'est plus active.'],
});
/**
 * 121 (A1a) : saisir une facture fournisseur « à la main » (sans PDF d'abord) et refuser « c'est la même facture ». Refus de la base en français (aucun code montré).
 * AVERTISSEMENTS_SAISIE_MAIN : la liste fermée des avertissements rendus (jamais un texte inventé par la base).
 */
export const MESSAGE_SAISIE_MAIN_PAS_INSTALLEE = 'La saisie d’une facture à la main n’est pas encore installée dans la base de cette maison.';
export const AVERTISSEMENTS_SAISIE_MAIN = Object.freeze(['doublon_probable']);
export const MESSAGE_SAISIE_COMPTE_PAS_INSTALLEE = 'Donner le chantier ou l’agence d’une facture sans PDF n’est pas encore installé dans la base de cette maison.';
export const REFUS_SAISIE_MAIN = Object.freeze({
  fournisseur_introuvable: [404, 'Ce fournisseur est introuvable ou archivé : choisis-en un autre.'],
  montant_invalide: [400, 'Le montant doit être supérieur à zéro, avec au plus deux décimales.'],
  montant_ht_invalide: [400, 'Le montant hors taxes ne peut pas être négatif, avec au plus deux décimales.'],
  montant_ht_superieur_ttc: [400, 'Le montant hors taxes ne peut pas dépasser le montant toutes taxes comprises.'],
  date_obligatoire: [400, 'La date de la facture est obligatoire.'],
  date_invalide: [400, 'Cette date ne paraît pas juste : vérifie l’année.'],
  facture_introuvable: [409, 'Cette facture n’est pas disponible pour une saisie à la main.'],
  deja_a_la_main: [409, 'Cette facture est déjà enregistrée à la main.'],
  couple_inconnu: [409, 'Ces deux factures ne vont plus ensemble : recharge la page.'],
  voie_refusee: [403, 'Une facture se saisit à l’écran ou par l’assistant d’une personne.'],
  qui_obligatoire: [403, 'Ce geste demande une personne connue de cet espace.'],
  // 189 (A3) : le chantier et l'agence de la saisie (les phrases du chantier sont celles des autres gestes : MESSAGES_GESTES).
  montant_ht_obligatoire: [400, 'Avec un chantier, le montant hors taxes est obligatoire : c’est lui qui compte dans le chantier.'],
  chantier_introuvable: MESSAGES_GESTES.chantier_introuvable,
  chantier_termine: MESSAGES_GESTES.chantier_termine,
  chantier_suspendu: MESSAGES_GESTES.chantier_suspendu,
  chantier_archive: MESSAGES_GESTES.chantier_archive,
  agence_introuvable: [409, 'Cette agence n’existe pas : choisis-en une autre.'],
  agence_inactive: [409, 'Cette agence n’est plus active : choisis une autre agence.'],
  agence_autre_fournisseur: [409, 'Cette agence est celle d’un autre fournisseur : choisis une agence de ce fournisseur.'],
  chantier_ou_agence_avec_pdf: [400, 'Le chantier et l’agence ne se donnent qu’à une facture saisie sans PDF.'],
});
/**
 * 233 : saisir un bon de livraison « à la main » (sans fichier). Il compte comme un bon reçu : proposé à la facture qui cite son numéro, jamais lié sans le geste d'une personne.
 * Refus de la base en français (aucun code montré). AVERTISSEMENTS_SAISIE_BON : la liste fermée des avertissements rendus.
 */
export const MESSAGE_SAISIE_BON_PAS_INSTALLEE = 'La saisie d’un bon de livraison à la main n’est pas encore installée dans la base de cette maison.';
export const AVERTISSEMENTS_SAISIE_BON = Object.freeze(['doublon_probable']);
export const REFUS_SAISIE_BON = Object.freeze({
  voie_refusee: [403, 'Un bon de livraison se saisit à l’écran ou par l’assistant d’une personne.'],
  personne_obligatoire: [403, 'Ce geste demande une personne connue de cet espace.'],
  bl_voie_refusee: [403, 'Un bon de livraison se saisit à la main par sa fenêtre.'],
  fournisseur_introuvable: REFUS_SAISIE_MAIN.fournisseur_introuvable,
  numero_invalide: [400, 'Écris le numéro du bon de livraison : au moins un chiffre, 80 caractères au plus.'],
  date_obligatoire: [400, 'La date du bon est obligatoire.'],
  date_invalide: REFUS_SAISIE_MAIN.date_invalide,
  montant_invalide: REFUS_SAISIE_MAIN.montant_invalide,
  montant_ht_invalide: REFUS_SAISIE_MAIN.montant_ht_invalide,
  montant_ht_superieur_ttc: REFUS_SAISIE_MAIN.montant_ht_superieur_ttc,
  chantier_introuvable: REFUS_SAISIE_MAIN.chantier_introuvable,
  chantier_termine: REFUS_SAISIE_MAIN.chantier_termine,
  chantier_suspendu: REFUS_SAISIE_MAIN.chantier_suspendu,
  chantier_archive: REFUS_SAISIE_MAIN.chantier_archive,
  agence_introuvable: REFUS_SAISIE_MAIN.agence_introuvable,
  agence_inactive: REFUS_SAISIE_MAIN.agence_inactive,
  agence_autre_fournisseur: REFUS_SAISIE_MAIN.agence_autre_fournisseur,
});
const REPERE_SAISIE_BON = 'select to_regprocedure(\'public.saisir_bon_main(uuid, text, date, uuid, uuid, numeric, numeric)\') is not null as ok';
/**
 * 128 (A1b) : « Oui, c'est la même facture » et la comparaison de la saisie avec le PDF. Refus de la base en français (aucun code montré).
 * CHAMPS_ECART_SAISIE et CHOIX_ECART_SAISIE : les listes fermées des deux gestes du ⓘ ; REFUS_MEME_OUI : un code de la 128 (ou de 074 pour la reprise du PDF) = sa phrase.
 */
export const MESSAGE_MEME_OUI_PAS_INSTALLE = 'Le « Oui, c’est la même facture » n’est pas encore installé dans la base de cette maison.';
export const CHAMPS_ECART_SAISIE = Object.freeze(['date_facture', 'montant_ht', 'montant_ttc']);
export const CHOIX_ECART_SAISIE = Object.freeze(['garder', 'pdf']);
export const REFUS_MEME_OUI = Object.freeze({
  ...REFUS_SAISIE_MAIN,
  deja_rattachee: [409, 'Cette facture a déjà son PDF.'],
  saisie_decidee: [409, 'Cette facture est rejetée : annule d’abord son rejet pour lui joindre le PDF.'], // 191 : seulement une saisie rejetée
  a_change: [409, 'Cette facture vient d’être modifiée. Recharge la liste.'],
  pdf_introuvable: [409, 'Le PDF de la facture reçue ne peut pas être relu ici.'],
  lecture_n8n: [409, 'Cette maison ne lit pas encore ses factures elle-même : le PDF ne peut pas être joint à la saisie.'],
  autre_pas_facture: [409, 'Le document reçu est un avoir : il ne peut pas compléter une facture saisie à la main.'],
  champ_invalide: [400, 'Ce champ ne se compare pas avec le PDF.'],
  choix_invalide: [400, 'Choisis « Garder ma saisie » ou « Prendre la valeur du PDF ».'],
  pas_d_ecart: [409, 'Il n’y a plus d’écart à trancher : recharge la page.'],
  facture_decidee: [409, 'Cette facture est rejetée : annule d’abord son rejet pour changer ce montant.'],
  facture_decidee_rouvrir: [409, 'Cette facture est rejetée : annule d’abord son rejet pour changer ce montant.'],
  facture_archivee: [409, 'Cette facture est archivée : elle ne peut plus être modifiée.'],
});
/** 198 (R9d) : « Ce sont deux factures différentes » annule un « Oui, c'est la même facture » : un code de la base = sa phrase. */
export const MESSAGE_DEFAIRE_MEME_PAS_INSTALLE = '« Ce sont deux factures différentes » n’est pas encore installé dans la base de cette maison.';
export const REFUS_DEFAIRE_MEME = Object.freeze({
  ...REFUS_MEME_OUI,
  couple_inconnu: [409, 'Il n’y a pas de « Oui, c’est la même facture » à annuler pour ces deux factures. Recharge la page.'],
  saisie_rejetee: [409, 'La saisie à la main est rejetée : annule simplement le rejet de cette facture, elle comptera.'],
  recue_rejetee_autrement: [409, 'Cette facture a été rejetée pour une autre raison depuis : annule d’abord ce rejet.'],
  travail_sur_les_lignes: [409, 'Depuis ta réponse, des lignes de cette facture ont été corrigées, affectées ou négociées à la main sur la saisie. Ce bouton ne sait pas les déplacer : il ne fait rien.'],
  lignes_affectees_a_la_main: [409, 'Depuis ta réponse, des lignes de cette facture ont été corrigées, affectées ou négociées à la main sur la saisie. Ce bouton ne sait pas les déplacer : il ne fait rien.'],
});
export const RETOURS_ANNULATION_REJET = Object.freeze(['acceptee', 'a_traiter']);
/**
 * 157 (rapprochement des BL) : lier un BL scanné à un bon cité sur une facture, le refuser, reprendre ce refus, défaire le lien, corriger le numéro d'un BL. Une phrase par code de
 * la base (aucun code montré). Les trois mises en garde (fournisseur, date) ont EXACTEMENT la phrase de bl_raison_texte (139) : verrouillé par tests/bl-liens-porte.test.js.
 */
export const MESSAGE_LIENS_BL_PAS_INSTALLES = 'Le rapprochement des BL n’est pas encore installé dans la base de cette maison.';
export const REFUS_LIENS_BL = Object.freeze({
  voie_refusee: [403, 'Un bon de livraison se rapproche à l’écran ou par l’assistant d’une personne.'],
  personne_obligatoire: [403, 'Ce geste demande une personne connue de cet espace.'],
  bl_voie_refusee: [403, 'Un bon de livraison se rapproche avec ses boutons (ou par l’assistant).'],
  facture_introuvable: [404, 'Facture introuvable.'],
  facture_refusee: [409, 'Cette facture est rejetée : elle ne se rapproche plus.'],
  facture_archivee: [409, 'Cette facture est archivée : elle ne se rapproche plus.'],
  bon_inconnu: [409, 'Ce bon n’est pas (ou plus) sur cette facture : recharge la page.'],
  bl_inconnu: [404, 'Ce bon de livraison scanné n’existe pas : recharge la page.'],
  a_change: [409, 'Ce rapprochement vient de changer : recharge la page.'],
  numero_different: [409, 'Le numéro du BL scanné n’est pas celui de la facture : corrige d’abord le numéro du BL.'],
  fournisseur_different: [409, 'Même numéro, mais le fournisseur du BL n\'est pas celui de la facture.'],
  fournisseur_non_lu: [409, 'Le fournisseur n\'a pas pu être lu sur ce BL.'],
  bl_posterieur: [409, 'Ce BL est daté après la facture : pas proposé.'],
  bon_deja_lie: [409, 'Ce bon de la facture a déjà son BL scanné : défais d’abord ce lien.'],
  pas_de_proposition: [409, 'Ce BL n’est pas (ou plus) proposé pour cette facture : recharge la page.'],
  pas_de_refus: [409, 'Ce BL n’a pas été refusé pour cette facture : recharge la page.'],
  pas_de_lien: [409, 'Ce BL n’est pas lié à cette facture : recharge la page.'],
  numero_invalide: [400, 'Écris le numéro du bon de livraison (80 caractères au plus).'],
  fournisseur_invalide: [400, 'Ce nom de fournisseur n’est pas valide (160 caractères au plus).'],
  rien_a_remettre: [409, 'Le numéro de ce BL n’a pas été corrigé à la main : il n’y a rien à remettre.'],
});
/** 246 (fiche d'un bon) : corriger ou remettre la date, le fournisseur, l'agence, le chantier ou le montant HT. Une personne ; la règle est dans la base. Une phrase par code. */
export const MESSAGE_FICHE_BL_PAS_INSTALLEE = 'La fiche des bons de livraison n’est pas encore installée dans la base de cette maison.';
export const REFUS_FICHE_BL = Object.freeze({
  voie_refusee: [403, 'Un bon de livraison se corrige à l’écran ou par l’assistant d’une personne.'],
  personne_obligatoire: REFUS_LIENS_BL.personne_obligatoire,
  bl_voie_refusee: [403, 'Un bon de livraison se corrige sur sa fiche.'],
  bl_inconnu: [404, 'Ce bon de livraison n’existe plus : recharge la page.'],
  bl_rejete: [409, 'Ce bon est rejeté : annule d’abord son rejet.'],
  champ_invalide: [400, 'Ce champ ne se corrige pas ici.'],
  a_change: [409, 'Ce bon de livraison vient de changer : recharge la page.'],
  rien_a_remettre: [409, 'Cette valeur n’a pas été corrigée à la main : il n’y a rien à remettre.'],
  date_invalide: [400, 'Cette date ne paraît pas juste : vérifie le jour, le mois et l’année.'],
  montant_invalide: [400, 'Écris un montant hors taxes positif, avec au plus deux décimales.'],
  montant_ht_superieur_ttc: [400, 'Le montant hors taxes ne peut pas dépasser le montant toutes taxes comprises du bon.'],
  fournisseur_introuvable: [409, 'Ce fournisseur n’existe plus ou est archivé : choisis-en un autre.'],
  fournisseur_dabord: [409, 'Choisis d’abord le fournisseur du bon.'],
  agence_introuvable: [409, 'Cette agence n’existe plus : choisis-en une autre.'],
  agence_autre_fournisseur: [409, 'Cette agence est celle d’un autre fournisseur.'],
  agence_inactive: [409, 'Cette agence est désactivée : choisis-en une autre.'],
  chantier_introuvable: [409, 'Ce chantier n’existe plus : choisis-en un autre.'],
  chantier_termine: [409, 'Ce chantier est terminé : choisis-en un autre.'],
  chantier_suspendu: [409, 'Ce chantier est suspendu : choisis-en un autre.'],
  chantier_archive: [409, 'Ce chantier est archivé : choisis-en un autre.'],
});
const REPERE_FICHE_BL = 'select to_regprocedure(\'public.corriger_bon(uuid, text, text, bigint, boolean)\') is not null as ok';
const COMMUN_FICHE_BL = Object.freeze({ personne: true, sansQui: true, rendLienBl: true, pasInstalle: MESSAGE_FICHE_BL_PAS_INSTALLEE, repere: REPERE_FICHE_BL });
// 246 : la porte du numéro (157) refuse en plus un bon rejeté et un autre nom de fournisseur.
export const REFUS_NUMERO_BL = Object.freeze({
  ...REFUS_LIENS_BL,
  bl_rejete: REFUS_FICHE_BL.bl_rejete,
  fournisseur_par_la_fiche: [409, 'Le fournisseur d’un bon se change sur la fiche du bon.'],
});
/** 242 (bons en double) : rejeter un bon (« Garder celui-ci » = rejeter l'autre) et annuler le rejet. Une personne, à l'écran seulement. */
export const MESSAGE_REJET_BL_PAS_INSTALLE = 'Le traitement des bons en double n’est pas encore installé dans la base de cette maison.';
export const MESSAGE_REJET_BL_PAR_ECRAN = 'Un bon de livraison se rejette à l’écran, par une personne.';
export const REFUS_REJET_BL = Object.freeze({
  voie_refusee: [403, MESSAGE_REJET_BL_PAR_ECRAN],
  personne_obligatoire: REFUS_LIENS_BL.personne_obligatoire,
  bl_voie_refusee: [403, 'Un bon de livraison se rejette avec ses boutons.'],
  motif_invalide: [400, MESSAGE_DEMANDE_INVALIDE],
  meme_bon: [400, 'Un bon ne peut pas être le double de lui-même.'],
  bl_inconnu: REFUS_LIENS_BL.bl_inconnu,
  original_inconnu: [404, 'Le bon à garder n’existe plus : recharge la page.'],
  original_rejete: [409, 'Le bon à garder est lui-même rejeté : annule d’abord son rejet.'],
  deja_rejete: [409, 'Ce bon est déjà rejeté : recharge la page.'],
  a_change: [409, 'Ce bon de livraison vient de changer : recharge la page.'],
  lien_a_defaire: [409, 'Retire d’abord son lien avec la facture.'],
  pas_un_doublon: [409, 'Ces deux bons ne sont plus en double : recharge la page.'],
  rien_a_annuler: [409, 'Ce bon n’est pas rejeté : recharge la page.'],
});
const REPERE_REJET_BL = 'select to_regprocedure(\'public.rejeter_bl(uuid, text, uuid, bigint)\') is not null as ok';
const COMMUN_REJET_BL = Object.freeze({ personne: true, ecranSeulement: true, messageEcran: MESSAGE_REJET_BL_PAR_ECRAN, sansQui: true, rendLienBl: true, pasInstalle: MESSAGE_REJET_BL_PAS_INSTALLE, repere: REPERE_REJET_BL });
/** 222 : le choix « BL » d'une ligne (un numéro, « Aucun BL », retour au numéro lu). Une phrase par code de la base. */
export const MESSAGE_CHOIX_BL_PAS_INSTALLE = 'Le choix du bon de livraison par ligne n’est pas encore installé dans la base de cette maison.';
export const REFUS_CHOIX_BL = Object.freeze({
  voie_refusee: REFUS_LIENS_BL.voie_refusee,
  personne_obligatoire: REFUS_LIENS_BL.personne_obligatoire,
  bl_voie_refusee: REFUS_LIENS_BL.bl_voie_refusee,
  facture_introuvable: REFUS_LIENS_BL.facture_introuvable,
  facture_refusee: REFUS_LIENS_BL.facture_refusee,
  facture_archivee: REFUS_LIENS_BL.facture_archivee,
  facture_de_test: [409, 'C’est une facture de test : elle ne se rapproche pas.'],
  choix_interdit: [400, MESSAGE_DEMANDE_INVALIDE],
  endroit_inconnu: [409, 'Cette ligne n’existe plus : recharge la page.'],
  bon_inconnu: REFUS_LIENS_BL.bon_inconnu,
  bl_inconnu: [404, 'Ce numéro n’est ni sur la facture ni sur un bon de livraison reçu : recharge la page.'],
  a_change: REFUS_LIENS_BL.a_change,
  lien_a_defaire: [409, 'Défais d’abord le lien.'],
  bl_numero_invalide: [400, 'Ce numéro de BL n’est pas valable : lettres, chiffres, espaces et - / . _ seulement, 40 au plus, avec au moins un chiffre.'], // 227
});
const REPERE_CHOIX_BL = 'select to_regprocedure(\'public.choisir_bl(uuid, text, uuid, text, text, bigint)\') is not null as ok';
const COMMUN_CHOIX_BL = Object.freeze({ personne: true, sansQui: true, rendLienBl: true, pasInstalle: MESSAGE_CHOIX_BL_PAS_INSTALLE, repere: REPERE_CHOIX_BL });
const REPERE_LIENS_BL = 'select to_regprocedure(\'public.valider_lien_bl(uuid, text, uuid, bigint, text, boolean)\') is not null as ok';
const COMMUN_LIENS_BL = Object.freeze({ personne: true, sansQui: true, rendLienBl: true, pasInstalle: MESSAGE_LIENS_BL_PAS_INSTALLES, repere: REPERE_LIENS_BL });
const CLES_PAIRE_BL = Object.freeze({ facture_id: 'uuid', bon_numero: 'court', bl_recu_id: 'uuid', ordre_vu: 'entier_positif?' });
const argsPaireBl = (d) => ({ p_facture_id: d.facture_id, p_bon_numero: d.bon_numero, p_bl_recu_id: d.bl_recu_id, p_ordre_vu: d.ordre_vu ?? null });
/**
 * 142 (« Acquitter 1 ») : acquitter un point des contrôles d'une facture, et la fenêtre « Annuler ». Une phrase par code de la base (aucun code montré).
 * La porte met le constat et la raison au propre avec LA fonction de l'écran (achats-controles.js) ; elle ne recalcule pas le contrôle.
 */
export const MESSAGE_POINTS_ACQUITTES_PAS_INSTALLE = 'Acquitter un point n’est pas encore installé dans la base de cette maison.';
export const REFUS_POINTS_ACQUITTES = Object.freeze({
  voie_refusee: [403, 'Un point s’acquitte à l’écran ou par l’assistant d’une personne.'],
  personne_obligatoire: [403, 'Ce geste demande une personne connue de cet espace.'],
  facture_introuvable: [404, 'Facture introuvable.'],
  facture_rejetee: [409, 'Cette facture est rejetée : elle n’a plus de point à acquitter.'],
  controle_invalide: [400, 'Ce contrôle n’existe pas.'],
  etat_invalide: [400, 'Seul un point orange ou rouge s’acquitte.'],
  constat_invalide: [400, 'Ce point ne peut pas être lu : recharge la page.'],
  raison_trop_longue: [400, `La raison fait ${RAISON_ACQUITTEMENT_MAX} caractères au plus.`],
  raison_obligatoire: [400, 'Dis pourquoi c’est normal : l’explication est obligatoire pour ce point.'], // 179
  raison_invalide: [400, 'La raison contient un caractère non permis.'],
  rien_a_annuler: [409, 'Ce point n’a pas d’acquittement en cours : recharge la page.'],
  acquittement_hors_fonction: [403, 'Un point s’acquitte sur la fiche de la facture (ou par l’assistant).'],
});
// Le texte reçu, avant la mise au propre : une chaîne bornée (la porte refuse le reste en 400 avant la base ; la base refait les contrôles).
const texteAcquittement = (v, max) => typeof v === 'string' && v.length <= max && !v.includes('\u0000');

/** Voies acceptées (le rôle Postgres de chacune est dans ROLES de porte-base.js). */
export const VOIES_ACHATSBASE = Object.freeze(['navigateur', 'n8n', 'assistant', 'assistant_claude', 'assistant_chatgpt']);
export const VOIES_ASSISTANT = Object.freeze(['assistant', 'assistant_claude', 'assistant_chatgpt']);
export const estVoieAssistant = (voie) => VOIES_ASSISTANT.includes(voie);

/**
 * Une ligne par action : la fonction SQL appelée (005, 019), les clés de la demande (en plus de `action`) avec leur sorte, et les arguments de la fonction.
 * Sortes : 'uuid' (obligatoire), 'uuid?' (facultatif : absent ou null), 'iban' (texte de 1 à 64 caractères : la base le normalise et le contrôle),
 * 'texte' (3 à 500 caractères après les espaces du bord : la base refait le contrôle), 'texte?' (absent, null ou 'texte'), 'court' / 'court?' (200 caractères au plus),
 * 'adresse?' (300 au plus, comme n8n), 'nombre?' (nombre fini), 'date?' (AAAA-MM-JJ qui existe), 'coefficient' (nombre fini de 0,000001 à 1 000 000, jamais un texte),
 * 'uuids' (A43 b : 1 à 200 uuid sans doublon), 'champs' (A18), 'champs_libres' (modifier_chantier),
 * 'booleen?' (absent, null, true ou false ; jamais un texte)
 * `obligatoires` (A66) : { clé: code } : une clé 'uuid?' pour la forme mais exigée par l'action, refusée avant la base avec ce code si elle est absente ou null.
 * `reessai: true` (156) : un interblocage de la base (40P01) est rejoué UNE fois, dans une transaction neuve.
 * `personne: true` : refusée à n8n avant la base. `rend` : le nom de l'identifiant créé (une valeur), ou { nom rendu: [colonne, 'uuid' | 'booleen'] } (une ligne).
 * `doublon` : le code d'un doublon (index unique, 23505) ; `cleEtrangere` : celui d'une clé étrangère absente (23503) ; `refusSansCode` : celui d'un refus de la base
 * sans `detail` (P0001). La personne (p_qui) est AJOUTÉE ici par le service, jamais lue dans la demande ; p_qui_id reste vide (null par défaut dans la base :
 * decider_facture le calcule avec personne_id).
 */
/** 156 : les quatre arguments communs des trois gestes de la négociation (l'origine ne part qu'avec un prix donné). */
const argsReference = (d) => ({ p_facture_id: d.facture_id ?? null, p_date_reference: d.date_reference ?? null, p_prix_tape: d.prix_reference ?? null,
  p_origine_tape: d.prix_reference === undefined || d.prix_reference === null ? null : (d.origine_prix ?? 'tape') });
/** 156 : un refus AVANT la base, avec la phrase de REFUS_NEGOCIATION (la base refait le contrôle). */
const refusNegociation = (code) => ({ statut: REFUS_NEGOCIATION[code][0], code, message: REFUS_NEGOCIATION[code][1] });
const referenceObligatoire = (d) => ((d.facture_id ?? null) === null && (d.date_reference ?? null) === null ? refusNegociation('date_obligatoire') : null);
const DEFINITIONS = Object.freeze({
  // A49 (028) : « + Fournisseur » avant toute facture. 12/12/2026 : plus d'IBAN ni de case « vérifié au téléphone » (la fonction SQL reçoit p_iban null et p_verifie_au_telephone faux).
  creer_fournisseur: Object.freeze({
    fonction: 'creer_fournisseur', personne: true,
    rend: Object.freeze({ fournisseur_id: Object.freeze(['fournisseur_id', 'uuid']), agence_id: Object.freeze(['agence_id', 'uuid']) }),
    cles: Object.freeze({ siren: 'court', nom: 'court', ville: 'court?', email: 'adresse?' }),
    args: (d) => ({ p_siren_ou_siret: d.siren, p_nom: d.nom, p_ville: d.ville ?? null, p_email: d.email ?? null, p_iban: null, p_verifie_au_telephone: false }),
  }),
  // A49 : le nom et la ville d'une entreprise dans l'annuaire officiel (pré-remplissage de « + Fournisseur »). Rien n'est lu ni écrit dans la base ;
  // `chercherEntreprise` est injecté (base/annuaire-entreprises.js). Un annuaire muet ne bloque rien : { disponible: false }.
  chercher_entreprise: Object.freeze({ annuaire: true, personne: true, cles: Object.freeze({ numero: 'numero' }) }),
  // A18 (021) : modifier un fournisseur (nom, e-mail) et ses agences (nom, ville, SIRET encore vide), ajouter une agence à un fournisseur connu.
  // `champs` : seulement ce qui a changé ; la base dit quels champs sont permis (champ_non_modifiable sinon).
  modifier_fournisseur: Object.freeze({
    fonction: 'modifier_fournisseur', cles: Object.freeze({ id: 'uuid', champs: 'champs' }), args: (d) => ({ p_id: d.id, p_champs: d.champs }),
  }),
  // 159 (AG1b, 22/12/2026) : remplir le SIREN d'une fiche qui n'en a pas, UNE fois (définitif). Une personne seulement (jamais n8n) ; la base décide de tout.
  completer_siren_fournisseur: Object.freeze({
    fonction: 'completer_siren_fournisseur', personne: true, pasInstalle: MESSAGE_SIREN_PAS_INSTALLE,
    rend: Object.freeze({ existait: Object.freeze(['existait', 'booleen']) }),
    cles: Object.freeze({ id: 'uuid', siren: 'court' }), args: (d) => ({ p_id: d.id, p_siren: d.siren }),
  }),
  // 062 (nom court, 06/12/2026) : le nom court d'un article fournisseur (seul champ permis ; la désignation reste figée). `personne: true` : refusée à n8n avant la base
  // (la liste RPC_INTERDITES_N8N de porte-base.js ne ferme que la route /rpc).
  modifier_article_fournisseur: Object.freeze({
    fonction: 'modifier_article_fournisseur', personne: true, cles: Object.freeze({ id: 'uuid', champs: 'champs' }), args: (d) => ({ p_id: d.id, p_champs: d.champs }),
  }),
  modifier_agence: Object.freeze({
    fonction: 'modifier_agence', cles: Object.freeze({ id: 'uuid', champs: 'champs' }), args: (d) => ({ p_id: d.id, p_champs: d.champs }),
  }),
  ajouter_agence: Object.freeze({
    fonction: 'ajouter_agence', rend: 'agence_id',
    cles: Object.freeze({ fournisseur_id: 'uuid', siret: 'court?', nom_agence: 'court?', ville: 'court?' }),
    args: (d) => ({ p_fournisseur_id: d.fournisseur_id, p_siret: d.siret ?? null, p_nom_agence: d.nom_agence ?? null, p_ville: d.ville ?? null }),
  }),
  // A18 : les articles de référence quittent le chemin n8n pour une base Cloud SQL (fonctions de 005, inchangées). Même réponse que le webhook d'avant.
  creer_article_reference: Object.freeze({
    fonction: 'creer_article_reference', rend: 'article_reference_id', doublon: 'nom_deja_pris',
    cles: Object.freeze({ nom: 'court', unite_reference: 'court' }), args: (d) => ({ p_nom: d.nom, p_unite_reference: d.unite_reference }),
  }),
  renommer_reference: Object.freeze({
    fonction: 'renommer_reference', doublon: 'nom_deja_pris',
    cles: Object.freeze({ id: 'uuid', nom: 'court' }), args: (d) => ({ p_id: d.id, p_nom: d.nom }),
  }),
  // 097 (C3-1) : ajouter une note à un article interne (le crayon AJOUTE, une note n'est jamais réécrite) et changer son unité de référence (seul chemin : la fonction de la base,
  // qui refuse une unité hors liste et un article relié au catalogue de vente). Une personne seulement (jamais n8n) ; l'écran et les assistants. Base sans 097 : « pas disponible ».
  ajouter_note_article_reference: Object.freeze({
    fonction: 'ajouter_note_article_reference', personne: true, rend: 'note_id', pasInstalle: MESSAGE_NOTES_PAS_INSTALLE,
    cles: Object.freeze({ article_reference_id: 'uuid', texte: 'note_article' }), args: (d) => ({ p_article_reference_id: d.article_reference_id, p_texte: d.texte }),
  }),
  changer_unite_reference: Object.freeze({
    fonction: 'changer_unite_reference', personne: true, pasInstalle: MESSAGE_UNITE_PAS_INSTALLE,
    cles: Object.freeze({ id: 'uuid', unite_reference: 'court' }), args: (d) => ({ p_id: d.id, p_unite: d.unite_reference }),
  }),
  // A1 (022) : refuser une facture (une personne seulement ; la règle reste dans le déclencheur de la vue factures). A80 (041) : tant que 041-revenir.sql n'est pas passé, la base
  // refuse aussi (« iban_faux_ailleurs_non_confirme ») un IBAN déclaré faux avant le 12/12/2026 pour un autre fournisseur (blocage résiduel, voir MESSAGE_IBAN_FAUX_AILLEURS).
  // 145 : interrupteur « plus de validation » allumé dans l'espace : rouvrir est REFUSÉ par la porte (`retiree` : le code du refus), sans toucher aux fonctions de la base.
  refuser_facture: Object.freeze({
    fonction: 'decider_facture', personne: true,
    cles: Object.freeze({ facture_id: 'uuid', motif: 'texte' }),
    args: (d) => ({ p_facture_id: d.facture_id, p_decision: 'refuser', p_etablissement_id: null, p_chantier_id: null, p_motif: d.motif, p_alertes: null }),
  }),
  // A1 : les autres gestes qui passaient par n8n (fonctions de 005, inchangées).
  rouvrir_facture: Object.freeze({
    fonction: 'rouvrir_facture', personne: true, retiree: 'reouverture_retiree',
    cles: Object.freeze({ facture_id: 'uuid', motif: 'texte' }), args: (d) => ({ p_facture_id: d.facture_id, p_motif: d.motif }),
  }),
  // 145 (« Plus de validation », PR 1 ; ÉTEINT tant que l'interrupteur de la base n'est pas allumé) : choisir l'agence d'une facture « à traiter ». Le serveur RECALCULE ses
  // contrôles (compter-facture.js, mêmes fichiers que l'écran) ; pastille verte : la facture compte avec cette agence (factures_compter) ; sinon rien n'est écrit et la réponse
  // dit les points à vérifier. Une personne seulement (écran, assistants), jamais n8n ; qui vient du jeton. Réponse en LISTE BLANCHE (reponseComptage).
  choisir_agence_facture: Object.freeze({
    fonction: 'factures_compter', comptage: 'choisir', personne: true, sansQui: true, pasInstalle: MESSAGE_COMPTAGE_PAS_INSTALLE,
    cles: Object.freeze({ facture_id: 'uuid', agence_id: 'uuid' }), args: (d) => ({ p_facture_id: d.facture_id, p_etablissement_id: d.agence_id }),
  }),
  // 145 : l'essai chiffré (des nombres seulement). Écran ET compte du titulaire seul (contrôlé ICI avant la base) ; transaction en LECTURE SEULE.
  compter_essai: Object.freeze({
    comptage: 'essai', personne: true, ecranSeulement: true, lectureSeule: true, messageEcran: MESSAGE_ESSAI_COMPTAGE_RESERVE, pasInstalle: MESSAGE_COMPTAGE_PAS_INSTALLE,
    cles: Object.freeze({}),
  }),
  // 113 (spec 10) : rejeter (facture à traiter ou dont l'agence est choisie) et annuler le rejet. Jamais n8n. La base contrôle tout (motif, phrase, statut vu, original).
  // Base sans 113 : la fonction est absente du catalogue : « pas encore installé ». Réponses en LISTE BLANCHE (reponseRejet, reponseAnnulationRejet).
  rejeter_facture: Object.freeze({
    fonction: 'rejeter_facture', personne: true, rendRejet: true, pasInstalle: MESSAGE_REJET_PAS_INSTALLE,
    cles: Object.freeze({ facture_id: 'uuid', motif_type: 'motif_rejet', phrase: 'phrase_rejet?', original_id: 'uuid?', ancien_statut_vu: 'statut_vu_rejet' }),
    args: (d) => ({ p_facture_id: d.facture_id, p_motif_type: d.motif_type, p_phrase: d.phrase ?? null, p_original_id: d.original_id ?? null,
      p_ancien_statut_vu: d.ancien_statut_vu }),
  }),
  annuler_rejet_facture: Object.freeze({
    fonction: 'annuler_rejet_facture', personne: true, rendAnnulationRejet: true, pasInstalle: MESSAGE_REJET_PAS_INSTALLE,
    cles: Object.freeze({ facture_id: 'uuid', phrase: 'texte' }), args: (d) => ({ p_facture_id: d.facture_id, p_phrase: d.phrase }),
  }),
  // 206 (25/12/2026) : « Supprimer » une facture ou un bon de livraison, avec une trace (rien n'est effacé), et « Remettre ». Une personne seulement (jamais n8n).
  // Base sans 206 : « pas encore installé ». La fonction rend un bilan dont l'écran n'a pas besoin (il relit ses listes).
  supprimer_facture: Object.freeze({
    fonction: 'supprimer_facture', personne: true, pasInstalle: MESSAGE_SUPPRESSION_PAS_INSTALLEE,
    cles: Object.freeze({ facture_id: 'uuid', raison: 'court?' }), args: (d) => ({ p_facture_id: d.facture_id, p_raison: d.raison ?? null }),
  }),
  remettre_facture: Object.freeze({
    fonction: 'remettre_facture', personne: true, pasInstalle: MESSAGE_SUPPRESSION_PAS_INSTALLEE,
    cles: Object.freeze({ facture_id: 'uuid' }), args: (d) => ({ p_facture_id: d.facture_id }),
  }),
  supprimer_bl: Object.freeze({
    fonction: 'supprimer_bl', personne: true, pasInstalle: MESSAGE_SUPPRESSION_PAS_INSTALLEE,
    cles: Object.freeze({ bl_recu_id: 'uuid', raison: 'court?' }), args: (d) => ({ p_bl_recu_id: d.bl_recu_id, p_raison: d.raison ?? null }),
  }),
  remettre_bl: Object.freeze({
    fonction: 'remettre_bl', personne: true, pasInstalle: MESSAGE_SUPPRESSION_PAS_INSTALLEE,
    cles: Object.freeze({ bl_recu_id: 'uuid' }), args: (d) => ({ p_bl_recu_id: d.bl_recu_id }),
  }),
  // 121 (A1a) : une facture saisie à la main (fournisseur, TTC, date ; HT facultatif) et « Non, ce sont deux factures ». Jamais n8n. Les fonctions lisent la personne dans la séance
  // (pas de p_qui). Réponses en liste blanche (reponseSaisieMain).
  // 189 (A3) : chantier et agence facultatifs ; une saisie sans PDF compte tout de suite dans son chantier. Sans eux, l'appel est celui d'avant (5 arguments : marche avec et sans 189) ;
  // avec l'un d'eux sur une base sans 189 (argument inconnu) : « pas encore installé » (traduireErreurAchats).
  saisir_facture_main: Object.freeze({
    fonction: 'factures_saisir_main', personne: true, sansQui: true, rendSaisieMain: true, pasInstalle: MESSAGE_SAISIE_MAIN_PAS_INSTALLEE,
    cles: Object.freeze({ fournisseur_id: 'uuid', montant_ttc: 'montant_main', date_facture: 'date', montant_ht: 'montant_main_ht?', chantier_id: 'uuid?', agence_id: 'uuid?' }),
    args: (d) => ({ p_fournisseur_id: d.fournisseur_id, p_montant_ttc: d.montant_ttc, p_date_facture: d.date_facture, p_facture_id: null, p_montant_ht: d.montant_ht ?? null,
      ...(d.chantier_id ? { p_chantier_id: d.chantier_id } : {}), ...(d.agence_id ? { p_etablissement_id: d.agence_id } : {}) }),
  }),
  // 233 : un bon de livraison saisi à la main (fournisseur, numéro, date ; agence, chantier et montants facultatifs). Une personne seulement, jamais n8n ; la base lit la personne
  // de la séance (pas de p_qui). Base sans 233 : « pas encore installé ». Réponse en liste blanche (reponseSaisieBon).
  saisir_bon_main: Object.freeze({
    fonction: 'saisir_bon_main', personne: true, sansQui: true, rendSaisieBon: true, pasInstalle: MESSAGE_SAISIE_BON_PAS_INSTALLEE, repere: REPERE_SAISIE_BON,
    cles: Object.freeze({ fournisseur_id: 'uuid', numero: 'court', date_bon: 'date', agence_id: 'uuid?', chantier_id: 'uuid?', montant_ht: 'montant_main_ht?', montant_ttc: 'montant_main?' }),
    args: (d) => ({ p_fournisseur_id: d.fournisseur_id, p_numero: d.numero, p_date_bon: d.date_bon, p_etablissement_id: d.agence_id ?? null, p_chantier_id: d.chantier_id ?? null,
      p_montant_ht: d.montant_ht ?? null, p_montant_ttc: d.montant_ttc ?? null }),
  }),
  refuser_meme_facture: Object.freeze({
    fonction: 'factures_refuser_meme', personne: true, sansQui: true, rendMemeNon: true, pasInstalle: MESSAGE_SAISIE_MAIN_PAS_INSTALLEE,
    cles: Object.freeze({ manuelle_id: 'uuid', autre_id: 'uuid' }), args: (d) => ({ p_manuelle_id: d.manuelle_id, p_autre_id: d.autre_id }),
  }),
  // 128 (A1b) : « Oui, c'est la même facture » (la facture reçue est rejetée comme doublon, son PDF est joint à la saisie) et les deux gestes du ⓘ d'écart. Jamais n8n.
  confirmer_meme_facture: Object.freeze({
    fonction: 'factures_confirmer_meme', personne: true, sansQui: true, rendMemeOui: true, pasInstalle: MESSAGE_MEME_OUI_PAS_INSTALLE,
    cles: Object.freeze({ manuelle_id: 'uuid', autre_id: 'uuid' }), args: (d) => ({ p_manuelle_id: d.manuelle_id, p_autre_id: d.autre_id }),
  }),
  trancher_ecart_saisie_facture: Object.freeze({
    fonction: 'factures_trancher_ecart_saisie', personne: true, sansQui: true, rendTrancherEcart: true, pasInstalle: MESSAGE_MEME_OUI_PAS_INSTALLE,
    cles: Object.freeze({ facture_id: 'uuid', champ: 'champ_ecart_saisie', choix: 'choix_ecart_saisie' }),
    args: (d) => ({ p_facture_id: d.facture_id, p_champ: d.champ, p_choix: d.choix }),
  }),
  // 198 (R9d) : « Ce sont deux factures différentes » (annule le « Oui » sans rien supprimer). Une personne seulement, jamais n8n. Base sans 198 : « pas encore installé ».
  defaire_meme_facture: Object.freeze({
    fonction: 'factures_defaire_meme', personne: true, sansQui: true, rendDefaireMeme: true, pasInstalle: MESSAGE_DEFAIRE_MEME_PAS_INSTALLE,
    cles: Object.freeze({ manuelle_id: 'uuid', autre_id: 'uuid' }), args: (d) => ({ p_manuelle_id: d.manuelle_id, p_autre_id: d.autre_id }),
  }),
  // 142 (« Acquitter 1 ») : acquitter un point des contrôles d'une facture (son constat : état, phrase, autre facture d'un doublon ; raison facultative), et annuler juste après.
  // Une personne seulement (écran, assistants), jamais n8n ; qui vient du jeton. Constat et raison mis au propre ICI (même fonction que l'écran), refus de forme avant la base.
  acquitter_point_facture: Object.freeze({
    fonction: 'factures_acquitter_point', personne: true, sansQui: true, rendPointAcquitte: true, pasInstalle: MESSAGE_POINTS_ACQUITTES_PAS_INSTALLE,
    cles: Object.freeze({ facture_id: 'uuid', controle: 'controle_acquittable', etat_constate: 'etat_constate', constat: 'constat', autre_facture_id: 'uuid_ou_vide?', raison: 'raison_acquittement?' }),
    controle: (d) => {
      const constat = normaliserConstat(d.constat);
      if (!constat) return { statut: 400, code: 'constat_invalide', message: REFUS_POINTS_ACQUITTES.constat_invalide[1] };
      if (d.etat_constate === 'indisponible' && d.controle !== 'document') return { statut: 400, code: 'etat_invalide', message: REFUS_POINTS_ACQUITTES.etat_invalide[1] };
      const raison = normaliserRaison(d.raison);
      if (!raison && EXPLICATION_OBLIGATOIRE.includes(d.controle)) return { statut: 400, code: 'raison_obligatoire', message: REFUS_POINTS_ACQUITTES.raison_obligatoire[1] };
      if (raison && Array.from(raison).length > RAISON_ACQUITTEMENT_MAX) return { statut: 400, code: 'raison_trop_longue', message: REFUS_POINTS_ACQUITTES.raison_trop_longue[1] };
      if (d.autre_facture_id && d.autre_facture_id.toLowerCase() === d.facture_id.toLowerCase()) return { statut: 400, code: 'constat_invalide', message: REFUS_POINTS_ACQUITTES.constat_invalide[1] };
      return null;
    },
    args: (d) => ({
      p_facture_id: d.facture_id, p_controle: d.controle, p_etat_constate: d.etat_constate, p_constat: normaliserConstat(d.constat),
      p_autre_facture_id: d.autre_facture_id ? d.autre_facture_id : null, p_raison: normaliserRaison(d.raison),
    }),
  }),
  annuler_acquittement_point: Object.freeze({
    fonction: 'factures_annuler_acquittement', personne: true, sansQui: true, rendAnnulationAcquittement: true, pasInstalle: MESSAGE_POINTS_ACQUITTES_PAS_INSTALLE,
    cles: Object.freeze({ facture_id: 'uuid', controle: 'controle_acquittable' }), args: (d) => ({ p_facture_id: d.facture_id, p_controle: d.controle }),
  }),
  relier_chantier: Object.freeze({
    fonction: 'relier_facture_chantier', personne: true,
    cles: Object.freeze({ facture_id: 'uuid', chantier_id: 'uuid' }), args: (d) => ({ p_facture_id: d.facture_id, p_chantier_id: d.chantier_id }),
  }),
  // 143 (corriger sans rouvrir) : changer l'agence d'une facture dont l'agence est validée, sans la rouvrir (la décision, le chantier et les affectations ne bougent pas).
  // Une personne seulement (n8n refusé : personne). `ancienne_agence_id` = l'agence que l'appelant a lue juste avant ; absente : refusée ICI (a_change), avant la base.
  // Base sans 143 : « pas encore installé ». Réponse en LISTE BLANCHE (reponseChangementAgence).
  changer_agence: Object.freeze({
    fonction: 'changer_agence_facture', personne: true, rendChangementAgence: true, pasInstalle: MESSAGE_CHANGER_AGENCE_PAS_INSTALLE,
    cles: Object.freeze({ facture_id: 'uuid', ancienne_agence_id: 'uuid?', agence_id: 'uuid' }),
    obligatoires: Object.freeze({ ancienne_agence_id: 'a_change' }),
    args: (d) => ({ p_facture_id: d.facture_id, p_ancienne_agence_vue: d.ancienne_agence_id, p_agence_id: d.agence_id }),
  }),
  // 175 : l'agence choisie (ou la proposition validée) d'une facture qui ne compte pas encore s'enregistre tout de suite ; la facture ne compte pas pour autant (la décision
  // garde ses contrôles). Une personne seulement. `agence_vue` = l'agence que l'appelant a lue (absente : aucune) ; différente en base : a_change. Base sans 175 : « pas encore installé ».
  poser_agence: Object.freeze({
    // 177 : `agence_proposee` (facultatif) = ce que l'écran proposait (un identifiant, ou « aucune »), pour la mémoire et ses compteurs. Base sans 177 : ignoré, l'ancienne fonction.
    fonction: 'poser_agence_facture', personne: true, rendAgencePosee: true, pasInstalle: MESSAGE_POSER_AGENCE_PAS_INSTALLE,
    avecEnPlus: Object.freeze({ fonction: 'poser_agence_facture_proposee', cle: 'agence_proposee', arg: 'p_proposition' }),
    cles: Object.freeze({ facture_id: 'uuid', agence_vue: 'uuid?', agence_id: 'uuid', agence_proposee: 'court?' }),
    args: (d) => ({ p_facture_id: d.facture_id, p_agence_vue: d.agence_vue ?? null, p_agence_id: d.agence_id }),
  }),
  // 175 : remettre « À choisir » l'agence d'une facture qui ne compte pas encore. Une action à part : un `agence_id` oublié dans poser_agence ne vide jamais rien. Même fonction de la
  // base, mêmes droits, mêmes refus. `agence_vue` (obligatoire) = l'agence retirée.
  retirer_agence: Object.freeze({
    fonction: 'poser_agence_facture', personne: true, rendAgencePosee: true, pasInstalle: MESSAGE_POSER_AGENCE_PAS_INSTALLE,
    cles: Object.freeze({ facture_id: 'uuid', agence_vue: 'uuid' }),
    args: (d) => ({ p_facture_id: d.facture_id, p_agence_vue: d.agence_vue, p_agence_id: null }),
  }),
  // A32 (026) : remplacer le chantier d'une facture acceptée déjà reliée, sans la rouvrir (la décision ne bouge pas). Une personne seulement.
  // A66 (034) : `ancien_chantier_id` = le chantier que l'appelant a lu juste avant ; absent ou null : refusé ICI (ancien_chantier_obligatoire), avant la base ;
  // la base refuse (chantier_a_change) si la facture n'est plus sur ce chantier.
  changer_chantier: Object.freeze({
    fonction: 'changer_chantier_facture', personne: true,
    cles: Object.freeze({ facture_id: 'uuid', ancien_chantier_id: 'uuid?', chantier_id: 'uuid' }),
    obligatoires: Object.freeze({ ancien_chantier_id: 'ancien_chantier_obligatoire' }),
    args: (d) => ({ p_facture_id: d.facture_id, p_ancien_chantier_id: d.ancien_chantier_id, p_chantier_id: d.chantier_id }),
  }),
  // 149 (AD2, 22/12/2026) : `code_postal` (facultatif) : avec 149, la fonction creer_agence_avec_code_postal crée l'agence par la MÊME fonction (005) puis pose son code postal
  // SEULEMENT si elle vient d'être créée (la base contrôle les 5 chiffres). Sans 149 (fonction absente du catalogue) ou sans code postal : l'ancien chemin, inchangé.
  creer_agence: Object.freeze({
    fonction: 'creer_agence_et_fournisseur', refusSansCode: 'agence_non_creee',
    avecEnPlus: Object.freeze({ fonction: 'creer_agence_avec_code_postal', cle: 'code_postal', arg: 'p_code_postal' }),
    rend: Object.freeze({ agence_id: Object.freeze(['agence_id', 'uuid']), fournisseur_id: Object.freeze(['entreprise_id', 'uuid']), existait: Object.freeze(['existait', 'booleen']) }),
    cles: Object.freeze({ siret: 'court?', siren: 'court?', nom_fournisseur: 'court?', nom_agence: 'court?', ville: 'court?', code_postal: 'court?' }),
    args: (d) => ({ p_siret: d.siret ?? null, p_siren: d.siren ?? null, p_nom_fournisseur: d.nom_fournisseur ?? null, p_nom_agence: d.nom_agence ?? null, p_ville: d.ville ?? null }),
  }),
  creer_chantier: Object.freeze({
    fonction: 'creer_chantier', rend: 'chantier_id',
    cles: Object.freeze({ nom: 'court', code: 'court?', client: 'court?', adresse: 'adresse?', budget_ht: 'nombre?', statut: 'court?', date_debut: 'date?', date_fin_prevue: 'date?' }),
    args: (d) => ({ p_nom: d.nom, p_code: d.code ?? null, p_client: d.client ?? null, p_adresse: d.adresse ?? null, p_budget_ht: d.budget_ht ?? null, p_statut: d.statut ?? null,
      p_date_debut: d.date_debut ?? null, p_date_fin_prevue: d.date_fin_prevue ?? null }),
  }),
  // A40 : `champsFiges` = les clés de `champs` refusées avant la base (le code ne change jamais).
  modifier_chantier: Object.freeze({
    // reessai (213) : un renommage de la fiche au même moment peut faire un interblocage : rejoué une fois.
    fonction: 'modifier_chantier', reessai: true, cles: Object.freeze({ id: 'uuid', champs: 'champs_libres' }), args: (d) => ({ p_id: d.id, p_champs: d.champs }),
    champsFiges: Object.freeze(['code']),
  }),
  valider_rapprochement: Object.freeze({
    fonction: 'valider_rapprochement', personne: true, cleEtrangere: 'article_introuvable',
    cles: Object.freeze({ article_fournisseur_id: 'uuid', article_reference_id: 'uuid', coefficient: 'coefficient' }),
    args: (d) => ({ p_article_fournisseur_id: d.article_fournisseur_id, p_article_reference_id: d.article_reference_id, p_coefficient: d.coefficient }),
  }),
  refuser_suggestion: Object.freeze({
    fonction: 'refuser_suggestion', personne: true, cles: Object.freeze({ article_fournisseur_id: 'uuid' }), args: (d) => ({ p_article_fournisseur_id: d.article_fournisseur_id }),
  }),
  reprendre_suggestion: Object.freeze({
    fonction: 'reprendre_suggestion', personne: true, cles: Object.freeze({ article_fournisseur_id: 'uuid' }), args: (d) => ({ p_article_fournisseur_id: d.article_fournisseur_id }),
  }),
  dissocier_rapprochement: Object.freeze({
    fonction: 'dissocier_rapprochement', personne: true, cles: Object.freeze({ article_fournisseur_id: 'uuid' }), args: (d) => ({ p_article_fournisseur_id: d.article_fournisseur_id }),
  }),
  // A43 b (029) : défaire TOUT un groupe (tous les articles validés d'une référence) en un seul appel, une seule transaction ; mêmes contrôles que dissocier.
  // article_fournisseur_ids : les articles que la personne a vus ; la base refuse (groupe_a_relire) si les validés ne sont pas exactement ceux-là (relecture Fable).
  defaire_groupe: Object.freeze({
    fonction: 'defaire_groupe', personne: true, cles: Object.freeze({ article_reference_id: 'uuid', article_fournisseur_ids: 'uuids' }),
    args: (d) => ({ p_article_reference_id: d.article_reference_id, p_article_fournisseur_ids: d.article_fournisseur_ids }),
  }),
  // A57 (030) : le retour en arrière juste après un refus recrée la suggestion lue juste avant par l'écran (même article interne, même coefficient,
  // suggérée par l'IA). L'écran envoie ce qu'il a lu ; la base refait tous les contrôles. 040 : un refus retient la PAIRE refusée ; l'annulation
  // archive aussi ce refus.
  annuler_refus_suggestion: Object.freeze({
    fonction: 'annuler_refus_suggestion', personne: true, cleEtrangere: 'article_introuvable',
    cles: Object.freeze({ article_fournisseur_id: 'uuid', article_reference_id: 'uuid', coefficient: 'coefficient' }),
    args: (d) => ({ p_article_fournisseur_id: d.article_fournisseur_id, p_article_reference_id: d.article_reference_id, p_coefficient: d.coefficient }),
  }),
  // 040 : « Oublier ce refus » : la base archive le refus en cours de la paire (article, article de référence) ; l'IA pourra la reproposer.
  // Une personne seulement ; refus_introuvable a déjà sa phrase générale (MESSAGES_GESTES).
  oublier_refus_suggestion: Object.freeze({
    fonction: 'oublier_refus_suggestion', personne: true,
    cles: Object.freeze({ article_fournisseur_id: 'uuid', article_reference_id: 'uuid' }),
    args: (d) => ({ p_article_fournisseur_id: d.article_fournisseur_id, p_article_reference_id: d.article_reference_id }),
  }),
  // A64 (036) : marquer ou démarquer une facture de TEST (elle ne compte dans aucun chiffre). Une personne seulement (écran ou assistant), jamais n8n ; une seule fonction.
  marquer_test_facture: Object.freeze({ fonction: 'marquer_test_facture', personne: true, cles: Object.freeze({ facture_id: 'uuid' }), args: (d) => ({ p_facture_id: d.facture_id, p_test: true }) }),
  demarquer_test_facture: Object.freeze({ fonction: 'marquer_test_facture', personne: true, cles: Object.freeze({ facture_id: 'uuid' }), args: (d) => ({ p_facture_id: d.facture_id, p_test: false }) }),
  // A75 (035) : « Sans équivalent » : un article libre devient un rapprochement validé à lui seul (la base crée ou reprend son article interne, coefficient 1).
  // Une personne seulement ; la base rend l'identifiant de l'article interne.
  marquer_sans_equivalent: Object.freeze({
    fonction: 'marquer_sans_equivalent', personne: true, rend: 'article_reference_id',
    cles: Object.freeze({ article_fournisseur_id: 'uuid' }), args: (d) => ({ p_article_fournisseur_id: d.article_fournisseur_id }),
  }),
  // 090 (SIA, 13/12/2026) : « C'est un article » (la nature d'un article de fournisseur : article, frais ou charge). Une personne seulement (écran ou assistant), jamais n8n. L'écran n'envoie que
  // `article` (il remet l'article dans la liste) ; l'assistant peut aussi poser `frais` ou `charge`. Rien n'est supprimé : la proposition de la règle ou de l'IA reste gardée à côté.
  // 043 (idée 13) : décider d'une hausse de prix. La demande dit ce que la personne a VU (date et prix du dernier achat) : la base refuse si ce n'est plus
  // le prix d'aujourd'hui (prix_change) ; le prix, la date, la référence et le coefficient écrits sont lus dans la base. Une personne seulement.
  decider_hausse: Object.freeze({
    fonction: 'decider_hausse', personne: true, rend: 'decision_id',
    // `negociation_vue` : la négociation (identifiant de sa décision « À négocier ») que la personne avait sous les yeux ; voir negociationOuverteDepuis. Jamais passée à la base.
    cles: Object.freeze({ article_fournisseur_id: 'uuid', decision: 'decision_hausse', date_prix_dernier: 'date', prix_dernier: 'prix', negociation_vue: 'uuid?' }),
    negociationVue: (d) => (d.decision === 'acceptee' ? [d] : []),
    args: (d) => ({ p_article_fournisseur_id: d.article_fournisseur_id, p_decision: d.decision, p_date_prix_vu: d.date_prix_dernier, p_prix_vu: d.prix_dernier }),
  }),
  // 118 (NG1, spec « fiche fournisseur et négociation » §7) : accepter d'un coup 1 à 25 hausses, tout ou rien, en appelant decider_hausse(…, 'acceptee', …) pour chaque article (la règle
  // métier reste écrite une seule fois). Une personne seulement (écran ou assistant), jamais n8n. Un lot peut mêler plusieurs fournisseurs. Un article EN NÉGOCIATION accepté par lot voit sa
  // négociation CLOSE (décision de Jérôme du 18/12/2026, comme l'écran). Les clés sont celles de decider_hausse ; la base reçoit date_prix_vu et prix_vu. Réponse en LISTE BLANCHE (reponseHausses).
  accepter_hausses: Object.freeze({
    fonction: 'accepter_hausses', personne: true, rendHausses: true, pasInstalle: MESSAGE_HAUSSES_PAS_INSTALLE,
    cles: Object.freeze({ hausses: 'hausses' }),
    controle: (d) => {
      if (d.hausses.length === 0) return { statut: 400, code: 'liste_vide', message: MESSAGE_HAUSSES_VIDE };
      if (d.hausses.length > HAUSSES_LOT_MAX) return { statut: 400, code: 'trop_d_articles', message: MESSAGE_HAUSSES_TROP };
      if (new Set(d.hausses.map((x) => x.article_fournisseur_id.toLowerCase())).size !== d.hausses.length) return { statut: 400, code: 'doublon', message: MESSAGE_HAUSSES_DOUBLON };
      return null;
    },
    negociationVue: (d) => d.hausses,
    args: (d) => ({ p_hausses: d.hausses.map((x) => ({ article_fournisseur_id: x.article_fournisseur_id, date_prix_vu: x.date_prix_dernier, prix_vu: x.prix_dernier })) }),
  }),
  // 048 (négociation des hausses) : noter le résultat d'une décision « À négocier » : obtenu (prix plus bas que le prix de la décision, date de fin
  // facultative, jamais passée) ou refusé (sans prix ni date). La base copie les prix d'avant, archive l'ancien résultat (historique gardé) et refuse si la
  // décision a changé entre-temps. Une personne seulement (un geste de la personne qui a négocié), jamais n8n. La note : 20 000 caractères au plus.
  noter_resultat_decision: Object.freeze({
    fonction: 'noter_resultat_decision', personne: true, rend: 'resultat_id',
    cles: Object.freeze({ decision_id: 'uuid', resultat: 'resultat_negociation', prix_obtenu: 'prix?', date_fin: 'date?', note: 'note?', somme_remboursee: 'prix?' }),
    // 052 : la somme remboursée est facultative et n'est passée à la base QUE si elle est donnée : une base sans 052 ne connaît pas cet argument (« argument_inconnu »).
    args: (d) => ({ p_decision_id: d.decision_id, p_resultat: d.resultat, p_prix_obtenu: d.prix_obtenu ?? null, p_date_fin: d.date_fin ?? null, p_note: d.note ?? null,
      ...(d.somme_remboursee === undefined || d.somme_remboursee === null ? {} : { p_somme_remboursee: d.somme_remboursee }) }),
    // 079 (décision de Jérôme du 11/12/2026) : AUCUN refus. La clé `resultat` reste (l'écran envoie « obtenu ») ; « refuse » est refusé ici, sur toutes les voies, avant la base.
    controle: (d) => (d.resultat === 'refuse' ? { statut: 409, code: 'refus_retire', message: MESSAGE_REFUS_RETIRE } : null),
  }),
  // 052 (« À négocier ») : mettre une ligne de facture à négocier. La demande dit le prix facturé que la personne a VU (prix_facture de v_lignes_prix_reference) :
  // la base refuse s'il a changé (prix_change) ou si la ligne n'est plus au-dessus du prix de référence (pas_de_depassement). Marche quel que soit le genre du prix
  // de référence ; un second appel pour le même article rend la ligne déjà ouverte. 155 : jamais depuis une facture rejetée (facture_rejetee), même si une négociation est
  // déjà ouverte (elle reste comme elle est). Une personne seulement, jamais n8n. Rend l'identifiant de la décision.
  mettre_a_negocier_ligne: Object.freeze({
    fonction: 'mettre_a_negocier_ligne', personne: true, rend: 'decision_id', pasInstalle: MESSAGE_A_NEGOCIER_PAS_INSTALLE,
    cles: Object.freeze({ ligne_id: 'uuid', prix_facture: 'prix' }),
    args: (d) => ({ p_ligne_id: d.ligne_id, p_prix_vu: d.prix_facture }),
  }),
  // 156 (machine à calculer les hausses, PR 2a) : PROPOSER la facture, la date, le prix de référence et le coût des hausses avant d'ouvrir une négociation. Lecture seule
  // (transaction « read only »). Une personne seulement (écran ou assistant), jamais n8n. Réponse en LISTE BLANCHE (reponseNegociation).
  suggerer_negociation: Object.freeze({
    fonction: 'suggerer_negociation', personne: true, lectureSeule: true, sansQui: true, rendNegociation: true, pasInstalle: MESSAGE_NEGOCIATION_PAS_INSTALLEE,
    cles: Object.freeze({ article_fournisseur_id: 'uuid', facture_id: 'uuid?', date_reference: 'date?', prix_reference: 'prix?', origine_prix: 'origine_prix?' }),
    args: (d) => ({ p_article_fournisseur_id: d.article_fournisseur_id, ...argsReference(d) }),
  }),
  // 156 : OUVRIR une négociation et régler sa date et son prix de référence, en UNE transaction (un refus n'ouvre rien). Deux formes, jamais les deux : un article (avec la date et
  // le prix du dernier achat VUS, comme decider_hausse) ou une ligne de facture (avec son prix VU, comme mettre_a_negocier_ligne). Déjà ouverte et réglée : rien n'est écrit,
  // `deja_ouverte: true` avec les chiffres en vigueur. `reessai` : un interblocage (40P01) est rejoué UNE fois, dans une transaction neuve.
  ouvrir_negociation: Object.freeze({
    fonction: 'ouvrir_negociation', personne: true, rendNegociation: true, reessai: true, pasInstalle: MESSAGE_NEGOCIATION_PAS_INSTALLEE,
    cles: Object.freeze({ article_fournisseur_id: 'uuid?', date_prix_dernier: 'date?', prix_dernier: 'prix?', ligne_id: 'uuid?', prix_facture: 'prix?',
      facture_id: 'uuid?', date_reference: 'date?', prix_reference: 'prix?', origine_prix: 'origine_prix?' }),
    controle: (d) => {
      const donnes = (cles) => cles.filter((k) => d[k] !== undefined && d[k] !== null).length;
      const article = donnes(['article_fournisseur_id', 'date_prix_dernier', 'prix_dernier']);
      const ligne = donnes(['ligne_id', 'prix_facture']);
      if (!((article === 3 && ligne === 0) || (article === 0 && ligne === 2))) return refusNegociation('demande_incoherente');
      return article === 3 ? referenceObligatoire(d) : null;   // par la ligne : la facture de la ligne sert de repère
    },
    args: (d) => ({ p_article_fournisseur_id: d.article_fournisseur_id ?? null, p_date_prix_vu: d.date_prix_dernier ?? null, p_prix_vu: d.prix_dernier ?? null,
      p_ligne_id: d.ligne_id ?? null, p_prix_facture_vu: d.prix_facture ?? null, ...argsReference(d) }),
  }),
  // 137 : changer la date, la facture ou le prix de référence d'une négociation déjà ouverte (le réglage d'avant est archivé). Même réessai unique.
  regler_reference_negociation: Object.freeze({
    fonction: 'regler_reference_negociation', personne: true, rendNegociation: true, reessai: true, pasInstalle: MESSAGE_NEGOCIATION_PAS_INSTALLEE,
    cles: Object.freeze({ decision_id: 'uuid', facture_id: 'uuid?', date_reference: 'date?', prix_reference: 'prix?', origine_prix: 'origine_prix?' }),
    controle: (d) => referenceObligatoire(d),
    args: (d) => ({ p_decision_id: d.decision_id, ...argsReference(d) }),
  }),
  // 052 : « C'est fait, je l'ai contacté » : la date et la personne sont notées sur la ligne ouverte. Rejouable sans effet. Une personne seulement, jamais n8n.
  noter_contact_decision: Object.freeze({
    fonction: 'noter_contact_decision', personne: true, rend: 'decision_id', pasInstalle: MESSAGE_A_NEGOCIER_PAS_INSTALLE,
    cles: Object.freeze({ decision_id: 'uuid' }),
    args: (d) => ({ p_decision_id: d.decision_id }),
  }),
  // 053 : une NOTE DE SUIVI seule (« e-mail envoyé »), sans résultat : la ligne garde son état (« à négocier » ou « en discussion »), ce n'est pas un contact. La nouvelle note
  // REMPLACE l'ancienne (qui reste dans le journal de la base) ; refusée dès qu'un résultat est noté. Rien n'est envoyé au fournisseur. Une personne seulement, jamais n8n.
  noter_suivi_decision: Object.freeze({
    fonction: 'noter_suivi_decision', personne: true, rend: 'decision_id', pasInstalle: MESSAGE_SUIVI_PAS_INSTALLE,
    cles: Object.freeze({ decision_id: 'uuid', note: 'note' }),
    args: (d) => ({ p_decision_id: d.decision_id, p_note: d.note }),
  }),
  // 051 (négociation des hausses, partie 2) : les trois gestes du prix de référence. La demande dit le prix facturé que la personne a VU (prix_facture de
  // v_lignes_prix_reference, dans l'unité du prix) : la base refuse s'il a changé (prix_change) ou si la ligne n'est plus au-dessus du prix de référence
  // (pas_de_depassement) ; les prix, la quantité et l'écart écrits sont lus dans la base. Une personne seulement, jamais n8n. Rien n'est envoyé au fournisseur.
  // 155 : contester et accepter sont refusés depuis une facture rejetée (facture_rejetee) ; le résultat d'une contestation déjà ouverte se note toujours.
  // Contester : seulement contre un prix NÉGOCIÉ (pas_negocie sinon) ; la facture n'est jamais touchée ; un 2e clic rend la même contestation.
  contester_prix_ligne: Object.freeze({
    fonction: 'contester_prix_ligne', personne: true, rend: 'contestation_id',
    cles: Object.freeze({ ligne_id: 'uuid', prix_facture: 'prix' }),
    args: (d) => ({ p_ligne_id: d.ligne_id, p_prix_vu: d.prix_facture }),
  }),
  // Le résultat d'une contestation : avoir_obtenu (montant obligatoire, plus grand que 0 ; plus grand que l'écart : accepté, l'écran prévient) ou refuse (sans
  // montant). Un nouveau résultat archive l'ancien (historique gardé). Le prix négocié n'est pas touché. La note : 20 000 caractères au plus.
  noter_resultat_contestation: Object.freeze({
    fonction: 'noter_resultat_contestation', personne: true, rend: 'resultat_id',
    cles: Object.freeze({ contestation_id: 'uuid', resultat: 'resultat_contestation', montant_obtenu: 'prix?', note: 'note?' }),
    args: (d) => ({ p_contestation_id: d.contestation_id, p_resultat: d.resultat, p_montant_obtenu: d.montant_obtenu ?? null, p_note: d.note ?? null }),
  }),
  // « Accepter le nouveau prix » : une nouvelle décision « Acceptée » au prix facturé remplace la décision en cours (prix négocié ou accepté dépassé).
  accepter_prix_ligne: Object.freeze({
    fonction: 'accepter_prix_ligne', personne: true, rend: 'decision_id',
    cles: Object.freeze({ ligne_id: 'uuid', prix_facture: 'prix' }),
    args: (d) => ({ p_ligne_id: d.ligne_id, p_prix_vu: d.prix_facture }),
  }),
  // 044 (plan C8) : la période des Achats (12 ou 24 mois), réglée depuis l'écran Réglages par un compte de la maison. `ecranSeulement` : toute autre voie
  // (n8n, assistants) est refusée AVANT la base ; la base refait le contrôle (app.par_ou = 'ecran'). Rien de rendu : l'écran relit v_reglages_achats.
  regler_periode_achats: Object.freeze({
    fonction: 'regler_periode_achats', personne: true, ecranSeulement: true,
    cles: Object.freeze({ periode_mois: 'periode' }), args: (d) => ({ p_mois: d.periode_mois }),
  }),
  // 138 (A1a) : l'interrupteur `controles_factures_source` (ecran par défaut ; statut). Écran seulement ET compte du titulaire seul (contrôlé ICI avant la base). Rien de rendu.
  // Endormi : rien ne lit encore cet interrupteur dans la liste (A2).
  regler_controles_factures_source: Object.freeze({
    fonction: 'regler_controles_factures_source', personne: true, ecranSeulement: true,
    cles: Object.freeze({ source: 'source_controles' }), args: (d) => ({ p_source: d.source }),
  }),
  // 187 (rentabilité d'un chantier) : changer le vendu HT (une personne, à l'écran ; la base refait tout : mode relié, chantier archivé, montant). `refusValeur` : une valeur mal
  // formée a son propre code et sa phrase (DETAILS_PAR_ACTION), avant la base. La réponse dit aussi `inchange: true` quand le montant est déjà celui-là. Pas ouvert à l'assistant.
  changer_vendu_chantier: Object.freeze({
    fonction: 'changer_vendu_chantier', personne: true, rendVendu: true, pasInstalle: MESSAGE_RENTABILITE_PAS_INSTALLEE,
    cles: Object.freeze({ chantier_id: 'uuid', montant_ht: 'montant_vendu' }), refusValeur: Object.freeze({ montant_ht: 'vendu_invalide' }),
    args: (d) => ({ p_chantier: d.chantier_id, p_montant_ht: d.montant_ht }),
  }),
  // 187 : le mode de la rentabilité (autonome | relie). Écran seulement ET compte de l'administrateur de l'appli seul (contrôlé ICI avant la base). Une ligne de plus, jamais effacée.
  regler_mode_rentabilite: Object.freeze({
    fonction: 'regler_mode_rentabilite', personne: true, ecranSeulement: true, messageEcran: MESSAGE_MODE_RENTABILITE_RESERVE, rendVendu: true, pasInstalle: MESSAGE_RENTABILITE_PAS_INSTALLEE,
    cles: Object.freeze({ mode: 'mode_rentabilite', depuis_le: 'date' }), refusValeur: Object.freeze({ mode: 'mode_inconnu', depuis_le: 'date_mode_obligatoire' }),
    args: (d) => ({ p_mode: d.mode, p_depuis_le: d.depuis_le }),
  }),
  // 208 (mode autonome) : poser le taux horaire d'un salarié, enregistrer les heures d'une semaine. Une personne, à l'écran SEULEMENT (donnée sensible : ni assistant, ni n8n,
  // ni robot ; la base le refait). Ni nom, ni taux, ni coût au journal du serveur. La base contrôle tout : mode, chantier, personne, taux, 24 h par jour.
  poser_taux_personne: Object.freeze({
    fonction: 'poser_taux_personne', personne: true, ecranSeulement: true, messageEcran: MESSAGE_HEURES_PAR_ECRAN, rendVendu: true, pasInstalle: MESSAGE_HEURES_PAS_INSTALLEES,
    cles: Object.freeze({ personne_id: 'uuid', taux_ht: 'taux_horaire' }), refusValeur: Object.freeze({ taux_ht: 'taux_invalide' }),
    args: (d) => ({ p_personne: d.personne_id, p_taux_ht: d.taux_ht }),
  }),
  enregistrer_heures_semaine: Object.freeze({
    fonction: 'enregistrer_heures_semaine', personne: true, ecranSeulement: true, messageEcran: MESSAGE_HEURES_PAR_ECRAN, rendHeures: true, pasInstalle: MESSAGE_HEURES_PAS_INSTALLEES,
    cles: Object.freeze({ lundi: 'date', cases: 'cases_heures' }), refusValeur: Object.freeze({ lundi: 'semaine_invalide' }),
    controle: (d) => (d.cases.every((c) => c.heures >= 0 && c.heures <= 24 && Number.isInteger(c.heures * 4)) ? null
      : { statut: REFUS_HEURES.heures_invalides[0], code: 'heures_invalides', message: REFUS_HEURES.heures_invalides[1] }),
    args: (d) => ({ p_lundi: d.lundi, p_cases: d.cases.map((c) => ({ ...c })) }),
  }),
  // 093 (A2-2, 15/12/2026) : « Je reconnais ce nouvel IBAN » et son retrait. Écran SEULEMENT (`ecranSeulement` : n8n, assistants, robots refusés AVANT la base ; la base le refait :
  // app.par_ou = 'ecran' et la personne de la session). Aucun IBAN ni SIREN dans la demande (une clé inconnue du corps est refusée, 400 demande_invalide) : l'étape `preparer`
  // (ibans-reconnus.js) lit la facture, vérifie que l'IBAN est complet (clé modulo 97 comprise) et calcule la clé du fournisseur dans la MÊME transaction ; la base relit l'IBAN
  // elle-même. Pas d'outil MCP en V1 (décision prise seul : un texte piégé lu sur un document ne doit pas pouvoir reconnaître un IBAN). Base sans 093 : « pas encore installés ».
  reconnaitre_iban: Object.freeze({
    fonction: 'reconnaitre_iban', personne: true, ecranSeulement: true, messageEcran: MESSAGE_IBAN_PAR_ECRAN, pasInstalle: MESSAGE_IBANS_RECONNUS_PAS_INSTALLES,
    cles: Object.freeze({ facture_id: 'uuid' }), preparer: preparerReconnaissance,
    rend: Object.freeze({ iban_reconnu_id: ['id', 'uuid'], deja_reconnu: ['deja_reconnu', 'booleen'] }),
    args: (d, { retirer, ...prepare }) => ({ p_facture_id: d.facture_id, ...prepare }), // `retirer` (I1 de la PR 1143) : joué avant, par la boucle de la transaction
  }),
  retirer_iban_reconnu: Object.freeze({
    fonction: 'retirer_iban_reconnu', personne: true, ecranSeulement: true, messageEcran: MESSAGE_IBAN_PAR_ECRAN, pasInstalle: MESSAGE_IBANS_RECONNUS_PAS_INSTALLES,
    cles: Object.freeze({ id: 'uuid' }), rend: 'iban_reconnu_id', args: (d) => ({ p_id: d.id }),
  }),
  // 136 (AF5a, 20/12/2026) : « Supprimer » une écriture de chantier retenue (Réglages › Achats › « Noms de chantiers lus ») : la base l'archive. Une personne seulement, jamais n8n.
  // Retenir une écriture n'est PAS une action : c'est la base qui la retient quand affecter_facture pose le chantier d'un bon (même porte pour l'écran et l'assistant).
  retirer_nom_chantier_lu: Object.freeze({
    fonction: 'retirer_nom_chantier_lu', personne: true, sansQui: true, rend: 'nom_chantier_lu_id', pasInstalle: MESSAGE_NOMS_CHANTIERS_PAS_INSTALLES,
    cles: Object.freeze({ id: 'uuid' }), args: (d) => ({ p_id: d.id }),
  }),
  // 177 (23/12/2026) : l'étoile d'un lien « texte lu → choix » (automatique, je valide moi-même, sans IA ; « automatique » refusé par une base sans 178). Écran seulement,
  // tout compte de l'espace : une seule étoile par lien, partagée (décision du propriétaire du 23/12/2026). `mode_vu` : le réglage affiché ; différent en base : a_change.
  regler_mode_choix_ia: Object.freeze({
    fonction: 'regler_mode_choix_ia', personne: true, ecranSeulement: true, messageEcran: MESSAGE_LIEN_IA_PAR_ECRAN, sansQui: true, rend: 'lien_id', pasInstalle: MESSAGE_LIENS_IA_PAS_INSTALLES,
    cles: Object.freeze({ id: 'uuid', mode: 'court', mode_vu: 'court' }), args: (d) => ({ p_id: d.id, p_mode: d.mode, p_mode_vu: d.mode_vu }),
  }),
  // 220 (26/12/2026) : « Qui est-ce ? » : les personnes des heures. Réservées au module « rentabilite » (allumé ; titulaire s'il est réservé), contrôlé ICI par l'identité à chaque appel
  // (`heuresReservees`). Le geste : écran seulement (absent de l'assistant). Les deux lectures ne passent que par ces actions, jamais par une lecture directe.
  dire_personne_lue: Object.freeze({
    fonction: 'dire_personne_lue', heuresReservees: true, personne: true, ecranSeulement: true, messageEcran: MESSAGE_LIEN_IA_PAR_ECRAN, sansQui: true, rend: 'lien_id', pasInstalle: MESSAGE_PERSONNES_PAS_INSTALLEES,
    cles: Object.freeze({ facture_id: 'uuid', endroit: 'court', source: 'court', ref: 'court', lien_vu: 'uuid?' }),
    args: (d) => ({ p_facture_id: d.facture_id, p_endroit: d.endroit, p_source: d.source, p_ref: d.ref, p_lien_vu: d.lien_vu ?? null }),
  }),
  personnes_lues_facture: Object.freeze({ lecturePersonnes: 'facture', heuresReservees: true, personne: true, lectureSeule: true, cles: Object.freeze({ facture_id: 'uuid' }) }),
  personnes_lues_retenues: Object.freeze({ lecturePersonnes: 'retenues', heuresReservees: true, personne: true, ecranSeulement: true, lectureSeule: true, messageEcran: MESSAGE_LIEN_IA_PAR_ECRAN, cles: Object.freeze({}) }),
  // 181 (23/12/2026) : l'étape « Comptes » : choisir le compte de toute la facture ou d'une ligne, l'étoile d'un lien du carnet, retirer un lien du carnet. Une personne, à l'écran seulement (pas encore
  // l'assistant, jamais n8n) ; la base refait tout. L'étoile est partagée : tout compte qui écrit peut la changer (décision du propriétaire du 23/12/2026).
  affecter_compte: Object.freeze({
    fonction: 'affecter_compte', personne: true, ecranSeulement: true, messageEcran: MESSAGE_COMPTES_PAR_ECRAN, rendAffectation: true, pasInstalle: MESSAGE_COMPTES_PAS_INSTALLES,
    cles: Object.freeze({ facture_id: 'uuid', niveau: 'court', ligne_id: 'uuid?', reponse: 'court', compte_id: 'uuid?', ordre_vu: 'entier_positif?' }),
    args: (d) => ({ p_facture_id: d.facture_id, p_niveau: d.niveau, p_ligne_id: d.ligne_id ?? null, p_reponse: d.reponse, p_compte_id: d.compte_id ?? null, p_ordre_vu: d.ordre_vu ?? null }),
  }),
  regler_mode_compte: Object.freeze({
    fonction: 'regler_mode_compte', personne: true, ecranSeulement: true, messageEcran: MESSAGE_COMPTES_PAR_ECRAN, sansQui: true, rend: 'lien_id', pasInstalle: MESSAGE_COMPTES_PAS_INSTALLES,
    cles: Object.freeze({ id: 'uuid', mode: 'court', mode_vu: 'court' }), args: (d) => ({ p_id: d.id, p_mode: d.mode, p_mode_vu: d.mode_vu }),
  }),
  supprimer_lien_compte: Object.freeze({
    fonction: 'supprimer_lien_compte', personne: true, ecranSeulement: true, messageEcran: MESSAGE_COMPTES_PAR_ECRAN, sansQui: true, rend: 'lien_id', pasInstalle: MESSAGE_COMPTES_PAS_INSTALLES,
    cles: Object.freeze({ id: 'uuid' }), args: (d) => ({ p_id: d.id }),
  }),
  // 190 (24/12/2026) : la mémoire des catégories : l'étoile d'un article, retirer un lien. Une personne, à l'écran seulement. CHOISIR une catégorie reste affecter_facture (elle retient l'habitude).
  regler_mode_categorie: Object.freeze({
    fonction: 'regler_mode_categorie', personne: true, ecranSeulement: true, messageEcran: MESSAGE_CATEGORIES_PAR_ECRAN, sansQui: true, rend: 'lien_id', pasInstalle: MESSAGE_CATEGORIES_PAS_INSTALLEES,
    cles: Object.freeze({ id: 'uuid', mode: 'court', mode_vu: 'court' }), args: (d) => ({ p_id: d.id, p_mode: d.mode, p_mode_vu: d.mode_vu }),
  }),
  supprimer_lien_categorie: Object.freeze({
    fonction: 'supprimer_lien_categorie', personne: true, ecranSeulement: true, messageEcran: MESSAGE_CATEGORIES_PAR_ECRAN, sansQui: true, rend: 'lien_id', pasInstalle: MESSAGE_CATEGORIES_PAS_INSTALLEES,
    cles: Object.freeze({ id: 'uuid' }), args: (d) => ({ p_id: d.id }),
  }),
  // 225 : la mémoire de « Aucun BL » : l'étoile d'un article, retirer un lien. Une personne, à l'écran seulement. CHOISIR « Aucun BL » reste choisir_bl (la base retient l'habitude).
  regler_mode_pas_de_bl: Object.freeze({
    fonction: 'regler_mode_pas_de_bl', personne: true, ecranSeulement: true, messageEcran: MESSAGE_PAS_DE_BL_PAR_ECRAN, sansQui: true, rend: 'lien_id', pasInstalle: MESSAGE_PAS_DE_BL_PAS_INSTALLE,
    cles: Object.freeze({ id: 'uuid', mode: 'court', mode_vu: 'court' }), args: (d) => ({ p_id: d.id, p_mode: d.mode, p_mode_vu: d.mode_vu }),
  }),
  supprimer_lien_pas_de_bl: Object.freeze({
    fonction: 'supprimer_lien_pas_de_bl', personne: true, ecranSeulement: true, messageEcran: MESSAGE_PAS_DE_BL_PAR_ECRAN, sansQui: true, rend: 'lien_id', pasInstalle: MESSAGE_PAS_DE_BL_PAS_INSTALLE,
    cles: Object.freeze({ id: 'uuid' }), args: (d) => ({ p_id: d.id }),
  }),
  // 100 (AF1, 15/12/2026) : affecter une facture (« Où ? » et « Quoi ? » sur toute la facture, un bon de livraison ou une ligne). Une personne seulement (écran ou assistant),
  // jamais n8n (refusé ICI avant la base ; la base le refait). La base contrôle tout (endroit, chantiers, partage, « a changé ») ; la porte ne vérifie que la forme.
  // Base sans 100 : la fonction repère affectation_achats() est cherchée par to_regprocedure (jamais par le catalogue de la porte) : absente, « pas encore installée ».
  // Réponse en LISTE BLANCHE (reponseAffectation). Outils d'assistant depuis AF6 (18/12/2026) : lire_affectation_facture_achat, affecter_lignes_facture_achat (voies assistant, jamais n8n).
  affecter_facture: Object.freeze({
    fonction: 'affecter_facture', personne: true, rendAffectation: true, pasInstalle: MESSAGE_AFFECTATION_PAS_INSTALLEE,
    repere: 'select to_regprocedure(\'public.affectation_achats()\') is not null as ok',
    cles: Object.freeze({
      facture_id: 'uuid', question: 'question_affectation', niveau: 'niveau_affectation', bon_numero: 'court?', ligne_id: 'uuid?', ligne_position: 'entier_positif?',
      reponse: 'reponse_affectation', chantier_id: 'uuid?', categorie: 'court?', parts: 'parts?', ordre_vu: 'entier_positif?', chantier_id_vu: 'uuid?',
    }),
    args: (d) => ({
      p_facture_id: d.facture_id, p_question: d.question, p_niveau: d.niveau, p_bon_numero: d.bon_numero ?? null, p_ligne_id: d.ligne_id ?? null,
      p_ligne_position: d.ligne_position ?? null, p_reponse: d.reponse, p_chantier_id: d.chantier_id ?? null, p_categorie: d.categorie ?? null,
      p_parts: Array.isArray(d.parts) ? d.parts.map((x) => ({ ...x })) : null, p_ordre_vu: d.ordre_vu ?? null, p_chantier_id_vu: d.chantier_id_vu ?? null,
    }),
  }),
  // 245 : la tâche d'une facture (toute la facture, un bon, une ligne). Une personne (écran ou assistant), jamais n8n ; la base contrôle que la tâche est du chantier.
  affecter_tache: Object.freeze({
    fonction: 'affecter_tache', personne: true, rendTache: true, pasInstalle: MESSAGE_TACHE_PAS_INSTALLEE,
    repere: 'select to_regprocedure(\'public.affectation_chantier_de(uuid, text, text, uuid)\') is not null as ok',
    cles: Object.freeze({ facture_id: 'uuid', niveau: 'niveau_affectation', bon_numero: 'court?', ligne_id: 'uuid?', ligne_position: 'entier_positif?', reponse: 'reponse_tache', tache_ref: 'court?', ordre_vu: 'entier_positif?' }),
    args: (d) => ({ p_facture_id: d.facture_id, p_niveau: d.niveau, p_bon_numero: d.bon_numero ?? null, p_ligne_id: d.ligne_id ?? null, p_ligne_position: d.ligne_position ?? null,
      p_reponse: d.reponse, p_tache_ref: d.tache_ref ?? null, p_ordre_vu: d.ordre_vu ?? null }),
  }),
  // 157 : le rapprochement des BL scannés et des bons cités. Une personne seulement (écran ou assistant), jamais n8n ; qui vient du jeton (la base lit la personne de la séance).
  // `ordre_vu` = le dernier geste lu juste avant (absent : aucun geste) ; `numero_bl_vu` = le numéro du BL affiché. `force` lève une mise en garde (fournisseur, date), jamais un
  // numéro différent. La règle est dans la base ; aucun écran ni outil d'assistant ne les appelle encore. Réponse en LISTE BLANCHE (reponseLienBl).
  valider_lien_bl: Object.freeze({
    ...COMMUN_LIENS_BL, fonction: 'valider_lien_bl', cles: Object.freeze({ ...CLES_PAIRE_BL, numero_bl_vu: 'court?', force: 'booleen?' }),
    args: (d) => ({ ...argsPaireBl(d), p_numero_bl_vu: d.numero_bl_vu ?? null, p_force: d.force === true }),
  }),
  refuser_lien_bl: Object.freeze({ ...COMMUN_LIENS_BL, fonction: 'refuser_lien_bl', cles: CLES_PAIRE_BL, args: argsPaireBl }),
  reprendre_lien_bl: Object.freeze({ ...COMMUN_LIENS_BL, fonction: 'reprendre_lien_bl', cles: CLES_PAIRE_BL, args: argsPaireBl }),
  defaire_lien_bl: Object.freeze({ ...COMMUN_LIENS_BL, fonction: 'defaire_lien_bl', cles: CLES_PAIRE_BL, args: argsPaireBl }),
  // Le numéro (et le fournisseur) d'un BL, à la main ; `remettre` rend la lecture de l'IA. Un champ absent ne change pas.
  corriger_numero_bl: Object.freeze({
    ...COMMUN_LIENS_BL, fonction: 'corriger_numero_bl',
    cles: Object.freeze({ bl_recu_id: 'uuid', numero: 'court?', fournisseur: 'court?', ordre_vu: 'entier_positif?', remettre: 'booleen?' }),
    args: (d) => ({ p_bl_recu_id: d.bl_recu_id, p_numero: d.numero ?? null, p_fournisseur: d.fournisseur ?? null, p_ordre_vu: d.ordre_vu ?? null, p_remettre: d.remettre === true }),
  }),
  // 242 : les bons en double. La règle est dans la base ; réponse : resultat et ordre.
  rejeter_bl: Object.freeze({
    ...COMMUN_REJET_BL, fonction: 'rejeter_bl', cles: Object.freeze({ bl_recu_id: 'uuid', motif: 'court', original_id: 'uuid', ordre_vu: 'entier_positif?' }),
    args: (d) => ({ p_bl_recu_id: d.bl_recu_id, p_motif: d.motif, p_original_id: d.original_id, p_ordre_vu: d.ordre_vu ?? null }),
  }),
  annuler_rejet_bl: Object.freeze({
    ...COMMUN_REJET_BL, fonction: 'annuler_rejet_bl', cles: Object.freeze({ bl_recu_id: 'uuid', ordre_vu: 'entier_positif?' }),
    args: (d) => ({ p_bl_recu_id: d.bl_recu_id, p_ordre_vu: d.ordre_vu ?? null }),
  }),
  // 246 : la fiche d'un bon. `remettre` rend la valeur lue (ou saisie) d'origine.
  corriger_bon: Object.freeze({
    ...COMMUN_FICHE_BL, fonction: 'corriger_bon',
    cles: Object.freeze({ bl_recu_id: 'uuid', champ: 'court', valeur: 'court?', ordre_vu: 'entier_positif?', remettre: 'booleen?' }),
    args: (d) => ({ p_bl_recu_id: d.bl_recu_id, p_champ: d.champ, p_valeur: d.valeur ?? null, p_ordre_vu: d.ordre_vu ?? null, p_remettre: d.remettre === true }),
  }),
  // 222 : le choix « BL » d'une ligne (ou d'un bon entier). Une personne seulement (écran ou assistant), jamais n8n. La règle est dans la base ; réponse : resultat et ordre.
  choisir_bl: Object.freeze({
    ...COMMUN_CHOIX_BL, fonction: 'choisir_bl',
    cles: Object.freeze({ facture_id: 'uuid', endroit: 'court', ligne_id: 'uuid?', choix: 'court', bon_numero: 'court?', ordre_vu: 'entier_positif?' }),
    args: (d) => ({ p_facture_id: d.facture_id, p_endroit: d.endroit, p_ligne_id: d.ligne_id ?? null, p_choix: d.choix, p_bon_numero: d.bon_numero ?? null, p_ordre_vu: d.ordre_vu ?? null }),
  }),
  choisir_bl_bon: Object.freeze({
    ...COMMUN_CHOIX_BL, fonction: 'choisir_bl_bon',
    cles: Object.freeze({ facture_id: 'uuid', bon_numero: 'court', choix: 'court', nouveau_numero: 'court?', ordre_vu: 'entier_positif?' }),
    args: (d) => ({ p_facture_id: d.facture_id, p_bon_numero: d.bon_numero, p_choix: d.choix, p_nouveau_numero: d.nouveau_numero ?? null, p_ordre_vu: d.ordre_vu ?? null }),
  }),
  // 074 et 075 (M16) : corriger ce qui a été lu. Voies, formes et réponses : base/achats-correction.js.
  ...DEFINITIONS_CORRECTION,
  // 078 (fiche fournisseur, N1) : plusieurs contacts par fournisseur (nom, téléphone, e-mail ; un « principal »). Une personne seulement (écran ou assistant), jamais n8n.
  // La base range les valeurs, refuse les doublons et tient le principal ; chaque fonction rend l'identifiant du contact. Base sans 078 : « pas encore installés ».
  // 234 (E5a, 27/12/2026) : `etablissement_id` (facultatif) = l'agence du contact, une agence du même fournisseur (la base contrôle, suit une fusion, refuse une agence désactivée).
  // À l'ajout : avec une agence, la fonction au nom neuf de 234 (elle ajoute par la fonction de 078 puis pose l'agence, dans la même transaction) ; sans agence, la fonction de 078,
  // comme avant. À la modification : une clé de plus dans `champs` (un identifiant ; null ou '' retire l'agence). Base sans 234 et agence demandée : « pas encore installée »
  // (`agenceContact`, refus AVANT la fonction : l'agence n'est jamais ignorée en silence) ; sans agence, rien ne change sur une base sans 234.
  ajouter_contact_fournisseur: Object.freeze({
    fonction: 'ajouter_contact_fournisseur', personne: true, rend: 'contact_id', pasInstalle: MESSAGE_CONTACTS_PAS_INSTALLES,
    cles: Object.freeze({ fournisseur_id: 'uuid', nom: 'court?', telephone: 'court?', email: 'adresse?', principal: 'booleen?', etablissement_id: 'uuid?' }),
    args: (d) => ({ p_fournisseur_id: d.fournisseur_id, p_nom: d.nom ?? null, p_telephone: d.telephone ?? null, p_email: d.email ?? null, p_principal: d.principal === true }),
    avecEnPlus: Object.freeze({ fonction: FONCTION_CONTACT_AVEC_AGENCE, cle: 'etablissement_id', arg: 'p_etablissement_id' }),
    agenceContact: (d) => typeof d.etablissement_id === 'string',
  }),
  modifier_contact_fournisseur: Object.freeze({
    fonction: 'modifier_contact_fournisseur', personne: true, rend: 'contact_id', pasInstalle: MESSAGE_CONTACTS_PAS_INSTALLES,
    cles: Object.freeze({ id: 'uuid', champs: 'champs_contact' }), args: (d) => ({ p_id: d.id, p_champs: d.champs }),
    agenceContact: (d) => objetSimple(d.champs) && Object.hasOwn(d.champs, 'etablissement_id'),
  }),
  retirer_contact_fournisseur: Object.freeze({
    fonction: 'retirer_contact_fournisseur', personne: true, rend: 'contact_id', pasInstalle: MESSAGE_CONTACTS_PAS_INSTALLES,
    cles: Object.freeze({ id: 'uuid' }), args: (d) => ({ p_id: d.id }),
  }),
  remettre_contact_fournisseur: Object.freeze({
    fonction: 'remettre_contact_fournisseur', personne: true, rend: 'contact_id', pasInstalle: MESSAGE_CONTACTS_PAS_INSTALLES,
    cles: Object.freeze({ id: 'uuid' }), args: (d) => ({ p_id: d.id }),
  }),
  // 079 (N2, 11/12/2026) : « noter un appel » pour tout un fournisseur : UNE note recopiée sur chaque négociation ouverte, un prix facultatif par article (il ferme la
  // négociation de cet article, même plus cher que le dernier payé : jamais refusé pour cela). L'identifiant d'appel est fait par la BASE. Une personne seulement, jamais n8n.
  // Ni note ni prix : refus 400 avant la base. Réponse en LISTE BLANCHE (reponseAppel).
  noter_appel_fournisseur: Object.freeze({
    fonction: 'noter_appel_fournisseur', personne: true, rendAppel: true, pasInstalle: MESSAGE_APPEL_PAS_INSTALLE,
    cles: Object.freeze({ fournisseur_id: 'uuid', note: 'note?', prix: 'prix_articles?' }),
    controle: (d) => ((typeof d.note !== 'string' || !d.note.trim()) && !(Array.isArray(d.prix) && d.prix.length)
      ? { statut: 400, code: 'appel_vide', message: MESSAGE_APPEL_VIDE } : null),
    args: (d) => ({ p_fournisseur_id: d.fournisseur_id, p_note: typeof d.note === 'string' ? d.note : null,
      p_prix: Array.isArray(d.prix) ? d.prix.map((x) => ({ decision_id: x.decision_id, prix: x.prix })) : null }),
  }),
  // 079 : « message copié » : le contact de plusieurs articles d'un coup, sous un même identifiant d'appel (rendu ; vide si rien n'a été écrit : double clic du même jour).
  noter_contacts_groupes: Object.freeze({
    fonction: 'noter_contacts_groupes', personne: true, rend: 'appel_id', pasInstalle: MESSAGE_APPEL_PAS_INSTALLE,
    cles: Object.freeze({ decision_ids: 'uuids' }),
    args: (d) => ({ p_decision_ids: d.decision_ids }),
  }),
  // 079 : « Annuler » le dernier contact (même personne, même jour, rien noté depuis), pour les articles donnés. Rien de rendu. Avec `appel_id` (celui rendu par
  // noter_contacts_groupes, relecture M1) : seuls les contacts de CET appel sont annulés, les autres articles sont sautés (le contact du matin reste) ; sans lui : tout ou rien.
  annuler_contacts_groupes: Object.freeze({
    fonction: 'annuler_contacts_groupes', personne: true, pasInstalle: MESSAGE_APPEL_PAS_INSTALLE,
    cles: Object.freeze({ decision_ids: 'uuids', appel_id: 'uuid?' }),
    args: (d) => ({ p_decision_ids: d.decision_ids, ...(d.appel_id ? { p_appel_id: d.appel_id } : {}) }),
  }),
});
/** 044 : les périodes possibles des Achats, en mois (liste fermée de la base, liste_periodes_mois()). */
export const PERIODES_ACHATS = Object.freeze([12, 24]);
/** 043 : les décisions possibles sur une hausse (liste fermée de la base, liste_decisions_hausse()). */
// « changer_fournisseur » retiré à la demande de Jérôme (30/11/2026 : on gère des achats, pas des commandes) : la porte ne l'accepte plus en écriture ;
// la base garde la valeur (aucune migration), une ancienne décision de ce type se lit toujours.
export const DECISIONS_HAUSSE = Object.freeze(['acceptee', 'a_negocier']);
/** 090 (SIA, 13/12/2026) : la nature qu'une personne donne à un article de fournisseur : un vrai article, ou un frais, ou une charge (la base la garde à côté de la proposition de la règle ou de l'IA). */
/** 048 : les résultats possibles d'une négociation (liste fermée de la base, liste_resultats_decision()). */
export const RESULTATS_NEGOCIATION = Object.freeze(['obtenu', 'refuse']);
/** 051 : les résultats possibles d'une contestation (liste fermée de la base, liste_resultats_contestation()). */
export const RESULTATS_CONTESTATION = Object.freeze(['avoir_obtenu', 'refuse']);
/** 048 : la note d'un résultat, 20 000 caractères au plus (la base n'a pas de plafond ; la porte en met un). */
export const NOTE_MAX = 20_000;
/** `champs` (modifier_fournisseur, modifier_agence) : un objet simple, 1 à 5 clés, valeurs texte (300 caractères au plus) ou null ; A41 : `essai` est un booléen (vrai ou faux, rien d'autre).
 *  211 : `sous_traitant` est un booléen aussi. La base refait le contrôle (champs permis, longueurs). */
const champsPermis = (v) => objetSimple(v) && Object.keys(v).length >= 1 && Object.keys(v).length <= 5
  && Object.entries(v).every(([k, x]) => /^[a-z][a-z_]{0,39}$/.test(k) && (k === 'essai' || k === 'sous_traitant' ? typeof x === 'boolean' : (x === null || (typeof x === 'string' && x.length <= 300))));
/** 078 : `champs` de modifier_contact_fournisseur : un objet simple, 1 à 5 clés parmi nom, telephone, email (texte de 300 caractères au plus, ou null), principal (true
 *  seulement : on désigne un autre principal, on ne retire pas le principal) et, 234, etablissement_id (l'identifiant d'une agence ; null ou '' : l'agence est retirée).
 *  La base refait le contrôle (formats, doublons, agence du même fournisseur). */
const CHAMPS_CONTACT = Object.freeze(['nom', 'telephone', 'email', 'principal', 'etablissement_id']);
const champContactPermis = (k, x) => {
  if (k === 'principal') return x === true;
  if (k === 'etablissement_id') return x === null || x === '' || (typeof x === 'string' && UUID.test(x));
  return x === null || (typeof x === 'string' && x.length <= 300);
};
const champsContactPermis = (v) => objetSimple(v) && Object.keys(v).length >= 1 && Object.keys(v).length <= CHAMPS_CONTACT.length
  && Object.entries(v).every(([k, x]) => CHAMPS_CONTACT.includes(k) && champContactPermis(k, x));
/** A41 : la demande touche-t-elle la case « fournisseur d'essai » ? */
const toucheEssai = (action, d) => action === 'modifier_fournisseur' && objetSimple(d.champs) && Object.hasOwn(d.champs, 'essai');
/** 110 (spec 13, 16/12/2026) : la demande touche-t-elle « ce que vend le fournisseur » ? Un geste de personne : refusé à n8n avant la base (le reste de modifier_fournisseur,
 *  nom et e-mail, reste ouvert à n8n : on ne pose PAS `personne: true` sur toute l'action). Le cadenas fournisseurs_vend_garde de 090 refuse aussi dans la base. */
const toucheVend = (action, d) => action === 'modifier_fournisseur' && objetSimple(d.champs) && Object.hasOwn(d.champs, 'vend');
/** 211 : cocher « sous-traitant » est un geste de personne aussi (refusé à n8n avant la base ; la base le refuse de son côté). */
const toucheSousTraitant = (action, d) => action === 'modifier_fournisseur' && objetSimple(d.champs) && Object.hasOwn(d.champs, 'sous_traitant');
/** 213 : poser la fiche du client ou son contact est un geste de personne (le répertoire est fermé à n8n). */
const CLES_FICHE_CLIENT = Object.freeze(['organisation_id', 'personne_id', 'contact_personne_id']);
const toucheFicheClient = (action, d) => action === 'modifier_chantier' && objetSimple(d.champs) && CLES_FICHE_CLIENT.some((c) => Object.hasOwn(d.champs, c));
/** `champs` de modifier_chantier (A1) : un objet simple, 1 à 10 clés, valeurs texte (500 caractères au plus), nombre fini, booléen ou null. La base dit quels champs sont permis. */
const champsLibres = (v) => objetSimple(v) && Object.keys(v).length >= 1 && Object.keys(v).length <= 10
  && Object.entries(v).every(([k, x]) => /^[a-z][a-z_]{0,39}$/.test(k)
    && (x === null || typeof x === 'boolean' || (typeof x === 'number' && Number.isFinite(x)) || (typeof x === 'string' && x.length <= 500)));
/** Une date AAAA-MM-JJ qui existe (le 31/02 est refusé). */
export const dateExiste = (v) => {
  if (typeof v !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(v)) return false;
  const d = new Date(`${v}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === v;
};
const valeurPermise = (sorte, v) => {
  if (sorte === 'uuid') return typeof v === 'string' && UUID.test(v);
  // A43 b : une liste de 1 à 200 identifiants (uuid), sans doublon.
  if (sorte === 'uuids') return Array.isArray(v) && v.length >= 1 && v.length <= 200 && v.every((x) => typeof x === 'string' && UUID.test(x)) && new Set(v.map((x) => x.toLowerCase())).size === v.length;
  if (sorte === 'uuid?') return v === undefined || v === null || (typeof v === 'string' && UUID.test(v));
  if (sorte === 'iban') return typeof v === 'string' && v.trim().length >= 1 && v.length <= 64;
  if (sorte === 'texte') return typeof v === 'string' && v.trim().length >= 3 && v.trim().length <= 500;
  if (sorte === 'court') return typeof v === 'string' && v.trim().length >= 1 && v.length <= 200;
  if (sorte === 'court?') return v === undefined || v === null || (typeof v === 'string' && v.length <= 200);
  if (sorte === 'champs') return champsPermis(v);
  if (sorte === 'champs_contact') return champsContactPermis(v); // 078
  if (sorte === 'texte?') return v === undefined || v === null || valeurPermise('texte', v);
  if (sorte === 'adresse?') return v === undefined || v === null || (typeof v === 'string' && v.length <= 300);
  if (sorte === 'nombre?') return v === undefined || v === null || (typeof v === 'number' && Number.isFinite(v));
  if (sorte === 'date?') return v === undefined || v === null || dateExiste(v);
  // 043 : une date obligatoire, un prix (nombre fini, plus grand que 0), une décision sur une hausse (liste fermée).
  if (sorte === 'date') return dateExiste(v);
  if (sorte === 'prix') return typeof v === 'number' && Number.isFinite(v) && v > 0 && v <= 1_000_000_000;
  if (sorte === 'decision_hausse') return typeof v === 'string' && DECISIONS_HAUSSE.includes(v);
  // 048 : un prix facultatif, le résultat d'une négociation (liste fermée), une note facultative (texte, NOTE_MAX caractères au plus, sans caractère nul : PostgreSQL ne le range pas, refus propre en 400 ici).
  if (sorte === 'origine_prix?') return v === undefined || v === null || (typeof v === 'string' && ORIGINES_PRIX_NEGOCIATION.includes(v)); // 156
  if (sorte === 'prix?') return v === undefined || v === null || valeurPermise('prix', v);
  // 113 : motif de rejet (liste fermée), statut lu par l'écran, phrase facultative (absente, null, vide, ou 500 caractères au plus : la base refait le contrôle).
  if (sorte === 'motif_rejet') return typeof v === 'string' && MOTIFS_REJET.includes(v);
  if (sorte === 'statut_vu_rejet') return typeof v === 'string' && STATUTS_VUS_REJET.includes(v);
  if (sorte === 'phrase_rejet?') return v === undefined || v === null || (typeof v === 'string' && v.length <= 1000 && !v.includes('\u0000'));
  // 121 : un montant saisi à la main : un nombre fini (jamais un texte), au plus deux décimales ; le TTC est supérieur à zéro, le HT facultatif est de zéro ou plus (la base refait tout).
  if (sorte === 'montant_main') return typeof v === 'number' && Number.isFinite(v) && v > 0 && v < 10_000_000_000 && Math.abs(v * 100 - Math.round(v * 100)) < 1e-6;
  if (sorte === 'montant_main?') return v === undefined || v === null || (typeof v === 'number' && Number.isFinite(v) && v > 0 && v < 10_000_000_000 && Math.abs(v * 100 - Math.round(v * 100)) < 1e-6);
  if (sorte === 'montant_main_ht?') return v === undefined || v === null || (typeof v === 'number' && Number.isFinite(v) && v >= 0 && v < 10_000_000_000 && Math.abs(v * 100 - Math.round(v * 100)) < 1e-6);
  // 128 : les deux listes fermées du ⓘ d'écart (la base refait le contrôle).
  // 142 : les listes fermées du point acquitté ; le constat (texte reçu de 1 à 4 fois CONSTAT_MAX : il est mis au propre puis coupé), la raison (absente, null, vide, ou un texte borné), l'autre facture (uuid, vide ou null).
  if (sorte === 'controle_acquittable') return typeof v === 'string' && CONTROLES_ACQUITTABLES.includes(v);
  if (sorte === 'etat_constate') return typeof v === 'string' && ETATS_CONSTATES.includes(v);
  if (sorte === 'constat') return texteAcquittement(v, CONSTAT_MAX * 4) && v.trim().length >= 1;
  if (sorte === 'raison_acquittement?') return v === undefined || v === null || texteAcquittement(v, RAISON_ACQUITTEMENT_MAX * 4);
  if (sorte === 'uuid_ou_vide?') return v === undefined || v === null || v === '' || (typeof v === 'string' && UUID.test(v));
  if (sorte === 'champ_ecart_saisie') return typeof v === 'string' && CHAMPS_ECART_SAISIE.includes(v);
  if (sorte === 'choix_ecart_saisie') return typeof v === 'string' && CHOIX_ECART_SAISIE.includes(v);
  if (sorte === 'resultat_negociation') return typeof v === 'string' && RESULTATS_NEGOCIATION.includes(v);
  if (sorte === 'resultat_contestation') return typeof v === 'string' && RESULTATS_CONTESTATION.includes(v); // 051
  // 053 : une note OBLIGATOIRE (la note de suivi) : texte non vide après `trim`, NOTE_MAX caractères au plus, sans caractère nul.
  // La longueur BRUTE est bornée d'abord (2 × NOTE_MAX) : on ne coupe pas une chaîne géante avant de la mesurer.
  if (sorte === 'note') return typeof v === 'string' && v.length <= 2 * NOTE_MAX && v.trim().length > 0 && v.trim().length <= NOTE_MAX && !v.includes('\u0000');
  // 097 : une note d'article interne : 1 à NOTE_ARTICLE_MAX caractères après les blancs du bord ; retours à la ligne et tabulation gardés, tout autre caractère de contrôle refusé.
  // Les bords se rognent avec la liste de la base (BLANCS_BORD_NOTE), jamais `trim` (qui retire d'autres blancs que la base garde).
  if (sorte === 'note_article') return typeof v === 'string' && v.length <= 2 * NOTE_ARTICLE_MAX && rognerNoteArticle(v).length >= 1 && rognerNoteArticle(v).length <= NOTE_ARTICLE_MAX
    && !/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/.test(v);
  if (sorte === 'note?') return v === undefined || v === null || (typeof v === 'string' && v.length <= NOTE_MAX && !v.includes('\u0000'));
  // 044 : une période des Achats (un nombre entier de la liste fermée, jamais un texte).
  if (sorte === 'periode') return Number.isInteger(v) && PERIODES_ACHATS.includes(v);
  // 187 : un vendu HT : un NOMBRE (jamais un texte), positif ou nul, au centime ; et le mode de la rentabilité (liste fermée).
  if (sorte === 'montant_vendu') return typeof v === 'number' && Number.isFinite(v) && v >= 0 && v < VENDU_MAX && Math.round(v * 100) / 100 === v;
  // 208 : un taux horaire (un NOMBRE, plus grand que 0, plus petit que 1 000, au centime) ; les cases d'une semaine : la FORME seulement (les heures elles-mêmes : `controle`).
  if (sorte === 'taux_horaire') return typeof v === 'number' && Number.isFinite(v) && v > 0 && v < TAUX_MAX && Math.round(v * 100) / 100 === v;
  if (sorte === 'cases_heures') return Array.isArray(v) && v.length >= 1 && v.length <= HEURES_CASES_MAX
    && v.every((x) => objetSimple(x) && Object.keys(x).length === CLES_CASE_HEURES.length && CLES_CASE_HEURES.every((k) => Object.hasOwn(x, k))
      && valeurPermise('uuid', x.personne_id) && valeurPermise('uuid', x.chantier_id) && dateExiste(x.jour) && typeof x.heures === 'number' && Number.isFinite(x.heures));
  if (sorte === 'mode_rentabilite') return typeof v === 'string' && MODES_RENTABILITE.includes(v);
  if (sorte === 'source_controles') return typeof v === 'string' && SOURCES_CONTROLES.includes(v);   // 138
  if (sorte === 'coefficient') return typeof v === 'number' && Number.isFinite(v) && v >= 0.000001 && v <= 1_000_000;
  if (sorte === 'champs_libres') return champsLibres(v);
  // A49 : facultatifs de « + Fournisseur » ; numero = SIREN (9 chiffres) ou SIRET (14), espaces permis.
  if (sorte === 'iban?') return v === undefined || v === null || (typeof v === 'string' && v.length <= 64);
  if (sorte === 'booleen?') return v === undefined || v === null || typeof v === 'boolean';
  if (sorte === 'numero') return typeof v === 'string' && /^(\d{9}|\d{14})$/.test(v.replace(/\s/g, ''));
  // M16 : le nom d'un champ (la liste permise dépend de la porte) et la valeur corrigée (null = champ effacé ; la forme dépend du champ, contrôlée juste après).
  if (sorte === 'nom_champ') return typeof v === 'string' && /^[a-z][a-z_]{0,39}$/.test(v);
  if (sorte === 'nom_champ?') return v === undefined || v === null || valeurPermise('nom_champ', v);
  if (sorte === 'valeur_corrigee') return v === null || (typeof v === 'string' && v.length <= 1000) || (typeof v === 'number' && Number.isFinite(v));
  // 079 : les prix d'un appel : absents, null, ou 0 à 200 objets simples exactement { decision_id (uuid), prix (sorte 'prix') }, sans doublon de decision_id.
  // 100 (AF1) : affecter une facture. Listes fermées (affectation-mots.js = la base) ; un entier positif sûr ; un partage : 2 à 20 objets simples
  // { ou (chantier | stock | aucun), chantier_id (uuid ou absent), quantite (nombre fini) } : la FORME seulement, la base refait tout (somme, doublons, chantiers).
  if (sorte === 'question_affectation') return typeof v === 'string' && QUESTIONS_AFFECTATION.includes(v);
  if (sorte === 'niveau_affectation') return typeof v === 'string' && NIVEAUX_AFFECTATION.includes(v);
  if (sorte === 'reponse_affectation') return typeof v === 'string' && REPONSES_AFFECTATION.includes(v);
  if (sorte === 'reponse_tache') return typeof v === 'string' && REPONSES_TACHE.includes(v);
  if (sorte === 'entier_positif?') return v === undefined || v === null || (Number.isSafeInteger(v) && v >= 1);
  if (sorte === 'parts?') return v === undefined || v === null || (Array.isArray(v) && v.length >= PARTS_MIN && v.length <= PARTS_MAX
    && v.every((x) => objetSimple(x) && Object.keys(x).every((k) => ['ou', 'chantier_id', 'quantite'].includes(k))
      && typeof x.ou === 'string' && DESTINATIONS_PART.includes(x.ou) && valeurPermise('uuid?', x.chantier_id)
      && typeof x.quantite === 'number' && Number.isFinite(x.quantite)));
  // 118 : les hausses d'un lot : 0 à 200 objets simples exactement { article_fournisseur_id (uuid), date_prix_dernier (date qui existe), prix_dernier (prix) } : la FORME seulement ;
  // liste vide, plus de 100 et doublon ont leur propre refus (`controle`), la base refait tout.
  if (sorte === 'hausses') return Array.isArray(v) && v.length <= 200
    && v.every((x) => objetSimple(x) && Object.keys(x).every((k) => ['article_fournisseur_id', 'date_prix_dernier', 'prix_dernier', 'negociation_vue'].includes(k))
      && valeurPermise('uuid', x.article_fournisseur_id) && valeurPermise('date', x.date_prix_dernier) && valeurPermise('prix', x.prix_dernier) && valeurPermise('uuid?', x.negociation_vue));
  if (sorte === 'prix_articles?') return v === undefined || v === null || (Array.isArray(v) && v.length <= 200
    && v.every((x) => objetSimple(x) && Object.keys(x).length === 2 && valeurPermise('uuid', x.decision_id) && valeurPermise('prix', x.prix))
    && new Set(v.map((x) => x.decision_id.toLowerCase())).size === v.length);
  return false;
};
export const ACTIONS_ACHATSBASE = Object.freeze(Object.keys(DEFINITIONS));
/**
 * Essai à blanc (04/12/2026, porte-base.js) : les actions qui se font à blanc = celles qui tiennent en UNE transaction de la base et rien d'autre.
 * Liste FERMÉE, écrite nom par nom : une action nouvelle n'est JAMAIS faisable à blanc par défaut ; il faut la ranger ici ou dans la liste « refusée » (un test vérifie que
 * toute action est dans l'une des deux, et dans une seule).
 */
export const ACTIONS_ACHATSBASE_A_BLANC = Object.freeze([
  'creer_fournisseur',
  'modifier_fournisseur', 'modifier_article_fournisseur', 'modifier_agence', 'ajouter_agence', 'creer_article_reference', 'renommer_reference',
  'refuser_facture', 'rouvrir_facture', 'relier_chantier', 'changer_chantier', 'creer_agence',
  'creer_chantier', 'modifier_chantier', 'valider_rapprochement', 'refuser_suggestion', 'reprendre_suggestion', 'dissocier_rapprochement',
  'defaire_groupe', 'annuler_refus_suggestion', 'oublier_refus_suggestion', 'marquer_test_facture', 'demarquer_test_facture', 'marquer_sans_equivalent',
  'decider_hausse', 'noter_resultat_decision', 'mettre_a_negocier_ligne', 'noter_contact_decision', 'noter_suivi_decision', 'contester_prix_ligne',
  'noter_resultat_contestation', 'accepter_prix_ligne', 'regler_periode_achats',
  'regler_controles_factures_source', // 138 (A1a)
  'changer_vendu_chantier', 'regler_mode_rentabilite', // 187 (rentabilité)
  'poser_taux_personne', 'enregistrer_heures_semaine', // 208
  'completer_siren_fournisseur', // 159 (AG1b)
  'corriger_champ', 'corriger_ligne', 'ajouter_ligne', 'revenir_valeur_lue', 'lignes_semblables',
  'ajouter_contact_fournisseur', 'modifier_contact_fournisseur', 'retirer_contact_fournisseur', 'remettre_contact_fournisseur', // 078
  'noter_appel_fournisseur', 'noter_contacts_groupes', 'annuler_contacts_groupes', // 079 (N2)
  'reconnaitre_iban', 'retirer_iban_reconnu', // 093 (A2-2)
  'ajouter_note_article_reference', 'changer_unite_reference', // 097 (C3-1)
  'affecter_facture', // 100 (AF1)
  'affecter_tache', // 245
  'retirer_nom_chantier_lu', // 136 (AF5a)
  'regler_mode_choix_ia', // 177
  'dire_personne_lue', 'personnes_lues_facture', 'personnes_lues_retenues', // 220
  'choisir_bl', 'choisir_bl_bon', // 222
  'affecter_compte', 'regler_mode_compte', 'supprimer_lien_compte', // 181
  'regler_mode_categorie', 'supprimer_lien_categorie', // 190
  'regler_mode_pas_de_bl', 'supprimer_lien_pas_de_bl', // 225
  'rejeter_facture', 'annuler_rejet_facture', // 113 (spec 10)
  'supprimer_facture', 'remettre_facture', 'supprimer_bl', 'remettre_bl', // 206
  'changer_agence', // 143 (corriger sans rouvrir)
  'poser_agence', 'retirer_agence', // 175 (liste de choix unique)
  'saisir_facture_main', 'refuser_meme_facture', // 121 (A1a)
  'saisir_bon_main', // 233
  'confirmer_meme_facture', 'trancher_ecart_saisie_facture', // 128 (A1b)
  'defaire_meme_facture', // 198 (R9d)
  'acquitter_point_facture', 'annuler_acquittement_point', // 142 (Acquitter 1)
  'valider_lien_bl', 'refuser_lien_bl', 'reprendre_lien_bl', 'defaire_lien_bl', 'corriger_numero_bl', // 157 (rapprochement des BL)
  'rejeter_bl', 'annuler_rejet_bl', // 242 (bons en double)
  'corriger_bon', // 246 (fiche d'un bon)
  'choisir_agence_facture', 'compter_essai', // 145 (une transaction ; l'essai chiffré est en lecture seule)
  'accepter_hausses', // 118 (NG1)
  'suggerer_negociation', 'ouvrir_negociation', 'regler_reference_negociation', // 156 (machine à calculer les hausses, PR 2a)
]);
/** Refusées à blanc : l'annuaire officiel est un service EXTÉRIEUR, sans base (rien à annuler, et un essai ne doit rien envoyer dehors). */
export const ACTIONS_ACHATSBASE_REFUSEES_A_BLANC = Object.freeze(['chercher_entreprise']);
/** Les fonctions SQL appelées par ces actions (A1-10 : aucune n'est dans RPC_PERMISES_N8N de porte-base.js, verrouillé par un test). */
export const FONCTIONS_ACHATSBASE = Object.freeze([...new Set(Object.values(DEFINITIONS).flatMap((d) => [d.fonction]).filter(Boolean))]);

/** Refus de la base (P0001, champ `detail`) → [statut HTTP, message]. Carte FERMÉE : un autre détail donne MESSAGE_REFUS_BASE. */
export const DETAILS_REFUS = Object.freeze({
  facture_introuvable: [404, MESSAGE_INTROUVABLE], // une facture d'un autre espace est invisible (sécurité par ligne) : introuvable aussi
  cle_metier_figee: [409, MESSAGE_CLE_FIGEE],
  ...Object.fromEntries(Object.entries(MESSAGES_IBAN).filter(([k]) => k !== 'facture_introuvable')),
  ...MESSAGES_FICHES,
  ...MESSAGES_GESTES,
  ...MESSAGES_CREATION,
  ...MESSAGES_TEST, // A64 (036)
  ...MESSAGES_CORRECTION, // 074 et 075 (M16) ; facture_introuvable : déjà là
  ...MESSAGES_SUPPRESSION, // 206
});
/** 078 : les refus des fonctions des contacts d'un fournisseur, en français (aucun code montré). */
export const MESSAGES_CONTACTS = Object.freeze({
  qui_obligatoire: [403, MESSAGE_PERSONNE],
  fournisseur_introuvable: [404, 'Ce fournisseur n’existe pas (ou plus) : recharge la page.'],
  contact_vide: [400, 'Donne au moins un nom, un téléphone ou un e-mail.'],
  email_invalide: [400, 'Cette adresse e-mail n’est pas valide.'],
  telephone_invalide: [400, 'Ce numéro de téléphone n’est pas valide : seulement des chiffres, des espaces et + . - ( ).'],
  texte_trop_long: [400, 'Le nom est trop long (200 caractères au plus).'],
  trop_de_contacts: [409, 'Ce fournisseur a déjà 10 contacts : retire-en un avant d’en ajouter un autre.'],
  contact_en_double: [409, 'Ce fournisseur a déjà un contact avec cet e-mail ou ce téléphone.'],
  contact_introuvable: [404, 'Ce contact n’existe pas (ou plus) : recharge la page.'],
  champ_inconnu: [400, 'Seuls le nom, le téléphone, l’e-mail, l’agence et « principal » d’un contact se modifient.'],
  champs_invalides: [400, 'Le nom, le téléphone et l’e-mail d’un contact sont des textes.'],
  // 234 : l'agence d'un contact.
  agence_introuvable: [404, 'Cette agence n’existe pas (ou plus) : recharge la page.'],
  agence_autre_fournisseur: [409, 'Cette agence n’est pas une agence de ce fournisseur.'],
  agence_desactivee: [409, 'Cette agence est désactivée : choisis-en une autre.'],
  contact_retire: [409, 'Ce contact a été retiré : remets-le d’abord.'],
  principal_obligatoire: [409, 'Il faut un contact principal : choisis un autre contact comme principal.'],
  contact_par_bouton: [409, 'Un contact se saisit sur la fiche du fournisseur.'],
  cle_metier_figee: [409, 'Un contact ne change pas de fournisseur.'],
});
/**
 * 093 (A2-2) : TOUS les refus de reconnaître ou de retirer un IBAN reconnu, une phrase chacun (ceux de la base, ceux de l'étape `preparer` : iban_non_reconnaissable et
 * fournisseur_non_identifie sont aussi ceux de la base). Aucun code montré ; aucun IBAN ni SIREN dans une phrase.
 */
export const MESSAGES_IBAN_RECONNU = Object.freeze({
  voie_refusee: [403, MESSAGE_IBAN_PAR_ECRAN],
  personne_obligatoire: [403, MESSAGE_PERSONNE],
  facture_introuvable: [404, 'Facture introuvable : recharge la page.'],
  facture_refusee: [409, 'Une facture refusée ne sert pas à reconnaître un IBAN.'],
  facture_de_test: [409, 'Une facture de test ne sert pas à reconnaître un IBAN.'],
  facture_avoir: [409, 'Un avoir ne sert pas à reconnaître un IBAN.'],
  iban_non_reconnaissable: [409, 'Cette facture n’a pas d’IBAN complet à reconnaître (IBAN absent, masqué, coupé ou à clé de contrôle incorrecte).'],
  fournisseur_non_identifie: [409, 'Le fournisseur de cette facture n’est pas identifié (ni SIREN ni numéro de TVA de l’UE) : corrige son numéro avant de reconnaître l’IBAN.'],
  cle_fournisseur_invalide: [400, 'Le numéro du fournisseur de cette facture n’est pas valide : corrige-le avant de reconnaître l’IBAN.'],
  cle_fournisseur_differente: [409, 'Le SIREN de cette facture a changé : recharge la page.'],
  introuvable: [404, 'Cet IBAN reconnu n’existe plus : recharge la page.'],
  deja_retire: [409, 'Cet IBAN reconnu est déjà retiré : recharge la page.'],
  iban_hors_fonction: [403, 'Un IBAN se reconnaît seulement avec le bouton de l’écran des factures.'],
  iban_retrait_seul: [403, 'Un IBAN reconnu se retire seulement avec le bouton de l’écran des factures.'],
  cle_metier_figee: [409, 'Un IBAN reconnu ne change jamais : retire-le puis reconnais-le de nouveau.'],
});
/** 097 (C3-1) : les refus de ajouter_note_article_reference et changer_unite_reference (reference_introuvable : le message existant des fiches). */
export const MESSAGES_NOTES_UNITE = Object.freeze({
  qui_obligatoire: [403, MESSAGE_PERSONNE],
  note_vide: [400, 'La note est vide.'],
  note_trop_longue: [400, 'La note est trop longue (2 000 caractères au plus).'],
  note_invalide: [400, 'La note contient un caractère non permis.'],
  reference_introuvable: MESSAGES_FICHES.reference_introuvable,
  unite_inconnue: [400, MESSAGE_UNITE_INCONNUE],
  unite_liee_vente: [409, MESSAGE_UNITE_LIEE_VENTE],
  unite_hors_fonction: [409, 'L’unité de référence se change sur la fiche de l’article interne.'],
  note_hors_fonction: [409, 'Une note s’ajoute sur la fiche de l’article interne.'],
});
/**
 * 156 et 137 (machine à calculer les hausses, PR 2a) : TOUS les refus de proposer, ouvrir et régler une négociation, une phrase chacun (aucun code montré, jamais le texte de la base).
 * `aucun_achat_depuis` : la phrase porte la date DE LA DEMANDE quand elle en a une (phraseAucunAchatDepuis), jamais le texte rendu par la base.
 */
export const REFUS_NEGOCIATION = Object.freeze({
  voie_refusee: [403, 'Une négociation s’ouvre et se règle à l’écran ou par l’assistant d’une personne.'],
  qui_obligatoire: [403, MESSAGE_PERSONNE],
  demande_incoherente: [400, 'Pars d’un article (avec la date et le prix de son dernier achat) ou d’une ligne de facture (avec son prix), pas des deux.'],
  date_obligatoire: [400, 'Choisis la facture ou la date à partir de laquelle négocier.'],
  prix_invalide: [400, 'Le prix de référence doit être plus grand que 0.'],
  origine_invalide: [400, 'L’origine du prix n’est pas reconnue : prix tapé, ou prix convenu avec le fournisseur.'],
  article_introuvable: [404, 'Cet article n’existe pas (ou plus) : recharge la page.'],
  ligne_introuvable: [404, 'Cette ligne de facture n’existe plus (la facture a été relue) : recharge la page.'],
  decision_introuvable: [404, 'Cette négociation n’existe pas (ou plus) : recharge la page.'],
  facture_sans_cet_article: [409, 'Cette facture ne peut pas servir à négocier cet article : choisis-en une autre.'],
  facture_rejetee: [409, MESSAGE_FACTURE_REJETEE_NEGOCIATION],
  date_facture_differente: [409, 'La date choisie est après la facture choisie : prends une date plus tôt, ou une autre facture.'],
  aucun_achat_depuis: [409, 'Aucun achat de cet article depuis cette date.'],
  aucun_achat: [409, 'Aucun achat de cet article sur la période : il n’y a pas de prix à négocier.'],
  pas_en_hausse: [409, 'Ce prix n’est plus en hausse sur la période : recharge la page.'],
  pas_de_depassement: [409, 'Cette ligne n’est plus au-dessus du prix de référence : recharge la page.'],
  prix_change: [409, 'Le prix a changé depuis l’affichage : relis-le.'],
  negociation_terminee: [409, 'Cette négociation est terminée : pour en ouvrir une nouvelle, pars de l’article.'],
  carnet_non_refait: [503, 'Le coût des hausses n’a pas pu être recalculé : rien n’a été enregistré. Réessaie dans un instant.'],
});
/** « Aucun achat de cet article depuis le JJ/MM/AA. », avec la date de la demande ; sans date lisible : la phrase générale. */
export const phraseAucunAchatDepuis = (date) => (dateExiste(date) ? `Aucun achat de cet article depuis le ${date.slice(8, 10)}/${date.slice(5, 7)}/${date.slice(2, 4)}.` : REFUS_NEGOCIATION.aucun_achat_depuis[1]);
/** Refus propres à une action (même code, autre phrase) : un fournisseur sans SIREN ne veut pas dire la même chose pour un IBAN et pour une agence. */
/** 100 (AF1) : les refus de affecter_facture (textes d'affectation-mots.js ; les refus de chantier gardent ceux de MESSAGES_GESTES, carte commune). */
export const REFUS_AFFECTATION = Object.freeze({
  a_change: [409, MESSAGES_AFFECTATION.a_change],
  ligne_sans_quantite: [409, MESSAGES_AFFECTATION.ligne_sans_quantite],
  partage_incomplet: [400, MESSAGES_AFFECTATION.partage_incomplet],
  part_en_double: [400, MESSAGES_AFFECTATION.part_en_double],
  categorie_inconnue: [400, MESSAGES_AFFECTATION.categorie_inconnue],
  bon_inconnu: [409, MESSAGES_AFFECTATION.bon_inconnu],
  ligne_inconnue: [409, MESSAGES_AFFECTATION.ligne_inconnue],
  facture_refusee: [409, MESSAGES_AFFECTATION.facture_refusee],
  facture_archivee: [409, MESSAGES_AFFECTATION.facture_archivee], // AF6 : phrase d'affectation (la carte de la correction disait « corrigée »)
  reponse_interdite: [400, MESSAGES_AFFECTATION.reponse_interdite],
  voie_refusee: [403, MESSAGES_AFFECTATION.voie_refusee],
  personne_obligatoire: [403, MESSAGES_AFFECTATION.personne_obligatoire],
  affectation_hors_fonction: [403, MESSAGES_AFFECTATION.affectation_hors_fonction],
  // AF3b (16/12/2026) : la répartition rangée (108) est en panne : le geste est refusé avec sa phrase (jamais la phrase générale).
  repartition_non_rangee: [409, MESSAGES_AFFECTATION.repartition_non_rangee],
  // 145 : la règle d'ordre de la base (« d'abord les contrôles, ensuite les assignations ») ; la même phrase que pour une case (regles-ia-cases.js).
  controles_d_abord: [409, MESSAGES_CASES.controles_d_abord],
});
/** 245 : les refus de affecter_tache : ceux de l'affectation, plus ceux de la tâche. */
export const REFUS_TACHE = Object.freeze({
  ...REFUS_AFFECTATION,
  tache_autre_chantier: [409, MESSAGES_TACHE.tache_autre_chantier],
  tache_sans_chantier: [409, MESSAGES_TACHE.tache_sans_chantier],
  tache_hors_mode_relie: [409, MESSAGES_TACHE.tache_hors_mode_relie],
});
/** 159 (AG1b) : les refus de completer_siren_fournisseur (aucun code montré). */
export const REFUS_COMPLETER_SIREN = Object.freeze({
  qui_obligatoire: [403, MESSAGE_PERSONNE],
  fournisseur_introuvable: [404, 'Fournisseur introuvable.'],
  siren_invalide: [400, 'Ce SIREN n’est pas valide : il a 9 chiffres, vérifie-les un par un.'],
  cle_metier_figee: [409, 'Cette fiche a déjà un autre SIREN : un SIREN connu ne change plus.'],
  siren_deja_pris: [409, 'Une autre fiche fournisseur porte déjà ce SIREN : rien n’a été écrit.'],
  siret_agence_different: [409, 'Une agence de ce fournisseur a un SIRET qui ne commence pas par ce SIREN : vérifie le numéro.'],
});
/** 136 (AF5a) : les refus de retirer_nom_chantier_lu. */
export const REFUS_NOM_CHANTIER_LU = Object.freeze({
  nom_introuvable: [404, 'Cette écriture n’existe plus. Recharge la page.'],
  voie_refusee: [403, 'Une écriture se supprime à l’écran, par une personne.'],
  personne_obligatoire: [403, 'Une écriture se supprime à l’écran, par une personne.'],
});
/** 177 : les refus de regler_mode_choix_ia. */
export const REFUS_LIEN_IA = Object.freeze({
  nom_introuvable: [404, 'Ce lien n’existe plus. Recharge la page.'],
  a_change: [409, 'Ce réglage vient de changer. Recharge la page.'],
  auto_indisponible: [409, 'La validation automatique n’est pas encore disponible.'],
  mode_invalide: [400, 'Ce réglage n’existe pas.'],
  voie_refusee: [403, MESSAGE_LIEN_IA_PAR_ECRAN],
});
/** 220 : les refus de dire_personne_lue. */
export const REFUS_PERSONNE_LUE = Object.freeze({
  a_change: [409, 'Ce lien vient de changer. Recharge la page.'],
  texte_introuvable: [409, 'Ce texte n’est plus sur la facture. Recharge la page.'],
  pas_une_personne: [409, 'Ce texte ne désigne pas une personne.'],
  personne_introuvable: [409, 'Cette personne n’est plus dans la liste. Recharge la page.'],
  fournisseur_inconnu: [409, 'Le fournisseur de cette facture n’est pas reconnu.'],
  voie_refusee: [403, 'Qui est ce texte se dit à l’écran, par une personne.'],
});
/** 181 : les refus des trois gestes des comptes. */
export const REFUS_COMPTES = Object.freeze({
  a_change: [409, 'Ce choix vient de changer. Recharge la page.'],
  compte_inconnu: [409, 'Ce compte n’est plus dans la liste. Recharge la page et choisis-en un autre.'],
  ligne_inconnue: [409, 'Cette ligne n’existe plus : la facture a été relue. Recharge la page.'],
  reponse_interdite: [400, 'Ce choix n’est pas possible à cet endroit.'],
  facture_refusee: [409, MESSAGES_AFFECTATION.facture_refusee],
  facture_archivee: [409, MESSAGES_AFFECTATION.facture_archivee],
  controles_d_abord: [409, MESSAGES_CASES.controles_d_abord],
  nom_introuvable: [404, 'Ce lien n’est plus dans le carnet. Recharge la page.'],
  mode_invalide: [400, 'Ce réglage n’existe pas.'],
  compte_par_la_fiche: [403, MESSAGE_COMPTES_PAR_ECRAN],
  voie_refusee: [403, MESSAGE_COMPTES_PAR_ECRAN],
  personne_obligatoire: [403, MESSAGE_COMPTES_PAR_ECRAN],
});
/** 190 : les refus de l'étoile d'une catégorie et de « Supprimer ». */
export const REFUS_CATEGORIES = Object.freeze({
  a_change: [409, 'Ce réglage vient de changer. Recharge la page.'],
  nom_introuvable: [404, 'Ce lien n’est plus retenu. Recharge la page.'],
  mode_invalide: [400, 'Ce réglage n’existe pas.'],
  categorie_par_la_fiche: [403, MESSAGE_CATEGORIES_PAR_ECRAN],
  voie_refusee: [403, MESSAGE_CATEGORIES_PAR_ECRAN],
});
/** 225 : les refus de l'étoile et de « Supprimer » d'un « Aucun BL » retenu. */
export const REFUS_PAS_DE_BL = Object.freeze({
  a_change: REFUS_CATEGORIES.a_change,
  nom_introuvable: REFUS_CATEGORIES.nom_introuvable,
  mode_invalide: REFUS_CATEGORIES.mode_invalide,
  pas_de_bl_par_la_fiche: [403, MESSAGE_PAS_DE_BL_PAR_ECRAN],
  voie_refusee: [403, MESSAGE_PAS_DE_BL_PAR_ECRAN],
});
/** 206 : les refus des quatre gestes « Supprimer » et « Remettre ». 251 : une facture se rejette d'abord, et revient rejetée. */
const REFUS_SUPPRESSION = Object.freeze({
  // Base sans 251 : supprimer rejette la facture, remettre annule ce rejet : leurs refus sont dits aussi.
  ...REFUS_REJET,
  facture_non_rejetee: [409, 'Cette facture n’est plus rejetée : recharge la page.'],
  decideur_manquant: [403, 'Ce geste demande une personne connue de cet espace.'],
  qui_obligatoire: [403, 'Ce geste demande une personne connue de cet espace.'],
  voie_refusee: [403, 'Supprimer ou remettre se fait à l’écran ou par l’assistant d’une personne.'],
  personne_obligatoire: [403, 'Ce geste demande une personne connue de cet espace.'],
  phrase_invalide: [400, 'La raison fait 200 caractères au plus.'],
  bl_inconnu: [404, 'Ce bon de livraison n’existe pas : recharge la page.'],
  rejeter_avant_supprimer: [409, 'Rejette d’abord cette facture, puis supprime-la.'], // 251
  remise_doublon: [409, 'Une autre facture de ce fournisseur, avec le même numéro, compte déjà : celle-ci reste supprimée.'], // 251
});
// 208 : les refus des taux et des heures. Aucune phrase ne porte un nom, un taux ni un identifiant ; « chantier terminé » a la sienne ici (celle des factures ne change pas).
const REFUS_HEURES = Object.freeze({
  personne_obligatoire: [403, MESSAGE_PERSONNE],
  heures_par_ecran: [403, MESSAGE_HEURES_PAR_ECRAN],
  heures_mode_relie: [409, 'Les heures viennent du logiciel de chantier : elles ne se saisissent pas ici.'],
  heures_jour_relie: [409, 'Ce jour-là, les heures venaient du logiciel de chantier.'],
  semaine_invalide: [400, 'Cette semaine n’a pas pu être lue : recharge la page.'],
  heures_invalides: [400, 'Les heures d’un jour vont de 0 à 24, par quart d’heure.'],
  heures_jour_trop: [409, 'Plus de 24 heures le même jour pour une personne : vérifie la semaine.'],
  chantier_introuvable: [409, 'Ce chantier est introuvable.'],
  chantier_termine: [409, 'Ce chantier est terminé : il ne reçoit plus d’heures.'],
  chantier_suspendu: [409, 'Ce chantier est suspendu : il ne reçoit pas d’heures.'],
  chantier_archive: [409, 'Ce chantier est archivé : il ne reçoit plus d’heures.'],
  personne_introuvable: [409, 'Cette personne est introuvable dans le répertoire.'],
  personne_archivee: [409, 'Cette personne est archivée dans le répertoire.'],
  personne_pas_salarie: [409, 'Cette personne n’a plus l’étiquette « salarié » dans le répertoire.'],
  personne_sans_taux: [409, 'Cette personne n’a pas de taux horaire : donne-lui un taux dans les Réglages.'],
  taux_invalide: [400, 'Le taux horaire est un nombre plus grand que 0, au centime.'],
});
const DETAILS_PAR_ACTION = Object.freeze({
  poser_taux_personne: REFUS_HEURES, enregistrer_heures_semaine: REFUS_HEURES, // 208
  creer_chantier: Object.freeze({ chantier_mode_relie: [409, MESSAGE_CHANTIER_MODE_RELIE] }), // 207
  supprimer_facture: REFUS_SUPPRESSION, remettre_facture: REFUS_SUPPRESSION, supprimer_bl: REFUS_SUPPRESSION, remettre_bl: REFUS_SUPPRESSION, // 206
  regler_mode_categorie: REFUS_CATEGORIES, supprimer_lien_categorie: REFUS_CATEGORIES, // 190
  regler_mode_pas_de_bl: REFUS_PAS_DE_BL, supprimer_lien_pas_de_bl: REFUS_PAS_DE_BL, // 225
  affecter_compte: REFUS_COMPTES, regler_mode_compte: REFUS_COMPTES, supprimer_lien_compte: REFUS_COMPTES, // 181
  regler_mode_choix_ia: REFUS_LIEN_IA, // 177
  dire_personne_lue: REFUS_PERSONNE_LUE, // 220
  affecter_facture: REFUS_AFFECTATION,
  affecter_tache: REFUS_TACHE, // 245
  retirer_nom_chantier_lu: REFUS_NOM_CHANTIER_LU, // 136
  completer_siren_fournisseur: REFUS_COMPLETER_SIREN, // 159
  rejeter_facture: REFUS_REJET, // 113
  annuler_rejet_facture: REFUS_REJET, // 113
  changer_agence: REFUS_CHANGER_AGENCE, // 143
  poser_agence: REFUS_POSER_AGENCE, retirer_agence: REFUS_POSER_AGENCE, // 175
  saisir_facture_main: REFUS_SAISIE_MAIN, // 121
  refuser_meme_facture: REFUS_SAISIE_MAIN, // 121
  saisir_bon_main: REFUS_SAISIE_BON, // 233
  confirmer_meme_facture: REFUS_MEME_OUI, // 128
  trancher_ecart_saisie_facture: REFUS_MEME_OUI, // 128
  defaire_meme_facture: REFUS_DEFAIRE_MEME, // 198
  acquitter_point_facture: REFUS_POINTS_ACQUITTES, // 142
  annuler_acquittement_point: REFUS_POINTS_ACQUITTES, // 142
  valider_lien_bl: REFUS_LIENS_BL, // 157
  refuser_lien_bl: REFUS_LIENS_BL, // 157
  reprendre_lien_bl: REFUS_LIENS_BL, // 157
  defaire_lien_bl: REFUS_LIENS_BL, // 157
  corriger_numero_bl: REFUS_NUMERO_BL, // 157, 246
  corriger_bon: REFUS_FICHE_BL, // 246
  rejeter_bl: REFUS_REJET_BL, annuler_rejet_bl: REFUS_REJET_BL, // 242
  choisir_bl: REFUS_CHOIX_BL, choisir_bl_bon: REFUS_CHOIX_BL, // 222
  reconnaitre_iban: MESSAGES_IBAN_RECONNU,
  retirer_iban_reconnu: MESSAGES_IBAN_RECONNU,
  ajouter_agence: Object.freeze({ fournisseur_sans_siren: [409, MESSAGE_SANS_SIREN_AGENCE] }),
  // 097 (C3-1) : les refus des notes et du changement d'unité, en français (aucun code montré).
  ajouter_note_article_reference: MESSAGES_NOTES_UNITE,
  changer_unite_reference: MESSAGES_NOTES_UNITE,
  modifier_agence: Object.freeze({ fournisseur_sans_siren: [409, MESSAGE_SANS_SIREN_AGENCE] }),
  // A1 : codes déjà dans la carte commune avec une autre phrase ; ici la phrase que n8n rendait pour ce geste.
  refuser_facture: Object.freeze({ motif_obligatoire: MESSAGES_MOTIF.refuser_facture }),
  rouvrir_facture: Object.freeze({ motif_obligatoire: MESSAGES_MOTIF.rouvrir_facture }),
  relier_chantier: Object.freeze({ chantier_introuvable: [409, 'Ce chantier est introuvable.'] }),
  changer_chantier: Object.freeze({
    chantier_introuvable: [409, 'Ce chantier est introuvable.'],
    liaison_facture_non_acceptee: [409, 'Seule une facture qui compte change de chantier.'],
  }),
  // A40 : le seul champ cadenassé d'un chantier est son code (migration 025).
  modifier_chantier: Object.freeze({ cle_metier_figee: [409, MESSAGE_CODE_CHANTIER_FIGE],
    chantier_statut_relie: [409, MESSAGE_CHANTIER_STATUT_RELIE], // 210
    chantier_nom_relie: [409, MESSAGE_CHANTIER_NOM_RELIE], // 221
    chantier_infos_relie: [409, MESSAGE_CHANTIER_INFOS_RELIE], // 223
    // 213 : la fiche du client.
    chantier_client_relie: [409, 'Le nom du client vient de sa fiche : change la fiche du client.'],
    chantier_client_deux_fiches: [400, 'Le client est une seule fiche : une organisation ou une personne.'],
    chantier_contact_sans_client: [409, 'Un contact n’existe que pour un client qui est une organisation.'],
    chantier_contact_invalide: [409, 'Ce contact n’est pas une personne de ce client : recharge la fiche.'],
    fiche_introuvable: [409, 'Cette fiche n’existe pas (ou plus) : recharge la page.'],
    fiche_archivee: [409, 'Cette fiche est archivée : remets-la avant de la choisir.'] }),
  // A49 : un SIRET tapé a une clé de contrôle.
  creer_fournisseur: Object.freeze({ siret_invalide: [400, 'Ce SIRET n\'est pas valide : vérifie-le chiffre par chiffre.'] }),
  reprendre_suggestion: Object.freeze({
    reference_introuvable: [409, 'Cette suggestion refusée n’a pas été gardée (refus ancien) ou son article de référence n’existe plus : rapproche cet article toi-même.'],
  }),
  // A57 (030) : la liste a changé entre le refus et le retour en arrière. Aucune phrase ne parle d'un bouton.
  annuler_refus_suggestion: Object.freeze({
    deja_rapproche: [409, 'Cet article a déjà un nouveau rapprochement (fait entre-temps) : la suggestion n’est pas revenue. Recharge la liste.'],
    reference_introuvable: [409, 'Cet article de référence n’existe plus : la suggestion n’est pas revenue. Rapproche cet article toi-même.'],
    coefficient_invalide: [400, MESSAGE_DEMANDE_INVALIDE],
    // Relecture Fable : la suggestion demandée n'est pas celle du dernier refus de cet article (journal).
    refus_introuvable: [409, 'Cette suggestion n’est pas celle qui a été refusée : la suggestion n’est pas revenue. Recharge la liste.'],
  }),
  // A75 (035) : l'article n'est plus libre (validé, ou suggestion de l'IA en attente) : la liste a changé entre-temps.
  marquer_sans_equivalent: Object.freeze({
    deja_rapproche: [409, 'Cet article a déjà un rapprochement ou une suggestion (la liste a changé entre-temps) : recharge la liste.'],
  }),
  // 043 (idée 13) : décider d'une hausse. Le prix a bougé entre l'affichage et le clic : la personne relit avant de décider.
  decider_hausse: Object.freeze({
    pas_en_hausse: [409, 'Ce prix n’est plus en hausse sur la période : recharge la page.'],
    // 060 : « À négocier » se décide sur tout article acheté ; sans aucun achat sur la période, il n'y a pas de prix à négocier.
    aucun_achat: [409, 'Aucun achat de cet article sur la période : il n’y a pas de prix à négocier.'],
    prix_change: [409, 'Le prix a changé depuis l’affichage : relis-le.'],
    article_introuvable: [404, 'Cet article n’existe pas (ou plus) : recharge la page.'],
    decision_inconnue: [400, 'Décision inconnue : Acceptée ou À négocier.'],
  }),
  // 048 : noter le résultat d'une négociation. La liste a changé entre l'affichage et le clic : la personne recharge.
  noter_resultat_decision: Object.freeze({
    decision_introuvable: [404, 'Cette négociation n’existe pas (ou plus) : recharge la page.'],
    decision_changee: [409, 'La décision a changé depuis l’affichage (une nouvelle décision a été prise) : recharge la page.'],
    pas_a_negocier: [409, 'Cette hausse n’est pas « À négocier » : il n’y a pas de résultat à noter.'],
    resultat_inconnu: [400, 'Résultat inconnu : on note le prix convenu avec le fournisseur.'],
    prix_manquant: [400, 'Donne le prix convenu (plus grand que 0).'],
    // Ces deux refus ne viennent que d'une base SANS 052 (depuis 052, l'écran avertit, il ne bloque pas) : leurs phrases restent, avec les mots de l'écran d'aujourd'hui.
    prix_pas_plus_bas: [409, 'Le prix convenu doit être plus bas que le prix de la décision : sinon, choisis « Terminé sans nouveau prix ».'],
    date_fin_passee: [409, 'La date de fin est déjà passée : choisis une date à venir, ou laisse-la vide.'],
    prix_inutile: [400, 'Un refus n’a ni prix convenu, ni date de fin, ni somme remboursée.'],
    // 052 : la somme remboursée ne peut pas être négative.
    somme_negative: [400, 'La somme remboursée ne peut pas être négative.'],
  }),
  // 052 : mettre à négocier une ligne de facture, et noter le contact avec le fournisseur.
  // 156 : proposer, ouvrir et régler une négociation : la même carte de refus.
  suggerer_negociation: REFUS_NEGOCIATION, ouvrir_negociation: REFUS_NEGOCIATION, regler_reference_negociation: REFUS_NEGOCIATION,
  mettre_a_negocier_ligne: Object.freeze({
    ligne_introuvable: [404, 'Cette ligne de facture n’existe plus (la facture a été relue) : recharge la page.'],
    facture_rejetee: [409, 'Cette facture est rejetée : annule le rejet avant de négocier ou de contester un prix.'],
    pas_de_depassement: [409, 'Cette ligne n’est plus au-dessus du prix de référence : recharge la page.'],
    prix_change: [409, 'Le prix de la facture a changé depuis l’affichage : recharge la page.'],
  }),
  noter_contact_decision: Object.freeze({
    decision_introuvable: [404, 'Cette ligne à négocier n’existe pas (ou plus) : recharge la page.'],
    decision_changee: [409, 'Le prix de référence a changé depuis l’affichage (la ligne a été remplacée) : recharge la page.'],
    pas_a_negocier: [409, 'Cette ligne n’est pas « À négocier » : il n’y a pas de contact à noter.'],
  }),
  // 053 : la note de suivi seule. Un résultat noté entre-temps : la note se met dans le résultat (lien « changer »).
  noter_suivi_decision: Object.freeze({
    note_vide: [400, 'Écris une note.'],
    note_trop_longue: [400, 'La note est trop longue (20 000 caractères au plus).'],
    decision_introuvable: [404, 'Cette ligne à négocier n’existe pas (ou plus) : recharge la page.'],
    decision_changee: [409, 'Le prix de référence a changé depuis l’affichage (la ligne a été remplacée) : recharge la page.'],
    pas_a_negocier: [409, 'Cette ligne n’est pas « À négocier » : il n’y a pas de note de suivi à écrire.'],
    resultat_deja_note: [409, 'Un résultat a déjà été noté sur cette ligne : recharge la page (la note se met dans le résultat, lien « changer »).'],
    // La garde de la base refuse l'écriture quand la migration 053 n'est pas (ou plus) à jour : une phrase vraie, jamais le refus générique.
    decision_figee: [409, 'La note n’a pas pu être enregistrée : la base n’est pas à jour.'],
  }),
  // 051 : contester un prix, noter le résultat, accepter le nouveau prix. La facture ou la liste a changé entre l'affichage et le clic : la personne recharge.
  contester_prix_ligne: Object.freeze({
    ligne_introuvable: [404, 'Cette ligne de facture n’existe plus (la facture a été relue) : recharge la page.'],
    facture_rejetee: [409, 'Cette facture est rejetée : annule le rejet avant de négocier ou de contester un prix.'],
    pas_de_depassement: [409, 'Cette ligne n’est plus au-dessus du prix négocié : recharge la page.'],
    pas_negocie: [409, 'Ce prix avait été accepté, pas négocié : il n’y a rien à contester. Tu peux accepter le nouveau prix.'],
    prix_change: [409, 'Le prix de la facture a changé depuis l’affichage : recharge la page.'],
  }),
  noter_resultat_contestation: Object.freeze({
    contestation_introuvable: [404, 'Cette contestation n’existe pas (ou plus) : recharge la page.'],
    resultat_inconnu: [400, 'Résultat inconnu : Avoir obtenu ou Refusé.'],
    montant_manquant: [400, 'Indique le montant obtenu (plus grand que 0), ou choisis « Refusé ».'],
    montant_inutile: [400, 'Un refus n’a pas de montant obtenu.'],
  }),
  accepter_prix_ligne: Object.freeze({
    ligne_introuvable: [404, 'Cette ligne de facture n’existe plus (la facture a été relue) : recharge la page.'],
    facture_rejetee: [409, 'Cette facture est rejetée : annule le rejet avant d’accepter un nouveau prix.'],
    pas_de_depassement: [409, 'Cette ligne n’est plus au-dessus du prix de référence : recharge la page.'],
    prix_change: [409, 'Le prix de la facture a changé depuis l’affichage : recharge la page.'],
  }),
  // 079 (N2) : noter un appel, « message copié » pour plusieurs articles, « Annuler » un contact.
  // 118 (NG1) : accepter plusieurs hausses d'un coup. Les refus de decider_hausse, au pluriel ; la base rend l'article en cause dans `hint` (rendu en details.article_fournisseur_id).
  accepter_hausses: Object.freeze({
    qui_obligatoire: [403, MESSAGE_PERSONNE],
    prix_change: [409, 'Le prix d’un des articles a changé depuis l’affichage : relis-les.'],
    pas_en_hausse: [409, 'Le prix d’un des articles n’est plus en hausse sur la période : recharge la page.'],
    aucun_achat: [409, 'Un des articles n’a aucun achat sur la période : il n’y a pas de prix à accepter. Recharge la page.'],
    article_introuvable: [404, 'Un des articles n’existe pas (ou plus) : recharge la page.'],
    liste_vide: [400, MESSAGE_HAUSSES_VIDE],
    trop_d_articles: [400, MESSAGE_HAUSSES_TROP],
    doublon: [400, MESSAGE_HAUSSES_DOUBLON],
    liste_invalide: [400, 'La liste des hausses est mal formée : recharge la page.'],
  }),
  noter_appel_fournisseur: Object.freeze({
    qui_obligatoire: [403, MESSAGE_PERSONNE],
    fournisseur_introuvable: [404, 'Ce fournisseur n’existe pas (ou plus) : recharge la page.'],
    appel_vide: [400, MESSAGE_APPEL_VIDE],
    note_trop_longue: [400, 'La note est trop longue (20 000 caractères au plus).'],
    prix_invalide: [400, 'Un prix doit être un nombre plus grand que 0.'],
    prix_en_double: [400, 'Un même article a reçu deux prix : garde-en un seul.'],
    decision_pas_de_ce_fournisseur: [409, 'Un des articles n’est pas (ou plus) en négociation chez ce fournisseur : recharge la page.'],
    decision_changee: [409, 'La décision sur un des articles a changé depuis l’affichage (une nouvelle décision a été prise) : recharge la page.'],
    negociation_deja_fermee: [409, 'La négociation d’un des articles est déjà terminée : change son prix avec « Changer le prix ».'],
    aucune_negociation_ouverte: [409, 'Aucune négociation en cours chez ce fournisseur.'],
    decision_figee: [409, 'L’appel n’a pas pu être enregistré : la base n’est pas à jour.'],
  }),
  noter_contacts_groupes: Object.freeze({
    qui_obligatoire: [403, MESSAGE_PERSONNE],
    decision_introuvable: [404, 'Une des lignes à négocier n’existe pas (ou plus) : recharge la page.'],
    decision_changee: [409, 'Le prix de référence d’un des articles a changé depuis l’affichage (la ligne a été remplacée) : recharge la page.'],
    pas_a_negocier: [409, 'Un des articles n’est pas « À négocier » : il n’y a pas de contact à noter. Recharge la page.'],
  }),
  annuler_contacts_groupes: Object.freeze({
    qui_obligatoire: [403, MESSAGE_PERSONNE],
    annulation_impossible: [409, 'Ce contact ne peut plus être annulé : une note ou un prix a été noté depuis, ou il date d’un autre jour.'],
    rien_a_annuler: [409, 'Il n’y a pas de contact à annuler (déjà annulé, ou noté par un autre geste) : recharge la page.'],
    decision_introuvable: [404, 'Une des lignes à négocier n’existe pas (ou plus) : recharge la page.'],
    decision_changee: [409, 'Le prix de référence d’un des articles a changé depuis l’affichage (la ligne a été remplacée) : recharge la page.'],
    decision_figee: [409, 'L’annulation n’a pas pu être enregistrée : la base n’est pas à jour.'],
  }),
  // 044 : la période des Achats.
  regler_periode_achats: Object.freeze({
    periode_inconnue: [400, MESSAGE_PERIODE_INCONNUE],
    reglage_par_ecran: [403, MESSAGE_REGLAGE_PAR_ECRAN],
    reglage_par_fonction: [403, MESSAGE_REGLAGE_PAR_ECRAN],
  }),
  // 138 : la source des contrôles des factures.
  regler_controles_factures_source: Object.freeze({
    source_inconnue: [400, MESSAGE_CONTROLES_SOURCE_INCONNUE],
    reglage_par_ecran: [403, MESSAGE_REGLAGE_PAR_ECRAN],
    reglage_par_fonction: [403, MESSAGE_REGLAGE_PAR_ECRAN],
  }),
  // 187 : le vendu d'un chantier et le mode de la rentabilité.
  changer_vendu_chantier: Object.freeze({
    personne_obligatoire: [403, MESSAGE_PERSONNE],
    rentabilite_mode_relie: [409, 'Le vendu vient du logiciel de chantier : il se change là-bas.'],
    chantier_introuvable: [409, 'Ce chantier est introuvable.'],
    chantier_archive: [409, 'Ce chantier est archivé : désarchive-le pour le modifier.'],
    vendu_invalide: [400, 'Le vendu doit être un nombre positif ou nul.'],
  }),
  regler_mode_rentabilite: Object.freeze({
    qui_obligatoire: [403, MESSAGE_PERSONNE],
    reglage_par_ecran: [403, MESSAGE_MODE_RENTABILITE_RESERVE],
    mode_inconnu: [400, 'Mode inconnu : autonome ou relie.'],
    date_mode_obligatoire: [400, 'Choisis la date à partir de laquelle le mode vaut.'],
  }),
  // 078 : les contacts d'un fournisseur (une phrase pour chaque refus de la base).
  ajouter_contact_fournisseur: MESSAGES_CONTACTS,
  modifier_contact_fournisseur: MESSAGES_CONTACTS,
  retirer_contact_fournisseur: MESSAGES_CONTACTS,
  remettre_contact_fournisseur: MESSAGES_CONTACTS,
});

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export const MESSAGE_NEGOCIATION_OUVERTE_DEPUIS = 'Une négociation a été ouverte sur cet article depuis l’affichage : accepter la clôturerait. Rien n’a été accepté : recharge la page.';
export const MESSAGE_NEGOCIATION_OUVERTE_LOT = 'Une négociation a été ouverte sur un des articles depuis l’affichage : accepter la clôturerait. Rien n’a été accepté : recharge la page.';
/**
 * « Accepter » une hausse clôt la négociation ouverte de l'article : permis seulement si la personne l'a VUE. Pour chaque article (dans l'ordre des identifiants, comme la base), on prend
 * le verrou de decider_hausse (toute ouverture de négociation le prend aussi), puis on lit la négociation ouverte, dans la MÊME transaction que la fonction. Une négociation ouverte qui
 * n'est pas celle envoyée par l'écran ou l'assistant : refus, rien n'est écrit.
 */
async function negociationOuverteDepuis(cx, articles) {
  const tries = [...articles].map((a) => ({ id: a.article_fournisseur_id.toLowerCase(), vue: a.negociation_vue?.toLowerCase() ?? null })).sort((a, b) => (a.id < b.id ? -1 : 1));
  for (const { id, vue } of tries) {
    await cx.interroger("select pg_advisory_xact_lock(hashtextextended('hausse:' || public.espace_obligatoire() || ':' || $1::uuid::text, 0))", [id]);
    const r = await cx.interroger("select id from public.decisions_hausses where article_fournisseur_id = $1::uuid and archive_le is null and decision = 'a_negocier'", [id]);
    const ouverte = r?.rows?.[0]?.id;
    if (ouverte && String(ouverte).toLowerCase() !== vue) return id;
  }
  return null;
}
const objetSimple = (v) => v !== null && typeof v === 'object' && !Array.isArray(v) && Object.getPrototypeOf(v) === Object.prototype;
const CHAMPS_JOURNAL = ['action', 'statut', 'code', 'dureeMs'];
export const NOMBRES_JOURNAL = Object.freeze(['points', 'avertissements', 'a_traiter', 'passent', 'agence_regle_1', 'agence_regle_2', 'agence_regle_3', 'agence_regle_4', 'agence_aucune',
  // AD3 : les nombres de la règle du dépôt (essai chiffré), par raison.
  'depot_depot_une_agence', 'depot_siret_secours', 'depot_depot_plusieurs_agences', 'depot_depot_sans_agence', 'depot_agences_sans_ville', 'depot_pas_de_depot_ni_siret',
  'depot_siret_plusieurs_villes', 'depot_fournisseur_sans_agence', 'depot_sans_depot_lu']);

/** Une ligne du journal du serveur : liste blanche de champs (comme ligneDeJournalDevisBase), valeurs courtes. */
export function ligneDeJournalAchatsBase(entree) {
  const ligne = { severity: entree?.statut === 'erreur' ? 'ERROR' : 'INFO', message: 'achatsbase' };
  for (const c of CHAMPS_JOURNAL) {
    const v = entree?.[c];
    if (v === undefined || v === null) continue;
    ligne[c] = typeof v === 'string' ? v.slice(0, 40) : v;
  }
  // 145 : les NOMBRES du comptage (liste fermée, entiers seulement) : jamais un nom, un montant ni un numéro.
  for (const c of NOMBRES_JOURNAL) if (Number.isSafeInteger(entree?.[c]) && entree[c] >= 0) ligne[c] = entree[c];
  return JSON.stringify(ligne);
}

/**
 * Erreur de la base → ErreurPorte (statut, code, message écrit ICI). Jamais le texte de `pg`. `action` (facultatif) : une phrase propre à l'action
 * (DETAILS_PAR_ACTION), et le doublon d'un index unique (23505, sans `detail`) traduit par le code `doublon` de l'action (ex. nom d'article de référence déjà pris).
 */
/** La clé des refus propres (DETAILS_PAR_ACTION) : le nom de l'action (la variante « sans facture » des IBAN est retirée le 12/12/2026). */
export const actionDuRefus = (action) => action;

export function traduireErreurAchats(e, action = null, d = null) {
  // 145 : un refus de la porte déjà écrit (statut, code, phrase) : rendu tel quel.
  if (e instanceof RefusComptage) return e;
  if (e instanceof ErreurLecturePartielle && action === 'compter_essai') return new ErreurPorte(503, 'lecture_partielle', MESSAGE_ESSAI_LECTURE_PARTIELLE);
  if (e instanceof ErreurPorte) {
    // fonction absente du catalogue (base pas à jour ou droits) ; les gestes de 052 ont leur phrase (« pas encore installé »).
    if (e.code === 'fonction_inconnue') return new ErreurPorte(503, 'pas_installe', (action && Object.hasOwn(DEFINITIONS, action) && DEFINITIONS[action].pasInstalle) || MESSAGE_REFUS_BASE);
    // 052 : une somme remboursée donnée à une base qui n'a pas encore 052 (argument inconnu de la fonction) : « pas encore installé », jamais une erreur brute.
    if (e.code === 'argument_inconnu' && action === 'noter_resultat_decision' && d && d.somme_remboursee !== undefined && d.somme_remboursee !== null) return new ErreurPorte(503, 'pas_installe', MESSAGE_SOMME_PAS_INSTALLEE);
    if (e.code === 'argument_inconnu' && action === 'saisir_facture_main' && (d?.chantier_id || d?.agence_id)) return new ErreurPorte(503, 'pas_installe', MESSAGE_SAISIE_COMPTE_PAS_INSTALLEE); // base sans 189
    return new ErreurPorte(400, 'demande_invalide', MESSAGE_DEMANDE_INVALIDE);
  }
  if (e instanceof ErreurConnexionBase) return new ErreurPorte(503, 'base_injoignable', MESSAGE_SOUCI);
  const code = typeof e?.code === 'string' ? e.code : '';
  // 118 : un lot qui dépasse le délai de la porte (57014) : rien n'est accepté, la personne en fait plusieurs.
  if (code === '57014' && action === 'accepter_hausses') return new ErreurPorte(503, 'trop_long', MESSAGE_HAUSSES_TROP_LONG);
  const cleRefus = actionDuRefus(action, d);
  const propres = cleRefus && Object.hasOwn(DETAILS_PAR_ACTION, cleRefus) ? DETAILS_PAR_ACTION[cleRefus] : {};
  const def = action && Object.hasOwn(DEFINITIONS, action) ? DEFINITIONS[action] : null;
  if (code === 'P0001') {
    const detail = typeof e.detail === 'string' ? e.detail : '';
    if (detail === 'acces_base_refuse') return new ErreurPorte(403, 'acces_refuse', MESSAGE_ACCES_REFUSE, 'acces_base_refuse');
    // M16 : une base qui n'a qu'une partie de la mise à jour ; et la ligne sans nom qui empêche d'accepter (la base donne son numéro dans `hint`).
    if (Object.hasOwn(DETAILS_PAS_INSTALLE, detail)) return new ErreurPorte(503, 'pas_installe', DETAILS_PAS_INSTALLE[detail]);
    if (detail === 'ligne_sans_designation') return new ErreurPorte(409, detail, phraseLigneSansDesignation(e.hint));
    // A49 : le SIREN est déjà connu ; l'identifiant de la fiche existante (hint de la base, seulement s'il a la forme d'un uuid) va dans `details` : l'écran ouvre la fiche.
    if (detail === 'fournisseur_existe') {
      const [statut, message] = DETAILS_REFUS.fournisseur_existe;
      return new ErreurPorte(statut, detail, message, typeof e.hint === 'string' && UUID.test(e.hint) ? e.hint : null);
    }
    // 118 : le refus d'un lot rend l'article en cause (hint de la base) dans `details`, seulement s'il a la forme d'un uuid ; sinon `details` vaut null.
    if (action === 'accepter_hausses' && Object.hasOwn(propres, detail)) {
      const [statut, message] = propres[detail];
      return new ErreurPorte(statut, detail, message, typeof e.hint === 'string' && UUID.test(e.hint) ? { article_fournisseur_id: e.hint.toLowerCase() } : null);
    }
    // 156 : la date de la DEMANDE dans la phrase (jamais le texte de la base).
    if (detail === 'aucun_achat_depuis' && propres === REFUS_NEGOCIATION) return new ErreurPorte(REFUS_NEGOCIATION[detail][0], detail, phraseAucunAchatDepuis(d?.date_reference));
    if (Object.hasOwn(propres, detail)) { const [statut, message] = propres[detail]; return new ErreurPorte(statut, detail, message); }
    if (Object.hasOwn(DETAILS_REFUS, detail)) { const [statut, message] = DETAILS_REFUS[detail]; return new ErreurPorte(statut, detail, message); }
    // A1 : un refus SANS code de la base (creer_agence_et_fournisseur de 005) : le code de l'action, celui que n8n rendait.
    if (!detail && def?.refusSansCode) { const [statut, message] = DETAILS_REFUS[def.refusSansCode]; return new ErreurPorte(statut, def.refusSansCode, message); }
    return new ErreurPorte(400, 'refus_base', MESSAGE_REFUS_BASE);
  }
  const doublon = def?.doublon ?? null;
  if (code === '23505' && doublon && Object.hasOwn(DETAILS_REFUS, doublon)) { const [statut, message] = DETAILS_REFUS[doublon]; return new ErreurPorte(statut, doublon, message); }
  // A1 : une clé étrangère absente (23503, par exemple un rapprochement vers un article qui n'existe plus) : le code que n8n rendait.
  if (code === '23503' && def?.cleEtrangere) { const [statut, message] = DETAILS_REFUS[def.cleEtrangere]; return new ErreurPorte(statut, def.cleEtrangere, message); }
  if (code === '42501') return new ErreurPorte(403, 'acces_base', MESSAGE_ACCES_BASE);
  // C2 (15/12/2026) : une unité d'article interne hors liste, quelle que soit l'action (traduite sur le NOM de la contrainte). Tout autre 23514 reste « la base a un souci ».
  if (estUniteInconnue(e)) return new ErreurPorte(400, 'unite_inconnue', MESSAGE_UNITE_INCONNUE);
  return new ErreurPorte(500, 'erreur_base', MESSAGE_SOUCI);
}

/**
 * Réponse d'une action réussie. `rend` texte (A18) : l'identifiant créé, sous le même nom que la réponse du service d'avant (ex. article_reference_id), seulement
 * s'il a la forme d'un uuid. `rend` objet (A1, creer_agence) : plusieurs valeurs d'UNE ligne rendue par la fonction, chacune seulement si elle a la bonne forme.
 * Jamais une valeur inventée.
 */
function reponseDe(def, rendu) {
  if (def.lecturePersonnes) return rendu; // 220 : déjà mise en forme (liste fermée de clés), achats-personnes.js
  if (def.comptage === 'choisir') return reponseComptage(rendu); // 145
  if (def.comptage === 'essai') return reponseEssaiComptage(rendu); // 145
  if (def.rendHeures) return reponseHeures(rendu); // 208
  if (def.rendVendu) return typeof rendu === 'string' && UUID.test(rendu) ? { ok: true, id: rendu } : { ok: true, ...(rendu === 'inchange' ? { inchange: true } : {}) }; // 187
  if (def.rendCorrection) return reponseCorrection(rendu, def.rendCorrection); // M16 : la base rend un objet (jsonb)
  if (def.rendAppel) return reponseAppel(rendu); // 079 : la base rend un objet (jsonb)
  if (def.rendHausses) return reponseHausses(rendu); // 118
  if (def.rendNegociation) return reponseNegociation(rendu); // 156
  if (def.rendAffectation) return reponseAffectation(rendu); // 100 : la base rend un objet (jsonb)
  if (def.rendTache) return reponseAffectation(rendu, REPONSES_TACHE); // 245
  if (def.rendRejet) return reponseRejet(rendu); // 113
  if (def.rendChangementAgence) return reponseChangementAgence(rendu); // 143
  if (def.rendAgencePosee) return reponseAgencePosee(rendu); // 175
  if (def.rendSaisieMain) return reponseSaisieMain(rendu); // 121
  if (def.rendSaisieBon) return reponseSaisieBon(rendu); // 233
  if (def.rendMemeNon) return { ok: true, ...comptageSaisie(rendu) }; // 189
  if (def.rendMemeOui) return reponseMemeOui(rendu); // 128
  if (def.rendTrancherEcart) return reponseTrancherEcart(rendu); // 128
  if (def.rendDefaireMeme) return reponseDefaireMeme(rendu); // 198
  if (def.rendPointAcquitte) return reponsePointAcquitte(rendu); // 142
  if (def.rendLienBl) return reponseLienBl(rendu); // 157
  if (def.rendAnnulationAcquittement) return reponseAnnulationAcquittement(rendu); // 142
  if (def.rendAnnulationRejet) return reponseAnnulationRejet(rendu); // 113
  if (!def.rend) return { ok: true };
  if (typeof def.rend === 'string') return typeof rendu === 'string' && UUID.test(rendu) ? { ok: true, [def.rend]: rendu } : { ok: true };
  const ligne = Array.isArray(rendu) ? rendu[0] : rendu;
  const r = { ok: true };
  if (!objetSimple(ligne)) return r;
  for (const [nom, [colonne, sorte]] of Object.entries(def.rend)) {
    const v = ligne[colonne];
    const bonne = sorte === 'uuid' ? typeof v === 'string' && UUID.test(v) : typeof v === 'boolean';
    if (bonne) r[nom] = v;
  }
  return r;
}

/**
 * 079 : la réponse de « noter un appel » (jsonb de la base) en LISTE BLANCHE : appel_id (uuid) et articles (decision_id uuid, ferme booléen, prix nombre ou null,
 * a_relancer_le AAAA-MM-JJ ou null). Un article mal formé n'est pas rendu ; jamais une valeur inattendue renvoyée à l'écran.
 */
export function reponseAppel(rendu) {
  const r = { ok: true };
  if (!objetSimple(rendu)) return r;
  if (typeof rendu.appel_id === 'string' && UUID.test(rendu.appel_id)) r.appel_id = rendu.appel_id;
  const jour = (v) => typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v) && dateExiste(v);
  r.articles = (Array.isArray(rendu.articles) ? rendu.articles : [])
    .filter((a) => objetSimple(a) && typeof a.decision_id === 'string' && UUID.test(a.decision_id) && typeof a.ferme === 'boolean')
    .slice(0, 500)
    .map((a) => ({ decision_id: a.decision_id, ferme: a.ferme, prix: typeof a.prix === 'number' && Number.isFinite(a.prix) ? a.prix : null,
      a_relancer_le: jour(a.a_relancer_le) ? a.a_relancer_le : null }));
  return r;
}

/**
 * 118 : la réponse de « accepter plusieurs hausses » (jsonb de la base) en LISTE BLANCHE : decision_ids (25 uuid au plus, chaque valeur vérifiée) et nb (entier >= 0 : le nombre
 * d'articles du lot, pas le nombre de lignes écrites). Une valeur mal formée n'est pas rendue (jsonb mal formé : { ok: true, decision_ids: [], nb: 0 }).
 */
export function reponseHeures(rendu) {
  const n = (v) => (Number.isSafeInteger(v) && v >= 0 ? v : null);
  const ecrites = objetSimple(rendu) ? n(rendu.ecrites) : null;
  const inchangees = objetSimple(rendu) ? n(rendu.inchangees) : null;
  return ecrites === null || inchangees === null ? { ok: true, ecrites: 0, inchangees: 0 } : { ok: true, ecrites, inchangees };
}

export function reponseHausses(rendu) {
  const r = { ok: true, decision_ids: [], nb: 0 };
  if (!objetSimple(rendu)) return r;
  if (Array.isArray(rendu.decision_ids)) r.decision_ids = rendu.decision_ids.filter((x) => typeof x === 'string' && UUID.test(x)).slice(0, HAUSSES_LOT_MAX);
  if (Number.isSafeInteger(rendu.nb) && rendu.nb >= 0) r.nb = rendu.nb;
  return r;
}

/**
 * 156 : la réponse de proposer, ouvrir et régler une négociation (jsonb de la base) en LISTE BLANCHE. Une clé absente de la réponse de la base n'est pas rendue ; une valeur de
 * mauvaise forme n'est pas rendue non plus ; une valeur VIDE de la base reste vide (null : « inconnu »), jamais 0.
 */
const parmi = (...liste) => (v) => liste.includes(v);
const nombreFini = (v) => typeof v === 'number' && Number.isFinite(v);
const entierPositif = (v) => Number.isSafeInteger(v) && v >= 0;
const FORMES_NEGOCIATION = Object.freeze({
  decision_id: 'uuid', carnet_id: 'uuid', facture_id: 'uuid', cas: parmi('proposition', 'aucune_hausse'), facture_reliee_par: parmi('personne', 'date'),
  date_reference: dateExiste, reference_date: dateExiste, prix_reference: nombreFini, total_euros: nombreFini, nb_achats: entierPositif, nb_hors_unite: entierPositif,
  origine_reference: parmi('achat', 'premier_achat', 'tape', 'prix_convenu', 'aucun'), etat: (v) => typeof v === 'string' && /^[a-z_]{1,40}$/.test(v),
  unite: (v) => typeof v === 'string' && v.length >= 1 && v.length <= 60, deja_ouverte: (v) => typeof v === 'boolean',
  // 163 : ce que la fenêtre « Ouvrir la négociation » affiche. La clé facture_numero dit à l'écran que la base est à jour : elle n'est jamais retirée (numéro illisible : vide).
  facture_numero: (v) => typeof v === 'string' && v.length >= 1 && v.length <= 200, facture_date: dateExiste, facture_prix: nombreFini,
  quantite_12_mois: nombreFini, enjeu_an: (v) => nombreFini(v) && v >= 0, date_plancher: dateExiste,
});
export function reponseNegociation(rendu) {
  const r = { ok: true };
  if (!objetSimple(rendu)) return r;
  for (const [cle, forme] of Object.entries(FORMES_NEGOCIATION)) {
    if (!Object.hasOwn(rendu, cle)) continue;
    const v = rendu[cle];
    if (v === null) r[cle] = null;
    else if (forme === 'uuid') { if (typeof v === 'string' && UUID.test(v)) r[cle] = v.toLowerCase(); }
    else if (forme(v)) r[cle] = v;
    else if (cle === 'facture_numero') r[cle] = null;
  }
  return r;
}

/** 100 (AF1) : la réponse d'affecter_facture (jsonb de la base) en LISTE BLANCHE : resultat (ecrit | deja_pose | comme_au_dessus), ordre (entier positif ou null), reponse. */
export function reponseAffectation(rendu, reponses = REPONSES_AFFECTATION) {
  const r = { ok: true };
  if (!objetSimple(rendu)) return r;
  if (['ecrit', 'deja_pose', 'comme_au_dessus'].includes(rendu.resultat)) r.resultat = rendu.resultat;
  const ordre = typeof rendu.ordre === 'string' && /^\d{1,15}$/.test(rendu.ordre) ? Number(rendu.ordre) : rendu.ordre;
  r.ordre = Number.isSafeInteger(ordre) && ordre >= 1 ? ordre : null;
  if (typeof rendu.reponse === 'string' && reponses.includes(rendu.reponse)) r.reponse = rendu.reponse;
  return r;
}

/**
 * 189 : la saisie compte-t-elle ? { compte, raison, message } : raison = un code simple (null si elle compte), message = sa phrase. Rien (objet vide) si la base ne le dit pas (sans 189).
 * Au moment du « Non », la raison peut être un refus de la base (chantier terminé depuis…) : sa phrase, ou la phrase générale.
 */
/** Maison où une facture ne compte pas encore toute seule : rien d'anormal à dire après une saisie, un « Non » ou un « Oui » (relecture Fable du lot 1, point 6). */
export const MESSAGE_SAISIE_PAS_ALLUME = 'La facture est enregistrée, à traiter comme les autres.';
export function comptageSaisie(rendu) {
  if (!objetSimple(rendu) || typeof rendu.compte !== 'boolean') return {};
  if (rendu.compte) return { compte: true, raison: null };
  const raison = typeof rendu.raison === 'string' && /^[a-z_]{1,60}$/.test(rendu.raison) ? rendu.raison : null;
  if (raison === 'pas_allume') return { compte: false, raison, message: MESSAGE_SAISIE_PAS_ALLUME };
  // A4 : des points à vérifier : la phrase et les points du comptage (mis en liste blanche par reponseComptage).
  if (raison === 'controles') return { compte: false, raison, message: typeof rendu.message === 'string' && rendu.message ? rendu.message.slice(0, 500) : MESSAGE_PAS_COMPTEE, points: reponseComptage({ comptee: false, raison, points: rendu.points }).points };
  const message = (raison && Object.hasOwn(MESSAGES_PAS_COMPTEE, raison) && MESSAGES_PAS_COMPTEE[raison]) || (raison && Object.hasOwn(REFUS_SAISIE_MAIN, raison) && REFUS_SAISIE_MAIN[raison][1]) || MESSAGE_PAS_COMPTEE;
  return { compte: false, raison, message };
}
/**
 * 121 : la réponse de factures_saisir_main en LISTE BLANCHE : facture_id (uuid) et avertissements (liste fermée AVERTISSEMENTS_SAISIE_MAIN, sans doublon) ; 189 : compte, raison, message
 * et meme_possible (les factures déjà arrivées qui sont peut-être la même : uuid, 20 au plus).
 */
export function reponseSaisieMain(rendu) {
  const r = { ok: true };
  if (!objetSimple(rendu)) return r;
  if (typeof rendu.facture_id === 'string' && UUID.test(rendu.facture_id)) r.facture_id = rendu.facture_id.toLowerCase();
  r.avertissements = Array.isArray(rendu.avertissements) ? [...new Set(rendu.avertissements.filter((x) => AVERTISSEMENTS_SAISIE_MAIN.includes(x)))] : [];
  const c = comptageSaisie(rendu);
  if (Object.hasOwn(c, 'compte')) Object.assign(r, c, { meme_possible: (Array.isArray(rendu.meme_possible) ? rendu.meme_possible : []).filter((x) => typeof x === 'string' && UUID.test(x)).slice(0, 20).map((x) => x.toLowerCase()) });
  return r;
}
/** 128 : la réponse de factures_confirmer_meme en LISTE BLANCHE : facture_id et rejetee_id (uuid), lecture (en_attente), ancien statut de la facture reçue, suivis en cours (entier >= 0) ; 191 : compte, raison et message (rien sur une base sans 191). */
export function reponseMemeOui(rendu) {
  const r = { ok: true };
  if (!objetSimple(rendu)) return r;
  for (const cle of ['facture_id', 'rejetee_id']) if (typeof rendu[cle] === 'string' && UUID.test(rendu[cle])) r[cle] = rendu[cle].toLowerCase();
  r.lecture = 'en_attente';
  if (['a_valider', 'acceptee'].includes(rendu.autre_ancien_statut)) r.autre_ancien_statut = rendu.autre_ancien_statut;
  r.autre_suivis_en_cours = Number.isSafeInteger(rendu.autre_suivis_en_cours) && rendu.autre_suivis_en_cours >= 0 ? rendu.autre_suivis_en_cours : 0;
  return Object.assign(r, comptageSaisie(rendu));
}
/**
 * 198 (R9d) : la réponse de factures_defaire_meme en LISTE BLANCHE : facture_id (la saisie) et recue_id (uuid), deja_fait, recue_retour (acceptee | a_traiter | inchangee), saisie_compte,
 * lignes_archivees (entier >= 0), champs_remis (date, HT, TVA, TTC) ; les raisons sont des codes simples, chacune avec sa phrase (recue_message, saisie_message).
 */
export function reponseDefaireMeme(rendu) {
  const r = { ok: true };
  if (!objetSimple(rendu)) return r;
  for (const cle of ['facture_id', 'recue_id']) if (typeof rendu[cle] === 'string' && UUID.test(rendu[cle])) r[cle] = rendu[cle].toLowerCase();
  r.deja_fait = rendu.deja_fait === true;
  if (r.deja_fait) return r;
  if ([...RETOURS_ANNULATION_REJET, 'inchangee'].includes(rendu.recue_retour)) r.recue_retour = rendu.recue_retour;
  const recue = reponseAnnulationRejet({ raison: rendu.recue_raison });
  r.recue_raison = recue.raison;
  if (recue.raison_message) r.recue_message = recue.raison_message;
  if (typeof rendu.saisie_compte === 'boolean') {
    const saisie = comptageSaisie({ compte: rendu.saisie_compte, raison: rendu.saisie_raison });
    r.saisie_compte = saisie.compte;
    r.saisie_raison = saisie.raison;
    if (saisie.message) r.saisie_message = saisie.message;
  }
  r.lignes_archivees = Number.isSafeInteger(rendu.lignes_archivees) && rendu.lignes_archivees >= 0 ? rendu.lignes_archivees : 0;
  const permis = ['date_facture', 'montant_ht', 'montant_tva', 'montant_ttc'];
  r.champs_remis = Array.isArray(rendu.champs_remis) ? [...new Set(rendu.champs_remis.filter((x) => permis.includes(x)))] : [];
  return r;
}
/** 142 : la réponse de factures_acquitter_point en LISTE BLANCHE : id (uuid) et deja_acquitte (booléen ; faux si absent). Jamais le constat ni la raison. */
export function reponsePointAcquitte(rendu) {
  const r = { ok: true };
  if (!objetSimple(rendu)) return r;
  if (typeof rendu.id === 'string' && UUID.test(rendu.id)) r.id = rendu.id.toLowerCase();
  r.deja_acquitte = rendu.deja_acquitte === true;
  return r;
}
/** 233 : la réponse de saisir_bon_main en LISTE BLANCHE : bl_recu_id (uuid) et avertissements (liste fermée AVERTISSEMENTS_SAISIE_BON, sans doublon). */
export function reponseSaisieBon(rendu) {
  const r = { ok: true };
  if (!objetSimple(rendu)) return r;
  if (typeof rendu.bl_recu_id === 'string' && UUID.test(rendu.bl_recu_id)) r.bl_recu_id = rendu.bl_recu_id.toLowerCase();
  r.avertissements = Array.isArray(rendu.avertissements) ? [...new Set(rendu.avertissements.filter((x) => AVERTISSEMENTS_SAISIE_BON.includes(x)))] : [];
  return r;
}
/**
 * 157 : la réponse des cinq gestes du rapprochement des BL en LISTE BLANCHE. Les phrases (raison_texte, alerte_texte) viennent de la base, jamais réécrites ici. L'avertissement
 * (« déjà sur une autre facture ») n'est rendu qu'entier et connu : code deja_lie, niveau orange, phrase.
 */
export function reponseLienBl(rendu) {
  const r = { ok: true };
  if (!objetSimple(rendu)) return r;
  if (['ecrit', 'deja_fait'].includes(rendu.resultat)) r.resultat = rendu.resultat;
  const ordre = typeof rendu.ordre === 'string' && /^\d{1,15}$/.test(rendu.ordre) ? Number(rendu.ordre) : rendu.ordre;
  r.ordre = Number.isSafeInteger(ordre) && ordre >= 1 ? ordre : null;
  const phrase = (v) => typeof v === 'string' && v.length > 0 && v.length <= 600;
  if (['lie', 'propose', 'cite_sans_recu', 'recu_sans_cite'].includes(rendu.sens)) r.sens = rendu.sens;
  if (typeof rendu.raison === 'string' && /^[a-z_]{1,40}$/.test(rendu.raison)) r.raison = rendu.raison;
  if (phrase(rendu.raison_texte)) r.raison_texte = rendu.raison_texte;
  if (rendu.avertissement === 'deja_lie' && rendu.alerte_niveau === 'orange' && phrase(rendu.alerte_texte)) {
    Object.assign(r, { avertissement: 'deja_lie', alerte_niveau: 'orange', alerte_texte: rendu.alerte_texte });
    if (typeof rendu.autre_facture_id === 'string' && UUID.test(rendu.autre_facture_id)) r.autre_facture_id = rendu.autre_facture_id.toLowerCase();
    if (phrase(rendu.autre_facture_numero)) r.autre_facture_numero = rendu.autre_facture_numero;
  }
  return r;
}
/** 142 : la réponse de factures_annuler_acquittement en LISTE BLANCHE : id (uuid). */
export function reponseAnnulationAcquittement(rendu) {
  const r = { ok: true };
  if (!objetSimple(rendu)) return r;
  if (typeof rendu.id === 'string' && UUID.test(rendu.id)) r.id = rendu.id.toLowerCase();
  return r;
}
/** 128 : la réponse de factures_trancher_ecart_saisie en LISTE BLANCHE : champ et choix (listes fermées), champs remis (liste fermée : date, HT, TVA, TTC). */
export function reponseTrancherEcart(rendu) {
  const r = { ok: true };
  if (!objetSimple(rendu)) return r;
  if (CHAMPS_ECART_SAISIE.includes(rendu.champ)) r.champ = rendu.champ;
  if (CHOIX_ECART_SAISIE.includes(rendu.choix)) r.choix = rendu.choix;
  const permis = ['date_facture', 'montant_ht', 'montant_tva', 'montant_ttc'];
  r.champs_remis = Array.isArray(rendu.champs_remis) ? [...new Set(rendu.champs_remis.filter((x) => permis.includes(x)))] : [];
  return r;
}
/**
 * 143 : la réponse de changer_agence_facture en LISTE BLANCHE : ancienne_agence_id et agence_id (uuid), fournisseur_change (booléen), lignes_rattachees et
 * suivis_en_cours (entiers >= 0), avertissements (codes simples). Jamais une valeur inventée : une valeur de mauvaise forme est absente (ou 0 / false / []).
 */
export function reponseChangementAgence(rendu) {
  const r = { ok: true };
  if (!objetSimple(rendu)) return r;
  for (const k of ['ancienne_agence_id', 'agence_id']) if (typeof rendu[k] === 'string' && UUID.test(rendu[k])) r[k] = rendu[k].toLowerCase();
  r.fournisseur_change = rendu.fournisseur_change === true;
  for (const k of ['lignes_rattachees', 'suivis_en_cours']) r[k] = Number.isSafeInteger(rendu[k]) && rendu[k] >= 0 ? rendu[k] : 0;
  r.avertissements = Array.isArray(rendu.avertissements) ? [...new Set(rendu.avertissements.filter((x) => typeof x === 'string' && /^[a-z0-9_]{1,64}$/.test(x)))] : [];
  return r;
}
/** 175 : la réponse de poser_agence_facture en LISTE BLANCHE : agence_id (uuid : la cible si l'agence choisie avait été fusionnée) et deja (elle y était, rien n'a été écrit). Remise « À choisir » : pas d'agence_id. */
export function reponseAgencePosee(rendu) {
  const r = { ok: true };
  if (!objetSimple(rendu)) return r;
  if (typeof rendu.agence_id === 'string' && UUID.test(rendu.agence_id)) r.agence_id = rendu.agence_id.toLowerCase();
  r.deja = rendu.deja === true;
  return r;
}
/** 113 : la réponse de rejeter_facture en LISTE BLANCHE : statut (refusee), ancien_statut (a_valider | acceptee), suivis_en_cours (entier >= 0). */
export function reponseRejet(rendu) {
  const r = { ok: true };
  if (!objetSimple(rendu)) return r;
  if (rendu.statut === 'refusee') r.statut = 'refusee';
  if (['a_valider', 'acceptee'].includes(rendu.ancien_statut)) r.ancien_statut = rendu.ancien_statut;
  r.suivis_en_cours = Number.isSafeInteger(rendu.suivis_en_cours) && rendu.suivis_en_cours >= 0 ? rendu.suivis_en_cours : 0;
  return r;
}
/**
 * 113 : la réponse de annuler_rejet_facture en LISTE BLANCHE : retour (acceptee | a_traiter) et raison (un code simple de la base, ou null), traduite en phrase
 * (raison_message) avec les cartes connues ; une raison inconnue donne la phrase générale, jamais le code brut seul.
 */
export function reponseAnnulationRejet(rendu) {
  const r = { ok: true };
  if (!objetSimple(rendu)) return r;
  if (RETOURS_ANNULATION_REJET.includes(rendu.retour)) r.retour = rendu.retour;
  const raison = typeof rendu.raison === 'string' && /^[a-z0-9_]{1,64}$/.test(rendu.raison) ? rendu.raison : null;
  r.raison = raison;
  if (raison) {
    const carte = MESSAGES_RAISON_REMISE[raison] ?? (Object.hasOwn(DETAILS_AGENCE_REMISE, raison) ? DETAILS_AGENCE_REMISE[raison]
      : (Object.hasOwn(DETAILS_REFUS, raison) ? DETAILS_REFUS[raison] : null));
    r.raison_message = carte ? carte[1] : MESSAGE_REMISE_IMPOSSIBLE;
  }
  return r;
}
/** Annuler un rejet remet l'agence d'avant : `annuler_rejet_facture` (113) recopie la règle de `decider_facture` sans l'appeler ; ses refus, en français. */
const DETAILS_AGENCE_REMISE = Object.freeze({
  agence_introuvable: [409, 'Cette agence n’existe pas : choisis-en une autre.'],
  agence_inactive: [409, 'Cette agence n’est plus active : choisis une autre agence.'],
  motif_obligatoire: [409, 'Explique pourquoi tu comptes la facture malgré l’alerte (au moins 3 caractères).'],
  // A80 (041) : un IBAN déclaré faux avant le 12/12/2026 pour un autre fournisseur (blocage résiduel de la base).
  iban_faux_ailleurs_non_confirme: [409, MESSAGE_IBAN_FAUX_AILLEURS],
});
export const MESSAGE_REMISE_IMPOSSIBLE = 'La facture est revenue « à traiter » : choisis de nouveau son agence.';
const MESSAGES_RAISON_REMISE = Object.freeze({
  doublon_deja_acceptee: [409, 'Une autre facture avec ce numéro a déjà son agence : celle-ci reste à traiter.'],
  remise_impossible: [409, MESSAGE_REMISE_IMPOSSIBLE],
  // 191 : elle ne revient pas compter à côté d'une autre.
  meme_facture_a_trancher: [409, `La facture est revenue « à traiter ». ${MESSAGES_PAS_COMPTEE.meme_facture_a_trancher}`],
  meme_facture_confirmee: [409, `La facture est revenue « à traiter ». ${MESSAGES_PAS_COMPTEE.meme_facture_confirmee}`],
  saisie_en_double: [409, 'La facture est revenue « à traiter » : la même saisie (même fournisseur, même montant, même date) compte déjà. Si ce sont bien deux factures, acquitte le point « Doublon » ; sinon, rejette-la.'],
  refus_base: [409, MESSAGE_REMISE_IMPOSSIBLE],
});

const MESSAGE_SOUCI_MODULES = 'La base a un souci, réessaie dans un instant.';

/** A49 : la réponse de l'annuaire, liste blanche de champs et de formes (jamais une valeur inattendue renvoyée à l'écran). */
export function reponseAnnuaire(r) {
  if (!objetSimple(r) || r.disponible !== true) return { ok: true, disponible: false };
  if (r.trouve !== true) return { ok: true, disponible: true, trouve: false };
  const texte = (v) => (typeof v === 'string' && v.trim() && v.length <= 200 ? v.trim() : null);
  return { ok: true, disponible: true, trouve: true, nom: texte(r.nom), ville: texte(r.ville), actif: typeof r.actif === 'boolean' ? r.actif : null };
}

/**
 * Fabrique le service. Tout est injecté (testable avec un faux `pg`) :
 *  - lireConfiguration : async → configuration de la porte (lève ConfigurationAbsente) ;
 *  - ouvrirConnexion(config) : async → { interroger, liberer } (base/cloudsql.js) ;
 *  - estCompteAutorise(email) : async → vrai si l'e-mail (minuscules) est un compte autorisé de la maison (voies d'assistant ; absent = refus, fermé par défaut) ;
 *  - chercherEntreprise(numero) : async → { disponible, trouve, nom, ville, actif } (A49, base/annuaire-entreprises.js ; absent = annuaire indisponible) ;
 *  - maintenant : horloge (ms) ; journal(evenement) : { action, statut, code, dureeMs } seulement.
 * Rend `{ executer(appelant, demande), actions, actionsABlanc }` ; `appelant` = { voie, email, avantEcriture, aBlanc } (email : vérifié par l'appelant ; avantEcriture : async, facultatif,
 * appelé APRÈS les contrôles de la demande et AVANT d'ouvrir la base : plafonds du jeton de l'assistant). `demande` = { action, ...clés de l'action }.
 * `aBlanc: true` (essai à blanc, posé par la porte d'après un EN-TÊTE, jamais lu dans la demande) : la transaction est annulée et la réponse porte `a_blanc: true` ; réservé à la voie de
 * l'écran et aux comptes de `comptesEssai` (les mêmes que la case « fournisseur d'essai »), dans une maison dont le secret porte `essai_a_blanc: true` ; sinon refus 403 avant la base.
 * Succès : `{ ok: true }` (plus ce que rend une action qui crée). Refus : lève ErreurPorte (statut, code, message ; la porte la rend telle quelle, le MCP la traduit).
 */
// 145 : `controlesFacture` = { contexte(cx, cat, factureId, agenceId), lireIdentite(), calculer? } : de quoi RECALCULER les contrôles d'une facture comme la fiche
// (assistant-achats.js, contexteComptage) et l'identité de l'espace pour l'essai chiffré. Absent : `choisir_agence_facture` et `compter_essai` répondent « pas encore branché »
// (503), avant la base ; rien d'autre ne change.
export function creerServiceAchatsBase({ lireConfiguration, ouvrirConnexion, estCompteAutorise = null, chercherEntreprise = null, comptesEssai = [], maintenant = Date.now, journal = () => {},
  controlesFacture = null, fournisseursFermes = null, personnesFermees = null }) {
  const titulairesEssai = Object.freeze((Array.isArray(comptesEssai) ? comptesEssai : []).filter((e) => typeof e === 'string' && e.includes('@')).map((e) => e.trim().toLowerCase()));
  const acces = creerAccesBase({ ouvrirConnexion, maintenant, comptesEssaiABlanc: titulairesEssai });
  const reperesVus = new Set(); // 100 : les bases où la fonction repère a été vue (on ne garde que le « oui »)

  async function executer(appelant, demande) {
    const debut = maintenant();
    const d = objetSimple(demande) ? demande : {};
    const action = typeof d.action === 'string' && Object.hasOwn(DEFINITIONS, d.action) ? d.action : null;
    const aBlanc = appelant?.aBlanc === true;
    // `nombres` (145, l'essai chiffré) : des nombres seulement, jamais un nom, un montant ni un numéro.
    const noter = (statut, code, nombres = null) => journal({ action: action ?? 'inconnue', statut, ...(code ? { code: String(code).slice(0, 40) } : {}), dureeMs: maintenant() - debut,
      ...(nombres ? Object.fromEntries(Object.entries(nombres).filter(([k, v]) => NOMBRES_JOURNAL.includes(k) && Number.isSafeInteger(v))) : {}) });
    const refuser = (erreur) => { noter(erreur.statut >= 500 ? 'erreur' : 'refus', erreur.code); throw erreur; };

    // 1. Voie, action et demande : contrôlées AVANT de lire la configuration et d'ouvrir la base.
    if (!VOIES_ACHATSBASE.includes(appelant?.voie)) refuser(new ErreurPorte(403, 'voie_refusee', MESSAGE_ACCES_REFUSE));
    if (!action) refuser(new ErreurPorte(404, 'action_inconnue', MESSAGE_ACTION_INCONNUE));
    const def = DEFINITIONS[action];
    if (!objetSimple(demande) || Object.keys(d).some((k) => k !== 'action' && !Object.hasOwn(def.cles, k))) refuser(new ErreurPorte(400, 'demande_invalide', MESSAGE_DEMANDE_INVALIDE));
    const malFormee = Object.entries(def.cles).find(([k, sorte]) => !valeurPermise(sorte, d[k]))?.[0];
    if (malFormee) {
      // 187 (`refusValeur`) : le code et la phrase propres à cette valeur ; sinon le refus commun.
      const code = def.refusValeur?.[malFormee];
      refuser(code ? new ErreurPorte(DETAILS_PAR_ACTION[action][code][0], code, DETAILS_PAR_ACTION[action][code][1]) : new ErreurPorte(400, 'demande_invalide', MESSAGE_DEMANDE_INVALIDE));
    }
    // A40 : un champ qui ne change jamais (le code d'un chantier) est refusé ici, même s'il porte la valeur actuelle.
    if (def.champsFiges && Object.keys(d.champs).some((k) => def.champsFiges.includes(k))) refuser(new ErreurPorte(409, 'chantier_code_fige', MESSAGE_CODE_CHANTIER_FIGE));
    // M16 : corriger ce qui a été lu : liste POSITIVE des voies (l'écran et les assistants), puis la forme de chaque valeur, avant la base.
    if (def.correction && !VOIES_CORRECTION.includes(appelant.voie)) refuser(new ErreurPorte(403, 'voie_refusee', MESSAGES_CORRECTION.voie_refusee[1]));
    const malForme = def.controle?.(d);
    if (malForme) refuser(new ErreurPorte(malForme.statut, malForme.code, malForme.message));
    // Les gestes d'une personne (IBAN, décisions, rapprochements) : jamais par n8n (la base exige un e-mail dans confirme_par, decide_par, valide_par…).
    // 044 : un réglage de l'écran (la période des Achats) : jamais par n8n ni par un assistant, avant la base.
    if (def.ecranSeulement && appelant.voie !== 'navigateur') refuser(new ErreurPorte(403, 'reglage_par_ecran', def.messageEcran ?? MESSAGE_REGLAGE_PAR_ECRAN));
    if (def.personne && appelant.voie === 'n8n') refuser(new ErreurPorte(403, 'personne_obligatoire', MESSAGE_PERSONNE));
    if ((toucheVend(action, d) || toucheSousTraitant(action, d) || toucheFicheClient(action, d)) && appelant.voie === 'n8n') refuser(new ErreurPorte(403, 'personne_obligatoire', MESSAGE_PERSONNE));   // 110, 211, 213
    // A66 : une clé facultative pour la forme ('uuid?') mais obligatoire pour l'action : refus avec son propre code, avant la base.
    if (def.obligatoires) {
      const manquante = Object.keys(def.obligatoires).find((k) => d[k] === undefined || d[k] === null);
      if (manquante) {
        const code = def.obligatoires[manquante];
        // 143 : la phrase propre à l'action d'abord (changer_agence : a_change), sinon la carte commune.
        const carte = Object.hasOwn(DETAILS_PAR_ACTION, action) && Object.hasOwn(DETAILS_PAR_ACTION[action], code) ? DETAILS_PAR_ACTION[action][code] : DETAILS_REFUS[code];
        refuser(new ErreurPorte(carte[0], code, carte[1]));
      }
    }

    // 2. Qui : jamais lu dans la demande.
    let qui;
    if (appelant.voie === 'n8n') qui = UTILISATEUR_N8N;
    else {
      qui = typeof appelant.email === 'string' ? appelant.email.trim().toLowerCase() : '';
      if (!qui || !qui.includes('@')) refuser(new ErreurPorte(403, 'acces_refuse', MESSAGE_ACCES_REFUSE));
    }
    // Achats réservés au titulaire : créer un fournisseur et cocher « Sous-traitant » (aussi depuis Échéances) sont refusés aux autres comptes.
    if (appelant.voie !== 'n8n' && (action === 'creer_fournisseur' || toucheSousTraitant(action, d)) && typeof fournisseursFermes === 'function') {
      let ferme;
      try { ferme = await fournisseursFermes(qui); } catch { refuser(new ErreurPorte(503, 'modules_illisibles', MESSAGE_SOUCI_MODULES)); }
      if (ferme) refuser(new ErreurPorte(403, 'achats_reserves', MESSAGE_ACHATS_RESERVES));
    }
    // 220 : les personnes des heures : ouvertes seulement si le contrôle est branché ET dit « ouvert » (fermé par défaut). Réglage illisible = lève.
    const personnesOuvertes = async () => typeof personnesFermees === 'function' && (await personnesFermees(qui)) === false;
    if (def.heuresReservees) {
      let ouvertes;
      try { ouvertes = await personnesOuvertes(); } catch { refuser(new ErreurPorte(503, 'modules_illisibles', MESSAGE_SOUCI_MODULES)); }
      if (!ouvertes) refuser(new ErreurPorte(403, 'personnes_reservees', MESSAGE_PERSONNES_RESERVEES));
    }
    // A41 : la case « fournisseur d'essai » : voie de l'écran ET compte de Jérôme (liste fermée), sinon refus avant tout (ni plafond consommé, ni base ouverte).
    if (toucheEssai(action, d) && !(appelant.voie === 'navigateur' && titulairesEssai.includes(qui))) refuser(new ErreurPorte(403, 'essai_reserve', MESSAGE_ESSAI_RESERVE));
    // 138 : la source des contrôles des factures : même règle (écran ET compte du titulaire).
    if (action === 'regler_controles_factures_source' && !(appelant.voie === 'navigateur' && titulairesEssai.includes(qui))) refuser(new ErreurPorte(403, 'controles_source_reserve', MESSAGE_CONTROLES_SOURCE_RESERVE));
    // 187 : le mode de la rentabilité : même règle (écran ET compte de l'administrateur de l'appli).
    if (action === 'regler_mode_rentabilite' && !(appelant.voie === 'navigateur' && titulairesEssai.includes(qui))) refuser(new ErreurPorte(403, 'mode_rentabilite_reserve', MESSAGE_MODE_RENTABILITE_RESERVE));
    // 145 : l'essai chiffré : même règle (écran ET compte du titulaire). Les deux gestes du comptage ont besoin du recalcul des contrôles : pas branché = refus avant la base.
    if (action === 'compter_essai' && !(appelant.voie === 'navigateur' && titulairesEssai.includes(qui))) refuser(new ErreurPorte(403, 'comptage_essai_reserve', MESSAGE_ESSAI_COMPTAGE_RESERVE));
    if (def.comptage && typeof (def.comptage === 'essai' ? controlesFacture?.lireIdentite : controlesFacture?.contexte) !== 'function') refuser(new ErreurPorte(503, 'pas_branche', MESSAGE_COMPTAGE_PAS_BRANCHE));
    // Voies d'assistant : compte autorisé de la maison exigé ICI aussi (fermé par défaut : sans estCompteAutorise, ou s'il lève, c'est non).
    if (estVoieAssistant(appelant.voie)) {
      let autorise = false;
      try { autorise = typeof estCompteAutorise === 'function' && (await estCompteAutorise(qui)) === true; } catch { autorise = false; }
      if (!autorise) refuser(new ErreurPorte(403, 'acces_refuse', MESSAGE_ACCES_REFUSE));
    }

    // M16 : numéro, SIREN et SIRET par l'écran seulement. Un assistant reçoit où cliquer, avec la valeur qu'il proposait (jamais journalisée). La base le refuse aussi.
    const champEcran = def.champEcran?.(d);
    if (champEcran && appelant.voie !== 'navigateur') refuser(new ErreurPorte(409, 'champ_ecran_seulement', phraseOuCliquer(champEcran, typeof d.valeur === 'string' || typeof d.valeur === 'number' ? String(d.valeur).trim() : '')));

    // Essai à blanc : une action hors de la liste (l'annuaire, service extérieur) est refusée ICI, avant tout appel dehors.
    if (aBlanc && !ACTIONS_ACHATSBASE_A_BLANC.includes(action)) refuser(refusEssaiABlancImpossible());

    // 3. Plafonds de l'assistant (un refus de la demande ne consomme rien) ; une erreur du plafond remonte telle quelle.
    if (typeof appelant.avantEcriture === 'function') {
      try { await appelant.avantEcriture(); } catch (e) { noter('refus', 'limite'); throw e; }
    }

    // A49 : l'annuaire officiel (aucune base) ; jamais d'erreur : un annuaire muet, lent ou absent rend { disponible: false }.
    if (def.annuaire) {
      let r = null;
      try { r = typeof chercherEntreprise === 'function' ? await chercherEntreprise(d.numero.replace(/\s/g, '')) : null; } catch { r = null; }
      noter('ok');
      return reponseAnnuaire(r);
    }

    let config;
    try { config = await lireConfiguration(); } catch (e) {
      refuser(new ErreurPorte(503, e instanceof ConfigurationAbsente ? 'porte_non_branchee' : 'secret', MESSAGE_PAS_BRANCHEE));
    }

    // Essai à blanc : les deux verrous (champ du secret ; voie de l'écran + compte de Jérôme), AVANT d'ouvrir la base. `dansTransaction` les refait.
    if (aBlanc) { try { exigerEssaiABlanc(config, { voie: appelant.voie, utilisateur: qui }, titulairesEssai); } catch (e) { refuser(e); } }

    // 4. UNE transaction : la base applique sa règle et écrit qui (app.utilisateur, p_qui) et par où (app.par_ou). À blanc : la même, annulée à la fin (rollback).
    let rendu = null;
    const unEssai = () => acces.dansTransaction(config, { voie: appelant.voie, utilisateur: qui, ...(aBlanc ? { aBlanc: true } : {}) }, def.lectureSeule === true, async (cx, cat) => {
        const parQui = def.sansQui ? {} : { p_qui: qui };
        if (def.lecturePersonnes === 'facture') return lirePersonnesFacture(cx, cat, d.facture_id);
        if (def.lecturePersonnes === 'retenues') return lirePersonnesRetenues(cx, cat);
        // 220 : retirer un lien ou régler son étoile, quand il désigne une personne : la même réserve.
        if (ACTIONS_SUR_UN_LIEN.includes(action) && await lienDePersonne(cx, cat, d.id)) {
          let ouvertes;
          try { ouvertes = await personnesOuvertes(); } catch { throw new RefusComptage(503, 'modules_illisibles', MESSAGE_SOUCI_MODULES); }
          if (!ouvertes) throw new RefusComptage(403, 'personnes_reservees', MESSAGE_PERSONNES_RESERVEES);
        }
        // 220 : les compteurs d'une personne ne comptent que si l'appelant voyait la proposition. Dit par le serveur, jamais lu dans la demande ; un doute = rien n'est compté.
        if (ACTIONS_QUI_CHOISISSENT_UN_CHANTIER.includes(action) && appelant.voie !== 'n8n' && personnesInstallees(cat)) {
          let ouvertes = false;
          try { ouvertes = await personnesOuvertes(); } catch { /* rien n'est compté */ }
          if (ouvertes) await marquerPropositionVue(cx);
        }
        // 145 : rouvrir est refusé ICI quand l'interrupteur « plus de validation » est allumé (aucune requête de plus sur une base sans 145 : vu dans le catalogue).
        if (def.retiree && await sansValidationActif(cx, cat)) {
          throw new RefusComptage(409, def.retiree, MESSAGE_REOUVERTURE_RETIREE);
        }
        // 145 : choisir l'agence (recalcul des contrôles puis comptage) et l'essai chiffré (lecture seule) : compter-facture.js, dans CETTE transaction.
        if (def.comptage === 'choisir') return essayerDeCompter(cx, cat, { factureId: d.facture_id, agenceId: d.agence_id, qui }, { contexte: controlesFacture.contexte });
        if (def.comptage === 'essai') {
          if (!comptageInstalle(cat)) throw new ErreurPorte(404, 'fonction_inconnue', 'Fonction inconnue.');
          return compterEssai(cx, cat, { identite: await identiteAttendueEssai(controlesFacture.lireIdentite), ...(typeof controlesFacture.calculer === 'function' ? { calculer: controlesFacture.calculer } : {}) });
        }
        // F1 (26/12/2026) : jamais l'agence d'un autre fournisseur sur une facture à traiter.
        if (action === 'poser_agence' && await agenceRefusee(cx, cat, d.facture_id, d.agence_id)) throw new RefusComptage(409, 'agence_autre_fournisseur', MESSAGES_PAS_COMPTEE.agence_autre_fournisseur);
        // 093 : une étape `preparer(lire, d)` (lire la facture, calculer la clé du fournisseur) AVANT la fonction, dans la MÊME transaction. Fonction absente (base sans 093) : « pas encore installé »,
        // regardé dans le catalogue AVANT toute lecture (une lecture qui échoue dans une transaction ferait échouer les suivantes).
        let prepare;
        if (def.preparer) {
          if (!cat.fonctions.has(def.fonction)) throw new ErreurPorte(404, 'fonction_inconnue', 'Fonction inconnue.');
          prepare = await def.preparer(lecteurPreparation(cx, cat), d);
        }
        // I1 (PR 1143) : une reconnaissance abandonnée (facture d'origine refusée, de test ou introuvable) est retirée avant de reconnaître de nouveau, dans la MÊME transaction (même personne).
        for (const idRetire of prepare?.retirer ?? []) {
          if (!cat.fonctions.has('retirer_iban_reconnu')) throw new ErreurPorte(404, 'fonction_inconnue', 'Fonction inconnue.');
          const rr = sqlRpc('retirer_iban_reconnu', { p_id: idRetire, ...parQui }, cat);
          await cx.interroger(rr.sql, rr.valeurs);
        }
        // 100 : la fonction repère de la migration (to_regprocedure, jamais le catalogue de la porte) ; seul le « oui » est gardé en mémoire (par base).
        if (def.repere && !reperesVus.has(`${config.instance}/${config.base}/${def.fonction}`)) {
          if ((await cx.interroger(def.repere))?.rows?.[0]?.ok !== true) throw new ErreurPorte(404, 'fonction_inconnue', 'Fonction inconnue.');
          reperesVus.add(`${config.instance}/${config.base}/${def.fonction}`);
        }
        // 234 : l'agence d'un contact demandée à une base qui a les contacts (078) mais pas 234 (repère : sa fonction au nom neuf, vue dans le catalogue) : « pas encore
        // installée », avant toute écriture. Base sans 078 : la phrase des contacts, plus bas, comme avant.
        if (def.agenceContact?.(d) && cat.fonctions.has(def.fonction) && !cat.fonctions.has(FONCTION_CONTACT_AVEC_AGENCE)) throw new RefusComptage(503, 'pas_installe', MESSAGE_AGENCE_CONTACT_PAS_INSTALLEE);
        // « Accepter » une hausse : refusé si une négociation a été ouverte depuis l'affichage. Fonction absente (base sans 043 ou 118) : la demande échoue plus bas comme avant.
        const aVerifier = cat.fonctions.has(def.fonction) ? def.negociationVue?.(d) ?? [] : [];
        const negocie = aVerifier.length ? await negociationOuverteDepuis(cx, aVerifier) : null;
        if (negocie) {
          const lot = action === 'accepter_hausses';
          const refus = new RefusComptage(409, 'negociation_ouverte', lot ? MESSAGE_NEGOCIATION_OUVERTE_LOT : MESSAGE_NEGOCIATION_OUVERTE_DEPUIS);
          if (lot) refus.details = { article_fournisseur_id: negocie };
          throw refus;
        }
        // 149 (code postal) et 177 (agence proposée) : une version de la fonction avec un argument de plus, choisie seulement si la demande le porte ET si la base l'a (sinon l'ancienne, sans lui).
        const plus = def.avecEnPlus && typeof d[def.avecEnPlus.cle] === 'string' && d[def.avecEnPlus.cle].trim() ? d[def.avecEnPlus.cle] : null;
        const r = plus && cat.fonctions.has(def.avecEnPlus.fonction)
          ? sqlRpc(def.avecEnPlus.fonction, { ...def.args(d, prepare), [def.avecEnPlus.arg]: plus, ...parQui }, cat)
          : sqlRpc(def.fonction, { ...def.args(d, prepare), ...parQui }, cat);
        const res = await cx.interroger(r.sql, r.valeurs);
        const rendu = def.rend || def.rendVendu || def.rendHeures || def.rendCorrection || def.rendAppel || def.rendHausses || def.rendNegociation || def.rendAffectation || def.rendTache || def.rendRejet || def.rendChangementAgence || def.rendAgencePosee || def.rendAnnulationRejet || def.rendSaisieMain || def.rendSaisieBon || def.rendMemeNon || def.rendMemeOui || def.rendTrancherEcart || def.rendDefaireMeme || def.rendPointAcquitte || def.rendAnnulationAcquittement || def.rendLienBl ? resultatRpc(r.forme, res?.rows ?? []) : null;
        // A4 (196) : une saisie ou un « Non » : la base ne compte plus seule ; les contrôles tournent ici, dans la même transaction (jamais sur une base sans 196 : raison inconnue d'elle).
        if ((def.rendSaisieMain || def.rendMemeNon) && rendu?.raison === 'controles_a_passer' && controlesFacture?.contexte) {
          return compterApresSaisie(cx, cat, rendu, { factureId: def.rendSaisieMain ? rendu.facture_id : d.manuelle_id, qui }, { contexte: controlesFacture.contexte });
        }
        return rendu;
    });
    try {
      // 156 (`reessai`) : un interblocage (40P01 : deux gestes sur le même article au même moment) est rejoué UNE fois, dans une transaction neuve ; le second échec est l'erreur habituelle.
      try { rendu = await unEssai(); } catch (e) {
        if (!def.reessai || e?.code !== '40P01') throw e;
        rendu = await unEssai();
      }
    } catch (e) {
      refuser(traduireErreurAchats(e, action, d));
    }
    // 145 : le journal dit si la facture a compté (ou la raison du refus, un code simple) et, pour l'essai, ses nombres ; jamais autre chose.
    if (def.comptage === 'choisir') {
      const rc = reponseComptage(rendu);
      noter(rc.comptee ? 'ok' : 'refus', aBlanc ? 'a_blanc' : (rc.comptee ? (rc.deja ? 'deja_comptee' : 'comptee') : rc.raison), { points: rc.points.length, avertissements: rc.avertissements.length });
      return aBlanc ? { ...rc, a_blanc: true } : rc;
    }
    if (def.comptage === 'essai') {
      noter('ok', aBlanc ? 'a_blanc' : 'essai', nombresEssaiPourJournal(rendu));
      return aBlanc ? { ...reponseEssaiComptage(rendu), a_blanc: true } : reponseEssaiComptage(rendu);
    }
    noter('ok', aBlanc ? 'a_blanc' : undefined);
    return aBlanc ? { ...reponseDe(def, rendu), a_blanc: true } : reponseDe(def, rendu);
  }

  return { executer, actions: ACTIONS_ACHATSBASE, actionsABlanc: ACTIONS_ACHATSBASE_A_BLANC };
}
