// Code partagé des modules Achats (D16, 30/11/2026) : calculs PURS de la courbe des prix d'un groupe d'articles en base 100, les mêmes pour la fenêtre « Groupe »
// des Articles et pour Statistiques > Prix et hausses (tableauachats/prix.js et options.js les réexportent). Aucune base, aucun écran.
import { formater } from './formats-prix.js'
import { moisAvant, periodeAchats } from './periode.js'
import { lettreArticle } from './lettres.js'
import { libelleUniteAchat } from './unite-achat.js'

const arrondi2 = (n) => Math.round(n * 100) / 100
const texte = (...v) => { for (const x of v) if (x && x.trim() !== '') return x.trim(); return '' }
const partiesParis = (quand) => new Intl.DateTimeFormat('fr-FR', { timeZone: 'Europe/Paris', day: '2-digit', month: '2-digit', year: 'numeric' }).formatToParts(quand).reduce((a, x) => { a[x.type] = x.value; return a }, {})
/** Jour de Paris AAAA-MM-JJ. */
const jourParis = (quand = new Date()) => { const p = partiesParis(quand); return `${p.year}-${p.month}-${p.day}` }

/** Série du prix net d'un ensemble de lignes : un point par jour, du plus ancien au plus récent. Plusieurs achats le même jour = moyenne pondérée par les quantités (somme des montants / somme des quantités). */
export function seriePrix(lignes) {
  const g = new Map ()
  for (const l of lignes) {
    if (!(l.quantite > 0) || !(l.montant_ht > 0)) continue
    const e = g.get(l.date_prix) ?? { q: 0, m: 0, n: 0 }
    e.q += l.quantite; e.m += l.montant_ht; e.n += 1
    g.set(l.date_prix, e)
  }
  return [...g.entries()].sort((a, b) => a[0].localeCompare(b[0])).map(([date, e]) => ({ date, prix: e.m / e.q, quantite: e.q, montant_ht: e.m, nb_lignes: e.n }))
}
/**
 * Fenêtre du graphique et des cartes (plan C8) : la période de l'espace (12 ou 24 mois, periode.js), du même jour il y a N mois jusqu'à aujourd'hui (jour de Paris,
 * dates AAAA-MM-JJ), avec la règle de Postgres `date - make_interval(months => N)` (29 février → 28) : la MÊME fenêtre que la base (v_hausses_etat, 044).
 */
export function fenetrePeriode(mois = periodeAchats(), aujourdhui = new Date()) {
  const au = jourParis(aujourdhui)
  return { du: moisAvant(au, mois), au }
}
/** Les 12 derniers mois (gardé pour les appels d'avant 044). */
export const fenetre12Mois = (aujourdhui = new Date()) => fenetrePeriode(12, aujourdhui)

/**
 * Chiffres d'un article sur un ensemble de lignes (les mêmes que la colonne de « Prix et hausses ») : dépense, premier et dernier prix net (par jour, seriePrix),
 * variation entre les deux (seulement avec 2 dates). `null` si aucune ligne utilisable.
 */
export function chiffresPrix(lignes) {
  const ls = lignes.filter((l) => l.quantite > 0 && l.montant_ht > 0)
  const s = seriePrix(ls)
  if (s.length === 0) return null
  const premier = s[0], dernier = s[s.length - 1]
  return {
    depense: ls.reduce((t, l) => t + l.montant_ht, 0), nb_dates: s.length, date_premier: premier.date, date_dernier: dernier.date, prix_premier: premier.prix, prix_dernier: dernier.prix,
    variation_pct: s.length >= 2 && premier.prix !== 0 ? arrondi2((100 * (dernier.prix - premier.prix)) / premier.prix) : null,
    ...avantLeDernier(s),
  }
}

/**
 * Règle « en hausse » (131 puis 132, décisions de Jérôme des 19 et 20/12/2026) : au moins 2 dates de prix ET le prix du dernier jour STRICTEMENT supérieur à son PRIX D'AVANT, aussi peu que ce soit :
 * aucun seuil. Le prix d'avant est le prix du DERNIER jour d'achat dont le prix DIFFÈRE du dernier prix (10 -> 12 -> 12 : avant 10, la hausse reste visible) ; le passage est le jour suivant, le PREMIER
 * achat au prix d'aujourd'hui. Même tolérance et même arrondi (6 décimales) que la base (v_hausses_passage, v_hausses_etat) ; un prix d'avant nul ou négatif ne compte pas. `points` : [{ date, prix }] par date croissante.
 * Rend { prix_avant, date_avant, date_passage, en_hausse } (vides et faux avec moins de 2 dates ou sans prix différent).
 */
