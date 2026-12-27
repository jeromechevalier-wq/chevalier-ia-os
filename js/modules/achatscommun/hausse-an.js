// Code partagé des modules Achats : « Hausse sur un an », UN seul calcul pour les cartes du Kanban, les listes « Négociations » (Fournisseurs et Articles) et la fiche du fournisseur.
// « Hausse sur un an » = (nouveau prix − ancien prix) × quantité annuelle, par article, puis somme. Ancien prix : le PRIX D'AVANT (v_hausses_passage.prix_avant : le prix du dernier jour d'achat dont le prix diffère du dernier prix, migration 132, le même que la
// zone de décision de « Prix et hausses »), jamais le prix au moment de la décision (déjà augmenté) ni le premier prix de la période. Ce n'est PAS le « Surcoût sur un an » (écart au fournisseur le moins cher).
import { h, iconeInfo, valeurManquante } from '../../os/ui.js';
import { formater } from './formats-prix.js';
import { negociationDe } from './negociations-lignes.js';
import { periodeAchats } from './periode.js';
import { lireTout, lireParLots, TAILLE_LOT, STATUTS_EN_COURS } from './statuts-fournisseurs.js';
import { VUE_NEGOCIATIONS, vueAbsente } from './negociations-donnees.js';
import { TEXTES_A_VERIFIER, lireAVerifier } from './a-verifier.js';
import { VUE_HAUSSES, VUE_HAUSSES_PASSAGE } from './hausses-etat-lecture.js';
import { sansContactsAnnules } from './negociations.js';
import { PHRASE_ESTIMATION, expliquerEnjeu } from './enjeu-mots.js';

export const LIBELLE_HAUSSE = 'Hausse sur un an';
export const RAISON_SANS_NEGOCIATION_ARTICLE = 'Aucune hausse à décider ni négociation sur cet article';
export const RAISON_SANS_NEGOCIATION_FOURNISSEUR = 'Aucune hausse à décider ni négociation chez ce fournisseur';
const jourParis = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Paris' }).format(new Date());

export const BULLE_MONTANT = 'Ce que la hausse coûte en plus par an : (prix d’aujourd’hui − prix d’avant la hausse) × ce que tu achètes en un an.';
export const RAISONS_MONTANT = Object.freeze({
  avant: 'Pas de prix d’avant sur la période',
  apres: 'Pas de prix récent sur la période',
  quantite: 'Quantité annuelle inconnue : pas d’achat sur la période',
  quantiteNulle: 'Quantité annuelle inconnue : les achats de la période font zéro ou moins (avoirs)',
  quantiteNonLue: 'Quantité annuelle pas disponible pour l’instant : les achats n’ont pas pu être lus',
  convenu: 'Prix convenu non noté',
  sansResultat: 'Terminé sans résultat noté',
  nonLu: 'Montant pas disponible pour l’instant : les prix n’ont pas pu être lus',
});
const nombre = (v) => (v === null || v === undefined || v === '' || !Number.isFinite(Number(v)) ? null : Number(v));

/** La négociation d'un article : celle en cours, sinon la plus récente (la même que les statuts). */
export function negociationDArticle(negos, id) {
  const siennes = negos.filter((n) => String(n.article_fournisseur_id) === id);
  return negociationDe(siennes.map((n) => ({ ...n, article_fournisseur_id: id })), id)
    ?? siennes.sort((a, b) => String(b.decide_le ?? '').localeCompare(String(a.decide_le ?? '')))[0] ?? null;
}

/**
 * Les mois couverts par les achats de l'espace : LA règle de la base (migration 046) : la période (12 ou 24) s'il existe un achat plus ancien que son début, sinon l'âge du plus ancien
 * achat (mois entiers + jours ÷ 30), entre 3 et la période. `plusAncien` et `aujourdhui` : AAAA-MM-JJ ; sans aucun achat : la période.
 */
