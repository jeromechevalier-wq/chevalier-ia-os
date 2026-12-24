// PERF1 · P5 (16/12/2026) : la page d'une facture, vite. Trois choses, sans changer AUCUN code d'affichage (la page appelle les mêmes fonctions, qui reçoivent les mêmes lignes) :
//  1. la « réserve de lectures » : les lignes déjà connues (réponse de l'action `page_facture` de la porte, ou instantané d'une visite d'avant) sont rangées par facture ; la page
//     les lit par `clientAvecReserve` sans réseau et sans passer par la file de 3 lectures. Chaque entrée sert UNE fois, puis la lecture repart au réseau comme avant ; une
//     entrée non servie expire au bout de 30 s. Toute écriture vide la réserve (signal `surEcritureFaite` de js/os/supabase.js, SEULEMENT lui) ;
//  2. l'instantané : les lectures notées au premier affichage (`enregistrerLectures`) sont gardées dans la mémoire du module (memoire.js) ; au retour sur la facture, elles sont
//     redéposées dans la réserve : la page s'affiche tout de suite, puis elle est relue en arrière-plan (par l'action si elle existe, sinon par le plan, lectures d'avant) ;
//  3. le chargement ne dépend plus de l'écran : UN chargement par facture (une promesse partagée), mené au bout même si l'écran est quitté ; son résultat est rangé dans la mémoire.
// Repli partout : porte sans l'action (404, retenu jusqu'au rechargement), panne, délai de 5 s dépassé (réponse tardive jetée), essai à blanc, base Supabase : la page lit comme avant.
// Aucun texte n'est affiché ici. Pas d'import de l'écran : le fichier se teste par node (tests/supabase-acces.test.js, partie P5).
import { cleDeLecture, surEcritureFaite, ErreurBase } from '../../os/supabase.js';
import { cleInstantane, memesDonnees } from '../achatscommun/instantanes.js';
import { memoireFactures } from './memoire.js';
import { jouerPlan, etapeSuivante, optionsDe, ACTION_PAGE_FACTURE } from './lectures-page.js';

/** Délai de l'appel unique côté écran : une réponse arrivée après est jetée (la page a déjà lu par le repli). */
export const DELAI_PAGE_FACTURE_MS = 5000;
/** Durée de vie d'une entrée de la réserve qui n'a pas été servie. */
export const DUREE_RESERVE_MS = 30_000;
/** Au plus ce nombre de lectures notées pour un instantané. */
export const ENREGISTREMENT_MAX = 200;

const reglages = { maintenant: () => Date.now(), permis: null, memoire: memoireFactures, delai: DELAI_PAGE_FACTURE_MS };
/** Tests : remplace l'horloge, la règle « action permise » (sinon js/os/acces-base.js, chargé à la demande), la mémoire ou le délai. Rend les réglages d'avant. */
export function reglerPageRapide(r = {}) { const avant = { ...reglages }; Object.assign(reglages, r); return avant; }

/** Retire une clé d'une Map (écrit ainsi : le verrou du module refuse toute méthode « delete » appelée, réservée aux écritures de la base). */
const oter = (m, k) => Map.prototype.delete.call(m, k);

let epoqueEcritures = 0;
/** Génération d'arrêt : augmente à chaque arrêt du module (déconnexion, changement d'espace) ; un chargement de fond parti avant ne range ni ne dépose plus rien. */
let generationArret = 0;
const reserves = new Map(); // clé d'instantané → Map(clé de lecture → [{ lignes, expire }])
const enregistreurs = new Map(); // clé d'instantané → enregistreur courant
const chargements = new Map(); // clé d'instantané → { promesse }
const sansAction = new Set(); // bases dont la porte n'a pas l'action (404)
surEcritureFaite(() => { epoqueEcritures += 1; reserves.clear(); });

/** Oublie tout (tests, arrêt du module). */
export function oublierPageRapide() {
  for (const rec of enregistreurs.values()) rec.actif = false;
  generationArret += 1;
  reserves.clear(); enregistreurs.clear(); chargements.clear(); sansAction.clear();
}

