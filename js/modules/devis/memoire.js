// Le devis ouvert en dernier dans l'éditeur pendant cette session, pour que l'écran Bordereau puisse proposer « Reprendre le devis en cours ».
// Rien d'obligatoire : si le navigateur refuse sessionStorage, la mémoire de la page suffit (et sans mémoire, le bouton n'apparaît pas).
// La mémoire est propre à l'espace : passer d'un espace à un autre recharge la page, mais sessionStorage reste dans l'onglet.
import { lien } from '../../os/router.js';

const cle = () => `devis.enCours:${lien('')}`;
let enMemoire = null; // la page est rechargée d'un espace à l'autre : une valeur suffit

/** Retient l'identifiant du devis ouvert dans l'éditeur (vide = rien à retenir). */
export function retenirDevis(id) {
  if (!id) return;
  enMemoire = String(id);
  try { sessionStorage.setItem(cle(), enMemoire); } catch { /* sessionStorage indisponible : la mémoire de la page suffit */ }
}

/** Oublie le devis retenu (par exemple après sa suppression). */
export function oublierDevis() {
  enMemoire = null;
  try { sessionStorage.removeItem(cle()); } catch { /* rien à faire */ }
}

/** Identifiant du devis ouvert en dernier, ou null. */
export function devisOuvert() {
  if (enMemoire) return enMemoire;
  try { return sessionStorage.getItem(cle()) || null; } catch { return null; }
}
