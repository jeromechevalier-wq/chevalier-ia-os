// Fonctions Cloud (2e génération, Paris). `mcp` : serveur MCP, joint par https://<projet>.web.app/mcp
// (réécriture Hosting). `porte` : porte des workflows n8n, jointe par https://<projet>.web.app/porte (réécriture Hosting).
// Chantier 0 (25/11/2026) : aucun nom de projet ni compte dans ce fichier. Le projet vient de Google (GCLOUD_PROJECT, securite/maison.js) ; les comptes de service se calculent
// avec compteDeService (projet courant, posé par firebase-tools à la découverte) ; comptes, adresse de n8n et projet lié sont dans la fiche reglages_maison/maison (securite/reglages-maison.js). L'invocation est publique côté Google : la porte est le jeton « cia_… » (securite/jetons.js) ou la connexion Google (oauth/).
import { onRequest, onCall, HttpsError } from 'firebase-functions/v2/https';
import { onSchedule } from 'firebase-functions/v2/scheduler';
import { defineSecret } from 'firebase-functions/params';
import { getApps, initializeApp } from 'firebase-admin/app';
import { getFirestore, FieldValue, Timestamp } from 'firebase-admin/firestore';
import { creerGestionnaire, baseLienMaison } from './mcp/gestionnaire.js';
import { OUTILS_ACHATS } from './mcp/outils/achats.js';
import { OUTILS_COURRIER } from './mcp/outils/courrier.js';
import { OUTILS_TRESORERIE } from './mcp/outils/tresorerie.js';
import { OUTILS_ECHEANCES } from './mcp/outils/echeances.js';
// gabarit:debut import-outils
import { OUTILS_TEMOIN } from './mcp/outils/temoin.js';
// gabarit:import-outils
import { OUTILS_DEVISBASE } from './mcp/outils/devis-base.js';
import { adresseFonction, adresseSite, compteDeService, projetCourant, reserveParDefaut } from './securite/maison.js';
import { texteDe, comptesAutorises, comptesJeromeSeul, comptesTresorerie, comptesPrevisionnel, emailDans, lireReglagesMaison } from './securite/reglages-maison.js';
import { creerAccesFirestore } from './coeur/donnees.js';
import { creerMagasin } from './securite/jetons.js';
import { creerLimiteur } from './securite/limites.js';
import { lireSecretJetons } from './securite/secret.js';
import { creerRouteurOauth } from './oauth/routeur.js';
import { creerVerificateurIdentite } from './oauth/identite-google.js';
import { creerGestionnairePorteCrm } from './porte.js';
import { creerGestionnaireTableauCrm } from './tableaudebord.js';
import { creerAppelAccorderAcces, ligneDeJournalBase, COMPTES_BASE } from './base/acces-appel.js';
import { brancherApresEcriture, creerGestionnaireBasePorte, creerLecteurConfiguration, creerLecteurCleN8n, creerLecteurCleCopie, creerStockageGcs, ligneDeJournalPorte } from './base/porte-base.js';
import { creerServiceLecture, ligneDeJournalLecture } from './base/lecture-courrier.js';
import { creerServiceLectureBl, ligneDeJournalLectureBl } from './base/lecture-bl.js';
import { creerRoutineFond } from './base/relecture-fond-routine.js';
import { creerServicePont, ligneDeJournalPont } from './base/pont-tresorerie.js';
import { creerServiceCarnetsPassage, ligneDeJournalCarnets } from './base/carnets-passage.js';
import { creerServiceControleRepartition, ligneDeJournalRepartition } from './base/repartition-controle.js';
import { creerServiceAjout } from './base/ajout-facture.js';
import { creerServiceRegles } from './base/regles-ia.js';
import { creerServiceReglesCases } from './base/regles-ia-cases.js';
import { creerServiceReglesBloc } from './base/regles-ia-bloc.js';
import { creerServiceRelectureCode } from './base/relecture-code-lot.js';
import { creerServiceEcarts } from './base/ecarts-lecture.js';
import { creerServiceAliasClient } from './base/alias-client.js';
import { creerServiceErreurs } from './base/erreurs-connues.js';
import { creerServiceSuggestions } from './base/suggestions-articles.js';
import { creerServicePrevisionnel } from './base/previsionnel-base.js';
import { creerServiceEcheances } from './base/echeances-base.js';
// gabarit:debut import-service
import { creerServiceTemoin } from './base/temoin-base.js';
// gabarit:import-service
import { creerGestesEcheances } from './base/echeances-assistant.js';
import { creerServiceCourrielEcheances, courrielEcheancesBranche, ligneDeJournalEcheancesCourriel, MESSAGE_ALERTE_ECHEANCES } from './base/echeances-courriel.js';
import { creerOuvreurCloudSql } from './base/cloudsql.js';
import { creerAssistantAchats } from './base/assistant-achats.js';
import { creerServiceLectureAssistant } from './base/assistant-lecture.js';
import { creerBranchementAssistant } from './assistant-branchement.js';
import { avecSecondeAdresse } from './adresses.js';
import { creerServiceAchatsBase, ligneDeJournalAchatsBase } from './base/achats-base.js';
import { creerPorteComptageMensuel, ligneDeJournalComptage } from './base/comptage-mensuel.js';
import { creerServiceRechercheAchats, avecRecherche, rechercheDeLAssistant } from './base/recherche-achats.js';
import { creerServiceCompteursMenu } from './base/compteurs-menu.js';
import { creerServicePageFacture } from './base/page-facture.js';
import { creerServiceControlesFactures } from './base/controles-factures.js';
import { creerServiceRecalculControles, ligneDeJournalRecalcul } from './base/controles-recalcul.js';
import { creerServiceHistoriqueAchats } from './base/historique-achats.js';
import { creerServiceInterrupteurComptage } from './base/interrupteur-comptage.js';
import { creerServiceRattrapageReperesFactures } from './base/factures-reperes-rattrapage.js';
import { creerRoutineCadresScans } from './base/cadres-scans-reception.js';
import { creerServiceRepereLot } from './base/factures-reperes-lot.js';
import { creerServiceRefaireCadres } from './base/factures-reperes-refaire.js';
import { creerServiceCourrierActions } from './base/courrier-actions.js';
import { creerServiceTresorerie } from './base/tresorerie-base.js';
import { creerServiceTiers, ligneDeJournalTiers } from './base/tiers-copie.js';
import { creerServiceCreations } from './base/tiers-creation.js';
import { creerServiceEnvois } from './base/tiers-envoi.js';
import { creerBranchementEnvoi, pageRetour, NOM_FONCTION_RETOUR } from './base/tiers-envoi-branchement.js';
import { creerServiceCourrielApp, ligneDeJournalCourrielApp } from './base/courriel-app.js';
import { creerServiceCopieTresorerie, ligneDeJournalCopie, MESSAGE_ALERTE_COPIE_ECHEC } from './base/tresorerie-copie.js';
import { creerServiceCourriel, etatCourriel, ligneDeJournalCourriel, MESSAGE_ALERTE_COURRIEL } from './base/tresorerie-courriel.js';
import { creerServiceSauvegardeDrive, etatSauvegarde, DELAI_FONCTION_SECONDES } from './base/tresorerie-sauvegarde-nuit.js';
import { deposer as deposerDrive, obtenirJetonDrive } from './base/tresorerie-sauvegarde-drive.js';
import { PLANNING_SAUVEGARDE } from './base/tresorerie-sauvegarde-rotation.js';
import { creerAssistantCourrier } from './base/assistant-courrier.js';
import { creerServiceSauvegardeClient, DELAI_FONCTION_SECONDES as DELAI_SAUVEGARDE_CLIENT } from './sauvegarde-client/depot.js';
import { creerServiceAccord } from './sauvegarde-client/accord.js';
import { maisonPreparee } from './sauvegarde-client/maisons-preparees.js';
import { modulesActifsMaison } from './mcp/outils-maison.js';
import { creerChercheurEntreprise } from './base/annuaire-entreprises.js';
import { getAuth } from 'firebase-admin/auth';
import { creerAppelSaisie, ligneDeJournalSaisie } from './tableaudebord-saisie.js';
import { creerAppelDecider, ligneDeJournalDecision } from './automatisations/decider-appel.js';
import { creerAppelRenommer, ligneDeJournalRenommer } from './automatisations/renommer-appel.js';
import { creerAdaptateur } from '../partage/porte/adaptateur.js';
import { creerServiceVeille } from './veille/service.js';
import { creerAppelVeille } from './veille/appel.js';
import { creerServiceBuffer } from './reseauxsociaux/service.js';
import { creerAppelBuffer, creerAppelReleve } from './reseauxsociaux/appel.js';
import { releverMesures } from './reseauxsociaux/mesures.js';
import { creerAppelDevis, ligneDeJournalDevis } from './devis-appel.js';
import { creerAppelVillage, ligneDeJournalVillage } from './village-appel.js';
import { creerVillageOr } from './coeur/village-or.js';
import { creerVerificateurAchat } from './base/village-achats.js';
import { creerDevisBase } from './base/devis-base.js';
import { creerAppelDevisBase, ligneDeJournalDevisBase } from './devisbase-appel.js';
import { creerCrmsqlBase } from './base/crmsql-base.js';
import { creerAppelCrmsqlBase, ligneDeJournalCrmsqlBase } from './crmsqlbase-appel.js';
import { creerVisitesBase, creerVisitesOuvertes, ACTION_PDF } from './base/visites-base.js';
import { creerAppelVisitesBase, ligneDeJournalVisites } from './visitesbase-appel.js';
import { creerAssistantVisites } from './base/visites-assistant.js';
import { creerVisitesPdf, creerLecteurEnteteVisites } from './base/visites-pdf.js';
import { OUTILS_VISITES } from './mcp/outils/visites.js';
import { lireReglageDevisEcran, lireReglageMaisonEcran, lireIdentiteAchats, lireFicheIdentiteLegale } from './coeur/config.js';
import { onDocumentUpdated } from 'firebase-functions/v2/firestore';
import { creerAppelDevisPdf, creerAppelDevisPdfLien, ligneDeJournalDevisPdf } from './devis/pdf-appel.js';
import { creerDeclencheurPdf } from './devis/pdf-declencheur.js';
import { creerAppelDocument, ligneDeJournalDocuments } from './documents/appel.js';
import { creerGestionnaireDepot } from './coeur/depot-lien.js';
import { stockageDuProjet, bucketDuProjet } from './devis/stockage-projet.js';
import { creerSortieN8n } from './coeur/n8n-sortie.js';
import { creerAppelPreparerEmail, creerAppelEtatPreparerEmail } from './devis-email-appel.js';
import { creerAppelRdvEtat, creerAppelRdvEnvoyer } from './rdv-appel.js';
import { creerSmsDirect, creerGestionnaireReponses, verifierConnexion } from './coeur/sms-direct.js';
import { creerConnexionSms } from './coeur/connexion-sms.js';
import { creerEcrivainSecrets } from './securite/ecrire-secret.js';
import { creerAppelRdvConnexion } from './rdv-connexion-appel.js';
import { creerLecteurSecrets } from './securite/secrets.js';
import { avecOrigineProduction, avecOrigineProductionHttp, SERVEUR_TEST_EN_SERVICE, enModeEssai } from './securite/environnements.js';
import { creerGestionnaireBasePorteTest } from './base/porte-serveur-test.js';
import { convertirHtmlEnPdf } from './devis/chromium.js';
import { copieInterne, administrateur, Refus } from './automatisations/appels.js';
import { etatModule, sansN8n } from './automatisations/service-absent.js';
import { creerLecteurN8n } from '../partage/automatisations/n8n.js';
import { creerAppelDeploiement, ligneDeJournalDeploiement } from './deploiement-appel.js';
import { VERSION_SERVEUR } from './version.js';
import { creerAppelConsole, creerAppelConsoleVersions, creerAppelConsoleBatiments, creerAppelConsoleConformite, ligneDeJournalConsole } from './console/appel.js';
import { lireConformite, creerPorteRobotConformite, actionsRobotConformite, ligneDeJournalRobot } from './console/conformite.js';
import { lireVersionsBatiments } from './console/versions.js';
import { lireBatimentsConsole } from './console/batiments.js';
import { releverBatiments, ligneDeJournalReleve } from './console/releve.js';
import { ligneAlerteReleve } from './console/alerte-releve.js';
import { tamponnerVersion, versionApplication } from './coeur/tampon-version.js';
import { creerAppelPilotageLire, creerAppelPilotageEnregistrer, ligneDeJournalPilotage } from './pilotage/appel.js';
import { creerServicePilotage } from './pilotage/service.js';
import { creerAssistantPilotage } from './pilotage/assistant.js';
import { creerConnecteurPostgres } from './pilotage/postgres.js';

// Serveur de test (PR 1, 06/12/2026, spec « environnement-test » C1) : TOUTE fonction appelable de production passe par cette fabrique (aucun appel direct à onCall dans ce fichier : un test le verrouille).
// Elle refuse, avant tout le reste, un appel venu du site de test (en-tête Origin) ; les basePorte et depotdocument HTTP font de même par `avecOrigineProductionHttp`.
// Ce n'est qu'une barrière de navigateur : les vraies barrières sont les droits des comptes de service et CONNECT sur la base (securite/environnements.js).
// `K_SERVICE` : nom du service Cloud Run de la fonction qui refuse (jamais une valeur de la demande).
const journalOrigine = (e) => process.stdout.write(`${JSON.stringify({ ...e, fonction: process.env.K_SERVICE ?? null })}\n`);
const onCallProduction = (options, gestionnaire) => onCall(options, avecOrigineProduction(gestionnaire, { journal: journalOrigine }));

const magasin = creerMagasin({ lire: lireSecretJetons() });
const donnees = creerAccesFirestore();
const limiteur = creerLimiteur({ donnees });
const oauth = creerRouteurOauth({ donnees, verifierIdToken: creerVerificateurIdentite() });
// Seconde adresse « /assistant » (26/12/2026), lecture seule, avec sa propre autorisation. `serviceLectureAssistant` est défini plus bas : fonction paresseuse.
const porteAssistant = creerBranchementAssistant({ donnees, verifierIdToken: creerVerificateurIdentite(), limiteur, lire: () => serviceLectureAssistant });

// Sortie vers n8n (adresse et secret lus dans Secret Manager à l'appel, jamais liés au déploiement) : l'écran ET l'assistant (MCP) ne font que demander un BROUILLON d'e-mail.
const sortieN8nDevis = creerSortieN8n({ lireSecret: creerLecteurSecrets() });

export const mcp = onRequest(
  {
    region: 'europe-west9',
    maxInstances: 3,
    memory: '512MiB', // « relire par le code » et « refaire les cadres » ouvrent les PDF des factures dans ce processus (22/12/2026)
    timeoutSeconds: 120,
    invoker: 'public',
    cors: false,
    // Compte dédié : « Utilisateur Cloud Datastore » (Firestore), « Accesseur de secrets » sur MCP_JETONS et sur les deux secrets du brouillon d'e-mail (N8N_DEVIS_EMAIL_*), « Créateur d'objets Storage » (dépôt de texte) ; « Lecteur des objets Storage » et « Créateur de jetons du compte de service » sur lui-même sont À DONNER pour le lien signé du PDF officiel (docs/securite-et-pannes.md, section 12), sans quoi l'outil rend seulement le lien du devis. Tableau de bord (outils lister_tableau_de_bord et lire_tableau_de_bord, lecture seule, super admin seulement) : « Accesseur de secrets » sur SUPABASE_INDICATEURS est À DONNER à ce compte par Jérôme (docs/securite-et-pannes.md), sans quoi toutes les tuiles répondent « n'a pas pu être lue ».
    serviceAccount: compteDeService('mcp-serveur'),
  },
  // Outils Achats : proposés seulement dans une maison dont reglages_maison/ecran liste « achatsfactures » (sans ce champ, chez Jérôme, rien ne change).
  // Outils du catalogue de vente (Devis 0.2.0, PR 4) : seulement si « devisbase » est listé ; ils appellent le MÊME service que l'écran (serviceDevisBase, une porte par action).
  // Le compte `mcp-serveur` a besoin, dans la maison qui a la base, des mêmes droits que pour les Achats de l'assistant (« Client Cloud SQL », accès au secret de la porte) :
  // rien de nouveau si les Achats de l'assistant marchent déjà (à confirmer). Le signal Firestore (devisbase_signaux) est écrit par le même `signaler` que l'écran.
  avecSecondeAdresse(creerGestionnaire({ magasin, donnees, limiteur, oauth, stockage: stockageDuProjet, sortieEmail: sortieN8nDevis, pilotage: () => assistantPilotage, achats: () => ({ ...assistantAchats, rechercher: rechercheDeLAssistant(rechercheAchats) }), outilsAchats: OUTILS_ACHATS, courrier: () => assistantCourrier, outilsCourrier: OUTILS_COURRIER, tresorerie: () => serviceTresoreriePorte, outilsTresorerie: OUTILS_TRESORERIE, devisBase: () => serviceDevisBase, outilsDevisBase: OUTILS_DEVISBASE, visites: () => assistantVisites, outilsVisites: OUTILS_VISITES, echeances: () => gestesEcheances, outilsEcheances: OUTILS_ECHEANCES, modulesNeufs, enEssaiGabarit: () => enModeEssai(), lienDepot: true }), porteAssistant), // « /assistant » à part, tout autre chemin : 404. `assistantPilotage`, `assistantAchats` et `serviceDevisBase` sont définis plus bas : fonctions paresseuses, sinon ReferenceError au démarrage
);

export const porte = onRequest(
  {
    region: 'europe-west9',
    maxInstances: 3,
    memory: '256MiB',
    timeoutSeconds: 60,
    invoker: 'public',
    cors: false,
    // Compte dédié : seulement « Utilisateur Cloud Datastore » (Firestore) et « Accesseur de secrets » sur N8N_API_KEY.
    serviceAccount: compteDeService('porte-serveur'),
  },
  creerGestionnairePorteCrm(),
);

