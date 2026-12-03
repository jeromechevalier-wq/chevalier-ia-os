// Le bandeau « boîte non lue » (dessin 8, critères 8.16 et 8.23) : le MÊME composant que le cadre « IBAN suspects » de Fournisseurs (achatscommun/cadre-repliable.js, classes `cadre-suspects*`).
// Sous le titre, au-dessus de la barre ; la liste reste affichée ; il disparaît tout seul quand la lecture reprend (la vue `v_courrier_bandeau` dit `bandeau = faux`). Aucun e-mail d'alerte.
import { h } from '../../os/ui.js';
import { dessinerCadreRepliable } from '../achatscommun/cadre-repliable.js';
import { bandeauxBoites } from './logique.js';

/** Remplit `cadre` (une section `.cadre-suspects`) avec le bandeau de la première boîte en panne ; le cache s'il n'y en a pas. Rend le texte affiché (ou null). */
export function dessinerBandeau(cadre, lignesBoites, { maintenant = new Date(), deplie = false, surBascule = () => {} } = {}) {
  const liste = bandeauxBoites(lignesBoites, maintenant);
  if (!liste.length) { cadre.hidden = true; cadre.replaceChildren(); return null; }
  const b = liste[0];
  const lignes = [
    b.derniereReussie ? h('li', {}, h('div', { class: 'cadre-suspects-texte' }, h('p', { dataset: { role: 'bandeau-derniere' } }, `Dernière lecture réussie : ${b.derniereReussie}`))) : null,
    b.raison ? h('li', {}, h('div', { class: 'cadre-suspects-texte' }, h('p', { class: 'cadre-suspects-raison', dataset: { role: 'bandeau-raison' } }, b.raison))) : null,
    !b.derniereReussie && !b.raison ? h('li', {}, h('div', { class: 'cadre-suspects-texte' }, h('p', {}, 'Le robot ne donne pas d’autre détail pour l’instant.'))) : null,
  ].filter(Boolean);
  cadre.hidden = false;
  cadre.setAttribute('role', 'alert');
  dessinerCadreRepliable(cadre, { texteResume: b.texte, deplie, surBascule, idListe: 'courrier-bandeau-liste', lignes });
  return b.texte;
}
