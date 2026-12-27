// Code partagé des modules Achats (migration 229, 26/12/2026) : les hausses « à vérifier » (les libellés du jour d'avant et du dernier jour n'ont aucun mot en commun).
// La règle est dans la base (v_hausses_a_verifier) : ce fichier la lit, retire ces hausses des hausses à compter, et dessine la pastille orange et les deux libellés.
import { h } from '../../os/ui.js';
import { lien } from '../../os/router.js';
import { feuilleCommune } from './feuille-commune.js';

export const VUE_A_VERIFIER = 'v_hausses_a_verifier';
export const COLONNES_A_VERIFIER = Object.freeze(['article_fournisseur_id', 'libelle_avant', 'libelle_dernier', 'facture_avant_id', 'facture_dernier_id']);
export const TEXTES_A_VERIFIER = Object.freeze({
  pastille: '! À vérifier', titre: 'Libellés sans rapport sous le même code :', factures: 'Voir les deux factures :', avant: 'celle d’avant', dernier: 'la dernière',
  surcout: 'Surcoût sur un an : –', raison: 'Hausse à vérifier : les deux libellés n’ont aucun rapport.',
});

/** Map article → { libelle_avant, libelle_dernier, facture_avant_id, facture_dernier_id }. Lecture de secours : vue absente (229 pas installée) ou panne = Map vide. `lire(vue, demande)`. */
export async function lireAVerifier(lire, ids = null) {
  try {
    const r = await lire(VUE_A_VERIFIER, { colonnes: [...COLONNES_A_VERIFIER], ...(ids && ids.length <= 100 ? { filtres: [['article_fournisseur_id', 'in', ids]] } : {}), tri: ['article_fournisseur_id'] });
    return new Map((r?.lignes ?? []).map((x) => [String(x.article_fournisseur_id), x]));
  } catch (e) {
    if (e?.code === 'reconnexion') throw e;
    console.warn('Achats : hausses à vérifier illisibles', e?.code ?? e?.message);
    return new Map();
  }
}

/** Les lignes de v_hausses_etat : une hausse à vérifier n'est plus comptée (ni « en hausse », ni « à décider ») ; `a_verifier` garde de quoi l'expliquer et s'il fallait la décider. */
export const marquerHausses = (hausses, carte) => (Array.isArray(hausses) && carte?.size
  ? hausses.map((x) => { const v = carte.get(String(x.article_fournisseur_id)); return v ? { ...x, en_hausse: false, a_traiter: false, a_verifier: { ...v, etait_a_traiter: x.a_traiter === true } } : x; })
  : hausses);

/** Les articles d'une sélection (prix.js, evolutionArticles) : pas de pourcentage pour une hausse à vérifier (la moyenne d'un article interne l'ignore aussi). */
export const marquerArticles = (articles, carte) => (carte?.size
  ? articles.map((a) => { const v = carte.get(String(a.article_fournisseur_id)); return v ? { ...a, variation_pct: null, en_hausse: false, a_verifier: v } : a; })
  : articles);

export function pastilleAVerifier() {
  feuilleCommune();
  return h('span', { class: 'av-pastille', dataset: { role: 'a-verifier' }, title: TEXTES_A_VERIFIER.raison }, TEXTES_A_VERIFIER.pastille);
}

/** Les deux libellés et les deux factures. */
export function detailAVerifier(info) {
  feuilleCommune();
  const facture = (id, mot, role) => (id ? h('a', { class: 'av-lien', href: lien(`achatsfactures/examiner/${id}`), dataset: { role } }, mot) : null);
  return h('div', { class: 'av-detail', dataset: { role: 'a-verifier-detail' }, onclick: (e) => e.stopPropagation() },
    h('strong', {}, TEXTES_A_VERIFIER.titre),
    h('span', {}, `avant « ${info.libelle_avant} » · dernier « ${info.libelle_dernier} »`),
    h('span', {}, `${TEXTES_A_VERIFIER.factures} `, facture(info.facture_avant_id, TEXTES_A_VERIFIER.avant, 'facture-avant'), ' · ', facture(info.facture_dernier_id, TEXTES_A_VERIFIER.dernier, 'facture-dernier')));
}
