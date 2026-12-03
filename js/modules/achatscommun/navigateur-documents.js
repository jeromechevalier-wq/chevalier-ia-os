// Navigateur « ‹ N sur M › » posé hors du gabarit (Courrier V1, PR 8, critère 8.9) : Examiner (l'écran d'une facture) reçoit seulement ce navigateur, sans le gabarit.
// Mêmes classes, mêmes textes et mêmes touches (← →) que celui du gabarit (document-etiquettes.js) : le rendu est le même sur les deux écrans.
// `nav` = { position, total, precedent(), suivant() } (cohérent : voir etatNavigation) ; rend null s'il est incohérent. Aucune lecture ici : les rappels sont donnés.
import { h, icone } from '../../os/ui.js';
import { TEXTES, etatNavigation, sensDeTouche } from './document-etiquettes-logique.js';
import { feuilleGabarit } from './document-etiquettes.js';

/** Rend { element, arreter } ou null. `enCours()` (facultatif) : vrai pendant une écriture (flèches grisées, touches sans effet). */
export function navigateurDocuments(nav, { enCours = () => false } = {}) {
  feuilleGabarit();
  const etat = etatNavigation(nav);
  if (!etat) return null;
  const boutons = {};
  const aller = (sens) => {
    const n = etatNavigation(nav, { enCours: enCours() });
    if (n?.[sens]) nav[sens]();
  };
  const bouton = (sens, nomIcone, libelle, actif) => {
    boutons[sens] = h('button', { type: 'button', class: 'bouton-icone de-nav-bouton', 'aria-label': libelle, title: libelle, disabled: !actif, dataset: { action: `nav-${sens}` }, onclick: () => aller(sens) }, icone(nomIcone, { taille: 16 }));
    return boutons[sens];
  };
  const element = h('nav', { class: 'de-navigation', 'aria-label': TEXTES.navigation, dataset: { role: 'de-navigation' } },
    bouton('precedent', 'chevron-left', TEXTES.precedent, etat.precedent),
    h('span', { class: 'de-nav-texte', dataset: { role: 'de-nav-texte' } }, etat.texte),
    bouton('suivant', 'chevron-right', TEXTES.suivant, etat.suivant));
  const surTouche = (e) => {
    if (e.defaultPrevented) return; // la poignée de largeur de l'Examiner prend déjà les flèches
    if (!element.isConnected) { arreter(); return; }
    const cible = e.target;
    const saisieActive = Boolean(cible && (cible.isContentEditable || ['INPUT', 'TEXTAREA', 'SELECT'].includes(cible.tagName) || cible.closest?.('[role="combobox"], [role="listbox"], [role="separator"]')));
    const menuOuvert = Boolean(document.querySelector('.menu-pop, dialog[open], [role="dialog"]'));
    const sens = sensDeTouche(e, { saisieActive, menuOuvert, enCours: enCours() });
    if (!sens) return;
    e.preventDefault();
    aller(sens);
  };
  document.addEventListener('keydown', surTouche);
  function arreter() { document.removeEventListener('keydown', surTouche); }
  return { element, arreter };
}
