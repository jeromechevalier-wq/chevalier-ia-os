// Ménage du 05/12/2026 : retirés (plus aucun appelant) lireContestationsFacture et actionContestation.
// Code partagé des modules Achats (négociation des hausses, partie 2, 02/12/2026) : LIRE l'alarme « plus cher que le prix de référence » et les contestations (migration 051).
// Lecture seule, colonnes nommées, tri obligatoire. Les vues de ce fichier (ouvertes au navigateur par LECTURES_NAVIGATEUR de functions/src/base/porte-base.js) :
//   - 'v_lignes_prix_reference' : les lignes d'UNE facture au-dessus du prix de référence de leur article (TOUJOURS lue avec facture_id, jamais en entier) ;
//   - 'v_contestations' : une ligne par contestation (page d'une facture, écran Négociations, sauvegarde) ;
//   - 'v_resultats_contestations' : tout l'historique des résultats notés (sauvegarde du module ; rien n'est effacé).
// Les tables contestations et resultats_contestations ne sont JAMAIS lues en direct. Vue absente (la base de l'espace n'a pas encore 051) : résultat vide, SANS erreur
// (l'écran reste comme avant) ; une panne remonte (l'écran le dit, jamais « rien à signaler ») ; une lecture tronquée lève une erreur.
// La couche d'accès est chargée à la demande : ce fichier se teste par node avec un faux client (sans Firebase).
import { vueAbsente } from './negociations-donnees.js';

const acces = () => import('../../os/acces-base.js');
export const VUE_LIGNES_PRIX_REFERENCE = 'v_lignes_prix_reference';
export const VUE_CONTESTATIONS = 'v_contestations';
// Gardée seulement parce que la liste blanche du serveur (LECTURES_NAVIGATEUR) l'ouvre encore et que le test 3.1c veut un écran qui la nomme : plus aucun appelant. À retirer avec la liste blanche.
export const VUE_CONTESTATIONS_A_TRAITER = 'v_contestations_a_traiter';
export const VUE_RESULTATS_CONTESTATIONS = 'v_resultats_contestations';

export const COLONNES_LIGNES_PRIX_REFERENCE = Object.freeze(['ligne_id', 'facture_id', 'position', 'numero', 'date_facture', 'statut_facture', 'article_fournisseur_id', 'fournisseur_id', 'fournisseur',
  'designation', 'reference_fournisseur', 'unite_prix', 'decision_id', 'resultat_id', 'genre', 'prix_reference', 'fixe_le', 'fixe_par', 'date_fin', 'prix_facture', 'quantite_facturee',
  'ecart_unitaire', 'ecart_montant', 'ecart_pct']);
export const COLONNES_CONTESTATIONS = Object.freeze(['contestation_id', 'ligne_id', 'facture_id', 'numero', 'date_facture', 'article_fournisseur_id', 'fournisseur_id', 'fournisseur', 'designation',
  'reference_fournisseur', 'unite_prix', 'prix_negocie', 'negocie_le', 'prix_facture', 'quantite', 'ecart_unitaire', 'ecart_pct', 'montant_demande', 'conteste_par', 'conteste_le', 'depuis',
  'jours_depuis', 'resultat_id', 'resultat', 'montant_obtenu', 'note', 'saisi_par', 'saisi_le', 'etat']);
export const COLONNES_RESULTATS_CONTESTATIONS = Object.freeze(['id', 'contestation_id', 'facture_id', 'article_fournisseur_id', 'fournisseur_id', 'fournisseur', 'designation', 'reference_fournisseur',
  'resultat', 'montant_obtenu', 'note', 'montant_demande', 'saisi_par', 'saisi_le', 'par_ou', 'remplace_id', 'archive_le', 'archive_par']);

async function clientParDefaut() {
  const a = await acces();
  await a.connexionPrete();
  return a.clientBase();
}

/** Lit une vue de 051. Rend { lignes, absente } : `absente` = la base de l'espace n'a pas (encore) la vue (liste vide, sans erreur). Une panne ou une lecture tronquée lève une erreur. */
async function lireVue(vue, options, client, quoi) {
  const c = client ?? (await clientParDefaut());
  let r;
  try { r = await c.lire(vue, options); } catch (e) { if (vueAbsente(e)) return { lignes: [], absente: true }; throw e; }
  if (r?.tronque) throw new Error(`Lecture ${quoi} incomplète`);
  return { lignes: r?.lignes ?? [], absente: false };
}

/** Les lignes d'UNE facture au-dessus du prix de référence de leur article (lignes brutes, dans l'ordre de la facture). Vue absente : { lignes: [], absente: true }. */
export async function lireDepassementsFacture(factureId, client) {
  if (!factureId) return { lignes: [], absente: false };
  return lireVue(VUE_LIGNES_PRIX_REFERENCE, { colonnes: [...COLONNES_LIGNES_PRIX_REFERENCE], filtres: [['facture_id', 'eq', factureId]], tri: ['position', 'ligne_id'] }, client, 'du contrôle du prix négocié');
}

/** TOUTES les contestations de l'espace (écran Négociations, sauvegarde), de la plus ancienne à la plus récente. Vue absente : liste vide. */
export async function lireContestations(client) {
  return (await lireVue(VUE_CONTESTATIONS, { colonnes: [...COLONNES_CONTESTATIONS], tri: ['conteste_le', 'contestation_id'] }, client, 'des contestations')).lignes;
}

/** TOUT l'historique des résultats des contestations (archives comprises), pour la sauvegarde du module : du plus ancien au plus récent. Vue absente : liste vide. */
export async function lireTousResultatsContestations(client) {
  return (await lireVue(VUE_RESULTATS_CONTESTATIONS, { colonnes: [...COLONNES_RESULTATS_CONTESTATIONS], tri: [{ col: 'saisi_le', asc: true }, 'id'] }, client, 'de l’historique des contestations')).lignes;
}

// ---------------------------------------------------------------- PERF1 · P5 (16/12/2026) : tables et colonnes communes que lit la page d'une facture
// À UN seul endroit, dans ce fichier PUR déjà chargé au démarrage : lues par l'écran (essai.js et negociation-fournisseur-donnees.js les réexportent telles quelles) ET par le
// serveur (achatsfactures/lectures-page.js, plan de lectures de l'action `page_facture`). Jamais de copie à la main.
// ——— venues de essai.js (fournisseurs d'essai, factures de test)
export const TABLE_FOURNISSEURS_ESSAI = 'fournisseurs';
/** Lue À PART (colonne absente avant 027, et chez Supabase) : un échec ne casse jamais une liste. */
export const COLONNES_ESSAI = ['id', 'siren', 'essai'];
/** A64 : la vue des factures de test (036) : une ligne par facture de test, marquée à la main (`marquee`) ou par son fournisseur de test (`par_fournisseur`). */
export const VUE_FACTURES_TEST = 'v_factures_test';
export const COLONNES_FACTURES_TEST = ['facture_id', 'marquee', 'par_fournisseur'];

// ——— venues de negociation-fournisseur-donnees.js (les lettres A, B, C des fournisseurs)
export const VUE_FACTURES_FOURNISSEURS = 'v_td_fournisseurs_factures';
export const COLONNES_FACTURES_LETTRES = Object.freeze(['facture_id', 'fournisseur_id', 'fournisseur', 'date_ref', 'montant_ht']);
export const TRI_FACTURES_LETTRES = Object.freeze([Object.freeze({ col: 'date_ref', asc: false }), 'facture_id']);
