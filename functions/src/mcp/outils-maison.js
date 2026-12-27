// Outils proposés par le serveur MCP d'une maison (26/11/2026, chantier « Achats par l'assistant ») : fonction PURE, sans Firebase (testée seule et par le serveur complet).
// Le réglage est le champ facultatif `modules` de reglages_maison/ecran (le même que l'écran : js/os/maison-modules.js, copié dans functions/partage/) :
//  - champ ABSENT (le CRM de Jérôme) : `outils` tels quels, au caractère près ; les outils Achats ne sont PAS ajoutés (chez Jérôme, ses écrans Achats lisent une autre base) ;
//  - champ PRÉSENT : `qui_suis_je`, puis les outils des modules listés et actifs (mêmes dépendances que l'écran : verifierActivation en mode maison),
//    ceux du socle si un module listé déclare `socle: true` (comme outilsMcpActifs), `diagnostiquer_fichiers` seulement avec Affaires ou Projets,
//    les outils Achats (`outilsAchats`) seulement si `achatsfactures` est listé, et les outils du catalogue de vente (`outilsDevisBase`, Devis 0.2.0, PR 4 du 28/11/2026)
//    seulement si `devisbase` est listé ET actif (refusé avec Devis 0.1.0 : règle `incompatibles` du registre = aucun de ses outils).
//    les outils Courrier (`outilsCourrier`, PR 3 du Courrier, lecture seule) seulement si `courrier` est listé ET actif,
//    les outils Trésorerie (`outilsTresorerie`, M1 du 24/12/2026, lecture seule) seulement si `tresorerie` est listé ET actif ET `tresorier` (personne qui voit l'écran, contrôlée par le serveur ; faux par défaut),
//    les outils Échéances (`outilsEcheances`, E5) seulement si `echeances` est listé ET actif ET `personne` (connexion Google avec e-mail : jamais un jeton fixe) ;
//    Achats réservés au titulaire : pour un non titulaire, `creer_sous_traitant` et `cocher_sous_traitant` sont retirés (jamais un chemin vers les fournisseurs),
//    Identifiant inconnu ignoré, « console » ignorée, valeur qui n'est pas une liste = aucun module.
//  - Source des données du Devis (30/11/2026, PR 2 « Devis, un seul module ») : module `devis` actif avec la source réglée sur SQL (devisSurSql, même règle que l'écran
//    et que la porte devisBase) : les 8 outils du catalogue Firestore (OUTILS_CATALOGUE_FIREBASE) sont retirés et les outils `*_vente` (`outilsDevisBase`) ajoutés, une seule fois.
//    Source absente ou autre valeur : rien ne change.
//  - Visites (26/12/2026) : `outilsVisites`, seulement si `visites` est dans la liste brute des modules, à une connexion avec e-mail (`personne`) ; réservé : titulaire seul.
//  - Module témoin (gabarit 2D) : `outilsTemoin`, seulement si le module est actif et à une connexion avec e-mail (`personne`). Le témoin n'est jamais actif (`verifierActivation`
//    refuse tout module `gabarit`) : seul l'émulateur d'un codeur (`essaiGabarit`) le lit dans le réglage. Ailleurs, la liste des outils reste la même, au caractère près.
// L'ordre est celui de `outils`, puis celui de `outilsAchats`, puis celui de `outilsDevisBase`, puis celui de `outilsCourrier`, puis celui de `outilsTresorerie`, puis celui de `outilsVisites`, puis Échéances, puis le témoin.
//  - Modules réservés au titulaire (16/12/2026, champ facultatif `modules_jerome_seul`, valeur `reglage.jeromeSeul` de lireReglageMaisonEcran) : pour un appelant qui n'est PAS
//    `titulaire`, les outils des modules réservés effectifs (réservés + modules allumés qui en dépendent) sont retirés ; si UN des cinq modules Achats est réservé, TOUS les outils
//    Achats le sont. Champ absent, [] ou sans le champ `modules` : rien ne change. `titulaire` vaut faux par défaut (fermé) ; il n'agit que si quelque chose est réservé.
import { devisSurSql, lireModulesMaison, lireModulesJeromeSeul, modulesReservesEffectifs, achatsReserves } from '../../partage/maison-modules.js';
import { MODULES_DECLARES, SOCLE, verifierActivation } from '../../partage/registre.js';

