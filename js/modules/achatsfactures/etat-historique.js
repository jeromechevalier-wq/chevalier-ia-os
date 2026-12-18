// Module Achats « Factures », H2 (18/12/2026) : les criteres de l'écran « Historique » (période, dates, recherche, cases cochées) gardés le temps de la session, d'un écran à l'autre.
// Rien n'est écrit sur le disque ni dans la base ; oublié à l'arrêt du module (déconnexion, changement de compte : `arreterEcrans`) ou au rechargement de la page.
let criteres = null;
export const lireCriteresHistorique = () => criteres;
export function poserCriteresHistorique(c) { criteres = c; }
export function oublierCriteresHistorique() { criteres = null; }
