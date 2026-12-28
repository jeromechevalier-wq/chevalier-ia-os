// Répertoire cœur du socle (C2, 18/12/2026) : le service qui LIT et ÉCRIT les fiches des personnes et des organisations (et leurs étiquettes) dans la base Cloud SQL d'une maison
// (tables crmsql_* de la migration 120). Aucun écran : l'écran viendra plus tard, les outils de l'assistant sont une simple présentation de ces portes.
// Même transaction que la porte (creerAccesBase de porte-base.js) : begin → rôle porte → espace du SECRET, utilisateur = e-mail vérifié, par_ou posé d'après la voie → travail → commit.
// L'espace ne vient JAMAIS de la demande, ni la voie, ni le « qui ».
// Les règles métier (doublons de nom, SIREN, étiquettes protégées, cadenas, journal « qui a fait quoi ») sont DANS les fonctions de la base : ce service contrôle seulement la FORME de la saisie
// (types, tailles, listes fermées), appelle la fonction, relit la fiche et TRADUIT les refus. Il ne recopie aucune règle.
// Garde-fous (chacun verrouillé par un test : tests/crmsqlbase-service.test.js, et outils/base/tester-crmsql.mjs contre un vrai PostgreSQL) :
//  1. voies : navigateur et voies d'assistant seulement ; n8n et tous les robots refusés AVANT de lire la configuration et d'ouvrir la base ;
//     voies d'assistant : e-mail parmi les comptes autorisés de la maison (estCompteAutorise injecté), FERMÉ par défaut ;
//  2. listes fermées : actions, clés de chaque demande, champs écrivables, fonctions de la base, détails de refus ; aucune suppression n'existe (archiver / remettre) ;
//  3. le SQL est constant : chaque requête est un texte fixe dont les valeurs passent en paramètres $n typés ; aucun nom de table ou de colonne ne vient de la demande ;
//  4. chaque table lue est filtrée par l'espace (espace_id = public.espace_obligatoire()), en plus de la sécurité par ligne de la base ;
//  5. les écritures sont les seuls appels de fonctions de la base (select public.crmsql_<fonction>(…)) : le service n'écrit jamais lui-même dans une table ;
//  6. refus : le service LÈVE toujours une ErreurCrmsqlBase (code lisible par une machine, message en français sans identifiant ni valeur), jamais le texte de `pg` ;
//  7. journal du serveur : action, statut, code, durée ; jamais d'e-mail, de nom, de valeur ni d'identifiant.
// Ce fichier n'importe ni `pg` ni le connecteur Cloud SQL (seul base/cloudsql.js les charge).
import { creerAccesBase, ConfigurationAbsente, essaiABlancPermis, comptesEssaiABlancPropres, MESSAGE_ESSAI_A_BLANC_REFUSE } from './porte-base.js';
import { ErreurConnexionBase } from './cloudsql.js';

export const MESSAGE_ACCES_REFUSE = 'Accès à la base refusé.';
export const MESSAGE_PAS_BRANCHEE = 'La base n\'est pas encore branchée.';
export const MESSAGE_PAS_INSTALLE = 'Le répertoire des fiches n\'est pas encore installé dans la base.';
export const MESSAGE_SOUCI = 'La base a un souci, réessaie dans un instant.';
export const MESSAGE_DEMANDE_INVALIDE = 'Demande invalide.';
export const MESSAGE_CHAMP_INCONNU = 'Un champ de la demande n\'est pas permis.';
export const MESSAGE_ACCES_BASE = 'Accès refusé par la base.';
export const MESSAGE_REFUS_BASE = 'La base a refusé la demande.';
export const MESSAGE_FICHE_INTROUVABLE = 'Fiche introuvable.';
/** « Où la fiche est utilisée » : aucun module ne référence encore les fiches (décision prise seul n° 3 du brief C2). */
export const RAISON_UTILISATIONS = 'Aucun module ne référence encore les fiches.';

/** Les 9 noms d'action (8 portes : archiver et remettre sont deux gestes d'une même porte). */
export const ACTIONS_CRMSQL = Object.freeze([
  'choix_avec_qui', 'creer_personne', 'creer_organisation', 'lire_fiche', 'chercher_fiches', 'modifier_fiche', 'archiver_fiche', 'remettre_fiche', 'poser_etiquettes',
]);
/** L'assistant a les 8 actions sauf `choix_avec_qui` (la case de l'écran). */
export const ACTIONS_ASSISTANT_CRMSQL = Object.freeze(ACTIONS_CRMSQL.filter((a) => a !== 'choix_avec_qui'));
/** Voies acceptées (rôle porte pour toutes : ROLES de porte-base.js). n8n et les robots n'ouvrent aucune de ces portes. */
export const VOIES_CRMSQL = Object.freeze(['navigateur', 'assistant', 'assistant_claude', 'assistant_chatgpt']);
const VOIES_ASSISTANT = Object.freeze(['assistant', 'assistant_claude', 'assistant_chatgpt']);
export const ACTIONS_LECTURE_CRMSQL = Object.freeze(['choix_avec_qui', 'lire_fiche', 'chercher_fiches']);
/** Les 6 écritures : l'assistant passe par ses plafonds (avantEcriture) avant d'ouvrir la base. */
export const ACTIONS_ECRITURE_CRMSQL = Object.freeze(ACTIONS_CRMSQL.filter((a) => !ACTIONS_LECTURE_CRMSQL.includes(a)));
/** Les 9 actions tiennent en UNE transaction (le cas « espace neuf » se rejoue dans une seule transaction d'écriture, annulée à blanc) : toutes se font à blanc. */
export const ACTIONS_CRMSQL_A_BLANC = Object.freeze([...ACTIONS_CRMSQL]);
export const ACTIONS_CRMSQL_REFUSEES_A_BLANC = Object.freeze([]);
export const GENRES_CRMSQL = Object.freeze(['personne', 'organisation']);
/**
 * Les CINQ types de fiche (migration 129) : des étiquettes protégées, un seul par fiche, obligatoire. Le genre (personne ou organisation) n'est jamais demandé : il se DÉDUIT du type
 * (une seule règle, écrite ici ; la base la redit par un déclencheur). Les anciennes étiquettes client, prospect, tiers, cotisations et tva n'existent plus.
 */
export const GENRE_DU_TYPE = Object.freeze({
  client_particulier: 'personne', salarie: 'personne',
  client_entreprise: 'organisation', fournisseur: 'organisation', organisme: 'organisation',
});
export const CODES_ETIQUETTES_PROTEGEES = Object.freeze(Object.keys(GENRE_DU_TYPE));

