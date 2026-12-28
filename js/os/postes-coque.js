// Barre d'onglets de travail dans la coque (spec vues-listes-onglets, PR P5) : LOGIQUE PURE, sans écran.
// À partir d'une route, de la liste des entrées du menu, de l'accueil et du magasin des postes (js/os/postes.js), elle décide quel poste ouvrir, retrouver ou remplacer.
// « Poste » est le nom de code d'un onglet de travail ; à l'écran, le mot est « Onglets ». Ne pas confondre avec `js/os/onglets.js` (barre d'onglets d'un module).
// Rien n'est écrit nulle part : tout vit en mémoire, dans le magasin créé par la coque.
import { cleDeListe, cleDeChose, normaliserIdentifiant } from './postes.js';
import { saisieDeRoute, routeResultats, titreOnglet } from './recherche-logique.js';
import { modulesMontes } from './badges.js';

// Deux entrées du menu qui sont deux raccourcis d'UNE MÊME liste partagent la MÊME MÉMOIRE DE PAGE (le menu ne crée plus d'onglet de chose depuis le 06/12/2026 : ce tableau ne sert plus qu'à nommer la mémoire ; la liste a son onglet principal fixe, `principaux` de FAMILLES_DE_TRAVAIL, 16/12/2026).
export const POSTES_PARTAGES = Object.freeze({
  'achatsfactures/liste': Object.freeze({ type: 'factures', titre: 'Factures' }),
  'achatsfactures/liste/a-examiner': Object.freeze({ type: 'factures', titre: 'Factures' }),
  // « Fournisseurs » et « Négociations » : la même liste des fournisseurs (la seconde filtrée), donc la même mémoire (recherche, filtres, tri, défilement).
  'achatsfournisseurs/liste': Object.freeze({ type: 'achatsfournisseurs/liste', titre: 'Fournisseurs' }),
  'achatsfournisseurs/liste/negociations': Object.freeze({ type: 'achatsfournisseurs/liste', titre: 'Fournisseurs' }),
});

