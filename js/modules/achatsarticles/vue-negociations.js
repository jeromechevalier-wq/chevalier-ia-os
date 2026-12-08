// Écran « Articles » en page à vues (07/12/2026) : la vue « Articles » (toute la liste, comme avant) et la vue « Négociations » (les articles à décider, à négocier ou en négociation).
// LOGIQUE PURE, sans écran ni réseau (testée par node). La règle des statuts et de « Sans nouvelles depuis » n'est PAS ici : elle vient de achatscommun/statuts-fournisseurs.js
// (la même que la liste des fournisseurs et le chiffre du menu) ; ce fichier ne fait que la ranger par article.
import { STATUTS_FOURNISSEUR, STATUTS_EN_COURS, LIBELLES_STATUT } from '../achatscommun/statuts-fournisseurs.js';
import { BULLE_SANS_NOUVELLES_ILLISIBLE } from '../achatscommun/negociations.js';
import { libelleAchete } from '../achatscommun/periode.js';
import { TEXTES_AVOIR, avoirDeListe } from '../achatscommun/negociation-fournisseur-avoir.js';
import { hausseArticle } from '../achatscommun/hausse-an.js';
import { CRITERES_TRI_ARTICLES, trierArticles } from './logique.js';

export const TYPE_LISTE = 'article';
export const VUE_TOUS = 'tous';
export const VUE_NEGOCIATIONS_ARTICLES = 'negociations';
/** Les colonnes de la liste (toutes cochables dans chaque vue ; la première est fixe) : `id` = groupe de la fenêtre « Filtres », `tri` = critère de tri de l'en-tête. */
export const COLONNES_ARTICLES = [
  { id: 'article', libelle: 'Article fournisseur', tri: 'designation' }, { id: 'fournisseur', libelle: 'Fournisseur', tri: 'fournisseur' },
  { id: 'prix', libelle: 'Dernier prix HT', tri: 'prix', classe: 'col-montant' }, { id: 'achete', get libelle() { return libelleAchete(); }, tri: 'achete', classe: 'col-montant' },
  // « sur demande » : montrée d'elle-même seulement dans les vues qui la déclarent (« Articles » et les vues enregistrées depuis elle), même avec des colonnes mémorisées avant elle.
  { id: 'poids', libelle: 'Poids', tri: 'poids', surDemande: true },
  { id: 'surcout', libelle: 'Surcoût sur un an', tri: 'surcout', classe: 'col-montant' }, // lu après l'affichage de la liste (une lecture des cartes)
  { id: 'rapprochement', libelle: 'Rapprochement', tri: 'etat' },
  { id: 'negociation', libelle: 'État', tri: 'statut' },
  { id: 'nouvelles', libelle: 'Sans nouvelles depuis', tri: 'nouvelles' },
  { id: 'hausse', libelle: 'Hausse sur un an', tri: 'hausse', classe: 'col-montant', surDemande: true }, // le même calcul que les cartes du Kanban
  { id: 'avoir', libelle: 'Avoir envisageable', tri: 'avoir', classe: 'col-montant', surDemande: true }, // lu dans la base (066) seulement quand la colonne, le tri ou l'export en ont besoin
];
export const VUES_ARTICLES = Object.freeze([
  Object.freeze({ id: VUE_TOUS, nom: 'Articles', colonnes: Object.freeze(['article', 'fournisseur', 'prix', 'achete', 'poids', 'surcout', 'rapprochement']) }),
  Object.freeze({ id: VUE_NEGOCIATIONS_ARTICLES, nom: 'Négociations', colonnes: Object.freeze(['article', 'fournisseur', 'prix', 'negociation', 'nouvelles', 'hausse']) }),
]);
export const vueArticles = (id) => VUES_ARTICLES.find((v) => v.id === id) ?? VUES_ARTICLES[0];
export const TEXTE_VUE_NEGOCIATIONS = 'à décider, à négocier ou en négociation';
export const TEXTE_AUCUNE_NEGOCIATION = 'Aucune négociation en cours.';
export const TEXTE_NEGOCIATIONS_ILLISIBLES = 'Pas disponible pour l’instant : les négociations n’ont pas pu être lues.';
export const TEXTE_NEGOCIATIONS_EN_LECTURE = 'Lecture des négociations…';
export const TEXTE_FILTRE_ETAT_NON_APPLIQUE = 'Le filtre d’état n’est pas appliqué.';
export const BULLE_SANS_STATUT = 'Aucune hausse à décider ni négociation sur cet article.';
export const BULLE_RIEN_A_RELANCER = 'Rien à relancer : aucune décision prise.';
export const BULLE_SANS_NEGOCIATION_ARTICLE = 'Aucune négociation en cours sur cet article.';
export const LIBELLE_A_RELANCER = 'À relancer (plus de 30 jours)';
/** Les couleurs des statuts : celles de « Prix et hausses » (etat-articles.js). */
export const CLASSES_STATUT = Object.freeze({ a_decider: 'ta-etat-neutre', a_negocier: 'ta-hausse-negocier', en_negociation: 'ct-pastille-discussion', termine: 'ta-hausse-acceptee' });

