// Module Achats (commun) : les STATUTS de négociation par fournisseur (A15, 07/12/2026). UN SEUL calcul pour la colonne « Négociations » de la liste des fournisseurs, son filtre,
// son export et le chiffre « Négociations » du menu (les fournisseurs montrés par le filtre) : jamais deux règles. Lecture seule, aucun calcul nouveau en base.
// Statut d'un article (la règle de la colonne « État », etat-articles.js) : une négociation ouverte (« À négocier », « En négociation ») l'emporte ; sinon « À décider » (la règle
// aTraiter de Prix et hausses, Poids € A) ; sinon « Terminé » s'il a eu une négociation (accord, refusée, remplacée). « Hausse acceptée » n'est pas un statut.
// Une source en échec ou coupée = null : l'écran dit « – ⓘ », jamais un nombre partiel.
import { aTraiter } from './a-decider.js';
import { jourParis } from './qui-quand.js';
import { negociationOuverte } from './etat-articles.js';
import { lignesEcran, negociationDe, jourSeul } from './negociations-lignes.js';
import { inactiviteNegociation, plusAncienneInactivite } from './negociations.js';
import { VUE_NEGOCIATIONS, VUE_NEGOCIATIONS_ETATS, vueAbsente } from './negociations-donnees.js';
import { VUE_HAUSSES, COLONNES_HAUSSES, enEtatHausse } from './hausses-etat-lecture.js';

export const STATUTS_FOURNISSEUR = Object.freeze(['a_decider', 'a_negocier', 'en_negociation', 'termine']);
/** Les trois statuts « en cours » : ce que compte le chiffre jaune du menu « Négociations » (« Terminé » n'y est jamais compté). */
export const STATUTS_EN_COURS = Object.freeze(['a_decider', 'a_negocier', 'en_negociation']);
/** N4 (11/12/2026, dessin validé) : l'entrée de menu « Négociations » arrive avec les QUATRE cases cochées, « Terminé » comprise (le filtre Statut permet de la cacher). */
export const STATUTS_VUE_NEGOCIATIONS = STATUTS_FOURNISSEUR;
export const LIBELLES_STATUT = Object.freeze({ a_decider: 'À décider', a_negocier: 'À négocier', en_negociation: 'En négociation', termine: 'Terminé' });

/** N4 : le nom et la référence d'un article (la recherche de la liste trouve un fournisseur par eux) ; `fermeLe` : le jour où sa dernière négociation s'est fermée (le résultat noté, sinon la fin). */
const nomsArticle = (l) => ({ designation: texte(l?.designation), reference: texte(l?.reference_fournisseur) });
const fermeLeDe = (lignes) => lignes.map((l) => (l.saisi_le ? jourParis(l.saisi_le) : '') || (l.fin_le ? jourParis(l.fin_le) : '') || (l.decision_archivee_le ? jourParis(l.decision_archivee_le) : '')).filter(Boolean).sort().at(-1) ?? null;

/**
 * N4 (D15) : UNE seule carte par fournisseur, dans la colonne de l'étape la plus avancée encore ouverte : « En négociation » (au moins un article contacté et pas fermé), sinon « À négocier »,
 * sinon « À décider », sinon « Terminé ». Les autres statuts s'écrivent en pastilles sur la carte. Rend null pour un fournisseur sans aucun article.
 */
