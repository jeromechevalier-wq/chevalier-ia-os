// Module Achats (commun) : la règle « À décider ». DÉPLACÉE telle quelle de tableauachats/hausses-logique.js (A15, 07/12/2026) : Prix et hausses et la liste des fournisseurs la partagent.
import { negociationOuverte } from './etat-articles.js';
import { negociationDe } from './negociations-lignes.js';

/**
 * Plan C8 (dessin validé, point 1) : « À décider » (pastille de la barre) : les articles de v_hausses_a_traiter (en hausse, sans décision à jour, Poids € A : le MÊME
 * nombre que le compteur du menu), moins ceux décidés depuis la lecture (leur ligne de v_hausses_etat n'est plus « à décider »). `ids` : null si la vue est illisible.
 * `hausses` vide (statuts des fournisseurs au poids A, PERF1 · P3 : v_hausses_etat n'y est plus relue) : tous les `ids` ; une négociation ouverte y l'emporte déjà sur « À décider ».
 */
export function aTraiter(ids, hausses, negociations = null) {
  if (!ids) return new Set();
  const etats = new Map((hausses ?? []).map((x) => [x.article_fournisseur_id, x]));
  const ouverte = (id) => etats.get(id)?.decision === 'a_negocier' && negociationOuverte(negociationDe(negociations ?? [], id, etats.get(id).decision_id ?? null));
  return new Set([...ids].filter((id) => etats.get(id)?.a_traiter !== false && !ouverte(id)));
}
