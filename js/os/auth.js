// Connexion (Google toujours ; Microsoft et lien par e-mail seulement si allumés, docs/connexion-sans-google.md) et contrôle des comptes autorisés.
import {
  GoogleAuthProvider,
  OAuthProvider,
  sendSignInLinkToEmail,
  isSignInWithEmailLink,
  signInWithEmailLink,
  signInWithPopup,
  signInWithRedirect,
  getRedirectResult,
  onAuthStateChanged,
  signOut,
  signInWithCredential,
} from 'https://www.gstatic.com/firebasejs/12.19.0/firebase-auth.js';
import { doc, getDoc } from 'https://www.gstatic.com/firebasejs/12.19.0/firebase-firestore.js';
import { auth, db, MODE_EMULATEURS, CROCHETS_TEST } from './firebase.js';
import { cheminMembre, lireCompteAvecReprises, MESSAGE_CONNEXION_IMPOSSIBLE, suiviGenerations } from './membres.js';
import { lirePublic, lireEcran, crmOuvert, definirModeCrm, viderComptesMaison, MESSAGE_ECRAN_ABSENT } from './comptes-maison.js';
import { retenirPublic } from './identite-maison.js';
import { toast } from './ui.js';
import {
  retenirMoyens, moyensDeConnexion, avisLienDejaConnecte, messageErreurEnvoi, erreurFinDeLien, decisionMicrosoft, estRefusDeCreation, messageRefusDeCreation, adresseRetourLien, adresseDeLien, espaceDuLien, adresseSansLien,
  CLE_LIEN, MESSAGE_LIEN_ENVOYE, MESSAGE_AUTRE_MOYEN,
} from './connexion-logique.js';

export const MESSAGE_REFUS = "Accès refusé : ce compte n'est pas autorisé";

// Interrupteur de test (émulateurs seulement) : permet d'allumer les moyens sur la page d'un client, qui ne lit pas reglages_maison/public.
const MOYENS_DE_TEST = MODE_EMULATEURS ? CROCHETS_TEST.connexion : undefined;
if (MOYENS_DE_TEST !== undefined) retenirMoyens(MOYENS_DE_TEST);

/** Redirection sur téléphone et en appli installée, fenêtre surgissante sur ordinateur. */
export function utiliserRedirection() {
  const installee = window.matchMedia('(display-mode: standalone)').matches || window.navigator.standalone === true;
  const mobile = /iPhone|iPad|iPod|Android/i.test(navigator.userAgent) || window.matchMedia('(max-width: 767px)').matches;
  return installee || mobile;
}

// Chantier 0 (26/11/2026) : aucun compte n'est écrit dans le code. Le CRM lit reglages_maison/public avant la connexion (le CRM existe-t-il ici ?) et
// reglages_maison/ecran après (comptes, noms, portraits), voir js/os/comptes-maison.js. Les règles Firestore restent la vraie protection.
const DOC_PUBLIC = ['reglages_maison', 'public'];
const DOC_ECRAN = ['reglages_maison', 'ecran'];
const lireDocument = (chemin) => async () => {
  const fiche = await getDoc(doc(db, ...chemin));
  return fiche.exists() ? fiche.data() : null;
};

/**
 * Compte du CRM : e-mail vérifié, lecture de reglages_maison/ecran permise par les règles (compte de la fiche serveur) et présent dans ses personnes.
 * Rend { etat: 'ok', compte: { email, uid, nom, avatar } } | { etat: 'refus' } | { etat: 'absent' } | { etat: 'erreur' } (voir lireEcran).
 */
export async function compteAutorise(user) {
  const test = MODE_EMULATEURS ? window.__chevalierTest : null; // crochets de test (émulateurs seulement)
  return lireEcran({
    user,
    attentes: test?.attentesMembre,
    lire: async () => {
      if (test?.echecsEcran > 0) { test.echecsEcran--; throw Object.assign(new Error('échec simulé'), { code: 'unavailable' }); }
      return lireDocument(DOC_ECRAN)();
    },
  });
}

/**
 * Démarrage du CRM, avant toute connexion : lit reglages_maison/public. Rend { etat: 'crm' | 'plateforme' | 'absent' | 'erreur' } (voir lirePublic).
 * Test : ?emulateurs=1&sansComptes=1 simule la plateforme (aucune lecture).
 */