export function moisCouverts(plusAncien, periode, aujourdhui) {
  const lire = (v) => /^(\d{4})-(\d{2})-(\d{2})/.exec(String(v ?? ''))?.slice(1).map(Number);
  const a = lire(plusAncien);
  const b = lire(aujourdhui);
  if (!a || !b) return periode;
  let mois = (b[0] - a[0]) * 12 + (b[1] - a[1]);
  let jours = b[2] - a[2];
  if (jours < 0) { mois -= 1; jours += new Date(Date.UTC(a[0], a[1], 0)).getUTCDate(); }
  return Math.min(periode, Math.max(3, mois + jours / 30)); // plus ancien que la période : plafonné à la période
}

/** La quantité d'un an d'un article : celle de la négociation si la base la donne, sinon la quantité achetée sur la période (v_hausses_cartes, tout article) ramenée à un an. */
export function quantiteAn(id, nego, details) {
  let q = nombre(nego?.quantite_an);
  if (q === null) {
    if (!details.quantites || !details.moisCouverts) return { raison: RAISONS_MONTANT.quantiteNonLue };
    const achetee = nombre(details.quantites.get(id));
    if (achetee === null) return { raison: RAISONS_MONTANT.quantite };
    q = (achetee * 12) / details.moisCouverts;
  }
  return q > 0 ? { q } : { raison: RAISONS_MONTANT.quantiteNulle };
}

/** { montant (jamais négatif), calcul (de quoi l'expliquer) } ou { raison } pour un article d'une colonne. `details` : le résultat de lireDetailsKanban. */
export function montantArticle(statut, id, details) {
  if (!details || details.avantsLus === false) return { raison: RAISONS_MONTANT.nonLu };
  if (details.aVerifier?.has(id)) return { raison: TEXTES_A_VERIFIER.raison };
  const prix = details.prix.get(id);
  const nego = statut === 'a_decider' ? null : negociationDArticle(details.negos, id);
  let apres = nombre(prix?.prix_dernier);
  if (statut === 'termine') {
    if (nego?.resultat === 'obtenu') {
      apres = nombre(nego.prix_obtenu);
      if (apres === null) return { raison: RAISONS_MONTANT.convenu };
    } else if (nego?.resultat !== 'refuse') return { raison: RAISONS_MONTANT.sansResultat };
  }
  const avant = nombre(prix?.prix_avant);
  // Pas de prix différent du dernier sur la période (une seule date d'achat, ou le même prix partout) : il n'y a pas de prix d'avant (jamais un faux « 0 € »).
  if (avant === null) return { raison: RAISONS_MONTANT.avant };
  if (apres === null) return { raison: RAISONS_MONTANT.apres };
  const quantite = quantiteAn(id, nego, details);
  if (quantite.raison) return quantite;
  const montant = Math.max(0, apres - avant) * quantite.q;
  return { montant, calcul: { prixAvant: avant, prixActuel: apres, quantite: quantite.q, enjeu: montant, dateAvant: prix.date_avant ?? null, obtenu: statut === 'termine' && nego?.resultat === 'obtenu' } };
}

/**
 * Kanban des négociations : de quoi calculer « € par an » et « contacté le » des articles des cartes. `ids` : les articles voulus. Lecture seule, aucun calcul en base.
 * Rend { prix: Map article → { prix_premier, prix_dernier, prix_avant, date_avant, date_passage }, negos: lignes de v_negociations, contacts: Map décision → dernier contact, quantites: Map article → quantite_periode,
 * moisCouverts } ou null si les prix ou les négociations ne se lisent pas. Les quantités et les contacts manquent sans faire échouer le reste. Ne lève jamais.
 */
