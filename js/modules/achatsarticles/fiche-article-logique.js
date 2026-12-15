// Fiche d'un article interne (onglets à deux niveaux, rang 3 sur 4, dessins validés le 05/12/2026) : LOGIQUE PURE, sans base ni écran. Tout ce que la fiche et l'article lu affichent se calcule ICI
// à partir de ce que les lectures du module ont déjà rendu (liste des articles, lignes d'achat de la vue v_td_prix_lignes, surcoût de la vue v_hausses_cartes) : aucune nouvelle lecture, aucune vue, aucune porte.
// FORMULES (relues dans le code, règle de cohérence entre les écrans) :
//  - moins cher / écart : `comparerPrix` de association.js (la fenêtre « Groupe » : dernier prix net de la période × coefficient enregistré) ; écart rouge dès `SEUIL_ECART_FORT` (5 %, ecarts.js) sur le
//    pourcentage ARRONDI à 0,1 % (comme `bandeEcartForte`), le même seuil que Prix et hausses ;
//  - dépense d'un fournisseur : somme des montants HT des lignes PRISES (quantité et montant positifs) de la période de l'espace (la lettre est celle de `lettresDuGroupe`, classée par la dépense de toutes les lignes) ; « Dépensé » et « Acheté » comptent les mêmes lignes ;
//  - « en trop / an » : `surcout_an` de la base (v_hausses_cartes), arrondi par `arrondiSurcout` ; seulement si la base compare le même moins cher ET sur la même période (mêmes règles que `bilanSurcoutGroupe`, cas G2 et G3) ;
//  - surcoût TOTAL du groupe (conclusion ET Résumé) : UN SEUL calcul, `bilanSurcoutGroupe` (la même fonction que la fenêtre « Groupe ») ; somme incomplète : « au moins ≈ X € » ; impossible : « – ⓘ » ;
//  - prix moyen : dépense de la période ÷ quantité de la période en unité de l'article interne (quantité ÷ coefficient, ou montant ÷ prix en unité de référence de la base).
import { estLienValide, comparerPrix, bilanSurcoutGroupe } from './association.js';
import { ecartDe, enTropDe } from './comparaison-groupe-logique.js';
import { lettresDuGroupe } from '../achatscommun/lettres.js';
import { chiffresPrix, seriesGroupe } from '../achatscommun/courbe-prix.js';
import { formater } from '../achatscommun/formats-prix.js';

export const TEXTE_ARTICLE_INTROUVABLE = 'Cet article est introuvable : il a peut-être été retiré ou n’est plus groupé.';
export const TEXTE_LECTURE_FICHE_IMPOSSIBLE = 'Impossible de charger cet article. Vérifie ta connexion, puis réessaie.';
export const TEXTE_CHARGEMENT_FICHE = 'Chargement de l’article…';
export const TEXTE_LU_INTROUVABLE = 'Cet article fournisseur est introuvable : il a peut-être été retiré de l’article interne.';
/** L'article seul (jamais rapproché), ouvert dans son onglet (07/12/2026). */
export const TEXTE_SEUL_INTROUVABLE = 'Cet article fournisseur est introuvable.';
export const BULLE_PAS_RAPPROCHE = 'Pas encore rapproché : coche cet article dans la liste des articles.';
export const BULLE_UNITES_MELANGEES = 'Pas assez de données pour le calculer : les factures n’emploient pas la même unité.';
export const BULLE_SANS_VILLE = 'Aucune ville ni agence lue sur les factures de cet article.';
/** Le ⓘ de la courbe d'UN article (le texte commun parle de plusieurs fournisseurs). */
export const texteInfoCourbeArticle = (unite) => `Le prix de cet article en euros ${unite ? `par ${unite}` : 'à l’unité'}, sur la période de l’espace.`;
/** Les bulles « – ⓘ » de la fiche (règle du 02/12/2026) : chaque case sans valeur dit pourquoi. */
export const BULLES_FICHE_ARTICLE = Object.freeze({
  conclusion: 'Pas assez de données pour comparer : il faut au moins deux fournisseurs avec un prix sur la période.',
  prix: 'Pas encore de prix : aucune ligne de facture acceptée pour cet article.',
  ecart: 'Écart non calculable : il faut un prix de cet article et un autre fournisseur à comparer.',
  depense: 'Aucun achat de cet article sur la période.',
  surcout: 'Pas assez de données pour le calculer : moins de 3 mois d’achats, la base ne compare pas le même moins cher, ou elle calcule sur une autre période.',
  achatsNonLus: 'Pas disponible pour l’instant : les achats n’ont pas pu être lus.',
  prixSansQuantite: 'Prix non calculable : quantité absente ou nulle sur la facture (avoir ?).',
  surcoutNonLu: 'Pas disponible pour l’instant : le surcoût n’a pas pu être lu.',
  moyen: 'Prix moyen non calculable : aucun achat sur la période.',
  etatIllisible: 'L’état de cet article n’a pas pu être lu pour l’instant. Recharge la fiche.',
  quantite: 'Quantité non lue sur la facture.',
  chantier: 'Facture sans chantier : relie-la à un chantier depuis la page de la facture.',
  referenceLue: 'Lu sur la facture, ne se modifie pas.',
});

