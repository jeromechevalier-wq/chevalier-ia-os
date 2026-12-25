// MCP1-B (19/12/2026) : le SCHÉMA de la liste des Factures dans l'adresse (noms de paramètres, valeurs permises, défauts du logiciel), sorti de adresse-etat.js pour que le serveur
// (assistant MCP : `adresse_ecran`) écrive l'adresse avec EXACTEMENT le même schéma que l'écran. Logique PURE ; seuls imports : ./logique.js et l'outil commun js/os/etat-adresse.js
// (copiés dans functions/partage/ par scripts/preparer-fonctions.js). Les noms de paramètres ne sont jamais renommés (des liens et des assistants les utilisent).
import { CRITERES_TRI, TRI_DEFAUT, STATUTS, centimesSaisis } from './logique.js';
import { etatVersRequete } from '../../os/etat-adresse.js';

const SENS_NATUREL = Object.freeze(Object.fromEntries(CRITERES_TRI.map((c) => [c.id, c.sens])));

/** Le schéma de la liste des Factures, dans l'ordre d'écriture de l'adresse. */
export const SCHEMA_FACTURES = Object.freeze([
  { cle: 'tri', param: 'tri', type: 'choix', choix: CRITERES_TRI.map((c) => c.id), defaut: TRI_DEFAUT.critere, ecrireSiNonStandard: true },
  { cle: 'sens', param: 'sens', type: 'choix', choix: ['asc', 'desc'], defaut: TRI_DEFAUT.sens, ecrireSiNonStandard: true, defautSelon: (v) => SENS_NATUREL[v.tri] },
  { cle: 'statuts', param: 'statut', type: 'liste', autorises: STATUTS.map((s) => s.id), defaut: [] },
  { cle: 'fournisseurs', param: 'fournisseur', type: 'liste', defaut: [] },
  { cle: 'chantiers', param: 'chantier', type: 'liste', defaut: [] },
  { cle: 'numero', param: 'numero', type: 'texte', max: 60, defaut: '' },
  { cle: 'du', param: 'date_du', type: 'date', defaut: '' },
  { cle: 'au', param: 'date_au', type: 'date', defaut: '' },
  { cle: 'montantDe', param: 'montant_min', type: 'montant', centimes: centimesSaisis, defaut: '' }, // la lecture d'un montant est celle des filtres de l'écran
  { cle: 'montantA', param: 'montant_max', type: 'montant', centimes: centimesSaisis, defaut: '' },
  { cle: 'decideeDu', param: 'decidee_du', type: 'date', defaut: '' },
  { cle: 'decideeAu', param: 'decidee_au', type: 'date', defaut: '' },
  { cle: 'controles', param: 'controles', type: 'choix', choix: ['oui', 'non', 'acquitte'], defaut: '' }, // « acquitte » (Acquitter 2) : avec un point acquitté
  // Liste des factures (20/12/2026) : les colonnes d'avancement et « acceptée malgré une alerte ». 25/12/2026 : « etape_chantier » (colonne « Chantier ») ; les deux
  // anciens paramètres restent compris.
  { cle: 'avBl', param: 'bl', type: 'choix', choix: ['a_faire', 'fini', 'sans'], defaut: '' },
  { cle: 'avEtape', param: 'etape_chantier', type: 'choix', choix: ['a_faire', 'fini', 'sans'], defaut: '' },
  { cle: 'avChantiers', param: 'chantiers_faits', type: 'choix', choix: ['a_faire', 'fini', 'sans'], defaut: '' },
  { cle: 'avCategories', param: 'categories_faites', type: 'choix', choix: ['a_faire', 'fini', 'sans'], defaut: '' },
  { cle: 'malgreAlerte', param: 'malgre_alerte', type: 'choix', choix: ['oui', 'non'], defaut: '' },
  { cle: 'tests', param: 'tests', type: 'choix', choix: ['exclure', 'seulement'], equivalents: { inclure: '' }, defaut: '' }, // « inclure » (Tout) = standard, jamais écrit
  { cle: 'recherche', param: 'q', type: 'texte', max: 200, defaut: '' },
]);

/** La requête (sans « ? ») qui décrit des valeurs plates (celles du schéma) : '' quand tout est standard. */
export const requeteDeValeurs = (valeurs) => etatVersRequete(valeurs, SCHEMA_FACTURES);
