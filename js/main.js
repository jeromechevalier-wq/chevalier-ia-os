// Démarrage de Chevalier IA OS.
import { demarrerPwa } from './os/pwa.js';
import { surveillerTableaux } from './os/tableaux-ajustes.js';
import { appliquerTheme, afficherConnexion, monterCoquille, ESPACE_RACINE, espaceRacineAffiche, nommerOngletMaison } from './os/shell.js';
import { surveillerCompte, connecter, deconnecter, preparerCrm, reprendreEspaceDuLien, MESSAGE_REFUS } from './os/auth.js';
import { MESSAGE_UTILISER_LIEN } from './os/connexion-logique.js';
import { MESSAGE_PUBLIC_ABSENT, MESSAGE_PANNE_REGLAGES, configurationNeutre, voitTresorerie, sansTresorerieSiNonAutorise, voitPrevisionnel, sansPrevisionnelSiNonAutorise, modulesEcranBrut, modulesMasquesEcranBrut, modulesReservesEcranBrut, besoinsEcranBrut, estCompteTitulaire, definirModulesRetires, oublierModulesRetires } from './os/comptes-maison.js';
import { modulesDeLaMaison, lireModulesMasques, modulesDeLaCoquille, moduleDeLaRoute, lireModulesJeromeSeul, sansModulesJeromeSeul, modulesReservesEffectifs } from './os/maison-modules.js';
import { lireBesoinsMaison, ROUTE_VILLAGE, routeDuBesoin } from './os/maison-village.js';
import { monterVillage } from './os/village-ecran.js';
import { besoinsServis } from './os/village-damier.js';
import { creerDonneesVillage } from './os/village-donnees.js';
import { creerPetitesVillage } from './os/village-petites-lecture.js';
import { activerOr, lireOr, surOr, orConnu, acheterOr, parcellesConnues, ramasserOr } from './os/village-or.js';
import { lirePreferences, ecrirePreferences, preferencesParDefaut } from './os/village-preferences.js';
import { defauts as defautsAccueil } from './os/village-preferences-logique.js';
import { routeCourante, routeDepuisHash, segments, surChangementRoute, naviguer, definirPrefixe, suivreLiensDuPrefixe, lien, ROUTE_DEFAUT } from './os/router.js';
import { estRouteEspace } from './os/marque.js';
import { actionsDuPortail } from './os/portail-actions.js';
import { portailDevisBranche } from './os/portail-branche.js';
import { PORTAILS, portailDeRoute, routeSansPortail, modulesDuPortail, cleEntreeDe, ecranSocleDeRoute } from './os/portail.js';
import { MODULES as MODULES_TOUS } from './os/modules.js';
import { peutVoirConsole } from './modules/console/acces.js';
import { pagesTechniquesCachees } from './os/acces-reserve.js';
import { demarrerObjectifs, arreterObjectifs } from './os/objectifs.js';
import { monterReglages } from './os/reglages-differe.js'; // la page Réglages n'est chargée qu'à son ouverture (étape 4B du temps de chargement)
import { rendreJournal } from './os/journal.js';
import { oublierSourcesJournal } from './os/sources-journal.js';
import { demarrerJournal, arreterJournal } from './os/journal-donnees.js';
import { demarrer as demarrerSocle, arreter as arreterSocle } from './modules/crm/donnees.js';
import { objectifsDepart as objectifsNeutres, CONFIG_NEUTRE } from './modules/crm/logique.js';
import { h, icone, lirePreference, vider, remplir, toast, fermerFenetresDeSession } from './os/ui.js';
import { afficherBandeauOrdinateur } from './os/bandeau-ordinateur.js';
import { afficherBandeauServeurTest } from './os/bandeau-serveur-test.js';
import { serveurDuNavigateur, SERVEUR_TEST, SERVEUR_PRODUCTION, modulesDuServeur, accueilDuServeurTest, compteDuServeur, besoinsDuServeur } from './os/serveur.js';
import { monterModules, blocEchecMontage, EchecMontage } from './os/montage.js';
import { repere, sessionOuverte } from './os/reperes.js';
import { CROCHETS_TEST, MODE_EMULATEURS } from './os/firebase.js';
import { saisieDeRoute } from './os/recherche-logique.js';

repere('noyau'); // js/main.js démarre : tous les fichiers du noyau sont arrivés (repères du chargement : js/os/reperes.js)
appliquerTheme(lirePreference('theme', 'sombre'));
demarrerPwa();
surveillerTableaux();
afficherBandeauServeurTest(); // serveur de test (PR 2, 06/12/2026) : bandeau permanent sur le site de test, jamais sur la production
afficherBandeauOrdinateur(); // pas de version téléphone (01/12/2026) : sur un petit écran tactile, rappel « zoome avec deux doigts », chez Jérôme comme chez les clients

