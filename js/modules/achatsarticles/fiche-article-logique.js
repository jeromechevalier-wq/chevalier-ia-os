// Fiche d'un article interne (onglets à deux niveaux, rang 3 sur 4, dessins validés le 05/12/2026) : LOGIQUE PURE, sans base ni écran. Tout ce que la fiche et l'article lu affichent se calcule ICI
// à partir de ce que les lectures du module ont déjà rendu (liste des articles, lignes d'achat de la vue v_td_prix_lignes, surcoût de la vue v_hausses_cartes) : aucune nouvelle lecture, aucune vue, aucune porte.
// FORMULES (relues dans le code, règle de cohérence entre les écrans) :
//  - moins cher / écart : `comparerPrix` de association.js (la fenêtre « Groupe » : dernier prix net de la période × coefficient enregistré) ; écart rouge dès `SEUIL_ECART_FORT` (5 %, ecarts.js) sur le
//    pourcentage ARRONDI à 0,1 % (comme `bandeEcartForte`), le même seuil que Prix et hausses ;
//  - dépense d'un fournisseur : somme des montants HT des lignes de la période de l'espace (la lettre est celle de `lettresDuGroupe`, classée par cette même dépense) ;
//  - « en trop / an » : `surcout_an` de la base (v_hausses_cartes), arrondi par `arrondiSurcout` ; seulement si la base compare le même moins cher (même règle que `bilanSurcoutGroupe`, cas G2) ;
//  - prix moyen : dépense de la période ÷ quantité de la période en unité de l'article interne (quantité ÷ coefficient, ou montant ÷ prix en unité de référence de la base).
import { estLienValide, comparerPrix } from './association.js';
import { arrondiSurcout, ecartFort } from '../achatscommun/ecarts.js';
import { lettresDuGroupe } from '../achatscommun/lettres.js';
import { chiffresPrix, seriesGroupe } from '../achatscommun/courbe-prix.js';
import { euros } from './formats.js';

export const TEXTE_ARTICLE_INTROUVABLE = 'Cet article est introuvable : il a peut-être été retiré ou n’est plus groupé.';
export const TEXTE_LECTURE_FICHE_IMPOSSIBLE = 'Impossible de charger cet article. Vérifie ta connexion, puis réessaie.';
export const TEXTE_CHARGEMENT_FICHE = 'Chargement de l’article…';
export const TEXTE_LU_INTROUVABLE = 'Cet article du fournisseur est introuvable : il a peut-être été retiré du groupe.';
/** Les bulles « – ⓘ » de la fiche (règle du 02/12/2026) : chaque case sans valeur dit pourquoi. */
export const BULLES_FICHE_ARTICLE = Object.freeze({
  conclusion: 'Pas assez de données pour comparer : il faut au moins deux fournisseurs avec un prix sur la période.',
  prix: 'Pas encore de prix : aucune ligne de facture acceptée pour cet article.',
  ecart: 'Écart non calculable : il faut un prix de cet article et un autre fournisseur à comparer.',
  depense: 'Aucun achat de cet article sur la période.',
  surcout: 'Pas assez de données pour le calculer : moins de 3 mois d’achats, ou la base ne compare pas le même moins cher.',
  surcoutNonLu: 'Pas disponible pour l’instant : le surcoût n’a pas pu être lu.',
  moyen: 'Prix moyen non calculable : aucun achat sur la période.',
  quantite: 'Quantité non lue sur la facture.',
  chantier: 'Facture sans chantier : relie-la à un chantier depuis la page de la facture.',
  referenceLue: 'Lu sur la facture, ne se modifie pas.',
});

const n2 = (v) => Math.round(v * 100) / 100;
const dansFenetre = (l, f) => !f || (String(l.date_prix).slice(0, 10) >= f.du && String(l.date_prix).slice(0, 10) <= f.au);
const lignePrise = (l) => l.quantite > 0 && l.montant_ht > 0;
/** Quantité d'une ligne en unité de l'article interne : montant ÷ prix en unité de référence de la base ; sans lui, quantité ÷ coefficient. */
const quantiteRef = (l, coef) => (l.prix_unite_reference > 0 ? l.montant_ht / l.prix_unite_reference : coef > 0 ? l.quantite / coef : l.quantite);

/** Les membres VALIDÉS d'un article interne dans la liste de l'écran (une ligne par article du fournisseur). */
export const membresValides = (liste, refId) => (liste ?? []).filter((x) => x.reference?.id === refId && estLienValide(x, refId));

/** Le nom de l'article interne (jamais vide : « Article ») ; texte brut. */
export const nomReference = (reference) => (typeof reference?.nom === 'string' && reference.nom.trim() ? reference.nom.trim() : 'Article');

