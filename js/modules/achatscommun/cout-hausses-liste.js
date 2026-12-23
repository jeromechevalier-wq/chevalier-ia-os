// Code partagé des modules Achats (machine à calculer les hausses, étapes 5 et 6) : « Coût de la hausse depuis le 01/01/.. » dans les LISTES (Fournisseurs, Articles) et sur les cartes du Kanban.
// LOGIQUE PURE (testée par node) : aucun écran, aucun réseau. Les montants et les pourcentages viennent des carnets de la base (migration 137) ; rien n'est recalculé ici, sauf la ligne d'un
// article interne, dont la base n'a pas de total : la somme de ses articles et la moyenne de leurs pourcentages pondérée par la dépense (la règle de v_carnets_hausses_fournisseurs, spec Q6).
// Une colonne par date de départ, nommée par son année (« cout2026 »). Exemple à 100 € : 300 € dépensés à +10 % et 100 € à +30 % : +15 %. Une valeur inconnue reste vide avec sa raison, jamais 0.
import { formater, nombre } from './formats-prix.js';
import { MOTS_COUT_HAUSSES, dateCourte, raisonCarnet, raisonFournisseur } from './cout-hausses-mots.js';
import { jourParis } from './qui-quand.js';

/** L'année en cours (jour de Paris), lue une fois au chargement : colonnes, tris, filtre et adresse parlent tous de la même. */
export const ANNEE_COUT = Number(jourParis(new Date().toISOString()).slice(0, 4));
/**
 * LE SEUL ENDROIT qui dit la date de départ PAR DÉFAUT du coût des hausses : le 1er janvier de cette année-là, partout où un seul montant est montré (filtre et priorité des Fournisseurs, vue
 * « Négociations », cartes du Kanban, fiches). Validé le 23/12/2026 : le 1er janvier de l’année PRÉCÉDENTE (au moins douze mois visibles, même en février) ; avance seul chaque 1er janvier.
 */
export const ANNEE_COUT_DEFAUT = ANNEE_COUT - 1;
/** La base n'ouvre jamais de carnet plus ancien (137, carnets_annee_plancher). */
const ANNEES_CARNETS = 10;
export const idCout = (annee) => `cout${annee}`;
/** L'année d'un identifiant de colonne ou de tri (« cout2026 »), ou null. */
export const anneeDeCout = (id) => { const x = /^cout(\d{4})$/.exec(String(id ?? '')); return x ? Number(x[1]) : null; };
export const estCout = (id) => anneeDeCout(id) !== null;
export const debutAnnee = (annee) => `${annee}-01-01`;

export const TITRE_COUT = 'Coût de la hausse';
export const depuisCout = (annee) => `depuis le ${dateCourte(debutAnnee(annee))}`;
export const libelleCout = (annee) => `${TITRE_COUT} ${depuisCout(annee)}`;
export const TEXTE_COUT_EN_LECTURE = 'Coût de la hausse en cours de lecture';
export const TEXTE_COUT_TROP = 'Coût de la hausse non affiché : la liste est trop longue pour être lue en entier. Aucun total partiel n’est montré.';
export const infoCoutFournisseur = (annee) => `Ce que les hausses de ce fournisseur ont coûté sur les achats réels ${depuisCout(annee)}, comparés au prix de chaque article à cette date.`;
export const infoCoutArticle = (annee) => `Ce que les hausses de cet article ont coûté sur les achats réels ${depuisCout(annee)}, comparés à son prix à cette date. Pour un article interne : la somme de ses articles.`;

/** La colonne d'une année. Les deux plus récentes se montrent d'elles-mêmes ; les autres se cochent dans « Colonnes ». */
export const colonneCout = (annee) => ({ id: idCout(annee), libelle: libelleCout(annee), tri: idCout(annee), cout: annee, sansFiltre: annee !== ANNEE_COUT_DEFAUT, surDemande: annee < ANNEE_COUT - 1 });
/** Les identifiants montrés par défaut, la date la plus récente d'abord. */
export const COUTS_PAR_DEFAUT = Object.freeze([idCout(ANNEE_COUT), idCout(ANNEE_COUT - 1)]);
/** Les tris possibles : un par carnet que la base peut avoir. Seules les deux dates récentes sont dans le menu « Trier par » (les autres : clic sur l'en-tête de leur colonne). */
export const CRITERES_TRI_COUT = Object.freeze(Array.from({ length: ANNEES_CARNETS + 1 }, (_, i) => ANNEE_COUT - i)
  .map((annee) => Object.freeze({ id: idCout(annee), libelle: libelleCout(annee), sens: 'desc', ...(annee < ANNEE_COUT - 1 ? { menu: false } : {}) })));