export function avantLeDernier(points) {
  const n = points.length
  const r6 = (x) => Math.round(x * 1e6) / 1e6
  const dernier = points[n - 1]
  let i = n - 2
  // 132 (relecture B1) : un jour « diffère » du dernier seulement si l'écart × la plus petite des deux quantités vaut au moins 0,01 € (même tolérance que la base) ; sans quantité, égalité à 6 décimales.
  const differe = (p) => (Number.isFinite(p.quantite) && Number.isFinite(dernier.quantite) ? r6(Math.abs(p.prix - dernier.prix) * Math.min(p.quantite, dernier.quantite)) >= 0.01 : r6(p.prix) !== r6(dernier.prix))
  while (i >= 0 && !differe(points[i])) i -= 1
  if (n < 2 || i < 0) return { prix_avant: null, date_avant: null, date_passage: null, en_hausse: false }
  const avant = points[i]
  return { prix_avant: avant.prix, date_avant: avant.date, date_passage: points[i + 1].date, en_hausse: avant.prix > 0 && r6(dernier.prix) > r6(avant.prix) }
}

/** Lettre d'un article dans un groupe : A, B, C… selon son rang (après Z : AA, AB…). C12 : déplacée dans lettres.js (règle commune des lettres), réexportée ici. */
export { lettreArticle }

/** Prix d'une ligne pour la courbe d'un groupe : le prix en unité de référence (coefficient déjà appliqué par la base), pour qu'une boîte se compare à des m² ; sans rapprochement, le prix net. */
const prixCourbe = (l) => (l.prix_unite_reference !== null && l.prix_unite_reference !== undefined && l.prix_unite_reference > 0 ? l.prix_unite_reference : l.quantite > 0 ? l.montant_ht / l.quantite : null)

/**
 * Courbes d'un groupe (D16, 30/11/2026) : UNE courbe par ARTICLE fournisseur (jamais par fournisseur ni par agence), dans l'ordre de `articles`, chacune avec sa lettre.
 * Prix d'un jour = `seriePrix` (moyenne pondérée par les quantités), calculée sur le prix en unité de référence (sinon le prix net).
 * `articles` : [{ article_fournisseur_id, fournisseur, unite_reference?, unite? }]. Rend [{ id, lettre, rang, fournisseur, unite, points }].
 * C12 : `lettres` (facultatif) : Map id → { lettre, rang } de lettresDuGroupe (achatscommun/lettres.js) : la lettre ET la couleur (rang) viennent de la règle commune,
 * pas de la position dans la liste ; sans `lettres`, la position (comme avant).
 */
export function seriesGroupe(lignes, articles, lettres = null) {
  return articles.map((a, i) => {
    // Coefficient donné par l'écran (fenêtre des Articles : celui qui est tapé) : prix net × coefficient, comme la base (prix_unite_reference) et comme `prixRamene`.
    const coef = Number.isFinite(a.coefficient) && a.coefficient > 0 ? a.coefficient : null
    const prixDe = coef === null ? prixCourbe : (l) => (l.quantite > 0 ? (l.montant_ht / l.quantite) * coef : null)
    const siennes = lignes.filter((l) => l.article_fournisseur_id === a.article_fournisseur_id && l.quantite > 0 && prixDe(l) !== null)
    const enReference = coef !== null || (siennes.length > 0 && siennes.every((l) => l.prix_unite_reference > 0))
    const unite = enReference ? texte(coef !== null ? a.unite_reference : null, siennes[0]?.unite_reference, a.unite_reference) : texte(a.unite, siennes[0]?.unite)
    // Montant « en prix de courbe » : seriePrix divise la somme des montants par la somme des quantités, ce qui donne la moyenne des prix pondérée par les quantités.
    const points = seriePrix(siennes.map((l) => ({ ...l, montant_ht: prixDe(l) * l.quantite })))
    const l = lettres?.get(a.article_fournisseur_id) ?? null
    return { id: a.article_fournisseur_id, lettre: l?.lettre ?? lettreArticle(i), rang: l?.rang ?? i, fournisseur: a.fournisseur ?? '', unite, points }
  })
}

/**
 * Premier prix, dernier prix et variation d'UNE courbe dans la fenêtre (la période de l'espace) : les chiffres des cartes viennent de la courbe, pour que la carte, la courbe
 * et sa note parlent du même prix et de la même unité (prix en unité de référence quand l'article est rapproché). `null` si aucun point dans la fenêtre.
 */
