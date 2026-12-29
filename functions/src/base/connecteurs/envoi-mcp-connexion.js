// La connexion au connecteur d'assistant d'un logiciel de chantier (OAuth : code d'autorisation + PKCE, client public) et ses accès renouvelés.
// Tout est rangé dans UN secret de l'espace, `<ESPACE>_LOGICIEL_CHANTIER_ENVOI` : { connecteur, adresse, client_id, retour, renouvellement, attente }. Jamais en base, jamais en
// journal, jamais rendu à l'écran. L'adresse est posée à l'installation de l'espace ; le reste est écrit d'ici. Les points de connexion annoncés doivent être chez la même adresse.
import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';
import { ErreurAppel } from '../tiers-outils.js';
import { nomPourNommer } from '../../securite/nom-espace.js';

export const DUREE_ATTENTE_MS = 10 * 60_000;
export const DELAI_CONNEXION_MS = 8_000;
const MARGE_ACCES_MS = 120_000;
export const nomSecretEnvoi = (espace) => `${nomPourNommer(String(espace), { majuscules: true }) ?? 'ESPACE_INVALIDE'}_LOGICIEL_CHANTIER_ENVOI`;

const b64 = (octets) => Buffer.from(octets).toString('base64url');
const egaux = (a, b) => typeof a === 'string' && typeof b === 'string' && a.length === b.length && timingSafeEqual(Buffer.from(a), Buffer.from(b));

/** Le réglage lu : { connecteur, adresse, … } avec une adresse https, sinon null (« pas branché »). */
export function lireReglageEnvoi(texte, codes) {
  let r;
  try { r = JSON.parse(texte); } catch { return null; }
  if (!r || typeof r !== 'object' || !codes.includes(r.connecteur) || typeof r.adresse !== 'string') return null;
  try { if (new URL(r.adresse).protocol !== 'https:') return null; } catch { return null; }
  return r;
}

/**
 * `lire()` rend le réglage à jour (ou null), `ecrire(reglage)` le range ; `sousVerrou(travail)` : un seul à la fois par espace (verrou en base) pour TOUTE écriture du réglage
 * (renouvellement, demande de connexion, retour) : il est relu sous ce verrou, pour ne jamais écraser un jeton de renouvellement plus neuf ;
 * `cache` : un objet gardé entre deux demandes d'une même instance ({ acces, expire }).
 */