// Postes de CHOSE (P6) : des adresses qui désignent une chose parente (un fournisseur) et non une liste. Elles passent AVANT la règle de l'entrée du menu.
// `segments` : le début de l'adresse ; `rangs` : combien de segments après lui (identifiant, puis éventuellement une facture) ; l'identifiant est le segment SUIVANT, pris tel quel
// (le routeur l'a déjà décodé : on ne décode pas une seconde fois ; un identifiant qui contient « / » n'est pas géré, les identifiants sont des UUID).
// Titre provisoire : l'écran apprend le vrai nom et appelle `nommer` ; un poste qui existe déjà garde son vrai titre (voir `appliquerRoute`).
// GABARIT À DEUX NIVEAUX (05/12/2026) : une chose parente porte une rangée de sous-onglets. `fiche` = { titre } : le 1er sous-onglet, toujours là, sans croix ; `element` = { type, titreProvisoire } :
// le segment qui suit l'identifiant ouvre cet élément en sous-onglet (clé `<type>:<identifiant>`). `etiquette` : petit texte à côté du nom de l'onglet du haut. `identifiantEstNom` : l'identifiant
// EST le nom de la chose (titre = ce nom, clé insensible à la casse et aux espaces) ; `sansNom` : valeur de l'identifiant quand le nom est inconnu (titre `titreSansNom`, sans étiquette).
// `element.segments` (facultatif) : le début d'adresse des ÉLÉMENTS quand un autre module que celui de la fiche les monte ; `element.rangs` (par défaut [2] : identifiant puis élément).
// `elements` (facultatif, liste) : PLUSIEURS types d'éléments dans le même onglet père (un article : des factures ET des articles lus) ; chacun a sa forme `element` (avec ou sans `segments`). Sans `elements`,
// `element` seul : le comportement d'avant, à l'identique.
// `entreeMenu` (facultatif) : le chemin de l'entrée du menu de gauche que la chose ouverte ALLUME (décision de Jérôme du 06/12/2026) : un fournisseur, une facture ouverte dans son onglet, un chantier ou un article
// allument l'écran de leur chose parente, pas celui d'où l'on vient. Changée le 07/12/2026 (le menu restait sur la page d'où l'on vient), puis RÉTABLIE LE 20/12/2026 par Jérôme : le menu montre toujours
// l'écran où l'on est vraiment (`entreesAllumees` ne reçoit plus d'origine). L'origine ne sert plus qu'à l'onglet principal de la barre des onglets (`principalDOrigine`, décision du 16/12/2026, inchangée). Sans cette entrée dans le menu de l'espace (module absent), la règle ordinaire s'applique, rien ne casse.
// `volets` (facultatif, L6) : des sous-onglets FIXES à côté de la fiche (sans croix), montés par d'autres modules : { cle, segments, titre, icone, requiert } (là seulement si les modules `requiert` sont montés).
// Ajouter un type de liste à deux niveaux = ajouter une ligne ici ; rien d'autre dans js/os/ ne parle de facture, de fournisseur, de chantier ni d'article.
export const POSTES_DE_CHOSE = Object.freeze([
  Object.freeze({
    segments: Object.freeze(['achatsfactures', 'fournisseur']), type: 'fournisseur', titreProvisoire: 'Fournisseur', rangs: Object.freeze([1, 2]), entreeMenu: 'achatsfournisseurs/liste', famille: 'fournisseurs',
    fiche: Object.freeze({ titre: 'Fiche fournisseur', icone: 'building-2' }), element: Object.freeze({ type: 'facture', titreProvisoire: 'Facture', icone: 'file-text', entreeMenu: 'achatsfactures/liste' }),
  }),
  Object.freeze({
    segments: Object.freeze(['achatsfactures', 'fournisseur-sans-fiche']), type: 'fournisseur-sans-fiche', titreProvisoire: 'Fournisseur inconnu', rangs: Object.freeze([1, 2]), entreeMenu: 'achatsfournisseurs/liste', famille: 'fournisseurs',
    fiche: Object.freeze({ titre: 'Fiche fournisseur', icone: 'building-2' }), element: Object.freeze({ type: 'facture', titreProvisoire: 'Facture', icone: 'file-text', entreeMenu: 'achatsfactures/liste' }),
    etiquette: 'fiche à créer', identifiantEstNom: true, sansNom: '_inconnu', titreSansNom: 'Fournisseur inconnu',
  }),
  // Un chantier : la fiche (budget, factures reliées, dépenses par mois) est montée par le module Chantiers, chaque facture ouverte par le module Factures (page Examiner), dans le MÊME onglet père.
  Object.freeze({
    segments: Object.freeze(['achatschantiers', 'chantier']), type: 'chantier', titreProvisoire: 'Chantier', rangs: Object.freeze([1]), entreeMenu: 'achatschantiers/liste', famille: 'chantiers',
    fiche: Object.freeze({ titre: 'Fiche chantier', icone: 'folder-kanban' }),
    volets: Object.freeze([Object.freeze({ cle: 'volet:rentabilite', segments: Object.freeze(['rentabilite', 'chantier']), titre: 'Rentabilité', icone: 'chart-column', requiert: Object.freeze(['achatschantiers', 'rentabilite']) })]),
    element: Object.freeze({ type: 'facture', titreProvisoire: 'Facture', icone: 'file-text', entreeMenu: 'achatsfactures/liste', segments: Object.freeze(['achatsfactures', 'chantier']), rangs: Object.freeze([2]) }),
  }),
  // Une échéance (module Échéances) : sa fiche s'ouvre dans son onglet.
  Object.freeze({
    segments: Object.freeze(['echeances', 'fiche']), type: 'echeance', titreProvisoire: 'Échéance', rangs: Object.freeze([1]), famille: 'echeances',
    fiche: Object.freeze({ titre: 'Fiche échéance', icone: 'file-text' }),
  }),
  // Un salarié (module Échéances) : sa fiche dans son onglet, le menu allumé sur « Salariés ».
  Object.freeze({
    segments: Object.freeze(['echeances', 'salarie']), type: 'salarie', titreProvisoire: 'Salarié', rangs: Object.freeze([1]), entreeMenu: 'echeances/salaries', famille: 'echeances',
    fiche: Object.freeze({ titre: 'Fiche salarié', icone: 'users' }),
  }),
  // Une visite (module Visites) : son compte rendu s'ouvre dans son onglet.
  Object.freeze({
    segments: Object.freeze(['visites', 'visite']), type: 'visite', titreProvisoire: 'Visite', rangs: Object.freeze([1]), famille: 'visites',
    fiche: Object.freeze({ titre: 'Compte rendu de visite', icone: 'camera' }),
  }),
  // gabarit:debut postes-fiche
  // Une fiche témoin (module témoin, module d'exemple) : sa fiche s'ouvre dans son onglet.
  Object.freeze({
    segments: Object.freeze(['temoin', 'fiche']), type: 'temoin', titreProvisoire: 'Fiche témoin', rangs: Object.freeze([1]), famille: 'temoin',
    fiche: Object.freeze({ titre: 'Fiche témoin', icone: 'file-text' }),
  }),
  // gabarit:postes-fiche
  // Un rapprochement d'articles vers un article interne QUI N'EXISTE PAS ENCORE (« Nouvel article », étiquette « à créer ») : un seul sous-onglet fixe, « Rapprochement » ; à l'enregistrement, l'onglet est
  // remplacé par celui de l'article (`remplacerParCelui`). Quand l'article interne existe déjà, le rapprochement est un sous-onglet de SON onglet (élément `rapprochement` de la ligne `article`, plus bas).
  // Placée AVANT la ligne `article` : les deux partagent le début d'adresse `achatsarticles/rapprochement`, mais pas le nombre de segments (1 contre 2 après lui).
  Object.freeze({
    segments: Object.freeze(['achatsarticles', 'rapprochement']), type: 'article-a-creer', titreProvisoire: 'Nouvel article interne', rangs: Object.freeze([1]), entreeMenu: 'achatsarticles/liste', famille: 'articles',
    fiche: Object.freeze({ titre: 'Rapprochement', icone: 'link' }), etiquette: 'à créer',
  }),
  // Un article interne : la fiche (comparaison des fournisseurs) est montée par le module Articles ; un article lu (ligne d'un fournisseur) est monté par le module Articles aussi, chaque facture par le module Factures ;
  // un rapprochement vers CET article (ajout au groupe) est un sous-onglet monté par le module Articles (`achatsarticles/rapprochement/<article>/<jeton>`).
  Object.freeze({
    segments: Object.freeze(['achatsarticles', 'article']), type: 'article', titreProvisoire: 'Article interne', rangs: Object.freeze([1]), entreeMenu: 'achatsarticles/liste', famille: 'articles',
    fiche: Object.freeze({ titre: 'Fiche de l’article interne', icone: 'package' }),
    elements: Object.freeze([
      Object.freeze({ type: 'lu', titreProvisoire: 'Article fournisseur', icone: 'file-search', segments: Object.freeze(['achatsarticles', 'lu']), rangs: Object.freeze([2]) }),
      Object.freeze({ type: 'facture', titreProvisoire: 'Facture', icone: 'file-text', entreeMenu: 'achatsfactures/liste', segments: Object.freeze(['achatsfactures', 'article']), rangs: Object.freeze([2]) }),
      Object.freeze({ type: 'rapprochement', titreProvisoire: 'Rapprochement', icone: 'link', segments: Object.freeze(['achatsarticles', 'rapprochement']), rangs: Object.freeze([2]) }),
    ]),
  }),
  // Un article d'un fournisseur jamais rapproché : sa fiche est montée par le module Articles, chaque facture par le module Factures.
  Object.freeze({
    segments: Object.freeze(['achatsarticles', 'seul']), type: 'article-seul', titreProvisoire: 'Article fournisseur', rangs: Object.freeze([1]), entreeMenu: 'achatsarticles/liste', famille: 'articles',
    fiche: Object.freeze({ titre: 'Article fournisseur', icone: 'file-search' }),
    element: Object.freeze({ type: 'facture', titreProvisoire: 'Facture', icone: 'file-text', entreeMenu: 'achatsfactures/liste', segments: Object.freeze(['achatsfactures', 'article-seul']), rangs: Object.freeze([2]) }),
  }),
]);

