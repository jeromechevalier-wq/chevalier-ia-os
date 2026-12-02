// Code partagé des modules Achats (négociation des hausses, partie 2, 02/12/2026) : LIRE l'alarme « plus cher que le prix de référence » et les contestations (migration 051).
// Lecture seule, colonnes nommées, tri obligatoire. Les quatre vues lues ici (ouvertes au navigateur par LECTURES_NAVIGATEUR de functions/src/base/porte-base.js) :
//   - 'v_lignes_prix_reference' : les lignes d'UNE facture au-dessus du prix de référence de leur article (TOUJOURS lue avec facture_id, jamais en entier) ;
//   - 'v_contestations' : une ligne par contestation (page d'une facture, écran Négociations, sauvegarde) ;
//   - 'v_contestations_a_traiter' : les contestations sans résultat (le nombre jaune du menu ; elle ne lit que les tables) ;
//   - 'v_resultats_contestations' : tout l'historique des résultats notés (sauvegarde du module ; rien n'est effacé).
// Les tables contestations et resultats_contestations ne sont JAMAIS lues en direct. Vue absente (la base de l'espace n'a pas encore 051) : résultat vide, SANS erreur
// (l'écran reste comme avant) ; une panne remonte (l'écran le dit, jamais « rien à signaler ») ; une lecture tronquée lève une erreur.
// La couche d'accès est chargée à la demande : ce fichier se teste par node avec un faux client (sans Firebase).
import { vueAbsente } from './negociations-donnees.js';

const acces = () => import('../../os/acces-base.js');
export const VUE_LIGNES_PRIX_REFERENCE = 'v_lignes_prix_reference';
export const VUE_CONTESTATIONS = 'v_contestations';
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

/** Les contestations d'UNE facture (retrouvées par la facture ; l'écran les range par article). Vue absente : { lignes: [], absente: true }. */
export async function lireContestationsFacture(factureId, client) {
  if (!factureId) return { lignes: [], absente: false };
  return lireVue(VUE_CONTESTATIONS, { colonnes: [...COLONNES_CONTESTATIONS], filtres: [['facture_id', 'eq', factureId]], tri: ['conteste_le', 'contestation_id'] }, client, 'des contestations');
}

/** TOUTES les contestations de l'espace (écran Négociations, sauvegarde), de la plus ancienne à la plus récente. Vue absente : liste vide. */
export async function lireContestations(client) {
  return (await lireVue(VUE_CONTESTATIONS, { colonnes: [...COLONNES_CONTESTATIONS], tri: ['conteste_le', 'contestation_id'] }, client, 'des contestations')).lignes;
}

/** Le nombre de contestations sans résultat (compté par la base, aucune ligne lue). Vue absente : 0 (la base n'a pas encore 051 : il n'y en a aucune) ; une panne remonte. */
export async function compterContestations(client) {
  const c = client ?? (await clientParDefaut());
  try {
    const n = await c.compter(VUE_CONTESTATIONS_A_TRAITER, 'contestation_id');
    return Number.isInteger(n) && n >= 0 ? n : 0;
  } catch (e) {
    if (vueAbsente(e)) return 0;
    throw e;
  }
}

/** TOUT l'historique des résultats des contestations (archives comprises), pour la sauvegarde du module : du plus ancien au plus récent. Vue absente : liste vide. */
export async function lireTousResultatsContestations(client) {
  return (await lireVue(VUE_RESULTATS_CONTESTATIONS, { colonnes: [...COLONNES_RESULTATS_CONTESTATIONS], tri: [{ col: 'saisi_le', asc: true }, 'id'] }, client, 'de l’historique des contestations')).lignes;
}

/** Les trois écritures de la partie 2, par la porte (une porte par action ; la personne vient du jeton vérifié par la porte, jamais du corps). `actions` : la couche des actions métier. */
export async function actionContestation(nom, corps, actions) {
  let a = actions;
  if (!a) { const m = await acces(); await m.connexionPrete(); a = m.actionsBase(); }
  return a.appelerActionMetier(nom, corps);
}
