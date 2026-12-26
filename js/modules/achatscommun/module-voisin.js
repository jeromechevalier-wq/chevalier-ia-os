// « Le module voisin est-il monté ? » (L6, 25/12/2026) : la seule question que les modules « Chantiers » et « Rentabilité chantier » se posent l'un sur l'autre (un module n'importe
// pas l'autre). La réponse vient de ce que la coque sait des modules montés (js/os/badges.js), pas d'une entrée de menu : il n'y en a plus qu'une pour les deux.
import { modulesMontes, annoncerVisibiliteMenu } from '../../os/badges.js';

export const chantiersMontes = () => modulesMontes(['achatschantiers']);
export const rentabiliteMontee = () => modulesMontes(['rentabilite']);
export const lesDeuxMontes = () => modulesMontes(['achatschantiers', 'rentabilite']);

// Espace relié à un logiciel de chantier, tel qu'un écran ou le menu l'a appris : « + Nouveau » cache alors « Chantier », comme l'ancien bouton. Tant qu'on ne sait pas : l'entrée reste (au clic, la phrase).
let relie = false;
export function noterModeRelie(v) {
  if (relie === (v === true)) return;
  relie = v === true;
  annoncerVisibiliteMenu('chantier-relie', relie); // la coque refait la liste de « + Nouveau »
}
export const modeRelieConnu = () => relie;