// UNE barre d'onglets par FAMILLE (décision de Jérôme du 06/12/2026) : la barre n'affiche que les onglets de la famille où l'on travaille ; ceux des autres familles sont cachés, jamais perdus.
// `prefixes` : les débuts de route des PAGES de la famille (la famille affichée sur une page sans onglet actif) ; `defaut` : la page de retour quand on ferme le dernier onglet sans page déjà vue.
// La famille d'un ONGLET vient toujours de son type (colonne `famille` de POSTES_DE_CHOSE), jamais de la route seule. « recherche » : les onglets « Résultats : <q> » de la recherche globale.
// `principaux` (décision de Jérôme du 16/12/2026) : les ONGLETS PRINCIPAUX fixes de la famille, à gauche de la barre, dans cet ordre : un par liste qui ouvre des onglets de fiches.
// `route` : la liste (chemin EXACT de son entrée du menu ; pas d'entrée au menu de l'espace = pas d'onglet) ; `prefixes` : les débuts d'adresse des pages de son module (surlignage) ;
// `titre` : le nom par défaut quand le libellé du menu est vide. Ils ne sont pas des « postes » : ils ne se ferment pas, ne se déplacent pas, n'entrent jamais dans « ▾ N autres ».
// `autresListes` (L6) : d'autres vues de la même liste, sans entrée de menu à elles, que l'onglet retient aussi.
const principal = (id, route, prefixes, titre, autresListes = []) => Object.freeze({ id, route, prefixes: Object.freeze(prefixes), titre, autresListes: Object.freeze(autresListes) });
export const FAMILLE_RECHERCHE = 'recherche';
export const FAMILLES_DE_TRAVAIL = Object.freeze([
  Object.freeze({ id: 'chantiers', prefixes: Object.freeze(['achatschantiers', 'rentabilite']), defaut: 'achatschantiers/liste', principaux: Object.freeze([principal('chantiers', 'achatschantiers/liste', ['achatschantiers', 'rentabilite'], 'Chantiers', ['rentabilite/liste'])]) }),
  Object.freeze({
    id: 'fournisseurs', prefixes: Object.freeze(['achatsfournisseurs', 'achatsfactures']), defaut: 'achatsfournisseurs/liste',
    principaux: Object.freeze([principal('factures', 'achatsfactures/liste', ['achatsfactures'], 'Factures'), principal('fournisseurs', 'achatsfournisseurs/liste', ['achatsfournisseurs'], 'Fournisseurs')]),
  }),
  Object.freeze({ id: 'articles', prefixes: Object.freeze(['achatsarticles']), defaut: 'achatsarticles/liste', principaux: Object.freeze([principal('articles', 'achatsarticles/liste', ['achatsarticles'], 'Articles')]) }),
  Object.freeze({
    id: 'echeances', prefixes: Object.freeze(['echeances/liste', 'echeances/fiche', 'echeances/salaries', 'echeances/salarie', 'echeances/materiel']), defaut: 'echeances/liste',
    principaux: Object.freeze([principal('echeances', 'echeances/liste', ['echeances/liste', 'echeances/fiche'], 'Échéances'), principal('salaries', 'echeances/salaries', ['echeances/salaries', 'echeances/salarie'], 'Salariés'), principal('materiel', 'echeances/materiel', ['echeances/materiel'], 'Véhicules et matériel')]),
  }),
  Object.freeze({ id: 'visites', prefixes: Object.freeze(['visites']), defaut: 'visites/liste', principaux: Object.freeze([principal('visites', 'visites/liste', ['visites'], 'Visites')]) }),
  // gabarit:debut postes-famille
  Object.freeze({ id: 'temoin', prefixes: Object.freeze(['temoin']), defaut: 'temoin/liste', principaux: Object.freeze([principal('temoin', 'temoin/liste', ['temoin'], 'Fiches témoin')]) }),
  // gabarit:postes-famille
  Object.freeze({ id: FAMILLE_RECHERCHE, prefixes: Object.freeze([]), defaut: null, principaux: Object.freeze([]) }),
]);

/** La famille d'un TYPE d'onglet de chose (`fournisseur`, `chantier`, `recherche`…), ou null (type inconnu : aucun onglet n'est créé). */
export function familleDeType(type) {
  if (type === 'recherche') return FAMILLE_RECHERCHE;
  return POSTES_DE_CHOSE.find((t) => t.type === type)?.famille ?? null;
}

// Des pages dont l'adresse commence comme une famille mais qui n'en font PAS partie : « Négociations » (entrée du menu) est la liste des fournisseurs filtrée, elle n'a aucune barre.
const PAGES_HORS_FAMILLE = Object.freeze(['achatsfournisseurs/liste/negociations']);

/** La famille d'une PAGE (route qui n'est pas une chose), par début de route ; null hors de toute famille (Devis, Réglages, Hausses de prix, Négociations, crm/accueil…). L'accueil d'un espace qui EST une liste
 *  d'une famille (achatsfournisseurs/liste) garde sa famille : la barre ne disparaît pas. `accueil` : gardé pour la signature, sans effet. */
export function familleDePage(route, accueil = null) {
  if (typeof route !== 'string' || route === '') return null;
  if (PAGES_HORS_FAMILLE.some((p) => route === p || route.startsWith(`${p}/`))) return null;
  return FAMILLES_DE_TRAVAIL.find((f) => f.prefixes.some((p) => route === p || route.startsWith(`${p}/`)))?.id ?? null;
}

const sousAdresse = (route, prefixe) => route === prefixe || route.startsWith(`${prefixe}/`);
const tousLesPrincipaux = () => FAMILLES_DE_TRAVAIL.flatMap((f) => f.principaux ?? []);

/**
 * La LISTE qu'un onglet principal doit retenir pour cette route (« dernière liste vue », décision 6 du brief du 16/12/2026), ou null.
 * Seulement une route qui est EXACTEMENT le chemin d'une entrée du menu de l'espace, qui commence par un début d'adresse de l'onglet, et jamais une page hors famille
 * (« Négociations ») : une facture seule (Examiner), une fiche ou une adresse de passage (`liste/<id>`) ne sont jamais retenues. Rend { id, route } ou null.
 */
export function listeARetenir(route, entrees = []) {
  if (typeof route !== 'string' || route === '') return null;
  if (PAGES_HORS_FAMILLE.some((p) => sousAdresse(route, p))) return null;
  const auMenu = (chemin) => entrees.some((e) => e?.chemin === chemin);
  const autre = tousLesPrincipaux().find((x) => x.autresListes.includes(route) && auMenu(x.route));
  if (autre) return { id: autre.id, route };
  if (!auMenu(route)) return null;
  // Seulement la liste de l'onglet ou une de ses sous-listes (`achatsfactures/liste/a-examiner`) : jamais une autre page du module (`achatsfactures/tableau`, `…/reglages`), même si elle entre un jour au menu.
  const p = tousLesPrincipaux().find((x) => sousAdresse(route, x.route));
  return p ? { id: p.id, route } : null;
}

/**
 * Les ONGLETS PRINCIPAUX de la famille affichée (décisions de Jérôme du 16/12/2026), dans l'ordre : [{ id, titre, route, adresse, surligne }].
 *  famille : la famille affichée (`familleAffichee`) ; route : la route affichée ; actif : un onglet de chose est-il actif ? ; entrees : [{ chemin, libelle }] du menu de l'espace ;
 *  derniereListe : { [id]: route } (la dernière liste vue de chaque onglet, voir `listeARetenir`) ; lienDe(route) : l'adresse complète (préfixe de l'espace).
 * Un onglet n'existe que si son entrée du menu existe (chemin EXACT) ; son nom est le libellé de cette entrée (sinon le nom par défaut) ;
 * il est surligné seulement si AUCUN onglet de chose n'est actif et que la route commence par un de ses débuts d'adresse.
 * UN SEUL onglet principal à la fois (décision de Jérôme du 16/12/2026, seconde demande : « si je clique sur facture, je veux qu'un onglet principal facture ») : sans onglet de chose actif,
 * celui dont un début d'adresse correspond à la page ; avec un onglet de chose actif (ou aucune correspondance), celui de la liste d'où CET onglet a été ouvert (`principalDOrigine`),
 * à défaut celui de l'entrée du menu de la chose (`entreeMenu` de POSTES_DE_CHOSE), à défaut le premier : la même règle que l'entrée allumée du menu de gauche (`entreesAllumees`, origine puis repli).
 * Les onglets de chose et leurs sous-onglets ne changent pas.
 *  principalDOrigine : l'id de l'onglet principal de l'entrée du menu d'où l'onglet de chose actif a été ouvert (`principalDePage(origine)` ; null : inconnue).
 */
