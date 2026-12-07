// Kanban des négociations par fournisseur (07/12/2026, dessin validé) : les règles des cartes. Logique PURE (testée par node) : aucun écran, aucun réseau.
// « Hausse sur un an » : le calcul est dans achatscommun/hausse-an.js (le même que les listes et la fiche).
import { plusAncienneInactivite } from '../achatscommun/negociations.js';
import { negociationDArticle, sommeHausse } from '../achatscommun/hausse-an.js';
export { BULLE_MONTANT, RAISONS_MONTANT, moisCouverts, montantArticle } from '../achatscommun/hausse-an.js';

export const TEXTE_COLONNE_VIDE = 'Aucun fournisseur';
export const TEXTE_COLONNE_CACHEE = 'Cachés par le filtre Statut.';
export const RAISON_COLONNES_KANBAN = 'En vue Kanban, les cartes n’ont pas de colonnes à choisir : passe en « Liste ».';

/**
 * La carte d'un fournisseur dans une colonne. `articles` : ceux de son statut ({ id, inactivite }). Rend { nombre, total (null : aucun calculable), sansCalcul, raisons,
 * contacteLe (En négociation : le dernier contact, ou null), relancer: true | false | null (date illisible ; undefined hors À négocier et En négociation) }.
 */
export function carteKanban(statut, articles, details) {
  const carte = { nombre: articles.length, ...sommeHausse(articles.map((x) => ({ statut, id: x.id })), details) };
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
