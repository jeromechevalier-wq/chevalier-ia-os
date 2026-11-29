// Fonctions Firebase de la plateforme clients (codebase « plateforme »), région de Paris. Chantier 0 (25/11/2026) : aucun nom de projet ici ; il vient de Google
// (GCLOUD_PROJECT : serveur/src/securite/maison.js), les comptes de service se calculent avec compteDeService (projet courant), l'adresse de n8n est dans la fiche reglages_maison/maison.
// Module Automatisations (workflows n8n, chantier 14). NON déployées par le workflow du CRM ; voir docs/automatisations-n8n.md.
// La clé d'API de n8n est dans Secret Manager (nom : IMMEUBLE_N8N_API_KEY, calculé depuis le champ `espace` de la fiche ; repli sur N8N_API_KEY pendant la transition) ;
// elle n'est lue qu'au moment d'un appel (serveur/src/securite/cle-n8n.js), jamais liée au déploiement.
import { initializeApp, getApps } from 'firebase-admin/app';
import { getFirestore, Timestamp, FieldValue } from 'firebase-admin/firestore';
import { getStorage } from 'firebase-admin/storage';
import { onCall, onRequest, HttpsError } from 'firebase-functions/v2/https';
import { onDocumentUpdated } from 'firebase-functions/v2/firestore';
import { onSchedule } from 'firebase-functions/v2/scheduler';
import { logger } from 'firebase-functions';
import { creerLecteurN8n, ErreurN8n } from './n8n.js';
import { copieHoraire, rafraichir, renommer, Refus } from './appels.js';
import { creerMcpClients } from './mcp-clients.js';
import { reglerEspace } from './espace.js';
import { deciderClient } from './propositions.js';
import { transitionDevis, preparerEmailDevis, etatPreparerEmail } from './devis.js';
import { villageOrClient } from './village.js';
import { envoyerRdv, etatRdv, tirerPourTous, connexionRdv } from './rdv.js';
import { creerSmsDirect, creerGestionnaireReponses, verifierConnexion } from '../serveur/src/coeur/sms-direct.js';
import { creerConnexionSms } from '../serveur/src/coeur/connexion-sms.js';
import { tamponnerVersion } from '../serveur/src/coeur/tampon-version.js';
import { creerEcrivainSecrets } from '../serveur/src/securite/ecrire-secret.js';
import { creerAdaptateur } from '../serveur/partage/porte/adaptateur.js';
import { fabriquerPdfClient, lienPdfClient, creerDeclencheurPdfClient, baseLienPlateforme } from './devis-pdf.js';
import { adresseFonction, reserveParDefaut, compteDeService } from '../serveur/src/securite/maison.js';
import { texteDe, espaceDe } from '../serveur/src/securite/reglages-maison.js';
import { creerLecteurCleApiN8n, creerLecteurN8nDiffere, TEXTE_CLE_ABSENTE } from '../serveur/src/securite/cle-n8n.js';
import { appelDocument } from './documents.js';
import { verifierDeploiementClient } from './deploiement.js';
import { VERSION_SERVEUR } from '../serveur/src/version.js';
import { creerGestionnairePortePlateforme, creerModulesActifs } from './porte.js';
import { creerSortieN8n } from '../serveur/src/coeur/n8n-sortie.js';
import { creerLecteurSecrets } from '../serveur/src/securite/secrets.js';
import { creerStockage } from '../serveur/src/devis/stockage.js';
import { convertirHtmlEnPdf } from '../serveur/src/devis/chromium.js';

if (!getApps().length) initializeApp();
const db = () => getFirestore();
const REGION = 'europe-west9';
const bucketMarques = () => reserveParDefaut(); // images des marques : la réserve par défaut du projet (celle de storage.plateforme.rules), lue à l'appel

// Clé d'API n8n de l'espace, lue au premier appel d'une méthode du lecteur, gardée 5 minutes, repli sur l'ancien nom pendant la transition (cle-n8n.js).
const lireCleN8n = creerLecteurCleApiN8n({ lireEspace: () => espaceDe() });
const lecteur = () => creerLecteurN8nDiffere({ lireCle: lireCleN8n, creer: (cle) => creerLecteurN8n({ cle, url: () => texteDe('n8n_url') }), erreurCleAbsente: () => new ErreurN8n('refuse', TEXTE_CLE_ABSENTE) }); // adresse du n8n : fiche de la maison

