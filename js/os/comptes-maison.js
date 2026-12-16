// Réglages de la maison vus par l'ÉCRAN (chantier 0, partie navigateur, 26/11/2026). Aucun compte n'est plus écrit dans js/ : ils sont lus dans Firestore.
//  - reglages_maison/public : lu AVANT la connexion, sans aucun e-mail : { mode_crm: true|false } (le CRM de Jérôme existe-t-il dans cette maison ?).
//    Sur la plateforme des clients, ce document est illisible (règles de la plateforme : tout est refusé) : c'est le signe « pas de CRM ici ».
//  - reglages_maison/ecran : lu APRÈS la connexion, par les seuls comptes de la fiche serveur (règle firestore.rules) :
//    { personnes: [{ email, nom, portrait }], comptes_jerome_seul: [e-mails], configuration_crm?: 'neutre' }.
//    modules (27/11/2026, facultatif) : liste d'identifiants de modules allumés dans cette maison (js/os/maison-modules.js) ; ABSENT = comportement d'avant.
//    comptes_previsionnel (12/12/2026, facultatif) : e-mails qui voient le module Prévisionnel en plus du titulaire (affichage seulement ; liste identique à celle du serveur) ; absent = le titulaire seul.
//    comptes_tresorerie (12/12/2026, facultatif) : e-mails qui voient le module Trésorerie en plus du titulaire (affichage seulement ; liste identique à celle du serveur) ; absent = le titulaire seul.
//    modules_masques (29/11/2026, facultatif) : modules allumés mais cachés du menu et des Réglages, pour tous les comptes (js/os/maison-modules.js) ; jamais écrit par le navigateur.
//    modules_jerome_seul (16/12/2026, facultatif) : modules retirés de l'écran pour tout compte qui n'est pas titulaire (règle lireModulesJeromeSeul de js/os/maison-modules.js,
//    qui n'agit que si `modules` existe) ; jamais écrit par le navigateur (seul scripts/modules-jerome-seul.js l'écrit). Le Courrier continue de lire `modules` seul.
//    source_devis (30/11/2026, facultatif) : où vivent les données du Devis ('sql' = base de l'espace, tout le reste = Firebase ; règle devisSurSql de js/os/maison-modules.js) ; jamais écrit par le navigateur.
//    besoins (26/11/2026, facultatif) : 1 à 12 besoins du client (27/11/2026 : champs facultatifs `id` et `depart`), dessinés en village à l'accueil (js/os/maison-village.js) ; ABSENT = accueil d'avant.
//    identite_destinataire (29/11/2026, PR A41, facultatif) : { nom, siret?, siren?, noms?, alias?, adresse_mots? } de l'entreprise qui REÇOIT les factures d'achat de cette maison
//    (contrôle « Destinataire » des Achats : js/modules/achatscommun/identite-espace.js la range et la vérifie). Écrit par le SDK d'administration seulement, JAMAIS dans le dépôt,
//    SAUF `alias` (13/12/2026) : noms sous lesquels le client est écrit sur ses factures (3 lettres ou chiffres au moins dont 2 lettres, lettres latines seulement), écrit depuis le
//    15/12/2026 par la porte `alias_client_*` (carte « Noms du client sur les factures » de Réglages > Achats) ; la mémoire de l'écran est mise à jour par `remplacerAliasEcran`.
//    ABSENT = destinataire « non vérifié » (comme avant).
//    achats_mise_en_service (11/12/2026) : champ retiré de la lecture le 12/12/2026 (l'IBAN n'est plus qu'une information) ; s'il existe encore dans une fiche, il est ignoré.
//    configuration_crm (26/11/2026) : 'neutre' = la maison d'un client (étapes, phases, réglages et membres neutres, comme un espace de la plateforme) ;
//    champ ABSENT ou toute autre valeur = la configuration de Jérôme (sa maison n'a pas ce champ : rien ne change chez lui).
//  - reglages_maison/identite (30/11/2026, A7) : identité légale PRIVÉE de l'espace (raison_sociale, siren, adresse_ligne1, adresse_ligne2, code_postal, ville, ligne_journal),
//    lue et écrite par les comptes de la maison depuis Réglages > Mon espace, avec sa ligne de journal (js/os/identite-legale*.js). Pas lue ici ; identite_destinataire ci-dessus inchangé.
// Ce fichier n'importe rien (pas de Firebase) : il se teste seul. Il ne fait que montrer ou cacher : les vraies barrières sont les règles et le serveur.
// Les listes sont gardées en mémoire (remplies à la connexion) pour que les fonctions de l'écran restent synchrones ; vide = personne (jamais d'ouverture par défaut).