/** Clés permises dans la demande, par action (en plus de `action`). Toute autre clé (dont `espace`, `espace_id`, `par_ou`, `voie`, `qui`) : demande_invalide. */
export const CLES_DEMANDE_CRMSQL = Object.freeze({
  choix_avec_qui: ['texte', 'etiquette_code', 'limite', 'organisation_id'],
  creer_personne: ['nom', 'organisation_id', 'email', 'telephone', 'adresse', 'code_postal', 'ville', 'note', 'etiquettes', 'confirmer_doublon'],
  creer_organisation: ['nom', 'siren', 'numero_tva', 'email', 'telephone', 'adresse', 'code_postal', 'ville', 'note', 'etiquettes', 'confirmer_doublon'],
  lire_fiche: ['genre', 'id'],
  chercher_fiches: ['texte', 'genre', 'etiquette_id', 'etiquette_code', 'archivees', 'limite', 'decalage'],
  modifier_fiche: ['genre', 'id', 'champs', 'modifie_le', 'confirmer_doublon'],
  archiver_fiche: ['genre', 'id'],
  remettre_fiche: ['genre', 'id', 'confirmer_doublon'],
  poser_etiquettes: ['genre', 'id', 'etiquettes'],
});
/** Champs écrivables par `champs` (liste fermée, par genre). `etiquettes` n'en fait jamais partie : c'est la porte poser_etiquettes. */
export const CHAMPS_ECRIVABLES_CRMSQL = Object.freeze({
  organisation: Object.freeze(['nom', 'siren', 'numero_tva', 'email', 'telephone', 'adresse', 'code_postal', 'ville', 'note']),
  personne: Object.freeze(['nom', 'organisation_id', 'email', 'telephone', 'adresse', 'code_postal', 'ville', 'note']),
});

export const LIMITE_CHOIX_DEFAUT = 30;
export const LIMITE_RECHERCHE_DEFAUT = 50;
export const LIMITE_MAX_CRMSQL = 100;
export const DECALAGE_MAX = 100_000;
export const TEXTE_RECHERCHE_MAX = 100;
export const TEXTE_MAX = 5000;
/** Une fiche n'a qu'un type (la liste d'étiquettes de la demande tient donc en un seul élément ; la base refuse zéro ou plusieurs : type_obligatoire, type_unique). */
export const ETIQUETTES_MAX = 1;

/** Les seules fonctions de la base appelées pour écrire (migration 120) : action (+ genre) → fonction. Jamais un nom venu de la demande. */
export const FONCTIONS_CRMSQL = Object.freeze({
  creer_organisation: 'crmsql_creer_organisation',
  creer_personne: 'crmsql_creer_personne',
  modifier_fiche: Object.freeze({ organisation: 'crmsql_modifier_organisation', personne: 'crmsql_modifier_personne' }),
  archiver_fiche: Object.freeze({ organisation: 'crmsql_archiver_organisation', personne: 'crmsql_archiver_personne' }),
  remettre_fiche: Object.freeze({ organisation: 'crmsql_remettre_organisation', personne: 'crmsql_remettre_personne' }),
  poser_etiquettes: Object.freeze({ organisation: 'crmsql_poser_etiquettes_organisation', personne: 'crmsql_poser_etiquettes_personne' }),
});
export const FONCTION_ETIQUETTES_PROTEGEES = 'crmsql_poser_etiquettes_protegees';

// ———————————————————— le SQL (constant ; les valeurs passent en $n typés ; chaque table lue est filtrée par l'espace)

const ESPACE = 'public.espace_obligatoire()';
/** Texte cherché : $1 le texte tapé, $2 vrai quand un texte est tapé. Un texte dont la forme simplifiée est vide (« --- ») ne trouve rien. Jamais de LIKE : aucun joker à échapper. */
const TEXTE_DANS = (nom) => `(not $2::boolean or (public.tresorerie_reprise_nom($1::text) <> '' and position(public.tresorerie_reprise_nom($1::text) in ${nom}) > 0))`;
/** Les étiquettes actives (lien actif ET étiquette non archivée) d'une fiche, filtrées par code ($1) : identiques pour les deux tables de liens. */
const A_UNE_ETIQUETTE = (liens, colonne, fiche, code, id) => `exists (select 1 from public.${liens} l join public.crmsql_etiquettes e on e.espace_id = ${ESPACE} and e.id = l.etiquette_id`
  + ` where l.espace_id = ${ESPACE} and l.${colonne} = ${fiche}.id and l.actif and e.archive_le is null and (${code}::text is null or e.code = ${code}::text)${id ? ` and (${id}::uuid is null or e.id = ${id}::uuid)` : ''})`;

/** Combien des cinq types l'espace a-t-il ? (les cinq CODES, pas « un code non nul » : moins de 5 = espace neuf). */
export const SQL_COMPTER_PROTEGEES = `select count(*)::int as n from public.crmsql_etiquettes e where e.espace_id = ${ESPACE} and e.code = any (array[${Object.keys(GENRE_DU_TYPE).map((c) => `'${c}'`).join(', ')}])`;
/** Pose les étiquettes protégées qui manquent (idempotente ; elle gère elle-même la marque du cadenas). Appelée seulement dans une transaction d'écriture. */
export const SQL_POSER_PROTEGEES = `select public.${FONCTION_ETIQUETTES_PROTEGEES}() as n`;
export const SQL_FOURNISSEURS_PRESENTS = 'select to_regclass(\'public.fournisseurs\') is not null as present';
export const SQL_ETIQUETTES = `select e.id, e.nom, e.couleur, e.code from public.crmsql_etiquettes e where e.espace_id = ${ESPACE} and e.archive_le is null order by public.tresorerie_reprise_nom(e.nom), e.id`;
/** $1 texte, $2 filtrer, $3 limite + 1. Les fournisseurs des Achats : lus seulement (id, nom, nom court, SIREN), jamais écrits, jamais reliés aux fiches. */
export const SQL_CHOIX_FOURNISSEURS = 'select f.id, f.nom, f.nom_court, f.siren from public.fournisseurs f'
  + ` where f.espace_id = ${ESPACE} and f.archive_le is null`
  + ` and (not $2::boolean or (public.tresorerie_reprise_nom($1::text) <> '' and (position(public.tresorerie_reprise_nom($1::text) in public.tresorerie_reprise_nom(f.nom)) > 0`
  + ` or position(public.tresorerie_reprise_nom($1::text) in public.tresorerie_reprise_nom(coalesce(f.nom_court, ''))) > 0)))`
  + ' order by public.tresorerie_reprise_nom(f.nom), f.id limit $3::int';
