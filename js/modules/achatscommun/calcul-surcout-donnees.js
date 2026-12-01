// Code partagé des modules Achats (C12, 01/12/2026) : LIRE le calcul du surcoût en deux montants (migration 047). Lecture seule, colonnes nommées, tri obligatoire.
// Deux lecteurs, deux façons de lire (relecture Fable, mineur 5) :
//   - lireCalculsSurcout : la vue des chiffres par article (v_hausses_calcul_surcout). Prix et hausses la lit UNE fois, toutes les lignes, sans filtre (ids absent,
//     comme lireCartes) ; la fenêtre du groupe la lit filtrée par « in » sur ses articles ;
//   - lireDetailSurcout : la vue des achats (v_hausses_surcout_lignes), lue SEULEMENT au clic sur « Voir les achats », par « in » sur les articles concernés.
// Une lecture qui échoue ou qui est tronquée lève une erreur : l'écran se replie (cas C5, G4 et D1 du brief C12). La couche d'accès est chargée à la demande :
// ce fichier se teste par node avec un faux client (sans Firebase).
import { COLONNES_CALCUL_SURCOUT, COLONNES_DETAIL_SURCOUT } from './calcul-surcout.js';

const acces = () => import('../../os/acces-base.js');
export const VUE_CALCUL_SURCOUT = 'v_hausses_calcul_surcout';
export const VUE_DETAIL_SURCOUT = 'v_hausses_surcout_lignes';

async function clientParDefaut() {
  const a = await acces();
  await a.connexionPrete();
  return a.clientBase();
}
const propres = (ids) => [...new Set((ids ?? []).filter((id) => id !== null && id !== undefined && String(id).trim() !== '').map(String))];

/**
 * Les chiffres des deux montants, par article (lignes brutes de la base, à passer à calcul-surcout.js) : Map identifiant → ligne. `ids` absent : toutes les lignes
 * de l'espace ; `ids` donné (même vide) : seulement ces articles. Lève une erreur si la lecture échoue ou est tronquée.
 */
export async function lireCalculsSurcout(ids, client) {
  const filtre = ids === undefined || ids === null ? null : propres(ids);
  if (filtre && filtre.length === 0) return new Map();
  const c = client ?? (await clientParDefaut());
  const r = await c.lire('v_hausses_calcul_surcout', {
    colonnes: [...COLONNES_CALCUL_SURCOUT], ...(filtre ? { filtres: [['article_fournisseur_id', 'in', filtre]] } : {}), tri: ['article_fournisseur_id'],
  });
  if (r.tronque) throw new Error('Lecture du calcul du surcoût incomplète');
  return new Map((r.lignes ?? []).map((x) => [String(x.article_fournisseur_id), x]));
}

/** Les achats du détail « Voir les achats », pour ces articles, triés par article, date puis ligne. Lève une erreur si la lecture échoue ou est tronquée. */
export async function lireDetailSurcout(ids, client) {
  const filtre = propres(ids);
  if (filtre.length === 0) return [];
  const c = client ?? (await clientParDefaut());
  const r = await c.lire('v_hausses_surcout_lignes', {
    colonnes: [...COLONNES_DETAIL_SURCOUT], filtres: [['article_fournisseur_id', 'in', filtre]], tri: ['article_fournisseur_id', 'date_prix', 'ligne_id'],
  });
  if (r.tronque) throw new Error('Lecture des achats du calcul incomplète');
  return r.lignes ?? [];
}