const norm = (email) => (typeof email === 'string' ? email.trim().toLowerCase() : '');

let personnes = []; // [{ email, nom, avatar }]
let titulaires = []; // e-mails
let comptesPrevisionnel = []; // e-mails (champ facultatif `comptes_previsionnel` de `ecran`, AFFICHAGE seulement)
let comptesTresorerie = []; // e-mails (champ facultatif `comptes_tresorerie` de `ecran`, AFFICHAGE seulement)
let modeCrm = false;
let configurationCrm = ''; // valeur du champ configuration_crm de `ecran` ('' tant que rien n'est lu)
let besoinsBrut; // valeur brute du champ `besoins` de `ecran` (undefined = champ absent) : rangée et vérifiée par js/os/maison-village.js
let modulesBrut; // valeur brute du champ `modules` de `ecran` (undefined = champ absent) : rangée et vérifiée par js/os/maison-modules.js
let identiteBrut; // valeur brute du champ `identite_destinataire` de `ecran` (undefined = champ absent) : rangée et vérifiée par js/modules/achatscommun/identite-espace.js
let masquesBrut; // valeur brute du champ `modules_masques` de `ecran` (undefined = champ absent)
let reservesBrut; // valeur brute du champ `modules_jerome_seul` de `ecran` (undefined = champ absent ou null)
let sourceDevisBrut; // valeur brute du champ `source_devis` de `ecran` (undefined = champ absent ou null) : jugée par devisSurSql (js/os/maison-modules.js)

/** Range en mémoire le document `ecran` (données lues dans Firestore). Les entrées mal formées sont ignorées. */
export function remplirComptesMaison(ecran) {
  const liste = Array.isArray(ecran?.personnes) ? ecran.personnes : [];
  personnes = liste
    .filter((p) => p && typeof p === 'object' && norm(p.email))
    .map((p) => ({ email: norm(p.email), nom: typeof p.nom === 'string' && p.nom.trim() ? p.nom.trim() : norm(p.email), avatar: typeof p.portrait === 'string' ? p.portrait : '' }));
  titulaires = (Array.isArray(ecran?.comptes_jerome_seul) ? ecran.comptes_jerome_seul : []).map(norm).filter(Boolean);
  comptesPrevisionnel = (Array.isArray(ecran?.comptes_previsionnel) ? ecran.comptes_previsionnel : []).map(norm).filter(Boolean);
  comptesTresorerie = (Array.isArray(ecran?.comptes_tresorerie) ? ecran.comptes_tresorerie : []).map(norm).filter(Boolean);
  configurationCrm = typeof ecran?.configuration_crm === 'string' ? ecran.configuration_crm : ''; // valeur exacte : seul 'neutre' change quelque chose
  modulesBrut = Array.isArray(ecran?.modules) ? [...ecran.modules] : ecran?.modules ?? undefined; // copie : rien ne remonte vers le document lu
  masquesBrut = Array.isArray(ecran?.modules_masques) ? [...ecran.modules_masques] : ecran?.modules_masques ?? undefined;
  reservesBrut = Array.isArray(ecran?.modules_jerome_seul) ? [...ecran.modules_jerome_seul] : ecran?.modules_jerome_seul ?? undefined;
  besoinsBrut = Array.isArray(ecran?.besoins) ? ecran.besoins.map(copieFiche) : ecran?.besoins ?? undefined;
  identiteBrut = copieFiche(ecran?.identite_destinataire ?? undefined);
  sourceDevisBrut = copieFiche(ecran?.source_devis ?? undefined);
}

