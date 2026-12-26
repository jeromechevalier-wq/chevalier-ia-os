// Le nom de l'espace : raison sociale de la fiche « Identité légale », sinon l'identifiant du projet. Il est saisi à la main : borné et filtré avant d'entrer
// dans le nom du serveur et dans le champ `espace`. Il n'entre JAMAIS dans les instructions. N'importe rien.

export const LONGUEUR_ESPACE = 60;

/** Lettres, chiffres, espaces et ponctuation simple ; 60 caractères au plus. '' si rien ne reste. */
export function nettoyerNomEspace(brut) {
  if (typeof brut !== 'string') return '';
  const propre = brut.normalize('NFC').replace(/[^\p{L}\p{M}\p{N} .,'’&()-]+/gu, ' ').replace(/\s+/g, ' ').trim();
  return [...propre].slice(0, LONGUEUR_ESPACE).join('').trim();
}

/** `lireIdentite` : async → la fiche Identité légale ; une panne ou une fiche vide : le repli. */
export async function nomDeLEspace(lireIdentite, repli) {
  let fiche = null;
  try { fiche = await lireIdentite(); } catch { fiche = null; }
  return nettoyerNomEspace(fiche?.raison_sociale) || nettoyerNomEspace(repli()) || 'espace';
}
