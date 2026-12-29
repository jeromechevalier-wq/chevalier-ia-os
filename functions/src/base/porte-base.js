// Porte de la base (basePorte, 26/11/2026) : la seule entrée vers la base Cloud SQL d'une maison, pour les écrans Achats (navigateur) et pour n8n.
// Décision « porte option A » : le navigateur ne parle jamais à la base, seulement à cette fonction, qui seule a le connecteur Cloud SQL (cloudsql.js).
// Contrôle de l'appelant CÔTÉ SERVEUR, à chaque appel :
//  - navigateur : `Authorization: Bearer <jeton Firebase>` vérifié par le SDK (signature, projet, expiration, révocation), e-mail vérifié,
//    mentions `role` = « authenticated » et `espace_base` = l'espace de CETTE porte (posées par baseAccorderAcces), e-mail dans comptes_autorises
//    de reglages_maison/maison ; il LIT (tables et vues), appelle 3 fonctions seulement, demande un lien temporaire vers un PDF, et lance les ACTIONS prévues
//    (route POST /action/<nom>, PR A6 du 28/11/2026 : liste fermée du service des Achats, base/achats-base.js) ; jamais d'écriture directe (la route /action EST « l'action prévue ») ;
//  - n8n : en-tête `X-Porte-Cle` comparé en temps constant à la clé du secret BASE_PORTE_N8N ; lit, écrit (POST/PATCH), appelle les fonctions
//    (sauf celles de l'installation), dépose les PDF, et lance les mêmes actions que l'écran (POST /action/<nom>, qui = « n8n », par où = n8n).
//    A1 (29/11/2026, règle de Jérôme du 28/11 « n8n = seulement le pont ») : quand la base porte la marque porte_n8n_fermee (posée par fermer_voie_n8n(),
//    migration 023, lancée à la bascule), n8n n'appelle plus que RPC_PERMISES_N8N et n'écrit plus que TABLES_ECRITES_PAR_N8N.
//    26/12/2026 (lecture des factures sans n8n) : marque ou pas, n8n ne peut plus créer NI remplir une facture, par aucune route (TABLES_JAMAIS_ECRITES_PAR_N8N,
//    RPC_QUI_ECRIVENT_UNE_FACTURE, dépôt dans `factures`) : refus 403 avant tout SQL et avant tout fichier.
// Route /action (règle de Jérôme du 28/11/2026 « une porte par action, commune à l'écran, au MCP et à n8n ») : la porte reconnaît la voie comme pour le reste,
// puis appelle le service des Achats (injecté : serviceAchats) avec la personne VÉRIFIÉE ; la règle métier est dans la base, le service ne fait que la traduire.
// Pas de plafond par minute sur cette route (la voie du ticket en avait un) : décision prise seul, ligne dans .github/A-FAIRE.md.
// Chaque requête tourne dans UNE transaction : `begin` → `set local role <rôle de la voie>` → set_config('app.espace_id', …, true) et
// set_config('app.utilisateur', …, true) → travail → `commit`. L'espace vient de la configuration du serveur (secret BASE_PORTE), JAMAIS de la requête.
// La sécurité par ligne de la base reste la 2e barrière (outils/base/REGLES.md).
// Configuration (secret BASE_PORTE, JSON, lu À L'EXÉCUTION : un secret absent ne fait jamais échouer un déploiement, la porte répond alors 503) :
//   { instance, base, utilisateur, mot_de_passe, espace, bucket, cle_liens, origines: [ "https://…" ] }
// Aucune valeur du secret, aucun e-mail et aucun message de `pg` n'est écrit dans le journal du serveur ni rendu à l'appelant.
import { createHash, createHmac, timingSafeEqual } from 'node:crypto';
import {
  ErreurPorte, analyserRoute, analyserRequete, sqlLecture, sqlCompte, sqlInsertion, sqlMiseAJour, sqlRpc, resultatRpc, reponseErreur,
  lirePrefer, veutObjet, contentRange, cheminObjet, encoderChemin, construireCatalogue, SQL_CATALOGUE_RELATIONS, SQL_CATALOGUE_FONCTIONS,
  LIGNES_MAX_ECRITURE,
} from './porte-requetes.js';
import { ErreurConnexionBase } from './cloudsql.js';
import { originesSite } from '../securite/maison.js';
import { nomsSecretsPorte } from '../securite/environnements.js';
import { ligneJournalReserve } from './reserve-factures.js';

const originesDuSite = () => originesSite();

// Noms des secrets de la porte : production par défaut (rien ne change), le serveur de test passe les siens (BASE_PORTE_TEST…, securite/environnements.js) à la fabrique du lecteur.
export const NOM_SECRET_PORTE = nomsSecretsPorte('production').porte;
export const NOM_SECRET_N8N = nomsSecretsPorte('production').n8n;
export const DUREE_CACHE_CONFIG_MS = 60_000;
export const DUREE_CACHE_CATALOGUE_MS = 300_000;
export const DUREE_LIEN_MAX_S = 600;
export const TAILLE_FICHIER_MAX = 20 * 1024 * 1024;
export const DELAI_REQUETE_MS = 10_000;
/** Une transaction ouverte puis abandonnée (fonction coupée en plein travail) est fermée par la base au bout de 60 s, sans bloquer de verrou plus longtemps. */
export const DELAI_TRANSACTION_INACTIVE_MS = 60_000;

/**
 * Rôle Postgres et identité de chaque voie : écrits ici, jamais lus dans la requête.
 * `assistant` (26/11/2026) : le serveur MCP d'une maison ouvre la base DANS SON PROPRE PROCESSUS (base/assistant-achats.js, par creerAccesBase), avec le rôle du navigateur
 * (lecture, plus les fonctions de RPC_ASSISTANT) : aucune nouvelle entrée publique. L'utilisateur est l'e-mail VÉRIFIÉ de la connexion Google de l'assistant.
 */
export const ROLES = Object.freeze({ navigateur: 'porte', n8n: 'robot_reflets', assistant: 'porte', assistant_claude: 'porte', assistant_chatgpt: 'porte', robot_courrier: 'robot_courrier', robot_lecture: 'robot_lecture', courrier_auto: 'porte', routine: 'porte', robot_copie: 'porte', robot_regles: 'porte', robot_tiers: 'robot_tiers', robot_comptage: 'robot_comptage' });
export const UTILISATEUR_N8N = 'n8n';
/**
 * Voie `robot_courrier` (module Courrier V1, PR 1, migration 054) : le robot qui lit les boîtes de l'assistant (PR 5) ouvre la base DANS SON PROCESSUS
 * (creerAccesBase, comme le serveur MCP), avec le rôle Postgres `robot_courrier` et la personne « robot:courrier » (un acteur sans personne). AUCUNE entrée HTTP :
 * `identifier` ne rend jamais cette voie (seulement « n8n » et « navigateur »). Il range ses fichiers par `rangerFichierCourrier`, jamais par la route `deposer`.
 */
export const UTILISATEUR_ROBOT_COURRIER = 'robot:courrier';
/**
 * Voie `courrier_auto` (classement automatique du Courrier, migration 071) : APRÈS le dépôt, le serveur classe la pièce qu'une règle active désigne, par la porte « trier » de
 * courrier-actions.js (`trierSeul`), avec le rôle `porte` et la personne « robot:courrier ». Le rôle `robot_courrier` ne reçoit AUCUN droit de plus ; la base (071) borne ce que
 * cette personne peut écrire. AUCUNE entrée HTTP : `identifier` ne rend jamais cette voie.
 */
/**
 * Voie `robot_lecture` (module Courrier V1, PR 7b, migration 058) : la fonction de lecture des factures venues de Courrier (base/lecture-courrier.js) ouvre la base DANS SON PROCESSUS
 * (creerAccesBase), avec le rôle Postgres `robot_lecture` et la personne « robot:lecture ». AUCUNE entrée HTTP : `identifier` ne rend jamais cette voie. L'écran ne l'obtient pas non plus :
 * l'action `achats_lancer_lecture_courrier` est contrôlée sous la voie de l'écran, puis la lecture ouvre ses propres transactions sous cette voie.
 */
export const UTILISATEUR_ROBOT_LECTURE = 'robot:lecture';
/**
 * Voie `routine` (migration 083, 11/12/2026) : une voie NEUTRE pour les routines du serveur qui font le pont entre deux modules (rôle Postgres `porte`, personne et « par où » = `robot:routine`,
 * un acteur sans personne). Le nom ne dit rien du module : la base ne laisse cette voie appeler que les fonctions écrites pour elle (migration 083), et refuse tout le reste. AUCUNE entrée HTTP :
 * `identifier` ne rend jamais cette voie.
 */
export const UTILISATEUR_ROUTINE = 'robot:routine';
/**
 * Voie `robot_copie` (copie de nuit d'un module, PR 8, migration 085) : le robot qui vient chercher le fichier de la copie de nuit. Seule voie, avec n8n et l'écran, qui ait une ENTRÉE HTTP : l'en-tête
 * `X-Porte-Cle-Copie`, comparé en temps constant à la clé du secret BASE_PORTE_COPIE (jamais la clé de n8n : un badge par rôle). Rôle Postgres `porte`, personne et « par où » = `robot:copie`
 * (un acteur sans personne). Un BADGE LIMITÉ : `autoriser` ne lui ouvre que les actions des services qui le déclarent dans `voies` (ni table, ni fonction, ni lien, ni dépôt), et la base borne
 * encore (entrer_copie, côté base : lecture des quatre tables du fichier, une seule écriture, le journal des copies). Sans lecteur de clé (`lireCleCopie`), la voie n'existe pas : refus 401.
 */
export const UTILISATEUR_ROBOT_COPIE = 'robot:copie';
export const NOM_SECRET_COPIE = nomsSecretsPorte('production').copie;
/**
 * Voie `robot_regles` (moteur de règles « étoile IA », migration 088, PR R0) : l'acteur qui, plus tard (R3), validera seul ce que l'IA propose. Rôle Postgres `porte` (AUCUN rôle propre : ce sont
 * les cadenas de la base qui bornent), personne et « par où » = `robot:regles` (un acteur sans personne). Sur le modèle de la voie `routine` : appelée DANS LE PROCESSUS du serveur, AUCUNE entrée HTTP
 * (`identifier` ne rend jamais cette voie : seuls « n8n », « navigateur » et « robot_copie » y figurent, un test le verrouille). Une voie de l'écran ne peut donc pas s'en servir : la voie, le rôle,
 * la personne et « par où » viennent de ces constantes, jamais de la requête, et la base refuse « robot:regles » comme personne d'une écriture faite à l'écran. En R0 elle ne fait que LIRE
 * (la lecture des réglages pour n8n, qui n'a aucun droit sur la table) ; la base lui refuse toute écriture de réglage.
 */
export const UTILISATEUR_ROBOT_REGLES = 'robot:regles';
/**
 * Voie `robot_tiers` (rentabilité, L3, migration 207) : le robot qui copie un logiciel de chantier relié (base/tiers-copie.js) ouvre la base DANS SON PROCESSUS, avec le rôle Postgres `robot_tiers`
 * et la personne « robot:tiers ». AUCUNE entrée HTTP : `identifier` ne rend jamais cette voie. Les actions de l'écran « tester » et « mettre à jour » sont contrôlées sous la voie de l'écran, puis écrivent sous celle-ci.
 */
export const UTILISATEUR_ROBOT_TIERS = 'robot:tiers';
/**
 * « Par où » de chaque voie (règle 4 de outils/base/REGLES.md, 27/11/2026) : posé dans app.par_ou, la base le recopie dans la colonne par_ou de
 * chaque ligne écrite (migration 012). Valeur écrite ici d'après la voie reconnue, jamais lue dans la requête. n8n : ni workflow ni n° d'exécution (ils viendraient de la requête).
 * Assistant : `assistant_claude` / `assistant_chatgpt` (Devis 0.2.0, PR 4, 28/11/2026) : le nom de l'assistant vient de l'acteur du jeton OAuth VÉRIFIÉ (acteurDuCompte,
 * oauth/magasin.js, d'après l'adresse de retour validée à l'autorisation), choisi côté serveur par la présentation MCP, jamais lu dans une requête HTTP ;
 * `assistant` sans nom quand il n'est pas reconnu (et pour les Achats de l'assistant, inchangés).
 */
export const PAR_OU = Object.freeze({ navigateur: 'ecran', n8n: 'n8n', assistant: 'assistant', assistant_claude: 'assistant:claude', assistant_chatgpt: 'assistant:chatgpt', robot_courrier: 'robot:courrier', robot_lecture: 'robot:lecture', courrier_auto: 'robot:courrier', routine: 'robot:routine', robot_copie: 'robot:copie', robot_regles: 'robot:regles', robot_tiers: 'robot:tiers', robot_comptage: 'robot:comptage' });
/** Les seules fonctions de la base que le navigateur peut appeler (relevé des écrans Achats, plan du 26/11/2026). */
export const RPC_NAVIGATEUR = Object.freeze(['lister_favoris_os', 'basculer_favori_os', 'demander_ticket_n8n',
  // 059 (vues et onglets, P8, 03/12/2026) : les préférences d'une personne pour ses listes (colonnes choisies, vues nommées), comme les favoris : par fonction, jamais par la table.
  'lister_preferences_personnes', 'enregistrer_preference_personne', 'retirer_preference_personne',
  // C2 (15/12/2026) : la liste fermée des unités d'un article interne (009, 095 : « planche »), pour le menu des écrans Articles et Factures. Lecture seule, fonction immuable,
  // déjà permise au rôle porte par 009.
  'liste_unites',
  // 097 (C3-1, 15/12/2026) : ce que touche un changement d'unité d'un article interne (nombre d'articles, de suggestions de l'IA, de liens de vente), lu par l'écran avant la
  // confirmation. Lecture seule (fonction stable), permise au seul rôle porte par 097.
  'unite_reference_impact',
  // 195 (24/12/2026) : le rapport des achats par catégorie (lecture seule, fonction stable) : écran « Rapports » ; aussi à l'assistant, jamais à n8n.
  'rapport_categories_achat',
  // 203 (25/12/2026) : les factures comptées dans la ligne « Catégorie à choisir » du rapport (lecture seule) : l'écran seulement, pas l'assistant, jamais n8n.
  'rapport_categories_factures',
  // 187 (rentabilité) : les factures d'UN chantier avec leurs catégories (le détail du chiffre « Achats »). Lecture seule (fonction stable) ; ouverte AVANT l'écran.
  'rentabilite_factures_chantier',
  // 189 (saisie sans PDF) : lue par « + Facture » pour savoir si la base sait faire compter une saisie (fonction stable, lecture seule, déjà permise au rôle porte ; jamais n8n).
  'facture_meme_a_trancher',
  // 187 (rentabilité) : le mode en service (autonome ou relie), lu par les Réglages du module. Lecture seule (fonction stable) ; écran seulement (ni n8n ni assistant).
  'rentabilite_mode',
  // 210 (rentabilité) : les parts de factures d'un chantier (la part et le total). Lecture seule ; ouverte AVANT l'écran.
  'rentabilite_parts_chantier',
  // 235 (bons de livraison) : la liste de l'écran « Bons de livraison », en un appel (la vue v_bl_liste, triée). Lecture seule (fonction stable) ; écran seulement (ni n8n ni assistant).
  'bl_liste',
  // 242 (bons en double) : ce que la liste ajoute (en double, rejeté). Lecture seule ; écran seulement.
  'bl_liste_doublons',
  // 246 : la fiche d'un bon de livraison, en un appel. Lecture seule ; écran seulement.
  'bl_fiche']);
/**
 * Tables et vues que le NAVIGATEUR peut lire (relecture Fable du 26/11/2026 : sans cette liste, il lisait tout ce que le rôle `porte` voit, par exemple
 * les favoris ou les tickets d'un autre compte). Relevé exact des lectures des écrans (grep de `.lire(` dans les dossiers js/modules/achats… et js/modules/tableauachats/,
 * origin/main du 26/11/2026 ; A57 du 29/11/2026 : suggestions_refusees retirée ; 040 du 30/11/2026 : les refus de suggestion se relisent, par la vue
 * v_refus_rapprochements, pour la pastille « Refusé par … » ; PR A de Courrier du 03/12/2026 : courriels_recus retirée, plus aucun écran ne la lit). Jamais : tickets_n8n, tickets_n8n_demandes, journal_modifications, favoris, favoris_os (verrouillé par un test).
 * Un nouvel écran qui lit une autre table l'ajoute ici, dans la même PR. La voie n8n n'a pas de liste (rôle robot_reflets).
 */
