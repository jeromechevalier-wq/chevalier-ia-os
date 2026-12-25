// Spec 10, PR 10c (17/12/2026, relecture Fable) : après un rejet, la facture SUIVANTE de la vue d'où l'on vient, ouverte par le même chemin qu'un clic sur sa ligne.
// La liste note ici, au moment où l'on ouvre une ligne, l'ordre des lignes affichées (vue, filtres, tri) et sa fonction d'ouverture (onglet du fournisseur, facture seule…) :
// la fiche de la facture la lit quel que soit l'endroit où elle est montée (page Examiner, sous-onglet d'un fournisseur, facture seule). Rien n'est lu ni écrit dans la base.
// Aussi le signal « une facture rejetée vient d'être remise en place » (« Annuler » de la vignette) : la liste et la fiche de cette facture, si elles sont à l'écran, se relisent.

import { estEnCours } from './logique.js';

let ordre = null; // { ids: string[], lignes: Map<id, ligne>, ouvrir: (ligne) => void }

/** La liste ouvre une ligne : l'ordre des lignes affichées (objets facture, dans l'ordre de l'écran) et ce que fait l'ouverture d'une ligne. */
export function noterOrdre(lignes, ouvrir) {
  if (!Array.isArray(lignes) || typeof ouvrir !== 'function') return;
  const propres = lignes.filter((l) => l && typeof l.id === 'string');
  ordre = { ids: propres.map((l) => l.id), lignes: new Map(propres.map((l) => [l.id, l])), ouvrir };
}

/** L'ordre noté, s'il contient `id` (sinon null : on ne vient pas de cette liste). */
export function ordreAutour(id) {
  return ordre && ordre.ids.includes(id) ? { ids: Object.freeze([...ordre.ids]) } : null;
}

/**
 * Dessin 4 validé (15/12/2026) : après un rejet, seulement une facture encore à traiter ou en cours. Rend `ids` sans les lignes de la liste déjà finies ou rejetées
 * (`id`, la facture rejetée, reste : elle sert de repère ; une ligne inconnue de la liste reste aussi).
 */
export function encoreATraiter(ids, id) {
  return ids.filter((x) => { const l = ordre?.lignes.get(x); return x === id || !l || estEnCours(l); });
}

/** Ouvre `id` par le chemin de la liste (renvoie false si la ligne n'est pas connue ou si l'ouverture échoue : l'appelant ouvre alors l'adresse de la facture). */
export function ouvrirParLaListe(id) {
  const l = ordre?.lignes.get(id);
  if (!l) return false;
  try { ordre.ouvrir(l); return true; } catch (e) { console.warn('Factures : facture suivante non ouverte par la liste', e?.message); return false; }
}

/** La facture `id` a quitté la vue (rejetée) : elle sort de l'ordre noté, pour qu'un rejet suivant ne la propose pas. */
export function retirerDeOrdre(id) {
  if (!ordre) return;
  ordre = { ...ordre, ids: ordre.ids.filter((x) => x !== id) };
}

/** Oubli (arrêt du module, tests). */
export function oublierOrdre() { ordre = null; }

let ecouteursRemise = []; // un tableau (pas de Set) : le verrou des écritures directes des Achats refuse tout appel « delete » dans les fichiers du module
/** S'abonne au signal « facture remise en place » ; rend la fonction pour se désabonner. Un écouteur en panne n'empêche pas les autres. */
export function surFactureRemise(f) {
  if (typeof f !== 'function') return () => {};
  ecouteursRemise = [...ecouteursRemise, f];
  return () => { ecouteursRemise = ecouteursRemise.filter((x) => x !== f); };
}
export function annoncerFactureRemise(id) {
  for (const f of [...ecouteursRemise]) { try { f(id); } catch { /* un écouteur en panne n'empêche pas les autres */ } }
}
