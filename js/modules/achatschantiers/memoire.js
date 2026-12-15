// PERF1 · P1 (15/12/2026) : la mémoire du module Chantiers (liste et fiches) : le dernier état lu de chaque page, pour qu'un onglet rouvert s'affiche tout de suite
// (js/modules/achatscommun/instantanes.js). Vidée à l'arrêt du module (ecrans.js, `arreterEcrans` : déconnexion, changement d'espace) et à chaque écriture.
import { creerMemoire } from '../achatscommun/instantanes.js';

export const memoireChantiers = creerMemoire();
