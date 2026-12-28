// Module CRM (version 2.0) : montage LÉGER (étape 4B du temps de chargement, 05/12/2026) : données, calculs des objectifs, « + », recherche globale et contrôle du déploiement.
// Tout ce qui dessine (accueil, listes, fiches, réglages) est dans ecrans.js, chargé quand on l'ouvre (js/os/ecrans-differes.js).
// Routes : crm/accueil, crm/personnes[/id], crm/organisations[/id], crm/affaires[/id], crm/journal.
import { enregistrerCalculs, definirConfigObjectifs, signalerChangement, surObjectifs, estPret as objectifsPrets, tousLesObjectifs, majObjectif } from '../../os/objectifs.js';
import { creerEcransDifferes } from '../../os/ecrans-differes.js';
import * as D from './donnees.js';
import * as PD from '../projets/donnees.js';
import * as L from './logique.js';
import { ETAPES_DEPLOIEMENT_AFFAIRES, controlerDeploiementAffaires } from './deploiement.js';
import { attendreQue } from '../../os/deploiement.js';

const E = creerEcransDifferes(() => import('./ecrans.js'));
export const afficher = E.afficher;
export const reglages = E.reglages;
export const preparerReglages = E.preparerReglages; // la page Réglages l'attend avant de ranger les sections (js/os/reglages.js)

/** Objectifs de départ fournis à l'OS (créés au premier lancement de la base de Jérôme ; un nouvel espace part des objectifs neutres : L.objectifsDepart(config)). */
export const objectifsDepart = L.OBJECTIFS_JEROME;

/** Entrées du bouton "+" de la barre supérieure. */
export const actionsRapides = [
  { id: 'personne', libelle: 'Personne', icone: 'user-plus', raccourci: 'n', action: E.action((m) => m.ouvrirCreationPersonne()) },
  { id: 'organisation', libelle: 'Organisation', icone: 'building-2', action: E.action((m) => m.ouvrirCreationOrganisation()) },
  { id: 'affaire', libelle: 'Affaire', icone: 'briefcase', action: E.action((m) => m.ouvrirCreationAffaire()) },
];

let arretSignal = null;

export function demarrer({ compte, cheminBase = '', equipe = null, nomEspace = '' }) {
  D.demarrer(compte, cheminBase, { equipe, nomEspace });
  const calculs = {};
  for (const [id, c] of Object.entries(L.CALCULS)) {
    calculs[id] = {
      libelle: c.libelle,
      unite: c.unite,
      explication: c.explication,
      exige: c.exige,
      etape: c.etape === true,
      heritage: c.heritage === true,
      calculer: (mois, objectif) => c.calculer({ personnes: D.etat.personnes, affaires: D.etat.affaires, activites: D.etat.activites, projets: PD.etat.projets, config: D.etat.config }, mois, objectif),
    };
  }
  // La mesure de départ de « Objectif atteint » attend aussi les projets (chiffre d'affaires de leurs factures) : sinon leur arrivée se lit comme un objectif tout juste atteint.
  enregistrerCalculs(calculs, { pret: () => D.estPret() && (!PD.estDemarre() || PD.etat.pret) });
  definirConfigObjectifs({
    libelle: (o) => L.libelleObjectif(o, D.etat.config),
    disponible: (o) => L.objectifDisponible(o, D.etat.config),
    proposables: (objectifs) => L.calculsProposables(D.etat.config, objectifs),
    etapes: () => L.etapesActives(D.etat.config),
  });
  const arretCrm = D.surChangement(signalerChangement);
  const arretProjets = PD.surChangement(signalerChangement); // un paiement de facture change l'objectif « encaissé »
  // L'objectif « Interviews JTBD réalisées » n'est plus calculé : il devient un compteur à tenir à la main (une seule fois, s'il existe déjà).
  let objectifConverti = false;
  const arretObjectifs = surObjectifs(() => {
    if (objectifConverti || !objectifsPrets() || compte?.ecrit === false) return;
    const ancien = tousLesObjectifs().find((o) => o.type === 'calcule' && o.calcul === 'interviews_jtbd');
    objectifConverti = true;
    if (ancien) majObjectif(ancien.id, { type: 'manuel', calcul: null }).catch((e) => console.warn('Conversion de l’objectif JTBD', e));
  });
  arretSignal = () => { arretCrm(); arretProjets(); arretObjectifs(); };
}

export function arreter() {
  E.charges()?.arreterEcrans(); // l'écran monté ; rien à arrêter si aucun écran n'a été ouvert
  document.querySelector('.menu-pop')?.remove();
  arretSignal?.();
  arretSignal = null;
  D.arreter();
}

/** Page Réglages > Déploiement : les lignes du module et leur contrôle (réglages déjà lus par le module ; on attend au plus 6 secondes qu'ils le soient). */
export function controlesDeploiement() {
  return {
    etapes: ETAPES_DEPLOIEMENT_AFFAIRES,
    verifier: async () => controlerDeploiementAffaires({ pret: await attendreQue(() => D.etat.pret.parametres, D.surChangement), reglages: D.etat.reglages }),
  };
}

// ---------------------------------------------------------------- recherche globale

/** Résultats groupés pour la recherche de la barre supérieure : { groupes: [{ titre, resultats }] }. */
/** Types que ce module cherche (la page « Résultats » les montre même à 0 ; un échec de la recherche les nomme). */
export const typesRecherche = ['Personnes', 'Organisations', 'Affaires'];

/** `tout` : la page « Résultats » (tous les résultats, types vides compris) ; sinon la liste déroulante du haut (8 au plus par type, types vides absents). */
export function rechercher(saisie, { tout = false } = {}) {
  const personnes = D.etat.personnes.filter((p) => !p.archive).map((p) => {
    const o = D.organisation(p.organisationId);
    return { id: p.id, libelle: L.libelleAvecTest(p.nom, p.test), sousTitre: o?.nom || L.premierEmail(p), extra: [o?.nom, ...(p.emails || []).map((e) => e.valeur)].filter(Boolean).concat(L.estTest(p) ? ['test'] : []), chemin: `crm/personnes/${p.id}` };
  });
  const organisations = D.etat.organisations.filter((o) => !o.archive).map((o) => ({ id: o.id, libelle: L.libelleAvecTest(o.nom, o.test), sousTitre: o.ville || '', extra: L.estTest(o) ? ['test'] : [], chemin: `crm/organisations/${o.id}` }));
  const affaires = D.etat.affaires.filter((a) => !a.archive).map((a) => {
    const p = D.personne(a.personneId);
    const o = D.organisation(a.organisationId);
    return { id: a.id, libelle: L.libelleAvecTest(a.titre, a.test), sousTitre: [o?.nom, p?.nom].filter(Boolean).join(' · '), extra: [o?.nom, p?.nom].filter(Boolean).concat(L.estTest(a) ? ['test'] : []), chemin: `crm/affaires/${a.id}` };
  });
  const groupe = (titre, elements) => ({ titre, resultats: L.rechercherSuggestions(saisie, elements, tout ? { max: Infinity } : {}).resultats });
  const groupes = [groupe('Personnes', personnes), groupe('Organisations', organisations), groupe('Affaires', affaires)];
  return { groupes: tout ? groupes : groupes.filter((g) => g.resultats.length) };
}
