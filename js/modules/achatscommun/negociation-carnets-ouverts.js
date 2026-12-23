// Code partagé des modules Achats (machine à calculer les hausses) : les carnets de TOUTES les négociations ouvertes, pour « Coût de la hausse récente » dans les listes et sur les cartes.
// AUCUN calcul ici : les montants viennent de la base (v_carnets_negociations, migration 137). Ce n'est PAS la source de la colonne « Avoir envisageable » (v_avoirs_envisageables,
// negociation-fournisseur-avoir.js) : les deux règles de calcul diffèrent.
import { VUE_CARNETS_NEGOCIATIONS } from './negociation-carnets-donnees.js';
import { vueAbsente } from './negociations-donnees.js';

export const COLONNES_CARNETS_OUVERTS = Object.freeze(['decision_id', 'article_fournisseur_id', 'carnet_id', 'etat', 'date_reference', 'unite_normalisee', 'reference_date', 'total_euros', 'nb_hors_unite']);

/** Une seule lecture : { lecture: 'ok' | 'absente' | 'panne', parDecision (Map), parArticle (Map article → [décisions]), lignes (Map vide) }. Ne lève jamais. */
export async function lireCarnetsOuverts(client = null) {
  const vide = (lecture) => ({ lecture, parDecision: new Map(), parArticle: new Map(), lignes: new Map() });
  try {
    let c = client;
    if (!c) { const a = await import('../../os/acces-base.js'); await a.connexionPrete(); c = a.clientBase(); }
    const r = await c.lire(VUE_CARNETS_NEGOCIATIONS, { colonnes: [...COLONNES_CARNETS_OUVERTS], filtres: [['date_arret', 'is', null]], tri: ['decision_id'] });
    if (!r || r.tronque) throw new Error('Lecture des carnets incomplète');
    const lus = vide('ok');
    for (const l of r.lignes ?? []) {
      lus.parDecision.set(String(l.decision_id), l);
      const article = String(l.article_fournisseur_id);
      lus.parArticle.set(article, [...(lus.parArticle.get(article) ?? []), String(l.decision_id)]);
    }
    return lus;
  } catch (e) {
    if (vueAbsente(e)) return vide('absente');
    console.warn('Négociations : carnets illisibles', e?.code ?? e?.message);
    return vide('panne');
  }
}

/** Les décisions ouvertes de ces articles ; un article que la lecture ne connaît pas garde sa place (« article:… », sans montant). */
export const decisionsDesArticles = (ids, carnets) => ids.flatMap((id) => carnets?.parArticle?.get(String(id)) ?? [`article:${id}`]);
