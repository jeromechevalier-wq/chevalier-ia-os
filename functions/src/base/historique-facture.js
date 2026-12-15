// Brique A (15/12/2026, migration 105) : l'« Historique » d'une facture. Deux usages côté serveur :
//  1. ÉCRIRE le lien coût ↔ lecture : chaque ligne `couts_ia` d'une lecture porte `lecture_ref` = la `source_ref` du scan de lecture qu'elle a servi à produire. Le serveur est déployé AVANT
//     que la migration soit installée : dans la MÊME transaction que l'ajout des coûts, il teste la présence du repère `historique_facture()` (jamais par le catalogue de la porte : robot_lecture n'a
//     sur couts_ia que des droits par colonnes). Absent : l'ajout se fait exactement comme avant, sans la colonne. Seul le « oui » est gardé en mémoire (un « non » est retesté au passage suivant).
//  2. LIRE l'historique pour l'assistant (lire_facture_achat) : mêmes vues que l'écran (v_historique_facture, v_historique_facture_total), mêmes phrases (achats-historique-facture.js).
import { evenementsHistorique, totalHistorique, VUE_HISTORIQUE_FACTURE, VUE_HISTORIQUE_TOTAL, COLONNES_HISTORIQUE_FACTURE, COLONNES_HISTORIQUE_TOTAL } from '../../partage/achats-historique-facture.js';

export const SQL_HISTORIQUE_INSTALLE = 'select to_regprocedure(\'public.historique_facture()\') is not null as ok';

/** Les bases où la migration 105 a été vue (instance|base) : on ne garde que le « oui ». */
const installees = new Set();
const cleBase = (config) => `${config?.instance ?? ''}|${config?.base ?? ''}`;

/**
 * Vrai si la base porte le lien coût ↔ lecture (105). `cx` : la transaction en cours (celle des coûts) ; la question est posée à la base par `to_regprocedure`, qui marche pour tout rôle
 * (robot_lecture n'a sur couts_ia que des droits par colonnes : le catalogue de la porte ne servirait pas). Ne lève jamais : un doute vaut « non » (l'ajout se fait comme avant) ;
 * seul le « oui » est gardé, par base (instance|base) ; il est oublié si l'ajout lié échoue faute de colonne (ajouterCout).
 */
export async function lienCoutsInstalle(cx, config) {
  const cle = cleBase(config);
  if (installees.has(cle)) return true;
  let oui = false;
  try { oui = (await cx.interroger(SQL_HISTORIQUE_INSTALLE)).rows?.[0]?.ok === true; } catch { oui = false; }
  if (oui) installees.add(cle);
  return oui;
}
/**
 * Ajoute UNE ligne de coût : avec le lien (`sqlLie`, valeurs + lien) quand `lien` est donné, sinon l'ajout d'avant (`sqlSansLien`). Si la base refuse l'ajout lié faute de colonne
 * (42703 : repère vu mais colonne absente, ou retour arrière à la main), le « oui » est oublié et l'ajout est refait SANS lien, sous un point de reprise : la transaction reste utilisable
 * et le coût n'est jamais perdu. Toute autre erreur remonte telle quelle.
 */
export async function ajouterCout(cx, config, { sqlLie, sqlSansLien, valeurs, lien }) {
  if (!lien) return cx.interroger(sqlSansLien, valeurs);
  await cx.interroger('savepoint cout_lie');
  try {
    const r = await cx.interroger(sqlLie, [...valeurs, lien]);
    await cx.interroger('release savepoint cout_lie');
    return r;
  } catch (e) {
    if (e?.code !== '42703') throw e;
    await cx.interroger('rollback to savepoint cout_lie');
    installees.delete(cleBase(config));
    return cx.interroger(sqlSansLien, valeurs);
  }
}
/** Pour les tests seulement : oublie les « oui » gardés. */
export const oublierLienCouts = () => installees.clear();

/**
 * Pour l'assistant : l'historique d'UNE facture, lu dans la transaction de lire_facture_achat (rôle porte). Rend { etat: 'absent' } sans les vues (base sans 105 : vu dans le catalogue,
 * AVANT toute requête), { etat: 'panne' } si la lecture échoue (un point de reprise garde la transaction utilisable : le reste de la réponse ne change pas), sinon { evenements, total }.
 */
export async function lireHistoriqueAssistant(lire, cx, factureId) {
  if (typeof lire?.aColonne !== 'function' || !lire.aColonne(VUE_HISTORIQUE_FACTURE, 'facture_id') || !lire.aColonne(VUE_HISTORIQUE_TOTAL, 'facture_id')) return { etat: 'absent' };
  await cx.interroger('savepoint historique_facture');
  try {
    const ev = await lire(VUE_HISTORIQUE_FACTURE, { colonnes: [...COLONNES_HISTORIQUE_FACTURE], filtres: [['facture_id', `eq.${factureId}`]], tri: ['quand.desc', 'rang.desc'] });
    const to = await lire(VUE_HISTORIQUE_TOTAL, { colonnes: [...COLONNES_HISTORIQUE_TOTAL], filtres: [['facture_id', `eq.${factureId}`]], tri: ['facture_id'] });
    await cx.interroger('release savepoint historique_facture');
    const evenements = evenementsHistorique(ev.lignes);
    return { evenements, total: totalHistorique(evenements, to.lignes[0] ?? null) };
  } catch {
    try { await cx.interroger('rollback to savepoint historique_facture'); } catch { /* la transaction sera annulée par l'appelant */ }
    return { etat: 'panne' };
  }
}
