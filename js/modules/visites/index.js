// Module « Visites » (spec du 25/12/2026, PR A des écrans du bureau) : montage LÉGER, les écrans sont dans ecrans.js (js/os/ecrans-differes.js). Ordinateur seulement.
// Allumé seulement si le champ `modules` d'une maison le liste (`surReglage`) ; réservé au titulaire comme les fiches des clients (js/os/maison-modules.js).
// Routes : visites/liste, visites/visite/<id>.
import { creerEcransDifferes } from '../../os/ecrans-differes.js';

const E = creerEcransDifferes(() => import('./ecrans.js'));
export const afficher = E.afficher;
export const reglages = E.reglages;
export const preparerReglages = E.preparerReglages; // la page Réglages l'attend avant de ranger les sections

export const actionsRapides = []; // « Nouvelle visite » arrive avec l'écran de saisie

export function demarrer() { /* rien à écouter : tout est lu à l'ouverture d'un écran */ }
export function arreter() { E.charges()?.arreterEcrans(); }
export function rechercher() { return { groupes: [] }; }
