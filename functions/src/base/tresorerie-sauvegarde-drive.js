// Module Trésorerie, T1b : le SEUL fichier du code qui parle à Google Drive (copie de nuit de la trésorerie vers un dossier du propriétaire). Il RÉÉCRIT le contenu d'un fichier qui existe déjà
// (PATCH « upload » de l'API Drive v3) : il n'en CRÉE aucun, n'en SUPPRIME aucun, ne met rien à la corbeille, ne copie rien, ne touche à aucun partage. Un compte de service ne peut pas créer de
// fichier dans le Drive d'une personne (403 storageQuotaExceeded, essai du 15/12/2026) : les 35 fichiers sont créés une fois par le propriétaire du dossier, la fonction de nuit ne fait que les réécrire.
// Le jeton : fabriqué ICI seulement (`obtenirJetonDrive`), avec l'identité du compte de service de la fonction ; aucune clé, aucun fichier de clé. Plan B (non codé) : un accord OAuth du propriétaire ;
// seule `obtenirJetonDrive` changerait.
// Les erreurs deviennent un code de la liste FERMÉE des copies (CODES_ECHEC_COPIE) : jamais le texte de Google (il peut citer un nom de fichier), jamais un identifiant dans le journal.
import { createHash } from 'node:crypto';
import { TYPE_XLSX } from './tresorerie-excel.js';

/**
 * Portée complète NÉCESSAIRE : les fichiers n'ont pas été créés par l'application, la portée `drive.file` ne les verrait pas. L'accès réel reste limité à ce qui est partagé avec le compte de
 * service (le seul dossier des copies).
 */
export const PORTEE_DRIVE = 'https://www.googleapis.com/auth/drive';
export const ADRESSE_DEPOT = 'https://www.googleapis.com/upload/drive/v3/files/';
export const CHAMPS_REPONSE = 'id,trashed,parents,mimeType,md5Checksum';
export const DELAI_MS = 60_000;
export const ESSAIS = 3;
/** Le temps qu'il doit rester (avant la fin de la fonction) pour tenter un nouvel essai : un essai complet (60 s) plus une marge. */
export const RESTE_MIN_REESSAI_MS = 70_000;
/** La forme d'un identifiant Drive (dossier ou fichier) : la SEULE, reprise par le réglage et le lien du dossier. */
export const FORME_ID_DRIVE = /^[A-Za-z0-9_-]{10,200}$/;
const FORME_ID = FORME_ID_DRIVE;
const RAISONS_ESPACE = new Set(['storageQuotaExceeded', 'quotaExceeded']);
const RAISONS_DEBIT = new Set(['rateLimitExceeded', 'userRateLimitExceeded']);

/** Le jeton d'accès à Drive : google-auth-library chargée À L'EXÉCUTION (identité du compte de service de la fonction). Le SEUL endroit qui fabrique un jeton Drive. */
let auth = null;
export async function obtenirJetonDrive() {
  if (!auth) {
    const { GoogleAuth } = await import('google-auth-library');
    auth = new GoogleAuth({ scopes: [PORTEE_DRIVE] });
  }
  const jeton = await auth.getAccessToken();
  if (typeof jeton !== 'string' || jeton === '') throw new Error('jeton_absent');
  return jeton;
}

/** Les raisons données par Google dans le corps d'une erreur (`error.errors[].reason`, `error.details[].reason`) ; jamais le message. */
function raisonsDe(corps) {
  const e = corps && typeof corps === 'object' ? corps.error : null;
  const r = new Set();
  for (const x of [...(Array.isArray(e?.errors) ? e.errors : []), ...(Array.isArray(e?.details) ? e.details : [])]) if (typeof x?.reason === 'string') r.add(x.reason);
  return r;
}
async function lireJson(reponse) {
  try { return JSON.parse(await reponse.text()); } catch { return null; }
}

/** Le corps « multipart/related » : les métadonnées (nom, type), puis le contenu. */
function corpsMultipart(nom, octets) {
  const frontiere = `tresorerie_${createHash('sha256').update(octets).digest('hex').slice(0, 24)}`;
  const debut = Buffer.from(`--${frontiere}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n${JSON.stringify({ name: nom, mimeType: TYPE_XLSX })}\r\n`
    + `--${frontiere}\r\nContent-Type: ${TYPE_XLSX}\r\n\r\n`, 'utf8');
  const fin = Buffer.from(`\r\n--${frontiere}--\r\n`, 'utf8');
  return { corps: Buffer.concat([debut, octets, fin]), type: `multipart/related; boundary=${frontiere}` };
}