/** Les tris d'avant (« Surcoût sur un an », « Hausse sur un an ») : ignorés sans erreur ; une vue enregistrée qui les cite s'ouvre avec le tri de départ. */
export const TRIS_RETIRES = Object.freeze(['surcout', 'hausse']);
export const triRetire = (t) => TRIS_RETIRES.includes(t?.critere) && (t.sens === 'asc' || t.sens === 'desc');

/** Les années des carnets lus (ou connues : `lus.annees`), la plus récente d'abord ; les deux années montrées par défaut y sont toujours. */
export function anneesDesCouts(lus) {
  const annees = new Set([ANNEE_COUT, ANNEE_COUT - 1, ...(lus?.annees ?? [])]);
  for (const l of lus?.lignes ?? []) { const a = Number(String(l.date_depart ?? '').slice(0, 4)); if (Number.isInteger(a) && a > 0 && a <= ANNEE_COUT) annees.add(a); }
  return [...annees].sort((a, b) => b - a);
}
/** Ajoute à `colonnes` (le tableau de l'écran, complété sur place) les dates plus anciennes que les carnets lus connaissent, après la dernière colonne de coût. */
export function completerColonnes(colonnes, lus) {
  for (const annee of anneesDesCouts(lus)) {
    if (colonnes.some((c) => c.id === idCout(annee))) continue;
    colonnes.splice(colonnes.findLastIndex((c) => c.cout > annee) + 1, 0, colonneCout(annee));
  }
}

const parLecture = new WeakMap();
const lignesDe = (lus, champ, id) => {
  if (!lus) return [];
  if (!parLecture.has(lus)) {
    const index = new Map();
    for (const l of lus.lignes ?? []) { const cle = String(l[champ]); if (!index.has(cle)) index.set(cle, []); index.get(cle).push(l); }
    parLecture.set(lus, index);
  }
  return parLecture.get(lus).get(String(id)) ?? [];
};
const deLAnnee = (lignes, annee) => lignes.find((l) => String(l.date_depart).slice(0, 10) === debutAnnee(annee)) ?? null;

/** Pourquoi rien n'est là quand les carnets ne sont pas lus ; null quand ils le sont. */
export function raisonCoutNonLu(lus) {
  switch (lus?.lecture) {
    case 'ok': return null;
    case 'absente': return MOTS_COUT_HAUSSES.pas_installe;
    case 'trop': return TEXTE_COUT_TROP;
    default: return MOTS_COUT_HAUSSES.lecture_impossible;
  }
}
const manque = (raison) => ({ etat: 'manque', euros: null, pourcentage: null, sans: 0, raison });
const EN_LECTURE = Object.freeze({ etat: 'lecture', euros: null, pourcentage: null, sans: 0, raison: null });
/** Les articles sans calcul d'un total (M4). */
const raisonSans = (n, annee) => (n > 0 ? `${n} article${n > 1 ? 's' : ''} sans achat ${depuisCout(annee)} ${n > 1 ? 'ne sont pas comptés' : 'n’est pas compté'}.` : null);
const reunir = (textes) => textes.filter(Boolean).join(' ') || null;
/** Les cases avant les carnets : en lecture, ou pas lus ; null quand on peut lire une ligne. */
const avantLesCarnets = (lus, annee) => {
  if (lus === undefined) return EN_LECTURE;
  const r = raisonCoutNonLu(lus);
  if (r) return manque(r);
  if (!lus.lues || lus.lues.includes(annee)) return null;
  return lus.autres ? manque(raisonCoutNonLu({ lecture: lus.autres })) : EN_LECTURE; // une date pas encore lue ; `autres` (export) : pourquoi elle n'a pas pu l'être
};
/** Les dates de `annees` que `lus` n'a pas ; [] quand il les a toutes, ou quand rien n'est lu. */
export const anneesManquantes = (lus, annees) => (lus?.lecture === 'ok' && lus.lues ? annees.filter((a) => !lus.lues.includes(a)) : []);
/** `lus` complété d'une lecture d'autres dates (export) ; une lecture ratée laisse ces dates vides avec leur raison. */
export const avecAutresDates = (lus, r) => (r?.lecture === 'ok' ? { ...lus, lignes: [...lus.lignes, ...r.lignes], lues: [...lus.lues, ...r.lues] } : { ...lus, autres: r?.lecture ?? 'panne' });

/**
 * La case d'un FOURNISSEUR : { etat: 'lecture' | 'manque' | 'montant', euros, pourcentage (null = inconnu), sans (articles sans calcul), raison (le texte du ⓘ, ou null) }.
 * `lus` : undefined (en lecture) ou le résultat de lireCoutsFournisseurs.
 */
