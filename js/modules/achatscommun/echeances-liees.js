// Ce que les Achats montrent du module Échéances (E3) : seulement quand il est monté. Module éteint : rien n'est ajouté à l'écran, aucun fichier chargé, aucun appel.
// Le contenu est chargé à part et rempli après coup : une panne ne casse jamais la page qui l'accueille (rien ne s'affiche).
import { h } from '../../os/ui.js';
import { moduleMonte } from '../../os/montage.js';

export const echeancesAllumees = () => moduleMonte('echeances');

/** Un emplacement, rempli par `remplir(module, element)` (module = js/modules/echeances/sur-fournisseur.js). Sans le module Échéances : null. */
export function emplacementEcheances(role, remplir) {
  if (!echeancesAllumees()) return null;
  const element = h('div', { dataset: { role }, hidden: true });
  import('../echeances/sur-fournisseur.js').then((m) => remplir(m, element)).catch((e) => console.warn('Échéances : affichage impossible', e?.code ?? e?.message));
  return element;
}
