// Code partagé des modules Achats (machine à calculer les hausses, étapes 5 et 6) : la colonne « Avoir envisageable » des LISTES (Fournisseurs, Articles) : la somme des carnets des négociations
// ouvertes, le MÊME chiffre que l'écran de négociation et que le message (totauxEnCours). AUCUN calcul ici : les montants viennent de la base (v_carnets_negociations, migration 137).
// Une donnée manquante est dite (« – » suivi du ⓘ) : base sans la migration, panne, négociation ouverte avant le nouveau calcul.
import { h, valeurManquante } from '../../os/ui.js';
import { VUE_CARNETS_NEGOCIATIONS } from './negociation-carnets-donnees.js';
import { totauxEnCours } from './negociation-carnets-ecran.js';
import { TEXTES_AVOIR, texteSansCalcul } from './negociation-fournisseur-avoir.js';
import { vueAbsente } from './negociations-donnees.js';
import { MOTS_COUT_HAUSSES } from './cout-hausses-mots.js';

export { texteSansCalcul };
export const COLONNES_AVOIRS_LISTE = Object.freeze(['decision_id', 'article_fournisseur_id', 'carnet_id', 'etat', 'date_reference', 'unite_normalisee', 'reference_date', 'total_euros', 'nb_hors_unite']);

/** Les carnets de TOUTES les négociations ouvertes, en une seule lecture : { lecture: 'ok' | 'absente' | 'panne', parDecision (Map), parArticle (Map article → [décisions]), lignes (Map vide) }. Ne lève jamais. */
export async function lireAvoirsListe(client = null) {
  const vide = (lecture) => ({ lecture, parDecision: new Map(), parArticle: new Map(), lignes: new Map() });
  try {
    let c = client;
    if (!c) { const a = await import('../../os/acces-base.js'); await a.connexionPrete(); c = a.clientBase(); }
    const r = await c.lire(VUE_CARNETS_NEGOCIATIONS, { colonnes: [...COLONNES_AVOIRS_LISTE], filtres: [['date_arret', 'is', null]], tri: ['decision_id'] });
    if (!r || r.tronque) throw new Error('Lecture des avoirs incomplète');
    const lus = vide('ok');
    for (const l of r.lignes ?? []) {
      lus.parDecision.set(String(l.decision_id), l);
      const article = String(l.article_fournisseur_id);
      lus.parArticle.set(article, [...(lus.parArticle.get(article) ?? []), String(l.decision_id)]);
    }
    return lus;
  } catch (e) {
    if (vueAbsente(e)) return vide('absente');
    console.warn('Négociations : avoirs envisageables illisibles', e?.code ?? e?.message);
    return vide('panne');
  }
}

/** Les décisions ouvertes de ces articles ; un article que la lecture ne connaît pas garde sa place (« article:… », sans montant). */
export const decisionsDesArticles = (ids, avoirs) => ids.flatMap((id) => avoirs?.parArticle?.get(String(id)) ?? [`article:${id}`]);

/**
 * La case d'une ligne de liste : { total (null sans rien de calculable), texte, nbSans, pourquoi }. `ids` : les articles de la ligne dont la négociation est « À négocier » ou
 * « En négociation » ; sans aucun, `sansOuverte` dit pourquoi. Comme dans le message, un article sans avoir à demander n'enlève rien aux autres.
 */
export function avoirDeListe(ids, avoirs, sansOuverte) {
  if (!ids.length) return { total: null, texte: null, nbSans: 0, pourquoi: sansOuverte };
  const decisions = decisionsDesArticles(ids, avoirs);
  const m = totauxEnCours(avoirs, decisions).montant;
  // Une négociation que la lecture ne connaît pas (décision prise depuis) : « actualise la page », pas « ouverte avant le nouveau calcul ».
  const inconnu = avoirs?.lecture === 'ok' && decisions.every((d) => !avoirs.parDecision.has(d));
  return { total: m.valeur, texte: m.texte, nbSans: m.valeur === null ? 0 : m.sans, pourquoi: inconnu ? TEXTES_AVOIR.nonLu : m.raison ?? MOTS_COUT_HAUSSES.lecture_impossible };
}

/** Le contenu de la case : le montant (et le nombre d'articles sans calcul), ou « – ⓘ » avec sa raison. */
export function celluleAvoirListe(a) {
  if (a.total === null) return valeurManquante(a.pourquoi, TEXTES_AVOIR.libelle);
  return [h('span', { dataset: { role: 'avoir-montant' } }, a.texte),
    a.nbSans ? h('span', { class: 'aide sn-detail', dataset: { role: 'avoir-sans-calcul' } }, texteSansCalcul(a.nbSans)) : null];
}
