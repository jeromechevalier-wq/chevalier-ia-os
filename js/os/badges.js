// Pastilles « à valider » des modules (22/10/2026) : un petit magasin de nombres, un par module. La coque y écrit ce que l'écoute du module annonce ;
// le menu et la barre d'onglets le lisent. Aucun module n'est nommé ici : le registre (js/os/registre.js, champ `badge`) dit qui a une pastille.
const valeurs = new Map();
const abonnes = new Set();

/** Nombre actuel d'un module (0 s'il n'a rien annoncé). */
export const badgeDe = (idModule) => valeurs.get(idModule) ?? 0;

/** Un nombre entier positif ou 0 ; tout le reste (texte, négatif, NaN) vaut 0. */
export const nombreValide = (n) => (Number.isFinite(n) && n > 0 ? Math.floor(n) : 0);

export function definirBadge(idModule, nombre) {
  const n = nombreValide(nombre);
  if (badgeDe(idModule) === n) return;
  if (n === 0) valeurs.delete(idModule); else valeurs.set(idModule, n);
  for (const f of [...abonnes]) { try { f(idModule, n); } catch (e) { console.warn(e); } }
}

/** Remet tous les nombres à 0 (déconnexion, changement d'espace). */
export function reinitialiserBadges() {
  for (const id of [...valeurs.keys()]) definirBadge(id, 0);
}

/** Appelle `rappel(idModule, nombre)` à chaque changement. Renvoie la fonction qui arrête. */
export function surBadge(rappel) {
  abonnes.add(rappel);
  return () => abonnes.delete(rappel);
}

/** Texte de la pastille : 1 à 9, puis « 9+ ». */
export const texteBadge = (n) => (n > 9 ? '9+' : String(n));

/** Phrase pour les lecteurs d'écran : « 3 à valider ». */
export const phraseBadge = (n, texte) => `${n} ${texte}`;

// ---------------------------------------------------------------- compteurs du menu par métiers (A21, 30/11/2026)
// Une entrée du menu « Achats » rangé par métiers (registre.js, GROUPES_MENU achats, `rubriques`) peut porter un compteur : { cle, couleur }. Contrairement à la pastille
// « à valider », un compteur a TROIS états : inconnu (null : pendant la lecture ou après une erreur, rien n'est montré, jamais un faux 0), 0 (coche verte ✓), n > 0 (le nombre).
// La coque lit chaque compteur une fois après le premier affichage du menu (API du module : `lireCompteurMenu(cle)`) ; un écran qui vient de lire ses données
// (ou qui change le nombre par un geste) l'annonce ici avec `annoncerCompteur`, sans nouvelle lecture.
const compteurs = new Map();
const abonnesCompteurs = new Set();

/** Nombre entier >= 0, ou null (inconnu). Tout ce qui n'est pas un entier >= 0 est inconnu. */
export const compteurValide = (n) => (Number.isInteger(n) && n >= 0 ? n : null);

/** Valeur actuelle d'un compteur : un entier >= 0, ou null s'il est inconnu. */
export const compteurDe = (cle) => (compteurs.has(cle) ? compteurs.get(cle) : null);

/** Annonce la valeur d'un compteur (null = inconnu). Les abonnés (le menu) sont prévenus seulement si elle change. */
export function annoncerCompteur(cle, nombre) {
  const n = compteurValide(nombre);
  if (compteurDe(cle) === n) return;
  if (n === null) compteurs.delete(cle); else compteurs.set(cle, n);
  for (const f of [...abonnesCompteurs]) { try { f(cle, n); } catch (e) { console.warn(e); } }
}

/** Appelle `rappel(cle, nombre)` à chaque changement d'un compteur. Renvoie la fonction qui arrête. */
export function surCompteur(rappel) {
  abonnesCompteurs.add(rappel);
  return () => abonnesCompteurs.delete(rappel);
}

/** Texte du compteur : le nombre entier (le dessin validé montre « 53 », « 97 » : pas de « 9+ »), « ✓ » à 0, rien s'il est inconnu. */
/** Texte visible d'un compteur : rien (inconnu), « ✓ » (0) ou le nombre, avec les mots du dessin validé (« IA 94 », « 3 nouvelles » ; `avant`, `apres` et `apresUn` au singulier). */
export const texteCompteur = (n, { avant = '', apres = '', apresUn = apres } = {}) => {
  if (n === null) return '';
  if (n === 0) return '✓';
  return [avant, String(n), n === 1 ? apresUn : apres].filter(Boolean).join(' ');
};

/** Délai d'une lecture de compteur du menu : au-delà, le compteur reste inconnu (rien n'est montré). */
export const DELAI_COMPTEUR_MENU = 10000;

/** `lire()` (promesse), ou null au bout de `ms` millisecondes. */
export async function avecDelai(lire, ms) {
  let minuteur;
  const trop = new Promise((r) => { minuteur = setTimeout(() => r(null), ms); });
  try { return await Promise.race([lire(), trop]); } finally { clearTimeout(minuteur); }
}