export function ongletsPrincipaux({ famille = null, route = '', actif = false, entrees = [], derniereListe = {}, lienDe = (x) => x, principalDOrigine = null } = {}) {
  const fam = FAMILLES_DE_TRAVAIL.find((f) => f.id === famille);
  if (!fam) return [];
  const r = typeof route === 'string' ? route : '';
  const resultat = [];
  for (const p of fam.principaux ?? []) {
    const entree = entrees.find((e) => e?.chemin === p.route);
    if (!entree) continue;
    const titre = String(entree.libelle ?? '').trim() || p.titre;
    const retenue = derniereListe?.[p.id];
    const cible = typeof retenue === 'string' && retenue !== '' ? retenue : p.route;
    resultat.push({ id: p.id, titre, route: cible, adresse: lienDe(cible), surligne: !actif && p.prefixes.some((pre) => sousAdresse(r, pre)) });
  }
  if (resultat.length <= 1) return resultat;
  const seul = (!actif && resultat.find((o) => o.surligne))
    || resultat.find((o) => o.id === principalDOrigine)
    || resultat.find((o) => fam.principaux.find((p) => p.id === o.id)?.route === entreeMenuDeChose(r))
    || resultat[0];
  return [seul];
}

/** L'id de l'onglet principal (toutes familles) dont un début d'adresse correspond à cette page, ou null : la coque l'applique à l'entrée du menu d'où un onglet de chose a été ouvert.
 *  « Négociations » (hors famille, sans rangée) compte pour « Fournisseurs » : un fournisseur ouvert depuis elle montre « Fournisseurs ». */
export function principalDePage(route) {
  if (typeof route !== 'string' || route === '') return null;
  return tousLesPrincipaux().find((p) => p.prefixes.some((pre) => sousAdresse(route, pre)))?.id ?? null;
}

/** La famille AFFICHÉE : celle de l'onglet actif ; sinon celle de la page (par début de route) ; sur une page hors famille, la famille « Recherche » si des onglets
 *  « Résultats » sont ouverts (un résultat qui est une page ne cache pas la page Résultats, fonction validée le 05/12/2026) ; sinon null (aucune barre). */
export function familleAffichee(magasin, route, accueil = null) {
  const a = magasin.actif();
  if (a) return a.famille ?? null;
  const page = familleDePage(route, accueil);
  if (page) return page;
  return magasin.liste(FAMILLE_RECHERCHE).length > 0 ? FAMILLE_RECHERCHE : null;
}

/** La page de retour par défaut d'une famille, ou null. */
export const pageParDefaut = (famille) => FAMILLES_DE_TRAVAIL.find((f) => f.id === famille)?.defaut ?? null;

/**
 * Les « familles » d'adresses d'une chose parente : celle de la FICHE (`segments`, `rangs`) et, quand la ligne le dit (`element.segments`), celle des ÉLÉMENTS ouverts en sous-onglet, montés par un
 * AUTRE module que la fiche (un chantier : sa fiche sous `achatschantiers/chantier/<id>`, ses factures sous `achatsfactures/chantier/<id>/<facture>`). Les deux désignent le MÊME onglet père
 * (même clé). Une ligne sans `element.segments` n'a qu'une famille : le comportement d'avant, à l'identique.
 */
const elementsDe = (t) => t.elements ?? (t.element ? [t.element] : []);
const voletsDe = (t) => (t.volets ?? []).filter((v) => modulesMontes(v.requiert ?? []));
function famillesDe(t) {
  // La famille de la FICHE porte l'élément « sans adresse propre » (le fournisseur : achatsfactures/fournisseur/<id>/<facture>) ; chaque élément à adresse propre ouvre sa famille.
  const familles = [{ segments: t.segments, rangs: t.rangs, element: elementsDe(t).find((e) => !e.segments) ?? null }];
  for (const e of elementsDe(t)) if (e.segments) familles.push({ segments: e.segments, rangs: e.rangs ?? [2], element: e });
  for (const v of voletsDe(t)) familles.push({ segments: v.segments, rangs: [1], element: null, volet: v });
  return familles;
}

/** Le poste de chose d'une route, ou null (adresse mal formée, segment vide : jamais d'exception, la règle ordinaire s'applique). */
export function posteDeChose(route, lienDe) {
  // Page « Résultats » de la recherche globale (H5, décision 11) : un onglet de travail par saisie, titre « Résultats : point q », sans sous-onglets. La saisie est l'identifiant (casse et espaces ignorés).
  const saisie = saisieDeRoute(route);
  if (saisie !== null) {
    const identifiant = normaliserIdentifiant(saisie);
    if (identifiant) return { cle: cleDeChose('recherche', identifiant), type: 'recherche', titre: titreOnglet(saisie), adresse: lienDe(routeResultats(saisie)), titreProvisoire: false, chose: true };
  }
  const morceaux = route.split('/');
  for (const t of POSTES_DE_CHOSE) {
    const fam = famillesDe(t).find((f) => f.segments.every((m, i) => morceaux[i] === m) && f.rangs.includes(morceaux.length - f.segments.length) && !morceaux.slice(f.segments.length).some((m) => m === ''));
    if (!fam) continue;
    const n = fam.segments.length;
    const id = morceaux[n];
    const sansNom = Boolean(t.identifiantEstNom) && id === t.sansNom;
    const identifiant = t.identifiantEstNom && !sansNom ? normaliserIdentifiant(id) : id;
    if (identifiant === '') continue; // un nom fait seulement d'espaces : adresse mal formée
    const titre = t.identifiantEstNom ? (sansNom ? t.titreSansNom : id.trim()) : t.titreProvisoire;
    // La route arrive DÉCODÉE (le routeur l'a décodée une fois) : chaque adresse rangée est refaite en RÉ-ENCODANT chaque segment (un nom qui contient « % » ne casse pas le lien).
    const lienEncode = (segs) => lienDe(segs.map(encodeURIComponent).join('/'));
    const chose = { cle: cleDeChose(t.type, identifiant), type: t.type, titre, adresse: lienEncode(morceaux), titreProvisoire: !t.identifiantEstNom, chose: true };
    if (t.fiche) {
      chose.fiche = { titre: t.fiche.titre, adresse: lienEncode([...t.segments, id]), icone: t.fiche.icone ?? null };
      chose.etiquette = t.etiquette && !sansNom ? t.etiquette : null;
      const volets = voletsDe(t).map((v) => ({ cle: v.cle, titre: v.titre, adresse: lienEncode([...v.segments, id]), icone: v.icone ?? null }));
      if (volets.length) chose.volets = volets;
      chose.sous = fam.volet
        ? { ...volets.find((v) => v.cle === fam.volet.cle), volet: true }
        : morceaux.length - n === 2 && fam.element
        ? { cle: `${fam.element.type}:${morceaux[n + 1]}`, titre: fam.element.titreProvisoire, adresse: lienEncode(morceaux), icone: fam.element.icone ?? null }
        : null;
    }
    return chose;
  }
  return null;
}

