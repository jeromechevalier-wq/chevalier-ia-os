// M16 : les SIREN saisis à la main, pour les LISTES de factures. Fichier à part, sans import : donnees.js (chargé au démarrage) ne le charge qu'à la lecture
// de la liste ; les autres lectures de la correction (corrections-donnees.js) ne viennent qu'à l'ouverture d'une facture.
export const VUE_ETAT = 'v_factures_corrections_etat';
export const COLONNES_ETAT = ['facture_id', 'fournisseur_siren_affiche', 'fournisseur_siret_affiche', 'siren_saisi_a_la_main', 'nb_corrections_en_vigueur', 'lecture_corrigee'];
export const VUE_HISTORIQUE = 'v_corrections_facture';

/**
 * Les factures dont le SIREN a été saisi à la main (Map facture_id → état). Deux lectures légères (l'historique du champ « siren », puis l'état
 * des seules factures concernées). Base sans la correction à la main, panne : Map vide. Ne lève jamais.
 */
export async function lireSirensCorriges(client) {
  try {
    const h = await client.lire(VUE_HISTORIQUE, { colonnes: ['correction_id', 'facture_id', 'champ'], filtres: [['champ', 'eq', 'siren']], tri: ['correction_id'] });
    const ids = [...new Set((h.lignes ?? []).filter((x) => x.champ === 'siren').map((x) => x.facture_id).filter(Boolean))];
    if (!ids.length) return new Map();
    const r = await client.lire(VUE_ETAT, { colonnes: COLONNES_ETAT, filtres: [['facture_id', 'in', ids]], tri: ['facture_id'] });
    return new Map(r.lignes.map((x) => [x.facture_id, x]));
  } catch {
    return new Map();
  }
}