const copieFiche = (b) => (b && typeof b === 'object' && !Array.isArray(b) ? { ...b } : b);

/** Oublie les listes (déconnexion, essais). */
export function viderComptesMaison() {
  personnes = [];
  titulaires = [];
  comptesPrevisionnel = [];
  comptesTresorerie = [];
  configurationCrm = '';
  modulesBrut = undefined;
  masquesBrut = undefined;
  reservesBrut = undefined;
  besoinsBrut = undefined;
  identiteBrut = undefined;
  sourceDevisBrut = undefined;
}

/** Valeur brute du champ `besoins` de `ecran` (copie ; undefined = champ absent ou null). Lue par js/os/maison-village.js. */
export const besoinsEcranBrut = () => (Array.isArray(besoinsBrut) ? besoinsBrut.map(copieFiche) : besoinsBrut);

/** Valeur brute du champ `identite_destinataire` de `ecran` (copie ; undefined = champ absent ou null). Lue par js/modules/achatscommun/identite-espace.js. */
export const identiteEcranBrut = () => copieFiche(identiteBrut);

/**
 * Après une écriture réussie par la porte `alias_client_*` : la liste `alias` rendue par la porte remplace celle de la mémoire, sans toucher aux autres clés de
 * `identite_destinataire` (champ absent : il est créé avec `alias` seul). Les pastilles et l'Examiner voient le changement sans recharger la page.
 */
export function remplacerAliasEcran(liste) {
  const alias = Array.isArray(liste) ? [...liste] : [];
  identiteBrut = identiteBrut && typeof identiteBrut === 'object' && !Array.isArray(identiteBrut) ? { ...identiteBrut, alias } : { alias };
}

/** Valeur brute du champ `modules` de `ecran` (copie d'une liste ; undefined = champ absent ou null). Lue par js/os/maison-modules.js. */
export const modulesEcranBrut = () => (Array.isArray(modulesBrut) ? [...modulesBrut] : modulesBrut);

/** Valeur brute du champ `modules_masques` de `ecran` (copie d'une liste ; undefined = champ absent ou null). Lue par js/os/maison-modules.js. */
export const modulesMasquesEcranBrut = () => (Array.isArray(masquesBrut) ? [...masquesBrut] : masquesBrut);

/** Valeur brute du champ `modules_jerome_seul` de `ecran` (copie d'une liste ; undefined = champ absent ou null). Rangée par lireModulesJeromeSeul (js/os/maison-modules.js). */
export const modulesReservesEcranBrut = () => (Array.isArray(reservesBrut) ? [...reservesBrut] : reservesBrut);

// Modules retirés au compte de la session (16/12/2026, réglage `modules_jerome_seul`, PR B) : les modules réservés au titulaire (et ceux qui en dépendent) quand le compte
// connecté n'est pas titulaire. Rempli par ouvrirSession (js/main.js), vidé à la fermeture. Les écrans d'un AUTRE module s'en servent pour ne pas afficher un lien vers un
// module que ce compte ne voit pas (« Voir la facture → » du Courrier, « Corriger dans les Achats » de la Trésorerie) ; le texte autour reste.
// Seul ce réglage retire un lien : un module simplement éteint garde ses liens, qui mènent à « Page introuvable » (décision EX.6 du Courrier, 04/12/2026, inchangée).
// Aucune session ouverte par js/main.js (plateforme des clients, essais) : rien n'est retiré.
let retires = [];

/** Range les identifiants des modules retirés au compte de la session (autre chose qu'une liste : aucun). */
export function definirModulesRetires(liste) {
  retires = Array.isArray(liste) ? liste.map(String) : [];
}

/** Oublie la liste (fermeture de session, essais). */
export function oublierModulesRetires() {
  retires = [];
}

/** Vrai si le module `id` est réservé au titulaire et que le compte de la session ne l'est pas : aucun lien vers lui. */
export const moduleRetireAuCompte = (id) => retires.includes(String(id));