const cleBaseDe = (client) => { try { return typeof client?.cleBase === 'function' ? client.cleBase() ?? '' : ''; } catch { return ''; } };
/** La clé d'une facture : celle de son instantané (base visée + « facture/<id> »). */
export const cleFacture = (client, factureId) => (factureId ? cleInstantane(client, `facture/${factureId}`) : null);

// ---------------------------------------------------------------- la réserve
/** Range `lectures` ([{ table, options, lignes }]) dans la réserve de la facture `cle` : REMPLACE tout ce qu'elle contenait. Une entrée mal formée est ignorée. Rend le nombre rangé. */
export function deposer(cle, lectures) {
  if (!cle) return 0;
  const m = new Map();
  const expire = reglages.maintenant() + DUREE_RESERVE_MS;
  let n = 0;
  for (const l of Array.isArray(lectures) ? lectures : []) {
    if (!l || typeof l.table !== 'string' || !l.options || typeof l.options !== 'object' || !(Array.isArray(l.lignes) || (l.erreur && typeof l.erreur === 'object'))) continue;
    let k;
    try { k = cleDeLecture(l.table, l.options); } catch { continue; }
    if (!m.has(k)) m.set(k, []);
    m.get(k).push(Array.isArray(l.lignes) ? { lignes: l.lignes, expire } : { erreur: l.erreur, expire });
    n += 1;
  }
  if (n) reserves.set(cle, m); else oter(reserves, cle);
  return n;
}
/** Jette la réserve d'une facture (relecture de la facture après une écriture). */
export function jeterReserve(cle) { oter(reserves, cle); }
/** Nombre d'entrées encore servables dans la réserve de cette facture. */
export function tailleReserve(cle) {
  const m = reserves.get(cle);
  if (!m) return 0;
  const t = reglages.maintenant();
  let n = 0;
  for (const liste of m.values()) n += liste.filter((e) => e.expire > t).length;
  return n;
}
function prendre(cle, k) {
  const m = reserves.get(cle);
  const liste = m?.get(k);
  if (!liste) return null;
  const t = reglages.maintenant();
  while (liste.length && liste[0].expire <= t) liste.shift();
  const e = liste.shift() ?? null;
  if (!liste.length) oter(m, k);
  if (!m.size) oter(reserves, cle);
  return e;
}

// ---------------------------------------------------------------- l'enregistrement (l'instantané)
/** Le portrait d'un refus définitif (400, 403, 404, sauf une demande de reconnexion), ou null. */
function erreurDefinitive(e) {
  if (!(e instanceof Error) || ![400, 403, 404].includes(e.statut) || e.code === 'reconnexion') return null;
  return { message: String(e.message ?? ''), code: e.code ?? null, statut: e.statut, detail: e.detail ?? null, codeServeur: e.codeServeur ?? null };
}
/** Le même refus, refabriqué (une erreur neuve à chaque fois). */
const rendreErreur = (f) => Object.assign(new ErreurBase(f.message, f.code, f.statut, f.detail), f.codeServeur ? { codeServeur: f.codeServeur } : {});
function noter(rec, table, options, lignes, erreur = null) {
  if (!rec?.actif) return;
  const l = erreur ? { table, options: structuredClone(options), erreur } : { table, options: structuredClone(options), lignes: structuredClone(lignes) };
  // Après l'affichage (ranger) : une lecture refaite REMPLACE celle de même clé (l'instantané ne grossit pas à chaque relecture d'un bloc).
  if (rec.apresAjout) {
    let k = null;
    try { k = cleDeLecture(table, options); } catch { k = null; }
    const i = k === null ? -1 : rec.lectures.findIndex((x) => { try { return cleDeLecture(x.table, x.options) === k; } catch { return false; } });
    if (i >= 0) { rec.lectures[i] = l; try { rec.apresAjout(); } catch { /* rien */ } return; }
  }
  if (rec.lectures.length >= ENREGISTREMENT_MAX) return;
  rec.lectures.push(l);
  try { rec.apresAjout?.(); } catch { /* rien */ }
}
/** Commence à noter les lectures RÉUSSIES de cette facture (par `clientAvecReserve`) : `{ arreter() → lectures, lectures() }`. Un nouvel enregistrement remplace le précédent. */
export function enregistrerLectures(cle) {
  const avant = enregistreurs.get(cle);
  if (avant) avant.actif = false;
  const rec = { actif: true, lectures: [], apresAjout: null };
  enregistreurs.set(cle, rec);
  return {
    rec,
    lectures: () => rec.lectures,
    arreter() { rec.actif = false; if (enregistreurs.get(cle) === rec) oter(enregistreurs, cle); return rec.lectures; },
  };
}

