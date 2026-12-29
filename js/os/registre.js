// Registre des modules de la plateforme (chantier 7) : ce que chaque module DÉCLARE (nom, écrans, collections de données, outils MCP,
// dépendances) et comment on décide quels modules sont ACTIFS chez un client. Ce fichier n'importe rien (ni Firebase, ni DOM) : il se teste seul.
//
// Les modules actifs d'un client sont lus dans le document `clients/<client>`, champ `modules` : { affaires: true, projets: false }.
//  - champ absent, vide ou illisible : AUCUN module actif (le client voit seulement l'accueil provisoire) ;
//  - un module absent de l'objet, ou à autre chose que `true`, est inactif ;
//  - un module actif dont la dépendance est inactive est REFUSÉ (ex. projets sans affaires) : il n'est pas activé, l'erreur est donnée.
// Le CRM de Jérôme (racine) n'utilise rien de tout cela : il garde tous les modules (js/os/modules.js).
//
// Renommage « journal » -> « automatisations » (module n8n, 16/10/2026) : les fiches client déjà activées avec `journal: true` continuent de
// marcher (voir ANCIENS_IDENTIFIANTS ; la nouvelle clé gagne si les deux sont présentes) et les anciennes adresses `journal/…` sont redirigées
// (voir ANCIENS_PREFIXES). Aucune donnée n'est déplacée : les collections gardent leurs noms (workflows, executions, sync).
// Ne pas confondre avec l'écran « Journal » du CRM (route crm/journal, historique des modifications), qui garde son nom.
//
// Menu CRM unique (« méthode A », 2.6.0) : l'interface ne montre qu'UN groupe « CRM » (Accueil, Personnes, Organisations, Affaires, Projets, Journal, Archives).
// Techniquement `affaires` et `projets` restent deux modules (routes #/crm/… et #/projets/… inchangées : aucun signet ne casse) ; la déclaration `groupe: 'crm'`
// et GROUPES_MENU les réunissent pour le menu et pour les Réglages. Chez un client, un seul interrupteur « crm » allume les deux (voir INTERRUPTEURS).
//
// Réglages à menu latéral (2.6.0) : chaque module déclare ici `reglages` (sections qu'il affiche, résumé s'il n'en a pas) ; la coque (js/os/reglages.js) en tire
// le menu de gauche sans connaître aucun module. Ajouter un module ou une section = une déclaration ici + l'écran dans le module (`reglages(page, ctx)`).
//
// Créer un module : docs/creer-un-module.md (fiche unique : déclaration ici, montage dans modules.js, tests qui énumèrent les modules, tables, activation chez un client).
//
// Les outils MCP ne sont ici qu'une DÉCLARATION (liste de noms). Le serveur MCP multi-clients est le chantier 9 ; un test
// (tests/registre-mcp.test.js) vérifie que cette liste correspond exactement aux outils du serveur.

const geler = (o) => {
  if (o && typeof o === 'object') { Object.values(o).forEach(geler); Object.freeze(o); }
  return o;
};

/** Outils du serveur qui ne dépendent d'aucun module : toujours disponibles. */
export const OUTILS_COMMUNS = geler(['qui_suis_je', 'diagnostiquer_fichiers']);

/**
 * Socle commun (05/11/2026) : les fiches Personnes et Organisations et leur journal, sur lesquels tout module repose.
 * Ce n'est PAS un module : jamais dans MODULES_DECLARES ni IDS_MODULES (aucun interrupteur, aucun écran, aucune route),
 * la fiche `modules` d'un client ne peut pas le nommer (« contacts » y est un module inconnu). Ses outils d'assistant (`outilsMcp`, neuf outils prêtés par Affaires (dont marquer_test / demarquer_test), jamais les suppressions)
 * sont offerts à un espace dont un module actif déclare `socle: true` sans que le module Affaires soit actif (voir `outilsMcpActifs`). La coque le démarre avant les modules
 * (js/main.js, js/os/espace-modules.js) en mode noyau (`CRM.demarrer` avec l'option noyau) ; le module Affaires démarre par-dessus en complet.
 * `collections` : les trois collections du socle. Le journal (audit et copies « avant ») est écrit par le socle mais n'est volontairement pas listé ici : il n'est déclaré par aucun module ni exporté.
 */
export const SOCLE = geler({
  id: 'contacts',
  nom: 'Contacts',
  collections: ['crm_personnes', 'crm_organisations', 'crm_evenements'],
  outilsMcp: ['chercher', 'lire_personne', 'lire_organisation', 'creer_personne', 'creer_organisation', 'modifier_personne', 'modifier_organisation', 'marquer_test', 'demarquer_test'],
});

/**
 * Modules déclarés, dans l'ordre de démarrage (une dépendance vient toujours avant ce qui en dépend).
 *  id          : identifiant dans le champ `modules` d'un client ;
 *  nom         : nom montré à l'utilisateur ; libelleMenu / iconeMenu : titre du groupe dans le menu (« CRM » pour le CRM de Jérôme) ;
 *  version     : version du module (texte X.Y.Z, comme version.json), affichée dans la Console (28/11/2026). À augmenter à chaque changement visible du module
 *                (même règle que la version de l'appli) par l'agent de code qui fait ce changement, dans la même PR. Le socle et les groupes du menu n'en ont pas ;
 *  prefixe     : premier morceau des routes du module (#/crm/…) ;
 *  ecrans      : { route, libelle, icone } ; collections : noms « nus » (sous clients/<client>/ chez un client) ;
 *  outilsMcp   : outils MCP du module (déclaration seulement) ; dependances : modules à activer avant celui-ci ;
 *  entreeMenu  : route d'arrivée de l'UNIQUE entrée du menu principal du module (libellé = libelleMenu, icône = iconeMenu). Le menu aligne des modules, pas des écrans (22/10/2026) :
 *                les écrans du module sont alors hors menu (leurs routes restent servies) et se rejoignent par une barre d'onglets (js/os/onglets.js) ; l'entrée est allumée sur tout écran du module ;
 *  ordreOnglets: routes des écrans dans l'ordre des onglets (sinon l'ordre de `ecrans`) ;
 *  badge       : pastille rouge « à valider » du module (facultatif, 22/10/2026) : { ecran, texte }. `ecran` = route de l'écran où se trouvent les choses à traiter (l'entrée de menu y arrive quand le nombre est > 0,
 *                et son onglet affiche le nombre) ; `texte` = fin de la phrase lue par les lecteurs d'écran (« 3 à valider »). La coque est GÉNÉRIQUE : le module fournit l'écoute dans son API (`ecouterBadge(rappel)`, le rappel reçoit un nombre) ;
 *                un module sans `badge` ne change rien ;
 *  compteurMenu: nombre affiché sur l'UNIQUE entrée du menu du module (facultatif, Courrier PR 8, 03/12/2026) : { cle, couleur: 'jaune' | 'gris', texte } ; lu par `lireCompteurMenu(cle)` de l'API du module
 *                (même mécanisme que `rubriques`, badges.js : inconnu = rien, 0 = coche verte) ;
 *  horsMenu    : `true` = le module n'a pas d'entrée dans le menu principal (il s'ouvre depuis le menu utilisateur) mais garde ses écrans et son interrupteur ;
 *                Tous les modules existent chez Jérôme comme chez les clients (décision du 18/10/2026) : plus de champ « réservé aux clients ».
 *  surReglage  : `true` = le module n'est JAMAIS monté sans le champ `modules` d'une maison (reglages_maison/ecran) : pas au CRM de Jérôme tant que ce champ est absent,
 *                même pour le titulaire (js/os/maison-modules.js) ; miroir du serveur (devisBaseAllume rend faux quand le champ est absent). Devis 0.2.0, 28/11/2026 ;
 *  incompatibles : identifiants de modules (déclarés AVANT celui-ci) qui ne s'allument jamais avec lui dans un même espace : si l'un d'eux est déjà actif,
 *                ce module est refusé par `verifierActivation` (l'ancien module continue de marcher). Devis 0.2.0 et Devis 0.1.0, décision de Jérôme du 28/11/2026.
 *  gabarit     : `true` = module d'EXEMPLE (le module témoin, modèle des modules neufs, 27/12/2026) : il n'est JAMAIS visible chez un client. Toujours avec `seulJerome` ET `surReglage`
 *                (un test le refuse sinon). `verifierActivation` le refuse partout, même dans une maison qui le nomme, SAUF avec l'option de mode d'essai, que seul js/main.js
 *                passe, et seulement quand l'appli tourne sur l'ordinateur du codeur (MODE_EMULATEURS de js/os/firebase.js). Le serveur ne passe jamais cette option.
 *                Un module `gabarit` n'est dans aucun groupe du menu, ni dans IDS_MODULES, ni dans « Modules actifs ».
 */
