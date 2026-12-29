// Couche d'accès à la base de l'espace : LE SEUL fichier (avec actions-metier.js) du dossier js/ qui parle au réseau (verrou : tests/supabase-acces.test.js).
// Quatre gestes seulement : lire une table ou une vue, appeler une fonction de la base, demander un lien temporaire vers un PDF, et lancer une ACTION prévue
// (PR A6, 28/11/2026 : route POST /action/<nom> de la porte, base Cloud SQL seulement ; la personne et le « par où » sont posés par le serveur, jamais par l'écran).
// Tout vient de l'extérieur (injection) : lireConnexion() donne l'adresse, la clé publique et l'espace ; obtenirBadge(forcer) donne le badge Firebase ;
// fetchImpl remplace le réseau dans les tests. Aucune adresse n'est écrite ici.
import { estConnexionSupabase, PREFIXE_PORTE_SITE } from './base-reglages.js';

/** Plafond de lecture : 20 pages de 1 000 lignes. Au-delà, on le DIT (jamais une liste coupée en silence). */
export const TAILLE_PAGE = 1000;
export const PAGES_MAX = 20;

/**
 * PERF1 · P4 (15/12/2026) : au plus 3 lectures (GET) en vol en même temps, comme les 3 connexions par instance de la porte (`CONNEXIONS_MAX`, côté serveur) :
 * une rafale de 20 lectures à l'ouverture d'un onglet faisait attendre la porte jusqu'à son refus (503 à 8 s). Les lectures en trop attendent leur tour ICI, dans le
 * navigateur. La file est posée au niveau du MODULE (et non du client : `clientBase()` fabrique un client neuf à chaque appel), une file par réseau.
 * Jamais pour les POST (actions, fonctions, tickets, liens de PDF) : ils partent tout de suite.
 */
export const LECTURES_SIMULTANEES_MAX = 3;
/** Une lecture qui ne répond pas est ANNULÉE au bout de ce délai : elle échoue (« reseau ») pour tous ceux qui l'attendaient, rend sa place et n'est plus partagée
 *  (un « Réessayer » relance une vraie demande) : une panne de réseau ne fige jamais l'écran, et il n'y a jamais plus de 3 lectures en vol. */
export const DELAI_PLACE_LECTURE_MS = 20000;

export const MESSAGE_RECONNEXION = 'Reconnecte-toi : ton accès à la base n’est pas à jour. Déconnecte-toi puis reconnecte-toi ; si cela ne suffit pas, ton compte n’a pas encore reçu l’accès.';
export const MESSAGE_MODE_TEST = 'Mode test : aucun appel réseau réel.';

/** Les refus 403 d'une action qui disent « réservé » (et non « reconnecte-toi »). `alias_reserve` (PR AL, 15/12/2026) : les autres noms du client, titulaire seul. */
export const REFUS_RESERVES = Object.freeze(['moteur_lecture_reserve', 'alias_reserve', 'mode_rentabilite_reserve', 'personnes_reservees']); // 220 : les personnes des heures ; 187 : le mode de la rentabilité, administrateur seul
/**
 * Lecture IA (PR R-C2, 16/12/2026) : les actions `ecarts_*` et `erreurs_*` sont contrôlées par le serveur à chaque appel (titulaire seul, sauf `ecarts_changer_cause`
 * qui reste ouverte aux membres de l'espace) ; quand le serveur les refuse en 403 (`voie_refusee`, `profil_insuffisant`), l'écran dit « réservé », jamais « badge
 * périmé ». Seulement pour CES actions : ailleurs, ces codes gardent leur sens d'avant.
 */
export const REFUS_RESERVES_PAR_ACTION = Object.freeze([
  Object.freeze({ prefixes: Object.freeze(['ecarts_', 'erreurs_']), codes: Object.freeze(['voie_refusee', 'profil_insuffisant']) }),
  // Échéances : module éteint pour ce compte, accès en lecture seule, geste réservé à une personne (ouvert à tous les utilisateurs de l'espace).
  Object.freeze({ prefixes: Object.freeze(['echeances_']), codes: Object.freeze(['module_eteint', 'lecture_seule', 'personne_obligatoire']) }),
]);
/** Ce refus 403 de l'action `nom` dit-il « réservé » ? */
export const refusReserve = (nom, code) => REFUS_RESERVES.includes(code)
  || REFUS_RESERVES_PAR_ACTION.some((r) => r.codes.includes(code) && r.prefixes.some((p) => String(nom).startsWith(p)));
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