// `tableaudebord` : porte des scripts GitHub (surveillance des clés, des sauvegardes) qui écrivent leurs relevés dans la base, jointe par
// https://chevalier-ia-os.web.app/tableau-de-bord (réécriture Hosting). Clé « cle-tdb.interne.… » (outil scripts/cles.js, --usage tableaudebord). Même compte que la porte :
// aucun droit de plus, et aucun secret lu.
export const tableaudebord = onRequest(
  {
    region: 'europe-west9',
    maxInstances: 3,
    memory: '256MiB',
    timeoutSeconds: 60,
    invoker: 'public',
    cors: false,
    serviceAccount: compteDeService('porte-serveur'),
  },
  creerGestionnaireTableauCrm(),
);

// `tableaudebordSaisir` : appelée par l'écran Tableau de bord (saisir une date d'échéance ou une valeur). Contrôle l'appelant (mêmes comptes que `veille`), puis écrit
// l'indicateur ET la ligne d'historique en un seul lot. Même région et mêmes limites que `veille` ; même compte de service que la porte (il a déjà les droits Firestore, aucun secret lu).
export const tableaudebordSaisir = onCallProduction(
  { region: 'europe-west9', maxInstances: 3, memory: '256MiB', timeoutSeconds: 60, serviceAccount: compteDeService('porte-serveur') },
  (requete) => {
    if (!getApps().length) initializeApp();
    return creerAppelSaisie({ donnees: creerAdaptateur({ db: getFirestore() }), journal: (e) => process.stdout.write(`${ligneDeJournalSaisie(e)}\n`) })(requete);
  },
);

// `consoleEtat` : appelée par la Console (module réservé à Jérôme, exception du 16/11/2026). Contrôle l'identité à chaque appel (un seul compte) ; phase 0 : ne lit aucune base ni aucun secret.
// Absente de la plateforme (RESERVEES_JEROME). Compte de service de la porte pour l'instant : un compte dédié en lecture seule prendra le relais en phase 1, avec l'autorisation de
// déploiement à lui donner en même temps.
export const consoleEtat = onCallProduction(
  { region: 'europe-west9', maxInstances: 2, memory: '256MiB', timeoutSeconds: 30, serviceAccount: compteDeService('porte-serveur') },
  (requete) => creerAppelConsole({ version: VERSION_SERVEUR, journal: (e) => process.stdout.write(`${ligneDeJournalConsole(e)}\n`) })(requete),
);

// `tamponVersion` (28/11/2026, Console phase 2) : toutes les heures, le bâtiment note sa version (version.json) et le numéro de structure de ses données dans reglages_maison/version
// (coeur/tampon-version.js, même code dans l'immeuble). Seul déclenchement : cette fonction planifiée, jamais au chargement. Compte de service de la porte, comme `consoleEtat`.
export const tamponVersion = onSchedule(
  { region: 'europe-west9', schedule: '0 * * * *', timeZone: 'Europe/Paris', timeoutSeconds: 60, memory: '256MiB', maxInstances: 1, serviceAccount: compteDeService('porte-serveur') },
  async () => {
    if (!getApps().length) initializeApp();
    await tamponnerVersion({ db: getFirestore(), horodatage: () => FieldValue.serverTimestamp() });
  },
);

// `baseAccorderAcces` : appelée par Réglages > Connexion à la base (Jérôme seul). Pose ou retire, pour UN compte, les deux mentions Firebase (`role`, `espace_base`) qui ouvrent la base d'un espace.
// Absente de la plateforme (RESERVEES_JEROME). Compte de service DÉDIÉ `base-acces` (accord de Jérôme du 25/11/2026) : un rôle sur mesure avec seulement
// `firebaseauth.users.get` et `firebaseauth.users.update`, rien d'autre (le journal ne passe que par la sortie standard). `porte-serveur` n'a pas ce droit et ne le reçoit pas.
export const baseAccorderAcces = onCallProduction(
  { region: 'europe-west9', maxInstances: 2, memory: '256MiB', timeoutSeconds: 30, serviceAccount: compteDeService('base-acces') },
  (requete) => {
    if (!getApps().length) initializeApp();
    return creerAppelAccorderAcces({ auth: getAuth(), journal: (e) => process.stdout.write(`${ligneDeJournalBase(e)}\n`) })(requete);
  },
);

// `basePorte` (26/11/2026, décision « porte option A ») : la seule entrée vers la base Cloud SQL de la maison, pour les écrans Achats et pour n8n, au format PostgREST
// (functions/src/base/porte-requetes.js). Navigateur : jeton Firebase vérifié (révocation comprise) + mentions role/espace_base + comptes_autorises de reglages_maison/maison,
// lecture seule et 3 fonctions ; n8n : en-tête X-Porte-Cle (secret BASE_PORTE_N8N) comparé en temps constant. L'espace vient du secret BASE_PORTE, jamais de la requête.
// Secrets lus À L'EXÉCUTION (jamais defineSecret) : dans une maison sans Cloud SQL (le CRM de Jérôme aujourd'hui), la fonction se déploie et répond 503, inerte.
// Compte `porte-serveur` (déjà présent dans chaque maison : rien de nouveau à créer pour que le déploiement passe). Pour servir vraiment, il lui faut, dans la maison qui a la base :
// « Client Cloud SQL », « Accesseur de secrets » sur BASE_PORTE et BASE_PORTE_N8N, « Administrateur des objets Storage » sur la réserve des factures, et le droit de lire les comptes
// Firebase (révocation du jeton). Absente de la plateforme (RESERVEES_JEROME, .github/A-FAIRE.md). Le seul fichier qui charge le connecteur et `pg` : base/cloudsql.js.
const lecteurSecretsPorte = creerLecteurSecrets();
// Route /action de la porte (PR A6, 28/11/2026, « une porte par action ») : les gestes sur une facture d'achat (rejeter, relier, marquer comme test…), pour l'écran (jeton vérifié) ET pour n8n (clé),
// par le service des Achats (base/achats-base.js) : qui = l'e-mail vérifié (ou « n8n »), par où = la voie. Même connecteur et même configuration que la porte.
const ouvreurPorte = creerOuvreurCloudSql();
// Recherche des achats (H5) : la même pour l'écran (action `rechercher_achats` de la porte) et pour l'assistant ; lecture seule (base/recherche-achats.js).
const rechercheAchats = creerServiceRechercheAchats({
  lireConfiguration: creerLecteurConfiguration({ lireSecret: lecteurSecretsPorte }),
  ouvrirConnexion: ouvreurPorte,
  estCompteAutorise: (email) => emailDans(comptesAutorises, email, 'minuscules'),
  journal: (e) => process.stdout.write(`${JSON.stringify({ evenement: 'achats_recherche', ...e })}\n`),
});
const serviceAchatsPorte = avecRecherche(creerServiceAchatsBase({
  lireConfiguration: creerLecteurConfiguration({ lireSecret: lecteurSecretsPorte }),
  ouvrirConnexion: ouvreurPorte,
  estCompteAutorise: (email) => emailDans(comptesAutorises, email, 'minuscules'),
  fournisseursFermes: (qui) => serviceEcheancesPorte.fournisseursFermes(qui), // Achats réservés au titulaire : même lecture des réglages que les portes « Échéances » (service créé plus bas, appelé à la demande)
  personnesFermees: (qui) => serviceEcheancesPorte.personnesFermees(qui), // les personnes des heures (module « rentabilite ») : même lecture des réglages que les portes « Échéances »
  chercherEntreprise: creerChercheurEntreprise({ origine: 'saisie' }), // A49 : pré-remplissage de « + Fournisseur » (annuaire officiel ; muet = rien de pré-rempli)
  comptesEssai: COMPTES_BASE, // A41 : la case « fournisseur d'essai » (le compte de Jérôme seul, voie de l'écran)
  journal: (e) => process.stdout.write(`${ligneDeJournalAchatsBase(e)}\n`),
  // 145 (« plus de validation », éteint) : le recalcul des contrôles d'une facture avant de la compter : la MÊME lecture que la fiche de l'assistant (créé plus bas : appelé à la demande).
  controlesFacture: { contexte: (...a) => assistantAchats.contexteComptage(...a), lireIdentite: () => lireIdentiteAchats(donnees) },
}), rechercheAchats);
// Courrier (PR 3, 03/12/2026) : le service des ACTIONS (trier, ajouter et retirer une règle) sert la route /action de la porte, avec celui des Achats ; l'écran seul y a accès (n8n et
// les assistants sont refusés avant la base). Les modules allumés de la maison (Firestore, reglages_maison/ecran, même lecture que le serveur MCP) décident quelles étiquettes sont
// actives. Réservé au CRM de Jérôme (pas de Cloud SQL ailleurs), comme basePorte (RESERVEES_JEROME, .github/A-FAIRE.md).
const lireModulesActifsCourrier = async () => {
  const r = await lireReglageDevisEcran(donnees);
  if (r.etat === 'indisponible') throw new Error('modules_illisibles');   // jamais « aucun module » à la place d'une panne (le service répond 503, rien n'est recalculé)
  return r.etat === 'present' ? modulesActifsMaison(r.brut) : [];
};
const serviceCourrierPorte = creerServiceCourrierActions({
  lireConfiguration: creerLecteurConfiguration({ lireSecret: lecteurSecretsPorte }),
  ouvrirConnexion: ouvreurPorte,
  lireModulesActifs: lireModulesActifsCourrier,
  comptesEssaiABlanc: COMPTES_BASE, // essai à blanc (04/12/2026) : le compte de Jérôme seul, et seulement si le secret de la porte porte `essai_a_blanc: true`
  stockage: creerStockageGcs(),   // PR 4 : Courrier recopie le fichier d'une pièce triée Facture ou BL vers le dossier `factures` (porte d'Achats)
  journal: (e) => process.stdout.write(`${JSON.stringify({ evenement: 'courrier_action', action: e?.action, statut: e?.statut, code: e?.code, regle_id: e?.regle_id, dureeMs: e?.dureeMs })}\n`),
});
// Trésorerie (module d'un seul client, PR 3) : une seule action de LECTURE, `tresorerie_lire_tableau`, servie par le mécanisme générique des services d'écran de la porte (écran seulement,
// ni n8n ni assistant). La personne est contrôlée ICI (comptes_tresorerie ou comptes_jerome_seul de la fiche de la maison), la base contrôle sa propre liste. Réservé à la maison qui a la
// base (RESERVEES_JEROME, .github/A-FAIRE.md) ; absente des autres plateformes.
const serviceTresoreriePorte = creerServiceTresorerie({
  lireConfiguration: creerLecteurConfiguration({ lireSecret: lecteurSecretsPorte }),
  ouvrirConnexion: ouvreurPorte,
  comptesTresorerie,
  comptesTitulaires: comptesJeromeSeul,
  // PR 9 : l'état de l'e-mail du lundi pour l'écran (jamais une adresse ni un secret) et le lien de l'aperçu.
  lireEtatCourriel: async (config) => etatCourriel({ fiche: await lireReglagesMaison(), comptesTresorerie, comptesTitulaires: comptesJeromeSeul, lireSecret: lecteurSecretsPorte, espace: config.espace }),
  // T1b : le lien du dossier des copies de nuit (section « Sauvegarde » et aperçu de l'e-mail), fabriqué depuis le secret `<ESPACE>_TRESORERIE_SAUVEGARDE_DRIVE` ; absent = pas branchée.
  lireEtatSauvegarde: (config) => etatSauvegarde({ lireSecret: lecteurSecretsPorte, espace: config.espace }),
  adresseApp: () => `${adresseSite()}/#/tresorerie/tableau`,
  journal: (e) => process.stdout.write(`${JSON.stringify({ evenement: e?.evenement, action: e?.action, statut: e?.statut, code: e?.code, dureeMs: e?.dureeMs })}\n`),
});
// Mesure des écarts de la lecture de l'IA (PR R-A, migration 091) : quatre actions `ecarts_*` (enregistrer, changer le « pourquoi », lire le taux et la liste, acquitter : R-C1), écran seulement ici (le mécanisme générique
// des services d'écran de la porte : ni n8n ni robot) ; les assistants passent par base/assistant-achats.js. La LECTURE est réservée au compte de Jérôme, contrôlé côté serveur à chaque appel (COMPTES_BASE).
// Réservé à la maison qui a la base (.github/A-FAIRE.md) ; absent des autres plateformes.
const serviceEcartsPorte = creerServiceEcarts({
  lireConfiguration: creerLecteurConfiguration({ lireSecret: lecteurSecretsPorte }),
  ouvrirConnexion: ouvreurPorte,
  comptesJerome: COMPTES_BASE,
  journal: (e) => process.stdout.write(`${JSON.stringify({ evenement: 'ecarts_lecture', action: e?.action, statut: e?.statut, code: e?.code, dureeMs: e?.dureeMs })}\n`),
});
// Registre des erreurs connues de la lecture IA (PR R-B2, migration 092) : SEPT actions `erreurs_*` (dont « pris en compte » : R-C1), écran seulement ici (ni n8n ni robot) ; les assistants passent par base/assistant-achats.js.
// Tout le registre est RÉSERVÉ au compte de Jérôme, contrôlé côté serveur à chaque appel (COMPTES_BASE). Réservé à la maison qui a la base (.github/A-FAIRE.md) ; absent des autres plateformes.
const serviceErreursPorte = creerServiceErreurs({
  lireConfiguration: creerLecteurConfiguration({ lireSecret: lecteurSecretsPorte }),
  ouvrirConnexion: ouvreurPorte,
  comptesJerome: COMPTES_BASE,
  journal: (e) => process.stdout.write(`${JSON.stringify({ evenement: 'erreurs_connues', action: e?.action, statut: e?.statut, code: e?.code, dureeMs: e?.dureeMs })}\n`),
});
// Les « autres noms » du client sur ses factures (alias, PR AL du 15/12/2026) : cinq actions `alias_client_*` (la cinquième, « Accepter ce nom », A1 du 22/12/2026), écran seulement (ni n8n, ni robot ; l'outil de l'assistant viendra en PR AL-2).
// Écriture du champ `identite_destinataire.alias` de reglages_maison/ecran (Firestore) et de sa ligne de journal dans le même lot ; personne contrôlée ICI (titulaire de la fiche ou compte
// de Jérôme). Jamais dans `basePorteTest` (réglages Firestore partagés avec la production). Réservé à la maison qui a la base (.github/A-FAIRE.md) ; absent des autres plateformes.
const serviceAliasPorte = creerServiceAliasClient({
  donnees,
  lireConfiguration: creerLecteurConfiguration({ lireSecret: lecteurSecretsPorte }),
  ouvrirConnexion: ouvreurPorte,
  lireFicheIdentite: () => lireFicheIdentiteLegale(donnees),   // A1 « Accepter ce nom » : l'identité relue à neuf (jamais le cache de 60 s)
  comptesTitulaires: comptesJeromeSeul,
  comptesJerome: COMPTES_BASE,
  journal: (e) => process.stdout.write(`${JSON.stringify({ evenement: 'alias_client', action: e?.action, statut: e?.statut, code: e?.code, dureeMs: e?.dureeMs })}\n`),
});
// Moteur de règles, PR R1 (migration 104) : la validation des cases d'une facture (`regles_cases_*` : valider une case, plusieurs cases, « N sur M »), écran seulement par la porte ;
// prêt pour l'assistant (validerCases et fiabilite sont exportés) mais PAS encore branché sur un outil de l'assistant ; n8n : jamais. Réservé à la maison qui a la base
// (.github/A-FAIRE.md) ; absent des autres plateformes.
const serviceReglesCasesPorte = creerServiceReglesCases({
  lireConfiguration: creerLecteurConfiguration({ lireSecret: lecteurSecretsPorte }),
  ouvrirConnexion: ouvreurPorte,
  journal: (e) => process.stdout.write(`${JSON.stringify({ evenement: 'regles_cases', action: e?.action, statut: e?.statut, code: e?.code, dureeMs: e?.dureeMs })}\n`),
});
// L'ordre en bloc « Traitée » des anciennes factures acceptées (`regles_bloc_essayer` en lecture seule, `regles_bloc_marquer` avec l'empreinte de l'essai, `regles_bloc_annuler`) :
// écran seulement, Jérôme seul (comptes_jerome_seul de la fiche de la maison ou COMPTES_BASE), contrôlé ICI en premier, avant la base. Construit, jamais lancé sans son ordre
// (script outils/base/scripts/104-ordre-en-bloc.mjs). Deux filtres exclusifs : `acceptee_avant` (104) ou `toutes_restantes` (109, toutes les factures non refusées). Réservé à la maison qui a la base (.github/A-FAIRE.md) ; absent des autres plateformes.
const serviceReglesBlocPorte = creerServiceReglesBloc({
  lireConfiguration: creerLecteurConfiguration({ lireSecret: lecteurSecretsPorte }),
  ouvrirConnexion: ouvreurPorte,
  comptesTitulaires: comptesJeromeSeul,
  comptesJerome: COMPTES_BASE,
  journal: (e) => process.stdout.write(`${JSON.stringify({ evenement: 'regles_bloc', action: e?.action, statut: e?.statut, code: e?.code, dureeMs: e?.dureeMs })}\n`),
});
// Relire PAR LE CODE toute facture (brief B6b, migration 140) : `achats_relire_code_essayer` (lecture seule), `achats_relire_code_lancer`, `achats_relire_code_lire` (fiches d'enquête).
// Écran seulement par la porte, compte de Jérôme seul (COMPTES_BASE), contrôlé dans le service à chaque appel, avant la base. Gratuit (aucune IA), rien d'automatique.
// Réservé à la maison qui a la base (RESERVEES_JEROME, .github/A-FAIRE.md) ; absent des autres plateformes.
const serviceRelectureCodePorte = creerServiceRelectureCode({
  lireConfiguration: creerLecteurConfiguration({ lireSecret: lecteurSecretsPorte }),
  ouvrirConnexion: ouvreurPorte,
  stockage: creerStockageGcs(),
  lireIdentite: () => lireIdentiteAchats(donnees),
  comptesJerome: COMPTES_BASE,
  journal: (e) => process.stdout.write(`${JSON.stringify({ evenement: 'relire_code', action: e?.action, statut: e?.statut, code: e?.code, dureeMs: e?.dureeMs })}\n`),
});
// Chiffres du menu en UN appel (PERF1 · P2, 16/12/2026) : l'action de LECTURE `compteurs_menu`, écran seulement (service d'écran à préfixe : ni n8n, ni robot, ni assistant), qui
// compte avec les MÊMES fichiers que l'écran (functions/partage/modules/, copiés par scripts/preparer-fonctions.js), seulement pour les modules actifs de la maison (même lecture
// des réglages que le Courrier). Réservé à la maison qui a la base (RESERVEES_JEROME, .github/A-FAIRE.md) ; absent des autres plateformes et de la porte de test (l'écran revient
// alors tout seul aux lectures d'avant, module par module).
const serviceCompteursPorte = creerServiceCompteursMenu({
  lireConfiguration: creerLecteurConfiguration({ lireSecret: lecteurSecretsPorte }),
  ouvrirConnexion: ouvreurPorte,
  lireReglageModules: () => lireReglageMaisonEcran(donnees), // modules ET modules réservés au titulaire (modules_jerome_seul), même fiche, même cache
  comptesTitulaires: comptesJeromeSeul,
  journal: (e) => process.stdout.write(`${JSON.stringify({ evenement: 'compteurs_menu', action: e?.action, statut: e?.statut, code: e?.code, dureeMs: e?.dureeMs, demandes: e?.demandes, rendus: e?.rendus, illisibles: e?.illisibles, reservesMalFormes: e?.reservesMalFormes })}\n`),
});
// La page d'une facture en UN appel (PERF1 · P5, 16/12/2026) : l'action de LECTURE `page_facture`, écran seulement (service d'écran à préfixe), qui joue le plan de lectures de la
// page (functions/partage/modules/achatsfactures/lectures-page.js, copié par scripts/preparer-fonctions.js) dans UNE transaction en lecture seule. Réservé à la maison qui a la base
// (RESERVEES_JEROME, .github/A-FAIRE.md) ; absent des autres plateformes et de la porte de test (l'écran revient alors tout seul aux lectures d'avant).
// 138 (statut des contrôles des factures, A1a, 21/12/2026) : le remplissage du statut, action d'écran `controles_remplir` (titulaire seul, voie de l'écran), qui calcule les pastilles avec
// les fichiers de l'écran (functions/partage/modules/achatsfactures/statut-controles.js, copié par scripts/preparer-fonctions.js) et les range (factures_controles). Réservé à la maison qui a
// la base (RESERVEES_JEROME, .github/A-FAIRE.md) ; absent des autres plateformes et de la porte de test.
const serviceControlesFacturesPorte = creerServiceControlesFactures({
  lireConfiguration: creerLecteurConfiguration({ lireSecret: lecteurSecretsPorte }),
  ouvrirConnexion: ouvreurPorte,
  lireIdentite: () => lireIdentiteAchats(donnees),
  comptesTitulaires: comptesJeromeSeul,
  journal: (e) => process.stdout.write(`${JSON.stringify({ evenement: 'controles_factures', action: e?.action, statut: e?.statut, code: e?.code, dureeMs: e?.dureeMs, essai: e?.essai, factures: e?.factures, creees: e?.creees, changees: e?.changees, demandes_closes: e?.demandes_closes })}\n`),
});
// Statut des contrôles, A1b : le statut reste à jour. Le recalcul d'après écriture n'est branché que sur basePorte (l'écran, 512 Mo) : les autres fonctions, dont celles à 256 Mo,
// laissent la demande dans la file. L'action `recalculer_controles` est servie
// par la porte (écran seulement) ; le contrôle de nuit est la fonction `achatsControlesNuit` (plus bas). Réservé à la maison qui a la base (RESERVEES_JEROME, .github/A-FAIRE.md).
const serviceRecalculControles = creerServiceRecalculControles({
  lireConfiguration: creerLecteurConfiguration({ lireSecret: lecteurSecretsPorte }),
  ouvrirConnexion: ouvreurPorte,
  lireIdentite: () => lireIdentiteAchats(donnees),
  lireModulesActifs: lireModulesActifsCourrier,
  journal: (e) => process.stdout.write(`${ligneDeJournalRecalcul(e)}\n`),
});
if (process.env.FUNCTION_TARGET === 'basePorte') brancherApresEcriture(serviceRecalculControles.apresEcriture);
const servicePageFacturePorte = creerServicePageFacture({
  lireConfiguration: creerLecteurConfiguration({ lireSecret: lecteurSecretsPorte }),
  ouvrirConnexion: ouvreurPorte,
  journal: (e) => process.stdout.write(`${JSON.stringify({ evenement: 'page_facture', action: e?.action, statut: e?.statut, code: e?.code, dureeMs: e?.dureeMs, rendues: e?.rendues, omises: e?.omises, nombre: e?.nombre })}\n`),
});
// L'écran « Historique » des Achats (H2, 18/12/2026) : l'action de LECTURE `historique_achats`, écran seulement (service d'écran dont le préfixe est le nom ENTIER de l'action : `v_historique_facture`
// du bloc « Historique » de la fiche reste lisible). Trois journaux métier des factures lus dans UNE transaction en lecture seule (base/historique-achats.js). Réservé à la maison qui a la base
// (RESERVEES_JEROME, .github/A-FAIRE.md) ; absent des autres plateformes et de la porte de test (l'écran dit alors « pas encore installé »).
const serviceHistoriqueAchatsPorte = creerServiceHistoriqueAchats({
  lireConfiguration: creerLecteurConfiguration({ lireSecret: lecteurSecretsPorte }),
  ouvrirConnexion: ouvreurPorte,
  journal: (e) => process.stdout.write(`${JSON.stringify({ evenement: e?.evenement, action: e?.action, statut: e?.statut, code: e?.code, dureeMs: e?.dureeMs })}\n`),
});
// « Plus de validation » (145), PR B2 (23/12/2026) : l'action de LECTURE `comptage_interrupteur` (l'interrupteur de l'espace est-il allumé ?), écran seulement. Rien n'est allumé d'ici. Réservé à la
// maison qui a la base (RESERVEES_JEROME, .github/A-FAIRE.md) ; absent des autres plateformes et de la porte de test (l'écran reste alors comme avant).
const serviceInterrupteurComptagePorte = creerServiceInterrupteurComptage({
  lireConfiguration: creerLecteurConfiguration({ lireSecret: lecteurSecretsPorte }),
  ouvrirConnexion: ouvreurPorte,
  journal: (e) => process.stdout.write(`${JSON.stringify({ evenement: e?.evenement, action: e?.action, statut: e?.statut, code: e?.code, dureeMs: e?.dureeMs })}\n`),
});
// Rattrapage des repères des factures déjà lues (PR 12c-1, migration 127) : l'action `achats_rattraper_reperes_factures`, écran seulement, administrateur seul (COMPTES_BASE), jamais n8n ni un assistant.
// Relit le PDF d'UNE facture par le code seul (aucune IA, aucun coût) et range ses cadres par la fonction de la base. Réservé à la maison qui a la base et la migration 127 (RESERVEES_JEROME, .github/A-FAIRE.md).
const serviceRattrapageReperesFacturesPorte = creerServiceRattrapageReperesFactures({
  lireConfiguration: creerLecteurConfiguration({ lireSecret: lecteurSecretsPorte }),
  ouvrirConnexion: ouvreurPorte,
  stockage: creerStockageGcs(),
  comptes: COMPTES_BASE,
  journal: (e) => process.stdout.write(`${JSON.stringify({ evenement: e?.evenement, action: e?.action, statut: e?.statut, code: e?.code, dureeMs: e?.dureeMs })}\n`),
});
// « Refaire les cadres » de TOUTE facture (B6a, 22/12/2026) : l'action `achats_refaire_cadres_factures`, écran seulement ici (l'assistant passe par le même service, dans son processus),
// administrateur seul (COMPTES_BASE), contrôlé par le service à chaque appel. Par le code seul (aucune IA, aucun coût), essai par défaut, niveau « ajouter » par défaut pour écrire.
// Rien ne se lance tout seul. Réservé à la maison qui a la base et la migration 127 (RESERVEES_JEROME, .github/A-FAIRE.md).
const serviceRefaireCadresPorte = creerServiceRefaireCadres({
  lireConfiguration: creerLecteurConfiguration({ lireSecret: lecteurSecretsPorte }),
  ouvrirConnexion: ouvreurPorte,
  stockage: creerStockageGcs(),
  comptes: COMPTES_BASE,
  journal: (e) => process.stdout.write(`${JSON.stringify({ evenement: e?.evenement, action: e?.action, statut: e?.statut, code: e?.code, dureeMs: e?.dureeMs })}\n`),
});
// Copie de nuit de la Trésorerie (PR 8) : DEUX portes pour UN appelant, le robot de copie (voie `robot_copie`, en-tête X-Porte-Cle-Copie, secret BASE_PORTE_COPIE, jamais la clé de n8n) : rendre le fichier Excel du jour
// et noter le résultat de la copie (réussie / échouée + une cause d'une liste fermée). Le connecteur qui dépose le fichier chez le client reste à construire (n8n, plus tard) : il n'écrit jamais dans la base. Le contrôle
// des 36 heures (fonction planifiée plus bas) écrit une ligne de journal en ERREUR si la copie manque ; l'alerte e-mail est une alerte de journal (scripts/maison/alerte-copie-tresorerie.js, à lancer avec l'accord de Jérôme).
// Réservé à la maison qui a la base et la migration 085 (RESERVEES_JEROME, .github/A-FAIRE.md) ; absent des autres plateformes.
const serviceCopieTresorerie = creerServiceCopieTresorerie({
  lireConfiguration: creerLecteurConfiguration({ lireSecret: lecteurSecretsPorte }),
  ouvrirConnexion: ouvreurPorte,
  journal: (e) => process.stdout.write(`${ligneDeJournalCopie(e)}\n`),
});
// Prévisionnel (PR 5, 12/12/2026) : les portes du module, `previsionnel_*`, servies par le même mécanisme générique des services d'écran (écran seulement : ni n8n, ni assistant, aucun outil MCP,
// car les chiffres contiennent des salaires). La personne est contrôlée ICI (comptes_previsionnel ou comptes_jerome_seul de la fiche de la maison) avant d'ouvrir la base, qui contrôle le rôle et la voie.
// Les fichiers sont rangés dans `previsionnel/` par ce service seul. Réservé à la maison qui a la base et la migration 081 (RESERVEES_JEROME, .github/A-FAIRE.md) ; absent des autres plateformes.
const servicePrevisionnelPorte = creerServicePrevisionnel({
  lireConfiguration: creerLecteurConfiguration({ lireSecret: lecteurSecretsPorte }),
  ouvrirConnexion: ouvreurPorte,
  stockage: creerStockageGcs(),
  comptesPrevisionnel,
  comptesTitulaires: comptesJeromeSeul,
  lireSecret: lecteurSecretsPorte,   // PR 10 et 11 : la clé OpenRouter du module (<ESPACE>_OPENROUTER_PREVISIONNEL), lue seulement si le code ne suffit pas à lire un bulletin ou une balance PDF
  journal: (e) => process.stdout.write(`${JSON.stringify({ evenement: e?.evenement, action: e?.action, statut: e?.statut, code: e?.code, dureeMs: e?.dureeMs })}\n`),
});
// Lecture des factures venues de Courrier (PR 7b, migration 058, 03/12/2026) : le service de lecture d'Achats (base/lecture-courrier.js). Il sert l'action de l'écran
// `achats_lancer_lecture_courrier` (route /action de la porte, écran seulement) ET la routine planifiée ci-dessous. Il ouvre la base sous le rôle `robot_lecture` (le compte de connexion
// de la porte doit en être membre : geste de la procédure de la 058). Modèles (décision du 07/12/2026) : DeepSeek Flash, Claude Haiku en secours et pour les scans.
// Elle ne sert que la maison qui a la base ET son secret de clé. La clé OpenRouter est lue À L'EXÉCUTION dans le secret `<ESPACE>_OPENROUTER_ACHATS` (jamais defineSecret).
// Réservé au CRM de Jérôme (pas de Cloud SQL ailleurs), comme basePorte (RESERVEES_JEROME, .github/A-FAIRE.md).
// Limite des factures lues par l'IA par jour (base/lecture-limite.js) : 200, sauf champ `lectures_ia_par_jour` de reglages_maison/maison.
const lireLimiteLecturesIa = async () => (await lireReglagesMaison()).lectures_ia_par_jour;

