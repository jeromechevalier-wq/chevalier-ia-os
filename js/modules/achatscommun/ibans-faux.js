// Code partagé des modules Achats (PR A15-1, 29/11/2026) : LE lecteur des IBAN déclarés faux (migration 019) et du type du retrait d'une vérification d'IBAN.
// Un seul lecteur pour Factures et Fournisseurs (décision A20 du 28/11/2026 : grand socle commun) : le repli « table absente » est une sécurité, écrite une seule fois.
// Aucun import, aucun réseau : la connexion à la base est donnée par l'appelant.

export const TABLE_IBANS_FAUX = 'ibans_faux';
export const COLONNES_IBANS_FAUX = ['id', 'fournisseur_id', 'siren', 'iban', 'reponse', 'declare_par', 'declare_le'];
export const COLONNE_TYPE_RETRAIT = 'motif_revocation_type';

/** Vrai si la connexion est une base Supabase : la table `ibans_faux` et la colonne `motif_revocation_type` n'y existent pas (jamais demandées). */
export const estBaseSupabase = (c) => typeof c?.estSupabase === 'function' && c.estSupabase() === true;

/** Colonnes des vérifications d'IBAN à demander à CETTE base : la liste donnée, plus le type du retrait sauf chez Supabase. */
export const avecTypeRetrait = (c, colonnes) => (estBaseSupabase(c) ? colonnes : [...colonnes, COLONNE_TYPE_RETRAIT]);

/** Vrai seulement si l'erreur dit « cette base n'a pas (encore) la table » : 404 `relation_inconnue` (019 pas installée) ou 403 `lecture_refusee` (porte plus ancienne). */
export function tableIbansFauxAbsente(e) {
  return (e?.statut === 404 && e?.codeServeur === 'relation_inconnue') || (e?.statut === 403 && e?.codeServeur === 'lecture_refusee');
}

/**
 * IBAN déclarés faux. Supabase : [] sans rien demander. Table absente (voir `tableIbansFauxAbsente`) : [].
 * Toute autre erreur (accès refusé, 403 sans code, réseau, 404 d'une autre sorte…) ou lecture incomplète : null.
 * null = les contrôles d'IBAN ne passent jamais au vert (un IBAN faux ne doit jamais redevenir vert à cause d'une panne).
 * `iban` (A80, page Examiner) : seulement les déclarations de CET IBAN (normalisé), jamais coupées par le plafond de lecture de toute la table.
 */
export async function lireIbansFaux(c, iban = null) {
  if (estBaseSupabase(c)) return [];
  try {
    const r = await c.lire(TABLE_IBANS_FAUX, { colonnes: COLONNES_IBANS_FAUX, ...(iban ? { filtres: [['iban', 'eq', iban]] } : {}), tri: [{ col: 'declare_le', asc: false }, 'id'] });
    return r.tronque ? null : r.lignes;
  } catch (e) {
    return tableIbansFauxAbsente(e) ? [] : null;
  }
}