const racine = document.getElementById('app');
reprendreEspaceDuLien(); // lien de connexion demandé depuis la page d'un client : on revient sur son espace, avant de choisir l'écran
let session = null; // { compte, coquille, apis: Map(id → api), vue: { cle, quitter } }
let arretRoute = null;
let arretLiens = null;
// Portail devis DÉBRANCHÉ le 30/11/2026 (js/os/portail.js, PORTAIL_DEVIS_ACTIF) : une adresse du portail, chez Jérôme comme chez un client, est réécrite AVANT tout démarrage
// vers le même écran de l'espace habituel (#/portail-devis -> #/devis/liste ; #/espace/<client>/portail-devis/devis/relances -> #/espace/<client>/devis/relances), sans rechargement.
if (!portailDevisBranche()) {
  const sansPortail = routeSansPortail(routeDepuisHash(location.hash));
  if (sansPortail !== null) history.replaceState(history.state, '', `#/${sansPortail}`);
}
const portail = portailDevisBranche() ? portailDeRoute(routeDepuisHash(location.hash)) : null; // portail devis seul chez Jérôme : null pour le CRM complet (toujours null, portail débranché)
const accueilPortail = portail ? PORTAILS[portail.id].accueil : null;

// Deux entrées : la page d'un client de la plateforme (#/espace/<client>, js/os/espace.js) ou le CRM de Jérôme (tout le reste, inchangé).
// Passer de l'une à l'autre (ou d'un client à un autre) recharge la page : chaque entrée démarre avec son propre état.
// La clé est `espace/<client>` : changer d'écran chez un même client ne recharge pas la page. (Route brute, sans le préfixe que le router ajoute chez un client.)
// Le portail devis seul (js/os/portail.js) est une entrée de plus : passer du CRM au portail, ou d'un portail à l'autre, recharge aussi la page.
const cleEntree = () => cleEntreeDe(routeDepuisHash(location.hash));
const entree = cleEntree();
window.addEventListener('hashchange', () => { if (cleEntree() !== entree) location.reload(); });

if (estRouteEspace(routeDepuisHash(location.hash))) {
  afficherChargement();
  import('./os/espace.js').then((m) => m.demarrerEspace(racine), echecPageEspace);
} else {
  demarrerCrm();
}

async function demarrerCrm() {
  afficherChargement();
  // Plateforme clients : pas de CRM de Jérôme ici (reglages_maison/public illisible). Une adresse sans route d'espace (signet, onglet restauré) n'écoute pas
  // la connexion et ne déconnecte jamais personne (la connexion est partagée entre les onglets, dont l'espace d'un client).
  // Chantier 0 (26/11/2026) : le document « public » dit si le CRM existe ; absent = message clair (jamais la page de la plateforme) ; panne = « Recharger ».
  const depart = await preparerCrm();
  if (depart.etat === 'plateforme') { import('./os/espace.js').then((m) => m.pageSansEspace(racine), echecPageEspace); return; }
  if (depart.etat !== 'crm') { afficherPanne(depart.etat === 'absent' ? MESSAGE_PUBLIC_ABSENT : MESSAGE_PANNE_REGLAGES); return; }
  surveillerCompte(async (ev) => {
    if (ev.etat === 'connecte') {
      if (session?.compte.email === ev.compte.email) return;
      await ouvrirSession(ev.compte);
    } else if (ev.etat === 'deconnecte') {
      fermerSession();
      const refus = ev.utiliserLien ? MESSAGE_UTILISER_LIEN : MESSAGE_REFUS;
      afficherConnexion(racine, { message: ev.refus ? refus : '', surConnexion: lancerConnexion, lienEnAvant: ev.utiliserLien === true });
    } else if (ev.etat === 'erreur') {
      if (ev.recharger && !session) { afficherPanne(ev.message); return; } // lecture de reglages_maison/ecran impossible : le compte reste connecté, on propose de recharger
      toast(ev.message, { type: 'erreur' });
    }
  });
}

/** La page d'un espace n'a pas pu venir (réseau coupé à ce moment-là) : le message et « Réessayer » des modules, jamais un rond qui tourne sans fin. */
function echecPageEspace(e) {
  console.warn('Chargement de la page de l’espace impossible', e);
  remplir(racine, blocEchecMontage());
}