export const MODULES_DECLARES = geler([
  {
    id: 'affaires',
    nom: 'Affaires',
    version: '1.0.0',
    libelleMenu: 'Affaires et projets',
    iconeMenu: 'users',
    prefixe: 'crm',
    groupe: 'crm',
    ecrans: [
      { route: 'crm/accueil', libelle: 'Accueil', icone: 'house' },
      { route: 'crm/personnes', libelle: 'Personnes', icone: 'user' },
      { route: 'crm/organisations', libelle: 'Organisations', icone: 'building-2' },
      { route: 'crm/affaires', libelle: 'Affaires', icone: 'briefcase' },
    ],
    // Le Journal des modifications (route crm/journal) n'est plus une entrée du menu principal (18/10/2026) : il s'ouvre depuis le menu utilisateur
    // (en bas à gauche). Sa route reste servie par le module (préfixe crm) et les signets marchent ; voir ROUTES_MENU_UTILISATEUR.
    // Sections de la page Réglages > CRM (id = identifiant de la section dans la page). La coque les range dans l'ordre de GROUPES_MENU.crm.ordreReglages.
    // Point d'accroche pour « Liens et documents » (Drive) : y ajouter { id: 'reglages-drive', libelle: '…' } et créer la section dans reglages() du module.
    reglages: {
      sections: [
        { id: 'reglages-etapes', libelle: 'Étapes des affaires' },
        { id: 'reglages-phases', libelle: 'Phases des projets' },
        { id: 'reglages-options', libelle: 'Options' },
        { id: 'reglages-modeles-affaire', libelle: 'Modèles d’affaires' },
        { id: 'reglages-objectifs', libelle: 'Indicateurs' },
        { id: 'reglages-offres', libelle: 'Offres' },
        { id: 'reglages-secteurs', libelle: 'Secteurs' },
        { id: 'reglages-sources', libelle: 'Sources' },
        { id: 'reglages-etiquettes', libelle: 'Étiquettes' },
        { id: 'reglages-filtres', libelle: 'Filtres enregistrés' },
        { id: 'reglages-debut', libelle: 'Début d’activité' },
        { id: 'reglages-projets', libelle: 'Google Drive : dossiers de projets' },
        { id: 'reglages-fichiers', libelle: 'Documents : taille des fichiers' },
        { id: 'reglages-export', libelle: 'Sauvegarde' },
      ],
    },
    collections: ['crm_personnes', 'crm_organisations', 'crm_affaires', 'crm_activites', 'crm_notes', 'crm_evenements', 'crm_parametres', 'documents_stockes'],
    outilsMcp: [
      'chercher', 'lire_personne', 'lire_organisation', 'lire_affaire', 'lister_affaires', 'lister_activites', 'lister_documents', 'obtenir_fichier', 'lire_reglages', 'lire_audit',
      'creer_personne', 'creer_organisation', 'creer_affaire', 'creer_activite', 'ajouter_note', 'joindre_lien',
      'modifier_personne', 'modifier_organisation', 'modifier_affaire', 'modifier_note', 'changer_etape', 'terminer_activite',
      'marquer_perdue', 'rouvrir_affaire', 'retirer_document', 'deposer_document', 'demander_lien_depot', 'marquer_test', 'demarquer_test',
      'supprimer_personne', 'supprimer_organisation', 'supprimer_affaire', 'supprimer_activite', 'supprimer_note', 'supprimer_document_stocke', 'supprimer_tous_les_tests', 'restaurer_depuis_audit',
    ],
    dependances: [],
  },
  {
    id: 'projets',
    nom: 'Projets',
    version: '1.0.0',
    libelleMenu: 'Projets',
    iconeMenu: 'folder-kanban',
    prefixe: 'projets',
    groupe: 'crm',
    ecrans: [
      { route: 'projets/projets', libelle: 'Projets', icone: 'folder-kanban' },
      // Paiements (16/12/2026) : toutes les factures des projets ; l'entrée est cachée quand l'option « Suivi des paiements » est éteinte (projets/index.js, classe `paiements-eteints`).
      { route: 'projets/paiements', libelle: 'Paiements', icone: 'euro' },
    ],
    reglages: { sections: [{ id: 'reglages-modeles-projets', libelle: 'Modèles de projets' }, { id: 'reglages-export-projets', libelle: 'Sauvegarde des projets' }] },
    collections: ['projets_projets', 'projets_taches', 'projets_modeles'],
    outilsMcp: [
      'lister_projets', 'lire_projet', 'lister_modeles_projet',
      'creer_projet', 'creer_projet_depuis_affaire', 'modifier_projet', 'ajouter_livrable_projet', 'terminer_livrable_projet', 'changer_phase_projet',
      'terminer_projet', 'rouvrir_projet', 'archiver_projet',
      'ajouter_facture', 'marquer_facture_payee', 'abandonner_facture', 'noter_facture_envoyee', 'modifier_facture', 'supprimer_projet',
    ],
    dependances: ['affaires'],
  },
  {
    // Devis (cadrage-devis.md, 24/10/2026) : le bordereau de prix (articles) et les réglages du module, en attendant les devis eux-mêmes.
    // Devis seul (05/11/2026) : ne dépend d'aucun module ; repose sur le socle commun (fiches Personnes/Organisations démarrées par la coque) et offre à l'assistant les outils du socle (SOCLE.outilsMcp) quand Affaires n'est pas actif.
    // Présent chez Jérôme comme chez les clients (même code).
    // `devis_devis` (un document par version, règles Firestore : écrit par le navigateur tant que brouillon, sinon par les fonctions du serveur) est déclarée ici.
    // `devis_compteurs` (compteur des numéros) ne l'est PAS : réservée au serveur, ni lue ni écrite par un navigateur, jamais dans l'export.
    id: 'devis',
    nom: 'Devis',
    version: '0.1.0',
    libelleMenu: 'Devis',
    iconeMenu: 'file-text',
    prefixe: 'devis',
    reglages: { sections: [{ id: 'reglages-devis', libelle: 'Général' }, { id: 'reglages-entreprise', libelle: 'Mon entreprise' }, { id: 'reglages-familles', libelle: 'Familles d’articles' }, { id: 'reglages-export-devis', libelle: 'Sauvegarde' }] },
    entreeMenu: 'devis/liste',
    ecrans: [
      { route: 'devis/liste', libelle: 'Devis', icone: 'file-text' },
      { route: 'devis/bordereau', libelle: 'Catalogue', icone: 'list' },
      { route: 'devis/vocabulaire', libelle: 'Vocabulaire', icone: 'book-open' },
      { route: 'devis/relances', libelle: 'Relances', icone: 'history', auMenu: true }, // au menu habituel depuis le 30/11/2026 (portail devis débranché ; avant : menu du portail seulement)
      { route: 'devis/statistiques', libelle: 'Statistiques', icone: 'chart-column', auMenu: true }, // idem
    ],
    collections: ['devis_articles', 'devis_parametres', 'devis_devis', 'devis_vocabulaire', 'devis_usage_articles'],
    outilsMcp: ['lister_articles', 'chercher_article', 'lire_reglages_devis', 'modifier_reglages_devis', 'creer_article', 'modifier_article', 'desactiver_article', 'lister_devis', 'lire_devis', 'obtenir_pdf_officiel_devis', 'creer_devis_brouillon', 'modifier_devis_brouillon', 'modifier_lignes_devis', 'annuler_derniere_modification_devis', 'creer_devis_depuis_modele', 'finaliser_devis', 'nouvelle_version_devis', 'archiver_devis', 'enregistrer_envoi_devis', 'preparer_email', 'modifier_destinataires_devis', 'recalculer_montants_affaires', 'recalculer_usage_articles', 'changer_statut_devis', 'supprimer_devis', 'rechercher_article_par_phrase', 'enregistrer_reponse_vocabulaire'],
    dependances: [],
    socle: true,
  },
  {
    // Devis 0.2.0 (28/11/2026) : catalogue de vente dans la base Cloud SQL d'une maison (articles_vente, familles_articles), lu par la fonction devisBase (PR 2).
    // seulJerome : jamais sur la plateforme des clients (pas de Cloud SQL) ; surReglage : jamais monté sans le champ `modules` d'une maison (pas chez Jérôme tant qu'il n'a pas sa base) ;
    // incompatibles : jamais allumé avec Devis 0.1.0 dans un même espace (décision de Jérôme du 28/11/2026).
    // Pas de `socle` en PR 3a (le catalogue ne lit aucune fiche Personnes ; à poser avec les devis, PR 7a).
    id: 'devisbase',
    nom: 'Devis 0.2.0',
    version: '0.2.0',
    libelleMenu: 'Devis 0.2.0',
    iconeMenu: 'file-text',
    prefixe: 'devisbase',
    seulJerome: true,
    surReglage: true,
    incompatibles: ['devis'],
    reglages: { sections: [{ id: 'reglages-familles-devisbase', libelle: 'Familles d’articles' }, { id: 'reglages-export-devisbase', libelle: 'Sauvegarde du catalogue' }], resume: 'Le catalogue se lit et s’écrit dans la base de l’espace.' },
    entreeMenu: 'devisbase/catalogue',
    ecrans: [{ route: 'devisbase/catalogue', libelle: 'Catalogue', icone: 'list' }],
    collections: [], // données dans la base de l'espace ; devisbase_signaux est écrit par le serveur seul, jamais exporté
    outilsMcp: [], // outils MCP du catalogue : PR 4
    dependances: [],
  },
  {
    // Visites (spec du 25/12/2026, écrans du bureau) : visites, comptes rendus, dans la base de la maison (migration 214), par la fonction `visitesBase`.
    // S'allume SEUL (aucune dépendance) ; `seulJerome` : jamais sur la plateforme des clients (pas de Cloud SQL) ; réservé au titulaire si le module Affaires l'est (maison-modules.js).
    id: 'visites',
    nom: 'Visites',
    version: '0.2.0',
    libelleMenu: 'Visites',
    iconeMenu: 'camera',
    prefixe: 'visites',
    seulJerome: true,
    surReglage: true,
    reglages: { sections: [{ id: 'reglages-visites-sauvegarde', libelle: 'Sauvegarde' }], resume: 'Les visites se lisent dans la base de l’espace.' },
    entreeMenu: 'visites/liste',
    ecrans: [
      { route: 'visites/liste', libelle: 'Visites', icone: 'camera' },
      { route: 'visites/visite', libelle: 'Compte rendu', icone: 'camera' }, // visites/visite/<identifiant> : hors menu
    ],
    collections: [], // données dans la base de l'espace
    outilsMcp: [],
    dependances: [],
  },
  {
    // Courrier V1 : tables et dépôt (PR 2, 03/12/2026), puis l'ÉCRAN (PR 8, 03/12/2026) : l'entrée « Courrier » du menu (`entreeMenu`) avec le nombre de PIÈCES à valider en jaune (`compteurMenu`,
    // lu par `lireCompteurMenu` du module), la liste (courrier/liste) et l'écran de tri d'une pièce (courrier/tri/<id>, hors menu). Les données vivent dans la base de l'espace ;
    // même régime que les modules Achats : `seulJerome` (jamais sur la plateforme des clients) et `surReglage` (monté seulement si le champ `modules` de la maison le liste) : sans le module
    // dans ce champ, aucune entrée de menu.
    // `etiquettes` : le lien étiquette → modules qui la rendent utilisable, LU ici (jamais écrit en dur dans le service des étiquettes ni dans l'écran) : une étiquette dont le module cible est `achats`
    // n'est active que si `achatsfactures` l'est (Facture et BL) ; `courrier` (Sans suite) l'est dès que le module Courrier l'est.
    id: 'courrier',
    nom: 'Courrier',
    version: '0.2.0',
    libelleMenu: 'Courrier',
    iconeMenu: 'mail',
    prefixe: 'courrier',
    seulJerome: true,
    surReglage: true,
    etiquettes: { achats: ['achatsfactures'], courrier: ['courrier'] },
    reglages: { sections: [{ id: 'reglages-courrier-regles', libelle: 'Règles du tri' }, { id: 'reglages-courrier-sans-piece', libelle: 'E-mails sans pièce jointe' }, { id: 'reglages-courrier-etiquettes', libelle: 'Étiquettes' }] }, // pas de section « Sauvegarde » : exception décidée par Jérôme le 05/12/2026 (.github/A-FAIRE.md)
    entreeMenu: 'courrier/liste',
    compteurMenu: { cle: 'courrier.pieces-a-valider', couleur: 'jaune', texte: 'pièces à valider' }, // le nombre jaune du menu : les PIÈCES à valider (une pièce rangée en échec y reste)
    ecrans: [
      { route: 'courrier/liste', libelle: 'Courrier', icone: 'mail' },
      { route: 'courrier/tri', libelle: 'Trier une pièce', icone: 'mail' }, // courrier/tri/<identifiant de la pièce> : hors menu (l'entrée unique est courrier/liste)
    ],
    collections: [],
    outilsMcp: [],
    dependances: [],
  },
  {
    // Trésorerie (PR 3, 12/12/2026) : module d'UN SEUL client (exception à la règle « d'abord chez Jérôme » du 18/10/2026, décision de Jérôme du 11/12/2026) : le tableau par mois, en LECTURE SEULE,
    // lu dans la base de l'espace par l'action `tresorerie_lire_tableau` de la porte (jamais n8n ; l'assistant : 4 outils en LECTURE SEULE, à part, pour les seules personnes qui voient l'écran, M1 du 24/12/2026). Même régime que les modules Achats : `seulJerome` (jamais sur la
    // plateforme des clients) et `surReglage` (monté seulement si le champ `modules` de la maison le liste). Un compte sans le droit « salaires » ne voit pas l'entrée (js/os/comptes-maison.js).
    // Sa propre entrée de menu : il marche sans les Achats. Les fenêtres d'écriture (PR 4), l'écran Sociétés et les dépenses qui reviennent (PR 5) sont là ; la Prévision (PR 6) vient ensuite.
    id: 'tresorerie',
    nom: 'Trésorerie',
    version: '0.1.0',
    libelleMenu: 'Trésorerie',
    iconeMenu: 'euro',
    prefixe: 'tresorerie',
    seulJerome: true,
    surReglage: true,
    reglages: { icone: 'calendar', sections: [{ id: 'reglages-export-tresorerie', libelle: 'Sauvegarde' }, { id: 'reglages-courriel-tresorerie', libelle: 'E-mail hebdomadaire' }, { id: 'reglages-reprise-tresorerie', libelle: 'Reprise du classeur' }], resume: 'Le tableau se lit dans la base de l’espace.' }, // PR 7 : l'export Excel est dans Réglages > Trésorerie > Sauvegarde
    entreeMenu: 'tresorerie/tableau',
    // 16/12/2026 (PR « Trésorerie A », décision de Jérôme) : le tableau s'appelle « Échéancier » et la Prévision devient une page à elle, « Solde à venir » (adresse `tresorerie/prevision` gardée) ;
    // le menu montre ces écrans en 3 rubriques titrées (GROUPES_MENU, groupe `comptabilite`).
    ecrans: [{ route: 'tresorerie/tableau', libelle: 'Échéancier', icone: 'calendar' }, { route: 'tresorerie/prevision', libelle: 'Solde à venir', icone: 'chart-column' }, { route: 'tresorerie/societes', libelle: 'Sociétés', icone: 'building-2' }, { route: 'tresorerie/repetitions', libelle: 'Dépenses récurrentes', icone: 'refresh-cw' }, { route: 'tresorerie/historique', libelle: 'Historique', icone: 'history' }],   // `historique` : H1 (17/12/2026)
    collections: [], // données dans la base de l'espace
    outilsMcp: [], // rien au catalogue commun : les 4 outils de lecture sont à part (mcp/outils/tresorerie.js), jamais chez les clients de la plateforme ; salaires regroupés sans nom
    dependances: [],
  },
  {
    // Échéances (25/12/2026, E1-B) : les documents à renouveler. Ouvert à tous les utilisateurs de l'espace qui l'allume ; bloc à part au menu, avec ses pages « Salariés » et « Véhicules et matériel ».
    id: 'echeances',
    nom: 'Échéances',
    version: '0.3.0',
    libelleMenu: 'Échéances',
    iconeMenu: 'calendar-check',
    prefixe: 'echeances',
    seulJerome: true,
    surReglage: true,
    reglages: { sections: [{ id: 'reglages-echeances-familles', libelle: 'Familles et documents' }, { id: 'reglages-echeances-courriel', libelle: 'E-mail de rappel' }, { id: 'reglages-echeances-sauvegarde', libelle: 'Sauvegarde' }], resume: 'Familles et documents à renouveler.' },
    entreeMenu: 'echeances/liste',
    compteurMenu: { cle: 'echeances.a-traiter', couleur: 'jaune', texte: 'à traiter' },
    ecrans: [{ route: 'echeances/liste', libelle: 'Échéances', icone: 'calendar-check' }, { route: 'echeances/salaries', libelle: 'Salariés', icone: 'users', auMenu: true }, { route: 'echeances/materiel', libelle: 'Véhicules et matériel', icone: 'wrench', auMenu: true }],
    collections: [], // données dans la base de l'espace
    outilsMcp: [],
    dependances: [],
  },
  {
    // Prévisionnel (PR 6, 12/12/2026) : le tableau Excel du prévisionnel d'une entreprise (une ligne par poste, une colonne par mois), affiché avec SES couleurs ; PR 7 : corriger au crayon, valider, exporter (les documents
    // en PR 8). Module d'UN SEUL client (exception à la règle « d'abord chez Jérôme » du 18/10/2026, décision de Jérôme du 10/12/2026) : ÉTEINT par défaut (jamais monté sans le champ `modules` d'une maison qui le liste).
    // Lu par les actions `previsionnel_*` de la porte (jamais n8n, jamais l'assistant : aucun outil MCP, les chiffres contiennent des salaires). Même régime que la Trésorerie : `seulJerome` (jamais sur la plateforme
    // des clients) et `surReglage`. Au menu : la fiche « Prévisionnel » du module « Comptabilité » (25/12/2026, GROUPES_MENU) : il marche sans les Achats ni la Trésorerie.
    // La personne est contrôlée par le serveur à chaque appel (comptes_previsionnel ou comptes_jerome_seul) ; l'entrée du menu est cachée aux comptes non listés (js/os/comptes-maison.js, affichage seulement).
    id: 'previsionnel',
    nom: 'Prévisionnel',
    version: '0.1.0',
    libelleMenu: 'Prévisionnel',
    iconeMenu: 'columns-3',
    prefixe: 'previsionnel',
    seulJerome: true,
    surReglage: true,
    reglages: { sections: [{ id: 'reglages-export-previsionnel', libelle: 'Sauvegarde' }], resume: 'Le tableau se lit dans la base de l’espace.' }, // PR 7 : l'export (zip) est dans Réglages > Prévisionnel > Sauvegarde
    entreeMenu: 'previsionnel/tableau',
    ecrans: [{ route: 'previsionnel/tableau', libelle: 'Prévisionnel', icone: 'columns-3' }],
    collections: [], // données dans la base de l'espace
    outilsMcp: [], // jamais d'outil MCP : le prévisionnel contient des salaires
    dependances: [],
  },
  {
    // Veille (étape 1, lecture seule) : sources suivies, contenus détectés (vidéos, épisodes, articles) et résumés produits.
    // Les trois tables suivent la règle `module_table`. Elles sont remplies par les workflows n8n (la « porte » viendra à l'étape 2).
    // Pour l'instant seul le CRM de Jérôme (base 1) s'en sert ; un client ne la voit que si Jérôme l'active dans sa fiche.
    id: 'veille',
    nom: 'Veille',
    version: '1.0.0',
    libelleMenu: 'Veille',
    iconeMenu: 'globe',
    prefixe: 'veille',
    reglages: { sections: [{ id: 'reglages-export-veille', libelle: 'Sauvegarde' }] },
    entreeMenu: 'veille/contenus',
    ecrans: [
      { route: 'veille/contenus', libelle: 'Contenus', icone: 'file-text' },
      { route: 'veille/sources', libelle: 'Sources', icone: 'link' },
    ],
    collections: ['veille_sources', 'veille_contenus', 'veille_resumes', 'veille_pages'],
    outilsMcp: [],
    dependances: [],
  },
  {
    // Réseaux sociaux (squelette du 11/11/2026) : Aujourd'hui (créneaux, relations à traiter, dernier post), Posts (lus dans Buffer, jamais copiés), Relations (échanges LinkedIn du CRM) et Import.
    // Six tables (`reseauxsociaux_posts` : pilier, format et service par post, clé = identifiant Buffer ; `reseauxsociaux_imports` : historique des imports ; volet Idées et inspirations du 12/11/2026 :
    // `reseauxsociaux_idees`, `reseauxsociaux_inspirations` = les sources, `reseauxsociaux_exemples` ; 13/11/2026 : `reseauxsociaux_pistes`) et deux écrans de plus (Idées, Inspirations). Aucune dépendance :
    // le module marche quand Affaires est éteint (il écoute lui-même les activités LinkedIn et les étiquettes du CRM). Buffer est lu par une fonction du serveur, absente chez les clients.
    id: 'reseauxsociaux',
    nom: 'Réseaux sociaux',
    version: '1.0.0',
    libelleMenu: 'Réseaux sociaux',
    iconeMenu: 'handshake',
    prefixe: 'reseauxsociaux',
    reglages: { sections: [{ id: 'reglages-export-reseauxsociaux', libelle: 'Sauvegarde' }] },
    entreeMenu: 'reseauxsociaux/aujourdhui',
    ecrans: [
      { route: 'reseauxsociaux/aujourdhui', libelle: 'Aujourd’hui', icone: 'calendar' },
      { route: 'reseauxsociaux/posts', libelle: 'Posts', icone: 'square-kanban' },
      { route: 'reseauxsociaux/idees', libelle: 'Idées', icone: 'sparkles' },
      { route: 'reseauxsociaux/inspirations', libelle: 'Inspirations', icone: 'star' },
      { route: 'reseauxsociaux/relations', libelle: 'Relations', icone: 'users' },
      { route: 'reseauxsociaux/import', libelle: 'Import', icone: 'upload' },
    ],
    collections: ['reseauxsociaux_posts', 'reseauxsociaux_imports', 'reseauxsociaux_idees', 'reseauxsociaux_inspirations', 'reseauxsociaux_exemples', 'reseauxsociaux_pistes'],
    // 14 outils (12 du 13/11/2026 + lister_classements_posts et classer_post du 22/11) : 5 de lecture, 9 d'écriture, AUCUN de suppression (une piste s'écarte, une idée s'abandonne).
    outilsMcp: ['lister_sources_inspiration', 'lire_source_inspiration', 'lister_pistes', 'lister_idees', 'creer_source_inspiration', 'modifier_source_inspiration', 'ajouter_pistes', 'modifier_piste', 'retenir_piste', 'enregistrer_exemple', 'creer_idee', 'modifier_idee', 'lister_classements_posts', 'classer_post'],
    dependances: [],
    socle: true,
  },
  {
    // Rendez-vous (14/11/2026) : proposer 1 à 3 créneaux de rendez-vous par SMS à 2 à 5 personnes, lire leurs réponses, relancer, trouver le créneau commun ;
    // seule la professionnelle confirme. Participants = fiches Personnes du socle (aucun autre module requis). UN seul écran (la liste) ; la fiche d'un rendez-vous et la création
    // s'ouvrent depuis elle. Réglages dans la page Réglages de la coque. Les SMS partent directement par l'API de ClickSend (sans n8n) : tant que l'envoi n'est pas branché, « Envoyer » reste grisé.
    id: 'rdv',
    nom: 'Rendez-vous',
    version: '1.0.0',
    libelleMenu: 'Rendez-vous',
    iconeMenu: 'calendar-check',
    prefixe: 'rdv',
    reglages: { sections: [
      { id: 'reglages-rdv-bilan', libelle: 'Prêt à passer en vrai ?' },
      { id: 'reglages-rdv-mise-en-route', libelle: 'Mise en route de l’envoi des SMS' },
      { id: 'reglages-rdv-relances', libelle: 'Relances' },
      { id: 'reglages-rdv-rappel', libelle: 'Rappel la veille' },
      { id: 'reglages-rdv-plage', libelle: 'Plage d’envoi' },
      { id: 'reglages-rdv-alertes', libelle: 'Numéros qui reçoivent les alertes' },
      { id: 'reglages-rdv-nom', libelle: 'Ton nom dans les SMS' },
      { id: 'reglages-rdv-entreprise', libelle: 'Nom de l’entreprise dans les SMS' },
      { id: 'reglages-rdv-connexion', libelle: 'Connexion SMS (ClickSend)' },
      { id: 'reglages-rdv-solde', libelle: 'Solde ClickSend' },
      { id: 'reglages-rdv-desinscrits', libelle: 'Numéros désinscrits (STOP)' },
      { id: 'reglages-rdv-roles', libelle: 'Rôles des participants' },
      { id: 'reglages-rdv-tarif', libelle: 'Prix d’un SMS' },
      { id: 'reglages-rdv-modeles', libelle: 'Modèles de SMS' },
      { id: 'reglages-export-rdv', libelle: 'Sauvegarde' },
    ] },
    entreeMenu: 'rdv/liste',
    ecrans: [
      { route: 'rdv/liste', libelle: 'Rendez-vous', icone: 'calendar-check' },
    ],
    collections: ['rdv_rendezvous', 'rdv_participants', 'rdv_messages', 'rdv_parametres'],
    outilsMcp: [],
    dependances: [],
    socle: true,
  },
  {
    // Automatisations : historique des workflows n8n (chantier 14, anciennement le module « journal »). Présent chez Jérôme comme chez les clients.
    // Ses données (workflows, executions, sync) sont écrites par les fonctions du serveur seulement ; l'écran les lit.
    // Chez Jérôme (racine), rien ne les remplit encore (la copie de ses propres workflows n'est pas développée) : l'écran affiche un état vide.
    id: 'automatisations',
    nom: 'Automatisations',
    version: '1.0.0',
    libelleMenu: 'Automatisations',
    iconeMenu: 'activity',
    prefixe: 'automatisations',
    reglages: { sections: [{ id: 'reglages-export-automatisations', libelle: 'Sauvegarde' }] }, // l'historique se lit (rempli par les workflows n8n) : le seul réglage est la sauvegarde de ses données
    entreeMenu: 'automatisations/historique', // l'entrée arrive sur « À valider » quand le badge compte quelque chose (voir `badge`), sinon sur l'Historique
    badge: { ecran: 'automatisations/a-valider', texte: 'à valider' },
    ordreOnglets: ['automatisations/a-valider', 'automatisations/historique'],
    ecrans: [
      { route: 'automatisations/historique', libelle: 'Historique', icone: 'activity' },
      { route: 'automatisations/a-valider', libelle: 'À valider', icone: 'inbox' }, // file des propositions des workflows (ajoutée APRÈS l'Historique : la première route du module ne change pas)
    ],
    collections: ['workflows', 'executions', 'sync', 'automatisations_propositions'],
    outilsMcp: ['lister_propositions', 'lire_proposition', 'lister_automatisations', 'valider_proposition', 'refuser_proposition'],
    dependances: [],
  },
  {
    // Pilotage (23/11/2026) : des graphiques (Apache ECharts) alimentés par une base de données, décrits par un réglage que Claude modifie à la demande de Jérôme.
    // UN SEUL écran. Le navigateur ne lit ni n'écrit la table `pilotage_parametres` (serveur seulement) : tout passe par la fonction `pilotageLire`, qui n'existe pas encore
    // chez les clients : l'écran y affiche l'erreur normale avec « Réessayer » ; la mention « pas encore branché » n'apparaît que si le serveur répond `not-found`. Module autonome ; deux outils MCP de lecture seule pour Jérôme (lister_tableau_de_bord, lire_tableau_de_bord). « Indicateurs » est déjà pris : le libellé est « Pilotage ».
    id: 'pilotage',
    nom: 'Tableau de bord',
    version: '1.0.0',
    libelleMenu: 'Tableau de bord',
    iconeMenu: 'chart-column',
    prefixe: 'pilotage',
    reglages: { sections: [{ id: 'reglages-export-pilotage', libelle: 'Sauvegarde' }] },
    entreeMenu: 'pilotage/pilotage',
    ecrans: [
      { route: 'pilotage/pilotage', libelle: 'Tableau de bord', icone: 'chart-column' },
    ],
    collections: ['pilotage_parametres'],
    // Deux outils de LECTURE SEULE (23/11/2026), réservés au super admin par son identité (comme modifier_reglages_devis) : même code chez Jérôme et chez les clients, mais jamais visibles ni exécutables par un client ; chez un client le serveur répond « pas branché ».
    outilsMcp: ['lister_tableau_de_bord', 'lire_tableau_de_bord'],
    dependances: [],
  },
  {
    // Tableau de bord (étape 2 : écrans en lecture seule) : état des indicateurs de surveillance (clés, plus tard sauvegardes, finances, stocks).
    // Les indicateurs sont écrits par la porte des scripts de surveillance (tableaudebord_indicateurs) ; l'écran les lit. UN SEUL écran, sans onglets ni sous-onglets
    // (23/10/2026) : les routes tableaudebord/technique, finance, stocks et historique restent SERVIES par le module (signets) et ouvrent ce même écran, au bloc concerné.
    // Chez un client, il n'existe pas encore de porte qui écrit : le module s'affiche vide (attendu).
    id: 'tableaudebord',
    nom: 'Maintenance',
    version: '1.0.0',
    libelleMenu: 'Maintenance',
    iconeMenu: 'layout-dashboard',
    prefixe: 'tableaudebord',
    reglages: { sections: [{ id: 'reglages-export-maintenance', libelle: 'Sauvegarde' }] }, // la maintenance se lit (indicateurs écrits par les scripts de surveillance) : le seul réglage est la sauvegarde de ses données
    entreeMenu: 'tableaudebord/general',
    ecrans: [
      { route: 'tableaudebord/general', libelle: 'Maintenance', icone: 'layout-dashboard' },
    ],
    collections: ['tableaudebord_indicateurs', 'tableaudebord_releves', 'tableaudebord_demandes'],
    outilsMcp: [],
    dependances: [],
  },
  // Modules Achats (24/11/2026, décision de Jérôme : ces cinq modules n'existent que chez lui pour commencer ; PR 4 = « coquilles » : déclaration, menu, écran d'état de l'accès à la base, aucune donnée métier).
  // `seulJerome` (modèle : la Console) = jamais dans IDS_MODULES (un client ne peut ni les activer ni les nommer), jamais dans MODULES_CLIENT, montés par js/main.js pour son seul compte.
  // Exception (27/11/2026) : dans une maison dont reglages_maison/ecran a le champ `modules` qui les liste, ils s'ouvrent à tous les comptes de la maison (js/os/maison-modules.js).
  // La vraie barrière est la base elle-même : sans le badge posé par la fonction `baseAccorderAcces` (Jérôme seul), elle ne répond rien. Un seul bloc de menu « Achats » (GROUPES_MENU, id `achats`).
  // Aucune donnée dans Firebase : `collections` est vide (les données vivent dans la base de l'espace) ; aucun outil d'assistant ; chaque module est vendable seul (aucune dépendance).
  // Export des données : à faire dans la PR de chaque module (règle du 27/10/2026) ; pas de section « Sauvegarde » dans cette étape.
  {
    id: 'achatsfournisseurs',
    nom: 'Fournisseurs',
    version: '1.0.1', // 1.0.1 (25/12/2026) : plus d'« Économies obtenues » ni de « Gagné par an » sur l'écran de négociation
    libelleMenu: 'Fournisseurs',
    iconeMenu: 'building-2',
    prefixe: 'achatsfournisseurs',
    seulJerome: true,
    // Sauvegarde (PR 5, règle du 27/10/2026) : la liste des fournisseurs se télécharge en fichier ; les données vivent dans la base de l'espace (pas dans Firebase), donc `collections` reste vide.
    reglages: { sections: [{ id: 'reglages-export-achatsfournisseurs', libelle: 'Sauvegarde des fournisseurs' }], resume: 'Les fournisseurs se lisent dans la base de l’espace. La connexion se règle dans Réglages > Connexion à la base.' },
    entreeMenu: 'achatsfournisseurs/liste',
    ecrans: [
      { route: 'achatsfournisseurs/liste', libelle: 'Fournisseurs', icone: 'building-2' },
    ],
    collections: [],
    outilsMcp: [],
    dependances: [],
  },
  {
    id: 'achatschantiers',
    nom: 'Chantier',
    version: '1.2.0',
    libelleMenu: 'Chantiers',
    iconeMenu: 'folder-kanban',
    prefixe: 'achatschantiers',
    seulJerome: true,
    reglages: { sections: [{ id: 'reglages-export-achatschantiers', libelle: 'Sauvegarde des chantiers' }], resume: 'Les chantiers se lisent dans la base de l’espace. La connexion se règle dans Réglages > Connexion à la base.' },
    entreeMenu: 'achatschantiers/liste',
    ecrans: [
      { route: 'achatschantiers/liste', libelle: 'Chantiers', icone: 'folder-kanban' },
    ],
    collections: [],
    outilsMcp: [],
    dependances: [],
  },
  {
    id: 'achatsarticles',
    nom: 'Articles',
    version: '1.0.0',
    libelleMenu: 'Articles',
    iconeMenu: 'tag',
    prefixe: 'achatsarticles',
    seulJerome: true,
    // Plan C8 (044) : la période de comparaison des prix de l'espace (12 ou 24 mois) se règle ici : Articles est vu par les comptes de l'espace, le Tableau de bord des achats non.
    reglages: { sections: [{ id: 'reglages-sauvegarde-achats', libelle: 'Sauvegarde complète des achats' }, { id: 'reglages-periode-achatsarticles', libelle: 'Période de comparaison des prix' }, { id: 'reglages-export-achatsarticles', libelle: 'Sauvegarde des articles' }], resume: 'Les articles se lisent dans la base de l’espace. La connexion se règle dans Réglages > Connexion à la base.' },
    entreeMenu: 'achatsarticles/liste',
    ecrans: [
      { route: 'achatsarticles/liste', libelle: 'Articles', icone: 'tag' },
    ],
    collections: [],
    outilsMcp: [],
    dependances: [],
  },
  {
    id: 'achatsfactures',
    nom: 'Factures',
    version: '1.3.0', // 1.3.0 (26/12/2026) : « Pris par » sur un bon : « Qui est-ce ? » et le chantier proposé d’après ses heures (migration 220) ; 1.2.0 (26/12/2026) : le client devient une fiche des personnes et organisations ; 1.1.0 (26/12/2026) : « + Facture » et la lecture passent seulement par notre code (plus de n8n)
    libelleMenu: 'Factures',
    iconeMenu: 'file-text',
    prefixe: 'achatsfactures',
    seulJerome: true,
    reglages: { sections: [{ id: 'reglages-export-achatsfactures', libelle: 'Sauvegarde des factures' }], resume: 'Les factures se lisent dans la base de l’espace. La connexion se règle dans Réglages > Connexion à la base.' },
    entreeMenu: 'achatsfactures/liste',
    ecrans: [
      { route: 'achatsfactures/liste', libelle: 'Factures', icone: 'file-text' },
      { route: 'achatsfactures/historique', libelle: 'Historique', icone: 'history' },   // H2 (18/12/2026) : tout ce qui a été fait sur les factures, sur une période
      { route: 'achatsfactures/bons', libelle: 'Bons de livraison', icone: 'inbox' },   // 235 (27/12/2026) : tous les bons de livraison, avec leur facture
    ],
    collections: [],
    outilsMcp: [],
    dependances: [],
  },
  {
    id: 'tableauachats',
    nom: 'Tableau de bord des achats', // 23/12/2026 : le tableau de bord en une page remplace l'ancien « Tableau de bord 2 » à onglets
    version: '2.2.0', // 2.2.0 (25/12/2026) : la ligne « Catégorie à choisir » du rapport ouvre la liste exacte de ses factures. 2.1.0 (24/12/2026) : le rapport par catégorie de dépense (« Rapports »)
    libelleMenu: 'Tableau de bord des achats',
    iconeMenu: 'chart-column',
    prefixe: 'tableauachats',
    seulJerome: true,
    // Sauvegarde (PR 9, règle du 27/10/2026) : la liste des factures lues se télécharge en fichier ; les données vivent dans la base de l'espace (pas dans Firebase), donc `collections` reste vide.
    reglages: { sections: [{ id: 'reglages-export-tableauachats', libelle: 'Sauvegarde du tableau de bord' }], resume: 'Le tableau de bord des achats se lit dans la base de l’espace. La connexion se règle dans Réglages > Connexion à la base.' },
    entreeMenu: 'tableauachats/tableau',
    ecrans: [
      { route: 'tableauachats/tableau', libelle: 'Tableau de bord des achats', icone: 'chart-column' },
      { route: 'tableauachats/rapports', libelle: 'Rapports', icone: 'columns-3' },
    ],
    collections: [],
    outilsMcp: [],
    dependances: [],
  },
  {
    // Rentabilité chantier (24/12/2026, liste 25/12/2026) : la liste des chantiers (rentabilite/liste, l'entrée du menu) et la fiche d'un chantier (vendu, achats, main-d'œuvre, marge), lues dans la
    // base de l'espace (migration 187). Éteint par défaut, même régime que Courrier et Trésorerie : `seulJerome` (jamais sur la plateforme des clients) et `surReglage`
    // (monté seulement si le champ `modules` de la maison le liste). Dépend en pratique des données des Achats, sans exiger un de leurs modules.
    // Déclaré APRÈS les Achats, et à lister après eux dans `modules` : le premier module d'une maison est son accueil.
    id: 'rentabilite',
    nom: 'Chantier : rentabilité',
    version: '0.7.0',
    libelleMenu: 'Chantier',
    iconeMenu: 'chart-column',
    prefixe: 'rentabilite',
    seulJerome: true,
    surReglage: true,
    reglages: { sections: [{ id: 'reglages-rentabilite-mode', libelle: 'D’où viennent les chiffres' }, { id: 'reglages-rentabilite-taux', libelle: 'Personnes et taux horaires' }, { id: 'reglages-rentabilite-connexion', libelle: 'Connexion au logiciel de chantier' },
      { id: 'reglages-rentabilite-relier', libelle: 'Chantiers à relier' }, { id: 'reglages-rentabilite-historique', libelle: 'Historique de connexion' }, { id: 'reglages-rentabilite-sauvegarde', libelle: 'Sauvegarde' }] },
    entreeMenu: 'rentabilite/liste',
    ecrans: [
      { route: 'rentabilite/liste', libelle: 'Chantier', icone: 'chart-column' },
      { route: 'rentabilite/chantier', libelle: 'Chantier', icone: 'chart-column' },
      { route: 'rentabilite/heures', libelle: 'Heures de la semaine', icone: 'clock' },
    ],
    collections: [], // données dans la base de l'espace
    outilsMcp: [], // absent de l'assistant dans cette version
    dependances: [],
  },
  // gabarit:debut declaration
  {
    // gabarit:verrou-debut
    // MODULE TÉMOIN (27/12/2026, spec « gabarits et briques ») : un petit module d'exemple, sans métier (des « fiches témoin » : un nom, une date, un montant, un état), qui montre
    // UNE seule bonne façon de faire chaque chose et sert de modèle aux modules neufs. `gabarit` : jamais visible chez un client (voir le champ plus haut) ; données lues par les
    // actions `temoin_*` de la porte commune de la base. Aucun groupe du menu ne le contient : en mode d'essai, il forme son propre bloc.
    // gabarit:verrou-sinon
    // // Module « Fiches témoin » (né du gabarit) : réservé au titulaire et sur réglage, donc éteint partout tant qu'un espace ne le nomme pas. Données : actions `temoin_*` de la porte commune de la base.
    // gabarit:verrou-fin
    id: 'temoin',
    nom: 'Fiches témoin',
    version: '0.1.0',
    libelleMenu: 'Fiches témoin',
    iconeMenu: 'list',
    prefixe: 'temoin',
    seulJerome: true,
    surReglage: true,
    // gabarit:verrou-debut
    gabarit: true,
    // gabarit:verrou-fin
    reglages: { sections: [{ id: 'reglages-temoin-sauvegarde', libelle: 'Sauvegarde' }], resume: 'Les fiches témoin se lisent dans la base de l’espace.' },
    entreeMenu: 'temoin/liste',
    ecrans: [
      { route: 'temoin/liste', libelle: 'Fiches témoin', icone: 'list' },
      { route: 'temoin/fiche', libelle: 'Fiche témoin', icone: 'file-text' }, // temoin/fiche/<identifiant> : hors menu
    ],
    collections: [], // données dans la base de l'espace
    outilsMcp: [],
    dependances: [],
  },
  // gabarit:declaration
  {
    // Accès MCP (chantier 9 et 11) : un assistant (Claude, ChatGPT) se connecte à l'espace du client par un lien (…/mcp/<client>) et ses outils sont ceux des
    // modules actifs. Allumé ou éteint par client comme les autres modules ; éteint = le lien ne répond plus. Le module n'a qu'une page d'information
    // (lien à copier, mode d'emploi, membres et rôles, lien vers le Journal des modifications) : aucun réglage, aucune donnée à lui. Chez Jérôme (racine) la page
    // existe aussi (18/10/2026) : elle ne lit rien dans la base, elle donne l'adresse du MCP de Jérôme et le mode d'emploi de la connexion Google.
    // Elle s'ouvre depuis le menu utilisateur (« Connecter mon ChatGPT »), pas depuis le menu principal.
    id: 'mcp',
    nom: 'Accès MCP',
    version: '1.0.0',
    libelleMenu: 'Connecter mon ChatGPT',
    iconeMenu: 'link',
    prefixe: 'mcp',
    horsMenu: true,
    reglages: { sections: [{ id: 'reglages-mcp', libelle: 'Connexion de ChatGPT' }] },
    ecrans: [
      { route: 'mcp/infos', libelle: 'Connexion', icone: 'link' },
    ],
    collections: [],
    outilsMcp: [],
    dependances: [],
  },
  {
    // Console (16/11/2026) : outil d'exploitation de Jérôme (espaces, modules actifs, activité, secrets, filet de sécurité). RÉSERVÉ à Jérôme par exception écrite
    // (CLAUDE.md, docs/console.md) : `seulJerome` = jamais dans IDS_MODULES (un client ne peut ni l'activer ni le nommer), jamais dans MODULES_CLIENT, et caché à tout
    // autre compte que le sien à la racine. La vraie barrière est la fonction `consoleEtat` du serveur (identité contrôlée à chaque appel).
    id: 'console',
    nom: 'Console',
    version: '1.0.0',
    libelleMenu: 'Console',
    iconeMenu: 'shield-check',
    prefixe: 'console',
    seulJerome: true,
    reglages: { sections: [{ id: 'reglages-export-console', libelle: 'Sauvegarde' }] },
    entreeMenu: 'console/vue',
    ecrans: [
      { route: 'console/vue', libelle: 'Vue d\'ensemble', icone: 'layout-dashboard' },
      { route: 'console/filet', libelle: 'Filet de sécurité', icone: 'shield-check' },
      { route: 'console/conformite', libelle: 'Conformité', icone: 'circle-check' }, // tableau du robot mensuel (28/11/2026)
    ],
    collections: ['console_filet'],
    outilsMcp: [],
    dependances: [],
  },
]);

