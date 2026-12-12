// Code partagé des modules Achats (PR A41, 29/11/2026) : les fournisseurs d'essai (case de la fiche fournisseur, colonne fournisseurs.essai de la migration 027).
// Un fournisseur d'essai est FICTIF (scripts/facture-essai.js) : son SIRET n'est pas dans l'annuaire officiel. Le contrôle SIRET de ses factures dit alors
// « Fournisseur de test : annuaire non consulté » (vert), et l'étiquette [TEST] reste visible partout où il apparaît (fiche, listes, factures).
// A64 (30/11/2026, décision du titulaire) : un seul mot à l'écran, « test » ; ses factures sont des factures de test (vue v_factures_test, migration 036).
// SEUL le titulaire coche la case : ce fichier ne fait que MONTRER la case à son compte (comptes_jerome_seul) ; la vraie barrière est au serveur (functions/src/base/achats-base.js)
// et dans la base (027 : écran seulement). Aucun réseau ici : la connexion à la base est donnée par l'appelant.
import { estCompteTitulaire } from '../../os/comptes-maison.js';
import { h } from '../../os/ui.js';
import { estBaseSupabase } from './base-supabase.js';

export const TABLE_FOURNISSEURS_ESSAI = 'fournisseurs';
/** Lue À PART (colonne absente avant 027, et chez Supabase) : un échec ne casse jamais une liste. */
export const COLONNES_ESSAI = ['id', 'siren', 'essai'];
export const LIBELLE_CASE_ESSAI = 'Fournisseur de test';
export const AIDE_ESSAI = 'Fournisseur fictif, pour les tests : son SIRET n’est pas cherché dans l’annuaire officiel. Ses factures sont des factures de test.';
/** A64 : la vue des factures de test (036) : une ligne par facture de test, marquée à la main (`marquee`) ou par son fournisseur de test (`par_fournisseur`). */
export const VUE_FACTURES_TEST = 'v_factures_test';
export const COLONNES_FACTURES_TEST = ['facture_id', 'marquee', 'par_fournisseur'];

/**
 * Les fournisseurs d'essai de cette base : { ids: Set, sirens: Set }, ou null (Supabase, colonne inconnue car 027 pas installée, refus, lecture coupée).
 * null = aucun fournisseur d'essai connu : les contrôles restent ceux d'avant (jamais plus vert à cause d'une panne).
 */
export async function lireEssais(c) {
  if (!c || estBaseSupabase(c)) return null;
  try {
    const r = await c.lire(TABLE_FOURNISSEURS_ESSAI, { colonnes: COLONNES_ESSAI, tri: ['id'] });
    if (r.tronque) return null;
    const coches = r.lignes.filter((x) => x.essai === true);
    return { ids: new Set(coches.map((x) => x.id)), sirens: new Set(coches.map((x) => x.siren).filter((s) => typeof s === 'string' && s)) };
  } catch { return null; }
}

/** Le fournisseur (id ou SIREN) est-il un fournisseur d'essai ? */
export const estEssai = (essais, { id = null, siren = null } = {}) => !!essais && ((!!id && essais.ids.has(id)) || (!!siren && essais.sirens.has(siren)));

/**
 * A64 : l'étiquette [TEST], LA MÊME que celle des fiches du mode test (badgeTest de js/modules/crm/composants.js : classe .badge-test, data-badge="test",
 * texte BADGE_TEST). Recopiée ici et non importée : un module Achats n'importe aucun autre module (chaque module est utilisable seul ; verrou A5).
 * Un test statique (tests/achatsfactures-test.test.js) vérifie que les deux restent identiques.
 */
export const BADGE_TEST = '[TEST]';
export const TITRE_ETIQUETTE_TEST = 'Élément de test';
export const etiquetteTest = () => h('span', { class: 'badge-test', title: TITRE_ETIQUETTE_TEST, dataset: { badge: 'test' } }, BADGE_TEST);

/**
 * A64 : les factures de test de cette base (ou de la seule facture `factureId`, pour Examiner) : Map(facture_id → { marquee, parFournisseur }), ou null (Supabase, vue absente car 036 pas installée, refus, lecture coupée).
 * null = on ne sait pas : l'écran retombe sur les fournisseurs de test (affichage seulement) et ne montre ni le menu ni le filtre « Tests ». Jamais d'erreur levée.
 */
export async function lireFacturesTest(c, factureId = null) {
  if (!c || estBaseSupabase(c)) return null;
  try {
    const filtres = factureId ? [['facture_id', 'eq', factureId]] : [];
    const r = await c.lire('v_factures_test', { colonnes: COLONNES_FACTURES_TEST, filtres, tri: ['facture_id'] });
    if (r.tronque) return null;
    return new Map(r.lignes.filter((x) => x.facture_id).map((x) => [x.facture_id, { marquee: x.marquee === true, parFournisseur: x.par_fournisseur === true }]));
  } catch { return null; }
}

// ---------------------------------------------------------------- qui voit la case (affichage seulement)
let compte = null;
/** Retenu au démarrage du module (js/main.js donne { compte } à chaque module). */
export function retenirCompteEssai(c) { compte = c && typeof c === 'object' ? { email: c.email ?? null } : null; }
/** La case se montre au seul compte titulaire (comptes_jerome_seul de reglages_maison/ecran). Ce n'est qu'un affichage. */
export const peutCocherEssai = () => estCompteTitulaire(compte?.email);