export const LECTURES_NAVIGATEUR = Object.freeze([
  'articles_fournisseur', 'articles_reference', 'chantiers', 'etablissements_fournisseur', 'factures', 'fournisseurs',
  'lignes_facture', 'mode_emploi_champs', 'mode_emploi_objets', 'rapprochements_articles',
  // 12c-2 (19/12/2026, migration 127) : les repères (cadres) des lignes d'une facture, lus avec la page Examiner ; positions seulement, jamais de texte. Pas pour l'assistant, qui ne lit que des textes et des montants.
  'factures_reperes',
  // 097 (C3-1, 15/12/2026) : les notes d'un article interne (fiche de l'article et bloc « Ranger dans ») ; écrites seulement par l'action ajouter_note_article_reference.
  'notes_articles_reference',
  // 12/12/2026 : l'IBAN n'est plus qu'une information lue sur les factures : les tables et vues du circuit de vérification (ibans_confirmes, ibans_faux, ibans_saisis,
  // v_ibans_saisis_etat, v_factures_ibans_arrivee) ne sont plus lues (elles restent installées dans la base, vides ou inutilisées).
  'v_td_chantiers', 'v_td_factures',
  // 103 (AF2, 15/12/2026) : une rangée par endroit d'une facture (chantier, Stock, Aucun chantier, à choisir), lue par la fiche d'un chantier et le tableau de bord. Pas pour l'assistant (AF6).
  'v_td_factures_chantiers',
  'v_td_fournisseurs_agences', 'v_td_fournisseurs_factures', 'v_td_fournisseurs_fiches',
  'v_td_prix_evolution', 'v_td_prix_lignes', 'v_td_prix_ponts',
  'v_factures_test', // A64 (036) : les factures de test (marquées, ou d'un fournisseur de test)
  'v_td_articles_poids', // A75 (035) : « Poids € » des articles (achats sur 12 mois, classe A / B / C), calculé par la base
  'v_refus_rapprochements', // 040 : les paires refusées en cours (qui, quand, par où), pour la pastille « Refusé par … » ; lue aussi par l'assistant depuis C5-1 (lister_articles_achat)
  // 043 (idée 13) : les hausses traitées. État de chaque article (prix, en hausse, décision en cours, à décider) pour la zone de décision des cartes de
  // « Prix et hausses » ; l'historique des décisions (export du module). v_hausses_a_traiter (compteur du menu) sera ouverte par la PR du menu, qui la lit.
  'v_hausses_etat', 'v_decisions_hausses',
  'v_hausses_a_verifier', // 229 : les hausses dont les libellés n'ont aucun rapport
  // 131 (« en hausse » sans seuil, 19/12/2026) : le prix et la date du jour d'achat d'AVANT le dernier (phrase « Le prix est passé de … à … » de la zone de décision), lus avec v_hausses_etat.
  // 132 (relecture C3) : v_hausses_avant (mêmes 4 colonnes qu'en 131) reste ouverte UNE version de plus : un navigateur qui a encore l'ancien écran lit « Le prix est passé de… » dedans. Ordre d'installation : migration 132 AVANT la mise en ligne du code.
  'v_hausses_avant',
  // 132 (la hausse reste visible tant qu'elle n'est pas décidée, 20/12/2026) : v_hausses_passage = le prix d'avant le dernier changement de prix, sa date et la date du passage (le premier achat au prix d'aujourd'hui) :
  // la source UNIQUE du prix d'avant pour tous les écrans (zone de décision, Négociations, Hausse sur un an) ; v_hausses_avant (mêmes colonnes qu'en 131) la lit encore, pour les anciens clients.
  'v_hausses_passage',
  // 044 (plan C8) : ouvertes AVANT les écrans de C8-2 (qui les liront) : le compteur du menu et la pastille « À décider » (v_hausses_a_traiter), les chiffres
  // des cartes et le surcoût calculés par la base (v_hausses_cartes), la période des Achats de l'espace (v_reglages_achats : une ligne, 12 ou 24 mois).
  'v_hausses_a_traiter', 'v_hausses_cartes', 'v_reglages_achats',
  // 047 (C12, 01/12/2026) : « ⓘ voir le calcul » du surcoût en deux montants : les chiffres par article (carte, bulle, fenêtre du groupe) et les achats un par un
  // (« Voir les achats », lus seulement au clic). Lues par achatscommun/calcul-surcout-donnees.js.
  'v_hausses_calcul_surcout', 'v_hausses_surcout_lignes',
  // 048 (négociation des hausses, partie 1, 01/12/2026) : l'état de chaque négociation et les économies sur un an (écran Négociations, carte de Prix et hausses),
  // le compteur du menu (v_negociations_a_traiter : il ne lit que les deux tables), les totaux par fournisseur et de tout l'espace, et l'historique des résultats
  // (sauvegarde du module). La table resultats_decisions n'est JAMAIS lue en direct. Lues par achatscommun/negociations-donnees.js.
  'v_negociations', 'v_negociations_a_traiter', 'v_negociations_totaux', 'v_resultats_decisions',
  // 106 (PERF1 · P3, 15/12/2026) : la vue légère des négociations (état et dates, sans le surcoût), lue par les statuts des fournisseurs et le chiffre « Négociations »
  // du menu (achatscommun/statuts-fournisseurs.js) ; sans elle (pas encore installée), l'écran relit v_negociations. Jamais pour l'assistant.
  'v_negociations_etats',
  // 049 (idée 33, 01/12/2026) : le surcoût sur un an par fournisseur (colonne « Surcoût sur un an » des Fournisseurs) et mois par mois (bloc « Payé en trop,
  // mois par mois » de la fiche). Lues par achatscommun/surcout-fournisseurs-donnees.js.
  'v_hausses_surcout_fournisseurs', 'v_hausses_surcout_mois',
  // 051 (négociation des hausses, partie 2, 02/12/2026) : les lignes de facture qui dépassent le prix de référence de leur article (toujours lues avec facture_id),
  // les contestations, le compteur du menu (v_contestations_a_traiter : il ne lit que les tables) et l'historique des résultats (sauvegarde du module).
  // Les tables contestations et resultats_contestations ne sont JAMAIS lues en direct. v_prix_reference n'est PAS ouverte : aucun écran ne la lit (les écrans de la
  // partie 2 lisent v_lignes_prix_reference, qui la contient déjà) ; elle a été retirée de cette liste avec la PR des écrans. Lues par achatscommun/contestations-donnees.js.
  'v_lignes_prix_reference', 'v_contestations', 'v_contestations_a_traiter', 'v_resultats_contestations',
  // 052 (« À négocier », PR 2 de l'écran d'une facture, 03/12/2026) : v_discussions (état de la négociation d'un article, facture d'origine, résultat), lue par
  // achatscommun/a-negocier-donnees.js. PR 3a (03/12/2026) : v_discussions_resultats (la somme remboursée de chaque résultat, archivés compris) est ouverte à l'écran : la sauvegarde
  // « Résultats des négociations » des Réglages la lit (tableauachats/donnees.js). Jamais à l'assistant.
  'v_discussions', 'v_discussions_resultats',
  // 053 (note de suivi, 03/12/2026) : la note seule d'une ligne « à négocier » ou « en discussion » (décision, facture d'origine, note, date, personne), lue par achatscommun/a-negocier-donnees.js.
  'v_discussions_suivi',
  // 063 (journal des négociations, 06/12/2026) : l'historique d'une négociation (contacts, notes, résultats), lu par achatscommun/negociation-fournisseur-donnees.js. La table journal_negociation
  // n'est JAMAIS lue en direct. Lue aussi par l'assistant depuis le 07/12/2026 (« sans nouvelles depuis », lister_negociations_achat : colonnes id, decision_id, type, ecrit_le seulement).
  'v_journal_negociation',
  // 066 (« Avoir envisageable ») : le détail et le total par négociation ouverte, lu par achatscommun/negociation-fournisseur-avoir.js. Pas pour l'assistant.
  'v_avoirs_envisageables',
  // 068 (07/12/2026) : agence et chantier d'avant la dernière réouverture d'une facture (proposition à l'écran Examiner). Pas pour l'assistant.
  'v_reprise_reouverture',
  // 175 (23/12/2026) : qui a posé l'agence actuelle d'une facture et quand (« validée par … » sous la case « Agence »). Pas pour l'assistant ; jamais n8n. Base sans 175 : la case dit seulement qu'elle est validée.
  'v_agences_posees',
  // 055-056 (module Courrier, PR 2 et 3 du 03/12/2026) : les vues des écrans du Courrier (pièces avec leur proposition et leur tri, compteurs, règles et leur bilan, bandeau
  // « boîte non lue », étiquettes, e-mails sans pièce). Jamais une table courrier_* en direct (le tri et les règles passent par /action).
  'v_courrier', 'v_courrier_compteurs', 'v_courrier_regles_etat', 'v_courrier_bandeau', 'v_courrier_etiquettes', 'v_courrier_sans_piece_mois',
  // 071 : les pièces laissées à valider parce que leur expéditeur n'est pas encore autorisé. Pas pour l'assistant.
  'v_courrier_expediteurs_inconnus',
  // 074 et 075 (M16) : toutes les lignes d'une facture (valeurs corrigées et lues), l'historique des corrections et son total par mois, les doublons possibles,
  // le SIREN et le SIRET affichés avec le nombre de corrections, et les corrections de lignes en vigueur (le lot à annuler : écran seulement).
  // Ouvertes AVANT l'écran qui les lira. La table lignes_facture_corrigees n'est jamais lue en direct.
  'lignes_facture_detail', 'v_corrections_facture', 'v_corrections_du_mois', 'v_factures_doublons_possibles', 'v_factures_corrections_etat', 'v_lignes_corrections_en_vigueur',
  // 078 (fiche fournisseur, N1) : les contacts actifs d'un fournisseur, principal d'abord. Ouverte AVANT l'écran qui la lira (N3). La table contacts_fournisseur n'est jamais lue en direct.
  'v_contacts_fournisseur',
  // 234 (E5a) : les mêmes contacts avec leur agence (identifiant, nom, ville, active). Ouverte AVANT l'écran qui la lira (E5) ; base sans 234 : l'écran garde la vue de 078.
  'v_contacts_fournisseur_agence',
  // 090 (SIA, 13/12/2026) : la nature des articles (frais, charge : seulement ceux-là sont lus, jamais toute la table) et la raison et la confiance des suggestions de l'IA, en lecture de secours
  // (base sans 090 : l'écran marche comme avant). Les tables suggestions_ia_* ne sont JAMAIS lues en direct (l'état d'une passe passe par l'action suggestions_articles).
  'v_articles_nature', 'v_suggestions_ia_raisons',
  // migration 110 (spec 13, 16/12/2026) : par fournisseur, le nombre d'articles qui quitteraient, resteraient ou reviendraient dans la liste Articles si l'on change « Ce fournisseur vend »
  // (confirmation de la fiche fournisseur). Lecture de secours (base sans 110 : « – ⓘ »). Écran seulement : pas pour l'assistant.
  'v_fournisseurs_effet_vend',
  // 114 (spec 10, E, 16/12/2026) : les articles dont toutes les lignes sont sur des factures rejetées (cachés de la liste Articles, lecture de secours), et (PR LF-d) par
  // facture, les lignes pas encore reliées à un article et pourquoi (la bulle « Étiquette « Article » : – ⓘ » de la page d'une facture, lecture de secours). Écran seulement.
  'v_articles_rejetes_seulement', 'v_factures_liens_articles',
  // A2-2 (15/12/2026, migration 093) : les IBAN reconnus encore valables (une ligne par fournisseur et IBAN), lus par les contrôles de l'écran. SEULE la vue est lue : la table ibans_reconnus
  // n'entre dans AUCUNE liste (ni lecture, ni écriture générique) ; les écritures passent par les deux portes reconnaitre_iban et retirer_iban_reconnu.
  'v_ibans_reconnus',
  // Acquitter 2 (22/12/2026, migration 142) : les points acquittés EN VIGUEUR, lus par la fiche et la liste des factures. SEULE cette vue : la table ne se lit jamais en direct,
  // le journal passe par l'écran Historique (son service) ; jamais n8n (LECTURES_INTERDITES_N8N), pas encore l'assistant en lecture directe.
  'v_factures_points_acquittes',
  // R1 (15/12/2026, migration 104) : l'état calculé d'une facture (cases attendues et décidées, marque « Traitée ») et ses cases (proposition, dernière valeur, qui et comment), pour
  // l'écran de R2 et de la PR D de Factures. Les tables propositions_ia, validations_ia et marques_traitee_ia ne sont JAMAIS lues en direct ; les écritures passent par les portes.
  'factures_etat_ia', 'factures_cases_ia',
  // AD3 (22/12/2026, migration 152) : l'agence trouvée par le logiciel (ou la raison de l'abstention) et ce qu'il a lu sur la facture. Ouverte AVANT l'écran (AD4), qui la lira.
  // La table propositions_ia n'est toujours pas lue en direct ; jamais n8n (LECTURES_INTERDITES_N8N).
  'factures_agence_trouvee',
  // 113 (spec 10, PR 10a) : les rejets en vigueur (motif, phrase, original d'un doublon), pour l'écran de la PR 10b. Lecture de secours : base sans 113 → rien à montrer.
  'factures_rejets',
  // 121 (A1a) : les factures saisies à la main (à réclamer ou non) et les couples « C'est la même facture ? ». Lecture de secours : base sans 121, rien à montrer.
  'v_factures_a_reclamer', 'v_factures_meme_possible', 'v_factures_meme_montants' /* 193 */,
  // 128 (A1b) : les écarts entre la saisie à la main et le PDF lu (le ⓘ de l'écran). Lecture de secours : base sans 128, aucun écart.
  'v_factures_saisie_ecarts', 'factures_meme_confirmes',
  // 198 (R9d) : les « Oui » en vigueur et la condition du bouton « Ce sont deux factures différentes ». Lecture de secours : base sans 198, aucun bandeau.
  'v_factures_meme_confirmees',
  // 121 : les « Non, ce sont deux factures » : le couple n'allume plus « Doublon » (décision du 24/12/2026). Lecture seule.
  'factures_meme_refus',
  // Brique A (15/12/2026, migration 105) : l'« Historique » d'une facture (arrivée, lectures de l'IA, modèle, coût) et son total. Lecture de secours : base sans 105, l'écran dit
  // « pas encore installé ». Les tables couts_ia et factures_scans ne sont PAS ouvertes en direct pour autant.
  'v_historique_facture', 'v_historique_facture_total',
  // AF3b (16/12/2026, migration 100) : l'étape « Chantiers » de la fiche d'une facture lit ce qui est posé (toute la facture, chaque bon, chaque ligne) et ce que chaque ligne reçoit
  // (affectation-donnees.js). L'assistant les lit aussi depuis AF6 (18/12/2026, lire_affectation_facture_achat), jamais n8n (LECTURES_INTERDITES_N8N) ; la table affectations_achats n'est jamais ouverte ; les écritures passent par affecter_facture.
  'v_affectation_endroits', 'v_affectation_lignes',
  // 245 : la tâche posée à chaque endroit d'une facture (fiche d'une facture, écran seulement ; l'écriture passe par l'action affecter_tache).
  'v_affectation_taches',
  // Liste des factures (20/12/2026, migration 135) : l'avancement de chaque facture (sommes par facture de v_affectation_lignes), lu par la liste et par le chiffre
  // « Factures en cours » du menu (compteurs_menu). Lecture seule ; pas ouverte à l'assistant ; jamais n8n (LECTURES_INTERDITES_N8N). Sans la vue : l'écran se replie seul.
  'v_factures_avancement',
  // Une seule colonne « Chantier » (25/12/2026, migration 204) : la même chose que 135, plus les sommes du rond « 3 · Chantier » de la fiche ; lue par la liste seulement.
  // Lecture seule ; pas ouverte à l'assistant ; jamais n8n. Sans la vue : la liste lit 135, la colonne « Chantier » dit « – ⓘ ».
  'v_factures_avancement_etape',
  // AF5a (20/12/2026, migration 136) : le chantier lu sur chaque bon et sa proposition (étape « Chantiers »), et la table Réglages › Achats › « Noms de chantiers lus ».
  // Lecture de secours : base sans 136, aucune proposition et la section dit « pas encore installé ». La table noms_chantiers_lus n'est jamais ouverte en direct.
  'v_chantiers_lus_bons', 'v_noms_chantiers_lus',
  // 166 (23/12/2026) : le chantier lu en tête d'une facture sans bon, et sa proposition sur « Toute la facture ». Lecture de secours : base sans 166, aucune proposition.
  'v_chantiers_lus_factures',
  // L10 (22/12/2026, migration 158) : la même table, fournisseur par fournisseur. Pas ouverte à l'assistant ; jamais n8n. Base sans 158 : l'écran se replie sur l'ancienne vue.
  'v_noms_chantiers_lus_fournisseurs',
  // 177 (23/12/2026) : tous les liens « texte lu → choix » (chantiers et agences), leur étoile et leurs deux compteurs (Réglages › Achats) ; et l'agence que la mémoire propose pour UNE facture.
  // Pas pour l'assistant ; jamais n8n. Base sans 177 : la table d'avant, et l'agence proposée comme avant.
  'v_choix_ia_retenus', 'v_agences_lues_factures',
  // 178 : pour UNE facture, chaque texte lu, son lien, son étoile et ses validations de suite. Pas pour l'assistant ; jamais n8n. Base sans 178 : la fiche garde le réglage par fournisseur.
  'v_liens_ia_facture',
  // 181 (23/12/2026) : l'étape « Comptes » (le compte de la facture et de chaque ligne, la liste des comptes), le carnet des Réglages et le tableau à télécharger. Pas pour l'assistant ; jamais n8n.
  // Base sans 181, ou sans comptes chargés : « Comptes » reste gris.
  'v_comptes_facture', 'v_comptes_comptables', 'v_carnet_comptes', 'v_comptes_montants',
  'v_comptes_revenir', // 248 : la liste des comptes propose-t-elle « Revenir à la proposition » ? Base sans 248 : « À choisir », comme avant. Jamais n8n.
  // 190 (24/12/2026) : la catégorie suggérée d'après l'habitude (fiche d'une facture) et la mémoire des catégories (Réglages). Pas pour l'assistant ; jamais n8n. Base sans 190 : l'étape sans suggestion.
  'v_categories_facture', 'v_carnet_categories',
  'v_bl_auto', // 227 : une ligne quand « Aucun BL » se pose seul (l'écran le dit). Jamais n8n.
  'v_bl_habitudes_facture', 'v_carnet_pas_de_bl', // 225 : « Aucun BL » d'après l'habitude (fiche) et la mémoire (Réglages). Pas pour l'assistant ; jamais n8n. Base sans 225 : la liste sans proposition.
  'v_categories_auto', // 197 : une ligne quand l'automatique des catégories est installé (l'écran le dit). Jamais n8n.
  // 145, écran A4 « fiche sans Rouvrir » (22/12/2026) : la phrase « Cette facture compte dans les prix et les budgets depuis le … » de la fiche (comptee, comptee_le).
  // Lecture seule ; pas ouverte à l'assistant ; jamais n8n (elle RESTE dans LECTURES_INTERDITES_N8N). Lecture de secours : base sans 145, la fiche dit « – ⓘ ».
  'v_factures_comptage',
  // 137 (machine à calculer les hausses, PR 2a) : le coût des hausses par article, par fournisseur et par mois, les négociations avec leur date et leur prix de référence, et les achats
  // d'un carnet (le détail d'un chiffre). Ouvertes AVANT l'écran (PR 3). Lecture seule ; pas ouvertes à l'assistant ; jamais n8n (elles RESTENT dans LECTURES_INTERDITES_N8N). Jamais ouvertes ici :
  // la table des carnets, les réglages des négociations et la vue de contrôle (le passage du jour la lit, carnets-passage.js).
  'v_carnets_hausses', 'v_carnets_hausses_fournisseurs', 'v_carnets_hausses_mois', 'v_carnets_negociations', 'carnets_hausses_lignes', 'v_enjeux_hausses' /* 170 */,
  // 157 (rapprochement des BL) : chaque BL scanné et sa valeur courante, les bons cités, les deux listes, les comptes par facture. Ouvertes AVANT l'écran (qui arrive avec sa PR) ;
  // trois sont ouvertes à l'assistant (LECTURES_ASSISTANT) ; jamais n8n. Les tables achats_bl_* ne s'ouvrent pas ; les écritures passent par valider_lien_bl et les quatre autres actions.
  'v_bl_recus', 'v_bons_facture', 'v_bl_rapprochement', 'v_bl_facture',
  // 222 : le bon de livraison de chaque ligne et la somme par facture (ouvertes avant l'écran) ; jamais n8n.
  'v_bl_endroits', 'v_bl_lignes', 'v_bl_factures_avancement',
  'v_achats_supprimes', // 206 : les factures et les BL supprimés (« Supprimés »)
  // 179 : le type de chaque BL scanné, et les bons déjà sur une autre facture (contrôle « Bons de livraison »). Base sans 179 : ni type, ni contrôle.
  'v_bl_types', 'v_bons_deja_factures',
  // 187 (rentabilité) : le vendu en cours, son historique, les quatre chiffres de chaque chantier. Ouvertes AVANT l'écran ; pas ouvertes à l'assistant ; jamais n8n. Les tables ne s'ouvrent pas.
  'v_chantiers_vendu', 'v_chantiers_vendus_historique', 'v_rentabilite_chantiers',
  // 210 (rentabilité) : le statut en vigueur de chaque chantier. Ouverte AVANT l'écran ; pas à l'assistant, jamais n8n.
  'v_chantiers_statut',
  // 221 : les chantiers dont le nom vient du logiciel de chantier (le champ est grisé sur la fiche).
  'v_chantiers_nom_recu',
  // 223 : ce qui vient de là-bas sur un chantier relié (champs grisés, « à jour au »), et la date de départ du mode (Réglages, lecture seule).
  'v_chantiers_recus', 'v_rentabilite_depuis',
  // 213 (bloc Client) : la fiche du client de chaque chantier relié et son contact. Ouverte AVANT l'écran ; base sans 213 : l'écran garde le nom seul. Pas à l'assistant, jamais n8n.
  'v_chantiers_fiche_client',
  // 207 (L3) : les chantiers du logiciel relié, ceux qui restent à relier et les heures par chantier. `v_tiers_*` ne se lit que par les actions `tiers_` ; `v_heures` : pas encore d'écran.
  'v_chantiers_a_relier', 'v_chantiers_tiers', 'v_rentabilite_heures',
  // 207 : les tâches d'un chantier, pour la fiche d'une facture. Ouverte AVANT l'écran ; pas à l'assistant, jamais n8n.
  'v_taches_tiers',
  // 224 : les achats du logiciel de chantier (la source en vigueur par chantier relié, et ses lignes). La table achats_tiers n'est jamais ouverte en direct.
  'v_achats_tiers_chantier', 'v_achats_chantier_en_vigueur',
  // 208 (mode autonome) : les salariés et leur taux, les heures saisies. Ouvertes AVANT l'écran (L2-B) ; pas à l'assistant, jamais n8n. Les tables ne s'ouvrent pas.
  'v_ouvriers', 'v_heures_saisies', 'v_heures_saisies_personnes',
  'v_bl_ecritures_main', // 180 (T57) : ce qui est écrit au stylo sur un BL, et le chantier proposé. Base sans 180 : rien n'est montré.
]);
/**
 * Tables que l'ASSISTANT (serveur MCP d'une maison) peut lire : sous-ensemble strict de LECTURES_NAVIGATEUR (verrouillé par un test). Jamais : tickets, favoris, journal.
 * Colonnes nommées et tri obligatoire (base/assistant-achats.js) ; aucun outil « requête libre ».
 */
