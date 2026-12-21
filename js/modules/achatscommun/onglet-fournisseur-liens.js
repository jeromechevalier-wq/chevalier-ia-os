// Lien vers l'onglet de travail d'un fournisseur (spec vues-listes-onglets, PR P7) : LOGIQUE PURE, sans écran, partagée par Factures et Négociations
// (un module Achats n'en importe pas un autre : le format de l'adresse est écrit ICI, à un seul endroit côté modules, et lu à UN seul endroit côté coque, js/os/postes-coque.js, POSTES_DE_CHOSE).
// « Poste » est le nom de code d'un onglet de travail ; à l'écran, le mot est « Onglets ».
import { cleDeChose } from '../../os/postes.js';

export const TYPE_POSTE_FOURNISSEUR = 'fournisseur';

const encoder = (id) => encodeURIComponent(String(id));

/** L'adresse (sans « # ») de l'onglet d'un fournisseur, avec en plus sa facture ouverte dessous quand `factureId` est donné. Les identifiants passent par `encodeURIComponent`. */
export const adresseFournisseur = (fournisseurId, factureId = null) => `achatsfactures/fournisseur/${encoder(fournisseurId)}${factureId === null || factureId === undefined || factureId === '' ? '' : `/${encoder(factureId)}`}`;

/** L'adresse (sans « # ») de l'écran Négociations ouvert sur UN fournisseur (20/12/2026 : contacter, décider et noter s'y font ; la fiche du fournisseur n'en garde qu'un résumé). Lue par achatsfournisseurs/logique.js (`lireAdresseFournisseurs`). */
export const adresseNegociationsFournisseur = (fournisseurId) => `achatsfournisseurs/liste/negociations/${encoder(fournisseurId)}`;

// Fournisseur sans fiche (gabarit à deux niveaux, 05/12/2026) : l'onglet porte le NOM LU SUR LA FACTURE ; sans nom lisible, un seul onglet « Fournisseur inconnu ».
// Le format de l'adresse est lu à UN seul endroit côté coque (js/os/postes-coque.js, POSTES_DE_CHOSE : type, valeur `sansNom`) ; un test les rend solidaires.
export const TYPE_POSTE_SANS_FICHE = 'fournisseur-sans-fiche';
export const SANS_NOM_LISIBLE = '_inconnu';
export const LIMITE_NOM_ADRESSE = 120;

/** Le nom lu sur la facture, prêt pour une adresse : sans « / », « \ », « ? » ni « # » (un seul segment), espaces nettoyés, 120 caractères au plus. '' = aucun nom lisible. */
// « % » est retiré (il casserait le décodage de l'adresse), ainsi que les caractères de contrôle et d'inversion du sens de lecture.
export const nomLuPourAdresse = (nom) => (typeof nom === 'string'
  ? nom.replace(/%/g, '').replace(/[/\\?#\u0000-\u001f\u007f-\u009f\u200e\u200f\u202a-\u202e\u2066-\u2069]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, LIMITE_NOM_ADRESSE).trim() : '');

/** L'adresse de l'onglet d'un fournisseur SANS fiche (nom lu sur la facture), avec en plus sa facture ouverte en sous-onglet quand `factureId` est donné. */
export const adresseSansFiche = (nom, factureId = null) => `achatsfactures/fournisseur-sans-fiche/${encoder(nomLuPourAdresse(nom) || SANS_NOM_LISIBLE)}${factureId === null || factureId === undefined || factureId === '' ? '' : `/${encoder(factureId)}`}`;

/** Le poste de l'onglet d'un fournisseur, sans facture : { cle, type, titre, adresse }. Titre = le nom nettoyé, sinon « Fournisseur » (jamais vide ; texte brut, jamais interprété). */
export function posteDeFournisseur(id, nom) {
  const titre = typeof nom === 'string' && nom.trim() ? nom.trim() : 'Fournisseur';
  return { cle: cleDeChose(TYPE_POSTE_FOURNISSEUR, String(id)), type: TYPE_POSTE_FOURNISSEUR, titre, adresse: adresseFournisseur(id) };
}
