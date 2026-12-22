// Catalogue de vente du « Devis 0.2.0 » (identifiant interne devisbase, 28/11/2026) : le service qui LIT et ÉCRIT les articles et les familles d'articles
// dans la base Cloud SQL d'une maison (tables articles_vente et familles_articles, migration 014). Décision de Jérôme du 28/11/2026 : les écritures du Devis
// passent par une fonction de notre serveur, À PART des Achats (aucun fichier des Achats n'est modifié), jamais par n8n.
// Même transaction que la porte (creerAccesBase de porte-base.js) : begin → set local role porte → espace du SECRET, utilisateur = e-mail vérifié,
// par_ou = « ecran » (voie navigateur), « assistant:claude » / « assistant:chatgpt » / « assistant » (voies d'assistant) → travail → commit. L'espace ne vient JAMAIS de la demande.
// Règle « une porte par action » (28/11/2026) : l'écran (fonction devisBase) ET l'assistant (outils MCP *_vente, mcp/outils/devis-base.js, PR 4 et 5-3) passent par CE service ;
// les outils MCP n'en sont qu'une présentation (aucune règle, garde ni SQL dans mcp/).
// Garde-fous (chacun verrouillé par un test : tests/devisbase-service.test.js, et outils/base/tester-devisbase.mjs contre un vrai PostgreSQL) :
//  1. voies : navigateur et voies d'assistant seulement (n8n refusé avant d'ouvrir la base) ; mentions du jeton (role, espace_base) exigées pour la voie navigateur ;
//     voies d'assistant (assistant, assistant_claude, assistant_chatgpt, PR 4) : e-mail parmi les comptes autorisés de la maison (estCompteAutorise injecté),
//     FERMÉ par défaut (estCompteAutorise absent ou en erreur = refus), contrôlé avant de lire la configuration et avant d'ouvrir la base ;
//     voies d'assistant limitées aux actions de ACTIONS_ASSISTANT (jamais les familles), refus contrôlé au même endroit ;
//  2. listes fermées : tables, colonnes rendues, champs écrivables, fonctions de la base, actions ; aucune suppression n'existe ;
//  3. le SQL est fabriqué par porte-requetes.js (noms contrôlés par le catalogue, valeurs en paramètres), jamais écrit à la main, SAUF la recherche approchée
//     (PR 4 : porte-requetes.js ne sait pas écrire word_similarity) : trois requêtes de LECTURE constantes, SQL_TRGM_PRESENT, SQL_RECHERCHE_TRGM, SQL_RECHERCHE_MOTS
//     (plus SQL_SEUIL_TRGM, le seuil de ressemblance), toutes les valeurs en paramètres $n, aucun nom venu de la demande (verrouillé par le test M3) ;
//  4. validation AVANT d'écrire, avec les règles de l'écran (validerArticle, erreursFamille de functions/partage/) ; la base reste le filet ;
//  5. « modifié entre-temps » : la mise à jour porte deux filtres sur modifie_le (≥ attendu et < attendu + 1 ms : `pg` rend la milliseconde, la base garde la microseconde) ;
//  6. erreurs de la base traduites par code et nom de contrainte (cartes fermées ci-dessous), jamais le texte de `pg` ;
//  7. signal (devisbase_signaux/<espace>) après chaque écriture réussie, une fois le commit fait ; un signal en échec ne fait pas échouer l'écriture ;
//  8. journal : action, statut, code, durée ; jamais d'e-mail, de valeur ni de message de `pg`.
// Ouvrages (PR 3c-2, table articles_vente_composants de 015) : lire_ouvrage, ajouter_composant, modifier_composant, retirer_composant ; le prix d'un ouvrage se calcule ICI
// (calculerPrixCompose, avec calculerOuvrage de Devis 0.1.0) et les refus (boucle, quantité, doublon, plafond, concurrence) sont contrôlés ICI avant d'écrire.
// Ce fichier n'importe ni `pg` ni le connecteur Cloud SQL (seul base/cloudsql.js les charge).
import { filtreTexte } from './filtre-texte.js';
import { creerAccesBase, ConfigurationAbsente, essaiABlancPermis, comptesEssaiABlancPropres, MESSAGE_ESSAI_A_BLANC_REFUSE, MESSAGE_ESSAI_A_BLANC_IMPOSSIBLE } from './porte-base.js';
import { ErreurPorte, analyserRequete, sqlLecture, sqlCompte, sqlInsertion, sqlMiseAJour, sqlRpc, resultatRpc, LIMITE_MAX } from './porte-requetes.js';
import { ErreurConnexionBase } from './cloudsql.js';
import { validerArticle, TYPE_TEXTE, lireNombre } from '../../partage/devis-articles.js';
import { arrondiCentime, MODES_MARGE } from '../../partage/devis.js';
import { erreursFamille, ERREUR_DERNIERE_FAMILLE, FAMILLES_PAR_DEFAUT, typeDeFamille } from '../../partage/devis-familles.js';
import { prixVenteArticle, MARGE_PAR_DEFAUT, calculerOuvrage, erreursOuvrage, MAX_COMPOSANTS } from '../../partage/devis-ouvrages.js';
// Les types d'articles de la base sont des CODES (migration 018 : type01…, compose, texte) ; ceux de Devis 0.1.0 restent « fourniture », « ouvrage »… :
// traduits par types-base.js à CHAQUE appel d'une fonction de 0.1.0 qui lit un type (depuisBase avant, versBase après). Ce qui sort du service parle en codes.
import { TYPE_COMPOSE, TYPES_BASE, CODES_TYPES, versBase, depuisBase, libelleTypeBase } from '../../partage/types-base.js';
import { analyserPhrase, interpreter, SEUILS } from '../../partage/devis-vocabulaire.js';

export const MESSAGE_ACCES_REFUSE = 'Accès à la base refusé.';
export const MESSAGE_PAS_BRANCHEE = 'La base n\'est pas encore branchée.';
export const MESSAGE_PAS_INSTALLE = 'Le catalogue n\'est pas encore installé dans la base.';
export const MESSAGE_SOUCI = 'La base a un souci, réessaie dans un instant.';
export const MESSAGE_DEMANDE_INVALIDE = 'Demande invalide.';
export const MESSAGE_ACCES_BASE = 'Accès refusé par la base.';
export const MESSAGE_REFUS_BASE = 'La base a refusé la demande.';
export const MESSAGE_NON_MODIFIABLE = 'Champ non modifiable.';
export const MESSAGE_TYPE_FAMILLE = 'Le type ne va pas avec la famille : change la famille, le type s\'en déduit.';
export const MESSAGE_TYPE_DEDUIT = 'Le type se déduit de la famille : change la famille de l\'article plutôt que son type.';
export const MESSAGE_URL = 'L\'adresse doit commencer par http:// ou https://, sans espace.';
export const MESSAGE_ATTENDU = 'Recharge la fiche avant de la modifier (date de dernière modification absente ou mal formée).';
export const MESSAGE_DEUX_NIVEAUX = 'Deux niveaux de familles seulement.';
export const MESSAGE_FAMILLE_INTROUVABLE = 'Famille introuvable.';
export const MESSAGE_PARENT_INTROUVABLE = 'Famille parente introuvable.';
/** Familles de départ (PR 3b-1) : refus dans un catalogue qui a déjà une famille (active ou non), et second appel simultané (index uniques de 014). */
export const MESSAGE_DEPART_NON_VIDE = 'Les familles de départ se posent seulement quand le catalogue n’a encore aucune famille.';
export const MESSAGE_DEPART_DEJA = 'Les familles de départ sont déjà posées.';
/** Ouvrages (PR 3c-2) : mots proposés là où Devis 0.1.0 n'a pas la phrase. */
export const MESSAGE_PAS_COMPOSE = 'Cet article n’est pas un ouvrage.';
export const MESSAGE_COMPOSE_DESACTIVE = 'Cet ouvrage est désactivé : réactive-le d’abord.';
export const MESSAGE_COMPOSANT_ABSENT = 'Ce composant n’est plus dans l’ouvrage.';
export const MESSAGE_COMPOSANT_INCONNU = 'Cet article n’existe pas dans le catalogue.';
export const MESSAGE_QUANTITE_TROP_GRANDE = 'La quantité est trop grande : vérifie le nombre de zéros.';
export const ORDRE_MAX = 1000;
export const MESSAGE_PLAFOND_COMPOSANTS = `Un ouvrage a ${MAX_COMPOSANTS} composants au plus : regroupe-en certains dans un autre article.`;
/** Relecture Fable (PR 3c-2) : les voies d'assistant ne créent pas d'ouvrage et n'en font pas d'un article (les 4 actions des ouvrages leur sont fermées). */
export const MESSAGE_COMPOSE_ECRAN = 'Un ouvrage se crée et se compose dans l’écran Catalogue pour l’instant.';
export const MESSAGE_COMPOSE_RESTE = 'Un ouvrage reste dans une famille de type Ouvrage. Pour en faire un article simple, crée un nouvel article.';
export const messageComposantDevientCompose = (libelle) => `Cet article est un composant de l’ouvrage « ${libelle} » : un ouvrage ne peut pas en contenir un autre. Retire-le d’abord de cet ouvrage.`;
export const messageComposantDevientTexte = (libelle) => `Cet article est un composant de l’ouvrage « ${libelle} » : une ligne de texte n’a pas de prix. Retire-le d’abord de cet ouvrage.`;
export const messageDoublon = (libelle) => `« ${libelle} » est déjà dans l’ouvrage. Augmente sa quantité au lieu de l’ajouter deux fois.`;
/** Prix d'achat réels (PR 5-2) : le lien entre un article et les articles internes des Achats (`articles_reference`, table lue, jamais écrite par Devis). */
export const MESSAGE_REFERENCE_INTROUVABLE = 'Article interne introuvable.';
export const MESSAGE_REFERENCE_INACTIVE = 'Cet article interne est désactivé dans les Achats : choisis un article interne actif.';
export const MESSAGE_LIEN_TEXTE = 'Une ligne de texte n\'a pas de prix d\'achat : on ne la lie pas à un article interne.';
export const MESSAGE_LIEN_COMPOSE = 'Un ouvrage se calcule avec ses composants : on ne le lie pas à un article interne.';
export const MESSAGE_LIEN_ARTICLE_DESACTIVE = 'Cet article est désactivé : réactive-le d\'abord.';
export const MESSAGE_LIEN_DOUBLON = 'Cet article interne est déjà lié à cet article. Change sa quantité au lieu de le lier deux fois.';
export const MESSAGE_LIEN_ABSENT = 'Cet article interne n\'est plus lié à cet article.';
export const MESSAGE_ARTICLE_LIE = 'Cet article est lié à des articles internes (prix d\'achat réels) : retire d\'abord ses liens.';
export const MESSAGES_QUANTITE = Object.freeze({
  illisible: 'La quantité doit être un nombre (exemple : 25 ou 1,44).',
  positive: 'La quantité doit être plus grande que 0.',
  decimales: 'La quantité s\'écrit avec 6 décimales au plus.',
  tropGrande: 'Cette quantité est trop grande : vérifie le nombre de zéros.',
});
export const MESSAGES_CONFLIT = Object.freeze({
  articles_vente: { conflit: 'Cet article a été modifié entre-temps : recharge-le.', introuvable: 'Article introuvable.' },
  familles_articles: { conflit: 'Cette famille a été modifiée entre-temps : recharge-la.', introuvable: 'Cette famille est introuvable.' },
});

/**
 * Voies acceptées par le service (rôle `porte` pour toutes : ROLES de porte-base.js). n8n n'écrit jamais le catalogue.
 * Voies d'assistant (PR 4) : `assistant_claude` / `assistant_chatgpt` (par_ou assistant:claude / assistant:chatgpt), choisies par la présentation MCP d'après l'acteur
 * du jeton OAuth vérifié (voieDeLAssistant de mcp/outils/devis-base.js), jamais d'après la demande ; `assistant` quand l'assistant n'est pas reconnu.
 */
export const VOIES_DEVISBASE = Object.freeze(['navigateur', 'assistant', 'assistant_claude', 'assistant_chatgpt']);
export const VOIES_ASSISTANT = Object.freeze(['assistant', 'assistant_claude', 'assistant_chatgpt']);
/** Vrai pour une voie d'assistant (compte autorisé exigé, fermé par défaut). */
export const estVoieAssistant = (voie) => VOIES_ASSISTANT.includes(voie);
/** Tables lues et écrites (insertion et modification seulement). */
/** PR 5-2 : + les articles internes des Achats (LUS seulement), le lien (lu et écrit) et les deux vues du prix réel (migration 016, lues seulement). PR 3c-2 : + la composition des ouvrages (015). */
/** Limite 9 du mode SQL (30/11/2026) : + le journal de la base (journal_modifications), LU seulement par ce service (jamais dans ECRITURES_DEVISBASE). Le rôle `porte` a aussi insert/update sur la table (les déclencheurs écrivent sous son nom), mais le déclencheur « ajout seul » refuse toute modification. */
export const LECTURES_DEVISBASE = Object.freeze(['articles_vente', 'familles_articles', 'articles_vente_composants', 'articles_reference', 'articles_vente_references', 'v_prix_achat_article_vente', 'v_prix_achat_article_vente_lignes', 'journal_modifications']);
export const ECRITURES_DEVISBASE = Object.freeze(['articles_vente', 'familles_articles', 'articles_vente_composants', 'articles_vente_references']);
/** Les seules fonctions de la base appelées (014). */
export const RPC_DEVISBASE = Object.freeze(['liste_unites_vente', 'normaliser_unite_vente']);
/** Une action par appel. Aucune suppression : un article ou une famille se désactive. */
/**
 * Essai à blanc (04/12/2026, porte-base.js) : liste FERMÉE, écrite nom par nom, des actions qui tiennent en UNE transaction de la base et rien d'autre (le signal d'écriture est coupé
 * à blanc). Une action nouvelle n'est JAMAIS faisable à blanc par défaut : il faut la ranger ici ou dans la liste « refusée » (un test vérifie que toute action est dans l'une des deux).
 */
export const ACTIONS_DEVISBASE_A_BLANC = Object.freeze([
  'lister_articles', 'lire_article', 'creer_article', 'modifier_article', 'activer_article', 'lister_familles',
  'creer_famille', 'renommer_famille', 'activer_famille', 'lister_unites', 'poser_familles_depart', 'rechercher_articles',
  'interpreter_phrase', 'lister_references', 'lire_prix_reel', 'lier_reference', 'modifier_lien', 'delier_reference',
  'lister_liens', 'lire_ouvrage', 'ajouter_composant', 'modifier_composant', 'retirer_composant', 'lire_journal_catalogue',
  'restaurer_article',
]);
export const ACTIONS_DEVISBASE_REFUSEES_A_BLANC = Object.freeze([]);
export const ACTIONS_DEVISBASE = Object.freeze([
  'lister_articles', 'lire_article', 'creer_article', 'modifier_article', 'activer_article',
  'lister_familles', 'creer_famille', 'renommer_famille', 'activer_famille', 'lister_unites', 'poser_familles_depart',
  'rechercher_articles', 'interpreter_phrase',
  'lister_references', 'lire_prix_reel', 'lier_reference', 'modifier_lien', 'delier_reference', 'lister_liens', // PR 5-2 : prix d'achat réels (ouvertes à l'assistant par les outils MCP de la PR 5-3)
  'lire_ouvrage', 'ajouter_composant', 'modifier_composant', 'retirer_composant', // PR 3c-2 : ouvrages (pas dans ACTIONS_ASSISTANT : écran seulement pour l'instant)
  'lire_journal_catalogue', 'restaurer_article', // limite 9 du mode SQL (30/11/2026) : le journal du catalogue (lecture) et la restauration d'une fiche d'article
]);
export const ACTIONS_LECTURE = Object.freeze(['lister_articles', 'lire_article', 'lister_familles', 'lister_unites', 'rechercher_articles', 'interpreter_phrase', 'lister_references', 'lire_prix_reel', 'lister_liens', 'lire_ouvrage', 'lire_journal_catalogue']);
/** Gestes de composition d'un ouvrage (PR 3c-2) : une transaction chacun, garde « modifié entre-temps » portée par l'ouvrage. */
export const ACTIONS_COMPOSITION = Object.freeze(['ajouter_composant', 'modifier_composant', 'retirer_composant']);
/** Les SEULES actions permises aux voies d'assistant (PR 4, relecture Fable ; PR 5-3) : les 15 outils `*_vente`. Les familles (créer, renommer, activer, poser le départ)
 *  sont des réglages de l'écran (règle du 09/11/2026) : refusées ici, côté serveur, pas seulement par l'absence d'outil. Les liens vers les articles internes (PR 5-3)
 *  sont des données d'UN article, pas des réglages de l'espace : ouverts. Les ouvrages (PR 3c-2) restent à l'écran. Ouvrir une action à l'assistant = l'ajouter ici. */
