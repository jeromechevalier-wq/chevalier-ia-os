// AM3b (19/12/2026) : le SCHÉMA de la liste « Prix et hausses » dans l'adresse du navigateur (noms de paramètres, valeurs permises, défauts du logiciel). Même mécanique que les Factures
// (js/modules/achatsfactures/adresse-schema.js, outil commun js/os/etat-adresse.js). Logique PURE. Les noms de paramètres ne sont jamais renommés (des liens et des assistants les utilisent).
// La vue (« à décider », « à négocier »…) reste dans le CHEMIN de l'adresse (vues-hausses.js) : pas de paramètre « vue ». Colonnes choisies, page, ligne ouverte, courbes masquées : hors adresse.
// Seuls les réglages que l'écran propose déjà : tri des colonnes, filtres Fournisseur / Poids / État de rapprochement / Hausses seulement, recherche.
import { etatVersRequete } from '../../os/etat-adresse.js';
import { FILTRES_ETAT, TRI_GROUPES_DEFAUT } from './prix.js';
import { TRIS_HAUSSES } from './vues-hausses.js';

/** Le sens du premier clic sur une colonne (tri.js, `sensInitial`) : les colonnes de chiffres commencent par les plus gros, les textes de A à Z. */
export const SENS_NATUREL = Object.freeze({ nom: 'asc', depense: 'desc', prix_min: 'desc', prix_max: 'desc', ecart_pct: 'desc', variation_pct: 'desc', etat_rang: 'asc' });

/** Le schéma de la liste « Prix et hausses », dans l'ordre d'écriture de l'adresse. */
export const SCHEMA_HAUSSES = Object.freeze([
  { cle: 'tri', param: 'tri', type: 'choix', choix: TRIS_HAUSSES.map((c) => c.cle), defaut: TRI_GROUPES_DEFAUT.cle, ecrireSiNonStandard: true },
  { cle: 'sens', param: 'sens', type: 'choix', choix: ['asc', 'desc'], defaut: TRI_GROUPES_DEFAUT.sens, ecrireSiNonStandard: true, defautSelon: (v) => SENS_NATUREL[v.tri] },
  { cle: 'fournisseurs', param: 'fournisseur', type: 'liste', defaut: [] },
  { cle: 'poids', param: 'poids', type: 'liste', autorises: ['A', 'B', 'C'], defaut: [] },
  { cle: 'etat', param: 'etat', type: 'choix', choix: FILTRES_ETAT.map((e) => e.id), defaut: '' },
  { cle: 'hausses', param: 'hausses', type: 'choix', choix: ['oui'], defaut: '' },
  { cle: 'recherche', param: 'q', type: 'texte', max: 200, defaut: '' },
]);

/** La requête (sans « ? ») qui décrit des valeurs plates (celles du schéma) : '' quand tout est standard. */
export const requeteDeValeurs = (valeurs) => etatVersRequete(valeurs, SCHEMA_HAUSSES);