/** Valeur brute du champ `source_devis` de `ecran` (undefined = champ absent ou null). Jugée par devisSurSql (js/os/maison-modules.js). */
export const sourceDevisEcranBrut = () => copieFiche(sourceDevisBrut);

/** Vrai si `ecran` demande la configuration neutre (configuration_crm: 'neutre'). Champ absent ou autre valeur : faux (configuration de Jérôme, inchangée). */
export const configurationNeutre = () => configurationCrm === 'neutre';

/** Les personnes de la maison (copies) : [{ email, nom, avatar }]. */
export const personnesMaison = () => personnes.map((p) => ({ ...p }));

/** La personne de cet e-mail, ou null. */
export function personneMaison(email) {
  const e = norm(email);
  const p = e ? personnes.find((x) => x.email === e) : null;
  return p ? { ...p } : null;
}

/** Vrai si l'e-mail est dans comptes_jerome_seul (Console, connexion à la base, vue administrateur des automatisations). Liste vide = faux. */
export const estCompteTitulaire = (email) => {
  const e = norm(email);
  return !!e && titulaires.includes(e);
};

/**
 * Ce compte voit-il le module Trésorerie ? Le titulaire (comptes_jerome_seul) ou un e-mail du champ facultatif `comptes_tresorerie` (12/12/2026). Champ absent ou vide = le titulaire seul.
 * AFFICHAGE seulement : le serveur et la base contrôlent la personne à chaque appel.
 */
export const voitTresorerie = (email) => {
  const e = norm(email);
  return !!e && (titulaires.includes(e) || comptesTresorerie.includes(e));
};

/** Ce compte voit-il le module Prévisionnel ? Même règle que la Trésorerie, avec le champ facultatif `comptes_previsionnel`. AFFICHAGE seulement : le serveur contrôle la personne à chaque appel. */
export const voitPrevisionnel = (email) => {
  const e = norm(email);
  return !!e && (titulaires.includes(e) || comptesPrevisionnel.includes(e));
};

/** Masque le Prévisionnel pour un compte qui n'en a pas le droit (ni menu, ni route, jamais l'accueil). Même forme que `sansTresorerieSiNonAutorise`. */
export function sansPrevisionnelSiNonAutorise(choix, { voit, masques = [], moduleDeLaRoute }) {
  if (voit) return choix;
  const modules = choix.modules.filter((m) => m.id !== 'previsionnel');
  let accueil = choix.accueil;
  if (moduleDeLaRoute(accueil) === 'previsionnel') {
    const m = modules.find((x) => x.id !== 'console' && !masques.includes(x.id));
    accueil = m ? (m.entreeMenu || m.ecrans?.[0]?.route || 'reglages') : 'reglages';
  }
  return { ...choix, modules, accueil };
}

/**
 * Masque la Trésorerie pour un compte qui n'en a pas le droit : ni entrée de menu, ni route, jamais l'accueil. Fonction pure (testée dans tests/maison-modules.test.js, T-PR3.24).
 * `choix` : { modules, accueil } ; `voit` : le compte voit-il la Trésorerie ; `masques` : modules cachés ; `moduleDeLaRoute` : route → identifiant. Rend un nouvel objet quand il faut masquer.
 */
export function sansTresorerieSiNonAutorise(choix, { voit, masques = [], moduleDeLaRoute }) {
  if (voit) return choix;
  const modules = choix.modules.filter((m) => m.id !== 'tresorerie');
  let accueil = choix.accueil;
  if (moduleDeLaRoute(accueil) === 'tresorerie') {
    const m = modules.find((x) => x.id !== 'console' && !masques.includes(x.id));
    accueil = m ? (m.entreeMenu || m.ecrans?.[0]?.route || 'reglages') : 'reglages';
  }
  return { ...choix, modules, accueil };
}

/** Le CRM de la maison est-il ouvert (document `public` lu, mode_crm vrai) ? Faux tant que rien n'est lu. */
export const crmOuvert = () => modeCrm;
export function definirModeCrm(valeur) { modeCrm = valeur === true; }

