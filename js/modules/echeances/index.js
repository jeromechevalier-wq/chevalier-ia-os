// Module « Échéances » : montage LÉGER (les écrans sont dans ecrans.js, chargé quand on les ouvre : js/os/ecrans-differes.js). Ouvert à tous les utilisateurs de l'espace qui l'allume (js/os/maison-modules.js).
// Routes : echeances/liste[/<vue>], echeances/fiche/<id>, echeances/salaries[/<vue>], echeances/salarie/<id>, echeances/materiel[/<vue>].
import { creerEcransDifferes } from '../../os/ecrans-differes.js';
import { clientBase } from '../../os/acces-base.js';

const E = creerEcransDifferes(() => import('./ecrans.js'));
export const afficher = E.afficher;
export const reglages = E.reglages;
export const preparerReglages = E.preparerReglages; // la page Réglages l'attend avant de ranger les sections

const creer = () => { void import('./ecrans.js').then((m) => m.creerEcheance()); };
const creerMateriel = () => { void import('./ecrans.js').then((m) => m.creerObjet()); };
const creerSalarie = () => { void import('./ecrans.js').then((m) => m.creerSalarie()); };
// Les écrans du module n'ont pas de bouton de création en haut (décision du propriétaire, 26/12/2026) : « + Nouveau » est la seule porte.
export const actionsRapides = [{ libelle: 'Échéance', icone: 'file-text', action: creer }, { libelle: 'Salarié', icone: 'user', action: creerSalarie }, { libelle: 'Véhicule ou matériel', icone: 'wrench', action: creerMateriel }];
export const creationsDuModule = actionsRapides;

/** Compteur du menu (repli quand la porte ne le donne pas) : inconnu tant qu'aucune échéance n'existe, jamais une coche verte le premier jour. */
export async function lireCompteurMenu() {
  const r = await clientBase().action('echeances_compteur', {});
  return r.aucune_fiche ? null : r.a_traiter;
}

export function demarrer() { /* rien à écouter : tout est lu à l'ouverture d'un écran */ }
export function arreter() { E.charges()?.arreterEcrans(); }
export function rechercher() { return { groupes: [] }; }
