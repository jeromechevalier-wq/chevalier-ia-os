// Barre d'onglets de travail dans la coque (spec vues-listes-onglets, PR P5) : LOGIQUE PURE, sans écran.
// À partir d'une route, de la liste des entrées du menu, de l'accueil et du magasin des postes (js/os/postes.js), elle décide quel poste ouvrir, retrouver ou remplacer.
// « Poste » est le nom de code d'un onglet de travail ; à l'écran, le mot est « Onglets ». Ne pas confondre avec `js/os/onglets.js` (barre d'onglets d'un module).
// Rien n'est écrit nulle part : tout vit en mémoire, dans le magasin créé par la coque.
import { cleDeListe } from './postes.js';

// Deux entrées du menu qui sont deux raccourcis d'UNE MÊME liste partagent un poste (O6) : la vue change dans l'onglet.
export const POSTES_PARTAGES = Object.freeze({
  'achatsfactures/liste': Object.freeze({ type: 'factures', titre: 'Factures' }),
  'achatsfactures/liste/a-examiner': Object.freeze({ type: 'factures', titre: 'Factures' }),
});

// Routes sans entrée de menu qui ont un nom connu : [début de route, type, titre].
export const POSTES_FIXES = Object.freeze([
  ['reglages', 'reglages', 'Réglages'],
  ['journal', 'journal', 'Journal'],
  ['crm/journal', 'journal', 'Journal'],
]);

const estSousRoute = (route, prefixe) => route === prefixe || route.startsWith(`${prefixe}/`);

/**
 * Quelles entrées du menu sont allumées pour cette route ? Une valeur vrai/faux par entrée, dans l'ordre. C'est LA règle de la surbrillance du menu ET du rattachement
 * d'un poste à une entrée (une seule copie, règle de cohérence entre écrans).
 *  entrees      : [{ chemin, prefixe? }] (les entrées cliquables du menu) ;
 *  sousEntree   : [[préfixe de route, chemin de l'entrée allumée à sa place]] (routes sans entrée de menu).
 */
export function entreesAllumees(route, entrees, sousEntree = []) {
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

/**
 * La règle de `activer(route)` (la coque l'appelle après chaque affichage d'écran). Dans l'ordre :
 *  (a) route vide : rien ne change (sauf si aucun poste n'existe : le poste Accueil s'ouvre, la barre n'est jamais vide) ;
 *  (b) un poste porte déjà cette adresse : il devient actif (bouton Retour) ;
 *  (c) la navigation vient du menu (`depuisMenu`) : ouvre ou retrouve le poste de la route ;
 *  (d) sinon l'adresse s'ouvre DANS LE POSTE ACTIF (même place) ; sans poste actif, un poste est créé.
 * Rend { action: 'rien' | 'active' | 'ouvert' | 'remplace', poste }.
 */
export function appliquerRoute(magasin, route, ctx) {
  const { accueil = null, lienDe, depuisMenu = false } = ctx;
  if (typeof route !== 'string' || route === '') {
    if (accueil && magasin.liste().length === 0) return { action: 'ouvert', poste: magasin.ouvrir(posteAccueil(accueil, lienDe, ctx.entrees)) };
    return { action: 'rien', poste: magasin.actif() };
  }
  const existant = magasin.trouverParAdresse(lienDe(route));
  if (existant) { magasin.activer(existant.cle); return { action: 'active', poste: magasin.actif() }; }
  const poste = posteDeRoute(route, ctx);
  if (depuisMenu || !magasin.actif()) return { action: 'ouvert', poste: magasin.ouvrir(poste) };
  return { action: 'remplace', poste: magasin.remplacerActif(poste) };
}

/** Comme `appliquerRoute`, mais une erreur du magasin ne sort jamais : l'écran s'affiche et la navigation marche (le message est rendu, sans donnée personnelle). */
export function appliquerRouteSure(magasin, route, ctx) {
  try {
    return appliquerRoute(magasin, route, ctx);
  } catch (e) {
    return { action: 'erreur', poste: null, message: String(e?.message ?? e).slice(0, 200) };
  }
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
