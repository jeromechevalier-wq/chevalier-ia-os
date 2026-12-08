// Code partagé des modules Achats (plan C8, migration 044) : LIRE et RÉGLER la période de comparaison des prix de l'espace. Lecture : vue v_reglages_achats (toujours une
// ligne, 24 sans réglage) ; écriture : action de la porte `regler_periode_achats` (navigateur seulement : n8n et les assistants sont refusés par la porte, et la base
// refait le contrôle). Sans la vue (base en 043, Supabase) ou en cas d'échec : 12 mois (relecture Fable B6), jamais d'erreur levée à la lecture.
// La couche d'accès est chargée à la demande : ce fichier se teste par node avec un faux client (sans Firebase).
const acces = () => import('../../os/acces-base.js');
import { PERIODE_SANS_REGLAGE, periodeValide, poserPeriodeAchats } from './periode.js';
import { nombre } from './formats-prix.js';
import { compterNegociations } from './negociations-donnees.js';

export const VUE_REGLAGES_ACHATS = 'v_reglages_achats';
/** Compteur « Hausses de prix » du menu (clé partagée avec le Tableau de bord, qui la réexporte) et la vue qu'il compte (044). */
export const CLE_COMPTEUR_HAUSSES_A_TRAITER = 'achats.hausses-a-traiter';
export const VUE_HAUSSES_A_TRAITER = 'v_hausses_a_traiter';
/** Compteur « Négociations » du menu (négociation des hausses, 01/12/2026) : la clé et la vue qu'il compte (048 : v_negociations_a_traiter, qui lit seulement les tables). */
export const CLE_COMPTEUR_NEGOCIATIONS = 'achats.negociations-a-traiter';
export const VUE_NEGOCIATIONS_A_TRAITER = 'v_negociations_a_traiter';
/** Le chiffre de l'entrée de menu « Négociations » : les FOURNISSEURS montrés par son filtre (statuts-fournisseurs.js). La clé du dessus reste celle de l'ancien écran. */
export const CLE_COMPTEUR_FOURNISSEURS_NEGOCIATIONS = 'achats.negociations-fournisseurs';

/** Vue absente de la base (base encore en 043, Supabase) : 404, relation inconnue ou lecture refusée. Une autre erreur est une panne (relecture Fable, mineur 5). */
export const vueAbsente = (e) => Boolean(e && typeof e === 'object' && (e.statut === 404 || e.codeServeur === 'relation_inconnue' || e.codeServeur === 'lecture_refusee'));

/**
 * Lit la période de l'espace et la retient pour la session (periodeAchats()). Rend { mois, lue, panne } : `lue` = faux si la vue manque ou la lecture a échoué
 * (12 mois) ; `panne` = vrai seulement pour un échec passager (la vue existe peut-être : « réessaie »), faux pour une vue absente. `c` : client (tests).
 */
export async function lirePeriodeAchats(c = null) {
  let panne = false;
  try {
    if (!c) { const a = await acces(); await a.connexionPrete(); c = a.clientBase(); }
    const r = await c.lire(VUE_REGLAGES_ACHATS, { colonnes: ['periode_mois'], tri: ['periode_mois'], pagesMax: 1 });
    const m = nombre(r.lignes?.[0]?.periode_mois);
    if (periodeValide(m)) return { mois: poserPeriodeAchats(m), lue: true, panne: false };
  } catch (e) {
    panne = !vueAbsente(e);
    console.warn('Achats : période des prix illisible (12 mois)', e?.code ?? e?.message);
  }
  return { mois: poserPeriodeAchats(PERIODE_SANS_REGLAGE), lue: false, panne };
}

/**
 * Relecture Fable (mineur 4) : après un changement de période, la base recalcule les hausses à décider ; le nombre du menu est recompté et annoncé.
 * Une lecture en échec rend le compteur inconnu (le menu n'affiche rien, jamais un faux nombre). `c` et `annoncer` se remplacent dans les tests.
 */
export async function recompterHaussesATraiter({ c = null, annoncer = null, fournisseurs = recompterFournisseursNegociations } = {}) {
  const dire = annoncer ?? (await import('../../os/badges.js')).annoncerCompteur;
  try {
    if (!c) { const a = await acces(); await a.connexionPrete(); c = a.clientBase(); }
    dire(CLE_COMPTEUR_HAUSSES_A_TRAITER, await c.compter(VUE_HAUSSES_A_TRAITER, 'article_fournisseur_id'));
  } catch (e) {
    console.warn('Hausses à décider : compteur non relu', e?.code ?? e?.message);
    dire(CLE_COMPTEUR_HAUSSES_A_TRAITER, null);
  }
  await fournisseurs({ c, annoncer: dire }); // les « À décider » changent aussi le chiffre « Négociations » (période 12 ou 24 mois comprise)
}

