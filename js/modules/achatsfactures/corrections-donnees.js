// M16 : les LECTURES de la correction à la main (vues de 074 et 075, colonnes nommées, tri obligatoire). Les écritures, par la porte, sont dans donnees-examiner.js.
// Base sans ces vues : la fiche se lit comme avant, les crayons sont grisés (« Pas encore possible avec cette base. »). Rien ici ne casse la fiche.
import { vueAbsente } from '../achatscommun/negociations-donnees.js';
import { lireSuivisFacture } from '../achatscommun/correction-suivis.js';
import { avecSirenAffiche } from './controles.js';
import { VUE_ETAT, COLONNES_ETAT, VUE_HISTORIQUE } from './corrections-sirens.js';

export { VUE_ETAT, COLONNES_ETAT, VUE_HISTORIQUE };
export const VUE_LIGNES_DETAIL = 'lignes_facture_detail';
export const COLONNES_LIGNES_DETAIL = ['id', 'position', 'reference_fournisseur', 'designation', 'designation_normalisee', 'quantite', 'unite', 'unite_normalisee', 'prix_unitaire_ht', 'remise_pct', 'montant_ht', 'taux_tva',
  'article_fournisseur_id', 'ajoutee_a_la_main', 'champs_corriges', 'valeur_lue_reference_fournisseur', 'valeur_lue_designation', 'valeur_lue_quantite', 'valeur_lue_unite', 'valeur_lue_prix_unitaire_ht',
  'valeur_lue_remise_pct', 'valeur_lue_montant_ht', 'valeur_lue_taux_tva', 'ligne_vide'];
export const COLONNES_HISTORIQUE = ['correction_id', 'facture_id', 'ligne_id', 'champ', 'valeur_lue', 'valeur', 'genre', 'en_vigueur', 'qui', 'quand', 'par_ou', 'lot_id', 'fournisseur', 'rang'];
export const VUE_VIGUEUR = 'v_lignes_corrections_en_vigueur';
export const VUE_DOUBLONS = 'v_factures_doublons_possibles';
/** PERF1 · P5 : colonnes et tris lus pour UNE facture, exportés (le plan de la page d'une facture les lit aussi). */
export const COLONNES_VIGUEUR = ['facture_id', 'ligne_id', 'champ', 'lot_id'];
export const COLONNES_DOUBLONS = ['facture_id', 'autre_facture_id'];
export const TRI_HISTORIQUE_FACTURE = [{ col: 'quand', asc: false }, { col: 'rang', asc: false }];

/** La ligne d'état d'UNE facture : { disponible: 'ok' | 'absente' | 'panne', fiche }. Ne lève jamais. */
export async function lireEtatCorrection(client, factureId) {
  try {
    const r = await client.lire(VUE_ETAT, { colonnes: COLONNES_ETAT, filtres: [['facture_id', 'eq', factureId]], tri: ['facture_id'] });
    const fiche = r.lignes.find((x) => String(x.facture_id) === String(factureId) && 'siren_saisi_a_la_main' in x) ?? null;
    return { disponible: fiche ? 'ok' : 'absente', fiche };
  } catch (e) {
    return { disponible: vueAbsente(e) ? 'absente' : 'panne', fiche: null };
  }
}

/** La facture telle que tous les écrans la montrent : SIREN et SIRET corrigés à la place de la lecture (une seule aide : avecSirenAffiche). */
export const factureAffichee = (f, correction) => avecSirenAffiche(f, correction?.fiche);

const tenter = async (lecture) => {
  try { const r = await lecture(); if (r?.tronque) return { etat: 'panne', lignes: null }; return { etat: 'ok', lignes: r?.lignes ?? [] }; } catch (e) { return { etat: vueAbsente(e) ? 'absente' : 'panne', lignes: null }; }
};

/**
 * Tout ce que la correction à la main ajoute à la fiche d'UNE facture (l'état est déjà lu) :
 * { disponible, fiche, lignes (toutes, ou null), lignesEtat, historique, historiqueEtat, lots: Map lot_id → nombre de lignes encore corrigées, doublons, suivis (en cours) }.
 */
export async function lireCorrections(client, factureId, { disponible, fiche }) {
  const filtre = [['facture_id', 'eq', factureId]];
  const base = { disponible, fiche, lignes: null, lignesEtat: disponible, historique: null, historiqueEtat: disponible, lots: new Map(), doublons: [], suivis: {} };
  if (disponible !== 'ok') return base;
  const [li, hi, vi, dou, suivis] = await Promise.all([
    tenter(() => client.lire(VUE_LIGNES_DETAIL, { colonnes: COLONNES_LIGNES_DETAIL, filtres: filtre, tri: ['position'] })),
    tenter(() => client.lire(VUE_HISTORIQUE, { colonnes: COLONNES_HISTORIQUE, filtres: filtre, tri: TRI_HISTORIQUE_FACTURE.map((t) => ({ ...t })) })),
    tenter(() => client.lire(VUE_VIGUEUR, { colonnes: COLONNES_VIGUEUR, filtres: filtre, tri: ['ligne_id', 'champ'] })),
    tenter(() => client.lire(VUE_DOUBLONS, { colonnes: COLONNES_DOUBLONS, filtres: filtre, tri: ['autre_facture_id'] })),
    lireSuivisFacture(client, factureId),
  ]);
  const lots = new Map();
  for (const x of vi.lignes ?? []) if (x.lot_id) lots.set(x.lot_id, (lots.get(x.lot_id) ?? 0) + 1);
  return { ...base, lignes: li.lignes, lignesEtat: li.etat, historique: hi.lignes, historiqueEtat: hi.etat, lots, doublons: dou.lignes ?? [], suivis };
}

/** Tout l'historique (export « Corrections ») et le numéro de chaque facture. Lève une erreur si la lecture échoue ou est incomplète. */
export async function lireToutesCorrections(client) {
  const r = await client.lire(VUE_HISTORIQUE, { colonnes: COLONNES_HISTORIQUE, tri: [{ col: 'quand', asc: false }, 'correction_id'] });
  if (r.tronque) throw new Error('Lecture de l’historique incomplète');
  const f = await client.lire('factures', { colonnes: ['id', 'numero'], tri: ['id'] });
  return { corrections: r.lignes, numeros: new Map(f.lignes.map((x) => [x.id, x.numero])) };
}