export function colonneKanban(ligne) {
  const s = ligne?.statuts;
  return ['en_negociation', 'a_negocier', 'a_decider', 'termine'].find((x) => (s?.[x]?.length ?? 0) > 0) ?? null;
}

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
    // Jamais un nombre partiel : un article dont le fournisseur est introuvable rend tout le calcul illisible (« – ⓘ »).
    if (!fournisseur) throw new Error('Fournisseur introuvable pour un article');
    if (!resultat.has(fournisseur)) resultat.set(fournisseur, { statuts: parStatutVide(), nombre: 0, inactivite: null });
    resultat.get(fournisseur).statuts[statut].push(article);
  };
  for (const id of new Set([...parArticle.keys(), ...[...aDecider].map(String)])) {
    const lignes = parArticle.get(id) ?? [];
    const neg = negociationDe(lignes, id);
    if (negociationOuverte(neg)) {
      const inactivite = journal === null ? null : inactiviteNegociation({ decideLe: neg.depuis ?? neg.decide_le, evenements: evenements.get(String(neg.decision_id)) ?? [] }, maintenant);
      ajouter(neg.fournisseur_id, neg.etat_discussion === 'en_discussion' ? 'en_negociation' : 'a_negocier', { id, inactivite, ...nomsArticle(neg) });
    } else if (aDecider.has(id)) ajouter(texte(fournisseurDe.get(id)), 'a_decider', { id, inactivite: null });
    else if (lignes.length) ajouter((neg ?? lignes[0]).fournisseur_id, 'termine', { id, inactivite: null, fermeLe: fermeLeDe(lignes), ...nomsArticle(neg ?? lignes[0]) });
  }
  for (const f of resultat.values()) {
    const ouverts = [...f.statuts.a_negocier, ...f.statuts.en_negociation];
    f.nombre = ouverts.length;
    f.inactivite = plusAncienneInactivite(ouverts.map((a) => a.inactivite));
    f.fermeLe = [...f.statuts.termine].map((a) => a.fermeLe).filter(Boolean).sort().at(-1) ?? null;
    f.colonne = colonneKanban(f);
  }
  return resultat;
}

/** Le nombre d'articles d'un fournisseur (`ligne` de la Map, ou rien) dans les statuts donnés. */
export const articlesAuxStatuts = (ligne, statuts) => (statuts ?? []).reduce((n, s) => n + (ligne?.statuts?.[s]?.length ?? 0), 0);

/** Le chiffre du menu : les fournisseurs qui ont au moins un article dans un des statuts « en cours ». null (non lu) reste null. */
export const nombreFournisseursEnCours = (map) => (map instanceof Map ? [...map.values()].filter((l) => articlesAuxStatuts(l, STATUTS_EN_COURS) > 0).length : null);

/**
 * PERF1 · P2 (16/12/2026) : LE chiffre « Négociations » du menu, commun à l'écran et au serveur (action `compteurs_menu` de la porte, functions/src/base/compteurs-menu.js, copie
 * faite par scripts/preparer-fonctions.js) : mêmes lectures (lireStatutsFournisseurs, sans le journal) et même règle (nombreFournisseursEnCours). `client` obligatoire (le serveur
 * n'a pas la couche d'accès du navigateur) ; `consommateur` : la lecture partagée de l'écran (jamais côté serveur). Source illisible : null (jamais un nombre partiel).
 */
export async function compterFournisseursEnCours(client, maintenant = new Date(), { consommateur = null } = {}) {
  return nombreFournisseursEnCours(await lireStatutsFournisseurs(client, maintenant, { sansJournal: true, consommateur }));
}

/** Les filtres « in » partent par lots : une liste trop longue ferait une adresse refusée. */
export const TAILLE_LOT = 100;
export async function lireParLots(c, vue, colonne, valeurs, options) {
  const lots = [];
  for (let i = 0; i < valeurs.length; i += TAILLE_LOT) lots.push(valeurs.slice(i, i + TAILLE_LOT));
  return (await Promise.all(lots.map((lot) => lireTout(c, vue, { ...options, filtres: [[colonne, 'in', lot]] })))).flat();
}

/**
 * Lecture partagée quelques secondes entre le menu, la liste et le recomptage : ouvrir la liste depuis le menu ne lit pas la base deux fois.
 * « menu » et « liste » prennent chacun une lecture une seule fois (un retour sur la liste relit pour de vrai) ; « recompte » (après un geste) lit toujours du neuf,
 * sauf deux recomptages lancés ensemble. Un échec n'est jamais gardé. `maintenant` se remplace dans les tests.
 */
