// Saisie des visites : créer un client, faire partir les envois (le réseau des visites reste dans donnees.js), et ce qui reste dans l'appareil.
// Dans l'appareil, rangé PAR COMPTE : le contexte de chaque visite commencée ici (localStorage, texte à moitié tapé compris) et les envois pas encore partis
// (IndexedDB : les photos sont trop lourdes pour localStorage). Si le navigateur refuse IndexedDB, les envois en attente vivent en mémoire.
import { donnees } from './donnees.js';
import { appelerCrmsql } from '../../os/crmsql-appel.js';
import { demandeEnvoi, estPasParti, estCoupure, cleContexte, idDeCle, instantane } from './saisie-logique.js';

/** Le type de fiche voulu (« Particulier » ou « Entreprise ») : son étiquette est lue, puis la fiche créée par la porte des fiches. */
export async function creerClient({ entreprise, nom, telephone, email, adresse, confirmer }) {
  const code = entreprise ? 'client_entreprise' : 'client_particulier';
  const { etiquettes } = await appelerCrmsql({ action: 'choix_avec_qui', texte: '', etiquette_code: code, limite: 1 });
  const etiquette = etiquettes?.find((e) => e.code === code);
  if (!etiquette) throw new Error('type de client introuvable');
  const facultatifs = Object.fromEntries(Object.entries({ telephone, email, adresse }).filter(([, v]) => v));
  const r = await appelerCrmsql({ action: entreprise ? 'creer_organisation' : 'creer_personne', nom, ...facultatifs, etiquettes: [etiquette.id], ...(confirmer ? { confirmer_doublon: true } : {}) });
  return { genre: entreprise ? 'organisation' : 'personne', id: r.id, nom: r.fiche?.nom ?? nom };
}

// ———————————————————— les visites commencées sur cet appareil

const memoire = new Map(); // la version la plus fraîche de cet onglet, même quand l'appareil refuse d'enregistrer
const contextesRefuses = new Set();

const abonnes = new Set();
/** `rappel({ type: 'parti' | 'reste' | 'non-garde', envoi, reponse })`. Rend la fonction qui retire l'écouteur. */
export function surEnvoi(rappel) {
  abonnes.add(rappel);
  return () => abonnes.delete(rappel);
}
const prevenir = (e) => { for (const f of [...abonnes]) f(e); };

export function lireContexte(email, visiteId) {
  const k = cleContexte(email, visiteId);
  if (!k) return null;
  if (memoire.has(k)) return memoire.get(k);
  try { const v = localStorage.getItem(k); if (v) return JSON.parse(v); } catch { /* stockage illisible */ }
  return null;
}
export function ecrireContexte(email, contexte) {
  const k = cleContexte(email, contexte.visite_id);
  if (!k) return;
  memoire.set(k, contexte);
  try { localStorage.setItem(k, JSON.stringify(contexte)); contextesRefuses.delete(k); } catch {
    contextesRefuses.add(k); // mémoire pleine ou fermée : gardé tant que la page reste ouverte, et l'écran le dit
    prevenir({ type: 'non-garde', envoi: { visite_id: contexte.visite_id } });
  }
}
export function oublierContexte(email, visiteId) {
  const k = cleContexte(email, visiteId);
  if (!k) return;
  memoire.delete(k);
  contextesRefuses.delete(k);
  try { localStorage.removeItem(k); } catch { /* rien */ }
}
export function listerContextes(email) {
  const ids = new Set();
  const garder = (k) => { const id = idDeCle(k, email); if (id) ids.add(id); };
  try { for (let i = 0; i < localStorage.length; i += 1) garder(localStorage.key(i)); } catch { /* rien */ }
  for (const k of memoire.keys()) garder(k);
  return [...ids].map((id) => lireContexte(email, id)).filter(Boolean);
}

/** L'appareil a-t-il refusé de garder quelque chose qui n'est pas encore en lieu sûr ? (pour une visite, ou pour le compte) */
export function stockageRefuse(email, visiteId = null) {
  if ([...attente.values()].some((e) => e.compte === email && e.nonGarde && (!visiteId || e.visite_id === visiteId))) return true;
  return visiteId ? contextesRefuses.has(cleContexte(email, visiteId)) : [...contextesRefuses].some((k) => idDeCle(k, email));
}

// ———————————————————— les envois en attente

