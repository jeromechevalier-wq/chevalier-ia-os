// Le coût des hausses pour l'ASSISTANT (machine à calculer les hausses, PR 2b, 22/12/2026) : quelles colonnes lire dans les carnets (137) et comment les rendre avec leur raison.
// Aucun calcul ici : ni somme, ni pourcentage (la base les range) ; les mots viennent de js/modules/achatscommun/cout-hausses-mots.js (copie : functions/partage/achats-cout-hausses-mots.js).
// Quatre vues seulement (LECTURES_ASSISTANT, porte-base.js) : jamais les achats d'un carnet, un par un. Fichier pur : les lectures sont faites par assistant-achats.js et assistant-articles.js.
import { MOTS_COUT_HAUSSES, raisonCarnet, raisonFournisseur } from '../../partage/achats-cout-hausses-mots.js';
import { RAISONS_ENJEU, expliquerEnjeu, expliquerLigneEnjeu, precisionReference } from '../../partage/achats-enjeu-mots.js';

export const VUE_CARNETS = 'v_carnets_hausses';
export const VUE_CARNETS_FOURNISSEURS = 'v_carnets_hausses_fournisseurs';
export const VUE_CARNETS_MOIS = 'v_carnets_hausses_mois';
export const VUE_CARNETS_NEGOCIATIONS = 'v_carnets_negociations';
export const COLONNES_CARNETS = Object.freeze(['carnet_id', 'article_fournisseur_id', 'date_depart', 'unite_normalisee', 'prix_reference', 'reference_date', 'etat', 'total_euros', 'pourcentage', 'nb_achats', 'nb_hors_unite']);
export const COLONNES_CARNETS_FOURNISSEURS = Object.freeze(['fournisseur_id', 'date_depart', 'total_euros', 'pourcentage', 'nb_articles_calcules', 'nb_articles_sans_calcul']);
export const COLONNES_CARNETS_MOIS = Object.freeze(['fournisseur_id', 'date_depart', 'mois', 'total_euros', 'nb_achats']);
export const COLONNES_CARNETS_NEGOCIATIONS = Object.freeze(['decision_id', 'carnet_id', 'etat', 'date_reference', 'date_arret', 'unite_normalisee', 'prix_reference', 'origine_reference', 'reference_date',
  'total_euros', 'pourcentage', 'nb_achats', 'nb_hors_unite', 'facture_id', 'facture_reliee_par']);
/** 162 : l'enjeu par an d'une négociation et de quoi l'expliquer (une base sans 162 n'a pas ces colonnes). */
export const COLONNES_ENJEU_NEGOCIATION = Object.freeze(['dernier_prix', 'quantite_12_mois', 'enjeu_an']);
/** 170 : l'enjeu par an d'une hausse, depuis le prix d'avant la hausse. */
export const VUE_ENJEUX = 'v_enjeux_hausses';
export const COLONNES_ENJEUX = Object.freeze(['article_fournisseur_id', 'etat', 'unite_normalisee', 'origine_avant', 'prix_avant', 'date_avant', 'facture_avant_numero', 'nb_factures_avant', 'prix_actuel', 'date_actuel',
  'quantite_12_mois', 'enjeu_an']);
/** Les carnets permanents (un par 1er janvier) d'une liste d'articles : pour lireParIds, le plus récent d'abord. */
export const LECTURE_CARNETS_ANNUELS = Object.freeze({ colonnes: [...COLONNES_CARNETS], filtres: [['sorte', 'eq.annuel']], tri: ['date_depart.desc', 'article_fournisseur_id'] });

/** L'aide qui accompagne une négociation sans carnet. */
export const AIDE_SANS_CARNET = 'Pour avoir un carnet : règle sa date de référence avec regler_reference_negociation_achat.';
export const RAISON_RELECTURE = 'C\'est enregistré, mais le carnet n\'a pas pu être relu en entier : relis-le avec lister_negociations_achat.';

/** Un nombre de la base (texte ou nombre) → nombre, ou null (jamais 0 inventé). */
const nombre = (v) => (v === null || v === undefined || v === '' || !Number.isFinite(Number(v)) ? null : Number(v));

