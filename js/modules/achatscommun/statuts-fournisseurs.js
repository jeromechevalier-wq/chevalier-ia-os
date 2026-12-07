// Module Achats (commun) : les STATUTS de négociation par fournisseur (A15, 07/12/2026). UN SEUL calcul pour la colonne « Négociations » de la liste des fournisseurs, son filtre,
// son export et le chiffre « Négociations » du menu (les fournisseurs montrés par le filtre) : jamais deux règles. Lecture seule, aucun calcul nouveau en base.
// Statut d'un article (la règle de la colonne « État », etat-articles.js) : une négociation ouverte (« À négocier », « En négociation ») l'emporte ; sinon « À décider » (la règle
// aTraiter de Prix et hausses, Poids € A) ; sinon « Terminé » s'il a eu une négociation (accord, refusée, remplacée). « Prix accepté » n'est pas un statut.
// Une source en échec ou coupée = null : l'écran dit « – ⓘ », jamais un nombre partiel.
import { aTraiter } from './a-decider.js';
import { negociationOuverte } from './etat-articles.js';
import { lignesEcran, negociationDe } from './negociations-lignes.js';
import { inactiviteNegociation, plusAncienneInactivite } from './negociations.js';
import { VUE_NEGOCIATIONS, vueAbsente } from './negociations-donnees.js';
import { VUE_HAUSSES, COLONNES_HAUSSES, enEtatHausse } from './hausses-etat-lecture.js';

export const STATUTS_FOURNISSEUR = Object.freeze(['a_decider', 'a_negocier', 'en_negociation', 'termine']);
/** Les trois cases cochées par l'entrée de menu « Négociations » (« Terminé » est proposé décoché). */
export const STATUTS_EN_COURS = Object.freeze(['a_decider', 'a_negocier', 'en_negociation']);
export const LIBELLES_STATUT = Object.freeze({ a_decider: 'À décider', a_negocier: 'À négocier', en_negociation: 'En négociation', termine: 'Terminé' });

const parStatutVide = () => ({ a_decider: [], a_negocier: [], en_negociation: [], termine: [] });
const texte = (v) => (v === null || v === undefined || String(v) === '' ? null : String(v));

/**
 * Logique pure. `negociations` : lignes jointes (lignesEcran) ; `aDecider` : Set des articles à décider ; `fournisseurDe` : Map article → fournisseur pour ces articles ;
 * `journal` : les contacts et notes { decision_id, type, ecrit_le } ou null (illisible).
 * Rend Map identifiant du fournisseur → { statuts: { a_decider: [{ id, inactivite }], … }, nombre (à négocier + en négociation), inactivite (la plus ancienne, ou null) }.
 */
export function statutsParFournisseur({ negociations = [], aDecider = new Set(), fournisseurDe = new Map(), journal = null } = {}, maintenant = new Date()) {
  const evenements = new Map();
  for (const e of journal ?? []) {
    const id = String(e?.decision_id);
    if (!evenements.has(id)) evenements.set(id, []);
    evenements.get(id).push(e);
  }
  const parArticle = new Map();
  for (const l of negociations) {
    if (!l?.article_fournisseur_id) continue;
    if (!parArticle.has(l.article_fournisseur_id)) parArticle.set(l.article_fournisseur_id, []);
    parArticle.get(l.article_fournisseur_id).push(l);
  }
  const resultat = new Map();
  const ajouter = (fournisseur, statut, article) => {
    if (!fournisseur) return;
    if (!resultat.has(fournisseur)) resultat.set(fournisseur, { statuts: parStatutVide(), nombre: 0, inactivite: null });
    resultat.get(fournisseur).statuts[statut].push(article);
  };
  for (const id of new Set([...parArticle.keys(), ...[...aDecider].map(String)])) {
    const lignes = parArticle.get(id) ?? [];
    const neg = negociationDe(lignes, id);
    if (negociationOuverte(neg)) {
      const inactivite = journal === null ? null : inactiviteNegociation({ decideLe: neg.depuis ?? neg.decide_le, evenements: evenements.get(String(neg.decision_id)) ?? [] }, maintenant);
      ajouter(neg.fournisseur_id, neg.etat_discussion === 'en_discussion' ? 'en_negociation' : 'a_negocier', { id, inactivite });
    } else if (aDecider.has(id)) ajouter(texte(fournisseurDe.get(id)), 'a_decider', { id, inactivite: null });
    else if (lignes.length) ajouter((neg ?? lignes[0]).fournisseur_id, 'termine', { id, inactivite: null });
  }
  for (const f of resultat.values()) {
    const ouverts = [...f.statuts.a_negocier, ...f.statuts.en_negociation];
    f.nombre = ouverts.length;
    f.inactivite = plusAncienneInactivite(ouverts.map((a) => a.inactivite));
  }
  return resultat;
}

