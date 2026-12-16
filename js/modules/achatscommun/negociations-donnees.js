// Code partagé des modules Achats (négociation des hausses, partie 1, 01/12/2026) : LIRE les négociations (migration 048). Lecture seule, colonnes nommées, tri obligatoire.
// Les quatre vues de 048 (ouvertes au navigateur par LECTURES_NAVIGATEUR de functions/src/base/porte-base.js) :
//   - v_negociations : une ligne par décision « À négocier », son état, ses prix et « En jeu sur un an » (écran Négociations, fiche du fournisseur) ;
//   - v_negociations_totaux : les totaux par fournisseur et pour l'espace (fiche du fournisseur, case Dirigeant) ;
//   - v_negociations_a_traiter : le compteur du menu (lit seulement les tables : rapide, relecture Fable C9) ;
//   - v_resultats_decisions : l'historique des résultats notés (rien n'est effacé).
// Et la vue légère de 106 : v_negociations_etats (l'état et les dates seulement, sans le surcoût), lue par les statuts des fournisseurs (statuts-fournisseurs.js) ;
// sans elle, ils relisent v_negociations.
// Vue absente (la base de l'espace n'a pas encore 048) : résultat vide, sans erreur (l'écran montre son cas vide). Une lecture tronquée lève une erreur.
// La couche d'accès est chargée à la demande : ce fichier se teste par node avec un faux client (sans Firebase). Les écrans viennent dans la PR B.

const acces = () => import('../../os/acces-base.js');
export const VUE_NEGOCIATIONS = 'v_negociations';
/** 106 (PERF1 · P3) : les douze colonnes d'état de v_negociations, mêmes lignes, sans le calcul du surcoût. */
export const VUE_NEGOCIATIONS_ETATS = 'v_negociations_etats';
export const VUE_NEGOCIATIONS_TOTAUX = 'v_negociations_totaux';
export const VUE_NEGOCIATIONS_A_TRAITER = 'v_negociations_a_traiter';
export const VUE_RESULTATS_DECISIONS = 'v_resultats_decisions';

export const COLONNES_NEGOCIATIONS = Object.freeze(['decision_id', 'article_fournisseur_id', 'fournisseur_id', 'fournisseur', 'designation', 'reference_fournisseur', 'unite_prix',
  'decide_par', 'decide_le', 'decision_archivee_le', 'resultat_id', 'resultat', 'prix_obtenu', 'date_fin', 'note', 'saisi_par', 'saisi_le', 'etat', 'terminee_sans_resultat',
  'fin_le', 'depuis', 'jours_depuis', 'en_retard', 'prix_avant', 'date_avant', 'prix_moyen_avant', 'mois_couverts_avant', 'quantite_periode', 'mois_couverts', 'quantite_an',
  'surcout_an', 'surcout_an_moyen', 'economies_an', 'economies_an_moyen', 'en_jeu_an', 'en_jeu_an_moyen', 'genre_en_jeu', 'reference_decision_id']);
export const COLONNES_NEGOCIATIONS_TOTAUX = Object.freeze(['fournisseur_id', 'fournisseur', 'total', 'nb_a_negocier', 'surcout_a_negocier_an', 'surcout_a_negocier_an_moyen',
  'nb_negociees', 'nb_fournisseurs_negocies', 'economies_an', 'economies_an_moyen', 'nb_sans_economies']);
export const COLONNES_RESULTATS_DECISIONS = Object.freeze(['id', 'decision_id', 'article_fournisseur_id', 'fournisseur_id', 'fournisseur', 'designation', 'reference_fournisseur',
  'resultat', 'prix_obtenu', 'date_fin', 'note', 'prix_avant', 'date_avant', 'prix_moyen_avant', 'mois_couverts_avant', 'saisi_par', 'saisi_le', 'par_ou', 'remplace_id',
  'archive_le', 'archive_par']);

async function clientParDefaut() {
  const a = await acces();
  await a.connexionPrete();
  return a.clientBase();
}
const propres = (ids) => [...new Set((ids ?? []).filter((id) => id !== null && id !== undefined && String(id).trim() !== '').map(String))];
/** Une vue absente (base de l'espace sans 048, ou Supabase) : 404, relation inconnue ou lecture refusée (même règle que vueAbsente de periode-base.js).
 *  Toute autre erreur est une panne : elle remonte. */
export const vueAbsente = (e) => Boolean(e && typeof e === 'object' && (e.statut === 404 || e.codeServeur === 'relation_inconnue' || e.codeServeur === 'lecture_refusee'));

