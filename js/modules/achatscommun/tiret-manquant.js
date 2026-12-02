// Code partagé des écrans Achats (N3-B, 2e partie, 02/12/2026) : la règle de Jérôme « – » suivi d'un ⓘ (docs/consignes-ui.md) pour les écrans dont les fonctions de format
// rendent « — » quand la valeur manque (euros, dateFr, champOuTiret, texteAchete… : ces fonctions servent aussi au tri, à l'export et aux tests, elles ne changent pas).
// C'est l'écran qui remplace ce « — » par le composant commun `valeurManquante` (le tiret demi-cadratin, puis le ⓘ dont la bulle dit pourquoi). Fichier d'écran, PAS copié vers
// le serveur. À réunir avec achatscommun/donnee-manquante.js (N3-B, 1re partie) une fois les deux PR fusionnées (noté dans .github/A-FAIRE.md).
import { valeurManquante } from '../../os/ui.js';

/** Le tiret que les fonctions de format des Achats rendent pour une valeur absente (aussi la valeur sentinelle « champ vide » des fiches, cles-metier.js). */
export const TIRET_VIDE = '—';

/** Une raison écrite comme une phrase de bulle : majuscule au début, point à la fin ; les mots ne changent pas. */
export const phraseBulle = (raison) => { const t = String(raison ?? '').trim(); return t ? `${t.charAt(0).toUpperCase()}${t.slice(1)}${/[.!?…]$/.test(t) ? '' : '.'}` : ''; };

/**
 * `valeur` telle quelle quand elle existe ; quand la fonction de format a rendu « — » (ou rien), « – ⓘ » avec `bulle` (pourquoi la valeur manque, et quoi faire quand
 * c'est possible) et `libelle` (le nom de la case, lu à voix haute). Un élément déjà construit (span, tableau d'éléments) est toujours rendu tel quel.
 */
export function ouManque(valeur, bulle, libelle = '') {
  const vide = valeur === null || valeur === undefined || (typeof valeur === 'string' && (valeur.trim() === '' || valeur.trim() === TIRET_VIDE));
  return vide ? valeurManquante(bulle, libelle) : valeur;
}
