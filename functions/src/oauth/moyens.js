// Moyens de connexion allumés dans cette maison, côté serveur : champ `connexion` de reglages_maison/public, le MÊME que lit l'écran avant la connexion,
// lu avec le SDK d'administration. Absent, illisible ou mal formé = éteint (Google seul). Jamais une variable d'environnement ni un paramètre d'adresse :
// les essais injectent leur propre lecteur dans le routeur. Mode d'emploi : docs/connexion-sans-google.md.
export const DUREE_CACHE_MOYENS_MS = 60_000;
/** Au-delà, la page d'autorisation n'attend plus : Google seul. */
export const DELAI_LECTURE_MOYENS_MS = 2_000;

/** Rend une fonction `async () => valeur brute du champ` (cache de 60 s ; une lecture en échec ou trop lente éteint tout et n'est pas gardée). */
export function creerLecteurMoyens({ donnees, maintenant = () => Date.now(), delaiMs = DELAI_LECTURE_MOYENS_MS }) {
  let cache = null;
  return async () => {
    const t = maintenant();
    if (cache && cache.expire > t) return cache.valeur;
    let minuteur;
    try {
      const tropLent = new Promise((_, refuser) => { minuteur = setTimeout(() => refuser(new Error('lecture trop lente')), delaiMs); });
      const fiche = await Promise.race([donnees.document('reglages_maison', 'public'), tropLent]);
      cache = { valeur: fiche?.connexion, expire: t + DUREE_CACHE_MOYENS_MS };
      return cache.valeur;
    } catch {
      cache = null;
      return undefined;
    } finally {
      clearTimeout(minuteur);
    }
  };
}
