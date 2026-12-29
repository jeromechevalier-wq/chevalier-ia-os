// gabarit:verrou-debut
// MODULE TÉMOIN (module d'exemple, modèle des modules neufs) : montage LÉGER, les écrans sont dans ecrans.js (js/os/ecrans-differes.js). Ordinateur seulement.
// Jamais visible chez un client : drapeau `gabarit` de js/os/registre.js (monté seulement en mode d'essai, par js/main.js).
// gabarit:verrou-sinon
// // MODULE « Fiches témoin » : montage LÉGER, les écrans sont dans ecrans.js (js/os/ecrans-differes.js). Ordinateur seulement.
// gabarit:verrou-fin
// Routes : temoin/liste, temoin/fiche/<id>.
import { creerEcransDifferes } from '../../os/ecrans-differes.js';
import { ETAPES_DEPLOIEMENT_TEMOIN } from './deploiement.js';

const E = creerEcransDifferes(() => import('./ecrans.js'));
export const afficher = E.afficher;
export const reglages = E.reglages;
export const preparerReglages = E.preparerReglages; // la page Réglages l'attend avant de ranger les sections

// « + Nouveau » est la seule porte pour créer : la fenêtre d'ajout vient avec les écrans, puis s'ouvre.
export const actionsRapides = [{ id: 'fiche-temoin', libelle: 'Fiche témoin', icone: 'file-text', action: E.action((ecrans) => ecrans.creerFicheTemoin()) }];
export const creationsDuModule = actionsRapides;

export function controlesDeploiement() {
  return { etapes: ETAPES_DEPLOIEMENT_TEMOIN, verifier: null };
}

export function demarrer() { /* rien à écouter : tout est lu à l'ouverture d'un écran */ }
export function arreter() { E.charges()?.arreterEcrans(); }
export function rechercher() { return { groupes: [] }; }