export async function lireDetailsHausse(ids, client = null, negociationsLues = null) {
  try {
    let c = client;
    if (!c) { const a = await import('../../os/acces-base.js'); await a.connexionPrete(); c = a.clientBase(); }
    const secours = (p, repli) => p.catch((e) => { if (!vueAbsente(e)) console.warn('Achats : détail de la hausse incomplet', e?.code ?? e?.message); return repli; });
    const [prix, negos, journal, discussions, cartes, anciens, avants, aVerifier] = await Promise.all([
      lireParLots(c, VUE_HAUSSES, 'article_fournisseur_id', ids, { colonnes: ['article_fournisseur_id', 'nb_dates', 'prix_premier', 'prix_dernier'], tri: ['article_fournisseur_id'] }),
      negociationsLues ?? lireTout(c, VUE_NEGOCIATIONS, { colonnes: ['decision_id', 'article_fournisseur_id', 'resultat', 'prix_obtenu', 'quantite_an', 'decide_le', 'decision_archivee_le'], tri: ['decision_id'] }),
      secours(lireTout(c, 'v_journal_negociation', { colonnes: ['id', 'decision_id', 'type', 'ecrit_le'], filtres: [['type', 'in', ['contact', 'contact_annule']]], tri: ['id'] }), null),
      secours(lireTout(c, 'v_discussions', { colonnes: ['decision_id', 'contacte_le'], tri: ['decision_id'] }), []),
      // La quantité achetée sur la période existe pour TOUT article dans v_hausses_cartes (v_hausses_calcul_surcout, elle, n'a que les articles plus chers qu'ailleurs).
      secours(lireParLots(c, 'v_hausses_cartes', 'article_fournisseur_id', ids, { colonnes: ['article_fournisseur_id', 'quantite_periode'], tri: ['article_fournisseur_id'] }), null),
      // Le plus ancien achat de l'espace (une seule ligne), pour les mois couverts.
      secours(c.lire('v_td_prix_lignes', { colonnes: ['date_prix'], tri: ['date_prix'], tailleLot: 1, pagesMax: 1 }).then((r) => r.lignes ?? []), null),
      // 132 : le prix d'avant le dernier changement de prix (v_hausses_passage) : la MÊME définition que la zone de décision de « Prix et hausses » ; vue absente ou panne : montant « pas lu » (« – ⓘ », raison nonLu), jamais un faux « pas de prix d'avant ».
      // Plus d'un lot : UNE seule lecture sans filtre (la vue a une ligne par article) au lieu d'une lecture par lot de 100 en parallèle (relecture C4).
      secours(ids.length > TAILLE_LOT
        ? lireTout(c, VUE_HAUSSES_PASSAGE, { colonnes: ['article_fournisseur_id', 'date_avant', 'prix_avant', 'date_passage'], tri: ['article_fournisseur_id'] })
        : lireParLots(c, VUE_HAUSSES_PASSAGE, 'article_fournisseur_id', ids, { colonnes: ['article_fournisseur_id', 'date_avant', 'prix_avant', 'date_passage'], tri: ['article_fournisseur_id'] }), null),
      lireAVerifier((v, o) => c.lire(v, o), ids), // 229
    ]);
    const avantDe = new Map((avants ?? []).map((x) => [String(x.article_fournisseur_id), x]));
    const contacts = new Map();
    const noter = (id, le) => { if (le && !(contacts.get(String(id)) > le)) contacts.set(String(id), le); };
    for (const d of discussions) noter(d.decision_id, d.contacte_le);
    // 079 : un contact annulé n'est jamais la date « contacté le » d'une carte (calculé sans colonne nouvelle : une base sans 079 n'a aucune annulation).
    for (const e of sansContactsAnnules(journal ?? [])) if (e.type === 'contact') noter(e.decision_id, e.ecrit_le);
    return {
      aVerifier,
      avantsLus: avants !== null,
      prix: new Map(prix.map((x) => [String(x.article_fournisseur_id), { ...x, ...(avantDe.get(String(x.article_fournisseur_id)) ?? { prix_avant: null, date_avant: null, date_passage: null }) }])),
      negos,
      contacts: journal ? contacts : null,
      quantites: cartes ? new Map(cartes.map((x) => [String(x.article_fournisseur_id), x.quantite_periode])) : null,
      moisCouverts: anciens ? moisCouverts(anciens[0]?.date_prix, periodeAchats(), jourParis()) : null,
    };
  } catch (e) {
    console.warn('Achats : montants de la hausse indisponibles', e?.code ?? e?.message);
    return null;
  }
}