/** Le nombre d'articles d'un fournisseur (`ligne` de la Map, ou rien) dans les statuts donnés. */
export const articlesAuxStatuts = (ligne, statuts) => (statuts ?? []).reduce((n, s) => n + (ligne?.statuts?.[s]?.length ?? 0), 0);

/** Le chiffre du menu : les fournisseurs qui ont au moins un article dans un des statuts « en cours ». null (non lu) reste null. */
export const nombreFournisseursEnCours = (map) => (map instanceof Map ? [...map.values()].filter((l) => articlesAuxStatuts(l, STATUTS_EN_COURS) > 0).length : null);

/** Une lecture entière, ou une erreur (coupée comprise). */
async function lireTout(c, vue, options) {
  const r = await c.lire(vue, options);
  if (!r || r.tronque) throw new Error(`Lecture de ${vue} incomplète`);
  return r.lignes ?? [];
}

/**
 * Les lectures : v_negociations (tous les états) jointe à v_discussions, v_hausses_a_traiter + v_hausses_etat (les « À décider »), le fournisseur de ces articles
 * (articles_fournisseur, jamais par le nom) et le journal (inactivité seulement). Rend la Map de `statutsParFournisseur`, ou null si une source ne se lit pas. Ne lève jamais.
 * Base sans la migration 052 (v_discussions absente) : les états se déduisent exactement de v_negociations.
 */
export async function lireStatutsFournisseurs(client = null, maintenant = new Date(), { sansJournal = false } = {}) {
  try {
    let c = client;
    if (!c) { const a = await import('../../os/acces-base.js'); await a.connexionPrete(); c = a.clientBase(); }
    const discussions = async () => {
      try {
        return { lignes: await lireTout(c, 'v_discussions', { colonnes: ['decision_id', 'article_fournisseur_id', 'etat', 'decision_archivee_le'], tri: ['decision_id'] }), lecture: 'ok' };
      } catch (e) {
        if (vueAbsente(e)) return { lignes: [], lecture: 'absente' };
        throw e;
      }
    };
    const journal = async () => {
      if (sansJournal) return null; // le chiffre du menu compte des fournisseurs : l'inactivité ne lui sert pas
      try { return await lireTout(c, 'v_journal_negociation', { colonnes: ['id', 'decision_id', 'type', 'ecrit_le'], filtres: [['type', 'in', ['contact', 'suivi']]], tri: ['id'] }); } catch (e) {
        if (!vueAbsente(e)) console.warn('Fournisseurs : historique des négociations indisponible', e?.code ?? e?.message);
        return null;
      }
    };
    const [negos, disc, evenements, aVoir] = await Promise.all([
      lireTout(c, VUE_NEGOCIATIONS, { colonnes: ['decision_id', 'article_fournisseur_id', 'fournisseur_id', 'etat', 'depuis', 'decide_le', 'decision_archivee_le', 'terminee_sans_resultat'], tri: ['decision_id'] }),
      discussions(),
      journal(),
      lireTout(c, 'v_hausses_a_traiter', { colonnes: ['article_fournisseur_id'], tri: ['article_fournisseur_id'] }),
    ]);
    const negociations = lignesEcran(negos, disc.lignes, disc.lecture);
    const ids = [...new Set(aVoir.map((x) => texte(x.article_fournisseur_id)).filter(Boolean))];
    let aDecider = new Set();
    let fournisseurDe = new Map();
    if (ids.length) {
      const hausses = (await lireTout(c, VUE_HAUSSES, { colonnes: [...COLONNES_HAUSSES], filtres: [['article_fournisseur_id', 'in', ids]], tri: ['article_fournisseur_id'] })).map(enEtatHausse);
      aDecider = aTraiter(new Set(ids), hausses, negociations);
      if (aDecider.size) {
        const articles = await lireTout(c, 'articles_fournisseur', { colonnes: ['id', 'fournisseur_id'], filtres: [['id', 'in', [...aDecider]]], tri: ['id'] });
        fournisseurDe = new Map(articles.map((a) => [String(a.id), texte(a.fournisseur_id)]));
      }
    }
    return statutsParFournisseur({ negociations, aDecider, fournisseurDe, journal: evenements }, maintenant);
  } catch (e) {
    console.warn('Fournisseurs : négociations indisponibles', e?.code ?? e?.message);
    return null;
  }
}