export const ACTIONS_ASSISTANT = Object.freeze([
  'lister_articles', 'lire_article', 'creer_article', 'modifier_article', 'activer_article', 'lister_familles', 'lister_unites', 'rechercher_articles', 'interpreter_phrase',
  'lister_references', 'lire_prix_reel', 'lier_reference', 'modifier_lien', 'delier_reference', 'lister_liens',
  // Limite 9 (30/11/2026) : l'assistant lit le journal du catalogue (pour trouver l'opération) et restaure une fiche d'article (aperçu d'abord) ; profil `complet` seulement (outils MCP).
  'lire_journal_catalogue', 'restaurer_article',
]);
/** Clés permises dans la demande, par action (en plus de `action`). Toute autre clé : « Champ non modifiable. », rien n'est écrit. */
export const CLES_DEMANDE = Object.freeze({
  lister_articles: ['actif', 'familleId', 'recherche', 'limite', 'decalage'],
  lire_article: ['id'],
  creer_article: ['article'],
  modifier_article: ['id', 'patch', 'attendu'],
  activer_article: ['id', 'actif', 'attendu'],
  lister_familles: [],
  creer_famille: ['nom', 'parentId', 'type'],
  renommer_famille: ['id', 'nom', 'attendu'],
  activer_famille: ['id', 'actif', 'attendu'],
  lister_unites: [],
  poser_familles_depart: [],
  lire_ouvrage: ['id'],
  ajouter_composant: ['articleComposeId', 'composantId', 'quantite', 'attendu'],
  modifier_composant: ['articleComposeId', 'composantId', 'quantite', 'attendu'],
  retirer_composant: ['articleComposeId', 'composantId', 'attendu'],
  lister_references: ['recherche', 'limite'],
  lire_prix_reel: ['id'],
  lier_reference: ['articleId', 'referenceId', 'quantite', 'attendu'],
  modifier_lien: ['articleId', 'referenceId', 'quantite', 'attendu'],
  delier_reference: ['articleId', 'referenceId', 'attendu'],
  lister_liens: ['limite', 'decalage'],
  rechercher_articles: ['texte', 'familleId', 'type', 'limite'],
  interpreter_phrase: ['phrase', 'familleId', 'type', 'limite'],
  lire_journal_catalogue: ['avant', 'limite', 'articleId'],
  restaurer_article: ['journalId', 'apercu', 'forcer'],
});

/** Colonnes rendues (noms de 014). */
export const COLONNES_ARTICLE = Object.freeze(['id', 'libelle', 'unite', 'prix_achat', 'code', 'taux_tva', 'type', 'prix_vente_force', 'marge', 'reference', 'marque', 'famille_id', 'url_source', 'actif', 'cree_le', 'modifie_le']);
export const COLONNES_FAMILLE = Object.freeze(['id', 'nom', 'parent_id', 'type', 'cle_depart', 'actif', 'modifie_le']);
/** Lignes de composition d'un ouvrage (015). `composant_id` = l'id de l'ARTICLE composant (celui que la demande appelle `composantId`). */
export const COLONNES_COMPOSANT = Object.freeze(['id', 'article_compose_id', 'composant_id', 'quantite', 'ordre', 'actif', 'cree_le', 'modifie_le']);
/** Prix d'achat réels (PR 5-2) : colonnes lues. Aucun identifiant de facture, de fournisseur, d'établissement ni de ligne n'est rendu (`ligne_id` sert au tri seulement). */
export const COLONNES_LIEN = Object.freeze(['id', 'article_vente_id', 'article_reference_id', 'quantite_vente_par_reference', 'actif', 'modifie_le']);
export const COLONNES_REFERENCE = Object.freeze(['id', 'nom', 'unite_reference', 'actif']);
export const COLONNES_PRIX_REEL = Object.freeze(['article_vente_id', 'libelle', 'unite', 'prix_achat_fiche', 'nb_references', 'nb_lignes', 'dernier_prix', 'derniere_date', 'dernier_fournisseur',
  'ecart_fiche_pct', 'nb_lignes_6_mois', 'premiere_date_6_mois', 'premier_prix_6_mois', 'prix_min_6_mois', 'prix_moyen_6_mois', 'variation_6_mois_pct']);
export const COLONNES_PRIX_LIGNE = Object.freeze(['date_prix', 'ligne_id', 'fournisseur', 'nom_agence', 'article_reference', 'unite_reference', 'quantite_vente_par_reference',
  'reference_fournisseur', 'designation_fournisseur', 'prix_unite_reference', 'prix_unite_vente']);
export const LIGNES_PRIX_MAX = 20;
export const LIMITE_REFERENCES = 50;
export const LIMITE_REFERENCES_DEFAUT = 20;
export const LIMITE_LIENS = 500;
export const QUANTITE_MAX = 1_000_000;

/**
 * Alerte de hausse (PR 5-2, règle écrite de l'étude Devis 0.2.0, sections 5.2 et 10.3) : le prix d'achat réel a monté de PLUS de 10 % en 6 mois
 * (`variation_6_mois_pct` de la vue, qui n'existe qu'avec au moins 2 lignes de facture dans la fenêtre). Jamais bloquante ; ne change jamais la fiche.
 * Devient un réglage de Devis 0.2.0 plus tard (Firestore, écrit par Jérôme seul, règle du 09/11).
 */
export const SEUIL_HAUSSE_PCT = 10;
/** Jamais rendues (colonnes internes du socle et colonnes calculées). */
export const COLONNES_JAMAIS_RENDUES = Object.freeze(['espace_id', 'cree_par', 'modifie_par', 'par_ou', 'archive_le', 'archive_par', 'libelle_normalise', 'code_normalise', 'nom_normalise']);
/** Champs écrivables : clé de la demande → colonne. Pas prixVenteForce, pas composants (leurs trois actions, PR 3c-2), pas actif (son action), pas cle_depart. */
export const CHAMPS_ARTICLE_ECRIVABLES = Object.freeze({
  libelle: 'libelle', unite: 'unite', prixAchat: 'prix_achat', code: 'code', tauxTva: 'taux_tva', type: 'type', marge: 'marge',
  reference: 'reference', marque: 'marque', familleId: 'famille_id', urlSource: 'url_source',
});
/** parentId à la création seulement ; type à la création, au premier niveau seulement. renommer_famille n'écrit que `nom`. */
export const CHAMPS_FAMILLE_ECRIVABLES = Object.freeze({ nom: 'nom', parentId: 'parent_id', type: 'type' });

// ———————————————————— journal du catalogue (limite 9 du mode SQL, 30/11/2026)
/** Les tables du catalogue dont le journal est lu (déclencheur zz_socle_journal de 014, 015, 016). Toute autre ligne du journal (Achats…) n'est jamais rendue. */
export const TABLES_JOURNAL_CATALOGUE = Object.freeze(['articles_vente', 'familles_articles', 'articles_vente_composants', 'articles_vente_references']);
/** Colonnes lues dans journal_modifications (jamais espace_id, qui_id ni les colonnes du socle). */
export const COLONNES_JOURNAL = Object.freeze(['id', 'table_nom', 'enregistrement_id', 'action', 'qui', 'quand', 'avant', 'apres', 'par_ou']);
/**
 * Liste BLANCHE des clés gardées dans `avant` / `apres` (copies complètes de la ligne, to_jsonb) : par table, les colonnes déjà rendues par le service.
 * Une clé absente de la liste n'est jamais rendue (espace_id, *_normalise, cree_par, modifie_par, par_ou, archive_*…).
 */
export const CLES_JOURNAL_PAR_TABLE = Object.freeze({
  articles_vente: COLONNES_ARTICLE,
  familles_articles: COLONNES_FAMILLE,
  articles_vente_composants: COLONNES_COMPOSANT,
  articles_vente_references: COLONNES_LIEN,
});
export const LIMITE_JOURNAL = 200;
export const LIMITE_JOURNAL_DEFAUT = 100;
/** Messages de restaurer_article. */
export const MESSAGE_JOURNAL_INTROUVABLE = 'Cette ligne du journal est introuvable.';
export const MESSAGE_RESTAURER_TABLE = 'Seule une fiche d’article se restaure pour l’instant (pas une famille, ni la composition d’un ouvrage, ni un lien vers un article interne).';
export const MESSAGE_RESTAURER_CREATION = 'Une création se défait en désactivant l’article (activer_article_vente, actif: false).';
export const MESSAGE_RESTAURER_SANS_AVANT = 'Cette ligne du journal n’a pas d’état d’avant : rien à restaurer.';
export const MESSAGE_RESTAURER_DEJA = 'L’article est déjà dans l’état d’avant cette opération : rien à restaurer.';
export const MESSAGE_RESTAURER_CONFLIT = 'L’article a changé depuis cette opération : rien n’a été restauré. Relis-le ; pour restaurer quand même, redemande avec forcer.';
export const MESSAGE_RESTAURER_PRIX_FORCE = 'Le prix de vente forcé ne peut pas encore être restauré dans la base : rien n’a été restauré.';
/** Champs comparés pour restaurer une fiche : les champs écrivables, actif et le prix forcé (refusé s'il diffère). Jamais modifie_le, cree_*, par_ou, *_normalise. */
export const COLONNES_RESTAURATION = Object.freeze([...Object.values(CHAMPS_ARTICLE_ECRIVABLES), 'actif', 'prix_vente_force']);
const COLONNES_NUMERIQUES = ['prix_achat', 'taux_tva', 'marge', 'prix_vente_force'];

export const LIMITE_ARTICLES = 500;
export const LIMITE_ARTICLES_DEFAUT = 100;
export const LIMITE_RECHERCHE = 200;
export const DELAI_SIGNAL_MS = 3_000;
const URL_MAX = 2000;

// ———————————————————— recherche approchée (PR 4) : rechercher_articles et interpreter_phrase
export const LIMITE_RECHERCHE_ARTICLES = 50;
export const LIMITE_RECHERCHE_ARTICLES_DEFAUT = 20;
export const LIMITE_PHRASE = 5;
export const LIMITE_PHRASE_DEFAUT = 3;
/** Articles pré-triés passés au moteur de interpreter_phrase. */
export const LOT_PRETRI = 50;
/** Seuil de pg_trgm.word_similarity_threshold (texte : valeur d'un set_config, local à la transaction). Non mesuré sur de vraies données. */
export const SEUIL_RESSEMBLANCE = '0.3';
export const TEXTE_MAX = 200;
export const PHRASE_MAX = 300;
const MOTS_MAX = 6;
/** pg_trgm est-il installé ? Lu à chaque appel, dans la transaction (pas de cache : on peut enlever ou poser l'extension sans redémarrer). */
export const SQL_TRGM_PRESENT = "select exists (select 1 from pg_extension where extname = 'pg_trgm') as present";
/** Seuil de l'opérateur `%>`, local à la transaction. */
export const SQL_SEUIL_TRGM = "select set_config('pg_trgm.word_similarity_threshold', $1, true)";
/**
 * Avec pg_trgm. $1 texte cherché, $2 familles (uuid[] ou null), $3 type (ou null), $4 limite. `libelle_normalise %> q` (= word_similarity(q, libelle_normalise) >= seuil)
 * est la forme que l'index GIN articles_vente_libelle_trgm (014) peut servir. Même normalisation des deux côtés (normaliser_texte, celle de la colonne calculée).
 * La sécurité par espace (force row level security) filtre déjà ; le filtre espace explicite reste (lisible, sans danger). Colonnes = COLONNES_ARTICLE (vérifié par un test).
 */
export const SQL_RECHERCHE_TRGM = 'select id, libelle, unite, prix_achat, code, taux_tva, type, prix_vente_force, marge, reference, marque, famille_id, url_source, actif, cree_le, modifie_le,'
  + ' word_similarity(public.normaliser_texte($1), libelle_normalise) as ressemblance,'
  + ' (code_normalise is not null and code_normalise = public.normaliser_texte($1)) as code_exact'
  + ' from public.articles_vente'
  + ' where espace_id = public.espace_courant() and actif'
  + ' and (libelle_normalise %> public.normaliser_texte($1) or code_normalise = public.normaliser_texte($1))'
  + ' and ($2::uuid[] is null or famille_id = any($2::uuid[]))'
  + ' and ($3::text is null or type = $3::text)'
  + ' order by code_exact desc, ressemblance desc, libelle_normalise, id'
  + ' limit $4';
/** Sans pg_trgm (014 continue sans l'extension) : $1 motifs « %mot% » (text[]), $2 familles, $3 type, $4 limite, $5 texte (code exact). Ressemblance calculée ensuite en JS. */
export const SQL_RECHERCHE_MOTS = 'select id, libelle, unite, prix_achat, code, taux_tva, type, prix_vente_force, marge, reference, marque, famille_id, url_source, actif, cree_le, modifie_le,'
  + ' 0::real as ressemblance,'
  + ' (code_normalise is not null and code_normalise = public.normaliser_texte($5)) as code_exact'
  + ' from public.articles_vente'
  + ' where espace_id = public.espace_courant() and actif'
  + ' and (libelle_normalise like any($1::text[]) or code_normalise = public.normaliser_texte($5))'
  + ' and ($2::uuid[] is null or famille_id = any($2::uuid[]))'
  + ' and ($3::text is null or type = $3::text)'
  + ' order by code_exact desc, libelle_normalise, id'
  + ' limit $4';

/** Traduction des erreurs de la base (cartes fermées, par le nom de la contrainte : `e.constraint`). */
export const CONTRAINTES_UNIQUES = Object.freeze({
  articles_vente_code_unique: 'code',
  familles_articles_nom_unique: 'nom',
  familles_articles_cle_depart_unique: 'general',
  articles_vente_composants_unique: 'composantId',
  articles_vente_references_unique: 'referenceId',
});
export const CONTRAINTES_ETRANGERES = Object.freeze({
  articles_vente_famille_fk: ['familleId', MESSAGE_FAMILLE_INTROUVABLE],
  familles_articles_parent_fk: ['parentId', MESSAGE_PARENT_INTROUVABLE],
  articles_vente_composants_composant_fk: ['composantId', MESSAGE_COMPOSANT_INCONNU],
  articles_vente_composants_article_compose_fk: ['general', MESSAGES_CONFLIT.articles_vente.introuvable],
  articles_vente_references_article_fk: ['general', MESSAGES_CONFLIT.articles_vente.introuvable],
  articles_vente_references_reference_fk: ['referenceId', MESSAGE_REFERENCE_INTROUVABLE],
});
export const CONTRAINTES_CHECK = Object.freeze({
  articles_vente_libelle_check: 'libelle', articles_vente_prix_achat_check: 'prixAchat', articles_vente_code_check: 'code', articles_vente_taux_tva_check: 'tauxTva',
  articles_vente_prix_vente_force_check: 'prixVenteForce', articles_vente_marge_check: 'marge', articles_vente_reference_check: 'reference', articles_vente_marque_check: 'marque',
  articles_vente_url_source_check: 'urlSource', articles_vente_unite_liste: 'unite', articles_vente_unite_obligatoire: 'unite', articles_vente_type_liste: 'type',
  articles_vente_compose_sans_prix_achat: 'prixAchat', familles_articles_nom_check: 'nom', familles_articles_type_liste: 'type', familles_articles_type_premier_niveau: 'type',
  familles_articles_pas_son_parent: 'parentId', articles_vente_references_quantite_check: 'quantite',
  articles_vente_composants_quantite_check: 'quantite', articles_vente_composants_ordre_check: 'general', articles_vente_composants_pas_lui_meme: 'composantId',
});
/** Refus métier levés par la base (P0001, par le `detail`) rendus avec un message propre ; tout autre détail : MESSAGE_REFUS_BASE. */
export const DETAILS_P0001 = Object.freeze({
  famille_deux_niveaux: ['parentId', MESSAGE_DEUX_NIVEAUX],
  // Ouvrages (015). Dans modifier_article, les détails de DETAILS_FAMILLE_MODIFICATION vont sous familleId (un article qui change de type).
  compose_pas_compose: ['general', MESSAGE_PAS_COMPOSE],
  composant_compose: ['composantId', 'Un ouvrage ne peut pas en contenir un autre.'],
  composant_texte: ['composantId', 'Une ligne de texte n’a pas de prix : elle ne peut pas composer un ouvrage.'],
  composant_inactif: ['composantId', 'Cet article est désactivé : réactive-le d’abord.'],
  compose_trente_composants: ['composantId', MESSAGE_PLAFOND_COMPOSANTS],
  article_est_composant: ['familleId', 'Cet article est un composant d’un ouvrage : retire-le d’abord de cet ouvrage.'],
  compose_garde_composants: ['familleId', MESSAGE_COMPOSE_RESTE],
  lien_article_compose: ['general', MESSAGE_LIEN_COMPOSE], lien_article_texte: ['general', MESSAGE_LIEN_TEXTE], lien_reference_inactive: ['referenceId', MESSAGE_REFERENCE_INACTIVE],
});
export const DETAILS_FAMILLE_MODIFICATION = Object.freeze(['composant_texte', 'article_est_composant', 'compose_garde_composants']);

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const ATTENDU = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/;
const TYPES = CODES_TYPES;
/** Un type inconnu (ou un ancien type du 0.1.0, « fourniture »…) : la phrase de validerArticle de 0.1.0, avec les mêmes mots. */
const messageTypeInconnu = (t) => `Le type « ${String(t).slice(0, 30)} » n’existe pas. Choisis parmi : ${TYPES_BASE.map((x) => libelleTypeBase(x.code)).join(', ')}.`;

