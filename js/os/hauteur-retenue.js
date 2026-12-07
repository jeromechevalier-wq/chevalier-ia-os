// Hauteur de défilement retenue par onglet et par sous-onglet (A13). La fenêtre défile (jamais `.contenu`) : la coque note la hauteur avant de quitter un onglet et la rend au retour.
// Les hauteurs vivent dans le magasin des onglets (js/os/postes.js), en mémoire seulement. Une relecture silencieuse d'un écran ne passe jamais par ici.

const DELAI_MAX = 10000;
const GESTES = ['wheel', 'pointerdown', 'keydown', 'touchstart'];

/**
 * Rend la hauteur `cible` quand la page est devenue assez longue (le contenu arrive après la navigation). Abandon dès que la personne fait défiler, clique ou tape ;
 * au bout de 10 s, la position la plus basse possible. `element` : ce qu'on regarde grandir. Renvoie { arreter(), enCours() }.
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
  // Un appui sur un lien quitte la page : la navigation arrête elle-même l'attente, sans que la hauteur du moment (page encore courte) remplace la hauteur retenue.
  const surGeste = (e) => { if (e.type === 'pointerdown' && e.target?.closest?.('a[href]')) return; arreter(); };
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
