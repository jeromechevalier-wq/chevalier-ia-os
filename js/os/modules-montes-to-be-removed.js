// Les modules montés par la coque (L6, 25/12/2026) : une seule réponse à « le module voisin est-il là ? », pour les écrans (achatscommun/module-voisin.js) et pour les onglets
// (postes-coque.js). La coque l'écrit à son montage. Tant qu'elle n'a rien écrit (tests de logique), tout est considéré monté.
let montes = null;
export const noterModulesMontes = (ids) => { montes = ids ? new Set(ids) : null; };
export const modulesMontes = (ids) => montes === null || ids.every((id) => montes.has(id));
