// Lien vers l'onglet de travail d'un chantier (gabarit « onglets à deux niveaux », 05/12/2026, rang 2 sur 4) : LOGIQUE PURE, sans écran. Un chantier a UN onglet père (la clé ne dépend pas de l'écran
// d'arrivée) ; la fiche (sous-onglet fixe) est montée par le module Chantiers, chaque facture ouverte dans l'onglet par le module Factures. Les deux adresses sont écrites ICI, à un seul endroit
// côté modules (un module Achats n'en importe pas un autre), et lues à UN seul endroit côté coque : js/os/postes-coque.js, POSTES_DE_CHOSE (ligne `chantier`).
// « Poste » est le nom de code d'un onglet de travail ; à l'écran, le mot est « Onglets ».
import { cleDeChose } from '../../os/postes.js';

export const TYPE_POSTE_CHANTIER = 'chantier';
export const TITRE_CHANTIER_PAR_DEFAUT = 'Chantier';

const encoder = (id) => encodeURIComponent(String(id));
const vide = (v) => v === null || v === undefined || v === '';

/** L'adresse (sans « # ») de la FICHE d'un chantier (sous-onglet fixe, monté par le module Chantiers). */
export const adresseChantier = (chantierId) => `achatschantiers/chantier/${encoder(chantierId)}`;

/** L'adresse (sans « # ») du volet « Rentabilité » d'un chantier (second sous-onglet fixe, monté par le module Rentabilité ; L6). */
export const adresseRentabiliteChantier = (chantierId) => `rentabilite/chantier/${encoder(chantierId)}`;

/** L'adresse (sans « # ») d'une facture ouverte DANS l'onglet d'un chantier (sous-onglet, monté par le module Factures : page Examiner). */
export const adresseFactureDeChantier = (chantierId, factureId) => `achatsfactures/chantier/${encoder(chantierId)}/${encoder(factureId)}`;

/** Le poste de l'onglet d'un chantier, sur sa fiche : { cle, type, titre, adresse }. Titre = le nom nettoyé, sinon « Chantier » (jamais vide ; texte brut, jamais interprété). Sans identifiant : null. */
export function posteDeChantier(id, nom, factureId = null) {
  if (vide(id)) return null;
  const titre = typeof nom === 'string' && nom.trim() ? nom.trim() : TITRE_CHANTIER_PAR_DEFAUT;
  return { cle: cleDeChose(TYPE_POSTE_CHANTIER, String(id)), type: TYPE_POSTE_CHANTIER, titre, adresse: vide(factureId) ? adresseChantier(id) : adresseFactureDeChantier(id, factureId) };
}
