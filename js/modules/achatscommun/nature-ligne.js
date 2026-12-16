// Étiquette « Article » d'une ligne de facture (LF-a, 16/12/2026 ; remplace l'étiquette « Frais / Charge » de 090). Textes purs, testés, partagés par la facture
// (Examiner : tableau « Les lignes » et fenêtre du crayon) et, plus tard, par la liste Articles (même case, mêmes phrases).
// Règle : à l'écran, une ligne porte l'étiquette « Article » ou rien. Les valeurs de stockage (`article`, et `frais` pour « pas un article ») ne s'affichent jamais.

/** Sous la case « Article » du crayon, toujours. */
export const PHRASE_CHOIX_FOURNISSEUR = 'Le choix vaut pour cette ligne sur toutes les factures de ce fournisseur.';
/** Messages après l'enregistrement de la case seule. */
export const MESSAGE_ETIQUETTE_POSEE = 'Étiquette « Article » posée.';
export const MESSAGE_ETIQUETTE_RETIREE = 'Étiquette « Article » retirée : la ligne compte seulement dans le total.';
/** Repli d'un refus de la porte sans phrase utilisable. */
export const PHRASE_CHANGEMENT_IMPOSSIBLE = 'Le changement n’a pas pu être fait.';
/** Ligne d'état sous « Les lignes » et rangée du crayon d'une ligne non reliée : les bulles du « – ⓘ ». */
export const BULLE_AUCUNE_LIGNE_RELIEE = 'Les lignes de cette facture ne sont pas encore reliées à des articles : on ne peut pas encore dire lesquelles sont des articles.';
export const BULLE_ETIQUETTES_PANNE = 'Les étiquettes n’ont pas pu être lues : recharge la page.';
export const BULLE_ETIQUETTES_ABSENTES = 'Pas encore possible avec cette base.';
export const BULLE_LIGNE_NON_RELIEE = 'Cette ligne n’est reliée à aucun article.';
/** Libellé de la ligne d'état (« Étiquette « Article » : – ⓘ »). */
export const LIBELLE_ETAT_ETIQUETTES = 'Étiquette « Article » : ';

/** « N lignes de cette facture ne sont reliées à aucun article… » (une ligne : au singulier). */
export function bulleLignesNonReliees(n) {
  return n === 1
    ? '1 ligne de cette facture n’est reliée à aucun article : pour elle, on ne peut pas dire si c’est un article.'
    : `${n} lignes de cette facture ne sont reliées à aucun article : pour elles, on ne peut pas dire si ce sont des articles.`;
}

/**
 * La bulle de la ligne d'état « Étiquette « Article » : – ⓘ », ou null quand toutes les lignes (hors lignes ignorées) sont reliées et lues.
 * `etat` : 'ok' | 'panne' | 'absente' ; `inconnues` : lignes dont on ne sait pas si ce sont des articles ; `total` : lignes comptées (hors lignes ignorées).
 */
export function bulleEtatEtiquettes({ etat, inconnues, total }) {
  if (etat === 'panne') return total > 0 ? BULLE_ETIQUETTES_PANNE : null;
  if (etat === 'absente') return total > 0 ? BULLE_ETIQUETTES_ABSENTES : null;
  if (!(inconnues > 0)) return null;
  return inconnues >= total ? BULLE_AUCUNE_LIGNE_RELIEE : bulleLignesNonReliees(inconnues);
}

/** Case « Article » grisée d'un article déjà rangé dans un article interne (ou en suggestion de l'IA). */
export function phraseRapprochee(nom) {
  const n = String(nom ?? '').trim();
  return n
    ? `Cet article est rapproché de « ${n} » : défais d’abord ce rapprochement, puis retire l’étiquette.`
    : 'Cet article est déjà rangé dans un article interne : défais d’abord ce rapprochement, puis retire l’étiquette.';
}

const MOTS_CACHES = /\b(frais|charges?)\b/i;
const RAISON_REGLE_MOT = /^libellé de (?:frais|charge)\s*:\s*«\s*(.+?)\s*»\s*\.?$/i;
const RAISON_FOURNISSEUR_AUTRE_CHOSE = 'le fournisseur est réglé sur « Autre chose »';
const nettoyer = (r) => String(r ?? '').trim().replace(/[.\s]+$/, '');

/**
 * Sous la case « Article » décochée : pourquoi la ligne n'a pas l'étiquette, sans jamais dire les mots de stockage. Rend null quand il n'y a rien à dire
 * (choix d'une personne, aucune raison gardée).
 * - tri automatique (`regle`) : « Pas un article d'après le tri automatique : la désignation commence par « X ». », ou le réglage « Autre chose » du fournisseur,
 *   ou la raison telle quelle ; si un mot caché reste, la phrase seule.
 * - IA (`ia`) : « Pas un article d'après l'IA : <raison>. » (texte libre de l'IA qui décrit la ligne : affiché tel quel).
 */
export function phraseSansEtiquette({ origine, raison } = {}) {
  const r = nettoyer(raison);
  if (!r || origine === 'personne') return null;
  if (origine === 'ia') return `Pas un article d’après l’IA : ${r}.`;
  if (origine !== 'regle') return null;
  const mot = RAISON_REGLE_MOT.exec(r);
  if (mot) return `Pas un article d’après le tri automatique : la désignation commence par « ${mot[1]} ».`;
  if (r === RAISON_FOURNISSEUR_AUTRE_CHOSE) return 'Pas un article : ce fournisseur est réglé sur « Autre chose » (fiche du fournisseur).';
  const phrase = `Pas un article d’après le tri automatique : ${r}.`;
  return MOTS_CACHES.test(phrase) ? 'Pas un article d’après le tri automatique.' : phrase;
}