/** Traduit un refus interne en erreur Firebase (le message est écrit pour être lu par l'utilisateur). */
function enHttps(e) {
  if (e instanceof Refus) return new HttpsError(e.code, e.message);
  logger.error('Journal : erreur inattendue', { nom: e?.name, detail: e?.message });
  return new HttpsError('internal', 'Une erreur est survenue.');
}

// Toutes les heures (heure de Paris).
export const automatisationsCopieHoraire = onSchedule(
  { region: REGION, schedule: '0 * * * *', timeZone: 'Europe/Paris', timeoutSeconds: 300, memory: '512MiB', maxInstances: 1 },
  async () => { await copieHoraire({ db: db(), n8n: lecteur() }); },
);

// Bouton « Rafraîchir » et mise à jour automatique de l'écran : le client est déduit de l'identité, jamais d'un paramètre.
export const automatisationsRafraichir = onCall(
  { region: REGION, timeoutSeconds: 120, memory: '256MiB', maxInstances: 5 },
  async (requete) => {
    try { return await rafraichir({ db: db(), n8n: lecteur(), auth: requete.auth }); } catch (e) { throw enHttps(e); }
  },
);

// Renommer l'affichage d'un workflow (éditeurs du client seulement). Ne touche pas à n8n : pas de secret nécessaire.
export const automatisationsRenommer = onCall(
  { region: REGION, timeoutSeconds: 30, memory: '256MiB', maxInstances: 5 },
  async (requete) => {
    try { return await renommer({ db: db(), auth: requete.auth, donnees: requete.data }); } catch (e) { throw enHttps(e); }
  },
);

// MCP des clients : un lien par client (https://<projet>.web.app/mcp/<client>), comptes lus dans les membres, profil déduit du rôle.
// Invocation publique côté Google (comme le MCP de Jérôme) : la vraie porte est la connexion Google + la fiche de membre, revérifiées à chaque appel.
// Le nom « mcpclients » est celui du service Cloud Run visé par les réécritures de firebase.plateforme.json. Code : functions/src/clients/ (copié dans serveur/ au déploiement).
// Compte dédié `mcp-clients@` : Firestore, « Créateur d'objets Storage » (dépôt de texte), secrets du brouillon d'e-mail, et (à donner, docs/securite-et-pannes.md section 12) la lecture du stockage + la signature de ses liens.
export const mcpclients = onRequest(
  { region: REGION, maxInstances: 3, memory: '256MiB', timeoutSeconds: 120, invoker: 'public', cors: false, serviceAccount: compteDeService('mcp-clients') },
  creerMcpClients(),
);

// Mon espace (2.10.0) : un éditeur du client règle lui-même nom, couleur, logo, images, texte d'accueil et membres de son espace (Réglages > Mon espace, Membres et rôles).
// Les règles Firestore et Storage ne changent pas : c'est cette fonction, avec son compte dédié, qui écrit marques/<client> et les membres, après avoir vérifié que l'appelant est éditeur.
// Aucun secret. Compte dédié : « Utilisateur Cloud Datastore » et, sur Storage, « Administrateur des objets » limité aux fichiers marques/. À créer AVANT le déploiement (docs/mon-espace.md), sinon le déploiement échoue.
export const espaceReglages = onCall(
  { region: REGION, timeoutSeconds: 60, memory: '512MiB', maxInstances: 5, serviceAccount: compteDeService('espace-reglages') },
  async (requete) => {
    try { return await reglerEspace({ db: db(), bucket: getStorage().bucket(bucketMarques()), nomBucket: bucketMarques(), auth: requete.auth, donnees: requete.data }); } catch (e) { throw enHttps(e); }
  },
);

