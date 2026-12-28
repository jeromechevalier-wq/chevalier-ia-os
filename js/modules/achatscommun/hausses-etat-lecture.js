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

// 131 (« en hausse » sans seuil, 19/12/2026) puis 132 (la hausse reste visible tant qu'elle n'est pas décidée, 20/12/2026) : un article est en hausse dès que le prix du dernier jour dépasse son PRIX D'AVANT,
// aussi peu que ce soit ; le prix d'avant est le prix du dernier jour d'achat dont le prix DIFFÈRE du dernier prix (10 -> 12 -> 12 : avant 10, passage le premier achat à 12). La base le dit (en_hausse).
// Ce prix d'avant, sa date et la date du passage vivent dans une vue à part, v_hausses_passage (une colonne de plus dans v_hausses_etat casserait le rejeu des migrations d'avant) ; ils servent à la
// phrase « Le prix est passé de … à … », à la vérification de la carte, à « Hausse sur un an » et aux lignes « ancien -> nouveau » des Négociations : UNE seule définition pour tous les écrans.
// Lecture DE SECOURS : vue absente (132 pas installée) ou panne = pas de prix d'avant (null), jamais une erreur.
/** Ancienne vue du prix d'avant (131), gardée ouverte à la porte une version de plus pour les écrans déjà chargés ; plus lue par cet écran (relecture C3). */
export const VUE_HAUSSES_AVANT_ANCIENNE = 'v_hausses_avant';
export const VUE_HAUSSES_PASSAGE = 'v_hausses_passage';
export const COLONNES_AVANT = ['article_fournisseur_id', 'date_avant', 'prix_avant', 'date_passage'];

/** 132 : le prix d'avant le dernier changement de prix, sa date et la date du passage (le premier achat au prix d'aujourd'hui), par article (Map identifiant -> { prix_avant, date_avant, date_passage }), ou null (vue absente, lecture tronquée, panne). `lire(vue, options)` : la lecture de la base ; `ids` : seulement ces articles (tous si absent). Seule la reconnexion remonte. */
export async function lireAvant(lire, ids = null) {
  try {
    const r = await lire(VUE_HAUSSES_PASSAGE, { colonnes: [...COLONNES_AVANT], ...(ids && ids.length <= 100 ? { filtres: [['article_fournisseur_id', 'in', ids]] } : {}), tri: ['article_fournisseur_id'] });
    if (!r || r.tronque) return null;
    return new Map((r.lignes ?? []).map((x) => [String(x.article_fournisseur_id), { prix_avant: nombre(x.prix_avant), date_avant: texte(x.date_avant), date_passage: texte(x.date_passage) }]));
  } catch (e) {
    if (e?.code === 'reconnexion') throw e;
    return null;
  }
}

/** 131 : les états de hausses avec leur prix d'avant (prix_avant, date_avant) ; sans lecture de l'avant (null), ils restent tels quels (prix_avant null). */
export const joindreAvant = (etats, avant) => (etats && avant ? etats.map((e) => ({ ...e, ...(avant.get(e.article_fournisseur_id) ?? { prix_avant: null, date_avant: null, date_passage: null }) })) : etats); // vue lue mais article absent : prix_avant null (« – ⓘ »)

/** 043 : une ligne de v_hausses_etat, en données sûres (nombres, booléens, textes). */
export const enEtatHausse = (x) => ({
  article_fournisseur_id: String(x.article_fournisseur_id), nb_dates: nombre(x.nb_dates) ?? 0, date_premier: texte(x.date_premier), date_dernier: texte(x.date_dernier),
  prix_premier: nombre(x.prix_premier), prix_dernier: nombre(x.prix_dernier), variation_pct: nombre(x.variation_pct), article_reference_id: texte(x.article_reference_id),
  coefficient: nombre(x.coefficient), en_hausse: x.en_hausse === true, a_traiter: x.a_traiter === true, decision_id: texte(x.decision_id), decision: texte(x.decision),
  prix_decision: nombre(x.prix_decision), date_prix_decision: texte(x.date_prix_decision), reference_decision: texte(x.reference_decision),
  coefficient_decision: nombre(x.coefficient_decision), decide_par: texte(x.decide_par), decide_le: texte(x.decide_le),
});

// Migration 229 (26/12/2026) : les hausses « à vérifier » (les libellés du jour d'avant et du dernier jour n'ont aucun mot en commun). La règle est dans la base (v_hausses_a_verifier) :
// ici, sa lecture et le retrait de ces hausses des hausses à compter ; la pastille et les libellés sont dessinés par a-verifier.js. (Ici, et pas dans un fichier à part : rien de plus au démarrage.)
export const VUE_A_VERIFIER = 'v_hausses_a_verifier';
export const COLONNES_A_VERIFIER = Object.freeze(['article_fournisseur_id', 'libelle_avant', 'libelle_dernier', 'facture_avant_id', 'facture_dernier_id']);
export const TEXTES_A_VERIFIER = Object.freeze({
  pastille: '! À vérifier', titre: 'Libellés sans rapport sous le même code :', factures: 'Voir les deux factures :', avant: 'celle d’avant', dernier: 'la dernière',
  surcout: 'Surcoût sur un an : –', raison: 'Hausse à vérifier : les deux libellés n’ont aucun rapport.',
});

/** Map article → { libelle_avant, libelle_dernier, facture_avant_id, facture_dernier_id }. Lecture de secours : vue absente (229 pas installée) ou panne = Map vide. `lire(vue, demande)`. */
export async function lireAVerifier(lire, ids = null) {
  try {
    const r = await lire(VUE_A_VERIFIER, { colonnes: [...COLONNES_A_VERIFIER], ...(ids && ids.length <= 100 ? { filtres: [['article_fournisseur_id', 'in', ids]] } : {}), tri: ['article_fournisseur_id'] });
    return new Map((r?.lignes ?? []).map((x) => [String(x.article_fournisseur_id), x]));
  } catch (e) {
    if (e?.code === 'reconnexion') throw e;
    console.warn('Achats : hausses à vérifier illisibles', e?.code ?? e?.message);
    return new Map();
  }
}

/** Les lignes de v_hausses_etat : une hausse à vérifier n'est plus comptée (ni « en hausse », ni « à décider ») ; `a_verifier` garde de quoi l'expliquer et s'il fallait la décider. */
export const marquerHausses = (hausses, carte) => (Array.isArray(hausses) && carte?.size
  ? hausses.map((x) => { const v = carte.get(String(x.article_fournisseur_id)); return v ? { ...x, en_hausse: false, a_traiter: false, a_verifier: { ...v, etait_a_traiter: x.a_traiter === true } } : x; })
  : hausses);

/** Les articles d'une sélection (prix.js, evolutionArticles) : pas de pourcentage pour une hausse à vérifier (la moyenne d'un article interne l'ignore aussi). */
export const marquerArticles = (articles, carte) => (carte?.size
  ? articles.map((a) => { const v = carte.get(String(a.article_fournisseur_id)); return v ? { ...a, variation_pct: null, en_hausse: false, a_verifier: v } : a; })
  : articles);

