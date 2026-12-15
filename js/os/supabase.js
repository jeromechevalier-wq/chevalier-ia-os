// Couche d'accès à la base de l'espace : LE SEUL fichier (avec actions-metier.js) du dossier js/ qui parle au réseau (verrou : tests/supabase-acces.test.js).
// Quatre gestes seulement : lire une table ou une vue, appeler une fonction de la base, demander un lien temporaire vers un PDF, et lancer une ACTION prévue
// (PR A6, 28/11/2026 : route POST /action/<nom> de la porte, base Cloud SQL seulement ; la personne et le « par où » sont posés par le serveur, jamais par l'écran).
// Tout vient de l'extérieur (injection) : lireConnexion() donne l'adresse, la clé publique et l'espace ; obtenirBadge(forcer) donne le badge Firebase ;
// fetchImpl remplace le réseau dans les tests. Aucune adresse n'est écrite ici.
import { estConnexionSupabase, PREFIXE_PORTE_SITE } from './base-reglages.js';

/** Plafond de lecture : 20 pages de 1 000 lignes. Au-delà, on le DIT (jamais une liste coupée en silence). */
export const TAILLE_PAGE = 1000;
export const PAGES_MAX = 20;

export const MESSAGE_RECONNEXION = 'Reconnecte-toi : ton accès à la base n’est pas à jour. Déconnecte-toi puis reconnecte-toi ; si cela ne suffit pas, ton compte n’a pas encore reçu l’accès.';
export const MESSAGE_MODE_TEST = 'Mode test : aucun appel réseau réel.';

/** Les refus 403 d'une action qui disent « réservé » (et non « reconnecte-toi »). `alias_reserve` (PR AL, 15/12/2026) : les autres noms du client, titulaire seul. */
export const REFUS_RESERVES = Object.freeze(['moteur_lecture_reserve', 'alias_reserve']);
/** Erreur lisible. `code` : « reconnexion », « connexion », « reseau », « refus », « reponse », « adresse », « mode_test ». */
export class ErreurBase extends Error {
  /** `detail` : le champ « details » d'un refus de la base (ex. « ticket_trop_de_demandes », « favori_cle_inconnue »). */
  constructor(message, code, statut = null, detail = null) { super(message); this.name = 'ErreurBase'; this.code = code; this.statut = statut; this.detail = detail; }
}

/** Contrôle d'une adresse : https obligatoire, vérifié par l'analyse de l'adresse (jamais par un simple test de texte). Renvoie l'objet URL. */
export function adresseHttps(valeur, nom = 'L’adresse') {
  let u;
  try { u = new URL(String(valeur)); } catch { throw new ErreurBase(`${nom} est illisible.`, 'adresse'); }
  if (u.protocol !== 'https:') throw new ErreurBase(`${nom} doit commencer par le protocole sécurisé : refusée.`, 'adresse');
  return u;
}

const NOM_SIMPLE = /^[a-z_][a-z0-9_]*$/;
/** Mots que la base lit comme des réglages de la requête : jamais un nom de colonne. */
const MOTS_RESERVES = new Set(['select', 'order', 'limit', 'offset', 'and', 'or', 'not']);
const OPERATEURS = { eq: 'eq', neq: 'neq', gt: 'gt', gte: 'gte', lt: 'lt', lte: 'lte', in: 'in', is: 'is', ilike: 'ilike', like: 'like' };

function verifierNom(nom, genre) {
  if (typeof nom !== 'string' || !NOM_SIMPLE.test(nom)) throw new ErreurBase(`${genre} « ${String(nom)} » est refusé (lettres minuscules, chiffres et _ seulement).`, 'refus');
  if (MOTS_RESERVES.has(nom)) throw new ErreurBase(`${genre} « ${nom} » est réservé : refusé.`, 'refus');
  return nom;
}