// Module Devis (24/10/2026) : les quatre transitions d'un devis se font ICI, jamais depuis le navigateur (les règles Firestore ne laissent écrire qu'un brouillon).
// Le client est une cible vérifiée (éditeur du client, module « devis » actif), pas une confiance. Aucun secret, aucun appel à n8n dans cette version, aucun compte de service nouveau
// (le compte par défaut de la fonction suffit à lire et écrire Firestore). Ces fonctions ne sont déployées que par le workflow MANUEL de la plateforme.
const OPTIONS_DEVIS = { region: REGION, timeoutSeconds: 60, memory: '256MiB', maxInstances: 5 };
const appelDevis = (operation) => onCall(OPTIONS_DEVIS, async (requete) => {
  try { return await transitionDevis({ db: db(), auth: requete.auth, donnees: requete.data, operation }); } catch (e) { throw enHttps(e); }
});
export const devisFinaliser = appelDevis('finaliser');
export const devisChangerStatut = appelDevis('changerStatut');
export const devisNouvelleVersion = appelDevis('nouvelleVersion');
export const devisArchiver = appelDevis('archiver');
export const devisSupprimer = appelDevis('supprimer');
export const devisEnregistrerEnvoi = appelDevis('enregistrerEnvoi'); // historique des envois par e-mail
export const devisModifierDestinataires = appelDevis('modifierDestinataires'); // destinataire et copie d'un devis finalisé ou envoyé (rien d'autre ne change)
export const devisChoisirAffaire = appelDevis('choisirAffaire'); // choisir l'affaire d'un devis finalisé qui n'en a pas (toutes les versions, montant recalculé, restaurable)
export const modeTestSupprimer = appelDevis('supprimerTests'); // Réglages > Mes tests (mode test, PR 4) : éditeur seul, module Devis non exigé
export const devisMarquerTest = appelDevis('marquerTest'); // marquer ou démarquer comme test un devis finalisé (mode test, PR 3)

// Or du village (27/11/2026) : même cœur que chez Jérôme (serveur/src/coeur/village-or.js), sous clients/<client>/ ; éditeur ou lecteur du client (le lecteur ne gagne rien).
// Pas de base des achats ici : la source « facture validée » répond « indisponible » (.github/A-FAIRE.md). Déployée seulement par le workflow MANUEL de la plateforme, avec Jérôme.
export const villageOr = onCall(OPTIONS_DEVIS, async (requete) => {
  try { return await villageOrClient({ db: db(), auth: requete.auth, donnees: requete.data, horodatage: (ms) => Timestamp.fromMillis(ms) }); } catch (e) { throw enHttps(e); }
});

// `automatisationsDecider` chez les clients (28/10/2026) : écran « À valider » du module Automatisations (valider, refuser, relancer une proposition), même code métier que chez Jérôme
// (serveur/src/coeur/propositions.js). Le client est une cible vérifiée (éditeur du client, module « automatisations » actif), jamais une confiance ; tout s'écrit sous clients/<client>/.
// Aucun secret, aucun compte de service nouveau, mêmes région et limites que les fonctions de devis. Déployée seulement par le workflow MANUEL de la plateforme, avec Jérôme.
const journalDecision = (e) => {
  const ligne = { action: e.action, statut: e.statut, code: e.code, decision: e.decision, dureeMs: e.dureeMs }; // liste blanche : jamais le contenu d'une proposition
  if (e.statut === 'erreur') logger.error('automatisationsDecider', ligne); else logger.info('automatisationsDecider', ligne);
};
export const automatisationsDecider = onCall(OPTIONS_DEVIS, async (requete) => {
  try { return await deciderClient({ db: db(), auth: requete.auth, donnees: requete.data, journal: journalDecision }); } catch (e) { throw enHttps(e); }
});

// Page Réglages > Déploiement (25/10/2026) : contrôles du serveur pour l'espace demandé (éditeurs seulement, sans condition de module). Rien n'est écrit, AUCUN secret déclaré
// (un secret absent ferait échouer le déploiement de toutes les fonctions), aucun compte de service nouveau. Déployée seulement par le workflow MANUEL de la plateforme.
export const deploiementVerifier = onCall({ ...OPTIONS_DEVIS, timeoutSeconds: 30 }, async (requete) => {
  try { return await verifierDeploiementClient({
    db: db(), auth: requete.auth, donnees: requete.data, version: VERSION_SERVEUR,
    // Lignes « PDF » : le stockage répond ; les trois fonctions du PDF sont déclarées dans CE serveur (un serveur plus ancien ne connaît pas ces lignes : elles restent orange jusqu'au déploiement « fonctions »).
    pdf: { bucket: () => getStorage().bucket(bucketMarques()), fonctions: () => [devisPdf, devisPdfLien, devisPdfAuto].every((f) => f) },
  }); } catch (e) { throw enHttps(e); }
});

