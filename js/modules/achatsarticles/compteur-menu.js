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

/** Le filtre de l'adresse est-il encore en place (filtre en un clic « Suggestions IA à valider ») ? */
export const filtreEncorePose = (criteres) => filtreRapideActif(criteres) === 'suggere';
