// Module Projets (version 2.1) : montage LÉGER (étape 4B du temps de chargement, 05/12/2026) : données, « + » et recherche globale.
// Tout ce qui dessine (listes, fiches, modèles, réglages) est dans ecrans.js, chargé quand on l'ouvre (js/os/ecrans-differes.js).
// Routes : projets/projets[/id], projets/archives, projets/modeles[/id], projets/paiements. Le module lit les données du CRM (personnes, organisations, affaires) : le CRM démarre avant lui.
import { creerEcransDifferes } from '../../os/ecrans-differes.js';
import * as D from './donnees.js';
import * as CRM from '../crm/donnees.js';
import * as L from '../crm/logique.js';
import { suiviPaiementsActif } from './logique.js';

const E = creerEcransDifferes(() => import('./ecrans.js'));
export const afficher = E.afficher;
export const reglages = E.reglages;
export const preparerReglages = E.preparerReglages; // la page Réglages l'attend avant de ranger les sections (js/os/reglages.js)

/** Entrées du bouton "+" de la barre supérieure. */
export const actionsRapides = [
  { id: 'projet', libelle: 'Projet', icone: 'folder-kanban', action: E.action((m) => m.ouvrirCreationProjet()) },
];

// Entrée « Paiements » du menu : cachée tant que l'option « Suivi des paiements » n'est pas allumée (même règle que la section Factures de la fiche projet).
// Une classe sur <html> (css/projets.css) cache l'entrée quel que soit le moment où le menu est dessiné ; dès que le menu est là, l'entrée est aussi
// retirée du menu (option éteinte) puis remise juste après « Projets » (option rallumée) : un menu sans l'option est exactement celui d'avant.
let arretOption = null;
let entreeRetiree = null;
function majOptionPaiements() {
  const actif = suiviPaiementsActif(CRM.etat.config);
  document.documentElement.classList.toggle('paiements-eteints', !actif);
  const entree = document.querySelector('.menu-entree[data-chemin="projets/paiements"]');
  if (!actif && entree) { entreeRetiree = entree; entree.remove(); return; }
  if (actif && !entree && entreeRetiree) {
    const projets = document.querySelector('.menu-entree[data-chemin="projets/projets"]');
    if (projets) { projets.after(entreeRetiree); entreeRetiree = null; }
  }
}

export function demarrer({ cheminBase = '' } = {}) {
  D.demarrer(cheminBase);
  majOptionPaiements();
  arretOption?.();
  arretOption = CRM.surChangement(majOptionPaiements);
}

export function arreter() {
  E.charges()?.arreterEcrans(); // l'écran monté ; rien à arrêter si aucun écran n'a été ouvert
  document.querySelector('.menu-pop')?.remove();
  arretOption?.();
  arretOption = null;
  entreeRetiree = null;
  document.documentElement.classList.remove('paiements-eteints');
  D.arreter();
}

// ---------------------------------------------------------------- recherche globale

/** Résultats groupés pour la recherche de la barre supérieure : { groupes: [{ titre, resultats }] }. */
/** Types que ce module cherche. */
export const typesRecherche = ['Projets'];

/** `tout` : la page « Résultats » (tous les résultats, type vide compris) ; sinon la liste déroulante du haut. */
export function rechercher(saisie, { tout = false } = {}) {
  const projets = D.etat.projets.filter((p) => !p.archive).map((p) => {
    const pers = CRM.personne(p.personneId);
    const org = CRM.organisation(p.organisationId);
    return { id: p.id, libelle: L.libelleAvecTest(p.titre, p.test), sousTitre: [org?.nom, pers?.nom].filter(Boolean).join(' · '), extra: [org?.nom, pers?.nom].filter(Boolean).concat(L.estTest(p) ? ['test'] : []), chemin: `projets/projets/${p.id}` };
  });
  const resultats = L.rechercherSuggestions(saisie, projets, tout ? { max: Infinity } : {}).resultats;
  return { groupes: resultats.length || tout ? [{ titre: 'Projets', resultats }] : [] };
}