// Mode d'emploi de la base (migration 013, PR 2b du 27/11/2026) : depuis la migration 050 (02/12/2026), ces tables ont espace_id comme toutes les autres (le registre et le
// mode d'emploi sont copiés dans chaque espace depuis l'espace modèle) ; lecture seule pour `porte` ; l'écran ET l'assistant le lisent (la base fait foi).
// A64 (036) : v_factures_test, le champ `test` des factures rendues.
// 043 (idée 13) : v_hausses_etat, et articles_fournisseur (désignation, référence, unité, fournisseur de l'article), pour l'outil
// lister_hausses_achat (montrer le prix, la variation et le fournisseur avant de décider).
export const LECTURES_ASSISTANT = Object.freeze(['factures', 'chantiers', 'etablissements_fournisseur', 'fournisseurs', 'lignes_facture', 'mode_emploi_objets', 'mode_emploi_champs',
  'v_affectation_taches', 'v_taches_tiers', // 245 : la tâche d'une facture, dite et choisie par l'assistant (lire_affectation_facture_achat)
  'v_factures_test', 'v_hausses_etat', 'v_hausses_passage', 'v_hausses_a_verifier', 'articles_fournisseur', // 132 : v_hausses_passage, le prix d'avant le dernier changement de prix (lister_hausses_achat : prixAvant, dateAvant)
  // 044 : la période de l'espace (l'assistant la dit, ne la règle pas) et le surcoût par rapport au moins cher du groupe.
  'v_reglages_achats', 'v_hausses_cartes',
  // 047 (C12) : les chiffres des deux montants et leurs étapes (lister_hausses_achat). PAS les achats un par un (v_hausses_surcout_lignes : décision Q4, pas d'outil).
  'v_hausses_calcul_surcout',
  // 048 (négociation des hausses) : les négociations et leurs totaux (lister_negociations_achat). Pas l'historique complet ni le compteur.
  'v_negociations', 'v_negociations_totaux',
  // 052 (« À négocier », PR 3b) : les cinq états, la facture d'origine, le prix convenu, la somme remboursée (lister_negociations_achat). Jamais v_discussions_resultats.
  'v_discussions',
  // 053 (note de suivi) : la note seule d'une ligne (lister_negociations_achat : noteSuivi). Jamais d'écriture en direct.
  'v_discussions_suivi',
  // 049 (idée 33) : des SOMMES par fournisseur et par mois (surcout_fournisseurs_achat). Toujours pas les achats ligne par ligne (décision Q4 de C12 inchangée).
  'v_hausses_surcout_fournisseurs', 'v_hausses_surcout_mois',
  // 051 (partie 2) : les lignes d'une facture au-dessus du prix de référence (lire_facture_achat). Plus v_contestations : « À négocier » la remplace (PR 3b).
  // Pas le compteur, ni l'historique complet, ni v_prix_reference seule.
  'v_lignes_prix_reference',
  // 056 (Courrier, PR 3) : les pièces et leur proposition (lister_courrier, lire_courrier) et les règles avec leur bilan (lire_regles_courrier). Jamais une table courrier_*.
  'v_courrier', 'v_courrier_regles_etat', 'v_journal_negociation',
  // 074 et 075 (M16) : lire_facture_achat (valeurs corrigées, valeurs lues, SIREN affiché), le repère « corrigée » de lister_factures_achat et lire_corrections_achat.
  'lignes_facture_detail', 'v_corrections_facture', 'v_corrections_du_mois', 'v_factures_doublons_possibles', 'v_factures_corrections_etat',
  // 078 : les contacts d'un fournisseur (lister_contacts_fournisseur_achat). 234 : les mêmes, avec leur agence.
  'v_contacts_fournisseur', 'v_contacts_fournisseur_agence',
  // 090 (SIA) : la nature des articles (lire_facture_achat dit la nature de chaque ligne ; les lignes sont lues par lignes_facture, déjà ouverte).
  'v_articles_nature',
  // 114 (spec 10, E) : les articles des seules factures rejetées, cachés de lister_articles comme de l'écran.
  'v_articles_rejetes_seulement',
  // A2-2 (15/12/2026, migration 093) : les IBAN reconnus, pour que lire_facture_achat et choisir_agence_facture_achat jugent l'IBAN comme l'écran (sinon : vert à l'écran, orange chez l'assistant).
  'v_ibans_reconnus',
  // 145 (« plus de validation ») : comptee, compteeLe et assignationsOuvertes (lire_facture_achat, lister_factures_achat), la vue de la fiche ; lue seulement interrupteur allumé.
  'v_factures_comptage',
  // R1 (migration 104) : l'état affiché (etatAffiche) de lister_factures_achat et lire_facture_achat, et les cases de lire_facture_achat.
  'factures_etat_ia', 'factures_cases_ia',
  // AD3 (migration 152) : l'agence trouvée par le logiciel, pour lire_facture_achat (agenceTrouvee). Lecture seule : l'assistant ne l'écrit jamais.
  'factures_agence_trouvee',
  // 113 (spec 10) : le motif du rejet et l'original d'un doublon, rendus par lister_facture_achat et lire_facture_achat.
  'factures_rejets',
  'v_achats_supprimes', // 206 : lister_supprimes_achat
  // 222 : lire_bl_facture_achat (le bon de chaque ligne, les paires bon / BL reçu, l'ordre de correction d'un numéro). Jamais n8n.
  'v_bl_lignes', 'v_bl_rapprochement', 'v_bl_recus',
  // 121 (A1a) : mêmes vues que l'écran (a_reclamer, couples), pour lister_factures_achat, lire_facture_achat et lister_meme_facture_possible_achat.
  'v_factures_a_reclamer', 'v_factures_meme_possible', 'v_factures_meme_montants' /* 193 */,
  // 128 (A1b) : les mêmes écarts, pour lire_facture_achat.
  'v_factures_saisie_ecarts', 'factures_meme_confirmes',
  // 198 (R9d) : les « Oui » en vigueur et la condition du bouton « Ce sont deux factures différentes ». Lecture de secours : base sans 198, aucun bandeau.
  'v_factures_meme_confirmees',
  'factures_meme_refus', // « Non, ce sont deux factures » : le « Doublon » comme à l'écran
  // Brique A (15/12/2026, migration 105) : l'historique d'une facture, pour lire_facture_achat (mêmes vues et mêmes phrases que l'écran).
  'v_historique_facture', 'v_historique_facture_total',
  // C5-1 (16/12/2026) : lues par lister_articles_achat, lire_article_interne_achat (base/assistant-articles.js) : les articles internes et leurs liens (jamais le mot « coefficient »
  // dans une réponse), le poids des articles (vue lente, lue en dernier), les refus en cours et la raison des suggestions de l'IA. Jamais les tables suggestions_ia_*, suggestions_refusees,
  // articles_vente_references, ni v_td_prix_lignes ou v_hausses_surcout_lignes (les achats ligne par ligne de TOUS les articles).
  'articles_reference', 'rapprochements_articles', 'v_td_articles_poids', 'v_refus_rapprochements', 'v_suggestions_ia_raisons',
  // C5-3 (18/12/2026) : les 5 dernières notes d'un article interne (lire_article_interne_achat). Lecture seule : jamais d'écriture en direct (la porte ajouter_note_article_reference).
  'notes_articles_reference',
  // AF6 (18/12/2026) : l'affectation d'une facture (lire_affectation_facture_achat), les deux vues de la migration 100 : ce qui est posé (v_affectation_endroits, les deux questions) et ce que
  // chaque ligne reçoit (v_affectation_lignes). Lecture seule. Jamais la table affectations_achats ni les vues de répartition (affectations_reparties, v_factures_destinations…).
  'v_affectation_endroits', 'v_affectation_lignes',
  // AF5a (136) : le chantier lu sur chaque bon et sa proposition, pour lire_affectation_facture_achat (même vue que l'écran).
  'v_chantiers_lus_bons',
  'v_chantiers_lus_factures', // 166 : et le chantier lu en tête d'une facture sans bon
  // 137 (machine à calculer les hausses, PR 2b) : le coût des hausses par article, par fournisseur, par mois et par négociation. PAS carnets_hausses_lignes, les achats un par un (décision Q4 de C12,
  // pas d'outil), ni carnets_hausses, negociations_references, v_carnets_hausses_ecarts.
  'v_carnets_hausses', 'v_carnets_hausses_fournisseurs', 'v_carnets_hausses_mois', 'v_carnets_negociations', 'v_enjeux_hausses' /* 170 : l'enjeu par an d'une hausse, expliqué */]);
// AF1 (15/12/2026, migration 100), AF3b (16/12/2026) puis AF6 (18/12/2026) : v_affectation_lignes et v_affectation_endroits sont ouvertes à l'ÉCRAN (étape « Chantiers », LECTURES_NAVIGATEUR)
// ET à l'assistant (sous-ensemble de l'écran, règle verrouillée par base-porte.test.js). La table affectations_achats n'est jamais ouverte (verrouillé par tests/achats-affectation-porte.test.js).
/**
 * Les seules fonctions de la base que l'assistant appelle (lecture seule) : liste_unites (009, 095 : la liste fermée des unités d'un article interne, fonction immuable, déjà permise au rôle porte)
 * et le rapport des achats par catégorie.
 */
export const RPC_ASSISTANT = Object.freeze(['liste_unites',
  'rapport_categories_achat']); // 195 (24/12/2026) : le même calcul que l'écran « Rapports », lecture seule
