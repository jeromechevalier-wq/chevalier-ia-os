// Liste « Bons de livraison » (235) : LOGIQUE PURE (aucun écran, aucun réseau). La base dit tout (fonction bl_liste) : le fournisseur, le numéro, la date, l'agence, le chantier et le
// montant d'un bon, et sa facture (« liee », « a_valider », « pas_arrivee »). L'écran ne recalcule rien : il range, filtre et trie ce qu'il a lu.
import { dateFr } from '../achatscommun/dates.js';
import { correspondSaisie, exact } from '../crm/recherche-texte.js';
import { euros } from './logique.js';

/** Les colonnes que l'écran lit dans chaque rangée (verrou : toutes existent dans la vue de la migration 235). */
export const COLONNES_BONS = Object.freeze(['bl_recu_id', 'recu_le', 'numero', 'date_bon', 'a_fichier', 'saisi_main', 'fournisseur_id', 'fournisseur', 'agence', 'chantier_id', 'chantier',
  'montant_ht', 'etat_facture', 'facture_id', 'facture_numero', 'nb_factures_liees', 'nb_factures_a_valider']);

/** 242 : les colonnes lues dans la réponse de bl_liste_doublons (verrou : toutes existent dans la vue de la migration 242). */
export const COLONNES_BONS_DOUBLONS = Object.freeze(['bl_recu_id', 'doublon', 'rejete']);

/** Les trois réponses de la colonne « Facture ». Seule « à valider » a une couleur (orange : il y a quelque chose à faire). */
export const ETATS_FACTURE = Object.freeze([
  Object.freeze({ id: 'a_valider', libelle: 'À valider' }),
  Object.freeze({ id: 'pas_arrivee', libelle: 'Pas encore arrivée' }),
  Object.freeze({ id: 'liee', libelle: 'Facture liée' }),
]);
export const TRIS = Object.freeze([
  Object.freeze({ id: 'date', libelle: 'Date', sens: 'desc' }),
  Object.freeze({ id: 'fournisseur', libelle: 'Fournisseur' }),
  Object.freeze({ id: 'numero', libelle: 'Numéro du bon' }),
  Object.freeze({ id: 'chantier', libelle: 'Chantier' }),
  Object.freeze({ id: 'montant', libelle: 'Montant HT', sens: 'desc' }),
  Object.freeze({ id: 'facture', libelle: 'Facture' }),
]);
export const TRI_PAR_DEFAUT = Object.freeze({ critere: 'date', sens: 'desc' });
export const CRITERES_VIDES = Object.freeze({ recherche: '', etats: Object.freeze([]), fournisseur: '', chantier: '', du: '', au: '' });

export const TEXTES_BONS = Object.freeze({
  titre: 'Bons de livraison',
  recherche: 'Rechercher un bon, un fournisseur, un chantier…',
  chargement: 'Chargement des bons de livraison…',
  erreur: 'Les bons de livraison n’ont pas pu être lus.',
  pasInstalle: 'Cet écran n’est pas encore installé ici.',
  vide: 'Aucun bon de livraison pour l’instant. Les bons reçus se rangent ici tout seuls ; tu peux aussi en saisir un avec « + Nouveau », à gauche.',
  videLecteur: 'Aucun bon de livraison pour l’instant.',
  aucunResultat: 'Aucun bon de livraison ne correspond.',
  detail: 'Détail des contrôles',
  aVerifier: 'À vérifier',
  doublon: (numero) => `Doublon possible : n° ${numero} aussi sur un autre bon`,
  rejete: 'Rejeté',
  doublonsNonLus: 'Les bons en double n’ont pas pu être vérifiés.',
  aValider: 'à valider',
  pasArrivee: 'pas encore arrivée',
  bulleAValider: 'Une facture cite ce bon : ouvre la facture pour dire si c’est bien lui.',
  bullePlusieurs: (n) => `Ce bon est relié à ${n} factures : voici la première.`,
  pasEncoreLu: 'Ce bon n’est pas encore lu.',
  sansFournisseur: 'Fournisseur non reconnu sur ce bon.',
  sansDate: 'La date n’a pas été lue sur ce bon.',
  scanSansAgence: 'La lecture d’un bon scanné ne donne pas l’agence.',
  scanSansChantier: 'La lecture d’un bon scanné ne donne pas le chantier.',
  scanSansMontant: 'La lecture d’un bon scanné ne donne pas le montant.',
  saisiSansAgence: 'Aucune agence choisie à la saisie de ce bon.',
  saisiSansChantier: 'Aucun chantier choisi à la saisie de ce bon.',
  saisiSansMontant: 'Aucun montant saisi sur ce bon.',
  ouvrirFacture: (r) => `Ouvrir la facture ${r.factureNumero || ''} du bon ${r.numero || 'sans numéro'}`.replace(/\s+/g, ' '),
  plus: (n) => `Afficher ${n} bon${n > 1 ? 's' : ''} de plus`,
});

