// Sauvegarde du client : LA LISTE ÉCRITE de ce qui n'y entre jamais (spec « sauvegardes et restauration », C1). LOGIQUE PURE.
// Règle : un nom qui ressemble à un jeton, une clé, un secret ou un mot de passe doit être CLASSÉ ici (écarté ou gardé).
// Non classé, il est ÉCARTÉ quand même (on perd une colonne plutôt que de livrer un secret) et signalé ; le test C1 échoue pour les colonnes de la base.

// Colonnes de la base (« table.colonne »).
// couts_ia.cle_openrouter : la désignation d'une clé d'IA, qui peut en porter des morceaux.
export const COLONNES_ECARTEES = Object.freeze(['couts_ia.cle_openrouter']);
// Des clés « métier » (de quoi retrouver une ligne, un réglage), pas des clés d'accès.
export const COLONNES_GARDEES = Object.freeze([
  'achats_bl_lectures.cle',
  'achats_bl_liens.cle_bl_vue',
  'achats_bl_liens.cle_facture_vue',
  'achats_bons_cites.cle', // un numéro de bon normalisé
  'carnet_categories.cle',
  'carnet_comptes.cle',
  'carnet_pas_de_bl.cle',
  'courriels_envois.destinataires_cle',
  'courrier_courriels.cle_type',
  'courrier_courriels.cle_unicite',
  'couts_ia.cle_fiche',
  'envois_tiers_parts.cle',
  'factures_controles.cle',
  'factures_controles_a_refaire.cle',
  'familles_articles.cle_depart',
  'favoris.cle',
  'favoris_os.cle',
  'ibans_confirmes.malgre_cle_fausse',
  'noms_chantiers_lus.cle',
  'openrouter_cles_releves.cle_nom',
  'preferences_personnes.cle',
  'previsionnel_correspondances.cle',
  'previsionnel_lignes.cle',
  'previsionnel_reperes.cle',
  'previsionnel_rubriques.cle',
  'propositions_ia.objet_cle',
  'registre_tables.cle_metier',
  'registre_tables.raison_sans_cle_metier',
  'reglages_ia.cible_cle',
  'suggestions_comptes_reponses.cle', // la clé d'un article ou d'une désignation
  'tresorerie_lignes.cle_reprise',
]);
// Noms de champs (réglages Firestore, contenu des colonnes JSON) qui ressemblent à un secret mais n'en sont pas.
export const CHAMPS_GARDES = Object.freeze([
  'jetons_entree', 'jetons_sortie', 'jetonsEntree', 'jetonsSortie', // des nombres de « tokens » d'IA
  'nom_secret', 'nouveau_nom_secret', // des NOMS de secrets, jamais une valeur
]);
// Collections Firestore jamais copiées : autorisations de connexion, codes à usage unique, compteurs de protection, clés.
export const COLLECTIONS_ECARTEES = Object.freeze(['mcp_oauth', 'mcp_codes', 'mcp_limites', 'plateforme_cles']);

const mots = (nom) => String(nom).replace(/([a-z0-9])([A-Z])/g, '$1_$2').replace(/([A-Z]+)([A-Z][a-z])/g, '$1_$2').toLowerCase().replace(/[^a-z0-9]+/g, '_');
const SUSPECT = /secret|jeton|token|mdp|mot_?de_?passe|passwo?r?d|api_?key|cle_?api|cle_?privee|private_?key|cle_liens|credential|authorization|cookie|webhook/;
const CLE = /(^|_)(cles?|keys?)(_|$)/;

/** Ressemble à un secret. `large` (colonnes et collections) : le mot « clé » seul compte aussi. */
export const nomSuspect = (nom, large = false) => SUSPECT.test(mots(nom)) || (large && CLE.test(mots(nom)));

/** 'gardee' | 'ecartee' | 'non_classee' (= écartée aussi). */
export function classerColonne(table, colonne) {
  const nom = `${table}.${colonne}`;
  if (COLONNES_ECARTEES.includes(nom)) return 'ecartee';
  if (COLONNES_GARDEES.includes(nom) || CHAMPS_GARDES.includes(colonne)) return 'gardee';
  return nomSuspect(colonne, true) ? 'non_classee' : 'gardee';
}

export const champEcarte = (nom) => !CHAMPS_GARDES.includes(nom) && nomSuspect(nom);
export const collectionEcartee = (nom) => COLLECTIONS_ECARTEES.includes(nom) || nomSuspect(nom, true);

/** Copie d'une valeur JSON sans les champs au nom de secret, à toute profondeur. */
export function sansSecrets(v) {
  if (Array.isArray(v)) return v.map(sansSecrets);
  if (!v || typeof v !== 'object') return v;
  return Object.fromEntries(Object.entries(v).filter(([k]) => !champEcarte(k)).map(([k, x]) => [k, sansSecrets(x)]));
}
