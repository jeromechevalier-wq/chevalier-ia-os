// Sauvegarde du client (spec « sauvegardes et restauration », partie C, PR C2) : le SEUL fichier de cette sauvegarde qui parle à Google (accord et Drive).
// Droit demandé : « seulement les fichiers créés par l'application » (drive.file). On LIT la liste de nos fichiers, on CRÉE des dossiers et des fichiers. Rien d'autre : aucune
// réécriture, aucun effacement, aucune corbeille, aucun partage.
// Aucun essai répété ici : un échec arrête le passage, le suivant relit ce qui est déjà dans le Drive et reprend (jamais de doublon né d'un « réessayer »).
// Les erreurs sont des codes d'une liste fermée : jamais le texte de Google (il peut citer un nom ou une adresse).
import { createHash } from 'node:crypto';
import { RAISONS_ACCES } from './refus-acces.js';

export const PORTEE = 'https://www.googleapis.com/auth/drive.file';
export const ADRESSE_ACCORD = 'https://accounts.google.com/o/oauth2/v2/auth';
export const ADRESSE_JETON = 'https://oauth2.googleapis.com/token';
const API = 'https://www.googleapis.com/drive/v3';
const DEPOT = 'https://www.googleapis.com/upload/drive/v3/files';
export const TYPE_DOSSIER = 'application/vnd.google-apps.folder';
const DELAI_MS = 60_000;
const DELAI_ENVOI_MS = 600_000;
const RAISONS_DEBIT = new Set(['rateLimitExceeded', 'userRateLimitExceeded']);

export class ErreurDrive extends Error {
  /** code : accord_retire | acces_refuse | drive_plein | connexion | reglage | autre */
  constructor(code) { super(code); this.name = 'ErreurDrive'; this.code = code; }
}

export const md5 = (octets) => createHash('md5').update(octets).digest('hex');

const lireJson = async (r) => { try { return JSON.parse(await r.text()); } catch { return null; } };

async function codeDe(reponse) {
  if (reponse.status === 401) return 'accord_retire';
  if (reponse.status === 429 || reponse.status >= 500) return 'connexion';
  if (reponse.status !== 403) return 'autre';
  const e = (await lireJson(reponse))?.error;
  const raisons = (Array.isArray(e?.errors) ? e.errors : []).map((x) => x?.reason);
  if (raisons.some((x) => x === 'storageQuotaExceeded')) return 'drive_plein';
  if (raisons.some((x) => RAISONS_DEBIT.has(x))) return 'connexion';
  return raisons.some((x) => RAISONS_ACCES.has(x)) ? 'acces_refuse' : 'autre';
}

async function appel(fetch, adresse, options, delai = DELAI_MS) {
  let r;
  try { r = await fetch(adresse, { ...options, signal: AbortSignal.timeout(delai) }); } catch { throw new ErreurDrive('connexion'); }
  if (r.status < 200 || r.status >= 300) throw new ErreurDrive(await codeDe(r));
  return r;
}

/** L'adresse de la page Google où la personne clique « Autoriser ». */
export function adresseAccord({ clientId, retour, etat, compte }) {
  const p = new URLSearchParams({ client_id: clientId, redirect_uri: retour, response_type: 'code', scope: PORTEE, access_type: 'offline', prompt: 'consent', include_granted_scopes: 'false', state: etat, login_hint: compte });
  return `${ADRESSE_ACCORD}?${p}`;
}

/** Le service de jetons de Google : `champs` selon le cas (code reçu, ou accord gardé). */
async function jetons(fetch, champs) {
  let r;
  try {
    r = await fetch(ADRESSE_JETON, { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams(champs).toString(), signal: AbortSignal.timeout(DELAI_MS) });
  } catch { throw new ErreurDrive('connexion'); }
  const corps = await lireJson(r);
  if (r.status === 200 && typeof corps?.access_token === 'string') return corps;
  if (corps?.error === 'invalid_grant') throw new ErreurDrive('accord_retire');
  if (corps?.error === 'invalid_client' || corps?.error === 'unauthorized_client') throw new ErreurDrive('reglage');
  throw new ErreurDrive(r.status >= 500 || r.status === 429 ? 'connexion' : 'autre');
}

