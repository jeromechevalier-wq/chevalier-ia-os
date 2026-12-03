// Outils proposés par le serveur MCP d'une maison (26/11/2026, chantier « Achats par l'assistant ») : fonction PURE, sans Firebase (testée seule et par le serveur complet).
// Le réglage est le champ facultatif `modules` de reglages_maison/ecran (le même que l'écran : js/os/maison-modules.js, copié dans functions/partage/) :
//  - champ ABSENT (le CRM de Jérôme) : `outils` tels quels, au caractère près ; les outils Achats ne sont PAS ajoutés (chez Jérôme, ses écrans Achats lisent une autre base) ;
//  - champ PRÉSENT : `qui_suis_je`, puis les outils des modules listés et actifs (mêmes dépendances que l'écran : verifierActivation en mode maison),
//    ceux du socle si un module listé déclare `socle: true` (comme outilsMcpActifs), `diagnostiquer_fichiers` seulement avec Affaires ou Projets,
//    les outils Achats (`outilsAchats`) seulement si `achatsfactures` est listé, et les outils du catalogue de vente (`outilsDevisBase`, Devis 0.2.0, PR 4 du 28/11/2026)
//    seulement si `devisbase` est listé ET actif (refusé avec Devis 0.1.0 : règle `incompatibles` du registre = aucun de ses outils).
//    les outils Courrier (`outilsCourrier`, PR 3 du Courrier, lecture seule) seulement si `courrier` est listé ET actif,
//    Identifiant inconnu ignoré, « console » ignorée, valeur qui n'est pas une liste = aucun module.
//  - Source des données du Devis (30/11/2026, PR 2 « Devis, un seul module ») : module `devis` actif avec la source réglée sur SQL (devisSurSql, même règle que l'écran
//    et que la porte devisBase) : les 8 outils du catalogue Firestore (OUTILS_CATALOGUE_FIREBASE) sont retirés et les outils `*_vente` (`outilsDevisBase`) ajoutés, une seule fois.
//    Source absente ou autre valeur : rien ne change.
// L'ordre est celui de `outils`, puis celui de `outilsAchats`, puis celui de `outilsDevisBase`, puis celui de `outilsCourrier`.
import { devisSurSql, lireModulesMaison } from '../../partage/maison-modules.js';
import { MODULES_DECLARES, SOCLE, verifierActivation } from '../../partage/registre.js';

export const MODULE_ACHATS_ASSISTANT = 'achatsfactures';
export const MODULE_DEVISBASE_ASSISTANT = 'devisbase';
export const MODULE_COURRIER_ASSISTANT = 'courrier';
const MODULES_DIAGNOSTIC = Object.freeze(['affaires', 'projets']);

// Les 8 outils du module devis qui lisent ou écrivent le catalogue d'articles de Firestore (coeur/lecture.js, coeur/metier.js, coeur/usage-articles.js).
// En mode SQL, ils sont remplacés par les outils `*_vente` (catalogue de la base). Les autres outils du Devis (les devis eux-mêmes) restent proposés en mode SQL :
// décision de Jérôme du 30/11/2026 (une ligne de devis se copie encore d'un article de Firestore : l'assistant ne peut pas
// ajouter de ligne tant que les devis ne sont pas dans la base).
export const OUTILS_CATALOGUE_FIREBASE = Object.freeze([
  'lister_articles', 'chercher_article', 'rechercher_article_par_phrase', 'creer_article', 'modifier_article', 'desactiver_article',
  'enregistrer_reponse_vocabulaire', 'recalculer_usage_articles',
]);

/** Modules réellement actifs pour le réglage brut (liste d'identifiants), dans l'ordre de démarrage. */
export function modulesActifsMaison(brut) {
  const lu = lireModulesMaison(brut);
  return verifierActivation(lu.demandes, { maison: true }).actifs;
}

/**
 * `outils` : le catalogue du serveur (OUTILS) ; `outilsAchats` : le catalogue à part des outils Achats ; `outilsDevisBase` : celui du catalogue de vente (OUTILS_DEVISBASE) ; `outilsCourrier` : celui du Courrier (OUTILS_COURRIER, lecture seule) ;
 * `reglage` : `{ etat, brut, source }` de lireReglageDevisEcran (coeur/config.js) ; `source` : la source des données du Devis (valeur brute, jugée par devisSurSql).
 * Rend la liste des outils à proposer (avant le filtre par profil, fait par servirMcp).
 */
export function outilsDeLaMaison({ outils, outilsAchats = [], outilsDevisBase = [], outilsCourrier = [], reglage }) {
  if (!reglage || reglage.etat !== 'present') return outils;
  const actifs = modulesActifsMaison(reglage.brut);
  const sql = devisSurSql({ modules: reglage.brut, source: reglage.source });
  const noms = new Set(['qui_suis_je']);
  for (const m of MODULES_DECLARES) if (actifs.includes(m.id)) for (const n of m.outilsMcp) noms.add(n);
  if (MODULES_DECLARES.some((m) => actifs.includes(m.id) && m.socle === true)) for (const n of SOCLE.outilsMcp) noms.add(n);
  if (actifs.some((id) => MODULES_DIAGNOSTIC.includes(id))) noms.add('diagnostiquer_fichiers');
  const gardes = outils.filter((o) => noms.has(o.nom) && !(sql && OUTILS_CATALOGUE_FIREBASE.includes(o.nom)));
  const vente = actifs.includes(MODULE_DEVISBASE_ASSISTANT) || sql;
  return [...gardes, ...(actifs.includes(MODULE_ACHATS_ASSISTANT) ? outilsAchats : []), ...(vente ? outilsDevisBase : []), ...(actifs.includes(MODULE_COURRIER_ASSISTANT) ? outilsCourrier : [])];
}