export const MODULE_ACHATS_ASSISTANT = 'achatsfactures';
export const MODULE_DEVISBASE_ASSISTANT = 'devisbase';
export const MODULE_COURRIER_ASSISTANT = 'courrier';
export const MODULE_TRESORERIE_ASSISTANT = 'tresorerie';
export const MODULE_ECHEANCES_ASSISTANT = 'echeances';
export const MODULE_TEMOIN_ASSISTANT = 'temoin';
/** E5 : les outils Échéances qui écrivent un fournisseur (réserve des Achats). */
export const OUTILS_ECHEANCES_FOURNISSEURS = Object.freeze(['creer_sous_traitant', 'cocher_sous_traitant']);
const MODULES_DIAGNOSTIC = Object.freeze(['affaires', 'projets']);

// Les 8 outils du module devis qui lisent ou écrivent le catalogue d'articles de Firestore (coeur/lecture.js, coeur/metier.js, coeur/usage-articles.js).
// En mode SQL, ils sont remplacés par les outils `*_vente` (catalogue de la base). Les autres outils du Devis (les devis eux-mêmes) restent proposés en mode SQL :
// décision de Jérôme du 30/11/2026 (une ligne de devis se copie encore d'un article de Firestore : l'assistant ne peut pas
// ajouter de ligne tant que les devis ne sont pas dans la base).
export const OUTILS_CATALOGUE_FIREBASE = Object.freeze([
  'lister_articles', 'chercher_article', 'rechercher_article_par_phrase', 'creer_article', 'modifier_article', 'desactiver_article',
  'enregistrer_reponse_vocabulaire', 'recalculer_usage_articles',
]);

export const MODULE_VISITES_ASSISTANT = 'visites';
// Visites (26/12/2026) : les visites lisent et écrivent le répertoire (les contacts), dont les écrans « Personnes » et « Organisations » sont ceux du module `affaires`.
// Répertoire réservé au titulaire = visites réservées aussi. `affaires` compte même éteint (fermé par défaut) ; `visites` nommé lui-même compte aussi.
// Lu dans la liste brute ; l'écran applique la même règle (maison-modules.js, modulesReservesEffectifs : test croisé dans tests/visites-bureau.test.js).
const RESERVENT_LES_VISITES = Object.freeze(['affaires', MODULE_VISITES_ASSISTANT]);
export const visitesAllumees = (reglage) => reglage?.etat === 'present' && Array.isArray(reglage.brut) && reglage.brut.includes(MODULE_VISITES_ASSISTANT);
/** Champ présent mais mal formé (pas une liste, ou une entrée qui n'est pas un texte) : pour les visites, compté comme réservé (fermé par défaut, relecture Fable du 26/12). */
export const visitesReserveMalFormee = (reglage) => visitesAllumees(reglage) && reglage.jeromeSeul !== undefined && reglage.jeromeSeul !== null
  && !(Array.isArray(reglage.jeromeSeul) && reglage.jeromeSeul.every((id) => typeof id === 'string'));
export const visitesReservees = (reglage) => visitesReserveMalFormee(reglage)
  || (visitesAllumees(reglage) && Array.isArray(reglage.jeromeSeul) && reglage.jeromeSeul.some((id) => RESERVENT_LES_VISITES.includes(id.trim())));

// gabarit:verrou-debut (module d'exemple seulement : le générateur retire ce bloc)
/** En mode d'essai : le témoin est-il réservé au titulaire ? (`reservesDeLaMaison` ne le voit pas, il n'est jamais actif.) */
export const temoinReserve = (reglage) => reglage?.etat === 'present'
  && lireModulesJeromeSeul(reglage.jeromeSeul, { modulesBrut: reglage.brut }).reserves.includes(MODULE_TEMOIN_ASSISTANT);
// gabarit:verrou-fin

/** Modules réellement actifs pour le réglage brut (liste d'identifiants), dans l'ordre de démarrage. */
export function modulesActifsMaison(brut) {
  const lu = lireModulesMaison(brut);
  return verifierActivation(lu.demandes, { maison: true }).actifs;
}

/**
 * Modules réservés EFFECTIFS de la maison (réservés + modules allumés qui en dépendent), seulement ceux qui sont allumés, d'après `reglage` (lireReglageMaisonEcran) :
 * [] si le champ `modules` est absent, si la fiche est indisponible ou si aucun module allumé n'est réservé. Le serveur n'appelle le contrôle du titulaire que si cette liste n'est pas vide.
 * `allumes` (facultatif) : les modules allumés tels que l'appelant les a établis (le module témoin, que la règle commune refuse, en mode d'essai) ; par défaut, la règle commune.
 */
export function reservesDeLaMaison(reglage, allumes = null) {
  if (!reglage || reglage.etat !== 'present') return [];
  const { reserves } = lireModulesJeromeSeul(reglage.jeromeSeul, { modulesBrut: reglage.brut });
  if (!reserves.length) return [];
  const actifs = allumes ?? modulesActifsMaison(reglage.brut);
  return modulesReservesEffectifs(reserves, actifs).filter((id) => actifs.includes(id)); // un module réservé mais éteint ne change rien (aucune lecture en plus)
}

