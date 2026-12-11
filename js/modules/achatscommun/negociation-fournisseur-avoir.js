// Code partagé des modules Achats : « Avoir envisageable » dans le cadre « À négocier chez ce fournisseur » (ce que le client pourrait demander sur une négociation ouverte).
// AUCUN calcul ici : les lignes et le total de chaque article viennent de la base (v_avoirs_envisageables, migration 066) ; seul le total du fournisseur additionne les totaux lus.
// Une donnée manquante est dite (« – » suivi du ⓘ) : base sans la migration, panne, aucun prix de référence, aucune facture au-dessus. Le cadre marche toujours.
import { h, valeurManquante } from '../../os/ui.js';
import { boutonVoirCalcul } from './calcul-surcout-vue.js';
import { eurosCalcul, quantiteCalcul } from './calcul-surcout.js';
import { formater, nombre } from './formats-prix.js';
import { vueAbsente } from './negociations-donnees.js';

export const VUE_AVOIRS = 'v_avoirs_envisageables';
export const COLONNES_AVOIRS = Object.freeze(['decision_id', 'fournisseur_id', 'unite_prix', 'prix_reference', 'reference_source', 'reference_date', 'reference_numero', 'depuis', 'raison', 'total', 'nb_factures', 'rang',
  'ligne_id', 'facture_id', 'numero', 'date_facture', 'prix_facture', 'quantite', 'ecart_unitaire', 'montant']);

export const TEXTES_AVOIR = Object.freeze({
  libelle: 'Avoir envisageable',
  aDemander: 'À demander au fournisseur : rien ne dit qu’il l’accordera.',
  absente: 'Ce calcul n’est pas encore disponible dans cet espace.',
  panne: 'Ce calcul n’a pas pu être lu : réessaie en rouvrant la fiche.',
  sansReference: 'Aucun prix d’avant la hausse : aucun prix de référence n’est enregistré et aucune ancienne facture ne montre un prix plus bas.',
  refusee: 'La facture en hausse a été refusée : rien n’a été payé, donc rien à redemander.',
  sansLigne: 'Aucune facture au-dessus du prix d’avant n’a été trouvée depuis la hausse.',
  nonLu: 'Pas de calcul pour cet article : actualise la page.',
  detailIncomplet: 'Le détail ligne par ligne n’a pas pu être lu en entier ; le total, lui, est complet.',
  // Colonne « Avoir envisageable » des listes (vues « Négociations ») : seules les négociations « À négocier » et « En négociation » comptent.
  colonne: 'Ce que tu pourrais demander au fournisseur depuis la hausse, pour les négociations « À négocier » et « En négociation ». Rien ne dit qu’il l’accordera. Le détail, facture par facture, est dans la fiche du fournisseur.',
  aDecider: 'Rien à calculer : aucune décision de négocier n’a été prise.',
  sansNegociation: 'Aucune négociation « À négocier » ou « En négociation » sur cet article.',
  sansNegociationFournisseur: 'Aucune négociation « À négocier » ou « En négociation » chez ce fournisseur.',
});

/**
 * Lit les avoirs envisageables d'un fournisseur : { lecture: 'ok' | 'absente' | 'panne', totaux (une ligne par négociation : rang 1), lignes (le détail), detailComplet }.
 * Les totaux sont lus À PART du détail : un détail trop long ou en panne ne retire jamais un total. Ne lève jamais.
 */
export async function lireAvoirsFournisseur(fournisseurId, client) {
  const lire = (filtres) => client.lire(VUE_AVOIRS, { colonnes: [...COLONNES_AVOIRS], filtres: [['fournisseur_id', 'eq', String(fournisseurId)], ...filtres], tri: ['decision_id', 'rang'] });
  let totaux;
  try {
    const r = await lire([['rang', 'eq', 1]]);
    if (r.tronque) throw new Error('Lecture des avoirs incomplète');
    totaux = r.lignes ?? [];
  } catch (e) {
    if (vueAbsente(e)) return { lecture: 'absente', totaux: [], lignes: [], detailComplet: false };
    console.warn('Négociations : avoirs envisageables illisibles', e?.code ?? e?.message);
    return { lecture: 'panne', totaux: [], lignes: [], detailComplet: false };
  }
  try {
    const r = await lire([]);
    return { lecture: 'ok', totaux, lignes: r.lignes ?? [], detailComplet: !r.tronque };
  } catch (e) {
    console.warn('Négociations : détail des avoirs envisageables illisible', e?.code ?? e?.message);
    return { lecture: 'ok', totaux, lignes: [], detailComplet: false };
  }
}

/**
 * Les totaux de TOUTES les négociations ouvertes, en une seule lecture (rang 1), pour la colonne des listes : même forme que lireAvoirsFournisseur, sans le détail. Ne lève jamais.
 */