/** $1 texte, $2 filtrer, $3 code d'étiquette (ou null), $4 limite + 1 ; personnes : $5 l'organisation (ou null), pour les contacts d'un client. Fiches archivées exclues. */
export const SQL_CHOIX_ORGANISATIONS = 'select o.id, o.nom, o.siren from public.crmsql_organisations o'
  + ` where o.espace_id = ${ESPACE} and o.archive_le is null and ${TEXTE_DANS('public.tresorerie_reprise_nom(o.nom)')}`
  + ` and ($3::text is null or ${A_UNE_ETIQUETTE('crmsql_organisations_etiquettes', 'organisation_id', 'o', '$3')})`
  + ' order by public.tresorerie_reprise_nom(o.nom), o.id limit $4::int';
export const SQL_CHOIX_PERSONNES = 'select p.id, p.nom, p.organisation_id, po.nom as organisation_nom, (po.archive_le is not null) as organisation_archivee from public.crmsql_personnes p'
  + ` left join public.crmsql_organisations po on po.espace_id = ${ESPACE} and po.id = p.organisation_id`
  + ` where p.espace_id = ${ESPACE} and p.archive_le is null and ${TEXTE_DANS('public.tresorerie_reprise_nom(p.nom)')}`
  + ` and ($3::text is null or ${A_UNE_ETIQUETTE('crmsql_personnes_etiquettes', 'personne_id', 'p', '$3')})`
  + ' and ($5::uuid is null or p.organisation_id = $5::uuid)'
  + ' order by public.tresorerie_reprise_nom(p.nom), p.id limit $4::int';
/** Les étiquettes (actives) d'une liste de fiches : $1 uuid[]. Une seule requête par genre, jamais une requête par fiche. */
export const SQL_ETIQUETTES_FICHES = Object.freeze({
  organisation: 'select l.organisation_id as fiche_id, e.id, e.nom, e.couleur, e.code from public.crmsql_organisations_etiquettes l'
    + ` join public.crmsql_etiquettes e on e.espace_id = ${ESPACE} and e.id = l.etiquette_id`
    + ` where l.espace_id = ${ESPACE} and l.actif and e.archive_le is null and l.organisation_id = any($1::uuid[])`
    + ' order by public.tresorerie_reprise_nom(e.nom), e.id',
  personne: 'select l.personne_id as fiche_id, e.id, e.nom, e.couleur, e.code from public.crmsql_personnes_etiquettes l'
    + ` join public.crmsql_etiquettes e on e.espace_id = ${ESPACE} and e.id = l.etiquette_id`
    + ` where l.espace_id = ${ESPACE} and l.actif and e.archive_le is null and l.personne_id = any($1::uuid[])`
    + ' order by public.tresorerie_reprise_nom(e.nom), e.id',
});
/** Une fiche entière : $1 uuid. `modifiee` est calculée par la base (modifie_le = now() : l'heure de début de la transaction, celle que le socle pose), jamais en JavaScript. */
export const SQL_FICHE = Object.freeze({
  organisation: 'select o.id, o.nom, o.siren, o.numero_tva, o.email, o.telephone, o.adresse, o.code_postal, o.ville, o.note,'
    + ' null::uuid as organisation_id, null::text as organisation_nom, null::boolean as organisation_archivee,'
    + ' (o.archive_le is not null) as archivee, o.modifie_le, o.cree_le, (o.modifie_le = now()) as modifiee'
    + ` from public.crmsql_organisations o where o.espace_id = ${ESPACE} and o.id = $1::uuid`,
  personne: 'select p.id, p.nom, null::text as siren, null::text as numero_tva, p.email, p.telephone, p.adresse, p.code_postal, p.ville, p.note,'
    + ' p.organisation_id, po.nom as organisation_nom, (po.archive_le is not null) as organisation_archivee,'
    + ' (p.archive_le is not null) as archivee, p.modifie_le, p.cree_le, (p.modifie_le = now()) as modifiee'
    + ` from public.crmsql_personnes p left join public.crmsql_organisations po on po.espace_id = ${ESPACE} and po.id = p.organisation_id`
    + ` where p.espace_id = ${ESPACE} and p.id = $1::uuid`,
});
/**
 * La recherche : $1 texte, $2 filtrer, $3 genre (ou null = les deux), $4 etiquette_id (ou null), $5 etiquette_code (ou null), $6 archivées incluses.
 * Une seule liste (union all) triée par nom simplifié, genre, id : la même page pour les deux tables.
 */
const FILTRE_ETIQUETTE = (liens, colonne, fiche) => `(($4::uuid is null and $5::text is null) or ${A_UNE_ETIQUETTE(liens, colonne, fiche, '$5', '$4')})`;
const FICHES_FILTREES = "select 'organisation'::text as genre, o.id, o.nom, o.siren, null::uuid as organisation_id, null::text as organisation_nom, null::boolean as organisation_archivee,"
  + ' (o.archive_le is not null) as archivee, k.cle from public.crmsql_organisations o cross join lateral (select public.tresorerie_reprise_nom(o.nom) as cle offset 0) k'
  + ` where o.espace_id = ${ESPACE} and ($3::text is null or $3::text = 'organisation') and ($6::boolean or o.archive_le is null) and ${TEXTE_DANS('k.cle')}`
  + ` and ${FILTRE_ETIQUETTE('crmsql_organisations_etiquettes', 'organisation_id', 'o')}`
  + ' union all'
  + " select 'personne'::text, p.id, p.nom, null::text, p.organisation_id, po.nom, (po.archive_le is not null),"
  + ' (p.archive_le is not null), k.cle from public.crmsql_personnes p cross join lateral (select public.tresorerie_reprise_nom(p.nom) as cle offset 0) k'
  + ` left join public.crmsql_organisations po on po.espace_id = ${ESPACE} and po.id = p.organisation_id`
  + ` where p.espace_id = ${ESPACE} and ($3::text is null or $3::text = 'personne') and ($6::boolean or p.archive_le is null) and ${TEXTE_DANS('k.cle')}`
  + ` and ${FILTRE_ETIQUETTE('crmsql_personnes_etiquettes', 'personne_id', 'p')}`;
/** $7 limite, $8 décalage. Le total est compté dans la MÊME lecture (fonction de fenêtre) : une seule passe sur les fiches, jamais deux. */
export const SQL_CHERCHER_FICHES = 'select liste.genre, liste.id, liste.nom, liste.siren, liste.organisation_id, liste.organisation_nom, liste.organisation_archivee, liste.archivee,'
  + ` count(*) over ()::int as total from (${FICHES_FILTREES}) liste`
  + ' order by liste.cle, liste.genre, liste.id limit $7::int offset $8::int';
