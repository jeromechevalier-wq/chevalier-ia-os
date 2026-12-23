// Menu « Achats » rangé par métiers (A21, 30/11/2026) : le compteur de l'entrée « Factures en cours » (ex « Nouvelles factures », 20/12/2026) et le filtre que son adresse allume.
// Le nombre = les factures de la vue « Factures en cours » (vues.js : pas rejetées, une étape mesurable sous 100 %) : la MÊME règle et le même nombre que la vue de la liste ;
// base sans la vue 135 : factures « à valider », comme avant. La MÊME lecture que la bulle de l'accueil village (donnees.js, compterFacturesAValider) ; lecture incomplète = null (rien n'est montré).
// L'adresse achatsfactures/liste/a-examiner ouvre la liste avec le filtre « Statut : À valider » déjà posé (retirable par sa pastille).
import { vueParId, vueDuCompteur, appliquerVue, filtresBaseDeLaVue, VUE_A_VALIDER } from './vues.js';
import { avancementAbsent, lireAvancement, poserAvancement, rangeeSansCompter, VUE_COMPTAGE } from './logique.js';

const PAQUET_COMPTAGE = 100; // identifiants par lecture (longueur d'adresse)

// « Facture à contrôler » est défini UNE fois, dans la vue `a-controler` (vues.js, P3) : ici on la lit seulement.
export const CLE_COMPTEUR_FACTURES = 'achats.factures-a-examiner';
const vueAControler = () => vueDuCompteur(CLE_COMPTEUR_FACTURES) ?? vueParId('a-controler');
export const FILTRE_A_EXAMINER = 'a-examiner';
export const ROUTE_LISTE = 'achatsfactures/liste';

/** Critères de départ pour le filtre de l'adresse (`a-examiner`) ; tout autre segment n'allume rien. */
// L'ANCIENNE page (en sommeil, vues.js : LISTE_FACTURES_A_VUES) pose encore « Statut : À valider » pour cette adresse : ce filtre n'est plus celui de la vue « Factures en cours ».
const STATUTS_ANCIENNE_PAGE = VUE_A_VALIDER.criteres.statuts;
export const criteresDuFiltre = (filtre, vides) => (filtre === FILTRE_A_EXAMINER ? { ...vides, statuts: [...STATUTS_ANCIENNE_PAGE] } : { ...vides });

/** Mêmes statuts, dans le même ordre ? (comparaison de deux listes de statuts) */
const memesStatuts = (a, b) => a.length === b.length && a.every((x, i) => x === b[i]);

/**
 * Le filtre de l'adresse est-il encore exactement en place (Statut = À valider seul, comme dans la vue « à contrôler ») ? Sinon l'adresse redevient celle de la liste sans filtre.
 * Des critères absents (null) ou sans liste de statuts : faux, jamais d'exception.
 */
export const filtreEncorePose = (criteres) => Array.isArray(criteres?.statuts) && memesStatuts(criteres.statuts, STATUTS_ANCIENNE_PAGE);

/** Nombre de factures à examiner dans une liste lue en entier (statut « à valider ») ; null si la liste est incomplète. */
export const nombreAExaminer = (factures, complete) => (complete ? appliquerVue(factures, vueAControler()).length : null);

/**
 * PERF1 · P2 (16/12/2026) : LA lecture du nombre « Factures en cours », commune à l'écran (donnees.js, compterFacturesAValider) ET au serveur (action `compteurs_menu` de la porte,
 * functions/src/base/compteurs-menu.js, copie faite par scripts/preparer-fonctions.js). Le filtre est celui de la vue du compteur de la liste (vues.js) : jamais réécrit ailleurs.
 * `client` = { lire(table, { colonnes, filtres, tri }) } rend { lignes, tronque }. Liste coupée : null (rien n'est montré) ; une erreur de lecture est levée.
 */
