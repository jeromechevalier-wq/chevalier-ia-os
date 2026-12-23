// Code partagé des modules Achats (machine à calculer les hausses, étape 4) : LIRE les carnets du coût des hausses pour l'écran de négociation d'UN fournisseur. Lecture seule, colonnes nommées,
// jamais au rendu. Rien n'est calculé ici : montants, prix et enjeux viennent de la base (migrations 137, 162 et 170).
// Une lecture ne casse jamais l'écran : `lecture` vaut 'ok', 'absente' (base sans la migration 137) ou 'panne' (l'écran dit « – ⓘ » et propose « Réessayer »).
import { vueAbsente } from './negociations-donnees.js';
import { jourParis } from './qui-quand.js';

export const VUE_CARNETS_NEGOCIATIONS = 'v_carnets_negociations';
export const VUE_CARNETS_ANNUELS = 'v_carnets_hausses';
/** 170 : l'enjeu par an de chaque hausse, depuis le prix d'avant la hausse (plus depuis le 1er janvier), et de quoi l'expliquer. */
export const VUE_ENJEUX_HAUSSES = 'v_enjeux_hausses';
export const COLONNES_ENJEUX = Object.freeze(['article_fournisseur_id', 'etat', 'unite_normalisee', 'origine_avant', 'prix_avant', 'date_avant', 'facture_avant_numero', 'nb_factures_avant', 'prix_actuel', 'date_actuel',
  'quantite_12_mois', 'enjeu_an']);
export const TABLE_LIGNES_CARNETS = 'carnets_hausses_lignes';
export const COLONNES_NEGOCIATIONS_137 = Object.freeze(['decision_id', 'article_fournisseur_id', 'fournisseur_id', 'carnet_id', 'etat', 'date_reference', 'date_arret', 'unite_normalisee', 'prix_reference',
  'origine_reference', 'reference_facture_id', 'reference_date', 'total_euros', 'dernier_prix', 'pourcentage', 'nb_achats', 'nb_hors_unite', 'facture_id', 'facture_reliee_par']);
/** Ajoutées par la migration 162 : la dernière copie du message, la quantité et l'enjeu sur 12 mois. */
export const COLONNES_NEGOCIATIONS_162 = Object.freeze(['copie_le', 'copie_total_euros', 'quantite_12_mois', 'enjeu_an']);
export const COLONNES_ANNUELS_137 = Object.freeze(['article_fournisseur_id', 'etat', 'date_depart', 'unite_normalisee', 'prix_reference', 'reference_date', 'total_euros', 'pourcentage', 'nb_hors_unite']);
export const COLONNES_LIGNES_CARNETS = Object.freeze(['carnet_id', 'ligne_id', 'facture_id', 'date_achat', 'facture_arrivee_le', 'quantite', 'prix_paye', 'unite_normalisee', 'compte', 'raison', 'ecart_unitaire',
  'montant', 'archive_le']);
/** Nombre d'identifiants par lecture : l'adresse de la requête reste courte. */
export const PAQUET_CARNETS = 80;

const paquets = (ids) => { const u = [...new Set(ids.filter(Boolean).map(String))]; return Array.from({ length: Math.ceil(u.length / PAQUET_CARNETS) }, (_, i) => u.slice(i * PAQUET_CARNETS, (i + 1) * PAQUET_CARNETS)); };
const lignesDe = (r) => { if (!r || r.tronque) throw new Error('Lecture des carnets incomplète'); return r.lignes ?? []; };
/** Lit par paquets d'identifiants, puis réunit. */
const parPaquets = async (ids, lire) => (await Promise.all(paquets(ids).map(lire))).flatMap(lignesDe);

/** Une base qui a 137 sans 162 ne connaît pas les nouvelles colonnes (400) : on relit sans elles, et `complet` est faux (l'enjeu est dit « pas installé », jamais 0). */
async function avecOuSans162(lire, anciennes, nouvelles) {
  try { return { lignes: await lire([...anciennes, ...nouvelles]), complet: true }; } catch (e) {
    if (e?.statut !== 400) throw e;
    return { lignes: await lire([...anciennes]), complet: false };
  }
}
const echec = (e, quoi) => {
  if (vueAbsente(e)) return 'absente';
  console.warn(`Négociations : ${quoi} illisibles`, e?.code ?? e?.message);
  return 'panne';
};

/**
 * Les carnets des négociations d'un fournisseur : { lecture, complet, parDecision (Map décision → ligne de la vue), lignes (Map carnet → achats), factures (Map facture → { numero, chemin }) }.
 * Les achats ne sont lus que pour les négociations en cours (une négociation terminée est figée et n'est pas montrée ici). Achats ou factures illisibles : tout est « panne », jamais un détail
 * à moitié lu à côté d'un total. `sansAchats` (la carte de la fiche, qui ne montre que les deux totaux) : ni les achats ni les factures ne sont lus.
 */
