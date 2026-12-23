// Code partagé des modules Achats (machine à calculer les hausses, PR 2 des étapes 5 et 6) : « Coût de la hausse depuis le 01/01/.. » sur les FICHES (fournisseur, article interne).
// LOGIQUE PURE (testée par node) : les mots, les mois du graphique, les lignes de la bulle ⓘ et le fichier exporté. Les montants viennent des carnets de la base (migration 137) : ici on range et on
// additionne, jamais un prix ni un écart recalculé. Bulle validée le 23/12/2026 : UN calcul, une phrase, un tableau. Exemple à 100 € : 10 palettes à 104 €, puis 10 à 110 € : 40 € + 100 € = 140 €.
import { MOIS_COURTS, formater, nombre } from './formats-prix.js';
import { quantiteCalcul } from './calcul-surcout.js';
import { MOTS_COUT_HAUSSES, dateCourte } from './cout-hausses-mots.js';
import { debutAnnee, libelleCout, texteEuros } from './cout-hausses-liste.js';
import { libelleMois } from './surcout-fournisseurs.js';
import { libelleUniteAchat } from './unite-achat.js';

export const titreBulle = (annee) => `Ce que les hausses t’ont coûté depuis le 1er janvier ${annee}`;
export const phraseCalculCout = (annee) => `On compare chaque achat au prix de l’article au 1er janvier ${annee}.`;
export const PHRASE_DEDUIT = 'Un achat moins cher qu’au 1er janvier est déduit.';
export const TEXTE_EXPORTER = 'Exporter le détail (Excel)';
export const TEXTE_LECTURE = 'Lecture du calcul…';
export const TEXTE_ILLISIBLE = 'Le calcul n’a pas pu être lu.';
export const SANS_ACHAT = 'Aucun achat à montrer.';
export const entetesBulle = (annee) => ['Mois', 'Article', 'Acheté', `Prix au 1er janvier ${annee}`, 'Prix payé', 'En plus'];

const cleMois = (v) => { const x = /^(\d{4})-(\d{2})/.exec(String(v ?? '')); return x ? `${x[1]}-${x[2]}` : null; };
const cents = (v) => Math.round(v * 100);
const majuscule = (t) => t.charAt(0).toUpperCase() + t.slice(1);
/** « Juin 2025 ». */
export const nomMois = (mois) => majuscule(libelleMois(mois, { avecAnnee: true }));

/**
 * L'axe du graphique d'une date de départ : chaque mois, du 1er janvier choisi au mois en cours, [{ mois: 'AAAA-MM', total }]. `lignes` : v_carnets_hausses_mois (toutes les dates mélangées).
 * Un mois sans achat compté : total null (pas de barre), jamais 0.
 */
export function moisDuCout(lignes, annee, aujourdhui) {
  const totaux = new Map();
  for (const l of lignes ?? []) {
    const mois = cleMois(l.mois); const total = nombre(l.total_euros);
    if (String(l.date_depart).slice(0, 10) !== debutAnnee(annee) || !mois || total === null) continue;
    totaux.set(mois, (totaux.get(mois) ?? 0) + cents(total));
  }
  const fin = [cleMois(aujourdhui), ...totaux.keys()].filter(Boolean).sort().at(-1);
  const axe = [];
  for (let a = annee, m = 1; ; m === 12 ? (a += 1, m = 1) : (m += 1)) {
    const mois = `${a}-${String(m).padStart(2, '0')}`;
    if (!fin || mois > fin) break;
    axe.push({ mois, total: totaux.has(mois) ? totaux.get(mois) / 100 : null });
  }
  return axe;
}

/** L'option du graphique : une barre par mois ; ce qui a coûté en orange, un mois moins cher (sous zéro) en vert. `c` : les couleurs du thème. */
export function optionMois(axe, c) {
  return {
    textStyle: { color: c.texte2 }, animationDuration: 300,
    grid: { left: 8, right: 8, top: 26, bottom: 8, containLabel: true },
    tooltip: { trigger: 'axis', confine: true, axisPointer: { type: 'shadow' }, textStyle: { color: c.texte }, backgroundColor: c.panneau, borderColor: c.bordure,
      formatter: (ps) => { const x = axe[ps[0].dataIndex]; return `<strong>${nomMois(x.mois)}</strong><br/>${x.total === null ? 'Aucun achat compté' : texteEuros(x.total)}`; } },
    // L'année sous le premier mois et sous chaque janvier (la règle des autres axes de mois).
    xAxis: { type: 'category', data: axe.map((x, i) => `${MOIS_COURTS[Number(x.mois.slice(5)) - 1]}${i === 0 || x.mois.endsWith('-01') ? `\n${x.mois.slice(0, 4)}` : ''}`), axisTick: { show: false },
      axisLine: { lineStyle: { color: c.bordure } }, axisLabel: { color: c.texte2, interval: 0, hideOverlap: true } },
    // Un mois sous zéro : de la place sous sa barre, pour que son montant ne couvre pas le nom du mois.
    yAxis: { type: 'value', show: false, min: (v) => (v.min < 0 ? v.min - (Math.max(v.max, 0) - v.min) * 0.2 : 0) },
    series: [{ name: 'Coût de la hausse', type: 'bar', barMaxWidth: 32,
      data: axe.map((x) => ({ value: x.total, itemStyle: { color: x.total < 0 ? c.baisse : c.hausse, borderRadius: x.total < 0 ? [0, 0, 3, 3] : [3, 3, 0, 0] }, label: { position: x.total < 0 ? 'bottom' : 'top' } })),
      label: { show: true, color: c.texte2, fontSize: 11, formatter: (p) => (p.value === null || p.value === undefined ? '' : texteEuros(p.value)) }, labelLayout: { hideOverlap: true } }],
  };
}