/**
 * PERF1 · P5 : la clé d'une lecture `lire(table, options)`, avec EXACTEMENT les normalisations et les refus de `lire` (noms vérifiés, filtres mis au format de la base, tri mis
 * en forme, `tailleLot` borné, `pagesMax`) : deux lectures de même clé fabriquent la même adresse. Sert à la réserve de lectures de la page d'une facture
 * (js/modules/achatsfactures/page-rapide.js) : une lecture refusée par `lire` l'est ici aussi, avant de regarder la réserve. Ne parle pas au réseau.
 */
export function cleDeLecture(table, { colonnes, filtres = [], tri = [], tailleLot = TAILLE_PAGE, pagesMax = PAGES_MAX } = {}) {
  const lot = Math.min(TAILLE_PAGE, Math.max(1, Math.floor(Number(tailleLot)) || TAILLE_PAGE));
  verifierNom(table, 'La table');
  if (!Array.isArray(colonnes) || colonnes.length === 0) throw new ErreurBase('Il faut nommer les colonnes à lire.', 'refus');
  const requete = [['select', colonnes.map((c) => verifierNom(c, 'La colonne')).join(',')]];
  for (const f of filtres) {
    const [col, op, val] = f;
    verifierNom(col, 'La colonne');
    if (val === undefined || (val === null && op !== 'is')) throw new ErreurBase(`Le filtre sur « ${col} » n’a pas de valeur : refusé.`, 'refus');
    if (!Object.hasOwn(OPERATEURS, op)) throw new ErreurBase(`Le filtre « ${String(op)} » est inconnu.`, 'refus');
    requete.push([col, `${OPERATEURS[op]}.${valeurFiltre(op, val)}`]);
  }
  const cles = tri.map((t) => (typeof t === 'string' ? { col: t, asc: true } : { col: t.col, asc: t.asc !== false }));
  if (cles.length) requete.push(['order', cles.map((t) => `${verifierNom(t.col, 'La colonne de tri')}.${t.asc ? 'asc' : 'desc'}`).join(',')]);
  return JSON.stringify([table, requete, lot, pagesMax]);
}

// ---------------------------------------------------------------- file des lectures et lectures identiques (PERF1 · P4)
/** Files par réseau : `null` (le réseau du navigateur) ou la fonction donnée (tests, faux réseau des émulateurs). */
const files = new Map();
const numerosReseau = new WeakMap();
let prochainNumeroReseau = 1;
/** Lectures identiques en vol : clé → { promesse, partagee }. */
const enVol = new Map();
/**
 * Génération des écritures : augmentée au DÉBUT et à la FIN de chaque écriture (POST, ou geste enveloppé par `pendantUneEcriture`). Elle fait partie de la clé d'une
 * lecture : une lecture partie avant (ou pendant) une écriture n'est donc jamais rendue à une lecture demandée après elle (`relireJusquaVoir` relit vraiment).
 */
let generationEcritures = 0;

/**
 * PERF1 · P1 : les POST qui ne sont PAS des écritures (fonctions de lecture, préférences d’affichage de la personne, demande de ticket, liens de PDF, actions de lecture de la porte, demandes d'« état ») :
 * ils ne vident pas les instantanés des écrans. En cas de doute, un POST compte comme une écriture (l'écran relit : jamais d'état périmé montré pour rien).
 */
