// Code partagé des modules Achats (machine à calculer les hausses, étape 3) : l'ÉTAT de la date et du prix de référence d'UN article, avant d'ouvrir (ou de régler) sa négociation.
// LOGIQUE PURE, testée par node : aucun écran, aucun réseau, AUCUN calcul de prix ni d'euros (la base propose et calcule : suggerer_negociation). Le même état sert à la fenêtre
// « Ouvrir la négociation » et, plus tard, à l'écran de négociation.
// Règle centrale : on ne confirme que ce qu'on a VU. Le bouton est éteint pendant la frappe, pendant la recherche et après un refus ; une réponse en retard est ignorée.
import { lireSaisie } from './a-negocier.js';
import { prixEnvoye } from './qui-quand.js';
import { nombre } from './formats-prix.js';
import { MOTS_COUT_HAUSSES } from './cout-hausses-mots.js';
import { lireJourCourt } from './jour-court.js';

export const TEXTES_REFERENCE = Object.freeze({
  dateIllisible: 'Date non reconnue : écris-la comme 12/06/26',
  prixIllisible: 'Prix non reconnu : écris-le comme 100,00',
  prixTropPetit: 'Le prix de référence doit être plus grand que 0.',
  echec: 'La proposition n’a pas pu être lue. Réessaie.',
});
/** Sous quelle case dire un refus de la porte ; les autres se disent sous les deux cases. */
const CASE_DU_REFUS = Object.freeze({ aucun_achat_depuis: 'date', date_facture_differente: 'date', prix_invalide: 'prix' });

/**
 * `proposition` : la première réponse de suggerer_negociation (sans date ni prix donnés).
 * `proposition.cas = 'aucune_hausse'` : deux cases vides, rien à confirmer.
 */
export function creerEtatReference({ articleId, proposition = null }) {
  const etat = {
    articleId, date: null, factureId: null, dateTouchee: false, prixTape: null, origineTape: 'tape', prixPropose: null, prixProposeConnu: false, prixProposeDu: null,
    proposition: null, aucuneHausse: false, demande: 0, enRecherche: false, frappe: { date: false, prix: false }, erreurs: { date: null, prix: null, autre: null },
  };
  if (proposition) recevoirProposition(etat, 0, proposition);
  return etat;
}

const oublierProposition = (etat) => { etat.demande += 1; etat.enRecherche = false; etat.proposition = null; etat.erreurs.autre = null; };

/** La date tapée (la case est quittée). Rend true s'il faut demander une nouvelle proposition. */
export function poserDate(etat, texte) {
  const lu = lireJourCourt(texte);
  oublierProposition(etat);
  etat.frappe.date = false; etat.dateTouchee = true;
  etat.factureId = null; etat.prixProposeConnu = false; etat.prixPropose = null; etat.prixProposeDu = null; // la facture et le prix suivent la date
  etat.date = lu ?? null;
  etat.erreurs.date = lu ? null : TEXTES_REFERENCE.dateIllisible;
  return Boolean(lu) && !etat.erreurs.prix;
}

/** Le prix tapé (la case est quittée) ; vide, ou le prix proposé retapé : le prix proposé revient. Rend true s'il faut demander une nouvelle proposition. */
export function poserPrix(etat, texte) {
  const lu = lireSaisie(texte);
  oublierProposition(etat);
  etat.frappe.prix = false; etat.erreurs.prix = null; etat.prixTape = null;
  if (lu !== null && !Number.isFinite(lu)) etat.erreurs.prix = TEXTES_REFERENCE.prixIllisible;
  else if (lu !== null && !(prixEnvoye(lu) > 0)) etat.erreurs.prix = TEXTES_REFERENCE.prixTropPetit;
  // Un prix tapé par une personne est « tapé » ; l'autre origine (prix_convenu) ne vient que d'un réglage déjà enregistré, dont on change seulement la date.
  else if (lu !== null && !(etat.prixPropose !== null && prixEnvoye(lu) === prixEnvoye(etat.prixPropose))) { etat.prixTape = prixEnvoye(lu); etat.origineTape = 'tape'; }
  return !etat.erreurs.prix && etat.date !== null && !etat.erreurs.date;
}