// « Préparer l'e-mail » (25/10/2026) : demande au workflow n8n DU CLIENT de créer un brouillon dans le Gmail du compte (PDF joint) ; rien n'est envoyé, ni par l'appli ni par n8n.
// L'adresse du webhook et son secret sont dans Secret Manager, UN couple PAR CLIENT (N8N_DEVIS_EMAIL_URL_<client>, N8N_DEVIS_EMAIL_SECRET_<client>), lus au moment de l'appel : sans eux,
// l'écran du client ne montre pas le bouton (devisPreparerEmailEtat). Le compte de service de la fonction doit avoir « Accesseur de secrets » sur ces secrets (docs/ajouter-un-bouton-workflow.md).
// Déployée seulement par le workflow MANUEL de la plateforme, avec Jérôme ; le résultat revient par la porte du client (devis.lireEmail, devis.noterEmailPrepare).
const sortieN8nDevis = creerSortieN8n({ lireSecret: creerLecteurSecrets() });
export const devisPreparerEmail = onCall(OPTIONS_DEVIS, async (requete) => {
  try { return await preparerEmailDevis({ db: db(), auth: requete.auth, donnees: requete.data, sortie: sortieN8nDevis }); } catch (e) { throw enHttps(e); }
});
export const devisPreparerEmailEtat = onCall(OPTIONS_DEVIS, async (requete) => {
  try { return await etatPreparerEmail({ db: db(), auth: requete.auth, donnees: requete.data, sortie: sortieN8nDevis }); } catch (e) { throw enHttps(e); }
});

// Module Rendez-vous chez les clients (14/11/2026) : « Envoyer les propositions », SMS de pluie ou d'annulation (rdvEnvoyer) et l'état du branchement (rdvEtat). Même code que chez Jérôme (serveur/src/coeur/rdv-envoi.js).
// Les SMS partent DIRECTEMENT par l'API de ClickSend (serveur/src/coeur/sms-direct.js) avec la connexion DU client : secret CLICKSEND_RDV_<client> (identifiant, clé, jeton de l'adresse de réponse), lu au moment
// de l'appel : sans lui, « Envoyer » reste grisé. AUCUN secret déclaré (un secret absent ferait échouer le déploiement de toutes les fonctions). Éditeurs seulement, module « rdv » actif exigé.
// Déployées seulement par le workflow MANUEL de la plateforme, avec Jérôme.
const smsDirect = creerSmsDirect({
  lireSecret: creerLecteurSecrets(),
  donneesDe: (client) => ({ base: `clients/${client}`, donnees: creerAdaptateur({ db: db() }) }),
  moduleActif: async (client) => (await creerModulesActifs({ db: db() })(client)).includes('rdv'),
  espaceRacine: null, // sur la plateforme, tous les secrets portent le nom du client (un client nommé « interne » garde son suffixe)
  baseLien: baseLienPlateforme, // lien du rendez-vous dans les alertes (`#/espace/<client>/rdv/liste/<id>`)
});
export const rdvEnvoyer = onCall({ ...OPTIONS_DEVIS, timeoutSeconds: 120 }, async (requete) => {
  try { return await envoyerRdv({ db: db(), auth: requete.auth, donnees: requete.data, sortie: smsDirect }); } catch (e) { throw enHttps(e); }
});
export const rdvEtat = onCall(OPTIONS_DEVIS, async (requete) => {
  try { return await etatRdv({ db: db(), auth: requete.auth, donnees: requete.data, sortie: smsDirect }); } catch (e) { throw enHttps(e); }
});
// Saisie de la connexion ClickSend d'UN client depuis son écran Réglages > Rendez-vous : RÉSERVÉE à Jérôme (identité contrôlée à l'exécution, même pour un éditeur du client). La clé est vérifiée auprès de ClickSend
// puis rangée dans Secret Manager (CLICKSEND_RDV_<client>) ; elle n'est jamais rendue ni journalisée. Le compte d'exécution doit pouvoir ajouter une version de secret (docs/rdv-sms-clicksend.md).
const connexionSms = creerConnexionSms({
  lireSecret: creerLecteurSecrets(),
  ecrireSecret: creerEcrivainSecrets(),
  verifier: verifierConnexion,
  adresseDe: (client, jeton) => `${adresseFonction('rdvReponseSms')}/${client}/${jeton}`,
  espaceRacine: null,
});
export const rdvConnexionSms = onCall(OPTIONS_DEVIS, async (requete) => {
  try { return await connexionRdv({ auth: requete.auth, donnees: requete.data, connexion: connexionSms, modulesActifs: creerModulesActifs({ db: db() }) }); } catch (e) { throw enHttps(e); }
});
// Filet : toutes les 15 minutes, les SMS dus de chaque client branché (relances, rappel de la veille, confirmation…).
export const rdvEnvoiPlanifie = onSchedule(
  { region: REGION, schedule: '*/15 * * * *', timeZone: 'Europe/Paris', timeoutSeconds: 300, memory: '256MiB', maxInstances: 1 },
  async () => {
    const bilan = await tirerPourTous({ db: db(), sortie: smsDirect, modulesActifs: creerModulesActifs({ db: db() }) });
    if (bilan.branches || bilan.interrompu) logger.info('Rendez-vous : tir planifié', bilan);
  },
);
// Tampon de version (28/11/2026, Console phase 2) : toutes les heures, l'immeuble note sa version (version.json) et le numéro de structure de ses données
// dans reglages_maison/version (même code que chez Jérôme : serveur/src/coeur/tampon-version.js). UNE fiche pour tout l'immeuble (tous les appartements ont la même version).
export const tamponVersion = onSchedule(
  { region: REGION, schedule: '0 * * * *', timeZone: 'Europe/Paris', timeoutSeconds: 60, memory: '256MiB', maxInstances: 1 },
  async () => { await tamponnerVersion({ db: db(), horodatage: () => FieldValue.serverTimestamp() }); },
);
// Réponses par SMS : ClickSend appelle cette adresse (POST) avec « <client>/<jeton> » en chemin. Invocation publique côté Google ; la vraie porte est le jeton (sinon 404, sans rien dire).
export const rdvReponseSms = onRequest(
  { region: REGION, invoker: 'public', maxInstances: 3, memory: '256MiB', timeoutSeconds: 60 },
  creerGestionnaireReponses({ sms: smsDirect, journal: (e) => logger.error('Rendez-vous : réponse par SMS en échec', { code: e.code }) }),
);

