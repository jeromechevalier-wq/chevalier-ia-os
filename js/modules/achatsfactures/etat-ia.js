// L'ÉTAT AFFICHÉ d'une facture, tiré des nombres de la vue `factures_etat_ia` (migration 104, moteur de règles, PR R1). UNE seule définition, partagée par l'écran,
// l'assistant (copiée côté serveur par scripts/preparer-fonctions.js) et les tests. Sans import (règle des fichiers copiés).
//
//   statut refusee                                                   -> Rejetée
//   acceptee marquée « Traitée » par l'ordre en bloc                 -> Traitée
//   aucune case attendue, ou aucune décidée                          -> À traiter
//   au moins une case décidée, pas toutes                            -> En cours
//   toutes les cases attendues décidées                              -> Traitée
// Repli (tables pas encore installées dans la base de l'espace, ou ligne absente) : un des quatre mots du moteur, tiré du statut seul.

/** Le repli : les mots de l'écran (« À valider », « Acceptée », « Refusée » ne s'affichent plus, décision transverse). */
export const LIBELLE_STATUT_REPLI = Object.freeze({ a_valider: 'À traiter', acceptee: 'Traitée', refusee: 'Rejetée' });

/** Les quatre états du moteur, dans l'ordre où l'écran les montrera. */
export const ETATS_IA = Object.freeze(['À traiter', 'En cours', 'Traitée', 'Rejetée']);

const entier = (v) => {
  const n = typeof v === 'string' && /^\d+$/.test(v) ? Number(v) : v;
  return Number.isInteger(n) && n >= 0 ? n : null;
};

/**
 * @param {{ statut?: string, cases_attendues?: number|string, cases_decidees?: number|string, marquee_traitee?: boolean }|null|undefined} etat ligne de `factures_etat_ia`
 * @param {{ installe?: boolean, statut?: string }} [options] `installe: false` (tables absentes) ou ligne absente : repli sur le mot du statut.
 * @returns {string} le mot à afficher
 */
export function etatAffiche(etat, options = {}) {
  const statut = etat?.statut ?? options.statut ?? null;
  const attendues = entier(etat?.cases_attendues);
  const decidees = entier(etat?.cases_decidees);
  if (options.installe === false || !etat || attendues === null || decidees === null) return LIBELLE_STATUT_REPLI[statut] ?? '–';
  if (statut === 'refusee') return 'Rejetée';
  if (statut === 'acceptee' && etat.marquee_traitee === true) return 'Traitée';
  if (attendues === 0 || decidees === 0) return 'À traiter';
  if (decidees < attendues) return 'En cours';
  return 'Traitée';
}

/**
 * « N suggestions validées sur les M dernières » (fonction de la base `fiabilite_suggestions_ia`). Aucune suggestion jugée : null (l'écran affiche « – ⓘ »).
 * @param {{ validees?: number|string, jugees?: number|string }|null|undefined} f
 * @returns {string|null}
 */
export function phraseFiabilite(f) {
  const v = entier(f?.validees);
  const j = entier(f?.jugees);
  if (v === null || j === null || j === 0 || v > j) return null;
  return `${v} suggestion${v > 1 ? 's' : ''} validée${v > 1 ? 's' : ''} sur ${j === 1 ? 'la dernière' : `les ${j} dernières`}`;
}

/** Le texte de la bulle « – ⓘ » quand aucune suggestion n'a encore été jugée. */
export const FIABILITE_VIDE = 'Pas encore de suggestion jugée pour ce fournisseur.';

/**
 * L'étiquette d'une case (ligne de `factures_cases_ia`) : « à valider », « validée automatiquement », « validée par <nom> ». Le nom vient de `valide_par` ; une personne qui
 * n'est plus dans l'espace (`personneConnue(valide_par)` faux) : « – » avec l'explication.
 * @param {{ decidee?: boolean, origine?: string|null, valide_par?: string|null }} c
 * @param {(email: string) => boolean} [personneConnue]
 * @returns {{ texte: string, explication?: string }}
 */
export function etiquetteCase(c, personneConnue = () => true) {
  if (!c?.decidee) return { texte: 'à valider' };
  if (c.origine === 'ia_auto') return { texte: 'validée automatiquement' };
  const qui = typeof c.valide_par === 'string' ? c.valide_par : '';
  if (!qui || !personneConnue(qui)) return { texte: 'validée par –', explication: 'Cette personne n\'est plus dans l\'espace' };
  return { texte: `validée par ${qui}` };
}