/** Une lettre et sa couleur (rang) : { lettre, rang } ; « ? » si l'article n'est pas dans le groupe. */
export const lettreDe = (lettres, id) => lettres?.get(id) ?? { lettre: '?', rang: 0, depense: 0 };

/**
 * Le modèle de la fiche. `liste` : la liste construite par construireListe ; `refId` : l'article interne ; `lignes` : lignes d'achat de la vue (lireLignesFiche) ; `surcouts` : Map id -> ligne de v_hausses_cartes
 * ou null (lecture impossible) ; `fenetre` : { du, au } (la période de l'espace) ; `periodeMois`. Rend null si l'article interne n'a aucun membre validé (introuvable).
 */
export function modeleFiche({ liste, refId, lignes = [], surcouts = null, fenetre = null, periodeMois = 12 }) {
  const membres = membresValides(liste, refId);
  if (membres.length === 0) return null;
  const reference = membres[0].reference;
  const duGroupe = lignes.filter((l) => membres.some((x) => x.article.id === l.article_fournisseur_id));
  const enFenetre = duGroupe.filter((l) => dansFenetre(l, fenetre));
  const lettres = lettresDuGroupe(membres.map((x) => ({ article_fournisseur_id: x.article.id, fournisseur: x.fournisseur })), duGroupe, fenetre);
  const saisies = Object.fromEntries(membres.map((x) => [x.article.id, { coche: true, coefficient: String(x.rapprochement.coefficient) }]));
  const derniersNets = new Map(membres.map((x) => [x.article.id, chiffresPrix(enFenetre.filter((l) => l.article_fournisseur_id === x.article.id))?.prix_dernier ?? null]));
  const comparaison = comparerPrix(membres, saisies, derniersNets);
  const net = (x) => derniersNets.get(x.article.id) ?? x.stats.dernierPrix;
  const prixDe = (x) => { const p = net(x); return p === null || p === undefined ? null : p * x.rapprochement.coefficient; };
  const prixMin = comparaison ? Math.min(...comparaison.ids.map((id) => prixDe(membres.find((x) => x.article.id === id)))) : null;
  const cartes = surcouts instanceof Map ? surcouts : null;
  const rows = membres.map((x) => {
    const id = x.article.id;
    const l = lettreDe(lettres, id);
    const siennes = enFenetre.filter((y) => y.article_fournisseur_id === id);
    const p = prixDe(x);
    const compare = !!comparaison && comparaison.ids.includes(id);
    const moinsCher = !!comparaison && comparaison.moinsChers.includes(id);
    let ecart = null;
    if (compare && !moinsCher && prixMin > 0) {
      const pct = Math.round(((p - prixMin) / prixMin) * 1000) / 10;
      ecart = { euros: p - prixMin, pct, fort: ecartFort(pct) };
    }
    // « En trop / an » : la base compare-t-elle le même moins cher ? Le moins cher lui-même : 0 €.
    let enTrop = { manque: true, lecture: cartes === null };
    if (moinsCher) enTrop = { valeur: 0 };
    else if (compare) {
      const c = cartes?.get(id);
      if (c && c.article_moins_cher_id === comparaison.idMin && c.article_reference_id === refId && Number.isFinite(c.surcout_an)) enTrop = { valeur: arrondiSurcout(c.surcout_an), brut: c.surcout_an };
    }
    return {
      id, lettre: l.lettre, rang: l.rang, fournisseur: x.fournisseur, designation: x.article.designation, reference: x.article.reference ?? null, unite: x.article.unite ?? null,
      coefficient: x.rapprochement.coefficient, prixNet: net(x) ?? null, prix: p, ecart, moinsCher, depense: siennes.length ? n2(siennes.reduce((t, y) => t + y.montant_ht, 0)) : null,
      enTrop, quantite: siennes.reduce((t, y) => t + quantiteRef(y, x.rapprochement.coefficient), 0),
    };
  }).sort((a, b) => a.rang - b.rang);
  const unite = reference.unite_reference ?? '';
  // Conclusion (dessin B2) : « C est le moins cher (90 €). Au même volume, tu paies ≈ 100 € de trop par an chez A et B. »
  let conclusion = { manque: true };
  if (comparaison) {
    const min = rows.find((r) => r.id === comparaison.idMin);
    const autres = rows.filter((r) => r.enTrop.valeur > 0).map((r) => r.lettre);
    const total = rows.filter((r) => r.enTrop.valeur > 0).reduce((t, r) => t + r.enTrop.brut, 0);
    const lectureOk = rows.filter((r) => !r.moinsCher && !r.enTrop.manque).length === rows.filter((r) => !r.moinsCher).length;
    conclusion = {
      egal: comparaison.egal, lettre: min?.lettre ?? '', prix: prixMin, autres: lectureOk ? autres : [], total: lectureOk && total > 0 ? arrondiSurcout(total) : null,
    };
  }
  const points = (rows.length ? seriesGroupe(duGroupe, rows.map((r) => ({ article_fournisseur_id: r.id, fournisseur: r.fournisseur, unite_reference: unite, unite: r.unite, coefficient: r.coefficient })), lettres) : []).flatMap((s) => s.points.filter((p) => !fenetre || (p.date >= fenetre.du && p.date <= fenetre.au)).map((p) => ({ ...p, lettre: s.lettre })));
  const plusBas = points.length ? points.reduce((m, p) => (p.prix < m.prix ? p : m)) : null;
  const dernier = points.length ? points.reduce((m, p) => (p.date >= m.date ? p : m)) : null;
  const depenseTotale = n2(enFenetre.filter(lignePrise).reduce((t, l) => t + l.montant_ht, 0));
  const qteTotale = enFenetre.filter(lignePrise).reduce((t, l) => t + quantiteRef(l, membres.find((x) => x.article.id === l.article_fournisseur_id)?.rapprochement.coefficient ?? 1), 0);
  const surcoutTotal = rows.filter((r) => r.enTrop.brut).reduce((t, r) => t + r.enTrop.brut, 0);
  return {
    refId, reference, nom: nomReference(reference), unite, membres: rows, comparaison, conclusion, lettres, periodeMois,
    resume: {
      groupe: rows.length, prixMoyen: qteTotale > 0 ? depenseTotale / qteTotale : null, plusBas: plusBas ? { prix: plusBas.prix, lettre: plusBas.lettre } : null,
      dernier: dernier ? { prix: dernier.prix, lettre: dernier.lettre, date: dernier.date } : null, achete: depenseTotale > 0 ? { montant: depenseTotale, quantite: Math.round(qteTotale * 100) / 100 } : null,
      surcout: comparaison && !comparaison.egal && rows.some((r) => r.enTrop.brut) ? arrondiSurcout(surcoutTotal) : comparaison?.egal ? 0 : null,
    },
    series: rows.length ? seriesGroupe(duGroupe, rows.map((r) => ({ article_fournisseur_id: r.id, fournisseur: r.fournisseur, unite_reference: unite, unite: r.unite, coefficient: r.coefficient })), lettres) : [],
  };
}