/** Erreur du service (le code choisit l'erreur de l'appel ; le message est écrit ici, pour l'utilisateur). */
export class ErreurDevisBase extends Error {
  constructor(code, message) { super(message); this.name = 'ErreurDevisBase'; this.code = code; }
}
/**
 * Refus levé APRÈS la première écriture d'une transaction (PR 5-2 : le verrou de l'article ; PR 3c-2 : le verrou daté de l'ouvrage) : la transaction est annulée
 * (un refus RENDU serait validé par dansTransaction, et le modifie_le avancerait pour rien). `traduire` le rend tel quel. Une seule classe pour les deux.
 */
export class RefusAnnule extends Error {
  constructor(reponse) { super('refus'); this.name = 'RefusAnnule'; this.reponse = reponse; }
}

const camel = (cle) => cle.replace(/_([a-z])/g, (_, l) => l.toUpperCase());
/** Ligne de la base → objet rendu (camelCase), sans aucune colonne interne. */
export const versCamel = (ligne) => Object.fromEntries(Object.entries(ligne ?? {}).filter(([k]) => !COLONNES_JAMAIS_RENDUES.includes(k)).map(([k, v]) => [camel(k), v]));
const nombreOuNull = (v) => {
  if (v === null || v === undefined || (typeof v === 'string' && !v.trim())) return null;
  const n = typeof v === 'number' ? v : Number(v);
  return Number.isFinite(n) ? n : null;
};
/**
 * Réglages de marge de l'espace (A50-E1, 29/11/2026) : le document `devis_parametres/reglages` de Devis 0.1.0 (Firestore : « données en SQL, réglages en Firestore »)
 * → `{ marge, modeMarge }`, seulement ces deux champs (le mot du métier et le reste des réglages n'entrent pas dans le prix). Absent ou illisible : null, et
 * prixVenteArticle prend alors 20 % en majoration, exactement comme Devis 0.1.0 quand le document n'existe pas encore (coeur/lecture.js, reglagesDevis).
 * Normalisé comme l'écran de Devis 0.1.0 (reglagesDevis de js/modules/devis/articles.js) : mode inconnu → majoration ; marge absente ou mal formée → 20 % ;
 * marge par défaut de 100 % ou plus en calcul comptable → 20 % (une marge sur le prix de vente de 100 % n'a pas de prix).
 */
export function reglagesMargeDe(brut) {
  if (!brut || typeof brut !== 'object') return null;
  const nombre = typeof brut.marge === 'number' && Number.isFinite(brut.marge);
  return {
    marge: nombre && !(brut.modeMarge === 'marge_vente' && brut.marge >= 100) ? brut.marge : MARGE_PAR_DEFAUT.marge,
    modeMarge: MODES_MARGE.some((m) => m.id === brut.modeMarge) ? brut.modeMarge : MARGE_PAR_DEFAUT.modeMarge,
  };
}
/** Les réglages de marge qui s'appliquent (défauts de Devis 0.1.0 compris) : rendus à l'écran pour l'aperçu du prix pendant la saisie. */
export const margeEffective = (reglages) => ({ marge: reglages?.marge ?? MARGE_PAR_DEFAUT.marge, modeMarge: reglages?.modeMarge ?? MARGE_PAR_DEFAUT.modeMarge });
/**
 * Prix de vente d'un article, calculé ICI (règle « une porte par action » du 28/11/2026 : l'écran, l'export et les futurs outils MCP l'affichent sans le recalculer).
 * Prix forcé s'il existe ; sinon prix d'achat et marge (marge vide = la marge par défaut des réglages de l'espace, sinon 20 % ; mode de calcul des réglages,
 * sinon majoration : prixVenteArticle de Devis 0.1.0, même calcul, A50-E1) ; article sans prix (type texte, prix d'achat absent) : null.
 * `reglages` = reglagesMargeDe(...) ou null. `margeAppliquee` = la marge qui a servi au calcul (null si aucune).
 */
export function prixDeVente(ligne, reglages = null) {
  const force = nombreOuNull(ligne?.prix_vente_force);
  if (force !== null) return { prixVente: force, margeAppliquee: null };
  const achat = nombreOuNull(ligne?.prix_achat);
  if (ligne?.type === TYPE_TEXTE || achat === null) return { prixVente: null, margeAppliquee: null };
  const marge = nombreOuNull(ligne?.marge);
  const prixVente = prixVenteArticle({ prixAchat: achat, marge }, reglages);
  return { prixVente, margeAppliquee: prixVente === null ? null : (marge ?? margeEffective(reglages).marge) };
}
/** Ligne d'article de la base → article de la forme de Devis 0.1.0 (celle de calculerOuvrage ; type traduit : « compose » → « ouvrage »…). Le prix forcé d'un composant n'entre pas (comme 0.1.0). */
const pourCalcul = (l) => ({ id: l.id, libelle: l.libelle ?? '', unite: l.unite ?? '', type: depuisBase(l.type), actif: l.actif !== false, prixAchat: nombreOuNull(l.prix_achat), marge: nombreOuNull(l.marge) });
const ordreComposants = (x, y) => (Number(x.ordre) - Number(y.ordre)) || String(x.cree_le).localeCompare(String(y.cree_le)) || String(x.id).localeCompare(String(y.id));

/**
 * Prix d'un ouvrage, calculé ICI (règle « une porte par action » du 28/11/2026) par calculerOuvrage de Devis 0.1.0 (copie partagée, jamais recopiée),
 * réglages null : marge de chaque composant, sinon 20 % en majoration, et le mot « ouvrage ». `composants` = lignes d'articles_vente_composants de cet ouvrage
 * (les lignes retirées sont ignorées) ; `articles` = lignes d'articles (tableau ou Map id → ligne). Un composant absent compte comme « article introuvable » (0 €, alerte).
 * Rend { prixAchat, prixVente, margeBrute, tauxMarge, nombreComposants, alertes, composants: [détail] } ; sans composant : montants null et l'alerte de 0.1.0
 * « … a besoin d'au moins un composant… ».
 */
export function calculerPrixCompose(ouvrage, composants, articles, reglages = null) {
  const lignesArticles = articles instanceof Map ? articles : new Map((articles ?? []).filter((a) => a?.id).map((a) => [a.id, a]));
  const liste = (composants ?? []).filter((c) => c && c.actif !== false && (c.article_compose_id === undefined || c.article_compose_id === ouvrage?.id)).sort(ordreComposants);
  const parId = {};
  for (const c of liste) { const a = lignesArticles.get(c.composant_id); if (a) parId[c.composant_id] = pourCalcul(a); }
  // Réglages de marge de l'espace (A50-E1) : seulement marge et mode, le mot du métier n'est pas lu ici (alertes avec le mot « ouvrage », comme avant).
  const calcul = calculerOuvrage({ composants: liste.map((c) => ({ articleId: c.composant_id, quantite: nombreOuNull(c.quantite) ?? 0 })) }, parId, reglagesMargeDe(reglages));
  const vide = liste.length === 0;
  return {
    prixAchat: vide ? null : calcul.deboursSecHT,
    prixVente: vide ? null : calcul.prixVenteHT,
    margeBrute: vide ? null : calcul.margeBruteHT,
    tauxMarge: vide ? null : calcul.tauxMarge,
    nombreComposants: liste.length,
    alertes: vide ? erreursOuvrage({ composants: [] }, {}) : calcul.erreurs,
    composants: calcul.composants.map((d, i) => {
      const a = parId[liste[i].composant_id];
      return {
        composantId: liste[i].composant_id, libelle: a?.libelle ?? '', unite: a?.unite ?? '', type: a ? (lignesArticles.get(liste[i].composant_id)?.type ?? null) : null, actif: a ? a.actif : null,
        quantite: nombreOuNull(liste[i].quantite), ordre: Number(liste[i].ordre), prixAchat: d.prixAchat, prixVenteUnitaire: d.prixVenteUnitaire,
        totalAchat: d.totalAchat, totalVente: d.totalVenteHT, manquant: d.manquant === true,
      };
    }),
  };
}
/** Le résumé d'un calcul rangé dans l'article rendu (`ouvrage`), sans le détail des composants. */
const resumeCompose = (c) => ({ prixAchat: c.prixAchat, prixVente: c.prixVente, margeBrute: c.margeBrute, tauxMarge: c.tauxMarge, nombreComposants: c.nombreComposants, alertes: c.alertes });

/**
 * Ligne d'article → objet rendu : camelCase, sans colonne interne, avec prixVente et margeAppliquee. Un ouvrage (PR 3c-2) : `calcul` = calculerPrixCompose ;
 * prixVente = son prix de vente (null sans composant), margeAppliquee null, et `ouvrage` = { prixAchat, prixVente, margeBrute, tauxMarge, nombreComposants, alertes }.
 */
export function articleRendu(ligne, calcul = null, reglages = null) {
  const rendu = { ...versCamel(ligne), ...prixDeVente(ligne, reglages) };
  if (ligne?.type !== TYPE_COMPOSE) return rendu;
  const c = calcul ?? calculerPrixCompose(ligne, [], [], reglages);
  return { ...rendu, prixVente: c.prixVente, margeAppliquee: null, composition: resumeCompose(c) };
}
/** Alerte de hausse (voir SEUIL_HAUSSE_PCT) : vraie seulement si la variation sur 6 mois existe et dépasse STRICTEMENT le seuil. */
export function alerteHausse(resume) {
  const v = nombreOuNull(resume?.variation6MoisPct ?? resume?.variation_6_mois_pct);
  return v !== null && v > SEUIL_HAUSSE_PCT;
}
const centimeOuNull = (v) => { const n = nombreOuNull(v); return n === null ? null : arrondiCentime(n); };
const entier = (v) => { const n = nombreOuNull(v); return n === null ? 0 : Math.trunc(n); };
/** Ligne de v_prix_achat_article_vente → résumé rendu (prix et pourcentages arrondis au centime ICI, alerte calculée ICI). */
export function resumeRendu(l) {
  const r = {
    dernierPrix: centimeOuNull(l.dernier_prix), derniereDate: l.derniere_date ?? null, dernierFournisseur: l.dernier_fournisseur ?? null, ecartFichePct: centimeOuNull(l.ecart_fiche_pct),
    nbReferences: entier(l.nb_references), nbLignes: entier(l.nb_lignes), nbLignes6Mois: entier(l.nb_lignes_6_mois), premiereDate6Mois: l.premiere_date_6_mois ?? null,
    premierPrix6Mois: centimeOuNull(l.premier_prix_6_mois), prixMin6Mois: centimeOuNull(l.prix_min_6_mois), prixMoyen6Mois: centimeOuNull(l.prix_moyen_6_mois),
    variation6MoisPct: centimeOuNull(l.variation_6_mois_pct),
  };
  return { ...r, alerte: alerteHausse(r) };
}
/** Le prix réel porté par chaque article de lister_articles, lire_article et lire_prix_reel (null : aucun lien actif, ou texte, ou ouvrage). */
export const prixReelDe = (r) => (r ? {
  dernierPrix: r.dernierPrix, derniereDate: r.derniereDate, dernierFournisseur: r.dernierFournisseur, ecartFichePct: r.ecartFichePct, variation6MoisPct: r.variation6MoisPct,
  premierPrix6Mois: r.premierPrix6Mois, premiereDate6Mois: r.premiereDate6Mois, nbReferences: r.nbReferences, nbLignes: r.nbLignes, alerte: r.alerte,
} : null);
/** Ligne de v_prix_achat_article_vente_lignes → ligne du détail (sans aucun identifiant ; prix du détail, non arrondis dans la vue, arrondis ici). */
export const ligneDePrixRendue = (l) => ({
  datePrix: l.date_prix ?? null, fournisseur: l.fournisseur ?? null, nomAgence: l.nom_agence ?? null, articleInterne: l.article_reference ?? null, uniteReference: l.unite_reference ?? null,
  quantite: nombreOuNull(l.quantite_vente_par_reference), referenceFournisseur: l.reference_fournisseur ?? null, designationFournisseur: l.designation_fournisseur ?? null,
  prixUniteReference: centimeOuNull(l.prix_unite_reference), prixUniteVente: centimeOuNull(l.prix_unite_vente),
});
/** Quantité d'un lien (unités DE VENTE dans UNE unité de l'article interne) : nombre ou texte français (« 25 », « 1,44 »). `{ valeur }` ou `{ erreur }`. Bornes de 016. */
export function lireQuantite(saisie, { defaut = null } = {}) {
  if (vide(saisie) && defaut !== null) return { valeur: defaut };
  const n = vide(saisie) || (typeof saisie !== 'number' && typeof saisie !== 'string') ? null : lireNombre(saisie);
  if (n === null || !Number.isFinite(n)) return { erreur: MESSAGES_QUANTITE.illisible };
  if (n <= 0) return { erreur: MESSAGES_QUANTITE.positive };
  if (n > QUANTITE_MAX) return { erreur: MESSAGES_QUANTITE.tropGrande };
  if (Math.abs(Math.round(n * 1e6) - n * 1e6) > 1e-6) return { erreur: MESSAGES_QUANTITE.decimales };
  return { valeur: n };
}
/** Les types sans prix d'achat propre : ni lien, ni prix réel (la vue les ignore). */
const SANS_PRIX_REEL = [TYPE_TEXTE, TYPE_COMPOSE];
/** Texte cherché dans un filtre « ilike » : les jokers et la barre oblique inverse tapés restent littéraux (même règle que assistant-achats.js). */
const motifContient = (texte) => `ilike.*${String(texte).replace(/[\\*%_]/g, (c) => `\\${c}`)}*`;
const espaces = (v) => String(v ?? '').replace(/[\s  ]+/g, ' ').trim();
/** Même normalisation que public.normaliser_texte (002) : minuscules sans accents, œ → oe, æ → ae, tout ce qui n'est ni lettre a-z ni chiffre devient une espace. */
export const normaliserTexte = (t) => String(t ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/œ/g, 'oe').replace(/æ/g, 'ae')
  .replace(/[^a-z0-9]+/g, ' ').trim();
/** Mots du texte pour la recherche sans pg_trgm : normalisés, 2 caractères au moins, sans doublon, au plus 6. */
export const motsRecherche = (texte) => [...new Set(normaliserTexte(texte).split(' ').filter((m) => m.length >= 2))].slice(0, MOTS_MAX);
/** Motif « %mot% » d'un LIKE : %, _ et \ du mot restent littéraux (échappés par \, le caractère d'échappement par défaut de LIKE). */
export const motifMot = (mot) => `%${String(mot).replace(/[\\%_]/g, (c) => `\\${c}`)}%`;
const troisDecimales = (n) => Math.round((Number(n) || 0) * 1000) / 1000;
const vide = (v) => v === undefined || v === null || (typeof v === 'string' && !v.trim());
const objetSimple = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
const refus = (erreurs, code) => ({ ok: false, ...(code ? { code } : {}), erreurs });
const estUuid = (v) => typeof v === 'string' && UUID.test(v);

