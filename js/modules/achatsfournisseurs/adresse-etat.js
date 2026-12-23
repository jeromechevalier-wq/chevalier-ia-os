// AM3c (19/12/2026) : l'état des listes Fournisseurs et Négociations dans l'adresse du navigateur. Étage 2 de js/os/etat-adresse.js : la correspondance entre l'état de l'écran
// ({ criteres, tri, vueNeg }) et les valeurs plates du schéma (adresse-schema.js). Logique PURE. Hors adresse : colonnes choisies, « Mes vues », poids €, défilement, fiche ouverte.
import { CRITERES_FOURNISSEURS_VIDES, TRI_FOURNISSEURS_DEFAUT } from './logique.js';
import { schemaFournisseurs, statutsEnOrdre } from './adresse-schema.js';
import { requeteVersValeurs, etatVersRequete } from '../../os/etat-adresse.js';

export { schemaFournisseurs };
const vueDe = (negociations) => (negociations === true ? 'negociations' : 'tous');

/** Valeurs plates d'un état d'écran : `etat` = { criteres, tri, vueNeg }. */
export function etatVersValeurs(etat) {
  const c = { ...CRITERES_FOURNISSEURS_VIDES, ...(etat?.criteres ?? {}) };
  return {
    tri: etat?.tri?.critere ?? TRI_FOURNISSEURS_DEFAUT.critere, sens: etat?.tri?.sens ?? TRI_FOURNISSEURS_DEFAUT.sens,
    statuts: statutsEnOrdre(c.statuts), fournisseurs: [...(c.fournisseurs ?? [])], favoris: c.favoris === 'oui' ? 'oui' : '', iban: c.iban ?? '',
    facturesDe: c.facturesDe ?? '', facturesA: c.facturesA ?? '', coutDe: c.coutDe ?? '', coutA: c.coutA ?? '', recentDe: c.recentDe ?? '', recentA: c.recentA ?? '',
    periodeDe: c.periodeDe ?? '', periodeA: c.periodeA ?? '', periodeToutes: c.periodeToutes === true ? 'toutes' : '',
    affichage: etat?.vueNeg === 'liste' ? 'liste' : 'kanban', recherche: c.recherche ?? '',
  };
}

/** L'état d'écran { criteres, tri, vueNeg } pour des valeurs plates (celles de `requeteVersValeurs`). Les dates posent « dates choisies » : « Toutes les factures » s'éteint alors (comme dans la fenêtre « Filtres »). */
export function valeursVersEtat(valeurs) {
  const v = valeurs ?? {};
  const dates = Boolean(v.periodeDe || v.periodeA);
  return {
    criteres: {
      ...CRITERES_FOURNISSEURS_VIDES,
      recherche: v.recherche ?? '', fournisseurs: [...(v.fournisseurs ?? [])], favoris: v.favoris === 'oui' ? 'oui' : '', iban: v.iban ?? '',
      facturesDe: v.facturesDe ?? '', facturesA: v.facturesA ?? '', coutDe: v.coutDe ?? '', coutA: v.coutA ?? '', recentDe: v.recentDe ?? '', recentA: v.recentA ?? '',
      periodeDe: v.periodeDe ?? '', periodeA: v.periodeA ?? '', periodeToutes: !dates && v.periodeToutes === 'toutes',
      statuts: statutsEnOrdre(v.statuts),
    },
    tri: { critere: v.tri ?? TRI_FOURNISSEURS_DEFAUT.critere, sens: v.sens ?? TRI_FOURNISSEURS_DEFAUT.sens },
    vueNeg: v.affichage === 'liste' ? 'liste' : 'kanban',
  };
}

/** La requête (sans « ? ») qui décrit un état d'écran pour une vue : '' quand l'état est standard. */
export const requeteDeEtat = (etat, negociations) => etatVersRequete(etatVersValeurs(etat), schemaFournisseurs(vueDe(negociations)));

/** Lit la requête d'une adresse : { etat, reconnus, ignores } ; `etat` = état de départ (réglages lus + défauts du logiciel de la vue). */
export function etatDeRequete(requete, negociations) {
  const { valeurs, reconnus, ignores } = requeteVersValeurs(requete, schemaFournisseurs(vueDe(negociations)));
  return { etat: valeursVersEtat(valeurs), reconnus, ignores };
}
