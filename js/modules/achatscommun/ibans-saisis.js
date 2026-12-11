// Code partagé des modules Achats (A48, 29/11/2026) : LE lecteur des IBAN saisis à la main (table ibans_saisis, migration 028 : RIB reçu à part, ou IBAN donné
// à la création d'un fournisseur). Un IBAN saisi n'est jamais vérifié d'office : son état se calcule comme celui d'un IBAN lu (etatIban de achatsfactures/controles.js).
// Même repli que le lecteur des IBAN faux : Supabase et base sans 028 → [] ; aucun import réseau : la connexion à la base est donnée par l'appelant.
// A71 (migration 033) : la base écrit elle-même si un IBAN saisi est « suspect », et pourquoi (vue v_ibans_saisis_etat). Le lecteur l'ajoute à chaque ligne
// (`etat_base`, `code_base`) ; l'écran prend cet état au lieu de recalculer « vu sur la facture d'un autre fournisseur ». Sans la vue (033 pas installée,
// porte plus ancienne, panne) : rien n'est ajouté, l'écran garde son calcul d'avant.
import { estBaseSupabase, tableIbansFauxAbsente } from './ibans-faux.js';

export const TABLE_IBANS_SAISIS = 'ibans_saisis';
export const COLONNES_IBANS_SAISIS = ['id', 'fournisseur_id', 'siren', 'iban', 'origine', 'saisi_le'];
/** A71 (033) : l'état d'un IBAN saisi, écrit par la base (etat : verifie, suspect, a_verifier ; code : sa raison). */
export const VUE_ETAT_IBANS_SAISIS = 'v_ibans_saisis_etat';
export const COLONNES_ETAT_IBANS_SAISIS = ['id', 'etat', 'code'];
/** Les raisons de la base (code_iban_saisi, 033) qui rendent un IBAN saisi « suspect », dites avec les mots de l'écran (lexique IBAN). */
export const RAISONS_SUSPECT_BASE = Object.freeze({
  verifie_ailleurs: 'Cet IBAN est vérifié pour un autre fournisseur',
  faux_ailleurs: 'Cet IBAN a été déclaré faux pour un autre fournisseur',
  vu_ailleurs: 'Cet IBAN apparaît aussi sur la facture d’un autre fournisseur',
});

/** A71 : l'état écrit par la base pour chaque IBAN saisi (Map id → { etat, code }), ou null (vue absente, refusée, coupée, panne : l'écran garde son calcul). */
export async function lireEtatsIbansSaisis(c) {
  if (estBaseSupabase(c)) return null;
  try {
    const r = await c.lire(VUE_ETAT_IBANS_SAISIS, { colonnes: COLONNES_ETAT_IBANS_SAISIS, tri: ['id'] });
    if (r.tronque) return null;
    return new Map(r.lignes.filter((x) => typeof x.etat === 'string' && typeof x.code === 'string').map((x) => [x.id, { etat: x.etat, code: x.code }]));
  } catch {
    return null;
  }
}

/**
 * IBAN saisis à la main. Supabase : [] sans rien demander. Table absente (028 pas installée) : []. Toute autre erreur ou lecture incomplète : null
 * (l'écran les montre alors comme absents : un IBAN saisi n'est jamais « vérifié » par lui-même, son absence ne fait passer aucun contrôle au vert).
 * A71 : chaque ligne porte `etat_base` et `code_base` quand la base les donne (sinon, ces deux champs sont absents).
 */
export async function lireIbansSaisis(c) {
  if (estBaseSupabase(c)) return [];
  let lignes;
  try {
    const r = await c.lire(TABLE_IBANS_SAISIS, { colonnes: COLONNES_IBANS_SAISIS, tri: [{ col: 'saisi_le', asc: false }, 'id'] });
    if (r.tronque) return null;
    lignes = r.lignes;
  } catch (e) {
    return tableIbansFauxAbsente(e) ? [] : null;
  }
  if (!lignes.length) return lignes;
  const etats = await lireEtatsIbansSaisis(c);
  return etats ? lignes.map((x) => (etats.has(x.id) ? { ...x, etat_base: etats.get(x.id).etat, code_base: etats.get(x.id).code } : x)) : lignes;
}

/** Ordre des états, du plus risqué au moins risqué : le même que ORDRE_ETATS_IBAN de fiche-fournisseur-logique.js (recopié ici : pas d'import croisé). */
const ORDRE_ETATS_IBAN = Object.freeze(['faux', 'suspect', 'a_verifier', 'ancien', 'masque', 'connu', 'verifie']);

/** A71 : la base a-t-elle donné l'état de cet IBAN saisi ? (Alors l'écran ne recalcule pas « vu sur la facture d'un autre fournisseur ».) */
export const etatBaseConnu = (saisies) => (saisies ?? []).some((s) => typeof s?.code_base === 'string');

/**
 * A71 : l'état montré d'un IBAN saisi. `e` : celui de l'écran (etatIban, calculé SANS « vu ailleurs » quand la base a parlé) ; `saisies` : les lignes saisies de cet IBAN
 * pour ce fournisseur. La base ne rend jamais un IBAN moins prudent : « suspect » chez elle l'emporte sur « à vérifier », « ancien » ou un suspect de l'écran
 * dont la raison ne commande pas les boutons ; un IBAN faux, ou suspect pour la même famille de raison, garde la phrase de l'écran.
 */
export function etatAvecBase(e, saisies) {
  const base = (saisies ?? []).find((s) => s?.etat_base === 'suspect' && typeof s.code_base === 'string');
  if (!base || e?.etat === 'faux') return e;
  const rangE = ORDRE_ETATS_IBAN.indexOf(e?.etat);
  const codeBase = base.code_base;
  const commande = codeBase === 'verifie_ailleurs' || codeBase === 'faux_ailleurs'; // ces raisons commandent l'avertissement de « L'IBAN est exact »
  if (e?.etat === 'suspect' && (!commande || e.code === codeBase)) return e;
  if (rangE >= 0 && rangE < ORDRE_ETATS_IBAN.indexOf('suspect')) return e;
  return { etat: 'suspect', code: codeBase, raison: RAISONS_SUSPECT_BASE[codeBase] ?? 'Cet IBAN est suspect' };
}
