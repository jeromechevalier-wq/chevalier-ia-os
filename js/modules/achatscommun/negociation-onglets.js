// Module Achats (commun) : la PARTIE PURE de l'écran « Négociations d'un fournisseur » en liste à onglets (N2, spec validée le 24/12/2026) : les quatre onglets, l'onglet ouvert par défaut et LE
// bouton jaune (la même règle que l'ancien bandeau : `actionDuMoment`), la phrase de compteur, la recherche, les choix de « En cours » et le tri des tableaux. Aucun DOM, aucun réseau, aucun calcul métier.
// Testé par node (tests/achatscommun-negociation-onglets.test.js).

export const ONGLETS_NEGOCIATION = Object.freeze(['a-decider', 'en-cours', 'terminees', 'historique']);

export const TEXTES_ONGLETS = Object.freeze({
  etiquette: 'Listes des négociations de ce fournisseur',
  libelles: Object.freeze({ 'a-decider': 'À décider', 'en-cours': 'En cours', terminees: 'Terminées', historique: 'Historique' }),
  noterAppel: 'Noter un appel',
  rechercher: 'Rechercher un article',
  choix: Object.freeze({ tout: 'Tout', a_contacter: 'À contacter', attendue: 'Réponse attendue', relancer: 'À relancer' }),
  aContacter: 'À contacter',
  attendue: 'Réponse attendue',
  relancer: '⚠ À relancer',
  contacter: 'Contacter',
  relancerGeste: 'Relancer',
  noterReponse: 'Noter sa réponse',
  fermerResume: 'fermer',
  sansPrix: 'Prix d’avant la hausse non gardé pour cette négociation.',
});

/** L'onglet demandé par l'adresse : un des quatre, sinon null (l'onglet par défaut). */
export const ongletValide = (o) => (ONGLETS_NEGOCIATION.includes(o) ? o : null);

/** Spec §4 : l'onglet ouvert par défaut et le bouton jaune ('contacter', 'negocier', 'noter' ou null), d'après `actionDuMoment` (relancer, décider, contacter, noter, rien, inconnu). */
export function ongletEtJaune(action) {
  switch (action?.cle) {
    case 'relancer': case 'contacter': return { onglet: 'en-cours', jaune: 'contacter' };
    case 'decider': return { onglet: 'a-decider', jaune: 'negocier' };
    case 'noter': return { onglet: 'en-cours', jaune: 'noter' };
    default: return { onglet: 'a-decider', jaune: null };
  }
}

const pluriel = (n, un, plusieurs) => `${n} ${n > 1 ? plusieurs : un}`;
/** « 4 hausses à décider · 4 négociations en cours, dont 1 à relancer · 2 terminées » (les parties à zéro sont omises ; `aDecider` null : non lu, rien n'en est dit). */
export function phraseCompteur({ aDecider = null, enCours = 0, aRelancer = 0, terminees = 0 } = {}) {
  return [
    aDecider ? `${pluriel(aDecider, 'hausse', 'hausses')} à décider` : null,
    enCours ? `${pluriel(enCours, 'négociation', 'négociations')} en cours${aRelancer ? `, dont ${aRelancer} à relancer` : ''}` : null,
    terminees ? pluriel(terminees, 'terminée', 'terminées') : null,
  ].filter(Boolean).join(' · ');
}

/** Les choix « En cours » d'après l'état d'un article (`etatArticle`) : « Réponse attendue » compte aussi les articles à relancer (le dessin). */
export function dansChoix(etat, choix) {
  if (choix === 'a_contacter') return etat?.contacte === false;
  if (choix === 'attendue') return etat?.contacte === true;
  if (choix === 'relancer') return etat?.contacte === true && etat.aRelancer === true;
  return true;
}

const simple = (t) => String(t ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().trim();
/** La recherche porte sur le nom de l'article, sans accents ni majuscules ; vide : tout. */
export const correspond = (nom, recherche) => simple(nom).includes(simple(recherche));

/**
 * Trie par une colonne : `valeurDe(ligne)` rend un nombre, un texte ou null. Une valeur inconnue (null) est TOUJOURS en bas, dans les deux sens. Sans tri : l'ordre de départ est gardé.
 */
export function trierLignes(lignes, tri, valeurDe) {
  if (!tri) return [...lignes];
  const sens = tri.sens === 'asc' ? 1 : -1;
  return [...lignes].sort((a, b) => {
    const x = valeurDe(a, tri.col), y = valeurDe(b, tri.col);
    const vx = x === null || x === undefined || Number.isNaN(x), vy = y === null || y === undefined || Number.isNaN(y);
    if (vx || vy) return vx && vy ? 0 : vx ? 1 : -1;
    return sens * (typeof x === 'string' ? x.localeCompare(String(y), 'fr') : x - y);
  });
}
/** Un clic sur un en-tête : d'abord le sens naturel de la colonne (texte : A→Z ; nombre : le plus grand en haut), puis l'inverse. */
export const basculerTri = (tri, col, depart = 'desc') => (tri?.col === col ? { col, sens: tri.sens === 'asc' ? 'desc' : 'asc' } : { col, sens: depart });