// PDF des devis chez les clients : fabriqué PAR LE SERVEUR dès qu'un devis passe de brouillon à finalisé (déclencheur `devisPdfAuto`), jamais par le navigateur. Chromium tourne dans la fonction
// (2 GiB) ; le PDF est rangé dans Cloud Storage sous clients/<client>/devis/… (jamais public) et lu par un lien signé de 5 minutes (`devisPdfLien`, éditeurs ET lecteurs).
// AUCUN secret déclaré (un secret absent ferait échouer le déploiement de toutes les fonctions). Compte de service dédié, à créer AVANT le déploiement (docs/pdf-clients.md) :
// sans lui, le déploiement de TOUTES les fonctions de la plateforme échoue. Déployées seulement par le workflow MANUEL de la plateforme, avec Jérôme.
const COMPTE_PDF = compteDeService('devis-pdf'); // adresse complète dans le projet courant (securite/maison.js)
const OPTIONS_PDF = { region: REGION, memory: '2GiB', timeoutSeconds: 120, concurrency: 1, maxInstances: 2, serviceAccount: COMPTE_PDF };
const stockagePdf = () => creerStockage({ bucket: getStorage().bucket(bucketMarques()) });
const journalPdf = (e) => {
  const ligne = { action: e.action, statut: e.statut, code: e.code, dureeMs: e.dureeMs };
  if (e.statut === 'erreur') logger.error('devisPdf', ligne); else logger.info('devisPdf', ligne);
};
export const devisPdf = onCall(OPTIONS_PDF, async (requete) => {
  try { return await fabriquerPdfClient({ db: db(), auth: requete.auth, donnees: requete.data, convertir: (html, options) => convertirHtmlEnPdf(html, options), stockage: stockagePdf, nomBucket: bucketMarques(), journal: journalPdf }); } catch (e) { throw enHttps(e); }
});
export const devisPdfLien = onCall({ region: REGION, memory: '256MiB', timeoutSeconds: 60, maxInstances: 5, serviceAccount: COMPTE_PDF }, async (requete) => {
  try { return await lienPdfClient({ db: db(), auth: requete.auth, donnees: requete.data, stockage: stockagePdf, journal: journalPdf }); } catch (e) { throw enHttps(e); }
});
// Onglet « Documents » (28/10/2026) : fichiers déposés dans une affaire ou un projet, rangés sous clients/<client>/documents/… (jamais publics) avec une fiche `documents_stockes` écrite par le serveur seulement.
// Aucune règle Storage ne change. MÊME compte de service que les PDF (devis-pdf, « Administrateur des objets » sur clients/) : rien de nouveau à créer. Déposer et supprimer : éditeurs ; lire : éditeurs et lecteurs.
// Le dépôt reçoit le fichier en base64 (corps d'appel ~32 Mo au plus : 20 Mo de fichier) : mémoire et délai augmentés. Déployées seulement par le workflow MANUEL de la plateforme, avec Jérôme.
const OPTIONS_DOCUMENT_DEPOT = { region: REGION, memory: '1GiB', timeoutSeconds: 300, concurrency: 2, maxInstances: 2, serviceAccount: COMPTE_PDF };
const OPTIONS_DOCUMENT = { region: REGION, memory: '256MiB', timeoutSeconds: 60, maxInstances: 5, serviceAccount: COMPTE_PDF };
const journalDocuments = (e) => {
  const ligne = { action: e.action, statut: e.statut, code: e.code, dureeMs: e.dureeMs };
  if (e.statut === 'erreur') logger.error('documents', ligne); else logger.info('documents', ligne);
};
const appelDoc = (operation, options) => onCall(options, async (requete) => {
  try { return await appelDocument({ operation, db: db(), auth: requete.auth, donnees: requete.data, stockage: stockagePdf, journal: journalDocuments }); } catch (e) { throw enHttps(e); }
});
export const documentDeposer = appelDoc('deposer', OPTIONS_DOCUMENT_DEPOT);
export const documentLien = appelDoc('lien', OPTIONS_DOCUMENT);
export const documentRenommer = appelDoc('renommer', OPTIONS_DOCUMENT);
export const documentSupprimer = appelDoc('supprimer', OPTIONS_DOCUMENT);