/**
 * Nombre d'avertissements de lecture du champ `modules_jerome_seul` (liste mal formée, module inconnu, « console », champ `modules` absent) : 0 si la fiche n'est pas lue
 * ou si le champ est absent. Sert à une ligne de journal SANS valeur (code `modules_reserves_mal_formes` et ce nombre) : un champ mal formé rend le module visible pour tous,
 * il doit laisser une trace (relecture Fable du 16/12).
 */
export const CODE_RESERVES_MAL_FORMES = 'modules_reserves_mal_formes';
export function malFormesDeLaMaison(reglage) {
  if (!reglage || reglage.etat !== 'present') return 0;
  return lireModulesJeromeSeul(reglage.jeromeSeul, { modulesBrut: reglage.brut }).avertissements.length;
}

/**
 * `outils` : le catalogue du serveur (OUTILS) ; `outilsAchats` : le catalogue à part des outils Achats ; `outilsDevisBase` : celui du catalogue de vente (OUTILS_DEVISBASE) ; `outilsCourrier` : celui du Courrier (OUTILS_COURRIER, lecture seule) ;
 * `reglage` : `{ etat, brut, source }` de lireReglageDevisEcran (coeur/config.js) ; `source` : la source des données du Devis (valeur brute, jugée par devisSurSql).
 * `titulaire` : l'appelant est-il titulaire de la maison (comptes_jerome_seul, contrôlé par le serveur) ; sert seulement si `reglage.jeromeSeul` réserve un module.
 * Rend la liste des outils à proposer (avant le filtre par profil, fait par servirMcp).
 */
export function outilsDeLaMaison({ outils, outilsAchats = [], outilsDevisBase = [], outilsCourrier = [], outilsTresorerie = [], outilsVisites = [], outilsEcheances = [], outilsTemoin = [], reglage, titulaire = false, tresorier = false, personne = false, essaiGabarit = false }) {
  if (!reglage || reglage.etat !== 'present') return outils;
  const reserves = titulaire === true ? [] : reservesDeLaMaison(reglage);
  const actifs = modulesActifsMaison(reglage.brut).filter((id) => !reserves.includes(id));
  // gabarit:verrou-debut : en mode d'essai seulement (valeur exacte `true`), le témoin est lu dans le réglage lui-même, comme le fait son service.
  if (essaiGabarit === true && lireModulesMaison(reglage.brut).demandes.includes(MODULE_TEMOIN_ASSISTANT) && (titulaire === true || !temoinReserve(reglage))) actifs.push(MODULE_TEMOIN_ASSISTANT);
  // gabarit:verrou-fin
  const sql = !reserves.includes('devis') && devisSurSql({ modules: reglage.brut, source: reglage.source });
  const noms = new Set(['qui_suis_je']);
  for (const m of MODULES_DECLARES) if (actifs.includes(m.id)) for (const n of m.outilsMcp) noms.add(n);
  if (MODULES_DECLARES.some((m) => actifs.includes(m.id) && m.socle === true)) for (const n of SOCLE.outilsMcp) noms.add(n);
  if (actifs.some((id) => MODULES_DIAGNOSTIC.includes(id))) noms.add('diagnostiquer_fichiers');
  const gardes = outils.filter((o) => noms.has(o.nom) && !(sql && OUTILS_CATALOGUE_FIREBASE.includes(o.nom)));
  const vente = actifs.includes(MODULE_DEVISBASE_ASSISTANT) || sql;
  // Les Visites : module allumé, connexion Google avec e-mail (jamais un jeton fixe), et pas réservé à un autre.
  const visites = personne === true && visitesAllumees(reglage) && (titulaire === true || !visitesReservees(reglage));
  const echeances = actifs.includes(MODULE_ECHEANCES_ASSISTANT) && personne === true
    ? outilsEcheances.filter((o) => !(achatsReserves(reserves) && OUTILS_ECHEANCES_FOURNISSEURS.includes(o.nom))) : [];
  const temoin = actifs.includes(MODULE_TEMOIN_ASSISTANT) && personne === true ? outilsTemoin : [];
  return [...gardes, ...(actifs.includes(MODULE_ACHATS_ASSISTANT) && !achatsReserves(reserves) ? outilsAchats : []), ...(vente ? outilsDevisBase : []), ...(actifs.includes(MODULE_COURRIER_ASSISTANT) ? outilsCourrier : []), ...(actifs.includes(MODULE_TRESORERIE_ASSISTANT) && tresorier === true ? outilsTresorerie : []), ...(visites ? outilsVisites : []), ...echeances, ...temoin];
}
