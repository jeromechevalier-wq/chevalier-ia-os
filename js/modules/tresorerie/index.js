// Module « Trésorerie » (PR 3) : montage LÉGER. Tout ce qui dessine (tresorerie/tableau) est dans ecrans.js, chargé quand on l'ouvre (js/os/ecrans-differes.js).
// Réservé à un seul client (`seulJerome` et `surReglage`, js/os/registre.js), monté seulement si le champ `modules` de la maison le liste. Les données vivent dans la base de l'espace.
// Ses quatre créations sont dans « + Nouveau » (25/12/2026) ; aucune recherche. Réglages : la seule section « Sauvegarde » (PR 7).
import { creerEcransDifferes } from '../../os/ecrans-differes.js';
import { reinitialiserEtat } from './etat.js';

const E = creerEcransDifferes(() => import('./ecrans.js'));
export const afficher = E.afficher;
export const reglages = E.reglages;
export const preparerReglages = E.preparerReglages; // la page Réglages l'attend avant de ranger les sections (js/os/reglages.js)

export const actionsRapides = [];
// « + Nouveau » (spec « bouton unique », 25/12/2026) : la fenêtre s'ouvre là où l'on est.
export const creationsDuModule = [
  { id: 'decaissement', libelle: 'Décaissement', icone: 'arrow-up', action: E.action((m) => m.ajouterMouvement('sortie')) },
  { id: 'encaissement', libelle: 'Encaissement', icone: 'arrow-down', action: E.action((m) => m.ajouterMouvement('entree')) },
  { id: 'societe', libelle: 'Société', icone: 'building-2', action: E.action((m) => m.creerSociete()) },
  { id: 'depense-recurrente', libelle: 'Dépense récurrente', icone: 'refresh-cw', action: E.action((m) => m.creerDepenseRecurrente()) },
];

/** Aucune donnée Firebase à écouter (la coque démarre ce module comme les autres, sans rien lui donner de plus). */
export function demarrer() {}

export function arreter() {
  E.charges()?.arreterEcrans(); // l'écran monté ; rien à arrêter si aucun écran n'a été ouvert
  reinitialiserEtat(); // l'onglet, le bouton et le filtre choisis sont oubliés avec la session
}

export function rechercher() { return { groupes: [] }; }
