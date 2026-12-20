// Onglet « Prix et hausses » de KPI 2 : calculs purs (testés dans prix.test.ts), sans React ni base.
// Tout est recalculé ici à partir des lignes de v_td_prix_lignes FILTRÉES (période, chantier, fournisseur, agence), avec les règles de la vue
// v_td_prix_evolution (migration 029) : prix d'un jour = moyenne pondérée par les quantités, variation seulement avec 2 dates,
// « peu de données » sous 3 achats. La vue v_td_prix_evolution ne donne que les attributs de l'article (référence, désignation, rapprochement).
import { normaliser, dateJourFichier } from './filtrage.js';
import { trier } from './tri.js';
import { chiffresCourbe, chiffresPrix } from '../achatscommun/courbe-prix.js';
// D16 (30/11/2026) : la série des prix, la fenêtre de 12 mois et la base 100 d'un groupe sont dans le code commun des Achats (achatscommun/courbe-prix.js).
export { chiffresPrix, enBase100, fenetre12Mois, lettreArticle, seriePrix, seriesGroupe } from '../achatscommun/courbe-prix.js';

/**
 * Chiffres de la carte d'un article dans le détail d'un groupe (D16 + relecture Fable) : premier et dernier prix, leurs dates, variation et nombre d'achats pris sur la
 * courbe (12 derniers mois de la sélection, unité de référence) ; dépense de la ligne. Sans point dans ces 12 mois (période choisie plus ancienne) : les chiffres de la ligne.
 */
export function chiffresCarte(a, serie, achats, fenetre) {
  const c = chiffresCourbe(serie, fenetre)
  if (!c) return { depense: a.depense, prix_premier: a.prix_premier, prix_dernier: a.prix_dernier, variation_pct: a.variation_pct, unite: a.unite, date_premier: a.date_premier, date_dernier: a.date_dernier, nb_achats: a.nb_achats,
    prix_avant: a.prix_avant ?? null, date_avant: a.date_avant ?? null, date_passage: a.date_passage ?? null, en_hausse: a.en_hausse === true }
  const n = achats.filter((l) => l.article_fournisseur_id === a.article_fournisseur_id && l.date_prix >= fenetre.du && l.date_prix <= fenetre.au).length
  return { depense: a.depense, ...c, nb_achats: n }
}

/** Une ligne de facture retenue (v_td_prix_lignes). Les nombres sont déjà passés par `nombre()` à la lecture. */

/** Attributs d'un article fournisseur (v_td_prix_evolution) : jamais ses chiffres, qui sont recalculés sur la sélection. */

/** Pont automatique proposé (v_td_prix_ponts) : un article sans référence relié au seul article avec référence du même fournisseur. */

/** Une ligne du tableau : un article fournisseur, avec ses chiffres recalculés sur la sélection. */

export const SANS_CHANTIER = 'Sans chantier'
export const SANS_AGENCE = 'Sans agence'
const arrondi2 = (n) => Math.round(n * 100) / 100
const texte = (...v) => { for (const x of v) if (x && x.trim() !== '') return x.trim(); return '' }
const choix = (f, id) => { const v = f[id]; return v && v.type === 'liste' && v.choix.length ? v.choix : null }

/** Nom de chantier d'une ligne, comme dans le filtre Chantier du haut (« Sans chantier » si la facture n'en a pas). */
export const chantierDe = (l) => texte(l.chantier) || SANS_CHANTIER
/** Nom d'agence d'une ligne : « nom (ville) », sinon « Sans agence ». */
export const agenceDe = (l) => {
  if (!l.etablissement_id) return SANS_AGENCE
  const n = texte(l.nom_agence), v = texte(l.ville)
  return n && v && !normaliser(n).includes(normaliser(v)) ? `${n} (${v})` : n || v || 'Agence sans nom'
}

