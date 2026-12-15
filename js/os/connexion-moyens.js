// Moyens de connexion (« se connecter sans compte Google », 11/12/2026) : LA règle unique « quels fournisseurs Firebase sont acceptés selon les moyens allumés ».
// Google est toujours accepté. Microsoft et le lien par e-mail sont ÉTEINTS tant qu'ils ne sont pas écrits dans le champ `connexion` de reglages_maison/public
// (liste parmi « microsoft », « lienEmail »). Champ absent, illisible ou mal formé = éteint. Mode d'emploi : docs/connexion-sans-google.md.
// Ce fichier n'importe rien : il est copié tel quel vers le serveur par scripts/preparer-fonctions.js (l'écran et le serveur appliquent la même règle).

/** `valeur` = champ `connexion` tel qu'il est lu. Tout ce qui n'est pas une liste contenant exactement le nom d'un moyen le laisse éteint. */
export function moyensAllumes(valeur) {
  const liste = Array.isArray(valeur) ? valeur : [];
  return Object.freeze({ microsoft: liste.includes('microsoft'), lienEmail: liste.includes('lienEmail') });
}

/** Au moins un moyen en plus de Google est-il allumé ? (les textes qui disent « compte Google » deviennent alors neutres) */
export const autreMoyenAllume = (moyens) => moyens?.microsoft === true || moyens?.lienEmail === true;

/** Valeurs acceptées de `sign_in_provider` (jeton Firebase). Un lien e-mail donne « password » : il n'est accepté que si le lien est allumé. */
export function fournisseursAcceptes(moyens) {
  return ['google.com', ...(moyens?.microsoft === true ? ['microsoft.com'] : []), ...(moyens?.lienEmail === true ? ['password'] : [])];
}

export const fournisseurAccepte = (fournisseur, moyens) => fournisseursAcceptes(moyens).includes(fournisseur);