/**
 * Le client de la page : le même que `client`, sauf `lire`, qui regarde d'abord la réserve de cette facture (clé = `cleDeLecture`, qui refuse ce que `lire` refuse, AVANT de
 * regarder). Trouvée : une COPIE `{ lignes, tronque: false, message: '' }`, sans réseau ; sinon la vraie lecture. Les lectures réussies sont notées pour l'instantané.
 */
export function clientAvecReserve(client, cle) {
  if (!client || !cle) return client;
  return {
    ...client,
    async lire(table, options = {}) {
      const k = cleDeLecture(table, options);
      const rec = enregistreurs.get(cle);
      const e = prendre(cle, k);
      if (e?.erreur) { noter(rec, table, options, null, e.erreur); throw rendreErreur(e.erreur); }
      if (e) {
        const r = { lignes: structuredClone(e.lignes), tronque: false, message: '' };
        noter(rec, table, options, r.lignes);
        return r;
      }
      let r;
      try { r = await client.lire(table, options); } catch (err) {
        // Un refus DÉFINITIF (vue absente, colonne inconnue, lecture refusée : 400, 403, 404) est noté pour l'instantané, et rejoué tel quel au retour (la page montre
        // la même chose, « – ⓘ » compris, sans attendre le réseau). Une panne passagère (réseau, 500, reconnexion) n'est jamais notée.
        const f = erreurDefinitive(err);
        if (f) noter(rec, table, options, null, f);
        throw err;
      }
      if (r && !r.tronque && Array.isArray(r.lignes)) noter(rec, table, options, r.lignes);
      return r;
    },
  };
}

// ---------------------------------------------------------------- l'appel unique
async function permise() {
  if (typeof reglages.permis === 'function') return reglages.permis() === true;
  try { return (await import('../../os/acces-base.js')).pageFacturePermis() === true; } catch { return false; }
}

/** L'action `page_facture` : ses lectures, ou null (non permise, base Supabase, porte sans l'action, panne, délai). N'en dépose rien. */
async function appelerAction(client, factureId) {
  if (!client || !factureId || typeof client.action !== 'function') return null;
  if (!(await permise())) return null;
  const base = cleBaseDe(client);
  if (sansAction.has(base)) return null;
  if (typeof client.estSupabase === 'function' && client.estSupabase()) return null;
  let minuteur;
  try {
    const delai = new Promise((_, ko) => { minuteur = setTimeout(() => ko(Object.assign(new Error('délai dépassé'), { code: 'delai' })), reglages.delai); });
    const r = await Promise.race([client.action(ACTION_PAGE_FACTURE, { facture_id: String(factureId) }), delai]);
    return Array.isArray(r?.lectures) ? r.lectures : null;
  } catch (e) {
    // Porte sans l'action (404 `action_inconnue`) : retenu pour cette base jusqu'au rechargement. Toute autre erreur (panne, délai, essai à blanc) : redemandée à la facture suivante.
    if (e?.statut === 404 && e?.codeServeur === 'action_inconnue') sansAction.add(base);
    return null;
  } finally { clearTimeout(minuteur); }
}

/**
 * Appelle l'action et dépose ses lectures dans la réserve de cette facture. Rend les lectures, ou null (repli : rien n'est déposé, la page lit comme avant, sans message).
 * Une écriture annoncée pendant l'appel : rien n'est déposé (jamais un état d'avant l'écriture).
 */
