// Cadre d'alerte replié par défaut (« 4 IBAN suspects : voir »), SORTI de l'écran Fournisseurs vers le commun (Courrier V1, PR 8, I13, critère 8.16) pour que le bandeau « boîte non lue »
// du Courrier soit le MÊME composant (même cadre rouge pâle, même triangle, même chevron, mêmes classes `cadre-suspects*` de css/achatsfournisseurs.css). Le rendu de Fournisseurs
// ne change pas : même structure DOM qu'avant (section .cadre-suspects > h2 > bouton résumé, puis la liste), même gestion du focus.
// `cadre` : la section déjà créée (par l'écran) ; `lignes` : les éléments <li> de la liste ; `texteResume` : la ligne du bouton ; `deplie` / `surBascule` : l'état gardé par l'écran.
import { h, icone, remplir } from '../../os/ui.js';

/** Dessine (ou redessine) le cadre. Rend le bouton résumé. Sans ligne, l'appelant cache le cadre lui-même (rien n'est dessiné ici). */
export function dessinerCadreRepliable(cadre, { texteResume, deplie, surBascule, idListe, lignes, nomIcone = 'triangle-alert' }) {
  const focusResume = cadre.contains(document.activeElement) && document.activeElement?.dataset?.action === 'deplier-suspects';
  const resume = h('button', {
    type: 'button', class: 'cadre-suspects-resume', 'aria-expanded': deplie ? 'true' : 'false', 'aria-controls': idListe, dataset: { action: 'deplier-suspects' },
    onclick: () => surBascule(),
  }, icone(nomIcone, { taille: 16 }), h('span', { class: 'cadre-suspects-texte-resume' }, texteResume),
  h('span', { class: 'cadre-suspects-chevron', 'aria-hidden': 'true' }, icone(deplie ? 'chevron-up' : 'chevron-down', { taille: 16 })));
  cadre.dataset.deplie = deplie ? 'oui' : 'non';
  remplir(cadre, h('h2', { class: 'cadre-suspects-titre' }, resume), h('ul', { class: 'cadre-suspects-liste', id: idListe, hidden: !deplie }, lignes));
  if (focusResume) resume.focus(); // le clavier reste sur le bouton qu'on vient d'utiliser
  return resume;
}