export async function lireAvoirsListe(client = null) {
  try {
    let c = client;
    if (!c) { const a = await import('../../os/acces-base.js'); await a.connexionPrete(); c = a.clientBase(); }
    const r = await c.lire(VUE_AVOIRS, { colonnes: ['article_fournisseur_id', ...COLONNES_AVOIRS.slice(0, COLONNES_AVOIRS.indexOf('ligne_id'))], filtres: [['rang', 'eq', 1]], tri: ['decision_id'] });
    if (!r || r.tronque) throw new Error('Lecture des avoirs incomplète');
    return { lecture: 'ok', totaux: r.lignes ?? [], lignes: [], detailComplet: false };
  } catch (e) {
    if (vueAbsente(e)) return { lecture: 'absente', totaux: [], lignes: [], detailComplet: false };
    console.warn('Négociations : avoirs envisageables illisibles', e?.code ?? e?.message);
    return { lecture: 'panne', totaux: [], lignes: [], detailComplet: false };
  }
}

/**
 * La case d'une ligne de liste : { total (null sans rien de calculable), nbSans, pourquoi }. `ids` : les articles de la ligne dont la négociation est « À négocier » ou
 * « En négociation » ; sans aucun, `sansOuverte` dit pourquoi. Le total est celui de modeleAvoirs (le même que dans la fiche du fournisseur).
 */
export function avoirDeListe(ids, avoirs, sansOuverte) {
  if (!ids.length) return { total: null, nbSans: 0, pourquoi: sansOuverte };
  const decisions = ids.flatMap((id) => {
    const t = (avoirs?.totaux ?? []).filter((x) => String(x.article_fournisseur_id) === String(id));
    return t.length ? t.map((x) => ({ id: x.decision_id })) : [{ id: `article:${id}` }];
  });
  const m = modeleAvoirs(decisions, avoirs);
  return { total: m.total, nbSans: m.total === null ? 0 : m.nbSans, pourquoi: m.pourquoiTotal };
}

export const texteSansCalcul = (n) => `${n} ${n > 1 ? 'articles' : 'article'} sans calcul`;

/** Le contenu de la case : le montant (et le nombre d'articles sans calcul), ou « – ⓘ » avec sa raison. */
export function celluleAvoirListe(a) {
  if (a.total === null) return valeurManquante(a.pourquoi, TEXTES_AVOIR.libelle);
  return [h('span', { dataset: { role: 'avoir-montant' } }, eurosCalcul(a.total)),
    a.nbSans ? h('span', { class: 'aide sn-detail', dataset: { role: 'avoir-sans-calcul' } }, texteSansCalcul(a.nbSans)) : null];
}

const jour = (v) => { const s = String(v ?? ''); return /^\d{4}-\d{2}-\d{2}/.test(s) ? s.slice(0, 10) : null; };
const jjmmaaaa = (v) => { const j = jour(v); return j ? `${j.slice(8, 10)}/${j.slice(5, 7)}/${j.slice(0, 4)}` : 'date inconnue'; };
/** « novembre », avec l'année seulement quand ce n'est pas celle du jour. */
export function moisDeHausse(depuis, aujourdhui = new Date()) {
  const j = jour(depuis);
  if (!j) return null;
  const d = new Date(`${j}T12:00:00Z`);
  const mois = new Intl.DateTimeFormat('fr-FR', { month: 'long', timeZone: 'UTC' }).format(d);
  return d.getUTCFullYear() === aujourdhui.getFullYear() ? mois : `${mois} ${d.getUTCFullYear()}`;
}
const deMois = (m) => (/^[aeiouyéh]/i.test(m) ? `d’${m}` : `de ${m}`);

/**
 * Le modèle d'affichage : { parDecision: Map décision → { total, montant, precision, pourquoi, unite, reference, lignes }, total, nbSans }.
 * `decisions` : les négociations ouvertes affichées ({ id, nom }). `avoirs` : ce que rend lireAvoirsFournisseur.
 */
