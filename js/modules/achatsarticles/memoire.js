// PERF1 · P1 (15/12/2026) : la mémoire du module Articles (liste et fiches) : le dernier état lu de chaque page, pour qu'un onglet rouvert s'affiche tout de suite
// (js/modules/achatscommun/instantanes.js). Vidée à l'arrêt du module (ecrans.js, `arreterEcrans` : déconnexion, changement d'espace) et à chaque écriture.
// Le signal « articles modifiés » (articles-modifies.js, sous-onglet « Rapprochement ») la vide aussi : c'est la mémoire, et non l'écran quitté, qui l'écoute.
import { creerMemoire } from '../achatscommun/instantanes.js';
import { surArticlesModifies } from './articles-modifies.js';

export const memoireArticles = creerMemoire();
surArticlesModifies(() => { memoireArticles.vider(); });
