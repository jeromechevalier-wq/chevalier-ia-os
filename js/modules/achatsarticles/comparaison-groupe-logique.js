// Calcul PUR de la comparaison des fournisseurs d'un groupe (fiche d'un article ET fenêtre « Groupe » : un seul calcul, décision de Jérôme du 06/12/2026, Q3). Aucune base, aucun écran.
import { arrondiSurcout, ecartFort } from '../achatscommun/ecarts.js';

/**
 * Écart d'un article plus cher que le moins cher : { euros, pct, fort } (pct arrondi à 0,1 %, rouge dès 5 % comme Prix et hausses), ou null.
 * `p` : son prix ramené à l'unité de l'article interne ; `prixMin` : le prix du moins cher.
 */
export function ecartDe(p, prixMin) {
  if (!(prixMin > 0) || p === null || p === undefined || !Number.isFinite(p)) return null;
  const pct = Math.round(((p - prixMin) / prixMin) * 1000) / 10;
  return { euros: p - prixMin, pct, fort: ecartFort(pct) };
}

/**
 * « En trop / an » d'un article : le moins cher lui-même : 0 € ; un article comparé : `surcout_an` de la base (v_hausses_cartes) arrondi, seulement si la base compare le MÊME moins cher, pour le
 * même article interne et sur la même période (sinon « – ⓘ »). `cartes` : Map id -> ligne de la base, ou null (lecture impossible). `comparaison` : celle de comparerPrix.
 * Rend { valeur, brut } ou { manque: true, lecture } (`lecture` : la base n'a pas pu être lue).
 */
export function enTropDe({ id, moinsCher, compare, comparaison, cartes, refId, periodeMois }) {
  if (moinsCher) return { valeur: 0 };
  let r = { manque: true, lecture: cartes === null };
  if (compare && cartes) {
    const c = cartes.get(id);
    if (c && c.article_moins_cher_id === comparaison.idMin && c.article_reference_id === refId && c.periode_mois === periodeMois && Number.isFinite(c.surcout_an)) r = { valeur: arrondiSurcout(c.surcout_an), brut: c.surcout_an };
  }
  return r;
}


/**
 * « Premier → dernier prix » de chaque lettre sur la période (euros à l'unité, ceux de la courbe) et la variation en % (arrondie à 0,1 %), pour la fiche ET la fenêtre « Groupe » (règle « rien ne se perd » :
 * le premier prix et la variation des anciennes cartes de la fenêtre restent écrits). `series` : celles de seriesGroupe ({ id, lettre, rang, fournisseur, points: [{ date, prix }] }) ; `fenetre` : { du, au } ;
 * `masques` : articles décochés ou sans courbe. Une lettre sans achat sur la période n'a pas de ligne. Variation `null` : une seule date d'achat (ou premier prix nul).
 */
export function premierDernier(series, fenetre, masques = []) {
  const caches = new Set(masques);
  const dedans = (p) => !fenetre || (p.date >= fenetre.du && p.date <= fenetre.au);
  return (series ?? []).filter((s) => !caches.has(s.id)).map((s) => ({ s, pts: (s.points ?? []).filter(dedans).sort((a, b) => a.date.localeCompare(b.date)) })).filter((x) => x.pts.length > 0)
    .map(({ s, pts }) => {
      const premier = pts[0], dernier = pts[pts.length - 1];
      return { id: s.id, lettre: s.lettre, rang: s.rang ?? 0, premier: premier.prix, dernier: dernier.prix, unite: s.unite ?? '', pct: pts.length >= 2 && premier.prix > 0 ? Math.round(((dernier.prix - premier.prix) / premier.prix) * 1000) / 10 : null };
    });
}
