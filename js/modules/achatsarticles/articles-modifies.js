// Petit signal « les articles ont changé » du module Articles (rang 4 des onglets à deux niveaux) : quand le sous-onglet « Rapprochement » écrit ou relit (valider, refuser, annuler un refus), la liste et la fiche
// de l'article, ouvertes dans d'autres onglets, se relisent. Aucune donnée n'y passe : seulement « relis ». Un seul fichier, dans ce module (un module Achats n'en importe pas un autre).
const ecouteurs = new Set();

/** Prévient les écrans ouverts que des articles ont changé. `ids` : les articles des fournisseurs que le geste vient de rapprocher ou de sortir (la liste décoche ceux-là). Jamais d'exception : un écouteur en panne n'empêche pas les autres. */
export function annoncerArticlesModifies(ids = []) {
  const propres = Array.isArray(ids) ? ids.filter((i) => i !== null && i !== undefined).map(String) : [];
  for (const f of [...ecouteurs]) { try { f(propres); } catch (e) { console.warn('Articles : relecture demandée non faite', e?.message); } }
}

/** S'abonne au signal (l'écouteur reçoit les identifiants concernés) ; rend la fonction pour se désabonner. */
export function surArticlesModifies(f) {
  if (typeof f !== 'function') return () => {};
  ecouteurs.add(f);
  return () => { ecouteurs.delete(f); };
}
