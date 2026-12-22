// Déplacement de la feuille du PDF à la souris ou au doigt (fonctions pures, testées) : « carte » que l'on fait glisser. Portée de l'appli BTP (lib/pdf-deplacement.ts), PR 8b.

const borne = (v, max) => Math.min(Math.max(0, max), Math.max(0, v));

/** Nouvelle position de défilement : on suit le pointeur à l'envers (la feuille suit la main), bornée entre 0 et le maximum possible dans chaque direction. */
export function positionApresGlissement(debut, pointeur, max) {
  return {
    gauche: borne(debut.gauche - (pointeur.x - debut.x), max.x),
    haut: borne(debut.haut - (pointeur.y - debut.y), max.y),
  };
}

export const ZOOM_MIN = 0.5;
export const ZOOM_MAX = 3;
export const ZOOM_DOUBLE_CLIC = 2;

/** Zoom après un double-clic : de la taille d'ajustement (100 %) vers 200 % ; déjà zoomé : retour à 100 %. */
export const zoomApresDoubleClic = (zoom) => (zoom > 1.001 ? 1 : ZOOM_DOUBLE_CLIC);

/** Marge à gauche : la feuille est centrée quand elle est plus étroite que la zone (zoom sous 100 %). */
const margeGauche = (g, zoom) => Math.max(0, (g.vue - g.largeur * zoom) / 2);

/**
 * Défilement à donner après un changement de zoom pour que le point visé reste sous le curseur.
 * `point` : position du curseur dans la zone visible (en pixels, depuis son coin haut gauche). `g` (facultatif) : { largeur, hauteurPage, vue, ecart } = largeur et hauteur d'une page au zoom 100 %,
 * largeur visible de la zone, espace fixe entre deux pages. Tient compte de la marge de centrage et de l'espace entre pages. Borné par `max` (défilement maximal du nouveau contenu).
 */
export function defilementApresZoom(avant, point, zoomApres, max, g) {
  if (!g) {
    const rapport = zoomApres / avant.zoom;
    return { gauche: borne((avant.gauche + point.x) * rapport - point.x, max.x), haut: borne((avant.haut + point.y) * rapport - point.y, max.y) };
  }
  const largeurAvant = g.largeur * avant.zoom, largeurApres = g.largeur * zoomApres;
  const x = avant.gauche + point.x - margeGauche(g, avant.zoom);
  const fx = largeurAvant > 0 ? x / largeurAvant : 0;
  const gauche = fx * largeurApres + margeGauche(g, zoomApres) - point.x;
  const hAvant = g.hauteurPage * avant.zoom, hApres = g.hauteurPage * zoomApres;
  const y = avant.haut + point.y;
  const periode = hAvant + g.ecart;
  const k = periode > 0 ? Math.floor(y / periode) : 0;
  const reste = y - k * periode;
  const yApres = k * (hApres + g.ecart) + (reste <= hAvant ? (hAvant > 0 ? reste / hAvant : 0) * hApres : hApres + (reste - hAvant));
  return { gauche: borne(gauche, max.x), haut: borne(yApres - point.y, max.y) };
}

/**
 * A9 (22/12/2026, décisions D9, D10 et D15) : où placer la vue pour montrer les cadres d'un clic. Tout est en pixels du contenu défilant (0 = haut de la feuille).
 * `vue` : { haut, gauche, hauteur, largeur, maxHaut, maxGauche } (position actuelle, taille visible, défilement maximal).
 * `cible` : { haut, bas, gauche, droite } = le cadre à montrer (ou l'enveloppe des cadres du choix). `avant` (facultatif) : le cadre du numéro du bon posé sur la page JUSTE AVANT celle de la ligne.
 * `hautPage` (facultatif) : le défilement qui montre le haut de la page de la cible (comme ‹ › ; la page entière à 100 %).
 * Règle : (a) le bon et la ligne tiennent ensemble dans la hauteur visible : les deux ; (b) ils ne tiennent pas, mais le haut de la ligne est à moins de DEUX hauteurs visibles du haut du bon :
 * le bon d'abord, en haut, la ligne juste dessous ; (c) au-delà, ou sans bon : la ligne. Une cible déjà entièrement visible ne fait rien bouger ; sinon, si le haut de sa page la montre entière,
 * la vue va au haut de la page (comme avant) ; sinon le cadre est placé au tiers haut de la vue. Renvoie { haut, gauche, regle } (`regle` : 'a', 'b', 'c', 'visible', 'page', 'cadre').
 */