// Les modules `seulJerome` (Console) n'y figurent pas : un client ne peut ni les activer ni les nommer (« Module inconnu »). Un module `gabarit` non plus, quoi qu'il déclare d'autre.
export const IDS_MODULES = geler(MODULES_DECLARES.filter((m) => !m.seulJerome && !m.gabarit).map((m) => m.id));

/** Version de chaque module déclaré (Console, 28/11/2026) : { <id>: 'X.Y.Z' }, dans l'ordre de MODULES_DECLARES (modules `seulJerome` compris). Lu par le tampon de version du serveur. */
export function versionsDesModules() {
  return Object.fromEntries(MODULES_DECLARES.map((m) => [m.id, m.version]));
}

/**
 * Groupes du menu : plusieurs modules techniques montrés comme UN seul bloc dans le menu et dans les Réglages.
 *  id / nom / libelleMenu / iconeMenu : le bloc (« CRM ») ; modules : modules techniques réunis, dans l'ordre de démarrage ;
 *  ordreMenu : routes des entrées du menu, dans l'ordre voulu (elles viennent des écrans des deux modules) ;
 *  sectionsMenu : routes regroupées en blocs du menu (une fine ligne sépare deux blocs non vides) ;
 *  ordreReglages : identifiants des sections de la page Réglages, dans l'ordre voulu (celles qui ne sont pas listées viennent à la fin).
 */