/** Pose, sur le poste de chose rangé dans le magasin, sa fiche, son étiquette et son sous-onglet actif (celui que dit la route). Sans effet pour un poste sans sous-onglets. */
function poserDeuxNiveaux(magasin, chose) {
  if (!chose?.fiche || !magasin.trouver(chose.cle)) return;
  magasin.poserFiche(chose.cle, { titre: chose.fiche.titre, adresse: chose.fiche.adresse, etiquette: chose.etiquette, icone: chose.fiche.icone });
  if (chose.volets) magasin.poserVolets(chose.cle, chose.volets);
  if (!chose.sous) magasin.activerFiche(chose.cle);
  else if (!magasin.activerSous(chose.cle, chose.sous.cle)) magasin.ouvrirSous(chose.cle, chose.sous); // déjà ouvert : on garde son vrai titre
}

/** Reprend dans le poste `chose` (déjà rangé) les sous-onglets de `ancien` : même éléments, même titres, même ordre, adresses refaites pour la nouvelle chose parente. Aucun n'est actif à la fin (l'appelant active celui de la route). */
function reprendreSous(magasin, ancien, chose, route, lienDe) {
  const t = POSTES_DE_CHOSE.find((x) => x.type === chose.type);
  if (!t || elementsDe(t).length === 0 || !chose.fiche) return;
  magasin.poserFiche(chose.cle, { titre: chose.fiche.titre, adresse: chose.fiche.adresse, etiquette: chose.etiquette, icone: chose.fiche.icone });
  if (chose.volets) magasin.poserVolets(chose.cle, chose.volets);
  const morceaux = route.split('/');
  const fam = famillesDe(t).find((f) => f.segments.every((m, i) => morceaux[i] === m)) ?? { segments: t.segments }; // la famille RECONNUE (fiche ou éléments) : leur début d'adresse peut avoir des longueurs différentes
  const idChose = morceaux[fam.segments.length]; // la route est décodée : le segment qui suit le début de l'adresse est l'identifiant
  for (const s of ancien.sous) {
    const e = elementsDe(t).find((x) => s.cle.startsWith(`${x.type}:`));
    if (!e) continue;
    const neuf = posteDeChose([...(e.segments ?? t.segments), idChose, s.cle.slice(e.type.length + 1)].join('/'), lienDe)?.sous;
    if (neuf) magasin.ouvrirSous(chose.cle, { ...neuf, titre: s.titre });
  }
}

// Routes sans entrée de menu qui ont un nom connu : [début de route, type, titre].
export const POSTES_FIXES = Object.freeze([
  ['reglages', 'reglages', 'Réglages'],
  ['journal', 'journal', 'Journal'],
  ['crm/journal', 'journal', 'Journal'],
]);

const estSousRoute = (route, prefixe) => route === prefixe || route.startsWith(`${prefixe}/`);

/** La clé de l'onglet de chose d'une route (ou null si la route n'est pas une chose) : sert à noter l'entrée du menu d'où l'onglet a été ouvert. */
export function cleDeChoseDeRoute(route) {
  const chose = typeof route === 'string' && route !== '' ? posteDeChose(route, (x) => x) : null;
  return chose?.cle ?? null;
}

/** L'entrée du menu que désigne une route de CHOSE (`entreeMenu` de sa ligne de POSTES_DE_CHOSE, fiche ou élément), ou null. Logique pure, appuyée sur `posteDeChose`. */
export function entreeMenuDeChose(route) {
  // Une seule lecture d'adresse : celle de `posteDeChose` (identifiant vide ou fait d'espaces rejeté, adresse mal formée rejetée). Le type de la chose retrouve sa ligne.
  const chose = typeof route === 'string' && route !== '' ? posteDeChose(route, (x) => x) : null;
  return (chose && POSTES_DE_CHOSE.find((t) => t.type === chose.type)?.entreeMenu) || null;
}

/** L'entrée du menu qu'allume la PAGE affichée : celle de l'élément ouvert dans l'onglet s'il en déclare une (`entreeMenu` de l'élément : une facture ouverte dans l'onglet d'un fournisseur
 *  ou d'un article est l'écran « Factures »), sinon celle de la chose (`entreeMenuDeChose`). Règle du 20/12/2026 : toujours l'écran où l'on est. */
export function entreeMenuDePage(route) {
  const chose = typeof route === 'string' && route !== '' ? posteDeChose(route, (x) => x) : null;
  if (!chose) return null;
  const t = POSTES_DE_CHOSE.find((x) => x.type === chose.type);
  const typeElement = chose.sous ? String(chose.sous.cle).split(':')[0] : null;
  const element = typeElement ? [t?.element, ...(t?.elements ?? [])].find((e) => e?.type === typeElement) : null;
  return element?.entreeMenu || t?.entreeMenu || null;
}

/**
 * Quelles entrées du menu sont allumées pour cette route ? Une valeur vrai/faux par entrée, dans l'ordre. C'est LA règle de la surbrillance du menu ET du rattachement
 * d'un poste à une entrée (une seule copie, règle de cohérence entre écrans).
 *  entrees      : [{ chemin, prefixe? }] (les entrées cliquables du menu) ;
 *  sousEntree   : [[préfixe de route, chemin de l'entrée allumée à sa place]] (routes sans entrée de menu).
 */
export function entreesAllumees(route, entrees, sousEntree = []) {
  // Décision de Jérôme du 20/12/2026 (elle remplace celle du 07/12) : le menu montre TOUJOURS l'écran où l'on se trouve vraiment, jamais celui d'où l'on vient. Une chose ouverte dans son onglet
  // (fournisseur, chantier, article, avec ses factures) allume l'écran de sa chose parente (`entreeMenu`), d'où qu'on l'ait ouverte ; sinon la règle ci-dessous, inchangée.
  // Une facture ouverte dans l'onglet d'une chose allume « Factures » ; si le menu de l'espace n'a pas cette entrée, repli sur l'écran de la chose.
  const parente = [entreeMenuDePage(route), entreeMenuDeChose(route)].find((c) => c && entrees.some((e) => e.chemin === c));
  if (parente) return entrees.map((e) => e.chemin === parente);
  // Une entrée dont le chemin est exactement la route l'emporte : le préfixe d'un module n'allume pas « Devis » sur devis/relances quand « Relances » est au menu.
  const direct = (e) => route === e.chemin || route.startsWith(`${e.chemin}/`);
  const exacte = entrees.some(direct);
  // Deux entrées imbriquées : seule la plus précise s'allume.
  const plusLongue = Math.max(0, ...entrees.filter(direct).map((e) => e.chemin.length));
  // Les pages d'un module qui n'ont pas (ou plus) d'entrée de menu allument l'entrée de leur écran principal : archives et modèles -> Projets.
  const chemin = sousEntree.find(([prefixe]) => estSousRoute(route, prefixe))?.[1];
  // `aussi` (L6) : un second début d'adresse qu'une entrée couvre (deux vues d'une même liste sous une seule ligne de menu). Une entrée exacte l'emporte toujours.
  // Une entrée qui couvre la page par son `aussi` (plus précis) l'emporte sur le préfixe du module : la fiche d'un bon allume « Bons de livraison », pas « Toutes ».
  const couverte = entrees.some((e) => e.aussi && estSousRoute(route, e.aussi));
  return entrees.map((e) => (direct(e) && e.chemin.length === plusLongue)
    || (!exacte && chemin === e.chemin)
    || Boolean(!exacte && ((!couverte && e.prefixe && route.startsWith(`${e.prefixe}/`)) || (e.aussi && estSousRoute(route, e.aussi)))));
}

