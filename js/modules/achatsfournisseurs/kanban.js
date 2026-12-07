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
  convenu: 'Prix convenu non noté',
  sansResultat: 'Négociation terminée sans résultat noté',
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
  if (avant === null) return { raison: RAISONS_MONTANT.avant };
  if (apres === null) return { raison: RAISONS_MONTANT.apres };
  let quantite;
  if (statut === 'a_decider') {
    if (!details.quantites) return { raison: RAISONS_MONTANT.nonLu };
    const q = nombre(details.quantites.get(id));
    const mois = nombre(details.moisCouverts);
    quantite = q && mois ? (q * 12) / mois : null;
  } else quantite = nombre(nego?.quantite_an);
  if (!quantite) return { raison: RAISONS_MONTANT.quantite };
  return { montant: Math.max(0, apres - avant) * quantite };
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
    const dates = articles.map((a) => { const n = details ? negociationDArticle(details.negos, a.id) : null; return n ? details.contacts.get(String(n.decision_id)) : null; }).filter(Boolean).sort();
    carte.contacteLe = dates.at(-1) ?? null;
  }
  return carte;
}

export const texteArticles = (n) => `${n} article${n > 1 ? 's' : ''}`;