const texte = (v) => (typeof v === 'string' ? v.trim() : '');
const nombre = (v) => { if (v === null || v === undefined || v === '') return null; const n = Number(v); return Number.isFinite(n) ? n : null; };
const etatConnu = (e) => (ETATS_FACTURE.some((x) => x.id === e) ? e : 'pas_arrivee');

/** Un bon prêt à afficher, filtrer et trier. `manque` : pourquoi une case est vide (la bulle du « – ⓘ »). */
export function rangee(b) {
  const saisi = b.saisi_main === true;
  const numero = texte(b.numero);
  const ht = nombre(b.montant_ht);
  const etat = etatConnu(b.etat_facture);
  const liees = nombre(b.nb_factures_liees) ?? 0;
  const aValider = nombre(b.nb_factures_a_valider) ?? 0;
  const T = TEXTES_BONS;
  return {
    id: String(b.bl_recu_id),
    saisi,
    aFichier: b.a_fichier === true,
    fournisseur: texte(b.fournisseur),
    numero,
    date: texte(b.date_bon).slice(0, 10),
    recuLe: texte(b.recu_le),
    agence: texte(b.agence),
    chantier: texte(b.chantier),
    ht,
    etat,
    factureId: etat === 'pas_arrivee' || !b.facture_id ? null : String(b.facture_id),
    factureNumero: texte(b.facture_numero),
    plusieurs: etat === 'liee' && liees > 1 ? liees : etat === 'a_valider' && aValider > 1 ? aValider : 0,
    manque: {
      numero: T.pasEncoreLu,
      fournisseur: numero ? T.sansFournisseur : T.pasEncoreLu,
      date: numero ? T.sansDate : T.pasEncoreLu,
      agence: saisi ? T.saisiSansAgence : T.scanSansAgence,
      chantier: saisi ? T.saisiSansChantier : T.scanSansChantier,
      ht: saisi ? T.saisiSansMontant : T.scanSansMontant,
    },
  };
}

/** 242 : ajoute à chaque rangée « en double » et « rejeté » (un bon rejeté n'est plus dit en double). */
export function avecDoublons(rangees, lignes) {
  const par = new Map((lignes ?? []).map((l) => [String(l.bl_recu_id), l]));
  return rangees.map((r) => {
    const l = par.get(r.id);
    const rejete = l?.rejete === true;
    return { ...r, rejete, doublon: !rejete && l?.doublon === 'a_verifier' };
  });
}

export const dateBon = (r) => (r.date ? dateFr(r.date) : '');
export const montantBon = (r) => (r.ht === null ? '' : euros(r.ht));
/** Ce que dit la colonne « Facture » : le numéro de la facture liée, « à valider », ou « pas encore arrivée ». */
export const texteFacture = (r) => (r.etat === 'liee' ? (r.factureNumero || 'Facture liée') : r.etat === 'a_valider' ? TEXTES_BONS.aValider : TEXTES_BONS.pasArrivee);

