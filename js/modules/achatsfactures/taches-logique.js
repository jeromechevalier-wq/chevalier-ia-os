// 245 : la case « Tâche » de la fiche d'une facture (étape « Chantier », sous « Catégorie »). Logique PURE : ce que la case montre, quand elle est grisée et pourquoi.
// La tâche vient du logiciel de chantier relié ; elle est facultative, ne compte dans aucun pourcentage et n'est jamais proposée toute seule.

import { correspondSaisie } from '../crm/recherche-texte.js';

/** La clé d'un endroit, la même que celle des cases « Chantier » : `facture`, `bon:<numéro>`, `ligne:<identifiant>`. */
export const cleDeTache = (r) => (r.niveau === 'bon' ? `bon:${r.bon_numero}` : r.niveau === 'ligne' ? `ligne:${r.ligne_id}` : 'facture');

const nomLisible = (t) => String(t.nom ?? '').trim() || String(t.tache_ref);

/** Ce qui a été lu, rangé : { poses (endroit → réponse), parChantier (chantier → tâches présentes, par nom), sansLien (chantiers pas reliés) }. */
export function rangerTaches({ poses = [], taches = [], sansLien = [] } = {}) {
  const parChantier = new Map();
  for (const t of taches) {
    const cle = String(t.chantier_id);
    parChantier.set(cle, [...(parChantier.get(cle) ?? []), { ref: String(t.tache_ref), nom: nomLisible(t), finie: tacheFinie(t.statut_origine) }]);
  }
  for (const liste of parChantier.values()) liste.sort((a, b) => a.nom.localeCompare(b.nom, 'fr') || a.ref.localeCompare(b.ref));
  return { poses: new Map(poses.map((r) => [cleDeTache(r), r])), parChantier, sansLien: new Set(sansLien.map((r) => String(r.chantier_id))) };
}

/** Les chantiers dont il faut lire les tâches : ceux que la facture et ses lignes désignent, sans doublon, triés. */
export const clesDesTaches = (rangees) => [...new Set(rangees.map((r) => r?.chantier_id).filter(Boolean).map(String))].sort();

/**
 * Ce que la case montre à un endroit. `pose` : sa réponse « Tâche » ; `dessus` : l'état du bon ou de la facture (null : toute la facture) ; `chantierId` : le chantier de l'endroit.
 * { style : 'ici' (choisi ici), 'dessus' (repris), 'libre' (rien), ref, nom, chantierId, propre }. Une tâche ne se montre que sur SON chantier.
 */
export function etatTache(pose, dessus, chantierId) {
  const chantier = chantierId ? String(chantierId) : null;
  if (pose?.reponse === 'sans_tache') return { style: 'ici', ref: null, nom: null, chantierId: chantier, propre: true };
  if (pose?.reponse === 'tache' && chantier && String(pose.tache_chantier_id) === chantier) {
    return { style: 'ici', ref: String(pose.tache_ref), nom: pose.tache_nom ?? String(pose.tache_ref), chantierId: chantier, propre: true };
  }
  if (dessus?.ref && dessus.chantierId === chantier) return { style: 'dessus', ref: dessus.ref, nom: dessus.nom, chantierId: chantier, propre: false };
  return { style: 'libre', ref: null, nom: null, chantierId: chantier, propre: false };
}

/**
 * Pourquoi la case ne s'ouvre pas. `valeur` : { reponse, chantier_id } du « Chantier » de l'endroit. 'sans_case' : pas de case du tout (« Aucun chantier », ligne partagée) ;
 * 'stock' | 'choisir' | 'pas_relie' | 'aucune' : grisée ; null : ouverte. `retiree` : l'endroit garde une tâche qui n'est plus là-bas : elle reste affichée.
 */
export function griseTache(valeur, taches, { aValider = false, retiree = false } = {}) {
  if (valeur.reponse === 'aucun' || valeur.reponse === 'partage') return 'sans_case';
  if (valeur.reponse === 'stock') return 'stock';
  if (aValider || valeur.reponse !== 'chantier' || !valeur.chantier_id) return 'choisir';
  if (taches.sansLien.has(String(valeur.chantier_id))) return 'pas_relie';
  return taches.parChantier.get(String(valeur.chantier_id))?.length || retiree ? null : 'aucune';
}

const sansAccents = (s) => String(s ?? '').normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().trim();

/** Le statut reçu dit-il que la tâche est finie ? (mots courants ; « non terminée » ou « incomplet » : non) */
export function tacheFinie(statut) {
  const s = sansAccents(statut);
  if (!s || /\b(non|pas)[ -]|\bin ?complet/.test(s)) return false;
  return /\b(termine|fini|finie|finis|acheve|cloture|clos|done|complete|completed|finished)/.test(s);
}

export const tachesCherchees = (liste, saisie) => liste.filter((t) => correspondSaisie(saisie, [t.nom], { phrase: true }));
