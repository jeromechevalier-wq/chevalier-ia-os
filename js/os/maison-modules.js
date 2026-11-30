// Modules allumés dans une « maison » (déploiement à part, CRM racine), 27/11/2026. Sans Firebase : se teste seul (tests/maison-modules.test.js).
// Le réglage est le champ FACULTATIF `modules` de reglages_maison/ecran (lu à la connexion par js/os/comptes-maison.js) : une liste d'identifiants de modules
// (ceux de MODULES_DECLARES, js/os/registre.js), par exemple ['achatsfactures', 'tableauachats', 'achatschantiers', 'achatsfournisseurs', 'achatsarticles'].
//  - champ ABSENT (ou null) : comportement d'avant, inchangé (maison d’origine) : tous les modules ; Console et modules Achats (`seulJerome`) pour le seul titulaire ;
//    jamais un module `surReglage` (Devis 0.2.0, 28/11/2026) ;
//  - champ PRÉSENT : seuls les modules listés, pour TOUS les comptes de la maison (y compris les modules Achats), dépendances vérifiées par la même logique que
//    la plateforme (`verifierActivation`) ; la Console s'y ajoute pour le titulaire SEUL (comptes_jerome_seul), jamais pour un autre compte, même si elle est listée ;
//    un identifiant inconnu est ignoré (avertissement dans la console du navigateur) ; une valeur qui n'est pas une liste n'allume aucun module (prudence).
// Modules CACHÉS (A51, 29/11/2026) : champ FACULTATIF `modules_masques` de reglages_maison/ecran. Un module caché reste monté et démarré, ses routes s'ouvrent par l'adresse,
// mais il sort du menu et des Réglages des modules pour TOUS les comptes (titulaire compris) ; il n'est jamais l'accueil. Inconnu : ignoré ; champ absent : rien ne change.
// Source des données du Devis (30/11/2026) : champ FACULTATIF `source_devis` de reglages_maison/ecran. Fermé par défaut : SQL seulement si le champ `modules`
// existe, que `devis` y est actif ET que la valeur est exactement 'sql' (devisSurSql) ; tout le reste = Firebase. Ce champ n'est jamais écrit par un navigateur
// ni par un outil (assistant, Console, n8n, script) : seul l'administrateur le pose, à la main, par le SDK d'administration.
// Ce fichier ne fait que montrer ou cacher : les vraies barrières restent les règles Firestore, la porte de la base et les contrôles du serveur (Console : `consoleEtat`).
import { MODULES_DECLARES, moduleDeclare, verifierActivation } from './registre.js';

const ID_CONSOLE = 'console';
// Même valeur que ROUTE_DEFAUT (js/os/router.js), recopiée : ce fichier est aussi copié côté serveur (functions/partage), sans router.js. Un test vérifie l'égalité.
export const ROUTE_DEFAUT_MAISON = 'crm/accueil';

export const SOURCE_DEVIS_SQL = 'sql';
export const SOURCE_DEVIS_FIREBASE = 'firebase';

/**
 * Vrai si les données du Devis vivent dans la base SQL de l'espace. Fermé par défaut : vrai SEULEMENT si (a) le champ `modules` existe, (b) `devis` y est actif
 * (verifierActivation, règle de la maison) et (c) `source` vaut exactement 'sql'. Tout le reste (champ absent, autre texte, autre type, erreur) : faux = Firebase.
 * Ne lève jamais. Même règle pour l'écran et le serveur (fichier copié dans functions/partage).
 */
export function devisSurSql({ modules, source } = {}) {
  try {
    if (source !== SOURCE_DEVIS_SQL) return false;
    const lu = lireModulesMaison(modules);
    if (!lu.reglage) return false;
    return verifierActivation(lu.demandes, { maison: true }).actifs.includes('devis');
  } catch {
    return false;
  }
}

/** Range la valeur brute du champ : { reglage, demandes, avertissements }. `reglage` faux = champ absent (comportement d'avant). */
export function lireModulesMaison(brut) {
  if (brut === undefined || brut === null) return { reglage: false, demandes: [], avertissements: [] };
  if (!Array.isArray(brut)) {
    return { reglage: true, demandes: [], avertissements: ['reglages_maison/ecran : le champ « modules » doit être une liste d’identifiants de modules ; aucun module n’est allumé.'] };
  }
  const demandes = [];
  const avertissements = [];
  for (const v of brut) {
    const id = typeof v === 'string' ? v.trim() : '';
    if (id === ID_CONSOLE) { avertissements.push('reglages_maison/ecran : « console » ne s’allume pas par le champ « modules » : elle reste réservée au titulaire, ignorée.'); continue; }
    if (!id || !moduleDeclare(id)) { avertissements.push(`reglages_maison/ecran : module inconnu ignoré : « ${String(v)} ».`); continue; }
    if (!demandes.includes(id)) demandes.push(id);
  }
  return { reglage: true, demandes, avertissements };
}