const majuscule = (s) => (s ? s.charAt(0).toUpperCase() + s.slice(1) : s);

/** Le poste Accueil : la route de l'option `accueil` de la coque, avant toute autre règle (clé `liste:accueil`). */
// Titre : le libellé de l'entrée du menu qui porte exactement la route de l'accueil (chez un client : « Devis »…), sinon « Accueil ».
function posteAccueil(accueil, lienDe, entrees = []) {
  const entree = entrees.find((e) => e.chemin === accueil);
  const titre = String(entree?.libelle ?? '').trim() || 'Accueil';
  return { cle: cleDeListe('accueil'), type: 'accueil', titre, adresse: lienDe(accueil) };
}

/**
 * La clé, le type, le titre et l'adresse du poste d'une route, ou null pour une route vide (« Page introuvable »).
 *  ctx : { entrees: [{ chemin, prefixe?, libelle }], sousEntree, accueil, lienDe(route), nomDeModule?(segment) }.
 * L'Accueil passe avant tout ; sinon l'entrée que la surbrillance du menu allume (la première si plusieurs) ; sinon un nom connu ; sinon le nom du module ou le premier segment.
 * Un titre n'est jamais vide.
 */
export function posteDeRoute(route, { entrees = [], sousEntree = [], accueil = null, lienDe, nomDeModule = null } = {}) {
  if (typeof route !== 'string' || route === '') return null;
  if (accueil && route === accueil) return posteAccueil(accueil, lienDe, entrees);
  const chose = posteDeChose(route, lienDe);
  if (chose) return chose;
  const allumees = entreesAllumees(route, entrees, sousEntree);
  const i = allumees.indexOf(true);
  if (i >= 0) {
    const e = entrees[i];
    const partage = POSTES_PARTAGES[e.chemin];
    const type = partage ? partage.type : e.chemin;
    const titre = partage ? partage.titre : (String(e.libelle ?? '').trim() || majuscule(route.split('/')[0]));
    return { cle: cleDeListe(type), type, titre, adresse: lienDe(route) };
  }
  const fixe = POSTES_FIXES.find(([prefixe]) => estSousRoute(route, prefixe));
  if (fixe) return { cle: cleDeListe(fixe[1]), type: fixe[1], titre: fixe[2], adresse: lienDe(route) };
  const segment = route.split('/')[0];
  let nom = null;
  try { nom = typeof nomDeModule === 'function' ? nomDeModule(segment) : null; } catch { nom = null; }
  const titre = (typeof nom === 'string' && nom.trim()) ? nom.trim() : majuscule(segment);
  return { cle: cleDeListe(segment), type: segment, titre, adresse: lienDe(route) };
}

// Deux adresses sont-elles la même ? Le navigateur peut encoder l'adresse : on compare les deux côtés décodés (comme `adresseActuelle` de la coque).
const decoder = (x) => { try { return decodeURIComponent(x); } catch { return x; } }; // une adresse mal encodée (« % » seul) se lit telle quelle
const memeAdresse = (a, b) => decoder(a) === decoder(b);

/**
 * Une « demande de poste » (`{ poste: { cle, type, titre }, adresse }`, posée par un écran qui sait mieux que la route ce qu'est son poste : le clic sur une ligne) vise-t-elle cette route ?
 * Oui quand l'adresse de la demande est celle de la route reçue ; sinon l'écran a redirigé et la demande est abandonnée par l'appelant.
 */
export const demandeCorrespond = (demande, route, lienDe) => Boolean(demande?.poste && typeof demande.adresse === 'string' && memeAdresse(demande.adresse, lienDe(route)));

/**
 * Le poste qui portera cette route : EXACTEMENT la décision de `appliquerRoute`, sans effet sur le magasin (P6 : l'écran qui se monte veut savoir où ranger son état avant `activer`).
 * Dans l'ordre : route vide = le poste actif (ou null) ; une route qui n'est PAS une chose = la PAGE (`page: true`, clé de sa mémoire de page, jamais un onglet) ; la demande de poste si elle
 * correspond ; le poste qui porte déjà cette adresse ; sinon le poste de la chose.
 * Rend { cle, type, titre, adresse, titreProvisoire?, page? } ou null.
 */
export function posteVise(magasin, route, ctx, demande = null) {
  const { lienDe } = ctx;
  if (typeof route !== 'string' || route === '') {
    const a = magasin.actif();
    return a ? { cle: a.cle, type: a.type, titre: a.titre, adresse: a.adresse } : null;
  }
  const choseVisee = posteDeChose(route, lienDe);
  if (!choseVisee || !familleDeType(choseVisee.type)) { const p = posteDeRoute(route, ctx); return p ? { cle: p.cle, type: p.type, titre: p.titre, adresse: p.adresse, page: true } : null; }
  const adr = choseVisee.adresse; // une route de chose : l'adresse RÉ-ENCODÉE, celle qui est rangée dans le magasin
  if (demandeCorrespond(demande, route, lienDe) && familleDeType(demande.poste.type)) return { ...demande.poste, adresse: adr };
  const sousTrouve = magasin.trouverSousParAdresse(adr);
  const existant = magasin.trouverParAdresse(adr) ?? (sousTrouve ? magasin.trouver(sousTrouve.cle) : null);
  if (existant) return { cle: existant.cle, type: existant.type, titre: existant.titre, adresse: existant.adresse };
  return posteDeRoute(route, ctx);
}

/**
 * La règle de `activer(route)` (la coque l'appelle après chaque affichage d'écran). Décisions de Jérôme du 06/12/2026 : LE MENU = UNE PAGE, UNE BARRE PAR FAMILLE.
 *  (a) route vide : rien ne change ;
 *  (page) une route qui n'est PAS une chose (une entrée du menu, l'accueil, une page de module…) : AUCUN onglet créé ni remplacé, plus aucun onglet actif, la page est notée (`noterPage`) ;
 *         une demande de poste vers cette route qui porte `remplacer` FERME l'onglet à remplacer (« Nouvel article » disparaît quand on revient à la liste) ;
 *  (demande) une demande de poste (`ctx.demande`) qui correspond à une route de chose : ouvre ou retrouve CE poste (sa famille vient de son type) ;
 *  (b) un poste porte déjà cette adresse : il devient actif (bouton Retour) ;
 *  (e) une route de chose ouvre ou retrouve SON onglet (dans sa famille).
 * Un type d'onglet sans famille n'ouvre jamais d'onglet (`console.warn`, règle « page »). Un titre provisoire ne remplace jamais le vrai titre d'un poste qui existe déjà (M2).
 * Rend { action: 'rien' | 'active' | 'ouvert' | 'page', poste }.
 */
