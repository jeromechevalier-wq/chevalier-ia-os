// Code partagé des modules Achats (C9, 30/11/2026, règle de Jérôme « cohérence entre les écrans ») : le seuil de l'écart en rouge et l'arrondi du surcoût, les MÊMES
// dans Statistiques > Prix et hausses (colonne « Écart », phrase du surcoût) et dans la fenêtre « Groupe » des Articles (bande verte ou rouge, ligne du surcoût).
// Déplacés depuis tableauachats/prix.js et tableauachats/hausses-logique.js, qui les réexportent. Aucune base, aucun écran.

/** A87 : à partir de cet écart entre le moins cher et le plus cher (en %), l'écart est en rouge. 5 % : décision de Jérôme du 30/11 ; plus tard réglable par article interne (idée 19). */
export const SEUIL_ECART_FORT = 5;
/** Écart arrondi à 0,1 % comme il est affiché (formater « pourcent1 »). */
export const ecartArrondi = (pct) => (Number.isFinite(pct) ? Math.round(pct * 10) / 10 : null);
/** Vrai si l'écart (en %) doit être en rouge : SEUIL_ECART_FORT ou plus, jugé sur la valeur ARRONDIE à 0,1 % telle qu'affichée (décision de Jérôme du 06/12/2026 : 4,96 % s'affiche 5,0 % donc rouge, partout). */
export const ecartFort = (pct) => Number.isFinite(pct) && ecartArrondi(pct) >= SEUIL_ECART_FORT;

/**
 * Variation en % de `avant` à `apres`, arrondie à 0,1 %. Les prix sont comptés en millionièmes d'euro entiers et on multiplie avant de diviser :
 * sinon un demi exact (31,25 %) tombe juste à côté et l'arrondi perd un dixième.
 */
export function variationAuDixieme(avant, apres) {
  const base = Math.round(avant * 1e6);
  return Math.round(((Math.round(apres * 1e6) - base) * 1000) / base) / 10;
}

/** Surcoût arrondi pour l'affichage : à l'euro sous 100 €, à la dizaine sous 1 000 €, à la centaine au-delà. Le montant lui-même vient de la base (v_hausses_cartes.surcout_an). */
export function arrondiSurcout(n) {
  if (!Number.isFinite(n) || n <= 0) return 0;
  const pas = n >= 1000 ? 100 : n >= 100 ? 10 : 1;
  return Math.round(n / pas) * pas;
}