/** Les compteurs du menu relus toutes les minutes quand l'onglet est visible (badges.js, suivreCompteurs) : « Courrier » et « Factures en cours » (08/12/2026). */
export const COMPTEURS_SUIVIS = geler(['courrier.pieces-a-valider', 'achats.factures-a-examiner']);

/** Colonne des modules (23/12/2026, disposition « façon Gmail ») : l'ordre du dessin validé ; un module qui n'y est pas vient après, dans l'ordre du registre. */
/**
 * « + Nouveau » (25/12/2026, spec « bouton unique ») : par bloc de menu, l'ordre des entrées (`ordre`, identifiants des créations déclarées par les modules)
 * et les modules d'un AUTRE bloc dont les créations s'ajoutent ici (`aussi` : « Chantier » reste proposé dans les Achats).
 */
export const CREATIONS_DU_MENU = geler({
  crm: { ordre: ['personne', 'organisation', 'affaire', 'projet'] },
  achats: { ordre: ['facture', 'bon-de-livraison', 'chantier', 'fournisseur'], aussi: ['achatschantiers'] },
  devis: { ordre: ['devis', 'article', 'personne', 'organisation'] },
  comptabilite: { ordre: ['decaissement', 'encaissement', 'societe', 'depense-recurrente'] },
  reseauxsociaux: { ordre: ['idee', 'inspiration', 'relation'] },
});

