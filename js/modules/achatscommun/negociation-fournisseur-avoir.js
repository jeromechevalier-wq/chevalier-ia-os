// Code partagé des modules Achats : « Avoir envisageable » dans le cadre « À négocier chez ce fournisseur » (ce que le client pourrait demander sur une négociation ouverte).
// AUCUN calcul ici : les lignes et le total de chaque article viennent de la base (v_avoirs_envisageables, migration 066) ; seul le total du fournisseur additionne les totaux lus.
// Une donnée manquante est dite (« – » suivi du ⓘ) : base sans la migration, panne, aucun prix de référence, aucune facture au-dessus. Le cadre marche toujours.
import { h, valeurManquante } from '../../os/ui.js';
import { boutonVoirCalcul } from './calcul-surcout-vue.js';
import { eurosCalcul, quantiteCalcul } from './calcul-surcout.js';
import { formater, nombre } from './formats-prix.js';
import { vueAbsente } from './negociations-donnees.js';

export const VUE_AVOIRS = 'v_avoirs_envisageables';
export const COLONNES_AVOIRS = Object.freeze(['decision_id', 'fournisseur_id', 'unite_prix', 'prix_reference', 'depuis', 'raison', 'total', 'nb_factures',
  'ligne_id', 'facture_id', 'numero', 'date_facture', 'genre', 'prix_facture', 'quantite', 'ecart_unitaire', 'montant']);

export const TEXTES_AVOIR = Object.freeze({
  libelle: 'Avoir envisageable',
  total: 'Avoir envisageable chez ce fournisseur',
  aDemander: 'À demander au fournisseur : rien ne dit qu’il l’accordera.',
  absente: 'Ce calcul n’est pas encore disponible dans cet espace.',
  panne: 'Ce calcul n’a pas pu être lu : réessaie en rouvrant la fiche.',
  sansReference: 'Aucun prix d’avant la hausse n’est enregistré pour cet article (il n’avait été ni accepté ni négocié avant) : rien à quoi comparer les factures.',
  sansLigne: 'Aucune facture au-dessus du prix de référence n’a été trouvée depuis la hausse (les factures refusées ne comptent pas).',
  nonLu: 'Pas de calcul pour cet article : actualise la page.',
  avoirRecu: 'avoir reçu, déduit',
});

/** Lit les avoirs envisageables d'un fournisseur : { lecture: 'ok' | 'absente' | 'panne', lignes }. Ne lève jamais. */
export async function lireAvoirsFournisseur(fournisseurId, client) {
  try {
    const r = await client.lire(VUE_AVOIRS, { colonnes: [...COLONNES_AVOIRS], filtres: [['fournisseur_id', 'eq', String(fournisseurId)]], tri: ['decision_id', 'date_facture', 'ligne_id'] });
    if (r.tronque) throw new Error('Lecture des avoirs incomplète');
    return { lecture: 'ok', lignes: r.lignes ?? [] };
  } catch (e) {
    if (vueAbsente(e)) return { lecture: 'absente', lignes: [] };
    console.warn('Négociations : avoirs envisageables illisibles', e?.code ?? e?.message);
    return { lecture: 'panne', lignes: [] };
  }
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
    const tete = brutes[0];
    const total = tete ? nombre(tete.total) : null;
    const pourquoi = lecture === 'absente' ? TEXTES_AVOIR.absente : lecture !== 'ok' ? TEXTES_AVOIR.panne : !tete ? TEXTES_AVOIR.nonLu
      : tete.raison === 'sans_reference' ? TEXTES_AVOIR.sansReference : total === null ? TEXTES_AVOIR.sansLigne : null;
    const mois = tete ? moisDeHausse(tete.depuis, aujourdhui) : null;
    const nb = tete ? nombre(tete.nb_factures) : null;
    parDecision.set(id, {
      nom, pourquoi, total: pourquoi ? null : total, unite: tete?.unite_prix ?? null, reference: tete ? nombre(tete.prix_reference) : null,
      precision: pourquoi || !nb ? '' : `${nb} ${nb > 1 ? 'factures' : 'facture'}${mois ? ` depuis la hausse ${deMois(mois)}` : ''}`,
      lignes: pourquoi ? [] : brutes.filter((x) => x.ligne_id).map((x) => ({
        genre: x.genre === 'avoir' ? 'avoir' : 'achat', numero: x.numero || 'sans numéro', date: jjmmaaaa(x.date_facture),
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
  if (l.genre === 'avoir') return `Avoir ${l.numero} du ${l.date} : ${eurosCalcul(l.montant ?? 0)} (${TEXTES_AVOIR.avoirRecu})`;
  const unite = a.unite ? ` ${a.unite}` : '';
  return `Facture ${l.numero} du ${l.date} : prix ${prix(l.prix)}, écart ${prix(l.ecart)} (référence ${prix(a.reference)}) × ${quantiteCalcul(l.quantite ?? 0)}${unite} = ${eurosCalcul(l.montant ?? 0)}`;
}

function bulle(blocs, total) {
  return boutonVoirCalcul({ role: 'voir-avoir', contenu: [
    h('p', { class: 'cs-bulle-titre' }, TEXTES_AVOIR.libelle),
    ...blocs.flatMap(([nom, a]) => [
      nom ? h('p', { class: 'nf-nom' }, nom) : null,
      a.pourquoi ? h('p', { class: 'cs-note' }, a.pourquoi) : h('div', { class: 'nf-lignes' }, a.lignes.map((l) => h('p', { class: 'nf-ligne', dataset: { role: 'ligne-avoir' } }, phraseLigne(l, a)))),
    ]),
    h('p', { class: 'nf-total', dataset: { role: 'total-avoir' } }, `Total : ${eurosCalcul(total)}`),
    h('p', { class: 'cs-note', dataset: { role: 'a-demander' } }, TEXTES_AVOIR.aDemander),
  ].filter(Boolean) });
}

/** La rangée sous un article du tableau (`colonnes` : la largeur du tableau). */
export function rangeeAvoir(modele, decisionId, colonnes = 5) {
  const a = modele?.parDecision.get(decisionId);
  if (!a) return null;
  return h('tr', { dataset: { role: 'avoir-article', decision: decisionId } }, h('td', { colSpan: colonnes, class: 'nf-avoir' },
    `${TEXTES_AVOIR.libelle} : `,
    a.total === null ? valeurManquante(a.pourquoi, TEXTES_AVOIR.libelle)
      : [h('strong', { dataset: { role: 'avoir-montant' } }, eurosCalcul(a.total)), a.precision ? ` (${a.precision}) ` : ' ', bulle([[null, a]], a.total)]));
}

/** La ligne du total du fournisseur. */
export function totalAvoir(modele) {
  if (!modele?.parDecision.size) return null;
  const sans = modele.nbSans && modele.total !== null ? ` · ${modele.nbSans} ${modele.nbSans > 1 ? 'articles sans calcul' : 'article sans calcul'}` : '';
  return h('p', { class: 'nf-avoir-total', dataset: { role: 'avoir-fournisseur' } },
    `${TEXTES_AVOIR.total} : `,
    modele.total === null ? valeurManquante(modele.pourquoiTotal, TEXTES_AVOIR.total)
      : [h('strong', {}, eurosCalcul(modele.total)), sans, ' ', bulle([...modele.parDecision.values()].map((a) => [a.nom, a]), modele.total)]);
}