/** Message de panne au démarrage (avant toute session), avec « Recharger » : jamais de déconnexion. */
function afficherPanne(message) {
  remplir(racine, h('div', { class: 'chargement-panne', role: 'alert', dataset: { role: 'panne-demarrage' } },
    h('p', {}, message),
    h('button', { type: 'button', class: 'bouton', onclick: () => location.reload() }, 'Recharger')));
}

async function lancerConnexion() {
  try {
    await connecter();
  } catch (e) {
    console.warn('Connexion impossible', e?.code);
    toast('La connexion a échoué, réessaie.', { type: 'erreur' });
  }
}

function afficherChargement() {
  remplir(racine, h('div', { class: 'chargement', role: 'status' }, h('span', { class: 'rond-chargement' }), h('span', { class: 'sr-only' }, 'Chargement')));
}

// Modules de la session : la Console (`seulJerome`) n'existe que pour le compte de Jérôme (le serveur recontrôle l'identité à chaque appel).
// Réglage `modules` de reglages_maison/ecran (27/11/2026, js/os/maison-modules.js) : absent = comme avant (tout ; Console et Achats pour le titulaire seul) ;
// présent = seuls les modules listés, pour tous les comptes de la maison, et la Console en plus pour le titulaire seul. `accueilMaison` : null sans réglage.
let MODULES = MODULES_TOUS;
let accueilMaison = null;
let modulesCachesSession = []; // modules cachés (A51) de la session ouverte
// Accueil « village » (26/11/2026, js/os/maison-village.js) : champ facultatif `besoins` de reglages_maison/ecran ; liste vide = accueil d'avant (jamais dans le portail devis).
let besoinsVillage = [];
// Les besoins RÉELS de la maison (l'espace a-t-il un village ? pour la carte « Mon accueil ») ; `besoinsVillage` est l'accueil effectif (vide en accueil classique).
let besoinsMaison = [];
// Interrupteurs « Mon accueil » de la personne (27/11/2026, js/os/village-preferences.js) : { jeu, accueil }, lus une fois à l'ouverture de la session (jamais dans le portail devis).
let preferencesAccueil = defautsAccueil();
// Accueil classique : le premier écran d'avant le village (réglage `modules`, sinon crm/accueil).
let accueilClassique = ROUTE_DEFAUT;
// Or du village (27/11/2026, js/os/village-or.js) : branché à CHAQUE session hors portail devis (interrupteurs du 27/11/2026) : l'or se compte toujours ;
// la fête et le compteur ne se montrent que village allumé, jeu allumé et accueil village (sinon : en silence).
let arretOr = null;
// Génération de session : +1 à chaque ouverture et fermeture ; une ouverture qui revient d'une attente (lecture des préférences) après un changement de compte s'arrête.
let generationSession = 0;

// MODE D'ESSAI des modules d'exemple (`gabarit`, le module témoin ; verrou V3 de la spec « gabarits et briques », 27/12/2026). C'est le SEUL endroit du code qui passe cette option,
// et seulement en mode émulateurs (l'appli tourne sur l'ordinateur du codeur, avec ?emulateurs=1 : js/os/firebase.js). Ni un réglage d'espace, ni une adresse sur un vrai site,
// ni une mémoire du navigateur ne peuvent l'ouvrir. Le crochet de test `sansEssaiGabarit` (vide hors émulateurs) ne sait que la REFERMER, pour jouer le parcours « sans le mode d'essai ».
const OPTION_ESSAI = MODE_EMULATEURS && CROCHETS_TEST.sansEssaiGabarit !== true ? { essai: true } : {};