export const ORDRE_COLONNE = geler(['crm', 'achats', 'chantier', 'devis', 'devisbase', 'comptabilite', 'courrier']);

export const GROUPES_MENU = geler([
  {
    id: 'crm',
    nom: 'Affaires et projets',
    libelleMenu: 'Affaires et projets',
    nomColonne: 'Prospection', // demande de Jérôme du 25/12/2026 : court, il tient dans la colonne des modules ; les Réglages gardent « Affaires et projets »
    iconeMenu: 'users',
    modules: ['affaires', 'projets'],
    ordreMenu: ['crm/accueil', 'crm/personnes', 'crm/organisations', 'crm/affaires', 'projets/projets', 'projets/paiements'],
    // Blocs du menu séparés par une fine ligne (pas de titres de groupes, 18/10/2026) : Accueil | Personnes, Organisations | Affaires, Projets.
    // Une entrée qui n'est pas listée (module éteint) laisse simplement son bloc plus court ; un bloc vide disparaît avec sa ligne.
    sectionsMenu: [['crm/accueil'], ['crm/personnes', 'crm/organisations'], ['crm/affaires', 'projets/projets', 'projets/paiements']],
    ordreReglages: [
      'reglages-etapes', 'reglages-phases', 'reglages-options', 'reglages-modeles-affaire', 'reglages-modeles-projets', 'reglages-objectifs',
      'reglages-offres', 'reglages-secteurs', 'reglages-sources', 'reglages-etiquettes', 'reglages-filtres', 'reglages-debut', 'reglages-projets', 'reglages-fichiers', 'reglages-export-projets', 'reglages-export',
    ],
  },
  {
    // Le module « Chantier » réuni (L6, 25/12/2026) : sa propre ligne dans la colonne, pour les modules « Chantiers » (le suivi) et « Rentabilité chantier ». `menuSeul` : le groupe ne range que le
    // MENU ; « Modules actifs » et les Réglages restent ceux d'avant. Placé avant « Achats » : un module appartient au premier groupe qui le nomme au menu.
    //  aussi     : un second début d'adresse couvert par l'entrée (la vue « Rentabilité » de la même liste) ;
    //  siAbsent  : l'entrée n'existe que si ce module n'est pas actif (la rentabilité seule garde sa ligne « Chantiers ») ;
    //  selonModule : l'entrée ne se montre que si son module le dit (`lireVisibiliteMenu(cle)`, js/os/badges.js) ; cachée tant qu'il ne l'a pas dit.
    id: 'chantier',
    nom: 'Chantier',
    libelleMenu: 'Chantier',
    iconeMenu: 'chart-column',
    menuSeul: true,
    modules: ['achatschantiers', 'rentabilite'],
    rubriques: [
      { titre: null, entrees: [
        { module: 'achatschantiers', chemin: 'achatschantiers/liste', libelle: 'Chantiers', icone: 'folder-kanban', prefixe: 'achatschantiers', aussi: 'rentabilite' },
        { module: 'rentabilite', chemin: 'rentabilite/liste', libelle: 'Chantiers', icone: 'folder-kanban', prefixe: 'rentabilite', siAbsent: 'achatschantiers' },
        { module: 'rentabilite', chemin: 'rentabilite/heures', libelle: 'Heures de la semaine', icone: 'clock', selonModule: 'heures-semaine' },
      ] },
    ],
  },
  {
    // Achats (24/11/2026) : cinq modules techniques réservés à Jérôme, UN seul bloc de menu. Aucune section de Réglages à ranger (leurs réglages sont vides pour l'instant).
    id: 'achats',
    nom: 'Achats',
    libelleMenu: 'Achats',
    iconeMenu: 'euro',
    modules: ['achatsfournisseurs', 'achatschantiers', 'achatsarticles', 'achatsfactures', 'tableauachats'],
    ordreMenu: ['achatsfournisseurs/liste', 'achatschantiers/liste', 'achatsarticles/liste', 'achatsfactures/liste', 'tableauachats/tableau', 'tableauachats/rapports'],
    sectionsMenu: [['achatsfournisseurs/liste', 'achatschantiers/liste', 'achatsarticles/liste', 'achatsfactures/liste', 'tableauachats/tableau', 'tableauachats/rapports']],
    // Menu rangé par métiers (A21, dessin validé par Jérôme le 30/11/2026, « proposition d'avant » avec les améliorations 1 à 5) : quand un groupe a des `rubriques`,
    // le menu montre CES entrées (sous un titre de rubrique) à la place d'une entrée par module. Aucune vue nouvelle : chaque raccourci ouvre un écran existant,
    // avec un filtre allumé par l'adresse (dernier segment : `a-examiner`, `hausses`, `suggestions`) ; les routes et signets d'avant marchent toujours.
    //  module   : l'entrée n'existe que si ce module est actif (une rubrique sans entrée disparaît avec son titre) ;
    //  chemin   : route ouverte ;
    //  prefixe  : l'entrée reste allumée sur tous les écrans du module (une seule par module : l'entrée « de référence ») ;
    //  compteur : { cle, couleur: 'jaune' | 'gris', texte, avant?, apres?, apresUn? } : nombre lu par l'API du module (`lireCompteurMenu(cle)`) ; 0 = coche verte ; inconnu = rien ;
    //             avant / apres : les mots du dessin autour du nombre (« 3 nouvelles ») ; un module peut aussi les donner
    //             lui-même par son API (`motsCompteurMenu(cle)`, ex. « IA 94 » des Articles : le mot « IA » reste hors du registre, verrou R3 de mcp-module.test.js).
    // Menu déplié par familles (proposition C validée par Jérôme le 23/12/2026, remplace les quatre rubriques de métiers) : `familles: true` = le titre est un nom de famille (Factures, Prix, Articles),
    // ses vues sont décalées dessous, toujours visibles ; la dernière rubrique, sans titre, porte les entrées seules. Les trois « Rapprochement … (à venir) » ne sont plus au menu.
    //  court : le mot montré dans le menu, sous le nom de la famille (« En cours ») ; `libelle` reste le nom complet (nom des onglets de travail).
    familles: true,
    rubriques: [
      { titre: 'Factures', entrees: [
        { module: 'achatsfactures', chemin: 'achatsfactures/liste/a-examiner', vue: 'a-controler', libelle: 'Factures en cours', court: 'En cours', icone: 'clock', compteur: { cle: 'achats.factures-a-examiner', couleur: 'jaune', texte: 'en cours' } },
        { module: 'achatsfactures', chemin: 'achatsfactures/liste', vue: 'toutes', libelle: 'Factures', court: 'Toutes', icone: 'file-text', prefixe: 'achatsfactures' },
        { module: 'achatsfactures', chemin: 'achatsfactures/historique', libelle: 'Historique', icone: 'history' },   // H2 (18/12/2026) : sans `prefixe` (celui du module reste sur « Toutes »)
      ] },
      // 235 (27/12/2026) : les bons de livraison ont leur écran, sous « Factures » ; sans `prefixe` : la ligne s'allume par son chemin exact.
      { titre: 'Livraisons', entrees: [
        { module: 'achatsfactures', chemin: 'achatsfactures/bons', libelle: 'Bons de livraison', icone: 'inbox', aussi: 'achatsfactures/bon' },   // D3 : la fiche d'un bon allume cette ligne
      ] },
      { titre: 'Prix', entrees: [
        // Plan C8 (dessin validé le 30/11/2026, point 1) : le nombre de hausses à décider (Poids € A, sans décision), compté par la base ; le nombre seul dans le badge (« 20 »).
        { module: 'tableauachats', chemin: 'tableauachats/prix-en-hausse', libelle: 'Prix en hausse', icone: 'arrow-up', compteur: { cle: 'achats.hausses-a-traiter', couleur: 'jaune', texte: 'hausses à décider' } },
        // « Négociations » : la liste des fournisseurs filtrée sur « À décider », « À négocier » et « En négociation » (le module reste `tableauachats` : c'est lui qui compte). Le nombre jaune
        // = les FOURNISSEURS montrés par ce filtre (même calcul que la liste, achatscommun/statuts-fournisseurs.js).
        { module: 'tableauachats', chemin: 'achatsfournisseurs/liste/negociations', libelle: 'Négociations', icone: 'handshake', compteur: { cle: 'achats.negociations-fournisseurs', couleur: 'jaune', texte: 'fournisseurs avec une négociation en cours' } },
      ] },
      { titre: 'Articles', entrees: [
        { module: 'achatsarticles', chemin: 'achatsarticles/liste', libelle: 'Articles', court: 'Liste', icone: 'tag', prefixe: 'achatsarticles' },
        { module: 'achatsarticles', chemin: 'achatsarticles/liste/suggestions', libelle: 'Articles à rapprocher', court: 'À rapprocher', icone: 'link', compteur: { cle: 'achats.articles-suggestions', couleur: 'gris' } },
      ] },
      { titre: null, entrees: [
        { module: 'achatsfournisseurs', chemin: 'achatsfournisseurs/liste', libelle: 'Fournisseurs', icone: 'building-2', prefixe: 'achatsfournisseurs' },
        { module: 'tableauachats', chemin: 'tableauachats/tableau', libelle: 'Tableau de bord des achats', icone: 'chart-column', prefixe: 'tableauachats' },
        // 195 (24/12/2026) : le rapport par catégorie ; sans `prefixe` : il s'allume par son chemin exact, seul.
        { module: 'tableauachats', chemin: 'tableauachats/rapports', libelle: 'Rapports', icone: 'columns-3' },
      ] },
    ],
    ordreReglages: [],
  },
  {
    // Comptabilité (25/12/2026, demande de Jérôme) : UN bouton dans la colonne des modules, deux « fiches » dans son menu : Trésorerie (ses 3 rubriques titrées du 16/12/2026, inchangées)
    // puis Prévisionnel. `menuSeul` : le groupe ne range que le MENU ; « Modules actifs », Réglages › Trésorerie et Réglages › Prévisionnel restent ceux de chaque module (groupeDuModule
    // l'ignore). CHAQUE entrée porte son `module` (blocsDuMenu ne garde que les entrées des modules actifs, donc jamais ceux que le compte n'a pas le droit de voir) ; `fiche` = le titre
    // du bloc dans le menu. « Échéancier » porte le préfixe : une adresse inconnue du module l'allume ; les autres s'allument par leur chemin exact (entreesAllumees).
    id: 'comptabilite',
    nom: 'Comptabilité',
    libelleMenu: 'Comptabilité',
    iconeMenu: 'briefcase', // ni l'euro (Achats) ni un écran précis
    menuSeul: true,
    modules: ['tresorerie', 'previsionnel'],
    rubriques: [
      { fiche: 'Trésorerie', titre: 'Suivre l’argent', entrees: [
        { module: 'tresorerie', chemin: 'tresorerie/tableau', libelle: 'Échéancier', icone: 'calendar', prefixe: 'tresorerie' },
        { module: 'tresorerie', chemin: 'tresorerie/historique', libelle: 'Historique', icone: 'history' },   // H1 (17/12/2026) : tous les changements, juste sous « Échéancier »
      ] },
      { fiche: 'Trésorerie', titre: 'Prévoir', entrees: [
        { module: 'tresorerie', chemin: 'tresorerie/prevision', libelle: 'Solde à venir', icone: 'chart-column' },
      ] },
      { fiche: 'Trésorerie', titre: 'Références', entrees: [
        { module: 'tresorerie', chemin: 'tresorerie/societes', libelle: 'Sociétés', icone: 'building-2' },
        { module: 'tresorerie', chemin: 'tresorerie/repetitions', libelle: 'Dépenses récurrentes', icone: 'refresh-cw' },
      ] },
      { fiche: 'Prévisionnel', titre: null, entrees: [
        { module: 'previsionnel', chemin: 'previsionnel/tableau', libelle: 'Tableau', nomPage: 'Prévisionnel', icone: 'columns-3', prefixe: 'previsionnel' },
      ] },
    ],
  },
  {
    // « Visites » est rangé dans le bloc Devis du menu (dessin 4 : Devis, Visites, Relances, Statistiques). `siActif` : le groupe n'existe QUE si les Visites sont allumées ;
    // sans elles, les menus du Devis et du Devis 0.2.0 sont exactement ceux d'avant.
    id: 'devis',
    nom: 'Devis',
    libelleMenu: 'Devis',
    iconeMenu: 'file-text',
    menuSeul: true,
    siActif: 'visites',
    modules: ['devis', 'devisbase', 'visites'],
    ordreMenu: ['devis/liste', 'crm/personnes', 'devisbase/catalogue', 'visites/liste', 'devis/relances', 'devis/statistiques'],
  },
]);

