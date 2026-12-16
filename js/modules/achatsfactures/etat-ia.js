// L'ÉTAT AFFICHÉ d'une facture, tiré des nombres de la vue `factures_etat_ia` (migration 104, moteur de règles, PR R1). UNE seule définition, partagée par l'écran,
// l'assistant (copiée côté serveur par scripts/preparer-fonctions.js) et les tests. Sans import (règle des fichiers copiés).
//
//   statut refusee                                                   -> Rejetée
//   marquée « Traitée » par l'ordre en bloc (non refusée)             -> Traitée (migration 109 : aussi une « à valider », ordre « toutes les factures restantes »)
//   aucune case attendue, ou aucune décidée                          -> À traiter
//   au moins une case décidée, pas toutes                            -> En cours
//   toutes les cases attendues décidées                              -> Traitée (la case agence n'est décidée qu'à l'acceptation ; une marque en vigueur, elle, vaut pour toute facture non refusée)
//   statut inconnu                                                   -> « – » (expliquerEtat donne la raison pour la bulle ⓘ)
// REPLI (la migration 104 n'est pas encore installée dans la base de l'espace, ou la ligne de la vue manque) : un des mots de l'écran, tiré du statut seul, SANS les cases :
//   a_valider -> À traiter, acceptee -> Traitée, refusee -> Rejetée. Le mot « En cours » n'existe pas en repli (il faut les cases pour le savoir). Les anciens mots
//   « À valider / Acceptée / Refusée » ne s'affichent plus (décision transverse). Aucune case ne se valide en repli (la porte répond « pas encore installée »).

/** Le repli : les mots de l'écran (« À valider », « Acceptée », « Refusée » ne s'affichent plus, décision transverse). */
export const LIBELLE_STATUT_REPLI = Object.freeze({ a_valider: 'À traiter', acceptee: 'Traitée', refusee: 'Rejetée' });

/** Les quatre états du moteur, dans l'ordre où l'écran les montrera. */
export const ETATS_IA = Object.freeze(['À traiter', 'En cours', 'Traitée', 'Rejetée']);
const STATUTS = Object.freeze(['a_valider', 'acceptee', 'refusee']);
/** La raison montrée dans la bulle ⓘ quand l'état est « – » (donnée manquante : on le dit). */
export const RAISON_ETAT_INCONNU = 'État inconnu : le statut de cette facture n\'est pas reconnu.';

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
  if (!STATUTS.includes(statut)) return '–';
  if (options.installe === false || !etat || attendues === null || decidees === null) return LIBELLE_STATUT_REPLI[statut];
  if (statut === 'refusee') return 'Rejetée';
  if (etat.marquee_traitee === true) return 'Traitée';   // 109 : toute facture non refusée marquée par l'ordre en bloc
  if (attendues === 0 || decidees === 0) return 'À traiter';
  if (decidees < attendues) return 'En cours';
  return 'Traitée';
}

/**
 * Le mot et, s'il vaut « – », la raison (bulle ⓘ). Mêmes arguments que etatAffiche.
 * @returns {{ mot: string, explication?: string }}
 */
export function expliquerEtat(etat, options = {}) {
  const mot = etatAffiche(etat, options);
  return mot === '–' ? { mot, explication: RAISON_ETAT_INCONNU } : { mot };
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

/** Le texte quand la case a été décidée sans adresse de personne (robot de n8n, chantier relié par l'ancien chemin sans auteur connu). */
export const VALIDEE_ANCIEN_CIRCUIT = 'validée par l\'ancien circuit';

/**
 * L'étiquette d'une case (ligne de `factures_cases_ia`) : « à valider », « validée automatiquement », « validée par <nom> », « validée par l'ancien circuit ».
 * `valide_par` est une adresse (ou un nom de robot, ou rien) ; `nomDe(adresse)` rend le nom à afficher (sinon l'adresse) ; une personne qui n'est plus dans l'espace
 * (`personneConnue(adresse)` faux) : « – » avec l'explication.
 * @param {{ decidee?: boolean, origine?: string|null, valide_par?: string|null }} c
 * @param {(email: string) => boolean} [personneConnue]
 * @param {(email: string) => string|null|undefined} [nomDe]
 * @returns {{ texte: string, explication?: string }}
 */
export function etiquetteCase(c, personneConnue = () => true, nomDe = () => null) {
  if (!c?.decidee) return { texte: 'à valider' };
  if (c.origine === 'ia_auto') return { texte: 'validée automatiquement' };
  const qui = typeof c.valide_par === 'string' ? c.valide_par.trim() : '';
  if (!qui.includes('@')) return { texte: VALIDEE_ANCIEN_CIRCUIT };
  if (!personneConnue(qui)) return { texte: 'validée par –', explication: 'Cette personne n\'est plus dans l\'espace' };
  const nom = nomDe(qui);
  return { texte: `validée par ${typeof nom === 'string' && nom.trim() ? nom.trim() : qui}` };
}