/** Filtre les lignes : Période (sur la date du prix, bornes comprises) et Chantier (par nom) viennent du filtre du haut ; Fournisseur (par nom, sans casse ni accents) et Agence sont propres à l'onglet. */
export function filtrerLignesPrix(lignes, f, o = {}) {
  const ch = choix(f, 'chantier'), per = f.periode && f.periode.type === 'periode' ? f.periode : null
  const fo = o.fournisseurs && o.fournisseurs.length ? new Set(o.fournisseurs.map(normaliser)) : null
  const ag = o.agences && o.agences.length ? new Set(o.agences.map(normaliser)) : null, chs = ch ? new Set(ch.map(normaliser)) : null
  return lignes.filter((l) => {
    if (chs && !chs.has(normaliser(chantierDe(l)))) return false
    if (per) { if (per.du && l.date_prix < per.du) return false; if (per.au && l.date_prix > per.au) return false }
    if (fo && !fo.has(normaliser(l.fournisseur))) return false
    if (ag && !ag.has(normaliser(agenceDe(l)))) return false
    return true
  })
}

/**
 * Une ligne par GROUPE (article interne) pour « Prix et hausses » ; un article sans groupe garde sa propre ligne. `articles` : ceux d'evolutionArticles (déjà calculés sur la sélection).
 * Dépense = somme des dépenses ; variation = moyenne des variations des articles, pondérée par leur dépense (les articles sans variation calculable ne comptent pas) ;
 * les articles d'un groupe sont rangés par dépense, du plus gros au plus petit. Tri par défaut : dépense décroissante.
 */
export function groupesPrix(articles) {
  const g = new Map()
  for (const a of articles) {
    const cle = a.rapproche && a.article_reference_id ? `ref:${a.article_reference_id}` : `art:${a.article_fournisseur_id}`
    const e = g.get(cle); if (e) e.push(a); else g.set(cle, [a])
  }
  const groupes = [...g.entries()].map(([cle, membres]) => {
    const tries = [...membres].sort((x, y) => y.depense - x.depense || x.fournisseur.localeCompare(y.fournisseur, 'fr') || x.article_fournisseur_id.localeCompare(y.article_fournisseur_id))
    const avecVar = tries.filter((a) => a.variation_pct !== null)
    const poids = avecVar.reduce((t, a) => t + a.depense, 0)
    const sansGroupe = cle.startsWith('art:')
    const comparaison = comparerDerniersPrix(tries, sansGroupe)
    return {
      ...comparaison, nb_fournisseurs: new Set(tries.map((a) => normaliser(a.fournisseur))).size,
      cle, sansGroupe, nom: sansGroupe ? tries[0].designation || 'Article fournisseur sans désignation' : tries[0].libelle_reference || 'Article interne sans nom',
      articles: tries, depense: tries.reduce((t, a) => t + a.depense, 0), nb_achats: tries.reduce((t, a) => t + a.nb_achats, 0),
      variation_pct: avecVar.length === 0 ? null : arrondi2(poids > 0 ? avecVar.reduce((t, a) => t + a.variation_pct * a.depense, 0) / poids : avecVar.reduce((t, a) => t + a.variation_pct, 0) / avecVar.length),
      peu_de_donnees: tries.every((a) => a.peu_de_donnees),
      // 131 : un groupe est « en hausse » dès qu'un de ses articles fournisseur l'est (la règle est celle de l'article : dernier prix > prix d'avant, aucun seuil).
      en_hausse: tries.some((a) => a.en_hausse === true),
    }
  })
  return trierGroupes(groupes, TRI_GROUPES_DEFAUT)
}
export const TRI_GROUPES_DEFAUT = { cle: 'depense', sens: 'desc' }

// A87 : à partir de SEUIL_ECART_FORT % (5 %), la colonne « Écart » est en rouge. C9 : le seuil est dans le code commun des Achats (achatscommun/ecarts.js), le même que la bande de la fenêtre « Groupe ».
export { SEUIL_ECART_FORT, ecartFort } from '../achatscommun/ecarts.js'
/**
 * A87 : colonnes « Moins cher », « Plus cher » et « Écart » d'une ligne, sur le DERNIER prix de chaque article. Dans un groupe, les prix sont comparés en unité de
 * l'article interne (prix_dernier_reference) ; un article sans coefficient n'entre pas dans la comparaison. Sans aucun prix en unité de référence, ou pour un article
 * sans groupe, le dernier prix en unité du fournisseur, seulement si tous les articles comparés ont la même unité. Écart = (plus cher − moins cher) ÷ moins cher.
 * Un seul prix comparable : « Moins cher » le montre, « Plus cher » et « Écart » restent vides. Seuls les prix strictement positifs comptent (relecture Fable 5).
 * `raison_vide` dit pourquoi « Plus cher » / « Écart » sont vides : 'seul' (un seul article), 'coefficient' (d'autres articles du groupe n'ont pas de coefficient),
 * 'unites' (unités différentes, aucun coefficient), 'sans_prix' ; null quand tout est rempli.
 */