/** Le nombre total de fiches qui correspondent (mêmes filtres, sans page) : seulement quand la page demandée est vide mais pas la première (décalage au-delà de la fin). */
export const SQL_COMPTER_FICHES = `select count(*)::int as total from (${FICHES_FILTREES}) liste`;
/** La fiche déjà existante d'un refus de doublon : $1 uuid. Réemployée par la Trésorerie (création de fiche et de mouvement tout ou rien). */
export const SQL_FICHE_EXISTANTE = Object.freeze({
  organisation: `select o.id, o.nom, (o.archive_le is not null) as archivee from public.crmsql_organisations o where o.espace_id = ${ESPACE} and o.id = $1::uuid`,
  personne: `select p.id, p.nom, (p.archive_le is not null) as archivee from public.crmsql_personnes p where p.espace_id = ${ESPACE} and p.id = $1::uuid`,
});
/** Appels des fonctions d'écriture, tous les paramètres typés (une valeur nulle sans type donnerait 42883, à tort lu comme « pas installé »). */
export const SQL_ECRITURE = Object.freeze({
  creer_organisation: `select public.${FONCTIONS_CRMSQL.creer_organisation}($1::text, $2::text, $3::text, $4::text, $5::text, $6::text, $7::text, $8::text, $9::text, $10::uuid[], $11::boolean, $12::text, $13::uuid) as id`,
  creer_personne: `select public.${FONCTIONS_CRMSQL.creer_personne}($1::text, $2::uuid, $3::text, $4::text, $5::text, $6::text, $7::text, $8::text, $9::uuid[], $10::boolean, $11::text, $12::uuid) as id`,
  modifier_fiche: Object.freeze(Object.fromEntries(GENRES_CRMSQL.map((g) => [g, `select public.${FONCTIONS_CRMSQL.modifier_fiche[g]}($1::uuid, $2::jsonb, $3::timestamptz, $4::boolean, $5::text, $6::uuid) as id`]))),
  archiver_fiche: Object.freeze(Object.fromEntries(GENRES_CRMSQL.map((g) => [g, `select public.${FONCTIONS_CRMSQL.archiver_fiche[g]}($1::uuid, $2::text, $3::uuid) as id`]))),
  remettre_fiche: Object.freeze(Object.fromEntries(GENRES_CRMSQL.map((g) => [g, `select public.${FONCTIONS_CRMSQL.remettre_fiche[g]}($1::uuid, $2::boolean, $3::text, $4::uuid) as id`]))),
  poser_etiquettes: Object.freeze(Object.fromEntries(GENRES_CRMSQL.map((g) => [g, `select public.${FONCTIONS_CRMSQL.poser_etiquettes[g]}($1::uuid, $2::uuid[], $3::text, $4::uuid) as id`]))),
});

// ———————————————————— refus : la carte fermée « detail de la base → code d'appel et message »

/**
 * Les 24 `detail` des migrations 120 et 129 (21 de la 120 : 18 levés par les fonctions, 3 par le cadenas ; type_obligatoire, type_unique et type_incoherent de la 129). Aucun message ne porte un identifiant, un nom de fiche ni une valeur saisie.
 * `appel` : le code de la fonction appelable (HttpsError). Le code du SERVICE d'un refus métier est le `detail` lui-même.
 */
export const REFUS_CRMSQL = Object.freeze({
  nom_obligatoire: { appel: 'invalid-argument', message: 'Le nom est obligatoire.' },
  nom_invalide: { appel: 'invalid-argument', message: 'Le nom doit contenir au moins une lettre (de a à z) ou un chiffre.' },
  texte_trop_long: { appel: 'invalid-argument', message: 'Un des textes est trop long.' },
  siren_invalide: { appel: 'invalid-argument', message: 'Le SIREN doit avoir 9 chiffres et être valide.' },
  tva_invalide: { appel: 'invalid-argument', message: 'Le numéro de TVA n\'est pas valide.' },
  email_invalide: { appel: 'invalid-argument', message: 'L\'adresse e-mail n\'est pas valide.' },
  telephone_invalide: { appel: 'invalid-argument', message: 'Le numéro de téléphone n\'est pas valide.' },
  champ_inconnu: { appel: 'invalid-argument', message: MESSAGE_CHAMP_INCONNU },
  champs_invalides: { appel: 'invalid-argument', message: MESSAGE_CHAMP_INCONNU },
  qui_obligatoire: { appel: 'permission-denied', message: 'Ton identité n\'a pas pu être vérifiée.' },
  siren_en_double: { appel: 'already-exists', message: 'Une organisation porte déjà ce SIREN.' },
  doublon_nom: { appel: 'already-exists', message: 'Une fiche porte déjà ce nom : c\'est peut-être la même.' },
  type_obligatoire: { appel: 'invalid-argument', message: 'Choisis le type de la fiche.' },
  type_unique: { appel: 'invalid-argument', message: 'Une fiche n\'a qu\'un seul type.' },
  type_incoherent: { appel: 'invalid-argument', message: 'Ce type demande une autre fiche : crée-la avec ce type.' },
  modifie_entre_temps: { appel: 'aborted', message: 'Quelqu\'un a modifié cette fiche entre-temps : recharge-la.' },
  fiche_introuvable: { appel: 'not-found', message: MESSAGE_FICHE_INTROUVABLE },
  organisation_introuvable: { appel: 'not-found', message: 'Organisation introuvable.' },
  etiquette_introuvable: { appel: 'not-found', message: 'Étiquette introuvable.' },
  fiche_archivee: { appel: 'failed-precondition', message: 'Cette fiche est archivée : remets-la d\'abord.' },
  nom_deja_pris: { appel: 'already-exists', message: 'Une étiquette libre porte déjà le nom d\'une étiquette protégée.' },
  fiche_par_bouton: { appel: 'permission-denied', message: 'Cette écriture n\'est pas permise.' },
  etiquette_protegee: { appel: 'permission-denied', message: 'Cette écriture n\'est pas permise.' },
  cle_metier_figee: { appel: 'permission-denied', message: 'Cette écriture n\'est pas permise.' },
});
/** Les refus de doublon qui rendent la fiche déjà existante (`details.fiche_existante`). */
const REFUS_AVEC_FICHE_EXISTANTE = Object.freeze(['doublon_nom', 'siren_en_double']);
/** Le nom de la contrainte d'unicité du SIREN (filet : une création simultanée qui passerait le contrôle de la fonction). */
const CONTRAINTE_SIREN = 'crmsql_organisations_siren_un';
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const ATTENDU = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/;
const estUuid = (v) => typeof v === 'string' && UUID.test(v);
const objetSimple = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);

/** Erreur du service (le code choisit l'erreur de l'appel ; le message est écrit ici, pour l'utilisateur ; `details` : { fiche_existante } pour un refus de doublon). */
export class ErreurCrmsqlBase extends Error {
  constructor(code, message, details = null) { super(message); this.name = 'ErreurCrmsqlBase'; this.code = code; this.details = details; }
}