export function chiffresCourbe(serie, fenetre) {
  const pts = (serie?.points ?? []).filter((p) => p.date >= fenetre.du && p.date <= fenetre.au)
  if (pts.length === 0) return null
  const p0 = pts[0], p1 = pts[pts.length - 1]
  return {
    prix_premier: p0.prix, prix_dernier: p1.prix, date_premier: p0.date, date_dernier: p1.date, unite: serie.unite ?? '',
    variation_pct: pts.length >= 2 && p0.prix !== 0 ? arrondi2((100 * (p1.prix - p0.prix)) / p0.prix) : null,
    ...avantLeDernier(pts),
  }
}

/**
 * Base 100 d'un groupe (règle de Jérôme du 30/11/2026, la même pour la fenêtre des Articles et pour Statistiques) : on ne garde que les points de la fenêtre [du ; au]
 * (la période de l'espace) et les courbes non masquées (cases décochées) ; 100 % = le MOINS CHER des PREMIERS prix de chaque courbe dans la fenêtre, même si cet article
 * commence plus tard que les autres. Chaque courbe part de son premier achat. Rend { base, origine (la courbe qui donne le 100, avec la date de son premier prix), series }
 * ; base = null (et aucune courbe) s'il n'y a aucun achat dans la fenêtre.
 */
export function enBase100(series, fenetre, masques = []) {
  const caches = new Set(masques)
  const dedans = series.filter((s) => !caches.has(s.id))
    .map((s) => ({ ...s, points: s.points.filter((p) => p.date >= fenetre.du && p.date <= fenetre.au) })).filter((s) => s.points.length > 0)
  if (dedans.length === 0) return { base: null, origine: null, series: [] }
  const origine = dedans.reduce((m, s) => (m === null || s.points[0].prix < m.points[0].prix ? s : m), null)
  const base = origine.points[0].prix
  return {
    base, origine: { id: origine.id, lettre: origine.lettre, fournisseur: origine.fournisseur, unite: origine.unite, date: origine.points[0].date },
    series: dedans.map((s) => ({ ...s, points: s.points.map((p) => ({ ...p, indice: (p.prix / base) * 100 })) })),
  }
}

/**
 * Courbe des prix d'un groupe en base 100 (D16, 30/11/2026), la même dans la fenêtre des Articles et dans Statistiques : une courbe par article, de la couleur de sa lettre,
 * la lettre écrite au bout de la courbe, un point sur le premier achat, une ligne pleine à 100 %. Axe du temps fixe (la fenêtre : la période de l'espace) ; axe vertical en %, au moins
 * de 90 à 110 pour que de petites variations restent petites. Infobulle : lettre, fournisseur, date, indice et vrai prix en euros. `series` : celles d'enBase100 ; `couleurs` : une par lettre.
 */
