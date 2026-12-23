// Code partagé des modules Achats (machine à calculer les hausses, étapes 5 et 6) : LIRE les carnets annuels pour toute une liste, après l'affichage. Lecture seule.
// Rend { lecture: 'ok' | 'absente' (base sans la migration 137) | 'panne' | 'trop' (coupée par le plafond : jamais un total partiel), lignes }. Ne lève JAMAIS d'erreur.
import { ANNEE_COUT, debutAnnee } from './cout-hausses-liste.js';
import { vueAbsente } from './negociations-donnees.js';

export const VUE_COUTS_FOURNISSEURS = 'v_carnets_hausses_fournisseurs';
export const VUE_COUTS_ARTICLES = 'v_carnets_hausses';
export const COLONNES_COUTS_FOURNISSEURS = Object.freeze(['fournisseur_id', 'date_depart', 'total_euros', 'pourcentage', 'nb_articles_sans_calcul']);
export const COLONNES_COUTS_ARTICLES = Object.freeze(['article_fournisseur_id', 'date_depart', 'etat', 'unite_normalisee', 'reference_date', 'total_euros', 'depense_ht', 'pourcentage', 'nb_hors_unite']);

/** `couper` : une lecture volontairement limitée (sa coupe n'est pas une erreur). */
export async function lireCouts(vue, demande, client, { couper = false } = {}) {
  try {
    let c = client;
    if (!c) { const a = await import('../../os/acces-base.js'); await a.connexionPrete(); c = a.clientBase(); }
    const r = await c.lire(vue, demande);
    return r?.tronque && !couper ? { lecture: 'trop', lignes: [] } : { lecture: 'ok', lignes: r?.lignes ?? [] };
  } catch (e) {
    if (vueAbsente(e)) return { lecture: 'absente', lignes: [] };
    console.warn('Achats : coût des hausses illisible', e?.code ?? e?.message);
    return { lecture: 'panne', lignes: [] };
  }
}
export const lireCoutsFournisseurs = (client = null) => lireCouts(VUE_COUTS_FOURNISSEURS, { colonnes: [...COLONNES_COUTS_FOURNISSEURS], tri: ['fournisseur_id', 'date_depart'] }, client);
const ANNUELS = Object.freeze(['sorte', 'eq', 'annuel']);
/**
 * Les carnets des ARTICLES pour les dates affichées seulement (`annees`) : une lecture par date, pour que le plafond de lignes compte des articles, pas des articles × dates. Une date en échec ou coupée :
 * cet état pour tout, jamais un total partiel. Rend aussi `lues` : les années demandées (une autre année est « en lecture », pas « sans coût »).
 */
export async function lireCoutsArticles(annees, client = null) {
  const lignes = [];
  for (const annee of annees) { // l'une après l'autre : une seule place prise dans la file des lectures, les autres colonnes n'attendent pas
    const r = await lireCouts(VUE_COUTS_ARTICLES, { colonnes: [...COLONNES_COUTS_ARTICLES], filtres: [ANNUELS, ['date_depart', 'eq', debutAnnee(annee)]], tri: ['article_fournisseur_id'] }, client);
    if (r.lecture !== 'ok') return { ...r, lues: [...annees] };
    for (const l of r.lignes) lignes.push(l);
  }
  return { lecture: 'ok', lignes, lues: [...annees] };
}
/** Les années qui ont des carnets, lues sur UNE ligne (la plus ancienne ; la base en crée un par an jusqu'à l'année en cours). Rien de lu : []. Ne lève jamais. */
export async function lireAnneesCouts(client = null) {
  const r = await lireCouts(VUE_COUTS_ARTICLES, { colonnes: ['date_depart'], filtres: [ANNUELS], tri: ['date_depart'], tailleLot: 1, pagesMax: 1 }, client, { couper: true });
  const premiere = Number(String(r.lignes[0]?.date_depart ?? '').slice(0, 4));
  return premiere > 0 && premiere <= ANNEE_COUT ? Array.from({ length: ANNEE_COUT - premiere + 1 }, (_, i) => ANNEE_COUT - i) : [];
}
/** Les carnets annuels de CES articles, toutes les dates (la fiche d'un article interne). */
export const lireCoutsDesArticles = (ids, client = null) => lireCouts(VUE_COUTS_ARTICLES, { colonnes: [...COLONNES_COUTS_ARTICLES], filtres: [ANNUELS, ['article_fournisseur_id', 'in', ids.map(String)]], tri: ['article_fournisseur_id', 'date_depart'] }, client);