export function comparerDerniersPrix(articles, sansGroupe = false) {
  const vide = { prix_min: null, prix_max: null, ecart_pct: null, moins_cher: null, plus_cher: null }
  const positif = (v) => typeof v === 'number' && Number.isFinite(v) && v > 0
  let points = sansGroupe ? [] : articles.filter((a) => positif(a.prix_dernier_reference))
    .map((a) => ({ prix: a.prix_dernier_reference, unite: a.unite_reference || '', fournisseur: a.fournisseur, article_fournisseur_id: a.article_fournisseur_id }))
  const parReference = points.length > 0
  if (!parReference) {
    const avecPrix = articles.filter((a) => positif(a.prix_dernier))
    const unites = new Set(avecPrix.map((a) => normaliser(a.unite ?? '')))
    if (avecPrix.length === 0) return { ...vide, raison_vide: 'sans_prix' }
    if (unites.size > 1) return { ...vide, raison_vide: 'unites' }
    points = avecPrix.map((a) => ({ prix: a.prix_dernier, unite: a.unite || '', fournisseur: a.fournisseur, article_fournisseur_id: a.article_fournisseur_id }))
  }
  const tries = [...points].sort((x, y) => x.prix - y.prix || x.fournisseur.localeCompare(y.fournisseur, 'fr'))
  const min = tries[0], max = tries[tries.length - 1]
  if (tries.length === 1) return { ...vide, prix_min: min.prix, moins_cher: min, raison_vide: parReference && articles.length > 1 ? 'coefficient' : 'seul' }
  return { prix_min: min.prix, prix_max: max.prix, ecart_pct: arrondi2(((max.prix - min.prix) / min.prix) * 100), moins_cher: min, plus_cher: max, raison_vide: null }
}

// ------------------------------------------------------------------ A87 : pastilles de filtre (les mêmes que l'écran Articles)

/** Les trois filtres en un clic, dans l'ordre et avec les mots de l'écran Articles (vocabulaire validé le 24/11/2026). Un clic allume, un second éteint. */
export const FILTRES_ETAT = [
  { id: 'a_rapprocher', libelle: 'À rapprocher', etincelle: false },
  { id: 'suggere', libelle: 'Suggestions IA à valider', etincelle: true },
  { id: 'valide', libelle: 'Rapprochés', etincelle: false },
]
/** État de rapprochement d'un article : 'valide' | 'suggere' d'après la table des rapprochements, sinon 'a_rapprocher'. `etats` : Map lue par lirePrix. */
export const etatArticle = (etats, id) => etats?.get(id) ?? 'a_rapprocher'
/** Une ligne (groupe) passe le filtre d'état si au moins un de ses articles est dans cet état (un groupe peut avoir des articles validés ET une suggestion à valider). */
export const ligneDansEtat = (g, etat, etats) => g.articles.some((a) => etatArticle(etats, a.article_fournisseur_id) === etat)
/** Nombre de lignes de chaque filtre d'état (sur toutes les lignes de la sélection : la recherche et les autres filtres ne changent pas ces nombres, comme Articles). */
export function comptesEtats(groupes, etats) {
  const n = (e) => groupes.filter((g) => ligneDansEtat(g, e, etats)).length
  return { a_rapprocher: n('a_rapprocher'), suggere: n('suggere'), valide: n('valide') }
}
const ORDRE_CLASSES = ['A', 'B', 'C']
/** Classe « Poids € » d'un article : celle de la vue ; un article absent de la vue est C (comme Articles, POIDS_VIDE) ; null si le poids n'est pas lu. */
export const classeArticle = (classes, id) => (classes instanceof Map ? classes.get(id) ?? 'C' : null)
/** Classe « Poids € » d'une ligne : la plus lourde de ses articles (un groupe avec un article A est A) ; null si le poids n'est pas lu. */
export function classeLigne(g, classes) {
  const c = g.articles.map((a) => classeArticle(classes, a.article_fournisseur_id)).filter(Boolean)
  return ORDRE_CLASSES.find((x) => c.includes(x)) ?? null
}