// TEMPORAIRE (PR 12d-1, migration 130 ; à retirer une fois le rattrapage joué, voir .github/A-FAIRE.md) : le rattrapage EN LOT des repères (essai sur dix factures, puis la suite), écran seulement, TITULAIRE seul
// (`comptes_jerome_seul`, jamais COMPTES_BASE). Un PDF texte se range par le code ; seul un PDF scanné appelle l'IA (clé `<ESPACE>_OPENROUTER_ACHATS`, plafond du jour de la lecture des factures).
const serviceRepereLotPorte = creerServiceRepereLot({
  lireConfiguration: creerLecteurConfiguration({ lireSecret: lecteurSecretsPorte }),
  ouvrirConnexion: ouvreurPorte,
  stockage: creerStockageGcs(),
  comptesTitulaires: comptesJeromeSeul,
  lireSecret: lecteurSecretsPorte,
  lireLimiteJour: lireLimiteLecturesIa,
  donnees,   // C5a : le plafond d'argent de l'IA de l'espace (champ `reperes_ia_plafond_eur` de reglages_maison/maison), relu à neuf ; écrit par l'action `plafond`, titulaire seul
  journal: (e) => process.stdout.write(`${JSON.stringify({ evenement: e?.evenement, action: e?.action, statut: e?.statut, code: e?.code, dureeMs: e?.dureeMs })}\n`),
});
// Plafond d'argent d'une passe de suggestions de l'IA (base/suggestions-articles.js) : 2 €, sauf champ `suggestions_ia_plafond_eur` de reglages_maison/maison.
const lirePlafondSuggestions = async () => (await lireReglagesMaison()).suggestions_ia_plafond_eur;
const serviceLecturePorte = creerServiceLecture({
  lireConfiguration: creerLecteurConfiguration({ lireSecret: lecteurSecretsPorte }),
  ouvrirConnexion: ouvreurPorte,
  stockage: creerStockageGcs(),
  lireSecret: lecteurSecretsPorte,
  lireIdentite: () => lireIdentiteAchats(donnees),
  chercherEntreprise: creerChercheurEntreprise({ origine: 'lecture' }), // l'annuaire officiel, rangé avec la lecture pour information (plus lu par aucun contrôle depuis le 12/12/2026)
  comptesRelecture: COMPTES_BASE, // « relire: true » (base/relecture-facture.js, migration 070) : le compte de Jérôme seul, par l'écran
  lireLimiteJour: lireLimiteLecturesIa,
  journal: (e) => process.stdout.write(`${ligneDeJournalLecture(e)}\n`),
});
// Routine : TOUTES LES 2 MINUTES (07/12/2026 : « + Facture » passe par elle, elle ne coûte qu'une requête quand il n'y a rien ; « toutes les heures » avant), au plus 30 factures (10 en même temps, d'où 2 Gio) par passage, les plus anciennes d'abord. Sans base, sans les tables de la 058, sans modèle choisi ou sans facture à lire : elle finit sans erreur
// (une ligne de journal « lecture : rien à lire »). Un seul exemplaire à la fois (maxInstances 1) ; l'unicité des lectures est de toute façon garantie par la base.
export const achatsLireFacturesCourrier = onSchedule(
  { region: 'europe-west9', schedule: '*/2 * * * *', timeZone: 'Europe/Paris', timeoutSeconds: 540, memory: '2GiB', maxInstances: 1, concurrency: 1, serviceAccount: compteDeService('porte-serveur') },
  async () => { await serviceLecturePorte.routine(); },
);
// Lecture du numéro des BL scannés (rapprochement des BL, PR A, migration 139, 21/12/2026) : base/lecture-bl.js. TOUTES LES 2 MINUTES, À PART de la lecture des factures (budget de temps jamais
// partagé). Ne lit que les BL rangés depuis l'installation de 139 et ceux qu'une personne a demandé de reprendre (outils/base/scripts/139-reprise-bl.sql) : l'installation ne lance aucune lecture payante
// de l'existant. Même clé que les factures (`<ESPACE>_OPENROUTER_ACHATS`, lue à l'exécution) ; au plus 200 BL par jour. Sans base, sans 139 ou sans BL : finit sans erreur. Réservée à la maison qui a
// une base (RESERVEES_JEROME, .github/A-FAIRE.md).
const serviceLectureBl = creerServiceLectureBl({
  lireConfiguration: creerLecteurConfiguration({ lireSecret: lecteurSecretsPorte }),
  ouvrirConnexion: ouvreurPorte,
  stockage: creerStockageGcs(),
  lireSecret: lecteurSecretsPorte,
  lireIdentite: () => lireIdentiteAchats(donnees),
  journal: (e) => process.stdout.write(`${ligneDeJournalLectureBl(e)}\n`),
});
export const achatsLireBlCourrier = onSchedule(
  { region: 'europe-west9', schedule: '*/2 * * * *', timeZone: 'Europe/Paris', timeoutSeconds: 540, memory: '1GiB', maxInstances: 1, concurrency: 1, serviceAccount: compteDeService('porte-serveur') },
  async () => { await serviceLectureBl.routine(); },
);
// Cadres jaunes des factures SCANNÉES, à la réception (T56, 23/12/2026) : base/cadres-scans-reception.js. TOUTES LES 2 MINUTES, À PART de la lecture (une facture est reçue et lue même si ceci échoue).
// L'OCR du serveur d'abord (gratuit), puis UN appel payant au plus par fichier, sous le plafond d'argent du mois de l'espace (`reperes_ia_plafond_eur` de reglages_maison/maison). Même clé que les factures.
// Réservée à la maison qui a une base (RESERVEES_JEROME, .github/A-FAIRE.md) : absente de la plateforme.
const routineCadresScans = creerRoutineCadresScans({
  lireConfiguration: creerLecteurConfiguration({ lireSecret: lecteurSecretsPorte }),
  ouvrirConnexion: ouvreurPorte,
  stockage: creerStockageGcs(),
  lireSecret: lecteurSecretsPorte,
  donnees,   // le plafond, relu à neuf avant chaque appel
  journal: (e) => process.stdout.write(`${ligneDeJournalLecture(e)}\n`),
});
export const achatsCadresScansReception = onSchedule(
  { region: 'europe-west9', schedule: '*/2 * * * *', timeZone: 'Europe/Paris', timeoutSeconds: 540, memory: '2GiB', maxInstances: 1, concurrency: 1, serviceAccount: compteDeService('porte-serveur') },
  async () => { await routineCadresScans.passage(); },
);
// Relecture à fond (RF-2, migration 089) : TOUTES LES 2 MINUTES, mais ÉTEINTE tant que la variable `RELECTURE_FOND_VERSION` n'est pas posée (une ligne de journal). Allumée, elle relit les factures « À valider » par lots de 10 en
// parallèle (plafond d'argent, marques, rapport : base/relecture-fond-pilotage.js). Réservée à la maison qui a une base (RESERVEES_JEROME, .github/A-FAIRE.md) ; installation de la migration 089 et allumage : jamais par le codeur.
const routineRelectureFond = creerRoutineFond({
  lireConfiguration: creerLecteurConfiguration({ lireSecret: lecteurSecretsPorte }),
  ouvrirConnexion: ouvreurPorte,
  stockage: creerStockageGcs(),
  lireSecret: lecteurSecretsPorte,
  lireIdentite: () => lireIdentiteAchats(donnees),
  chercherEntreprise: creerChercheurEntreprise({ origine: 'lecture' }),
  journal: (e) => process.stdout.write(`${ligneDeJournalLecture(e)}\n`),
});
export const achatsRelireAFond = onSchedule(
  { region: 'europe-west9', schedule: '*/2 * * * *', timeZone: 'Europe/Paris', timeoutSeconds: 540, memory: '2GiB', maxInstances: 1, concurrency: 1, serviceAccount: compteDeService('porte-serveur') },
  async () => { await routineRelectureFond.passage(); },
);
// Pont des Achats vers la Trésorerie (PR 2 du module, migration 083, 11/12/2026) : TOUTES LES 5 MINUTES, la routine ajoute, retire, remet et date les lignes par les fonctions tresorerie_pont_* de la base (voie neutre
// « routine », jamais d'écriture directe) ; la nuit à 3 h 07, un contrôle (réparation puis lecture seule) écrit UNE ligne de journal, en ERREUR s'il y a un écart (alerte de surveillance à créer avant le jour J).
// Sans base, sans les tables ou sans jour J réglé : finit sans erreur, en une requête ; sans le module : aucune requête. Réservées à la maison qui a une base (RESERVEES_JEROME, .github/A-FAIRE.md).
const servicePontTresorerie = creerServicePont({
  lireConfiguration: creerLecteurConfiguration({ lireSecret: lecteurSecretsPorte }),
  ouvrirConnexion: ouvreurPorte,
  journal: (e) => process.stdout.write(`${ligneDeJournalPont(e)}\n`),
  // 15/12/2026 : la Trésorerie n'existe que dans la maison qui a le module allumé (registre, champ `modules` de la fiche) ; ailleurs les trois routines s'arrêtent avant la base, sans erreur : sans le module, aucune requête (fiche illisible : on continue comme avant).
  lireModulesActifs: lireModulesActifsCourrier,
});
export const pontTresorerieRoutine = onSchedule(
  { region: 'europe-west9', schedule: '*/5 * * * *', timeZone: 'Europe/Paris', timeoutSeconds: 300, memory: '256MiB', maxInstances: 1, concurrency: 1, serviceAccount: compteDeService('porte-serveur') },
  async () => { await servicePontTresorerie.passage(); },
);
// Dépenses qui reviennent (PR 5, migration 084) : UNE FOIS PAR JOUR à 4 h 17, la routine crée les lignes à l'avance (mois en cours et deux suivants) par tresorerie_pont_generer ; l'écran les crée aussi tout de suite.
export const pontTresorerieGeneration = onSchedule(
  { region: 'europe-west9', schedule: '17 4 * * *', timeZone: 'Europe/Paris', timeoutSeconds: 300, memory: '256MiB', maxInstances: 1, concurrency: 1, serviceAccount: compteDeService('porte-serveur') },
  async () => { await servicePontTresorerie.generation(); },
);
export const pontTresorerieControle = onSchedule(
  { region: 'europe-west9', schedule: '7 3 * * *', timeZone: 'Europe/Paris', timeoutSeconds: 300, memory: '256MiB', maxInstances: 1, concurrency: 1, serviceAccount: compteDeService('porte-serveur') },
  async () => { await servicePontTresorerie.controleDeNuit(); },
);
// Contrôle de nuit du statut des contrôles des factures (A1b) : à 3 h 43, recalcule à blanc, compare au statut rangé et SIGNALE par une ligne de journal en ERREUR (des nombres
// seulement) ; ne range aucun statut et ne vide pas la file. Sans base, sans 138 ou module Achats éteint : finit sans erreur. Réservée à la maison qui a une base (RESERVEES_JEROME).
export const achatsControlesNuit = onSchedule(
  { region: 'europe-west9', schedule: '43 3 * * *', timeZone: 'Europe/Paris', timeoutSeconds: 300, memory: '512MiB', maxInstances: 1, concurrency: 1, serviceAccount: compteDeService('porte-serveur') },
  async () => { await serviceRecalculControles.controleDeNuit(); },
);
// Carnets du coût des hausses (machine à calculer les hausses, PR 2a, migration 137) : LA NUIT à 0 h 40 (juste après minuit : le carnet du 1er janvier et les factures datées de la veille dans le
// futur), carnets_passage_du_jour par lots puis lecture de la vue de contrôle ; UNE ligne de journal, en ERREUR s'il reste un écart (l'alerte par e-mail se crée maison par maison, .github/A-FAIRE.md).
// Sans base, sans 137 ou module Achats éteint : finit sans erreur. À ne déployer dans une maison qu'APRÈS sa reprise (scripts/137-reprise.sql). Réservée à la maison qui a une base (RESERVEES_JEROME).
const serviceCarnetsPassage = creerServiceCarnetsPassage({
  lireConfiguration: creerLecteurConfiguration({ lireSecret: lecteurSecretsPorte }),
  ouvrirConnexion: ouvreurPorte,
  lireModulesActifs: lireModulesActifsCourrier,
  journal: (e) => process.stdout.write(`${ligneDeJournalCarnets(e)}\n`),
});
// Dans la même fonction, APRÈS les carnets (donc même alerte « un robot a échoué ») : le contrôle de la répartition des factures entre chantiers, en lecture seule, qui ne corrige rien.
const serviceControleRepartition = creerServiceControleRepartition({
  lireConfiguration: creerLecteurConfiguration({ lireSecret: lecteurSecretsPorte }),
  ouvrirConnexion: ouvreurPorte,
  lireModulesActifs: lireModulesActifsCourrier,
  journal: (e) => process.stdout.write(`${ligneDeJournalRepartition(e)}\n`),
});
export const achatsCarnetsPassage = onSchedule(
  { region: 'europe-west9', schedule: '40 0 * * *', timeZone: 'Europe/Paris', timeoutSeconds: 720, memory: '256MiB', maxInstances: 1, concurrency: 1, serviceAccount: compteDeService('porte-serveur') },
  async () => { await serviceCarnetsPassage.passage(); await serviceControleRepartition.controle(); },
);
// Contrôle de la copie de nuit (PR 8) : TROIS FOIS PAR JOUR (8 h 30, 14 h 30, 20 h 30), lecture seule : une ligne de journal en ERREUR si aucune copie n'a réussi depuis plus de 36 heures. Sans base, sans la migration 085 ou
// sans aucune copie tentée : finit sans erreur, en une requête. Réservée à la maison qui a une base (RESERVEES_JEROME, .github/A-FAIRE.md).
export const tresorerieCopieControle = onSchedule(
  { region: 'europe-west9', schedule: '30 8,14,20 * * *', timeZone: 'Europe/Paris', timeoutSeconds: 120, memory: '256MiB', maxInstances: 1, concurrency: 1, serviceAccount: compteDeService('porte-serveur') },
  async () => { await serviceCopieTresorerie.controle(); },
);
// E-mail du lundi de la Trésorerie (PR 9) : TOUTES LES HEURES (à :05, heure de Paris) ; ne fait quelque chose que le jour et l'heure réglés dans la fiche de la maison (défaut : lundi 7 h), et seulement avec des adresses
// autorisées, le module allumé et le secret d'envoi `<ESPACE>_TRESORERIE_SMTP` (lu à l'exécution). La bibliothèque d'envoi n'est chargée qu'à l'exécution. Échec : une ligne de journal en ERREUR (alerte, scripts/maison/alerte-courriel-tresorerie.js).
// Réservée à la maison qui a la base (RESERVEES_JEROME, .github/A-FAIRE.md) ; absente des autres plateformes.
export const tresorerieCourrielLundi = onSchedule(
  { region: 'europe-west9', schedule: '5 * * * *', timeZone: 'Europe/Paris', timeoutSeconds: 300, memory: '512MiB', maxInstances: 1, concurrency: 1, serviceAccount: compteDeService('porte-serveur') },
  async () => {
    try {
    await creerServiceCourriel({
      lireConfiguration: creerLecteurConfiguration({ lireSecret: lecteurSecretsPorte }),
      ouvrirConnexion: ouvreurPorte,
      lireReglages: lireReglagesMaison,
      comptesTresorerie,
      comptesTitulaires: comptesJeromeSeul,
      lireModulesActifs: lireModulesActifsCourrier,
      lireSecret: lecteurSecretsPorte,
      // Un seul e-mail par jour et par espace : un document créé AVANT l'envoi (create échoue s'il existe déjà), rendu seulement si rien n'a pu partir. Compte de la fonction : « Utilisateur Cloud Datastore » (docs/porte-cles.md).
      verrou: {
        prendre: async (id) => { try { await getFirestore().collection('tresorerie_courriel_verrous').doc(id).create({ cree_le: FieldValue.serverTimestamp() }); return true; } catch (e) { if (e?.code === 6 || /ALREADY_EXISTS/.test(String(e?.message))) return false; throw e; } },
        rendre: async (id) => { await getFirestore().collection('tresorerie_courriel_verrous').doc(id).delete(); },
      },
      envoyer: async (args) => (await import('./base/tresorerie-courriel-envoi.js')).envoyerCourriel(args),
      adresseApp: () => `${adresseSite()}/#/tresorerie/tableau`,
      journal: (e) => process.stdout.write(`${ligneDeJournalCourriel(e)}\n`),
    }).passage();
    } catch {
      // Dernier filet : une panne imprévue du passage est une alerte, jamais un silence.
      process.stdout.write(`${ligneDeJournalCourriel({ severity: 'ERROR', message: MESSAGE_ALERTE_COURRIEL, evenement: 'tresorerie_courriel', code: 'autre' })}\n`);
    }
  },
);
// Rappel des Échéances (E4) : toutes les heures, n'agit que le lundi à 7 h de Paris, module allumé ET interrupteur allumé à l'écran (éteint au départ) ET secret d'envoi de la Trésorerie `<ESPACE>_TRESORERIE_SMTP` présent (même boîte que l'e-mail du lundi).
// Un seul e-mail par semaine et par espace (table `echeances_envois`). Réservée à la maison qui a la base (RESERVEES_JEROME, .github/A-FAIRE.md) ; absente des autres plateformes.
export const echeancesCourrielHebdo = onSchedule(
  { region: 'europe-west9', schedule: '5 * * * *', timeZone: 'Europe/Paris', timeoutSeconds: 300, memory: '256MiB', maxInstances: 1, concurrency: 1, serviceAccount: compteDeService('porte-serveur') },
  async () => {
    try {
      await creerServiceCourrielEcheances({
        lireConfiguration: creerLecteurConfiguration({ lireSecret: lecteurSecretsPorte }),
        ouvrirConnexion: ouvreurPorte,
        lireModulesActifs: lireModulesActifsCourrier,
        lireSecret: lecteurSecretsPorte,
        envoyer: async (args) => (await import('./base/tresorerie-courriel-envoi.js')).envoyerCourriel(args),
        adresseApp: () => `${adresseSite()}/#/echeances`,
        journal: (e) => process.stdout.write(`${ligneDeJournalEcheancesCourriel(e)}\n`),
      }).passage();
    } catch {
      process.stdout.write(`${ligneDeJournalEcheancesCourriel({ severity: 'ERROR', message: MESSAGE_ALERTE_ECHEANCES, evenement: 'echeances_courriel', code: 'autre' })}\n`);
    }
  },
);
// Copie de nuit de la Trésorerie vers un dossier Google Drive (T1b, 15/12/2026, solution temporaire) : CHAQUE NUIT à 4 h 45 (Europe/Paris : hors du trou du changement d'heure, après la génération
// des dépenses qui reviennent de 4 h 17), la sauvegarde complète est lue par le robot de lecture (085), fabriquée une fois et RÉÉCRITE dans 1 à 3 des 35 fichiers du dossier (rotation : 15 nuits,
// 8 lundis, 12 mois). Rien n'est créé ni supprimé dans Drive. Réglage dans le secret `<ESPACE>_TRESORERIE_SAUVEGARDE_DRIVE` (lu à l'exécution) ; absent = « pas branchée », rien noté. Résultat noté par
// `tresorerie_noter_copie` (le contrôle des 36 heures et l'écran le lisent). 1 GiB : la fabrication de la sauvegarde complète aux bornes a été mesurée vers 270 Mo (T1a). Réservée à la maison qui a
// la base (RESERVEES_JEROME, .github/A-FAIRE.md) ; absente des autres plateformes.
export const tresorerieSauvegardeDrive = onSchedule(
  { region: 'europe-west9', schedule: PLANNING_SAUVEGARDE, timeZone: 'Europe/Paris', timeoutSeconds: DELAI_FONCTION_SECONDES, memory: '1GiB', maxInstances: 1, concurrency: 1, serviceAccount: compteDeService('porte-serveur') },
  async () => {
    try {
      await creerServiceSauvegardeDrive({
        lireConfiguration: creerLecteurConfiguration({ lireSecret: lecteurSecretsPorte }),
        ouvrirConnexion: ouvreurPorte,
        lireSecret: lecteurSecretsPorte,
        lireModulesActifs: lireModulesActifsCourrier,
        obtenirJeton: obtenirJetonDrive,
        deposer: deposerDrive,
        journal: (e) => process.stdout.write(`${ligneDeJournalCopie(e)}\n`),
      }).passage();
    } catch {
      // Dernier filet : une panne imprévue est une alerte, jamais un silence.
      process.stdout.write(`${ligneDeJournalCopie({ severity: 'ERROR', message: MESSAGE_ALERTE_COPIE_ECHEC, evenement: 'tresorerie_sauvegarde_drive', motif: 'panne', code: 'autre' })}\n`);
    }
  },
);
// Sauvegarde mensuelle du client dans SON Google Drive (spec « sauvegardes et restauration », C2) : UNE FOIS PAR JOUR, la nuit ; ne fait rien tant que le mois est fait. ÉTEINTE tant que
// les trois secrets ne sont pas là (BASE_SAUVEGARDE, `<ESPACE>_SAUVEGARDE_CLIENT`, et l'accord `…_ACCORD` donné par le client) : voir sauvegarde-client/branchement.js.
// Un envoi long se fait par paquets : `sauvegardeClientSuite`, toutes les 10 minutes, reprend un envoi ouvert (sinon une seule lecture) et porte la coupure des 12 heures ; un verrou interdit deux passages à la fois. Réservées à la maison qui a la base
// (RESERVEES_JEROME, .github/A-FAIRE.md). Compte de service réservé à la sauvegarde : `sauvegarde-client`.
// DÉCLARÉES SEULEMENT dans une maison préparée (sauvegarde-client/maisons-preparees.js) : ailleurs, rien n'est publié et ce compte n'est pas exigé (absent, il ferait échouer la publication).
const SAUVEGARDE_CLIENT_EN_SERVICE = maisonPreparee();
async function passerSauvegardeClient(quoi) {
  const { getStorage } = await import('firebase-admin/storage');
  if (!getApps().length) initializeApp();
  await creerServiceSauvegardeClient({
    projet: projetCourant(),
    lireSecret: lecteurSecretsPorte,
    ouvrirConnexion: creerOuvreurCloudSql(),   // son propre pool : un autre compte de connexion que la porte
    firestore: getFirestore(),
    storage: getStorage(),
    coffreParDefaut: () => reserveParDefaut(),
    journal: (e) => process.stdout.write(`${JSON.stringify(e)}\n`),
    envoyer: async (args) => (await import('./base/tresorerie-courriel-envoi.js')).envoyerCourriel(args),   // l'e-mail mensuel au client, par la boîte d'envoi de l'espace
  }).passage(quoi);
}
export const sauvegardeClientMensuelle = SAUVEGARDE_CLIENT_EN_SERVICE ? onSchedule(
  { region: 'europe-west9', schedule: '23 2 * * *', timeZone: 'Europe/Paris', timeoutSeconds: DELAI_SAUVEGARDE_CLIENT, memory: '2GiB', maxInstances: 1, concurrency: 1, serviceAccount: compteDeService('sauvegarde-client') },
  () => passerSauvegardeClient(),
) : undefined;
export const sauvegardeClientSuite = SAUVEGARDE_CLIENT_EN_SERVICE ? onSchedule(
  { region: 'europe-west9', schedule: '*/10 * * * *', timeZone: 'Europe/Paris', timeoutSeconds: DELAI_SAUVEGARDE_CLIENT, memory: '2GiB', maxInstances: 1, concurrency: 1, serviceAccount: compteDeService('sauvegarde-client') },
  () => passerSauvegardeClient({ suite: true }),
) : undefined;
// L'accord « Autoriser » de cette sauvegarde : un lien signé mène à la page de Google, le retour range l'accord dans Secret Manager. Publique (Google y renvoie la
// personne) : la porte est le lien signé ET le compte écrit dans le réglage. Sans réglage : 404.
export const sauvegardeClientAccord = SAUVEGARDE_CLIENT_EN_SERVICE ? onRequest(
  { region: 'europe-west9', invoker: 'public', memory: '256MiB', maxInstances: 2, serviceAccount: compteDeService('sauvegarde-client') },
  async (req, res) => {
    const r = await creerServiceAccord({
      projet: projetCourant(),
      lireSecret: lecteurSecretsPorte,
      ecrireSecret: creerEcrivainSecrets(),
      retour: () => adresseFonction('sauvegardeClientAccord'),
      journal: (e) => process.stdout.write(`${JSON.stringify(e)}\n`),
    })({ methode: req.method, query: req.query });
    res.set('Cache-Control', 'no-store').set('Referrer-Policy', 'no-referrer');
    if (r.adresse) res.redirect(r.statut, r.adresse);
    else res.status(r.statut).type('text/plain; charset=utf-8').send(r.texte);
  },
) : undefined;
// Relève des boîtes de l'assistant (Courrier PR 5, 07/12/2026) : TOUTES LES 5 MINUTES, lecture seule (base/courrier-imap.js), puis la porte de dépôt du Courrier. Les modules de
// messagerie ne sont chargés qu'à l'exécution (aucun poids pour les autres fonctions). Le mot de passe est lu à l'exécution dans `<ESPACE>_COURRIER_IMAP_<CODE>` (jamais defineSecret).
// Sans base, sans les tables ou sans boîte : elle finit sans erreur. Réservée à la maison qui a une base (RESERVEES_JEROME, .github/A-FAIRE.md).
export const courrierReleve = onSchedule(
  { region: 'europe-west9', schedule: '*/5 * * * *', timeZone: 'Europe/Paris', timeoutSeconds: 540, memory: '1GiB', maxInstances: 1, serviceAccount: compteDeService('porte-serveur') },
  async () => {
    const [{ creerServiceReleve }, { ouvrirBoite }, { creerServiceCourrier }] = await Promise.all([
      import('./base/courrier-releve.js'), import('./base/courrier-imap.js'), import('./base/courrier-base.js'),
    ]);
    await creerServiceReleve({
      lireConfiguration: creerLecteurConfiguration({ lireSecret: lecteurSecretsPorte }),
      ouvrirConnexion: ouvreurPorte,
      lireSecret: lecteurSecretsPorte,
      ouvrirBoite,
      creerDepot: (config) => creerServiceCourrier({
        ouvrirConnexion: ouvreurPorte, lireConfiguration: async () => config, lireModulesActifs: lireModulesActifsCourrier, stockage: creerStockageGcs(), bucket: config.bucket,
        // Une règle active classe seule la pièce, par la porte de « Valider » (migration 071).
        trierSeul: serviceCourrierPorte.trierSeul,
        journal: (e) => process.stdout.write(`${JSON.stringify({ evenement: 'courrier_action', ...e })}\n`),
      }),
      journal: (e) => process.stdout.write(`${JSON.stringify({ evenement: 'courrier_releve', ...e })}\n`),
    }).routine();
  },
);
// Rentabilité (L3-B) : la copie d'un logiciel de chantier relié (base/tiers-copie.js), en LECTURE seule chez eux. Les six actions `tiers_` de l'écran et la copie de nuit partagent ce service. Réglage dans le
// secret `<ESPACE>_LOGICIEL_CHANTIER` (lu à l'exécution) ; absent = « pas branchée », sans erreur. Sans base, module `rentabilite` éteint ou sans 207 : rien ne tourne.
const serviceTiersPorte = creerServiceTiers({
  lireConfiguration: creerLecteurConfiguration({ lireSecret: lecteurSecretsPorte }),
  ouvrirConnexion: ouvreurPorte,
  lireSecret: lecteurSecretsPorte,
  lireModulesActifs: lireModulesActifsCourrier,
  estCompteAutorise: (email) => emailDans(comptesAutorises, email, 'minuscules'),
  journal: (e) => process.stdout.write(`${ligneDeJournalTiers(e)}\n`),
});
// Rentabilité : créer un chantier chez le logiciel de chantier (actions `creations_`, écran seulement, comptes titulaires). Sans 219 : « pas encore installé », l'écran ne change pas.
const serviceCreationsPorte = creerServiceCreations({
  lireConfiguration: creerLecteurConfiguration({ lireSecret: lecteurSecretsPorte }),
  ouvrirConnexion: ouvreurPorte,
  lireSecret: lecteurSecretsPorte,
  lireModulesActifs: lireModulesActifsCourrier,
  estCompteAutorise: (email) => emailDans(comptesAutorises, email, 'minuscules'),
  estTitulaire: (email) => emailDans(comptesJeromeSeul, email, 'normalisee'),
  journal: (e) => process.stdout.write(`${JSON.stringify(e)}\n`),
});
// Rentabilité (L5) : « Envoyer les achats » (actions `envois_`, écran seulement). Le connecteur est fabriqué par espace à partir du secret `<ESPACE>_LOGICIEL_CHANTIER_ENVOI`
// ({ connecteur, adresse }, puis les jetons écrits par le serveur) : le compte de la porte doit pouvoir le lire et lui ajouter une version. Absent = « pas branché », rien ne part.
const serviceEnvoisPorte = creerServiceEnvois({
  branchement: creerBranchementEnvoi({
    lireSecret: lecteurSecretsPorte, ecrireSecret: creerEcrivainSecrets(),
    adresseRetour: async () => `https://europe-west9-${projetCourant()}.cloudfunctions.net/${NOM_FONCTION_RETOUR}`,
  }),
  lireConfiguration: creerLecteurConfiguration({ lireSecret: lecteurSecretsPorte }),
  ouvrirConnexion: ouvreurPorte,
  lireModulesActifs: lireModulesActifsCourrier,
  estCompteAutorise: (email) => emailDans(comptesAutorises, email, 'minuscules'),
  comptesTitulaires: comptesJeromeSeul,
  journal: (e) => process.stdout.write(`${ligneDeJournalTiers(e)}\n`),
});
// E-mail envoyé depuis l'écran (gabarit « fenêtre e-mail », E3, 27/12/2026) : actions `courriel_etat` et `courriel_envoyer`, écran seulement (ni n8n, ni robot, ni assistant : rien n'est branché dans le
// serveur de l'assistant). Un e-mail ne part que par le clic d'une personne sur « Envoyer ». La boîte d'envoi de l'espace est lue à l'exécution dans le secret `<ESPACE>_COURRIEL_ENVOI_SMTP`
// (absent = « pas branché », rien ne part) ; le compte de la porte doit pouvoir lire ce secret. Usages en liste fermée (base/courriel-usages.js) : l'essai seulement, réservé aux comptes titulaires.
// Sans la migration 231 : « pas branché ». Réservé à la maison qui a la base ; absent des autres plateformes (.github/A-FAIRE.md).
// E4 (27/12/2026) : `courriel_regler` et `courriel_debrancher`, comptes titulaires seulement (Réglages > « Boîte d'envoi des e-mails »). Le serveur d'envoi vient d'une liste fermée (fichier d'envoi) ;
// la connexion est vérifiée sans rien envoyer, puis CE secret-là est écrit (le compte de la porte doit pouvoir le créer et lui ajouter une version : geste d'installation par espace, .github/A-FAIRE.md ;
// sans ce droit : « Pas possible pour l'instant. »), puis un e-mail d'essai part à la boîte elle-même. Le mot de passe n'est jamais relu, renvoyé ni journalisé.
// E5 (27/12/2026) : usage `hausse_fournisseur` (le message d'une hausse, fenêtre « Contacter » des négociations) et `courriel_suivi`, une LECTURE : quels contacts notés viennent d'un e-mail parti.
const serviceCourrielAppPorte = creerServiceCourrielApp({
  lireConfiguration: creerLecteurConfiguration({ lireSecret: lecteurSecretsPorte }),
  ouvrirConnexion: ouvreurPorte,
  lireSecret: lecteurSecretsPorte,
  ecrireSecret: creerEcrivainSecrets(),
  verifier: async (args) => (await import('./base/tresorerie-courriel-envoi.js')).verifierBoite(args),
  stockage: creerStockageGcs(),
  estCompteAutorise: (email) => emailDans(comptesAutorises, email, 'minuscules'),
  outilsUsages: {
    estTitulaire: (email) => emailDans(comptesJeromeSeul, email, 'normalisee'),
    achatsFermes: (qui) => serviceEcheancesPorte.achatsFermes(qui), // E5, usage « hausse_fournisseur » : module des Achats allumé et pas réservé à un autre (même lecture des réglages que les portes « Échéances », service créé plus bas, appelé à la demande)
  },
  envoyer: async (args) => (await import('./base/tresorerie-courriel-envoi.js')).envoyerCourriel(args),
  journal: (e) => process.stdout.write(`${ligneDeJournalCourrielApp(e)}\n`),
});
// Échéances (E1-A, 25/12/2026) : les portes `echeances_*`, servies par le mécanisme des services d'écran (écran seulement par HTTP : ni n8n ni robot). Le service vérifie lui-même que le
// module est allumé avant d'ouvrir la base. Les fichiers sont rangés dans `echeances/` par ce service seul. Réservé à la maison qui a la base et la migration 211 ; absent des autres plateformes.
const serviceEcheancesPorte = creerServiceEcheances({
  lireConfiguration: creerLecteurConfiguration({ lireSecret: lecteurSecretsPorte }),
  ouvrirConnexion: ouvreurPorte,
  stockage: creerStockageGcs(),
  courrielBranche: (config) => courrielEcheancesBranche({ lireSecret: lecteurSecretsPorte, espace: config.espace }),
  estCompteAutorise: (email) => emailDans(comptesAutorises, email, 'minuscules'),
  lireReglageModules: () => lireReglageMaisonEcran(donnees),   // avec les modules réservés au titulaire, comme les compteurs du menu
  comptesTitulaires: comptesJeromeSeul,
  // E5 : la même adresse publique de la base que pour le lien du PDF d'une facture (assistant des Achats).
  adresseBase: async () => {
    if (!getApps().length) initializeApp();
    const doc = await getFirestore().collection('base_parametres').doc('connexion').get();
    return doc.exists ? doc.data()?.adresseBase : null;
  },
  journal: (e) => process.stdout.write(`${JSON.stringify(e)}\n`),
});
// gabarit:debut service
// gabarit:verrou-debut
// Module témoin (gabarit 2C, 27/12/2026) : les portes `temoin_*` du module d'exemple. Refusées partout sauf sur l'émulateur d'un codeur (enModeEssai) ; sa table n'est installée dans aucune base.
// gabarit:verrou-sinon
// // Module « Fiches témoin » : les portes `temoin_*`, servies par la porte commune de la base (écran) et appelées par ses outils d’assistant.
// gabarit:verrou-fin
const serviceTemoinPorte = creerServiceTemoin({
  lireConfiguration: creerLecteurConfiguration({ lireSecret: lecteurSecretsPorte }),
  ouvrirConnexion: ouvreurPorte,
  estCompteAutorise: (email) => emailDans(comptesAutorises, email, 'minuscules'),
  lireReglageModules: () => lireReglageMaisonEcran(donnees),
  comptesTitulaires: comptesJeromeSeul,
  // gabarit:verrou-debut
  enEssai: () => enModeEssai(),
  // gabarit:verrou-fin
  journal: (e) => process.stdout.write(`${JSON.stringify(e)}\n`),
});
// gabarit:service
/**
 * Les modules nés du gabarit : leur service (porte commune de la base) et leurs outils d'assistant, UNE ligne par module (le générateur scripts/nouveau-module.mjs l'ajoute).
 * Fonction (et non constante) : l'assistant est construit plus haut que les services.
 */