/** Fonctions d'installation de la base : jamais par la porte, même pour n8n. */
// 12/12/2026 : les gestes IBAN (iban_faux, iban_change, iban_exact, saisir_iban) ne sont plus des actions : l'IBAN est une simple information. Les noms de fonctions
// d'IBAN restent dans cette liste par sécurité (les fonctions SQL existent encore dans les bases installées et restent fermées à n8n).
// A18 : les fiches fournisseur et agence ne s'écrivent que par la porte d'action (/action/<nom>), jamais par /rpc pour n8n. creer_article_reference et
// renommer_reference restent ouvertes en /rpc (n8n les appelait déjà : ne rien casser).
// A1 (022, 023) : decider_facture et personne_id ne sont jamais pour n8n (une personne décide) ; fermer_voie_n8n et rouvrir_voie_n8n sont des fonctions d'installation.
// A31 (024) : confirmer_iban_alerte (fonction SQL restée installée, plus appelée depuis le 12/12/2026) : jamais pour n8n.
// A57 (030) : annuler_refus_suggestion (le retour en arrière juste après un refus) est un geste d'une personne, jamais pour n8n.
export const RPC_INTERDITES_N8N = Object.freeze(['relier_chantier_tiers', 'delier_chantier_tiers', // 207 : des gestes d'une personne, à l'écran
  'creation_tiers_partir', 'creation_tiers_noter', 'creation_tiers_enregistrer', // 219 : idem
  'envois_creer_lot', 'envois_noter', 'envois_evenement', 'regler_date_envois', // 209 : idem
  'poser_socle', 'poser_reflet', 'confirmer_iban', 'revoquer_iban', 'revoquer_iban_type', 'declarer_iban_faux', 'modifier_fournisseur', 'modifier_article_fournisseur', 'modifier_agence', 'ajouter_agence',
  'decider_facture', 'personne_id', 'fermer_voie_n8n', 'rouvrir_voie_n8n', 'confirmer_iban_alerte',
  // A48 et A49 (028) : saisir un IBAN à la main et créer un fournisseur : des gestes d'une personne, jamais par /rpc pour n8n.
  'saisir_iban', 'creer_fournisseur', 'enregistrer_iban_saisi', 'defaire_groupe',
  'changer_chantier_facture', // A32 (026) : changer de chantier, jamais par n8n
  'annuler_refus_suggestion', // A57 (030) : revenir en arrière après un refus, geste d'une personne
  'marquer_test_facture', // A64 (036) : marquer une facture de test, geste d'une personne
  'supprimer_facture', 'remettre_facture', 'supprimer_bl', 'remettre_bl', // 206 : jamais n8n
  'marquer_sans_equivalent', // A75 (035) : « Sans équivalent », geste d'une personne
  'choisir_nature_article', // 090 (SIA) : « C'est un article », geste d'une personne
  'oublier_refus_suggestion', // 040 : « Oublier ce refus », geste d'une personne
  'decider_hausse', // 043 : décider d'une hausse de prix (Acceptée ou À négocier), geste d'une personne
  'noter_resultat_decision', // 048 : noter le résultat d'une négociation, geste d'une personne
  'contester_prix_ligne', 'noter_resultat_contestation', 'accepter_prix_ligne', // 051 : contester un prix, noter le résultat, accepter le nouveau prix : gestes d'une personne
  'mettre_a_negocier_ligne', 'noter_contact_decision', // 052 : mettre une ligne à négocier, noter le contact : gestes d'une personne
  'noter_suivi_decision', // 053 : la note de suivi seule (sans résultat) : geste d'une personne
  // 059 : une préférence est celle d'une personne devant son écran ; n8n n'a pas de personne (refus AVANT d'ouvrir la base ; la base refuse aussi : app.par_ou = 'ecran' seulement).
  'lister_preferences_personnes', 'enregistrer_preference_personne', 'retirer_preference_personne',
  'regler_periode_achats', // 044 : la période des Achats, réglée depuis l'écran seulement (la base refait le contrôle : app.par_ou = 'ecran')
  'corriger_champ', 'corriger_ligne', 'ajouter_ligne', 'revenir_valeur_lue', 'lignes_semblables', // 074 et 075 (M16) : corriger ce qui a été lu, une personne seulement
  'regler_lecture_factures_moteur', // 058 : le moteur de lecture des factures, réglé par Jérôme seul depuis l'écran (le serveur contrôle l'identité)
  'regler_controles_factures_source', // 138 (A1a) : la source des contrôles des factures, réglée par le titulaire seul depuis l'écran (le serveur contrôle l'identité)
  'ajouter_contact_fournisseur', 'modifier_contact_fournisseur', 'retirer_contact_fournisseur', 'remettre_contact_fournisseur', // 078 : les contacts d'un fournisseur, gestes d'une personne
  'ajouter_contact_fournisseur_agence', 'contact_fournisseur_agence', // 234 : ajouter un contact avec son agence, et le contrôle de l'agence : jamais par /rpc pour n8n ; fermées aussi par la base (revoke)
  'noter_appel_fournisseur', 'noter_contacts_groupes', 'annuler_contacts_groupes', // 079 (N2) : noter un appel, « message copié », « Annuler » un contact : gestes d'une personne
  'reconnaitre_iban', 'retirer_iban_reconnu', // 093 (A2-2) : reconnaître ou retirer un IBAN, geste d'une personne depuis l'écran seulement ; les fonctions SQL sont aussi fermées à n8n par la base (revoke)
  'affecter_facture', // 100 (AF1) : affecter une facture (chantier, Stock, catégorie), geste d'une personne ; la base le refuse aussi à n8n (revoke, voie et personne)
  'affecter_tache', // 245 : la tâche d'une facture, à l'écran ; la base la refuse aussi à n8n
  'dire_personne_lue', 'personne_compter', 'personnes_lues_de_facture', 'personne_chantiers_du_jour', // 220 : les personnes des heures, jamais n8n (la base le refuse aussi)
  'regler_mode_choix_ia', 'poser_agence_facture_proposee', 'retenir_choix_ia', 'noter_verdict_choix', // 177 : la mémoire des propositions, gestes d'une personne ; fermées aussi à n8n par la base
  'affecter_compte', 'regler_mode_compte', 'supprimer_lien_compte', 'charger_comptes', 'valider_comptes_auto', 'carnet_retenir', 'carnet_noter_verdict', 'carnet_noter_facture', // 181 et 186 : les comptes, gestes d'une personne ou passe du serveur ; fermées aussi à n8n par la base
  'carnet_oublier_article', 'carnet_oublier_facture', // 248 : « Revenir à la proposition », appelées par affecter_compte seulement
  'regler_mode_categorie', 'supprimer_lien_categorie', 'retenir_categorie_du_geste', 'carnet_categories_retenir', 'carnet_categories_noter', 'categories_de_facture', // 190 : la mémoire des catégories, gestes d'une personne ; fermées aussi à n8n par la base
  'regler_mode_pas_de_bl', 'supprimer_lien_pas_de_bl', 'retenir_pas_de_bl', 'carnet_pas_de_bl_noter', 'habitudes_bl_de_facture', // 225 : la mémoire de « Aucun BL », gestes d'une personne ; fermées aussi à n8n par la base
  'valider_pas_de_bl_auto', 'valider_pas_de_bl_auto_facture', 'pas_de_bl_auto_lignes', 'pas_de_bl_auto_defait', // 227 : passe du robot des règles ; fermées aussi à n8n par la base
  'valider_categories_auto', 'valider_categories_auto_facture', 'categorie_auto_defaite', // 197 : passe du robot des règles ; fermées aussi à n8n par la base
  'retirer_nom_chantier_lu', // 136 (AF5a) : supprimer une écriture de chantier retenue, geste d'une personne ; la base le refuse aussi à n8n (revoke, voie et personne)
  'factures_saisir_main', 'factures_refuser_meme', 'saisir_facture_main', 'refuser_meme_facture', // 121 (A1a) : saisir une facture à la main, refuser un rapprochement : gestes d'une personne
  'facture_main_faire_compter', 'facture_meme_a_trancher', // 189 (A3) : faire compter une saisie sans PDF, le verrou « même facture » : jamais n8n ; fermées aussi par la base (revoke, voie, personne)
  'facture_meme_verrou', 'facture_meme_confirmee', 'facture_saisie_en_double', 'agence_du_fournisseur_saisi', 'scan_du_oui_a_lire', 'saisie_main_poser_lignes', 'relier_lignes_saisies_main', // 191 (A3, lot 2) : les aides du comptage, la lecture du PDF du « Oui » et ses lignes : la porte, la routine ou le rôle de lecture ; jamais n8n
  'factures_joindre_pdf', 'factures_joindre_pdf_refus', 'scans_rattaches_aux_saisies', 'factures_confirmer_meme', 'factures_trancher_ecart_saisie', 'confirmer_meme_facture', 'trancher_ecart_saisie_facture', 'factures_defaire_meme', 'defaire_meme_facture', // 128 (A1b) + 198 : « Oui, c'est la même facture » et l'écart saisie / PDF : gestes d'une personne
  'factures_acquitter_point', 'factures_annuler_acquittement', 'acquitter_point_facture', 'annuler_acquittement_point', // 142 (Acquitter 1) : acquitter un point, l'annuler : gestes d'une personne ; fermés aussi à n8n par la base (revoke, voie, garde)
  'valider_lien_bl', 'refuser_lien_bl', 'reprendre_lien_bl', 'defaire_lien_bl', 'corriger_numero_bl', // 157 (rapprochement des BL) : gestes d'une personne ; fermés aussi à n8n par la base (revoke, voie, garde)
  'choisir_bl', 'choisir_bl_bon', // 222 : le choix « BL » d'une ligne : geste d'une personne ; fermé aussi par la base (revoke, voie, personne)
  'saisir_bon_main', // 233 : un bon de livraison saisi à la main : geste d'une personne ; fermé aussi par la base (revoke, voie, personne)
  // 145 (« plus de validation ») : faire compter une facture (choisir son agence), l'essai chiffré, la règle d'ordre et l'interrupteur : jamais n8n ; fermés aussi par la base (revoke, voie, personne)
  'factures_compter', 'choisir_agence_facture', 'compter_essai', 'assignations_ouvertes', 'sans_validation_actif',
  'rejeter_facture', 'annuler_rejet_facture', // 113 (spec 10) : rejeter une facture, annuler le rejet : gestes d'une personne ; fermés aussi à n8n par la base (revoke)
  'changer_agence_facture', 'changer_agence', 'recaler_numero_facture_validee', 'libelle_agence_journal', // 143 : changer l'agence d'une facture validée, geste d'une personne ; fermées aussi à n8n par la base (revoke)
  'poser_agence_facture', 'poser_agence', 'retirer_agence', // 175 : enregistrer (ou remettre « À choisir ») l'agence d'une facture qui ne compte pas encore, geste d'une personne ; fermée aussi à n8n par la base (voie)
  'completer_siren_fournisseur', // 159 (AG1b) : remplir le SIREN vide d'une fiche, geste définitif d'une personne ; fermée aussi à n8n par la base (revoke)
  'fiches_reclamant_cle', 'rendre_cle_facture_rejetee', 'rattraper_cles_rejetees', 'factures_decisions_cle_numero', // 160 (DBL1) : la clé du numéro passe à la fiche gardée : appelées par la base seule
  'changer_vendu_chantier', 'regler_mode_rentabilite', 'rentabilite_factures_chantier', 'rentabilite_mode', // 187 (rentabilité) : gestes d'une personne et lecture de l'écran
  'poser_taux_personne', 'enregistrer_heures_semaine', // 208 : taux et heures (sensibles), gestes d'une personne ; fermées aussi à n8n par la base
  'rentabilite_parts_chantier', // 210 : les parts de factures, lecture de l'écran
  'bl_liste', // 235 : la liste des bons de livraison, lecture de l'écran
  'bl_liste_doublons', // 242 : les bons en double ou rejetés, lecture de l'écran
  'bl_fiche', 'corriger_bon', // 246 : la fiche d'un bon ; la correction est le geste d'une personne, fermée aussi par la base (revoke, voie, garde)
  'rejeter_bl', 'annuler_rejet_bl', // 242 : gestes d'une personne à l'écran ; fermés aussi par la base (revoke, voie, garde)
  'accepter_hausses', // 118 (NG1) : accepter les N hausses d'un coup, geste d'une personne ; fermé aussi à n8n par la base (revoke de robot_reflets)
  'ajouter_note_article_reference', 'changer_unite_reference', 'unite_reference_impact',
  // 149 et AD3 (152) : créer une agence (un clic d'une personne) et ranger l'agence trouvée (le robot des règles seulement) : jamais par /rpc pour n8n.
  'creer_agence_avec_code_postal', 'proposer_agence_facture',
  // 156 et 137 (machine à calculer les hausses, PR 2a) : proposer, ouvrir et régler une négociation (gestes d'une personne) ; refaire les carnets (la routine du jour) : jamais par /rpc pour n8n.
  'suggerer_negociation', 'ouvrir_negociation', 'regler_reference_negociation', 'carnets_passage_du_jour', 'refaire_carnets_article', 'carnets_refaire_tout',
  'rapport_categories_achat', // 195 : le rapport des achats par catégorie : l'écran et l'assistant seulement ; fermé aussi à n8n par la base (revoke)
  'rapport_categories_factures', // 203 (25/12/2026) : les factures de sa ligne jaune : l'écran seulement ; fermé aussi à n8n par la base (revoke)
]); // 097 (C3-1) : notes et unité d'un article interne, gestes d'une personne ; fermées aussi à n8n par la base (revoke)
/**
 * A1 (29/11/2026) : la voie de n8n FERMÉE. La marque est une fonction de la base (porte_n8n_fermee, créée par fermer_voie_n8n() de 023, retirée par
 * rouvrir_voie_n8n()) : la porte la voit dans le catalogue du rôle de n8n (cache de 5 minutes au plus). Avec la marque, n8n n'a plus que ces listes FERMÉES.
 * Relevé des workflows qui restent à n8n, le 29/11/2026 (ajout et relecture d'une facture, rapprochement par l'IA, reflets du registre).
 */
export const MARQUE_N8N_FERMEE = 'porte_n8n_fermee';
/**
 * 103 (AF2, 15/12/2026) : vues que la voie n8n ne lit JAMAIS par leur nom (refus 403 lecture_refusee AVANT tout SQL). La base donne à robot_reflets la lecture seule de
 * v_affectation_lignes (et des vues intermédiaires) seulement parce que la chaîne security_invoker des vues de chiffres (v_td_chantiers, v_budget_chantiers…) l'exige ;
 * n8n n'atteint la base que par cette porte : il reste donc hors des vues d'affectation. La lecture par la porte ne nomme qu'une relation (aucune jointure, « select »
 * ne prend que des colonnes de cette relation, porte-requetes.js) : aucune autre route ne permet de nommer ces vues.
 */
