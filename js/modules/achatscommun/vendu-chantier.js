// Le vendu et le mode d'un chantier, partagés par la fenêtre d'un chantier et la fiche « Rentabilité » (L6, 25/12/2026) : mêmes lectures et même geste que le module Rentabilité.
// Aucun appel réseau écrit ici : `client` et `actions` sont donnés.
export const VUE_VENDU = 'v_chantiers_vendu';
export const COLONNES_VENDU = ['chantier_id', 'vendu_ht', 'vendu_depuis_le', 'vendu_origine'];
export const FONCTION_MODE = 'rentabilite_mode';

export const PHRASE_RELIE_CHANTIERS = 'Les chantiers viennent du logiciel de chantier.';
export const PHRASE_RELIE_VENDU = 'Le vendu vient du logiciel de chantier : il se change là-bas.';
export const PHRASE_MODE_ILLISIBLE = 'Le mode n’a pas pu être lu : réessaie dans un instant.';
export const PHRASE_MONTANT_INVALIDE = 'Écris un montant, par exemple 12 500,00.';

const valeur = (x) => (typeof x === 'function' ? x() : x);

/** « autonome », « relie », ou null (pas lu : jamais deviné). */
export async function lireModeChantier(client) {
  try {
    const r = await valeur(client).appeler(FONCTION_MODE, {});
    return r === 'autonome' || r === 'relie' ? r : null;
  } catch (e) {
    console.warn('Mode de la rentabilité non lu', e?.code ?? e?.message);
    return null;
  }
}

/** Le vendu en cours d'un chantier (nombre, texte, ou null) ; lève si la lecture échoue. */
export async function lireVenduChantier(client, id) {
  const r = await valeur(client).lire(VUE_VENDU, { colonnes: COLONNES_VENDU, filtres: [['chantier_id', 'eq', String(id)]], tri: ['chantier_id'] });
  return r.lignes[0]?.vendu_ht ?? null;
}

export const changerVenduChantier = (actions, id, montant) => valeur(actions).appelerActionMetier('changer_vendu_chantier', { chantier_id: String(id), montant_ht: montant });

/** Le montant tapé : « 12 500,50 » et « 12500.5 » acceptés, 0 aussi (le vendu redevient « non renseigné »). Vide, texte, négatif, plus de deux décimales ou trop grand : null. */
export function lireMontant(saisie) {
  const t = String(saisie ?? '').replace(/\s/g, '').replace(',', '.');
  if (!/^\d+(\.\d{1,2})?$/.test(t)) return null;
  const n = Number(t);
  return n < 1e10 ? n : null;
}

/** Le montant en cours, écrit dans le champ d'une fenêtre (vide s'il n'est pas renseigné). */
export function montantPourChamp(v) {
  if (v === null || v === undefined || v === '') return '';
  const n = Number(v);
  return Number.isFinite(n) ? n.toLocaleString('fr-FR', { minimumFractionDigits: 2, maximumFractionDigits: 2 }) : '';
}