function modulesNeufs() {
  return [
    // gabarit:debut liste
    { id: 'temoin', outils: OUTILS_TEMOIN, service: serviceTemoinPorte },
    // gabarit:liste
  ];
}
// CHAQUE NUIT à 1 h 23 (Europe/Paris : hors du trou du changement d'heure). Réservée à la maison qui a la base (RESERVEES_JEROME, .github/A-FAIRE.md).
export const rentabiliteCopieNuit = onSchedule(
  { region: 'europe-west9', schedule: '23 1 * * *', timeZone: 'Europe/Paris', timeoutSeconds: 540, memory: '512MiB', maxInstances: 1, concurrency: 1, serviceAccount: compteDeService('porte-serveur') },
  async () => { await serviceTiersPorte.passage(); },
);
// Rentabilité (L5-B) : le retour de la page de connexion du logiciel de chantier. Publique par nécessité (leur page y renvoie le navigateur) : seul un « état » à usage unique, fabriqué
// pour un compte titulaire et valable 10 minutes, y fait quelque chose. Rien de la demande n'est recopié dans la page ni journalisé. Réservée à la maison qui a la base (.github/A-FAIRE.md).
export const retourLogicielChantier = onRequest(
  { region: 'europe-west9', maxInstances: 1, memory: '256MiB', timeoutSeconds: 60, invoker: 'public', serviceAccount: compteDeService('porte-serveur') },
  async (req, res) => {
    const { state, code } = req.query ?? {};
    const ok = req.method === 'GET' && typeof state === 'string' && typeof code === 'string' && (await serviceEnvoisPorte.terminerConnexion(state, code));
    res.set('cache-control', 'no-store').set('referrer-policy', 'no-referrer').status(ok ? 200 : 400).send(pageRetour(ok));
  },
);
export const basePorte = onRequest(
  {
    region: 'europe-west9',
    maxInstances: 3,
    memory: '1GiB',   // la porte envoie aussi les e-mails : plusieurs envois avec 10 Mo de pièces peuvent arriver en même temps
    timeoutSeconds: 120,
    invoker: 'public',
    cors: false, // CORS géré par la porte elle-même : seulement les origines du secret, jamais « * »
    serviceAccount: compteDeService('porte-serveur'),
  },
  avecOrigineProductionHttp(creerGestionnaireBasePorte({
    lireConfiguration: creerLecteurConfiguration({ lireSecret: lecteurSecretsPorte }),
    lireCleN8n: creerLecteurCleN8n({ lireSecret: lecteurSecretsPorte }),
    verifierJeton: (jeton) => { if (!getApps().length) initializeApp(); return getAuth().verifyIdToken(jeton, true); },
    estCompteAutorise: (email) => emailDans(comptesAutorises, email, 'minuscules'),
    ouvrirConnexion: ouvreurPorte,
    stockage: creerStockageGcs(),
    serviceAchats: serviceAchatsPorte,
    serviceCourrier: serviceCourrierPorte,
    serviceLecture: serviceLecturePorte,
    servicesEcran: [serviceControlesFacturesPorte, serviceRecalculControles, serviceHistoriqueAchatsPorte, serviceInterrupteurComptagePorte, serviceRattrapageReperesFacturesPorte, serviceRepereLotPorte, serviceRefaireCadresPorte, serviceTresoreriePorte, servicePrevisionnelPorte, serviceEcheancesPorte, ...modulesNeufs().map((m) => m.service), serviceEcartsPorte, serviceErreursPorte, serviceReglesCasesPorte, serviceReglesBlocPorte, serviceRelectureCodePorte, serviceTiersPorte, serviceCreationsPorte, serviceEnvoisPorte, serviceCourrielAppPorte, serviceCompteursPorte, servicePageFacturePorte, serviceAliasPorte],
    servicesRobot: [serviceCopieTresorerie],   // PR 8 : le robot de copie de la Trésorerie, voie `robot_copie` seule
    lireCleCopie: creerLecteurCleCopie({ lireSecret: lecteurSecretsPorte }),
    // « + Facture » (07/12/2026) : base/ajout-facture.js ; écran seulement. Réservé à la maison qui a la base, comme basePorte.
    serviceAjout: creerServiceAjout({
      lireLimiteJour: lireLimiteLecturesIa,
      lireConfiguration: creerLecteurConfiguration({ lireSecret: lecteurSecretsPorte }),
      ouvrirConnexion: ouvreurPorte,
      stockage: creerStockageGcs(),
      journal: (e) => process.stdout.write(`${JSON.stringify({ evenement: 'achats_ajout', ...e })}\n`),
    }),
    // Réglage de l'IA (moteur de règles, PR R0, migration 088) : `regles_lire` (écran, assistants, n8n en lecture) et `regles_regler` (écran ; n8n refusé dans le service). Réservé à la maison qui a la base.
    serviceRegles: creerServiceRegles({
      lireConfiguration: creerLecteurConfiguration({ lireSecret: lecteurSecretsPorte }),
      ouvrirConnexion: ouvreurPorte,
      journal: (e) => process.stdout.write(`${JSON.stringify({ evenement: 'regles_ia', ...e })}\n`),
    }),
    // Suggestions de l'IA par le serveur (PR A du 13/12/2026, migration 090) : la porte `suggestions_articles` (état, lancer, continuer, arreter), écran seulement ici ; n8n refusé dans le service.
    // Les bases Supabase gardent le webhook `suggestions`. Réservé à la maison qui a la base (RESERVEES_JEROME, .github/A-FAIRE.md : absent côté plateforme).
    serviceSuggestions: creerServiceSuggestions({
      lireConfiguration: creerLecteurConfiguration({ lireSecret: lecteurSecretsPorte }),
      ouvrirConnexion: ouvreurPorte,
      lireSecret: lecteurSecretsPorte,
      lirePlafond: lirePlafondSuggestions,
      journal: (e) => process.stdout.write(`${JSON.stringify({ evenement: 'suggestions_articles', ...e })}\n`),
    }),
    // Essai à blanc (04/12/2026, en-tête X-Porte-Essai-A-Blanc) : le compte de Jérôme seul, par l'écran, et seulement dans une maison dont le secret porte `essai_a_blanc: true`.
    comptesEssaiABlanc: COMPTES_BASE,
    journal: (e) => process.stdout.write(`${ligneDeJournalPorte(e)}\n`),
  }), { journal: journalOrigine }),
);

