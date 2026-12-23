// Hauteur de défilement retenue par onglet et par sous-onglet (A13). La fenêtre défile (jamais `.contenu`) : la coque note la hauteur avant de quitter un onglet et la rend au retour.
// Les hauteurs vivent dans le magasin des onglets (js/os/postes.js), en mémoire seulement. Une relecture silencieuse d'un écran ne passe jamais par ici.

// PERF1 · P4 : 20 s (et non plus 10 s). Les lectures attendent leur tour dans la file de 3 places de `js/os/supabase.js` : un écran qui fait 16 lectures
// arrive donc plus tard qu'avant (6 tours au lieu d'un) ; avec 10 s, la hauteur retenue était abandonnée juste avant l'arrivée du contenu. Même valeur que
// DELAI_PLACE_LECTURE_MS (une lecture muette est annulée au bout de 20 s). Un geste de la personne arrête toujours l'attente tout de suite.
const DELAI_MAX = 20000;
const GESTES = ['wheel', 'pointerdown', 'keydown', 'touchstart'];
const GESTES_REPLIS = ['pointerdown', 'keydown']; // défiler n'empêche pas de rouvrir ce qui était ouvert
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
    if (!element.isConnected) { arreter(); return; } // l'écran a été quitté : sa hauteur ne regarde plus personne
    if (fini || maximum() < cible) return;
    window.scrollTo(0, cible);
    arreter();
  };
  for (const type of GESTES) window.addEventListener(type, surGeste, { capture: true, passive: true });
  const minuteur = setTimeout(() => { if (fini) return; if (element.isConnected) window.scrollTo(0, Math.max(0, Math.min(cible, maximum()))); arreter(); }, delai);
  // Jamais tout de suite : l'écran qui arrive finit d'abord de se monter (certains remontent en haut en s'affichant).
  const image = requestAnimationFrame(() => {
    if (fini) return;
    if (typeof ResizeObserver === 'function') { observateur = new ResizeObserver(essayer); observateur.observe(element); }
    essayer();
  });
  return { arreter, enCours: () => !fini };
}

// ---------------------------------------------------------------- Parties ouvertes ou repliées (23/12/2026 : « je veux retrouver l'écran tel qu'il était quand je suis parti »)
// Un écran quitté est détruit : la coque note ce qui était ouvert, puis le rouvre quand le contenu revient. Seulement de vrais replis, jamais une bulle, un menu ni un bouton qui écrit :
//  - les tiroirs <details> (sauf les bulles de calcul) ; - les triangles `data-deplier` ; - les boutons de REPLIS ci-dessous ;
//  - `data-repli-ouvert="<action>"` sur un contenu déplié pour de bon (« Voir toutes ») : le bouton de cette action est rejoué.
//  - 23/12/2026 : l'onglet choisi À L'INTÉRIEUR d'un écran (« Notes » d'une fiche, « Prévisualisation » d'un devis, onglets du tableau de bord). Le mois de la Trésorerie est gardé par son écran.
const ONGLETS_INTERNES = 'button[role="tab"]:not([data-mois]), .ta-onglets button[data-onglet]';
const REPLIS = '[data-deplier][aria-expanded], [data-action="detailler"][aria-expanded], [data-action="autres-iban"][aria-expanded], details:not(.cs-calcul)';

