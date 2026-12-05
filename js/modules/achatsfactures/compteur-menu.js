// Menu « Achats » rangé par métiers (A21, 30/11/2026) : le compteur de l'entrée « Factures à contrôler » et le filtre que son adresse allume.
// Le nombre = factures « à valider » non archivées : la MÊME lecture que la bulle de l'accueil village (donnees.js, compterFacturesAValider) ; lecture incomplète = null (rien n'est montré).
// L'adresse achatsfactures/liste/a-examiner ouvre la liste avec le filtre « Statut : À valider » déjà posé (retirable par sa pastille).
import { vueParId, vueDuCompteur, appliquerVue } from './vues.js';

// « Facture à contrôler » est défini UNE fois, dans la vue `a-controler` (vues.js, P3) : ici on la lit seulement.
export const CLE_COMPTEUR_FACTURES = 'achats.factures-a-examiner';
const vueAControler = () => vueDuCompteur(CLE_COMPTEUR_FACTURES) ?? vueParId('a-controler');
export const FILTRE_A_EXAMINER = 'a-examiner';
export const ROUTE_LISTE = 'achatsfactures/liste';

/** Critères de départ pour le filtre de l'adresse (`a-examiner`) ; tout autre segment n'allume rien. */
export const criteresDuFiltre = (filtre, vides) => (filtre === FILTRE_A_EXAMINER ? { ...vides, statuts: [...vueAControler().criteres.statuts] } : { ...vides });

/** Mêmes statuts, dans le même ordre ? (comparaison de deux listes de statuts) */
const memesStatuts = (a, b) => a.length === b.length && a.every((x, i) => x === b[i]);

/**
 * Le filtre de l'adresse est-il encore exactement en place (Statut = À valider seul, comme dans la vue « à contrôler ») ? Sinon l'adresse redevient celle de la liste sans filtre.
 * Des critères absents (null) ou sans liste de statuts : faux, jamais d'exception.
 */
export const filtreEncorePose = (criteres) => Array.isArray(criteres?.statuts) && memesStatuts(criteres.statuts, vueAControler().criteres.statuts);

/** Nombre de factures à examiner dans une liste lue en entier (statut « à valider », non archivées) ; null si la liste est incomplète. */
export const nombreAExaminer = (factures, complete) => (complete ? appliquerVue(factures, vueAControler()).length : null);

/** Une lecture réussie du nombre reste partagée pendant 5 s : le menu et la bulle de l'accueil village, ouverts ensemble, ne lisent la base qu'une fois. */
export const GARDE_LECTURE_PARTAGEE = 5000;
let lectureEnCours = null;
let lectureFinie = 0;
/** Lecture partagée du nombre de factures à examiner : la même promesse pour les appels simultanés ou rapprochés (5 s) ; une erreur n'est jamais gardée. */
export function lireAExaminerPartage(lire, maintenant = Date.now) {
  if (lectureEnCours && (lectureFinie === 0 || maintenant() - lectureFinie < GARDE_LECTURE_PARTAGEE)) return lectureEnCours;
  const p = Promise.resolve().then(lire);
  lectureEnCours = p;
  lectureFinie = 0;
  p.then(() => { if (lectureEnCours === p) lectureFinie = maintenant(); }, () => { if (lectureEnCours === p) lectureEnCours = null; });
  return p;
}

/**
 * Après une décision (accepter, refuser, rouvrir, archiver… depuis Examiner ou la pile) : le nombre jaune « Factures à contrôler » du menu est relu tout de suite
 * (lecture neuve, la lecture partagée est oubliée) puis annoncé. Une lecture en échec ne change rien (jamais un faux nombre). `annoncer` = annoncerCompteur de la coque.
 */
export function relireApresDecision(lire, annoncer) {
  lectureEnCours = null;
  lectureFinie = 0;
  return lireAExaminerPartage(lire).then((n) => { if (Number.isInteger(n) && n >= 0) annoncer(CLE_COMPTEUR_FACTURES, n); }, () => {});
}
