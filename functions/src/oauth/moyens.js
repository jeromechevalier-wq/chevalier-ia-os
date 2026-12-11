// Moyens de connexion allumés dans cette maison, côté serveur : champ `connexion` de reglages_maison/public, le MÊME que lit l'écran avant la connexion,
// lu avec le SDK d'administration. Absent, illisible ou mal formé = éteint (Google seul). Jamais une variable d'environnement ni un paramètre d'adresse :
// les essais injectent leur propre lecteur dans le routeur. Mode d'emploi : docs/connexion-sans-google.md.
export const DUREE_CACHE_MOYENS_MS = 60_000;

/** Rend une fonction `async () => valeur brute du champ` (cache de 60 s ; une lecture en échec éteint tout et n'est pas gardée). */
export function creerLecteurMoyens({ donnees, maintenant = () => Date.now() }) {
  let cache = null;
  return async () => {
    const t = maintenant();
    if (cache && cache.expire > t) return cache.valeur;
    try {
      const fiche = await donnees.document('reglages_maison', 'public');
      cache = { valeur: fiche?.connexion, expire: t + DUREE_CACHE_MOYENS_MS };
      return cache.valeur;
    } catch {
      cache = null;
      return undefined;
    }
  };
}