export const LECTURES_INTERDITES_N8N = Object.freeze(['factures_pdf_joints', 'factures_rejets', 'v_factures_a_reclamer', 'v_factures_meme_possible', 'v_factures_meme_montants', 'v_factures_saisie_ecarts', 'factures_meme_confirmes', 'factures_meme_refus', 'v_factures_meme_confirmees', 'factures_saisie_ecarts_gardes', 'v_affectation_lignes', 'v_affectation_endroits', 'v_affectation_taches' /* 245 */, 'v_factures_destinations', 'v_factures_affectees', 'affectations_reparties', 'v_affectations_reparties_ecarts', 'v_factures_avancement', 'v_factures_avancement_etape' /* 204 */,
  'v_chantiers_lus_bons', 'v_noms_chantiers_lus', 'noms_chantiers_lus', // 136 (AF5a) : propositions et écritures retenues, jamais n8n
  'v_chantiers_lus_factures', // 166 : le chantier lu en tête d'une facture sans bon
  'v_personnes_lues_bons', 'v_personnes_lues_factures', 'v_personnes_heures', 'v_personnes_lues_retenues', // 220 : les personnes des heures : ni n8n, ni navigateur, ni assistant en direct
  'v_chantiers_vendu', 'v_chantiers_vendus_historique', 'v_rentabilite_chantiers', 'chantiers_vendus', 'rentabilite_modes', // 187 (rentabilité) : vues et tables, jamais n8n
  'v_chantiers_statut', // 210 : le statut en vigueur, jamais n8n
  'v_chantiers_nom_recu', // 221 : n8n lit le nom par « chantiers », jamais cette vue
  'v_chantiers_recus', 'v_chantiers_infos_recues', 'v_rentabilite_depuis', // 223 : de même
  'v_chantiers_fiche_client', // 213 : coordonnées du client et du contact, jamais n8n
  'v_chantiers_a_relier', 'v_chantiers_tiers', 'v_rentabilite_heures', 'v_heures', 'v_taches_tiers', 'chantiers_tiers', 'taches_tiers', 'heures_tiers', 'heures_tiers_jours', 'ouvriers_tiers', 'chantiers_correspondances', // 207 (L3) : jamais n8n
  'v_creations_tiers', 'creations_tiers', 'creations_tiers_evenements', // 219 : jamais n8n
  'v_achats_tiers_chantier', 'v_achats_chantier_en_vigueur', 'achats_tiers', // 224 : achats du logiciel de chantier, jamais n8n
  'v_envois_tiers', 'v_envois_a_envoyer', 'envois_lots', 'envois_tiers', 'envois_tiers_parts', 'envois_evenements', 'rentabilite_reglages', // 209 (L5) : jamais n8n
  'v_ouvriers', 'v_heures_saisies', 'v_heures_saisies_personnes', 'ouvriers_taux', 'heures_saisies', // 208 : taux, heures et coûts, jamais n8n
  'v_agences_posees', // 175 : qui a posé l'agence d'une facture
  'v_choix_ia_retenus', 'v_agences_lues_factures', 'choix_ia_verdicts', 'v_liens_ia_facture', // 177, 178 : la mémoire des propositions, ses compteurs, ses verdicts et les liens d'une facture
  'v_comptes_facture', 'v_comptes_comptables', 'v_carnet_comptes', 'v_comptes_montants', 'comptes_comptables', 'carnet_comptes', 'carnet_comptes_verdicts', 'comptes_factures', // 181 : les comptes et leur carnet
  'v_comptes_revenir', // 248
  'v_categories_facture', 'v_carnet_categories', 'carnet_categories', 'carnet_categories_verdicts', // 190 : la mémoire des catégories
  'v_categories_auto', // 197
  'v_bl_habitudes_facture', 'v_carnet_pas_de_bl', 'carnet_pas_de_bl', 'carnet_pas_de_bl_verdicts', // 225
  'v_bl_auto', // 227
  'v_bl_liste', // 235 : lue par la fonction bl_liste() seulement ; ni le navigateur, ni n8n
  'achats_bl_rejets', 'v_bl_rejets_courants', 'v_bl_doublons', 'v_bl_liste_doublons', // 242 : la porte et la fonction bl_liste_doublons() seulement ; ni le navigateur, ni n8n
  'achats_bl_corrections', 'v_bl_corrections_courantes', 'v_bl_valeurs', // 246 : la porte et bl_fiche() seulement
  'v_noms_chantiers_lus_fournisseurs', // 158 (L10) : les écritures retenues, fournisseur par fournisseur
  // 137 (machine à calculer les hausses) : les trois tables et les cinq vues des carnets : jamais n8n. Cinq d'entre elles se lisent à l'écran depuis la PR 2a (LECTURES_NAVIGATEUR) ;
  // carnets_hausses, negociations_references et v_carnets_hausses_ecarts ne se lisent par aucune voie de la porte. L'assistant : quatre vues (PR 2b, LECTURES_ASSISTANT).
  'carnets_hausses', 'carnets_hausses_lignes', 'negociations_references', 'v_enjeux_hausses', 'v_carnets_hausses', 'v_carnets_hausses_fournisseurs', 'v_carnets_hausses_mois', 'v_carnets_negociations', 'v_carnets_hausses_ecarts',
  // 162 : le montant gardé à chaque copie du message : la table ne se lit par aucune voie de la porte (l'écran lit la dernière copie dans v_carnets_negociations).
  'negociations_copies',
  // 142 (Acquitter 1) : les points acquittés (table et vues), jamais n8n. La vue « en vigueur » est ouverte à l'écran (LECTURES_NAVIGATEUR, « Acquitter 2 ») ;
  // le journal, seulement quand un écran le lira en direct ; à l'assistant avec « Acquitter 3 » : une table de la liste blanche doit être lue par un écran (test 3.1c de base-porte.test.js).
  'v_factures_points_acquittes', 'v_factures_points_acquittes_journal', 'factures_points_acquittes',
  // 145 : la vue du comptage, jamais n8n. Ouverte à l'écran (LECTURES_NAVIGATEUR) par l'écran A4 « fiche sans Rouvrir » (22/12/2026) ; plus tard à l'assistant.
  'v_factures_comptage',
  // 152 (AD3) : l'agence trouvée par le logiciel et le texte lu sur la facture (preuve) : jamais n8n.
  'factures_agence_trouvee',
  // 157 : le rapprochement des BL (quatre vues, deux tables), jamais n8n.
  'v_bl_recus', 'v_bons_facture', 'v_bl_rapprochement', 'v_bl_facture', 'achats_bl_liens', 'achats_bl_lectures', 'v_bl_types', 'v_bons_deja_factures' /* 179 */,
  'v_bl_endroits', 'v_bl_lignes', 'v_bl_factures_avancement', 'achats_bl_choix' /* 222 */,
  'v_bl_ecritures_main', 'achats_bl_ecritures_main' /* 180 */, 'achats_bl_saisies_main' /* 233 */,
  'v_achats_supprimes', 'achats_suppressions', // 206 : la trace des suppressions
  'courriels_envois', 'courriels_envois_issues', 'v_courriels_envois', // 231 : les e-mails envoyés depuis l'écran (adresses des destinataires), jamais n8n
]);
export const RPC_PERMISES_N8N = Object.freeze(['consommer_ticket_porte', 'catalogue_a_rapprocher', 'references_pour_suggestion', 'suggerer_groupe_rapprochement']);
export const TABLES_ECRITES_PAR_N8N = Object.freeze(['n8n_executions', 'couts_ia', 'courriels_recus', 'openrouter_cles_releves']);
/** Jamais écrites par n8n (marque ou pas) : toute table ou vue d'une facture, de ses lignes, de ses cases, de ses affectations ou de ses bons. */
export const TABLES_JAMAIS_ECRITES_PAR_N8N = /factur|^affectations|^achats_bl/i;
/** Fonctions qui écrivent une facture ou ses lignes : jamais pour n8n (marque ou pas). */
export const RPC_QUI_ECRIVENT_UNE_FACTURE = Object.freeze(['remplacer_lignes_facture', 'relier_facture_chantier', 'rouvrir_facture', 'factures_recaler_cles', 'lier_ligne_article',
  'rattacher_lignes_facture', 'rattacher_lignes_facture_interne', 'relier_lignes_arrivee', 'relier_lignes_arrivee_si_permis', 'ranger_repartition_facture']);
/** Colonnes de décision d'une facture (la table `factures` n'est plus écrite du tout par n8n : la liste reste le repère de ce que seul un humain décide). */
export const COLONNES_FACTURE_FERMEES_N8N = Object.freeze(['statut', 'decide_par', 'decide_par_id', 'date_decision', 'motif_refus', 'motif_acceptation',
  'alertes_a_la_decision', 'acceptee_malgre_alerte', 'archivee_le', 'archivee_par', 'chantier_id', 'etablissement_id', 'fournisseur_id',
  // 074 (M16) : ce que la correction à la main affiche en plus (vue v_factures_corrections_etat ; fermé ici aussi, au cas où la vue factures les porterait un jour).
  'fournisseur_siren_affiche', 'fournisseur_siret_affiche', 'nb_corrections_en_vigueur', 'lecture_corrigee']);
const REFUS_FONCTION = () => new ErreurPorte(403, 'fonction_refusee', 'Fonction refusée.');
const REFUS_ECRITURE = () => new ErreurPorte(403, 'ecriture_refusee', 'Écriture directe refusée : passe par l\'action prévue.');
/** Voie n8n fermée : la fonction appelée doit être dans RPC_PERMISES_N8N (lève sinon). Sans la marque dans le catalogue : rien n'est contrôlé de plus. */
export function verifierFonctionN8nFermee(catalogue, nomFonction) {
  if (!catalogue?.fonctions?.has?.(MARQUE_N8N_FERMEE)) return;
  if (!RPC_PERMISES_N8N.includes(nomFonction)) throw REFUS_FONCTION();
}
/** Voie n8n fermée : table de la liste (lève sinon). Sans la marque : rien de plus. */
export function verifierEcritureN8nFermee(catalogue, nomTable) {
  if (!catalogue?.fonctions?.has?.(MARQUE_N8N_FERMEE)) return;
  if (!TABLES_ECRITES_PAR_N8N.includes(nomTable)) throw REFUS_ECRITURE();
}
/** Dossiers de stockage connus : les PDF des factures, et (Courrier, PR 1) les e-mails bruts et pièces jointes déposés par le robot. `factures` reste le premier. */
export const DOSSIERS = Object.freeze(['factures', 'courrier']);
/** Dossiers qu'un LIEN SIGNÉ (10 minutes) peut servir, lu par `servirLien` seul : `echeances` (E5) et `visites` (photos) s'ajoutent ; le dépôt et la signature HTTP continuent de les refuser. */
export const DOSSIERS_SERVIS_PAR_LIEN = Object.freeze([...DOSSIERS, 'echeances', 'visites']);
/** Dossiers où la route HTTP `deposer` ne range JAMAIS rien, quelle que soit la voie (écran, n8n, assistant) : seul le robot y range, par rangerFichierCourrier. */
export const DOSSIERS_SANS_DEPOT_HTTP = Object.freeze(['courrier']);
/** Types permis dans `factures` (inchangés : ni XML, ni SVG, ni HTML). Note (Courrier PR 4) : la porte d'Achats y recopie aussi, pour les BL, des images et du XML venus de Courrier ; ils sont servis en octet-stream avec nosniff (TYPES_EN_LIGNE : PDF et images seulement). */
export const TYPES_FICHIER = /^(application\/pdf|application\/octet-stream|image\/(png|jpeg|webp|gif|tiff|heic))$/;
/**
 * Types permis PAR DOSSIER (Courrier PR 1, spec §2.4 « Types de pièces gardés ») : `courrier` = PDF, images, XML et l'e-mail brut (message/rfc822) ;
 * `application/octet-stream` n'y est gardé que si les premiers octets sont « %PDF- » (il est alors rangé comme application/pdf) ; un « application/pdf » qui ne
 * commence pas ainsi est refusé. Jamais SVG ni HTML.
 */
export const TYPES_PAR_DOSSIER = Object.freeze({
  factures: TYPES_FICHIER,
  courrier: /^(application\/pdf|application\/octet-stream|image\/(png|jpeg|webp|gif|tiff|heic)|application\/xml|text\/xml|message\/rfc822)$/,
});
/** Seuls types servis EN LIGNE par un lien temporaire : PDF et images. Tout le reste part en téléchargement, en application/octet-stream (spec §4, 3 et 3 ter). */
export const TYPES_EN_LIGNE = /^(application\/pdf|image\/(png|jpeg|webp|gif|tiff|heic))$/;

const commencePdf = (contenu) => Buffer.isBuffer(contenu) && contenu.length >= 5 && contenu.subarray(0, 5).toString('latin1') === '%PDF-';

/** Le type sous lequel un fichier se range dans `dossier`, ou null s'il est refusé. `factures` : exactement la règle d'avant (type annoncé dans la liste). */
export function typeRangeable(dossier, type, contenu) {
  const motif = TYPES_PAR_DOSSIER[dossier];
  const t = String(type ?? '').split(';')[0].trim().toLowerCase();
  if (!motif || !motif.test(t)) return null;
  if (dossier !== 'courrier') return t;
  if (t === 'application/octet-stream') return commencePdf(contenu) ? 'application/pdf' : null;
  if (t === 'application/pdf') return commencePdf(contenu) ? t : null;
  return t;
}

const SEGMENT_COURRIER = /^[A-Za-z0-9_-][A-Za-z0-9._-]{0,127}$/;

/**
 * Le robot « courrier » range un fichier dans le dossier `courrier` (appel de bibliothèque, DANS SON PROCESSUS : jamais par la route HTTP `deposer`).
 * `chemin` : relatif au dossier, segments sûrs seulement (ex. « 1/<empreinte>.eml », « 1/<empreinte>/2 ») ; jamais le nom du fichier reçu (spec §2.4).
 * N'ÉCRASE JAMAIS : si le chemin existe déjà, le fichier en place est gardé (`existait: true`). Lève ErreurPorte (400 chemin, 400 vide, 413 trop gros, 415 type).
 */
export async function rangerFichierCourrier({ stockage, bucket }, chemin, contenu, type) {
  const segments = String(chemin ?? '').split('/');
  if (!segments.length || segments.length > 6 || !segments.every((x) => SEGMENT_COURRIER.test(x) && x !== '.' && x !== '..')) {
    throw new ErreurPorte(400, 'chemin_refuse', 'Chemin du fichier refusé.');
  }
  if (!Buffer.isBuffer(contenu) || contenu.length === 0) throw new ErreurPorte(400, 'fichier_vide', 'Fichier vide.');
  if (contenu.length > TAILLE_FICHIER_MAX) throw new ErreurPorte(413, 'fichier_trop_gros', 'Fichier trop gros.');
  const rangeComme = typeRangeable('courrier', type, contenu);
  if (!rangeComme) throw new ErreurPorte(415, 'type_refuse', 'Type de fichier non enregistré.');
  const cle = `courrier/${segments.join('/')}`;
  try {
    await stockage.ecrire(bucket, cle, contenu, { contentType: rangeComme, remplacer: false });
  } catch (e) {
    if (e instanceof ErreurPorte && e.statut === 409) return { cle, type: rangeComme, existait: true };
    throw e;
  }
  return { cle, type: rangeComme, existait: false };
}
export const ENTETES_CORS = 'apikey, authorization, content-type, prefer, accept, range';
export const ENTETES_EXPOSES = 'Content-Range, Content-Length, Accept-Ranges';

// ————— Configuration —————

const ESPACE = /^[a-z0-9][a-z0-9-]{1,39}$/;
const INSTANCE = /^[a-z][a-z0-9-]{4,61}[a-z0-9]:[a-z]+-[a-z]+[0-9]+:[a-z][a-z0-9-]{0,97}$/;
const NOM_PG = /^[a-z_][a-z0-9_]{0,62}$/;
const BUCKET = /^[a-z0-9][a-z0-9._-]{1,220}[a-z0-9]$/;

/** Erreur de configuration : la porte répond 503 « pas branchée ». */
export class ConfigurationAbsente extends Error {
  constructor(raison) { super(raison); this.name = 'ConfigurationAbsente'; }
}

/** Valide le JSON du secret BASE_PORTE. Lève ConfigurationAbsente (sans jamais citer une valeur). */
export function validerConfiguration(texte) {
  let c;
  try { c = JSON.parse(texte); } catch { throw new ConfigurationAbsente('secret illisible'); }
  if (!c || typeof c !== 'object' || Array.isArray(c)) throw new ConfigurationAbsente('secret mal formé');
  const texteNonVide = (v) => typeof v === 'string' && v.trim() !== '';
  if (!texteNonVide(c.instance) || !INSTANCE.test(c.instance)) throw new ConfigurationAbsente('instance mal formée');
  if (!texteNonVide(c.base) || !NOM_PG.test(c.base)) throw new ConfigurationAbsente('base mal formée');
  if (!texteNonVide(c.utilisateur) || !NOM_PG.test(c.utilisateur)) throw new ConfigurationAbsente('utilisateur mal formé');
  if (!texteNonVide(c.mot_de_passe)) throw new ConfigurationAbsente('mot de passe absent');
  if (!texteNonVide(c.espace) || !ESPACE.test(c.espace)) throw new ConfigurationAbsente('espace mal formé');
  if (!texteNonVide(c.bucket) || !BUCKET.test(c.bucket)) throw new ConfigurationAbsente('réserve de fichiers mal formée');
  if (typeof c.cle_liens !== 'string' || c.cle_liens.length < 32) throw new ConfigurationAbsente('clé des liens trop courte');
  const origines = c.origines ?? [];
  if (!Array.isArray(origines)) throw new ConfigurationAbsente('origines mal formées');
  const propres = origines.map((o) => {
    let u;
    try { u = new URL(String(o)); } catch { throw new ConfigurationAbsente('origine mal formée'); }
    if (u.protocol !== 'https:' || u.origin !== String(o).replace(/\/$/, '')) throw new ConfigurationAbsente('origine mal formée (https://hôte attendu)');
    return u.origin;
  });
  // Essai à blanc (04/12/2026) : `essai_a_blanc: true` ouvre le mode dans CETTE maison (une maison d'essai). Absent ou false : fermé (la vraie maison n'a pas ce champ).
  // Toute autre valeur (« true » en texte, 1…) est une erreur de configuration : jamais un mode ouvert par une coquille.
  if (c.essai_a_blanc !== undefined && typeof c.essai_a_blanc !== 'boolean') throw new ConfigurationAbsente('essai à blanc mal formé (true ou false attendu)');
  return Object.freeze({
    instance: c.instance, base: c.base, utilisateur: c.utilisateur, mot_de_passe: c.mot_de_passe,
    espace: c.espace, bucket: c.bucket, cle_liens: c.cle_liens, origines: Object.freeze(propres),
    essai_a_blanc: c.essai_a_blanc === true,
  });
}