const RPC_DE_LECTURE = new Set(['lister_preferences_personnes', 'lister_favoris_os', 'liste_unites', 'demander_ticket_n8n',
  // C3-2a (097) : ce que touche un changement d'unité d'un article interne (fonction stable, lue à chaque ouverture de la fiche : elle ne doit pas vider les instantanés).
  'unite_reference_impact',
  // 195 : le rapport des achats par catégorie (fonction stable, lecture seule), et 203 : les factures de sa ligne jaune.
  'rapport_categories_achat', 'rapport_categories_factures',
  // 189 : « la base sait-elle faire compter une saisie sans PDF ? » (fonction stable, lue à chaque « + Facture »).
  'facture_meme_a_trancher',
  // 187 : le mode de la rentabilité (fonction stable, lecture seule, lue à chaque ouverture des Réglages).
  'rentabilite_mode',
  // Préférences d'affichage de la personne (colonnes, vues) : elles ne changent aucune donnée lue par les écrans.
  'enregistrer_preference_personne', 'retirer_preference_personne']);
// Relecture Fable (PR 1158) : sur la porte, seulement les deux lectures connues (la recherche des achats ; la demande d'« état », sur les deux actions qui en ont une).
// PERF1 · P2 : `compteurs_menu` (les chiffres du menu, lecture seule) : relu chaque minute, il ne doit pas vider les instantanés des écrans.
// PERF1 · P5 : `page_facture` (toutes les lectures de la page d'une facture, lecture seule) : chaque ouverture d'une facture ne doit pas vider les instantanés ni la réserve.
// H2 (18/12/2026) : `historique_achats` (l'écran « Historique » des Achats, lecture seule) : même règle. PR 12d-2 : `achats_reperes_lot_etat` (l'état de la section temporaire « Outils », lecture seule) : même règle.
// A2a (25/12/2026) : `recalculer_controles` (demandée à chaque ouverture de la liste des Factures) n'écrit que le statut RANGÉ des contrôles, qu'aucun écran ne lit tant que
// l'interrupteur `controles_factures_source` est sur « ecran » : comptée comme une écriture, chaque ouverture viderait les instantanés de tous les écrans.
// À REVOIR le jour où un écran lira le statut rangé.
// 209 : les lectures de « Envoyer les achats » (l'état du lot est relu en boucle pendant un envoi).
const ENVOIS_DE_LECTURE = new Set(['envois_lire', 'envois_recapitulatif', 'envois_etat', 'envois_historique']);
const ACTION_DE_LECTURE = (nom, corps) => ENVOIS_DE_LECTURE.has(nom) || nom === 'recalculer_controles' || nom === 'rechercher_achats' || nom === 'compteurs_menu' || nom === 'page_facture' || nom === 'historique_achats' || nom === 'comptage_interrupteur' || nom === 'achats_reperes_lot_etat' || nom === 'personnes_lues_facture' || nom === 'personnes_lues_retenues' || nom === 'courriel_etat' || nom === 'courriel_suivi'   // courriel_etat (27/12/2026) : l'état de la boîte d'envoi des e-mails, une lecture ; courriel_suivi (E5) : quels contacts viennent d'un e-mail parti, une lecture
  || (nom === 'suggestions_articles' && corps?.etape === 'etat') || (nom === 'achats_lancer_lecture_courrier' && corps?.etat === true);
export function estEcriture(chemin, corps) {
  const c = String(chemin).split('?')[0];
  if (c.startsWith('/storage/v1/object/sign/')) return false;
  const rpc = /^\/rest\/v1\/rpc\/([a-z0-9_]+)$/.exec(c);
  if (rpc) return !RPC_DE_LECTURE.has(rpc[1]);
  const action = /^\/action\/([a-z0-9_]+)$/.exec(c);
  if (action) return !ACTION_DE_LECTURE(action[1], corps && typeof corps === 'object' ? corps : null);
  return true;
}

function cleReseau(fetchImpl) {
  if (typeof fetchImpl !== 'function') return 'navigateur';
  if (!numerosReseau.has(fetchImpl)) numerosReseau.set(fetchImpl, prochainNumeroReseau++);
  return `r${numerosReseau.get(fetchImpl)}`;
}

function fileDe(cle) {
  if (!files.has(cle)) files.set(cle, { enCours: 0, attente: [] });
  return files.get(cle);
}

/** Lance `tache` quand une place est libre (au plus LECTURES_SIMULTANEES_MAX en vol dans cette file). L'attente compte dans les délais des appelants (compteurs du menu : 10 s). */
function dansLaFile(cle, tache) {
  const file = fileDe(cle);
  return new Promise((ok, ko) => {
    file.attente.push({ tache, ok, ko });
    servir(file);
  });
}