export function modeleAvoirs(decisions, avoirs, aujourdhui = new Date()) {
  const lecture = avoirs?.lecture ?? 'panne';
  const parDecision = new Map();
  for (const { id, nom } of decisions) {
    const brutes = (avoirs?.lignes ?? []).filter((x) => x.decision_id === id);
    const tete = (avoirs?.totaux ?? []).find((x) => x.decision_id === id);
    const total = tete ? nombre(tete.total) : null;
    const pourquoi = lecture === 'absente' ? TEXTES_AVOIR.absente : lecture !== 'ok' ? TEXTES_AVOIR.panne : !tete ? TEXTES_AVOIR.nonLu
      : tete.raison === 'sans_reference' ? TEXTES_AVOIR.sansReference : tete.raison === 'refusee' ? TEXTES_AVOIR.refusee : total === null ? TEXTES_AVOIR.sansLigne : null;
    const mois = tete ? moisDeHausse(tete.depuis, aujourdhui) : null;
    const nb = tete ? nombre(tete.nb_factures) : null;
    parDecision.set(id, {
      nom, pourquoi, total: pourquoi ? null : total, unite: tete?.unite_prix ?? null, reference: tete ? nombre(tete.prix_reference) : null,
      precision: pourquoi || !nb ? '' : `${nb} ${nb > 1 ? 'factures' : 'facture'}${mois ? ` depuis la hausse ${deMois(mois)}` : ''}`,
      origine: !pourquoi && tete.reference_source === 'factures'
        ? `Prix d’avant : ${formater(nombre(tete.prix_reference), 'prix')}, repris des anciennes factures (facture ${tete.reference_numero || 'sans numéro'} du ${jjmmaaaa(tete.reference_date)}) : aucun prix de référence n’était enregistré.`
        : '',
      incomplet: !pourquoi && avoirs.detailComplet === false,
      lignes: pourquoi ? [] : brutes.filter((x) => x.ligne_id).map((x) => ({
        numero: x.numero || 'sans numéro', date: jjmmaaaa(x.date_facture),
        prix: nombre(x.prix_facture), ecart: nombre(x.ecart_unitaire), quantite: nombre(x.quantite), montant: nombre(x.montant),
      })),
    });
  }
  const connus = [...parDecision.values()].filter((a) => a.total !== null);
  return {
    parDecision,
    total: connus.length ? Math.round(connus.reduce((t, a) => t + a.total * 100, 0)) / 100 : null,
    nbSans: parDecision.size - connus.length,
    pourquoiTotal: connus.length ? null : [...parDecision.values()][0]?.pourquoi ?? TEXTES_AVOIR.nonLu,
  };
}

/** La phrase d'une ligne du détail. */
export function phraseLigne(l, a) {
  const prix = (v) => (v === null ? 'prix inconnu' : formater(v, 'prix'));
  const unite = a.unite ? ` ${a.unite}` : '';
  return `Facture ${l.numero} du ${l.date} : prix ${prix(l.prix)}, écart ${prix(l.ecart)} (prix d’avant ${prix(a.reference)}) × ${quantiteCalcul(l.quantite ?? 0)}${unite} = ${eurosCalcul(l.montant ?? 0)}`;
}

function bulle(blocs, total) {
  return boutonVoirCalcul({ role: 'voir-avoir', contenu: [
    h('p', { class: 'cs-bulle-titre' }, TEXTES_AVOIR.libelle),
    ...blocs.flatMap(([nom, a]) => [
      nom ? h('p', { class: 'nf-nom' }, nom) : null,
      a.origine ? h('p', { class: 'cs-note', dataset: { role: 'origine-prix' } }, a.origine) : null,
      a.incomplet ? h('p', { class: 'cs-note' }, TEXTES_AVOIR.detailIncomplet) : null,
      a.pourquoi ? h('p', { class: 'cs-note' }, a.pourquoi) : h('div', { class: 'nf-lignes' }, a.lignes.map((l) => h('p', { class: 'nf-ligne', dataset: { role: 'ligne-avoir' } }, phraseLigne(l, a)))),
    ]),
    h('p', { class: 'nf-total', dataset: { role: 'total-avoir' } }, `Total : ${eurosCalcul(total)}`),
    h('p', { class: 'cs-note', dataset: { role: 'a-demander' } }, TEXTES_AVOIR.aDemander),
  ].filter(Boolean) });
}

/** L'avoir d'UN article, sur sa carte : le montant, sa précision et le détail facture par facture, ou « – ⓘ ». */
export function avoirCarte(modele, decisionId) {
  const a = modele?.parDecision.get(decisionId);
  if (!a) return null;
  return h('span', { dataset: { role: 'avoir-article', decision: decisionId } },
    'Avoir envisageable ',
    a.total === null ? valeurManquante(a.pourquoi, TEXTES_AVOIR.libelle)
      : [h('strong', { dataset: { role: 'avoir-montant' } }, eurosCalcul(a.total)), ' ', bulle([[null, a]], a.total), a.precision ? ` (${a.precision})` : null]);
}

/**
 * Le chiffre « Avoir envisageable » du haut du cadre : { valeur, info (le ⓘ du détail, à côté du libellé, ou null), sous }. Sans aucun montant : « – ⓘ » (une seule bulle).
 */
export function chiffreAvoir(modele) {
  if (!modele?.parDecision.size) return { valeur: valeurManquante(TEXTES_AVOIR.sansNegociationFournisseur, TEXTES_AVOIR.libelle), info: null, sous: null };
  if (modele.total === null) return { valeur: valeurManquante(modele.pourquoiTotal, TEXTES_AVOIR.libelle), info: null, sous: null };
  const seul = modele.parDecision.size === 1 ? [...modele.parDecision.values()][0] : null;
  return { valeur: h('strong', {}, eurosCalcul(modele.total)), info: bulle([...modele.parDecision.values()].map((a) => [a.nom, a]), modele.total), sous: seul?.precision || (modele.nbSans ? texteSansCalcul(modele.nbSans) : null) };
}
