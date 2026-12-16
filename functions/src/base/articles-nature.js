// Tri préalable des lignes qui ne sont PAS des articles (brief SIA §14, T2) : frais de port, transport, assurance, loyer… Du pur code, SANS IA : seulement les cas CLAIRS.
// Au moindre doute, la ligne reste un article (décision de Jérôme du 13/12/2026). Rien n'est supprimé : on écrit une PROPOSITION (nature_proposee), qu'une personne peut défaire (« C'est un article »).
// Mots volontairement ABSENTS (ambigus : un vrai article les contient) : forfait, gasoil, palette, pose, deplacement, heure, emballage, assurance, redevance, mutuelle, amende.
// Le mot ne classe que s'il est le PREMIER mot de la désignation (un libellé de frais commence par son nom : « Transport camion », « Frais de port » ; un produit commence par le produit :
// « Chariot de transport », « Béton frais », « Câble port USB », « Harnais assurance »). Mots ENTIERS (PORTE n'est pas « port », SUPPORT n'est pas « port »).
import { normaliser } from './suggestions-articles-lots.js';

export const MOTS_FRAIS = Object.freeze(['transport', 'livraison', 'port', 'frais', 'camionnage', 'franco', 'consigne', 'consignee', 'deconsigne', 'ecoparticipation', 'ecocontribution', 'ecotaxe', 'taxe', 'taxes', 'remise', 'rabais', 'ristourne', 'escompte', 'acompte', 'indexation', 'debours']);
export const MOTS_CHARGE = Object.freeze(['honoraires', 'cotisation', 'abonnement', 'loyer', 'location', 'formation']);
export const MOTS_AMBIGUS_INTERDITS = Object.freeze(['forfait', 'gasoil', 'palette', 'pose', 'deplacement', 'heure']);
/** Une désignation longue est une description de produit, pas un libellé de frais : les mots de frais n'y comptent plus. */
const MOTS_MAX_FRAIS = 6;

/**
 * Raison de l'ANCIENNE règle (a) (« fournisseur qui ne vend que des services : charge »), retirée du code par la migration 110 (spec 13, 16/12/2026) : la vue v_articles_nature
 * regarde maintenant elle-même le réglage du fournisseur. Gardée pour reconnaître les propositions déjà écrites avec cette raison (périmées : aucune donnée effacée) ;
 * le texte de 110_vend_fournisseur.sql contient exactement cette chaîne (test C3 de tests/articles-nature.test.js).
 */
export const RAISON_VEND_PERIMEE = 'fournisseur de services seulement';

/**
 * `{ designation, vend, nb_lignes, nb_lignes_sans_quantite_ni_prix }` → `{ nature: 'frais'|'charge', raison }` ou `null` (reste un article).
 * Règles, dans l'ordre : (b) toutes les lignes de l'article sans quantité ni prix unitaire : frais ; (c) premier mot = mot de frais, désignation courte : frais ;
 * (d) premier mot = mot de charge : charge. `vend` est IGNORÉ depuis 110 (l'ancienne règle (a) vit dans la vue v_articles_nature, à un seul endroit).
 */
export function classerNature({ designation, nb_lignes = 0, nb_lignes_sans_quantite_ni_prix = 0 } = {}) {
  if (nb_lignes > 0 && nb_lignes_sans_quantite_ni_prix === nb_lignes) return { nature: 'frais', raison: 'ligne sans quantité ni prix unitaire' };
  const mots = normaliser(designation).replace(/\beco (participation|contribution|taxe)\b/g, 'eco$1').split(' ').filter(Boolean);
  const premier = mots[0];
  if (MOTS_FRAIS.includes(premier) && mots.length <= MOTS_MAX_FRAIS) return { nature: 'frais', raison: `libellé de frais : « ${premier} »` };
  if (MOTS_CHARGE.includes(premier) && mots.length <= MOTS_MAX_FRAIS) return { nature: 'charge', raison: `libellé de charge : « ${premier} »` };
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