// `basePorteTest` (serveur de test, PR 2, 06/12/2026, spec « environnement-test ») : la porte de la base de TEST, servie par la réécriture « /base-porte/ » du site de test (firebase.serveur-test.json).
// Tout ce qui la distingue de `basePorte` (ses secrets, son lecteur, son connecteur, ses services, aucune lecture des factures par l'IA) est dans base/porte-serveur-test.js ; ici, seulement sa déclaration :
//  - compte de service dédié (securite/environnements.js), `maxInstances: 1` (C13), `timeoutSeconds: 60` = la coupure de Hosting (C7b : la fonction ne vit pas plus longtemps que la réécriture) ;
//  - JAMAIS enveloppée par `avecOrigineProductionHttp` : c'est la porte du site de test ;
//  - déclarée SEULEMENT si SERVEUR_TEST_ACTIF=oui (securite/environnements.js) : absente de tout autre projet. Réservée à la maison qui a la base (RESERVEES_JEROME, .github/A-FAIRE.md).
export const basePorteTest = SERVEUR_TEST_EN_SERVICE ? onRequest(
  {
    region: 'europe-west9',
    maxInstances: 1,
    memory: '512MiB',
    timeoutSeconds: 60,
    invoker: 'public',
    cors: false, // CORS géré par la porte elle-même : seulement les origines du secret de TEST, jamais « * »
    serviceAccount: compteDeService('porte-test'), // = ENVIRONNEMENTS.test.compteDeService (un test le vérifie) ; en clair ici : le contrôle maison-verrou exige un nom écrit
  },
  creerGestionnaireBasePorteTest({
    verifierJeton: (jeton) => { if (!getApps().length) initializeApp(); return getAuth().verifyIdToken(jeton, true); },
    estCompteAutorise: (email) => emailDans(comptesAutorises, email, 'minuscules'),
    comptesBase: COMPTES_BASE,
    lireModulesActifs: lireModulesActifsCourrier,
  }),
) : undefined;