/**
 * Traduit une erreur de la base (fonction PURE, réemployée par la Trésorerie) : { code, message, journal, hint }.
 * `code` : le `detail` de la base pour un refus métier, sinon un code du service ; `journal` : le code écrit au journal du serveur ; `hint` : l'identifiant (uuid seul) de la fiche
 * déjà existante d'un refus de doublon, sinon null. Jamais le texte de `pg`.
 */
export function traduireRefusCrmsql(e) {
  if (e instanceof ErreurCrmsqlBase) return { code: e.code, message: e.message, journal: e.code, hint: null };
  if (e instanceof ErreurConnexionBase) return { code: 'base', message: MESSAGE_SOUCI, journal: 'base_injoignable', hint: null };
  const code = typeof e?.code === 'string' ? e.code : '';
  if (code === 'P0001') {
    const detail = typeof e.detail === 'string' ? e.detail : '';
    if (Object.hasOwn(REFUS_CRMSQL, detail)) {
      const hint = REFUS_AVEC_FICHE_EXISTANTE.includes(detail) && estUuid(e.hint) ? e.hint : null;
      return { code: detail, message: REFUS_CRMSQL[detail].message, journal: detail, hint };
    }
    return { code: 'refus_base', message: MESSAGE_REFUS_BASE, journal: 'refus_inconnu', hint: null };
  }
  if (code === '42501') return { code: 'acces_base', message: MESSAGE_ACCES_BASE, journal: code, hint: null };
  if (code === '42883' || code === '42P01') return { code: 'pas_installe', message: MESSAGE_PAS_INSTALLE, journal: 'pas_installe', hint: null };
  if (code === '55P03' || code === '57014' || code === '40001' || code === '40P01') return { code: 'base', message: MESSAGE_SOUCI, journal: code, hint: null };
  if (code === '23505' || code === '23503' || code === '23514') {
    if (code === '23505' && e.constraint === CONTRAINTE_SIREN) return { code: 'siren_en_double', message: REFUS_CRMSQL.siren_en_double.message, journal: 'siren_en_double', hint: null };
    return { code: 'refus_base', message: MESSAGE_REFUS_BASE, journal: code, hint: null };
  }
  return { code: 'base', message: MESSAGE_SOUCI, journal: /^[0-9A-Z]{5}$/.test(code) ? code : 'erreur', hint: null };
}

/**
 * Relit la fiche déjà existante d'un refus de doublon (nom, archivée) : { genre, id, nom, archivee } ou null si elle a disparu. Le garde-fou de nom cherche dans les DEUX tables
 * (migration 129) : le genre n'est donc plus connu d'avance, on cherche l'identifiant dans les deux. À jouer dans une transaction de LECTURE neuve (celle du refus est annulée).
 */
export async function relireFicheExistante(cx, id) {
  if (!estUuid(id)) return null;
  for (const genre of ['organisation', 'personne']) {   // un identifiant n'existe que dans UNE des deux tables
    const l = (await cx.interroger(SQL_FICHE_EXISTANTE[genre], [id])).rows[0];
    if (l) return { genre, id: l.id, nom: l.nom, archivee: l.archivee === true };
  }
  return null;
}

// ———————————————————— validation de la forme (aucune règle métier : la base reste juge)

const invalide = () => new ErreurCrmsqlBase('demande_invalide', MESSAGE_DEMANDE_INVALIDE);
const present = (d, k) => Object.hasOwn(d, k) && d[k] !== undefined;
const texteLong = (d, k) => { // texte facultatif (≤ 5 000 caractères) ou null
  if (!present(d, k) || d[k] === null) return null;
  if (typeof d[k] !== 'string' || d[k].length > TEXTE_MAX) throw invalide();
  return d[k];
};
const booleen = (d, k) => { if (!present(d, k)) return false; if (typeof d[k] !== 'boolean') throw invalide(); return d[k]; };
const entier = (d, k, min, max, defaut) => {
  if (!present(d, k)) return defaut;
  if (!Number.isInteger(d[k]) || d[k] < min || d[k] > max) throw invalide();
  return d[k];
};
const genreDe = (d) => { if (!GENRES_CRMSQL.includes(d.genre)) throw invalide(); return d.genre; };
const idDe = (d, k = 'id') => { if (!estUuid(d[k])) throw invalide(); return d[k].toLowerCase(); };
const codeEtiquette = (d) => {
  if (!present(d, 'etiquette_code') || d.etiquette_code === null) return null;
  if (!CODES_ETIQUETTES_PROTEGEES.includes(d.etiquette_code)) throw invalide();
  return d.etiquette_code;
};
const texteRecherche = (d) => {
  if (!present(d, 'texte') || d.texte === null) return '';
  if (typeof d.texte !== 'string' || d.texte.length > TEXTE_RECHERCHE_MAX) throw invalide();
  return d.texte.trim();
};
const listeEtiquettes = (d, obligatoire) => {
  if (!present(d, 'etiquettes')) { if (obligatoire) throw invalide(); return []; }
  if (!Array.isArray(d.etiquettes) || d.etiquettes.length > ETIQUETTES_MAX || !d.etiquettes.every(estUuid)) throw invalide();
  return d.etiquettes.map((x) => x.toLowerCase());
};
/** `champs` : des clés de la liste du genre (sinon champ_inconnu, sans recopier la clé), des valeurs texte ou null, au moins une. */
function champsDe(d, genre) {
  const c = d.champs;
  if (!objetSimple(c)) throw invalide();
  const cles = Object.keys(c);
  if (cles.length === 0) throw invalide();
  if (cles.some((k) => !CHAMPS_ECRIVABLES_CRMSQL[genre].includes(k))) throw new ErreurCrmsqlBase('champ_inconnu', MESSAGE_CHAMP_INCONNU);
  const propres = {};
  for (const k of CHAMPS_ECRIVABLES_CRMSQL[genre]) {
    if (!Object.hasOwn(c, k)) continue;
    const v = c[k];
    if (v !== null && (typeof v !== 'string' || v.length > TEXTE_MAX)) throw invalide();
    if (k === 'organisation_id' && v !== null && v.trim() !== '' && !estUuid(v.trim())) throw invalide();
    propres[k] = k === 'organisation_id' && typeof v === 'string' ? v.trim() : v;
  }
  return propres;
}

