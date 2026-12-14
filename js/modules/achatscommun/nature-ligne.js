// 090 (SIA, 13/12/2026) : la phrase du ⓘ d'une ligne de frais ou de charge, partout où elle s'affiche (facture : Examiner, liste, fiche). Texte pur, testé.
/** « Cette ligne n'est pas un article à rapprocher : <raison>. Elle compte dans le total de la facture. » ; sans raison gardée : « – » dit pourquoi, jamais une bulle vide. */
export function phraseNature(raison) {
  const r = String(raison ?? '').trim().replace(/[.\s]+$/, '');
  return r
    ? `Cette ligne n’est pas un article à rapprocher : ${r}. Elle compte dans le total de la facture.`
    : 'Cette ligne n’est pas un article à rapprocher (frais ou charge). Aucune raison n’est gardée. Elle compte dans le total de la facture.';
}