/** Valeur d'un filtre au format de la base : `in` prend une liste, `is` null/true/false. */
function valeurFiltre(op, v) {
  if (op === 'in') {
    if (!Array.isArray(v)) throw new ErreurBase('Le filtre « in » attend une liste.', 'refus');
    return `(${v.map((x) => `"${String(x).replaceAll('\\', '\\\\').replaceAll('"', '\\"')}"`).join(',')})`;
  }
  if (op === 'is') return v === null ? 'null' : String(Boolean(v));
  // like / ilike : « * » est le joker de la base ; ici il est littéral (on l'échappe).
  if (op === 'like' || op === 'ilike') return String(v).replaceAll('\\', '\\\\').replaceAll('*', '\\*');
  return String(v);
}

/**
 * Lit un fichier JSON servi par le site LUI-MÊME (serveur de test : sa connexion propre, js/os/serveur.js) : sans cache, sans redirection, sans identifiants. Rend le contenu, ou null si le fichier
 * est absent, illisible ou si le réseau est coupé (jamais une erreur : l'appelant dit « non réglée »). Seul fichier, avec actions-metier.js, à appeler le réseau (verrou : tests/supabase-acces.test.js).
 */
export async function lireJsonDuSite(adresse, { fetchImpl = (...a) => globalThis.fetch(...a) } = {}) {
  try {
    const rep = await fetchImpl(adresse, { cache: 'no-store', credentials: 'omit', redirect: 'error', headers: { Accept: 'application/json' } });
    return rep && rep.ok ? await rep.json() : null;
  } catch { return null; }
}

