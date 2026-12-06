// Recherche globale des Achats (H5, décisions de Jérôme du 05/12/2026, questions 13 et 14) : factures, fournisseurs, chantiers, articles.
// La recherche des achats passera par UNE porte du serveur (partagée avec le MCP), jamais par la mémoire de l'écran (elle ne verrait que ce qui est déjà chargé).
// Cette porte n'existe pas encore (autre PR, relecture Fable) : tant que `PORTE_RECHERCHE_ACHATS` est vide, chaque module Achats répond par un statut « indisponible » qui est
// montré en GRIS avec un ⓘ (pas de rouge : rien n'est cassé). Aucune porte n'est codée ici, aucun code serveur n'est touché.
// Contrat de la future porte : `porte(type, saisie, { tout }) → { groupes: [{ titre, resultats }], statuts? }` ; chaque résultat porte `chemin` (voir `cheminListeUneLigne` pour un chantier ou un article).

/** La porte du serveur, quand elle existera (une fonction, voir le contrat ci-dessus). Vide aujourd'hui. */
export const PORTE_RECHERCHE_ACHATS = null;

export const TYPES_ACHATS = Object.freeze(['Fournisseurs', 'Factures', 'Chantiers', 'Articles']);

export const TEXTE_ACHATS_INDISPONIBLES = 'Les factures, fournisseurs, chantiers et articles ne sont pas encore cherchables ici.';
export const INFO_ACHATS_INDISPONIBLES = "La recherche des achats passera par une porte du serveur qui n'est pas encore ouverte. En attendant, utilise le champ de recherche de chaque liste.";

/**
 * Réponse d'un module Achats à la recherche globale. `type` : « Fournisseurs », « Factures », « Chantiers » ou « Articles ».
 * Sans porte : un statut gris, le MÊME (clé commune) pour les quatre modules, que la coque ne montre qu'une fois (les types s'additionnent).
 */
export function rechercherAchats(type, saisie, { tout = false, porte = PORTE_RECHERCHE_ACHATS } = {}) {
  if (typeof porte !== 'function') {
    return { groupes: [], statuts: [{ cle: 'achats-porte-absente', etat: 'indisponible', texte: TEXTE_ACHATS_INDISPONIBLES, info: INFO_ACHATS_INDISPONIBLES, types: [type] }] };
  }
  return porte(type, saisie, { tout });
}

/**
 * Où mène un clic sur un chantier ou un article (décision 12) : la liste du type avec CETTE seule ligne (pas d'onglet de fiche). Une adresse sans identifiant n'existe pas : null.
 * Factures et fournisseurs ont leur onglet de fiche (achatsfactures/fournisseur/…), décidé par la porte quand elle existera.
 */
export function cheminListeUneLigne(type, id) {
  const identifiant = String(id ?? '').trim();
  if (!identifiant) return null;
  const base = { Chantiers: 'achatschantiers/liste', Articles: 'achatsarticles/liste' }[type];
  return base ? `${base}/${encodeURIComponent(identifiant)}` : null;
}
