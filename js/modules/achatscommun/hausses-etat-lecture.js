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

/** 043 : une ligne de v_hausses_etat, en données sûres (nombres, booléens, textes). */
export const enEtatHausse = (x) => ({
  article_fournisseur_id: String(x.article_fournisseur_id), nb_dates: nombre(x.nb_dates) ?? 0, date_premier: texte(x.date_premier), date_dernier: texte(x.date_dernier),
  prix_premier: nombre(x.prix_premier), prix_dernier: nombre(x.prix_dernier), variation_pct: nombre(x.variation_pct), article_reference_id: texte(x.article_reference_id),
  coefficient: nombre(x.coefficient), en_hausse: x.en_hausse === true, a_traiter: x.a_traiter === true, decision_id: texte(x.decision_id), decision: texte(x.decision),
  prix_decision: nombre(x.prix_decision), date_prix_decision: texte(x.date_prix_decision), reference_decision: texte(x.reference_decision),
  coefficient_decision: nombre(x.coefficient_decision), decide_par: texte(x.decide_par), decide_le: texte(x.decide_le),
});
