// Portail devis DÉBRANCHÉ le 30/11/2026 (js/os/portail.js, PORTAIL_DEVIS_ACTIF) : ce fichier dit si les adresses du portail s'ouvrent encore en portail.
// Réponse : l'interrupteur, ou bien le crochet de test `window.__portailDevis = true` en mode émulateurs SEULEMENT (comme window.__accesBase), pour que les tests
// du portail (code gardé) tournent encore. Le crochet ne remet jamais l'entrée « Portail devis » du menu du compte. Hors émulateurs, il est ignoré.
import { MODE_EMULATEURS } from './firebase.js';
import { PORTAIL_DEVIS_ACTIF } from './portail.js';

export const portailDevisBranche = () => PORTAIL_DEVIS_ACTIF || (MODE_EMULATEURS && window.__portailDevis === true);
