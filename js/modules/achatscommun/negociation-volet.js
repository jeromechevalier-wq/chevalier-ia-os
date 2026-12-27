// Module Achats (commun) : le volet à droite « fiche de l'article » de l'écran des négociations (N2, spec §9) : la liste reste visible ; croix, Échap ou clic à côté le ferment, le focus revient
// à ce qui l'a ouvert. `retenirFocus` sert aussi au cadre et aux fenêtres qui se redessinent sur place.
import { h, icone, fermerAvecLaSession } from '../../os/ui.js';

/** Le champ qui a le focus dans `racine` (note, prix, contact…) le garde, avec sa sélection, quand `racine` se redessine : rend la fonction qui le remet. */
export function retenirFocus(racine) {
  const actif = document.activeElement;
  if (!actif || actif === document.body || !racine.contains(actif) || !('selectionStart' in actif)) return () => {};
  const { role, decision, champ } = actif.dataset;
  const debut = actif.selectionStart, fin = actif.selectionEnd;
  return () => {
    const sel = [role ? `[data-role="${role}"]` : '', decision ? `[data-decision="${decision}"]` : '', champ ? `[data-champ="${champ}"]` : ''].join('');
    const cible = sel ? racine.querySelector(sel) : null;
    if (!cible || cible === document.activeElement) return;
    cible.focus({ preventScroll: true });
    try { cible.setSelectionRange(debut, fin); } catch { /* type sans sélection */ }
  };
}

/** Ouvre le volet. Rend { mettre(titre, ...enfants), fermer() }. `surFermeture()` est appelé une fois. */
export function ouvrirVolet({ surFermeture = () => {} } = {}) {
  const ancre = document.activeElement;
  const titre = h('h2', { class: 'nf-volet-titre', id: 'nf-volet-titre' });
  const corps = h('div', { class: 'nf-volet-corps' });
  const croix = h('button', { type: 'button', class: 'bouton-icone', 'aria-label': 'Fermer la fiche', dataset: { action: 'fermer-volet' }, onclick: () => fermer() }, icone('x', { taille: 18 }));
  const panneau = h('aside', { class: 'nf-volet', role: 'complementary', 'aria-labelledby': 'nf-volet-titre', tabIndex: -1, dataset: { role: 'volet-article' } }, h('header', { class: 'nf-volet-tete' }, titre, croix), corps);
  let ferme = false;
  // Échap et clic à côté : jamais quand une fenêtre, un menu ou une bulle est ouvert par-dessus (ils se ferment d'abord).
  const surTouche = (e) => { if (e.key === 'Escape' && !e.defaultPrevented && !document.querySelector('.voile-dialogue, .menu-pop')) { e.stopPropagation(); fermer(); } };
  const surClic = (e) => { if (!panneau.contains(e.target) && !e.target.closest?.('.voile-dialogue, .menu-pop, .toasts, [role="tooltip"], .info-bulle')) fermer({ rendreFocus: false }); };
  const surAdresse = () => fermer({ rendreFocus: false });
  function fermer({ rendreFocus = true } = {}) {
    if (ferme) return;
    ferme = true;
    oublierFenetre();
    document.removeEventListener('keydown', surTouche, true);
    document.removeEventListener('pointerdown', surClic, true);
    window.removeEventListener('hashchange', surAdresse);
    panneau.remove();
    surFermeture();
    if (rendreFocus && ancre?.isConnected) ancre.focus?.({ preventScroll: true });
  }
  const oublierFenetre = fermerAvecLaSession(() => fermer({ rendreFocus: false }));
  document.addEventListener('keydown', surTouche, true);
  document.addEventListener('pointerdown', surClic, true);
  window.addEventListener('hashchange', surAdresse);
  document.body.append(panneau);
  croix.focus({ preventScroll: true });
  return {
    fermer,
    mettre(nom, ...enfants) {
      const garde = retenirFocus(corps);
      titre.textContent = nom;
      corps.replaceChildren(...enfants.filter(Boolean));
      garde();
    },
  };
}