/** Les replis présents dans `racine` : Map clé → { element, ouvert }. La clé tient d'un dessin à l'autre (identifiant de la ligne, sinon rôle et rang). */
function replisDe(racine) {
  const rangs = new Map();
  const trouves = new Map();
  for (const e of racine.querySelectorAll(REPLIS)) {
    if (e.closest('.cs-calcul')) continue;
    const tiroir = e.tagName === 'DETAILS';
    // Les nombres d'un titre (« Historique (3) ») peuvent changer entre-temps : ils ne comptent pas.
    const base = tiroir ? `tiroir:${e.dataset.role ?? ''}:${(e.querySelector('summary')?.textContent ?? '').replace(/\d+/g, '').trim().slice(0, 40)}` : e.dataset.deplier ? `deplier:${e.dataset.deplier}` : `action:${e.dataset.action}`;
    const rang = rangs.get(base) ?? 0;
    rangs.set(base, rang + 1);
    trouves.set(`${base}#${rang}`, { element: e, ouvert: tiroir ? e.open : e.getAttribute('aria-expanded') === 'true' });
  }
  // Un onglet interne : seul celui qui est choisi est noté ; sa clé porte son groupe et son nom, sans les nombres (« Documents 3 »).
  for (const e of racine.querySelectorAll(ONGLETS_INTERNES)) {
    const groupe = e.closest('[role="tablist"], [role="group"]')?.getAttribute('aria-label') ?? '';
    const cle = `onglet:${groupe}:${e.dataset.onglet ?? (e.textContent ?? '').replace(/\d+/g, '').trim()}`;
    if (!trouves.has(cle)) trouves.set(cle, { element: e, onglet: true, ouvert: (e.getAttribute('aria-selected') ?? e.getAttribute('aria-pressed')) === 'true' });
  }
  return trouves;
}

/** Le groupe d'un onglet interne noté (« onglet:<groupe>: »), ou null pour un repli : un groupe n'a qu'un onglet choisi, le dernier vu l'emporte. */
export const groupeOnglet = (cle) => (cle.startsWith('onglet:') ? cle.slice(0, cle.lastIndexOf(':') + 1) : null);

/** Note ce qui est ouvert ou replié dans `racine` : Map clé → ouvert, plus les actions « Voir toutes » déjà faites. */
export function noterReplis(racine) {
  return {
    etats: new Map([...replisDe(racine)].filter(([, r]) => !r.onglet || r.ouvert).map(([cle, r]) => [cle, r.ouvert])),
    actions: new Set([...racine.querySelectorAll('[data-repli-ouvert]')].map((e) => e.dataset.repliOuvert)),
  };
}

/** Remet les replis notés dès que le contenu arrive dans `racine`, chacun une seule fois. Abandon au premier geste de la personne ou au bout de 20 s. Renvoie { arreter(), restants() }. */
export function rendreReplis(notes, racine, { delai = DELAI_MAX } = {}) {
  const etats = new Map(notes?.etats ?? []);
  const actions = new Set(notes?.actions ?? []);
  let observateur = null;
  let minuteur = null;
  const arreter = () => { observateur?.disconnect(); observateur = null; clearTimeout(minuteur); for (const type of GESTES_REPLIS) window.removeEventListener(type, surGeste, true); };
  const surGeste = (e) => { if (e.type === 'keydown' && TOUCHES_SEULES.includes(e.key)) return; arreter(); };
  // Un onglet choisi peut prendre le curseur (« Notes ») : ni le curseur ni la hauteur ne bougent, la personne n'a rien cliqué.
  const rejouerOnglet = (element) => {
    const actif = document.activeElement; const y = window.scrollY;
    element.click();
    if (document.activeElement !== actif) { if (actif && actif !== document.body && actif.isConnected) actif.focus?.({ preventScroll: true }); else document.activeElement?.blur?.(); }
    if (window.scrollY !== y) window.scrollTo(0, y);
  };
  const rejouer = (element) => { const actif = document.activeElement; element.click(); if (actif?.isConnected && actif !== document.activeElement) actif.focus?.({ preventScroll: true }); };
  const essayer = () => {
    for (const action of [...actions]) {
      const bouton = racine.querySelector(`[data-action="${CSS.escape(action)}"]`);
      if (bouton && !bouton.disabled) { actions.delete(action); rejouer(bouton); }
    }
    let vus = etats.size ? replisDe(racine) : null; // une seule lecture de l'écran, refaite seulement après un geste rejoué (qui a pu le redessiner) : une longue liste ne fige pas la page
    for (const cle of [...etats.keys()]) {
      const r = vus.get(cle);
      if (!r || r.element.disabled) continue;
      const voulu = etats.get(cle);
      etats.delete(cle);
      if (r.ouvert === voulu) continue;
      if (r.onglet) { rejouerOnglet(r.element); vus = replisDe(racine); } else if (r.element.tagName === 'DETAILS') r.element.open = voulu; else { rejouer(r.element); vus = replisDe(racine); }
    }
    if (!etats.size && !actions.size) arreter();
  };
  // Ce qui n'a pas encore été retrouvé à l'écran (contenu pas arrivé) : la coque le garde si l'on repart avant, au lieu de noter un écran encore vide.
  const restants = () => ({ etats: new Map(etats), actions: new Set(actions) });
  if (!etats.size && !actions.size) return { arreter, restants };
  for (const type of GESTES_REPLIS) window.addEventListener(type, surGeste, { capture: true, passive: true });
  minuteur = setTimeout(arreter, delai);
  observateur = new MutationObserver(essayer);
  observateur.observe(racine, { childList: true, subtree: true, attributes: true, attributeFilter: ['disabled'] });
  essayer();
  return { arreter, restants };
}

