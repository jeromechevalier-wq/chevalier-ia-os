// Écran « Prévisionnel » (PR 7) : le cadre « Corrections (N) », replié, en bas de l'écran (dessin B11). Une rangée par changement de montant du mois : quand, qui, case, valeur lue, corrigé en, par où
// (écran, fichier du client). Aucune marque « corrigé » sur le tableau : c'est ICI que la valeur lue reste visible. Mise en page d'un `<details>` natif (même présentation que les Factures).
import { h, valeurManquante } from '../../os/ui.js';
import { TEXTES, montantEuros, rangeesCorrections } from './logique.js';

/** `etat` : { ouvert } (gardé par l'écran) ; `surBascule(ouvert)` quand on déplie ou replie. */
export function cadreCorrections(rep, { ouvert, surBascule }) {
  const rangs = rangeesCorrections(rep);
  const montant = (v, bulle, nom) => (v === null || v === undefined ? valeurManquante(bulle, nom) : montantEuros(v));
  const corps = !rangs.length
    ? h('p', { class: 'aide', dataset: { etat: 'vide' } }, TEXTES.aucuneCorrection)
    : h('table', { class: 'previsionnel-tableau-liste', dataset: { role: 'corrections-liste' } },
      h('thead', {}, h('tr', {}, ['Quand', 'Qui', 'Case', 'Valeur lue', 'Corrigé en', 'Par où'].map((t) => h('th', { scope: 'col' }, t)))),
      h('tbody', {}, rangs.map((r) => h('tr', { dataset: { correction: r.id } },
        h('td', {}, r.quand), h('td', {}, r.qui), h('td', {}, r.cas),
        h('td', {}, montant(r.lue, TEXTES.sansSource, 'Valeur lue')),
        h('td', {}, montant(r.nouvelle, 'Case vidée par ce changement.', 'Corrigé en'), r.mention ? h('small', { class: 'aide' }, ` (${r.mention})`) : null),
        h('td', {}, r.parOu)))));
  const bloc = h('details', { class: 'carte-section previsionnel-corrections', dataset: { role: 'corrections' }, ontoggle: (e) => surBascule(e.target.open) }, h('summary', {}, `Corrections (${rangs.length >= 500 ? '500+' : rangs.length})`), corps);
  bloc.open = ouvert;
  return bloc;
}