/**
 * Interrupteurs : un seul nom (champ `modules` d'un client, outil « nouveau client ») qui allume ou éteint plusieurs modules techniques.
 * `crm: true` = `affaires` ET `projets`. Les identifiants techniques restent acceptés tels quels ; une valeur écrite pour un module précis
 * (affaires ou projets) l'emporte sur l'interrupteur (un client déjà réglé { affaires: true, projets: false } ne change pas).
 */
export const INTERRUPTEURS = geler({ crm: ['affaires', 'projets'] });

/** Identifiants techniques derrière un nom d'interrupteur ou de module : « crm » -> [affaires, projets] ; « veille » -> [veille] ; inconnu -> [tel quel]. */
export function modulesDeNom(nom) {
  return Object.prototype.hasOwnProperty.call(INTERRUPTEURS, nom) ? [...INTERRUPTEURS[nom]] : [identifiantActuel(nom)];
}

/** Groupe d'un module technique (objet de GROUPES_MENU : un seul bloc au menu, aux Réglages et dans « Modules actifs »), ou null s'il forme son propre bloc. Les groupes `menuSeul` ne comptent pas. */
export function groupeDuModule(idModule) {
  const g = GROUPES_MENU.find((x) => !x.menuSeul && x.modules.includes(idModule));
  return g ?? null;
}

/** Anciens identifiants de modules -> identifiant actuel (champ `modules` des fiches client écrites avant le renommage). */
export const ANCIENS_IDENTIFIANTS = geler({ journal: 'automatisations' });
/** Anciens premiers segments de route -> segment actuel (signets et liens écrits avant le renommage). */
export const ANCIENS_PREFIXES = geler({ journal: 'automatisations' });

/** Identifiant actuel d'un module à partir d'un identifiant ancien ou actuel (inconnu : renvoyé tel quel). */
export function identifiantActuel(id) {
  return Object.prototype.hasOwnProperty.call(ANCIENS_IDENTIFIANTS, id) ? ANCIENS_IDENTIFIANTS[id] : id;
}

/** Route écrite avec un ancien préfixe (journal/historique) -> route actuelle (automatisations/historique) ; sinon renvoyée telle quelle. */
export function routeModernisee(route) {
  const morceaux = String(route ?? '').split('/');
  const premier = morceaux[0];
  if (!Object.prototype.hasOwnProperty.call(ANCIENS_PREFIXES, premier)) return route;
  return [ANCIENS_PREFIXES[premier], ...morceaux.slice(1)].join('/');
}

/** Déclaration d'un module par son identifiant, ou null. */
export function moduleDeclare(id) {
  return MODULES_DECLARES.find((m) => m.id === id) ?? null;
}

/** Déclaration du module qui gère les routes commençant par ce segment (crm, projets…), ou null. */
export function moduleDeRoute(segment) {
  return MODULES_DECLARES.find((m) => m.prefixe === segment) ?? null;
}

/**
 * Lit le champ `modules` d'une fiche client et le range : { demandes, erreurs }.
 * `demandes` = identifiants connus mis à `true` ; les identifiants inconnus et les valeurs autres que `true` sont ignorés
 * (une inconnue est signalée dans `erreurs`, pas une valeur à `false`).
 */