const n2 = (v) => Math.round(v * 100) / 100;
/** C3-2b : le contenu d'un lien est connu si son coefficient est un nombre plus grand que 0 (la base l'exige aujourd'hui ; le cas « inconnu » est préparé). */
export const contenuConnu = (c) => { const k = typeof c === 'string' && c.trim() !== '' ? Number(c) : c; return typeof k === 'number' && Number.isFinite(k) && k > 0; };
const dansFenetre = (l, f) => !f || (String(l.date_prix).slice(0, 10) >= f.du && String(l.date_prix).slice(0, 10) <= f.au);
const lignePrise = (l) => l.quantite > 0 && l.montant_ht > 0;
/** Quantité d'une ligne en unité de l'article interne : montant ÷ prix en unité de référence de la base ; sans lui, quantité ÷ coefficient. */
const quantiteRef = (l, coef) => (l.prix_unite_reference > 0 ? l.montant_ht / l.prix_unite_reference : coef > 0 ? l.quantite / coef : l.quantite);

/** Les membres VALIDÉS d'un article interne dans la liste de l'écran (une ligne par article du fournisseur). */
export const membresValides = (liste, refId) => (liste ?? []).filter((x) => x.reference?.id === refId && estLienValide(x, refId));

/** Le nom de l'article interne (jamais vide : « Article ») ; texte brut. */
export const nomReference = (reference) => (typeof reference?.nom === 'string' && reference.nom.trim() ? reference.nom.trim() : 'Article interne');

/** Une lettre et sa couleur (rang) : { lettre, rang } ; « ? » si l'article n'est pas dans le groupe. */
export const lettreDe = (lettres, id) => lettres?.get(id) ?? { lettre: '?', rang: 0, depense: 0 };

/**
 * Le modèle de la fiche. `liste` : la liste construite par construireListe ; `refId` : l'article interne ; `lignes` : lignes d'achat de la vue (lireLignesFiche) ; `surcouts` : Map id -> ligne de v_hausses_cartes
 * ou null (lecture impossible) ; `fenetre` : { du, au } (la période de l'espace) ; `periodeMois`. Rend null si l'article interne n'a aucun membre validé (introuvable).
 */