/** L'adresse de la base de la maison (base_parametres/connexion) : sert aux liens signés rendus à l'assistant. */
async function lireConnexionBase() {
  if (!getApps().length) initializeApp();
  const doc = await getFirestore().collection('base_parametres').doc('connexion').get();
  return doc.exists ? doc.data() : null;
}

// Service des achats d'une maison pour l'assistant (outils MCP *_facture_achat, et dépôt d'une facture par lien d'envoi) : il ouvre lui-même la base (rôle `porte`, voie interne,
// même configuration que la porte ci-dessus) et passe par n8n pour les autres écritures (ticket neuf, webhooks de base_parametres/connexion sur l'hôte de n8n_url) ; les gestes sur une facture
// passent par le service des Achats (base/achats-base.js, le même que la route /action de la porte), dans ce processus, avec la voie de l'assistant (PR A6). Inerte sans base
// (« pas branchée »). Droits du compte `mcp-serveur` À DONNER dans la maison qui a la base : « Client Cloud SQL » et « Accesseur de secrets » sur le secret de configuration de la porte.
// Le compte du dépôt (`depotdocument`) a déjà ces droits (même compte que la porte). Aucune valeur n'est écrite dans les journaux (action, statut, code seulement).
const assistantAchats = creerAssistantAchats({
  lireConfiguration: creerLecteurConfiguration({ lireSecret: lecteurSecretsPorte }),
  ouvrirConnexion: creerOuvreurCloudSql(),
  estCompteAutorise: (email) => emailDans(comptesAutorises, email, 'minuscules'),
  lireConnexion: lireConnexionBase,
  lireIdentite: () => lireIdentiteAchats(donnees),
  stockage: creerStockageGcs(), // ajout direct d'une facture par notre code (base/ajout-facture.js)
  lireSecret: lecteurSecretsPorte,
  lireLimiteJour: lireLimiteLecturesIa,
  lirePlafondSuggestions,
  personnesFermees: (qui) => serviceEcheancesPorte.personnesFermees(qui), // les personnes des heures (module « rentabilite ») : même lecture des réglages que les portes « Échéances »
  journal: (e) => process.stdout.write(`${JSON.stringify({ evenement: 'achats_assistant', action: e?.action, statut: e?.statut, code: e?.code })}\n`),
});

// La seconde adresse « /assistant » : son service de lecture À PART (ni n8n, ni ajout, ni geste), transactions « lecture seule » seulement.
const serviceLectureAssistant = creerServiceLectureAssistant({
  lireIdentite: () => lireIdentiteAchats(donnees),
  lireConfiguration: creerLecteurConfiguration({ lireSecret: lecteurSecretsPorte }),
  ouvrirConnexion: creerOuvreurCloudSql(),
  estCompteAutorise: (email) => emailDans(comptesAutorises, email, 'minuscules'),
  journal: (e) => process.stdout.write(`${JSON.stringify({ evenement: 'assistant_lecture', action: e?.action, statut: e?.statut, code: e?.code })}\n`),
});

// Le Courrier lu par l'assistant (outils MCP lister_courrier, lire_courrier, lire_regles_courrier : lecture seule, tout texte d'e-mail entre balises). Mêmes injections que assistantAchats.
const assistantCourrier = creerAssistantCourrier({
  lireConfiguration: creerLecteurConfiguration({ lireSecret: lecteurSecretsPorte }),
  ouvrirConnexion: creerOuvreurCloudSql(),
  estCompteAutorise: (email) => emailDans(comptesAutorises, email, 'minuscules'),
  journal: (e) => process.stdout.write(`${JSON.stringify({ evenement: 'courrier_assistant', action: e?.action, statut: e?.statut, code: e?.code })}\n`),
});

// `automatisationsDecider` : appelée par l'écran « À valider » du module Automatisations (valider, refuser ou relancer une proposition). Contrôle l'appelant (mêmes comptes que `veille`),
// puis décide en une lecture-modification-écriture atomique (functions/src/coeur/propositions.js, le même code que les outils MCP). Même région, mêmes limites et même compte
// de service que `tableaudebordSaisir` : aucun droit de plus, aucun secret lu, rien de nouveau à créer avant le déploiement.
export const automatisationsDecider = onCallProduction(
  { region: 'europe-west9', maxInstances: 3, memory: '256MiB', timeoutSeconds: 60, serviceAccount: compteDeService('porte-serveur') },
  (requete) => {
    if (!getApps().length) initializeApp();
    return creerAppelDecider({ donnees: creerAccesFirestore(), journal: (e) => process.stdout.write(`${ligneDeJournalDecision(e)}\n`) })(requete);
  },
);

// `automatisationsRenommer` : icône « Renommer » du module Automatisations chez Jérôme (même nom que la fonction de la plateforme, même code de contrôle du nom : partage/automatisations/libelle.js).
// Écrit le seul champ « libelle » d'un document de la collection racine `workflows` ; contrôle de l'appelant comme `automatisationsDecider` ; mêmes région, limites et compte de service ; aucun secret, n8n n'est pas appelé.
export const automatisationsRenommer = onCallProduction(
  { region: 'europe-west9', maxInstances: 3, memory: '256MiB', timeoutSeconds: 60, serviceAccount: compteDeService('porte-serveur') },
  (requete) => {
    if (!getApps().length) initializeApp();
    return creerAppelRenommer({ db: () => getFirestore(), effacer: FieldValue.delete(), journal: (e) => process.stdout.write(`${ligneDeJournalRenommer(e)}\n`) })(requete);
  },
);

// Module Devis (24/10/2026) : les quatre transitions d'un devis se font ICI, jamais depuis le navigateur (les règles Firestore ne laissent écrire qu'un brouillon).
// Contrôle de l'appelant comme `automatisationsDecider` ; mêmes région, limites et compte de service ; aucun secret, aucun appel à n8n dans cette version.
const OPTIONS_DEVIS = { region: 'europe-west9', maxInstances: 3, memory: '256MiB', timeoutSeconds: 60, serviceAccount: compteDeService('porte-serveur') };
const appelDevis = (operation) => onCallProduction(OPTIONS_DEVIS, (requete) => {
  if (!getApps().length) initializeApp();
  return creerAppelDevis(operation, { donnees: () => creerAccesFirestore(), journal: (e) => process.stdout.write(`${ligneDeJournalDevis(e)}\n`) })(requete);
});
export const devisFinaliser = appelDevis('finaliser');
export const devisChangerStatut = appelDevis('changerStatut');
export const devisNouvelleVersion = appelDevis('nouvelleVersion');
export const devisArchiver = appelDevis('archiver');
export const devisSupprimer = appelDevis('supprimer');
export const devisEnregistrerEnvoi = appelDevis('enregistrerEnvoi'); // historique des envois par e-mail (le brouillon Gmail est créé par le navigateur, avec le Google de l'utilisateur)
export const devisModifierDestinataires = appelDevis('modifierDestinataires'); // destinataire et copie d'un devis finalisé ou envoyé (rien d'autre ne change)
export const devisChoisirAffaire = appelDevis('choisirAffaire'); // choisir l'affaire d'un devis finalisé qui n'en a pas (toutes les versions, montant recalculé, restaurable)
export const modeTestSupprimer = appelDevis('supprimerTests'); // Réglages > Mes tests : aperçu puis suppression de tous les éléments de test (mode test, PR 4)
export const devisMarquerTest = appelDevis('marquerTest'); // marquer ou démarquer comme test un devis finalisé (mode test, PR 3) ; un TEST- finalisé reste un test

// Or du village (27/11/2026) : gains vérifiés par le serveur (facture d'achat acceptée, facture de projet payée, devis signé), jamais écrits par le navigateur.
// Même compte de service que les devis (`porte-serveur`) ; la base des achats est lue en LECTURE SEULE quand la maison en a une (secret de la porte lu à l'exécution, jamais defineSecret) :
// sans base, la fonction se déploie et marche pour les deux autres sources. Dans une maison qui a la base, `porte-serveur` a déjà « Client Cloud SQL » et l'accès au secret de la porte (voir basePorte).
const verifierAchatVillage = creerVerificateurAchat({ lireConfiguration: creerLecteurConfiguration({ lireSecret: lecteurSecretsPorte }), ouvrirConnexion: creerOuvreurCloudSql() });
export const villageOr = onCallProduction(OPTIONS_DEVIS, (requete) => {
  if (!getApps().length) initializeApp();
  return creerAppelVillage({
    service: (email) => creerVillageOr({ db: getFirestore(), verifierAchat: (id) => verifierAchatVillage(id, email), horodatage: (ms) => Timestamp.fromMillis(ms) }),
    journal: (e) => process.stdout.write(`${ligneDeJournalVillage(e)}\n`),
  })(requete);
});

// `devisBase` (Devis 0.2.0, 28/11/2026) : l'écran du catalogue de vente (articles et familles) lit et écrit la base Cloud SQL de la maison par CETTE fonction,
// à part des Achats (service base/devis-base.js : rôle porte, par_ou = ecran, listes fermées, aucune suppression), jamais par n8n. Contrôle côté serveur à chaque appel,
// avant d'ouvrir la base : compte autorisé, module « devisbase » allumé ou module devis en mode SQL (reglages_maison/ecran, 30/11/2026), configuration de la base (secret de la porte lu à l'exécution,
// jamais defineSecret), mentions role/espace_base du jeton. Inerte tant que « devisbase » n'est pas déclaré dans le registre des modules (PR 3a) : elle refuse tout appel.
// Après chaque écriture réussie : signal devisbase_signaux/<espace> (compteur, objet, heure ; aucune donnée), un signal en échec ne fait pas échouer l'écriture.
// Même compte `porte-serveur` que villageOr : dans une maison qui a la base, il a déjà « Client Cloud SQL » et l'accès au secret de la porte. Absente de la plateforme (RESERVEES_JEROME).
const serviceDevisBase = creerDevisBase({
  lireConfiguration: creerLecteurConfiguration({ lireSecret: lecteurSecretsPorte }),
  ouvrirConnexion: creerOuvreurCloudSql(),
  // Voies d'assistant (outils MCP *_vente, PR 4) : compte autorisé de la maison exigé dans le service (même ligne que assistantAchats).
  estCompteAutorise: (email) => emailDans(comptesAutorises, email, 'minuscules'),
  // Prix de vente (A50-E1) : marge par défaut et mode de calcul des réglages de Devis (devis_parametres/reglages, Firestore), comme Devis 0.1.0 ; absent = 20 % en majoration.
  lireReglagesMarge: () => donnees.document('devis_parametres', 'reglages'),
  comptesEssaiABlanc: COMPTES_BASE, // essai à blanc (04/12/2026) : le compte de Jérôme seul, et seulement si le secret de la porte porte `essai_a_blanc: true`
  signaler: async (espace, objet) => {
    if (!getApps().length) initializeApp();
    await getFirestore().collection('devisbase_signaux').doc(espace).set({ compteur: FieldValue.increment(1), objet, maj_le: FieldValue.serverTimestamp() }, { merge: true });
  },
  journal: (e) => process.stdout.write(`${ligneDeJournalDevisBase(e)}\n`),
});
export const devisBase = onCallProduction(OPTIONS_DEVIS, (requete) => {
  if (!getApps().length) initializeApp();
  return creerAppelDevisBase({
    service: serviceDevisBase,
    lireReglage: () => lireReglageDevisEcran(donnees), // modules et source des données du Devis, une seule lecture, même cache de 60 s que le serveur MCP
    journal: (e) => process.stdout.write(`${ligneDeJournalDevisBase(e)}\n`),
  })(requete);
});

// « Préparer l'e-mail » (25/10/2026) : la fonction demande à un workflow n8n de créer un BROUILLON dans le Gmail du compte (PDF joint) ; ni l'appli ni n8n n'envoient jamais l'e-mail.
// L'adresse du webhook et son secret sont lus dans Secret Manager au moment de l'appel (N8N_DEVIS_EMAIL_URL, N8N_DEVIS_EMAIL_SECRET), jamais liés au déploiement : s'ils manquent,
// la fonction répond « pas encore branchée » et l'écran masque le bouton (devisPreparerEmailEtat). Le compte de service doit avoir « Accesseur de secrets » sur ces deux secrets (docs/ajouter-un-bouton-workflow.md).
// Le seul fichier qui fait le POST vers n8n est coeur/n8n-sortie.js (un test le borne). Le résultat revient par la porte (devis.lireEmail, devis.noterEmailPrepare).
export const devisPreparerEmail = onCallProduction(OPTIONS_DEVIS, (requete) => {
  if (!getApps().length) initializeApp();
  return creerAppelPreparerEmail({ donnees: () => creerAccesFirestore(), sortie: sortieN8nDevis, journal: (e) => process.stdout.write(`${ligneDeJournalDevis(e)}\n`) })(requete);
});
export const devisPreparerEmailEtat = onCallProduction(OPTIONS_DEVIS, (requete) => {
  if (!getApps().length) initializeApp();
  return creerAppelEtatPreparerEmail({ sortie: sortieN8nDevis })(requete);
});

// `crmsqlBase` (répertoire cœur du socle, C2, 18/12/2026) : les fiches des personnes et des organisations (et leurs étiquettes) se lisent et s'écrivent dans la base Cloud SQL de la maison
// par CETTE fonction (service base/crmsql-base.js : rôle porte, par_ou = ecran pour l'écran, listes fermées, aucune suppression : une fiche s'archive), jamais par n8n. Aucun écran pour l'instant.
// Les règles métier (doublons, SIREN, étiquettes protégées, journal) sont dans les fonctions de la base (migration 120) ; le service contrôle la forme et traduit les refus.
// Contrôle côté serveur à chaque appel, avant d'ouvrir la base : compte autorisé, configuration de la base (secret de la porte lu à l'exécution, jamais defineSecret), mentions role/espace_base du jeton.
// Pas d'interrupteur de module : c'est le socle. Même compte `porte-serveur` que devisBase : le compte du propriétaire du produit seul peut demander un essai à blanc (secret de la porte).
// Absente de la plateforme annexe (RESERVEES_JEROME) : pas de Cloud SQL de ce côté.
const serviceCrmsqlBase = creerCrmsqlBase({
  lireConfiguration: creerLecteurConfiguration({ lireSecret: lecteurSecretsPorte }),
  ouvrirConnexion: creerOuvreurCloudSql(),
  // Voies d'assistant (outils MCP, plus tard) : compte autorisé de la maison exigé dans le service.
  estCompteAutorise: (email) => emailDans(comptesAutorises, email, 'minuscules'),
  comptesEssaiABlanc: COMPTES_BASE,
  journal: (e) => process.stdout.write(`${ligneDeJournalCrmsqlBase(e)}\n`),
});
// E5 : ce que les outils Échéances de l'assistant peuvent faire, et rien d'autre : jamais un service entier du répertoire ou des Achats (base/echeances-assistant.js).
const gestesEcheances = creerGestesEcheances({
  echeances: serviceEcheancesPorte,
  crmsql: serviceCrmsqlBase,
  achats: serviceAchatsPorte,
  lireReglageModules: () => lireReglageMaisonEcran(donnees),
  comptesTitulaires: comptesJeromeSeul,
});
export const crmsqlBase = onCallProduction(OPTIONS_DEVIS, (requete) => {
  if (!getApps().length) initializeApp();
  return creerAppelCrmsqlBase({
    service: serviceCrmsqlBase,
    journal: (e) => process.stdout.write(`${ligneDeJournalCrmsqlBase(e)}\n`),
  })(requete);
});