const prix = (v) => (nombre(v) === null ? null : formater(nombre(v), 'prix4'));
const quantite = (q, unite) => (q === null ? null : `${quantiteCalcul(q)}${libelleUniteAchat(unite) ? ` ${libelleUniteAchat(unite)}` : ''}`);
/** Ce que dit la ligne quand le prix de départ n'est pas celui du 1er janvier (article acheté pour la première fois après). */
export const notePremierAchat = (carnet) => (carnet?.etat === 'premier_achat' ? `prix du premier achat, le ${dateCourte(carnet.reference_date)}` : null);
const raisonAchat = (l) => (nombre(l.montant) !== null && l.compte !== false ? null : MOTS_COUT_HAUSSES.hors_unite);

/** Les achats du détail avec leur carnet, du plus ancien au plus récent. `detail` : { carnets, lignes, factures } (lireDetailCout). */
function achatsDuDetail({ carnets, lignes }) {
  const parId = new Map(carnets.map((c) => [String(c.carnet_id), c]));
  return lignes.filter((l) => parId.has(String(l.carnet_id))).map((l) => ({ l, carnet: parId.get(String(l.carnet_id)) }))
    .sort((a, b) => String(a.l.date_achat).localeCompare(String(b.l.date_achat)) || String(a.carnet.designation ?? '').localeCompare(String(b.carnet.designation ?? ''), 'fr') || String(a.l.ligne_id).localeCompare(String(b.l.ligne_id)));
}

/** Le total : la somme des carnets lus (la même que le chiffre du titre) ; null si aucun article n'a de montant. */
export function totalDetail({ carnets }) {
  const connus = carnets.map((c) => nombre(c.total_euros)).filter((v) => v !== null);
  return connus.length ? connus.reduce((t, v) => t + cents(v), 0) / 100 : null;
}

/**
 * Les lignes de la bulle : [{ mois, article, achete, reference, note, paye, enPlus, baisse, raison }] (textes ; null = « – ⓘ » avec `raison`). Les achats du même article, au même prix, le même mois,
 * tiennent sur une ligne (leurs quantités et leurs montants s'additionnent) ; le fichier exporté garde un achat par ligne.
 */
export function lignesBulle(detail) {
  const groupes = new Map();
  for (const { l, carnet } of achatsDuDetail(detail)) {
    const raison = raisonAchat(l);
    const cle = [cleMois(l.date_achat), carnet.carnet_id, l.unite_normalisee, l.prix_paye, raison ? 'x' : ''].join('|');
    const g = groupes.get(cle) ?? { mois: cleMois(l.date_achat), carnet, unite: l.unite_normalisee, prixPaye: l.prix_paye, raison, quantite: 0, cents: 0 };
    const q = nombre(l.quantite);
    g.quantite = q === null || g.quantite === null ? null : g.quantite + q;
    if (!raison) g.cents += cents(nombre(l.montant));
    groupes.set(cle, g);
  }
  return [...groupes.values()].map((g) => ({ mois: nomMois(g.mois), article: g.carnet.designation ?? g.carnet.reference ?? null, achete: quantite(g.quantite, g.unite), reference: prix(g.carnet.prix_reference),
    note: notePremierAchat(g.carnet), paye: prix(g.prixPaye), enPlus: g.raison ? null : montantBulle(g.cents / 100), baisse: !g.raison && g.cents < 0, raison: g.raison }));
}
/** « 40 € », « −12,50 € » : les centimes seulement quand il y en a. */
export const montantBulle = (v) => formater(v, Number.isInteger(v) ? 'euros0' : 'euros2').replace(/^-/, '−');

const sansAccents = (t) => String(t ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '');
export const nomFichier = (nom, annee, jour) => `cout-de-la-hausse-${sansAccents(nom).toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '') || 'detail'}-depuis-${debutAnnee(annee)}-${jour}.csv`;
/** Le fichier exporté : un achat par ligne, puis le total. { nom, entetes, lignes } à passer à construireCsv. */
export function fichierDetail(detail, { nom, annee, jour }) {
  const chiffre = (v, decimales = 2) => (nombre(v) === null ? '' : { nombre: nombre(v), decimales });
  // Un prix de quelques millièmes garde ses 4 décimales (celles de la base).
  const cellulePrix = (v) => (nombre(v) === null ? '' : chiffre(v, Math.abs(nombre(v) * 100 - Math.round(nombre(v) * 100)) < 1e-6 ? 2 : 4));
  const lignes = achatsDuDetail(detail).map(({ l, carnet }) => {
    const raison = raisonAchat(l);
    return [dateCourte(l.date_achat), detail.factures.get(String(l.facture_id)) ?? '', carnet.reference ?? '', carnet.designation ?? '', chiffre(l.quantite, 3), libelleUniteAchat(l.unite_normalisee), cellulePrix(carnet.prix_reference),
      cellulePrix(l.prix_paye), raison ? '' : chiffre(l.montant), [notePremierAchat(carnet) && majuscule(notePremierAchat(carnet)), raison].filter(Boolean).join(' ; ')];
  });
  const total = totalDetail(detail);
  return { nom: nomFichier(nom, annee, jour), entetes: ['Date', 'Facture', 'Référence', 'Article', 'Acheté', 'Unité', `Prix au 1er janvier ${annee} (€)`, 'Prix payé (€)', 'En plus (€)', 'Remarque'],
    lignes: [...lignes, ['Total', '', '', '', '', '', '', '', total ?? '', libelleCout(annee)]] };
}
