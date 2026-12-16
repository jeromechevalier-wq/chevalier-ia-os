// Menu « Achats » rangé par métiers (A21, 30/11/2026) : le compteur de l'entrée « Nouvelles factures » et le filtre que son adresse allume.
// Le nombre = factures « à valider » non archivées : la MÊME lecture que la bulle de l'accueil village (donnees.js, compterFacturesAValider) ; lecture incomplète = null (rien n'est montré).
// L'adresse achatsfactures/liste/a-examiner ouvre la liste avec le filtre « Statut : À valider » déjà posé (retirable par sa pastille).
import { vueParId, vueDuCompteur, appliquerVue, filtresBaseDeLaVue } from './vues.js';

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

/**
 * PERF1 · P2 (16/12/2026) : LA lecture du nombre « Nouvelles factures », commune à l'écran (donnees.js, compterFacturesAValider) ET au serveur (action `compteurs_menu` de la porte,
 * functions/src/base/compteurs-menu.js, copie faite par scripts/preparer-fonctions.js). Le filtre est celui de la vue du compteur de la liste (vues.js) : jamais réécrit ailleurs.
 * `client` = { lire(table, { colonnes, filtres, tri }) } rend { lignes, tronque }. Liste coupée : null (rien n'est montré) ; une erreur de lecture est levée.
 */
export async function compterAExaminer(client) {
  const vue = vueAControler();
  const filtres = filtresBaseDeLaVue(vue);
  if (filtres) { // cas normal : la base filtre, le nombre = les lignes lues
    const lue = await client.lire('factures', { colonnes: ['id'], filtres, tri: ['id'] });
    return lue.tronque ? null : lue.lignes.length;
  }
  // Garde-fou « filtres null » : la base ne sait pas filtrer cette vue : jamais `filtres: null`, on lit sans filtre et la vue est appliquée ici.
  const lue = await client.lire('factures', { colonnes: ['id', 'statut', 'archivee_le'], filtres: [], tri: ['id'] });
  return lue.tronque || !vue ? null : appliquerVue(lue.lignes, vue).length;
}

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
 * Après une décision (accepter, refuser, rouvrir, archiver… depuis Examiner ou la pile) : le nombre jaune « Nouvelles factures » du menu est relu tout de suite
 * (lecture neuve, la lecture partagée est oubliée) puis annoncé. Une lecture en échec ne change rien (jamais un faux nombre). `annoncer` = annoncerCompteur de la coque.
 */
export function relireApresDecision(lire, annoncer) {
  lectureEnCours = null;
  lectureFinie = 0;
  return lireAExaminerPartage(lire).then((n) => { if (Number.isInteger(n) && n >= 0) annoncer(CLE_COMPTEUR_FACTURES, n); }, () => {});
}
