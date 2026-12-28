// La fiche d'un bon de livraison (achatsfactures/bon/<id>, lot D3) : LOGIQUE PURE (aucun écran, aucun réseau). La base dit tout (fonction bl_fiche, migration 246) : valeurs en vigueur,
// valeurs d'origine, factures, doublon, rejet. L'écran ne recalcule rien.
import { dateFr } from '../achatscommun/dates.js';
import { euros, dateHeureFr } from './logique.js';

export const adresseBon = (id) => `achatsfactures/bon/${encodeURIComponent(id)}`;

export const TEXTES_FICHE_BON = Object.freeze({
  retour: 'Retour à la liste des bons',
  titreSansFournisseur: 'Bon de livraison',
  leBon: 'Le bon',
  saFacture: 'Sa facture',
  lesLignes: 'Les lignes',
  aucuneLigne: 'Aucune ligne lue sur ce bon.',
  pasDeScan: 'Pas de scan.',
  saisiMain: 'Ce bon a été saisi à la main.',
  sansFichier: 'Le fichier de ce bon n’est plus là.',
  pasDeFacture: 'Pas encore de facture.',
  proposee: 'Une facture cite ce bon : ouvre la facture pour dire si c’est bien lui.',
  ouvrirFacture: 'Ouvrir la facture',
  alerteDoublon: 'Un bon de ce fournisseur porte déjà ce numéro.',
  autreBon: 'Ouvrir l’autre bon',
  rejeter: 'Rejeter',
  annulerRejet: 'Annuler le rejet',
  original: 'Original gardé :',
  explication: 'Explication :',
  sansExplication: 'Aucune explication écrite au moment du rejet.',
  rejete: 'Rejeté',
  recuLe: 'Reçu le',
  chargement: 'Chargement du bon de livraison…',
  erreur: 'Ce bon de livraison n’a pas pu être lu.',
  introuvable: 'Ce bon de livraison n’existe pas, ou il a été supprimé.',
  pasInstalle: 'Cet écran n’est pas encore installé ici.',
  lecteur: 'Compte en lecture seule : ce geste n’est pas permis.',
  rejeteNonModifiable: 'Bon rejeté : annule son rejet pour le corriger.',
  listesIllisibles: 'La liste n’a pas pu être lue. Réessaie.',
  erreurGeste: 'La correction n’a pas pu être enregistrée. Réessaie.',
  montantIllisible: 'Écris un montant hors taxes, avec au plus deux décimales.',
  choisirDAbord: 'Choisis d’abord le fournisseur du bon.',
  rien: 'Choisis une valeur avant d’enregistrer.',
});

/** Les six champs de la carte « Le bon », dans l'ordre du dessin. */
export const CHAMPS_BON = Object.freeze([
  Object.freeze({ cle: 'fournisseur_id', libelle: 'Fournisseur', saisie: 'fournisseur' }),
  Object.freeze({ cle: 'numero', libelle: 'Numéro', saisie: 'texte' }),
  Object.freeze({ cle: 'date_bon', libelle: 'Date', saisie: 'date' }),
  Object.freeze({ cle: 'etablissement_id', libelle: 'Agence', saisie: 'agence' }),
  Object.freeze({ cle: 'chantier_id', libelle: 'Chantier', saisie: 'chantier' }),
  Object.freeze({ cle: 'montant_ht', libelle: 'Montant HT', saisie: 'montant' }),
]);

const texte = (v) => (typeof v === 'string' ? v.trim() : typeof v === 'number' && Number.isFinite(v) ? String(v) : '');

/** Une valeur (en vigueur ou d'origine) telle qu'elle s'affiche ; '' quand elle manque. */
export function affichage(cle, v) {
  const t = texte(v);
  if (!t) return '';
  if (cle === 'date_bon') return dateFr(t.slice(0, 10));
  if (cle === 'montant_ht') return euros(Number(t));
  return t;
}

