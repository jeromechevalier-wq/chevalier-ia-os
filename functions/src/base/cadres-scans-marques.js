// T56 (23/12/2026) : « jamais deux appels payants pour la même pièce ». La trace de l'appel d'IA qui pose les cadres d'un scan, rangée dans la réserve de fichiers privée de l'espace (comme les autres
// marques de la lecture, lecture-courrier.js), sous l'empreinte du CONTENU : la même pièce reçue deux fois, ou un fichier de plusieurs factures, n'est payée qu'une fois. Aucune migration.
// États : `commence` (posé AVANT l'appel), `lu` (les rangées rendues et le coût, gardés pour resservir), `libre` (refus net : clé, crédit, trop de demandes ; rien n'a été payé), `perdu` (issue inconnue : peut-être payé).
// Commune à la routine de la réception (cadres-scans-reception.js) et à la commande du Mac (outils/base/cadres-scans-lot.mjs).
import { createHash } from 'node:crypto';

export const DOSSIER_MARQUES = 'lecture-factures/cadres-scans';
/** Un appel « commencé » depuis moins longtemps est en cours (un appel dure 75 s au plus) ; au-delà, son issue est inconnue. */
export const APPEL_EN_COURS_MS = 10 * 60_000;
const ETATS = Object.freeze(['commence', 'lu', 'libre', 'perdu']);

/** Lit un petit fichier JSON de la réserve : l'objet, ou null s'il est absent. Illisible : lève. */
export async function lireMarque(stockage, bucket, nom) {
  const f = await stockage.lire(bucket, nom);
  return f ? JSON.parse(String(f.contenu)) : null;
}
export const ecrireMarque = (stockage, bucket, nom, valeur, remplacer = true) => stockage.ecrire(bucket, nom, Buffer.from(JSON.stringify(valeur)), { contentType: 'application/json', remplacer });

/** Un appel payant est-il permis au vu de la marque ? null = oui ; sinon le mot de l'arrêt. `reprendrePerdus` : l'ordre explicite d'une personne, jamais la routine. */
export function marqueAppelPermise(marque, { reprendrePerdus = false, maintenant = Date.now } = {}) {
  if (!marque || marque.etat === 'libre') return null;
  if (marque.etat === 'commence' && maintenant() - Number(marque.le) < APPEL_EN_COURS_MS) return 'appel_en_cours';
  return reprendrePerdus ? null : 'appel_perdu';
}

export function creerMarquesAppels({ stockage, bucket, maintenant = Date.now }) {
  const empreinte = (octets) => createHash('sha256').update(octets).digest('hex');
  const nom = (octets) => `${DOSSIER_MARQUES}/appels/${empreinte(octets)}`;
  return {
    /** L'identifiant du coût d'un appel dont l'IA n'a pas rendu le sien : tiré du fichier et de l'heure de départ. Rangé deux fois, il ne compte qu'une fois. */
    idAppel: (octets, marque) => `reperes/${empreinte(octets).slice(0, 32)}/${Number(marque.le)}`,
    async lire(octets) {
      const m = await lireMarque(stockage, bucket, nom(octets));
      if (m && (!ETATS.includes(m.etat) || (m.etat === 'lu' && !Array.isArray(m.pages)))) throw new Error('marque abîmée');
      return m;
    },
    /** Pose « commencé ». Première fois : la réserve refuse un second exemplaire (deux lancements au même instant : un seul appelle). Rend la marque posée, ou null si un autre l'a prise. */
    async commencer(octets, precedente = null) {
      const marque = { etat: 'commence', le: maintenant() };
      try { await ecrireMarque(stockage, bucket, nom(octets), marque, Boolean(precedente)); return marque; } catch (e) {
        if (e?.statut === 409) return null;
        throw e;
      }
    },
    noter: (octets, etat, { pages, appel } = {}) => ecrireMarque(stockage, bucket, nom(octets), { etat, le: maintenant(), ...(etat === 'lu' ? { pages, appel } : {}) }),
  };
}