export async function preparerCrm() {
  if (MODE_EMULATEURS && new URLSearchParams(location.search).has('sansComptes')) { definirModeCrm(false); return { etat: 'plateforme' }; }
  const test = MODE_EMULATEURS ? CROCHETS_TEST : null; // crochet posé avant le chargement (addInitScript, lu par firebase.js) : panne simulée de la lecture
  let echecs = Number(test?.echecsPublic) || 0;
  return lirePublic({
    attentes: test?.attentesPublic,
    lire: async () => {
      if (echecs > 0) { echecs--; throw Object.assign(new Error('échec simulé'), { code: 'unavailable' }); }
      const donnees = await lireDocument(DOC_PUBLIC)();
      retenirPublic(donnees); // nom_espace / connexion_neutre (facultatifs) : identité d'une maison de client, absente chez Jérôme
      retenirMoyens(MOYENS_DE_TEST ?? donnees?.connexion); // champ `connexion` (facultatif) : absent = Google seul, comme avant
      return donnees;
    },
  });
}

/**
 * Compte d'un client (plateforme clients) : lit clients/<client>/membres/<e-mail>. Les règles Firestore n'autorisent que la lecture
 * de sa propre fiche. Renvoie { etat: 'ok', compte } | { etat: 'refus' } (fiche absente ou permission refusée)
 * | { etat: 'erreur' } (échec persistant après 3 reprises : on ne déconnecte jamais pour une panne).
 * Ne sert pas au CRM de Jérôme (voir compteAutorise).
 */
export async function compteDuClient(user, client) {
  const test = MODE_EMULATEURS ? window.__chevalierTest : null; // crochets de test (émulateurs seulement)
  return lireCompteAvecReprises({
    user, client,
    attentes: test?.attentesMembre,
    lire: async () => {
      if (test?.echecsMembre > 0) { test.echecsMembre--; throw Object.assign(new Error('échec simulé'), { code: 'unavailable' }); }
      const fiche = await getDoc(doc(db, cheminMembre(client, user.email)));
      return fiche.exists() ? fiche.data() : null;
    },
  });
}

/** Faux sur la plateforme clients (reglages_maison/public illisible) ou tant que preparerCrm() n'a pas lu le document : jamais de signOut par refus. */
export function crmDisponible() {
  if (MODE_EMULATEURS && new URLSearchParams(location.search).has('sansComptes')) return false;
  return crmOuvert();
}

function fournisseur() {
  const p = new GoogleAuthProvider();
  p.setCustomParameters({ prompt: 'select_account' });
  return p;
}

function fournisseurMicrosoft() {
  const p = new OAuthProvider('microsoft.com');
  p.setCustomParameters({ prompt: 'select_account' });
  return p;
}

const CLE_REDIRECTION = 'chevalier-os.redirection';

/** Fenêtre surgissante, ou redirection (téléphone, appli installée, fenêtre bloquée). */
async function connecterAvec(fabrique) {
  if (utiliserRedirection()) {
    try { sessionStorage.setItem(CLE_REDIRECTION, '1'); } catch { /* stockage indisponible */ }
    await signInWithRedirect(auth, fabrique());
    return;
  }
  try {
    await signInWithPopup(auth, fabrique());
  } catch (e) {
    if (e?.code === 'auth/popup-blocked' || e?.code === 'auth/operation-not-supported-in-this-environment') {
      try { sessionStorage.setItem(CLE_REDIRECTION, '1'); } catch { /* stockage indisponible */ }
      await signInWithRedirect(auth, fabrique());
      return;
    }
    if (e?.code === 'auth/popup-closed-by-user' || e?.code === 'auth/cancelled-popup-request') return;
    throw e;
  }
}

export async function connecter() {
  await connecterAvec(fournisseur);
}

/** Rend un message à afficher, ou '' (réussi, abandonné ou parti en redirection). Aucune liaison automatique de comptes. */
export async function connecterMicrosoft() {
  try {
    await connecterAvec(fournisseurMicrosoft);
    return '';
  } catch (e) {
    console.warn('Connexion Microsoft impossible', e?.code);
    if (estRefusDeCreation(e)) return messageRefusDeCreation(moyensDeConnexion()); // le verrou « avant création » a refusé (adresse non prouvée) : même orientation que la déconnexion plus bas
    return e?.code === 'auth/account-exists-with-different-credential' ? MESSAGE_AUTRE_MOYEN : 'La connexion a échoué. Réessayez.';
  }
}