// ---------------------------------------------------------------- lectures (Firestore injecté par l'appelant : js/os/auth.js)

export const ATTENTES_LECTURE_REGLAGES = Object.freeze([400, 1200, 2500]);
export const MESSAGE_PUBLIC_ABSENT = 'Réglages de la maison absents (reglages_maison/public). Le site ne peut pas démarrer : préviens l’administrateur.';
export const MESSAGE_ECRAN_ABSENT = 'Réglages de la maison absents (reglages_maison/ecran). Connexion impossible : préviens l’administrateur.';
export const MESSAGE_PANNE_REGLAGES = 'Chargement impossible pour le moment. Vérifie ta connexion internet, puis recharge la page.';

const pauseParDefaut = (ms) => new Promise((r) => setTimeout(r, ms));
const refus = (e) => e?.code === 'permission-denied';

/** Lecture avec reprises : `lire()` rend les données du document, ou null s'il n'existe pas. Rend { etat: 'ok', donnees } | { etat: 'refus' } | { etat: 'absent' } | { etat: 'erreur' }. */
async function lireAvecReprises({ lire, attentes = ATTENTES_LECTURE_REGLAGES, pause = pauseParDefaut, journal = (...a) => console.warn(...a), nom }) {
  for (let essai = 0; ; essai++) {
    try {
      const donnees = await lire();
      return donnees ? { etat: 'ok', donnees } : { etat: 'absent' };
    } catch (e) {
      journal(`Lecture de reglages_maison/${nom} impossible :`, e?.code || 'inconnu', `(essai ${essai + 1})`); // jamais d'e-mail ni de jeton : le code d'erreur seul
      if (refus(e)) return { etat: 'refus' };
      if (essai >= attentes.length) return { etat: 'erreur' };
      await pause(attentes[essai]);
    }
  }
}

/**
 * Démarrage, avant toute connexion : lit `public`. Rend
 *  { etat: 'crm' }        : document lu, mode_crm vrai → le CRM démarre ;
 *  { etat: 'plateforme' } : lecture refusée (plateforme des clients) ou mode_crm faux → page « Espace indisponible », comme avant ;
 *  { etat: 'absent' }     : lecture permise mais document absent → message clair, jamais la page de la plateforme ;
 *  { etat: 'erreur' }     : panne persistante → message et « Recharger ».
 */
export async function lirePublic(options) {
  const lu = await lireAvecReprises({ ...options, nom: 'public' });
  definirModeCrm(lu.etat === 'ok' && lu.donnees.mode_crm === true);
  if (lu.etat === 'ok') return { etat: crmOuvert() ? 'crm' : 'plateforme' };
  if (lu.etat === 'refus') return { etat: 'plateforme' };
  return { etat: lu.etat };
}

/**
 * Après la connexion (CRM) : `user` = compte Firebase. Lit `ecran` et rend
 *  { etat: 'ok', compte: { email, uid, nom, avatar } } : e-mail vérifié, compte de la fiche, présent dans `personnes` ;
 *  { etat: 'refus' }  : e-mail non vérifié, lecture refusée par les règles (compte inconnu) ou absent de `personnes` → l'appelant déconnecte ;
 *  { etat: 'absent' } : document absent → message clair, sans déconnecter ;
 *  { etat: 'erreur' } : panne persistante → message, sans déconnecter (jamais de déconnexion pour une panne).
 */
export async function lireEcran({ user, ...options }) {
  if (!user || !user.email || user.emailVerified !== true) return { etat: 'refus' };
  const lu = await lireAvecReprises({ ...options, nom: 'ecran' });
  if (lu.etat !== 'ok') return { etat: lu.etat };
  remplirComptesMaison(lu.donnees);
  const p = personneMaison(user.email);
  return p ? { etat: 'ok', compte: { email: p.email, uid: user.uid, nom: p.nom, avatar: p.avatar } } : { etat: 'refus' };
}
