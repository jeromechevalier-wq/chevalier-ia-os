// L'objet d'état d'une liste de Factures (spec vues, listes et onglets, O1) : { typeListe, vue, filtresAjoutes, recherche, tri, page, ligneOuverte }.
// Un objet SIMPLE (textes, nombres, tableaux, null, rien d'autre : jamais une fonction) : le magasin des postes de travail le copie en profondeur et refuse tout état avec une fonction.
// L'écran sait se dessiner à partir de cet état et le rend quand on le quitte. Logique PURE : aucune des fonctions ne modifie l'état reçu.
import { CRITERES_VIDES, CRITERES_TRI, TRI_DEFAUT } from './logique.js';
import { TYPE_LISTE_FACTURES, VUE_PAR_DEFAUT, vueParId, vueDeSegments, LISTE_FACTURES_A_VUES } from './vues.js';

const CLES_ETAT = ['typeListe', 'vue', 'filtresAjoutes', 'recherche', 'tri', 'page', 'ligneOuverte'];

/** Les filtres ajoutés vides : la forme de CRITERES_VIDES sans la recherche (rangée à part), en copie. */
export function filtresAjoutesVides() {
  const { recherche, ...reste } = CRITERES_VIDES;
  return Object.fromEntries(Object.entries(reste).map(([k, v]) => [k, Array.isArray(v) ? [...v] : v]));
}

/** État d'une liste qui s'ouvre sur la vue `vueId` (une vue inconnue ouvre la vue par défaut). */
export function etatInitial(vueId = VUE_PAR_DEFAUT) {
  return {
    typeListe: TYPE_LISTE_FACTURES, vue: vueParId(vueId) ? vueId : VUE_PAR_DEFAUT, filtresAjoutes: filtresAjoutesVides(), recherche: '',
    tri: { ...TRI_DEFAUT }, page: null, ligneOuverte: null,
  };
}

/** Q5 : une autre vue retire les filtres ajoutés ET la recherche, garde le tri ; la page repart de zéro. Nouvel état. */
export function etatApresChangementDeVue(etat, vueId) {
  return {
    typeListe: TYPE_LISTE_FACTURES, vue: vueParId(vueId) ? vueId : VUE_PAR_DEFAUT, filtresAjoutes: filtresAjoutesVides(), recherche: '',
    tri: { critere: etat?.tri?.critere ?? TRI_DEFAUT.critere, sens: etat?.tri?.sens ?? TRI_DEFAUT.sens }, page: null, ligneOuverte: null,
  };
}

/** Filtres ajoutés le 20/12/2026 (liste des factures) : absents d'un état plus ancien. */
export const CLES_FILTRES_RECENTES = Object.freeze(['avBl', 'avChantiers', 'avCategories', 'malgreAlerte']);
const estTexte = (v) => typeof v === 'string';
const estListeDeTextes = (v) => Array.isArray(v) && v.every(estTexte);

/** Vrai quand l'état est complet, de la bonne forme et ne cite que des choses connues. Ne lève jamais. */
export function etatValide(etat) {
  try {
    if (!etat || typeof etat !== 'object' || Array.isArray(etat)) return false;
    const cles = Object.keys(etat);
    if (cles.length !== CLES_ETAT.length || !CLES_ETAT.every((k) => cles.includes(k))) return false;
    if (etat.typeListe !== TYPE_LISTE_FACTURES || !vueParId(etat.vue) || !estTexte(etat.recherche)) return false;
    const f = etat.filtresAjoutes;
    if (!f || typeof f !== 'object' || Array.isArray(f)) return false;
    const attendues = filtresAjoutesVides();
    const clesF = Object.keys(f);
    // Un état enregistré AVANT l'arrivée d'un filtre (vue personnelle, onglet gardé) reste valide : seuls les filtres de CLES_FILTRES_RECENTES peuvent manquer (ils valent alors « tout »).
    if (clesF.some((k) => !(k in attendues))) return false;
    for (const [k, v] of Object.entries(attendues)) {
      if (!(k in f)) { if (CLES_FILTRES_RECENTES.includes(k)) continue; return false; }
      if (Array.isArray(v) ? !estListeDeTextes(f[k]) : !estTexte(f[k])) return false;
    }
    const t = etat.tri;
    if (!t || typeof t !== 'object' || !CRITERES_TRI.some((c) => c.id === t.critere) || (t.sens !== 'asc' && t.sens !== 'desc') || Object.keys(t).length !== 2) return false;
    if (etat.page !== null && !(Number.isInteger(etat.page) && etat.page >= 1)) return false;
    return etat.ligneOuverte === null || estTexte(etat.ligneOuverte);
  } catch { return false; }
}

/**
 * L'état de départ d'une adresse de la page à vues (segments après « achatsfactures » : `dev[/<vue>]` ou `liste[/<vue>]`) : une vue absente ou inconnue ouvre la vue par défaut de la famille.
 * `aVues` : l'interrupteur de la page à vues (vues.js, LISTE_FACTURES_A_VUES) ; il ne change pas la vue, seulement ce que `vueDeSegments` dit de l'adresse.
 */
export function etatDepuisAdresse(segments, aVues = LISTE_FACTURES_A_VUES) {
  return etatInitial(vueDeSegments(segments, aVues).vue);
}

/** Vrai quand l'adresse nomme une vue qui n'existe pas (l'écran le dit et remplace l'adresse). */
export const vueDeAdresseInconnue = (segments, aVues = LISTE_FACTURES_A_VUES) => Array.isArray(segments) && segments.length > 1 && vueDeSegments(segments, aVues).inconnue;

/**
 * Q5 (P6) : l'état avec lequel la liste s'ouvre quand le poste en gardait un. L'adresse décide TOUJOURS de la vue : état valide de la même vue = repris tel quel (filtres ajoutés,
 * recherche, tri) ; état valide d'une AUTRE vue (arrivée par une autre entrée du menu) = `etatApresChangementDeVue` (filtres et recherche retirés, tri gardé) ; état absent ou
 * invalide : null (l'écran repart de l'adresse et de ses préférences). Ne modifie pas l'état reçu.
 */
export function etatDepartDuPoste(etatGarde, vueDeLAdresse) {
  if (!etatValide(etatGarde)) return null;
  if (etatGarde.vue === vueDeLAdresse) return JSON.parse(JSON.stringify(etatGarde));
  return etatApresChangementDeVue(etatGarde, vueDeLAdresse);
}

/**
 * Q6 (06/12/2026) : l'état de départ quand un autre écran a demandé un filtre (`demande` : { chantiers: [...] }, achatscommun/filtre-factures-demande.js). On part de l'état gardé de l'onglet s'il est
 * valide pour cette vue (le tri est gardé), sinon d'un état neuf de la vue ; les filtres ajoutés et la recherche sont REMPLACÉS par la demande (ce que l'autre écran annonce, rien d'ancien en plus).
 * Sans demande valide : `etatDepart` tel quel. Ne modifie pas l'état reçu.
 */
export function etatDepartAvecDemande(etatDepart, vueId, demande) {
  const chantiers = demande?.chantiers;
  if (!Array.isArray(chantiers) || chantiers.length === 0 || !chantiers.every(estTexte)) return etatDepart;
  const base = etatValide(etatDepart) ? etatApresChangementDeVue(etatDepart, vueId) : etatInitial(vueId);
  return { ...base, filtresAjoutes: { ...base.filtresAjoutes, chantiers: [...chantiers] } };
}
