// La mémoire des catégories dans l'étape « Chantier » (24/12/2026, migration 190). Aucune règle ici : la base (v_categories_facture) dit ce qui est suggéré ; ce fichier range et nomme.
import { motCategorie } from './affectation-mots.js';
import { MOTS_LIEN_CATEGORIE_ARTICLE, MOTS_LIEN_CATEGORIE_ARTICLE_AUTO } from '../regles/textes.js';

export const MOTS_HABITUDE = Object.freeze({
  marqueListe: '(d’habitude)',
  /** Sous la case d'une ligne : son habitude, et ce qui vaut tant que personne ne clique (`sansClic` : la catégorie du bon ou de la facture, null si rien n'est choisi au-dessus). */
  sousLaLigne: (habitude, sansClic) => `D’habitude : ${habitude}. Sans clic, la ligne reste ${sansClic ? `en ${sansClic}` : 'à choisir'}.`,
  etoileAilleurs: 'L’étoile se règle sur la ligne de l’article.',
  // 232 : la catégorie DÉDUITE du compte de l'article (aucun lien d'article ne la porte) : « suggéré », le mot de l'étape « Comptes ». Rien d'autre ne change.
  marqueListeSuggere: '(suggéré)',
  sousLaLigneSuggere: (categorie, sansClic) => `Suggéré : ${categorie}. Sans clic, la ligne reste ${sansClic ? `en ${sansClic}` : 'à choisir'}.`,
});

/**
 * 232 : la catégorie proposée à cet endroit est-elle DÉDUITE (du compte de l'article), et non une habitude ? Une ligne : proposée sans lien (`lien_id` vide). Un bon ou toute la facture :
 * proposée, et aucune ligne en dessous n'a un lien vers cette catégorie. Base sans 232 : une proposition a toujours un lien, donc jamais « déduite ».
 */
export function categorieDeduite(rangees, endroit) {
  if (!Array.isArray(rangees)) return false;
  const r = rangees.find((x) => x.endroit === endroit);
  if (!r || r.etat !== 'propose') return false;
  if (r.ligne_id) return !r.lien_id;
  return !rangees.some((x) => x.ligne_id && x.lien_id && x.lien_categorie === r.categorie && (r.endroit === 'facture' || x.bon_numero === r.bon_numero));
}

/** Les rangées de la vue, par endroit (`facture`, `bon:<numéro>`, `ligne:<id>`) ; null : base sans 190. */
export const categoriesParEndroit = (rangees) => (Array.isArray(rangees) ? new Map(rangees.map((r) => [r.endroit, r])) : null);

/** Les liens que l'étoile attend (etoile-lien.js) : un par LIGNE (un lien = un article). La clé d'attente est celle de l'article : deux lignes du même article ont le même réglage. */
export function liensDesCategories(rangees, { automatique = false } = {}) {
  if (!Array.isArray(rangees)) return null;
  return rangees.filter((r) => r.ligne_id).map((r) => ({ endroit: r.endroit, cle: `categorie:${r.cle ?? r.endroit}`, texte_lu: r.designation || 'ligne sans désignation', article: r.designation || null, valeur: motCategorie(r.lien_categorie), fournisseur: r.fournisseur, mots: automatique ? MOTS_LIEN_CATEGORIE_ARTICLE_AUTO : MOTS_LIEN_CATEGORIE_ARTICLE,
    lien_id: r.lien_id ?? null, choix_id: r.lien_categorie ?? null, mode_ia: r.mode_ia ?? null, validations_de_suite: Number(r.validations_de_suite ?? 0), retenable: r.retenable === true }));
}