/** La personne tape dans une case (`cle` : date ou prix) : rien ne peut partir tant que la case n'est pas quittée. */
export const noterFrappe = (etat, cle, enCours) => { etat.frappe[cle] = enCours; };

/** Une nouvelle demande part : son numéro. Une réponse qui porte un autre numéro est ignorée. */
export function lancerDemande(etat) {
  etat.demande += 1; etat.enRecherche = true; etat.proposition = null; etat.erreurs.autre = null;
  return etat.demande;
}

/**
 * Le corps de `suggerer_negociation`. Date qui vient de changer : SANS facture (la base choisit la première à partir de cette date) ; ensuite, la facture affichée reste (changer le prix ne
 * change pas la facture). `avecPrix` : le prix tapé, sinon la base propose le sien.
 */
export const corpsProposition = (etat, { avecPrix = true } = {}) => ({
  article_fournisseur_id: etat.articleId, ...(etat.factureId ? { facture_id: etat.factureId } : {}), ...(etat.date ? { date_reference: etat.date } : {}),
  ...(avecPrix && etat.prixTape !== null ? { prix_reference: etat.prixTape, origine_prix: etat.origineTape } : {}),
});

/** Faut-il d'abord demander le prix de la base ? Oui sans prix tapé, ou si l'on ne sait pas encore à quel prix « Vide la case pour revenir à … » renvoie. */
export const demanderPrixDeLaBase = (etat) => etat.prixTape === null || !etat.prixProposeConnu;

/** Range une réponse. `tape` : elle répond à un prix tapé ; `suite` : une seconde demande part tout de suite (la recherche continue). Rend false si elle est en retard. */
export function recevoirProposition(etat, numero, p, { tape = false, suite = false } = {}) {
  if (numero !== etat.demande) return false;
  if (!suite) etat.enRecherche = false;
  if (p?.cas !== 'proposition' || !p.facture_id || !p.date_reference) {
    etat.proposition = null;
    etat.aucuneHausse = p?.cas === 'aucune_hausse';
    if (!etat.aucuneHausse) etat.erreurs.autre = TEXTES_REFERENCE.echec;
    else if (etat.date) etat.erreurs.autre = MOTS_COUT_HAUSSES.aucune_hausse; // ne devrait pas arriver avec une date : dit quand même pourquoi rien n'est proposé
    return true;
  }
  etat.aucuneHausse = false;
  etat.date = String(p.date_reference).slice(0, 10);
  etat.factureId = p.facture_id;
  if (!tape) { etat.prixPropose = nombre(p.prix_reference); etat.prixProposeDu = p.reference_date ?? null; etat.prixProposeConnu = true; }
  if (!suite) etat.proposition = p;
  return true;
}

/** Range un refus ou une panne : sa phrase (celle de la porte) sous la bonne case. Rend false si la réponse est en retard. */
export function recevoirRefus(etat, numero, e) {
  if (numero !== etat.demande) return false;
  etat.enRecherche = false; etat.proposition = null;
  etat.erreurs[CASE_DU_REFUS[e?.code] ?? 'autre'] = e?.message || TEXTES_REFERENCE.echec;
  return true;
}

/** Vrai quand ce qui est affiché peut partir : une proposition reçue pour les valeurs des deux cases, une facture, une date et un prix de référence. */
export const peutConfirmer = (etat) => Boolean(etat.proposition) && !etat.enRecherche && !etat.frappe.date && !etat.frappe.prix && !etat.erreurs.date && !etat.erreurs.prix && !etat.erreurs.autre
  && Boolean(etat.factureId) && Boolean(etat.date) && etat.proposition.etat !== 'sans_prix' && nombre(etat.proposition.prix_reference) !== null;

/** Ce qui part avec la confirmation : TOUJOURS la facture et la date affichées, le prix seulement s'il est tapé. L'appelant y ajoute sa cible (article vu, ligne vue ou décision). */
export const corpsReference = (etat) => ({ facture_id: etat.factureId, date_reference: etat.date, ...(etat.prixTape === null ? {} : { prix_reference: etat.prixTape, origine_prix: etat.origineTape }) });