/** @param {{ lireConnexion: () => object, obtenirBadge: (forcer?: boolean) => Promise<{ jeton: string, claims?: object }>, fetchImpl?: Function, modeEmulateurs?: boolean }} dep */
export function creerClient({ lireConnexion, obtenirBadge, fetchImpl, modeEmulateurs = false }) {
  if (typeof lireConnexion !== 'function' || typeof obtenirBadge !== 'function') throw new Error('creerClient : lireConnexion et obtenirBadge sont obligatoires.');
  // Mode émulateurs : aucun appel réseau réel, sauf si un faux réseau est donné explicitement.
  const reseau = fetchImpl || (modeEmulateurs ? null : (...a) => globalThis.fetch(...a));

  function connexion() {
    const c = lireConnexion(); // lève « Connexion à la base non réglée »
    const base = adresseHttps(c && c.adresseBase, 'L’adresse de la base');
    if (!c.clePublique) throw new ErreurBase('Connexion à la base non réglée : la clé publique manque.', 'connexion');
    // Porte servie par réécriture d'un site (serveur de test) : l'adresse garde son préfixe `/base-porte` devant chaque chemin. Toute autre adresse : seule l'origine compte, comme avant.
    const racine = base.pathname.replace(/\/+$/, '') === PREFIXE_PORTE_SITE ? PREFIXE_PORTE_SITE : '';
    return { origine: base.origin, racine, cle: String(c.clePublique) };
  }

  /** Badge valide qui porte la mention d'accès ; sinon un rafraîchissement forcé, puis le message « Reconnecte-toi ». */
  async function badge() {
    let b = await obtenirBadge(false);
    // Le badge doit porter la mention d'accès ET le nom de l'espace de CETTE base : sinon la base répondrait 200 avec une liste vide.
    const bon = (x) => Boolean(x && x.jeton && x.claims && x.claims.role === 'authenticated' && lireConnexion().espace && x.claims.espace_base === lireConnexion().espace);
    if (!bon(b)) b = await obtenirBadge(true);
    if (!bon(b)) throw new ErreurBase(MESSAGE_RECONNEXION, 'reconnexion');
    return b.jeton;
  }

  /** Code d'un refus lu dans le corps de la réponse (ex. « archivage_deja_fait ») : jamais un texte libre ; null sinon. */
  const codeDuCorps = (c) => (c && typeof c === 'object' && typeof c.code === 'string' && /^[a-z][a-z0-9_]{1,59}$/.test(c.code) ? c.code : null);

  /** Un appel à la base. Renvoie { statut, corps, entetes }. 401/403 : « Reconnecte-toi ». */
  async function appel(methode, chemin, { requete, corps, entetes: en = {} } = {}) {
    const { origine, racine, cle } = connexion();
    if (!reseau) throw new ErreurBase(MESSAGE_MODE_TEST, 'mode_test');
    const jeton = await badge();
    const url = new URL(`${racine}${chemin}`, origine);
    if (url.origin !== origine) throw new ErreurBase('Chemin refusé.', 'refus');
    if (requete) for (const [k, v] of requete) url.searchParams.append(k, v);
    let rep;
    try {
      rep = await reseau(url.toString(), { method: methode, redirect: 'error', headers: { apikey: cle, Authorization: `Bearer ${jeton}`, Accept: 'application/json', ...(corps === undefined ? {} : { 'Content-Type': 'application/json' }), ...en }, ...(corps === undefined ? {} : { body: JSON.stringify(corps) }) });
    } catch { throw new ErreurBase('Connexion à la base impossible, réessaie.', 'reseau'); }
    if (rep.status === 401 || rep.status === 403) {
      // Message et code inchangés (« Reconnecte-toi », `reconnexion`) ; le code de la porte (ex. `lecture_refusee`, `acces_refuse`) est gardé à part, dans `codeServeur`
      // (PR A15-1 : seul un 403 `lecture_refusee` veut dire « porte plus ancienne, table pas encore ouverte »).
      let refus = null;
      try { refus = await rep.json(); } catch { refus = null; }
      const e = new ErreurBase(MESSAGE_RECONNEXION, 'reconnexion', rep.status);
      e.codeServeur = codeDuCorps(refus);
      e.messageServeur = typeof refus?.message === 'string' && refus.message ? refus.message.slice(0, 300) : null;
      throw e;
    }
    let contenu = null;
    try { contenu = await rep.json(); } catch { contenu = null; }
    if (!rep.ok) {
      const detail = contenu && typeof contenu === 'object' && typeof contenu.details === 'string' ? contenu.details : null;
      // Refus SQL de l'accès (HTTP 400, details « acces_base_refuse ») : même message que le badge périmé.
      if (detail === 'acces_base_refuse') throw new ErreurBase(MESSAGE_RECONNEXION, 'reconnexion', rep.status, detail);
      const e = new ErreurBase(messageBase(rep.status, contenu), 'refus', rep.status, detail);
      // Code du refus (ex. « archivage_deja_fait ») : lu par action() et par l'écran ; jamais un texte libre.
      e.codeServeur = codeDuCorps(contenu);
      // Message du refus (4xx seulement), gardé à part : action() le montre tel quel (la porte écrit ses messages elle-même, jamais le texte de la base).
      e.messageServeur = rep.status < 500 && contenu && typeof contenu === 'object' && typeof contenu.message === 'string' && contenu.message ? contenu.message.slice(0, 300) : null;
      throw e;
    }
    let total = null;
    try { const m = /\/(\d+)\s*$/.exec(rep.headers.get('Content-Range') || ''); total = m ? Number(m[1]) : null; } catch { total = null; }
    return { statut: rep.status, corps: contenu, total };
  }

  /** Lit une table ou une vue, page par page. Colonnes NOMMÉES (pas d'étoile). Renvoie { lignes, tronque, message } : `tronque` = vrai si le plafond de 20 pages est atteint (le message le dit). */
  async function lire(table, { colonnes, filtres = [], tri = [], tailleLot = TAILLE_PAGE, pagesMax = PAGES_MAX } = {}) {
    tailleLot = Math.min(TAILLE_PAGE, Math.max(1, Math.floor(Number(tailleLot)) || TAILLE_PAGE));
    verifierNom(table, 'La table');
    if (!Array.isArray(colonnes) || colonnes.length === 0) throw new ErreurBase('Il faut nommer les colonnes à lire.', 'refus');
    const cols = colonnes.map((c) => verifierNom(c, 'La colonne'));
    const requete = [['select', cols.join(',')]];
    for (const f of filtres) {
      const [col, op, val] = f;
      verifierNom(col, 'La colonne');
      if (val === undefined || (val === null && op !== 'is')) throw new ErreurBase(`Le filtre sur « ${col} » n’a pas de valeur : refusé.`, 'refus');
      if (!Object.hasOwn(OPERATEURS, op)) throw new ErreurBase(`Le filtre « ${String(op)} » est inconnu.`, 'refus');
      requete.push([col, `${OPERATEURS[op]}.${valeurFiltre(op, val)}`]);
    }
    // Tri : toujours stable (la dernière clé de tri sert à départager) ; la base le demande pour paginer sans doublon.
    const cles = tri.map((t) => (typeof t === 'string' ? { col: t, asc: true } : { col: t.col, asc: t.asc !== false }));
    if (cles.length) requete.push(['order', cles.map((t) => `${verifierNom(t.col, 'La colonne de tri')}.${t.asc ? 'asc' : 'desc'}`).join(',')]);
    const lignes = [];
    let pages = 0;
    let plein = false;
    let totalConnu = null; // total annoncé à la 1re page (seule page où on le demande) ; retenu pour décider d'arrêter les suivantes
    while (pages < pagesMax) {
      // Sans tri, deux pages pourraient se chevaucher ou laisser des trous : on refuse de lire une 2e page.
      if (pages >= 1 && cles.length === 0) throw new ErreurBase('Lecture sur plusieurs pages sans tri : refusée.', 'refus');
      const r = await appel('GET', `/rest/v1/${table}`, { entetes: pages === 0 ? { Prefer: 'count=exact' } : {}, requete: [...requete, ['limit', String(tailleLot)], ['offset', String(pages * tailleLot)]] });
      if (!Array.isArray(r.corps)) throw new ErreurBase('Réponse inattendue de la base.', 'reponse');
      lignes.push(...r.corps);
      pages += 1;
      // On s'arrête d'après le total annoncé (Content-Range) ; à défaut, d'après une page non pleine.
      // Le comptage n'est demandé qu'à la 1re page (perf, étape 2) : les pages suivantes reviennent sans total, on garde celui de la 1re ; un total reçu plus tard reste prioritaire.
      if (r.total !== null) totalConnu = r.total;
      const total = r.total ?? totalConnu;
      plein = total === null ? r.corps.length >= tailleLot : lignes.length < total && r.corps.length > 0;
      if (!plein) break;
    }
    const tronque = plein && pages >= pagesMax;
    return { lignes, tronque, message: tronque ? `Lecture limitée à ${pagesMax} pages de ${tailleLot} lignes : la liste est peut-être incomplète.` : '' };
  }

  /**
   * Plan C8 (044) : NOMBRE de lignes d'une table ou d'une vue, sans les lire (une ligne demandée, total annoncé par Content-Range). Lève une erreur si la base ne
   * donne pas de total (jamais un faux 0). `colonne` : une colonne nommée (la porte refuse l'étoile).
   */
  async function compter(table, colonne) {
    verifierNom(table, 'La table');
    verifierNom(colonne, 'La colonne');
    const r = await appel('GET', `/rest/v1/${table}`, { entetes: { Prefer: 'count=exact' }, requete: [['select', colonne], ['order', `${colonne}.asc`], ['limit', '1']] }); // tri donné, comme toute lecture
    if (!Array.isArray(r.corps) || !Number.isInteger(r.total) || r.total < 0) throw new ErreurBase('Réponse inattendue de la base : pas de nombre.', 'reponse');
    return r.total;
  }

  /** Appelle une fonction de la base (favoris, ticket…). `args` : objet nommé. */
  async function appeler(fonction, args = {}) {
    verifierNom(fonction, 'La fonction');
    const r = await appel('POST', `/rest/v1/rpc/${fonction}`, { corps: args });
    return r.corps;
  }

  /** Lien temporaire (par défaut 10 minutes) vers un PDF d'un dossier de la base. Renvoie une adresse https. */
  async function lienPdf(dossier, chemin, secondes = 600) {
    verifierNom(dossier, 'Le dossier');
    if (typeof chemin !== 'string' || !chemin || chemin.split('/').some((s) => s === '..' || s === '')) throw new ErreurBase('Chemin du fichier refusé.', 'refus');
    const { origine, racine } = connexion();
    const r = await appel('POST', `/storage/v1/object/sign/${dossier}/${chemin.split('/').map(encodeURIComponent).join('/')}`, { corps: { expiresIn: secondes } });
    const rel = r.corps && (r.corps.signedURL || r.corps.signedUrl);
    if (typeof rel !== 'string') throw new ErreurBase('Réponse inattendue de la base : pas de lien.', 'reponse');
    if (/^[a-z][a-z0-9+.-]*:|^\/\//i.test(rel)) throw new ErreurBase('Lien refusé : il ne vient pas de la base.', 'reponse');
    const url = new URL(`${racine}${rel.startsWith('/storage/') ? rel : `/storage/v1${rel.startsWith('/') ? '' : '/'}${rel}`}`, origine);
    if (url.origin !== origine) throw new ErreurBase('Lien refusé : il ne vient pas de la base.', 'reponse');
    return url.toString();
  }

  /**
   * Action prévue de la porte (PR A6) : POST /action/<nom>, avec le badge ; la porte reconnaît la personne et le « par où », jamais l'écran.
   * Seulement derrière une porte (base Cloud SQL) : refusée pour une base Supabase (la maison de Jérôme garde son service n8n).
   * Succès : la réponse doit être exactement `{ ok: true }`. Refus 4xx : le message de la porte (une phrase écrite côté serveur, carte fermée) et son code.
   */
  async function action(nom, corps = {}) {
    verifierNom(nom, 'L’action');
    if (estConnexionSupabase(lireConnexion())) throw new ErreurBase('Cette action ne passe pas par la porte pour cette base.', 'refus');
    let r;
    try {
      r = await appel('POST', `/action/${nom}`, { corps });
    } catch (e) {
      // Un 403 « geste réservé » n'est pas un badge périmé : liste fermée de codes dont le message de la porte est montré.
      const reserve = e instanceof ErreurBase && e.statut === 403 && REFUS_RESERVES.includes(e.codeServeur);
      if (!(e instanceof ErreurBase) || (e.code !== 'refus' && !reserve) || !e.messageServeur) throw e;
      const refus = new ErreurBase(e.messageServeur, 'refus', e.statut, e.detail);
      refus.codeServeur = e.codeServeur;
      throw refus;
    }
    if (!r.corps || typeof r.corps !== 'object' || r.corps.ok !== true) throw new ErreurBase('Réponse inattendue de la base : l’action n’est peut-être pas faite.', 'reponse');
    return r.corps;
  }

  /** Ticket à usage unique (60 s) pour UN appel à n8n : usage = validation | actions | suggestions | ajoutFacture. */
  async function demanderTicket(usage) {
    const t = await appeler('demander_ticket_n8n', { p_usage: usage });
    const ticket = typeof t === 'string' ? t : t && (t.ticket || t.demander_ticket_n8n);
    if (typeof ticket !== 'string' || !ticket) throw new ErreurBase('La base n’a pas donné de ticket.', 'reponse');
    return ticket;
  }

  /** Test de connexion : appelle lister_favoris_os, qui lève une erreur si l'accès n'est pas accordé (une lecture vide ne prouverait rien). */
  async function tester() {
    await appeler('lister_favoris_os', {});
    return { ok: true };
  }

  /** Vrai si la connexion est une base Supabase (adresse en .supabase.co) : certaines tables et colonnes récentes (019, 028…)
   *  n'y existent pas ; les écrans ne les demandent alors pas. Connexion non réglée : faux (la lecture échouera d'elle-même). */
  function estSupabase() {
    try { return estConnexionSupabase(lireConnexion()); } catch { return false; }
  }

  /** 062 : une clé STABLE de la base visée (adresse et espace), pour qu'un cache partagé par les écrans (noms courts) reconnaisse la même base quand chaque écran fabrique son propre client. Jamais de secret ; null si non réglée. */
  function cleBase() {
    try { const c = lireConnexion(); return `${c.adresseBase}|${c.espace ?? ''}`; } catch { return null; }
  }

  return { lire, compter, appeler, lienPdf, demanderTicket, tester, action, estSupabase, cleBase };
}

function messageBase(statut, corps) {
  const detail = corps && typeof corps === 'object' && typeof corps.message === 'string' ? ` (${corps.message})` : '';
  if (statut >= 500) return 'La base a un souci, réessaie dans un instant.';
  return `La base a refusé la demande${detail}.`;
}
