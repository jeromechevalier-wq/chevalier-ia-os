// AM3d (19/12/2026) : le SCHÉMA de la liste « Articles » dans l'adresse du navigateur (noms de paramètres, valeurs permises, défauts du logiciel). Même mécanique que les Factures
// (js/modules/achatsfactures/adresse-schema.js) et Prix et hausses, outil commun js/os/etat-adresse.js. Logique PURE. Les noms de paramètres ne sont jamais renommés (des liens et des assistants les utilisent).
// Mêmes noms que l'assistant (lister_articles_achat) quand le réglage existe des deux côtés : tri (designation, fournisseur, achete, poids, etat…), sens, etat, fournisseur, poids ; la recherche s'écrit `q` comme partout.
// Seuls les réglages que l'écran propose déjà : tri des colonnes, fenêtre « Filtres » (état de rapprochement, fournisseurs, article, prix, acheté, rapprochement des « Rapprochés », état de la négociation, à relancer),
// classes de poids, recherche. Hors adresse : colonnes choisies, « Mes vues », lignes dépliées, case cochées, défilement (ils restent dans l'onglet).
import { etatVersRequete } from '../../os/etat-adresse.js';
import { ETATS, TAILLES_ASSOCIATION, CRITERES_TRI_ARTICLES, montantSaisi } from './logique.js';
import { criteresDeTri } from './vue-negociations.js';
import { STATUTS_FOURNISSEUR } from '../achatscommun/statuts-fournisseurs.js';

/** Le tri et le sens du logiciel (ceux de l'écran avant le départ « Poids € », A75 : la préférence de départ n'est jamais écrite). */
export const TRI_ADRESSE_DEFAUT = Object.freeze({ critere: 'designation', sens: 'asc' });

/** Le sens du premier clic sur une colonne (le même que l'écran, `triApresClic`). */
export const SENS_NATUREL = Object.freeze(Object.fromEntries(criteresDeTri().map((c) => [c.id, c.sens])));

// Un montant d'un filtre « de … à … » se lit comme dans la fenêtre « Filtres » (montantSaisi), jamais d'une autre façon.
const centimes = (texte) => { const n = montantSaisi(texte); return n === null ? null : Math.round(n * 100); };

/** Le schéma de la liste « Articles », dans l'ordre d'écriture de l'adresse. */
export const SCHEMA_ARTICLES = Object.freeze([
  { cle: 'tri', param: 'tri', type: 'choix', choix: criteresDeTri().map((c) => c.id), defaut: TRI_ADRESSE_DEFAUT.critere, ecrireSiNonStandard: true },
  { cle: 'sens', param: 'sens', type: 'choix', choix: ['asc', 'desc'], defaut: TRI_ADRESSE_DEFAUT.sens, ecrireSiNonStandard: true, defautSelon: (v) => SENS_NATUREL[v.tri] },
  { cle: 'etats', param: 'etat', type: 'liste', autorises: ETATS.map((e) => e.id), defaut: [] },
  { cle: 'fournisseurs', param: 'fournisseur', type: 'liste', defaut: [] },
  { cle: 'favoris', param: 'favoris', type: 'choix', choix: ['oui'], defaut: '' },
  { cle: 'poids', param: 'poids', type: 'liste', autorises: ['A', 'B', 'C'], defaut: [] },
  { cle: 'article', param: 'article', type: 'texte', max: 120, defaut: '' },
  { cle: 'prixDe', param: 'prix_min', type: 'montant', centimes, defaut: '' },
  { cle: 'prixA', param: 'prix_max', type: 'montant', centimes, defaut: '' },
  { cle: 'acheteDe', param: 'achete_min', type: 'montant', centimes, defaut: '' },
  { cle: 'acheteA', param: 'achete_max', type: 'montant', centimes, defaut: '' },
  { cle: 'tailles', param: 'rapprochement', type: 'liste', autorises: TAILLES_ASSOCIATION.map((t) => t.id), defaut: [] },
  { cle: 'statuts', param: 'negociation', type: 'liste', autorises: [...STATUTS_FOURNISSEUR], defaut: [] },
  { cle: 'aRelancer', param: 'a_relancer', type: 'choix', choix: ['oui'], defaut: '' },
  { cle: 'recherche', param: 'q', type: 'texte', max: 200, defaut: '' },
]);

/** Les critères de tri que l'écran sait montrer (un test les compare à CRITERES_TRI_ARTICLES et à ceux de la négociation). */
export const TRIS_ADRESSE = Object.freeze(criteresDeTri().map((c) => c.id));
export const TRIS_ECRAN_ARTICLES = Object.freeze(CRITERES_TRI_ARTICLES.map((c) => c.id));

/** La liste standard écrite en toutes lettres : sert quand l'adresse nue voudrait dire autre chose (le départ « Poids € » se poserait au rechargement). */
export const REQUETE_STANDARD = `tri=${TRI_ADRESSE_DEFAUT.critere}&sens=${TRI_ADRESSE_DEFAUT.sens}`;

/** La requête (sans « ? ») qui décrit des valeurs plates (celles du schéma) : '' quand tout est standard. */
export const requeteDeValeurs = (valeurs) => etatVersRequete(valeurs, SCHEMA_ARTICLES);
