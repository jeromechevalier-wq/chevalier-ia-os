// Menu « Achats » rangé par métiers (A21, 30/11/2026) : le compteur de l'entrée « Articles à grouper » et le filtre que son adresse allume.
// Le nombre = articles « Suggestions IA à valider » : le MÊME calcul que le bouton de filtre de l'écran (logique.js construireListe, selection.js comptesFiltres),
// sur les seules tables qui décident de l'état (articles et rapprochements, lues par donnees.js `compterSuggestions`) ; lecture incomplète = null (rien n'est montré).
// L'adresse achatsarticles/liste/suggestions ouvre la liste avec le filtre en un clic « Suggestions IA à valider » déjà allumé (un second clic ou sa pastille l'éteint).
import { construireListe } from './logique.js';
import { comptesFiltres, filtreRapideActif } from './selection.js';

export const CLE_COMPTEUR_ARTICLES = 'achats.articles-suggestions';
export const FILTRE_SUGGESTIONS = 'suggestions';
export const ROUTE_LISTE = 'achatsarticles/liste';
/** Mots du compteur du menu (dessin validé : « IA 94 ») et phrase lue par un lecteur d'écran. */
export const MOTS_COMPTEUR_ARTICLES = Object.freeze({ avant: 'IA', texte: 'suggestions de l’IA à valider' });

/** Nombre de suggestions de l'IA à valider, à partir des articles et des rapprochements lus. */
export const nombreSuggestions = (articles, rapprochements) => comptesFiltres(construireListe(articles, rapprochements, [], new Map())).suggere;

/**
 * PERF1 · P2 (16/12/2026) : LA lecture du nombre « IA N », commune à l'écran (donnees.js, compterSuggestions) ET au serveur (action `compteurs_menu` de la porte,
 * functions/src/base/compteurs-menu.js, copie faite par scripts/preparer-fonctions.js) : les seules tables qui décident de l'état (articles, rapprochements), colonnes réduites,
 * puis la règle du bouton de filtre (nombreSuggestions). `client` = { lire(table, { colonnes, tri }) } rend { lignes, tronque }. Liste coupée : null ; une erreur de lecture est levée.
 */
export async function compterSuggestionsDe(client) {
  const [a, r] = await Promise.all([
    client.lire('articles_fournisseur', { colonnes: ['id'], tri: ['id'] }),
    client.lire('rapprochements_articles', { colonnes: ['article_fournisseur_id', 'article_reference_id', 'valide_le'], tri: ['article_fournisseur_id'] }),
  ]);
  if (a.tronque || r.tronque) return null;
  return nombreSuggestions(a.lignes, r.lignes);
}

/** Le filtre de l'adresse est-il encore en place (filtre en un clic « Suggestions IA à valider ») ? */
export const filtreEncorePose = (criteres) => filtreRapideActif(criteres) === 'suggere';
