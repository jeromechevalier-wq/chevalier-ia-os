// Saisie des visites : ce que la page « Visites » et le compte rendu montrent de la même façon.
import { h, dialogue } from '../../os/ui.js';
import { abandonner } from './saisie-donnees.js';

export const APPAREIL_REFUSE = 'Cet appareil refuse d’enregistrer (mémoire pleine ou fermée) : garde cette page ouverte jusqu’à ce que tout soit parti.';

export const avisNonGarde = () => h('p', { class: 'vis-s-rouge vis-s-non-garde', role: 'alert', hidden: true, dataset: { role: 'non-garde' } }, APPAREIL_REFUSE);

/** Abandonner perd le contenu pour de bon : toujours demandé. Rend vrai si c'est fait. */
export async function abandonnerApresAccord(envois) {
  const oui = await dialogue({
    titre: 'Abandonner ?',
    contenu: h('p', {}, envois.length > 1 ? 'Ces éléments ne seront jamais envoyés.' : 'Cet élément ne sera jamais envoyé.'),
    boutons: [{ libelle: 'Garder', valeur: false }, { libelle: 'Abandonner', valeur: true, style: 'danger' }],
  });
  if (oui !== true) return false;
  for (const e of envois) await abandonner(e.element_id);
  return true;
}