/** Pourquoi la case est vide (la bulle du « – ⓘ »). */
export function bulleManque(cle, saisiMain) {
  const scan = {
    fournisseur_id: 'Fournisseur non reconnu sur ce bon.',
    numero: 'Ce bon n’est pas encore lu, ou son numéro est illisible.',
    date_bon: 'La date n’a pas été lue sur ce bon.',
    etablissement_id: 'La lecture d’un bon scanné ne donne pas l’agence.',
    chantier_id: 'La lecture d’un bon scanné ne donne pas le chantier.',
    montant_ht: 'La lecture d’un bon scanné ne donne pas le montant.',
  };
  const saisi = {
    fournisseur_id: 'Aucun fournisseur saisi sur ce bon.',
    numero: 'Aucun numéro saisi sur ce bon.',
    date_bon: 'Aucune date saisie sur ce bon.',
    etablissement_id: 'Aucune agence choisie sur ce bon.',
    chantier_id: 'Aucun chantier choisi sur ce bon.',
    montant_ht: 'Aucun montant saisi sur ce bon.',
  };
  return (saisiMain ? saisi : scan)[cle];
}

/**
 * Sous la saisie d'un champ corrigé : « Lu sur le bon : X · Remettre cette valeur » (bon saisi à la main : « Saisi au départ : X »). null : le champ n'a pas été corrigé.
 * `remettre` faux : le numéro d'un bon saisi à la main ne se remet pas (aucune lecture à rendre).
 */
export function origineDe(fiche, cle) {
  const c = fiche?.champs?.[cle];
  if (!c || c.origine !== 'personne') return null;
  const saisi = fiche.saisi_main === true;
  return { intro: saisi ? 'Saisi au départ : ' : 'Lu sur le bon : ', valeur: affichage(cle, c.valeur_lue), remettre: !(saisi && cle === 'numero') };
}

/** Le bon sous la forme que lisent les gestes du doublon (les mêmes que pour une facture) : « rejeté » y est le statut « refusee ». */
export function commePiece(fiche) {
  const c = fiche?.champs ?? {};
  return {
    id: String(fiche.bl_recu_id),
    numero: texte(c.numero?.valeur),
    date_facture: texte(c.date_bon?.valeur).slice(0, 10) || null,
    montant_ht: c.montant_ht?.valeur ?? null,
    statut: fiche.rejet ? 'refusee' : 'recu',
    ordreRejet: fiche.ordre_rejet ?? null,
  };
}

export const TEXTES_DOUBLON_BON = Object.freeze({
  comparer: 'Comparer les deux bons',
  garder: 'Garder celui-ci',
  rejeter: 'Rejeter celui-ci',
  autreDisparue: 'L’autre bon n’existe plus.',
  autreRejetee: 'L’autre bon est déjà rejeté.',
  dejaRejetee: 'Déjà rejeté',
  lectureImpossible: 'L’autre bon n’a pas pu être lu. Réessaie.',
  titreGarder: 'Garder celui-ci',
  titreRejeter: 'Rejeter celui-ci',
  okGarder: 'Oui, garder celui-ci',
  okRejeter: 'Oui, rejeter celui-ci',
  annulable: 'Tu pourras annuler le rejet.',
  lecteur: 'Compte en lecture seule : ce geste n’est pas permis.',
  erreurGeste: 'Le geste n’a pas pu être enregistré. Réessaie.',
});

const corpsRejet = (p, originalId) => ({ bl_recu_id: p.id, motif: 'doublon', original_id: String(originalId), ...(p.ordreRejet ? { ordre_vu: Number(p.ordreRejet) } : {}) });
/** « Rejeter celui-ci » : l'autre est l'original. « Garder celui-ci » : c'est l'AUTRE qui part, l'original est celui-ci. */
export const corpsRejeterBon = (p, autreId) => corpsRejet(p, autreId);
export const corpsGarderBon = (autre, celuiCiId) => corpsRejet(autre, celuiCiId);

/** Une facture de la carte « Sa facture » : ses morceaux (numéro, date, montant HT), '' quand il manque. */
export const morceauxFacture = (f) => ({
  numero: texte(f?.numero),
  date: f?.date_facture ? dateFr(String(f.date_facture).slice(0, 10)) : '',
  ht: f?.montant_ht === null || f?.montant_ht === undefined ? '' : euros(Number(f.montant_ht)),
});

export const recuLe = (fiche) => (fiche?.recu_le ? dateHeureFr(fiche.recu_le) : '');

// « ‹ 1 sur N › » : l'ordre de la liste filtrée et triée d'où l'on vient, gardé dans la mémoire de la page seulement.
let ordre = [];
export function noterOrdreBons(ids) { ordre = ids.map(String); }
export function oublierOrdreBons() { ordre = []; }
export function voisinsBon(id) {
  const i = ordre.indexOf(String(id));
  return i < 0 ? null : { position: i + 1, total: ordre.length, precedentId: ordre[i - 1] ?? null, suivantId: ordre[i + 1] ?? null };
}