export function coutFournisseur(lus, fournisseurId, annee = ANNEE_COUT_DEFAUT) {
  const avant = avantLesCarnets(lus, annee);
  if (avant) return avant;
  const lignes = lignesDe(lus, 'fournisseur_id', fournisseurId);
  const l = deLAnnee(lignes, annee);
  const euros = nombre(l?.total_euros);
  if (euros === null) return manque(raisonFournisseur(l, lignes.length ? debutAnnee(annee) : null));
  const sans = nombre(l.nb_articles_sans_calcul) ?? 0;
  return { etat: 'montant', euros, pourcentage: nombre(l.pourcentage), sans, raison: reunir([raisonFournisseur(l), raisonSans(sans, annee)]) };
}

/** La case d'un ARTICLE (même forme). */
export function coutArticle(lus, articleId, annee = ANNEE_COUT_DEFAUT) {
  const avant = avantLesCarnets(lus, annee);
  if (avant) return avant;
  const lignes = lignesDe(lus, 'article_fournisseur_id', articleId);
  const l = deLAnnee(lignes, annee);
  if (!l) return manque(lignes.length ? `Aucun coût calculé pour cet article ${depuisCout(annee)}.` : MOTS_COUT_HAUSSES.article_sans_carnet);
  const euros = nombre(l.total_euros);
  const raison = raisonCarnet(l);
  if (euros === null) return manque(raison ?? MOTS_COUT_HAUSSES.article_sans_carnet);
  return { etat: 'montant', euros, pourcentage: nombre(l.pourcentage), sans: 0, raison };
}

/** La case d'un ARTICLE INTERNE : la somme de ses articles calculés ; le pourcentage pondéré par la dépense de chacun depuis la date (Q6). */
export function coutGroupe(lus, articlesIds, annee = ANNEE_COUT_DEFAUT) {
  const avant = avantLesCarnets(lus, annee);
  if (avant) return avant;
  const lignes = articlesIds.map((id) => deLAnnee(lignesDe(lus, 'article_fournisseur_id', id), annee));
  const calculees = lignes.filter((l) => nombre(l?.total_euros) !== null);
  if (!calculees.length) return manque(`Aucun article avec un coût calculé ${depuisCout(annee)}.`);
  const peses = calculees.map((l) => ({ p: nombre(l.pourcentage), d: nombre(l.depense_ht) })).filter((x) => x.p !== null && x.d !== null);
  const poids = peses.reduce((t, x) => t + x.d, 0);
  const pourcentage = poids !== 0 ? Math.round((peses.reduce((t, x) => t + x.p * x.d, 0) / poids) * 100) / 100 : null;
  const sans = lignes.length - calculees.length;
  return { etat: 'montant', euros: calculees.reduce((t, l) => t + Math.round(nombre(l.total_euros) * 100), 0) / 100, pourcentage, sans,
    raison: reunir([pourcentage === null ? MOTS_COUT_HAUSSES.sans_pourcentage : null, raisonSans(sans, annee)]) };
}

/** Ce que le tri et les filtres comparent : le montant exact, ou null (toujours en dernier). */
export const valeurCout = (c) => (c?.etat === 'montant' ? c.euros : null);

const avecMoins = (t) => t.replace(/^-/, '−');
/** « 220 € », « −12 € », « moins de 1 € » (jamais un « 0 € » pour un montant qui n'est pas nul). */
export const texteEuros = (v) => (v !== 0 && Math.abs(v) < 0.5 ? (v > 0 ? 'moins de 1 €' : 'baisse de moins de 1 €') : avecMoins(formater(v, 'euros0')));
/** « +10 % », « −2 % », « 0 % ». */
export const textePourcentage = (v) => { const a = Math.round(v * 10) / 10; return `${a > 0 ? '+' : ''}${avecMoins(formater(a === 0 ? 0 : a, 'pourcent1'))}`; };
export const enBaisse = (c) => c.etat === 'montant' && c.euros < 0;

/** Les en-têtes et les cases d'un fichier exporté, pour les années données : deux colonnes de chiffres par date. Un manque laisse les cases vides ; `remarque` dit pourquoi, en toutes lettres. */
export const entetesCout = (annees) => annees.flatMap((a) => [`${libelleCout(a)} (€)`, `${libelleCout(a)} (%)`]);
export function exportCout(coutDe, annees) {
  const cases = annees.map((annee) => ({ annee, c: coutDe(annee) }));
  const parties = cases.filter(({ c }) => c.raison).map(({ annee, c }) => ({ annee, texte: c.raison }));
  // Une cause commune à toutes les dates (carnets pas lus) n'est écrite qu'une fois.
  const seule = parties.length === cases.length && new Set(parties.map((p) => p.texte)).size === 1;
  return { valeurs: cases.flatMap(({ c }) => [c.euros, c.pourcentage]),
    remarque: seule ? (/coût des hausses/i.test(parties[0].texte) ? parties[0].texte : `${TITRE_COUT} : ${parties[0].texte}`) : parties.map((p) => `${libelleCout(p.annee)} : ${p.texte}`).join(' ; ') };
}