async function ouvrirSession(compte) {
  repere('connexion'); // compte connu : la session s'ouvre
  fermerSession();
  const generation = ++generationSession;
  const caches = lireModulesMasques(modulesMasquesEcranBrut()); // modules cachés (A51) : montés et démarrés, hors du menu ; jamais l'accueil
  // Trésorerie (12/12/2026) : un compte sans le droit ne la voit pas du tout (ni menu, ni route) ; montre ou cache seulement, le serveur et la base contrôlent la personne (js/os/comptes-maison.js).
  const choixTreso = sansTresorerieSiNonAutorise(modulesDeLaMaison(MODULES_TOUS, { titulaire: peutVoirConsole(compte), brut: modulesEcranBrut(), masques: caches.masques, ...OPTION_ESSAI }), { voit: voitTresorerie(compte?.email), masques: caches.masques, moduleDeLaRoute });
  // Prévisionnel (12/12/2026) : même masquage, avec sa propre liste de comptes.
  const choixPrev = sansPrevisionnelSiNonAutorise(choixTreso, { voit: voitPrevisionnel(compte?.email), masques: caches.masques, moduleDeLaRoute });
  // Modules réservés au titulaire (16/12/2026, champ facultatif `modules_jerome_seul`, js/os/maison-modules.js) : n'agit que si le champ `modules` existe ; un compte non titulaire
  // ne voit ni le module ni ceux qui en dépendent (ni menu, ni route, ni compteur, jamais l'accueil). Un module retiré n'est ni monté ni démarré : aucune lecture de ses tables.
  const jeromeSeul = lireModulesJeromeSeul(modulesReservesEcranBrut(), { modulesBrut: modulesEcranBrut() });
  for (const a of jeromeSeul.avertissements) console.warn(a);
  const titulaire = estCompteTitulaire(compte?.email);
  const choix = sansModulesJeromeSeul(choixPrev, { titulaire, reserves: jeromeSeul.reserves, masques: caches.masques });
  // Les liens d'un autre module vers un module retiré disparaissent (le texte reste) : js/os/comptes-maison.js.
  definirModulesRetires(titulaire ? [] : modulesReservesEffectifs(jeromeSeul.reserves, choixPrev.modules.map((m) => m.id)));
  // Serveur de test (J5, 06/12/2026) : Achats et Courrier seulement ; ni Devis, ni village, ni Console. Les réglages `modules` et `besoins` de Firestore sont ceux de la production (partagés) : ils ne décident pas ici.
  const serveurTest = serveurDuNavigateur() === SERVEUR_TEST;
  if (serveurTest) { choix.modules = modulesDuServeur(choix.modules, SERVEUR_TEST); choix.accueil = accueilDuServeurTest(choix.modules); }
  for (const a of [...caches.avertissements, ...choix.avertissements]) console.warn(a);
  MODULES = choix.modules;
  modulesCachesSession = caches.masques;
  const village = portail ? { besoins: [], avertissements: [] } : lireBesoinsMaison(besoinsEcranBrut());
  for (const a of village.avertissements) console.warn(a);
  // serveur de test : jamais de village (réglage de Firestore, partagé avec la production)
  besoinsVillage = besoinsServis(besoinsDuServeur(village.besoins, serveurTest ? SERVEUR_TEST : SERVEUR_PRODUCTION), [...MODULES.map((m) => m.prefixe), 'reglages']); // étape 2 (27/11/2026) : un besoin dont le module n'est pas allumé pour ce compte n'a jamais de maison
  besoinsMaison = besoinsVillage;
  afficherChargement();
  // Interrupteurs « Mon accueil » : lus seulement si la maison a un village (2 s au plus ; défauts : jeu allumé chez Jérôme, éteint dans la maison d'un client ; accueil classique depuis le 28/11/2026).
  // La lecture part AVANT le montage des modules et n'est attendue qu'après : elle ne rallonge pas l'ouverture.
  const lecturePreferences = !portail && besoinsMaison.length ? lirePreferences({ uid: compte.uid }) : null;
  // Tous les modules sont chargés en même temps (js/os/montage.js) ; la Map garde l'ordre du registre. Un module qui ne se charge pas : message et « Réessayer », aucune session ouverte.
  let apis;
  try {
    apis = await monterModules(MODULES);
  } catch (e) {
    if (!(e instanceof EchecMontage)) throw e;
    console.warn('Chargement des modules impossible', e.cause);
    if (generation === generationSession) remplir(racine, blocEchecMontage());
    return;
  }
  const preferencesLues = lecturePreferences ? await lecturePreferences : (portail ? { ...defautsAccueil(), sur: true } : preferencesParDefaut());
  if (generation !== generationSession) return; // session fermée ou autre compte pendant l'attente
  preferencesAccueil = preferencesLues;
  if (preferencesAccueil.accueil === 'classique') besoinsVillage = []; // accueil classique : comme une maison sans village (l'or se compte quand même)
  accueilClassique = choix.accueil || ROUTE_DEFAUT;
  accueilMaison = besoinsVillage.length ? ROUTE_VILLAGE : choix.accueil; // logo, « Retour à l'accueil » et adresse vide : le village
  // Maison d'un client (reglages_maison/ecran.configuration_crm === 'neutre') : les objectifs neutres d'un nouvel espace, jamais ceux de Jérôme (« Flyers »…).
  const objectifsDepart = configurationNeutre() ? objectifsNeutres(CONFIG_NEUTRE) : [...apis.values()].flatMap((api) => api.objectifsDepart || []);
  const compteDemarrage = compteDuServeur(compte, serveurTest ? SERVEUR_TEST : SERVEUR_PRODUCTION); // serveur de test : démarrage en lecture seule (rien n'est écrit dans Firestore, partagé avec la production)
  demarrerObjectifs(compteDemarrage, objectifsDepart);
  demarrerJournal(compteDemarrage, ''); // le journal commun démarre avant le socle et les modules : tout ce qui écrit passe par lui
  demarrerSocle(compteDemarrage, '', { noyau: true }); // socle commun, racine ; le module Affaires démarre par-dessus en complet (cinq écouteurs, aucun doublon)
  for (const api of apis.values()) api.demarrer({ compte, cheminBase: '' }); // '' = racine (CRM de Jérôme) ; chez un client : cheminBaseClient(client)
  // Modules cachés (A51) : retirés du menu, du « + » et de la recherche de la coque, sans être démontés ; leurs routes restent servies (afficherRoute lit MODULES).
  let { modules: modulesCoquille, apis: apisCoquille } = modulesDeLaCoquille(MODULES, apis, { masques: caches.masques });
  let options = accueilMaison ? { accueil: accueilMaison } : {}; // logo et « Retour à l'accueil » : le premier écran du réglage (jamais crm/accueil d'un CRM éteint)
  if (portail) {
    const ids = modulesDuPortail(portail.id, MODULES.map((m) => m.id));
    ({ modules: modulesCoquille, apis: apisCoquille } = modulesDeLaCoquille(MODULES, apis, { masques: caches.masques, idsPortail: ids })); // les autres modules (et les modules cachés) restent montés et démarrés (Devis lit les affaires par le CRM), mais n'offrent ni « + » ni recherche
    definirPrefixe(portail.id);
    arretLiens = suivreLiensDuPrefixe();
    options = { accueil: accueilPortail, menu: PORTAILS[portail.id].menu, supplements: PORTAILS[portail.id].supplements, retour: { libelle: PORTAILS[portail.id].libelleRetour, href: '#/' + accueilPortail }, actionsRetour: actionsDuPortail(PORTAILS[portail.id]) }; // href hors portail : l'espace complet
  }
  const coquille = monterCoquille(racine, compte, {
    ...options,
    apis: apisCoquille,
    modules: modulesCoquille,
    client: ESPACE_RACINE,
    surDeconnexion: async () => {
      fermerSession();
      await deconnecter();
    },
  });
  session = { compte, coquille, apis, vue: null };
  if (!portail) arretOr = activerOr({ base: '', uid: compte.uid, visible: besoinsVillage.length > 0 && preferencesAccueil.jeu }); // or en silence : jeu éteint, accueil classique ou pas de village
  arretRoute = surChangementRoute(afficherRoute);
  afficherRoute(routeCourante());
  sessionOuverte(MODULES.map((m) => m.id), { sansEcrans: CROCHETS_TEST.sansPrechargementEcrans === true }); // au repos : écrans des modules allumés préchargés ; résumé des repères en console
}