export const GARDE_PARTAGE = 5000;
const ENSEMBLE = 100;
let partage = null;
export function oublierStatutsPartages() { partage = null; }
export function lireBasePartagee(consommateur, lire, maintenant = Date.now) {
  const t = maintenant();
  const reprise = partage && (consommateur === 'recompte' ? partage.parRecompte && t - partage.debut < ENSEMBLE : !partage.pris.has(consommateur) && (partage.fin === 0 || t - partage.fin < GARDE_PARTAGE));
  if (reprise) { partage.pris.add(consommateur); return partage.p; }
  const entree = { p: null, debut: t, fin: 0, parRecompte: consommateur === 'recompte', pris: new Set([consommateur]) };
  entree.p = Promise.resolve().then(lire);
  partage = entree;
  entree.p.then(() => { entree.fin = maintenant(); }, () => { if (partage === entree) partage = null; });
  return entree.p;
}

/** Une lecture entière, ou une erreur (coupée comprise). */
export async function lireTout(c, vue, options) {
  const r = await c.lire(vue, options);
  if (!r || r.tronque) throw new Error(`Lecture de ${vue} incomplète`);
  return r.lignes ?? [];
}

/** Les douze colonnes d'état lues pour les statuts (les mêmes dans v_negociations_etats et dans v_negociations). */
const COLONNES_ETATS = Object.freeze(['decision_id', 'article_fournisseur_id', 'fournisseur_id', 'etat', 'depuis', 'decide_le', 'decision_archivee_le', 'terminee_sans_resultat',
  'designation', 'reference_fournisseur', 'saisi_le', 'fin_le']);

/**
 * PERF1 · P3 (106) : la mémoire de l'absence de la vue légère, par BASE (clé `client.cleBase()`, comme noms-courts.js). Une fois la vue vue absente pour une base,
 * les lectures suivantes de la page vont droit à v_negociations (pas d'erreur 404 à chaque montage du menu). Client sans clé (tests) : pas de mémoire.
 * Elle se vide au rechargement de la page (après l'installation de 106, le gain arrive au rechargement suivant).
 */
const vueLegereAbsente = new Set();
const cleBaseDe = (client) => { try { return typeof client?.cleBase === 'function' ? client.cleBase() : null; } catch { return null; } };
/** Pour les tests : oublie les bases où la vue légère manquait. */
export function oublierVueLegereAbsente() { vueLegereAbsente.clear(); }

/**
 * Les négociations, pour les statuts : la vue légère v_negociations_etats (106), sinon (vue absente : 404, relation inconnue, lecture refusée) v_negociations, sans message.
 * Toute autre erreur (panne, lecture coupée) remonte : on ne double pas la charge d'une base en difficulté.
 */
export async function lireEtatsNegociations(c) {
  const options = { colonnes: [...COLONNES_ETATS], tri: ['decision_id'] };
  const cle = cleBaseDe(c);
  if (!(cle && vueLegereAbsente.has(cle))) {
    try {
      return await lireTout(c, VUE_NEGOCIATIONS_ETATS, options);
    } catch (e) {
      if (!vueAbsente(e)) throw e;
      if (cle) vueLegereAbsente.add(cle);
    }
  }
  return lireTout(c, VUE_NEGOCIATIONS, options);
}

/**
 * Les lectures : les négociations (tous les états : v_negociations_etats, sinon v_negociations) jointes à v_discussions, les « À décider » (v_hausses_a_traiter, ou les candidats
 * `aDeciderIds`), le fournisseur de ces articles (articles_fournisseur, jamais par le nom) et le journal (inactivité seulement). Rend la Map de `statutsParFournisseur`, ou null
 * si une source ne se lit pas. Ne lève jamais.
 * Sans `aDeciderIds` (poids A), v_hausses_etat n'est PAS relue (PERF1 · P3) : la colonne « a_traiter » vient d'être lue dans v_hausses_a_traiter, et une négociation ouverte
 * l'emporte déjà dans `statutsParFournisseur` (avant « À décider »). Avec `aDeciderIds` (Kanban, poids autre que A), v_hausses_etat est lue par lots comme avant.
 * `aDeciderIds` ne se combine jamais avec `consommateur` (la lecture partagée est celle du poids A, celle du menu).
 * Base sans la migration 052 (v_discussions absente) : les états se déduisent exactement des négociations.
 */