export async function prechauffer(client, factureId) {
  const cle = cleFacture(client, factureId);
  if (!cle) return null;
  const epoque = epoqueEcritures;
  const lectures = await appelerAction(client, factureId);
  if (!lectures || epoque !== epoqueEcritures) return null;
  deposer(cle, lectures);
  return lectures;
}

/** La clé de la lecture de la facture elle-même (premier descripteur du plan) : sans elle, une réponse ne vaut rien. */
const cleLectureFacture = (factureId) => { const d = etapeSuivante(factureId, new Map())[0]; return cleDeLecture(d.table, optionsDe(d)); };
const porteLaFacture = (lectures, factureId) => {
  const k = cleLectureFacture(factureId);
  return lectures.some((l) => { try { return cleDeLecture(l.table, l.options) === k; } catch { return false; } });
};

/** Un client qui sert d'abord les lectures données (réponse de l'action), sinon `client.lire`. */
function clientDepuis(lectures, client) {
  const m = new Map();
  for (const l of lectures ?? []) { try { const k = cleDeLecture(l.table, l.options); if (!m.has(k) && Array.isArray(l.lignes)) m.set(k, l.lignes); } catch { /* lecture illisible : ignorée */ } }
  return { lire: (table, options) => { let k = null; try { k = cleDeLecture(table, options); } catch { k = null; } return k !== null && m.has(k) ? Promise.resolve({ lignes: structuredClone(m.get(k)), tronque: false, message: '' }) : client.lire(table, options); } };
}

/**
 * Les lectures de la page, sans réserve : le plan joué sur la réponse de l'action (`deja`, ou demandée ici) quand elle porte la facture ; ce que l'action n'a pas rendu (lecture
 * refusée par la base) part comme avant par `client.lire` (dans la file de 3). Un refus définitif est noté (le retour le rejoue). null si la facture n'a pas pu être lue.
 */
async function lireToutSansReserve(client, factureId, continuer, deja = null) {
  const parAction = deja ?? await appelerAction(client, factureId);
  const source = parAction && porteLaFacture(parAction, factureId) ? clientDepuis(parAction, client) : client;
  let coupe = false;
  const j = await jouerPlan(source, factureId, { continuer: () => { const c = continuer(); if (!c) coupe = true; return c; }, refus: erreurDefinitive });
  return j.facture === 'echec' ? null : { lectures: j.lectures, coupe };
}

/**
 * UN chargement par facture (promesse partagée tant qu'il tourne), mené au bout même si l'écran est quitté. `fond` : son résultat est rangé dans la mémoire du module (avec
 * l'époque notée au départ : une écriture pendant le chargement, rien n'est rangé) ; sinon l'écran range lui-même ce qu'il a lu. `fond` : le plan joué sur
 * `deja` (réponse de l'action déjà reçue) ou sur l'action, complété par les lectures d'avant (file de 3) ; sinon l'action seule (déposée aussi dans la réserve). `continuer()` faux : aucun tour de plus ne part et rien n'est rangé (sous-onglet fermé). Rend les lectures ou null ; ne lève jamais.
 */
export function chargerFacture(client, factureId, { fond = false, continuer = () => true, deja = null } = {}) {
  const cle = cleFacture(client, factureId);
  if (!cle) return Promise.resolve(null);
  const e0 = epoqueEcritures;
  const g0 = generationArret;
  // Une entrée d'une autre époque (une écriture depuis son départ) n'est jamais partagée : un chargement neuf part.
  const enCours = chargements.get(cle);
  if (enCours && enCours.epoque === e0) return enCours.promesse;
  const memoire = reglages.memoire;
  const epoque = memoire.epoque();
  const entree = { promesse: null, epoque: e0 };
  entree.promesse = (async () => {
    try {
      let r = null;
      if (fond) r = await lireToutSansReserve(client, factureId, continuer, deja);
      else { const l = await prechauffer(client, factureId); return l ?? null; } // l'écran lit lui-même la page : c'est lui qui range l'instantané (ranger), ou arreter() qui le complète
      if (!r || r.coupe || !continuer() || e0 !== epoqueEcritures || g0 !== generationArret) return null;
      memoire.garder(cle, { lectures: r.lectures }, { epoque });
      return r.lectures;
    } catch { return null; } finally { if (chargements.get(cle) === entree) oter(chargements, cle); }
  })();
  chargements.set(cle, entree);
  return entree.promesse;
}
/** Un chargement est-il en cours pour cette facture ? (tests) */
export const chargementEnCours = (client, factureId) => chargements.has(cleFacture(client, factureId));