export const CRITERES_TRI_NEGOCIATION = Object.freeze([
  Object.freeze({ id: 'nouvelles', libelle: 'Sans nouvelles depuis', sens: 'desc' }),
  Object.freeze({ id: 'statut', libelle: 'État', sens: 'asc', menu: false }),
  Object.freeze({ id: 'avoir', libelle: 'Avoir envisageable', sens: 'desc', menu: false }),
  Object.freeze({ id: 'hausse', libelle: 'Hausse sur un an', sens: 'desc', menu: false }),
]);
export const TRI_NEGOCIATIONS = Object.freeze({ critere: 'nouvelles', sens: 'desc' });
export const criteresDeTri = () => [...CRITERES_TRI_ARTICLES, ...CRITERES_TRI_NEGOCIATION];
export const triConnu = (t) => Boolean(t) && ['asc', 'desc'].includes(t.sens) && criteresDeTri().some((c) => c.id === t.critere);
export function triApresClic(tri, critere) {
  if (tri.critere === critere) return { critere, sens: tri.sens === 'asc' ? 'desc' : 'asc' };
  return { critere, sens: criteresDeTri().find((c) => c.id === critere)?.sens ?? 'asc' };
}

/** La Map des fournisseurs de `lireStatutsFournisseurs` rangée par article : Map identifiant → { statut, inactivite }. Illisible (null) reste null ; pas encore lue reste undefined. */
export function statutsParArticle(map) {
  if (map === undefined) return undefined;
  if (!(map instanceof Map)) return null;
  const r = new Map();
  for (const f of map.values()) for (const statut of STATUTS_FOURNISSEUR) for (const a of f.statuts?.[statut] ?? []) r.set(String(a.id), { statut, inactivite: a.inactivite ?? null });
  return r;
}
const de = (statuts, x) => (statuts instanceof Map ? statuts.get(String(x.article.id)) ?? null : null);

/** Les statuts retenus : ceux cochés ; dans la vue « Négociations », rien de coché = les trois « en cours ». */
export const statutsVoulus = (criteres, vue) => (criteres.statuts?.length ? criteres.statuts : vue === VUE_NEGOCIATIONS_ARTICLES ? STATUTS_EN_COURS : []);
/** Ce que la fenêtre « Filtres » range : les trois « en cours » dans la vue « Négociations » = le départ de la vue, donc aucun filtre ajouté. */
export const statutsARanger = (coches, vue) => {
  const s = STATUTS_FOURNISSEUR.filter((x) => coches.includes(x));
  return vue === VUE_NEGOCIATIONS_ARTICLES && s.length === STATUTS_EN_COURS.length && STATUTS_EN_COURS.every((x) => s.includes(x)) ? [] : s;
};
/** Les lignes d'une vue après les filtres « État » et « À relancer ». Statuts pas lus : la vue « Négociations » est vide (l'écran dit pourquoi), la vue « Articles » reste entière. */
export function filtrerNegociation(liste, statuts, criteres, vue) {
  if (!(statuts instanceof Map)) return vue === VUE_NEGOCIATIONS_ARTICLES ? [] : liste;
  const voulus = statutsVoulus(criteres, vue);
  return liste.filter((x) => {
    const s = de(statuts, x);
    if (voulus.length && !voulus.includes(s?.statut)) return false;
    return !criteres.aRelancer || s?.inactivite?.aRelancer === true;
  });
}
/** Le nombre de la vue « Négociations » dans le menu « Vue ▾ », ou undefined (pas lu). */
export const nombreEnCours = (liste, statuts) => (statuts instanceof Map ? liste.filter((x) => STATUTS_EN_COURS.includes(de(statuts, x)?.statut)).length : undefined);

/** Filtres en pastilles (en plus de ceux de logique.js). */
export const pastillesNegociation = (c) => [
  ...(c.statuts ?? []).map((s) => ({ cle: 'statuts', valeur: s, libelle: `État : ${LIBELLES_STATUT[s] ?? s}` })),
  ...(c.aRelancer ? [{ cle: 'aRelancer', valeur: true, libelle: LIBELLE_A_RELANCER }] : []),
];
export const retirerPastilleNegociation = (c, p) => (p.cle === 'statuts' ? { ...c, statuts: c.statuts.filter((s) => s !== p.valeur) } : { ...c, aRelancer: false });