// ———————————————————— journal du catalogue : fonctions pures (limite 9)
/** Date de la base (Date de `pg`, ou texte ISO de to_jsonb, à la microseconde) → ISO à la milliseconde, ou null. */
export function isoMs(v) {
  if (v instanceof Date) return Number.isFinite(v.getTime()) ? v.toISOString() : null;
  if (typeof v !== 'string' || !v.trim()) return null;
  const t = Date.parse(v);
  return Number.isFinite(t) ? new Date(t).toISOString() : null;
}
/** Copie avant / après d'une ligne du journal → seulement les clés de la liste blanche de sa table (null si absente ou mal formée). */
export function copieJournalFiltree(table, copie) {
  const cles = CLES_JOURNAL_PAR_TABLE[table];
  if (!cles || !objetSimple(copie)) return null;
  return Object.fromEntries(cles.filter((c) => Object.hasOwn(copie, c)).map((c) => [camel(c), copie[c]]));
}
/** Ligne de journal_modifications → ligne rendue (aucune ligne d'une autre table : null). L'identifiant (bigint) est rendu en texte. */
export function ligneJournalRendue(l) {
  if (!l || !TABLES_JOURNAL_CATALOGUE.includes(l.table_nom)) return null;
  return {
    id: String(l.id), table: l.table_nom, enregistrementId: l.enregistrement_id ?? null, action: l.action, qui: l.qui ?? '', parOu: l.par_ou ?? null,
    quand: isoMs(l.quand), avant: copieJournalFiltree(l.table_nom, l.avant), apres: copieJournalFiltree(l.table_nom, l.apres),
  };
}
/**
 * Une fiche d'article (ligne lue par `pg`, ou copie to_jsonb du journal) → les champs comparés pour la restaurer, sous UNE même forme :
 * nombres (numeric de `pg` en texte « 100.00 », jsonb en nombre) → nombre ; texte vide → null ; actif → booléen. Jamais modifie_le, cree_*, par_ou, *_normalise.
 */
export function etatPourRestaurer(ligne) {
  const sortie = {};
  for (const c of COLONNES_RESTAURATION) {
    const v = ligne?.[c];
    if (c === 'actif') sortie[c] = v !== false;
    else if (COLONNES_NUMERIQUES.includes(c)) sortie[c] = nombreOuNull(v);
    else sortie[c] = vide(v) ? null : v;
  }
  return sortie;
}
const memesEtats = (a, b) => COLONNES_RESTAURATION.every((c) => a[c] === b[c]);

/** Adresse de la page produit : http:// ou https://, sans espace, 2000 caractères au plus (la contrainte de 014, plus une lecture par URL). Message ou null. */
export function erreurUrlSource(v) {
  if (vide(v)) return null;
  if (typeof v !== 'string' || v.length > URL_MAX || !/^https?:\/\/[^\s]+$/i.test(v)) return MESSAGE_URL;
  try {
    const u = new URL(v);
    if (u.protocol !== 'http:' && u.protocol !== 'https:') return MESSAGE_URL;
  } catch { return MESSAGE_URL; }
  return null;
}

/** `attendu` (le modifieLe rendu par le service, à la milliseconde) → borne haute (attendu + 1 ms), ou null s'il est mal formé. */
export function borneAttendu(attendu) {
  if (typeof attendu !== 'string' || !ATTENDU.test(attendu)) return null;
  const t = Date.parse(attendu);
  if (!Number.isFinite(t) || new Date(t).toISOString() !== attendu) return null;
  return new Date(t + 1).toISOString();
}

/** Clés de `objet` qui ne sont pas dans `permises` → { cle: 'Champ non modifiable.' }. */
function clesRefusees(objet, permises) {
  const erreurs = {};
  for (const k of Object.keys(objet)) if (!permises.includes(k)) erreurs[k] = MESSAGE_NON_MODIFIABLE;
  return erreurs;
}

/** Lecteur d'UNE transaction : seulement LECTURES_DEVISBASE, colonnes nommées, tri obligatoire (SQL fabriqué par porte-requetes.js). */
export function lecteurDevisBase(cx, catalogue) {
  return async function lire(table, { colonnes, filtres = [], tri, limite = LIMITE_MAX, decalage = 0, compter = false }) {
    if (!LECTURES_DEVISBASE.includes(table)) throw new ErreurDevisBase('demande_invalide', 'Lecture refusée pour cette table.');
    if (!Array.isArray(colonnes) || !colonnes.length) throw new ErreurDevisBase('demande_invalide', 'Colonnes obligatoires.');
    if (!Array.isArray(tri) || !tri.length) throw new ErreurDevisBase('demande_invalide', 'Tri obligatoire.');
    const paires = [['select', colonnes.join(',')], ['order', tri.join(',')], ['limit', String(limite)], ['offset', String(decalage)], ...filtres];
    const a = analyserRequete(paires, catalogue, table);
    const l = sqlLecture(table, a);
    const lignes = (await cx.interroger(l.sql, l.valeurs)).rows;
    let total = null;
    if (compter) {
      const c = sqlCompte(table, a);
      total = Number((await cx.interroger(c.sql, c.valeurs)).rows[0]?.total ?? 0);
    }
    return { lignes, total };
  };
}

/** Écrivain d'UNE transaction : insertion d'une ligne, ou modification d'UNE ligne par son id ET sa date de dernière modification. Jamais de suppression. */
export function ecrivainDevisBase(cx, catalogue) {
  const controler = (table) => { if (!ECRITURES_DEVISBASE.includes(table)) throw new ErreurDevisBase('demande_invalide', 'Écriture refusée pour cette table.'); };
  return {
    async inserer(table, ligne, retour) {
      controler(table);
      const s = sqlInsertion(table, ligne, catalogue, retour);
      return (await cx.interroger(s.sql, s.valeurs)).rows[0] ?? null;
    },
    /** 0 ligne rendue : la ligne n'existe pas, ou elle a été modifiée depuis `attendu`. */
    async modifier(table, id, attendu, corps, retour) {
      controler(table);
      const borne = borneAttendu(attendu);
      if (!estUuid(id) || !borne) throw new ErreurDevisBase('demande_invalide', MESSAGE_DEMANDE_INVALIDE);
      const a = analyserRequete([['id', `eq.${id}`], ['modifie_le', `gte.${attendu}`], ['modifie_le', `lt.${borne}`]], catalogue, table);
      const s = sqlMiseAJour(table, corps, a, catalogue, retour);
      return (await cx.interroger(s.sql, s.valeurs)).rows[0] ?? null;
    },
    async rpc(nom, args) {
      if (!RPC_DEVISBASE.includes(nom)) throw new ErreurDevisBase('demande_invalide', 'Fonction refusée.');
      const s = sqlRpc(nom, args, catalogue);
      return resultatRpc(s.forme, (await cx.interroger(s.sql, s.valeurs)).rows);
    },
  };
}

/**
 * Chercheur d'UNE transaction (PR 4) : la recherche approchée des articles ACTIFS, par les seules requêtes constantes ci-dessus (garde-fou 3).
 * `chercher({ texte, familles, type, limite })` → { lignes (avec ressemblance, sans code_exact), methode: 'trigrammes' | 'mots' }.
 * Catalogue sans articles_vente (014 absente) : ErreurPorte relation_inconnue → « Le catalogue n'est pas encore installé dans la base. ».
 */
export function chercheurDevisBase(cx, catalogue) {
  return async function chercher({ texte, familles = null, type = null, limite }) {
    if (!catalogue?.relations?.has?.('articles_vente')) throw new ErreurPorte(404, 'relation_inconnue', 'Table inconnue.');
    const present = (await cx.interroger(SQL_TRGM_PRESENT)).rows[0]?.present === true;
    if (present) {
      await cx.interroger(SQL_SEUIL_TRGM, [SEUIL_RESSEMBLANCE]);
      const lignes = (await cx.interroger(SQL_RECHERCHE_TRGM, [texte, familles, type, limite])).rows;
      return { lignes: lignes.map(({ code_exact: _c, ...l }) => ({ ...l, ressemblance: troisDecimales(l.ressemblance) })), methode: 'trigrammes' };
    }
    const mots = motsRecherche(texte);
    const lignes = (await cx.interroger(SQL_RECHERCHE_MOTS, [mots.map(motifMot), familles, type, limite, texte])).rows;
    // Ressemblance calculée ici : part des mots du texte présents dans le libellé (minuscules sans accents), de 0 à 1 ; tri : code exact, ressemblance, libellé, id.
    const avec = lignes.map((l) => {
      const libelle = ` ${normaliserTexte(l.libelle)} `;
      const part = mots.length ? mots.filter((m) => libelle.includes(m)).length / mots.length : 0;
      return { l, codeExact: l.code_exact === true, ressemblance: troisDecimales(part), cle: normaliserTexte(l.libelle) };
    });
    avec.sort((a, b) => Number(b.codeExact) - Number(a.codeExact) || b.ressemblance - a.ressemblance || a.cle.localeCompare(b.cle) || String(a.l.id).localeCompare(String(b.l.id)));
    return { lignes: avec.map(({ l: { code_exact: _c, ...l }, ressemblance }) => ({ ...l, ressemblance })), methode: 'mots' };
  };
}

/** Familles lues dans la base → forme des règles de l'écran ({ id, nom, actif, parentId? }). */
const pourRegles = (familles) => familles.map((f) => ({ id: f.id, nom: f.nom, actif: f.actif !== false, ...(f.parent_id ? { parentId: f.parent_id } : {}) }));
/** Type d'article d'une famille : la colonne `type` de sa famille de premier niveau (elle-même, ou son parent), ou null. */
export function typeDeFamilleBase(familles, familleId) {
  if (vide(familleId)) return null;
  const f = familles.find((x) => x.id === familleId);
  if (!f) return null;
  const haut = f.parent_id ? familles.find((x) => x.id === f.parent_id) ?? f : f;
  return haut.type ?? null;
}
/** Ligne d'article de la base → « courant » des règles de l'écran. */
const courantArticle = (l) => ({
  id: l.id, libelle: l.libelle, unite: l.unite ?? '', prixAchat: l.prix_achat, code: l.code ?? '', tauxTva: l.taux_tva, type: depuisBase(l.type), marge: l.marge,
  reference: l.reference ?? '', marque: l.marque ?? '', familleId: l.famille_id ?? '', actif: l.actif,
});
const nullSiVide = (v) => (vide(v) ? null : v);

/**
 * Fabrique le service. Tout est injecté (testable avec un faux `pg`) :
 *  - lireConfiguration : async → configuration de la porte (lève ConfigurationAbsente) ;
 *  - ouvrirConnexion(config) : async → { interroger, liberer } (base/cloudsql.js) ;
 *  - signaler(espace, objet) : async, après chaque écriture réussie ('articles' | 'familles') ;
 *  - maintenant : horloge (ms) ; journal(evenement) : { action, statut, code, dureeMs } seulement ;
 *  - estCompteAutorise(email) : async → vrai si l'e-mail (minuscules) est un compte autorisé de la maison (PR 4, voies d'assistant ; absent = refus, fermé par défaut).
 *  - lireReglagesMarge() : async → le document devis_parametres/reglages de l'espace (Firestore) ou null (A50-E1) ; seuls marge et modeMarge sont gardés
 *    (reglagesMargeDe) ; absent, illisible ou en erreur : 20 % en majoration, comme Devis 0.1.0.
 *  - comptesEssaiABlanc : les comptes qui peuvent faire un essai à blanc (porte-base.js ; vide par défaut = personne).
 * Rend `{ executer(appelant, demande), droitsDe }` ; `appelant` = { voie, email, mentions, avantEcriture, aBlanc } (mentions : celles du jeton Firebase, voie navigateur ;
 * avantEcriture : async, facultatif, appelé pour une écriture APRÈS les contrôles de la demande et AVANT d'ouvrir la base : plafonds du jeton de l'assistant).
 * Essai à blanc (`aBlanc: true`, posé par la fonction appelable d'après un EN-TÊTE, jamais lu dans la demande) : l'unique transaction est annulée (rollback), le signal d'écriture n'est
 * PAS envoyé (rien n'a changé), la réponse porte `a_blanc: true`. Refusé (code `essai_a_blanc_refuse`) avant la base si le secret n'a pas `essai_a_blanc: true`, si la voie n'est pas
 * celle de l'écran ou si le compte n'est pas dans la liste.
 */
