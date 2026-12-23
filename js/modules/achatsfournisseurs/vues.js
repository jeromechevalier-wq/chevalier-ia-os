// Les deux vues fournies de la liste des fournisseurs (page à vues, 07/12/2026) : lignes retenues, colonnes et tri de chacune. Logique PURE (testée par node) : aucun écran, aucun réseau.
// N4 (11/12/2026) : « Négociations » = Fournisseur, Coût des hausses depuis la date de départ par défaut (étape 5 de la machine à calculer les hausses), Où on en est ; les quatre statuts cochés (Terminé comprise), tri « à relancer d'abord ». La règle des statuts vient du chantier des statuts (achatscommun/statuts-fournisseurs.js) : elle n'est pas réécrite ici.
import { STATUTS_VUE_NEGOCIATIONS, LIBELLES_STATUT } from '../achatscommun/statuts-fournisseurs.js';
import { ANNEE_COUT_DEFAUT, idCout, triRetire } from '../achatscommun/cout-hausses-liste.js';
import { CRITERES_TRI_FOURNISSEURS } from './logique.js';

export const TYPE_LISTE_FOURNISSEURS = 'fournisseur';

export const VUES_FOURNISSEURS = Object.freeze([
  Object.freeze({ id: 'tous', nom: 'Tous les fournisseurs', statuts: Object.freeze([]), tri: null }), // tri : la préférence de la personne ; colonnes : toutes
  Object.freeze({ id: 'negociations', nom: 'Négociations', statuts: Object.freeze([...STATUTS_VUE_NEGOCIATIONS]), tri: Object.freeze({ critere: 'priorite', sens: 'desc' }), colonnes: Object.freeze(['fournisseur', idCout(ANNEE_COUT_DEFAUT), 'ou']) }),
]);
export const vueParId = (id) => VUES_FOURNISSEURS.find((v) => v.id === id) ?? null;

/** Les critères que la personne a AJOUTÉS à la vue : ses propres statuts n'en sont pas (ni pastille, ni compteur de « Filtres »). */
export const criteresAjoutes = (criteres, vue) => ({ ...criteres, statuts: (criteres.statuts ?? []).filter((s) => !vue.statuts.includes(s)) });

/** Un tri lisible ({ critere connu, sens }), ou null. */
export const triLisible = (t) => (t && CRITERES_TRI_FOURNISSEURS.some((c) => c.id === t.critere) && (t.sens === 'asc' || t.sens === 'desc') ? { critere: t.critere, sens: t.sens } : null);

/** Une vue enregistrée (« Mes vues ») est-elle encore affichable ? Un ancien tri (« Surcoût sur un an », « Hausse sur un an ») ne la bloque pas : elle s'ouvre avec le tri de sa vue de départ. */
export const etatValide = (etat) => Boolean(vueParId(etat?.vue) && etat.filtresAjoutes && typeof etat.filtresAjoutes === 'object' && (triLisible(etat.tri) || triRetire(etat.tri)));

/** Les critères de la vue « Négociations » en toutes lettres, d'après les statuts « en cours » encore cochés (« Terminé » seulement quand il est le seul) ; '' pour « Tous les fournisseurs ». */
export function texteVue(criteres, vue) {
  if (!vue.statuts.length) return '';
  const coches = criteres.statuts ?? [];
  const enCours = vue.statuts.filter((s) => coches.includes(s));
  const mots = (enCours.length ? enCours : coches).map((s) => LIBELLES_STATUT[s].replace(/^./, (c) => c.toLowerCase()));
  if (!mots.length) return 'tous les fournisseurs';
  return `au moins un article ${mots.length === 1 ? mots[0] : `${mots.slice(0, -1).join(', ')} ou ${mots[mots.length - 1]}`}`;
}
