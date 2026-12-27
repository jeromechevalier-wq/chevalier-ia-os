// Saisie des visites : créer un client, faire partir les envois (le réseau des visites reste dans donnees.js), et ce qui reste dans l'appareil.
// Dans l'appareil, rangé PAR COMPTE : le contexte de chaque visite commencée ici (localStorage, texte à moitié tapé compris) et les envois pas encore partis
// (IndexedDB : les photos sont trop lourdes pour localStorage). Si le navigateur refuse IndexedDB, les envois en attente vivent en mémoire.
import { donnees } from './donnees.js';
import { appelerCrmsql } from '../../os/crmsql-appel.js';
import { demandeEnvoi, estPasParti } from './saisie-logique.js';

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

const PREFIXE = 'chevalier-os.visites.saisie.';
const memoire = new Map();
const cle = (email, id) => `${PREFIXE}${email}.${id}`;

export function lireContexte(email, visiteId) {
  const k = cle(email, visiteId);
  try { const v = localStorage.getItem(k); if (v) return JSON.parse(v); } catch { /* stockage illisible */ }
  return memoire.get(k) ?? null;
}
export function ecrireContexte(email, contexte) {
  const k = cle(email, contexte.visite_id);
  memoire.set(k, contexte);
  try { localStorage.setItem(k, JSON.stringify(contexte)); } catch { /* mémoire pleine ou fermée : gardé tant que la page reste ouverte */ }
}
export function oublierContexte(email, visiteId) {
  const k = cle(email, visiteId);
  memoire.delete(k);
  try { localStorage.removeItem(k); } catch { /* rien */ }
}
export function listerContextes(email) {
  const ids = new Set();
  const debut = cle(email, '');
  try { for (let i = 0; i < localStorage.length; i += 1) { const k = localStorage.key(i); if (k.startsWith(debut)) ids.add(k.slice(debut.length)); } } catch { /* rien */ }
  for (const k of memoire.keys()) if (k.startsWith(debut)) ids.add(k.slice(debut.length));
  return [...ids].map((id) => lireContexte(email, id)).filter(Boolean);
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

async function ecrireBase(geste) {
  const db = await ouvrirBase();
  if (!db) return;
  await new Promise((ok) => {
    try {
      const t = db.transaction('envois', 'readwrite');
      geste(t.objectStore('envois'));
      t.oncomplete = ok;
      t.onerror = ok;
      t.onabort = ok; // plus de place dans l'appareil : l'envoi reste en mémoire
    } catch { ok(); }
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

/** `element` : { genre, texte | photo | latitude + longitude }. Gardé dans l'appareil AVANT de partir. */
export function mettreEnAttente(email, visiteId, element) {
  const envoi = { ...element, element_id: element.element_id ?? crypto.randomUUID(), visite_id: visiteId, compte: email, cree: Date.now(), le: new Date().toISOString() };
  attente.set(envoi.element_id, envoi);
  void ecrireBase((s) => s.put(envoi));
  return envoi;
}

const abonnes = new Set();
/** `rappel({ type: 'parti' | 'reste', envoi, reponse })`. Rend la fonction qui retire l'écouteur. */
export function surEnvoi(rappel) {
  abonnes.add(rappel);
  return () => abonnes.delete(rappel);
}
const prevenir = (e) => { for (const f of [...abonnes]) f(e); };

let tournee = null;
let encore = false;

/** Fait partir ce qui attend, un par un et dans l'ordre. Sur une panne on s'arrête (l'ordre est gardé) ; un refus est noté et les suivants partent. */
export function faireSuivre(email) {
  if (tournee) { encore = true; return tournee; }
  tournee = (async () => {
    do {
      encore = false;
      for (const envoi of await enAttente(email)) {
        const contexte = lireContexte(email, envoi.visite_id);
        if (!contexte || !attente.has(envoi.element_id)) continue;
        envoi.pasParti = false;
        envoi.refus = null;
        prevenir({ type: 'reste', envoi });
        let reponse;
        try { reponse = await donnees.envoyer(demandeEnvoi(contexte, envoi)); } catch (e) {
          envoi.pasParti = true;
          envoi.refus = estPasParti(e) ? null : e.message;
          prevenir({ type: 'reste', envoi });
          if (estPasParti(e)) break;
          continue;
        }
        await abandonner(envoi.element_id);
        ecrireContexte(email, { ...(lireContexte(email, envoi.visite_id) ?? contexte), numero: reponse.numero ?? contexte.numero, neuve: false });
        prevenir({ type: 'parti', envoi, reponse });
      }
    } while (encore);
  })().finally(() => { tournee = null; });
  return tournee;
}