// Déclencheur : ne réagit qu'au passage brouillon -> finalisé (l'écriture de `pdf` ne le relance donc jamais), ne fabrique que si le module « devis » est actif chez ce client, ne lève jamais d'erreur.
export const devisPdfAuto = onDocumentUpdated(
  { document: 'clients/{client}/devis_devis/{devisId}', region: REGION, memory: '2GiB', timeoutSeconds: 540, concurrency: 1, maxInstances: 2, retry: false, serviceAccount: COMPTE_PDF },
  (evenement) => creerDeclencheurPdfClient({ db: db(), convertir: (html, options) => convertirHtmlEnPdf(html, options), stockage: stockagePdf, nomBucket: bucketMarques(), journal: journalPdf })(evenement),
);

// La porte des workflows n8n des clients (31/10/2026) : les workflows d'un client (ex. « préparer l'e-mail d'un devis ») rappellent le serveur par HTTPS avec une clé PAR CLIENT
// (cle-n8n.<client>.…, retrouvée par son empreinte dans `plateforme_cles`). Atteinte par la réécriture Hosting `/porte` (firebase.plateforme.json). L'invocation est publique côté Google
// (invoker 'public') : la vraie porte est la clé + le contrôle d'intégrité du workflow (étiquette et nom « client-<client> », lu dans n8n avec la clé d'API n8n de l'espace, IMMEUBLE_N8N_API_KEY) ; le client vient de la clé, jamais de la requête.
// Tourne avec le compte existant des PDF (devis-pdf@ : Firestore, lecture de clients/ dans le bucket, jeton pour signer le lien du PDF). Aucune règle Firestore : le serveur seul lit `plateforme_cles`.
// Déployée seulement par le workflow MANUEL de la plateforme (choix « porte »), avec Jérôme ; la réécriture est publiée ensuite par le choix « hosting ».
export const porte = onRequest(
  { region: REGION, maxInstances: 3, memory: '256MiB', timeoutSeconds: 60, invoker: 'public', cors: false, serviceAccount: COMPTE_PDF },
  creerGestionnairePortePlateforme({ lireSecret: lireCleN8n }),
);
