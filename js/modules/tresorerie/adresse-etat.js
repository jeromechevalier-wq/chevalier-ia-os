// AM3e (19/12/2026) : l'état de l'Échéancier de la Trésorerie dans l'adresse du navigateur. Étage 2 de js/os/etat-adresse.js : la correspondance entre l'état de l'écran
// (etat.js : { vue, mois, recherche, colonnes, tri }) et les valeurs plates du schéma (adresse-schema.js). Logique PURE. Hors adresse : « Mes vues », colonnes choisies, fenêtres, défilement.
// Limite connue : un filtre « aucune valeur gardée » (liste de valeurs gardées vide) ne s'écrit pas (une liste vide n'a pas de forme dans l'adresse).
import { COLONNES_FILTRE, CRITERE_CLASSEUR, VUE_DEPART, critereDuTri, triDuCritere, vueTableau } from './logique.js';
import { SCHEMA_TRESORERIE, VALEUR_VIDE, moisValable, PARAMS_FOURCHETTE } from './adresse-schema.js';
import { requeteVersValeurs, etatVersRequete, centimesDeTexte } from '../../os/etat-adresse.js';

export { SCHEMA_TRESORERIE };
const versAdresse = (cle) => (cle === '' ? VALEUR_VIDE : cle);
const depuisAdresse = (v) => (v === VALEUR_VIDE ? '' : v);
const texteCentimes = (c) => (Number.isInteger(c) ? String(Number((c / 100).toFixed(2))) : '');
const genreFourchette = (d) => (d.genre === 'texte' ? d.enPlus?.genre : d.genre);

/** Valeurs plates d'un état d'écran. `moisCourant` : le mois que le serveur choisit sans demande (jamais écrit). */
export function etatVersValeurs(etat, moisCourant = null) {
  const e = etat ?? {};
  const vue = vueTableau(e.vue)?.id ?? VUE_DEPART;
  const critere = critereDuTri(e.tri);
  const v = {
    vue, mois: moisValable(e.mois) && e.mois !== moisCourant ? e.mois : '',
    tri: critere, sens: critere === CRITERE_CLASSEUR ? 'asc' : (e.tri?.sens === 'desc' ? 'desc' : 'asc'), recherche: e.recherche ?? '',
  };
  for (const d of COLONNES_FILTRE) {
    const f = e.colonnes?.[d.id] ?? {};
    v[`${d.id}.inclus`] = Array.isArray(f.inclus) ? f.inclus.map(versAdresse) : [];
    v[`${d.id}.exclus`] = !Array.isArray(f.inclus) && Array.isArray(f.exclus) ? f.exclus.map(versAdresse) : [];
    if (PARAMS_FOURCHETTE[d.id]) {
      const montant = genreFourchette(d) === 'montant';
      v[`${d.id}.de`] = montant ? texteCentimes(f.de) : (f.de ?? '');
      v[`${d.id}.a`] = montant ? texteCentimes(f.a) : (f.a ?? '');
    }
  }
  return v;
}

/** L'état d'écran { vue, mois, recherche, colonnes, tri } pour des valeurs plates. `mois` null = le mois courant. */
export function valeursVersEtat(valeurs) {
  const v = valeurs ?? {};
  const colonnes = {};
  for (const d of COLONNES_FILTRE) {
    const inclus = v[`${d.id}.inclus`] ?? [];
    const exclus = v[`${d.id}.exclus`] ?? [];
    const montant = genreFourchette(d) === 'montant';
    const borne = (t) => (t === '' || t === undefined ? null : montant ? centimesDeTexte(t) : t);
    const de = PARAMS_FOURCHETTE[d.id] ? borne(v[`${d.id}.de`]) : null;
    const a = PARAMS_FOURCHETTE[d.id] ? borne(v[`${d.id}.a`]) : null;
    if (inclus.length) colonnes[d.id] = { inclus: inclus.map(depuisAdresse), de, a };
    else if (exclus.length || de !== null || a !== null) colonnes[d.id] = { exclus: exclus.map(depuisAdresse), de, a };
  }
  const tri = triDuCritere({ critere: v.tri ?? CRITERE_CLASSEUR, sens: v.sens });
  return { vue: vueTableau(v.vue)?.id ?? VUE_DEPART, mois: moisValable(v.mois) ? v.mois : null, recherche: v.recherche ?? '', colonnes, tri };
}

/** La requête (sans « ? ») d'un état d'écran : '' quand l'état est standard. */
export const requeteDeEtat = (etat, moisCourant = null) => etatVersRequete(etatVersValeurs(etat, moisCourant), SCHEMA_TRESORERIE);

/** Lit la requête d'une adresse : { etat, reconnus, ignores }. */
export function etatDeRequete(requete) {
  let lu = requeteVersValeurs(requete, SCHEMA_TRESORERIE);
  if (lu.valeurs.mois && !moisValable(lu.valeurs.mois)) { // un mois illisible est ignoré (et ne compte pas comme réglage reconnu)
    const p = new URLSearchParams(String(requete ?? '').replace(/^\?/, ''));
    p.delete('mois');
    lu = requeteVersValeurs(p.toString(), SCHEMA_TRESORERIE);
    lu.ignores.push('mois');
  }
  return { etat: valeursVersEtat(lu.valeurs), reconnus: lu.reconnus, ignores: lu.ignores };
}
