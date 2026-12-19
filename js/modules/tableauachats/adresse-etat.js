// AM3b (19/12/2026) : l'état de la liste « Prix et hausses » dans l'adresse. Étage 2 de js/os/etat-adresse.js (modèle : achatsfactures/adresse-etat.js) : la correspondance entre l'objet d'état O1
// de l'écran (etat-hausses.js) et les valeurs plates du schéma (adresse-schema.js). Logique PURE.
import { etatInitial, etatValide } from './etat-hausses.js';
import { TRI_GROUPES_DEFAUT } from './prix.js';
import { requeteVersValeurs } from '../../os/etat-adresse.js';
import { SCHEMA_HAUSSES, requeteDeValeurs } from './adresse-schema.js';

/** Valeurs plates d'un état O1 (l'état de l'écran). « En discussion » n'est plus un filtre mais une vue : jamais dans l'adresse. */
export function etatVersValeurs(etat) {
  const f = etat?.filtresAjoutes ?? {};
  return {
    tri: etat?.tri?.critere ?? TRI_GROUPES_DEFAUT.cle, sens: etat?.tri?.sens ?? TRI_GROUPES_DEFAUT.sens,
    fournisseurs: [...(f.fournisseurs ?? [])], poids: [...(f.poids ?? [])], etat: f.etat ?? '', hausses: f.hausses === true ? 'oui' : '',
    recherche: etat?.recherche ?? '',
  };
}

/** Un état O1 valide (`etatValide`) pour des valeurs plates et la vue du chemin de l'adresse. */
export function valeursVersEtat(valeurs, vueId) {
  const e = etatInitial(vueId);
  const v = valeurs ?? {};
  const etat = {
    ...e,
    filtresAjoutes: { ...e.filtresAjoutes, fournisseurs: [...(v.fournisseurs ?? [])], poids: [...(v.poids ?? [])], etat: v.etat ? v.etat : null, hausses: v.hausses === 'oui' },
    recherche: v.recherche ?? '',
    tri: { critere: v.tri ?? TRI_GROUPES_DEFAUT.cle, sens: v.sens ?? TRI_GROUPES_DEFAUT.sens },
  };
  return etatValide(etat) ? etat : e;
}

/** La requête (sans « ? ») qui décrit un état O1 : '' quand l'état est standard. */
export const requeteDeEtat = (etat) => requeteDeValeurs(etatVersValeurs(etat));

/** Lit la requête d'une adresse : { etat, reconnus, ignores } ; `etat` est l'état de départ (vue du chemin + réglages lus + défauts du logiciel). */
export function etatDeRequete(requete, vueId) {
  const { valeurs, reconnus, ignores } = requeteVersValeurs(requete, SCHEMA_HAUSSES);
  return { etat: valeursVersEtat(valeurs, vueId), reconnus, ignores };
}
