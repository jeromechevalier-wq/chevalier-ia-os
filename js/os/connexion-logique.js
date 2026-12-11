// Connexion sans compte Google, côté écran (11/12/2026) : l'état « moyens allumés », les textes et les décisions, sans Firebase ni DOM (testé seul).
// Les appels à Firebase sont dans js/os/auth.js, le dessin dans js/os/connexion-ecrans.js. Mode d'emploi : docs/connexion-sans-google.md.
import { moyensAllumes } from './connexion-moyens.js';

let moyens = moyensAllumes([]); // éteint tant que rien n'est lu

/** Range le champ `connexion` de reglages_maison/public (appelé par auth.js avant la connexion). Absent ou mal formé = éteint. */
export function retenirMoyens(valeur) { moyens = moyensAllumes(valeur); }
export const moyensDeConnexion = () => moyens;

// Textes : vouvoiement (écrans de connexion, brief du 11/12/2026).
export const MESSAGE_LIEN_ENVOYE = 'Lien envoyé. Ouvrez votre boîte mail et cliquez dessus. Pensez aux courriers indésirables.';
export const MESSAGE_UTILISER_LIEN = 'Pour des raisons de sécurité, utilisez le lien de connexion par e-mail.';
/** Début du message de refus du verrou « avant création » (outils/verrou-creation-compte/regle.js) : Firebase le renvoie dans l'erreur auth/internal-error. */
export const DEBUT_REFUS_VERROU = 'Ce compte ne peut pas être créé de cette façon';
export const MESSAGE_AUTRE_MOYEN = 'Cette adresse a déjà un accès par un autre moyen de connexion. Utilisez le même moyen que la première fois.';
export const MESSAGE_QUOTA = 'Trop de demandes pour le moment. Réessayez plus tard, au besoin demain.';
export const MESSAGE_RESEAU = 'Connexion internet impossible. Vérifiez-la, puis réessayez.';
export const MESSAGE_ADRESSE_INVALIDE = 'Cette adresse n’est pas valide. Écrivez votre adresse e-mail complète.';
export const MESSAGE_ENVOI_IMPOSSIBLE = 'Le lien n’a pas pu être envoyé. Réessayez plus tard.';
export const MESSAGE_LIEN_EXPIRE = 'Ce lien a expiré. Demandez un nouveau lien.';
export const MESSAGE_LIEN_UTILISE = 'Ce lien a déjà été utilisé ou n’est plus valable. Demandez un nouveau lien.';
export const MESSAGE_MAUVAISE_ADRESSE = 'Cette adresse n’est pas celle qui a reçu le lien. Vérifiez-la.';
export const MESSAGE_FIN_IMPOSSIBLE = 'La connexion a échoué. Demandez un nouveau lien.';

const QUOTAS = ['auth/quota-exceeded', 'auth/too-many-requests'];
// Erreurs qui dépendent du compte : on affiche le même message que pour un envoi réussi (l'écran ne dit jamais si une adresse est connue).
const ERREURS_DE_COMPTE = ['auth/admin-restricted-operation', 'auth/user-disabled', 'auth/user-not-found', 'auth/email-already-in-use'];

/** Message d'un envoi raté ; null = à traiter comme un envoi réussi. */
export function messageErreurEnvoi(code) {
  if (ERREURS_DE_COMPTE.includes(code)) return null;
  if (code === 'auth/invalid-email' || code === 'auth/missing-email') return MESSAGE_ADRESSE_INVALIDE;
  if (QUOTAS.includes(code)) return MESSAGE_QUOTA;
  if (code === 'auth/network-request-failed') return MESSAGE_RESEAU;
  return MESSAGE_ENVOI_IMPOSSIBLE;
}

/** Connexion par le lien ratée : { message, lienPerdu } (lienPerdu = inutile de réessayer avec ce lien). */
export function erreurFinDeLien(code) {
  if (code === 'auth/expired-action-code') return { message: MESSAGE_LIEN_EXPIRE, lienPerdu: true };
  if (code === 'auth/invalid-action-code') return { message: MESSAGE_LIEN_UTILISE, lienPerdu: true };
  if (['auth/invalid-email', 'auth/missing-email', 'auth/user-mismatch', 'auth/argument-error'].includes(code)) return { message: MESSAGE_MAUVAISE_ADRESSE, lienPerdu: false };
  if (QUOTAS.includes(code)) return { message: MESSAGE_QUOTA, lienPerdu: false };
  if (code === 'auth/network-request-failed') return { message: MESSAGE_RESEAU, lienPerdu: false };
  return { message: MESSAGE_FIN_IMPOSSIBLE, lienPerdu: true };
}

