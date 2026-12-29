// Module « Visites » : petits morceaux d'écran communs à la liste et au compte rendu.
import { h } from '../../os/ui.js';
import { personneMaison } from '../../os/comptes-maison.js';

/** « Faite par » : le nom écrit dans l'espace, sinon l'e-mail. */
export const nomDe = (email) => personneMaison(email)?.nom || email || '';

// Le rond de chargement et la carte « Réessayer » sont ceux de la boîte à outils (ils en étaient les modèles) : mêmes noms, pour les écrans du module.
export { chargement, carteErreur } from '../../os/outils-ecran.js';