/** Contrôle la demande d'une action et rend ses arguments rangés. Lève ErreurCrmsqlBase (demande_invalide, champ_inconnu). Aucune connexion n'est ouverte avant. */
export function controlerDemande(action, d) {
  const permises = CLES_DEMANDE_CRMSQL[action];
  if (Object.keys(d).some((k) => k !== 'action' && !permises.includes(k))) throw invalide();
  switch (action) {
    case 'choix_avec_qui': {
      const texte = texteRecherche(d);
      // organisation_id : les contacts d'un client (les personnes de cette organisation, rien d'autre).
      return { texte, filtrer: texte !== '', etiquette_code: codeEtiquette(d), limite: entier(d, 'limite', 1, LIMITE_MAX_CRMSQL, LIMITE_CHOIX_DEFAUT),
        ...(present(d, 'organisation_id') && d.organisation_id !== null ? { organisation_id: idDe(d, 'organisation_id') } : {}) };
    }
    case 'creer_organisation':
      return {
        nom: texteLong(d, 'nom'), siren: texteLong(d, 'siren'), numero_tva: texteLong(d, 'numero_tva'), email: texteLong(d, 'email'), telephone: texteLong(d, 'telephone'),
        adresse: texteLong(d, 'adresse'), code_postal: texteLong(d, 'code_postal'), ville: texteLong(d, 'ville'), note: texteLong(d, 'note'),
        etiquettes: listeEtiquettes(d, false), confirmer_doublon: booleen(d, 'confirmer_doublon'),
      };
    case 'creer_personne': {
      let organisation = null;
      if (present(d, 'organisation_id') && d.organisation_id !== null) organisation = idDe(d, 'organisation_id');
      return {
        nom: texteLong(d, 'nom'), organisation_id: organisation, email: texteLong(d, 'email'), telephone: texteLong(d, 'telephone'), adresse: texteLong(d, 'adresse'),
        code_postal: texteLong(d, 'code_postal'), ville: texteLong(d, 'ville'), note: texteLong(d, 'note'), etiquettes: listeEtiquettes(d, false), confirmer_doublon: booleen(d, 'confirmer_doublon'),
      };
    }
    case 'lire_fiche': case 'archiver_fiche':
      return { genre: genreDe(d), id: idDe(d) };
    case 'remettre_fiche':
      return { genre: genreDe(d), id: idDe(d), confirmer_doublon: booleen(d, 'confirmer_doublon') };
    case 'poser_etiquettes':
      return { genre: genreDe(d), id: idDe(d), etiquettes: listeEtiquettes(d, true) };
    case 'modifier_fiche': {
      const genre = genreDe(d);
      const id = idDe(d);
      if (!ATTENDU.test(String(d.modifie_le)) || new Date(d.modifie_le).toISOString() !== d.modifie_le) throw invalide();
      return { genre, id, champs: champsDe(d, genre), modifie_le: d.modifie_le, confirmer_doublon: booleen(d, 'confirmer_doublon') };
    }
    case 'chercher_fiches': {
      const texte = texteRecherche(d);
      let genre = null;
      if (present(d, 'genre') && d.genre !== null) genre = genreDe(d);
      const id = present(d, 'etiquette_id') && d.etiquette_id !== null ? idDe(d, 'etiquette_id') : null;
      const code = codeEtiquette(d);
      if (id !== null && code !== null) throw invalide();
      return {
        texte, filtrer: texte !== '', genre, etiquette_id: id, etiquette_code: code, archivees: booleen(d, 'archivees'),
        limite: entier(d, 'limite', 1, LIMITE_MAX_CRMSQL, LIMITE_RECHERCHE_DEFAUT), decalage: entier(d, 'decalage', 0, DECALAGE_MAX, 0),
      };
    }
    default:
      throw invalide();
  }
}

// ———————————————————— la fiche rendue

/** Texte ISO 8601 à la milliseconde (la forme que `modifie_le` doit garder pour la garde « modifié entre-temps »). */
export const isoMs = (v) => (v instanceof Date ? v.toISOString() : (typeof v === 'string' && v ? new Date(v).toISOString() : null));
const etiquetteRendue = (l) => ({ id: l.id, nom: l.nom, couleur: l.couleur ?? null, code: l.code ?? null });
/** Le type d'une fiche = son étiquette protégée (une seule) ; null pour une fiche d'avant la 129 qui n'en a pas (l'écran dit « Type à choisir »). */
export const typeDe = (etiquettes) => etiquettes.find((e) => e.code !== null && Object.hasOwn(GENRE_DU_TYPE, e.code)) ?? null;
const rangerEtiquettes = (lignes) => {
  const parFiche = new Map();
  for (const l of lignes) { if (!parFiche.has(l.fiche_id)) parFiche.set(l.fiche_id, []); parFiche.get(l.fiche_id).push(etiquetteRendue(l)); }
  return parFiche;
};
async function lireEtiquettesDeFiches(cx, genre, ids) {
  if (ids.length === 0) return new Map();
  return rangerEtiquettes((await cx.interroger(SQL_ETIQUETTES_FICHES[genre], [ids])).rows);
}
const organisationRendue = (l) => (l.organisation_id ? { id: l.organisation_id, nom: l.organisation_nom ?? null, archivee: l.organisation_archivee === true } : null);
/** La fiche entière : toutes les clés présentes (`null` explicite pour une valeur absente). */
export function ficheRendue(genre, l, etiquettes) {
  return {
    genre, id: l.id, nom: l.nom, siren: l.siren ?? null, numero_tva: l.numero_tva ?? null, email: l.email ?? null, telephone: l.telephone ?? null, adresse: l.adresse ?? null,
    code_postal: l.code_postal ?? null, ville: l.ville ?? null, note: l.note ?? null,
    organisation: genre === 'personne' ? organisationRendue(l) : null,
    etiquettes, type: typeDe(etiquettes), archivee: l.archivee === true, modifie_le: isoMs(l.modifie_le), cree_le: isoMs(l.cree_le),
    utilisations: null, utilisations_raison: RAISON_UTILISATIONS,
  };
}
/** Lit une fiche (même archivée) : { fiche, modifiee } ou null. */
async function lireFiche(cx, genre, id) {
  const r = (await cx.interroger(SQL_FICHE[genre], [id])).rows[0];
  if (!r) return null;
  const etiquettes = (await lireEtiquettesDeFiches(cx, genre, [id])).get(r.id) ?? [];
  return { fiche: ficheRendue(genre, r, etiquettes), modifiee: r.modifiee === true };
}
const ficheOuIntrouvable = async (cx, genre, id) => {
  const l = await lireFiche(cx, genre, id);
  if (!l) throw new ErreurCrmsqlBase('fiche_introuvable', MESSAGE_FICHE_INTROUVABLE);
  return l;
};
const ficheResumee = (l, etiquettes) => ({
  genre: l.genre, id: l.id, nom: l.nom, siren: l.siren ?? null, organisation: l.genre === 'personne' ? organisationRendue(l) : null, etiquettes, type: typeDe(etiquettes), archivee: l.archivee === true,
});

// ———————————————————— les portes (une transaction chacune ; `qui` = l'e-mail vérifié)

