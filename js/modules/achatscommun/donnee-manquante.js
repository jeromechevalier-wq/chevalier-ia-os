// Code partagé des écrans Achats (N3-B, 02/12/2026) : la règle de Jérôme « – » suivi d'un ⓘ (docs/consignes-ui.md) appliquée aux RAISONS que les fichiers de logique
// rendent déjà (« valeur ou raison »). Ces raisons gardent leurs mots (calcul-surcout.js, surcout-fournisseurs.js et negociations.js sont copiés vers le serveur :
// l'assistant dit les mêmes) ; ici, la VUE décide seulement si une raison est une VALEUR connue, qui reste écrite dans la case (« 0 € (le moins cher) », « moins de
// 1 € »), ou un MANQUE, qui devient « – ⓘ » avec la raison dans la bulle. Fichier d'écran : il n'est PAS copié vers le serveur.
import { h, iconeInfo, valeurManquante } from '../../os/ui.js';

/** Une raison écrite comme une phrase de bulle : majuscule au début, point à la fin ; les mots ne changent pas. LA seule `phraseBulle` des Achats (les autres fichiers l'importent d'ici). */
export const phraseBulle = (raison) => { const t = String(raison ?? '').trim(); return t ? `${t.charAt(0).toUpperCase()}${t.slice(1)}${/[.!?…]$/.test(t) ? '' : '.'}` : ''; };

/**
 * Les codes des raisons qui sont des valeurs connues (elles restent écrites, cas 4 tranché par Jérôme : une information n'est pas un manque) :
 * C1, C2, C3, C3b et F1 (« 0 € (le moins cher) », « 0 € (au prix du moins cher) »), C2b et F5 (« moins de 1 € »), G5 (« 0 € » d'un groupe d'articles).
 */
export const CODES_VALEUR_CONNUE = Object.freeze(['C1', 'C2', 'C2b', 'C3', 'C3b', 'F1', 'F5', 'G5']);
/** Une raison dont le texte commence par un montant (« 0 € », « moins de 1 € ») est une valeur, quel que soit son code (filet pour une raison future). */
const commenceParUnMontant = (raison) => /^(0\s€|moins de 1\s€)/.test(String(raison?.texte ?? ''));
/** Vrai quand la raison dit qu'une valeur MANQUE (pas assez de données, pas disponible, pas de comparaison, aucun achat…). */
export const estUnManque = (raison) => Boolean(raison) && !CODES_VALEUR_CONNUE.includes(raison.code) && !commenceParUnMontant(raison);
/** F4 (« pas disponible pour l'instant » d'un fournisseur) n'a pas d'explication dans le fichier partagé avec le serveur : la bulle dit quand même pourquoi. */
// C5 : l'explication du fichier partagé (« … pas encore installé dans la base ») est fausse en cas de simple panne, et c'est du jargon : l'écran dit seulement que le calcul
// n'a pas pu être lu, avec la même tournure que F4. Ces textes d'écran passent AVANT l'explication de la raison.
export const EXPLICATIONS_ECRAN = Object.freeze({
  C5: 'Pas disponible pour l’instant : le calcul au prix moyen n’a pas pu être lu.',
  F4: 'Pas disponible pour l’instant : le calcul du surcoût n’a pas pu être lu.',
});
/** Le texte de la bulle d'une raison : le texte d'écran de son code (C5, F4), sinon son explication (C4), sinon ses mots, écrits comme une phrase. */
export const bulleDeRaison = (raison) => phraseBulle(EXPLICATIONS_ECRAN[raison?.code] || raison?.explication || raison?.texte || '');
/** Le texte de secours d'une case sans valeur ET sans raison (ne devrait pas arriver : la logique rend toujours « valeur ou raison »). */
export const BULLE_NON_LUE = 'Pas disponible pour l’instant : cette valeur n’a pas pu être lue.';

/** « – ⓘ » pour une raison de manque (`libelle` : le nom de la case, lu à voix haute). */
export const manqueDeRaison = (raison, libelle = '') => valeurManquante(bulleDeRaison(raison) || BULLE_NON_LUE, libelle);

/** Le tiret que les fonctions de format des Achats rendent pour une valeur absente (aussi la valeur sentinelle « champ vide » des fiches, cles-metier.js). */
export const TIRET_VIDE = '—';
/** Vrai quand une case n'a rien à montrer (vide ou « — ») : elle écrit alors « – ⓘ » (`ouManque`). */
export const valeurManque = (valeur) => valeur === null || valeur === undefined || (typeof valeur === 'string' && (valeur.trim() === '' || valeur.trim() === TIRET_VIDE));

/**
 * Pour les écrans dont les fonctions de format rendent « — » quand la valeur manque (euros, dateFr, champOuTiret, texteAchete… : elles servent aussi au tri, à l'export
 * et aux tests, elles ne changent pas) : `valeur` telle quelle quand elle existe ; sinon « – ⓘ » avec `bulle` (pourquoi la valeur manque, et quoi faire quand c'est
 * possible) et `libelle` (le nom de la case, lu à voix haute). Un élément déjà construit (span, tableau d'éléments) est toujours rendu tel quel.
 */
export function ouManque(valeur, bulle, libelle = '') {
  const vide = valeurManque(valeur);
  return vide ? valeurManquante(bulle, libelle) : valeur;
}

/**
 * Un badge qui QUALIFIE une valeur présente (« Peu de données », cas 6 tranché par Jérôme) : le badge reste écrit en toutes lettres, suivi du ⓘ commun ; un clic
 * sur le badge (ou sur le ⓘ) ouvre la bulle, sans déclencher la ligne ou la carte cliquable qui le porte ; le survol des mots montre encore l'explication (`title`, comme avant).
 */
export function badgeAvecBulle(texte, bulle, { classe = '', role = '' } = {}) {
  const info = iconeInfo(bulle, texte);
  return h('span', {
    class: `ta-badge ta-badge-signal badge-avec-bulle${classe ? ` ${classe}` : ''}`, title: bulle, dataset: role ? { role } : {},
    onclick: (e) => { e.stopPropagation(); if (!info.contains(e.target)) info.click(); },
  }, texte, info);
}