export function lireModulesDemandes(fiche) {
  const brut = fiche && typeof fiche === 'object' ? fiche.modules : undefined;
  const erreurs = [];
  if (brut === undefined || brut === null) return { demandes: [], erreurs };
  if (typeof brut !== 'object' || Array.isArray(brut)) {
    return { demandes: [], erreurs: ['Le champ « modules » doit être un objet, par exemple { affaires: true, projets: false }.'] };
  }
  for (const cle of Object.keys(brut)) {
    if (!IDS_MODULES.includes(cle) && !Object.prototype.hasOwnProperty.call(ANCIENS_IDENTIFIANTS, cle) && !Object.prototype.hasOwnProperty.call(INTERRUPTEURS, cle)) erreurs.push(`Module inconnu : « ${cle} ».`);
  }
  // Migration douce : un ancien identifiant à `true` active le module actuel, sauf si la fiche dit déjà autre chose pour le nouveau (true ou false).
  const effectif = (id) => {
    const valeur = brut[id];
    if (valeur !== undefined && valeur !== null) return valeur;
    if (Object.entries(ANCIENS_IDENTIFIANTS).some(([ancien, actuel]) => actuel === id && brut[ancien] === true)) return true;
    // Interrupteur « crm » : à `true`, il allume affaires et projets, sauf si la fiche dit déjà autre chose pour le module précis.
    if (Object.entries(INTERRUPTEURS).some(([nom, ids]) => ids.includes(id) && brut[nom] === true)) return true;
    return valeur;
  };
  return { demandes: IDS_MODULES.filter((id) => effectif(id) === true), erreurs };
}

/**
 * Vérifie une liste de modules demandés. Renvoie { ok, actifs, erreurs } :
 * `actifs` = ceux qui peuvent vraiment être activés (dans l'ordre de démarrage) ; `erreurs` = pourquoi les autres sont refusés.
 * Un module dont une dépendance n'est pas active est refusé (et ceux qui en dépendent, en cascade).
 * `maison` (27/11/2026, js/os/maison-modules.js) : réglage `modules` d'une maison (déploiement à part d'un client) ; les modules `seulJerome` y sont permis
 * (modules Achats), SAUF la Console, jamais activable. Sans cette option (plateforme des clients) : rien ne change, tout module `seulJerome` est refusé.
 * `essai` (27/12/2026, module témoin) : le mode d'essai, faux par défaut. Un module `gabarit` est refusé AVANT toute autre règle, avec ou sans `maison`, tant que `essai` n'est pas
 * exactement `true`. Ce fichier est copié tel quel vers le serveur : il ne lit lui-même aucun signal, le mode d'essai lui arrive en paramètre (un seul appelant le passe : js/main.js).
 * Pour tout module qui n'est pas `gabarit`, l'option ne change rien.
 */
export function verifierActivation(demandes, { maison = false, essai = false } = {}) {
  const demandes_ = new Set(demandes);
  const actifs = [];
  const erreurs = [];
  for (const m of MODULES_DECLARES) {
    if (!demandes_.has(m.id)) continue;
    if (m.gabarit && essai !== true) { erreurs.push(`Le module « ${m.nom} » est un module d'exemple : il ne s'allume dans aucun espace.`); continue; }
    if (m.seulJerome && (!maison || m.id === 'console')) { erreurs.push(`Le module « ${m.nom} » est réservé à Jérôme : il ne peut pas être activé chez un client.`); continue; }
    // Modules qui ne s'allument jamais ensemble (Devis 0.2.0 / Devis 0.1.0, 28/11/2026) : le plus ancien, déjà accepté, gagne.
    const enConflit = (m.incompatibles ?? []).filter((d) => actifs.includes(d));
    if (enConflit.length) {
      const noms = enConflit.map((d) => `« ${moduleDeclare(d).nom} »`).join(', ');
      erreurs.push(`Le module « ${m.nom} » ne s'allume pas avec ${noms} : un seul des deux.`);
      continue;
    }
    const manquantes = m.dependances.filter((d) => !actifs.includes(d));
    if (manquantes.length) {
      const noms = manquantes.map((d) => moduleDeclare(d).nom).join(', ');
      erreurs.push(`Le module « ${m.nom} » ne peut pas être activé sans : ${noms}.`);
    } else {
      actifs.push(m.id);
    }
  }
  return { ok: erreurs.length === 0, actifs, erreurs };
}

/** Modules actifs d'un client d'après sa fiche `clients/<client>` (peut être null) : { actifs, erreurs }. Aucun champ = aucun module actif. */
export function modulesActifsDuClient(fiche) {
  const lu = lireModulesDemandes(fiche);
  const v = verifierActivation(lu.demandes.filter((id) => !moduleDeclare(id)?.seulJerome));
  return { actifs: v.actifs, erreurs: [...lu.erreurs, ...v.erreurs] };
}

/** Le module de cette route (premier morceau) est-il actif ? Une route sans module connu, ou d'un module inactif, est introuvable. */
export function moduleAccessible(segment, actifs) {
  const m = moduleDeRoute(segment);
  return Boolean(m) && actifs.includes(m.id);
}

/** Premier écran à ouvrir pour un client : le premier écran du premier module actif, ou null s'il n'y en a aucun. */
export function premiereRoute(actifs) {
  // Un module sans écran (Courrier avant la PR 8) n'est jamais un point d'arrivée : on passe au suivant.
  const m = MODULES_DECLARES.find((x) => actifs.includes(x.id) && x.ecrans.length > 0);
  return m ? m.ecrans[0].route : null;
}

/** Onglets d'un module (barre en tête de ses écrans) : [{ route, libelle }], dans `ordreOnglets` s'il existe, sinon dans l'ordre de `ecrans`. Module inconnu : []. */
export function ongletsDuModule(idModule) {
  const m = moduleDeclare(idModule);
  if (!m) return [];
  const liste = m.ecrans.map((e) => ({ route: e.route, libelle: e.libelle }));
  if (!m.ordreOnglets) return liste;
  return [...liste].sort((a, b) => rangOu(m.ordreOnglets, a.route) - rangOu(m.ordreOnglets, b.route));
}

/** Badge déclaré par un module ({ ecran, texte }) ou null. */
export function badgeDuModule(idModule) {
  return moduleDeclare(idModule)?.badge ?? null;
}

/** Route d'arrivée de l'entrée de menu d'un module à badge : l'écran du badge quand `nombre` > 0, sinon l'entrée habituelle. Un lien direct vers un autre écran n'est jamais redirigé. */
export function routeArriveeMenu(entree, nombre) {
  return entree?.badge && nombre > 0 ? entree.badge.ecran : entree?.chemin;
}

/** Noms des outils MCP offerts à un espace : les communs, ceux des modules actifs et, si un module actif déclare `socle: true`, ceux du socle (déjà présents si Affaires est actif : un Set dédoublonne). */
export function outilsMcpActifs(actifs) {
  const noms = new Set([...OUTILS_COMMUNS, ...MODULES_DECLARES.filter((m) => actifs.includes(m.id)).flatMap((m) => m.outilsMcp)]);
  if (MODULES_DECLARES.some((m) => actifs.includes(m.id) && m.socle === true)) for (const n of SOCLE.outilsMcp) noms.add(n);
  return [...noms];
}

/** Toutes les routes d'écran des modules actifs (pour le menu et les tests). */
export function ecransActifs(actifs) {
  return MODULES_DECLARES.filter((m) => actifs.includes(m.id)).flatMap((m) => m.ecrans);
}

// ---------------------------------------------------------------- menu (blocs) et Réglages (méthode A, 2.6.0)

/** Entrée « Clients » du menu d'un espace Devis sans Affaires (même chemin, mot et icône que l'ancienne entrée du portail devis, js/os/portail.js `supplements`). */
export const ENTREE_CLIENTS = Object.freeze({ chemin: 'crm/personnes', libelle: 'Clients', icone: 'user' });

/** Vrai si Devis est actif et que le module qui sert « crm/… » (Affaires) ne l'est pas : les fiches Personnes/Organisations sont alors servies par le socle commun, sous le mot « Clients ». */
export function devisSansAffaires(actifs) {
  return (actifs ?? []).includes('devis') && !moduleAccessible('crm', actifs ?? []);
}

/**
 * Blocs du menu pour les modules actifs : [{ id, libelle, icone, modules, entrees: [{ chemin, libelle, icone }], sections: [[entrée…]] }], dans l'ordre de démarrage.
 * `entrees` contient tous les écrans du bloc (une entrée « horsMenu » porte l'indicateur) ; `sections` ne contient que ce que le menu principal montre. Un bloc sans section n'a pas de place dans le menu.
 * Les modules d'un même groupe (GROUPES_MENU) ne forment qu'un bloc ; les autres ont chacun le leur. Un bloc sans module actif n'existe pas.
 */
export function blocsDuMenu(actifs, { visibles = [], supplements = [], sansMenuSeul = false } = {}) {
  const blocs = [];
  const groupes = GROUPES_MENU.filter((g) => !g.siActif || actifs.includes(g.siActif));
  for (const m of MODULES_DECLARES) {
    if (!actifs.includes(m.id)) continue;
    if (!m.ecrans.length && !m.entreeMenu) continue; // module sans écran : ni bloc ni entrée dans le menu
    const groupe = sansMenuSeul ? groupeDuModule(m.id) : (groupes.find((g) => g.modules.includes(m.id)) ?? null);
    const id = groupe ? groupe.id : m.id;
    let bloc = blocs.find((b) => b.id === id);
    if (!bloc) {
      bloc = { id, libelle: groupe ? groupe.libelleMenu : m.libelleMenu, icone: groupe ? groupe.iconeMenu : m.iconeMenu, ...(groupe?.nomColonne ? { nomColonne: groupe.nomColonne } : {}), modules: [], entrees: [] };
      blocs.push(bloc);
    }
    bloc.modules.push(m.id);
    if (m.entreeMenu) {
      // Une seule entrée pour tout le module ; `prefixe` sert à l'allumer sur chacun de ses écrans. Les écrans restent déclarés (routes servies, onglets) mais hors menu.
      bloc.entrees.push({ chemin: m.entreeMenu, libelle: m.libelleMenu, icone: m.iconeMenu, prefixe: m.prefixe, ...(m.badge ? { module: m.id, badge: m.badge } : {}), ...(m.compteurMenu ? { module: m.id, compteur: m.compteurMenu } : {}), ...(m.horsMenu ? { horsMenu: true } : {}) });
      bloc.entrees.push(...m.ecrans.filter((e) => e.route !== m.entreeMenu).map((e) => ({ chemin: e.route, libelle: e.libelle, icone: e.icone, horsMenu: !(e.auMenu || visibles.includes(e.route)) }))); // `auMenu` : écran toujours au menu (replié comme élargi, jamais dans le menu d'un portail) ; `visibles` : routes que le portail remet au menu
    } else {
      bloc.entrees.push(...m.ecrans.map((e) => ({ chemin: e.route, libelle: e.libelle, icone: e.icone, ...(m.horsMenu ? { horsMenu: true } : {}) })));
    }
  }
  // Espace qui a Devis SANS Affaires (portail devis débranché le 30/11/2026, question 2 de la PR 885 tranchée le 01/12/2026 : aucune fonction perdue) : le menu habituel
  // garde l'entrée « Clients » du portail (écran Personnes du socle commun, crm/personnes, servi hors portail par espace-modules.js et main.js), juste après « Devis ».
  // Dépend des modules actifs, jamais de l'identité : avec Affaires, « Personnes » est déjà au menu et « Clients » n'y est pas.
  if (!visibles.length && devisSansAffaires(actifs)) {
    const bloc = blocs.find((b) => b.modules.includes('devis'));
    if (bloc && !bloc.entrees.some((e) => e.chemin === ENTREE_CLIENTS.chemin)) {
      const i = bloc.entrees.findIndex((e) => e.chemin === 'devis/liste');
      bloc.entrees.splice(i + 1, 0, { ...ENTREE_CLIENTS, horsMenu: false });
    }
  }
  // Portail : les `supplements` (entrées qui ne sont pas des écrans du module, ex. « Clients » = crm/personnes) rejoignent le bloc qui montre déjà une route de `visibles`,
  // et ce bloc suit l'ordre de `visibles`. Sans `visibles` (menu normal), rien ne change.
  if (visibles.length) {
    const cible = blocs.find((b) => b.entrees.some((e) => visibles.includes(e.chemin)));
    if (cible) {
      for (const s of supplements) if (visibles.includes(s.chemin) && !cible.entrees.some((e) => e.chemin === s.chemin)) cible.entrees.push({ chemin: s.chemin, libelle: s.libelle, icone: s.icone, horsMenu: false });
      cible.entrees.sort((a, b) => rangOu(visibles, a.chemin) - rangOu(visibles, b.chemin));
    }
  }
  for (const bloc of blocs) {
    const groupe = groupes.find((g) => g.id === bloc.id);
    if (groupe?.ordreMenu) bloc.entrees.sort((a, b) => rangOu(groupe.ordreMenu, a.chemin) - rangOu(groupe.ordreMenu, b.chemin));
    // Blocs séparés par une ligne : ceux de sectionsMenu, puis les entrées non listées ; les écrans « horsMenu » n'y sont pas et un bloc vide n'existe pas.
    const visibles = bloc.entrees.filter((e) => !e.horsMenu);
    const listes = groupe?.sectionsMenu ? [...groupe.sectionsMenu.map((routes) => visibles.filter((e) => routes.includes(e.chemin))),
      visibles.filter((e) => !groupe.sectionsMenu.some((routes) => routes.includes(e.chemin)))] : [visibles];
    bloc.sections = listes.filter((l) => l.length);
    bloc.titres = bloc.sections.map(() => null);
    // Menu rangé par métiers (A21) : les rubriques remplacent les sections ; `titres` (même ordre que `sections`) porte le titre de chaque rubrique.
    if (groupe?.rubriques) {
      const rubriques = groupe.rubriques.map((r) => ({ fiche: r.fiche ?? null, titre: r.titre, entrees: r.entrees.filter((e) => bloc.modules.includes(e.module) && !(e.siAbsent && bloc.modules.includes(e.siAbsent))).map((e) => ({ ...e })) })).filter((r) => r.entrees.length);
      bloc.sections = rubriques.map((r) => r.entrees);
      bloc.titres = rubriques.map((r) => r.titre);
      // Fiches (Comptabilité) : le titre de fiche est posé sur la première rubrique montrée de chacune, null sur les suivantes.
      if (rubriques.some((r) => r.fiche)) bloc.fiches = rubriques.map((r, i) => (r.fiche !== rubriques[i - 1]?.fiche ? r.fiche : null));
      if (groupe.familles) bloc.familles = true; // noms de familles, vues décalées (Achats)
    }
  }
  return blocs;
}

