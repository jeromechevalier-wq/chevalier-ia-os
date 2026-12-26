// ÉCRANS du module Trésorerie (PR 3) : tout ce qui dessine. Chargé à la demande par index.js (léger), au premier affichage de l'écran (js/os/ecrans-differes.js).
// Module d'UN SEUL client (`seulJerome` et `surReglage`, js/os/registre.js) : monté seulement si le champ `modules` de la maison le liste, et seulement pour les comptes qui ont le droit
// (js/os/comptes-maison.js). Les données vivent dans la base de l'espace (pas dans Firebase) : `demarrer` n'écoute rien. Les écritures passent par les portes du serveur (PR 4) ; « Excel » et « Imprimer » (PR 7) ne changent rien aux données.
import { naviguer, requeteCourante } from '../../os/router.js';
import { poserEtat } from './etat.js';
import { etatDeRequete } from './adresse-etat.js';
import { clientBase } from '../../os/acces-base.js';
import { rendreTableau } from './ecran-tableau.js';
import { rendreSocietes } from './ecran-societes.js';
import { rendreRepetitions } from './ecran-repetitions.js';
import { rendreSolde } from './ecran-solde.js';
import { rendreHistorique } from './ecran-historique.js';
import { creerDonnees } from './donnees.js';
import { ROUTE_TABLEAU } from './logique.js';
import { ajouterFeuille } from './feuille.js';
import { reglagesSauvegarde } from './export-excel.js';
import { reglagesCourriel } from './reglages-courriel.js';
import { reglagesReprise } from './reglages-reprise.js';

export { ajouterFeuille };
export { ajouterMouvement, creerDepenseRecurrente, creerSociete } from './creations.js'; // « + Nouveau » (index.js)

let montee = null;

function quitter() {
  montee?.();
  montee = null;
}

export function afficher(conteneur, segs) {
  const rendus = { tableau: rendreTableau, prevision: rendreSolde, societes: rendreSocietes, repetitions: rendreRepetitions, historique: rendreHistorique };   // `historique` : H1 (17/12/2026)   // `prevision` : la page « Solde à venir » (16/12/2026, adresse gardée)
  if (segs.length !== 1 || !Object.hasOwn(rendus, segs[0])) { naviguer(ROUTE_TABLEAU, { remplacer: true }); return quitter; }
  // AM3e : les réglages du tableau (vue, mois, tri, recherche, filtres de colonne) sont lus dans la requête de l'adresse. Au moins un réglage reconnu : l'adresse l'emporte ENTIÈREMENT sur l'état gardé
  // de la session ; sinon l'écran d'avant. Un réglage inconnu est ignoré sans erreur.
  if (segs[0] === 'tableau') {
    const lue = etatDeRequete(requeteCourante());
    if (lue.ignores.length) console.warn('Adresse de la trésorerie : réglages ignorés :', lue.ignores.join(', '));
    if (lue.reconnus) poserEtat(lue.etat);
  }
  quitter();
  ajouterFeuille();
  montee = rendus[segs[0]](conteneur, { donnees: creerDonnees({ client: clientBase }) });
  conteneur.scrollTop = 0;
  return quitter;
}

/** Arrêt du module (index.js, `arreter`) : l'écran monté. */
export function arreterEcrans() { quitter(); }

/** Réglages du module : « Sauvegarde » (PR 7 : le fichier Excel et la copie de secours de chaque nuit) puis « E-mail hebdomadaire » (PR 9) puis « Reprise du classeur » (PR 10, réservée à la personne qui administre l'espace). */
export function reglages(page) {
  reglagesSauvegarde(page);
  reglagesCourriel(page);
  reglagesReprise(page);
}
