// Code partagé des modules Achats (A48, 29/11/2026) : LE lecteur des IBAN saisis à la main (table ibans_saisis, migration 028 : RIB reçu à part, ou IBAN donné
// à la création d'un fournisseur). Un IBAN saisi n'est jamais vérifié d'office : son état se calcule comme celui d'un IBAN lu (etatIban de achatsfactures/controles.js).
// Même repli que le lecteur des IBAN faux : Supabase et base sans 028 → [] ; aucun import réseau : la connexion à la base est donnée par l'appelant.
import { estBaseSupabase, tableIbansFauxAbsente } from './ibans-faux.js';

export const TABLE_IBANS_SAISIS = 'ibans_saisis';
export const COLONNES_IBANS_SAISIS = ['id', 'fournisseur_id', 'siren', 'iban', 'origine', 'saisi_le'];

/**
 * IBAN saisis à la main. Supabase : [] sans rien demander. Table absente (028 pas installée) : []. Toute autre erreur ou lecture incomplète : null
 * (l'écran les montre alors comme absents : un IBAN saisi n'est jamais « vérifié » par lui-même, son absence ne fait passer aucun contrôle au vert).
 */
export async function lireIbansSaisis(c) {
  if (estBaseSupabase(c)) return [];
  try {
    const r = await c.lire(TABLE_IBANS_SAISIS, { colonnes: COLONNES_IBANS_SAISIS, tri: [{ col: 'saisi_le', asc: false }, 'id'] });
    return r.tronque ? null : r.lignes;
  } catch (e) {
    return tableIbansFauxAbsente(e) ? [] : null;
  }
}