export const echangerCode = ({ fetch, clientId, clientSecret, code, retour }) => jetons(fetch, { grant_type: 'authorization_code', client_id: clientId, client_secret: clientSecret, code, redirect_uri: retour });
export const jetonDAcces = async ({ fetch, clientId, clientSecret, refreshToken }) => (await jetons(fetch, { grant_type: 'refresh_token', client_id: clientId, client_secret: clientSecret, refresh_token: refreshToken })).access_token;

/** Les gestes sur le Drive de la personne, avec un jeton d'accès. */
export function creerDrive({ fetch = globalThis.fetch, jeton }) {
  const entetes = { Authorization: `Bearer ${jeton}` };
  const json = { ...entetes, 'Content-Type': 'application/json; charset=UTF-8' };
  return {
    /** { email, limite, occupe } ; `limite` null = pas de plafond connu. */
    async compte() {
      const c = await lireJson(await appel(fetch, `${API}/about?fields=${encodeURIComponent('user(emailAddress),storageQuota(limit,usage)')}`, { method: 'GET', headers: entetes }));
      const nombre = (v) => (v !== undefined && Number.isFinite(Number(v)) ? Number(v) : null);
      return { email: String(c?.user?.emailAddress ?? ''), limite: nombre(c?.storageQuota?.limit), occupe: nombre(c?.storageQuota?.usage) };
    },
    /** Tout ce que l'application a créé et qui n'est pas à la corbeille (drive.file ne voit rien d'autre). */
    async lister() {
      const tout = [];
      let page = '';
      do {
        const p = new URLSearchParams({ q: 'trashed = false', pageSize: '1000', fields: 'nextPageToken,files(id,appProperties,md5Checksum)', ...(page ? { pageToken: page } : {}) });
        const r = await lireJson(await appel(fetch, `${API}/files?${p}`, { method: 'GET', headers: entetes }));
        if (!Array.isArray(r?.files)) throw new ErreurDrive('autre'); // jamais « Drive vide » à la place d'une réponse illisible : tout serait renvoyé
        tout.push(...r.files);
        page = typeof r.nextPageToken === 'string' ? r.nextPageToken : '';
      } while (page);
      return tout;
    },
    async creerDossier({ nom, parent, proprietes }) {
      const r = await lireJson(await appel(fetch, `${API}/files?fields=id`, { method: 'POST', headers: json, body: JSON.stringify({ name: nom, mimeType: TYPE_DOSSIER, ...(parent ? { parents: [parent] } : {}), appProperties: proprietes }) }));
      if (typeof r?.id !== 'string') throw new ErreurDrive('autre');
      return r.id;
    },
    /** Un fichier NEUF (envoi « reprenable » en une fois : pas de limite de 5 Mo). */
    async creerFichier({ nom, parent, octets, type = 'application/octet-stream', proprietes }) {
      const debut = await appel(fetch, `${DEPOT}?uploadType=resumable&fields=id%2Cmd5Checksum`, {
        method: 'POST', headers: { ...json, 'X-Upload-Content-Type': type, 'X-Upload-Content-Length': String(octets.length) },
        body: JSON.stringify({ name: nom, parents: [parent], appProperties: proprietes }),
      });
      const suite = debut.headers.get('location');
      if (!suite?.startsWith(`${DEPOT}?`)) throw new ErreurDrive('autre');
      const r = await lireJson(await appel(fetch, suite, { method: 'PUT', headers: { 'Content-Type': type }, body: octets }, DELAI_ENVOI_MS));
      if (typeof r?.id !== 'string' || r.md5Checksum !== md5(octets)) throw new ErreurDrive('autre');
      return r.id;
    },
  };
}