/** Une lecture réussie du nombre « Négociations » reste partagée 5 s : le menu (au premier affichage) et l'écran qui s'ouvre ensemble ne lisent la base qu'une fois. */
export const GARDE_LECTURE_NEGOCIATIONS = 5000;
let lectureNegociations = null;
let lectureNegociationsFinie = 0;
let lectureNegociationsConsommee = false; // l'écran a déjà pris cette lecture : un retour sur l'onglet doit relire pour de vrai
/** Même promesse pour les appels simultanés ou rapprochés (5 s) ; une erreur n'est jamais gardée ; `maintenant` se remplace dans les tests. */
export function lireNegociationsPartage(lire, maintenant = Date.now) {
  if (lectureNegociations && (lectureNegociationsFinie === 0 || maintenant() - lectureNegociationsFinie < GARDE_LECTURE_NEGOCIATIONS)) return lectureNegociations;
  const p = Promise.resolve().then(lire);
  lectureNegociations = p;
  lectureNegociationsFinie = 0;
  lectureNegociationsConsommee = false;
  p.then(() => { if (lectureNegociations === p) lectureNegociationsFinie = maintenant(); }, () => { if (lectureNegociations === p) lectureNegociations = null; });
  return p;
}
/** Oublie la lecture partagée : après un geste (accepter, noter, contacter), le nombre se relit pour de vrai. */
export function oublierLectureNegociations() { lectureNegociations = null; lectureNegociationsFinie = 0; lectureNegociationsConsommee = false; }
/**
 * Lecture de l'ÉCRAN : il prend la lecture partagée seulement si le menu l'a faite (≤ 5 s) et si l'écran ne l'a pas déjà prise ; sinon (retour sur l'onglet, deuxième passage)
 * il lit pour de vrai, et le menu peut ensuite reprendre cette lecture neuve.
 */
export function lireNegociationsPourEcran(lire, maintenant = Date.now) {
  const valide = lectureNegociations && (lectureNegociationsFinie === 0 || maintenant() - lectureNegociationsFinie < GARDE_LECTURE_NEGOCIATIONS);
  if (valide && !lectureNegociationsConsommee) { lectureNegociationsConsommee = true; return lectureNegociations; }
  oublierLectureNegociations();
  const p = lireNegociationsPartage(lire, maintenant);
  lectureNegociationsConsommee = true;
  return p;
}

/**
 * Négociation des hausses : après avoir noté un résultat, cliqué « À négocier », contacté le fournisseur, le nombre « Négociations » du menu est recompté par la base. Vue absente (base sans 048) ou
 * lecture en échec : compteur inconnu (le menu n'affiche rien, jamais un faux 0). `c` et `annoncer` se remplacent dans les tests.
 */
export async function recompterNegociations({ c = null, annoncer = null, partage = false, fournisseurs = recompterFournisseursNegociations } = {}) {
  const dire = annoncer ?? (await import('../../os/badges.js')).annoncerCompteur;
  if (!partage) oublierLectureNegociations();
  try {
    if (!c) { const a = await acces(); await a.connexionPrete(); c = a.clientBase(); }
    // Partie 2 (02/12/2026) : UN seul calcul du nombre (négociations à négocier et en discussion), celui de compterNegociations (negociations-donnees.js).
    // `partage` : lecture partagée avec le menu (voir lireNegociationsPartage) ; sans lui (après un geste), toujours une lecture neuve.
    dire(CLE_COMPTEUR_NEGOCIATIONS, partage ? await lireNegociationsPourEcran(() => compterNegociations(c)) : await compterNegociations(c));
  } catch (e) {
    console.warn('Négociations à traiter : compteur non relu', e?.code ?? e?.message);
    dire(CLE_COMPTEUR_NEGOCIATIONS, null);
  }
  await fournisseurs({ c, annoncer: dire }); // après chaque geste, le chiffre du menu « Négociations » est recompté aussi
}

/** Recompte le chiffre du menu « Négociations » (fournisseurs à décider, à négocier ou en négociation). Une source illisible : compteur inconnu, jamais un nombre partiel. */
export async function recompterFournisseursNegociations({ c = null, annoncer }) {
  try {
    const { lireStatutsFournisseurs, nombreFournisseursEnCours } = await import('./statuts-fournisseurs.js');
    annoncer(CLE_COMPTEUR_FOURNISSEURS_NEGOCIATIONS, nombreFournisseursEnCours(await lireStatutsFournisseurs(c, new Date(), { sansJournal: true, consommateur: 'recompte' })));
  } catch (e) {
    console.warn('Négociations : compteur du menu non relu', e?.code ?? e?.message);
    annoncer(CLE_COMPTEUR_FOURNISSEURS_NEGOCIATIONS, null);
  }
}

/** Règle la période (12 ou 24) par la porte, puis la retient. Lève l'erreur de la porte (message lisible). */
export async function reglerPeriodeAchats(mois) {
  if (!periodeValide(mois)) throw new Error('Période inconnue : 12 ou 24 mois.');
  const a = await acces();
  await a.connexionPrete();
  await a.actionsBase().appelerActionMetier('regler_periode_achats', { periode_mois: mois });
  return poserPeriodeAchats(mois);
}

// La zone de décision sur le prix (« Accepter le nouveau prix », « À négocier », « Contacter le fournisseur ») montrée sur la fiche d'un article (module Articles).
// Un module Achats n'en importe pas un autre : le module qui sait décider (tableauachats) pose ici son chargeur, la fiche le lit. Sans ce module : aucune zone.
let chargeurDecision = null;
export const fournirDecisionFiche = (f) => { chargeurDecision = typeof f === 'function' ? f : null; };
export const chargeurDecisionFiche = () => chargeurDecision;