function carnetArticle(c) {
  return { carnetId: c.carnet_id, depuis: c.date_depart ?? null, euros: nombre(c.total_euros), pourcentage: nombre(c.pourcentage), etat: c.etat ?? null, prixReference: nombre(c.prix_reference),
    unite: c.unite_normalisee ?? null, nbAchats: nombre(c.nb_achats), nbHorsUnite: nombre(c.nb_hors_unite), raison: raisonCarnet(c) };
}

/**
 * Les champs `coutHausses` d'un article. `lu` : { etat: 'absent' (base sans 137) | 'panne' | 'ok', lignes }. Une liste vide a toujours sa raison (raisonCoutHausses).
 * Rend une fonction article → { coutHausses, raisonCoutHausses? }.
 */
export function coutHaussesParArticle({ etat, lignes = [] }) {
  const parArticle = new Map();
  for (const c of lignes) parArticle.set(c.article_fournisseur_id, [...(parArticle.get(c.article_fournisseur_id) ?? []), c]);
  const raisonVide = etat === 'absent' ? MOTS_COUT_HAUSSES.pas_installe : etat === 'panne' ? MOTS_COUT_HAUSSES.lecture_impossible : MOTS_COUT_HAUSSES.article_sans_carnet;
  return (article) => {
    const carnets = (parArticle.get(article) ?? []).sort((a, b) => String(b.date_depart).localeCompare(String(a.date_depart)));
    return carnets.length ? { coutHausses: carnets.map(carnetArticle) } : { coutHausses: [], raisonCoutHausses: raisonVide };
  };
}

/** L'enjeu par an des articles en hausse. `lu` : { etat: 'absent' (base sans 170) | 'panne' | 'ok', lignes }. Rend article → { enjeuAn, explicationEnjeuAn } ou { enjeuAn: null, raisonEnjeuAn }. */
export function enjeuParArticle({ etat, lignes = [] }) {
  const parArticle = new Map(lignes.map((l) => [l.article_fournisseur_id, l]));
  return (article) => {
    const l = parArticle.get(article);
    const enjeu = nombre(l?.enjeu_an);
    if (enjeu !== null) return { enjeuAn: enjeu, explicationEnjeuAn: expliquerLigneEnjeu(l)?.texte ?? null };
    return { enjeuAn: null, raisonEnjeuAn: etat === 'absent' ? RAISONS_ENJEU.pas_installe : etat === 'panne' ? RAISONS_ENJEU.illisible : RAISONS_ENJEU[l?.etat] ?? RAISONS_ENJEU.sans_achat };
  };
}
/** L'enjeu par an d'une négociation (il part de SON prix de référence) ; rien quand la base ne le donne pas (base sans 162, négociation terminée, quantité inconnue). */
function enjeuNegociation(c) {
  const enjeu = nombre(c.enjeu_an);
  if (enjeu === null) return {};
  return { enjeuAn: enjeu, explicationEnjeuAn: expliquerEnjeu({ prixAvant: c.prix_reference, prixActuel: c.dernier_prix, quantite: c.quantite_12_mois, enjeu, unite: c.unite_normalisee, nomAvant: 'Prix de référence',
    precisionAvant: precisionReference({ origine: c.origine_reference, date: c.reference_date }) })?.texte ?? null };
}

/** Le carnet d'une négociation, vide, avec sa raison (base sans 137, lecture en panne, décision remplacée). */
export const carnetVide = (raison) => ({ carnetId: null, etat: null, avoirDemande: null, dateReference: null, prixReference: null, unite: null, originePrix: null, factureId: null, factureNumero: null, factureDate: null,
  factureRelieePar: null, dateArret: null, pourcentage: null, nbAchats: null, nbHorsUnite: null, raison });

