// Kanban des négociations par fournisseur (07/12/2026, dessin validé) : les règles des cartes. Logique PURE (testée par node) : aucun écran, aucun réseau.
// « € par an » = (nouveau prix − ancien prix) × quantité annuelle, par article, puis somme par carte. Ancien prix : le premier prix de la période (v_hausses_etat.prix_premier),
// jamais le prix au moment de la décision (déjà augmenté). Ce n'est PAS le « Surcoût sur un an » (écart au fournisseur le moins cher).
import { plusAncienneInactivite } from '../achatscommun/negociations.js';
import { negociationDe } from '../achatscommun/negociations-lignes.js';

export const BULLE_MONTANT = 'Ce que la hausse coûte en plus par an.';
export const RAISONS_MONTANT = Object.freeze({
  avant: 'Pas de prix d’avant sur la période',
  apres: 'Pas de prix récent sur la période',
  quantite: 'Quantité annuelle inconnue : pas d’achat sur la période',
  quantiteNulle: 'Quantité annuelle inconnue : les achats de la période font zéro ou moins (avoirs)',
  quantiteNonLue: 'Quantité annuelle pas disponible pour l’instant : les achats n’ont pas pu être lus',
  convenu: 'Prix convenu non noté',
  sansResultat: 'Terminé sans résultat noté',
  nonLu: 'Montant pas disponible pour l’instant : les prix n’ont pas pu être lus',
});
export const TEXTE_COLONNE_VIDE = 'Aucun fournisseur';
export const TEXTE_COLONNE_CACHEE = 'Cachés par le filtre Statut.';
export const RAISON_COLONNES_KANBAN = 'En vue Kanban, les cartes n’ont pas de colonnes à choisir : passe en « Liste ».';

const nombre = (v) => (v === null || v === undefined || v === '' || !Number.isFinite(Number(v)) ? null : Number(v));

/** La négociation d'un article : celle en cours, sinon la plus récente (la même que les statuts). */
function negociationDArticle(negos, id) {
  const siennes = negos.filter((n) => String(n.article_fournisseur_id) === id);
  return negociationDe(siennes.map((n) => ({ ...n, article_fournisseur_id: id })), id)
    ?? siennes.sort((a, b) => String(b.decide_le ?? '').localeCompare(String(a.decide_le ?? '')))[0] ?? null;
}

/**
 * Les mois couverts par les achats de l'espace : LA règle de la base (migration 046) : la période (12 ou 24) s'il existe un achat plus ancien que son début, sinon l'âge du plus ancien
 * achat (mois entiers + jours ÷ 30), entre 3 et la période. `plusAncien` et `aujourdhui` : AAAA-MM-JJ ; sans aucun achat : la période.
 */
export function moisCouverts(plusAncien, periode, aujourdhui) {
  const lire = (v) => /^(\d{4})-(\d{2})-(\d{2})/.exec(String(v ?? ''))?.slice(1).map(Number);
  const a = lire(plusAncien);
  const b = lire(aujourdhui);
  if (!a || !b) return periode;
  let mois = (b[0] - a[0]) * 12 + (b[1] - a[1]);
  let jours = b[2] - a[2];
  if (jours < 0) { mois -= 1; jours += new Date(Date.UTC(a[0], a[1], 0)).getUTCDate(); }
  return Math.min(periode, Math.max(3, mois + jours / 30)); // plus ancien que la période : plafonné à la période
}

/** La quantité d'un an d'un article : celle de la négociation si la base la donne, sinon la quantité achetée sur la période (v_hausses_cartes, tout article) ramenée à un an. */
function quantiteAn(id, nego, details) {
  let q = nombre(nego?.quantite_an);
  if (q === null) {
    if (!details.quantites || !details.moisCouverts) return { raison: RAISONS_MONTANT.quantiteNonLue };
    const achetee = nombre(details.quantites.get(id));
    if (achetee === null) return { raison: RAISONS_MONTANT.quantite };
    q = (achetee * 12) / details.moisCouverts;
  }
  return q > 0 ? { q } : { raison: RAISONS_MONTANT.quantiteNulle };
}

/** { montant } (jamais négatif) ou { raison } pour un article d'une colonne. `details` : le résultat de lireDetailsKanban. */
export function montantArticle(statut, id, details) {
  if (!details) return { raison: RAISONS_MONTANT.nonLu };
  const prix = details.prix.get(id);
  const nego = statut === 'a_decider' ? null : negociationDArticle(details.negos, id);
  let apres = nombre(prix?.prix_dernier);
  if (statut === 'termine') {
    if (nego?.resultat === 'obtenu') {
      apres = nombre(nego.prix_obtenu);
      if (apres === null) return { raison: RAISONS_MONTANT.convenu };
    } else if (nego?.resultat !== 'refuse') return { raison: RAISONS_MONTANT.sansResultat };
  }
  const avant = nombre(prix?.prix_premier);
  // Une seule date d'achat sur la période : « premier » et « dernier » prix sont le même, il n'y a pas de prix d'avant (jamais un faux « 0 € »).
  if (avant === null || !(Number(prix?.nb_dates) >= 2)) return { raison: RAISONS_MONTANT.avant };
  if (apres === null) return { raison: RAISONS_MONTANT.apres };
  const quantite = quantiteAn(id, nego, details);
  if (quantite.raison) return quantite;
  return { montant: Math.max(0, apres - avant) * quantite.q };
}

/**
 * La carte d'un fournisseur dans une colonne. `articles` : ceux de son statut ({ id, inactivite }). Rend { nombre, total (null : aucun calculable), sansCalcul, raisons,
 * contacteLe (En négociation : le dernier contact, ou null), relancer: true | false | null (date illisible ; undefined hors À négocier et En négociation) }.
 */
export function carteKanban(statut, articles, details) {
  const montants = articles.map((a) => montantArticle(statut, a.id, details));
  const calcules = montants.filter((m) => m.montant !== undefined);
  const carte = {
    nombre: articles.length,
    total: calcules.length ? calcules.reduce((n, m) => n + m.montant, 0) : null,
    sansCalcul: montants.length - calcules.length,
    raisons: [...new Set(montants.filter((m) => m.raison).map((m) => m.raison))],
  };
  if (statut === 'a_negocier' || statut === 'en_negociation') {
    const i = plusAncienneInactivite(articles.map((a) => a.inactivite));
    carte.relancer = i ? i.aRelancer : null;
  }
  if (statut === 'en_negociation') {
    carte.contactIllisible = !details?.contacts; // journal illisible : jamais une date reprise d'ailleurs
    const dates = carte.contactIllisible ? [] : articles.map((a) => { const n = negociationDArticle(details.negos, a.id); return n ? details.contacts.get(String(n.decision_id)) : null; }).filter(Boolean).sort();
    carte.contacteLe = dates.at(-1) ?? null;
  }
  return carte;
}

export const texteArticles = (n) => `${n} article${n > 1 ? 's' : ''}`;
