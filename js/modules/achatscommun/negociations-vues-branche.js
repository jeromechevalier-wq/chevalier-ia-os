// Page à vues de « Négociations » : ce fichier dit si elle est LA page. Réponse : l'interrupteur (passé par l'appelant), ou le crochet de test `window.__negociationsVues = true`
// en mode émulateurs SEULEMENT (comme le portail). Hors émulateurs, le crochet est ignoré.
import { MODE_EMULATEURS } from '../../os/firebase.js';

// `window.__negociationsAncienne = true` (émulateurs seulement) rejoue l'ANCIENNE page, code gardé en sommeil, pour ses tests.
export const negociationsAVues = (interrupteur) => (interrupteur === true && !(MODE_EMULATEURS && window.__negociationsAncienne === true)) || (MODE_EMULATEURS && window.__negociationsVues === true);
