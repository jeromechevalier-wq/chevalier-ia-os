// TEMPORAIRE : à retirer avec l'outil de rattrapage des repères (voir .github/A-FAIRE.md et docs/outils-reglages.md).
// C5a (22/12/2026) : le PLAFOND D'ARGENT de l'IA du rattrapage des repères, par espace (décision du propriétaire : 3 € pour un espace, le défaut des autres reste 1 €).
// Rangé dans la fiche reglages_maison/maison (que seul le SDK d'administration lit et écrit : aucun navigateur), champ `reperes_ia_plafond_eur`, en euros, de 0,10 à 10, au centime.
// Ce fichier est le SEUL écrivain de ce champ : UN lot de coeur/donnees.js (`appliquer`) avec trois écritures : l'`update` du seul champ (jamais un `set` qui écraserait les comptes
// de la fiche), la ligne de journal `crm_audit` et sa copie avant / après `crm_audit_avant`. Fiche absente : refus (jamais de création). La personne (titulaire, voie de l'écran)
// est contrôlée AVANT, par le service (factures-reperes-lot.js). Lecture : à neuf à chaque appel (pas le cache de 60 s de securite/reglages-maison.js) ; tout doute = le défaut.
export const COLLECTION_FICHE_MAISON = 'reglages_maison';
export const DOCUMENT_FICHE_MAISON = 'maison';
export const CHAMP_PLAFOND_IA = 'reperes_ia_plafond_eur';
export const PLAFOND_IA_DEFAUT_CENTIMES = 100;   // 1 €
export const PLAFOND_IA_MIN_EUR = 0.1;
export const PLAFOND_IA_MAX_EUR = 10;
export const OUTIL_PLAFOND = 'achats_reperes_lot_plafond';

/** Un plafond en euros est-il acceptable ? Un nombre de 0,10 à 10, au centime près. */
export const plafondIaValide = (v) => typeof v === 'number' && Number.isFinite(v) && v >= PLAFOND_IA_MIN_EUR - 1e-9 && v <= PLAFOND_IA_MAX_EUR + 1e-9 && Math.abs(Math.round(v * 100) - v * 100) < 1e-6;

/** Le plafond en vigueur, en centimes : celui de la fiche s'il est valable, sinon le défaut (champ absent, hors bornes, fiche absente ou illisible, pas d'accès). */
export async function lirePlafondCentimes(donnees) {
  try {
    const v = donnees ? (await donnees.document(COLLECTION_FICHE_MAISON, DOCUMENT_FICHE_MAISON))?.[CHAMP_PLAFOND_IA] : undefined;
    return plafondIaValide(v) ? Math.round(v * 100) : PLAFOND_IA_DEFAUT_CENTIMES;
  } catch { return PLAFOND_IA_DEFAUT_CENTIMES; }
}

/**
 * Écrit le plafond (euros, déjà validé par `plafondIaValide`) au nom de `acteur` (e-mail en minuscules, contrôlé par l'appelant). Rend { avant (euros ou null), apres }.
 * Lève une erreur si l'accès manque, si la fiche est absente ou si le lot échoue : rien n'est écrit.
 */
export async function ecrirePlafond(donnees, { acteur, euros, maintenant = Date.now }) {
  if (!donnees) throw new Error('sans accès');
  const fiche = await donnees.document(COLLECTION_FICHE_MAISON, DOCUMENT_FICHE_MAISON);
  if (!fiche) throw new Error('fiche absente');
  const avant = plafondIaValide(fiche[CHAMP_PLAFOND_IA]) ? fiche[CHAMP_PLAFOND_IA] : null;
  const apres = Math.round(euros * 100) / 100;
  const id = donnees.nouvelId('crm_audit');
  const date = new Date(maintenant());
  await donnees.appliquer([
    { type: 'update', collection: COLLECTION_FICHE_MAISON, id: DOCUMENT_FICHE_MAISON, donnees: { [CHAMP_PLAFOND_IA]: apres } },
    { type: 'set', collection: 'crm_audit', id, donnees: { operationId: id, ordre: 1, date, acteur, via: 'ecran', outil: OUTIL_PLAFOND, collection: COLLECTION_FICHE_MAISON, docId: DOCUMENT_FICHE_MAISON, action: 'modifier', statut: 'succes', champsModifies: [CHAMP_PLAFOND_IA] } },
    { type: 'set', collection: 'crm_audit_avant', id, donnees: { operationId: id, collection: COLLECTION_FICHE_MAISON, docId: DOCUMENT_FICHE_MAISON, avant: { [CHAMP_PLAFOND_IA]: avant }, apres: { [CHAMP_PLAFOND_IA]: apres } } },
  ]);
  return { avant, apres };
}
