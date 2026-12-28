// Le crayon de correction à la main, PARTAGÉ (PR 7 du Prévisionnel, 12/12/2026) : déplacé tel quel depuis achatsfactures/corrections.js (M16, PR 1073) pour que le Prévisionnel fasse EXACTEMENT le même geste.
// Ce fichier ne contient que le générique : le bouton crayon (et sa version grisée avec sa bulle), « Entrée enregistre, Échap annule », et la ligne « Lu sur <la source> : <valeur lue> · Remettre cette valeur ».
// Ce qui est propre à un module (quels champs, quelles règles, quelle porte) reste dans le module. Aucun appel réseau ici.
import { h, icone, iconeInfo } from '../../os/ui.js';

/** Le crayon : « Corriger : <nom> ». `donnees` : attributs data-* ; `occupe` : grisé pendant une écriture. */
export function boutonCrayon(nom, onclick, donnees = {}, { occupe = false } = {}) {
  return h('button', { type: 'button', class: 'bouton-icone crayon', 'aria-label': `Corriger : ${nom}`, title: 'Corriger', disabled: occupe, dataset: { action: 'corriger', ...donnees }, onclick }, icone('pencil', { taille: 14 }));
}

/** Le crayon grisé : le même dessin, et la bulle commune qui dit pourquoi (survol, focus ou clic). */
export function crayonGrise(raison, nom, donnees = {}) {
  const b = iconeInfo(raison, nom);
  b.classList.add('crayon', 'crayon-grise');
  b.dataset.role = 'crayon-grise';
  Object.assign(b.dataset, donnees);
  b.querySelector('svg')?.replaceWith(icone('pencil', { taille: 14 }));
  return b;
}

/** Les touches d'une saisie : Échap annule (et ne ferme rien d'autre), Entrée enregistre (sauf sur un bouton). */
export function gererTouches(e, { enregistrer, annuler }) {
  if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); annuler(); return; }
  if (e.key === 'Enter' && e.target.tagName !== 'BUTTON') { e.preventDefault(); void enregistrer(); }
}

/**
 * « Lu sur la facture : 2 900 € · Remettre cette valeur » : les morceaux à poser dans la zone de suggestion.
 * `source` : « la facture », « le bulletin », « la balance » ; `lu` : le nœud de la valeur lue (déjà mis en forme, ou « – ⓘ ») ; `remettre` : { onclick } ou null (pas de bouton).
 */
export function morceauxValeurLue({ source, lu, remettre = null, intro = `Lu sur ${source} : ` }) {
  const bouton = remettre
    ? h('button', { type: 'button', class: 'bouton bouton-discret bouton-petit', dataset: { action: 'remettre-valeur' }, onclick: remettre.onclick }, 'Remettre cette valeur')
    : null;
  return [h('span', {}, intro), lu, ...(bouton ? [h('span', { 'aria-hidden': 'true' }, ' · '), bouton] : [])];
}