export function modeleFiche({ liste, refId, lignes = [], surcouts = null, fenetre = null, periodeMois = 12, automatiques = [] }) {
  const membres = membresValides(liste, refId);
  if (membres.length === 0) return null;
  const reference = membres[0].reference;
  const duGroupe = lignes.filter((l) => membres.some((x) => x.article.id === l.article_fournisseur_id));
  const enFenetre = duGroupe.filter((l) => dansFenetre(l, fenetre));
  // Reliés automatiquement : hors comparaison et résumé (liens non validés), mais lettrés avec les autres, comme dans « Prix en hausse ».
  const lignesAutomatiques = (automatiques ?? []).filter((l) => !membres.some((x) => x.article.id === l.article_fournisseur_id));
  const autres = [...new Map(lignesAutomatiques.map((l) => [l.article_fournisseur_id, l])).values()];
  const lettres = lettresDuGroupe([...membres.map((x) => ({ article_fournisseur_id: x.article.id, fournisseur: x.fournisseur })), ...autres], [...duGroupe, ...lignesAutomatiques], fenetre);
  const saisies = Object.fromEntries(membres.map((x) => [x.article.id, { coche: true, coefficient: String(x.rapprochement.coefficient) }]));
  const derniersNets = new Map(membres.map((x) => [x.article.id, chiffresPrix(enFenetre.filter((l) => l.article_fournisseur_id === x.article.id))?.prix_dernier ?? null]));
  const comparaison = comparerPrix(membres, saisies, derniersNets);
  const net = (x) => derniersNets.get(x.article.id) ?? x.stats.dernierPrix;
  // C3-2b : un contenu inconnu (coefficient absent, nul ou faux) n'a PAS de prix ramené (jamais « prix × 0 ») : la ligne reste, « – ⓘ » ; comparerPrix l'écarte déjà.
  const prixDe = (x) => { const p = net(x); return p === null || p === undefined || !contenuConnu(x.rapprochement.coefficient) ? null : p * Number(x.rapprochement.coefficient); };
  const prixMin = comparaison ? Math.min(...comparaison.ids.map((id) => prixDe(membres.find((x) => x.article.id === id)))) : null;
  const cartes = surcouts instanceof Map ? surcouts : null;
  const rows = membres.map((x) => {
    const id = x.article.id;
    const l = lettreDe(lettres, id);
    const siennes = enFenetre.filter((y) => y.article_fournisseur_id === id && lignePrise(y));
    const p = prixDe(x);
    const compare = !!comparaison && comparaison.ids.includes(id);
    const moinsCher = !!comparaison && comparaison.moinsChers.includes(id);
    const ecart = compare && !moinsCher ? ecartDe(p, prixMin) : null;
    // « En trop / an » : la base compare-t-elle le même moins cher ? Le moins cher lui-même : 0 € (enTropDe, le MÊME calcul que la fenêtre « Groupe »).
    const enTrop = enTropDe({ id, moinsCher, compare, comparaison, cartes, refId, periodeMois });
    const contenuInconnu = !contenuConnu(x.rapprochement.coefficient);
    return {
      id, lettre: l.lettre, rang: l.rang, fournisseur: x.fournisseur, designation: x.article.designation,
      // 062 : ce qui s'affiche (nom court sinon vrai nom) ; `fournisseur` et `designation` restent les vrais noms.
      fournisseurId: x.article.fournisseur_id ?? null, nomCourt: x.article.nom_court ?? null, designationAffichee: x.designationAffichee ?? x.article.designation, fournisseurAffiche: x.fournisseurAffiche ?? x.fournisseur, reference: x.article.reference ?? null, unite: x.article.unite ?? null,
      coefficient: x.rapprochement.coefficient, prixNet: net(x) ?? null, prix: p, ecart, moinsCher, depense: siennes.length ? n2(siennes.reduce((t, y) => t + y.montant_ht, 0)) : null,
      enTrop, contenuInconnu, quantite: siennes.reduce((t, y) => t + quantiteRef(y, x.rapprochement.coefficient), 0),
      valideLe: x.rapprochement.valide_le ?? null, // C3-2a : un lien validé avant le dernier changement d'unité est marqué sur la fiche
    };
  }).sort((a, b) => a.rang - b.rang);
  const unite = reference.unite_reference ?? '';
  // UN SEUL calcul du surcoût total du groupe, pour la conclusion et le Résumé : celui de la fenêtre « Groupe » (bilanSurcoutGroupe : cas G2 moins cher différent, G3 période différente, G4 lecture ou ligne
  // absente, G5 0 €). Fiche = groupe enregistré : rien à envoyer, tout est validé et coché. Somme incomplète (un article plus cher sans chiffre de la base) : `partiel`, « au moins ≈ X € ».
  const etat = { aEnvoyer: [], sortants: [], coefficientsChanges: [] };
  const bilan = comparaison ? bilanSurcoutGroupe({ comparaison, cartes: cartes ?? null, etat, xs: membres, saisies, refId, periode: periodeMois }) : null;
  const plusChers = comparaison ? comparaison.ids.filter((id) => !comparaison.moinsChers.includes(id)) : [];
  const surcout = (() => {
    if (!comparaison || !bilan) return null;
    if (comparaison.egal) return { valeur: 0, partiel: false, raison: null };
    if (bilan.raison === null) return { valeur: bilan.montant, partiel: bilan.retenus.length < plusChers.length, raison: null };
    if (bilan.raison === 'G5') return { valeur: 0, partiel: false, raison: null };
    return { valeur: null, partiel: false, raison: bilan.raison, lecture: cartes === null };
  })();
  // Conclusion (dessin B2) : « C est le moins cher (90 €). Au même volume, tu paies ≈ 100 € de trop par an chez A et B. »
  let conclusion = { manque: true };
  if (comparaison) {
    const min = rows.find((r) => r.id === comparaison.idMin);
    const autres = rows.filter((r) => r.enTrop.valeur > 0).map((r) => r.lettre);
    conclusion = {
      egal: comparaison.egal, lettre: min?.lettre ?? '', prix: prixMin, autres: surcout?.valeur > 0 ? autres : [], total: surcout?.valeur > 0 ? surcout.valeur : null, partiel: surcout?.partiel === true,
      manqueSurcout: !comparaison.egal && surcout?.valeur === null,
    };
  }
  const points = (rows.length ? seriesGroupe(duGroupe, rows.map((r) => ({ article_fournisseur_id: r.id, fournisseur: r.fournisseur, unite_reference: unite, unite: r.unite, coefficient: r.coefficient })), lettres) : []).flatMap((s) => s.points.filter((p) => !fenetre || (p.date >= fenetre.du && p.date <= fenetre.au)).map((p) => ({ ...p, lettre: s.lettre })));
  const plusBas = points.length ? points.reduce((m, p) => (p.prix < m.prix ? p : m)) : null;
  const dernier = points.length ? points.reduce((m, p) => (p.date >= m.date ? p : m)) : null;
  const depenseTotale = n2(enFenetre.filter(lignePrise).reduce((t, l) => t + l.montant_ht, 0));
  const qteTotale = enFenetre.filter(lignePrise).reduce((t, l) => t + quantiteRef(l, membres.find((x) => x.article.id === l.article_fournisseur_id)?.rapprochement.coefficient ?? 1), 0);
  const rowsAuto = autres.map((l) => {
    const x = (liste ?? []).find((y) => y.article.id === l.article_fournisseur_id);
    const d = lettreDe(lettres, l.article_fournisseur_id);
    return { id: l.article_fournisseur_id, lettre: d.lettre, rang: d.rang, fournisseur: x?.fournisseur ?? l.fournisseur, fournisseurAffiche: x?.fournisseurAffiche ?? x?.fournisseur ?? l.fournisseur, designation: x?.article.designation ?? l.designation, fournisseurId: x?.article.fournisseur_id ?? null, unite: l.unite, coefficient: l.coefficient };
  }).sort((a, b) => a.rang - b.rang);
  const seriesAutomatiques = rowsAuto.length ? seriesGroupe(lignesAutomatiques, rowsAuto.map((r) => ({ article_fournisseur_id: r.id, fournisseur: r.fournisseur, unite_reference: unite, unite: r.unite, coefficient: r.coefficient })), lettres) : [];
  return {
    automatiques: rowsAuto, lignesAutomatiques, seriesAutomatiques, automatiquesNonLus: automatiques === null,
    refId, reference, nom: nomReference(reference), unite, membres: rows, comparaison, conclusion, lettres, periodeMois, bilan,
    resume: {
      groupe: rows.length, prixMoyen: qteTotale > 0 ? depenseTotale / qteTotale : null, plusBas: plusBas ? { prix: plusBas.prix, lettre: plusBas.lettre } : null,
      dernier: dernier ? { prix: dernier.prix, lettre: dernier.lettre, date: dernier.date } : null, achete: depenseTotale > 0 ? { montant: depenseTotale, quantite: Math.round(qteTotale * 100) / 100 } : null,
      surcout, // { valeur, partiel, raison } ou null (pas de comparaison) : le MÊME chiffre que la conclusion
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
  const prix = formater(c.prix, 'prix');
  if (c.egal) return `Les fournisseurs sont au même prix (${prix}${u}).`;
  const base = `${c.lettre} est le moins cher (${prix}${u}).`;
  if (!c.total) return base;
  return `${base} Au même volume, tu paies ${c.partiel ? 'au moins ' : ''}≈ ${formater(c.total, 'euros0')} de trop par an chez ${c.autres.join(' et ')}.`;
}

/**
 * Les lignes d'achat d'UN article du fournisseur, de la plus récente à la plus ancienne, pour le sous-onglet « article lu » : { id (ligne), facture, numero, date, quantite, chantier, prix (net) }.
 * Une ligne sans quantité (≤ 0, par exemple un avoir) RESTE visible : son prix est null (« – ⓘ »), jamais cachée (« une ligne attendue qui disparaît est un bug »).
 */
export function lignesDeLu(lignes, articleId) {
  return lignes.filter((l) => l.article_fournisseur_id === articleId)
    .map((l) => ({ id: l.ligne_id, facture: l.facture_id, numero: l.numero, date: String(l.date_prix).slice(0, 10), quantite: l.quantite, unite: l.unite, chantier: l.chantier, chantierId: l.chantier_id,
      prix: l.quantite > 0 ? l.montant_ht / l.quantite : null, montant: l.montant_ht, prise: lignePrise(l) }))
    .sort((a, b) => b.date.localeCompare(a.date) || String(a.id).localeCompare(String(b.id)));
}

/** « 6 sacs en tout » : la somme des quantités des lignes (une seule unité, sinon sans unité). */
export function totalQuantites(lignesLu) {
  const prises = lignesLu.filter((l) => l.quantite > 0);
  if (prises.length === 0) return null;
  const total = Math.round(prises.reduce((t, l) => t + l.quantite, 0) * 1000) / 1000;
  const unites = new Set(prises.map((l) => (l.unite ?? '').trim()).filter(Boolean));
  return { total, unite: unites.size === 1 ? [...unites][0] : '' };
}

/**
 * Les chiffres d'UN article du fournisseur (article lu et article seul), dans l'unité du FOURNISSEUR (prix net = montant ÷ quantité, sans coefficient), comme le tableau des factures :
 * lignes PRISES de la période ; prix moyen = somme des montants ÷ somme des quantités ; plus bas et dernier = points de la même série que la courbe.
 * Des unités différentes entre les factures : aucun prix ni quantité, pas de courbe (`unitesMelangees`). Une seule unité sur les factures : c'est elle (`unite`), sinon celle de l'article. `series` : celles de la courbe (toutes les dates, la courbe filtre la période).
 */
export function modeleLu({ lignes = [], article, fenetre = null }) {
  const { id, unite = null, lettre = 'A', rang = 0, fournisseur = '' } = article;
  const prises = lignes.filter((l) => l.article_fournisseur_id === id && lignePrise(l));
  const enFenetre = prises.filter((l) => dansFenetre(l, fenetre));
  const lues = new Map(enFenetre.map((l) => String(l.unite ?? '').trim()).filter(Boolean).map((u) => [u.toLowerCase(), u]));
  const unitesMelangees = lues.size > 1;
  const uniteLue = lues.size === 1 ? [...lues.values()][0] : unite;
  const series = unitesMelangees ? [] : seriesGroupe(prises.map((l) => ({ ...l, unite_reference: null })), [{ article_fournisseur_id: id, fournisseur, unite_reference: uniteLue ?? '', unite: uniteLue, coefficient: 1 }], new Map([[id, { lettre, rang }]]));
  const points = (series[0]?.points ?? []).filter((p) => !fenetre || (p.date >= fenetre.du && p.date <= fenetre.au));
  const montant = n2(enFenetre.reduce((t, l) => t + l.montant_ht, 0));
  const quantite = enFenetre.reduce((t, l) => t + l.quantite, 0);
  const dernier = points.length ? points.reduce((m, p) => (p.date >= m.date ? p : m)) : null;
  return {
    prixMoyen: !unitesMelangees && quantite > 0 ? montant / quantite : null,
    plusBas: points.length ? Math.min(...points.map((p) => p.prix)) : null,
    dernier: dernier ? { prix: dernier.prix, date: dernier.date } : null,
    achete: enFenetre.length ? { montant, quantite: unitesMelangees ? null : Math.round(quantite * 100) / 100 } : null,
    unitesMelangees, unite: uniteLue, series,
  };
}
