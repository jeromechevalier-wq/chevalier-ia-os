// Module « Visites » (spec du 25/12/2026) : montage LÉGER, les écrans sont dans ecrans.js (js/os/ecrans-differes.js). Ordinateur, sauf la saisie (téléphone et tablette).
// Allumé seulement si le champ `modules` d'une maison le liste (`surReglage`) ; réservé au titulaire comme les fiches des clients (js/os/maison-modules.js).
// Routes : visites/liste, visites/visite/<id>, visites/saisie/…
import { creerEcransDifferes } from '../../os/ecrans-differes.js';
import { lien } from '../../os/router.js';

const E = creerEcransDifferes(() => import('./ecrans.js'));
export const afficher = E.afficher;
export const reglages = E.reglages;
export const preparerReglages = E.preparerReglages; // la page Réglages l'attend avant de ranger les sections

export const actionsRapides = [];

let entree = null; // « Nouvelle visite » dans le bandeau d'un téléphone (dessin 0, spec 2.1) : ce bandeau n'existe pas sur ordinateur

export function demarrer() {
  const bandeau = document.querySelector('.bandeau-ordinateur');
  if (!bandeau || entree) return;
  entree = document.createElement('a');
  entree.className = 'bandeau-ordinateur-visite';
  entree.href = lien('visites/saisie');
  entree.textContent = 'Nouvelle visite';
  bandeau.querySelector('.bandeau-ordinateur-fermer')?.before(entree);
}
export function arreter() {
  entree?.remove();
  entree = null;
  E.charges()?.arreterEcrans();
}
export function rechercher() { return { groupes: [] }; }