/** Initiales de l'article pour la pastille (« Ciment gris 35 kg » -> « CG ») ; jamais vide. */
export function initialesArticle(nom) {
  const mots = String(nom ?? '').replace(/[^\p{L}\p{N} ]/gu, ' ').split(/\s+/).filter(Boolean);
  const i = (mots.length > 1 ? mots[0][0] + mots[1][0] : (mots[0] ?? 'A').slice(0, 2)).toUpperCase();
  return i || 'A';
}

/** La phrase de conclusion, en texte simple (les lettres sont mises en pastille par l'écran ; ce texte sert aux tests, au nom accessible et à l'export). */
export function texteConclusion(c, unite = '') {
  if (!c || c.manque) return '';
  const u = unite ? ` / ${unite}` : '';
  if (c.egal) return `Les fournisseurs sont au même prix (${euros(c.prix)}${u}).`;
  const base = `${c.lettre} est le moins cher (${euros(c.prix)}${u}).`;
  if (!c.total) return base;
  return `${base} Au même volume, tu paies ≈ ${euros(c.total)} de trop par an chez ${c.autres.join(' et ')}.`;
}

/** Les lignes d'achat d'UN article du fournisseur, de la plus récente à la plus ancienne, pour le sous-onglet « article lu » : { id (ligne), facture, numero, date, quantite, chantier, prix (net) }. */
export function lignesDeLu(lignes, articleId) {
  return lignes.filter((l) => l.article_fournisseur_id === articleId && lignePrise(l))
    .map((l) => ({ id: l.ligne_id, facture: l.facture_id, numero: l.numero, date: String(l.date_prix).slice(0, 10), quantite: l.quantite, unite: l.unite, chantier: l.chantier, chantierId: l.chantier_id, prix: l.montant_ht / l.quantite, montant: l.montant_ht }))
    .sort((a, b) => b.date.localeCompare(a.date) || String(a.id).localeCompare(String(b.id)));
}

/** « 6 sacs en tout » : la somme des quantités des lignes (une seule unité, sinon sans unité). */
export function totalQuantites(lignesLu) {
  if (lignesLu.length === 0) return null;
  const total = Math.round(lignesLu.reduce((t, l) => t + l.quantite, 0) * 1000) / 1000;
  const unites = new Set(lignesLu.map((l) => (l.unite ?? '').trim()).filter(Boolean));
  return { total, unite: unites.size === 1 ? [...unites][0] : '' };
}