// ---------------------------------------------------------------- lien de connexion par e-mail

/** { email, client } mémorisés au moment de l'envoi (dans ce navigateur seulement, jamais dans une adresse). */
export function lienMemorise() {
  try { return JSON.parse(localStorage.getItem(CLE_LIEN)) ?? null; } catch { return null; }
}
const memoriserLien = (v) => { try { localStorage.setItem(CLE_LIEN, JSON.stringify(v)); } catch { /* stockage indisponible : l'adresse sera redemandée */ } };
const oublierLien = () => { try { localStorage.removeItem(CLE_LIEN); } catch { /* stockage indisponible */ } };

/** Envoie le lien. Rend { ok, message } ; le message est le même que l'adresse soit autorisée ou non. */
export async function envoyerLienConnexion(adresse, client = null) {
  const email = String(adresse ?? '').trim();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return { ok: false, message: messageErreurEnvoi('auth/invalid-email') };
  auth.languageCode = 'fr';
  try {
    await sendSignInLinkToEmail(auth, email, { url: adresseRetourLien({ origine: location.origin, client, emulateurs: MODE_EMULATEURS }), handleCodeInApp: true });
  } catch (e) {
    console.warn('Envoi du lien de connexion impossible', e?.code);
    const message = messageErreurEnvoi(e?.code);
    if (message) return { ok: false, message };
  }
  memoriserLien({ email, client });
  return { ok: true, message: MESSAGE_LIEN_ENVOYE };
}

/** La page a-t-elle été ouverte par un lien de connexion (moyen allumé) ? */
export const lienDeConnexionPresent = () => moyensDeConnexion().lienEmail && isSignInWithEmailLink(auth, location.href);

/** Retire le code du lien de la barre d'adresse (et de l'historique). */
export function nettoyerAdresseDuLien() {
  if (adresseDeLien(location.href)) history.replaceState(history.state, '', adresseSansLien(location.href));
}

/** Au chargement, AVANT de choisir l'écran : un lien demandé depuis la page d'un client ramène sur cet espace. */
export function reprendreEspaceDuLien() {
  if (!adresseDeLien(location.href)) return;
  const client = espaceDuLien(location.href, lienMemorise());
  if (client && !location.hash.startsWith(`#/espace/${client}`)) history.replaceState(history.state, '', `${location.pathname}${location.search}#/espace/${client}`);
}

/** Termine la connexion, seulement sur un clic de la personne (les antivirus de messagerie ouvrent les liens). Rend { ok } ou { ok: false, message, lienPerdu }. */
export async function terminerLienConnexion(adresse) {
  try {
    await signInWithEmailLink(auth, String(adresse ?? '').trim(), location.href);
  } catch (e) {
    console.warn('Connexion par le lien impossible', e?.code);
    const erreur = erreurFinDeLien(e?.code);
    if (erreur.lienPerdu) nettoyerAdresseDuLien();
    return { ok: false, ...erreur };
  }
  oublierLien();
  nettoyerAdresseDuLien();
  return { ok: true };
}

export async function deconnecter() {
  await signOut(auth);
}

/**
 * Surveille le compte connecté. Le rappel reçoit :
 *  { etat: 'connecte', compte } | { etat: 'deconnecte', refus: boolean, utiliserLien: boolean } | { etat: 'erreur', message, recharger? }
 * Un compte non autorisé est déconnecté immédiatement, avant toute lecture de données.
 * Sans option : CRM de Jérôme (reglages_maison/ecran, racine). Avec { client } : plateforme clients (appartenance lue dans Firestore).
 */