function fermerSession() {
  generationSession += 1;
  preferencesAccueil = defautsAccueil();
  accueilClassique = ROUTE_DEFAUT;
  modulesCachesSession = [];
  oublierModulesRetires();
  if (!session) return;
  fermerFenetresDeSession(); // fiches, confirmations, menus et messages de la session : rien ne reste par-dessus la page de connexion
  arretRoute?.();
  arretRoute = null;
  arretLiens?.();
  arretLiens = null;
  if (portail) definirPrefixe('');
  session.vue?.quitter?.();
  session.coquille?.arreter?.();
  for (const api of session.apis.values()) api.arreter();
  arreterSocle();
  arreterJournal();
  arreterObjectifs();
  // Les fichiers d'un module ne sont demandés que si la session fermée l'avait monté (session.apis) : pas monté = aucun filtre à oublier, et la page de connexion
  // ne télécharge pas des écrans que cette maison (ou ce compte) n'a pas. Même règle que chez un client (js/os/espace.js).
  // L'historique des fiches sert aux Affaires (et Projets, qui en dépend) et à Devis (fiches « Clients » sans Affaires).
  const { apis } = session;
  if (apis.has('affaires') || apis.has('devis')) import('./modules/crm/activites.js').then((m) => m.oublierFiltresHistorique()).catch(() => {}); // chargement à la demande : pas de dépendance circulaire
  oublierSourcesJournal(); // limite 9 : tout de suite (fichier pur), une source de journal ne passe pas d'un compte à l'autre
  import('./os/journal.js').then((m) => m.oublierFiltresJournal()).catch(() => {});
  import('./os/sources-export.js').then((m) => m.oublierSourcesExport()).catch(() => {}); // limite 6 : une source d'export (catalogue en base) ne passe pas d'un compte à l'autre
  if (apis.has('veille')) import('./modules/veille/ecran.js').then((m) => m.oublierFiltresVeille()).catch(() => {});
  if (apis.has('pilotage')) import('./modules/pilotage/ecran.js').then((m) => m.oublierFiltresPilotage()).catch(() => {});
  if (apis.has('reseauxsociaux')) import('./modules/reseauxsociaux/index.js').then((m) => m.oublierFiltres()).catch(() => {});
  if (apis.has('rdv')) import('./modules/rdv/index.js').then((m) => m.oublierFiltres()).catch(() => {});
  if (apis.has('automatisations')) import('./modules/automatisations/ecran.js').then((m) => m.oublierFiltresAutomatisations()).catch(() => {});
  session = null;
  besoinsVillage = [];
  besoinsMaison = [];
  arretOr?.();
  arretOr = null;
}