/** Une ligne de v_carnets_negociations (ou la réponse de la porte, mise aux mêmes noms) → l'objet `carnet`. `facture` : { numero, date_facture }, ou null (pas lue). */
export function carnetNegociation(c, facture = null) {
  return { carnetId: c.carnet_id ?? null, etat: c.etat ?? null, avoirDemande: nombre(c.total_euros), dateReference: c.date_reference ?? null, prixReference: nombre(c.prix_reference), unite: c.unite_normalisee ?? null,
    originePrix: c.origine_reference ?? null, factureId: c.facture_id ?? null, factureNumero: facture?.numero ?? null, factureDate: facture?.date_facture ?? null, factureRelieePar: c.facture_reliee_par ?? null,
    dateArret: c.date_arret ?? null, pourcentage: nombre(c.pourcentage), nbAchats: nombre(c.nb_achats), nbHorsUnite: nombre(c.nb_hors_unite), raison: raisonCarnet(c), ...enjeuNegociation(c),
    ...(c.etat === 'sans_carnet' ? { aide: AIDE_SANS_CARNET } : {}) };
}

/** Le carnet tel que la porte vient de le rendre, quand la relecture a échoué : l'écriture est faite, ce qui manque est vide et la raison le dit. */
export function carnetDeLaPorte(r) {
  const c = carnetNegociation({ ...r, unite_normalisee: r.unite ?? null, pourcentage: undefined });
  return { ...c, raison: c.raison ? `${/[.!?]$/.test(c.raison) ? c.raison : `${c.raison}.`} ${RAISON_RELECTURE}` : RAISON_RELECTURE };
}

/** La proposition de la porte (suggerer_negociation) → l'objet `suggestion`. */
export function suggestionNegociation(r, facture = null) {
  return { cas: r.cas ?? null, factureId: r.facture_id ?? null, factureNumero: facture?.numero ?? null, factureDate: facture?.date_facture ?? null, dateReference: r.date_reference ?? null,
    prixReference: r.prix_reference ?? null, originePrix: r.origine_reference ?? null, referenceDate: r.reference_date ?? null, unite: r.unite ?? null, coutHausses: r.total_euros ?? null, etat: r.etat ?? null,
    nbAchats: r.nb_achats ?? null, nbHorsUnite: r.nb_hors_unite ?? null,
    raison: r.cas === 'aucune_hausse' ? MOTS_COUT_HAUSSES.aucune_hausse : raisonCarnet({ ...r, unite_normalisee: r.unite ?? null }) };
}

/** Une ligne de v_carnets_hausses_fournisseurs → une entrée de cout_hausses_fournisseurs_achat. */
export function coutFournisseur(l, nom) {
  return { fournisseurId: l.fournisseur_id, fournisseur: nom ?? null, depuis: l.date_depart ?? null, euros: nombre(l.total_euros), pourcentage: nombre(l.pourcentage),
    nbArticlesCalcules: nombre(l.nb_articles_calcules), nbArticlesSansCalcul: nombre(l.nb_articles_sans_calcul), raison: raisonFournisseur(l) };
}
/** Un fournisseur demandé, sans aucun carnet (pour la date demandée). */
export const coutFournisseurVide = (id, nom, depuis = null) => ({ fournisseurId: id, fournisseur: nom ?? null, depuis, euros: null, pourcentage: null, nbArticlesCalcules: null, nbArticlesSansCalcul: null, raison: raisonFournisseur(null, depuis) });
export const coutMois = (m) => ({ depuis: m.date_depart ?? null, mois: String(m.mois ?? '').slice(0, 7) || null, euros: nombre(m.total_euros), nbAchats: nombre(m.nb_achats) });

/** Les fournisseurs du plus gros coût au plus petit, sur la date de départ la plus récente des lignes lues (coût inconnu en dernier) ; pour chacun, ses dates, la plus récente d'abord. */
export function trierFournisseurs(lignes) {
  const recente = lignes.reduce((d, l) => (String(l.date_depart) > d ? String(l.date_depart) : d), '');
  const cout = new Map(lignes.filter((l) => String(l.date_depart) === recente).map((l) => [l.fournisseur_id, nombre(l.total_euros)]));
  const parId = new Map();
  for (const l of lignes) parId.set(l.fournisseur_id, [...(parId.get(l.fournisseur_id) ?? []), l]);
  const valeur = (id) => cout.get(id) ?? -Infinity;
  return [...parId].sort(([a], [b]) => (valeur(a) === valeur(b) ? String(a).localeCompare(String(b)) : valeur(b) - valeur(a)))
    .map(([id, ls]) => [id, ls.sort((a, b) => String(b.date_depart).localeCompare(String(a.date_depart)))]);
}