/** Marqueur : l'espace n'a pas encore ses 5 types protégés (à rejouer dans une transaction d'écriture). */
const ESPACE_NEUF = Symbol('espace_neuf');
const PROTEGEES_ATTENDUES = CODES_ETIQUETTES_PROTEGEES.length;

/** Avant les lectures qui rendent la liste des étiquettes : dans une lecture seule, un espace neuf est signalé ; dans l'écriture rejouée, les étiquettes sont posées. */
async function assurerEtiquettes(cx, assurer) {
  if (assurer) { await cx.interroger(SQL_POSER_PROTEGEES); return true; }
  const n = (await cx.interroger(SQL_COMPTER_PROTEGEES)).rows[0]?.n ?? 0;
  return n >= PROTEGEES_ATTENDUES;
}

async function choixAvecQui(cx, a, { assurer }) {
  if (!(await assurerEtiquettes(cx, assurer))) return ESPACE_NEUF;
  const plus1 = a.limite + 1;
  const coupe = (lignes) => ({ lignes: lignes.slice(0, a.limite), plus: lignes.length > a.limite });
  let fournisseurs = { lignes: [], plus: false };
  // Les fournisseurs des Achats sont des fournisseurs : un filtre sur un autre type les écarte.
  const contactsDe = a.organisation_id ?? null;
  if (contactsDe === null && (a.etiquette_code === null || a.etiquette_code === 'fournisseur') && (await cx.interroger(SQL_FOURNISSEURS_PRESENTS)).rows[0]?.present === true) {
    fournisseurs = coupe((await cx.interroger(SQL_CHOIX_FOURNISSEURS, [a.texte, a.filtrer, plus1])).rows);
  }
  const organisations = coupe(contactsDe === null ? (await cx.interroger(SQL_CHOIX_ORGANISATIONS, [a.texte, a.filtrer, a.etiquette_code, plus1])).rows : []);
  const personnes = coupe((await cx.interroger(SQL_CHOIX_PERSONNES, [a.texte, a.filtrer, a.etiquette_code, plus1, contactsDe])).rows);
  const etiqOrg = await lireEtiquettesDeFiches(cx, 'organisation', organisations.lignes.map((l) => l.id));
  const etiqPers = await lireEtiquettesDeFiches(cx, 'personne', personnes.lignes.map((l) => l.id));
  const etiquettes = (await cx.interroger(SQL_ETIQUETTES)).rows.map(etiquetteRendue);
  return {
    fournisseurs: fournisseurs.lignes.map((l) => ({ id: l.id, nom: l.nom, nom_court: l.nom_court ?? null, siren: l.siren ?? null })),
    organisations: organisations.lignes.map((l) => ({ id: l.id, nom: l.nom, siren: l.siren ?? null, etiquettes: etiqOrg.get(l.id) ?? [], type: typeDe(etiqOrg.get(l.id) ?? []) })),
    personnes: personnes.lignes.map((l) => ({ id: l.id, nom: l.nom, organisation: organisationRendue(l), etiquettes: etiqPers.get(l.id) ?? [], type: typeDe(etiqPers.get(l.id) ?? []) })),
    etiquettes,
    plus: { fournisseurs: fournisseurs.plus, organisations: organisations.plus, personnes: personnes.plus },
  };
}

async function chercherFiches(cx, a, { assurer }) {
  if (!(await assurerEtiquettes(cx, assurer))) return ESPACE_NEUF;
  const filtres = [a.texte, a.filtrer, a.genre, a.etiquette_id, a.etiquette_code, a.archivees];
  const lignes = (await cx.interroger(SQL_CHERCHER_FICHES, [...filtres, a.limite, a.decalage])).rows;
  let total = lignes[0]?.total ?? 0;
  if (lignes.length === 0 && a.decalage > 0) total = (await cx.interroger(SQL_COMPTER_FICHES, filtres)).rows[0]?.total ?? 0;
  const etiq = {};
  for (const g of GENRES_CRMSQL) etiq[g] = await lireEtiquettesDeFiches(cx, g, lignes.filter((l) => l.genre === g).map((l) => l.id));
  const etiquettes = (await cx.interroger(SQL_ETIQUETTES)).rows.map(etiquetteRendue);
  return { fiches: lignes.map((l) => ficheResumee(l, etiq[l.genre].get(l.id) ?? [])), total, limite: a.limite, decalage: a.decalage, etiquettes };
}

async function lireFicheAction(cx, a) {
  return { fiche: (await ficheOuIntrouvable(cx, a.genre, a.id)).fiche };
}

async function creerOrganisation(cx, a, { qui }) {
  const r = await cx.interroger(SQL_ECRITURE.creer_organisation, [a.nom, a.siren, a.numero_tva, a.email, a.telephone, a.adresse, a.code_postal, a.ville, a.note, a.etiquettes, a.confirmer_doublon, qui, null]);
  const id = r.rows[0].id;
  return { id, fiche: (await ficheOuIntrouvable(cx, 'organisation', id)).fiche };
}

async function creerPersonne(cx, a, { qui }) {
  const r = await cx.interroger(SQL_ECRITURE.creer_personne, [a.nom, a.organisation_id, a.email, a.telephone, a.adresse, a.code_postal, a.ville, a.note, a.etiquettes, a.confirmer_doublon, qui, null]);
  const id = r.rows[0].id;
  return { id, fiche: (await ficheOuIntrouvable(cx, 'personne', id)).fiche };
}

async function modifierFiche(cx, a, { qui }) {
  await cx.interroger(SQL_ECRITURE.modifier_fiche[a.genre], [a.id, JSON.stringify(a.champs), a.modifie_le, a.confirmer_doublon, qui, null]);
  const l = await ficheOuIntrouvable(cx, a.genre, a.id);
  return { id: a.id, fiche: l.fiche, modifiee: l.modifiee };
}

const geste = (nom, parametres) => async (cx, a, { qui }) => {
  await cx.interroger(SQL_ECRITURE[nom][a.genre], parametres(a, qui));
  return { id: a.id, fiche: (await ficheOuIntrouvable(cx, a.genre, a.id)).fiche };
};
const archiverFiche = geste('archiver_fiche', (a, qui) => [a.id, qui, null]);
const remettreFiche = geste('remettre_fiche', (a, qui) => [a.id, a.confirmer_doublon, qui, null]);
const poserEtiquettes = geste('poser_etiquettes', (a, qui) => [a.id, a.etiquettes, qui, null]);

const PORTES = Object.freeze({
  choix_avec_qui: choixAvecQui, creer_personne: creerPersonne, creer_organisation: creerOrganisation, lire_fiche: lireFicheAction, chercher_fiches: chercherFiches,
  modifier_fiche: modifierFiche, archiver_fiche: archiverFiche, remettre_fiche: remettreFiche, poser_etiquettes: poserEtiquettes,
});