/**
 * Réécrit le fichier `idFichier` (rangé dans `idDossier`) avec `octets`, sous le nom `nom`. `jeton` : le texte du jeton, ou une fonction async qui le rend (un échec = `connexion`).
 * `fetch` et `dormir` injectés (les tests passent des faux). `limite` + `maintenant` : le budget de temps de l'appelant (aucun nouvel essai trop près de la fin). Rend { ok: true } ou { ok: false, code } (code de CODES_ECHEC_COPIE) ; ne lève jamais.
 * Essais répétés (3 en tout) seulement sur : réseau, délai dépassé, 5xx, 429, 403 rateLimitExceeded / userRateLimitExceeded. Jamais sur les autres 4xx.
 */
export async function deposer({ jeton, idFichier, idDossier, nom, octets, fetch: appeler = globalThis.fetch, dormir = (ms) => new Promise((f) => { setTimeout(f, ms); }), delaiMs = DELAI_MS, limite = null, maintenant = Date.now }) {
  try {
    if (!FORME_ID.test(String(idFichier ?? '')) || !FORME_ID.test(String(idDossier ?? '')) || typeof nom !== 'string' || nom === '' || !Buffer.isBuffer(octets)) return { ok: false, code: 'autre' };
    let texteJeton;
    try { texteJeton = typeof jeton === 'function' ? await jeton() : jeton; } catch { return { ok: false, code: 'connexion' }; }
    if (typeof texteJeton !== 'string' || texteJeton === '') return { ok: false, code: 'connexion' };
    const empreinte = createHash('md5').update(octets).digest('hex');
    const { corps, type } = corpsMultipart(nom, octets);
    const adresse = `${ADRESSE_DEPOT}${encodeURIComponent(idFichier)}?uploadType=multipart&supportsAllDrives=true&fields=${encodeURIComponent(CHAMPS_REPONSE)}`;
    let code = 'connexion';
    for (let essai = 1; essai <= ESSAIS; essai += 1) {
      let reponse;
      try {
        reponse = await appeler(adresse, { method: 'PATCH', headers: { Authorization: `Bearer ${texteJeton}`, 'Content-Type': type }, body: corps, signal: AbortSignal.timeout(delaiMs) });
      } catch {
        reponse = null;   // réseau coupé ou délai dépassé : on réessaie
      }
      let reessayer = false;
      if (!reponse) { code = 'connexion'; reessayer = true; }
      else if (reponse.status >= 200 && reponse.status < 300) {
        const r = await lireJson(reponse);
        if (!r || typeof r !== 'object' || r.id !== idFichier) return { ok: false, code: 'autre' };
        if (r.trashed === true || !Array.isArray(r.parents) || !r.parents.includes(idDossier)) return { ok: false, code: 'dossier_introuvable' };
        if (r.mimeType !== TYPE_XLSX || r.md5Checksum !== empreinte) return { ok: false, code: 'fichier_refuse' };
        return { ok: true };
      } else {
        const statut = reponse.status;
        const raisons = statut === 403 ? raisonsDe(await lireJson(reponse)) : new Set();
        if (statut === 403 && [...raisons].some((x) => RAISONS_ESPACE.has(x))) return { ok: false, code: 'espace_plein' };
        if (statut === 429 || (statut === 403 && [...raisons].some((x) => RAISONS_DEBIT.has(x))) || statut >= 500) { code = 'connexion'; reessayer = true; }
        else if (statut === 401 || statut === 403) return { ok: false, code: 'acces_refuse' };
        else if (statut === 404) return { ok: false, code: 'dossier_introuvable' };
        else if (statut === 400 || statut === 413) return { ok: false, code: 'fichier_refuse' };
        else return { ok: false, code: 'autre' };
      }
      // `limite` (ms) : la fin du budget de la fonction de nuit ; plus de nouvel essai s'il reste moins de RESTE_MIN_REESSAI_MS (jamais une fonction coupée au milieu d'un dépôt).
      if (reessayer && essai < ESSAIS && Number.isFinite(limite) && limite - maintenant() < RESTE_MIN_REESSAI_MS) break;
      if (reessayer && essai < ESSAIS) await dormir(1000 * essai);
    }
    return { ok: false, code };
  } catch {
    return { ok: false, code: 'autre' };
  }
}
