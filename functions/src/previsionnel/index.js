// Module « Prévisionnel » (PR 1) : lire et écrire le tableau Excel d'un prévisionnel (une ligne par poste, une colonne par mois), sans base ni réseau.
// Tout est en octets : on donne un .xlsx, on reçoit des octets (le reste du fichier est identique) ou un refus en phrase claire. Montants en CENTIMES entiers, case vide = null.
//
//   lireClasseur(octets) → { feuille, annee, nomFeuille, colonnesMois: {1..12 → lettre}, colonneComptes, rubriques: [{ ligne, titre, plage: { debut, fin }, lignes: [n°], horsSomme: [n°] }],
//                            lignes: [{ ligne, rubriqueLigne, libelle, compte, calculee, valeurs: {1..12}, formules: {1..12}, horsSomme }], styles, largeurs, fusions,
//                            formulesNonCalculees: [{ feuille, cellule, formule, raison }], ecartsExistants: [{ type, rubriqueLigne, message, … }] }
//   ecrireMontants(octets, mois, [{ ligne, montant }], { ecraser: false }) → { octets | null, ecrites: [{ ligne, montant, ancien }], refusees: [{ ligne, raison, … }], avertissements: [phrase] }
//   insererLignesReserve(octets, [{ rubriqueLigne, nombre }]) → { octets | null, inserees: [{ rubriqueLigne, lignes: [n°] }], refus?: { code, motif } }
//   controlerTotaux(avant, apres) → { nouveaux: [écart], existants: [écart] }
//
// Les erreurs qui concernent tout le fichier (zip chiffré, mois introuvables…) sont levées : ErreurPrevisionnel { code, message }.
export { lireClasseur, ecrireMontants } from './ecriture.js';
export { insererLignesReserve, LIBELLE_RESERVE } from './insertion.js';
export { controlerTotaux } from './controle.js';
export { ErreurPrevisionnel } from '../excel-commun/erreurs.js';
export { MESSAGE_MOIS } from './structure.js';