// `visitesBase` (module « Visites », PR 1) : demandes, visites et comptes rendus dans la base de la maison (migration 214). Module éteint par défaut : le service refuse tant que
// « visites » n'est pas listé dans reglages_maison/ecran (lu à chaque appel). Les photos sont rangées dans la réserve de l'espace. Les outils MCP passent par cette même porte (décision 48, base/visites-assistant.js).
// Absente de la plateforme annexe (pas de Cloud SQL de ce côté).
const dependancesVisites = {
  lireConfiguration: creerLecteurConfiguration({ lireSecret: lecteurSecretsPorte }),
  ouvrirConnexion: creerOuvreurCloudSql(),
  // Module listé, et répertoire réservé au titulaire = visites réservées aussi (lu à chaque appel).
  moduleAllume: creerVisitesOuvertes({ lireReglageModules: () => lireReglageMaisonEcran(donnees), comptesTitulaires: comptesJeromeSeul, journal: (e) => process.stdout.write(`${ligneDeJournalVisites(e)}\n`) }),
  stockage: creerStockageGcs(),
  lireConnexion: lireConnexionBase, // le lien d'une photo rendu à l'assistant
  estCompteAutorise: (email) => emailDans(comptesAutorises, email, 'minuscules'),
  journal: (e) => process.stdout.write(`${ligneDeJournalVisites(e)}\n`),
};
// Le seul endroit qui construit le service : l'écran, l'assistant et le PDF passent par les mêmes contrôles.
const creerServiceVisites = (plus) => creerVisitesBase({
  ...dependancesVisites,
  comptesEssaiABlanc: COMPTES_BASE,
  ...plus,
});
const serviceVisitesBase = creerServiceVisites();
// Les Visites par l'assistant (outils MCP et lien des photos) : la même porte, plus la réserve au titulaire et la création d'un client par le répertoire (fonction fermée).
const assistantVisites = creerAssistantVisites({
  service: serviceVisitesBase, repertoire: serviceCrmsqlBase, lireReglage: () => lireReglageMaisonEcran(donnees),
  estTitulaire: (email) => emailDans(comptesJeromeSeul, email, 'normalisee'),
});
export const visitesBase = onCallProduction(OPTIONS_DEVIS, (requete) => {
  if (!getApps().length) initializeApp();
  return creerAppelVisitesBase({ service: serviceVisitesBase, journal: (e) => process.stdout.write(`${ligneDeJournalVisites(e)}\n`) })(requete);
});

// `visitesPdf` (module « Visites », PR B) : le PDF du compte rendu. Les mêmes contrôles que `visitesBase` (le même service, borné à sa lecture) et le même Chromium que le devis ;
// mémoire et temps à part (les photos). Absente de la plateforme annexe.
const servicePdfVisites = creerVisitesPdf({
  service: creerServiceVisites({ actions: [ACTION_PDF] }),
  lireConfiguration: dependancesVisites.lireConfiguration,
  lireConnexion: lireConnexionBase,
  stockage: dependancesVisites.stockage,
  lireEntete: creerLecteurEnteteVisites({ donnees }),
  convertir: (html, options) => convertirHtmlEnPdf(html, options),
  journal: dependancesVisites.journal,
});
export const visitesPdf = onCallProduction({ ...OPTIONS_DEVIS, memory: '2GiB', timeoutSeconds: 300, concurrency: 1, maxInstances: 2 }, (requete) => {
  if (!getApps().length) initializeApp();
  return creerAppelVisitesBase({ service: servicePdfVisites, journal: dependancesVisites.journal })(requete);
});

// Module Rendez-vous (14/11/2026) : les SMS partent DIRECTEMENT par l'API de ClickSend (coeur/sms-direct.js), sans n8n. La connexion (identifiant, clé, jeton de l'adresse de réponse) est dans Secret Manager
// (CLICKSEND_RDV), lue à l'exécution : absente, « Envoyer » reste grisé (rdvEtat). Le compte de service doit avoir « Accesseur de secrets » sur ce secret.
const smsDirect = creerSmsDirect({
  lireSecret: creerLecteurSecrets(),
  donneesDe: () => { if (!getApps().length) initializeApp(); return { base: '', donnees: creerAdaptateur({ db: getFirestore() }) }; },
  baseLien: baseLienMaison, // (calculé à l'appel) lien du rendez-vous dans les alertes « un créneau convient à tous » / « aucun créneau commun » (jamais de secret dedans)
});
const journalRdv = (e) => process.stdout.write(`${JSON.stringify({ fonction: 'rdv', ...e })}\n`);
export const rdvEtat = onCallProduction(OPTIONS_DEVIS, (requete) => {
  if (!getApps().length) initializeApp();
  return creerAppelRdvEtat({ sortie: smsDirect })(requete);
});
export const rdvEnvoyer = onCallProduction({ ...OPTIONS_DEVIS, timeoutSeconds: 120 }, (requete) => {
  if (!getApps().length) initializeApp();
  return creerAppelRdvEnvoyer({ donnees: () => creerAccesFirestore(), sortie: smsDirect, journal: journalRdv })(requete);
});
// Saisie de la connexion ClickSend depuis Réglages > Rendez-vous : RÉSERVÉE à Jérôme (identité contrôlée à l'exécution). La clé est vérifiée auprès de ClickSend puis rangée dans Secret Manager (CLICKSEND_RDV) ;
// elle n'est jamais rendue ni journalisée. Le compte de service doit pouvoir ajouter une version de secret (docs/rdv-sms-clicksend.md).
const connexionSms = creerConnexionSms({
  lireSecret: creerLecteurSecrets(),
  ecrireSecret: creerEcrivainSecrets(),
  verifier: verifierConnexion,
  adresseDe: (espace, jeton) => `${adresseFonction('rdvReponseSms')}/${jeton}`,
});
export const rdvConnexionSms = onCallProduction(OPTIONS_DEVIS, (requete) => {
  if (!getApps().length) initializeApp();
  return creerAppelRdvConnexion({ connexion: connexionSms, journal: journalRdv })(requete);
});
// Module Pilotage (étape 1, 23/11/2026, d'abord chez Jérôme seulement : RESERVEES_JEROME) : tableaux de bord lus dans le Postgres du client. La connexion (hôte, base, utilisateur, mot de passe, certificat) est dans
// Secret Manager (SUPABASE_INDICATEURS, JSON), lue à l'exécution et jamais liée au déploiement : absente, les tuiles répondent « n'a pas pu être lue ». Le compte de service doit avoir « Accesseur de secrets » sur ce secret.
// Le seul fichier qui parle à Postgres est pilotage/postgres.js (un test le borne). Le réglage (pilotage_parametres/reglages) n'est lu et écrit que par le serveur (règles Firestore : tout refusé).
const journalPilotage = (e) => process.stdout.write(`${ligneDeJournalPilotage(e)}\n`);
const servicePilotage = creerServicePilotage({
  donnees: () => { if (!getApps().length) initializeApp(); return creerAccesFirestore(); },
  connecter: creerConnecteurPostgres({ lireSecret: creerLecteurSecrets() }),
  journalErreur: (type, etat) => journalPilotage({ action: 'lecture', statut: 'erreur', type, etat }),
});
// Les outils MCP du Tableau de bord (lecture seule, super admin) lisent ce MÊME service ; `mcp` a son propre cache de 60 s (par processus) : un écart de 60 s au plus avec l'écran est normal.
const assistantPilotage = creerAssistantPilotage({ service: servicePilotage });
const OPTIONS_PILOTAGE = { ...OPTIONS_DEVIS, maxInstances: 2 };
export const pilotageLire = onCallProduction(OPTIONS_PILOTAGE, (requete) => {
  if (!getApps().length) initializeApp();
  return creerAppelPilotageLire({ service: servicePilotage, journal: journalPilotage })(requete);
});
export const pilotageEnregistrerReglages = onCallProduction(OPTIONS_PILOTAGE, (requete) => {
  if (!getApps().length) initializeApp();
  return creerAppelPilotageEnregistrer({ service: servicePilotage, journal: journalPilotage })(requete);
});
// Filet : toutes les 15 minutes, envoie les SMS dus (relances, rappel de la veille, confirmation…) même si personne n'a cliqué. Rien à faire si la connexion n'est pas branchée.
export const rdvEnvoiPlanifie = onSchedule(
  { region: 'europe-west9', schedule: '*/15 * * * *', timeZone: 'Europe/Paris', timeoutSeconds: 300, memory: '256MiB', maxInstances: 1, serviceAccount: OPTIONS_DEVIS.serviceAccount },
  async () => {
    const bilan = await smsDirect.tirer('interne', { budgetMs: 200_000, avecSolde: true }); // la fonction dure 300 s : le budget laisse de la marge (jamais coupée en plein envoi)
    if (bilan.branche) journalRdv({ action: 'planifie', statut: bilan.arret ? 'arret' : 'ok', arret: bilan.arret, envoyes: bilan.envoyes, echecs: bilan.echecs, incertains: bilan.incertains, restants: bilan.restants, alertesSolde: bilan.alertesSolde ?? 0 });
  },
);
// Réponses par SMS : ClickSend appelle cette adresse (POST) avec le jeton secret en dernier morceau du chemin. Invocation publique côté Google ; la vraie porte est le jeton (sinon 404, sans rien dire).
export const rdvReponseSms = onRequest(
  { region: 'europe-west9', invoker: 'public', maxInstances: 3, memory: '256MiB', timeoutSeconds: 60, serviceAccount: OPTIONS_DEVIS.serviceAccount },
  creerGestionnaireReponses({ sms: smsDirect, espaceFixe: 'interne', journal: journalRdv }),
);

// PDF d'un devis (25/10/2026) : fabriqué PAR LE SERVEUR dès qu'un devis passe de brouillon à finalisé (déclencheur Firestore `devisPdfAuto`), jamais par le navigateur.
// Chromium est lancé dans la fonction (2 GiB de mémoire, un navigateur par appel) ; le PDF est rangé dans Cloud Storage du projet (devis/<affaire>/<devis>/…, jamais public),
// et l'état est noté sur le devis (`pdf.statut` : en_cours, ok, echec). Rien à configurer : ni dossier, ni variable.
// Le même code est copié dans functions-plateforme/serveur/ pour l'autre projet (la plateforme) et déclaré dans functions-plateforme/src/index.js : là-bas, un déclencheur par espace.
const baseLienDevis = () => adresseSite(); // calculée à l'appel (le projet n'est connu qu'à l'exécution)
const stockageDevis = stockageDuProjet;
const OPTIONS_PDF = { ...OPTIONS_DEVIS, memory: '2GiB', timeoutSeconds: 120, concurrency: 1, maxInstances: 2 };
const limiteurPdf = creerLimiteur({ donnees: null }); // seul `requete` (compteur en mémoire) sert ici, jamais `reserver` ; créé une seule fois : un compteur par compte, partagé par tous les appels de cette instance
const journalPdf = (e) => process.stdout.write(`${ligneDeJournalDevisPdf(e)}\n`);

// Réessai à la demande (icône d'avertissement, rattrapage des devis déjà finalisés) ou PDF « brouillon » filigrané : `devisPdf({ devisId, brouillon? })`.
export const devisPdf = onCallProduction(OPTIONS_PDF, (requete) => {
  if (!getApps().length) initializeApp();
  return creerAppelDevisPdf({ donnees: () => creerAccesFirestore(), baseLien: baseLienDevis(), stockage: stockageDevis, journal: journalPdf, limiteur: limiteurPdf })(requete);
});
// Lien de lecture signé de 5 minutes : c'est ce que l'application appelle quand on clique sur le document « DEV-… v1 – Objet.pdf » de l'affaire.
export const devisPdfLien = onCallProduction(OPTIONS_DEVIS, (requete) => {
  if (!getApps().length) initializeApp();
  return creerAppelDevisPdfLien({ donnees: () => creerAccesFirestore(), stockage: stockageDevis, journal: journalPdf })(requete);
});
// Déclencheur : ne réagit qu'au passage brouillon -> finalisé (l'écriture de `pdf` ne le relance donc jamais) et ne lève jamais d'erreur (pas de rejeu).
export const devisPdfAuto = onDocumentUpdated(
  { document: 'devis_devis/{devisId}', region: 'europe-west9', memory: '2GiB', timeoutSeconds: 540, concurrency: 1, maxInstances: 2, retry: false, serviceAccount: compteDeService('porte-serveur') },
  (evenement) => {
    if (!getApps().length) initializeApp();
    return creerDeclencheurPdf({
      donnees: () => creerAccesFirestore(), baseLien: baseLienDevis(), stockage: stockageDevis, journal: journalPdf,
      convertir: (html, options) => convertirHtmlEnPdf(html, options),
    })(evenement);
  },
);

// Onglet « Documents » (28/10/2026) : fichiers déposés dans une affaire ou un projet, rangés dans Cloud Storage du projet (documents/<affaire|projet>/<id>/…, jamais publics) avec une fiche
// `documents_stockes` écrite par le serveur seulement. Aucune règle Storage ne change (le navigateur n'y accède jamais : le dépôt et la lecture passent par ces fonctions, la lecture par un lien
// signé de 5 minutes). Même compte de service que les PDF. Le dépôt reçoit le fichier en base64 (corps d'appel ~32 Mo au plus : 20 Mo de fichier) : il lui faut plus de mémoire et de temps que les devis.
const OPTIONS_DOCUMENT_DEPOT = { ...OPTIONS_DEVIS, memory: '1GiB', timeoutSeconds: 300, concurrency: 2, maxInstances: 2 };
const journalDocuments = (e) => process.stdout.write(`${ligneDeJournalDocuments(e)}\n`);
const appelDocument = (operation, options) => onCallProduction(options, (requete) => {
  if (!getApps().length) initializeApp();
  return creerAppelDocument(operation, { donnees: () => creerAccesFirestore(), stockage: stockageDevis, journal: journalDocuments })(requete);
});
export const documentDeposer = appelDocument('deposer', OPTIONS_DOCUMENT_DEPOT);
export const documentLien = appelDocument('lien', OPTIONS_DEVIS);
export const documentRenommer = appelDocument('renommer', OPTIONS_DEVIS);
export const documentSupprimer = appelDocument('supprimer', OPTIONS_DEVIS);
// Lien d'envoi temporaire (17/11/2026) : l'assistant demande un lien (outil MCP `demander_lien_depot`), le fichier arrive ICI (adresse /depot/<lien> du site, réécrite par firebase.json vers ce service ; le nom du
// service est le nom de la fonction en minuscules). Invocation publique côté Google : la vraie porte est le lien (256 bits, 10 minutes, un seul usage, une seule fiche ; les photos d'une visite : 30 au plus, une seule visite) ; sans lien valable, rien n'est dit.
// Même compte et mêmes contrôles que `documentDeposer` ; le contenu et le lien ne sont jamais écrits dans les journaux. Absent des espaces de la plateforme pour l'instant (tests/ecarts-fonctions.test.js).
let gestionnaireDepot = null;
export const depotdocument = onRequest(
  { ...OPTIONS_DOCUMENT_DEPOT, invoker: 'public', cors: false },
  avecOrigineProductionHttp((req, res) => {
    if (!getApps().length) initializeApp();
    gestionnaireDepot ??= creerGestionnaireDepot({
      donnees: () => creerAccesFirestore(), stockage: stockageDevis, journal: (e) => process.stdout.write(`${JSON.stringify({ evenement: 'depot_lien', ...e })}\n`),
      deposerAchat: (demande) => assistantAchats.deposerFacture(demande), // lien d'une facture d'achat (outil ajouter_facture_achat)
      deposerPhotoVisite: (demande) => assistantVisites.deposerPhoto(demande), // lien des photos d'une visite (outil demander_lien_photos_visite)
      deposerEcheance: (demande) => gestesEcheances.deposer(demande), // lien du PDF d'une échéance (outil demander_lien_depot_echeance)
    });
    return gestionnaireDepot(req, res);
  }, { journal: journalOrigine }),
);

// `deploiementVerifier` (25/10/2026) : contrôles du serveur pour la page Réglages > Déploiement (« les fonctions répondent », « les personnes autorisées »).
// Mêmes comptes que les devis ; même région, limites et compte de service ; AUCUN secret déclaré (un secret absent ferait échouer tout le déploiement), rien n'est écrit.
export const deploiementVerifier = onCallProduction({ ...OPTIONS_DEVIS, timeoutSeconds: 30 }, (requete) => creerAppelDeploiement({
  version: VERSION_SERVEUR, journal: (e) => process.stdout.write(`${ligneDeJournalDeploiement(e)}\n`),
  // Lignes « PDF » de la page : le stockage répond ; les trois fonctions du PDF sont déclarées dans CE serveur (un serveur plus ancien ne connaît pas ces lignes : elles restent orange).
  pdf: { bucket: bucketDuProjet, fonctions: () => [devisPdf, devisPdfLien, devisPdfAuto].every((f) => f) },
})(requete));

// `veille` : appelée par l'appli (boutons « Ajouter » et « Résumer » du module Veille). Le jeton du bouton Résumer vit ici (Secret Manager),
// jamais dans la page. Le secret VEILLE_JETON_RESUMER doit être créé avant le déploiement (docs/veille-ajout-et-resume.md).
const JETON_RESUMER = defineSecret('VEILLE_JETON_RESUMER');
export const veille = onCallProduction(
  { region: 'europe-west9', maxInstances: 3, memory: '256MiB', timeoutSeconds: 60, secrets: [JETON_RESUMER] },
  (requete) => {
    if (!getApps().length) initializeApp();
    const service = creerServiceVeille({ donnees: creerAdaptateur({ db: getFirestore() }), lireJeton: () => JETON_RESUMER.value() });
    return creerAppelVeille({ service, journal: (e) => process.stdout.write(`${JSON.stringify({ severity: 'INFO', message: 'veille', ...e })}\n`) })(requete);
  },
);