/** Tri des groupes (valeurs vides à la fin) ; à égalité, la plus grosse dépense puis le nom. */
export function trierGroupes(groupes, tri = TRI_GROUPES_DEFAUT) {
  const stable = [...groupes].sort((a, b) => b.depense - a.depense || a.nom.localeCompare(b.nom, 'fr') || a.cle.localeCompare(b.cle))
  return trier(stable, tri)
}
/**
 * Filtres du tableau des groupes : recherche (un groupe reste s'il porte le mot ou si l'un de ses articles le porte), « hausses seulement » (variation du groupe),
 * « cacher peu de données » (tous ses articles ont moins de 3 achats ; plus proposé à l'écran depuis A87, gardé pour les appelants), A87 : `etat` (filtre en un clic,
 * avec `etats` lus) et `poids` (classes cochées, avec `classes` lues ; rien de coché = tout).
 */
export function filtrerGroupes(groupes, f) {
  return groupes.filter((g) => {
    if (f.haussesSeulement && !enHausse(g)) return false
    if (f.cacherPeuDeDonnees && g.peu_de_donnees) return false
    if (f.etat && !ligneDansEtat(g, f.etat, f.etats)) return false
    if (f.poids?.length && !f.poids.includes(classeLigne(g, f.classes))) return false
    const r = f.recherche ?? ''
    return correspond({ designation: g.nom, reference_fournisseur: '', fournisseur: '' }, r) || g.articles.some((a) => correspond(a, r))
  })
}

/** Les articles de la sélection : une ligne par article fournisseur, chiffres recalculés depuis les lignes données (déjà filtrées). Les lignes sans article sont exclues. Tri par défaut : dépense décroissante. */
export function evolutionArticles(lignes, attributs) {
  const attr = new Map(attributs.map((a) => [a.article_fournisseur_id, a]))
  const g = new Map ()
  for (const l of lignes) {
    if (!l.article_fournisseur_id || !(l.quantite > 0) || !(l.montant_ht > 0)) continue
    const e = g.get(l.article_fournisseur_id); if (e) e.push(l); else g.set(l.article_fournisseur_id, [l])
  }
  const articles = []
  for (const [id, ls] of g) {
    // Dépense, premier et dernier prix, variation : chiffresPrix (achatscommun/courbe-prix.js), les mêmes que sous chaque article de la fenêtre « Groupe » des Articles.
    const c = chiffresPrix(ls), a = attr.get(id), l0 = ls[0]
    const prix = ls.map((l) => l.montant_ht / l.quantite)
    const nbAgences = new Set(ls.map((l) => l.etablissement_id).filter(Boolean)).size
    const nbUnites = new Set(ls.map((l) => l.unite_normalisee ?? '')).size
    const lr = ls.find((l) => l.rapproche)
    const coefficient = a?.coefficient ?? lr?.coefficient ?? null
    const rapproche = a ? a.rapproche : !!lr
    articles.push({
      article_fournisseur_id: id,
      fournisseur_id: a?.fournisseur_id ?? null,
      fournisseur: texte(l0.fournisseur, a?.fournisseur) || 'Fournisseur inconnu',
      reference_fournisseur: texte(a?.reference_fournisseur, l0.reference_fournisseur),
      designation: texte(a?.designation, l0.designation),
      unite: texte(a?.unite, l0.unite),
      nb_achats: ls.length, nb_dates: c.nb_dates, date_premier: c.date_premier, date_dernier: c.date_dernier,
      prix_premier: c.prix_premier, prix_dernier: c.prix_dernier, prix_min: Math.min(...prix), prix_max: Math.max(...prix),
      variation_pct: c.variation_pct, prix_avant: c.prix_avant, date_avant: c.date_avant, date_passage: c.date_passage, en_hausse: c.en_hausse,
      depense: c.depense, quantite_totale: ls.reduce((t, l) => t + l.quantite, 0),
      nb_agences: nbAgences, agences_differentes: nbAgences > 1, nb_unites: nbUnites, unites_differentes: nbUnites > 1, peu_de_donnees: ls.length < 3,
      article_reference_id: a?.article_reference_id ?? lr?.article_reference_id ?? null,
      libelle_reference: a?.libelle_reference ?? lr?.libelle_reference ?? null,
      unite_reference: a?.unite_reference ?? lr?.unite_reference ?? null,
      coefficient, prix_dernier_reference: rapproche && coefficient !== null ? c.prix_dernier * coefficient : null,
      rapproche, origine_rapprochement: rapproche ? (a?.origine_rapprochement ?? lr?.origine_rapprochement ?? null) : null,
    })
  }
  return trierArticles(articles, TRI_DEFAUT)
}

