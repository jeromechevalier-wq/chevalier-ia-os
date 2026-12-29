// Sauvegarde du client (PR C2) : ce qui la « branche » chez un client. Trois secrets de SON projet, lus à l'exécution (jamais defineSecret, rien dans le dépôt) :
//   BASE_SAUVEGARDE                    la base lue en lecture seule : { instance, base, utilisateur, mot_de_passe, espace, bucket, coffres?, seul_espace_du_projet: true } (compte de connexion DISTINCT de celui de la porte)
//   <ESPACE>_SAUVEGARDE_CLIENT         le réglage : { client_id, client_secret, compte }  (le compte Google choisi par le client pour recevoir sa sauvegarde)
//   <ESPACE>_SAUVEGARDE_CLIENT_ACCORD  l'accord « Autoriser », écrit par la fonction d'accord : { refresh_token, compte, le }
// Il en manque un : rien n'est lu, rien ne part.
import { validerConfiguration, ConfigurationAbsente } from '../base/porte-base.js';
import { nomPourNommer } from '../securite/nom-espace.js';

export const SECRET_BASE = 'BASE_SAUVEGARDE';
const prefixe = (espace) => nomPourNommer(String(espace), { majuscules: true }) ?? 'ESPACE_INVALIDE';
export const nomSecretReglage = (espace) => `${prefixe(espace)}_SAUVEGARDE_CLIENT`;
export const nomSecretAccord = (espace) => `${prefixe(espace)}_SAUVEGARDE_CLIENT_ACCORD`;

const BUCKET = /^[a-z0-9][a-z0-9._-]{1,220}$/;
const objet = (texte) => { try { const o = JSON.parse(texte); return o && typeof o === 'object' && !Array.isArray(o) ? o : null; } catch { return null; } };
const texte = (v) => typeof v === 'string' && v.trim() !== '';

/** Secret absent, ou droit de le lire non donné (Secret Manager répond ainsi aussi pour un secret pas encore créé). */
export const secretAbsent = (e) => e?.code === 5 || e?.code === 7 || /NOT_FOUND|PERMISSION_DENIED/.test(String(e?.message ?? ''));
/** Secret vraiment pas créé (ou sans version). « Pas le droit de le lire » n'en fait pas partie. */
export const secretInexistant = (e) => e?.code === 5 || (e?.code !== 7 && /NOT_FOUND/.test(String(e?.message ?? '')));

/** La base et les coffres. Lève ConfigurationAbsente si le secret est mal formé. */
export function lireBaseSauvegarde(brut) {
  const c = objet(brut);
  if (!c) throw new ConfigurationAbsente('secret mal formé');
  const coffres = c.coffres ?? [];
  if (!Array.isArray(coffres) || coffres.some((x) => typeof x !== 'string' || !BUCKET.test(x))) throw new ConfigurationAbsente('coffres mal formés');
  // Les mêmes contrôles que le secret de la porte (la clé des liens ne sert pas ici).
  const { instance, base, utilisateur, mot_de_passe, espace, bucket } = validerConfiguration(JSON.stringify({ ...c, cle_liens: '-'.repeat(32), origines: [], essai_a_blanc: false }));
  // Firestore et les coffres sont copiés EN ENTIER : il faut le dire, à l'installation, que le projet n'a qu'un espace. Absent : faux, et rien ne part.
  return { instance, base, utilisateur, mot_de_passe, espace, bucket, coffres, seulEspace: c.seul_espace_du_projet === true };
}

export function lireReglage(brut) {
  const r = objet(brut);
  if (!r || !texte(r.client_id) || !texte(r.client_secret) || r.client_secret.length < 16 || !texte(r.compte) || !/^[^\s@]+@[^\s@]+$/.test(r.compte)) return null;
  return { clientId: r.client_id, clientSecret: r.client_secret, compte: r.compte.toLowerCase() };
}

export function lireAccord(brut) {
  const a = objet(brut);
  return a && texte(a.refresh_token) && texte(a.compte) && texte(a.le) ? { refreshToken: a.refresh_token, compte: a.compte.toLowerCase(), le: a.le } : null;
}
