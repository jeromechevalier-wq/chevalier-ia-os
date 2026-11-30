// A50 (29/11/2026) : d'où le module Devis lit et écrit son CATALOGUE (articles, familles, composition des ouvrages).
//  - 'firestore' (par défaut, rien ne change) : les écouteurs de donnees.js, comme avant ;
//  - 'base' : l'adaptateur adaptateur-base.js, qui passe par les portes du serveur (fonction devisBase) et la base SQL de l'espace.
// Drapeau DÉSACTIVÉ par défaut, posé seulement à la main dans un navigateur d'essai (clé ci-dessous dans le stockage local), en attendant la décision de Jérôme
// (voir la PR A50). Les devis, le vocabulaire, les réglages et la sauvegarde restent dans Firestore dans tous les cas (première tranche). Logique PURE.
export const CLE_SOURCE_CATALOGUE = 'devis.sourceCatalogue';
export const SOURCE_FIRESTORE = 'firestore';
export const SOURCE_BASE = 'base';

/** 'base' seulement si le stockage le dit exactement ; tout le reste (absent, illisible, autre valeur) : 'firestore'. */
export function sourceCatalogue(stockage = globalThis.localStorage) {
  try { return stockage?.getItem?.(CLE_SOURCE_CATALOGUE) === SOURCE_BASE ? SOURCE_BASE : SOURCE_FIRESTORE; } catch { return SOURCE_FIRESTORE; }
}
