// Module Achats (commun) : la lecture de l'état des hausses (v_hausses_etat, migration 043) : nom de la vue, colonnes lues, conversion d'une ligne en données sûres. LOGIQUE PURE,
// DÉPLACÉE telle quelle de tableauachats/colonnes.js (PR « pastilles par fournisseur », 06/12/2026) : la fiche de l'article lit la même vue sans importer tableauachats.
import { nombre } from './formats-prix.js';

// 043 (idée 13) : l'état des hausses calculé par la base (prix, en hausse, décision en cours, à traiter), pour la zone de décision des cartes de « Prix et hausses ».
export const VUE_HAUSSES = 'v_hausses_etat';

// Ce `texte` est volontairement DIFFÉRENT de celui de negociations-lignes.js (null/undefined seulement, ne vide pas les blancs) : ne jamais les fusionner.
const texte = (v) => (v === null || v === undefined ? null : String(v));
// 043 : decide_par est une adresse e-mail (seule exception de cet écran) : elle ne sert qu'à écrire « par toi » ou « par <prénom> », jamais affichée en entier.
export const COLONNES_HAUSSES = ['article_fournisseur_id', 'nb_dates', 'date_premier', 'date_dernier', 'prix_premier', 'prix_dernier', 'variation_pct', 'article_reference_id', 'coefficient',
  'en_hausse', 'a_traiter', 'decision_id', 'decision', 'prix_decision', 'date_prix_decision', 'reference_decision', 'coefficient_decision', 'decide_par', 'decide_le'];

// 131 (« en hausse » sans seuil, 19/12/2026) : un article est en hausse dès que le prix du dernier jour dépasse celui du jour d'achat d'AVANT, aussi peu que ce soit (la base le dit :
// en_hausse). Ce prix d'avant et sa date vivent dans une vue à part, v_hausses_avant (une colonne de plus dans v_hausses_etat casserait le rejeu des migrations d'avant) ; ils servent à la
// phrase « Le prix est passé de … à … » et à la vérification de la carte. Lecture DE SECOURS : vue absente (131 pas installée) ou panne = pas de prix d'avant (null), jamais une erreur.
export const VUE_HAUSSES_AVANT = 'v_hausses_avant';
export const COLONNES_AVANT = ['article_fournisseur_id', 'date_avant', 'prix_avant'];

/** 131 : le prix et la date d'avant le dernier jour, par article (Map identifiant -> { prix_avant, date_avant }), ou null (vue absente, lecture tronquée, panne). `lire(vue, options)` : la lecture de la base ; `ids` : seulement ces articles (tous si absent). Seule la reconnexion remonte. */
export async function lireAvant(lire, ids = null) {
  try {
    const r = await lire(VUE_HAUSSES_AVANT, { colonnes: [...COLONNES_AVANT], ...(ids ? { filtres: [['article_fournisseur_id', 'in', ids]] } : {}), tri: ['article_fournisseur_id'] });
    if (!r || r.tronque) return null;
    return new Map((r.lignes ?? []).map((x) => [String(x.article_fournisseur_id), { prix_avant: nombre(x.prix_avant), date_avant: texte(x.date_avant) }]));
  } catch (e) {
    if (e?.code === 'reconnexion') throw e;
    return null;
  }
}

/** 131 : les états de hausses avec leur prix d'avant (prix_avant, date_avant) ; sans lecture de l'avant (null), ils restent tels quels (prix_avant null). */
export const joindreAvant = (etats, avant) => (etats && avant ? etats.map((e) => ({ ...e, ...(avant.get(e.article_fournisseur_id) ?? { prix_avant: null, date_avant: null }) })) : etats); // vue lue mais article absent : prix_avant null (« – ⓘ »)

/** 043 : une ligne de v_hausses_etat, en données sûres (nombres, booléens, textes). */
export const enEtatHausse = (x) => ({
  article_fournisseur_id: String(x.article_fournisseur_id), nb_dates: nombre(x.nb_dates) ?? 0, date_premier: texte(x.date_premier), date_dernier: texte(x.date_dernier),
  prix_premier: nombre(x.prix_premier), prix_dernier: nombre(x.prix_dernier), variation_pct: nombre(x.variation_pct), article_reference_id: texte(x.article_reference_id),
  coefficient: nombre(x.coefficient), en_hausse: x.en_hausse === true, a_traiter: x.a_traiter === true, decision_id: texte(x.decision_id), decision: texte(x.decision),
  prix_decision: nombre(x.prix_decision), date_prix_decision: texte(x.date_prix_decision), reference_decision: texte(x.reference_decision),
  coefficient_decision: nombre(x.coefficient_decision), decide_par: texte(x.decide_par), decide_le: texte(x.decide_le),
});
