// Kanban des négociations par fournisseur (07/12/2026, dessin validé ; N4 le 11/12/2026 : UNE carte par fournisseur) : les règles des cartes. Logique PURE (testée par node) : aucun écran, aucun réseau.
// Le coût des hausses d'une carte (étape 5 de la machine à calculer les hausses) est celui de la liste : kanban-ecran.js le reçoit tout fait.
import { plusAncienneInactivite } from '../achatscommun/negociations.js';
import { negociationDArticle } from '../achatscommun/hausse-an.js';

export const TEXTE_COLONNE_VIDE = 'Aucun fournisseur';
export const TEXTE_COLONNE_CACHEE = 'Cachés par le filtre Statut.';
export const RAISON_COLONNES_KANBAN = 'En vue Kanban, les cartes n’ont pas de colonnes à choisir : passe en « Liste ».';

/** Les autres statuts d'un fournisseur, écrits en pastilles sur sa carte (« Terminé » n'y est pas : ses articles fermés ne sont pas à faire). */
export const STATUTS_PASTILLES = Object.freeze(['a_decider', 'a_negocier', 'en_negociation']);

/**
 * N4 (D15) : la carte UNIQUE d'un fournisseur (`ligne` de la Map des statuts, `ligne.colonne` = sa colonne). Rend { statut, nombre (ses articles de sa colonne), autres: [{ statut, nombre }] (les pastilles « 1 à décider »), contacteLe (En négociation : le dernier contact, ou null),
 * relancer: true | false | null (date illisible ; undefined hors À négocier et En négociation), jours (le plus long silence), fermeLe (Terminé : le jour de fermeture, ou null) }.
 */
export function carteKanban(ligne, details) {
  const statut = ligne.colonne;
  const articles = ligne.statuts[statut];
  const carte = { statut, nombre: articles.length,
    autres: STATUTS_PASTILLES.filter((s) => s !== statut && ligne.statuts[s].length).map((s) => ({ statut: s, nombre: ligne.statuts[s].length })) };
  if (statut === 'a_negocier' || statut === 'en_negociation') {
    const i = plusAncienneInactivite([...ligne.statuts.a_negocier, ...ligne.statuts.en_negociation].map((a) => a.inactivite));
    carte.relancer = i ? i.aRelancer : null;
    carte.jours = i?.jours ?? null;
  }
  if (statut === 'en_negociation') {
    carte.contactIllisible = !details?.contacts; // journal illisible : jamais une date reprise d'ailleurs
    const dates = carte.contactIllisible ? [] : articles.map((a) => { const n = negociationDArticle(details.negos, a.id); return n ? details.contacts.get(String(n.decision_id)) : null; }).filter(Boolean).sort();
    carte.contacteLe = dates.at(-1) ?? null;
  }
  if (statut === 'termine') carte.fermeLe = ligne.fermeLe ?? null;
  return carte;
}

export const texteArticles = (n) => `${n} article${n > 1 ? 's' : ''}`;
