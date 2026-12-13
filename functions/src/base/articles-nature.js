// Tri préalable des lignes qui ne sont PAS des articles (brief SIA §14, T2) : frais de port, transport, assurance, loyer… Du pur code, SANS IA : seulement les cas CLAIRS.
// Au moindre doute, la ligne reste un article (décision de Jérôme du 13/12/2026). Rien n'est supprimé : on écrit une PROPOSITION (nature_proposee), qu'une personne peut défaire (« C'est un article »).
// Mots volontairement ABSENTS (ambigus : un vrai article les contient) : forfait, gasoil, palette, pose, deplacement, heure. Les mots sont cherchés ENTIERS (PORTE n'est pas « port »,
// TRANSPORTEUR A ROULEAUX n'est pas « transport », SUPPORT n'est pas « port », TAXEUR n'est pas « taxe »).
import { normaliser } from './suggestions-articles-lots.js';

export const MOTS_FRAIS = Object.freeze(['transport', 'livraison', 'port', 'frais', 'emballage', 'emballages', 'consigne', 'ecoparticipation', 'ecotaxe', 'taxe', 'escompte']);
export const MOTS_CHARGE = Object.freeze(['loyer', 'assurance', 'abonnement', 'cotisation', 'redevance', 'honoraires', 'mutuelle', 'amende']);
export const MOTS_AMBIGUS_INTERDITS = Object.freeze(['forfait', 'gasoil', 'palette', 'pose', 'deplacement', 'heure']);
/** Une désignation longue est une description de produit, pas un libellé de frais : les mots de frais n'y comptent plus. */
const MOTS_MAX_FRAIS = 6;

/**
 * `{ designation, vend, nb_lignes, nb_lignes_sans_quantite_ni_prix }` → `{ nature: 'frais'|'charge', raison }` ou `null` (reste un article).
 * Règles, dans l'ordre : (a) fournisseur qui ne vend que des services : charge ; (b) toutes les lignes de l'article sans quantité ni prix unitaire : frais ;
 * (c) mot de frais entier dans une désignation courte : frais ; (d) mot de charge entier : charge.
 */
export function classerNature({ designation, vend = null, nb_lignes = 0, nb_lignes_sans_quantite_ni_prix = 0 } = {}) {
  if (vend === 'services') return { nature: 'charge', raison: 'fournisseur de services seulement' };
  if (nb_lignes > 0 && nb_lignes_sans_quantite_ni_prix === nb_lignes) return { nature: 'frais', raison: 'ligne sans quantité ni prix unitaire' };
  const mots = normaliser(designation).replace(/\beco (participation|taxe)\b/g, 'eco$1').split(' ').filter(Boolean);
  const mot = (liste) => mots.find((m) => liste.includes(m));
  const f = mot(MOTS_FRAIS);
  if (f && mots.length <= MOTS_MAX_FRAIS) return { nature: 'frais', raison: `libellé de frais : « ${f} »` };
  const c = mot(MOTS_CHARGE);
  if (c) return { nature: 'charge', raison: `libellé de charge : « ${c} »` };
  return null;
}

/** Une liste d'articles à trier → les propositions à écrire : [{ article_fournisseur_id, nature, raison }]. */
export function trierNature(lignes) {
  const sortie = [];
  for (const l of Array.isArray(lignes) ? lignes : []) {
    const r = classerNature(l);
    if (r) sortie.push({ article_fournisseur_id: l.article_fournisseur_id, nature: r.nature, raison: r.raison.slice(0, 160) });
  }
  return sortie;
}