/**
 * Le verrou « avant création » a refusé la création du compte (compte Microsoft d'entreprise : adresse non prouvée). Constaté sur l'émulateur : code auth/internal-error
 * dont le message contient celui de la fonction. Jamais deviné sur le code seul : auth/internal-error a d'autres causes.
 */
export function estRefusDeCreation(e) {
  return e?.code === 'auth/internal-error' && String(e?.message ?? '').includes(DEBUT_REFUS_VERROU);
}

/** Message affiché après un refus du verrou : le lien n'est proposé que s'il est allumé. */
export const messageRefusDeCreation = (m) => (m?.lienEmail === true ? MESSAGE_UTILISER_LIEN : "Ce compte n'est pas autorisé.");

/**
 * Compte Microsoft dont l'adresse n'est pas prouvée (tout domaine d'entreprise : Firebase ne vérifie que outlook.com et hotmail.com).
 * Rend 'lien' (déconnecter et orienter vers le lien), 'refus' (le lien est éteint : refus normal) ou null (pas concerné).
 * JAMAIS d'e-mail de vérification : un compte créé par un tiers sur cette adresse deviendrait vérifié si la personne cliquait.
 */
export function decisionMicrosoft({ fournisseur, emailVerifie, moyens: m }) {
  if (fournisseur !== 'microsoft.com' || emailVerifie === true) return null;
  return m?.lienEmail === true ? 'lien' : 'refus';
}

/**
 * Un lien de connexion est ouvert alors qu'un compte est déjà connecté : le lien n'est pas utilisé, on le dit.
 * Rend null seulement si le lien a été demandé (dans ce navigateur) pour ce même compte.
 */
export function avisLienDejaConnecte(emailConnecte, emailDuLien) {
  const net = (e) => String(e ?? '').trim().toLowerCase();
  if (net(emailDuLien) && net(emailDuLien) === net(emailConnecte)) return null;
  return `Vous êtes déjà connecté avec ${emailConnecte} : le lien reçu par e-mail n’a pas été utilisé. Pour changer de compte, déconnectez-vous puis ouvrez de nouveau ce lien.`;
}

// ---------------------------------------------------------------- adresses du lien e-mail

export const CLE_LIEN = 'chevalier-os.connexion-lien';
const ID_ESPACE = /^[a-z0-9][a-z0-9_-]{0,39}$/;
const PARAMETRES_DU_LIEN = ['apiKey', 'oobCode', 'mode', 'continueUrl', 'lang', 'tenantId', 'espace'];

/**
 * Adresse de retour du lien : TOUJOURS la racine de l'application (origine), plus l'espace d'un client. Jamais une page /oauth/…, jamais un paramètre
 * recopié de l'adresse en cours. L'espace est en paramètre et non après « # » (Firebase peut perdre le fragment). `emulateurs` : mode test seulement.
 */
export function adresseRetourLien({ origine, client = null, emulateurs = false }) {
  const p = new URLSearchParams();
  if (emulateurs) p.set('emulateurs', '1');
  if (typeof client === 'string' && ID_ESPACE.test(client)) p.set('espace', client);
  const suite = p.toString();
  return `${origine}/${suite ? `?${suite}` : ''}`;
}

/** L'adresse en cours est-elle celle d'un lien de connexion reçu par e-mail ? */
export function adresseDeLien(href) {
  const p = new URL(href).searchParams;
  return p.get('mode') === 'signIn' && !!p.get('oobCode');
}

/** L'espace client vers lequel revenir : paramètre `espace` de l'adresse de retour, sinon celui mémorisé à l'envoi ; null = pas d'espace (ou mal formé). */
export function espaceDuLien(href, memoire = null) {
  const v = new URL(href).searchParams.get('espace') ?? memoire?.client ?? null;
  return typeof v === 'string' && ID_ESPACE.test(v) ? v : null;
}

/** L'adresse sans le code du lien (à poser avec history.replaceState) : chemin, autres paramètres et fragment gardés. */
export function adresseSansLien(href) {
  const u = new URL(href);
  for (const cle of PARAMETRES_DU_LIEN) u.searchParams.delete(cle);
  return `${u.pathname}${u.search}${u.hash}`;
}