export async function lireStatutsFournisseurs(client = null, maintenant = new Date(), { sansJournal = false, consommateur = null, aDeciderIds = null, negociationsLues = null } = {}) {
  try {
    let c = client;
    if (!c) { const a = await import('../../os/acces-base.js'); await a.connexionPrete(); c = a.clientBase(); }
    const journal = async () => {
      if (sansJournal) return null; // le chiffre du menu compte des fournisseurs : l'inactivité ne lui sert pas
      try { return await lireTout(c, 'v_journal_negociation', { colonnes: ['id', 'decision_id', 'type', 'ecrit_le'], filtres: [['type', 'in', ['contact', 'suivi', 'contact_annule']]], tri: ['id'] }); } catch (e) {
        if (!vueAbsente(e)) console.warn('Fournisseurs : historique des négociations indisponible', e?.code ?? e?.message);
        return null;
      }
    };
    const lireBase = async () => {
      const discussions = async () => {
        try {
          return { lignes: await lireTout(c, 'v_discussions', { colonnes: ['decision_id', 'article_fournisseur_id', 'etat', 'decision_archivee_le'], tri: ['decision_id'] }), lecture: 'ok' };
        } catch (e) {
          if (vueAbsente(e)) return { lignes: [], lecture: 'absente' };
          throw e;
        }
      };
      const [negos, disc, aVoir] = await Promise.all([
        // `negociationsLues` : la fiche d'UN fournisseur a déjà lu ses négociations (seule sa ligne est alors juste).
        negociationsLues ?? lireEtatsNegociations(c),
        discussions(),
        // `aDeciderIds` (Kanban, « Poids € » autre que A) : les candidats choisis à la place de v_hausses_a_traiter, qui ne rend que le poids A.
        aDeciderIds ? aDeciderIds.map((id) => ({ article_fournisseur_id: id })) : lireTout(c, 'v_hausses_a_traiter', { colonnes: ['article_fournisseur_id'], tri: ['article_fournisseur_id'] }),
      ]);
      const negociations = lignesEcran(negos, disc.lignes, disc.lecture);
      const ids = [...new Set(aVoir.map((x) => texte(x.article_fournisseur_id)).filter(Boolean))];
      let aDecider = new Set();
      let fournisseurDe = new Map();
      if (ids.length) {
        // Sans `aDeciderIds` : pas de relecture de v_hausses_etat (voir plus haut) ; la règle reste celle de aTraiter, sans état de hausse.
        const hausses = aDeciderIds
          ? (await lireParLots(c, VUE_HAUSSES, 'article_fournisseur_id', ids, { colonnes: [...COLONNES_HAUSSES], tri: ['article_fournisseur_id'] })).map(enEtatHausse)
          : [];
        aDecider = aTraiter(new Set(ids), hausses, negociations);
        if (aDecider.size) {
          const articles = await lireParLots(c, 'articles_fournisseur', 'id', [...aDecider], { colonnes: ['id', 'fournisseur_id'], tri: ['id'] });
          fournisseurDe = new Map(articles.map((a) => [String(a.id), texte(a.fournisseur_id)]));
        }
      }
      return { negociations, aDecider, fournisseurDe };
    };
    const [base, evenements] = await Promise.all([consommateur ? lireBasePartagee(consommateur, lireBase) : lireBase(), journal()]);
    return statutsParFournisseur({ ...base, journal: evenements }, maintenant);
  } catch (e) {
    console.warn('Fournisseurs : négociations indisponibles', e?.code ?? e?.message);
    return null;
  }
}
