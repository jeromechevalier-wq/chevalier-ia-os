// Code partagé des modules Achats (PR A41, 29/11/2026) : les fournisseurs d'essai (case de la fiche fournisseur, colonne fournisseurs.essai de la migration 027).
// Un fournisseur d'essai est FICTIF (scripts/facture-essai.js) : son SIRET n'est pas dans l'annuaire officiel. Le contrôle SIRET de ses factures dit alors
// « Fournisseur d'essai : annuaire non consulté » (vert), et l'étiquette ESSAI reste visible partout où il apparaît (fiche, listes, factures).
// SEUL le titulaire coche la case : ce fichier ne fait que MONTRER la case à son compte (comptes_jerome_seul) ; la vraie barrière est au serveur (functions/src/base/achats-base.js)
// et dans la base (027 : écran seulement). Aucun réseau ici : la connexion à la base est donnée par l'appelant.
import { h } from '../../os/ui.js';
import { estCompteTitulaire } from '../../os/comptes-maison.js';
import { estBaseSupabase } from './ibans-faux.js';

export const TABLE_FOURNISSEURS_ESSAI = 'fournisseurs';
/** Lue À PART (colonne absente avant 027, et chez Supabase) : un échec ne casse jamais une liste. */
export const COLONNES_ESSAI = ['id', 'siren', 'essai'];
export const LIBELLE_ESSAI = 'ESSAI';
export const LIBELLE_CASE_ESSAI = 'Fournisseur d’essai';
export const AIDE_ESSAI = 'Fournisseur fictif, pour les essais : son SIRET n’est pas cherché dans l’annuaire officiel.';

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

/** L'étiquette ESSAI (la même partout ; classe commune .badge-test, déjà chargée par la coque). */
export const etiquetteEssai = () => h('span', { class: 'badge-test badge-essai', title: AIDE_ESSAI, dataset: { role: 'essai' } }, LIBELLE_ESSAI);

// ---------------------------------------------------------------- qui voit la case (affichage seulement)
let compte = null;
/** Retenu au démarrage du module (js/main.js donne { compte } à chaque module). */
export function retenirCompteEssai(c) { compte = c && typeof c === 'object' ? { email: c.email ?? null } : null; }
/** La case se montre au seul compte titulaire (comptes_jerome_seul de reglages_maison/ecran). Ce n'est qu'un affichage. */
export const peutCocherEssai = () => estCompteTitulaire(compte?.email);
