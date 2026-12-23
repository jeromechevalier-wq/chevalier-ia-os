// Code partagé des modules Achats (machine à calculer les hausses, étapes 5 et 6) : LIRE les carnets annuels pour toute une liste, en une seule lecture faite après l'affichage. Lecture seule.
// Rend { lecture: 'ok' | 'absente' (base sans la migration 137) | 'panne' | 'trop' (coupée par le plafond : jamais un total partiel), lignes }. Ne lève JAMAIS d'erreur.
import { vueAbsente } from './negociations-donnees.js';

export const VUE_COUTS_FOURNISSEURS = 'v_carnets_hausses_fournisseurs';
export const VUE_COUTS_ARTICLES = 'v_carnets_hausses';
export const COLONNES_COUTS_FOURNISSEURS = Object.freeze(['fournisseur_id', 'date_depart', 'total_euros', 'pourcentage', 'nb_articles_sans_calcul']);
export const COLONNES_COUTS_ARTICLES = Object.freeze(['article_fournisseur_id', 'date_depart', 'etat', 'unite_normalisee', 'reference_date', 'total_euros', 'depense_ht', 'pourcentage', 'nb_hors_unite']);

export async function lireCouts(vue, demande, client) {
  try {
    let c = client;
    if (!c) { const a = await import('../../os/acces-base.js'); await a.connexionPrete(); c = a.clientBase(); }
    const r = await c.lire(vue, demande);
    return r?.tronque ? { lecture: 'trop', lignes: [] } : { lecture: 'ok', lignes: r?.lignes ?? [] };
  } catch (e) {
    if (vueAbsente(e)) return { lecture: 'absente', lignes: [] };
    console.warn('Achats : coût des hausses illisible', e?.code ?? e?.message);
    return { lecture: 'panne', lignes: [] };
  }
}
export const lireCoutsFournisseurs = (client = null) => lireCouts(VUE_COUTS_FOURNISSEURS, { colonnes: [...COLONNES_COUTS_FOURNISSEURS], tri: ['fournisseur_id', 'date_depart'] }, client);
/** `ids` : ces articles seulement (la fiche d’un article interne) ; sans `ids`, toute la liste. */
export const lireCoutsArticles = (client = null, ids = null) => lireCouts(VUE_COUTS_ARTICLES, { colonnes: [...COLONNES_COUTS_ARTICLES], filtres: [['sorte', 'eq', 'annuel'], ...(ids ? [['article_fournisseur_id', 'in', ids.map(String)]] : [])], tri: ['article_fournisseur_id', 'date_depart'] }, client);
