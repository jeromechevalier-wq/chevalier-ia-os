// Pastilles « à valider » des modules (22/10/2026) : un petit magasin de nombres, un par module. La coque y écrit ce que l'écoute du module annonce ;
// le menu et la barre d'onglets le lisent. Aucun module n'est nommé ici : le registre (js/os/registre.js, champ `badge`) dit qui a une pastille.
const valeurs = new Map();
const abonnes = new Set();

/** Nombre actuel d'un module (0 s'il n'a rien annoncé). */
export const badgeDe = (idModule) => valeurs.get(idModule) ?? 0;

/** Un nombre entier positif ou 0 ; tout le reste (texte, négatif, NaN) vaut 0. */
export const nombreValide = (n) => (Number.isFinite(n) && n > 0 ? Math.floor(n) : 0);

export function definirBadge(idModule, nombre) {
  const n = nombreValide(nombre);
  if (badgeDe(idModule) === n) return;
  if (n === 0) valeurs.delete(idModule); else valeurs.set(idModule, n);
  for (const f of [...abonnes]) { try { f(idModule, n); } catch (e) { console.warn(e); } }
}

/** Remet tous les nombres à 0 (déconnexion, changement d'espace). */
export function reinitialiserBadges() {
  for (const id of [...valeurs.keys()]) definirBadge(id, 0);
}

/** Appelle `rappel(idModule, nombre)` à chaque changement. Renvoie la fonction qui arrête. */
export function surBadge(rappel) {
  abonnes.add(rappel);
  return () => abonnes.delete(rappel);
}

/** Texte de la pastille : 1 à 9, puis « 9+ ». */
export const texteBadge = (n) => (n > 9 ? '9+' : String(n));

/** Phrase pour les lecteurs d'écran : « 3 à valider ». */
export const phraseBadge = (n, texte) => `${n} ${texte}`;

// ---------------------------------------------------------------- compteurs du menu par métiers (A21, 30/11/2026)
// Une entrée du menu « Achats » rangé par métiers (registre.js, GROUPES_MENU achats, `rubriques`) peut porter un compteur : { cle, couleur }. Contrairement à la pastille
// « à valider », un compteur a TROIS états : inconnu (null : pendant la lecture ou après une erreur, rien n'est montré, jamais un faux 0), 0 (coche verte ✓), n > 0 (le nombre).
// La coque lit chaque compteur une fois après le premier affichage du menu (API du module : `lireCompteurMenu(cle)`) ; un écran qui vient de lire ses données
// (ou qui change le nombre par un geste) l'annonce ici avec `annoncerCompteur`, sans nouvelle lecture.
const compteurs = new Map();
const abonnesCompteurs = new Set();

/** Nombre entier >= 0, ou null (inconnu). Tout ce qui n'est pas un entier >= 0 est inconnu. */
export const compteurValide = (n) => (Number.isInteger(n) && n >= 0 ? n : null);

/** Valeur actuelle d'un compteur : un entier >= 0, ou null s'il est inconnu. */
export const compteurDe = (cle) => (compteurs.has(cle) ? compteurs.get(cle) : null);

/** Annonce la valeur d'un compteur (null = inconnu). Les abonnés (le menu) sont prévenus seulement si elle change. */
export function annoncerCompteur(cle, nombre) {
  const n = compteurValide(nombre);
  if (compteurDe(cle) === n) return;
  oublierSiDepasse(cle, n);
  if (n === null) compteurs.delete(cle); else compteurs.set(cle, n);
  for (const f of [...abonnesCompteurs]) { try { f(cle, n); } catch (e) { console.warn(e); } }
}

/** Appelle `rappel(cle, nombre)` à chaque changement d'un compteur. Renvoie la fonction qui arrête. */
export function surCompteur(rappel) {
  abonnesCompteurs.add(rappel);
  return () => abonnesCompteurs.delete(rappel);
}