export function appliquerRoute(magasin, route, ctx) {
  const { lienDe, demande = null } = ctx;
  if (typeof route !== 'string' || route === '') return { action: 'rien', poste: magasin.actif() };
  const chose = posteDeChose(route, lienDe); // deux niveaux : la route dit aussi quel sous-onglet est actif
  const correspond = demandeCorrespond(demande, route, lienDe);
  const page = () => {
    if (correspond && demande.remplacer && magasin.trouver(demande.remplacer)) magasin.fermer(demande.remplacer);
    magasin.aucunActif();
    magasin.noterPage(route);
    return { action: 'page', poste: null };
  };
  if (!chose) return page();
  const familleChose = familleDeType(chose.type);
  if (!familleChose) { console.warn('onglets : type d’onglet sans famille, page simple'); return page(); }
  // Une demande dont le type n'a pas de famille, sur une route de chose connue : elle est ignorée, la règle ordinaire (b)/(e) s'applique.
  if (correspond && !familleDeType(demande.poste.type)) console.warn('onglets : demande d’un type sans famille ignorée');
  if (correspond && familleDeType(demande.poste.type)) {
    const { cle, type, titre } = demande.poste;
    const famille = familleDeType(type);
    const nouveau = { cle, type, titre, adresse: chose.adresse, famille };
    // « Créer la fiche » : l'onglet du nom lu (`demande.remplacer`) cède sa place À LA MÊME PLACE à l'onglet de la fiche créée, et ses sous-onglets (les factures ouvertes) sont repris.
    const ancien = demande.remplacer && demande.remplacer !== cle ? magasin.trouver(demande.remplacer) : null;
    const ouvert = ancien ? magasin.remplacerEnPlace(ancien.cle, nouveau) : magasin.ouvrir(nouveau);
    if (chose.cle === cle) {
      if (ancien?.sous?.length) reprendreSous(magasin, ancien, chose, route, lienDe);
      poserDeuxNiveaux(magasin, chose);
      return { action: 'ouvert', poste: magasin.trouver(cle) };
    }
    return { action: 'ouvert', poste: ouvert };
  }
  const existant = magasin.trouverParAdresse(chose.adresse) ?? magasin.trouverSousParAdresse(chose.adresse);
  if (existant) {
    magasin.activer(existant.cle);
    if (chose.cle === existant.cle) poserDeuxNiveaux(magasin, chose);
    return { action: 'active', poste: magasin.actif() };
  }
  const poste = { cle: chose.cle, type: chose.type, titre: chose.titre, adresse: chose.adresse, famille: familleChose };
  const deja = magasin.trouver(poste.cle);
  if (deja) poste.titre = deja.titre; // un onglet qui existe garde son titre (« ACME » reste « ACME » pour « acme »)
  magasin.ouvrir(poste);
  poserDeuxNiveaux(magasin, chose);
  return { action: 'ouvert', poste: magasin.trouver(poste.cle) };
}

/** Comme `appliquerRoute`, mais une erreur du magasin ne sort jamais : l'écran s'affiche et la navigation marche (le message est rendu, sans donnée personnelle). */
export function appliquerRouteSure(magasin, route, ctx) {
  try {
    return appliquerRoute(magasin, route, ctx);
  } catch (e) {
    return { action: 'erreur', poste: null, message: String(e?.message ?? e).slice(0, 200) };
  }
}

/**
 * Ce qu'un écran de module sait de SON onglet (P6) ou de SA PAGE, en logique pure : la coque lui passe ses gestes (rien d'autre n'est touché ici). Deux petites mémoires, SANS minuteur :
 *  - la « demande de poste » (un écran dit « ouvre CET onglet puis va à cette adresse ») : consommée par le PREMIER `activer` qui suit (`prendreDemande`), effacée par `effacer` ;
 *  - l'« état en attente » d'un ONGLET de chose (l'écran se monte AVANT `activer` : son poste n'existe pas encore) : rangé APRÈS `activer` par `rangerEtatEnAttente`, seulement si le poste actif est bien
 *    celui qu'il visait, sinon abandonné ; une seule entrée à la fois (la dernière).
 * Une PAGE (route qui n'est pas une chose : une liste du menu) range son état dans la MÉMOIRE DE PAGE du magasin, tout de suite (pas d'attente : la clé de page existe d'avance) ; les mêmes gestes
 * (`etat`, `garder`, `ouvrirOnglet`) lui sont donnés, `nommer`, `nommerSous` et `fermerSous` y sont sans effet (C5).
 *  dep : { magasin, contexte(demande) (le contexte de `appliquerRoute`), lien(route), naviguer(route), adresseActuelle(adresse), redessiner(), appliquer(route) (l'`activer`
 *  de la coque, utilisé quand `naviguer` ne change rien), avertir(message) }. Aucune erreur ne sort : l'écran marche sans onglet.
 */
