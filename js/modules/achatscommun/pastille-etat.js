// Module Achats (commun) : LA pastille d'état d'un article ou d'une ligne, dans Prix et hausses (même règle, mêmes mots, mêmes couleurs : etat-articles.js). Créée pour la fiche de
// l'article (une pastille sous le nom de chaque fournisseur, PR « pastilles par fournisseur », 06/12/2026). Reçoit le résultat d'etatLigne ; rend rien s'il n'y a pas d'état
// (pas d'état = pas de pastille : ce n'est pas une donnée manquante). Avec « +N » (la ligne regroupe des articles d'états différents), un ⓘ cliquable (composant commun) dit le détail.
import { h, iconeInfo } from '../../os/ui.js';
import { feuilleCommune } from './feuille-commune.js';
import { MOTS_ETATS } from './etat-articles.js';

/**
 * `etat` : { cle, libelle, classe, plus, bulle } (résultat d'etatLigne) ou null. `role` : le data-role de la pastille (« etat-fournisseur » sur la fiche ; Prix et hausses garde le sien, « etat-pastille »).
 * Rend un élément (la pastille seule, ou la pastille suivie du ⓘ dans un conteneur) ou null.
 */
export function pastilleEtat(etat, { role = 'etat-fournisseur' } = {}) {
  if (!etat) return null;
  feuilleCommune();
  // « Hausse acceptée » n'est pas un statut de négociation : une mention en texte neutre, pas une pastille.
  const pastille = h('span', { class: etat.cle === 'accepte' ? 'aide ac-mention-etat' : `ta-hausse-pastille ${etat.classe}`, dataset: { role, etat: etat.cle, plus: String(etat.plus ?? 0) } }, etat.libelle);
  if (!etat.plus) return pastille;
  return h('span', { class: 'ac-etat-groupe', dataset: { role: `${role}-groupe` } }, pastille, iconeInfo(etat.bulle, `État : ${MOTS_ETATS[etat.cle]}`));
}
