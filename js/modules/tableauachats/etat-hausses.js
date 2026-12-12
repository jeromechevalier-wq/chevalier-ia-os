// L'objet d'état de l'onglet « Prix et hausses » (spec vues, listes et onglets, O1 et O9, PR P9) :
// { typeListe, vue, filtresAjoutes, recherche, tri, page, ligneOuverte, masques }. Un objet SIMPLE (textes, nombres, booléens, tableaux, objets, null : jamais une fonction, un Set ni une Map) :
// le magasin des postes de travail le copie en profondeur et refuse tout état avec une fonction. Logique PURE : aucune fonction ne modifie l'état reçu. Modèle : etat-negociations.js.
import { FILTRES_ETAT, TRI_GROUPES_DEFAUT } from './prix.js';
import { TYPE_LISTE_HAUSSES, VUE_PAR_DEFAUT, VUE_DE_L_ONGLET, TRIS_HAUSSES, vueParId, estVueRetiree } from './vues-hausses.js';

export { TRIS_HAUSSES };

const CLES_ETAT = ['typeListe', 'vue', 'filtresAjoutes', 'recherche', 'tri', 'page', 'ligneOuverte', 'masques'];
const CLES_FILTRES = ['fournisseurs', 'poids', 'etat', 'hausses', 'discussion'];
/** Le tri de départ : celui de l'onglet (Dépense, plus grosse d'abord), écrit avec la clé `critere`. */
export const TRI_DEPART_HAUSSES = Object.freeze({ critere: TRI_GROUPES_DEFAUT.cle, sens: TRI_GROUPES_DEFAUT.sens });

const estTexte = (v) => typeof v === 'string';
const estListeDeTextes = (v) => Array.isArray(v) && v.every(estTexte);
const estObjetSimple = (v) => Boolean(v) && typeof v === 'object' && !Array.isArray(v) && Object.getPrototypeOf(v) === Object.prototype;
const copie = (x) => JSON.parse(JSON.stringify(x));

/** Les filtres ajoutés vides. */
export const filtresAjoutesVides = () => ({ fournisseurs: [], poids: [], etat: null, hausses: false, discussion: false });

/** État d'une liste qui s'ouvre sur la vue `vueId` (une vue inconnue ouvre la vue par défaut). */
export function etatInitial(vueId = VUE_PAR_DEFAUT) {
  return { typeListe: TYPE_LISTE_HAUSSES, vue: vueParId(vueId) ? vueId : VUE_PAR_DEFAUT, filtresAjoutes: filtresAjoutesVides(), recherche: '', tri: { ...TRI_DEPART_HAUSSES }, page: 0, ligneOuverte: null, masques: {} };
}

const triValide = (t) => estObjetSimple(t) && Object.keys(t).length === 2 && TRIS_HAUSSES.some((c) => c.cle === t.critere) && (t.sens === 'asc' || t.sens === 'desc');
const masquesValides = (m) => estObjetSimple(m) && Object.values(m).every(estListeDeTextes);

/** Q5 : une autre vue retire les filtres ajoutés ET la recherche, ferme le groupe ouvert, remet la page à zéro ; elle garde le tri et les courbes masquées (rangées par groupe). Nouvel état. */
export function etatApresChangementDeVue(etat, vueId) {
  return {
    typeListe: TYPE_LISTE_HAUSSES, vue: vueParId(vueId) ? vueId : VUE_PAR_DEFAUT, filtresAjoutes: filtresAjoutesVides(), recherche: '',
    tri: triValide(etat?.tri) ? { critere: etat.tri.critere, sens: etat.tri.sens } : { ...TRI_DEPART_HAUSSES }, page: 0, ligneOuverte: null,
    masques: masquesValides(etat?.masques) ? copie(etat.masques) : {},
  };
}

/** Vrai quand l'état est complet, de la bonne forme et ne cite que des choses connues (vues, filtres d'état, colonnes de tri). Ne lève jamais. */
export function etatValide(etat) {
  try {
    if (!estObjetSimple(etat)) return false;
    const cles = Object.keys(etat);
    if (cles.length !== CLES_ETAT.length || !CLES_ETAT.every((k) => cles.includes(k))) return false;
    if (etat.typeListe !== TYPE_LISTE_HAUSSES || !vueParId(etat.vue) || !estTexte(etat.recherche)) return false;
    const f = etat.filtresAjoutes;
    if (!estObjetSimple(f) || Object.keys(f).length !== CLES_FILTRES.length || !CLES_FILTRES.every((k) => k in f)) return false;
    if (!estListeDeTextes(f.fournisseurs) || !estListeDeTextes(f.poids)) return false;
    if (f.etat !== null && !FILTRES_ETAT.some((e) => e.id === f.etat)) return false;
    if (typeof f.hausses !== 'boolean' || typeof f.discussion !== 'boolean') return false;
    if (!triValide(etat.tri)) return false;
    if (!Number.isInteger(etat.page) || etat.page < 0) return false;
    if (etat.ligneOuverte !== null && !estTexte(etat.ligneOuverte)) return false;
    return masquesValides(etat.masques);
  } catch { return false; }
}

/**
 * L'état avec lequel l'onglet s'ouvre quand le poste en gardait un. L'adresse décide TOUJOURS de la vue quand elle en porte une : état valide de la même vue = repris tel quel (copie) ; état valide d'une
 * AUTRE vue (arrivée par le menu « Hausses de prix » alors que le poste était sur « Tous les prix ») = `etatApresChangementDeVue` ; état absent ou invalide = null. `vueDeLAdresse` null (adresse sans vue :
 * le bouton « Prix et hausses » du Tableau de bord) : l'état valide est repris tel quel, sinon `etatInitial(VUE_DE_L_ONGLET)`. Ne modifie pas l'état reçu.
 */
export function etatDepartDuPoste(etatBrut, vueDeLAdresse) {
  // N5 : un état gardé depuis l'ancienne vue « Négociations » (retirée) s'ouvre sur « À décider » (l'avis est dit par l'écran).
  const etatGarde = estVueRetiree(etatBrut?.vue) ? { ...etatBrut, vue: VUE_PAR_DEFAUT } : etatBrut;
  const sansVue = vueDeLAdresse === null || vueDeLAdresse === undefined;
  if (!etatValide(etatGarde)) return sansVue ? etatInitial(VUE_DE_L_ONGLET) : null;
  if (sansVue || etatGarde.vue === vueDeLAdresse) return copie(etatGarde);
  return etatApresChangementDeVue(etatGarde, vueDeLAdresse);
}

/**
 * 06/12/2026 : « En discussion » n'est plus une pastille mais une vue. Un état gardé d'avant (poste de travail, vue de la personne, signet) qui avait ce filtre allumé s'ouvre sur la vue « En discussion »
 * (les autres filtres ajoutés, la recherche, le tri et le groupe ouvert restent) ; { etat, converti } : `converti` vrai dit à l'écran d'afficher l'avis. Le champ `discussion` reste dans la forme de l'état
 * (les états gardés restent valides) mais vaut toujours faux ensuite. Ne modifie pas l'état reçu.
 */
export function etatSansPastilleDiscussion(etat) {
  if (!etatValide(etat) || etat.filtresAjoutes.discussion !== true) return { etat, converti: false };
  const suite = copie(etat);
  suite.vue = 'en-discussion';
  suite.filtresAjoutes.discussion = false;
  suite.page = 0;
  return { etat: suite, converti: true };
}
export const AVIS_DISCUSSION_EN_VUE = 'Le filtre « En discussion » est devenu une vue : la vue « En discussion » est affichée.';