export function surveillerCompte(rappel, { client = null } = {}) {
  if (!client && !crmDisponible()) return () => {}; // plateforme sans route d'espace : on n'écoute rien et on ne déconnecte personne
  const generations = suiviGenerations();
  let refus = false;
  let utiliserLien = false; // compte Microsoft à l'adresse non prouvée : on oriente vers le lien par e-mail
  let auChargement = true; // le premier état reçu : une session déjà ouverte quand la page arrive
  // Retour d'une connexion par redirection (téléphone, appli installée) : seulement si on en a lancé une.
  let redirectionEnCours = false;
  try { redirectionEnCours = sessionStorage.getItem(CLE_REDIRECTION) === '1'; sessionStorage.removeItem(CLE_REDIRECTION); } catch { /* stockage indisponible */ }
  if (redirectionEnCours) {
    getRedirectResult(auth).catch((e) => {
      if (e?.code && e.code !== 'auth/no-auth-event') rappel({ etat: 'erreur', message: estRefusDeCreation(e) ? messageRefusDeCreation(moyensDeConnexion()) : e.code === 'auth/account-exists-with-different-credential' ? MESSAGE_AUTRE_MOYEN : 'La connexion a échoué, réessaie.' });
    });
  }
  return onAuthStateChanged(auth, async (user) => {
    const g = generations.nouvelle();
    const dejaOuverte = auChargement && !!user;
    auChargement = false;
    const perime = () => generations.perimee(g) || (user && auth.currentUser?.uid !== user.uid); // état changé pendant une attente : on se tait
    if (!user) {
      if (!client) viderComptesMaison();
      rappel({ etat: 'deconnecte', refus, utiliserLien });
      refus = false;
      utiliserLien = false;
      return;
    }
    if (dejaOuverte && lienDeConnexionPresent()) { // un lien ouvert alors qu'un compte est déjà connecté : on le dit au lieu de l'ignorer
      const avis = avisLienDejaConnecte(user.email, lienMemorise()?.email);
      if (avis) toast(avis, { type: 'erreur', duree: 15_000 });
    }
    nettoyerAdresseDuLien(); // déjà connecté : le code d'un lien ne reste pas dans la barre d'adresse
    if (user.emailVerified !== true && moyensDeConnexion().microsoft) {
      const session = await user.getIdTokenResult().catch(() => null);
      if (perime()) return;
      const decision = decisionMicrosoft({ fournisseur: session?.signInProvider, emailVerifie: user.emailVerified, moyens: moyensDeConnexion() });
      if (decision) { // jamais d'e-mail de vérification ici (docs/connexion-sans-google.md)
        refus = true;
        utiliserLien = decision === 'lien';
        await signOut(auth);
        return;
      }
    }
    let compte;
    if (client) {
      const lu = await compteDuClient(user, client);
      if (perime()) return;
      if (lu.etat === 'erreur') { rappel({ etat: 'erreur', message: MESSAGE_CONNEXION_IMPOSSIBLE, recharger: true }); return; } // jamais de signOut sur une panne
      compte = lu.compte ?? null;
    } else {
      const lu = await compteAutorise(user);
      if (perime()) return;
      if (lu.etat === 'erreur') { rappel({ etat: 'erreur', message: MESSAGE_CONNEXION_IMPOSSIBLE, recharger: true }); return; } // panne : jamais de signOut
      if (lu.etat === 'absent') { rappel({ etat: 'erreur', message: MESSAGE_ECRAN_ABSENT, recharger: true }); return; } // fiche manquante : message clair, sans signOut
      compte = lu.compte ?? null;
    }
    if (!compte) {
      if (perime()) return;
      refus = true;
      await signOut(auth);
      return;
    }
    if (perime()) return;
    rappel({ etat: 'connecte', compte });
  });
}

// Mode test uniquement (localhost avec ?emulateurs=1) : connexion d'un compte Google fictif sur l'émulateur Auth,
// sans passer par la fenêtre Google (qui a besoin d'apis.google.com). N'existe jamais en production.
if (MODE_EMULATEURS) {
  window.__chevalierTest = {
    echecsMembre: 0, // nombre de lectures de la fiche d'appartenance à faire échouer (test de la panne passagère)
    echecsEcran: 0, // idem pour reglages_maison/ecran (CRM)
    attentesMembre: undefined, // attentes entre reprises (ms), pour accélérer les tests
    connecter(email, emailVerifie = true) {
      const jeton = JSON.stringify({ sub: `test-${email}`, email, email_verified: emailVerifie });
      return signInWithCredential(auth, GoogleAuthProvider.credential(jeton)).then(() => true);
    },
    connecterMicrosoft(email, emailVerifie = false) {
      const idToken = JSON.stringify({ sub: `ms-${email}`, email, email_verified: emailVerifie });
      return signInWithCredential(auth, new OAuthProvider('microsoft.com').credential({ idToken })).then(() => true);
    },
    /** Le fournisseur de la session en cours, lu dans le jeton. */
    fournisseurDeSession: async () => (auth.currentUser ? (await auth.currentUser.getIdTokenResult()).signInProvider : null),
  };
}