function rangOu(liste, valeur) {
  const i = liste.indexOf(valeur);
  return i === -1 ? liste.length : i;
}

/**
 * Éléments du menu de la page Réglages, un par bloc de module actif (CRM, Veille, Automatisations, Accès MCP…) :
 * [{ id, libelle, icone, modules, resume, sections: [{ id, libelle, module }], ouvrir }]. `resume` = texte montré quand le bloc n'a aucune section ; `ouvrir` = route de son premier écran.
 * `masques` (A51, 29/11/2026) : modules cachés (reglages_maison/ecran.modules_masques) : leur bloc sort de la liste, comme du menu.
 */
export function reglagesDesModules(actifs, { masques = [] } = {}) {
  return blocsDuMenu(actifs.filter((id) => !masques.includes(id)), { sansMenuSeul: true }).map((bloc) => {
    const groupe = GROUPES_MENU.find((g) => g.id === bloc.id);
    const sections = bloc.modules.flatMap((idModule) => (moduleDeclare(idModule).reglages?.sections ?? []).map((s) => ({ ...s, module: idModule })));
    if (groupe?.ordreReglages) sections.sort((a, b) => rangOu(groupe.ordreReglages, a.id) - rangOu(groupe.ordreReglages, b.id));
    const resume = bloc.modules.map((id) => moduleDeclare(id).reglages?.resume).find(Boolean) ?? '';
    return { id: bloc.id, libelle: bloc.libelle, icone: moduleDeclare(bloc.id)?.reglages?.icone ?? bloc.icone, modules: bloc.modules, resume, sections, ouvrir: bloc.entrees[0]?.chemin ?? null };
  });
}

/**
 * Réglages de l'ESPACE (la coque), montrés avant ceux des modules :
 *  espace  : nom, logo, couleur et thème de l'appareil (tout le monde) ;
 *  membres : qui a accès et avec quel rôle (éditeurs seulement, chez un client) ;
 *  modules : modules allumés (éditeurs seulement ; chez Jérôme, tous le sont) ;
 *  deploiement : étapes d'un déploiement et leur état dans l'espace (éditeurs seulement : les contrôles du serveur leur sont réservés).
 * `editeursSeulement` : un lecteur ne voit pas la section (adresse introuvable). `clientSeulement` : n'existe pas à la racine.
 *  base : connexion à la base des modules Achats (Jérôme seul : `jeromeSeulement`, à la racine seulement ; le serveur et les règles Firestore recontrôlent).
 */
export const SECTIONS_ESPACE = geler([
  { id: 'espace', libelle: 'Mon espace', icone: 'house', editeursSeulement: false, clientSeulement: false },
  { id: 'membres', libelle: 'Membres et rôles', icone: 'users', editeursSeulement: true, clientSeulement: true },
  // Modules actifs (27/11/2026, « applications dans la coque ») : n'est plus une page technique ; dans la maison d'un client, un compte non titulaire y voit ses seuls modules allumés (interrupteursDeLaMaison).
  { id: 'modules', libelle: 'Modules actifs', icone: 'layout-dashboard', editeursSeulement: true, clientSeulement: false },
  // Déploiement (25/10/2026) : la liste des étapes d'un déploiement et leur état dans CET espace (js/os/deploiement.js) ; chez Jérôme comme chez chaque client.
  { id: 'deploiement', libelle: 'Déploiement', icone: 'shield-check', editeursSeulement: true, clientSeulement: false, technique: true },
  // Mes tests (mode test, PR 4) : aperçu et suppression de tous les éléments marqués test ; éditeurs seulement, chez Jérôme comme chez les clients.
  { id: 'tests', libelle: 'Mes tests', icone: 'flask-conical', editeursSeulement: true, clientSeulement: false, technique: true },
  // Connexion à la base (24/11/2026, modules Achats) : adresse, clé publique et adresses d'automatisations ; Jérôme seul, à la racine seulement (`jeromeSeulement` : jamais chez un client, même pour lui).
  { id: 'base', libelle: 'Connexion à la base', icone: 'link', editeursSeulement: true, clientSeulement: false, jeromeSeulement: true, technique: true },
  // Lecture IA (PR R-C2, 16/12/2026) : « Taux de réussite de la lecture IA » ; Jérôme seul (étiquette « toi seul »), à la racine ou dans une maison, jamais sur la plateforme
  // des clients ; le serveur contrôle l'identité à chaque appel (actions ecarts_* et erreurs_*). Écran chargé à l'ouverture (js/os/lecture-ia-ecran.js).
  { id: 'lecture-ia', libelle: 'Lecture IA', icone: 'sparkles', editeursSeulement: true, clientSeulement: false, jeromeSeulement: true, technique: true, etiquette: 'toi seul' },
  // `technique` (27/11/2026) : page technique, cachée à un compte non titulaire dans la maison d'un client (js/os/acces-reserve.js, pagesTechniquesCachees).
]);

/** Sections d'espace visibles : `chezClient` (plateforme) ou racine ; `editeur` = le compte peut écrire (à la racine, toujours vrai) ; `jerome` = le compte est celui de Jérôme (sections `jeromeSeulement` : à la racine seulement, jamais chez un client).
 *  `techniques` (27/11/2026) : faux = sections `technique` cachées (maison d'un client, compte non titulaire) ; vrai par défaut : rien ne change ailleurs. */
export function sectionsEspaceVisibles({ chezClient, editeur, jerome = false, techniques = true }) {
  return SECTIONS_ESPACE.filter((s) => (chezClient || !s.clientSeulement) && (editeur || !s.editeursSeulement) && (!s.jeromeSeulement || (jerome === true && !chezClient)) && (techniques !== false || !s.technique));
}

/** Interrupteurs montrés dans « Modules actifs » : un par bloc du menu (CRM = affaires + projets), allumé si son premier module l'est. */
export function interrupteursDuClient(actifs) {
  const vus = new Set();
  const lignes = [];
  for (const m of MODULES_DECLARES) {
    if (m.seulJerome || m.gabarit) continue; // jamais un interrupteur : la Console n'est pas activable chez un client ; un module d'exemple (`gabarit`) non plus
    const groupe = groupeDuModule(m.id);
    const id = groupe ? groupe.id : m.id;
    if (vus.has(id)) continue;
    vus.add(id);
    const ids = groupe ? groupe.modules : [m.id];
    lignes.push({ id, libelle: groupe ? groupe.nom : m.nom, modules: ids, actif: actifs.includes(ids[0]), complet: ids.every((x) => actifs.includes(x)) });
  }
  return lignes;
}

/**
 * « Modules actifs » dans une MAISON (déploiement à part d'un client, CRM racine), 27/11/2026. Mêmes lignes que interrupteursDuClient (une par bloc du menu), avec :
 *  - les modules `seulJerome` activables dans une maison (les modules Achats) ; la Console n'y figure jamais (elle ne s'allume pas par le réglage) ;
 *  - l'état VRAI : un bloc est allumé dès qu'un de ses modules l'est (`complet` = tous) ;
 *  - `catalogue` vrai (le titulaire seul, js/os/acces-reserve.js) : tout le catalogue, allumé ou éteint ; faux (les autres comptes) : seulement les lignes allumées,
 *    et dans un bloc seulement ses modules ALLUMÉS (`modules`), sans la mention « une partie seulement » (`complet` vrai) : un client ne lit jamais le nom d'un module qu'il n'a pas.
 */
export function interrupteursDeLaMaison(actifs, { catalogue = false } = {}) {
  const vus = new Set();
  const lignes = [];
  for (const m of MODULES_DECLARES) {
    if (m.id === 'console' || m.gabarit) continue; // un module d'exemple (`gabarit`) n'est jamais dans « Modules actifs », même pour le titulaire, même en mode d'essai
    const groupe = groupeDuModule(m.id);
    const id = groupe ? groupe.id : m.id;
    if (vus.has(id)) continue;
    vus.add(id);
    const ids = groupe ? groupe.modules : [m.id];
    const actif = ids.some((x) => actifs.includes(x));
    if (!actif && catalogue !== true) continue;
    const allumes = ids.filter((x) => actifs.includes(x));
    lignes.push(catalogue === true
      ? { id, libelle: groupe ? groupe.nom : m.nom, modules: ids, actif, complet: allumes.length === ids.length }
      : { id, libelle: groupe ? groupe.nom : m.nom, modules: allumes, actif: true, complet: true });
  }
  return lignes;
}

/** Route des Réglages (sans préfixe) -> { type: 'espace' | 'module', id } ; page d'arrivée (aucun identifiant) : première section d'espace. */
export function cibleReglages(segs, { espaces, modules }) {
  const id = segs[0] === 'reglages' ? segs[1] : undefined;
  if (!id) return espaces.length ? { type: 'espace', id: espaces[0].id } : (modules.length ? { type: 'module', id: modules[0].id } : null);
  if (espaces.some((s) => s.id === id)) return { type: 'espace', id };
  if (modules.some((m) => m.id === id)) return { type: 'module', id };
  return null;
}