export async function lireCarnetsNegociations(fournisseurId, client, { sansAchats = false } = {}) {
  const vide = (lecture) => ({ lecture, complet: false, parDecision: new Map(), lignes: new Map(), factures: new Map() });
  try {
    const { lignes: carnets, complet } = await avecOuSans162(async (colonnes) => lignesDe(await client.lire(VUE_CARNETS_NEGOCIATIONS, { colonnes, filtres: [['fournisseur_id', 'eq', String(fournisseurId)]], tri: ['decision_id'] })),
      COLONNES_NEGOCIATIONS_137, COLONNES_NEGOCIATIONS_162);
    if (sansAchats) return { ...vide('ok'), complet, parDecision: new Map(carnets.map((c) => [String(c.decision_id), c])) };
    const ouverts = carnets.filter((c) => c.carnet_id && !c.date_arret);
    const achats = await parPaquets(ouverts.map((c) => c.carnet_id), (ids) => client.lire(TABLE_LIGNES_CARNETS, { colonnes: [...COLONNES_LIGNES_CARNETS], filtres: [['carnet_id', 'in', ids], ['archive_le', 'is', null]], tri: ['date_achat', 'ligne_id', 'carnet_id'] }));
    const lignes = new Map(ouverts.map((c) => [String(c.carnet_id), []]));
    for (const a of achats) if (!a.archive_le) lignes.get(String(a.carnet_id))?.push(a);
    // UNE lecture groupée des factures : le numéro (absent des achats) et le chemin du fichier.
    const factures = await parPaquets([...achats.map((a) => a.facture_id), ...ouverts.flatMap((c) => [c.facture_id, c.reference_facture_id])],
      (ids) => client.lire('factures', { colonnes: ['id', 'numero', 'fichier_path'], filtres: [['id', 'in', ids]], tri: ['id'] }));
    return { lecture: 'ok', complet, parDecision: new Map(carnets.map((c) => [String(c.decision_id), c])), lignes,
      factures: new Map(factures.map((f) => [String(f.id), { numero: f.numero ?? null, chemin: f.fichier_path || null }])) };
  } catch (e) { return vide(echec(e, 'carnets')); }
}

/** L'avoir demandé des négociations données (les bandeaux d'une facture) : { lecture, lignes } (lignes de v_carnets_negociations). Aucune décision : rien n'est lu. Ne lève jamais. */
export async function lireAvoirsDecisions(decisions, client) {
  try {
    const lignes = await parPaquets(decisions, (ids) => client.lire(VUE_CARNETS_NEGOCIATIONS, { colonnes: [...COLONNES_NEGOCIATIONS_137], filtres: [['decision_id', 'in', ids]], tri: ['decision_id'] }));
    return { lecture: 'ok', lignes };
  } catch (e) { return { lecture: echec(e, 'avoirs demandés'), lignes: [] }; }
}

/** L'enjeu par an des hausses à décider (170) : { lecture, parArticle (Map article → ligne de la vue) }. Une panne ici n'efface pas le coût depuis le 1er janvier. */
export async function lireEnjeux(articles, client) {
  try {
    const lignes = await parPaquets(articles, (ids) => client.lire(VUE_ENJEUX_HAUSSES, { colonnes: [...COLONNES_ENJEUX], filtres: [['article_fournisseur_id', 'in', ids]], tri: ['article_fournisseur_id'] }));
    return { lecture: 'ok', parArticle: new Map(lignes.map((l) => [String(l.article_fournisseur_id), l])) };
  } catch (e) { return { lecture: echec(e, 'enjeux des hausses'), parArticle: new Map() }; }
}

/** `avecEnjeux: false` (liste des négociations) : seulement les coûts. Les carnets de l'année des articles « à décider » : { lecture, depuis (AAAA-01-01, jour de Paris), parArticle (Map article → ligne de la vue), enjeux (`lireEnjeux`) }. */
export async function lireCarnetsAnnuels(articles, client, maintenant = new Date(), { avecEnjeux = true } = {}) {
  const depuis = `${jourParis(maintenant.toISOString()).slice(0, 4)}-01-01`;
  const enjeux = avecEnjeux ? lireEnjeux(articles, client) : null; // en même temps ; ne lève jamais
  try {
    const lignes = await parPaquets(articles, (ids) => client.lire(VUE_CARNETS_ANNUELS, { colonnes: [...COLONNES_ANNUELS_137], filtres: [['article_fournisseur_id', 'in', ids], ['sorte', 'eq', 'annuel'], ['date_depart', 'eq', depuis]], tri: ['article_fournisseur_id'] }));
    return { lecture: 'ok', depuis, parArticle: new Map(lignes.map((l) => [String(l.article_fournisseur_id), l])), enjeux: await enjeux };
  } catch (e) { return { lecture: echec(e, 'coûts des hausses'), depuis, parArticle: new Map(), enjeux: await enjeux }; }
}
