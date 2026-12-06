// Barre d'onglets de travail dans la coque (spec vues-listes-onglets, PR P5) : LOGIQUE PURE, sans écran.
// À partir d'une route, de la liste des entrées du menu, de l'accueil et du magasin des postes (js/os/postes.js), elle décide quel poste ouvrir, retrouver ou remplacer.
// « Poste » est le nom de code d'un onglet de travail ; à l'écran, le mot est « Onglets ». Ne pas confondre avec `js/os/onglets.js` (barre d'onglets d'un module).
// Rien n'est écrit nulle part : tout vit en mémoire, dans le magasin créé par la coque.
import { cleDeListe, cleDeChose, normaliserIdentifiant } from './postes.js';
import { saisieDeRoute, routeResultats, titreOnglet } from './recherche-logique.js';

// Deux entrées du menu qui sont deux raccourcis d'UNE MÊME liste partagent un poste (O6) : la vue change dans l'onglet.
export const POSTES_PARTAGES = Object.freeze({
  'achatsfactures/liste': Object.freeze({ type: 'factures', titre: 'Factures' }),
  'achatsfactures/liste/a-examiner': Object.freeze({ type: 'factures', titre: 'Factures' }),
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
// allument l'écran de leur chose parente, pas celui d'où l'on vient. Lu par `entreesAllumees` ; sans cette entrée dans le menu de l'espace (module absent), la règle ordinaire s'applique, rien ne casse.
// Ajouter un type de liste à deux niveaux = ajouter une ligne ici ; rien d'autre dans js/os/ ne parle de facture, de fournisseur, de chantier ni d'article.
export const POSTES_DE_CHOSE = Object.freeze([
  Object.freeze({
    segments: Object.freeze(['achatsfactures', 'fournisseur']), type: 'fournisseur', titreProvisoire: 'Fournisseur', rangs: Object.freeze([1, 2]), entreeMenu: 'achatsfournisseurs/liste',
    fiche: Object.freeze({ titre: 'Fiche fournisseur', icone: 'building-2' }), element: Object.freeze({ type: 'facture', titreProvisoire: 'Facture', icone: 'file-text' }),
  }),
  Object.freeze({
    segments: Object.freeze(['achatsfactures', 'fournisseur-sans-fiche']), type: 'fournisseur-sans-fiche', titreProvisoire: 'Fournisseur inconnu', rangs: Object.freeze([1, 2]), entreeMenu: 'achatsfournisseurs/liste',
    fiche: Object.freeze({ titre: 'Fiche fournisseur', icone: 'building-2' }), element: Object.freeze({ type: 'facture', titreProvisoire: 'Facture', icone: 'file-text' }),
    etiquette: 'fiche à créer', identifiantEstNom: true, sansNom: '_inconnu', titreSansNom: 'Fournisseur inconnu',
  }),
  // Un chantier : la fiche (budget, factures reliées, dépenses par mois) est montée par le module Chantiers, chaque facture ouverte par le module Factures (page Examiner), dans le MÊME onglet père.
  Object.freeze({
    segments: Object.freeze(['achatschantiers', 'chantier']), type: 'chantier', titreProvisoire: 'Chantier', rangs: Object.freeze([1]), entreeMenu: 'achatschantiers/liste',
    fiche: Object.freeze({ titre: 'Fiche chantier', icone: 'folder-kanban' }),
    element: Object.freeze({ type: 'facture', titreProvisoire: 'Facture', icone: 'file-text', segments: Object.freeze(['achatsfactures', 'chantier']), rangs: Object.freeze([2]) }),
  }),
  // Un rapprochement d'articles vers un article interne QUI N'EXISTE PAS ENCORE (« Nouvel article », étiquette « à créer ») : un seul sous-onglet fixe, « Rapprochement » ; à l'enregistrement, l'onglet est
  // remplacé par celui de l'article (`remplacerParCelui`). Quand l'article interne existe déjà, le rapprochement est un sous-onglet de SON onglet (élément `rapprochement` de la ligne `article`, plus bas).
  // Placée AVANT la ligne `article` : les deux partagent le début d'adresse `achatsarticles/rapprochement`, mais pas le nombre de segments (1 contre 2 après lui).
  Object.freeze({
    segments: Object.freeze(['achatsarticles', 'rapprochement']), type: 'article-a-creer', titreProvisoire: 'Nouvel article', rangs: Object.freeze([1]), entreeMenu: 'achatsarticles/liste',
    fiche: Object.freeze({ titre: 'Rapprochement', icone: 'link' }), etiquette: 'à créer',
  }),
  // Un article interne : la fiche (comparaison des fournisseurs) est montée par le module Articles ; un article lu (ligne d'un fournisseur) est monté par le module Articles aussi, chaque facture par le module Factures ;
  // un rapprochement vers CET article (ajout au groupe) est un sous-onglet monté par le module Articles (`achatsarticles/rapprochement/<article>/<jeton>`).
  Object.freeze({
    segments: Object.freeze(['achatsarticles', 'article']), type: 'article', titreProvisoire: 'Article', rangs: Object.freeze([1]), entreeMenu: 'achatsarticles/liste',
    fiche: Object.freeze({ titre: 'Fiche de l’article', icone: 'package' }),
    elements: Object.freeze([
      Object.freeze({ type: 'lu', titreProvisoire: 'Article lu', icone: 'file-search', segments: Object.freeze(['achatsarticles', 'lu']), rangs: Object.freeze([2]) }),
      Object.freeze({ type: 'facture', titreProvisoire: 'Facture', icone: 'file-text', segments: Object.freeze(['achatsfactures', 'article']), rangs: Object.freeze([2]) }),
      Object.freeze({ type: 'rapprochement', titreProvisoire: 'Rapprochement', icone: 'link', segments: Object.freeze(['achatsarticles', 'rapprochement']), rangs: Object.freeze([2]) }),
    ]),
  }),
]);

/**
 * Les « familles » d'adresses d'une chose parente : celle de la FICHE (`segments`, `rangs`) et, quand la ligne le dit (`element.segments`), celle des ÉLÉMENTS ouverts en sous-onglet, montés par un
 * AUTRE module que la fiche (un chantier : sa fiche sous `achatschantiers/chantier/<id>`, ses factures sous `achatsfactures/chantier/<id>/<facture>`). Les deux désignent le MÊME onglet père
 * (même clé). Une ligne sans `element.segments` n'a qu'une famille : le comportement d'avant, à l'identique.
 */
const elementsDe = (t) => t.elements ?? (t.element ? [t.element] : []);
function famillesDe(t) {
  // La famille de la FICHE porte l'élément « sans adresse propre » (le fournisseur : achatsfactures/fournisseur/<id>/<facture>) ; chaque élément à adresse propre ouvre sa famille.
  const familles = [{ segments: t.segments, rangs: t.rangs, element: elementsDe(t).find((e) => !e.segments) ?? null }];
  for (const e of elementsDe(t)) if (e.segments) familles.push({ segments: e.segments, rangs: e.rangs ?? [2], element: e });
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
      chose.sous = morceaux.length - n === 2 && fam.element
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
  if (!chose.sous) magasin.activerFiche(chose.cle);
  else if (!magasin.activerSous(chose.cle, chose.sous.cle)) magasin.ouvrirSous(chose.cle, chose.sous); // déjà ouvert : on garde son vrai titre
}

/** Reprend dans le poste `chose` (déjà rangé) les sous-onglets de `ancien` : même éléments, même titres, même ordre, adresses refaites pour la nouvelle chose parente. Aucun n'est actif à la fin (l'appelant active celui de la route). */
function reprendreSous(magasin, ancien, chose, route, lienDe) {
  const t = POSTES_DE_CHOSE.find((x) => x.type === chose.type);
  if (!t || elementsDe(t).length === 0 || !chose.fiche) return;
  magasin.poserFiche(chose.cle, { titre: chose.fiche.titre, adresse: chose.fiche.adresse, etiquette: chose.etiquette, icone: chose.fiche.icone });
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

/** L'entrée du menu que désigne une route de CHOSE (`entreeMenu` de sa ligne de POSTES_DE_CHOSE, fiche ou élément), ou null. Logique pure : même lecture d'adresse que `posteDeChose`. */
export function entreeMenuDeChose(route) {
  if (typeof route !== 'string' || route === '') return null;
  const morceaux = route.split('/');
  for (const t of POSTES_DE_CHOSE) {
    if (!t.entreeMenu) continue;
    const fam = famillesDe(t).find((f) => f.segments.every((m, i) => morceaux[i] === m) && f.rangs.includes(morceaux.length - f.segments.length) && !morceaux.slice(f.segments.length).some((m) => m === ''));
    if (fam) return t.entreeMenu;
  }
  return null;
}

/**
 * Quelles entrées du menu sont allumées pour cette route ? Une valeur vrai/faux par entrée, dans l'ordre. C'est LA règle de la surbrillance du menu ET du rattachement
 * d'un poste à une entrée (une seule copie, règle de cohérence entre écrans).
 *  entrees      : [{ chemin, prefixe? }] (les entrées cliquables du menu) ;
 *  sousEntree   : [[préfixe de route, chemin de l'entrée allumée à sa place]] (routes sans entrée de menu).
 */
export function entreesAllumees(route, entrees, sousEntree = []) {
  // Une chose ouverte dans son onglet (fournisseur, chantier, article, avec ses factures) allume l'écran de sa chose parente, si le menu de l'espace l'a ; sinon la règle ci-dessous, inchangée.
  const parente = entreeMenuDeChose(route);
  if (parente && entrees.some((e) => e.chemin === parente)) return entrees.map((e) => e.chemin === parente);
  // Une entrée dont le chemin est exactement la route l'emporte : le préfixe d'un module n'allume pas « Devis » sur devis/relances quand « Relances » est au menu.
  const direct = (e) => route === e.chemin || route.startsWith(`${e.chemin}/`);
  const exacte = entrees.some(direct);
  // Deux entrées imbriquées : seule la plus précise s'allume.
  const plusLongue = Math.max(0, ...entrees.filter(direct).map((e) => e.chemin.length));
  // Les pages d'un module qui n'ont pas (ou plus) d'entrée de menu allument l'entrée de leur écran principal : archives et modèles -> Projets.
  const chemin = sousEntree.find(([prefixe]) => estSousRoute(route, prefixe))?.[1];
  return entrees.map((e) => (direct(e) && e.chemin.length === plusLongue)
    || (!exacte && chemin === e.chemin)
    || Boolean(!exacte && e.prefixe && route.startsWith(`${e.prefixe}/`)));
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
 * Dans l'ordre : route vide = le poste actif (ou null) ; la demande de poste si elle correspond ; le poste qui porte déjà cette adresse ; sinon le poste de `posteDeRoute`.
 * Rend { cle, type, titre, adresse, titreProvisoire? } ou null.
 */
export function posteVise(magasin, route, ctx, demande = null) {
  const { lienDe } = ctx;
  if (typeof route !== 'string' || route === '') {
    const a = magasin.actif();
    return a ? { cle: a.cle, type: a.type, titre: a.titre, adresse: a.adresse } : null;
  }
  const choseVisee = posteDeChose(route, lienDe);
  const adr = choseVisee ? choseVisee.adresse : lienDe(route); // une route de chose : l'adresse RÉ-ENCODÉE, celle qui est rangée dans le magasin
  if (demandeCorrespond(demande, route, lienDe)) return { ...demande.poste, adresse: adr };
  const sousTrouve = choseVisee ? magasin.trouverSousParAdresse(adr) : null;
  const existant = magasin.trouverParAdresse(adr) ?? (sousTrouve ? magasin.trouver(sousTrouve.cle) : null);
  if (existant) return { cle: existant.cle, type: existant.type, titre: existant.titre, adresse: existant.adresse };
  return posteDeRoute(route, ctx);
}

/**
 * La règle de `activer(route)` (la coque l'appelle après chaque affichage d'écran). Dans l'ordre :
 *  (a) route vide : rien ne change (sauf si aucun poste n'existe : le poste Accueil s'ouvre, la barre n'est jamais vide) ;
 *  (demande) une demande de poste (`ctx.demande`) qui correspond à la route : ouvre ou retrouve CE poste (l'adresse rangée est toujours celle de la route reçue) ;
 *  (b) un poste porte déjà cette adresse : il devient actif (bouton Retour) ;
 *  (e) une route de chose (P6 : un fournisseur) ouvre ou retrouve SON onglet, sauf si l'onglet actif porte déjà cette clé (alors seuls l'adresse et le titre changent) ;
 *  (c) la navigation vient du menu (`depuisMenu`) : ouvre ou retrouve le poste de la route ;
 *  (d) sinon l'adresse s'ouvre DANS LE POSTE ACTIF (même place) ; sans poste actif, un poste est créé.
 * Un titre provisoire ne remplace jamais le vrai titre d'un poste qui existe déjà (M2). Rend { action: 'rien' | 'active' | 'ouvert' | 'remplace', poste }.
 */
export function appliquerRoute(magasin, route, ctx) {
  const { accueil = null, lienDe, depuisMenu = false, demande = null } = ctx;
  if (typeof route !== 'string' || route === '') {
    if (accueil && magasin.liste().length === 0) return { action: 'ouvert', poste: magasin.ouvrir(posteAccueil(accueil, lienDe, ctx.entrees)) };
    return { action: 'rien', poste: magasin.actif() };
  }
  const chose = posteDeChose(route, lienDe); // deux niveaux : la route dit aussi quel sous-onglet est actif
  if (demandeCorrespond(demande, route, lienDe)) {
    const { cle, type, titre } = demande.poste;
    const nouveau = { cle, type, titre, adresse: chose ? chose.adresse : lienDe(route) };
    // « Créer la fiche » : l'onglet du nom lu (`demande.remplacer`) cède sa place À LA MÊME PLACE à l'onglet de la fiche créée, et ses sous-onglets (les factures ouvertes) sont repris.
    const ancien = demande.remplacer && demande.remplacer !== cle ? magasin.trouver(demande.remplacer) : null;
    const ouvert = ancien ? magasin.remplacerEnPlace(ancien.cle, nouveau) : magasin.ouvrir(nouveau);
    if (chose?.cle === cle) {
      if (ancien?.sous?.length) reprendreSous(magasin, ancien, chose, route, lienDe);
      poserDeuxNiveaux(magasin, chose);
      return { action: 'ouvert', poste: magasin.trouver(cle) };
    }
    return { action: 'ouvert', poste: ouvert };
  }
  const adr = chose ? chose.adresse : lienDe(route); // route de chose : adresse ré-encodée (voir posteDeChose)
  const existant = magasin.trouverParAdresse(adr) ?? (chose ? magasin.trouverSousParAdresse(adr) : null);
  if (existant) {
    magasin.activer(existant.cle);
    if (chose?.cle === existant.cle) poserDeuxNiveaux(magasin, chose);
    return { action: 'active', poste: magasin.actif() };
  }
  const decrit = posteDeRoute(route, ctx);
  const { titreProvisoire = false } = decrit;
  const estChose = decrit.chose === true;
  const poste = { cle: decrit.cle, type: decrit.type, titre: decrit.titre, adresse: decrit.adresse };
  if (titreProvisoire || estChose) { const deja = magasin.trouver(poste.cle); if (deja) poste.titre = deja.titre; } // un onglet qui existe garde son titre (« ACME » reste « ACME » pour « acme »)
  const fin = (action, rendu) => { if (estChose) { poserDeuxNiveaux(magasin, decrit); return { action, poste: magasin.trouver(poste.cle) }; } return { action, poste: rendu }; };
  if (estChose && magasin.actif()?.cle !== poste.cle) return fin('ouvert', magasin.ouvrir(poste));
  if (depuisMenu || !magasin.actif()) return fin('ouvert', magasin.ouvrir(poste));
  return fin('remplace', magasin.remplacerActif(poste));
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
 * Ce qu'un écran de module sait de SON onglet (P6), en logique pure : la coque lui passe ses gestes (rien d'autre n'est touché ici). Deux petites mémoires, SANS minuteur :
 *  - la « demande de poste » (un écran dit « ouvre CET onglet puis va à cette adresse ») : consommée par le PREMIER `activer` qui suit (`prendreDemande`), effacée par `effacer` ;
 *  - l'« état en attente » (l'écran se monte AVANT `activer` : son poste n'existe pas encore) : rangé APRÈS `activer` par `rangerEtatEnAttente`, seulement si le poste actif est bien
 *    celui qu'il visait, sinon abandonné ; une seule entrée à la fois (la dernière).
 *  dep : { magasin, contexte(vientDuMenu, demande) (le contexte de `appliquerRoute`), lien(route), naviguer(route), adresseActuelle(adresse), redessiner(), appliquer(route) (l'`activer`
 *  de la coque, utilisé quand `naviguer` ne change rien), avertir(message) }. Aucune erreur ne sort : l'écran marche sans onglet.
 */
export function creerPostesDeEcran({ magasin, contexte, lien, naviguer, adresseActuelle, redessiner, appliquer, avertir = () => {} }) {
  let demande = null; // { poste: { cle, type, titre }, adresse }
  let attente = null; // { cle, etat }
  const message = (e) => String(e?.message ?? e).slice(0, 200); // jamais de donnée personnelle dans les messages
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
        const ctx = contexte(false, demande);
        const vise = posteVise(magasin, route, ctx, demande);
        if (!vise) return null;
        const chose = typeof route === 'string' && route !== '' ? posteDeChose(route, ctx.lienDe) : null;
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
          // `remplacerParCelui` : cet onglet est ouvert à la place de l'onglet de l'écran (« Créer la fiche » : l'onglet provisoire du nom lu devient celui de la fiche).
          ouvrirOnglet({ cle: c, type: t, titre, adresse, remplacerParCelui = false } = {}) {
            try {
              const cible = lien(adresse);
              demande = { poste: { cle: c, type: t, titre }, adresse: cible, ...(remplacerParCelui ? { remplacer: cle } : {}) };
              const dejaLa = adresseActuelle(cible);
              naviguer(adresse);
              if (dejaLa && demande) { try { appliquer(decodeURIComponent(adresse)); } catch { appliquer(adresse); } } // naviguer n'a rien fait : la demande s'applique tout de suite
            } catch (e) { demande = null; avertir(`onglets : onglet non ouvert (${message(e)})`); naviguer(adresse); }
          },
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

/** Le poste Accueil porte-t-il une croix ? Non quand il est le seul poste (la barre n'est jamais vide). */
export function croixVisible(postes, poste) {
  return !(postes.length === 1 && poste.cle === cleDeListe('accueil'));
}

/**
 * Où aller quand on ferme le poste actif ? Sans toucher au magasin : le voisin de gauche, sinon celui de droite, sinon l'accueil.
 * Rend { adresse } (une adresse complète d'un poste), { accueil: true } (retour à l'accueil de la coque) ou null (rien à ouvrir : plus de poste ni d'accueil).
 */
export function cibleDeFermeture(postes, cle, accueil) {
  const i = postes.findIndex((p) => p.cle === cle);
  if (i < 0) return null;
  const voisin = i > 0 ? postes[i - 1] : postes[i + 1];
  if (voisin) return { adresse: voisin.adresse };
  return accueil ? { accueil: true } : null;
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
