// Hauteur de défilement retenue par onglet et par sous-onglet (A13). La fenêtre défile (jamais `.contenu`) : la coque note la hauteur avant de quitter un onglet et la rend au retour.
// Les hauteurs vivent dans le magasin des onglets (js/os/postes.js), en mémoire seulement. Une relecture silencieuse d'un écran ne passe jamais par ici.

// PERF1 · P4 : 20 s (et non plus 10 s). Les lectures attendent leur tour dans la file de 3 places de `js/os/supabase.js` : un écran qui fait 16 lectures
// arrive donc plus tard qu'avant (6 tours au lieu d'un) ; avec 10 s, la hauteur retenue était abandonnée juste avant l'arrivée du contenu. Même valeur que
// DELAI_PLACE_LECTURE_MS (une lecture muette est annulée au bout de 20 s). Un geste de la personne arrête toujours l'attente tout de suite.
const DELAI_MAX = 20000;
const GESTES = ['wheel', 'pointerdown', 'keydown', 'touchstart'];
const TOUCHES_SEULES = ['Shift', 'Alt', 'AltGraph', 'Control', 'Meta', 'CapsLock'];
// Liens et commandes des onglets (« N autres » et son menu, croix) : s'ils quittent la page, la navigation arrête elle-même l'attente.
const COMMANDES_ONGLETS = 'a[href], [data-role$="postes-autres"], [id$="postes-autres"], [data-role="fermer-poste"], [data-role="fermer-sous-poste"]';

/**
 * Rend la hauteur `cible` quand la page est devenue assez longue (le contenu arrive après la navigation). Abandon dès que la personne fait défiler, clique ou tape ;
 * au bout de 20 s (DELAI_MAX), la position la plus basse possible. `element` : ce qu'on regarde grandir. Renvoie { arreter(), enCours() }.
 */
export function rendreHauteur(cible, element, { delai = DELAI_MAX } = {}) {
  let fini = false;
  let observateur = null;
  const maximum = () => document.documentElement.scrollHeight - window.innerHeight;
  const arreter = () => {
    if (fini) return;
    fini = true;
    observateur?.disconnect();
    clearTimeout(minuteur);
    cancelAnimationFrame(image);
    for (const type of GESTES) window.removeEventListener(type, surGeste, true);
  };
  // Un appui sur un lien quitte la page sans que la hauteur du moment (page encore courte) doive remplacer la hauteur retenue.
  // Un raccourci (Alt, Meta, Ctrl) ou une touche de modification seule n'est pas un geste sur la page.
  const surGeste = (e) => {
    if (e.type === 'keydown' && (e.altKey || e.metaKey || e.ctrlKey || TOUCHES_SEULES.includes(e.key))) return;
    if ((e.type === 'pointerdown' || e.key === 'Enter') && e.target?.closest?.(COMMANDES_ONGLETS)) return;
    arreter();
  };
  const essayer = () => {
    if (fini || maximum() < cible) return;
    window.scrollTo(0, cible);
    arreter();
  };
  for (const type of GESTES) window.addEventListener(type, surGeste, { capture: true, passive: true });
  const minuteur = setTimeout(() => { if (fini) return; window.scrollTo(0, Math.max(0, Math.min(cible, maximum()))); arreter(); }, delai);
  // Jamais tout de suite : l'écran qui arrive finit d'abord de se monter (certains remontent en haut en s'affichant).
  const image = requestAnimationFrame(() => {
    if (fini) return;
    if (typeof ResizeObserver === 'function') { observateur = new ResizeObserver(essayer); observateur.observe(element); }
    essayer();
  });
  return { arreter, enCours: () => !fini };
}