/** La case « Hausse sur un an » d'un article : la même que sa carte. `statuts` : la Map lue. */
export const hausseDArticle = (statuts, details, x) => hausseArticle(de(statuts, x)?.statut, x.article.id, details);
/** La case « Avoir envisageable » d'un article : seules « À négocier » et « En négociation » se calculent. `statuts` doit être la Map lue. */
export function avoirArticle(statuts, avoirs, x) {
  const s = de(statuts, x)?.statut;
  const ouverte = s === 'a_negocier' || s === 'en_negociation';
  return avoirDeListe(ouverte ? [x.article.id] : [], avoirs, s === 'a_decider' ? TEXTES_AVOIR.aDecider : TEXTES_AVOIR.sansNegociation);
}
/** Les deux cases « Avoir envisageable » de l'export : { valeur, remarque }. */
export function celluleExportAvoir(statuts, avoirs, x) {
  if (!(statuts instanceof Map)) return { valeur: null, remarque: 'Négociations non lues' };
  const a = avoirArticle(statuts, avoirs, x);
  return { valeur: a.total, remarque: a.total === null ? a.pourquoi : '' };
}

/** Tri : « Sans nouvelles depuis » et « État » ici (sans valeur : toujours en dernier), le reste comme avant. */
export function trierAvecNegociation(liste, tri, statuts, valeurSurcout, valeurAvoir = () => null, valeurHausse = () => null) {
  if (tri.critere !== 'nouvelles' && tri.critere !== 'statut' && tri.critere !== 'avoir' && tri.critere !== 'hausse') return trierArticles(liste, tri, valeurSurcout);
  const s = tri.sens === 'asc' ? 1 : -1;
  const valeur = (x) => {
    if (tri.critere === 'avoir') return valeurAvoir(x) ?? null;
    if (tri.critere === 'hausse') return valeurHausse(x) ?? null;
    const l = de(statuts, x);
    if (tri.critere === 'nouvelles') return l?.inactivite?.jours ?? null;
    return l ? STATUTS_FOURNISSEUR.indexOf(l.statut) : null;
  };
  const depart = trierArticles(liste, { critere: 'designation', sens: 'asc' });
  return depart.sort((a, b) => {
    const va = valeur(a), vb = valeur(b);
    if (va === null || vb === null) return va === vb ? 0 : va === null ? 1 : -1;
    return s * (va - vb);
  });
}

/** La bulle de la case « Sans nouvelles depuis » sans valeur. */
export function bulleSansNouvelles(statuts, ligne) {
  if (!(statuts instanceof Map)) return BULLE_SANS_NOUVELLES_ILLISIBLE;
  if (ligne?.statut === 'a_negocier' || ligne?.statut === 'en_negociation') return BULLE_SANS_NOUVELLES_ILLISIBLE;
  return ligne?.statut === 'a_decider' ? BULLE_RIEN_A_RELANCER : BULLE_SANS_NEGOCIATION_ARTICLE;
}

/** Les deux cases de l'export d'un article : { etat, jours } (vides sans valeur ; « illisible » dit pourquoi). */
export function cellulesExport(statuts, x) {
  if (!(statuts instanceof Map)) return { etat: 'non lu', jours: null };
  const l = de(statuts, x);
  return { etat: l ? LIBELLES_STATUT[l.statut] : '', jours: l?.inactivite?.jours ?? null };
}

const CLES_LISTES = ['etats', 'fournisseurs', 'tailles', 'poids', 'statuts'];
const CLES_TEXTES = ['article', 'prixDe', 'prixA', 'acheteDe', 'acheteA'];
/** Les filtres rangés dans une vue enregistrée. */
export const filtresDeVue = (c) => ({
  ...Object.fromEntries(CLES_LISTES.map((k) => [k, [...(c[k] ?? [])]])), ...Object.fromEntries(CLES_TEXTES.map((k) => [k, c[k] ?? ''])), aRelancer: c.aRelancer === true,
});
/** Une vue enregistrée est-elle encore lisible ? */
export function etatValide(e) {
  const f = e?.filtresAjoutes;
  return e?.typeListe === TYPE_LISTE && VUES_ARTICLES.some((v) => v.id === e.vue) && triConnu(e.tri) && Boolean(f) && typeof f === 'object'
    && CLES_LISTES.every((k) => f[k] === undefined || (Array.isArray(f[k]) && f[k].every((x) => typeof x === 'string')))
    && CLES_TEXTES.every((k) => f[k] === undefined || typeof f[k] === 'string');
}
