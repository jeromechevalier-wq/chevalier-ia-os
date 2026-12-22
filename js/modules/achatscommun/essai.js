// Code partagé des modules Achats (PR A41, 29/11/2026) : les fournisseurs d'essai (case de la fiche fournisseur, colonne fournisseurs.essai de la migration 027).
// Un fournisseur d'essai est FICTIF (scripts/facture-essai.js) : son SIRET n'est pas dans l'annuaire officiel (depuis le 12/12/2026 le contrôle SIRET ne consulte plus l'annuaire : il
// ne change plus pour lui). L'étiquette [TEST] reste visible partout où il apparaît (fiche, listes, factures).
// A64 (30/11/2026, décision du titulaire) : un seul mot à l'écran, « test » ; ses factures sont des factures de test (vue v_factures_test, migration 036).
// SEUL le titulaire coche la case : ce fichier ne fait que MONTRER la case à son compte (comptes_jerome_seul) ; la vraie barrière est au serveur (functions/src/base/achats-base.js)
// et dans la base (027 : écran seulement). Aucun réseau ici : la connexion à la base est donnée par l'appelant.
import { estCompteTitulaire } from '../../os/comptes-maison.js';
import { h } from '../../os/ui.js';

import { TABLE_FOURNISSEURS_ESSAI, COLONNES_ESSAI, VUE_FACTURES_TEST, COLONNES_FACTURES_TEST } from './base-supabase.js';

// PERF1 · P5 : tables et colonnes dans base-supabase.js (lu aussi par le serveur), réexportées ici telles quelles.
export { TABLE_FOURNISSEURS_ESSAI, COLONNES_ESSAI, VUE_FACTURES_TEST, COLONNES_FACTURES_TEST };
// 138 (A1a, 21/12/2026) : les LECTURES (fournisseurs de test, factures de test) sont dans base-supabase.js (fichier pur, déjà au démarrage), sans écran ni compte : le serveur les lit avec les mêmes
// fichiers que l'écran (donnees.js, copié dans functions/partage/modules/). Réexportées ici telles quelles : les autres fichiers ne changent pas.
export { lireEssais, estEssai, lireFacturesTest } from './base-supabase.js';
export const LIBELLE_CASE_ESSAI = 'Fournisseur de test';
export const AIDE_ESSAI = 'Fournisseur fictif, pour les tests : son SIRET n’est pas cherché dans l’annuaire officiel. Ses factures sont des factures de test.';

/**
 * A64 : l'étiquette [TEST], LA MÊME que celle des fiches du mode test (badgeTest de js/modules/crm/composants.js : classe .badge-test, data-badge="test",
 * texte BADGE_TEST). Recopiée ici et non importée : un module Achats n'importe aucun autre module (chaque module est utilisable seul ; verrou A5).
 * Un test statique (tests/achatsfactures-test.test.js) vérifie que les deux restent identiques.
 */
export const BADGE_TEST = '[TEST]';
export const TITRE_ETIQUETTE_TEST = 'Élément de test';
export const etiquetteTest = () => h('span', { class: 'badge-test', title: TITRE_ETIQUETTE_TEST, dataset: { badge: 'test' } }, BADGE_TEST);

// ---------------------------------------------------------------- qui voit la case (affichage seulement)
let compte = null;
/** Retenu au démarrage du module (js/main.js donne { compte } à chaque module). */
export function retenirCompteEssai(c) { compte = c && typeof c === 'object' ? { email: c.email ?? null } : null; }
/** La case se montre au seul compte titulaire (comptes_jerome_seul de reglages_maison/ecran). Ce n'est qu'un affichage. */
export const peutCocherEssai = () => estCompteTitulaire(compte?.email);