// Cliquer un bouton ne remonte jamais la page ni un panneau (règle de Jérôme, 23/12/2026). Pendant un redessin, la page est un instant à moitié vide ;
// si le navigateur la mesure à ce moment (il le fait quand le bouton cliqué, qui a le focus, est retiré), il la croit plus courte et ramène le défilement vers le haut.
const EN_CHARGEMENT = '[data-etat="chargement"], [class*="chargement"]';
let attente = null;
// On change d'écran : la hauteur attendue pour l'ancien n'est jamais rendue au nouveau (même s'ils partagent le même conteneur).
if (typeof window !== 'undefined') window.addEventListener('hashchange', () => { attente?.arreter(); attente = null; });

// Un morceau réutilisé d'un dessin à l'autre (PDF, bloc déjà chargé) sert d'ancre au navigateur, qui décale ensuite la page « pour le suivre » : coupé le temps de deux images.
let ancresFigees = 0;
function figerAncre() {
  const page = document.documentElement;
  ancresFigees += 1;
  page.style.overflowAnchor = 'none';
  requestAnimationFrame(() => requestAnimationFrame(() => { ancresFigees -= 1; if (!ancresFigees) page.style.overflowAnchor = ''; }));
}

/** Redessine (`dessiner`) l'intérieur de `el` en gardant la position de la page et des panneaux qui contiennent `el`. Rend ce que rend `dessiner`. */
export function garderDefilement(el, dessiner) {
  const positions = [];
  if (el.isConnected) for (let p = el; p; p = p.parentElement) if (p.scrollTop > 0) positions.push([p, p.scrollTop]);
  if (positions.length) figerAncre();
  try { return dessiner(); } finally {
    for (const [p, haut] of positions) if (p.scrollTop !== haut) p.scrollTop = haut;
    // Un « Chargement » plus court que l'ancien contenu : la hauteur est rendue quand le contenu revient (sauf si la personne bouge ou quitte l'écran entre-temps).
    const page = positions.find(([p]) => p === document.scrollingElement);
    if (page && page[0].scrollTop < page[1] - 1 && el.querySelector(EN_CHARGEMENT)) { attente?.arreter(); attente = rendreHauteur(page[1], el); }
  }
}

/** Pour `remplir` (ui.js) : faut-il garder la position ? Oui si le geste vient de l'intérieur de `el` ou si un « Chargement » le remplace ; non quand on change d'onglet ou de page. Sans mesure de la page (rapide). */
export function redessinSurPlace(el, enfants) {
  if (typeof document === 'undefined' || !el.isConnected || !el.firstChild) return false;
  const actif = document.activeElement;
  if (actif?.closest?.('[role="tab"], a[href]')) return false;
  return el.contains(actif) || enfants.flat(Infinity).some((e) => e?.matches?.(EN_CHARGEMENT) || e?.querySelector?.(EN_CHARGEMENT));
}