export const TRI_DEFAUT = { cle: 'depense', sens: 'desc' }
/** Tri du tableau (valeurs vides à la fin) ; à égalité, la plus grosse dépense d'abord puis la désignation, pour un ordre stable. */
export function trierArticles(articles, tri = TRI_DEFAUT) {
  const stable = [...articles].sort((a, b) => b.depense - a.depense || a.designation.localeCompare(b.designation, 'fr') || a.article_fournisseur_id.localeCompare(b.article_fournisseur_id))
  return trier(stable, tri)
}

/** Recherche sans casse ni accents sur la désignation, la référence et le fournisseur. Tous les mots doivent s'y trouver ; « HA10 » trouve aussi « HA 10 ». */
export function correspond(a, recherche) {
  const mots = normaliser(recherche).split(' ').filter(Boolean)
  if (mots.length === 0) return true
  const foin = normaliser(`${a.designation} ${a.reference_fournisseur} ${a.fournisseur}`), colle = foin.replace(/ /g, '')
  return mots.every((m) => foin.includes(m) || colle.includes(m))
}

/** AFFICHAGE seulement : en dessous de 0,05 %, la colonne « Var. » (premier -> dernier prix) s'écrit « = 0 % ». Cela ne décide PAS d'une hausse (131 : plus aucun seuil). */
export const SEUIL_AFFICHAGE_ZERO = 0.05
export const variationNulle = (pct) => Math.abs(pct) < SEUIL_AFFICHAGE_ZERO
/** Une hausse (131, décision de Jérôme du 19/12/2026) : au moins 2 dates de prix ET le dernier prix dépasse le prix d'avant, aussi peu que ce soit (chiffresPrix / avantLeDernier, la règle de v_hausses_etat). */
export const enHausse = (a) => a.en_hausse === true

/** Filtres propres au tableau : recherche, « hausses seulement » (dernier prix au-dessus du prix d'avant, 131), « cacher peu de données » (moins de 3 achats), A87 : état et « Poids € » de l'article. */
export function filtrerArticles(articles, f) {
  return articles.filter((a) => {
    if (f.haussesSeulement && !enHausse(a)) return false
    if (f.cacherPeuDeDonnees && a.peu_de_donnees) return false
    if (f.etat && etatArticle(f.etats, a.article_fournisseur_id) !== f.etat) return false
    if (f.poids?.length && !f.poids.includes(classeArticle(f.classes, a.article_fournisseur_id))) return false
    return correspond(a, f.recherche ?? '')
  })
}

/** Les autres articles rapprochés du même article de référence (comparaison entre fournisseurs), du moins cher au plus cher en unité de référence. */
export function memeReference(articles, a) {
  if (!a.rapproche || !a.article_reference_id) return []
  return articles.filter((x) => x.article_fournisseur_id !== a.article_fournisseur_id && x.rapproche && x.article_reference_id === a.article_reference_id)
    .sort((x, y) => (x.prix_dernier_reference ?? Infinity) - (y.prix_dernier_reference ?? Infinity) || x.fournisseur.localeCompare(y.fournisseur, 'fr'))
}

/** Pont automatique qui part de cet article (au plus un), appliqué ou seulement proposé. */
export const pontDe = (ponts, articleId) => ponts.find((p) => p.article_source_id === articleId) ?? null

/** Achats d'un article, du plus récent au plus ancien (détail sous le graphique). */
export const achatsDe = (lignes, articleId) =>
  lignes.filter((l) => l.article_fournisseur_id === articleId).sort((a, b) => b.date_prix.localeCompare(a.date_prix) || a.ligne_id.localeCompare(b.ligne_id))

// ------------------------------------------------------------------ ordre de lecture (la lecture page par page est faite par la couche d'accès de l'OS, voir donnees.js)

/** Lignes d'achat : les plus RÉCENTES d'abord. Si le plafond de lecture est atteint, ce sont les plus anciennes qui manquent, jamais les derniers prix. `ligne_id` rend l'ordre stable entre deux pages. */
export const ORDRE_PRIX_LIGNES = [{ col: 'date_prix', asc: false }, { col: 'ligne_id', asc: true }]
