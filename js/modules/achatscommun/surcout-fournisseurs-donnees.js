// Code partagé des modules Achats (idée 33, 01/12/2026) : LIRE le surcoût par fournisseur et mois par mois (migration 049). Lecture seule, colonnes nommées,
// tri obligatoire. Deux lecteurs :
//   - lireSurcoutFournisseurs : v_hausses_surcout_fournisseurs, toutes les lignes de l'espace (la colonne « Surcoût sur un an » de la liste des Fournisseurs) ;
//   - lireSurcoutMois : v_hausses_surcout_mois d'UN fournisseur (le bloc « Payé en trop, mois par mois » de sa fiche).
// Toute erreur de lecture (vue absente : 404 relation_inconnue ; porte pas encore à jour : 403 lecture_refusee ; panne ; délai dépassé ; lecture tronquée) rend
// null (cas F4 : « pas disponible pour l’instant »), jamais une erreur qui casserait la liste (relecture Fable C-5). La couche d'accès est chargée à la demande :
// ce fichier se teste par node avec un faux client (sans Firebase).
import { COLONNES_SURCOUT_FOURNISSEURS, COLONNES_SURCOUT_MOIS } from './surcout-fournisseurs.js';
import { COLONNES_CALCUL_SURCOUT } from './calcul-surcout.js';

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

/**
 * La ligne d'UN fournisseur (sa fiche) : { ligne } (ligne brute, ou null si le fournisseur n'a aucun achat sur la période : cas F3) ; null si la lecture échoue (cas F4).
 * Même vue et mêmes colonnes que la liste : le chiffre de la fiche est celui de la colonne.
 */
export async function lireSurcoutUnFournisseur(fournisseurId, client) {
  const id = fournisseurId === null || fournisseurId === undefined ? '' : String(fournisseurId).trim();
  if (!id) return { ligne: null };
  try {
    const c = client ?? (await clientParDefaut());
    const r = await c.lire('v_hausses_surcout_fournisseurs', { colonnes: [...COLONNES_SURCOUT_FOURNISSEURS], filtres: [['fournisseur_id', 'eq', id]], tri: ['fournisseur_id'] });
    if (!r || r.tronque) return null;
    return { ligne: (r.lignes ?? [])[0] ?? null };
  } catch {
    return null;
  }
}

const COLONNES_DETAIL_CARTES = ['article_fournisseur_id', 'article_reference_id', 'montant_periode'];
const COLONNES_DETAIL_ARTICLES = ['article_fournisseur_id', 'article_reference_id', 'fournisseur', 'reference_fournisseur', 'designation', 'libelle_reference', 'origine_rapprochement'];
const uniques = (liste) => [...new Set(liste.filter((x) => x !== null && x !== undefined && String(x).trim() !== '').map(String))];

/**
 * Ce qu'il faut pour l'ⓘ du bloc « Payé en trop, mois par mois », lu AU CLIC SEULEMENT : les chiffres de chaque article du fournisseur (v_hausses_calcul_surcout,
 * déjà lue par Prix et hausses), puis, pour les groupes où il est plus cher, ce que dépense chaque article du groupe (v_hausses_cartes, pour les lettres) et les
 * articles du groupe (v_td_prix_evolution : fournisseur, désignation, lien validé ou non, comme Prix et hausses). Colonnes nommées, tri. Lève une erreur si une
 * lecture échoue ou est tronquée (l'écran dit « Le calcul n'a pas pu être lu » avec « Réessayer »).
 * Rend { calculs: [lignes brutes], cartes: [lignes], articles: [lignes] }.
 */
export async function lireDetailFournisseur(fournisseurId, client) {
  const id = String(fournisseurId ?? '').trim();
  if (!id) return { calculs: [], cartes: [], articles: [] };
  const c = client ?? (await clientParDefaut());
  const lire = async (vue, options) => {
    const r = await c.lire(vue, options);
    if (!r || r.tronque) throw new Error(`Lecture de ${vue} incomplète`);
    return r.lignes ?? [];
  };
  const calculs = await lire('v_hausses_calcul_surcout', { colonnes: [...COLONNES_CALCUL_SURCOUT], filtres: [['fournisseur_id', 'eq', id]], tri: ['article_fournisseur_id'] });
  const groupes = uniques(calculs.filter((x) => (x.ecart_unitaire ?? null) !== null || (x.ecart_unitaire_moyen ?? null) !== null).map((x) => x.article_reference_id));
  if (!groupes.length) return { calculs, cartes: [], articles: [] };
  const [cartes, articles] = await Promise.all([
    lire('v_hausses_cartes', { colonnes: COLONNES_DETAIL_CARTES, filtres: [['article_reference_id', 'in', groupes]], tri: ['article_fournisseur_id'] }),
    lire('v_td_prix_evolution', { colonnes: COLONNES_DETAIL_ARTICLES, filtres: [['article_reference_id', 'in', groupes]], tri: ['article_fournisseur_id'] }),
  ]);
  return { calculs, cartes, articles };
}