/** Texte du compteur : le nombre entier (le dessin validé montre « 53 », « 97 » : pas de « 9+ »), « ✓ » à 0, rien s'il est inconnu. */
/** Texte visible d'un compteur : rien (inconnu), « ✓ » (0) ou le nombre, avec les mots du dessin validé (« IA 94 », « 3 nouvelles » ; `avant`, `apres` et `apresUn` au singulier). */
export const texteCompteur = (n, { avant = '', apres = '', apresUn = apres } = {}) => {
  if (n === null) return '';
  if (n === 0) return '✓';
  return [avant, String(n), n === 1 ? apresUn : apres].filter(Boolean).join(' ');
};

/** Délai d'une lecture de compteur du menu : au-delà, le compteur reste inconnu (rien n'est montré). */
export const DELAI_COMPTEUR_MENU = 10000;

/** `lire()` (promesse), ou null au bout de `ms` millisecondes. */
export async function avecDelai(lire, ms) {
  let minuteur;
  const trop = new Promise((r) => { minuteur = setTimeout(() => r(null), ms); });
  try { return await Promise.race([lire(), trop]); } finally { clearTimeout(minuteur); }
}

// ---------------------------------------------------------------- compteurs relus pendant que la page reste ouverte (08/12/2026)
export const INTERVALLE_COMPTEURS_MS = 60_000;

/**
 * Relit les compteurs suivis toutes les minutes quand l'onglet est visible, et au retour sur l'onglet ; rien quand il est caché (aucun minuteur ne tourne).
 * `lectures` : [[cle, () => Promise<nombre>]]. Une lecture en échec ou trop lente garde le nombre affiché ; un nombre annoncé par un écran pendant la lecture
 * l'emporte sur la réponse (plus ancienne). Renvoie la fonction qui arrête tout.
 */
export function suivreCompteurs(lectures, { doc = document, intervalle = INTERVALLE_COMPTEURS_MS, poser = (f, ms) => setInterval(f, ms), retirer = (m) => clearInterval(m), delai = DELAI_COMPTEUR_MENU } = {}) {
  let minuteur = null;
  let vivant = true;
  const enCours = new Set();
  const relire = () => {
    for (const [cle, lire] of lectures) {
      if (enCours.has(cle)) continue;
      enCours.add(cle);
      const avant = compteurDe(cle);
      avecDelai(lire, delai)
        .then((n) => { if (vivant && compteurValide(n) !== null && compteurDe(cle) === avant) annoncerCompteur(cle, n); })
        .catch(() => {}) // silencieux : le nombre affiché reste
        .finally(() => enCours.delete(cle));
    }
  };
  const stopper = () => { if (minuteur !== null) retirer(minuteur); minuteur = null; };
  const lancer = () => { if (minuteur === null) minuteur = poser(relire, intervalle); };
  const surVisibilite = () => {
    if (doc.visibilityState === 'hidden') { stopper(); return; }
    relire();
    lancer();
  };
  if (!lectures.length) return () => {};
  doc.addEventListener('visibilitychange', surVisibilite);
  if (doc.visibilityState !== 'hidden') lancer();
  return () => { vivant = false; stopper(); doc.removeEventListener('visibilitychange', surVisibilite); };
}

// Les chiffres du menu en UN appel (PERF1 · P2, 16/12/2026) : l'écran demande tous ses compteurs à la porte (action de lecture `compteurs_menu`, functions/src/base/compteurs-menu.js),
// au lieu de lire chaque module un par un (une douzaine de lectures au montage du menu). Le serveur compte avec les MÊMES fichiers que l'écran (décision de Jérôme du 16/12/2026).
//  - Garde de 60 s : une réponse reste servie 60 s (par base) au menu et à la bulle de l'accueil « village » ; une demande déjà en vol est partagée. Le relevé de chaque minute
//    (COMPTEURS_SUIVIS) demande du neuf (`neuf`), mais partage une demande neuve encore en vol. Une erreur n'est jamais gardée. `oublierCompteursServeur` vide tout (arrêt de la coque).
//  - Repli : porte sans cette action (404 : serveur pas encore publié, porte de test) ou base Supabase : `{ disponible: false }` ; l'appelant lit alors comme avant, module par module.
//    L'absence est retenue pour la base (jusqu'au rechargement de la page), pour ne pas redemander une action inconnue à chaque montage.
//  - Toute autre erreur (panne, délai) : levée ; le menu n'affiche rien (pastille vide, jamais un faux 0) et ne relance PAS les anciennes lectures (pas de double charge sur une base en difficulté).
// Logé dans badges.js (le magasin des pastilles) pour ne pas ajouter de fichier au démarrage. La couche d'accès est chargée à la demande (ce fichier se teste par node avec un faux client, sans Firebase).
// Le chiffre annoncé par un écran ouvert (badges.js, annoncerCompteur) reste prioritaire : c'est la coque (shell.js) qui ne pose un chiffre du serveur que si rien n'a changé pendant la lecture.

