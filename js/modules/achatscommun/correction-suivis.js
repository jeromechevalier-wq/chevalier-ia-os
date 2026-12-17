// M16 (11/12/2026) : quelles lignes d'une facture ne se corrigent pas parce qu'un suivi de leur prix est EN COURS (négociation « à négocier » ou « en discussion »,
// ou contestation sans résultat). Même règle que la base (ligne_dans_un_suivi, migration 075) : la base reste celle qui refuse. Un prix accepté ne bloque pas.
import { VUE_CONTESTATIONS } from './contestations-donnees.js';
import { lireDiscussionsFacture } from './a-negocier-donnees.js';
import { vueAbsente } from './negociations-donnees.js';

/** Colonnes de v_contestations lues pour les suivis d'une facture (exportées : le plan de la page d'une facture les lit aussi, PERF1 · P5). */
export const COLONNES_SUIVIS_CORRECTION = ['contestation_id', 'ligne_id', 'facture_id', 'article_fournisseur_id', 'resultat_id', 'etat'];
const COLONNES = COLONNES_SUIVIS_CORRECTION;
/** Le tri de cette lecture (exporté pour le plan de la page d'une facture, PERF1 · P5). */
export const TRI_SUIVIS_CORRECTION = ['contestation_id'];

/** Les suivis nés de CETTE facture : { contestations, discussions }. Ne lève jamais (la base refuse de toute façon une ligne bloquée, avec sa phrase). */
export async function lireSuivisFacture(client, factureId) {
  const vide = (e) => { if (!vueAbsente(e)) console.warn('Facture : suivis des lignes illisibles', e?.code ?? e?.message); return []; };
  const [contestations, discussions] = await Promise.all([
    (async () => (await client.lire(VUE_CONTESTATIONS, { colonnes: COLONNES, filtres: [['facture_id', 'eq', factureId]], tri: [...TRI_SUIVIS_CORRECTION] })).lignes)().catch(vide),
    (async () => (await lireDiscussionsFacture(factureId, client)).lignes)().catch(vide),
  ]);
  return { contestations, discussions };
}

const code = (r) => String(r ?? '').toUpperCase().replace(/[^A-Z0-9]/g, '') || null;

/** La ligne est-elle bloquée ? Elle l'est si elle est la ligne d'origine d'un suivi en cours, du même article, ou (pas encore reliée) du même code, sinon de la même désignation et unité. */
export function ligneBloquee(ligne, lignes, { contestations = [], discussions = [] } = {}) {
  const suivis = [
    ...(contestations ?? []).filter((c) => !c.resultat_id && c.etat !== 'archivee').map((c) => ({ ligne: c.ligne_id, article: c.article_fournisseur_id })),
    ...(discussions ?? []).filter((x) => !x.resultat_id && !x.decision_archivee_le && ['a_negocier', 'en_discussion'].includes(x.etat))
      .map((x) => ({ ligne: x.ligne_origine_id, article: x.article_fournisseur_id })),
  ];
  return suivis.some((s) => {
    if (s.ligne && s.ligne === ligne.id) return true;
    if (ligne.article_fournisseur_id) return s.article === ligne.article_fournisseur_id;
    const g = (lignes ?? []).find((x) => x.id === s.ligne);
    if (!g) return false;
    const a = code(ligne.reference_fournisseur); const b = code(g.reference_fournisseur);
    if (a || b) return a !== null && a === b;
    return (ligne.designation_normalisee ?? ligne.designation) === (g.designation_normalisee ?? g.designation) && (ligne.unite_normalisee ?? ligne.unite) === (g.unite_normalisee ?? g.unite);
  });
}

/** Sur une ligne bloquée : la TVA se corrige toujours, la désignation aussi si la ligne a un code ou un article. */
export const permisSurLigneBloquee = (ligne, champ) => champ === 'ligne_taux_tva' || (champ === 'ligne_designation' && (code(ligne.reference_fournisseur) !== null || Boolean(ligne.article_fournisseur_id)));
