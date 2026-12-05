// Liens des factures vers les onglets de travail (spec vues-listes-onglets, PR P6) : LOGIQUE PURE, sans écran (testée par node, tests/factures-onglets-logique.test.js).
// Le format des adresses est écrit ICI, à un seul endroit côté module, et lu à UN seul endroit côté coque (js/os/postes-coque.js, POSTES_DE_CHOSE) : un test les rend solidaires.
// « Poste » est le nom de code d'un onglet de travail ; à l'écran, le mot est « Onglets ». Rien ici ne touche à js/os/onglets.js (barre d'onglets d'un module).
import { cleDeChose } from '../../os/postes.js';
import { dateFr } from './logique.js';

export const TYPE_POSTE_FOURNISSEUR = 'fournisseur';
export const TYPE_POSTE_FACTURE = 'facture';

/** Le numéro d'une facture en texte (un nombre devient du texte), ou '' : un seul calcul pour les deux titres. */
const numeroDe = (f) => (typeof f?.numero === 'string' ? f.numero.trim() : (typeof f?.numero === 'number' ? String(f.numero) : ''));
const encoder = (id) => encodeURIComponent(String(id));

/** L'adresse (sans « # ») de l'onglet d'un fournisseur, avec en plus sa facture ouverte dessous quand `factureId` est donné. Les identifiants passent par `encodeURIComponent`. */
export const adresseFournisseur = (fournisseurId, factureId = null) => `achatsfactures/fournisseur/${encoder(fournisseurId)}${factureId === null || factureId === undefined || factureId === '' ? '' : `/${encoder(factureId)}`}`;

/** L'adresse de la page Examiner d'une facture : elle ne change pas (liens du village, de Négociations, de Courrier, signets). */
export const adresseFacture = (factureId) => `achatsfactures/examiner/${encoder(factureId)}`;

/**
 * Le titre de l'onglet d'une facture sans fournisseur reconnu (Q11 : numéro puis date). « Facture <numéro> », sans numéro « Facture du <jj/mm/aaaa> », sans rien « Facture » :
 * jamais vide. Texte brut, jamais interprété (l'écran le pose avec `textContent`).
 */
export function titreOngletFacture(f) {
  const numero = numeroDe(f);
  if (numero) return `Facture ${numero}`;
  const date = f?.date_facture ? dateFr(f.date_facture) : '';
  return date && date !== '—' ? `Facture du ${date}` : 'Facture';
}

/** Le titre de la facture ouverte DANS l'onglet d'un fournisseur (le nom du fournisseur est déjà celui de l'onglet) : « Facture », et sans numéro « du <date> ». */
export function titreFactureDansOnglet(f) {
  const date = f?.date_facture ? dateFr(f.date_facture) : '';
  const numero = numeroDe(f);
  return !numero && date && date !== '—' ? `Facture du ${date}` : 'Facture';
}

/**
 * Le poste que rouvre une ligne de la liste (D13 : la « chose parente » est le fournisseur) : { cle, type, titre, adresse } ou null.
 *  - la facture a une fiche fournisseur (`f.fiche_fournisseur` = { id, nom }) : l'onglet du fournisseur, avec cette facture dessous ;
 *  - aucune fiche et les fiches ont été lues en entier (`fichesLues`) : la facture dans son propre onglet (M10) ;
 *  - aucune fiche parce que la lecture des fiches a échoué ou a été coupée : null (une panne n'est jamais « sans fournisseur » : la ligne s'ouvre comme avant, dans l'onglet de la liste).
 */
export function posteDeLigne(f, { fichesLues = true } = {}) {
  if (!f || f.id === null || f.id === undefined || String(f.id) === '') return null;
  const fiche = f.fiche_fournisseur;
  if (fiche && fiche.id !== null && fiche.id !== undefined && String(fiche.id) !== '') {
    const nom = typeof fiche.nom === 'string' && fiche.nom.trim() ? fiche.nom.trim() : 'Fournisseur';
    return { cle: cleDeChose(TYPE_POSTE_FOURNISSEUR, String(fiche.id)), type: TYPE_POSTE_FOURNISSEUR, titre: nom, adresse: adresseFournisseur(fiche.id, f.id) };
  }
  if (!fichesLues) return null;
  return { cle: cleDeChose(TYPE_POSTE_FACTURE, String(f.id)), type: TYPE_POSTE_FACTURE, titre: titreOngletFacture(f), adresse: adresseFacture(f.id) };
}
