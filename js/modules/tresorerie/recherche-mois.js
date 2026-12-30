// Trésorerie, « la recherche signale les autres mois » (30/12/2026) : combien de lignes chaque AUTRE onglet montrera pour le mot tapé. Logique PURE (aucun réseau, aucune page).
// La correspondance et les filtres sont ceux du tableau, les mêmes fonctions (`filtrerRecherche`, `filtrerEtTrier`) : aucune règle de recherche n'est écrite ici.
import { filtrerEtTrier } from '../../os/feuille-excel.js';
import { COLONNES_FILTRE, cleNom, filtrerRecherche, vueTableau } from './logique.js';

export const TEXTES_AILLEURS = Object.freeze({
  sansDate: 'Sans date',
  nulle: 'Aucune ligne, dans aucun mois.',
  plus: (n) => `+ ${n} mois`,
});

const MOIS = ['janvier', 'février', 'mars', 'avril', 'mai', 'juin', 'juillet', 'août', 'septembre', 'octobre', 'novembre', 'décembre'];
/** « 2027-01 » → « janvier 27 ». */
const moisEnMots = (m) => `${MOIS[Number(m.slice(5, 7)) - 1]} ${m.slice(2, 4)}`;
const majuscule = (t) => t.charAt(0).toUpperCase() + t.slice(1);
const indice = (m) => Number(m.slice(0, 4)) * 12 + Number(m.slice(5, 7));

/**
 * Les autres onglets qui ont des résultats : [{ cle: 'AAAA-MM' | 'sans_date', nom, nombre }], les mois les plus proches du mois courant d'abord (à égalité, le mois à venir), « Sans date » à la fin.
 * `lecture` : la réponse de `tresorerie_lire_tous_les_mois` ; `vue` : la vue affichée (une vue « tous les mois » : null) ; `moisOuvert` : l'onglet affiché, jamais rendu.
 * « Sans date » est la vue du même nom (celle que le clic ouvre) ; jamais quand le mois courant est ouvert, qui montre déjà ces lignes. `nombre` : les LIGNES que le tableau montrera.
 */
export function rechercheAilleurs({ lecture, vue, recherche, colonnes = {}, moisOuvert }) {
  const v = vueTableau(vue);
  if (!lecture || !v || v.tousMois || !cleNom(recherche)) return null;
  const trouvees = filtrerEtTrier(filtrerRecherche(lecture.lignes, recherche), COLONNES_FILTRE, { filtres: colonnes });
  const parMois = new Map();
  for (const l of trouvees) {
    if (v.appartenance && !l.boutons.includes(v.appartenance)) continue;
    for (const m of l.mois) if (m !== moisOuvert) parMois.set(m, (parMois.get(m) ?? 0) + 1);
  }
  const courant = indice(lecture.mois_courant);
  const sortie = [...parMois.keys()]
    .sort((a, b) => Math.abs(indice(a) - courant) - Math.abs(indice(b) - courant) || indice(b) - indice(a))
    .map((m) => ({ cle: m, nom: majuscule(moisEnMots(m)), nombre: parMois.get(m) }));
  const sansDate = moisOuvert === lecture.mois_courant ? 0 : trouvees.filter((l) => l.boutons.includes('sans_date')).length;
  if (sansDate) sortie.push({ cle: 'sans_date', nom: TEXTES_AILLEURS.sansDate, nombre: sansDate });
  return sortie;
}

/** La phrase devant les pastilles. `ici` : les lignes que le tableau montre ; `autres` : le nombre de pastilles ; `mois` : l'onglet affiché. */
export function phraseAilleurs({ ici, autres, mois }) {
  if (ici > 0) return `${ici} ${ici > 1 ? 'lignes' : 'ligne'} en ${moisEnMots(mois)}.${autres ? ' Aussi dans :' : ''}`;
  return autres ? `Rien en ${moisEnMots(mois)}. Trouvé ailleurs :` : TEXTES_AILLEURS.nulle;
}