export function creerConnexionLogiciel({ lire, ecrire, sousVerrou = (t) => t(), fetchImpl = fetch, maintenant = Date.now, cache = {} }) {
  async function demander(url, options, appel) {
    let r;
    try { r = await fetchImpl(url, { redirect: 'error', signal: AbortSignal.timeout(DELAI_CONNEXION_MS), ...options }); }
    catch (e) { throw new ErreurAppel(e?.name === 'TimeoutError' || e?.name === 'AbortError' ? 'delai_depasse' : 'injoignable', { appel }); }
    let corps;
    try { corps = await r.json(); } catch { corps = null; }
    if (r.status === 400 || r.status === 401) throw new ErreurAppel('cle_refusee_ou_introuvable', { appel, statut: r.status, message: String(corps?.error ?? '') });
    if (!r.ok || !corps) throw new ErreurAppel(r.ok ? 'reponse_illisible' : 'injoignable', { appel, statut: r.status });
    return corps;
  }
  async function points(reglage) {
    const origine = new URL(reglage.adresse).origin;
    const m = await demander(`${origine}/.well-known/oauth-authorization-server`, { headers: { accept: 'application/json' } }, 'metadonnees');
    const p = { autorisation: m.authorization_endpoint, jeton: m.token_endpoint, inscription: m.registration_endpoint };
    for (const u of Object.values(p)) {
      let ok = false;
      try { ok = new URL(u).origin === origine; } catch { ok = false; }
      if (!ok) throw new ErreurAppel('reponse_illisible', { appel: 'metadonnees' });
    }
    return p;
  }
  const exiger = async () => {
    const r = await lire();
    if (!r) throw new ErreurAppel('cle_absente', { appel: 'reglage' });
    return r;
  };
  const jetons = async (url, champs, appel) => {
    const c = await demander(url, { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded', accept: 'application/json' }, body: new URLSearchParams(champs).toString() }, appel);
    if (typeof c.access_token !== 'string' || !c.access_token) throw new ErreurAppel('reponse_illisible', { appel });
    return c;
  };
  const garder = (c) => { cache.acces = c.access_token; cache.expire = maintenant() + (Number(c.expires_in) > 0 ? Number(c.expires_in) * 1000 : 300_000); };

  /** Prépare la connexion : inscrit notre appli si besoin, et rend l'adresse de LEUR page de connexion. */
  async function demarrer(qui, retour) {
    let reglage = await exiger();
    const p = await points(reglage);
    let inscrite = {};
    if (!reglage.client_id || reglage.retour !== retour) {
      const c = await demander(p.inscription, { method: 'POST', headers: { 'content-type': 'application/json', accept: 'application/json' },
        body: JSON.stringify({ client_name: 'Envoi des achats', redirect_uris: [retour], grant_types: ['authorization_code', 'refresh_token'], response_types: ['code'], token_endpoint_auth_method: 'none' }) }, 'inscription');
      if (typeof c.client_id !== 'string' || !c.client_id) throw new ErreurAppel('reponse_illisible', { appel: 'inscription' });
      inscrite = { client_id: c.client_id, retour };
    }
    const etat = b64(randomBytes(32));
    const verificateur = b64(randomBytes(48));
    reglage = await sousVerrou(async () => {
      const neuf = { ...(await exiger()), ...inscrite, attente: { etat, verificateur, qui, jusqua: maintenant() + DUREE_ATTENTE_MS } };
      await ecrire(neuf);
      return neuf;
    });
    const url = new URL(p.autorisation);
    for (const [k, v] of Object.entries({ response_type: 'code', client_id: reglage.client_id, redirect_uri: retour, state: etat,
      code_challenge: b64(createHash('sha256').update(verificateur).digest()), code_challenge_method: 'S256', resource: reglage.adresse })) url.searchParams.set(k, v);
    return url.toString();
  }

  /** Le retour de leur page : état à usage unique, puis échange du code. Rend la personne qui avait demandé la connexion. */
  async function terminer(etat, code) {
    const reglage = await sousVerrou(async () => {
      const lu = await exiger();
      const a = lu.attente;
      if (!a || !egaux(a.etat, etat) || maintenant() > a.jusqua || typeof code !== 'string' || !code) throw new ErreurAppel('cle_refusee_ou_introuvable', { appel: 'retour' });
      const { attente: _, ...sans } = lu;
      await ecrire(sans); // usage unique : retiré avant l'échange
      return lu;
    });
    const a = reglage.attente;
    const p = await points(reglage);
    const c = await jetons(p.jeton, { grant_type: 'authorization_code', code, redirect_uri: reglage.retour, client_id: reglage.client_id, code_verifier: a.verificateur, resource: reglage.adresse }, 'connexion');
    if (typeof c.refresh_token !== 'string' || !c.refresh_token) throw new ErreurAppel('reponse_illisible', { appel: 'connexion' });
    await sousVerrou(async () => {
      await ecrire({ ...(await exiger()), client_id: reglage.client_id, retour: reglage.retour, renouvellement: c.refresh_token });
      garder(c);
    });
    return a.qui;
  }

  /** Un accès valide. `forcer` : celui qu'on avait vient d'être refusé. Le nouveau jeton de renouvellement est au coffre AVANT qu'on se serve de l'accès. */
  async function jeton(forcer = false) {
    const valable = () => cache.acces && cache.expire - maintenant() > MARGE_ACCES_MS;
    if (!forcer && valable()) return cache.acces;
    const refuse = forcer ? cache.acces : null;
    cache.enCours ??= sousVerrou(async () => {
      if (valable() && cache.acces !== refuse) return cache.acces;
      const reglage = await exiger();
      if (!reglage.renouvellement) throw new ErreurAppel('cle_absente', { appel: 'renouvellement' });
      const p = await points(reglage);
      const c = await jetons(p.jeton, { grant_type: 'refresh_token', refresh_token: reglage.renouvellement, client_id: reglage.client_id, resource: reglage.adresse }, 'renouvellement');
      if (typeof c.refresh_token === 'string' && c.refresh_token && c.refresh_token !== reglage.renouvellement) await ecrire({ ...reglage, renouvellement: c.refresh_token });
      garder(c);
      return cache.acces;
    }).finally(() => { cache.enCours = null; });
    return cache.enCours;
  }

  return { demarrer, terminer, jeton };
}