const BASE = 'chevalier-os.visites';
const attente = new Map(); // element_id → envoi ; la copie de travail de la base de l'appareil
let ouverture = null;

function ouvrirBase() {
  ouverture ??= new Promise((ok) => {
    try {
      const r = indexedDB.open(BASE, 1);
      r.onupgradeneeded = () => r.result.createObjectStore('envois', { keyPath: 'element_id' });
      r.onsuccess = () => ok(r.result);
      r.onerror = () => ok(null);
    } catch { ok(null); }
  }).then(async (db) => {
    if (!db) return null;
    const lus = await new Promise((ok) => {
      const r = db.transaction('envois').objectStore('envois').getAll();
      r.onsuccess = () => ok(r.result);
      r.onerror = () => ok([]);
    });
    for (const e of lus) if (!attente.has(e.element_id)) attente.set(e.element_id, e);
    return db;
  });
  return ouverture;
}

/** Vrai si c'est écrit dans l'appareil ; faux s'il refuse (mémoire pleine, navigation privée) : l'envoi reste alors en mémoire. */
async function ecrireBase(geste) {
  const db = await ouvrirBase();
  if (!db) return false;
  return new Promise((ok) => {
    try {
      const t = db.transaction('envois', 'readwrite');
      geste(t.objectStore('envois'));
      t.oncomplete = () => ok(true);
      t.onerror = () => ok(false);
      t.onabort = () => ok(false);
    } catch { ok(false); }
  });
}

export async function enAttente(email, visiteId = null) {
  await ouvrirBase();
  return [...attente.values()].filter((e) => e.compte === email && (!visiteId || e.visite_id === visiteId)).sort((a, b) => a.cree - b.cree);
}

export async function abandonner(elementId) {
  attente.delete(elementId);
  await ecrireBase((s) => s.delete(elementId));
}

/** `element` : { genre, texte | photo | latitude + longitude } ; `contexte` : sa visite. Gardé dans l'appareil AVANT de partir ; un refus de l'appareil est signalé. */
export function mettreEnAttente(email, contexte, element) {
  const envoi = { ...element, element_id: element.element_id ?? crypto.randomUUID(), visite_id: contexte.visite_id, contexte: instantane(contexte), compte: email, cree: Date.now(), le: new Date().toISOString() };
  attente.set(envoi.element_id, envoi);
  void ecrireBase((s) => s.put(envoi)).then((ecrit) => {
    if (ecrit || !attente.has(envoi.element_id)) return;
    envoi.nonGarde = true;
    prevenir({ type: 'non-garde', envoi });
  });
  return envoi;
}

let tournee = null;
let encore = false;

/** Fait partir ce qui attend, un par un et dans l'ordre. Sur une panne on s'arrête (l'ordre est gardé) ; un refus est noté et les suivants partent. */
export function faireSuivre(email) {
  if (tournee) { encore = true; return tournee; }
  tournee = (async () => {
    do {
      encore = false;
      for (const envoi of await enAttente(email)) {
        const contexte = lireContexte(email, envoi.visite_id) ?? envoi.contexte;
        if (!contexte || !attente.has(envoi.element_id)) continue; // sans client connu : montré sur la page « Visites »
        envoi.pasParti = false;
        envoi.refus = null;
        prevenir({ type: 'reste', envoi });
        let reponse;
        try { reponse = await donnees.envoyer(demandeEnvoi(contexte, envoi)); } catch (e) {
          envoi.pasParti = true;
          envoi.refus = estPasParti(e) ? null : e.message;
          const coupure = estCoupure(e, navigator.onLine);
          envoi.abandonnable = !coupure;
          prevenir({ type: 'reste', envoi });
          if (coupure) break;
          continue;
        }
        await abandonner(envoi.element_id);
        const apres = { ...(lireContexte(email, envoi.visite_id) ?? contexte), numero: reponse.numero ?? contexte.numero, neuve: false };
        // Tout est parti et rien n'est à moitié tapé : la base a tout, le nom du client ne reste pas dans l'appareil.
        if (!apres.texte?.trim() && !(await enAttente(email, envoi.visite_id)).length) oublierContexte(email, envoi.visite_id);
        else ecrireContexte(email, apres);
        prevenir({ type: 'parti', envoi, reponse });
      }
    } while (encore);
  })().finally(() => { tournee = null; });
  return tournee;
}