// ————— Essai à blanc (décision de Jérôme du 04/12/2026) —————
// Pour les tests automatiques qui ne doivent laisser AUCUNE trace dans la base (le déclencheur `socle_pas_de_suppression` interdit tout DELETE : on ne peut pas « nettoyer après ») :
// la transaction fait tout son travail, puis la porte envoie `rollback` au lieu de `commit`. Rien n'est écrit ; la réponse porte `a_blanc: true`.
//  - Déclencheur : l'EN-TÊTE `X-Porte-Essai-A-Blanc: true`, lu par l'entrée (la porte, ou la fonction appelable du Devis) ; JAMAIS le corps de la demande. Il devient `appelant.aBlanc`.
//  - Deux verrous, contrôlés côté serveur à l'exécution, dans chaque entrée ET dans `dansTransaction` (par où tout passe) :
//      1. le champ `essai_a_blanc: true` du secret de la porte (absent du secret de la vraie maison : refus par défaut) ;
//      2. l'identité : la voie de l'écran ET un compte de la liste injectée (`comptesEssaiABlanc` : le compte de Jérôme ; vide = personne). n8n, les assistants, les robots et les
//         comptes d'un client (éditeur ou lecteur) sont refusés.
//  - Ce qui sort de la transaction n'est pas rattrapé par un rollback : les écritures de fichiers sont neutralisées ; les actions qui appellent une IA ou un service extérieur, ou qui
//    ouvrent plusieurs transactions, sont REFUSÉES à blanc (liste fermée `actionsABlanc` de chaque service).
//  - Limite connue : les compteurs de la base (`generated always as identity`, séquences) avancent malgré le rollback : un essai à blanc laisse des TROUS de numérotation, aucune ligne.
export const ENTETE_ESSAI_A_BLANC = 'x-porte-essai-a-blanc';
export const MESSAGE_ESSAI_A_BLANC_REFUSE = 'Essai à blanc refusé : il n\'est pas ouvert dans cette maison, ou pas pour ce compte. Rien n\'a été fait.';
export const MESSAGE_ESSAI_A_BLANC_INVALIDE = 'En-tête d\'essai à blanc invalide : la seule valeur comprise est « true ». Rien n\'a été fait.';
export const MESSAGE_ESSAI_A_BLANC_IMPOSSIBLE = 'Cette action ne se fait pas à blanc : elle travaille en plusieurs temps (plusieurs transactions) ou sort de la base (IA, service extérieur, fichier). Rien n\'a été fait.';

/** Liste propre des comptes qui ont droit à l'essai à blanc (minuscules ; tout ce qui n'est pas une adresse est écarté ; vide = personne). */
export function comptesEssaiABlancPropres(comptes) {
  return Object.freeze((Array.isArray(comptes) ? comptes : []).filter((e) => typeof e === 'string' && e.includes('@')).map((e) => e.trim().toLowerCase()));
}

/**
 * L'en-tête d'une requête demande-t-il un essai à blanc ? `lire(nom)` rend la valeur de l'en-tête (ou undefined). Absent : false. « true » : true.
 * Présent avec une AUTRE valeur : lève 400 (un test qui croit être à blanc ne doit jamais écrire pour de vrai à cause d'une coquille).
 */
export function demandeEssaiABlanc(lire) {
  let v = lire(ENTETE_ESSAI_A_BLANC);
  if (Array.isArray(v)) v = v.length === 1 ? v[0] : v.join(',');
  if (v === undefined || v === null) return false;
  if (String(v).trim().toLowerCase() !== 'true') throw new ErreurPorte(400, 'essai_a_blanc_invalide', MESSAGE_ESSAI_A_BLANC_INVALIDE);
  return true;
}

/** Les deux verrous, sans rien lever : le champ du secret ET (voie de l'écran + compte de la liste). `appelant` = { voie, utilisateur }. */
export function essaiABlancPermis(config, appelant, comptes) {
  const qui = typeof appelant?.utilisateur === 'string' ? appelant.utilisateur.trim().toLowerCase() : '';
  return config?.essai_a_blanc === true && appelant?.voie === 'navigateur' && qui !== '' && comptesEssaiABlancPropres(comptes).includes(qui);
}

/** Les deux verrous : lève 403 (un seul code, un seul texte : on ne dit pas lequel a refusé). */
export function exigerEssaiABlanc(config, appelant, comptes) {
  if (!essaiABlancPermis(config, appelant, comptes)) throw new ErreurPorte(403, 'essai_a_blanc_refuse', MESSAGE_ESSAI_A_BLANC_REFUSE);
}

/** Refus d'une action qui ne peut pas se faire à blanc (plusieurs transactions, IA, service extérieur). */
export const refusEssaiABlancImpossible = () => new ErreurPorte(400, 'essai_a_blanc_impossible', MESSAGE_ESSAI_A_BLANC_IMPOSSIBLE);

/**
 * Lecteur avec cache court. `lireSecret(nom)` : async → texte. Un ÉCHEC est aussi gardé `dureeMs` (cache négatif, relecture Fable du 26/11/2026) :
 * dans une maison sans base (le secret n'existe pas), la fonction est publique et ne doit pas interroger Secret Manager à chaque requête.
 */
export function creerLecteurConfiguration({ lireSecret, nomSecret = NOM_SECRET_PORTE, maintenant = Date.now, dureeMs = DUREE_CACHE_CONFIG_MS }) {
  let cache = null; // { valeur } ou { erreur }, avec expire
  return async function lire() {
    const t = maintenant();
    if (cache && cache.expire > t) { if (cache.erreur) throw cache.erreur; return cache.valeur; }
    try {
      let texte;
      try { texte = await lireSecret(nomSecret); } catch { throw new ConfigurationAbsente('secret introuvable'); }
      const valeur = validerConfiguration(texte);
      cache = { valeur, expire: t + dureeMs };
      return valeur;
    } catch (e) {
      const erreur = e instanceof ConfigurationAbsente ? e : new ConfigurationAbsente('secret illisible');
      cache = { erreur, expire: t + dureeMs };
      throw erreur;
    }
  };
}

/** Clé de n8n (secret BASE_PORTE_N8N par défaut ; `nomSecret` pour la porte de test) avec le même cache. Clé absente ou trop courte : lève (n8n est alors refusé). */
export function creerLecteurCleN8n({ lireSecret, nomSecret = NOM_SECRET_N8N, maintenant = Date.now, dureeMs = DUREE_CACHE_CONFIG_MS }) {
  let cache = null; // succès ou échec, gardé dureeMs (cache négatif)
  return async function lire() {
    const t = maintenant();
    if (cache && cache.expire > t) { if (cache.erreur) throw cache.erreur; return cache.valeur; }
    let valeur;
    try { valeur = String(await lireSecret(nomSecret)).trim(); } catch { valeur = ''; }
    if (valeur.length < 32) {
      const erreur = new ConfigurationAbsente('clé n8n absente ou trop courte');
      cache = { erreur, expire: t + dureeMs };
      throw erreur;
    }
    cache = { valeur, expire: t + dureeMs };
    return valeur;
  };
}

/** Clé du robot de copie (secret BASE_PORTE_COPIE) : même lecteur que celui de n8n (cache, 32 caractères au moins), un autre secret. Absente ou trop courte : lève (le robot est alors refusé). */
export function creerLecteurCleCopie({ lireSecret, nomSecret = NOM_SECRET_COPIE, maintenant = Date.now, dureeMs = DUREE_CACHE_CONFIG_MS }) {
  return creerLecteurCleN8n({ lireSecret, nomSecret, maintenant, dureeMs });
}

// ————— Comparaisons et liens signés —————

/** Égalité en temps constant (les deux côtés sont d'abord réduits à une empreinte de même longueur). */
export function egalTempsConstant(a, b) {
  const ea = createHash('sha256').update(String(a)).digest();
  const eb = createHash('sha256').update(String(b)).digest();
  return timingSafeEqual(ea, eb);
}

const signature = (cle, chemin, expiration) => createHmac('sha256', cle).update(`${chemin}|${expiration}`).digest('base64url');

/** Jeton d'un lien temporaire : « <expiration en secondes>.<HMAC-SHA256(chemin|expiration)> ». */
export function jetonLien(cle, chemin, expiration) {
  return `${expiration}.${signature(cle, chemin, expiration)}`;
}

/** Vrai si le jeton est bien formé, signé pour CE chemin, non expiré et pas trop lointain. `maintenantS` en secondes. */
export function jetonLienValide(cle, chemin, jeton, maintenantS) {
  const m = /^(\d{10})\.([A-Za-z0-9_-]{43})$/.exec(String(jeton ?? ''));
  if (!m) return false;
  const expiration = Number(m[1]);
  if (expiration < maintenantS || expiration > maintenantS + DUREE_LIEN_MAX_S + 60) return false;
  const attendu = Buffer.from(signature(cle, chemin, expiration));
  const recu = Buffer.from(m[2]);
  return attendu.length === recu.length && timingSafeEqual(attendu, recu);
}

// ————— Stockage réel (Cloud Storage, SDK d'administration) —————

/** Adaptateur Cloud Storage : `ecrire(bucket, nom, contenu, { contentType, remplacer })`, `lire(bucket, nom)` → { contenu, contentType } | null. */
export function creerStockageGcs({ obtenir, noterReserve = (l) => process.stderr.write(`${JSON.stringify(l)}\n`) } = {}) {
  const storage = obtenir ?? (async () => {
    const { getApps, initializeApp } = await import('firebase-admin/app');
    const { getStorage } = await import('firebase-admin/storage');
    if (!getApps().length) initializeApp();
    return getStorage();
  });
  return {
    /** Les fichiers rangés sous `prefixe` dont le CONTENU est identique (empreinte MD5 tenue par Cloud Storage : rien n'est téléchargé). Rend leurs noms complets. */
    async memeContenu(bucket, prefixe, contenu) {
      const md5 = createHash('md5').update(contenu).digest('base64');
      const [fichiers] = await (await storage()).bucket(bucket).getFiles({ prefix: prefixe });
      return fichiers.filter((f) => f.metadata?.md5Hash === md5).map((f) => f.name);
    },
    /** Les mêmes, quand on n'a que la taille et le SHA-256 : seuls les fichiers de CETTE taille (20 au plus) sont téléchargés et comparés. */
    async memeEmpreinte(bucket, prefixe, { taille, empreinte }) {
      const [fichiers] = await (await storage()).bucket(bucket).getFiles({ prefix: prefixe });
      const noms = [];
      for (const f of fichiers.filter((x) => Number(x.metadata?.size) === taille).slice(0, 20)) {
        const [octets] = await f.download();
        if (createHash('sha256').update(octets).digest('hex') === empreinte) noms.push(f.name);
      }
      return noms;
    },
    async ecrire(bucket, nom, contenu, { contentType, remplacer }) {
      const fichier = (await storage()).bucket(bucket).file(nom);
      try {
        await fichier.save(contenu, { contentType, resumable: false, ...(remplacer ? {} : { preconditionOpts: { ifGenerationMatch: 0 } }) });
      } catch (e) {
        if (e?.code === 412) throw new ErreurPorte(409, 'Duplicate', 'Le fichier existe déjà.');
        throw e;
      }
    },
    async lire(bucket, nom) {
      const fichier = (await storage()).bucket(bucket).file(nom);
      try {
        const [[meta], [contenu]] = await Promise.all([fichier.getMetadata(), fichier.download()]);
        return { contenu, contentType: meta?.contentType ?? null };
      } catch (e) {
        if (e?.code === 404) return null;
        noterReserve(ligneJournalReserve(e));   // partout où la réserve est lue : un refus de droit se voit au journal, même si l'appelant l'avale
        throw e;
      }
    },
  };
}

// ————— Réponses —————