async function lireVue(vue, options, client, quoi) {
  const c = client ?? (await clientParDefaut());
  let r;
  try { r = await c.lire(vue, options); } catch (e) { if (vueAbsente(e)) return []; throw e; }
  if (r?.tronque) throw new Error(`Lecture ${quoi} incomplète`);
  return r?.lignes ?? [];
}

/**
 * Les négociations de l'espace (lignes brutes de v_negociations), triées par décision. `fournisseurs` donné (même vide) : seulement ces fournisseurs ;
 * `articles` donné : seulement ces articles. Vue absente : liste vide.
 */
export async function lireNegociations({ fournisseurs, articles } = {}, client) {
  const filtres = [];
  if (fournisseurs !== undefined && fournisseurs !== null) { const f = propres(fournisseurs); if (f.length === 0) return []; filtres.push(['fournisseur_id', 'in', f]); }
  if (articles !== undefined && articles !== null) { const a = propres(articles); if (a.length === 0) return []; filtres.push(['article_fournisseur_id', 'in', a]); }
  return lireVue(VUE_NEGOCIATIONS, { colonnes: [...COLONNES_NEGOCIATIONS], ...(filtres.length ? { filtres } : {}), tri: ['decision_id'] }, client, 'des négociations');
}

/** Les totaux (v_negociations_totaux) : { espace: ligne totale ou null, parFournisseur: Map identifiant → ligne }. Vue absente : vide. */
export async function lireTotauxNegociations(client) {
  const lignes = await lireVue(VUE_NEGOCIATIONS_TOTAUX, { colonnes: [...COLONNES_NEGOCIATIONS_TOTAUX], tri: ['fournisseur_id'] }, client, 'des totaux des négociations');
  const espace = lignes.find((l) => l.total === true) ?? null;
  return { espace, parFournisseur: new Map(lignes.filter((l) => l.total !== true && l.fournisseur_id).map((l) => [String(l.fournisseur_id), l])) };
}

/**
 * Le nombre jaune « Négociations » du menu : les négociations « À négocier » et « En discussion » (v_negociations_a_traiter, 048 : son « à négocier » regroupe les deux),
 * comptées par la base (aucune ligne lue). Le SEUL calcul de ce nombre : l'ouverture du menu (index.js des modules) et le recompte après un geste (recompterNegociations de
 * periode-base.js) passent tous les deux par ici. C'est le même nombre que « N à traiter » de l'en-tête de l'écran. PR 3a (03/12/2026) : les contestations ne sont plus comptées
 * (l'écran ne les lit plus : sinon le nombre jaune et « N à traiter » pourraient différer). Vue absente : null (jamais un faux 0). Une panne remonte.
 */
export async function compterNegociations(client) {
  const c = client ?? (await clientParDefaut());
  let n;
  try {
    n = await c.compter(VUE_NEGOCIATIONS_A_TRAITER, 'decision_id');
  } catch (e) {
    if (vueAbsente(e)) return null;
    throw e;
  }
  return Number.isInteger(n) && n >= 0 ? n : null;
}

/** L'historique des résultats d'une ou plusieurs décisions (v_resultats_decisions), du plus ancien au plus récent. Vue absente : liste vide. */
export async function lireResultatsDecisions(decisions, client) {
  const ids = propres(decisions);
  if (ids.length === 0) return [];
  return lireVue(VUE_RESULTATS_DECISIONS, { colonnes: [...COLONNES_RESULTATS_DECISIONS], filtres: [['decision_id', 'in', ids]], tri: ['decision_id', 'saisi_le', 'id'] },
    client, 'de l’historique des résultats');
}

/** TOUT l'historique des résultats notés (archives comprises), pour la sauvegarde du module (Réglages) : du plus ancien au plus récent. Vue absente : liste vide. */
export async function lireTousResultatsDecisions(client) {
  return lireVue(VUE_RESULTATS_DECISIONS, { colonnes: [...COLONNES_RESULTATS_DECISIONS], tri: [{ col: 'saisi_le', asc: true }, 'id'] }, client, 'de l’historique des résultats');
}

// PERF1 · P5 (16/12/2026) : la lecture des lettres A, B, C (table, colonnes, tri), à UN seul endroit : lue par l'écran (negociation-fournisseur-donnees.js la réexporte
// telle quelle) ET par le serveur (achatsfactures/lectures-page.js, action `page_facture`).
export const VUE_FACTURES_FOURNISSEURS = 'v_td_fournisseurs_factures';
export const COLONNES_FACTURES_LETTRES = Object.freeze(['facture_id', 'fournisseur_id', 'fournisseur', 'date_ref', 'montant_ht']);
export const TRI_FACTURES_LETTRES = Object.freeze([Object.freeze({ col: 'date_ref', asc: false }), 'facture_id']);