/** Vrai si les lectures communes aux deux listes portent les mêmes lignes (la facture doit être dans les deux). Une lecture absente d'un côté n'est pas comparée. */
export function memesLectures(a, b, factureId) {
  const index = (liste) => {
    const m = new Map();
    for (const l of liste ?? []) {
      if (!Array.isArray(l?.lignes) && !l?.erreur) continue;
      let k;
      try { k = cleDeLecture(l.table, l.options); } catch { continue; }
      if (!m.has(k)) m.set(k, Array.isArray(l.lignes) ? { lignes: l.lignes } : { erreur: l.erreur });
    }
    return m;
  };
  // Une clé en erreur d'un côté et avec des lignes de l'autre : « différent ». Deux erreurs : comparées par leur statut et leur code.
  const memes = (x, y) => (x.lignes && y.lignes ? memesDonnees(x.lignes, y.lignes)
    : x.erreur && y.erreur ? x.erreur.statut === y.erreur.statut && x.erreur.code === y.erreur.code : false);
  const ia = index(a);
  const ib = index(b);
  const kf = cleLectureFacture(factureId);
  if (!ia.has(kf) || !ib.has(kf) || !ia.get(kf).lignes || !ib.get(kf).lignes) return false;
  for (const [k, v] of ia) if (ib.has(k) && !memes(v, ib.get(k))) return false;
  return true;
}

// ---------------------------------------------------------------- la colle de la page Examiner
/**
 * Ce que la page d'UNE facture utilise (examiner.js). `clientBase()` : le client de la base ; `sousOuvert()` : faux quand le sous-onglet de la facture a été fermé (la croix annule
 * la suite) ; `peutRedessiner()` : faux pendant une écriture ou une saisie ; `redessiner()` : relecture silencieuse de la page (charger(true)) ; `enEchec()` : la relecture
 * d'arrière-plan a échoué (la page garde ce qu'elle montre, avec l'avis qui existe déjà).
 */