export function creerPostesDeEcran({ magasin, contexte, lien, naviguer, adresseActuelle, redessiner, appliquer, avertir = () => {} }) {
  let demande = null; // { poste: { cle, type, titre }, adresse, remplacer? }
  let attente = null; // { cle, etat }
  const message = (e) => String(e?.message ?? e).slice(0, 200); // jamais de donnée personnelle dans les messages
  // `remplacerParCelui` : cet onglet est ouvert à la place de l'onglet de l'écran (« Créer la fiche » : l'onglet provisoire du nom lu devient celui de la fiche). Vers une PAGE : l'onglet de l'écran est fermé (B1).
  const ouvrirOnglet = (cleEcran) => ({ cle: c, type: t, titre, adresse, remplacerParCelui = false, remplacerHistorique = false } = {}) => {
    try {
      const cible = lien(adresse);
      demande = { poste: { cle: c, type: t, titre }, adresse: cible, ...(remplacerParCelui && cleEcran ? { remplacer: cleEcran } : {}) };
      const dejaLa = adresseActuelle(cible);
      // `remplacerHistorique` : l'ancienne adresse redirigerait encore (article rapproché) : son entrée d'historique est remplacée, « Retour » n'est pas piégé.
      if (remplacerHistorique) naviguer(adresse, { remplacer: true }); else naviguer(adresse);
      if (dejaLa && demande) { try { appliquer(decodeURIComponent(adresse)); } catch { appliquer(adresse); } } // naviguer n'a rien fait : la demande s'applique tout de suite
    } catch (e) { demande = null; avertir(`onglets : onglet non ouvert (${message(e)})`); naviguer(adresse); }
  };
  return {
    prendreDemande() { const d = demande; demande = null; return d; },
    effacer() { demande = null; attente = null; },
    rangerEtatEnAttente() {
      const a = attente;
      attente = null;
      if (!a) return;
      try { if (magasin.actif()?.cle === a.cle) magasin.garderEtat(a.cle, a.etat); } catch (e) { avertir(`onglets : état non gardé (${message(e)})`); }
    },
    posteDeEcran(route) {
      attente = null; // un nouvel affichage : l'attente d'un écran précédent n'a plus de sens
      try {
        const ctx = contexte(demande);
        const vise = posteVise(magasin, route, ctx, demande);
        if (!vise) return null;
        if (vise.page) {
          // Une PAGE : sa mémoire (filtres, tri, vue, défilement) vit sans onglet ; deux entrées du menu d'une même liste partagent la même clé (POSTES_PARTAGES).
          const { cle, type, titre } = vise;
          let etat = null;
          try { etat = magasin.lirePage(cle); } catch (e) { avertir(`onglets : mémoire de page illisible (${message(e)})`); }
          return {
            cle, type, titre, etat, page: true, cleSous: null,
            garder(nouvelEtat) { try { magasin.garderPage(cle, nouvelEtat); } catch (e) { avertir(`onglets : état non gardé (${message(e)})`); } },
            fermerSous() {}, nommerSous() {}, nommer() {},
            ouvrirOnglet: ouvrirOnglet(null),
            sousOuverts() { return []; },
          };
        }
        const chose = posteDeChose(route, ctx.lienDe);
        const { cle, type, titre: titreVise } = vise;
        const existant = magasin.trouver(cle);
        const etat = existant?.etat && Object.keys(existant.etat).length > 0 ? existant.etat : null; // `{}` n'est pas un état : jamais rendu
        return {
          cle, type, etat, titre: titreVise, // le titre déjà posé (« Fournisseur » tant que l'onglet n'a pas appris le vrai nom)
          garder(nouvelEtat) {
            try {
              if (magasin.trouver(cle)) magasin.garderEtat(cle, nouvelEtat); // l'existence se regarde ICI : pendant un alias, `activer` peut avoir créé le poste au milieu du montage
              else attente = { cle, etat: nouvelEtat };
            } catch (e) { avertir(`onglets : état non gardé (${message(e)})`); }
          },
          // Deux niveaux : la clé du sous-onglet que porte cette route (null = la fiche, ou un poste sans sous-onglets).
          cleSous: chose?.cle === cle ? (chose.sous?.cle ?? null) : null,
          // Ferme le sous-onglet que porte cette route (ou `cleSous`) : le rapprochement enregistré « disparaît » de l'onglet de l'article. Sans effet pour un poste sans sous-onglets ; ne touche ni à l'adresse ni à l'écran.
          fermerSous(cleSous = null) {
            try {
              const cs = cleSous ?? (chose?.cle === cle ? chose.sous?.cle : null);
              if (cs && magasin.trouver(cle)?.fiche) { magasin.fermerSous(cle, cs); redessiner(); }
            } catch (e) { avertir(`onglets : sous-onglet non fermé (${message(e)})`); }
          },
          nommerSous(titre) {
            try {
              const cs = chose?.cle === cle ? chose.sous?.cle : null;
              if (cs) { magasin.renommerSous(cle, cs, titre); redessiner(); }
            } catch (e) { avertir(`onglets : titre du sous-onglet non changé (${message(e)})`); }
          },
          ouvrirOnglet: ouvrirOnglet(cle),
          // Les sous-onglets ouverts dans CET onglet (copie : { cle, titre, adresse }) : l'écran « fournisseur sans fiche » en tire la facture d'où l'on vient.
          sousOuverts() { try { return (magasin.trouver(cle)?.sous ?? []).map((s) => ({ ...s })); } catch { return []; } },
          nommer(titre) {
            try { magasin.renommer(cle, titre); redessiner(); } catch (e) { avertir(`onglets : titre non changé (${message(e)})`); }
          },
        };
      } catch (e) { avertir(`onglets : contexte de l’écran indisponible (${message(e)})`); return null; }
    },
  };
}

/**
 * Où aller quand on ferme le poste actif ? Sans toucher au magasin. `postes` : les onglets de SA famille (dans l'ordre). Le voisin de gauche, sinon celui de droite ; plus aucun voisin :
 * la dernière page affichée (`dernierePage`), à défaut la page par défaut de la famille (`pageDefaut`), à défaut l'accueil de la coque.
 * Rend { adresse } (adresse complète d'un onglet), { route } (une page) ou { accueil: true } ; null si la clé n'est pas dans la liste.
 */
export function cibleDeFermeture(postes, cle, { dernierePage = null, pageDefaut = null } = {}) {
  const i = postes.findIndex((p) => p.cle === cle);
  if (i < 0) return null;
  const voisin = i > 0 ? postes[i - 1] : postes[i + 1];
  if (voisin) return { adresse: voisin.adresse };
  return cibleSansOnglet({ dernierePage, pageDefaut });
}

/** Où aller quand plus aucun onglet de la famille n'est ouvert (fermeture du dernier, « Tout fermer ») : la dernière page affichée, sinon la page par défaut de la famille, sinon l'accueil. */
export function cibleSansOnglet({ dernierePage = null, pageDefaut = null } = {}) {
  if (typeof dernierePage === 'string' && dernierePage !== '') return { route: dernierePage };
  if (typeof pageDefaut === 'string' && pageDefaut !== '') return { route: pageDefaut };
  return { accueil: true };
}

/**
 * Répartit les postes sur UNE ligne (Q7). `largeurs` : largeur de chaque poste ; `dispo` : largeur de la barre ; `largeurBouton` : largeur du bouton « ▾ N autres ».
 * Le poste actif est toujours visible (il prend la place du dernier visible, l'ordre du magasin ne change pas). Rien n'est caché tant que tout tient.
 * Rend { visibles: indices (ordre du magasin), caches: indices }.
 */
export function repartir(largeurs, indexActif, dispo, largeurBouton) {
  const n = largeurs.length;
  const tous = largeurs.map((_, i) => i);
  if (largeurs.reduce((a, b) => a + b, 0) <= dispo) return { visibles: tous, caches: [] };
  const place = Math.max(0, dispo - largeurBouton);
  let k = 0;
  let somme = 0;
  while (k < n && somme + largeurs[k] <= place) { somme += largeurs[k]; k += 1; }
  let visibles = tous.slice(0, k);
  const actif = indexActif >= 0 && indexActif < n ? indexActif : -1;
  if (actif >= k || (k === 0 && n > 0)) {
    const cible = actif >= 0 ? actif : 0;
    let m = Math.max(0, k - 1); // le poste actif prend la place du dernier visible
    const somme0 = (j) => largeurs.slice(0, j).reduce((a, b) => a + b, 0);
    while (m > 0 && somme0(m) + largeurs[cible] > place) m -= 1;
    visibles = [...tous.slice(0, Math.min(m, cible)), cible];
  }
  const vus = new Set(visibles);
  return { visibles, caches: tous.filter((i) => !vus.has(i)) };
}