export function vueVersCadres({ vue, cible, avant = null, hautPage = null, marge = 12 }) {
  const borneA = (v, max) => Math.round(Math.min(Math.max(0, max), Math.max(0, v)));
  const tientEn = (r, haut) => r.haut >= haut - 0.5 && r.bas <= haut + vue.hauteur + 0.5;
  const horizontal = (r) => {
    const l = r.droite - r.gauche;
    if (r.gauche >= vue.gauche - 0.5 && r.droite <= vue.gauche + vue.largeur + 0.5) return vue.gauche;
    return borneA(l + 2 * marge <= vue.largeur ? r.gauche - (vue.largeur - l) / 2 : r.gauche - marge, vue.maxGauche);
  };
  if (avant) {
    const ensemble = { haut: Math.min(avant.haut, cible.haut), bas: Math.max(avant.bas, cible.bas), gauche: Math.min(avant.gauche, cible.gauche), droite: Math.max(avant.droite, cible.droite) };
    const h = ensemble.bas - ensemble.haut;
    if (h + 2 * marge <= vue.hauteur) {
      const haut = tientEn(ensemble, vue.haut) ? vue.haut : borneA(ensemble.haut - (vue.hauteur - h) / 2, vue.maxHaut);
      return { haut, gauche: horizontal(ensemble), regle: 'a' };
    }
    if (cible.haut - avant.haut < 2 * vue.hauteur) return { haut: borneA(avant.haut - marge, vue.maxHaut), gauche: horizontal(avant), regle: 'b' };
  }
  const regleLigne = avant ? 'c' : null;
  const gauche = horizontal(cible);
  if (tientEn(cible, vue.haut)) return { haut: vue.haut, gauche, regle: regleLigne ?? 'visible' };
  if (hautPage !== null && tientEn(cible, hautPage)) return { haut: borneA(hautPage, vue.maxHaut), gauche, regle: regleLigne ?? 'page' };
  const h = cible.bas - cible.haut;
  const dessus = h + 2 * marge <= vue.hauteur ? Math.max(marge, Math.min(vue.hauteur / 3, vue.hauteur - h - marge)) : marge;
  return { haut: borneA(cible.haut - dessus, vue.maxHaut), gauche, regle: regleLigne ?? 'cadre' };
}

/**
 * A16 (22/12/2026) : une vue gardée (page, zoom, position) est-elle encore utilisable pour un PDF de `nbPages` pages ? Rend la vue nettoyée { page, zoom, gauche, haut }, ou null
 * (départ normal, jamais d'erreur) : page entière dans 1..nbPages, zoom dans ZOOM_MIN..ZOOM_MAX, positions finies et positives (le navigateur les borne ensuite au défilement possible).
 */
export function vueGardeeValide(vue, nbPages) {
  if (!vue || typeof vue !== 'object' || !Number.isInteger(nbPages) || nbPages < 1) return null;
  const { page, zoom, gauche, haut } = vue;
  if (!Number.isInteger(page) || page < 1 || page > nbPages) return null;
  if (typeof zoom !== 'number' || !Number.isFinite(zoom) || zoom < ZOOM_MIN - 1e-9 || zoom > ZOOM_MAX + 1e-9) return null;
  const pos = (v) => typeof v === 'number' && Number.isFinite(v) && v >= 0 && v <= 1e6;
  if (!pos(gauche) || !pos(haut)) return null;
  return { page, zoom: Math.round(zoom * 100) / 100, gauche: Math.round(gauche), haut: Math.round(haut) };
}

/** Deux appuis du doigt ou du stylet assez proches dans le temps et l'espace comptent comme un double-appui (la souris a son propre double-clic). */
export const estDoubleAppui = (a, b) => !!a && b.t - a.t < 350 && Math.hypot(b.x - a.x, b.y - a.y) < 30;
