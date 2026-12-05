// La page Réglages chargée quand on l'ouvre (étape 4B du temps de chargement, 05/12/2026). js/os/reglages.js tire une quinzaine de fichiers (Mon espace, Membres,
// Déploiement, Mes tests, Connexion à la base, identité légale…) qui ne servent pas à afficher l'accueil : la coque (js/main.js chez Jérôme, js/os/espace-modules.js
// chez un client) importe CE fichier, et le navigateur ne demande reglages.js qu'à l'ouverture de #/reglages. Mesure : 14 fichiers de moins au démarrage.
// Pendant l'arrivée du fichier : le rond dans la zone de l'écran ; fichier introuvable : « Cet écran n'a pas pu se charger. » et « Réessayer » (js/os/ecrans-differes.js).
import { creerEcransDifferes } from './ecrans-differes.js';

const R = creerEcransDifferes(() => import('./reglages.js').then((m) => ({ afficher: m.monterReglages })));

/** Même contrat que `monterReglages(conteneur, segs, ctx)` de js/os/reglages.js (appelée à chaque changement d'adresse sous `reglages`) : renvoie `quitter()`. */
export const monterReglages = R.afficher;