export const ACTION_COMPTEURS_MENU = 'compteurs_menu';
export const GARDE_COMPTEURS_MS = 60_000;

export const DELAI_COMPTEURS_SERVEUR = 20000; // l'appel unique compte les cinq à la suite : le délai de la bulle du village (20 s), pas celui d'une seule lecture (10 s)

let memoire = null; // { base, cles: Set, promesse, fin (0 = en vol), valeurs (réponse reçue) }

/** Un écran annonce un chiffre différent de la réponse gardée (geste sur une facture…) : la réponse gardée est périmée, la prochaine lecture redemande (menu et bulle restent d'accord). */
function oublierSiDepasse(cle, n) {
  const v = memoire?.valeurs;
  if (v && Object.hasOwn(v, cle) && v[cle] !== n) memoire = null;
}
const sansAction = new Set(); // bases dont la porte n'a pas l'action (404) ou base Supabase

/** Oublie la réponse gardée (et, avec `tout`, les bases sans l'action) : arrêt de la coque, tests. */
export function oublierCompteursServeur({ tout = false } = {}) {
  memoire = null;
  if (tout) sansAction.clear();
}

const cleDe = (client) => { try { return typeof client?.cleBase === 'function' ? client.cleBase() : null; } catch { return null; } };
const couvre = (entree, cles) => cles.every((c) => entree.cles.has(c));

/**
 * Les compteurs `cles` lus par la porte, en un appel : { disponible: true, compteurs: { <cle>: n | null } } (une clé absente de la réponse = null : module non actif),
 * ou { disponible: false } si l'action n'existe pas pour cette base (repli). Lève toute autre erreur.
 * `neuf` : ignore une réponse déjà reçue (le relevé de chaque minute), mais partage une demande en vol qui couvre les mêmes clés. `client` et `maintenant` : tests.
 */
export async function lireCompteursServeur(cles, { neuf = false, client = null, maintenant = Date.now } = {}) {
  const voulues = [...new Set(cles)];
  if (!voulues.length) return { disponible: true, compteurs: {} };
  let c = client;
  if (!c) {
    const a = await import('./acces-base.js');
    if (!a.compteursServeurPermis()) return { disponible: false }; // tests d'avant (mode émulateurs, faux réseau sans l'action)
    await a.connexionPrete();
    c = a.clientBase();
  }
  const base = cleDe(c) ?? '';
  if (sansAction.has(base)) return { disponible: false };
  if (typeof c.estSupabase === 'function' && c.estSupabase()) { sansAction.add(base); return { disponible: false }; }
  const m = memoire;
  if (m && m.base === base && couvre(m, voulues) && (m.fin === 0 || (!neuf && maintenant() - m.fin < GARDE_COMPTEURS_MS))) return m.promesse;
  const entree = { base, cles: new Set(voulues), fin: 0, promesse: null };
  entree.promesse = (async () => {
    try {
      const r = await c.action(ACTION_COMPTEURS_MENU, { cles: voulues });
      const recus = r?.compteurs && typeof r.compteurs === 'object' && !Array.isArray(r.compteurs) ? r.compteurs : {};
      return { disponible: true, compteurs: Object.fromEntries(voulues.map((k) => [k, compteurValide(recus[k])])) };
    } catch (e) {
      if (e?.statut === 404) { sansAction.add(base); return { disponible: false }; }
      throw e;
    }
  })();
  memoire = entree;
  entree.promesse.then((r) => { if (r.disponible === false && memoire === entree) memoire = null; else { entree.valeurs = r.compteurs; entree.fin = maintenant(); } }, () => { if (memoire === entree) memoire = null; });
  return entree.promesse;
}