export async function compterAExaminer(client) {
  const vue = vueAControler();
  const filtres = filtresBaseDeLaVue(vue);
  if (filtres) { // la base sait filtrer la vue : le nombre = les lignes lues
    const lue = await client.lire('factures', { colonnes: ['id'], filtres, tri: ['id'] });
    return lue.tronque ? null : lue.lignes.length;
  }
  // « Factures en cours » (20/12/2026) : la base rend l'avancement de chaque facture (vue 135), la règle de la vue de la liste est appliquée ici, comme à l'écran.
  // Sans la vue 135 (pas encore installée, ou fermée par la porte) : le nombre d'avant (factures « à valider », filtré par la base). Panne (autre erreur, lecture coupée) :
  // erreur levée, le menu ne montre rien (logique.js, lireAvancement : LA règle, commune avec la liste), jamais un nombre « à valider » différent de celui de la liste.
  const av = await lireAvancement(client);
  if (av.etat === 'panne') throw av.erreur; // panne : le menu ne montre aucun chiffre (la liste, elle, reste ouverte avec « – ⓘ »)
  const avancement = av.etat === 'lue' ? av.lignes : null;
  if (!avancement) {
    const lue = await client.lire('factures', { colonnes: ['id'], filtres: filtresBaseDeLaVue(VUE_A_VALIDER), tri: ['id'] });
    return lue.tronque ? null : lue.lignes.length;
  }
  // Jamais `filtres: null` : on lit sans filtre et la vue est appliquée ici.
  const lue = await client.lire('factures', { colonnes: ['id', 'statut'], filtres: [], tri: ['id'] });
  if (lue.tronque || !vue) return null;
  const posees = poserAvancement(lue.lignes, avancement);
  return appliquerVue(await marquerControlesDAbord(client, posees), vue).length;
}

/**
 * « Plus de validation » (PR B3) : une facture pas encore acceptée déjà rangée à 100 % reste « en cours » tant qu'elle ne compte pas, mais SEULEMENT si l'interrupteur de l'espace est allumé.
 * La vue 145 le dit sans autre lecture : `assignations_ouvertes` n'est fausse que dans ce cas (éteint : toujours vraie). Lue seulement s'il existe une telle facture (rare) ;
 * vue absente ou fermée : la règle d'avant ; panne : erreur levée (aucun chiffre au menu), comme pour l'avancement.
 */
async function marquerControlesDAbord(client, factures) {
  const rangees100 = factures.filter(rangeeSansCompter).map((f) => f.id);
  if (rangees100.length === 0) return factures;
  const fermees = new Set();
  for (let i = 0; i < rangees100.length; i += PAQUET_COMPTAGE) {
    let r;
    try { r = await client.lire(VUE_COMPTAGE, { colonnes: ['facture_id', 'assignations_ouvertes'], filtres: [['facture_id', 'in', rangees100.slice(i, i + PAQUET_COMPTAGE)]], tri: ['facture_id'] }); } catch (e) {
      if (avancementAbsent(e)) return factures;
      throw e;
    }
    for (const l of r.lignes) if (l.assignations_ouvertes === false) fermees.add(String(l.facture_id));
  }
  return fermees.size === 0 ? factures : factures.map((f) => (fermees.has(String(f.id)) ? { ...f, controlesDAbord: true } : f));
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
 * Après une décision (accepter, rejeter, rouvrir… depuis Examiner ou la pile) : le nombre jaune « Factures en cours » du menu est relu tout de suite
 * (lecture neuve, la lecture partagée est oubliée) puis annoncé. Une lecture en échec ne change rien (jamais un faux nombre). `annoncer` = annoncerCompteur de la coque.
 */
export function relireApresDecision(lire, annoncer) {
  lectureEnCours = null;
  lectureFinie = 0;
  return lireAExaminerPartage(lire).then((n) => { if (Number.isInteger(n) && n >= 0) annoncer(CLE_COMPTEUR_FACTURES, n); }, () => {});
}
