// AM3 (18/12/2026) : l'état de la liste des Factures dans l'adresse du navigateur. Étage 2 de js/os/etat-adresse.js : le SCHÉMA de la liste (noms de paramètres, valeurs permises,
// défauts du logiciel) et la correspondance entre l'objet d'état O1 de l'écran (etat-vues.js) et les valeurs plates de l'outil commun. Logique PURE.
// La vue (« à contrôler », « toutes »…) reste dans le CHEMIN de l'adresse (vues.js) : pas de paramètre « vue ». Colonnes choisies, page, ligne ouverte : hors adresse (étape 2).
// Les noms de paramètres ne sont jamais renommés (des liens et des assistants les utilisent).
import { CRITERES_TRI, TRI_DEFAUT, STATUTS, centimesSaisis } from './logique.js';
import { etatInitial, etatValide } from './etat-vues.js';
import { requeteVersValeurs, etatVersRequete } from '../../os/etat-adresse.js';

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
  { cle: 'controles', param: 'controles', type: 'choix', choix: ['oui', 'non'], defaut: '' },
  { cle: 'tests', param: 'tests', type: 'choix', choix: ['exclure', 'seulement'], equivalents: { inclure: '' }, defaut: '' }, // « inclure » (Tout) = standard, jamais écrit
  { cle: 'recherche', param: 'q', type: 'texte', max: 200, defaut: '' },
]);

/** Valeurs plates d'un état O1 (l'état de l'écran). */
export function etatVersValeurs(etat) {
  const f = etat?.filtresAjoutes ?? {};
  return {
    tri: etat?.tri?.critere ?? TRI_DEFAUT.critere, sens: etat?.tri?.sens ?? TRI_DEFAUT.sens,
    statuts: [...(f.statuts ?? [])], fournisseurs: [...(f.fournisseurs ?? [])], chantiers: [...(f.chantiers ?? [])],
    numero: f.numero ?? '', du: f.du ?? '', au: f.au ?? '', montantDe: f.montantDe ?? '', montantA: f.montantA ?? '',
    decideeDu: f.decideeDu ?? '', decideeAu: f.decideeAu ?? '', controles: f.controles ?? '', tests: f.tests === 'inclure' ? '' : (f.tests ?? ''),
    recherche: etat?.recherche ?? '',
  };
}

/** Un état O1 valide (`etatValide`) pour des valeurs plates et la vue du chemin de l'adresse. */
export function valeursVersEtat(valeurs, vueId) {
  const e = etatInitial(vueId);
  const v = valeurs ?? {};
  const etat = {
    ...e,
    filtresAjoutes: {
      ...e.filtresAjoutes,
      statuts: [...(v.statuts ?? [])], fournisseurs: [...(v.fournisseurs ?? [])], chantiers: [...(v.chantiers ?? [])],
      numero: v.numero ?? '', du: v.du ?? '', au: v.au ?? '', montantDe: v.montantDe ?? '', montantA: v.montantA ?? '',
      decideeDu: v.decideeDu ?? '', decideeAu: v.decideeAu ?? '', controles: v.controles ?? '', tests: v.tests ?? '',
    },
    recherche: v.recherche ?? '',
    tri: { critere: v.tri ?? TRI_DEFAUT.critere, sens: v.sens ?? TRI_DEFAUT.sens },
  };
  return etatValide(etat) ? etat : e;
}

/** La requête (sans « ? ») qui décrit un état O1 : '' quand l'état est standard. */
export const requeteDeEtat = (etat) => etatVersRequete(etatVersValeurs(etat), SCHEMA_FACTURES);

/** Lit la requête d'une adresse : { etat, reconnus, ignores } ; `etat` est l'état de départ (vue du chemin + réglages lus + défauts du logiciel). */
export function etatDeRequete(requete, vueId) {
  const { valeurs, reconnus, ignores } = requeteVersValeurs(requete, SCHEMA_FACTURES);
  return { etat: valeursVersEtat(valeurs, vueId), reconnus, ignores };
}