/**
 * Une promesse par compteur (entier >= 0, ou null) : UN appel à la porte pour toutes les clés (limité à `delaiServeur`, 20 s) ; en repli, la lecture d'avant du module (`lireModule(cle)`),
 * chacune limitée à `delai`.
 * Erreur ou délai dépassé de l'appel unique : null partout (rien n'est montré), sans relancer les anciennes lectures. Ne lève jamais.
 */
export function promessesCompteurs(cles, { lireModule = null, neuf = false, delai = DELAI_COMPTEUR_MENU, delaiServeur = DELAI_COMPTEURS_SERVEUR, lire = lireCompteursServeur } = {}) {
  const serveur = avecDelai(() => lire(cles, { neuf }), delaiServeur).catch((e) => { console.warn('compteurs du menu illisibles', e?.code ?? e?.message); return null; });
  return Object.fromEntries([...new Set(cles)].map((cle) => [cle, serveur.then(async (r) => {
    if (r?.disponible === false) {
      if (typeof lireModule !== 'function') return null;
      try { return compteurValide(await avecDelai(() => lireModule(cle), delai)); } catch (e) { console.warn('compteur du menu illisible', cle, e?.code ?? e?.message); return null; }
    }
    return compteurValide(r?.compteurs?.[cle]);
  })]));
}

// Deux autres petits magasins entre la coque et les modules (L6), réunis ici pour ne pas ajouter de fichier au démarrage (plafond : tests/chargement-ecrans.test.js).

// Entrées du menu qu'un module montre ou cache selon son état (L6, 25/12/2026 ; registre.js, champ `selonModule`) : la coque ne sait pas pourquoi. Le module répond à
// `lireVisibiliteMenu(cle)` (index.js) et annonce ici tout changement. Tant que la réponse n'est pas connue, l'entrée reste cachée.
const abonnesMenu = new Set();
export function annoncerVisibiliteMenu(cle, visible) { for (const f of abonnesMenu) f(cle, visible === true); }
export function surVisibiliteMenu(f) { abonnesMenu.add(f); return () => abonnesMenu.delete(f); }
// Espace relié à un logiciel de chantier, tel qu'un écran ou le menu l'a appris : « + Nouveau » cache alors « Chantier », comme l'ancien bouton. Tant qu'on ne sait pas : l'entrée reste (au clic, la phrase).
let relie = false;
export function noterModeRelie(v) {
  if (relie === (v === true)) return;
  relie = v === true;
  annoncerVisibiliteMenu('chantier-relie', relie); // la coque refait la liste de « + Nouveau »
}
export const modeRelieConnu = () => relie;
// Espace relié OÙ l'on peut créer un chantier chez le logiciel (dit par le serveur) : « + Nouveau » → « Chantier » revient.
let creationTiers = false;
export function noterCreationTiers(v) {
  if (creationTiers === (v === true)) return;
  creationTiers = v === true;
  annoncerVisibiliteMenu('chantier-relie', relie);
}
export const creationTiersConnue = () => creationTiers;

// Les modules montés par la coque (L6, 25/12/2026) : une seule réponse à « le module voisin est-il là ? », pour les écrans (achatscommun/module-voisin.js) et pour les onglets
// (postes-coque.js). La coque l'écrit à son montage. Tant qu'elle n'a rien écrit (tests de logique), tout est considéré monté.
let montes = null;
export const noterModulesMontes = (ids) => { montes = ids ? new Set(ids) : null; };
export const modulesMontes = (ids) => montes === null || ids.every((id) => montes.has(id));
