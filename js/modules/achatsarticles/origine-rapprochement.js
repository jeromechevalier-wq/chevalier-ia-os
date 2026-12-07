// D'où vient un rapprochement (rang 4 des onglets à deux niveaux) : LOGIQUE PURE, sans écran. Quand la liste ouvre l'onglet d'un rapprochement, elle note la PAGE de la liste d'où l'on vient
// (« Articles à grouper » ou « Tous les articles »), pour qu'« Annuler » ou la fin du travail ramène à CETTE liste et pas à une autre. Sans mémoire (adresse ouverte à froid, page rechargée) :
// « Articles à grouper ». La mémoire ne garde que la clé, le type et le titre de l'onglet de la liste (aucune donnée).

export const ORIGINE_PAR_DEFAUT = Object.freeze({ type: 'achatsarticles/liste/suggestions', titre: 'Articles à rapprocher' });
/** Sans mémoire, un rapprochement FAIT À LA MAIN (aucune suggestion de l'IA dedans) revient à « Tous les articles » : c'est de là qu'on le fait ; une suggestion revient à « Articles à grouper ». */
export const ORIGINE_MANUELLE_PAR_DEFAUT = Object.freeze({ type: 'achatsarticles/liste', titre: 'Tous les articles' });
const PREFIXE = 'achatsarticles/liste';
const origines = new Map();

/** Note l'onglet de la liste d'où part le rapprochement `jeton` ; ignore un onglet qui n'est pas une liste d'articles. */
export function noterOrigine(jeton, poste) {
  if (typeof jeton !== 'string' || jeton === '' || !poste || typeof poste.type !== 'string' || !(poste.type === PREFIXE || poste.type.startsWith(`${PREFIXE}/`))) return;
  origines.set(jeton, { type: poste.type, titre: typeof poste.titre === 'string' && poste.titre.trim() ? poste.titre.trim() : ORIGINE_PAR_DEFAUT.titre });
  if (origines.size > 50) origines.delete(origines.keys().next().value); // la mémoire ne grossit pas sans fin
}

/** La PAGE de la liste où revenir : { type, titre, adresse } (l'adresse d'une liste est son type). Pas de clé d'onglet : le menu = une page, une liste n'a jamais d'onglet (06/12/2026). */
export function cibleDeRetour(jeton, { suggestion = true } = {}) {
  const o = origines.get(jeton) ?? (suggestion ? ORIGINE_PAR_DEFAUT : ORIGINE_MANUELLE_PAR_DEFAUT);
  return { type: o.type, titre: o.titre, adresse: o.type };
}
