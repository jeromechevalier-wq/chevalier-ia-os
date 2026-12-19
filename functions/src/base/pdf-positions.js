// Positions du texte d'un PDF (PR 12c-1, 19/12/2026) : module PUR (il n'importe rien), déplacé À L'IDENTIQUE de previsionnel-balance-pdf.js (PR 12b) pour que la lecture des factures
// et celle du Prévisionnel s'en servent sans import circulaire. `vueDePage` est le calcul de `vue` qui était écrit dans `extrairePages`.

/**
 * Les morceaux de texte d'une page, rangés par rangées (de haut en bas, puis de gauche à droite) avec leur position : [[{ x, w, t, y, h }]]. Même regroupement que `rangsDePage` (lecteur des factures).
 * `x`, `w`, `t` sont lus par la balance ; PR 12 ajoute `y` (ligne de base) et `h` (hauteur du texte), et, si `vue` est donnée (`vue` : { largeur, hauteur, rectangle([x1, y1, x2, y2]) → [x1, y1, x2, y2] de la page
 * vue à l'écran, avec sa rotation, origine en haut à gauche }), `cadre` : le morceau en fractions de la page { x, y, l, h } et `dir` (le sens d'écriture à l'écran), pour que le surlignage retrouve le chiffre.
 */
export function rangeesAvecPositions(items, vue = null) {
  const morceaux = items.filter((i) => i.str?.trim()).map((i) => {
    const m = { x: i.transform[4], y: i.transform[5], w: Number.isFinite(i.width) ? i.width : 0, t: i.str.trim() };
    m.h = Number.isFinite(i.height) && i.height > 0 ? i.height : Math.abs(i.transform[3]) || 8;
    if (vue && !i.transform[1] && !i.transform[2]) { const c = cadreDuMorceau(m, vue); m.cadre = c.cadre; m.dir = vue.dir; }   // un morceau tourné dans la page : aucun cadre
    return m;
  }).sort((a, b) => b.y - a.y);
  const rangs = [];
  let ancre = null;
  for (const m of morceaux) {
    if (ancre === null || ancre - m.y > 2.5) { rangs.push([]); ancre = m.y; }
    rangs.at(-1).push(m);
  }
  return rangs.map((r) => r.sort((a, b) => a.x - b.x));
}
/** Le rectangle d'un morceau sur la page vue à l'écran, en fractions de la page (marge d'un dixième de la hauteur du texte autour, le trait ne mange pas les chiffres). */
export function cadreDuMorceau(m, vue) {
  const marge = m.h * 0.12;
  const [x1, y1, x2, y2] = vue.rectangle([m.x - marge, m.y - 0.22 * m.h - marge, m.x + m.w + marge, m.y + 0.9 * m.h + marge]);
  const gauche = Math.min(x1, x2), haut = Math.min(y1, y2);
  const borne = (v) => Math.min(1, Math.max(0, v));
  const arrondi = (v) => Math.round(borne(v) * 10000) / 10000;
  const x = arrondi(gauche / vue.largeur), y = arrondi(haut / vue.hauteur);
  return { cadre: { x, y, l: arrondi(arrondi(Math.max(x1, x2) / vue.largeur) - x), h: arrondi(arrondi(Math.max(y1, y2) / vue.hauteur) - y) } };
}
/** Le sens d'écriture à l'écran selon la rotation de la page : 'gd' (gauche à droite), 'hb' (haut en bas), 'dg', 'bh'. */
export const SENS = { 0: 'gd', 90: 'hb', 180: 'dg', 270: 'bh' };

/** La « vue » d'une page de pdfjs (sa taille à l'écran, le sens d'écriture, la conversion d'un rectangle), telle que `rangeesAvecPositions` l'attend. Même calcul qu'avant son déplacement. */
export function vueDePage(page) {
  const v = page.getViewport({ scale: 1 });
  return { largeur: v.width, hauteur: v.height, dir: SENS[((Number(page.rotate) % 360) + 360) % 360] ?? 'gd', rectangle: (r) => v.convertToViewportRectangle(r) };
}