function servir(file) {
  while (file.enCours < LECTURES_SIMULTANEES_MAX && file.attente.length) {
    const { tache, ok, ko } = file.attente.shift();
    file.enCours += 1;
    let rendue = false;
    let minuteur = null;
    const rendre = () => {
      if (rendue) return;
      rendue = true;
      if (minuteur !== null) clearTimeout(minuteur);
      file.enCours -= 1;
      servir(file);
    };
    const annulation = typeof AbortController === 'function' ? new AbortController() : null;
    minuteur = setTimeout(() => {
      // Lecture muette : annulée (le réseau du navigateur l'abandonne), rendue en échec à tous, place libérée. Une réponse qui arriverait après est ignorée.
      try { annulation?.abort(); } catch { /* rien */ }
      ko(new ErreurBase('La base ne répond pas, réessaie.', 'reseau'));
      rendre();
    }, DELAI_PLACE_LECTURE_MS);
    Promise.resolve().then(() => tache(annulation?.signal ?? null)).then(ok, ko).finally(rendre);
  }
}

/**
 * Une lecture : jointe à une lecture IDENTIQUE déjà en vol (même réseau, même adresse, mêmes en-têtes, même badge, même génération d'écritures), sinon mise dans la file.
 * Chaque appelant reçoit sa propre copie du résultat quand la lecture est partagée (un écran qui modifie ses lignes ne touche pas celles d'un autre).
 */
async function lectureCommune(cleFile, cleLecture, tache) {
  const cle = `${cleFile}|${generationEcritures}|${cleLecture}`;
  let entree = enVol.get(cle);
  if (entree) entree.partagee = true;
  else {
    entree = { partagee: false, promesse: null };
    entree.promesse = dansLaFile(cleFile, tache).finally(() => { if (enVol.get(cle) === entree) enVol.delete(cle); });
    enVol.set(cle, entree);
  }
  const r = await entree.promesse;
  return entree.partagee ? structuredClone(r) : r;
}

/**
 * Enveloppe un geste qui ÉCRIT sans passer par un POST de ce fichier (les appels à n8n de actions-metier.js) : la génération des écritures change avant et après,
 * pour que les lectures parties avant ne soient jamais réutilisées après lui.
 */
export function pendantUneEcriture(geste) {
  return async (...args) => {
    generationEcritures += 1;
    try { return await geste(...args); } finally { generationEcritures += 1; annoncerEcriture(); }
  };
}

/**
 * PERF1 · P1 : signal « une écriture vient de se terminer » (réussie ou non : une écriture en échec a pu écrire une partie). Les mémoires des écrans des Achats
 * (js/modules/achatscommun/instantanes.js) s'y abonnent et oublient leurs instantanés : un écran rouvert après une écriture relit ses données au lieu de montrer l'ancien état.
 * Aucune donnée n'y passe. Un écouteur en panne n'empêche pas les autres.
 */
const ecouteursEcriture = new Set();
function annoncerEcriture() {
  for (const f of [...ecouteursEcriture]) { try { f(); } catch { /* un écouteur en panne n'empêche pas les autres */ } }
}
/** S'abonne au signal des écritures ; rend la fonction pour se désabonner. */
export function surEcritureFaite(f) {
  if (typeof f !== 'function') return () => {};
  ecouteursEcriture.add(f);
  return () => { ecouteursEcriture.delete(f); };
}

/** État de la file (tests et repères de performance) : lectures en vol et en attente, toutes files confondues. */
export function etatLectures() {
  let enCours = 0;
  let enAttente = 0;
  for (const f of files.values()) { enCours += f.enCours; enAttente += f.attente.length; }
  return { enCours, enAttente, identiquesEnVol: enVol.size };
}

/**
 * Le CONTENU (Blob) d'un fichier derrière un lien signé court rendu par une de nos fonctions (PDF d'une visite), pour l'enregistrer sous un nom choisi. https seulement,
 * sans redirection, sans badge ni clé : le lien suffit.
 */
