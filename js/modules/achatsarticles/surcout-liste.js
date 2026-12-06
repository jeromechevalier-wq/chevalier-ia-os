// Colonne « Surcoût sur un an » de la liste « Tous les articles » : logique PURE (aucune lecture, aucun écran).
// Le montant vient de la base, sans nouveau calcul : `surcout_an` de la carte de l'article (v_hausses_cartes, la même valeur que « Surcoût par an » de la fiche d'un article).
//  - Une ligne ARTICLE : le surcoût de cet article. Le moins cher d'un groupe (désigné comme tel par la carte d'un autre article) coûte 0 € en trop.
//  - Une ligne GROUPE (vue « Rapprochés ») : la SOMME des surcoûts de ses articles validés ; si un seul membre n'a pas de chiffre, pas de total (jamais un total partiel).
//  - Rien ne disparaît : une ligne sans chiffre garde sa place et dit pourquoi (« – ⓘ »). Le tri met toujours les valeurs absentes en dernier.
import { arrondiSurcout } from '../achatscommun/ecarts.js';

export const TEXTE_INFO_SURCOUT = 'Ce que l’article coûte en trop sur un an : l’écart entre son prix et celui du moins cher du groupe, multiplié par la quantité achetée. Pour un groupe : la somme de ses articles. Le moins cher du groupe : 0 €.';
export const TEXTE_SURCOUT_EN_LECTURE = 'Surcoût en cours de lecture';
export const TEXTE_SURCOUT_PANNE = 'Les surcoûts n’ont pas pu être lus.';
export const BULLES_SURCOUT = Object.freeze({
  'non-lu': 'Surcoût non lu : réessaie.',
  trop: 'Surcoût non affiché : la liste est trop longue pour être lue en entier. Aucun total partiel n’est montré.',
  'non-groupe': 'Pas de comparaison : cet article n’est pas rapproché d’un autre article. Rapproche-le pour voir ce qu’il coûte en trop.',
  incomplet: 'Pas assez de données pour calculer le surcoût : il manque un prix, une quantité achetée ou un autre article du groupe.',
  'incomplet-groupe': 'Pas assez de données pour calculer le surcoût du groupe : au moins un de ses articles n’a pas de chiffre.',
});

/** Range la Map lue (id → ligne de carte) : { lignes, moinsChers } ; `moinsChers` = les articles désignés comme « moins cher » par une carte (ils coûtent 0 € en trop). */
export function preparerSurcouts(map) {
  const lignes = map instanceof Map ? map : new Map();
  const moinsChers = new Set();
  for (const c of lignes.values()) if (c?.article_moins_cher_id) moinsChers.add(String(c.article_moins_cher_id));
  return { lignes, moinsChers };
}

/**
 * Case d'un ARTICLE. `lus` : undefined (en lecture) | 'panne' | 'trop' | résultat de preparerSurcouts.
 * Rend { etat, montant } : etat = 'lecture' | 'non-lu' | 'trop' | 'non-groupe' | 'incomplet' | 'montant' ; `montant` = le montant exact (euros), seulement pour 'montant'.
 */
export function surcoutArticle(x, lus) {
  if (lus === undefined) return { etat: 'lecture' };
  if (lus === 'panne') return { etat: 'non-lu' };
  if (lus === 'trop') return { etat: 'trop' };
  if (x?.etat !== 'valide') return { etat: 'non-groupe' };
  const id = String(x.article.id);
  const c = lus.lignes.get(id);
  const v = c && c.surcout_an !== null && c.surcout_an !== undefined ? Number(c.surcout_an) : NaN;
  if (Number.isFinite(v)) return { etat: 'montant', montant: Math.max(0, v) };
  if (lus.moinsChers.has(id)) return { etat: 'montant', montant: 0 };
  return { etat: 'incomplet' };
}

/** Case d'une ligne GROUPE (`l.articles` : ses articles validés) : la somme, ou la raison si un membre n'a pas de chiffre. */
export function surcoutGroupe(l, lus) {
  if (lus === undefined || lus === 'panne' || lus === 'trop') return surcoutArticle(null, lus);
  const membres = l?.articles ?? [];
  if (membres.length === 0) return { etat: 'incomplet-groupe' };
  let somme = 0;
  for (const x of membres) {
    const s = surcoutArticle(x, lus);
    if (s.etat !== 'montant') return { etat: 'incomplet-groupe' };
    somme += s.montant;
  }
  return { etat: 'montant', montant: Math.round(somme * 100) / 100 };
}

/** La valeur de tri d'une case : le montant, ou null (absent : toujours en dernier). */
export const valeurTriSurcout = (c) => (c?.etat === 'montant' ? c.montant : null);

/** Texte affiché d'un montant : arrondi comme la fiche (à l'euro sous 100 €, à la dizaine sous 1 000 €, à la centaine au-delà), « 0 € » pour zéro, « ≈ 250 € » sinon. */
export function texteMontantSurcout(montant) {
  const a = arrondiSurcout(montant);
  const t = new Intl.NumberFormat('fr-FR', { style: 'currency', currency: 'EUR', maximumFractionDigits: 0 }).format(a);
  return a === 0 ? t : `≈ ${t}`;
}

/** Texte d'une case pour l'export : le montant (nombre, arrondi comme l'écran) ou null ; la remarque dit pourquoi il manque. */
export function celluleExportSurcout(c) {
  if (c?.etat === 'montant') return { valeur: arrondiSurcout(c.montant), remarque: '' };
  const raison = BULLES_SURCOUT[c?.etat];
  return { valeur: null, remarque: raison ?? 'Surcoût en cours de lecture' };
}