/** « Page introuvable » (maison : module éteint, ou page technique cachée à un compte non titulaire), avec « Retour à l'accueil » vers `accueil`. */
function afficherIntrouvable(accueil) {
  const { coquille } = session;
  session.vue?.quitter?.();
  session.vue = { cle: 'introuvable', quitter: null };
  vider(coquille.contenu);
  coquille.contenu.append(h('div', { class: 'page-introuvable', dataset: { role: 'page-introuvable' } },
    h('h1', {}, 'Page introuvable'),
    h('p', { class: 'aide' }, "Cette page n'existe pas ou n'est pas disponible dans cet espace."),
    h('a', { class: 'bouton bouton-principal', href: lien(accueil) }, icone('house', { taille: 16 }), "Retour à l'accueil")));
  coquille.activer('');
}

/** Route du Journal des modifications : #/journal (écran de la coque) ou #/crm/journal (ancienne adresse, servie par le module Affaires). */
const estRouteJournal = (segs) => (segs[0] === 'journal' && segs.length === 1) || (segs[0] === 'crm' && segs[1] === 'journal');

const lienDuPortail = (chemin) => `#/${portail.id}/${chemin}`;
/** L'adresse n'a aucune route (#, #/ ou rien) : le router la lit comme ROUTE_DEFAUT (crm/accueil). */
const adresseVide = () => !String(location.hash ?? '').replace(/^#\/?/, '').replace(/\/+$/, '');

function afficherRoute(route) {
  if (!session) return;
  const segs = segments(route);
  const { coquille, apis } = session;
  if (cleEntree() !== entree) return; // la clé d'entrée a changé : la page va se recharger, aucune navigation ici
  if (portail) {
    // Dans le portail : l'accueil ramène à la liste des devis (jamais crm/accueil, qui ferait sortir du portail) ; un écran hors portail montre « Page introuvable »
    // (le même bloc que chez un client) avec un lien vers l'espace complet quand le module existe.
    const dansPortail = modulesDuPortail(portail.id, MODULES.map((m) => m.id));
    const m0 = MODULES.find((x) => x.prefixe === segs[0]);
    if (!segs.length) { naviguer(accueilPortail, { remplacer: true }); return; }
    const socle = ecranSocleDeRoute(segs); // Clients (fiches Personnes et Organisations) : le socle est toujours servi, avec ou sans le module Affaires
    if (socle) {
      if (session.vue?.cle !== 'socle') { session.vue?.quitter?.(); vider(coquille.contenu); session.vue = { cle: 'socle', quitter: null }; }
      import('./os/portail-socle.js').then((m) => {
        if (!session || session.vue?.cle !== 'socle') return; // l'utilisateur est déjà ailleurs
        vider(coquille.contenu);
        session.vue.quitter?.();
        session.vue.quitter = m.monterEcranSocle(coquille.contenu, socle);
      }).catch((e) => {
        console.warn(e);
        if (session?.vue?.cle === 'socle') { vider(coquille.contenu); coquille.contenu.append(h('p', { class: 'erreur', role: 'alert' }, 'Impossible d’ouvrir cet écran pour le moment. Réessaie.')); }
      });
      coquille.activer(segs.join('/'));
      return;
    }
    if (segs[0] !== 'reglages' && !(segs[0] === 'journal' && segs.length === 1) && saisieDeRoute(segs.join('/')) === null && !(m0 && dansPortail.includes(m0.id))) {
      session.vue?.quitter?.();
      const vue = { cle: 'introuvable', quitter: null };
      session.vue = vue;
      vider(coquille.contenu);
      // Chargé à la demande (23/12/2026) : le portail est débranché, ce bloc n'a rien à faire dans le noyau (plafond C1 de tests/e2e/chargement-accueil.spec.js).
      import('./os/portail-introuvable.js').then((m) => {
        if (session?.vue !== vue) return; // l'utilisateur est déjà ailleurs
        coquille.contenu.append(m.blocIntrouvablePortail({ retourHref: lienDuPortail(accueilPortail), completHref: m0 ? `#/${segs.join('/')}` : null }));
      }).catch((e) => {
        console.warn(e);
        if (session?.vue === vue) coquille.contenu.append(h('p', { class: 'erreur', role: 'alert' }, 'Impossible d’ouvrir cet écran pour le moment. Réessaie.'));
      });
      coquille.activer('');
      return;
    }
  }
  // Maison d'un client, compte non titulaire : le Journal (#/journal et l'ancienne adresse #/crm/journal du module Affaires) est une page technique cachée.
  // La plateforme des clients a son propre routeur (js/os/espace-modules.js) : #/espace/<client>/crm/journal y reste servi.
  if (estRouteJournal(segs) && pagesTechniquesCachees(session.compte)) { afficherIntrouvable(accueilMaison || ROUTE_DEFAUT); return; }
  // Accueil classique (interrupteur « Mon accueil ») : l'adresse du village (favori, retour arrière) ramène au premier écran classique, jamais « Page introuvable ».
  if (preferencesAccueil.accueil === 'classique' && segs.length === 1 && segs[0] === ROUTE_VILLAGE) { naviguer(accueilClassique, { remplacer: true }); return; }
  if (besoinsVillage.length && adresseVide()) { naviguer(ROUTE_VILLAGE, { remplacer: true }); return; } // maison avec `besoins` : l'adresse vide ouvre le village
  // Adresse vide alors que l'accueil par défaut (crm/accueil) est celui d'un module caché (A51) : l'accueil de la maison (premier module non caché).
  if (adresseVide() && accueilMaison && modulesCachesSession.includes(moduleDeLaRoute(ROUTE_DEFAUT))) { naviguer(accueilMaison, { remplacer: true }); return; }
  let cle;
  let afficher;
  if (besoinsVillage.length && segs.length === 1 && segs[0] === ROUTE_VILLAGE) { // accueil village : le dessin seul (ni journal, ni carrés)
    cle = 'village';
    afficher = () => { session.vue.quitter?.(); vider(coquille.contenu); return monterVillage(coquille.contenu, besoinsVillage, { aller: (cible) => naviguer(routeDuBesoin(cible)), console: MODULES.some((m) => m.id === 'console'), donnees: creerDonneesVillage({ base: '', uid: session.compte.uid }), or: preferencesAccueil.jeu ? { lire: lireOr, suivre: surOr, connu: orConnu, acheter: acheterOr, parcelles: parcellesConnues, ramasser: ramasserOr } : null, jeu: preferencesAccueil.jeu, petites: creerPetitesVillage({ modules: MODULES.map((m) => m.prefixe) }) }); };
  } else if (segs[0] === 'reglages') {
    cle = 'reglages';
    afficher = () => monterReglages(coquille.contenu, segs, {
      apis, actifs: MODULES.map((m) => m.id), chezClient: false, nomEspace: 'Chevalier IA OS', marque: null, fiche: null, compte: session.compte,
      retourVillage: besoinsVillage.length ? ROUTE_VILLAGE : null, // maison avec village : « Retour au village » en haut des Réglages (la Mairie y mène) ; accueil classique : pas de lien
      accueil: portail ? null : { village: besoinsMaison.length > 0, preferences: preferencesAccueil, ecrire: (p) => ecrirePreferences({ uid: session.compte.uid, ...p }), relire: () => lirePreferences({ uid: session.compte.uid }) }, // carte « Mon accueil »
      surMarque: () => { coquille.majClient(espaceRacineAffiche()); nommerOngletMaison(); }, // Mon espace d'une maison : le nom et le logo enregistrés s'affichent tout de suite (menu, barre du haut, onglet)
    });
  } else if (saisieDeRoute(segs.join('/')) !== null) { // page « Résultats » de la recherche globale (H5, décision 11) : écran de la coque, servi même sans module, un onglet par saisie
    const saisie = saisieDeRoute(segs.join('/'));
    cle = `recherche:${saisie}`;
    afficher = () => {
      import('./os/recherche-resultats.js').then((mod) => {
        if (!session || session.vue?.cle !== cle) return; // l'utilisateur est déjà ailleurs
        vider(coquille.contenu);
        session.vue.quitter?.();
        session.vue.quitter = mod.monterResultats(coquille.contenu, { saisie, chercher: coquille.rechercherTout, ouvrir: coquille.ouvrirDansOnglet });
      }).catch((e) => {
        console.warn(e);
        if (session?.vue?.cle === cle) { vider(coquille.contenu); coquille.contenu.append(h('p', { class: 'erreur', role: 'alert' }, 'Impossible d’ouvrir cet écran pour le moment. Réessaie.')); }
      });
      return null;
    };
  } else if (segs[0] === 'aide') { // L'aide (25/12/2026) : écran de la coque, chargé à la demande (rien de plus au démarrage) ; elle ne montre que les articles des modules de la personne
    cle = `aide:${segs[1] ?? ''}`;
    afficher = () => {
      import('./aide/ecran.js').then((mod) => {
        if (!session || session.vue?.cle !== cle) return; // l'utilisateur est déjà ailleurs
        mod.monterAide(coquille.contenu, { cible: segs[1] ?? '', modules: MODULES.filter((m) => !modulesCachesSession.includes(m.id)).map((m) => m.id) });
      }).catch((e) => {
        console.warn(e);
        if (session?.vue?.cle === cle) { vider(coquille.contenu); coquille.contenu.append(h('p', { class: 'erreur', role: 'alert' }, 'Impossible d’ouvrir cet écran pour le moment. Réessaie.')); }
      });
      return null;
    };
  } else if (segs[0] === 'journal' && segs.length === 1) { // Journal des modifications : écran de la coque, servi même sans le module Affaires
    cle = 'journal';
    afficher = () => rendreJournal(coquille.contenu);
  } else if (!portail && MODULES.some((x) => x.id === 'devis') && !MODULES.some((x) => x.prefixe === 'crm') && ecranSocleDeRoute(segs)) { // même condition que devisSansAffaires (js/os/registre.js, que main.js n'importe pas)
    // Maison qui a Devis sans Affaires (portail devis débranché le 30/11/2026) : l'entrée « Clients » du menu (registre.js ENTREE_CLIENTS) et les fiches Personnes/Organisations
    // sont servies par le socle commun, comme sur la plateforme des clients (js/os/espace-modules.js, socleHorsPortail) : jamais « Page introuvable ».
    cle = 'socle';
    const socle = ecranSocleDeRoute(segs);
    afficher = () => {
      import('./os/portail-socle.js').then((mod) => {
        if (!session || session.vue?.cle !== 'socle') return; // l'utilisateur est déjà ailleurs
        vider(coquille.contenu);
        session.vue.quitter?.();
        session.vue.quitter = mod.monterEcranSocle(coquille.contenu, socle);
      }).catch((e) => {
        console.warn(e);
        if (session?.vue?.cle === 'socle') { vider(coquille.contenu); coquille.contenu.append(h('p', { class: 'erreur', role: 'alert' }, 'Impossible d’ouvrir cet écran pour le moment. Réessaie.')); }
      });
      return null;
    };
  } else {
    const m = MODULES.find((x) => x.prefixe === segs[0]);
    if (!m && accueilMaison) { // maison avec réglage `modules` : adresse vide = premier écran ; module éteint ou inconnu = « Page introuvable » (comme sur la plateforme)
      if (adresseVide()) { naviguer(accueilMaison, { remplacer: true }); return; }
      afficherIntrouvable(accueilMaison);
      return;
    }
    if (!m) { naviguer(ROUTE_DEFAUT, { remplacer: true }); return; }
    cle = `module:${m.id}`;
    const api = apis.get(m.id);
    afficher = () => api.afficher(coquille.contenu, segs.slice(1), { compte: session.compte, poste: coquille.posteDeEcran?.(segs.join('/')) ?? null });
  }
  if (session.vue?.cle !== cle) {
    session.vue?.quitter?.();
    vider(coquille.contenu);
    session.vue = { cle, quitter: null };
  }
  const quitter = afficher();
  if (typeof quitter === 'function') session.vue.quitter = quitter;
  // Un écran qui redirige pendant son affichage (naviguer(…, { remplacer: true }) est synchrone : l'écran d'arrivée est déjà monté et la coque déjà activée sur la nouvelle route)
  // ne doit pas remettre la coque sur l'ancienne route : sinon l'ancienne adresse d'une vue de l'appli Factures débranchée (pile, tableau, réglages) gardait « mode-appli » (menu caché).
  if (segments(routeCourante()).join('/') === segs.join('/')) coquille.activer(segs.join('/'));
}
