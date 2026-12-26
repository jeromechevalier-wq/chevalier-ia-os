// « Le module voisin est-il monté ? » (L6, 25/12/2026) : la seule question que les modules « Chantiers » et « Rentabilité chantier » se posent l'un sur l'autre (un module n'importe
// pas l'autre). La réponse vient de ce que la coque sait des modules montés (js/os/badges.js), pas d'une entrée de menu : il n'y en a plus qu'une pour les deux.
import { modulesMontes } from '../../os/badges.js';

export const chantiersMontes = () => modulesMontes(['achatschantiers']);
export const rentabiliteMontee = () => modulesMontes(['rentabilite']);
export const lesDeuxMontes = () => modulesMontes(['achatschantiers', 'rentabilite']);

// « Espace relié » appris (os/badges.js : la coque le garde, pour ne pas charger ce fichier au démarrage).
export { noterModeRelie, modeRelieConnu } from '../../os/badges.js';