export function creerDevisBase({ lireConfiguration, ouvrirConnexion, signaler = async () => {}, maintenant = Date.now, journal = () => {}, delaiSignalMs = DELAI_SIGNAL_MS, estCompteAutorise = null, lireReglagesMarge = async () => null, comptesEssaiABlanc = [] }) {
  const titulairesABlanc = comptesEssaiABlancPropres(comptesEssaiABlanc);
  const acces = creerAccesBase({ ouvrirConnexion, maintenant, comptesEssaiABlanc: titulairesABlanc });

  /**
   * Réglages de marge de L'APPEL (A50-E1) portés par le lecteur de la transaction : `lecteurDevisBase` rend une fonction neuve à chaque appel, donc deux appels
   * simultanés (plusieurs requêtes par instance) ne partagent jamais leurs réglages. margeDe(lire) : null si absents.
   */
  const avecMarge = (lire, reglages) => Object.assign(lire, { reglagesMarge: reglages });
  const margeDe = (lire) => lire?.reglagesMarge ?? null;
  /**
   * `reglagesMarge` pour l'aperçu de la fiche : à la voie NAVIGATEUR seulement. Le mode de calcul de la marge n'est jamais montré à l'assistant
   * (décision de Jérôme du 30/10/2026, coeur/lecture.js, lireReglagesDevis) : il s'applique au prix sans être dit.
   */
  const pourEcran = (lire, ctx) => (ctx?.voie === 'navigateur' ? { reglagesMarge: margeEffective(margeDe(lire)) } : {});

  /** Droits d'un compte qui a passé les contrôles : aujourd'hui tout (lire et écrire) ; un rôle par compte se branchera ICI. */
  const droitsDe = () => ({ lire: true, ecrire: true });

  async function configuration() {
    try { return await lireConfiguration(); } catch (e) {
      throw new ErreurDevisBase(e instanceof ConfigurationAbsente ? 'pas_branchee' : 'pas_branchee_secret', MESSAGE_PAS_BRANCHEE);
    }
  }

  /** Signal borné à `delaiSignalMs` ; vrai s'il est passé. */
  async function envoyerSignal(espace, objet) {
    let minuteur;
    try {
      await Promise.race([
        Promise.resolve().then(() => signaler(espace, objet)),
        new Promise((_, rejeter) => { minuteur = setTimeout(() => rejeter(new Error('delai')), delaiSignalMs); }),
      ]);
      return true;
    } catch { return false; } finally { clearTimeout(minuteur); }
  }

  // ———————————————————— lectures

  const lireFamilles = (lire) => lire('familles_articles', { colonnes: [...COLONNES_FAMILLE], tri: ['nom_normalise', 'id'], limite: LIMITE_MAX }).then((r) => r.lignes);
  const lireArticle = async (lire, id) => (await lire('articles_vente', { colonnes: [...COLONNES_ARTICLE], filtres: [['id', `eq.${id}`]], tri: ['id'], limite: 1 })).lignes[0] ?? null;
  const lireFamille = async (lire, id) => (await lire('familles_articles', { colonnes: [...COLONNES_FAMILLE], filtres: [['id', `eq.${id}`]], tri: ['id'], limite: 1 })).lignes[0] ?? null;

  /** Lecture par lots (PR 3c-2) : `colonne` dans une liste de 1 000 ids au plus, LIMITE_MAX lignes par lecture, boucle par décalage. Jamais une lecture par id. */
  async function lireParLots(lire, table, colonne, ids, { colonnes, filtres = [], tri }) {
    const uniques = [...new Set(ids)].filter(estUuid);
    const lignes = [];
    for (let i = 0; i < uniques.length; i += LIMITE_MAX) {
      const lot = uniques.slice(i, i + LIMITE_MAX);
      for (let decalage = 0; ; decalage += LIMITE_MAX) {
        const r = await lire(table, { colonnes, filtres: [[colonne, `in.(${lot.join(',')})`], ...filtres], tri, limite: LIMITE_MAX, decalage });
        lignes.push(...r.lignes);
        if (r.lignes.length < LIMITE_MAX) break;
      }
    }
    return lignes;
  }
  /** Lignes ACTIVES de composition de ces ouvrages, triées par ouvrage, ordre, création. */
  const lireComposants = (lire, articleComposeIds) => lireParLots(lire, 'articles_vente_composants', 'article_compose_id', articleComposeIds,
    { colonnes: [...COLONNES_COMPOSANT], filtres: [['actif', 'is.true']], tri: ['article_compose_id', 'ordre', 'cree_le', 'id'] });
  const lireArticlesParIds = (lire, ids) => lireParLots(lire, 'articles_vente', 'id', ids, { colonnes: [...COLONNES_ARTICLE], tri: ['id'] });

  /**
   * Lignes d'articles → articles rendus. Pour les ouvrages de la liste : UNE lecture (par lots) de leurs composants, puis UNE des articles composants qui manquent
   * à la liste ; aucune requête de plus quand la liste n'a pas d'ouvrage. Rend aussi les calculs par id d'ouvrage.
   */
  async function rendreArticles(lire, lignes) {
    const r = margeDe(lire);
    const ouvrages = lignes.filter((l) => l.type === TYPE_COMPOSE);
    if (!ouvrages.length) return { articles: lignes.map((l) => articleRendu(l, null, r)), calculs: new Map() };
    const composants = await lireComposants(lire, ouvrages.map((o) => o.id));
    const connus = new Map(lignes.map((l) => [l.id, l]));
    for (const a of await lireArticlesParIds(lire, composants.map((c) => c.composant_id).filter((id) => !connus.has(id)))) connus.set(a.id, a);
    const parCompose = new Map();
    for (const c of composants) { if (!parCompose.has(c.article_compose_id)) parCompose.set(c.article_compose_id, []); parCompose.get(c.article_compose_id).push(c); }
    const calculs = new Map(ouvrages.map((o) => [o.id, calculerPrixCompose(o, parCompose.get(o.id) ?? [], connus, r)]));
    return { articles: lignes.map((l) => articleRendu(l, calculs.get(l.id) ?? null, r)), calculs };
  }
  const rendreArticle = async (lire, ligne) => (ligne.type === TYPE_COMPOSE ? (await rendreArticles(lire, [ligne])).articles[0] : articleRendu(ligne, null, margeDe(lire)));

  /** Réponse de lire_ouvrage (et des trois gestes) : l'article, ses composants (détail du calcul) et le calcul. `ouvrage` = la ligne lue (ou rendue par l'écriture). */
  async function reponseCompose(lire, ouvrage) {
    const { articles, calculs } = await rendreArticles(lire, [ouvrage]);
    const c = calculs.get(ouvrage.id);
    return { ok: true, article: articles[0], composants: c.composants, calcul: { prixAchat: c.prixAchat, prixVente: c.prixVente, margeBrute: c.margeBrute, tauxMarge: c.tauxMarge, alertes: c.alertes } };
  }
  /** Une famille ET ses sous-familles (identifiants), ou null sans famille demandée (familleId déjà contrôlé : uuid). */
  async function famillesVisees(lire, familleId) {
    if (vide(familleId)) return null;
    const enfants = (await lire('familles_articles', { colonnes: ['id'], filtres: [['parent_id', `eq.${familleId}`]], tri: ['id'] })).lignes.map((f) => f.id);
    return [familleId, ...enfants];
  }

  async function listerArticles(lire, d, ctx) {
    const filtres = [];
    const actif = d.actif === undefined ? true : d.actif;
    if (actif === true) filtres.push(['actif', 'is.true']);
    else if (actif === false) filtres.push(['actif', 'is.false']);
    else if (actif !== 'tous') return refus({ actif: 'Choisis actifs (true), désactivés (false) ou tous (« tous »).' });
    if (!vide(d.familleId)) {
      if (!estUuid(d.familleId)) return refus({ familleId: MESSAGE_FAMILLE_INTROUVABLE });
      filtres.push(['famille_id', `in.(${(await famillesVisees(lire, d.familleId)).join(',')})`]);
    }
    if (!vide(d.recherche)) {
      if (typeof d.recherche !== 'string' || d.recherche.length > LIMITE_RECHERCHE) return refus({ recherche: `La recherche fait ${LIMITE_RECHERCHE} caractères au plus.` });
      filtres.push(await filtreTexte(lire, 'articles_vente', 'libelle', espaces(d.recherche), motifContient, filtres));
    }
    const limite = d.limite === undefined ? LIMITE_ARTICLES_DEFAUT : d.limite;
    if (!Number.isInteger(limite) || limite < 1 || limite > LIMITE_ARTICLES) return refus({ limite: `La limite est un entier entre 1 et ${LIMITE_ARTICLES}.` });
    const decalage = d.decalage === undefined ? 0 : d.decalage;
    if (!Number.isInteger(decalage) || decalage < 0 || decalage > 1_000_000) return refus({ decalage: 'Le décalage est un entier positif.' });
    const r = await lire('articles_vente', { colonnes: [...COLONNES_ARTICLE], filtres, tri: ['libelle_normalise', 'id'], limite, decalage, compter: true });
    const prix = await resumesParArticle(lire, r.lignes);
    return { ok: true, articles: (await rendreArticles(lire, r.lignes)).articles.map((a) => ({ ...a, prixReel: prixReelDe(prix.get(a.id)) })), total: r.total, ...pourEcran(lire, ctx) };
  }

  // ———————————————————— prix d'achat réels (PR 5-2)

  /**
   * Résumés du prix réel d'une page d'articles : UNE lecture de v_prix_achat_article_vente (in.(…), 500 au plus), jamais une par article ; aucune lecture
   * pour une page vide ou sans article qui peut avoir un prix réel (texte, ouvrage). Rend Map(id → résumé rendu).
   */
  async function resumesParArticle(lire, lignes) {
    const ids = [...new Set(lignes.filter((l) => !SANS_PRIX_REEL.includes(l.type)).map((l) => l.id))];
    if (!ids.length) return new Map();
    const r = await lire('v_prix_achat_article_vente', { colonnes: [...COLONNES_PRIX_REEL], filtres: [['article_vente_id', `in.(${ids.join(',')})`]], tri: ['article_vente_id'], limite: ids.length });
    return new Map(r.lignes.map((l) => [l.article_vente_id, resumeRendu(l)]));
  }
  const lireLiensActifs = async (lire, articleId) => (await lire('articles_vente_references', {
    colonnes: [...COLONNES_LIEN], filtres: [['article_vente_id', `eq.${articleId}`], ['actif', 'is.true']], tri: ['id'], limite: LIMITE_MAX,
  })).lignes;
  /** Articles internes par id (actifs ou non ; ceux d'un autre espace sont invisibles : sécurité par ligne). */
  async function lireReferences(lire, ids) {
    const uniques = [...new Set(ids)];
    if (!uniques.length) return [];
    return (await lire('articles_reference', { colonnes: [...COLONNES_REFERENCE], filtres: [['id', `in.(${uniques.join(',')})`]], tri: ['id'], limite: LIMITE_MAX })).lignes;
  }
  /** Tout ce qu'affiche le bloc « Prix d'achat réels » d'un article lu (forme de lire_prix_reel, sans `ok`). */
  async function prixReelComplet(lire, a) {
    const liens = await lireLiensActifs(lire, a.id);
    const refs = new Map((await lireReferences(lire, liens.map((l) => l.article_reference_id))).map((x) => [x.id, x]));
    const lus = liens.map((l) => {
      const ref = refs.get(l.article_reference_id);
      return { referenceId: l.article_reference_id, nom: ref?.nom ?? '', uniteReference: ref?.unite_reference ?? null, referenceActive: ref?.actif === true, quantite: nombreOuNull(l.quantite_vente_par_reference), modifieLe: l.modifie_le };
    }).sort((x, y) => x.nom.localeCompare(y.nom, 'fr', { sensitivity: 'base' }) || x.referenceId.localeCompare(y.referenceId));
    const resume = liens.length ? (await resumesParArticle(lire, [a])).get(a.id) ?? null : null;
    const lignes = resume ? (await lire('v_prix_achat_article_vente_lignes', {
      colonnes: [...COLONNES_PRIX_LIGNE], filtres: [['article_vente_id', `eq.${a.id}`]], tri: ['date_prix.desc', 'ligne_id.desc'], limite: LIGNES_PRIX_MAX,
    })).lignes.map(ligneDePrixRendue) : [];
    return { article: { ...(await rendreArticle(lire, a)), prixReel: prixReelDe(resume) }, liens: lus, resume, lignes };
  }

  /**
   * Lier, changer la quantité, délier (une transaction chacun). Ordre FIXE : 1. lire l'article ; 2. lire ses liens actifs (et l'article interne visé) et CONTRÔLER,
   * sans rien écrire ; 3. verrouiller et dater l'article (mise à jour sans changement avec la garde `attendu` : la garde de concurrence, PREMIÈRE écriture) ;
   * 4. écrire le lien ; 5. relire. Après l'étape 3, tout refus est LEVÉ (RefusAnnule) : la transaction est annulée et l'article ne bouge pas.
   */
  async function gesteLien(lire, ecr, d, geste) {
    const a = await lireArticle(lire, d.articleId);
    if (!a) return refus({ general: MESSAGES_CONFLIT.articles_vente.introuvable }, 'introuvable');
    if (geste !== 'delier') { // on peut toujours retirer un lien
      if (a.type === TYPE_TEXTE) return refus({ general: MESSAGE_LIEN_TEXTE });
      if (a.type === TYPE_COMPOSE) return refus({ general: MESSAGE_LIEN_COMPOSE });
      if (a.actif === false) return refus({ general: MESSAGE_LIEN_ARTICLE_DESACTIVE });
    }
    const lien = (await lireLiensActifs(lire, a.id)).find((l) => l.article_reference_id === d.referenceId) ?? null;
    let quantite = null;
    if (geste === 'lier') {
      const ref = (await lireReferences(lire, [d.referenceId]))[0];
      if (!ref) return refus({ referenceId: MESSAGE_REFERENCE_INTROUVABLE });
      if (ref.actif !== true) return refus({ referenceId: MESSAGE_REFERENCE_INACTIVE });
      if (lien) return refus({ referenceId: MESSAGE_LIEN_DOUBLON });
    } else if (!lien) return refus({ referenceId: MESSAGE_LIEN_ABSENT });
    if (geste !== 'delier') {
      const q = lireQuantite(d.quantite, { defaut: geste === 'lier' ? 1 : null });
      if (q.erreur) return refus({ quantite: q.erreur });
      quantite = q.valeur;
    }
    const verrou = await modifierAvecGarde(lire, ecr, 'articles_vente', a.id, d.attendu, { type: a.type ?? null }, COLONNES_ARTICLE, 'article');
    if (!verrou.ok) return verrou; // rien n'est encore écrit
    if (geste === 'lier') {
      await ecr.inserer('articles_vente_references', { article_vente_id: a.id, article_reference_id: d.referenceId, quantite_vente_par_reference: quantite }, [...COLONNES_LIEN]);
    } else {
      const corps = geste === 'delier' ? { actif: false } : { quantite_vente_par_reference: quantite };
      const ecrit = await ecr.modifier('articles_vente_references', lien.id, lien.modifie_le, corps, [...COLONNES_LIEN]);
      if (!ecrit) throw new RefusAnnule(refus({ general: MESSAGES_CONFLIT.articles_vente.conflit }, 'conflit'));
    }
    const relu = await lireArticle(lire, a.id);
    return { ok: true, ...(await prixReelComplet(lire, relu)), ecrit: 'articles' };
  }

  // ———————————————————— articles

  /** Unité saisie → forme rangée de la base, contrôlée par sa liste ; `{ unite }` ou `{ erreur }`. */
  async function uniteDeLaBase(ecr, saisie) {
    const normalisee = await ecr.rpc('normaliser_unite_vente', { t: saisie });
    const unites = await ecr.rpc('liste_unites_vente', {});
    const liste = Array.isArray(unites) ? unites : [];
    if (!normalisee || !liste.includes(normalisee)) return { erreur: `L'unité « ${String(saisie).slice(0, 20)} » n'est pas dans la liste. Unités permises : ${liste.join(', ')}.` };
    return { unite: normalisee };
  }

  /** Contrôles sans la base (structure de la saisie d'un article). */
  function controlerSaisieArticle(saisie) {
    if (!objetSimple(saisie)) return { general: 'Les champs de l\'article manquent.' };
    const erreurs = clesRefusees(saisie, Object.keys(CHAMPS_ARTICLE_ECRIVABLES));
    if (Object.keys(erreurs).length) return erreurs;
    const url = 'urlSource' in saisie ? erreurUrlSource(saisie.urlSource) : null;
    if (url) erreurs.urlSource = url;
    if ('familleId' in saisie && !vide(saisie.familleId) && !estUuid(saisie.familleId)) erreurs.familleId = MESSAGE_FAMILLE_INTROUVABLE;
    return erreurs;
  }

  /** Premier ouvrage (libellé) qui a cet article comme composant actif, ou null. */
  async function composeQuiContient(lire, articleId) {
    const l = (await lire('articles_vente_composants', { colonnes: ['article_compose_id'], filtres: [['composant_id', `eq.${articleId}`], ['actif', 'is.true']], tri: ['cree_le', 'id'], limite: 1 })).lignes[0];
    if (!l) return null;
    return (await lireArticle(lire, l.article_compose_id))?.libelle ?? '';
  }

  /**
   * Validation complète d'une saisie (création : courant null ; modification : courant = la ligne lue) : type déduit de la famille par la colonne `type` de la base,
   * puis validerArticle (règles de l'écran), puis l'unité par la base. Rend `{ erreurs }` ou `{ ligne }` (colonnes de 014, textes vides → null).
   * Ouvrages (PR 3c-2), contrôlés ICI avant la moindre écriture : un ouvrage se crée sans prix d'achat et sans composant ; un ouvrage ne change pas de type ;
   * un article qui devient ouvrage perd son prix d'achat ; un composant actif d'un ouvrage ne devient ni ouvrage ni texte.
   */
  async function preparerArticle(ecr, familles, saisie, courant, lire) {
    const erreurs = {};
    const familleVisee = 'familleId' in saisie ? saisie.familleId : courant?.famille_id;
    const typeFamille = typeDeFamilleBase(familles, familleVisee);
    const s = { ...saisie };
    if (!courant && 'type' in s && vide(s.type)) delete s.type; // création : un type vide = pas de type (il se déduit de la famille)
    let typeTouche = 'type' in s;
    if ('type' in s && !vide(s.type)) {
      // PR 7a : un type est un CODE (type01…, compose, texte) ; un ancien type (« fourniture ») ou un mot inconnu est refusé avec la phrase de 0.1.0.
      if (!TYPES.includes(s.type)) return { erreurs: { type: messageTypeInconnu(s.type) } };
      if (typeFamille && s.type !== typeFamille) erreurs.type = MESSAGE_TYPE_FAMILLE;
    } else if ('type' in s) {
      if (typeFamille) erreurs.type = MESSAGE_TYPE_DEDUIT; // modification : on ne vide pas le type tant que la famille en porte un
      s.type = null;
    } else if ('familleId' in s && typeFamille) { s.type = typeFamille; typeTouche = true; }
    const typeFinal = typeTouche ? s.type : courant?.type ?? null;
    if (Object.keys(erreurs).length) return { erreurs };
    const changeDeType = Boolean(courant) && typeTouche && (typeFinal ?? null) !== (courant.type ?? null);
    // Un ouvrage reste un ouvrage (comme l'écran de Devis 0.1.0) : aucun composant n'est retiré en silence.
    if (changeDeType && courant.type === TYPE_COMPOSE) return { erreurs: { familleId: MESSAGE_COMPOSE_RESTE } };
    const regles = pourRegles(familles);
    // Règles de 0.1.0 dans son vocabulaire (« compose » → « ouvrage »…), puis le type rendu retraduit en code.
    const sPour01 = 'type' in s ? { ...s, type: s.type === null ? null : depuisBase(s.type) } : s;
    const { valeurs: v01, erreurs: e } = validerArticle(sPour01, { articles: [], courant: courant ? courantArticle(courant) : null, familles: regles });
    const valeurs = { ...v01, type: v01.type ? versBase(v01.type) : null };
    // Création : tout compte, sauf `composants` d'un ouvrage (il se crée vide : ses composants s'ajoutent ensuite, un par un) ;
    // modification : seuls les champs touchés bloquent (comme planMajArticle).
    if (!courant && valeurs.type === TYPE_COMPOSE) delete e.composants;
    const bloquantes = courant ? Object.fromEntries(Object.entries(e).filter(([k]) => k in s)) : e;
    if (Object.keys(bloquantes).length) return { erreurs: bloquantes };
    // Un composant actif d'un ouvrage ne devient ni ouvrage ni texte (refus avant d'écrire ; la base reste le filet).
    if (changeDeType && (typeFinal === TYPE_COMPOSE || typeFinal === TYPE_TEXTE)) {
      const libelle = await composeQuiContient(lire, courant.id);
      if (libelle !== null) return { erreurs: { familleId: typeFinal === TYPE_COMPOSE ? messageComposantDevientCompose(libelle) : messageComposantDevientTexte(libelle) } };
    }
    // Unité : normalisée et contrôlée par la base (message qui liste les unités permises). Une ligne de texte sans unité : pas d'appel.
    let unite = null;
    const uniteTouchee = !courant || 'unite' in s;
    if (uniteTouchee && !vide(valeurs.unite)) {
      const u = await uniteDeLaBase(ecr, valeurs.unite);
      if (u.erreur) return { erreurs: { unite: u.erreur } };
      unite = u.unite;
    } else if (uniteTouchee && valeurs.type !== TYPE_TEXTE) {
      return { erreurs: { unite: 'Choisis une unité (exemple : m², h, forfait).' } };
    }
    const tout = {
      libelle: valeurs.libelle, unite, prix_achat: valeurs.prixAchat, code: nullSiVide(valeurs.code), taux_tva: valeurs.tauxTva, type: valeurs.type, marge: valeurs.marge,
      reference: nullSiVide(valeurs.reference), marque: nullSiVide(valeurs.marque), famille_id: nullSiVide(valeurs.familleId), url_source: nullSiVide(s.urlSource),
    };
    if (!courant) return { ligne: tout, code: tout.code };
    // Modification : seulement les colonnes des champs touchés (et le type quand il suit la famille).
    const ligne = {};
    for (const k of Object.keys(s)) ligne[CHAMPS_ARTICLE_ECRIVABLES[k]] = tout[CHAMPS_ARTICLE_ECRIVABLES[k]];
    if (typeTouche) ligne.type = tout.type;
    if (changeDeType && typeFinal === TYPE_COMPOSE) ligne.prix_achat = null; // un ouvrage n'a pas de prix d'achat (contrainte articles_vente_compose_sans_prix_achat)
    return { ligne, code: 'code' in s ? tout.code : courant.code };
  }

  /**
   * Contrôles d'une modification d'article, SANS écrire (validation de 0.1.0, unités, gardes de l'assistant, liens actifs) : { p } ou { refus }.
   * Partagés par modifier_article et par l'aperçu de restaurer_article (limite 9 : un aperçu ne dit jamais « OK » pour une écriture qui sera refusée).
   */
  async function controlerModificationArticle(lire, ecr, courant, patch, ctx) {
    const familles = await lireFamilles(lire);
    const p = await preparerArticle(ecr, familles, patch, courant, lire);
    if (p.erreurs) return { refus: refus(p.erreurs) };
    // Fable (PR 3c-2) : un assistant ne transforme pas un article en ouvrage (sans retour, prix d'achat effacé) ; il peut modifier un ouvrage existant.
    if (estVoieAssistant(ctx.voie) && p.ligne.type === TYPE_COMPOSE && courant.type !== TYPE_COMPOSE) {
      return { refus: refus({ ['familleId' in patch ? 'familleId' : 'type']: MESSAGE_COMPOSE_ECRAN }) };
    }
    // PR 5-2 : un article qui a des liens actifs ne devient ni texte ni ouvrage (refus, rien n'est écrit). Aucune lecture de plus quand le type ne change pas.
    if ('type' in p.ligne && SANS_PRIX_REEL.includes(p.ligne.type) && p.ligne.type !== courant.type) {
      const lie = (await lire('articles_vente_references', { colonnes: ['id'], filtres: [['article_vente_id', `eq.${courant.id}`], ['actif', 'is.true']], tri: ['id'], limite: 1 })).lignes.length > 0;
      if (lie) return { refus: refus({ ['familleId' in patch ? 'familleId' : 'type']: MESSAGE_ARTICLE_LIE }) };
    }
    return { p };
  }

  /** Mise à jour d'une ligne avec la garde « modifié entre-temps » ; 0 ligne : relue → conflit ou introuvable. */
  async function modifierAvecGarde(lire, ecr, table, id, attendu, corps, colonnes, cle) {
    const ligne = await ecr.modifier(table, id, attendu, corps, [...colonnes]);
    if (ligne) return { ok: true, [cle]: table === 'articles_vente' ? await rendreArticle(lire, ligne) : versCamel(ligne), ecrit: table === 'articles_vente' ? 'articles' : 'familles' };
    const relue = table === 'articles_vente' ? await lireArticle(lire, id) : await lireFamille(lire, id);
    return relue ? refus({ general: MESSAGES_CONFLIT[table].conflit }, 'conflit') : refus({ general: MESSAGES_CONFLIT[table].introuvable }, 'introuvable');
  }

  // ———————————————————— familles

  function controlerTypeFamille(type, parentId) {
    if (vide(type)) return null;
    if (!vide(parentId)) return 'Le type se pose seulement au premier niveau : une sous-famille prend celui de sa famille.';
    if (!TYPES.includes(type)) return `Le type « ${String(type).slice(0, 30)} » n'existe pas. Choisis parmi : ${TYPES.join(', ')}.`;
    return null;
  }

  // ———————————————————— actions

  /** Contrôles de la demande sans la base. Rend un refus ({ ok: false, … }) ou null. */
  function controlerDemande(action, d) {
    const erreurs = clesRefusees(Object.fromEntries(Object.entries(d).filter(([k]) => k !== 'action')), CLES_DEMANDE[action]);
    if (Object.keys(erreurs).length) return refus(erreurs);
    if (action === 'rechercher_articles' || action === 'interpreter_phrase') {
      const phrase = action === 'interpreter_phrase';
      const cle = phrase ? 'phrase' : 'texte';
      const max = phrase ? PHRASE_MAX : TEXTE_MAX;
      const t = typeof d[cle] === 'string' ? espaces(d[cle]) : '';
      if (!t || t.length > max) return refus({ [cle]: phrase ? `Donne la phrase, de 1 à ${max} caractères.` : `Donne le texte à chercher, de 1 à ${max} caractères.` });
      if (!vide(d.familleId) && !estUuid(d.familleId)) return refus({ familleId: MESSAGE_FAMILLE_INTROUVABLE });
      if (!vide(d.type) && !TYPES.includes(d.type)) return refus({ type: `Le type « ${String(d.type).slice(0, 30)} » n'existe pas. Choisis parmi : ${TYPES.join(', ')}.` });
      const plafond = phrase ? LIMITE_PHRASE : LIMITE_RECHERCHE_ARTICLES;
      if (d.limite !== undefined && (!Number.isInteger(d.limite) || d.limite < 1 || d.limite > plafond)) return refus({ limite: `La limite est un entier entre 1 et ${plafond}.` });
      return null;
    }
    const avecId = ['lire_article', 'modifier_article', 'activer_article', 'renommer_famille', 'activer_famille', 'lire_prix_reel', 'lire_ouvrage'].includes(action);
    if (['lier_reference', 'modifier_lien', 'delier_reference'].includes(action)) {
      if (!estUuid(d.articleId)) return refus({ general: MESSAGES_CONFLIT.articles_vente.introuvable }, 'introuvable');
      if (!estUuid(d.referenceId)) return refus({ referenceId: MESSAGE_REFERENCE_INTROUVABLE });
      if (!borneAttendu(d.attendu)) return refus({ attendu: MESSAGE_ATTENDU });
    }
    const deFamille = action.endsWith('_famille');
    if (avecId && !estUuid(d.id)) return refus({ general: deFamille ? MESSAGES_CONFLIT.familles_articles.introuvable : MESSAGES_CONFLIT.articles_vente.introuvable }, 'introuvable');
    if (ACTIONS_COMPOSITION.includes(action)) {
      if (!estUuid(d.articleComposeId)) return refus({ general: MESSAGES_CONFLIT.articles_vente.introuvable }, 'introuvable');
      if (!estUuid(d.composantId)) return refus({ composantId: MESSAGE_COMPOSANT_INCONNU });
    }
    if (['modifier_article', 'activer_article', 'renommer_famille', 'activer_famille', ...ACTIONS_COMPOSITION].includes(action) && !borneAttendu(d.attendu)) return refus({ attendu: MESSAGE_ATTENDU });
    if (['activer_article', 'activer_famille'].includes(action) && typeof d.actif !== 'boolean') return refus({ actif: 'Dis s\'il faut activer (true) ou désactiver (false).' });
    if (action === 'creer_article') { const e = controlerSaisieArticle(d.article); if (Object.keys(e).length) return refus(e); }
    if (action === 'modifier_article') {
      if (!objetSimple(d.patch) || !Object.keys(d.patch).length) return refus({ general: 'Rien à modifier.' });
      const e = controlerSaisieArticle(d.patch);
      if (Object.keys(e).length) return refus(e);
    }
    if (action === 'restaurer_article') {
      const id = typeof d.journalId === 'number' && Number.isSafeInteger(d.journalId) && d.journalId > 0 ? String(d.journalId) : d.journalId;
      if (typeof id !== 'string' || !/^[1-9]\d{0,18}$/.test(id)) return refus({ journalId: MESSAGE_JOURNAL_INTROUVABLE }, 'introuvable');
      d.journalId = id;
      for (const k of ['apercu', 'forcer']) if (d[k] !== undefined && typeof d[k] !== 'boolean') return refus({ [k]: `${k} vaut true ou false.` });
    }
    if (action === 'creer_famille') {
      if (!vide(d.parentId) && !estUuid(d.parentId)) return refus({ parentId: MESSAGE_PARENT_INTROUVABLE });
      const t = controlerTypeFamille(d.type, d.parentId);
      if (t) return refus({ type: t });
    }
    return null;
  }

  const ACTIONS = {
    lister_articles: (lire, ecr, d, ctx) => listerArticles(lire, d, ctx),
    async lire_article(lire, ecr, d, ctx) {
      const a = await lireArticle(lire, d.id);
      if (!a) return refus({ general: MESSAGES_CONFLIT.articles_vente.introuvable }, 'introuvable');
      const prix = await resumesParArticle(lire, [a]);
      return { ok: true, article: { ...(await rendreArticle(lire, a)), prixReel: prixReelDe(prix.get(a.id)) }, ...pourEcran(lire, ctx) };
    },
    async creer_article(lire, ecr, d, ctx) {
      const familles = await lireFamilles(lire);
      const p = await preparerArticle(ecr, familles, d.article, null, lire);
      if (p.erreurs) return refus(p.erreurs);
      if (estVoieAssistant(ctx.voie) && p.ligne.type === TYPE_COMPOSE) return refus({ ['familleId' in d.article ? 'familleId' : 'type']: MESSAGE_COMPOSE_ECRAN });
      ctx.code = p.code;
      const ligne = await ecr.inserer('articles_vente', p.ligne, [...COLONNES_ARTICLE]);
      return { ok: true, article: articleRendu(ligne, null, margeDe(lire)), ecrit: 'articles' }; // un ouvrage neuf n'a encore aucun composant : pas de lecture
    },
    async modifier_article(lire, ecr, d, ctx) {
      const courant = await lireArticle(lire, d.id);
      if (!courant) return refus({ general: MESSAGES_CONFLIT.articles_vente.introuvable }, 'introuvable');
      const c = await controlerModificationArticle(lire, ecr, courant, d.patch, ctx);
      if (c.refus) return c.refus;
      ctx.code = c.p.code;
      return modifierAvecGarde(lire, ecr, 'articles_vente', d.id, d.attendu, c.p.ligne, COLONNES_ARTICLE, 'article');
    },
    async activer_article(lire, ecr, d, ctx) {
      const courant = await lireArticle(lire, d.id);
      if (!courant) return refus({ general: MESSAGES_CONFLIT.articles_vente.introuvable }, 'introuvable');
      ctx.code = courant.code; // réactiver un article dont le code a été repris : le message cite SON code
      return modifierAvecGarde(lire, ecr, 'articles_vente', d.id, d.attendu, { actif: d.actif }, COLONNES_ARTICLE, 'article');
    },
    async lister_familles(lire) {
      return { ok: true, familles: (await lireFamilles(lire)).map(versCamel) };
    },
    async creer_famille(lire, ecr, d) {
      const familles = await lireFamilles(lire);
      const parentId = vide(d.parentId) ? null : d.parentId;
      if (parentId) {
        const parent = familles.find((f) => f.id === parentId);
        if (!parent) return refus({ parentId: MESSAGE_PARENT_INTROUVABLE });
        if (parent.parent_id) return refus({ parentId: MESSAGE_DEUX_NIVEAUX });
        if (parent.actif === false) return refus({ parentId: `Réactive d'abord « ${parent.nom} ».` });
      }
      const erreur = erreursFamille(d.nom, pourRegles(familles), { parentId: parentId ?? '' });
      if (erreur) return refus({ nom: erreur });
      const ligne = await ecr.inserer('familles_articles', { nom: espaces(d.nom), parent_id: parentId, type: vide(d.type) ? null : d.type }, [...COLONNES_FAMILLE]);
      return { ok: true, famille: versCamel(ligne), ecrit: 'familles' };
    },
    async renommer_famille(lire, ecr, d) {
      const familles = await lireFamilles(lire);
      const f = familles.find((x) => x.id === d.id);
      if (!f) return refus({ general: MESSAGES_CONFLIT.familles_articles.introuvable }, 'introuvable');
      const erreur = erreursFamille(d.nom, pourRegles(familles), { sauf: d.id, parentId: f.parent_id ?? '' });
      if (erreur) return refus({ nom: erreur });
      return modifierAvecGarde(lire, ecr, 'familles_articles', d.id, d.attendu, { nom: espaces(d.nom) }, COLONNES_FAMILLE, 'famille');
    },
    async activer_famille(lire, ecr, d) {
      const familles = await lireFamilles(lire);
      const f = familles.find((x) => x.id === d.id);
      if (!f) return refus({ general: MESSAGES_CONFLIT.familles_articles.introuvable }, 'introuvable');
      // Il reste toujours au moins une famille de premier niveau active (même règle que l'écran : planDesactiverFamille).
      if (d.actif === false && !f.parent_id && f.actif !== false && !familles.some((x) => x.id !== f.id && !x.parent_id && x.actif !== false)) return refus({ general: ERREUR_DERNIERE_FAMILLE });
      return modifierAvecGarde(lire, ecr, 'familles_articles', d.id, d.attendu, { actif: d.actif }, COLONNES_FAMILLE, 'famille');
    },
    async lister_unites(lire, ecr) {
      const u = await ecr.rpc('liste_unites_vente', {});
      return { ok: true, unites: Array.isArray(u) ? u : [] };
    },
    /**
     * Les familles de départ (celles de Devis 0.1.0, FAMILLES_PAR_DEFAUT, jamais recopiées à la main) : 7 familles de premier niveau avec leur type, puis leurs 35 sous-familles,
     * `cle_depart` = l'identifiant de départ (« famille-1 », « famille-1-2 »), dans UNE transaction. Seulement dans un catalogue SANS aucune famille (active ou non) ;
     * deux appels simultanés : le second tombe sur un index unique de 014 (le nom, contrôlé en premier, ou cle_depart) → « déjà posées » (traduire, ctx.depart).
     * `cle_depart` n'est écrivable QUE par cette action (pas dans CHAMPS_FAMILLE_ECRIVABLES).
     */
    async poser_familles_depart(lire, ecr, d, ctx) {
      if ((await lireFamilles(lire)).length) return refus({ general: MESSAGE_DEPART_NON_VIDE });
      ctx.depart = true;
      const uuids = new Map();
      for (const f of FAMILLES_PAR_DEFAUT.filter((x) => !x.parentId)) {
        const l = await ecr.inserer('familles_articles', { nom: f.nom, parent_id: null, type: versBase(typeDeFamille(FAMILLES_PAR_DEFAUT, f.id)), cle_depart: f.id }, [...COLONNES_FAMILLE]);
        uuids.set(f.id, l.id);
      }
      for (const f of FAMILLES_PAR_DEFAUT.filter((x) => x.parentId)) {
        await ecr.inserer('familles_articles', { nom: f.nom, parent_id: uuids.get(f.parentId), type: null, cle_depart: f.id }, [...COLONNES_FAMILLE]);
      }
      return { ok: true, familles: (await lireFamilles(lire)).map(versCamel), ecrit: 'familles' };
    },
    /** Un ouvrage, ses composants actifs (détail du calcul) et son calcul. `article.modifieLe` = l'« attendu » du geste suivant. */
    async lire_ouvrage(lire, ecr, d) {
      const a = await lireArticle(lire, d.id);
      if (!a) return refus({ general: MESSAGES_CONFLIT.articles_vente.introuvable }, 'introuvable');
      if (a.type !== TYPE_COMPOSE) return refus({ general: MESSAGE_PAS_COMPOSE }, 'introuvable');
      return reponseCompose(lire, a);
    },
    ajouter_composant: (lire, ecr, d, ctx) => composer(lire, ecr, d, ctx, 'ajouter'),
    modifier_composant: (lire, ecr, d, ctx) => composer(lire, ecr, d, ctx, 'modifier'),
    retirer_composant: (lire, ecr, d, ctx) => composer(lire, ecr, d, ctx, 'retirer'),
    /** Recherche approchée (pg_trgm, sinon par mots) des articles ACTIFS : même forme que lister_articles (prixVente et margeAppliquee du service), plus `ressemblance`. */
    async rechercher_articles(lire, ecr, d, ctx, chercher) {
      const familles = await famillesVisees(lire, d.familleId);
      const r = await chercher({ texte: espaces(d.texte), familles, type: vide(d.type) ? null : d.type, limite: d.limite ?? LIMITE_RECHERCHE_ARTICLES_DEFAUT });
      // Un ouvrage : prix calculé par ses composants (PR 3c-2, rendreArticles) ; aucune lecture de plus sans ouvrage dans les résultats.
      const { articles } = await rendreArticles(lire, r.lignes.map(({ ressemblance: _r, ...ligne }) => ligne));
      return { ok: true, articles: articles.map((a, i) => ({ ...a, ressemblance: r.lignes[i].ressemblance })), methode: r.methode };
    },
    /**
     * « 3 prises doubles » → quantité + article : le moteur de Devis 0.1.0 (analyserPhrase, interpreter de functions/partage/devis-vocabulaire.js, gardé tel quel),
     * nourri par un LOT pré-trié (rechercher_articles interne, LOT_PRETRI articles) et les familles de la base. Pas de dictionnaire avant la PR 11 : `regles: []`.
     * ANTI-PIÈGE pour la PR 11 (étude 4.2) : le lot passé au moteur = pré-tri + TOUS les articles visés par les règles actives du dictionnaire (sinon une règle
     * apprise ne retrouve pas son article quand le pré-tri ne le ramène pas).
     * Le prix des candidats est celui du SERVICE (prixDeVente : prix forcé, sinon achat et marge), jamais celui du moteur (il ignore le prix forcé).
     * Réponse en liste blanche : jamais de prix d'achat, de marge, de regleId ni d'article brut. `limite` s'applique APRÈS le moteur (règle de 0.1.0, coeur/lecture.js).
     */
    async interpreter_phrase(lire, ecr, d, ctx, chercher) {
      const phrase = espaces(d.phrase);
      const a = analyserPhrase(phrase);
      const texte = espaces(`${a.cle} ${a.nombreFin ?? ''}`); // « disjoncteur 32 » : le moteur peut remettre le nombre de fin dans la clé
      let lot = [];
      let familles = [];
      let methode = null;
      if (texte) {
        const r = await chercher({ texte, familles: await famillesVisees(lire, d.familleId), type: vide(d.type) ? null : d.type, limite: LOT_PRETRI });
        lot = r.lignes;
        methode = r.methode;
        familles = pourRegles(await lireFamilles(lire));
      }
      const articles = lot.map((l) => ({
        id: l.id, libelle: l.libelle, code: l.code ?? '', reference: l.reference ?? '', unite: l.unite ?? '', prixAchat: nombreOuNull(l.prix_achat), marge: nombreOuNull(l.marge),
        type: depuisBase(l.type), familleId: l.famille_id ?? '', actif: true,
      }));
      const r = interpreter(phrase, { regles: [], articles, familles, reglages: margeDe(lire) ?? undefined });
      const parId = new Map(lot.map((l) => [l.id, l]));
      // Jamais moins de candidats que d'articles cités par la question ; une question de précision ou de famille ne cite aucun article (coeur/lecture.js, Devis 0.1.0).
      const precision = r.etape === 'precision' || r.etape === 'famille';
      const cites = r.decision === 'proposer' && !precision ? Math.min(SEUILS.maxChoixQuestion, r.candidats.filter((c) => c.score >= SEUILS.proposer).length) : 0;
      const candidats = (precision ? [] : r.candidats).slice(0, Math.max(d.limite ?? LIMITE_PHRASE_DEFAUT, cites))
        .map(({ articleId, libelle, unite, score, pourquoi }) => ({ articleId, libelle, unite, prixVenteHT: prixDeVente(parId.get(articleId), margeDe(lire)).prixVente, score, pourquoi }));
      return {
        ok: true, cle: r.cle, quantite: r.quantite, prixVente: r.prixVente, quantiteIncertaine: r.quantiteIncertaine, prixIncertain: r.prixIncertain,
        decision: r.decision, etape: r.etape, question: r.question, autres: r.autres, precision: r.precision, choixFamilles: r.choixFamilles,
        candidats, dictionnaire: 'absent', methode,
      };
    },

    // ———— prix d'achat réels (PR 5-2) : une porte par action ; l'écran et les outils MCP de la PR 5-3 appellent ces actions, sans recopier la règle.

    /** Les articles internes ACTIFS de l'espace, pour choisir (aucun prix ici). */
    async lister_references(lire, ecr, d) {
      const filtres = [['actif', 'is.true']];
      if (!vide(d.recherche)) {
        if (typeof d.recherche !== 'string' || d.recherche.length > LIMITE_RECHERCHE) return refus({ recherche: `La recherche fait ${LIMITE_RECHERCHE} caractères au plus.` });
        filtres.push(await filtreTexte(lire, 'articles_reference', 'nom', espaces(d.recherche), motifContient, filtres));
      }
      const limite = d.limite === undefined ? LIMITE_REFERENCES_DEFAUT : d.limite;
      if (!Number.isInteger(limite) || limite < 1 || limite > LIMITE_REFERENCES) return refus({ limite: `La limite est un entier entre 1 et ${LIMITE_REFERENCES}.` });
      const r = await lire('articles_reference', { colonnes: [...COLONNES_REFERENCE], filtres, tri: ['nom_normalise', 'id'], limite });
      return { ok: true, references: r.lignes.map((x) => ({ id: x.id, nom: x.nom, uniteReference: x.unite_reference ?? null, actif: x.actif === true })) };
    },
    async lire_prix_reel(lire, ecr, d) {
      const a = await lireArticle(lire, d.id);
      return a ? { ok: true, ...(await prixReelComplet(lire, a)) } : refus({ general: MESSAGES_CONFLIT.articles_vente.introuvable }, 'introuvable');
    },
    lier_reference: (lire, ecr, d) => gesteLien(lire, ecr, d, 'lier'),
    modifier_lien: (lire, ecr, d) => gesteLien(lire, ecr, d, 'modifier'),
    delier_reference: (lire, ecr, d) => gesteLien(lire, ecr, d, 'delier'),
    /**
     * Les liens actifs, par pages (export « Sauvegarde du catalogue ») : une lecture des liens, puis TROIS lectures in.(…) par page (articles, articles internes,
     * résumés). Aucun identifiant dans la réponse.
     */
    async lister_liens(lire, ecr, d) {
      const limite = d.limite === undefined ? LIMITE_LIENS : d.limite;
      if (!Number.isInteger(limite) || limite < 1 || limite > LIMITE_LIENS) return refus({ limite: `La limite est un entier entre 1 et ${LIMITE_LIENS}.` });
      const decalage = d.decalage === undefined ? 0 : d.decalage;
      if (!Number.isInteger(decalage) || decalage < 0 || decalage > 1_000_000) return refus({ decalage: 'Le décalage est un entier positif.' });
      const r = await lire('articles_vente_references', { colonnes: [...COLONNES_LIEN], filtres: [['actif', 'is.true']], tri: ['article_vente_id', 'id'], limite, decalage, compter: true });
      if (!r.lignes.length) return { ok: true, liens: [], total: r.total };
      const idsArticles = [...new Set(r.lignes.map((l) => l.article_vente_id))];
      const articles = new Map((await lire('articles_vente', { colonnes: ['id', 'libelle', 'code'], filtres: [['id', `in.(${idsArticles.join(',')})`]], tri: ['id'], limite: LIMITE_MAX })).lignes.map((a) => [a.id, a]));
      const refs = new Map((await lireReferences(lire, r.lignes.map((l) => l.article_reference_id))).map((x) => [x.id, x]));
      const resumes = new Map((await lire('v_prix_achat_article_vente', { colonnes: ['article_vente_id', 'dernier_prix', 'derniere_date'], filtres: [['article_vente_id', `in.(${idsArticles.join(',')})`]], tri: ['article_vente_id'], limite: LIMITE_MAX })).lignes.map((x) => [x.article_vente_id, x]));
      const liens = r.lignes.map((l) => {
        const a = articles.get(l.article_vente_id);
        const ref = refs.get(l.article_reference_id);
        const res = resumes.get(l.article_vente_id);
        return { article: a?.libelle ?? '', codeArticle: a?.code ?? '', articleInterne: ref?.nom ?? '', uniteReference: ref?.unite_reference ?? '', quantite: nombreOuNull(l.quantite_vente_par_reference),
          dernierPrix: centimeOuNull(res?.dernier_prix), derniereDate: res?.derniere_date ?? null };
      });
      return { ok: true, liens, total: r.total };
    },
    lire_journal_catalogue: (lire, ecr, d) => lireJournalCatalogue(lire, d),
    restaurer_article: (lire, ecr, d, ctx) => restaurerArticle(lire, ecr, d, ctx),
  };

  // ———————————————————— journal du catalogue (limite 9 du mode SQL, 30/11/2026)

  /**
   * Une page du journal du catalogue, de la plus récente à la plus ancienne (tri par `quand` puis `id`). Seulement les quatre tables du catalogue
   * (filtre dans la requête ET contrôle de chaque ligne rendue) ; l'espace vient du secret (sécurité par ligne), jamais de la demande.
   * Une écriture (un appel à la porte = une transaction = un même `quand`) n'est JAMAIS coupée entre deux pages : la dernière milliseconde de la page est relue
   * en entier, et la page suivante commence avant elle (`avant` = cette milliseconde, ISO). `articleId` : seulement les lignes de la fiche de cet article.
   */
  async function lireJournalCatalogue(lire, d) {
    const limite = d.limite === undefined ? LIMITE_JOURNAL_DEFAUT : d.limite;
    if (!Number.isInteger(limite) || limite < 1 || limite > LIMITE_JOURNAL) return refus({ limite: `La limite est un entier entre 1 et ${LIMITE_JOURNAL}.` });
    if (d.avant !== undefined && d.avant !== null && !borneAttendu(d.avant)) return refus({ avant: 'Le curseur « avant » est la date rendue par la page précédente.' });
    if (!vide(d.articleId) && !estUuid(d.articleId)) return refus({ articleId: MESSAGES_CONFLIT.articles_vente.introuvable });
    const base = vide(d.articleId)
      ? [['table_nom', `in.(${TABLES_JOURNAL_CATALOGUE.join(',')})`]]
      : [['table_nom', 'eq.articles_vente'], ['enregistrement_id', `eq.${d.articleId}`]];
    const filtres = d.avant ? [...base, ['quand', `lt.${d.avant}`]] : base;
    const tri = ['quand.desc', 'id.desc'];
    const page = (await lire('journal_modifications', { colonnes: [...COLONNES_JOURNAL], filtres, tri, limite })).lignes;
    let lignes = page;
    let suivant = null;
    if (page.length === limite) {
      // Page pleine : la dernière milliseconde est relue en entier (une écriture n'est jamais coupée), la page suivante commencera avant elle.
      suivant = isoMs(page.at(-1).quand);
      const borne = borneAttendu(suivant);
      if (!suivant || !borne) throw new ErreurDevisBase('base', MESSAGE_SOUCI);
      // Relue par lots de LIMITE_MAX (boucle par décalage, comme lireParLots) : une transaction en masse (migration) peut écrire plus de 1 000 lignes dans la même milliseconde.
      const derniere = [];
      for (let decalage = 0; ; decalage += LIMITE_MAX) {
        const r = await lire('journal_modifications', { colonnes: [...COLONNES_JOURNAL], filtres: [...base, ['quand', `gte.${suivant}`], ['quand', `lt.${borne}`]], tri, limite: LIMITE_MAX, decalage });
        derniere.push(...r.lignes);
        if (r.lignes.length < LIMITE_MAX) break;
      }
      lignes = [...page.filter((l) => isoMs(l.quand) !== suivant), ...derniere];
    }
    return { ok: true, lignes: lignes.map(ligneJournalRendue).filter(Boolean), fini: suivant === null, avant: suivant };
  }

  /**
   * Remet une fiche d'article dans son état d'AVANT une ligne du journal (`journalId`). Aperçu par défaut (rien n'est écrit, transaction en lecture seule) ;
   * `apercu: false` écrit. Même règle que restaurer_depuis_audit (coeur/restaurer.js) : un article qui a changé depuis l'opération n'est pas touché (`conflit`),
   * sauf avec `forcer` (même pouvoir que modifier_article). Seule une fiche d'articles_vente ; jamais une création (on désactive), ni le prix de vente forcé
   * (porte manquante), ni la composition. Écrit par le MÊME chemin que modifier_article puis activer_article (validation de 0.1.0, garde « modifié entre-temps »,
   * gardes de l'assistant), dans UNE transaction : si la seconde écriture est refusée, la première est annulée. La restauration laisse sa propre ligne de journal.
   */
  async function restaurerArticle(lire, ecr, d, ctx) {
    const l = (await lire('journal_modifications', { colonnes: [...COLONNES_JOURNAL], filtres: [['id', `eq.${d.journalId}`]], tri: ['id'], limite: 1 })).lignes[0];
    if (!l) return refus({ general: MESSAGE_JOURNAL_INTROUVABLE }, 'introuvable');
    if (l.table_nom !== 'articles_vente') return refus({ general: MESSAGE_RESTAURER_TABLE });
    if (l.action === 'insert') return refus({ general: MESSAGE_RESTAURER_CREATION });
    if (!objetSimple(l.avant)) return refus({ general: MESSAGE_RESTAURER_SANS_AVANT });
    const courant = estUuid(l.enregistrement_id) ? await lireArticle(lire, l.enregistrement_id) : null;
    if (!courant) return refus({ general: MESSAGES_CONFLIT.articles_vente.introuvable }, 'introuvable');
    const actuel = etatPourRestaurer(courant);
    const avant = etatPourRestaurer(l.avant);
    const apres = etatPourRestaurer(objetSimple(l.apres) ? l.apres : {});
    if (memesEtats(actuel, avant)) return refus({ general: MESSAGE_RESTAURER_DEJA }, 'deja');
    const change = !memesEtats(actuel, apres);
    if (change && d.forcer !== true) return refus({ general: MESSAGE_RESTAURER_CONFLIT }, 'conflit');
    if (actuel.prix_vente_force !== avant.prix_vente_force) return refus({ general: MESSAGE_RESTAURER_PRIX_FORCE });
    const patch = {};
    for (const [cle, col] of Object.entries(CHAMPS_ARTICLE_ECRIVABLES)) if (actuel[col] !== avant[col]) patch[cle] = avant[col];
    const actif = actuel.actif !== avant.actif ? { actif: avant.actif } : {};
    const resume = { journalId: String(l.id), articleId: courant.id, patch, ...actif, forcer: change };
    if (d.apercu !== false) {
      // L'aperçu passe les MÊMES contrôles que l'écriture (lecture seule) : il ne dit jamais « OK » pour une restauration qui sera refusée.
      if (Object.keys(patch).length) {
        const e = controlerSaisieArticle(patch);
        if (Object.keys(e).length) return refus(e);
        const c = await controlerModificationArticle(lire, ecr, courant, patch, ctx);
        if (c.refus) return c.refus;
      }
      return { ok: true, apercu: true, ...resume };
    }
    let attendu = isoMs(courant.modifie_le);
    let rendu = null;
    if (Object.keys(patch).length) {
      const e = controlerSaisieArticle(patch);
      if (Object.keys(e).length) return refus(e);
      const r = await ACTIONS.modifier_article(lire, ecr, { id: courant.id, patch, attendu }, ctx);
      if (!r.ok) return r; // rien n'est encore écrit
      rendu = r.article;
      attendu = isoMs(r.article?.modifieLe);
    }
    if ('actif' in actif) {
      const r = await ACTIONS.activer_article(lire, ecr, { id: courant.id, actif: actif.actif, attendu }, ctx);
      if (!r.ok) { if (rendu) throw new RefusAnnule(r); return r; } // la première écriture est annulée avec la transaction
      rendu = r.article;
    }
    return { ok: true, apercu: false, ...resume, article: rendu, ecrit: 'articles' };
  }

  /** Quantité saisie (nombre, ou texte français « 2,5 ») : `{ quantite }` ou `{ erreur }` (phrases d'erreursOuvrage de 0.1.0 ; trop grande : mot proposé). */
  function lireQuantiteComposant(brute, composantId, libelle) {
    const n = lireNombre(brute);
    if (n !== null && n > QUANTITE_MAX) return { erreur: MESSAGE_QUANTITE_TROP_GRANDE };
    const e = erreursOuvrage({ composants: [{ articleId: composantId, quantite: n }] }, { [composantId]: { libelle, actif: true } });
    return e.length ? { erreur: e[0] } : { quantite: n };
  }

  /**
   * Les trois gestes de composition, dans un ordre FIXE (une transaction chacun) :
   *  1. lire l'ouvrage (introuvable, pas un ouvrage, désactivé : refus) ;
   *  2. lire ses lignes actives et l'article composant, puis CONTRÔLER. Aucune écriture jusque-là : un refus ne laisse rien dans la base ;
   *  3. verrouiller et dater l'ouvrage : une mise à jour SANS changement (`type` = 'compose', relu à l'étape 1) avec la garde « modifié entre-temps ».
   *     Elle prend le verrou de la ligne et avance `modifie_le` (déclencheur du socle), sans ligne de journal. C'est la garde de concurrence et la PREMIÈRE écriture
   *     (porte-requetes.js n'offre pas `for update` : décision prise seul, PR 3c-2). 0 ligne : conflit ou introuvable, rien n'est écrit ;
   *  4. écrire la ligne du composant (insertion, ou modification par son id et sa date ; jamais de suppression). Après l'étape 3, tout refus est LEVÉ (RefusAnnule) ;
   *  5. relire et rendre la forme de lire_ouvrage, avec le NOUVEL `article.modifieLe`, et un signal « articles ».
   */
  async function composer(lire, ecr, d, ctx, geste) {
    const ouvrage = await lireArticle(lire, d.articleComposeId);
    if (!ouvrage) return refus({ general: MESSAGES_CONFLIT.articles_vente.introuvable }, 'introuvable');
    if (ouvrage.type !== TYPE_COMPOSE) return refus({ general: MESSAGE_PAS_COMPOSE });
    if (ouvrage.actif === false) return refus({ general: MESSAGE_COMPOSE_DESACTIVE });
    const lignes = await lireComposants(lire, [ouvrage.id]);
    const ligne = lignes.find((l) => l.composant_id === d.composantId) ?? null;
    const composant = await lireArticle(lire, d.composantId);
    ctx.libelleComposant = composant?.libelle ?? '';
    const erreurs = {};
    let quantite = null;
    if (geste === 'ajouter') {
      const articles = composant ? { [composant.id]: pourCalcul(composant) } : {};
      const seul = erreursOuvrage({ id: ouvrage.id, composants: [{ articleId: d.composantId, quantite: 1 }] }, articles);
      if (seul.length) erreurs.composantId = seul[0];
      else if (ligne) erreurs.composantId = erreursOuvrage({ id: ouvrage.id, composants: [{ articleId: d.composantId, quantite: 1 }, { articleId: d.composantId, quantite: 1 }] }, articles).find((m) => !seul.includes(m));
      else if (lignes.length >= MAX_COMPOSANTS) erreurs.composantId = MESSAGE_PLAFOND_COMPOSANTS;
    } else if (!ligne) erreurs.composantId = MESSAGE_COMPOSANT_ABSENT;
    if (geste !== 'retirer' && !erreurs.composantId) {
      const q = lireQuantiteComposant(d.quantite, d.composantId, composant?.libelle ?? '');
      if (q.erreur) erreurs.quantite = q.erreur;
      else quantite = q.quantite;
    }
    if (Object.keys(erreurs).length) return refus(erreurs);
    // 3. verrou daté de l'ouvrage (première écriture).
    const verrou = await ecr.modifier('articles_vente', ouvrage.id, d.attendu, { type: TYPE_COMPOSE }, [...COLONNES_ARTICLE]);
    if (!verrou) {
      const relue = await lireArticle(lire, ouvrage.id);
      return relue ? refus({ general: MESSAGES_CONFLIT.articles_vente.conflit }, 'conflit') : refus({ general: MESSAGES_CONFLIT.articles_vente.introuvable }, 'introuvable');
    }
    // 4. la ligne du composant ; plus aucun `return refus` à partir d'ici.
    if (geste === 'ajouter') {
      const ordre = Math.min(lignes.reduce((m, l) => Math.max(m, Number(l.ordre) || 0), 0) + 1, ORDRE_MAX);
      await ecr.inserer('articles_vente_composants', { article_compose_id: ouvrage.id, composant_id: d.composantId, quantite, ordre }, [...COLONNES_COMPOSANT]);
    } else {
      const corps = geste === 'modifier' ? { quantite } : { actif: false };
      const date = ligne.modifie_le instanceof Date ? ligne.modifie_le.toISOString() : ligne.modifie_le;
      const ecrite = await ecr.modifier('articles_vente_composants', ligne.id, date, corps, [...COLONNES_COMPOSANT]);
      if (!ecrite) throw new RefusAnnule(refus({ general: MESSAGES_CONFLIT.articles_vente.conflit }, 'conflit'));
    }
    // 5. relecture (le verrou rend la ligne de l'ouvrage avec son nouveau modifie_le).
    return { ...(await reponseCompose(lire, verrou)), ecrit: 'articles' };
  }

  /** Erreur levée dans la transaction (déjà annulée) → réponse { ok: false } ou ErreurDevisBase. Jamais le texte de `pg`. `ctx.code` : le code de l'article de la demande. */
  function traduire(e, ctx) {
    if (e instanceof RefusAnnule) return { reponse: e.reponse, code: e.reponse?.code ?? 'saisie' };
    if (e instanceof ErreurDevisBase) return { erreur: e, code: e.code };
    if (e instanceof ErreurPorte) {
      if (e.code === 'relation_inconnue' || e.code === 'fonction_inconnue') return { erreur: new ErreurDevisBase('pas_installe', MESSAGE_PAS_INSTALLE), code: 'pas_installe' };
      return { erreur: new ErreurDevisBase('demande_invalide', MESSAGE_DEMANDE_INVALIDE), code: String(e.code).slice(0, 40) };
    }
    if (e instanceof ErreurConnexionBase) return { erreur: new ErreurDevisBase('base', MESSAGE_SOUCI), code: 'base_injoignable' };
    const code = typeof e?.code === 'string' ? e.code : '';
    const contrainte = typeof e?.constraint === 'string' ? e.constraint : '';
    if (code === '23505') {
      const champ = Object.hasOwn(CONTRAINTES_UNIQUES, contrainte) ? CONTRAINTES_UNIQUES[contrainte] : 'general';
      // Familles de départ : un second appel simultané tombe sur l'index du nom (créé avant celui de cle_depart, donc contrôlé en premier) ou sur cle_depart.
      if (contrainte === 'familles_articles_cle_depart_unique' || (contrainte === 'familles_articles_nom_unique' && ctx.depart)) return { reponse: refus({ general: MESSAGE_DEPART_DEJA }), code };
      let message = 'Doublon refusé par la base.';
      if (contrainte === 'articles_vente_code_unique') message = `Le code « ${String(ctx.code ?? '').slice(0, 40)} » est déjà utilisé par un article actif.`;
      else if (contrainte === 'familles_articles_nom_unique') message = 'Une famille porte déjà ce nom à cet endroit.';
      else if (contrainte === 'articles_vente_composants_unique') message = messageDoublon(String(ctx.libelleComposant ?? '').slice(0, 200));
      else if (contrainte === 'articles_vente_references_unique') message = MESSAGE_LIEN_DOUBLON; // deux liens du même couple en même temps (le filet de la base)
      return { reponse: refus({ [champ]: message }), code };
    }
    if (code === '23503') {
      const [champ, message] = Object.hasOwn(CONTRAINTES_ETRANGERES, contrainte) ? CONTRAINTES_ETRANGERES[contrainte] : ['general', 'Élément lié introuvable.'];
      return { reponse: refus({ [champ]: message }), code };
    }
    if (code === '23514') {
      const champ = Object.hasOwn(CONTRAINTES_CHECK, contrainte) ? CONTRAINTES_CHECK[contrainte] : null;
      return { reponse: refus(champ ? { [champ]: `Valeur refusée : ${champ}.` } : { general: 'Valeur refusée par la base.' }), code };
    }
    if (code === 'P0001') {
      const detail = typeof e.detail === 'string' ? e.detail : '';
      const [champCarte, message] = Object.hasOwn(DETAILS_P0001, detail) ? DETAILS_P0001[detail] : ['general', MESSAGE_REFUS_BASE];
      const champ = ctx.action === 'modifier_article' && DETAILS_FAMILLE_MODIFICATION.includes(detail) ? 'familleId' : champCarte;
      const texte = detail === 'composant_texte' && champ === 'familleId' ? 'Cet article est un composant d’un ouvrage : une ligne de texte n’a pas de prix. Retire-le d’abord de cet ouvrage.' : message;
      return { reponse: refus({ [champ]: texte }), code: detail.slice(0, 40) || 'P0001' };
    }
    if (code === '42501') return { erreur: new ErreurDevisBase('acces_base', MESSAGE_ACCES_BASE), code };
    return { erreur: new ErreurDevisBase('base', MESSAGE_SOUCI), code: /^[0-9A-Z]{5}$/.test(code) ? code : 'erreur' };
  }

  /** Un appel : contrôles (voie, action, compte, configuration, mentions, droits) AVANT d'ouvrir la base, puis UNE transaction, puis le signal. */
  async function executer(appelant, demande) {
    const debut = maintenant();
    const d = objetSimple(demande) ? demande : {};
    const action = typeof d.action === 'string' && ACTIONS_DEVISBASE.includes(d.action) ? d.action : null;
    const noter = (statut, code) => journal({ action: action ?? 'inconnue', statut, ...(code ? { code: String(code).slice(0, 40) } : {}), dureeMs: maintenant() - debut });
    const echouer = (erreur) => { noter(erreur.code === 'base' ? 'erreur' : 'refus', erreur.code); throw erreur; };
    if (!VOIES_DEVISBASE.includes(appelant?.voie)) echouer(new ErreurDevisBase('voie_refusee', MESSAGE_ACCES_REFUSE));
    if (!action) echouer(new ErreurDevisBase('demande_invalide', MESSAGE_DEMANDE_INVALIDE));
    const email = typeof appelant.email === 'string' ? appelant.email.trim().toLowerCase() : '';
    if (!email) echouer(new ErreurDevisBase('acces_refuse', MESSAGE_ACCES_REFUSE));
    // Essai à blanc : seulement une action de la liste fermée ; refus AVANT la configuration et la base.
    const aBlanc = appelant.aBlanc === true;
    if (aBlanc && !ACTIONS_DEVISBASE_A_BLANC.includes(action)) echouer(new ErreurDevisBase('essai_a_blanc_impossible', MESSAGE_ESSAI_A_BLANC_IMPOSSIBLE));
    // Voies d'assistant (PR 4) : compte autorisé de la maison exigé, AVANT de lire la configuration et d'ouvrir la base. Fermé par défaut : sans estCompteAutorise,
    // ou s'il lève, c'est non. (La voie navigateur est contrôlée par la fonction appelable, exigerCompteAutorise, puis par les mentions ci-dessous.)
    if (estVoieAssistant(appelant.voie)) {
      if (!ACTIONS_ASSISTANT.includes(action)) echouer(new ErreurDevisBase('acces_refuse', MESSAGE_ACCES_REFUSE));
      let autorise = false;
      try { autorise = typeof estCompteAutorise === 'function' && (await estCompteAutorise(email)) === true; } catch { autorise = false; }
      if (!autorise) echouer(new ErreurDevisBase('acces_refuse', MESSAGE_ACCES_REFUSE));
    }
    let config;
    try { config = await configuration(); } catch (e) { echouer(e); }
    // Essai à blanc : les deux verrous (champ du secret ; voie de l'écran + compte de la liste), AVANT d'ouvrir la base. `dansTransaction` les refait.
    if (aBlanc && !essaiABlancPermis(config, { voie: appelant.voie, utilisateur: email }, titulairesABlanc)) echouer(new ErreurDevisBase('essai_a_blanc_refuse', MESSAGE_ESSAI_A_BLANC_REFUSE));
    // Mentions posées par baseAccorderAcces (comme la porte navigateur) : sans elles, ce compte n'a pas la base de CET espace.
    if (appelant.voie === 'navigateur' && (appelant.mentions?.role !== 'authenticated' || appelant.mentions?.espace_base !== config.espace)) echouer(new ErreurDevisBase('acces_refuse', MESSAGE_ACCES_REFUSE));
    // Limite 9 : l'aperçu d'une restauration (défaut) est une LECTURE (transaction en lecture seule, aucun plafond d'écriture consommé).
    const lecture = ACTIONS_LECTURE.includes(action) || (action === 'restaurer_article' && d.apercu !== false);
    if (droitsDe(email)[lecture ? 'lire' : 'ecrire'] !== true) echouer(new ErreurDevisBase('acces_refuse', MESSAGE_ACCES_REFUSE));
    const avant = controlerDemande(action, d);
    if (avant) { noter('refus', avant.code ?? 'saisie'); return aBlanc ? { ...avant, a_blanc: true } : avant; }   // à blanc : rien n'a été ouvert, rien n'est écrit
    // Plafonds d'écriture du jeton de l'assistant (PR 4) : après les contrôles (un refus ne consomme rien), avant d'ouvrir la base. Une ErreurLimite remonte telle quelle.
    if (!lecture && typeof appelant.avantEcriture === 'function') {
      try { await appelant.avantEcriture(); } catch (e) { noter('refus', 'limite'); throw e; }
    }

    const ctx = { code: null, depart: false, action, libelleComposant: '', voie: appelant.voie };
    // Réglages de marge de l'espace (A50-E1) : lus UNE fois par appel, avant d'ouvrir la base ; illisibles = null (20 % en majoration, comme Devis 0.1.0).
    let reglages = null;
    try { reglages = reglagesMargeDe(await lireReglagesMarge()); } catch { reglages = null; }
    let resultat;
    try {
      resultat = await acces.dansTransaction(config, { voie: appelant.voie, utilisateur: email, ...(aBlanc ? { aBlanc: true } : {}) }, lecture,
        (cx, cat) => ACTIONS[action](avecMarge(lecteurDevisBase(cx, cat), reglages), ecrivainDevisBase(cx, cat), d, ctx, chercheurDevisBase(cx, cat)));
    } catch (e) {
      const t = traduire(e, ctx);
      if (t.reponse) { noter('refus', t.code); return aBlanc ? { ...t.reponse, a_blanc: true } : t.reponse; }   // à blanc ou non : la transaction a été annulée
      noter(t.erreur.code === 'base' ? 'erreur' : 'refus', t.code);
      throw t.erreur;
    }
    if (!resultat.ok) { noter('refus', resultat.code ?? 'saisie'); return aBlanc ? { ...resultat, a_blanc: true } : resultat; }
    const { ecrit, ...reponse } = resultat;
    // À blanc : rien n'a été écrit (rollback), donc AUCUN signal (il sort de la transaction : il ne s'annulerait pas et ferait recharger les écrans pour rien).
    if (aBlanc) { noter('ok', 'a_blanc'); return { ...reponse, a_blanc: true }; }
    if (ecrit && !(await envoyerSignal(config.espace, ecrit))) noter('signal_echec');
    noter('ok');
    return reponse;
  }

  return { executer, droitsDe };
}
