// Moteur de règles « étoile IA » (A10, 22/12/2026, critère S14) : les trois tables du moteur dans la « Sauvegarde complète des achats » (règle : chaque module exporte ses
// données). Une table par fichier CSV : réglages de l'IA (reglages_ia), propositions (propositions_ia), validations (validations_ia). Lues par la porte `regles_exporter`
// (écran seulement) : propositions_ia et validations_ia ne sont jamais lues en direct par le navigateur. Base sans ces tables (Supabase, migration pas jouée) : un fichier avec
// ses seuls titres, jamais une sauvegarde refusée. Plus de 20 000 lignes dans une table : le message MESSAGE_COUPE s'affiche avec l'avis « Sauvegarde téléchargée ».
import { construireCsv } from '../achatsfactures/export-csv.js';
import { creerDonneesRegles } from './donnees.js';

export const TABLES_EXPORT = Object.freeze([
  Object.freeze({ cle: 'reglages', table: 'Réglages de l’IA', fichier: 'reglages-ia', colonnes: ['ordre', 'module', 'case_code', 'cible_type', 'cible_cle', 'mode', 'cree_par', 'par_ou', 'cree_le'] }),
  Object.freeze({ cle: 'propositions', table: 'Propositions de l’IA', fichier: 'propositions-ia',
    colonnes: ['id', 'ordre', 'module', 'case_code', 'objet_type', 'objet_cle', 'valeur_proposee', 'mode_lu', 'declencheur', 'pause_raison', 'cree_par', 'par_ou', 'cree_le'] }),
  Object.freeze({ cle: 'validations', table: 'Validations de l’IA', fichier: 'validations-ia', colonnes: ['ordre', 'proposition_id', 'valeur_retenue', 'origine', 'juste', 'valide_par', 'valide_le', 'par_ou'] }),
]);
export const MESSAGE_COUPE = 'Réglages de l’IA : plus de 20 000 lignes, la sauvegarde est coupée.';

/** Le CSV d'une table du moteur (colonnes fixes ; vrai / faux écrits « oui » / « non »). */
export function csvTableRegles(t, lignes) {
  return construireCsv(t.colonnes, (lignes ?? []).map((l) => t.colonnes.map((c) => (typeof l?.[c] === 'boolean' ? (l[c] ? 'oui' : 'non') : l?.[c] ?? ''))));
}

/**
 * Les inscriptions de la Sauvegarde (une par table). `jour()` : AAAA-MM-JJ ; `donnees` : creerDonneesRegles (remplaçable dans les tests). Une seule lecture de la porte pour les
 * trois fichiers d'un même clic (gardée 10 secondes).
 */
export function inscriptionsRegles({ module = 'achatsfactures', jour, donnees = creerDonneesRegles(), maintenant = Date.now } = {}) {
  let memo = null;
  const lire = () => {
    if (!memo || maintenant() - memo.quand > 10000) memo = { quand: maintenant(), promesse: donnees.exporter() };
    return memo.promesse;
  };
  return TABLES_EXPORT.map((t) => ({
    module, table: t.table,
    fabriquer: async () => {
      let r;
      try { r = await lire(); } catch (e) { memo = null; throw e; }
      // Tables absentes : fichiers à en-têtes seuls, sans message (comme les autres tables d'une base sans la vue) ; coupée à 20 000 lignes : le message part dans l'avis à l'écran.
      const message = r.installe && r.tronque ? MESSAGE_COUPE : '';
      return { nom: `${t.fichier}-${jour()}.csv`, contenu: csvTableRegles(t, r[t.cle]), message };
    },
  }));
}