/** La somme d'articles { statut, id } : { total (null : aucun calculable), sansCalcul, raisons }. */
export function sommeHausse(articles, details) {
  const montants = articles.map((a) => montantArticle(a.statut, String(a.id), details));
  const calcules = montants.filter((m) => m.montant !== undefined);
  return {
    total: calcules.length ? calcules.reduce((n, m) => n + m.montant, 0) : null,
    sansCalcul: montants.length - calcules.length,
    raisons: [...new Set(montants.filter((m) => m.raison).map((m) => m.raison))],
    calcul: montants.length === 1 ? montants[0].calcul ?? null : null, // un seul article : ses vrais chiffres dans la bulle
  };
}
const aucune = (raison) => ({ total: null, sansCalcul: 0, raisons: [raison] });

/** Un fournisseur (`ligne` de la Map des statuts) : ses articles « en cours » (la somme de ses cartes) ; s'il n'en a aucun, ses « Terminé » (sa carte « Terminé »). */
export function hausseFournisseur(ligne, details) {
  const de = (statuts) => statuts.flatMap((statut) => (ligne?.statuts?.[statut] ?? []).map((a) => ({ statut, id: a.id })));
  const enCours = de([...STATUTS_EN_COURS]);
  const articles = enCours.length ? enCours : de(['termine']);
  return articles.length ? sommeHausse(articles, details) : aucune(RAISON_SANS_NEGOCIATION_FOURNISSEUR);
}
/** Un article : `statut` (celui de sa carte), ou rien. */
export const hausseArticle = (statut, id, details) => (statut ? sommeHausse([{ statut, id }], details) : aucune(RAISON_SANS_NEGOCIATION_ARTICLE));

/** « ≈ 100 € » (« 0 € » sans le « ≈ »), le même partout. */
export const texteHausse = (total) => { const n = Math.round(total); return `${n ? '≈ ' : ''}${formater(n, 'euros0')}`; };
export const raisonHausse = (x) => `${x.raisons.join(' ; ')}.`;
export function bulleHausse(x) {
  const c = x.calcul;
  const le = c ? formater(c.dateAvant, 'date') : '';
  const explication = c ? expliquerEnjeu({ ...c, nomActuel: c.obtenu ? 'Prix obtenu' : 'Aujourd’hui', precisionAvant: le ? `achat du ${le}` : null, rythme: 'par an' }) : null;
  if (explication) return explication.lignes.join('\n');
  return x.sansCalcul ? `${BULLE_MONTANT} ${x.sansCalcul} article${x.sansCalcul > 1 ? 's' : ''} sans calcul : ${x.raisons.join(' ; ')}.` : `${BULLE_MONTANT} ${PHRASE_ESTIMATION}`;
}

/** Le contenu d'une case : le montant (et le nombre d'articles sans calcul), ou « – ⓘ » avec la raison de la carte. */
export function celluleHausse(x) {
  if (x.total === null) return valeurManquante(raisonHausse(x), LIBELLE_HAUSSE);
  return [h('span', { dataset: { role: 'hausse-montant' } }, texteHausse(x.total)),
    x.sansCalcul ? h('span', { class: 'aide sn-detail', dataset: { role: 'hausse-sans-calcul' } }, `${x.sansCalcul} sans calcul`, ' ', iconeInfo(bulleHausse(x), LIBELLE_HAUSSE)) : null];
}
/** Les deux cases de l'export : { valeur (arrondie comme l'écran), remarque }. */
export const exportHausse = (x) => ({ valeur: x.total === null ? null : Math.round(x.total), remarque: x.total === null ? raisonHausse(x) : x.sansCalcul ? `${x.sansCalcul} sans calcul` : '' });