/**
 * Le service. Tout est injecté : lireConfiguration (async → configuration validée de la porte), ouvrirConnexion, estCompteAutorise(email) (voies d'assistant, fermé par défaut),
 * comptesEssaiABlanc (essai à blanc : le compte du propriétaire du produit seul), journal(entree), maintenant.
 * `executer(appelant, demande)` : appelant = { voie, email, mentions, aBlanc?, avantEcriture? }.
 */
export function creerCrmsqlBase({ lireConfiguration, ouvrirConnexion, estCompteAutorise = null, comptesEssaiABlanc = [], journal = () => {}, maintenant = Date.now }) {
  const titulairesABlanc = comptesEssaiABlancPropres(comptesEssaiABlanc);
  const acces = creerAccesBase({ ouvrirConnexion, maintenant, comptesEssaiABlanc: titulairesABlanc });

  async function configuration() {
    try { return await lireConfiguration(); } catch (e) {
      throw new ErreurCrmsqlBase(e instanceof ConfigurationAbsente ? 'pas_branchee' : 'pas_branchee_secret', MESSAGE_PAS_BRANCHEE);
    }
  }

  async function executer(appelant, demande) {
    const debut = maintenant();
    const d = objetSimple(demande) ? demande : {};
    const action = typeof d.action === 'string' && ACTIONS_CRMSQL.includes(d.action) ? d.action : null;
    const noter = (statut, code) => journal({ action: action ?? 'inconnue', statut, ...(code ? { code: String(code).slice(0, 40) } : {}), dureeMs: maintenant() - debut });
    const echouer = (erreur) => { noter(erreur.code === 'base' ? 'erreur' : 'refus', erreur.code); throw erreur; };
    // 1. la voie, AVANT tout (configuration et base comprises) : n8n et les robots n'ouvrent aucune de ces portes.
    if (!VOIES_CRMSQL.includes(appelant?.voie)) echouer(new ErreurCrmsqlBase('voie_refusee', MESSAGE_ACCES_REFUSE));
    if (!action) echouer(invalide());
    const email = typeof appelant.email === 'string' ? appelant.email.trim().toLowerCase() : '';
    if (!email) echouer(new ErreurCrmsqlBase('acces_refuse', MESSAGE_ACCES_REFUSE));
    const aBlanc = appelant.aBlanc === true;
    // 2. voies d'assistant : les 8 actions seulement, et un compte autorisé de la maison (fermé par défaut), AVANT de lire la configuration.
    if (VOIES_ASSISTANT.includes(appelant.voie)) {
      if (!ACTIONS_ASSISTANT_CRMSQL.includes(action)) echouer(new ErreurCrmsqlBase('voie_refusee', MESSAGE_ACCES_REFUSE));
      let autorise = false;
      try { autorise = typeof estCompteAutorise === 'function' && (await estCompteAutorise(email)) === true; } catch { autorise = false; }
      if (!autorise) echouer(new ErreurCrmsqlBase('acces_refuse', MESSAGE_ACCES_REFUSE));
    }
    let config;
    try { config = await configuration(); } catch (e) { echouer(e); }
    // 3. essai à blanc : les deux verrous (champ du secret ; voie de l'écran + compte de la liste), contrôlés par le service avant d'ouvrir la base.
    if (aBlanc) {
      if (!ACTIONS_CRMSQL_A_BLANC.includes(action)) echouer(new ErreurCrmsqlBase('essai_a_blanc_impossible', 'Cette action ne se fait pas à blanc. Rien n\'a été fait.'));
      if (!essaiABlancPermis(config, { voie: appelant.voie, utilisateur: email }, titulairesABlanc)) echouer(new ErreurCrmsqlBase('essai_a_blanc_refuse', MESSAGE_ESSAI_A_BLANC_REFUSE));
    }
    // 4. les mentions du jeton (écran) : sans elles, ce compte n'a pas la base de CET espace.
    if (appelant.voie === 'navigateur' && (appelant.mentions?.role !== 'authenticated' || appelant.mentions?.espace_base !== config.espace)) echouer(new ErreurCrmsqlBase('acces_refuse', MESSAGE_ACCES_REFUSE));
    // 5. la forme de la demande (aucune connexion avant), puis les plafonds d'écriture du jeton de l'assistant (un refus ne consomme rien).
    let a;
    try { a = controlerDemande(action, d); } catch (e) { echouer(e instanceof ErreurCrmsqlBase ? e : invalide()); }
    const lecture = ACTIONS_LECTURE_CRMSQL.includes(action);
    if (!lecture && typeof appelant.avantEcriture === 'function') {
      try { await appelant.avantEcriture(); } catch (e) { noter('refus', 'limite'); throw e; }
    }
    const identite = { voie: appelant.voie, utilisateur: email, ...(aBlanc ? { aBlanc: true } : {}) };
    let resultat;
    try {
      const porte = PORTES[action];
      if (action === 'choix_avec_qui' || action === 'chercher_fiches') {
        // Espace neuf : lecture seule d'abord ; moins de 5 types protégés → l'action entière est rejouée dans UNE transaction d'écriture (annulée à blanc).
        resultat = await acces.dansTransaction(config, identite, true, (cx) => porte(cx, a, { qui: email, assurer: false }));
        if (resultat === ESPACE_NEUF) resultat = await acces.dansTransaction(config, identite, false, (cx) => porte(cx, a, { qui: email, assurer: true }));
      } else {
        resultat = await acces.dansTransaction(config, identite, lecture, (cx) => porte(cx, a, { qui: email }));
      }
    } catch (e) {
      const t = traduireRefusCrmsql(e);
      let details = null;
      if (REFUS_AVEC_FICHE_EXISTANTE.includes(t.code)) {
        // Contrat uniforme : `fiche_existante` est toujours présent (null si inconnue). La transaction du refus est annulée : la fiche déjà existante se relit dans une SECONDE transaction de lecture.
        let existante = null;
        if (!(e instanceof ErreurCrmsqlBase) && e?.code === 'P0001' && t.hint !== null) {
          try { existante = await acces.dansTransaction(config, identite, true, (cx) => relireFicheExistante(cx, t.hint)); } catch { existante = null; }
        }
        details = { fiche_existante: existante };
      }
      const erreur = new ErreurCrmsqlBase(t.code, t.message, details);
      noter(t.code === 'base' ? 'erreur' : 'refus', t.journal);
      throw erreur;
    }
    if (aBlanc) { noter('ok', 'a_blanc'); return { ok: true, ...resultat, a_blanc: true }; }
    noter('ok');
    return { ok: true, ...resultat };
  }

  return { executer, actions: ACTIONS_CRMSQL };
}
