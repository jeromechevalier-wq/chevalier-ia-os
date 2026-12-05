// Module Projets (version 2.1) : montage LÉGER (étape 4B du temps de chargement, 05/12/2026) : données, « + » et recherche globale.
// Tout ce qui dessine (listes, fiches, modèles, réglages) est dans ecrans.js, chargé quand on l'ouvre (js/os/ecrans-differes.js).
// Routes : projets/projets[/id], projets/archives, projets/modeles[/id]. Le module lit les données du CRM (personnes, organisations, affaires) : le CRM démarre avant lui.
import { creerEcransDifferes } from '../../os/ecrans-differes.js';
import * as D from './donnees.js';
import * as CRM from '../crm/donnees.js';
import * as L from '../crm/logique.js';

const E = creerEcransDifferes(() => import('./ecrans.js'));
export const afficher = E.afficher;
export const reglages = E.reglages;
export const preparerReglages = E.preparerReglages; // la page Réglages l'attend avant de ranger les sections (js/os/reglages.js)

/** Entrées du bouton "+" de la barre supérieure. */
export const actionsRapides = [
  { id: 'projet', libelle: 'Projet', icone: 'folder-kanban', action: E.action((m) => m.ouvrirCreationProjet()) },
];

export function demarrer({ cheminBase = '' } = {}) {
  D.demarrer(cheminBase);
}

export function arreter() {
  E.charges()?.arreterEcrans(); // l'écran monté ; rien à arrêter si aucun écran n'a été ouvert
  document.querySelector('.menu-pop')?.remove();
  D.arreter();
}

// ---------------------------------------------------------------- recherche globale

/** Résultats groupés pour la recherche de la barre supérieure : { groupes: [{ titre, resultats }] }. */
export function rechercher(saisie) {
  const projets = D.etat.projets.filter((p) => !p.archive).map((p) => {
    const pers = CRM.personne(p.personneId);
    const org = CRM.organisation(p.organisationId);
    return { id: p.id, libelle: L.libelleAvecTest(p.titre, p.test), sousTitre: [org?.nom, pers?.nom].filter(Boolean).join(' · '), extra: [org?.nom, pers?.nom].filter(Boolean).concat(L.estTest(p) ? ['test'] : []), chemin: `projets/projets/${p.id}` };
  });
  const resultats = L.rechercherSuggestions(saisie, projets, {}).resultats;
  return { groupes: resultats.length ? [{ titre: 'Projets', resultats }] : [] };
}
