// Liens des factures vers les onglets de travail (spec vues-listes-onglets, PR P6) : LOGIQUE PURE, sans écran (testée par node, tests/factures-onglets-logique.test.js).
// Le format des adresses est écrit ICI, à un seul endroit côté module, et lu à UN seul endroit côté coque (js/os/postes-coque.js, POSTES_DE_CHOSE) : un test les rend solidaires.
// « Poste » est le nom de code d'un onglet de travail ; à l'écran, le mot est « Onglets ». Rien ici ne touche à js/os/onglets.js (barre d'onglets d'un module).
import { cleDeChose, normaliserIdentifiant } from '../../os/postes.js';
import { dateFr } from './logique.js';
import { TYPE_POSTE_FOURNISSEUR, adresseFournisseur } from '../achatscommun/onglet-fournisseur-liens.js';

// Déplacés dans achatscommun/onglet-fournisseur-liens.js (P7 : Négociations ouvre le même onglet) ; réexportés ici, mêmes fonctions.
export { TYPE_POSTE_FOURNISSEUR, adresseFournisseur };
export const TYPE_POSTE_FACTURE = 'facture';
// Fournisseur sans fiche (gabarit à deux niveaux, 05/12/2026) : l'onglet porte le NOM LU SUR LA FACTURE ; sans nom lisible, un seul onglet « Fournisseur inconnu ».
// Le format de l'adresse est lu à UN seul endroit côté coque (js/os/postes-coque.js, POSTES_DE_CHOSE : type, valeur `sansNom`) ; un test les rend solidaires.
export const TYPE_POSTE_SANS_FICHE = 'fournisseur-sans-fiche';
export const SANS_NOM_LISIBLE = '_inconnu';
export const TITRE_SANS_NOM_LISIBLE = 'Fournisseur inconnu';
export const LIMITE_NOM_ADRESSE = 120;

/** Le numéro d'une facture en texte (un nombre devient du texte), ou '' : un seul calcul pour les deux titres. */
const numeroDe = (f) => (typeof f?.numero === 'string' ? f.numero.trim() : (typeof f?.numero === 'number' ? String(f.numero) : ''));
const encoder = (id) => encodeURIComponent(String(id));

/** L'adresse de la page Examiner d'une facture : elle ne change pas (liens du village, de Négociations, de Courrier, signets). */
export const adresseFacture = (factureId) => `achatsfactures/examiner/${encoder(factureId)}`;

/** Le nom lu sur la facture, prêt pour une adresse : sans « / », « \ », « ? » ni « # » (un seul segment), espaces nettoyés, 120 caractères au plus. '' = aucun nom lisible. */
// « % » est retiré (il casserait le décodage de l'adresse), ainsi que les caractères de contrôle et d'inversion du sens de lecture.
export const nomLuPourAdresse = (nom) => (typeof nom === 'string'
  ? nom.replace(/%/g, '').replace(/[/\\?#\u0000-\u001f\u007f-\u009f\u200e\u200f\u202a-\u202e\u2066-\u2069]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, LIMITE_NOM_ADRESSE).trim() : '');

// Fiches CRÉÉES pendant cette session depuis l'onglet d'un nom lu (« Créer la fiche ») : la liste affichée garde ses anciennes données jusqu'à sa prochaine lecture ; sans cette mémoire, rouvrir
// la même facture ouvrirait de nouveau un onglet provisoire à côté de l'onglet de la fiche créée. Clé : le nom lu, normalisé comme dans la clé de l'onglet. Rien n'est écrit nulle part.
const fichesCreees = new Map();
export function noterFicheCreee(nomLu, fiche) {
  const cle = normaliserIdentifiant(nomLuPourAdresse(nomLu));
  if (cle && fiche && fiche.id !== null && fiche.id !== undefined && String(fiche.id) !== '') fichesCreees.set(cle, { id: fiche.id, nom: fiche.nom });
}
export const ficheCreeePour = (nomLu) => fichesCreees.get(normaliserIdentifiant(nomLuPourAdresse(nomLu))) ?? null;

/** L'adresse de l'onglet d'un fournisseur SANS fiche (nom lu sur la facture), avec en plus sa facture ouverte en sous-onglet quand `factureId` est donné. */
export const adresseSansFiche = (nom, factureId = null) => `achatsfactures/fournisseur-sans-fiche/${encoder(nomLuPourAdresse(nom) || SANS_NOM_LISIBLE)}${factureId === null || factureId === undefined || factureId === '' ? '' : `/${encoder(factureId)}`}`;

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

/** Le titre du SOUS-ONGLET d'une facture (une petite icône facture le précède) : le numéro seul, sinon la date, sinon « Facture ». Texte brut. */
export function titreSousFacture(f) {
  const numero = numeroDe(f);
  if (numero) return numero;
  const date = f?.date_facture ? dateFr(f.date_facture) : '';
  return date && date !== '—' ? date : 'Facture';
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
 *  - aucune fiche et les fiches ont été lues en entier (`fichesLues`) : l'onglet nommé d'après le NOM LU SUR LA FACTURE (étiquette « fiche à créer »), ou « Fournisseur inconnu » sans nom lisible,
 *    la facture en sous-onglet (dessin validé le 05/12/2026 : remplace M10, « la facture s'ouvre seule ») ;
 *  - aucune fiche parce que la lecture des fiches a échoué ou a été coupée : null (une panne n'est jamais « sans fournisseur » : la ligne s'ouvre comme avant, dans l'onglet de la liste).
 */
export function posteDeLigne(f, { fichesLues = true } = {}) {
  if (!f || f.id === null || f.id === undefined || String(f.id) === '') return null;
  const fiche = f.fiche_fournisseur ?? ficheCreeePour(f.fournisseur);
  if (fiche && fiche.id !== null && fiche.id !== undefined && String(fiche.id) !== '') {
    const nom = typeof fiche.nom === 'string' && fiche.nom.trim() ? fiche.nom.trim() : 'Fournisseur';
    return { cle: cleDeChose(TYPE_POSTE_FOURNISSEUR, String(fiche.id)), type: TYPE_POSTE_FOURNISSEUR, titre: nom, adresse: adresseFournisseur(fiche.id, f.id) };
  }
  if (!fichesLues) return null;
  const nom = nomLuPourAdresse(f.fournisseur);
  return { cle: cleDeChose(TYPE_POSTE_SANS_FICHE, nom ? normaliserIdentifiant(nom) : SANS_NOM_LISIBLE), type: TYPE_POSTE_SANS_FICHE, titre: nom || TITRE_SANS_NOM_LISIBLE, adresse: adresseSansFiche(nom, f.id) };
}
