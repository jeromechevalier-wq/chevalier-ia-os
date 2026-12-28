// Module « Devis 0.2.0 » (identifiant interne `devisbase`, PR 3a, 28/11/2026) : montage LÉGER (étape 4B du temps de chargement, 05/12/2026).
// Déclaration : js/os/registre.js (`seulJerome`, `surReglage`, `incompatibles`) ; il ne s'allume que par le champ `modules` d'une maison, jamais avec Devis 0.1.0.
// Tout ce qui dessine (devisbase/catalogue, les réglages) est dans ecrans.js, chargé quand on l'ouvre (js/os/ecrans-differes.js).
// Les données vivent dans la base de l'espace (pas dans Firebase) : `demarrer` n'écoute rien ; le direct suit l'écran.
import { creerEcransDifferes } from '../../os/ecrans-differes.js';

const E = creerEcransDifferes(() => import('./ecrans.js'));
export const afficher = E.afficher;
export const reglages = E.reglages;
export const preparerReglages = E.preparerReglages; // la page Réglages l'attend avant de ranger les sections (js/os/reglages.js)

export const actionsRapides = [];
// « + Nouveau » (spec « bouton unique », 25/12/2026).
export const creationsDuModule = [{ id: 'article', libelle: 'Article', icone: 'tag', action: E.action((m) => m.creerArticle()) }];

export function demarrer() { /* aucune donnée Firebase à écouter au démarrage : le catalogue se lit à l'ouverture de l'écran */ }

export function arreter() {
  E.charges()?.arreterEcrans(); // l'écran monté ; rien à arrêter si aucun écran n'a été ouvert
}

/** Pas de recherche globale pour ce module. */
export function rechercher() {
  return { groupes: [] };
}