/** Range la valeur brute de `modules_masques` : { reglage, masques, avertissements }. `reglage` faux = champ absent ; pas une liste = aucun module caché. */
export function lireModulesMasques(brut) {
  if (brut === undefined || brut === null) return { reglage: false, masques: [], avertissements: [] };
  if (!Array.isArray(brut)) return { reglage: true, masques: [], avertissements: ['reglages_maison/ecran : le champ « modules_masques » doit être une liste d’identifiants de modules ; aucun module n’est caché.'] };
  const masques = [];
  const avertissements = [];
  for (const v of brut) {
    const id = typeof v === 'string' ? v.trim() : '';
    if (!id || !moduleDeclare(id)) { avertissements.push(`reglages_maison/ecran : module caché inconnu ignoré : « ${String(v)} ».`); continue; }
    if (!masques.includes(id)) masques.push(id);
  }
  return { reglage: true, masques, avertissements };
}

/**
 * Modules de la session dans une maison. `tous` = la liste des modules montables (js/os/modules.js, dans l'ordre de démarrage) ; `titulaire` = le compte est dans
 * comptes_jerome_seul ; `brut` = valeur du champ `modules` (modulesEcranBrut()). Rend { modules, accueil, avertissements } :
 * `accueil` = première route de la session (premier écran du PREMIER module de la liste du réglage qui est allumé ; 'console/vue' ou 'reglages' s'il n'y en a aucun),
 * ou null sans réglage (accueil d'avant : crm/accueil). `masques` = modules cachés (lireModulesMasques) : jamais l'accueil, on prend le premier module non caché.
 */
export function modulesDeLaMaison(tous, { titulaire = false, brut, masques = [] } = {}) {
  const lu = lireModulesMaison(brut);
  // Sans réglage : un module `surReglage` (Devis 0.2.0) n'est jamais monté, même pour le titulaire (il n'existe que dans une maison qui le liste).
  if (!lu.reglage) {
    const modules = tous.filter((m) => (!m.seulJerome || titulaire) && !m.surReglage);
    // Accueil d'avant (null = crm/accueil), sauf si son module est caché : premier module non caché (A51, relecture du 29/11/2026).
    return { modules, accueil: masques.includes(moduleDeLaRoute(ROUTE_DEFAUT_MAISON)) ? premierNonCache(modules, masques) : null, avertissements: [] };
  }
  const v = verifierActivation(lu.demandes, { maison: true });
  const modules = tous.filter((m) => (m.id === ID_CONSOLE ? titulaire === true : v.actifs.includes(m.id)));
  const premier = lu.demandes.map(moduleDeclare).find((d) => d && v.actifs.includes(d.id) && !masques.includes(d.id) && d.ecrans.length);
  const accueil = premier ? (premier.entreeMenu || premier.ecrans[0].route) : (modules.some((m) => m.id === ID_CONSOLE) && !masques.includes(ID_CONSOLE) ? 'console/vue' : 'reglages');
  return { modules, accueil, avertissements: [...lu.avertissements, ...v.erreurs] };
}

/** Identifiant du module déclaré qui sert cette route (par son préfixe), ou null. */
export const moduleDeLaRoute = (route) => MODULES_DECLARES.find((d) => d.prefixe === String(route ?? '').split('/')[0])?.id ?? null;

/** Premier écran du premier module non caché (Console à part) ; sinon 'console/vue' si elle est là et visible ; sinon 'reglages'. */
function premierNonCache(modules, masques) {
  const d = modules.map((m) => moduleDeclare(m.id)).find((x) => x && x.id !== ID_CONSOLE && !masques.includes(x.id) && x.ecrans.length);
  if (d) return d.entreeMenu || d.ecrans[0].route;
  return modules.some((m) => m.id === ID_CONSOLE) && !masques.includes(ID_CONSOLE) ? 'console/vue' : 'reglages';
}

/**
 * Modules et API donnés à la coque (menu, « + », recherche) : jamais un module caché, portail compris. `idsPortail` (liste ou null) : modules du portail.
 * Les modules retirés restent montés et démarrés ; leurs routes restent servies.
 */
export function modulesDeLaCoquille(modules, apis, { masques = [], idsPortail = null } = {}) {
  const garde = (id) => !masques.includes(id) && (!idsPortail || idsPortail.includes(id));
  return { modules: modules.filter((m) => garde(m.id)), apis: new Map([...apis].filter(([id]) => garde(id))) };
}
