// Code partagé des modules Achats (idée 33, 01/12/2026) : LIRE le surcoût par fournisseur et mois par mois (migration 049). Lecture seule, colonnes nommées,
// tri obligatoire. Deux lecteurs :
//   - lireSurcoutFournisseurs : v_hausses_surcout_fournisseurs, toutes les lignes de l'espace (la colonne « Surcoût sur un an » de la liste des Fournisseurs) ;
//   - lireSurcoutMois : v_hausses_surcout_mois d'UN fournisseur (le bloc « Payé en trop, mois par mois » de sa fiche).
// Toute erreur de lecture (vue absente : 404 relation_inconnue ; porte pas encore à jour : 403 lecture_refusee ; panne ; délai dépassé ; lecture tronquée) rend
// null (cas F4 : « pas disponible pour l’instant »), jamais une erreur qui casserait la liste (relecture Fable C-5). La couche d'accès est chargée à la demande :
// ce fichier se teste par node avec un faux client (sans Firebase).
import { COLONNES_SURCOUT_FOURNISSEURS, COLONNES_SURCOUT_MOIS } from './surcout-fournisseurs.js';

const acces = () => import('../../os/acces-base.js');
export const VUE_SURCOUT_FOURNISSEURS = 'v_hausses_surcout_fournisseurs';
export const VUE_SURCOUT_MOIS = 'v_hausses_surcout_mois';

async function clientParDefaut() {
  const a = await acces();
  await a.connexionPrete();
  return a.clientBase();
}

/** Les surcoûts de tous les fournisseurs de l'espace : Map identifiant du fournisseur → ligne brute (à passer à surcout-fournisseurs.js) ; null si la lecture échoue. */
export async function lireSurcoutFournisseurs(client) {
  try {
    const c = client ?? (await clientParDefaut());
    const r = await c.lire('v_hausses_surcout_fournisseurs', { colonnes: [...COLONNES_SURCOUT_FOURNISSEURS], tri: ['fournisseur_id'] });
    if (!r || r.tronque) return null;
    return new Map((r.lignes ?? []).map((x) => [String(x.fournisseur_id), x]));
  } catch {
    return null;
  }
}

/** Les mois d'UN fournisseur (une ligne par article × mois), triés par mois puis article ; [] sans fournisseur ; null si la lecture échoue. */
export async function lireSurcoutMois(fournisseurId, client) {
  const id = fournisseurId === null || fournisseurId === undefined ? '' : String(fournisseurId).trim();
  if (!id) return [];
  try {
    const c = client ?? (await clientParDefaut());
    const r = await c.lire('v_hausses_surcout_mois', {
      colonnes: [...COLONNES_SURCOUT_MOIS], filtres: [['fournisseur_id', 'eq', id]], tri: ['mois', 'article_fournisseur_id'],
    });
    if (!r || r.tronque) return null;
    return r.lignes ?? [];
  } catch {
    return null;
  }
}
