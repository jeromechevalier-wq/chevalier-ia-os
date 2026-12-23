// AM3d (19/12/2026) : l'état de la liste « Articles » dans l'adresse. Étage 2 de js/os/etat-adresse.js (modèles : achatsfactures et tableauachats/adresse-etat.js) : la correspondance entre les
// critères et le tri de l'écran (ecran.js : `criteres`, `tri`) et les valeurs plates du schéma (adresse-schema.js). Logique PURE.
import { CRITERES_ARTICLES_VIDES, etatsConnus } from './logique.js';
import { requeteVersValeurs } from '../../os/etat-adresse.js';
import { SCHEMA_ARTICLES, TRI_ADRESSE_DEFAUT, requeteDeValeurs } from './adresse-schema.js';

const CLES_LISTES = ['fournisseurs', 'poids', 'tailles', 'statuts'];

/** Valeurs plates de l'état de l'écran : `criteres` (CRITERES_ARTICLES_VIDES + statuts, aRelancer) et `tri` { critere, sens }. */
export function etatVersValeurs(criteres, tri) {
  const c = criteres ?? {};
  return {
    tri: tri?.critere ?? TRI_ADRESSE_DEFAUT.critere, sens: tri?.sens ?? TRI_ADRESSE_DEFAUT.sens,
    etats: etatsConnus(c.etats), ...Object.fromEntries(CLES_LISTES.map((k) => [k, [...(c[k] ?? [])]])),
    favoris: c.favoris === 'oui' ? 'oui' : '', article: c.article ?? '', prixDe: c.prixDe ?? '', prixA: c.prixA ?? '', acheteDe: c.acheteDe ?? '', acheteA: c.acheteA ?? '',
    aRelancer: c.aRelancer === true ? 'oui' : '', recherche: c.recherche ?? '',
  };
}

/** Les critères et le tri de l'écran pour des valeurs plates (les critères absents prennent ceux d'un écran sans filtre). */
export function valeursVersEtat(valeurs) {
  const v = valeurs ?? {};
  const criteres = {
    ...CRITERES_ARTICLES_VIDES, recherche: v.recherche ?? '', etats: [...(v.etats ?? [])], fournisseurs: [...(v.fournisseurs ?? [])], poids: [...(v.poids ?? [])], tailles: [...(v.tailles ?? [])],
    favoris: v.favoris === 'oui' ? 'oui' : '', article: v.article ?? '', prixDe: v.prixDe ?? '', prixA: v.prixA ?? '', acheteDe: v.acheteDe ?? '', acheteA: v.acheteA ?? '',
    statuts: [...(v.statuts ?? [])], aRelancer: v.aRelancer === 'oui',
  };
  return { criteres, tri: { critere: v.tri ?? TRI_ADRESSE_DEFAUT.critere, sens: v.sens ?? TRI_ADRESSE_DEFAUT.sens } };
}

/** La requête (sans « ? ») qui décrit un état de l'écran : '' quand l'état est standard. */
export const requeteDeEtat = (criteres, tri) => requeteDeValeurs(etatVersValeurs(criteres, tri));

/** Lit la requête d'une adresse : { criteres, tri, reconnus, ignores } ; `reconnus` vrai si au moins un réglage valable. */
export function etatDeRequete(requete) {
  const { valeurs, reconnus, ignores } = requeteVersValeurs(requete, SCHEMA_ARTICLES);
  return { ...valeursVersEtat(valeurs), reconnus, ignores };
}