export function filtrer(rangees, { recherche = '', etats = [], fournisseur = '', chantier = '', du = '', au = '' } = {}) {
  return rangees.filter((r) => correspondSaisie(recherche, [exact(r.numero), r.fournisseur, r.chantier, r.agence, exact(r.factureNumero)])
    && (!etats.length || etats.includes(r.etat))
    && correspondSaisie(fournisseur, [r.fournisseur], { phrase: true })
    && correspondSaisie(chantier, [r.chantier], { phrase: true })
    && (!du || (r.date !== '' && r.date >= du))
    && (!au || (r.date !== '' && r.date <= au)));
}

const RANG_ETAT = { a_valider: 0, pas_arrivee: 1, liee: 2 };
const CLES_TRI = {
  date: (r) => r.date || null,
  fournisseur: (r) => r.fournisseur || null,
  numero: (r) => r.numero || null,
  chantier: (r) => r.chantier || null,
  montant: (r) => r.ht,
  facture: (r) => RANG_ETAT[r.etat],
};
const comparer = (a, b) => (typeof a === 'number' && typeof b === 'number' ? a - b : String(a).localeCompare(String(b), 'fr', { numeric: true, sensitivity: 'base' }));

/** Tri stable ; une case vide va toujours à la fin, dans les deux sens ; à égalité, le bon reçu le plus récemment d'abord. */
export function trier(rangees, { critere, sens } = TRI_PAR_DEFAUT) {
  const cle = CLES_TRI[critere] ?? CLES_TRI.date;
  const s = sens === 'desc' ? -1 : 1;
  return [...rangees].sort((x, y) => {
    const a = cle(x); const b = cle(y);
    if (a === null && b === null) return y.recuLe.localeCompare(x.recuLe) || x.id.localeCompare(y.id);
    if (a === null) return 1;
    if (b === null) return -1;
    return s * comparer(a, b) || y.recuLe.localeCompare(x.recuLe) || x.id.localeCompare(y.id);
  });
}

export function lireTri(v) {
  const [critere, sens] = String(v ?? '').split(':');
  return TRIS.some((t) => t.id === critere) && (sens === 'asc' || sens === 'desc') ? { critere, sens } : { ...TRI_PAR_DEFAUT };
}

/** Combien de filtres sont posés (le nombre du bouton « Filtres ») ; la recherche n'en est pas un. */
export const nombreFiltres = (c) => (c.etats.length ? 1 : 0) + (c.fournisseur.trim() ? 1 : 0) + (c.chantier.trim() ? 1 : 0) + (c.du || c.au ? 1 : 0);
export const libelleEtats = (etats) => ETATS_FACTURE.filter((e) => etats.includes(e.id)).map((e) => e.libelle).join(', ');
export const libellePeriode = ({ du, au }) => (du && au ? `du ${dateFr(du)} au ${dateFr(au)}` : du ? `depuis le ${dateFr(du)}` : `jusqu’au ${dateFr(au)}`);
/** Le compte sous le titre : « 12 bons », « 3 bons sur 12 ». */
export function libelleCompte(affiches, total) {
  const mot = (n) => `${n} bon${n > 1 ? 's' : ''}`;
  return affiches === total ? mot(total) : `${affiches} sur ${mot(total)}`;
}

/** Lignes dessinées d'un coup (le reste par le bouton « Afficher N bons de plus ») : l'écran reste vif avec 10 000 bons. */
export const LIGNES_PAR_TRANCHE = 300;

/** La base n'a pas encore la migration 235, ou le serveur n'ouvre pas encore la fonction (une panne ordinaire n'en est pas une). */
export const listeAbsente = (e) => Boolean(e && typeof e === 'object' && (e.statut === 404 || ['fonction_inconnue', 'fonction_refusee', 'relation_inconnue'].includes(e.codeServeur)));