export function courbeGroupeOption(series, c, couleurs, fenetre) {
  const base = (x) => ({ textStyle: { color: x.texte2 }, animationDuration: 300 })
  const axeValeur = (x, f) => ({ type: 'value', axisLabel: { color: x.texte2, formatter: f }, splitLine: { lineStyle: { color: x.bordure } } })
  const tous = series.flatMap((s) => s.points.map((p) => p.indice))
  const bas = Math.min(90, Math.floor((Math.min(...tous, 100) - 2) / 5) * 5), haut = Math.max(110, Math.ceil((Math.max(...tous, 100) + 2) / 5) * 5)
  const temps = (d) => Date.parse(`${d}T00:00:00Z`)
  const esc = (t) => String(t ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
  const pc = (v) => `${String(Math.round(v * 10) / 10).replace('.', ',')} %`
  const ligne100 = { type: 'line', name: '100 %', data: [[temps(fenetre.du), 100], [temps(fenetre.au), 100]], symbol: 'none', silent: true, lineStyle: { color: c.neutre, width: 1 }, tooltip: { show: false }, z: 1 }
  return { ...base(c), tooltip: { trigger: 'item', confine: true, textStyle: { color: c.texte }, backgroundColor: c.panneau, borderColor: c.bordure,
      formatter: (p) => `<strong>${esc(p.data.lettre)}</strong> · ${esc(p.data.fournisseur)}<br/>${formater(p.data.date, 'date')}<br/><strong>${pc(p.data.value[1])}</strong> · ${formater(p.data.prix, 'prix')}${p.data.unite ? ` / ${esc(libelleUniteAchat(p.data.unite))}` : ''}` },
    grid: { left: 8, right: 28, top: 16, bottom: 8, containLabel: true }, useUTC: true,
    xAxis: { type: 'time', min: temps(fenetre.du), max: temps(fenetre.au), splitNumber: 6, axisLabel: { color: c.texte2, hideOverlap: true, formatter: (v) => formater(jourParis(new Date(v)), 'mois_court') }, axisLine: { lineStyle: { color: c.bordure } }, splitLine: { show: false } },
    yAxis: { ...axeValeur(c, (v) => `${v} %`), min: bas, max: haut, interval: haut - bas <= 50 ? 5 : 10 },
    series: [ligne100, ...series.map((s) => { const couleur = couleurs[s.lettre] ?? c.serie
      return { type: 'line', name: s.lettre, z: 3, showAllSymbol: true, lineStyle: { color: couleur, width: 2 }, itemStyle: { color: couleur },
        // Plan C8 (dessin validé, point 6) : un rond à CHAQUE achat (6), un peu plus gros sur le premier achat de la courbe (8).
        data: s.points.map((p, i) => ({ value: [temps(p.date), p.indice], date: p.date, prix: p.prix, lettre: s.lettre, fournisseur: s.fournisseur, unite: s.unite, symbol: 'circle', symbolSize: i === 0 ? 8 : 6 })),
        endLabel: { show: true, formatter: s.lettre, color: couleur, fontWeight: 500, distance: 6 } } })] }
}

/**
 * Fiche d'un article (rang 3 des onglets, dessin validé B2 : « Courbe des prix (en €) ») : les mêmes courbes, mais en EUROS À L'UNITÉ de l'article interne, sans base 100. On ne garde que les points de
 * la fenêtre et les courbes non masquées ; rend { series } (chaque point garde son vrai prix) ou { series: [] } s'il n'y a aucun achat dans la fenêtre.
 */
export function enEuros(series, fenetre, masques = []) {
  const caches = new Set(masques)
  return { series: series.filter((s) => !caches.has(s.id)).map((s) => ({ ...s, points: s.points.filter((p) => p.date >= fenetre.du && p.date <= fenetre.au) })).filter((s) => s.points.length > 0) }
}

/** L'option ECharts de la courbe en euros : même allure que la courbe en base 100 (une courbe par lettre, un rond par achat, la lettre au bout), axe vertical en € (jamais caché derrière 0 : l'axe suit les prix). */
export function courbeEurosOption(series, c, couleurs, fenetre) {
  const tous = series.flatMap((s) => s.points.map((p) => p.prix))
  const min = Math.min(...tous), max = Math.max(...tous)
  const marge = Math.max((max - min) * 0.15, max * 0.02, 0.01)
  const temps = (d) => Date.parse(`${d}T00:00:00Z`)
  const esc = (t) => String(t ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
  return { textStyle: { color: c.texte2 }, animationDuration: 300,
    tooltip: { trigger: 'item', confine: true, textStyle: { color: c.texte }, backgroundColor: c.panneau, borderColor: c.bordure,
      formatter: (p) => `<strong>${esc(p.data.lettre)}</strong> · ${esc(p.data.fournisseur)}<br/>${formater(p.data.date, 'date')}<br/><strong>${formater(p.data.prix, 'prix')}</strong>${p.data.unite ? ` / ${esc(libelleUniteAchat(p.data.unite))}` : ''}` },
    grid: { left: 8, right: 28, top: 16, bottom: 8, containLabel: true }, useUTC: true,
    xAxis: { type: 'time', min: temps(fenetre.du), max: temps(fenetre.au), splitNumber: 6, axisLabel: { color: c.texte2, hideOverlap: true, formatter: (v) => formater(jourParis(new Date(v)), 'mois_court') }, axisLine: { lineStyle: { color: c.bordure } }, splitLine: { show: false } },
    yAxis: { type: 'value', scale: true, min: Math.max(0, min - marge), max: max + marge, axisLabel: { color: c.texte2, formatter: (v) => formater(v, max - min < 5 ? 'prix' : 'euros0') }, splitLine: { lineStyle: { color: c.bordure } } },
    series: series.map((s) => { const couleur = couleurs[s.lettre] ?? c.serie
      return { type: 'line', name: s.lettre, z: 3, showAllSymbol: true, lineStyle: { color: couleur, width: 2 }, itemStyle: { color: couleur },
        data: s.points.map((p, i) => ({ value: [temps(p.date), p.prix], date: p.date, prix: p.prix, lettre: s.lettre, fournisseur: s.fournisseur, unite: s.unite, symbol: 'circle', symbolSize: i === 0 ? 8 : 6 })),
        endLabel: { show: true, formatter: s.lettre, color: couleur, fontWeight: 500, distance: 6 } } }) }
}