function envoyerJson(res, statut, corps, entetes = {}) {
  res.status(statut);
  res.set({ 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff', ...entetes });
  res.send(JSON.stringify(corps));
}

function envoyerVide(res, statut, entetes = {}) {
  res.status(statut);
  res.set({ 'Cache-Control': 'no-store', ...entetes });
  res.end();
}

const entete = (req, nom) => {
  const v = typeof req.get === 'function' ? req.get(nom) : req.headers?.[nom.toLowerCase()];
  return typeof v === 'string' ? v : (Array.isArray(v) ? v[0] : undefined);
};

/**
 * Une ligne du journal du serveur : la voie, l'action, le statut, un code ; jamais d'e-mail, de valeur, ni de texte de `pg`.
 * Optimisation du chargement (étape 1) : une lecture réussie ajoute le NOM de la vue (catalogue) et des nombres (durées en ms, décalage, nombre de lignes) :
 * liste blanche, chaque nombre passe par Number.isFinite ; ni filtre, ni adresse, ni appelant, ni espace.
 */
const MESURES_JOURNAL = ['offset', 'lignes', 'attenteMs', 'lectureMs', 'comptageMs', 'totalMs'];
export function ligneDeJournalPorte({ voie, action, statut, code, severite, vue, aBlanc, ...mesures }) {
  const nombres = {};
  for (const k of MESURES_JOURNAL) if (typeof mesures[k] === 'number' && Number.isFinite(mesures[k])) nombres[k] = Math.max(0, Math.round(mesures[k]));
  const nomVue = typeof vue === 'string' && /^[a-z][a-z0-9_]{0,62}$/.test(vue) ? { vue } : {};
  return JSON.stringify({ severity: severite ?? (statut >= 500 ? 'ERROR' : (statut >= 400 ? 'WARNING' : 'INFO')), message: `basePorte ${voie ?? '-'} ${action ?? '-'} ${statut}`, ...(code ? { code: String(code).slice(0, 40) } : {}), ...(aBlanc === true ? { a_blanc: true } : {}), ...nomVue, ...nombres });
}

// ————— Le gestionnaire —————

/**
 * A1b (statut des contrôles des factures) : UNE seule suite, pour tout le processus, appelée après chaque transaction d'ÉCRITURE et attendue avant de répondre. Branchée par index.js
 * sur la seule fonction basePorte ; rien par défaut (les tests et les lanceurs gardent le comportement d'avant). Elle reçoit { config, dansTransaction, appelant } et ne doit
 * ouvrir ses propres écritures qu'avec `sansSuite` (jamais de boucle).
 */
let suiteDEcriture = null;
export function brancherApresEcriture(suite) { suiteDEcriture = typeof suite === 'function' ? suite : null; }

/**
 * Accès à la base partagé (26/11/2026) : la transaction et le catalogue de la porte, utilisés par le gestionnaire HTTP (basePorte) ET par l'assistant du serveur MCP
 * d'une maison (base/assistant-achats.js), dans son propre processus. Rend `{ dansTransaction(config, appelant, lectureSeule, travail) }` :
 * `appelant` = { voie: 'navigateur' | 'n8n' | 'assistant', utilisateur, aBlanc } ; le rôle vient de ROLES, jamais de la requête ; `travail(cx, catalogue)`.
 * `aBlanc: true` (essai à blanc, 04/12/2026) : le travail est fait puis ANNULÉ (`rollback` au lieu de `commit`). Les deux verrous sont contrôlés ICI, avant d'ouvrir la base, quel que
 * soit l'appelant : `config.essai_a_blanc` et (voie de l'écran + compte de `comptesEssaiABlanc`). Liste vide (défaut) = personne.
 */
export function creerAccesBase({ ouvrirConnexion, maintenant = Date.now, comptesEssaiABlanc = [] }) {
  const titulairesABlanc = comptesEssaiABlancPropres(comptesEssaiABlanc);
  const catalogues = new Map(); // rôle → { valeur, expire }

  async function catalogue(cx, role) {
    const c = catalogues.get(role);
    if (c && c.expire > maintenant()) return c.valeur;
    const relations = await cx.interroger(SQL_CATALOGUE_RELATIONS);
    const fonctions = await cx.interroger(SQL_CATALOGUE_FONCTIONS);
    const valeur = construireCatalogue(relations.rows, fonctions.rows);
    catalogues.set(role, { valeur, expire: maintenant() + DUREE_CACHE_CATALOGUE_MS });
    return valeur;
  }

  /**
   * Une transaction : begin → rôle → espace et utilisateur (locaux à la transaction) → travail → commit ; rollback et connexion détruite si besoin.
   * Essai à blanc (`appelant.aBlanc === true`) : mêmes étapes, mais `rollback` à la place de `commit` (rien n'est écrit) ; refusé (403) avant d'ouvrir la base si l'un des deux verrous manque.
   */
  async function dansTransaction(config, appelant, lectureSeule, travail, mesures = null, { repeatableRead = false, sansSuite = false } = {}) {
    const aBlanc = appelant?.aBlanc === true;
    if (aBlanc) exigerEssaiABlanc(config, appelant, titulairesABlanc);
    const t0 = mesures ? maintenant() : 0;
    const cx = await ouvrirConnexion(config);
    if (mesures) mesures.attenteMs = maintenant() - t0; // attente d'une connexion libre (journal de la lecture, étape 1) ; rien ne change sans `mesures`
    let casse = false;
    let fait = false;
    try {
      await cx.interroger(lectureSeule ? (repeatableRead ? 'begin isolation level repeatable read read only' : 'begin read only') : 'begin');   // repeatableRead : plusieurs lectures qui doivent voir le MÊME état de la base (l'Excel)
      await cx.interroger(`set local role ${ROLES[appelant.voie]}`); // nom constant (ROLES), jamais lu dans la requête
      await cx.interroger(
        "select set_config('app.espace_id', $1, true), set_config('app.utilisateur', $2, true), set_config('statement_timeout', $3, true), set_config('idle_in_transaction_session_timeout', $4, true), set_config('app.par_ou', $5, true)",
        [config.espace, appelant.utilisateur, String(DELAI_REQUETE_MS), String(DELAI_TRANSACTION_INACTIVE_MS), PAR_OU[appelant.voie]],
      );
      const resultat = await travail(cx, await catalogue(cx, ROLES[appelant.voie]));
      // À blanc : les contrôles DIFFÉRÉS de la base (contraintes « initially deferred », vérifiées d'habitude au commit) sont joués MAINTENANT, pour qu'un refus remonte comme
      // au vrai commit (sinon l'essai dirait « ok » là où le vrai appel serait refusé) ; puis tout est annulé. Un rollback qui échoue passe par le `catch` : connexion détruite.
      if (aBlanc) await cx.interroger('set constraints all immediate');
      await cx.interroger(aBlanc ? 'rollback' : 'commit');
      fait = true;
      return resultat;
    } catch (e) {
      try { await cx.interroger('rollback'); } catch { casse = true; }
      throw e;
    } finally {
      cx.liberer(casse);
      // La suite d'une écriture (voir brancherApresEcriture) : APRÈS le commit et la connexion rendue, jamais après une lecture, un essai à blanc ou la suite elle-même.
      // Son échec est avalé : la réponse de l'écriture est celle d'avant.
      if (fait && !lectureSeule && !aBlanc && !sansSuite && suiteDEcriture) {
        try { await suiteDEcriture({ config, dansTransaction, appelant }); } catch { /* la demande reste dans la file */ }
      }
    }
  }

  return { dansTransaction };
}

/**
 * Fabrique le gestionnaire HTTP `(req, res)`. Tout est injecté :
 *  - lireConfiguration : async → configuration validée (lève ConfigurationAbsente) ;
 *  - lireCleN8n : async → clé de n8n (lève si absente) ;
 *  - verifierJeton(jeton) : async → mentions décodées du jeton Firebase (lève s'il est invalide, expiré ou révoqué) ;
 *  - estCompteAutorise(email) : async → vrai si l'e-mail (minuscules) est dans comptes_autorises de reglages_maison/maison (fiche illisible = faux) ;
 *  - ouvrirConnexion(config) : async → { interroger(sql, valeurs) → { rows, rowCount }, liberer(casse) } ;
 *  - stockage : { ecrire, lire } ; maintenant : horloge (ms) ; journal(evenement) ;
 *  - serviceAchats : { executer(appelant, demande), actions } (base/achats-base.js), facultatif : sans lui, la route /action répond 404 pour ses actions ;
 *  - serviceCourrier : { executer(appelant, demande), actions } (base/courrier-actions.js, PR 3 du Courrier), facultatif, même règle ;
 *  - serviceLecture : { executer(appelant, demande), actions } (base/lecture-courrier.js, PR 7b : l'action `achats_lancer_lecture_courrier`, écran seulement), facultatif, même règle. La route /action sert PLUSIEURS services, chacun
 *    avec sa liste fermée : une action `courrier_*` n'est jamais servie par le service des Achats ni l'inverse, et la voie n8n n'ouvre jamais le Courrier (refus avant la base).
 *  - serviceAjout : { executer, actions } (base/ajout-facture.js : l'action `achats_ajouter_facture`, écran seulement), facultatif, même règle ;
 *  - serviceSuggestions : { executer, actions } (base/suggestions-articles.js, PR A du 13/12/2026 : la porte `suggestions_articles`, étapes etat / lancer / continuer / arreter ; écran et assistants ; n8n y est refusé DANS le service, avant la base), facultatif ;
 *  - serviceRegles : { executer, actions } (base/regles-ia.js, PR R0 : `regles_lire` ouverte à l'écran ET à n8n en lecture, `regles_regler` écran seulement dans les faits : n8n y est refusé DANS le service, avant la base ; actions à préfixe `regles_`), facultatif, même règle ;
 *  - servicesEcran : liste de services { prefixe, ecranSeulement: true, executer, actions } (mécanisme GÉNÉRIQUE : la porte ne connaît que le préfixe que chaque service déclare). Ses actions
 *    (seulement celles qui commencent par son préfixe) servent la route /action ; toute autre voie que l'écran est refusée avant la base ; et, pour TOUTES les voies, une route `table` ou `rpc` dont
 *    le nom commence par ce préfixe (ou par `v_` + préfixe) est refusée avant la base (403 `voie_refusee`) : ces données ne se lisent que par l'action du service ;
 *  - servicesRobot : liste de services { prefixe, voies: ['robot_copie'], executer, actions } (PR 8, copie de nuit) : leurs actions ne sont servies QU'À la voie qu'ils déclarent (l'écran, n8n et les autres voies sont refusés
 *    avant la base), et la voie du robot n'a accès à RIEN d'autre. lireCleCopie : async → clé du robot de copie (lève si absente) ; absent = la voie `robot_copie` n'existe pas ;
 *  - comptesEssaiABlanc : les comptes qui peuvent demander un essai à blanc (en-tête X-Porte-Essai-A-Blanc, voir plus haut) ; vide (défaut) = personne. Un service dit quelles actions
 *    se font à blanc par sa liste fermée `actionsABlanc` (absente = aucune) ; il doit recevoir la MÊME liste de comptes (il ouvre lui-même sa transaction).
 */
export function creerGestionnaireBasePorte({ lireConfiguration, lireCleN8n, verifierJeton, estCompteAutorise, ouvrirConnexion, stockage, serviceAchats = null, serviceCourrier = null, serviceLecture = null, serviceAjout = null, serviceRegles = null, serviceSuggestions = null, servicesEcran = [], servicesRobot = [], lireCleCopie = null, comptesEssaiABlanc = [], originesParDefaut = originesDuSite, maintenant = Date.now, journal = () => {} }) {
  const titulairesABlanc = comptesEssaiABlancPropres(comptesEssaiABlanc);
  const { dansTransaction } = creerAccesBase({ ouvrirConnexion, maintenant, comptesEssaiABlanc: titulairesABlanc });
  /** Actions permises par la route /action : la liste fermée de chaque service (aucune sans service). Un nom ne peut appartenir qu'à UN service (le premier déclaré le garde). */
  const serviceParAction = new Map();
  for (const [service, prefixe] of [[serviceAchats, null], [serviceCourrier, 'courrier_'], [serviceLecture, 'achats_lancer_lecture_'], [serviceAjout, 'achats_ajouter_'], [serviceRegles, 'regles_'], [serviceSuggestions, 'suggestions_articles']]) {
    if (!Array.isArray(service?.actions)) continue;
    for (const nom of service.actions) {
      if (prefixe && !nom.startsWith(prefixe)) continue;          // un service à préfixe ne sert que ses propres actions (courrier_* ; achats_lancer_lecture_*)
      if (!prefixe && (nom.startsWith('courrier_') || nom.startsWith('achats_lancer_lecture_') || nom.startsWith('regles_') || nom.startsWith('suggestions_articles'))) continue;   // le service des Achats n'en sert jamais
      if (!serviceParAction.has(nom)) serviceParAction.set(nom, service);
    }
  }
  /** Services d'écran (voir `servicesEcran`) : préfixes déclarés par chaque service, rien d'écrit en dur ici. */
  const servicesDEcran = (Array.isArray(servicesEcran) ? servicesEcran : []).filter((s) => s && typeof s.prefixe === 'string' && /^[a-z][a-z0-9_]{2,40}$/.test(s.prefixe) && s.ecranSeulement === true && Array.isArray(s.actions));
  for (const s of servicesDEcran) {
    for (const nom of s.actions) if (nom.startsWith(s.prefixe) && !serviceParAction.has(nom)) serviceParAction.set(nom, s);
  }
  /** Services d'un robot (voir `servicesRobot`) : une liste fermée de voies par service ; ses actions ne sont servies qu'à ces voies. */
  const servicesDeRobot = (Array.isArray(servicesRobot) ? servicesRobot : []).filter((s) => s && typeof s.prefixe === 'string' && /^[a-z][a-z0-9_]{2,40}$/.test(s.prefixe)
    && Array.isArray(s.voies) && s.voies.length > 0 && s.voies.every((v) => v === 'robot_copie') && Array.isArray(s.actions));
  for (const s of servicesDeRobot) {
    for (const nom of s.actions) if (nom.startsWith(s.prefixe) && !serviceParAction.has(nom)) serviceParAction.set(nom, s);
  }
  const prefixesEcran = [...servicesDEcran, ...servicesDeRobot].map((s) => s.prefixe);
  const estNomEcran = (nom) => typeof nom === 'string' && prefixesEcran.some((p) => nom.startsWith(p) || nom.startsWith(`v_${p}`));
  const actionsPermises = [...serviceParAction.keys()];
  let dernierAvisNonBranchee = -Infinity; // « pas branchée » journalisé une fois par période de cache au plus

  /** Qui appelle ? { voie: 'n8n' | 'navigateur', utilisateur }. Lève ErreurPorte 401/403. */
  async function identifier(req, config) {
    // Le robot de copie : SON en-tête, SA clé. Jamais combiné avec un autre badge (une demande qui porte deux badges est refusée), jamais sans lecteur de clé.
    const cleCopie = entete(req, 'x-porte-cle-copie');
    if (cleCopie !== undefined) {
      if (typeof lireCleCopie !== 'function' || entete(req, 'x-porte-cle') !== undefined || entete(req, 'authorization') !== undefined) throw new ErreurPorte(401, 'cle_refusee', 'Clé refusée.');
      let attendue;
      try { attendue = await lireCleCopie(); } catch { throw new ErreurPorte(401, 'cle_refusee', 'Clé refusée.'); }
      if (!egalTempsConstant(cleCopie, attendue)) throw new ErreurPorte(401, 'cle_refusee', 'Clé refusée.');
      return { voie: 'robot_copie', utilisateur: UTILISATEUR_ROBOT_COPIE };
    }
    const cleFournie = entete(req, 'x-porte-cle');
    if (cleFournie !== undefined) {
      let attendue;
      try { attendue = await lireCleN8n(); } catch { throw new ErreurPorte(401, 'cle_refusee', 'Clé refusée.'); }
      if (!egalTempsConstant(cleFournie, attendue)) throw new ErreurPorte(401, 'cle_refusee', 'Clé refusée.');
      return { voie: 'n8n', utilisateur: UTILISATEUR_N8N };
    }
    const m = /^Bearer\s+(\S+)$/i.exec(entete(req, 'authorization') ?? '');
    if (!m) throw new ErreurPorte(401, 'connexion_necessaire', 'Connexion nécessaire.');
    let mentions;
    try { mentions = await verifierJeton(m[1]); } catch { throw new ErreurPorte(401, 'jeton_refuse', 'Jeton refusé : reconnecte-toi.'); }
    const email = typeof mentions?.email === 'string' ? mentions.email.trim().toLowerCase() : '';
    if (mentions?.email_verified !== true || !email) throw new ErreurPorte(403, 'acces_refuse', 'Accès à la base refusé.', 'acces_base_refuse');
    if (mentions.role !== 'authenticated' || mentions.espace_base !== config.espace) throw new ErreurPorte(403, 'acces_refuse', 'Accès à la base refusé.', 'acces_base_refuse');
    let autorise = false;
    try { autorise = (await estCompteAutorise(email)) === true; } catch { autorise = false; }
    if (!autorise) throw new ErreurPorte(403, 'acces_refuse', 'Accès à la base refusé.', 'acces_base_refuse');
    return { voie: 'navigateur', utilisateur: email };
  }

  /** Ce que chaque voie a le droit de faire (contrôlé AVANT d'ouvrir la base). */
  function autoriser(appelant, route, methode) {
    const nav = appelant.voie === 'navigateur';
    // Le robot de copie : un BADGE LIMITÉ. Une action POST d'un service qui le déclare, rien d'autre (ni table, ni fonction, ni lien, ni dépôt) ; refus AVANT d'ouvrir la base.
    if (appelant.voie === 'robot_copie') {
      if (route.type !== 'action' || methode !== 'POST' || serviceParAction.get(route.nom)?.voies?.includes('robot_copie') !== true) throw new ErreurPorte(403, 'voie_refusee', 'Accès à la base refusé.');
      return;
    }
    // 26/12/2026 : la voie n8n (et toute voie qui n'est pas l'écran) ne crée ni ne remplit une facture. Refus ICI, avant d'ouvrir la base et avant tout fichier.
    if (appelant.voie === 'n8n') {
      if (route.type === 'table' && (methode === 'POST' || methode === 'PATCH') && TABLES_JAMAIS_ECRITES_PAR_N8N.test(route.nom)) throw REFUS_ECRITURE();
      if (route.type === 'rpc' && RPC_QUI_ECRIVENT_UNE_FACTURE.includes(route.nom)) throw REFUS_FONCTION();
      if (route.type === 'deposer' && route.dossier === 'factures') throw REFUS_ECRITURE();
    }
    // Un nom propre à un service d'écran n'est jamais lu ni écrit en direct (table ou fonction), par aucune voie : seule l'action du service y touche.
    if ((route.type === 'table' || route.type === 'rpc') && estNomEcran(route.nom)) throw new ErreurPorte(403, 'voie_refusee', 'Accès à la base refusé.');
    if (route.type === 'table') {
      if (!['GET', 'POST', 'PATCH'].includes(methode)) throw new ErreurPorte(405, 'methode_refusee', 'Méthode refusée.');
      if (nav && methode !== 'GET') throw new ErreurPorte(403, 'ecriture_refusee', 'Écriture directe refusée : passe par l\'action prévue.');
      if (nav && !LECTURES_NAVIGATEUR.includes(route.nom)) throw new ErreurPorte(403, 'lecture_refusee', 'Lecture refusée pour cette table.');
      // 103 (AF2) : la voie n8n (et toute voie hors navigateur) ne lit jamais les vues d'affectation par leur nom, même si la base le lui permet.
      if (!nav && LECTURES_INTERDITES_N8N.includes(route.nom)) throw new ErreurPorte(403, 'lecture_refusee', 'Lecture refusée pour cette table.');
    } else if (route.type === 'rpc') {
      if (methode !== 'POST') throw new ErreurPorte(405, 'methode_refusee', 'Méthode refusée.');
      if (nav && !RPC_NAVIGATEUR.includes(route.nom)) throw new ErreurPorte(403, 'fonction_refusee', 'Fonction refusée.');
      if (!nav && RPC_INTERDITES_N8N.includes(route.nom)) throw new ErreurPorte(403, 'fonction_refusee', 'Fonction refusée.');
    } else if (route.type === 'signer') {
      if (methode !== 'POST') throw new ErreurPorte(405, 'methode_refusee', 'Méthode refusée.');
      if (!nav) throw new ErreurPorte(403, 'lien_refuse', 'Les liens temporaires sont réservés aux écrans.');
    } else if (route.type === 'deposer') {
      if (methode !== 'POST') throw new ErreurPorte(405, 'methode_refusee', 'Méthode refusée.');
      if (DOSSIERS_SANS_DEPOT_HTTP.includes(route.dossier)) throw new ErreurPorte(403, 'ecriture_refusee', 'Dépôt de fichier refusé.'); // toutes les voies
      if (nav) throw new ErreurPorte(403, 'ecriture_refusee', 'Dépôt de fichier refusé.');
    } else if (route.type === 'action') {
      // Navigateur ET n8n : les mêmes actions (une porte par action) ; seulement POST, seulement un nom de la liste fermée du service.
      if (methode !== 'POST') throw new ErreurPorte(405, 'methode_refusee', 'Méthode refusée.');
      if (!actionsPermises.includes(route.nom)) throw new ErreurPorte(404, 'action_inconnue', 'Action inconnue.');
      // Une action d'un service de robot n'est servie qu'à la voie de ce robot (ni l'écran, ni n8n : refus AVANT d'ouvrir la base).
      const voiesDeLAction = serviceParAction.get(route.nom)?.voies;
      if (Array.isArray(voiesDeLAction) && !voiesDeLAction.includes(appelant.voie)) throw new ErreurPorte(403, 'voie_refusee', 'Accès à la base refusé.');
      // Le Courrier est réservé à l'écran : n8n n'y trie ni n'y règle rien (refus AVANT d'ouvrir la base).
      if (!nav && route.nom.startsWith('courrier_')) throw new ErreurPorte(403, 'voie_refusee', 'Accès à la base refusé.');
      // Un service d'écran seulement : aucune autre voie que l'écran (refus AVANT d'ouvrir la base).
      if (!nav && serviceParAction.get(route.nom)?.ecranSeulement === true) throw new ErreurPorte(403, 'voie_refusee', 'Accès à la base refusé.');
    } else {
      throw new ErreurPorte(404, 'introuvable', 'Introuvable.');
    }
  }

  /** Route /action : le service des Achats, avec la voie et la personne reconnues ici (jamais lues dans le corps). Réponse { ok: true }, comme un webhook. */
  async function lancerAction(req, res, appelant, route) {
    const corps = req.body === undefined || req.body === null || req.body === '' ? {} : req.body;
    if (typeof corps !== 'object' || Array.isArray(corps) || Buffer.isBuffer(corps)) throw new ErreurPorte(400, 'demande_invalide', 'Demande invalide.');
    const service = serviceParAction.get(route.nom);
    const aBlanc = appelant.aBlanc === true;
    // Essai à blanc : seulement une action que son service déclare faisable à blanc (une seule transaction, rien qui sorte de la base) ; refus AVANT d'appeler le service.
    if (aBlanc && !(Array.isArray(service.actionsABlanc) && service.actionsABlanc.includes(route.nom))) throw refusEssaiABlancImpossible();
    const r = await service.executer({ voie: appelant.voie, email: appelant.utilisateur, ...(aBlanc ? { aBlanc: true } : {}) }, { ...corps, action: route.nom }); // le nom de la route gagne toujours
    // Filet : un service qui n'aurait pas tenu l'essai à blanc (réponse sans `a_blanc: true`) a peut-être écrit pour de vrai : on ne dit JAMAIS « à blanc » à sa place, on le dit en erreur.
    if (aBlanc && r?.a_blanc !== true) throw new ErreurPorte(500, 'essai_a_blanc_non_tenu', 'L\'essai à blanc n\'a pas été confirmé par le service : vérifie la base.');
    if (aBlanc) res.set('X-Porte-Essai-A-Blanc', 'true');   // le service a confirmé : sa transaction a été annulée
    // A18 : une action qui crée rend son identifiant (ex. { ok: true, article_reference_id }) ; toujours `ok: true` en tête.
    return envoyerJson(res, 200, r && typeof r === 'object' && !Array.isArray(r) ? { ...r, ok: true } : { ok: true });
  }

  function pairesDe(req) {
    const u = new URL(req.originalUrl ?? req.url ?? '/', 'http://porte.invalid');
    return [...u.searchParams.entries()];
  }

  function cheminDe(req) {
    try { return new URL(req.originalUrl ?? req.url ?? '/', 'http://porte.invalid').pathname; } catch { return '/'; }
  }

  async function lireTable(req, res, config, appelant, route) {
    const prefer = lirePrefer(entete(req, 'prefer'));
    const objet = veutObjet(entete(req, 'accept'));
    const paires = pairesDe(req);
    const mesures = {};
    const debut = maintenant();
    const { lignes, total, offset } = await dansTransaction(config, appelant, true, async (cx, cat) => {
      const a = analyserRequete(paires, cat, route.nom);
      const l = sqlLecture(route.nom, a);
      const t1 = maintenant();
      const r = await cx.interroger(l.sql, l.valeurs);
      mesures.lectureMs = maintenant() - t1;
      let t = null;
      if (prefer.count === 'exact') {
        const c = sqlCompte(route.nom, a);
        const t2 = maintenant();
        t = Number((await cx.interroger(c.sql, c.valeurs)).rows[0]?.total ?? 0);
        mesures.comptageMs = maintenant() - t2;
      }
      return { lignes: r.rows, total: t, offset: a.offset };
    }, mesures);
    if (appelant.aBlanc === true) res.set('X-Porte-Essai-A-Blanc', 'true');   // la transaction vient d'être annulée
    // Une ligne de journal par demande de lecture réussie, écrite juste avant l'envoi avec le vrai statut : le nom de la vue et des nombres, rien d'autre (liste blanche dans ligneDeJournalPorte).
    const noter = (statut) => journal({ voie: appelant.voie, action: 'table', statut, vue: route.nom, offset, lignes: lignes.length, attenteMs: mesures.attenteMs, lectureMs: mesures.lectureMs, comptageMs: mesures.comptageMs ?? null, totalMs: maintenant() - debut });
    if (objet) {
      if (lignes.length !== 1) { noter(406); return envoyerJson(res, 406, { code: 'PGRST116', message: 'Une seule ligne était attendue.', details: `${lignes.length} lignes`, hint: null }); }
      noter(200);
      return envoyerJson(res, 200, lignes[0], { 'Content-Range': contentRange(offset, 1, total) });
    }
    noter(200);
    return envoyerJson(res, 200, lignes, { 'Content-Range': contentRange(offset, lignes.length, total) });
  }

  async function ecrireTable(req, res, config, appelant, route, methode) {
    const prefer = lirePrefer(entete(req, 'prefer'));
    const objet = veutObjet(entete(req, 'accept'));
    const paires = pairesDe(req);
    const corps = req.body;
    const lignes = await dansTransaction(config, appelant, false, async (cx, cat) => {
      if (appelant.voie === 'n8n') verifierEcritureN8nFermee(cat, route.nom); // A1 : voie fermée (marque), avant tout SQL
      const a = analyserRequete(paires, cat, route.nom);
      const selectDonne = paires.some(([k]) => k === 'select');
      const retour = prefer.retour === 'representation' || selectDonne ? a.colonnes : null;
      if (methode === 'PATCH') {
        const m = sqlMiseAJour(route.nom, corps, a, cat, retour);
        return (await cx.interroger(m.sql, m.valeurs)).rows;
      }
      if (prefer.resolution === 'merge-duplicates') throw new ErreurPorte(400, 'resolution_refusee', 'La fusion des doublons n\'est pas comprise.');
      const liste = Array.isArray(corps) ? corps : [corps];
      if (liste.length === 0 || liste.length > LIGNES_MAX_ECRITURE) throw new ErreurPorte(400, 'corps_refuse', `Entre 1 et ${LIGNES_MAX_ECRITURE} lignes par envoi.`);
      const sortie = [];
      for (const ligne of liste) {
        const ins = sqlInsertion(route.nom, ligne, cat, retour);
        // Chaque ligne dans un SAVEPOINT : avec « resolution=ignore-duplicates », un doublon (23505) est ignoré sans annuler les autres lignes
        // (ON CONFLICT est impossible sur la vue factures, qui a un déclencheur INSTEAD OF).
        await cx.interroger('savepoint porte_ligne');
        try {
          const r = await cx.interroger(ins.sql, ins.valeurs);
          await cx.interroger('release savepoint porte_ligne');
          sortie.push(...r.rows);
        } catch (e) {
          if (e?.code === '23505' && prefer.resolution === 'ignore-duplicates') {
            await cx.interroger('rollback to savepoint porte_ligne');
            await cx.interroger('release savepoint porte_ligne');
            continue;
          }
          throw e;
        }
      }
      return sortie;
    });
    if (appelant.aBlanc === true) res.set('X-Porte-Essai-A-Blanc', 'true');   // la transaction vient d'être annulée
    const statut = methode === 'POST' ? 201 : (prefer.retour === 'representation' ? 200 : 204);
    if (prefer.retour !== 'representation') return envoyerVide(res, statut);
    if (objet) {
      if (lignes.length !== 1) return envoyerJson(res, 406, { code: 'PGRST116', message: 'Une seule ligne était attendue.', details: `${lignes.length} lignes`, hint: null });
      return envoyerJson(res, statut, lignes[0]);
    }
    return envoyerJson(res, statut, lignes);
  }

  async function appelerFonction(req, res, config, appelant, route) {
    const args = req.body === undefined || req.body === null || req.body === '' ? {} : req.body;
    const valeur = await dansTransaction(config, appelant, false, async (cx, cat) => {
      if (appelant.voie === 'n8n') verifierFonctionN8nFermee(cat, route.nom); // A1 : voie fermée (marque), avant tout SQL
      const r = sqlRpc(route.nom, args, cat);
      return resultatRpc(r.forme, (await cx.interroger(r.sql, r.valeurs)).rows);
    });
    if (appelant.aBlanc === true) res.set('X-Porte-Essai-A-Blanc', 'true');   // la transaction vient d'être annulée
    return envoyerJson(res, 200, valeur);
  }

  function signerLien(req, res, config, route) {
    const chemin = cheminObjet(route.segments);
    const demande = Number(req.body?.expiresIn);
    const duree = Number.isFinite(demande) && demande >= 1 ? Math.min(Math.floor(demande), DUREE_LIEN_MAX_S) : DUREE_LIEN_MAX_S;
    const expiration = Math.floor(maintenant() / 1000) + duree;
    // Adresse RELATIVE (même origine que la porte) : js/os/supabase.js refuse toute autre forme.
    const signedURL = `/storage/v1/object/sign/${route.dossier}/${encoderChemin(chemin)}?token=${jetonLien(config.cle_liens, `${route.dossier}/${chemin}`, expiration)}`;
    return envoyerJson(res, 200, { signedURL });
  }

  async function servirLien(req, res, config, route) {
    if (!DOSSIERS_SERVIS_PAR_LIEN.includes(route.dossier)) throw new ErreurPorte(404, 'introuvable', 'Introuvable.');
    const chemin = cheminObjet(route.segments);
    const jeton = new URL(req.originalUrl ?? req.url ?? '/', 'http://porte.invalid').searchParams.get('token');
    if (!jetonLienValide(config.cle_liens, `${route.dossier}/${chemin}`, jeton, Math.floor(maintenant() / 1000))) throw new ErreurPorte(400, 'lien_invalide', 'Lien expiré ou invalide.');
    const fichier = await stockage.lire(config.bucket, `${route.dossier}/${chemin}`);
    if (!fichier) throw new ErreurPorte(404, 'introuvable', 'Fichier introuvable.');
    // PDF et images : en ligne, avec leur type. Tout le reste (XML, e-mail brut, type inconnu) : en téléchargement, toujours en application/octet-stream
    // (jamais le type annoncé par l'expéditeur) ; Courrier PR 1, spec §4 (3 et 3 ter).
    const brut = typeof fichier.contentType === 'string' ? fichier.contentType.split(';')[0].trim().toLowerCase() : '';
    const enLigne = TYPES_EN_LIGNE.test(brut);
    res.status(200);
    res.set({ 'Content-Type': enLigne ? brut : 'application/octet-stream', 'Content-Disposition': enLigne ? 'inline' : 'attachment', 'Cache-Control': ['visites', 'echeances'].includes(route.dossier) ? 'no-store' : 'private, max-age=60', 'X-Content-Type-Options': 'nosniff', 'Accept-Ranges': 'none' });
    res.send(fichier.contenu);
  }

  async function deposer(req, res, config, route, appelant = null) {
    if (!DOSSIERS.includes(route.dossier)) throw new ErreurPorte(404, 'introuvable', 'Dossier inconnu.');
    const chemin = cheminObjet(route.segments);
    const contenu = Buffer.isBuffer(req.rawBody) ? req.rawBody : (Buffer.isBuffer(req.body) ? req.body : null);
    if (!contenu || contenu.length === 0) throw new ErreurPorte(400, 'fichier_vide', 'Fichier vide.');
    if (contenu.length > TAILLE_FICHIER_MAX) throw new ErreurPorte(413, 'fichier_trop_gros', 'Fichier trop gros.');
    const brut = String(entete(req, 'content-type') ?? 'application/octet-stream').split(';')[0].trim().toLowerCase();
    if (DOSSIERS_SANS_DEPOT_HTTP.includes(route.dossier)) throw new ErreurPorte(403, 'ecriture_refusee', 'Dépôt de fichier refusé.'); // 2e barrière
    if (!typeRangeable(route.dossier, brut, contenu)) throw new ErreurPorte(415, 'type_refuse', 'Type de fichier refusé.');
    const remplacer = String(entete(req, 'x-upsert') ?? '').toLowerCase() === 'true';
    // Essai à blanc : un fichier écrit ne s'annule pas avec un rollback ; tous les contrôles sont faits, RIEN n'est écrit. (Filet : aujourd'hui la voie de l'écran ne dépose pas par cette route.)
    if (appelant?.aBlanc === true) return envoyerJson(res, 200, { Key: `${route.dossier}/${chemin}`, a_blanc: true });
    await stockage.ecrire(config.bucket, `${route.dossier}/${chemin}`, contenu, { contentType: brut, remplacer });
    return envoyerJson(res, 200, { Key: `${route.dossier}/${chemin}` });
  }

  return async function gestionnaire(req, res) {
    const methode = String(req.method ?? 'GET').toUpperCase();
    const route = analyserRoute(methode, cheminDe(req));
    let voie = null;
    let aBlanc = false;
    try {
      const origine = entete(req, 'origin');
      const corsPour = (origines) => {
        const ok = typeof origine === 'string' && origines.includes(origine);
        return { ok, entetes: ok ? { 'Access-Control-Allow-Origin': origine, Vary: 'Origin', 'Access-Control-Expose-Headers': ENTETES_EXPOSES } : { Vary: 'Origin' } };
      };
      let config;
      try { config = await lireConfiguration(); } catch (e) {
        // Sans configuration, les origines connues sont celles du site de la maison (https://<projet>.web.app) : l'écran peut lire le 503 et dire « pas branchée ».
        const t = maintenant();
        if (t - dernierAvisNonBranchee >= DUREE_CACHE_CONFIG_MS) {
          dernierAvisNonBranchee = t;
          journal({ voie, action: route.type, statut: 503, code: e instanceof ConfigurationAbsente ? 'pas_branchee' : 'secret', severite: 'WARNING' });
        }
        let parDefaut = [];
        try { parDefaut = originesParDefaut(); } catch { parDefaut = []; }
        return envoyerJson(res, 503, { code: 'porte_non_branchee', message: 'La base n\'est pas encore branchée.', details: null, hint: null }, corsPour(parDefaut).entetes);
      }

      // CORS : seulement pour les origines de la configuration (le site de la maison) ; jamais « * ».
      const { ok: origineOk, entetes: cors } = corsPour(config.origines);
      if (methode === 'OPTIONS') {
        if (!origineOk) return envoyerVide(res, 403);
        return envoyerVide(res, 204, { ...cors, 'Access-Control-Allow-Methods': 'GET, POST, PATCH, OPTIONS', 'Access-Control-Allow-Headers': ENTETES_CORS, 'Access-Control-Max-Age': '600' });
      }
      for (const [k, v] of Object.entries(cors)) res.set(k, v);

      // Les nœuds n8n « Vérifier le JWT Supabase » passent par ici : toujours 401, ils prennent alors la voie du ticket.
      if (route.type === 'auth') throw new ErreurPorte(401, 'non_authentifie', 'Pas de session Supabase derrière la porte.');
      if (route.type === 'inconnu') throw new ErreurPorte(404, 'introuvable', 'Introuvable.');
      if (route.type === 'lien') { voie = 'lien'; return await servirLien(req, res, config, route); }

      const reconnu = await identifier(req, config);
      voie = reconnu.voie;
      // Essai à blanc : demandé par l'EN-TÊTE seulement (jamais le corps) ; les deux verrous (champ du secret, voie de l'écran + compte de la liste) AVANT tout le reste :
      // une demande à blanc refusée n'est jamais faite « pour de vrai » à la place.
      if (demandeEssaiABlanc((nom) => entete(req, nom))) {
        exigerEssaiABlanc(config, reconnu, titulairesABlanc);
        aBlanc = true;   // l'en-tête de RÉPONSE n'est posé que plus bas, une fois la transaction réellement annulée (jamais sur un refus ou une erreur)
        journal({ voie, action: route.type, statut: 200, code: 'essai_a_blanc', severite: 'NOTICE', aBlanc: true });
      }
      const appelant = aBlanc ? { ...reconnu, aBlanc: true } : reconnu;
      autoriser(appelant, route, methode);
      if (route.type === 'table') return await (methode === 'GET' ? lireTable(req, res, config, appelant, route) : ecrireTable(req, res, config, appelant, route, methode));
      if (route.type === 'rpc') {
        // Un service d'écran peut refuser une fonction commune qui touche à son module (ex. l'étoile d'un module éteint), avant d'ouvrir la base.
        for (const s of servicesDEcran) if (typeof s.gardeRpc === 'function') await s.gardeRpc(route.nom, req.body, appelant);
        return await appelerFonction(req, res, config, appelant, route);
      }
      if (route.type === 'signer') {
        if (!DOSSIERS.includes(route.dossier)) throw new ErreurPorte(404, 'introuvable', 'Dossier inconnu.');
        return signerLien(req, res, config, route);
      }
      if (route.type === 'deposer') return await deposer(req, res, config, route, appelant);
      if (route.type === 'action') return await lancerAction(req, res, appelant, route);
      throw new ErreurPorte(404, 'introuvable', 'Introuvable.');
    } catch (e) {
      if (e instanceof ErreurConnexionBase) {
        journal({ voie, action: route.type, statut: 503, code: e.etat ?? 'connexion' });
        return envoyerJson(res, 503, { code: 'base_injoignable', message: 'La base a un souci, réessaie dans un instant.', details: null, hint: null });
      }
      const { statut, corps } = reponseErreur(e);
      journal({ voie, action: route.type, statut, code: corps.code, ...(aBlanc ? { aBlanc: true } : {}) });
      return envoyerJson(res, statut, corps);
    }
  };
}
