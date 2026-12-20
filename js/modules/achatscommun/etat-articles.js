// Module Achats (commun) : la règle d'état d'un article dans Prix et hausses (colonne « État », retouche R2 du 03/12/2026). LOGIQUE PURE, DÉPLACÉE telle quelle de tableauachats/etat-articles.js
// (PR « pastilles par fournisseur », 06/12/2026) pour que la fiche de l'article (module achatsarticles) montre la même pastille sans importer tableauachats : une seule règle, écrite ici.
// Une seule règle d'état par article, celle des cartes et des pastilles-filtres (v_hausses_etat pour la décision, v_negociations jointe à v_discussions pour la négociation) :
// rien n'est recalculé autrement. Les mots et les couleurs sont ceux de la table des négociations (LIBELLES_ETAT_DISCUSSION, mêmes classes de pastille).
import { LIBELLES_ETAT_DISCUSSION } from './negociations.js';
import { negociationDe } from './negociations-lignes.js';

/** Du plus urgent au moins urgent (décision du propriétaire du 03/12/2026) : le rang sert à choisir l'état d'une ligne de plusieurs articles ET au tri de la colonne. */
export const ORDRE_ETATS = Object.freeze(['a_traiter', 'a_negocier', 'en_discussion', 'refusee', 'accord', 'accepte']);
/** Les mots (courts ; jamais la couleur seule). « Terminé » sert aux deux fins (accord, refusee). */
export const MOTS_ETATS = Object.freeze({
  a_traiter: 'À décider', accepte: 'Hausse acceptée',
  a_negocier: LIBELLES_ETAT_DISCUSSION.a_negocier, en_discussion: LIBELLES_ETAT_DISCUSSION.en_discussion, accord: LIBELLES_ETAT_DISCUSSION.accord, refusee: LIBELLES_ETAT_DISCUSSION.refusee,
});
/** Les couleurs : celles de la table (À négocier orange, En négociation bleu, « Terminé » une seule couleur, verte) ; « À décider » neutre ; « Hausse acceptée » n'est pas un statut (mention en texte neutre, pastille-etat.js). */
export const CLASSES_ETATS = Object.freeze({
  a_traiter: 'ta-etat-neutre', accepte: 'ta-etat-neutre', a_negocier: 'ta-hausse-negocier', en_discussion: 'ct-pastille-discussion', accord: 'ta-hausse-acceptee', refusee: 'ta-hausse-acceptee',
});
const ETATS_NEGOCIATION_VISIBLES = Object.freeze(['a_negocier', 'en_discussion', 'accord', 'refusee']);
export const TITRE_COLONNE_ETAT = 'État';
/** Le ⓘ de la colonne « État » (règle d'état, migration 065). */
export const INFO_COLONNE_ETAT = `Un article ne revient « ${MOTS_ETATS.a_traiter} » que s'il est en hausse sur la période.`;

/** Négociation OUVERTE : « À négocier » ou « En discussion » (aucun résultat en cours, décision pas remplacée). `neg` : negociationDe, ou rien. */
export const negociationOuverte = (neg) => Boolean(neg) && !neg.terminee_sans_resultat && (neg.etat_discussion === 'a_negocier' || neg.etat_discussion === 'en_discussion');

/**
 * L'état d'UN article. `hausse` : sa ligne de v_hausses_etat (ou rien) ; `neg` : sa négociation en cours (negociationDe), ou rien.
 *  0. une négociation OUVERTE : son état, JAMAIS « À décider », même si le prix a remonté (décision du 06/12/2026) : le même résultat avec la vue d'avant 065 et celle de 065 ;
 *  1. en hausse et à décider (aucune décision à jour) : « À décider » ;
 *  2. une négociation terminée lisible (Accord obtenu, Refusée) : son état, même si l'article n'est plus en hausse (la carte garde alors sa pastille de résultat) ;
 *  3. une décision : « Hausse acceptée » (article en hausse) ou « À négocier » (en hausse ou non, 060) (base sans la migration 052 : pas de négociation lue, la décision de la carte suffit) ;
 *  4. sinon rien (pas de hausse, pas de décision : case vide, ce n'est pas une donnée manquante).
 */
export function etatArticle(hausse, neg) {
  if (negociationOuverte(neg)) return neg.etat_discussion;
  if (hausse?.en_hausse === true && hausse.a_traiter === true) return 'a_traiter';
  if (neg && !neg.terminee_sans_resultat && ETATS_NEGOCIATION_VISIBLES.includes(neg.etat_discussion)) return neg.etat_discussion;
  if (hausse?.en_hausse === true && hausse.a_traiter === false && hausse.decision === 'acceptee') return 'accepte';
  // 060 : « À négocier » se décide aussi sur un article qui n'est pas en hausse (même règle que la pastille de la carte).
  if (hausse?.a_traiter === false && hausse.decision === 'a_negocier') return 'a_negocier';
  return null;
}

/** « 2 à décider · 1 à négocier » : les comptes par état, du plus urgent au moins urgent, en minuscules. */
export function detailEtats(comptes, mots = MOTS_ETATS, motPluriel = 'terminés') {
  const parMot = new Map(); // deux états au même mot se comptent ensemble
  for (const e of ORDRE_ETATS) if (comptes[e] > 0) parMot.set(mots[e], (parMot.get(mots[e]) ?? 0) + comptes[e]);
  return [...parMot].map(([mot, n]) => `${n} ${n > 1 && mot === mots.accord ? motPluriel : `${mot.charAt(0).toLowerCase()}${mot.slice(1)}`}`).join(' · ');
}

/**
 * L'état d'une ligne de la liste (un article ou un groupe d'articles). `ids` : les articles de la ligne.
 * Rend null (case vide) si aucun n'a d'état ; sinon { cle, rang, libelle, classe, plus, bulle, comptes } : tous dans le même état = ce mot ; sinon le plus urgent suivi de « +N »
 * (N = articles ayant un état AUTRE que celui-là ; ceux sans état ne comptent pas) et une bulle qui détaille.
 */
export function etatsDesArticles(ids, hausses, negociations) {
  const parArticle = new Map((hausses ?? []).map((x) => [x.article_fournisseur_id, x]));
  const etats = new Map();
  for (const id of ids ?? []) {
    const e = etatArticle(parArticle.get(id) ?? null, negociationDe(negociations ?? [], id, parArticle.get(id)?.decision_id ?? null));
    if (e) etats.set(id, e);
  }
  return etats;
}
export function etatLigne(ids, hausses, negociations, { mots = MOTS_ETATS, classes = CLASSES_ETATS, motPluriel = 'terminés' } = {}) {
  const comptes = {};
  let total = 0;
  for (const e of etatsDesArticles(ids, hausses, negociations).values()) { comptes[e] = (comptes[e] ?? 0) + 1; total += 1; }
  if (!total) return null;
  const cle = ORDRE_ETATS.find((e) => comptes[e] > 0);
  const plus = total - ORDRE_ETATS.filter((e) => mots[e] === mots[cle]).reduce((n, e) => n + (comptes[e] ?? 0), 0);
  return { cle, rang: ORDRE_ETATS.indexOf(cle), libelle: `${mots[cle]}${plus ? ` +${plus}` : ''}`, classe: classes[cle], plus, bulle: plus ? detailEtats(comptes, mots, motPluriel) : '', comptes };
}
