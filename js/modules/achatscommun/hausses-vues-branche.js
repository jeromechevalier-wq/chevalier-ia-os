// Page à vues de « Prix et hausses » : ce fichier dit si elle est LA page. Réponse : l'interrupteur (passé par l'appelant), ou le crochet de test `window.__haussesVues = true`
// en mode émulateurs SEULEMENT (comme le portail). Hors émulateurs, le crochet est ignoré.
import { MODE_EMULATEURS } from '../../os/firebase.js';

// `window.__haussesAncienne = true` (émulateurs seulement) rejoue l'ANCIENNE page, code gardé en sommeil, pour ses tests.
export const haussesAVues = (interrupteur) => (interrupteur === true && !(MODE_EMULATEURS && window.__haussesAncienne === true)) || (MODE_EMULATEURS && window.__haussesVues === true);

/** Émulateurs seulement : un état gardé de poste fourni par un test (`window.__etatGardeHausses`), pour essayer l'ouverture d'un ancien état à l'écran. Hors émulateurs : toujours null. */
export const etatGardeDeTest = () => (MODE_EMULATEURS && window.__etatGardeHausses) || null;
