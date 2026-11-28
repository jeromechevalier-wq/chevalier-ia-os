// Devis 0.2.0 (PR 3a, 28/11/2026) : le SEUL fichier du module qui parle au réseau.
//  - le catalogue se lit par la fonction appelable `devisBase` (PR 2 : le serveur contrôle le compte, le module allumé et l'accès à la base), actions de LECTURE seulement ;
//  - le signal devisbase_signaux/<espace> (écrit par le serveur seul, règle Firestore dédiée) se suit en direct : l'écran relit tout quand il change ;
//  - `espace` = la mention `espace_base` du badge de la session (js/os/acces-base.js ; en mode émulateurs, le crochet de test la fournit). Pas de mention : pas de direct.
import { doc, onSnapshot } from 'https://www.gstatic.com/firebasejs/12.19.0/firebase-firestore.js';
import { getFunctions, httpsCallable } from 'https://www.gstatic.com/firebasejs/12.19.0/firebase-functions.js';
import { app, db } from '../../os/firebase.js';
import { cheminCollection } from '../../os/chemins.js';
import { obtenirBadge } from '../../os/acces-base.js';
import { ACTIONS_LUES, chargerCatalogue } from './logique.js';

const SEGMENT = /^[A-Za-z0-9][A-Za-z0-9_-]{0,99}$/;

/** Un appel de lecture : seules les actions de ACTIONS_LUES partent (lecture seule vérifiable). Rend les données de la réponse. */
export async function lire(demande) {
  if (!ACTIONS_LUES.includes(demande?.action)) throw new Error('Action refusée par l\'écran.');
  return (await httpsCallable(getFunctions(app, 'europe-west9'), 'devisBase')(demande)).data;
}

/** Tout le catalogue : { familles, articles, incomplet } (logique.js, chargerCatalogue). */
export const chargerTout = () => chargerCatalogue(lire);

/** Nom de l'espace de la base d'après le badge (`forcer` : badge neuf, bouton « Revérifier ») ; null s'il manque ou n'a pas la forme d'un nom de document. */
export async function espaceDuBadge(forcer = false) {
  try {
    const { claims } = await obtenirBadge(forcer);
    const espace = claims?.espace_base;
    return typeof espace === 'string' && SEGMENT.test(espace) ? espace : null;
  } catch {
    return null;
  }
}

/** Suit le document du signal ; `surChangement()` à chaque instantané (le contenu n'est pas transmis), `surErreur()` en cas d'échec. Rend la fonction d'arrêt. */
export function ecouterSignal(espace, surChangement, surErreur) {
  return onSnapshot(doc(db, cheminCollection('', 'devisbase_signaux'), espace), () => surChangement(), () => surErreur());
}