export async function lireLienSigne(lien, reseau = (...a) => globalThis.fetch(...a)) {
  const adresse = adresseHttps(lien, 'Le lien').toString();
  let rep;
  try { rep = await reseau(adresse, { method: 'GET', redirect: 'error' }); } catch { throw new ErreurBase('Connexion à la base impossible, réessaie.', 'reseau'); }
  if (!rep.ok) throw new ErreurBase('Le fichier n’a pas pu être lu.', 'refus', rep.status);
  return rep.blob();
}

/** @param {{ lireConnexion: () => object, obtenirBadge: (forcer?: boolean) => Promise<{ jeton: string, claims?: object }>, fetchImpl?: Function, modeEmulateurs?: boolean }} dep */
export function creerClient({ lireConnexion, obtenirBadge, fetchImpl, modeEmulateurs = false }) {
  if (typeof lireConnexion !== 'function' || typeof obtenirBadge !== 'function') throw new Error('creerClient : lireConnexion et obtenirBadge sont obligatoires.');
  // Mode émulateurs : aucun appel réseau réel, sauf si un faux réseau est donné explicitement.
  const reseau = fetchImpl || (modeEmulateurs ? null : (...a) => globalThis.fetch(...a));
  const cleFile = cleReseau(fetchImpl);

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
  /** D2b (19/12/2026) : un refus de doublon de nom (409 `doublon_nom` / `siren_en_double`) porte `details.fiche_existante` = { genre, id } (jamais un nom) : l'écran propose « Utiliser celle-ci ». Forme contrôlée, sinon null. */
  const ficheExistanteDuCorps = (c) => {
    const f = c && typeof c === 'object' && c.details && typeof c.details === 'object' ? c.details.fiche_existante : null;
    return f && typeof f === 'object' && typeof f.id === 'string' && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(f.id) && (f.genre === 'personne' || f.genre === 'organisation') ? { genre: f.genre, id: f.id } : null;
  };

  /** Un appel à la base. Renvoie { statut, corps, entetes }. 401/403 : « Reconnecte-toi ». */
  async function appel(methode, chemin, { requete, corps, entetes: en = {} } = {}) {
    const { origine, racine, cle } = connexion();
    if (!reseau) throw new ErreurBase(MESSAGE_MODE_TEST, 'mode_test');
    const jeton = await badge();
    const url = new URL(`${racine}${chemin}`, origine);
    if (url.origin !== origine) throw new ErreurBase('Chemin refusé.', 'refus');
    if (requete) for (const [k, v] of requete) url.searchParams.append(k, v);
    const envoyer = (signal = null) => envoi(methode, url, cle, jeton, corps, en, signal);
    // Lecture : file de 3 et lectures identiques partagées. Écriture : tout de suite, et la génération change avant et après (une lecture d'avant n'est plus réutilisée).
    if (methode === 'GET' && corps === undefined) return lectureCommune(cleFile, JSON.stringify([url.toString(), cle, jeton, en]), envoyer);
    // Les favoris (23/12/2026) se lisent sur presque tous les écrans des Achats, par un POST qui n'écrit rien : il ne sépare pas deux lectures identiques en vol (sinon elles partent deux fois).
    if (chemin === '/rest/v1/rpc/lister_favoris_os') return envoyer();
    generationEcritures += 1;
    try { return await envoyer(); } finally { generationEcritures += 1; if (estEcriture(chemin, corps)) annoncerEcriture(); }
  }

  /** L'envoi lui-même et la lecture de la réponse (une lecture garde sa place dans la file jusqu'à la réponse lue). */
  async function envoi(methode, url, cle, jeton, corps, en, signal) {
    let rep;
    try {
      rep = await reseau(url.toString(), { method: methode, redirect: 'error', headers: { apikey: cle, Authorization: `Bearer ${jeton}`, Accept: 'application/json', ...(corps === undefined ? {} : { 'Content-Type': 'application/json' }), ...en }, ...(corps === undefined ? {} : { body: JSON.stringify(corps) }), ...(signal ? { signal } : {}) });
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
      e.ficheExistante = ficheExistanteDuCorps(contenu);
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
    let totalConnu = null; // total annoncé (1re page d'une base Supabase, dernière page permise) ; retenu pour décider d'arrêter les suivantes
    while (pages < pagesMax) {
      // Sans tri, deux pages pourraient se chevaucher ou laisser des trous : on refuse de lire une 2e page. Derrière la porte (sans comptage, PERF1 · P4),
      // une lecture SANS tri dont la 1re page est pleine finit donc en erreur : toute lecture qui peut dépasser une page doit donner un tri.
      if (pages >= 1 && cles.length === 0) throw new ErreurBase('Lecture sur plusieurs pages sans tri : refusée.', 'refus');
      // PERF1 · P4 : le comptage (`count=exact`) fait lancer la vue DEUX fois par la porte (lecture puis comptage). Il ne sert qu'à savoir s'il reste des pages :
      // derrière la porte, une page rend jusqu'à 1 000 lignes (le plafond de la porte, LIMITE_MAX, est celui de TAILLE_PAGE), donc « page non pleine = fin » suffit.
      // Il n'est gardé que (1) à la 1re page d'une base Supabase, dont le plafond par page est réglé chez elle (il pourrait être plus petit : sans total, une liste
      // serait coupée en silence), et (2) à la DERNIÈRE page permise d'une lecture de plusieurs pages, pour dire « liste complète » plutôt que « peut-être incomplète »
      // quand elle tombe pile sur le plafond (cas rare : 20 pages pleines).
      const compte = (pages === 0 && estSupabase()) || (pages > 0 && pages === pagesMax - 1);
      const r = await appel('GET', `/rest/v1/${table}`, { entetes: compte ? { Prefer: 'count=exact' } : {}, requete: [...requete, ['limit', String(tailleLot)], ['offset', String(pages * tailleLot)]] });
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
   * Le CONTENU d'un fichier d'un dossier de la base (Blob), pour l'enregistrer sous un nom choisi : la base sert les PDF « en ligne » et depuis une autre adresse que le site, le navigateur
   * ignorerait donc le nom demandé sur un simple lien. UN seul lien signé, demandé ici et jamais gardé ; le lien suffit (ni badge ni clé dans la demande du fichier).
   */
  async function lireFichier(dossier, chemin, secondes = 600) {
    const url = await lienPdf(dossier, chemin, secondes);
    let rep;
    try { rep = await reseau(url, { method: 'GET', redirect: 'error' }); } catch { throw new ErreurBase('Connexion à la base impossible, réessaie.', 'reseau'); }
    if (!rep.ok) {
      let refus = null;
      try { refus = await rep.json(); } catch { refus = null; }
      throw new ErreurBase(rep.status < 500 && typeof refus?.message === 'string' && refus.message ? refus.message.slice(0, 300) : messageBase(rep.status, null), 'refus', rep.status);
    }
    try { return await rep.blob(); } catch { throw new ErreurBase('Connexion à la base impossible, réessaie.', 'reseau'); }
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
      const reserve = e instanceof ErreurBase && e.statut === 403 && refusReserve(nom, e.codeServeur);
      if (!(e instanceof ErreurBase) || (e.code !== 'refus' && !reserve) || !e.messageServeur) throw e;
      const refus = new ErreurBase(e.messageServeur, 'refus', e.statut, e.detail);
      refus.codeServeur = e.codeServeur;
      refus.ficheExistante = e.ficheExistante ?? null;
      throw refus;
    }
    if (!r.corps || typeof r.corps !== 'object' || r.corps.ok !== true) throw new ErreurBase('Réponse inattendue de la base : l’action n’est peut-être pas faite.', 'reponse');
    return r.corps;
  }

  /** Ticket à usage unique (60 s) pour UN appel à n8n : usage = validation | actions | suggestions. */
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

  return { lire, compter, appeler, lienPdf, lireFichier, demanderTicket, tester, action, estSupabase, cleBase };
}

function messageBase(statut, corps) {
  const detail = corps && typeof corps === 'object' && typeof corps.message === 'string' ? ` (${corps.message})` : '';
  if (statut >= 500) return 'La base a un souci, réessaie dans un instant.';
  return `La base a refusé la demande${detail}.`;
}