export function creerPageRapide(factureId, { clientBase, sousOuvert = () => true, peutRedessiner = () => true, redessiner = () => {}, enEchec = () => {} } = {}) {
  const memoire = () => reglages.memoire;
  const cle = () => { try { return cleFacture(clientBase(), factureId); } catch { return null; } };
  let vivant = true;
  let commencee = false;
  let finie = false;
  let immediat = false;
  let rec = null;
  let epoqueLecture;
  let cleDepart = null;
  let reponse = null; // la réponse de l'action pour la lecture en cours, et l'époque des écritures où elle a été demandée
  let generationDepart = generationArret;

  /** Après un retour immédiat : relit en silence ; identique, rien ; différent, range (saisie en cours) ou dépose et redessine ; en échec, l'avis d'une relecture ratée. */
  async function relireEnFond() {
    const c = clientBase();
    const k = cleFacture(c, factureId);
    if (!k) return;
    const ep = memoire().epoque();
    const e0 = epoqueEcritures;
    const g0 = generationArret;
    let r = null;
    try { r = await lireToutSansReserve(c, factureId, () => vivant); } catch { r = null; }
    // Une écriture (ou un arrêt du module) pendant la relecture : rien n'est comparé, déposé, rangé ni redessiné (jamais un état d'avant l'écriture).
    if (e0 !== epoqueEcritures || g0 !== generationArret) return;
    if (!vivant || r?.coupe) return;
    if (!r) { enEchec(); return; }
    const avant = memoire().retrouver(k)?.valeur?.lectures;
    if (avant && memesLectures(avant, r.lectures, factureId)) return;
    if (!peutRedessiner()) { memoire().garder(k, { lectures: r.lectures }, { epoque: ep }); return; }
    deposer(k, r.lectures);
    redessiner();
  }

  return {
    /** Le client de la page, enveloppé de la réserve de cette facture. */
    client(c) { return clientAvecReserve(c, cleFacture(c, factureId)); },
    /** Un instantané existe : il est déposé dans la réserve (la page s'affiche sans attendre le réseau). Rend vrai alors. */
    retourImmediat() {
      const k = cle();
      const inst = k ? memoire().retrouver(k) : null;
      const lectures = inst?.valeur?.lectures;
      if (!Array.isArray(lectures) || !lectures.length || !deposer(k, lectures)) return false;
      immediat = true;
      return true;
    },
    /** Au début de chaque lecture de la page : un nouvel enregistrement ; réserve vide, le chargement partagé de la facture (l'action) est attendu, puis déposé. */
    async avantLecture() {
      commencee = true;
      finie = false;
      reponse = null;
      const c = clientBase();
      const k = cleFacture(c, factureId);
      if (!k) return;
      rec?.arreter();
      rec = enregistrerLectures(k);
      cleDepart = k;
      generationDepart = generationArret;
      epoqueLecture = memoire().epoque();
      if (tailleReserve(k)) return;
      const epoque = epoqueEcritures;
      const l = await chargerFacture(c, factureId, { continuer: sousOuvert });
      if (l && epoque === epoqueEcritures) reponse = { lectures: l, epoque };
      if (l && vivant && epoque === epoqueEcritures && generationDepart === generationArret && !tailleReserve(k)) deposer(k, l);
    },
    /** Des réponses attendent dans la réserve de cette facture : ses lectures ne coûtent aucun réseau. */
    servie() { const k = cle(); return Boolean(k && tailleReserve(k)); },
    /** Relecture de la facture après une écriture (boucle `ecrit`) : la réserve de ce chargement est jetée avant la 2e lecture. */
    jeter() { const k = cle(); if (k) jeterReserve(k); },
    /** La page est affichée : ses lectures deviennent l'instantané (et celles qui arrivent encore, contrôle du prix, historique, étape Chantiers, s'y ajoutent). */
    ranger() {
      finie = true;
      const k = cle();
      const r = rec?.rec;
      // La base ou l'espace a changé depuis le départ de la lecture (déconnexion, autre espace) : rien n'est rangé.
      if (!k || !r || k !== cleDepart || generationDepart !== generationArret) return;
      const ep = epoqueLecture;
      const g = generationDepart;
      const garder = () => { if (r.actif && r.lectures.length && g === generationArret) memoire().garder(k, { lectures: [...r.lectures] }, { epoque: ep }); };
      r.apresAjout = garder;
      garder();
      if (immediat) { immediat = false; void relireEnFond(); }
    },
    /** L'écran est détruit : si sa lecture n'était pas finie, le chargement de la facture continue en fond (sauf sous-onglet fermé). */
    arreter() {
      vivant = false;
      rec?.arreter(); // l'enregistreur est retiré (plus aucune lecture de cet écran n'est notée) : jamais d'enregistreurs qui s'accumulent
      if (!commencee || finie) return;
      let c;
      try { c = clientBase(); } catch { return; }
      const k = cleFacture(c, factureId);
      if (!k || k !== cleDepart) return;
      const g = generationDepart;
      setTimeout(() => {
        if (!sousOuvert() || g !== generationArret) return;
        // L'action a déjà répondu, mais la page n'était pas encore affichée : sa réponse sert, elle n'est pas redemandée (sauf une écriture depuis : elle serait périmée).
        const dejaRecue = () => (reponse && reponse.epoque === epoqueEcritures ? reponse.lectures : null);
        const enCours = chargements.get(k)?.promesse ?? Promise.resolve(null);
        // La réponse de l'action (si elle est arrivée) est complétée par le plan (lectures refusées par la base) : l'instantané est celui que la page aurait rangé.
        void enCours.then((l) => {
          if (sousOuvert() && g === generationArret && !memoire().retrouver(k)) void chargerFacture(c, factureId, { fond: true, continuer: sousOuvert, deja: l ?? dejaRecue() });
        });
      }, 0);
    },
  };
}