// `reseauxsociauxBuffer` : lecture SEULE des posts LinkedIn dans Buffer (module Réseaux sociaux), réservée aux comptes de Jérôme. La clé vit dans Secret Manager
// (BUFFER_API_KEY, déjà créé : un secret absent ferait échouer tout le déploiement), jamais dans la page. Aucune écriture dans Buffer, aucune dans Firestore.
const CLE_BUFFER = defineSecret('BUFFER_API_KEY');
export const reseauxsociauxBuffer = onCallProduction(
  { region: 'europe-west9', maxInstances: 3, memory: '256MiB', timeoutSeconds: 60, secrets: [CLE_BUFFER] },
  (requete) => {
    const service = creerServiceBuffer({ lireCle: () => CLE_BUFFER.value() });
    return creerAppelBuffer({ service, journal: (e) => process.stdout.write(`${JSON.stringify({ severity: 'INFO', message: 'reseauxsociauxBuffer', ...e })}\n`) })(requete);
  },
);

// Relevé des chiffres des posts (module Réseaux sociaux) : Buffer ne donne que les chiffres d'aujourd'hui, donc on en garde une photo par post et par semaine dans la table
// `reseauxsociaux_mesures` (créée à la première écriture). Même clé BUFFER_API_KEY que ci-dessus (lecture SEULE dans Buffer ; la seule écriture est dans notre base).
// Deux portes pour la même logique : `reseauxsociauxMesuresHebdo` (planifiée, chaque lundi 06:00 à Paris) et `reseauxsociauxReleverMesures` (bouton / appel à la main, mêmes comptes que la lecture).
// Les écritures vont DIRECTEMENT dans Firestore, sans le moteur d'audit du CRM (`crm_audit`, réservé aux données du CRM et à leur restauration) : ce sont des relevés automatiques, un par post et par semaine,
// qu'on ne « restaure » jamais ; la trace est la ligne de journal Cloud (nombre lu, écrit, tronqué). Même identifiant = même document : relancer ne double rien.
const journalMesures = (e) => process.stdout.write(`${JSON.stringify({ severity: e.statut === 'ok' ? 'INFO' : 'WARNING', message: 'reseauxsociauxMesures', ...e })}\n`);
const releverMaintenant = ({ ecraser }) => {
  if (!getApps().length) initializeApp();
  const db = getFirestore();
  const donnees = {
    // Lots de 400 documents (limite Firestore : 500). ecraser : `set` sans fusion remplace le document de la semaine. Sinon : on lit d'abord ce qui existe, on ne crée que le reste (`create`).
    async ecrire(collection, documents, options) {
      let ecrits = 0;
      let ignores = 0;
      for (let i = 0; i < documents.length; i += 400) {
        const tranche = documents.slice(i, i + 400);
        const refs = tranche.map((d) => db.collection(collection).doc(d.id));
        const existants = options.ecraser ? [] : await db.getAll(...refs);
        const lot = db.batch();
        tranche.forEach((d, k) => {
          if (options.ecraser) { lot.set(refs[k], d.donnees); ecrits += 1; } else if (existants[k].exists) ignores += 1; else { lot.create(refs[k], d.donnees); ecrits += 1; }
        });
        await lot.commit();
      }
      return { ecrits, ignores };
    },
  };
  return releverMesures({ service: creerServiceBuffer({ lireCle: () => CLE_BUFFER.value() }), donnees, journal: journalMesures, ecraser });
};
// 540 s = maximum d'une fonction planifiée ; une lecture de 50 pages de 100 posts tient largement dedans (quelques secondes par page).
// Module éteint dans la maison : une ligne d'information, aucune lecture de Buffer (la clé n'y est pas remplie). Voir automatisations/service-absent.js.
const moduleDeLaMaison = (id) => etatModule(id, { lireReglage: () => lireReglageDevisEcran(donnees), modulesActifs: modulesActifsMaison });
export const reseauxsociauxMesuresHebdo = onSchedule(
  { region: 'europe-west9', schedule: '0 6 * * 1', timeZone: 'Europe/Paris', secrets: [CLE_BUFFER], timeoutSeconds: 540, memory: '256MiB', maxInstances: 1, retryCount: 3 }, // relance possible : l'écriture est idempotente (même semaine = même document)
  async () => {
    if (await moduleDeLaMaison('reseauxsociaux') === 'eteint') {
      process.stdout.write(`${JSON.stringify({ severity: 'INFO', message: 'reseauxsociauxMesures : module éteint, aucun relevé' })}\n`);
      return;
    }
    try {
      await releverMaintenant({ ecraser: true });
    } catch (e) {
      process.stdout.write(`${JSON.stringify({ severity: 'ERROR', message: 'reseauxsociauxMesures : relevé hebdomadaire en échec', nom: e?.name, code: e?.code })}\n`);
      throw e; // le lancement apparaît en échec dans Cloud Scheduler
    }
  },
);
export const reseauxsociauxReleverMesures = onCallProduction(
  { region: 'europe-west9', maxInstances: 1, memory: '256MiB', timeoutSeconds: 540, secrets: [CLE_BUFFER] },
  (requete) => creerAppelReleve({ relever: () => releverMaintenant({ ecraser: false }), journal: (e) => process.stdout.write(`${JSON.stringify({ severity: 'INFO', message: 'reseauxsociauxReleverMesures', ...e })}\n`) })(requete),
);

// Automatisations (workflows n8n) dans Chevalier IA OS : copie de TES workflows « interne » et vue administrateur de tous les propriétaires.
// INTERRUPTEUR DE MISE EN SERVICE. Toute fusion dans main déploie TOUTES les fonctions de ce dossier (.github/workflows/firebase-hosting.yml) ; si le secret N8N_API_KEY
// ou le compte de service ci-dessous n'existe pas encore dans chevalier-ia-os, le déploiement ÉCHOUE et le CRM n'est plus mis à jour. Tant que cette constante est `false`,
// les deux fonctions ne sont donc pas déclarées (rien n'est déployé, l'écran le dit poliment). Elle passe à `true` dans une petite PR, APRÈS le guide de
// docs/automatisations-n8n.md (partie 11) : secret créé, compte de service créé avec ses trois droits.
export const AUTOMATISATIONS_EN_SERVICE = true;
// Compte dédié : « Utilisateur Cloud Datastore » sur le projet du CRM (écrire TES copies), « Accesseur de secrets » sur N8N_API_KEY, et SEULEMENT « Lecteur Cloud Datastore » sur le projet lié
// (champ projet_plateforme_lie de la fiche reglages_maison/maison : lecture de l'autre base, le compte ne peut pas y écrire, même par erreur).
const COMPTE_AUTOMATISATIONS = compteDeService('automatisations-serveur'); // adresse complète dans le projet courant (securite/maison.js)
const dbOs = () => { if (!getApps().length) initializeApp(); return getFirestore(); };
/**
 * Base du projet lié (la plateforme) : une 2e application nommée, mêmes identifiants du compte de service, en lecture seule (droits IAM).
 * Le projet est lu dans la fiche de la maison (projet_plateforme_lie) ; vide ou fiche illisible : null (la vue administrateur le dit, rien n'est lu ailleurs).
 */
const dbApp = async () => {
  if (!getApps().length) initializeApp();
  let projet = '';
  try { projet = await texteDe('projet_plateforme_lie'); } catch { projet = ''; }
  if (!projet) return null;
  const existante = getApps().find((a) => a.name === `plateforme-${projet}`);
  return getFirestore(existante ?? initializeApp({ projectId: projet }, `plateforme-${projet}`));
};

// `consoleVersions` (28/11/2026, Console phase 2) : lit la version tamponnée du CRM et de l'immeuble (console/versions.js). Jérôme seul, même contrôle d'identité que `consoleEtat`.
// Absente de la plateforme (RESERVEES_JEROME). Tourne avec le compte des automatisations, seul compte qui lit l'immeuble aujourd'hui ; à remplacer par un compte dédié en lecture seule plus tard.
const DEMARRAGE_INSTANCE = Date.now(); // heure de démarrage de cette instance : un CRM « en retard » tamponné avant elle attend son prochain tampon (moins d'une heure)
export const consoleVersions = onCallProduction(
  { region: 'europe-west9', maxInstances: 2, memory: '256MiB', timeoutSeconds: 30, serviceAccount: COMPTE_AUTOMATISATIONS },
  (requete) => creerAppelConsoleVersions({
    lireVersions: () => lireVersionsBatiments({ dbOs, dbApp, reference: versionApplication(), demarrage: DEMARRAGE_INSTANCE }),
    journal: (e) => process.stdout.write(`${ligneDeJournalConsole(e)}\n`),
  })(requete),
);

// Base d'une maison du registre (projet Google à lire, `lecture_projet`) : une application nommée, mêmes identifiants du compte de service, réutilisée si elle existe déjà.
// La lecture n'aboutit que si Jérôme a donné au compte le droit de lecture sur ce projet ; sinon le relevé note « injoignable », sans erreur.
const ouvrirBaseMaison = (projet) => {
  if (!getApps().length) initializeApp();
  const nom = `plateforme-${projet}`;
  return getFirestore(getApps().find((a) => a.name === nom) ?? initializeApp({ projectId: projet }, nom));
};
const projetOuNull = () => { try { return projetCourant(); } catch { return null; } };
// Projet de l'immeuble lié (même champ que dbApp) : une maison du registre ne peut pas pointer vers lui (console/registre.js). Illisible : null.
const projetImmeubleOuNull = async () => { try { return (await texteDe('projet_plateforme_lie')) || null; } catch { return null; } };

// `consoleBatiments` (28/11/2026, Console phase 2, PR 2) : le registre privé (maisons), les appartements de l'immeuble et les relevés copiés chez Jérôme (console/batiments.js).
// Jérôme seul, même contrôle d'identité que `consoleEtat`. Absente de l'immeuble (RESERVEES_JEROME). Compte des automatisations, seul lecteur de l'immeuble aujourd'hui.
export const consoleBatiments = onCallProduction(
  { region: 'europe-west9', maxInstances: 2, memory: '256MiB', timeoutSeconds: 30, serviceAccount: COMPTE_AUTOMATISATIONS },
  (requete) => creerAppelConsoleBatiments({
    lireBatiments: async () => lireBatimentsConsole({ dbOs, dbApp, projetCourant: projetOuNull(), projetImmeuble: await projetImmeubleOuNull() }),
    journal: (e) => process.stdout.write(`${ligneDeJournalConsole(e)}\n`),
  })(requete),
);

// `consoleConformite` (28/11/2026) : Console > Conformité, le dernier passage du robot mensuel (console/conformite.js), noms résolus à la lecture.
// Jérôme seul, même contrôle d'identité que `consoleEtat`. Lecture seule. Absente de l'immeuble (RESERVEES_JEROME). Compte des automatisations (seul lecteur de l'immeuble).
export const consoleConformite = onCallProduction(
  { region: 'europe-west9', maxInstances: 2, memory: '256MiB', timeoutSeconds: 30, serviceAccount: COMPTE_AUTOMATISATIONS },
  (requete) => creerAppelConsoleConformite({
    lireConformite: async () => lireConformite({ db: dbOs(), dbApp, projetCourant: projetOuNull(), projetImmeuble: await projetImmeubleOuNull() }),
    journal: (e) => process.stdout.write(`${ligneDeJournalConsole(e)}\n`),
  })(requete),
);

// `consoleConformiteRobot` (28/11/2026) : LA seule porte de la Console réservée au robot du mois (exception écrite à « Jérôme seul » et à « lecture seule »,
// docs/console.md section 13). Invocation publique côté Google, comme `porte` : un `invoker` nommant un compte casserait le déploiement dans les maisons, et un droit
// donné à la main serait effacé à chaque déploiement. Le contrôle est DANS LE CODE (console/conformite.js) : jeton d'identité Google du compte `interne-controle-espaces` (A63, 30/11/2026 ; prévu sous le nom `robot-conformite`)
// (en-tête X-Robot-Jeton, audience = adresse de cette fonction, e-mail vérifié), AVANT toute lecture ; puis inerte hors du CRM (projet lié vide = 404).
// Déployée aussi dans les maisons (même dossier) : elle n'y fait rien. Absente de l'immeuble (RESERVEES_JEROME). Aucun secret lu.
let verificateurJeton = null; // google-auth-library chargée seulement au premier appel (rien au chargement du module)
const verifierJetonRobot = async (jeton, audience) => {
  if (!verificateurJeton) { const { OAuth2Client } = await import('google-auth-library'); verificateurJeton = new OAuth2Client(); }
  const ticket = await verificateurJeton.verifyIdToken({ idToken: jeton, audience });
  return ticket.getPayload();
};
export const consoleConformiteRobot = onRequest(
  { region: 'europe-west9', maxInstances: 2, memory: '256MiB', timeoutSeconds: 60, invoker: 'public', cors: false, serviceAccount: COMPTE_AUTOMATISATIONS },
  (req, res) => creerPorteRobotConformite({
    verifierJeton: verifierJetonRobot,
    audience: () => adresseFonction('consoleConformiteRobot'),
    compteRobot: () => compteDeService('interne-controle-espaces'),
    dbOs,
    ...actionsRobotConformite({ db: dbOs, dbApp, ouvrirBase: ouvrirBaseMaison, projetCourant: projetOuNull, horodatage: () => FieldValue.serverTimestamp() }),
    journal: (e) => process.stdout.write(`${ligneDeJournalRobot(e)}\n`),
  })(req, res),
);

// `comptageMensuel` (rapport mensuel, étape 1) : porte en lecture seule qui ne rend que des nombres pour un mois (base/comptage-mensuel.js). Jeton d'identité Google du SEUL compte
// désigné par la fiche de la maison (`comptage_robot_compte`) ; sans ce champ, inerte. Absente de la plateforme (RESERVEES_JEROME).
export const comptageMensuel = onRequest(
  { region: 'europe-west9', maxInstances: 1, memory: '256MiB', timeoutSeconds: 60, invoker: 'public', cors: false, serviceAccount: compteDeService('porte-serveur') },
  (req, res) => creerPorteComptageMensuel({
    verifierJeton: verifierJetonRobot,
    audience: () => adresseFonction('comptageMensuel'),
    compteRobot: async () => (await lireReglagesMaison()).comptage_robot_compte,
    lireConfiguration: creerLecteurConfiguration({ lireSecret: lecteurSecretsPorte }),
    ouvrirConnexion: ouvreurPorte,
    journal: (e) => process.stdout.write(`${ligneDeJournalComptage(e)}\n`),
  })(req, res),
);

// `consoleReleve` (28/11/2026, Console phase 2, PR 2) : toutes les heures (au quart, après les tampons de l'heure pile), copie dans la base de Jérôme la version tamponnée
// du CRM, de l'immeuble et de chaque maison du registre (console/releve.js). N'écrit QUE dans la base de Jérôme ; jamais au chargement du module.
// Déployée aussi dans les maisons (même dossier) : sans immeuble relié, elle sort sans rien écrire. Absente de l'immeuble (RESERVEES_JEROME).
// A61 (29/11/2026) : au changement d'état d'un bâtiment (devient injoignable, redevient joignable), une ligne de journal dédiée (console/alerte-releve.js) ;
// l'alerte de Cloud Monitoring du projet du CRM (scripts/console-alerte-injoignable.js) en fait un e-mail à Jérôme. Aucun secret, aucun envoi de courrier ici.
export const consoleReleve = onSchedule(
  { region: 'europe-west9', schedule: '15 * * * *', timeZone: 'Europe/Paris', timeoutSeconds: 120, memory: '256MiB', maxInstances: 1, serviceAccount: COMPTE_AUTOMATISATIONS },
  async () => {
    await releverBatiments({
      dbOs, dbApp, ouvrirBase: ouvrirBaseMaison, projetCourant: projetOuNull(), projetImmeuble: await projetImmeubleOuNull(), horodatage: () => FieldValue.serverTimestamp(),
      journal: (e) => process.stdout.write(`${ligneDeJournalReleve(e)}\n`),
      alerter: (a) => { process.stdout.write(`${ligneAlerteReleve(a)}\n`); },
    });
  },
);

const CLE_N8N = AUTOMATISATIONS_EN_SERVICE ? defineSecret('N8N_API_KEY') : null;
const lecteurN8n = () => creerLecteurN8n({ cle: CLE_N8N.value(), url: () => texteDe('n8n_url') }); // adresse du n8n : fiche de la maison

export const automatisationsInterneHoraire = AUTOMATISATIONS_EN_SERVICE ? onSchedule(
  { region: 'europe-west9', schedule: '0 * * * *', timeZone: 'Europe/Paris', secrets: [CLE_N8N], timeoutSeconds: 300, memory: '512MiB', maxInstances: 1, serviceAccount: COMPTE_AUTOMATISATIONS },
  async () => {
    if (await sansN8n({ lireAdresse: () => texteDe('n8n_url'), lireModule: () => moduleDeLaMaison('automatisations') })) {
      process.stdout.write(`${JSON.stringify({ severity: 'INFO', message: 'automatisationsInterneHoraire : pas de n8n dans cet espace, aucune copie' })}\n`);
      return;
    }
    await copieInterne({ db: dbOs(), dbPlateforme: await dbApp(), n8n: lecteurN8n() });
  },
) : undefined;

export const automatisationsAdmin = AUTOMATISATIONS_EN_SERVICE ? onCallProduction(
  { region: 'europe-west9', secrets: [CLE_N8N], timeoutSeconds: 120, memory: '256MiB', maxInstances: 3, serviceAccount: COMPTE_AUTOMATISATIONS },
  async (requete) => {
    try {
      return await administrateur({ db: dbOs(), dbPlateforme: await dbApp(), n8n: lecteurN8n, auth: requete.auth, donnees: requete.data });
    } catch (e) {
      if (e instanceof Refus) throw new HttpsError(e.code, e.message);
      process.stdout.write(`${JSON.stringify({ severity: 'ERROR', message: 'Journal : erreur inattendue (administrateur)', nom: e?.name })}\n`);
      throw new HttpsError('internal', 'Une erreur est survenue.');
    }
  },
) : undefined;
