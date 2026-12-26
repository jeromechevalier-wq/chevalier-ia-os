// La case commune « fiche » : sa LOGIQUE PURE (sortie de la Trésorerie, 26/12/2026). Aucun import de réseau, aucune horloge, aucun écran : ranger les réponses de la porte `choix_avec_qui`,
// dire quand montrer « + Créer », quel type proposer. La règle métier est dans la base : ici on présente et on contrôle la FORME de ce que la personne tape.
import { TEXTES_CASE } from './textes.js';

/** Nom sans casse ni accents : deux lignes dont le nom est « le même » se regroupent (l'écran n'écrit le nom que sur la première ligne visible du groupe). */
export const cleNom = (nom) => String(nom ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '').trim().toLowerCase().replace(/\s+/g, ' ');

/**
 * D2c (19/12/2026) : les CINQ types de fiche, écrits UNE fois ici (le code est celui de la base et du serveur ; le nom est ce qu'on lit à l'écran). Une fiche n'a qu'un type, choisi à la création ;
 * le genre (personne / organisation) n'est jamais montré ni envoyé : le serveur le déduit du type. Il n'y a pas de « Autre ».
 */
export const NOM_DU_TYPE = Object.freeze({
  client_particulier: 'Client particulier', client_entreprise: 'Client entreprise', fournisseur: 'Fournisseur', salarie: 'Salarié', organisme: 'Organisme',
});
/** Même mot au pluriel, pour « 3 organismes » (le seul endroit où le nom d'un type se met au pluriel). */
const PLURIEL_DU_TYPE = Object.freeze({
  client_particulier: 'clients particuliers', client_entreprise: 'clients entreprise', fournisseur: 'fournisseurs', salarie: 'salariés', organisme: 'organismes',
});
/** L'ordre des cinq types dans « + Créer » (décision 71) et dans le filtre « Je cherche un : » (décision 72, « Tous » en premier). */
export const TYPES_A_LA_CREATION = Object.freeze(['client_particulier', 'client_entreprise', 'fournisseur', 'salarie', 'organisme']);
export const TYPES_DU_FILTRE = Object.freeze(['fournisseur', 'organisme', 'client_particulier', 'client_entreprise', 'salarie']);
export const TYPES_FICHE = TYPES_A_LA_CREATION;
/** Un nom de fiche : 200 caractères au plus (comme la saisie d'une société). */
export const NOM_MAX = 200;
const typeConnu = (code) => typeof code === 'string' && Object.hasOwn(NOM_DU_TYPE, code);

/** « 3 organismes » / « 1 organisme » : le décompte dit sous la liste quand un filtre est actif. */
export const compteDuType = (code, n) => `${n} ${n === 1 ? NOM_DU_TYPE[code].toLowerCase() : PLURIEL_DU_TYPE[code]}`;

/** Les mots d'une fenêtre selon son sens : « sortie » (décaissement) = Bénéficiaire ; « entree » (encaissement) = Payeur. */
export const libelleAvecQui = (sens) => (sens === 'entree' ? T.payeur : T.beneficiaire);

const tableau = (x) => (Array.isArray(x) ? x : []);
/** Le type d'une ligne (le serveur le rend déjà : { id, nom, couleur, code } ou null) ; un code inconnu n'est pas un type. */
const typeDeLigne = (t) => (t && typeConnu(t.code) ? { code: t.code, nom: NOM_DU_TYPE[t.code], couleur: typeof t.couleur === 'string' ? t.couleur : null } : null);
const etiquettesDe = (liste) => tableau(liste).filter((e) => e && typeof e.id === 'string' && typeof e.nom === 'string').map((e) => ({ id: e.id, nom: e.nom, couleur: typeof e.couleur === 'string' ? e.couleur : null, code: typeof e.code === 'string' ? e.code : null }));

/** L'infobulle d'une ligne : « Rattachée à <organisation> » pour une personne d'une organisation, le type sinon (le genre n'est jamais dit : il se déduit du type). */
function survolDeFiche(type, organisation, T = TEXTES_CASE) {
  if (typeof organisation?.nom === 'string' && organisation.nom) return T.survolRattachee(organisation.nom);
  return type ? type.nom : '';
}

/**
 * La réponse de `choix_avec_qui` rangée pour l'écran, en UNE SEULE liste (D2c : plus de groupes « Fournisseurs » / « Fiches ») :
 *  - `lignes` : les fournisseurs des Achats (qui sont des fournisseurs : leur pastille est « Fournisseur »), les personnes et les organisations, triés par nom simplifié, puis genre, puis identifiant ;
 *  - `plus` : vrai quand le serveur a coupé une des listes (30 par liste) : l'écran dit « Tape pour affiner » ;
 *  - `etiquettes` : les étiquettes de l'espace (les cinq types, pour retrouver l'identifiant du type choisi dans « + Créer »).
 * Chaque ligne a une `cle` unique (genre + identifiant) et UN `type` ({ code, nom, couleur } ou null : « – ⓘ » à l'écran). Une réponse illisible rend une liste vide (jamais d'exception).
 */
export function rangerChoix(reponse, { textes: T = TEXTES_CASE, avecFournisseurs = true } = {}) {
  const r = reponse && typeof reponse === 'object' ? reponse : {};
  const etiquettes = etiquettesDe(r.etiquettes);
  const typeFournisseur = etiquettes.find((e) => e.code === 'fournisseur');
  const fournisseurs = tableau(avecFournisseurs ? r.fournisseurs : []).filter((f) => f && typeof f.id === 'string' && typeof f.nom === 'string')
    .map((f) => ({ cle: `fournisseur:${f.id}`, genre: 'fournisseur', id: f.id, nom: f.nom, type: typeDeLigne({ code: 'fournisseur', couleur: typeFournisseur?.couleur }), survol: T.survolFournisseur }));
  const organisations = tableau(r.organisations).filter((o) => o && typeof o.id === 'string' && typeof o.nom === 'string')
    .map((o) => ({ cle: `organisation:${o.id}`, genre: 'organisation', id: o.id, nom: o.nom, type: typeDeLigne(o.type), survol: survolDeFiche(typeDeLigne(o.type), null, T) }));
  const personnes = tableau(r.personnes).filter((p) => p && typeof p.id === 'string' && typeof p.nom === 'string')
    .map((p) => ({ cle: `personne:${p.id}`, genre: 'personne', id: p.id, nom: p.nom, type: typeDeLigne(p.type), survol: survolDeFiche(typeDeLigne(p.type), p.organisation, T) }));
  const lignes = [...fournisseurs, ...organisations, ...personnes].sort((a, b) => (cleNom(a.nom) < cleNom(b.nom) ? -1 : cleNom(a.nom) > cleNom(b.nom) ? 1 : a.genre.localeCompare(b.genre) || a.id.localeCompare(b.id)));
  const plus = r.plus && typeof r.plus === 'object' ? r.plus : {};
  return { lignes, plus: (avecFournisseurs && plus.fournisseurs === true) || plus.organisations === true || plus.personnes === true, etiquettes };
}

/** Une fiche relue (`lire_fiche`, après un doublon de nom) rangée comme une ligne de la liste ; null si elle est illisible ou archivée (on ne choisit pas une fiche archivée : le serveur la refuserait). */
export function ligneDeFiche(fiche, { textes: T = TEXTES_CASE } = {}) {
  if (!fiche || typeof fiche.id !== 'string' || typeof fiche.nom !== 'string' || !['personne', 'organisation'].includes(fiche.genre) || fiche.archivee === true) return null;
  return { cle: `${fiche.genre}:${fiche.id}`, genre: fiche.genre, id: fiche.id, nom: fiche.nom, type: typeDeLigne(fiche.type), survol: survolDeFiche(typeDeLigne(fiche.type), fiche.organisation, T) };
}

/** La couleur d'une pastille : un hexadécimal de la palette, sinon aucune (la pastille prend alors la couleur neutre). */
export const couleurSure = (c) => (typeof c === 'string' && /^#[0-9a-fA-F]{6}$/.test(c) ? c : null);

/** Toutes les lignes proposées, dans l'ordre d'affichage : sert à la navigation au clavier. */
export const lignesProposees = (rangees) => rangees.lignes;

/**
 * « + Créer « <saisie> » » : visible dès qu'un texte non vide est tapé ET qu'aucune ligne proposée ne porte exactement ce nom (comparaison simplifiée : simple confort d'affichage ; la base seule décide
 * d'un doublon de nom, dans les DEUX tables).
 */
export function ligneCreerVisible(texte, rangees) {
  const t = String(texte ?? '').trim();
  if (t === '') return false;
  const cle = cleNom(t);
  return !lignesProposees(rangees).some((l) => cleNom(l.nom) === cle);
}

/** Le mot « tape pour affiner » à dire sous la liste, ou null quand rien n'a été coupé. */
export function texteAffiner(rangees, T = TEXTES_CASE) {
  return rangees.plus ? T.tapePourAffiner : null;
}

/**
 * Sous la liste, quand un filtre de type est actif : « 3 organismes. Taper un nom affine ensuite dans cette liste. Un clic sur « Tous » remet tout. » (le décompte seulement si la liste est entière) ;
 * liste vide : « Aucun résultat pour « Organisme ». Tape un nom pour créer une fiche de ce type. ». Null sans filtre.
 */
export function phraseDuFiltre(filtre, rangees, T = TEXTES_CASE) {
  if (!typeConnu(filtre)) return null;
  if (rangees.lignes.length === 0) return T.aucunResultat(NOM_DU_TYPE[filtre]);
  return rangees.plus ? T.aideFiltre : `${compteDuType(filtre, rangees.lignes.length)}. ${T.aideFiltre}`;
}

/** Le type proposé dans « + Créer » : celui du filtre actif, sinon aucun (jamais de type préchoisi sans filtre : décision 70). */
export const typeParDefaut = (filtre) => (typeConnu(filtre) ? filtre : null);
/** L'identifiant de l'étiquette d'un type (parmi celles de l'espace), ou '' si l'espace ne l'a pas. */
export const etiquetteDuType = (etiquettes, code) => tableau(etiquettes).find((e) => e.code === code)?.id ?? '';

/** Le bloc « + Créer » est complet : un nom (1 à 200 caractères) et UN type connu (dont l'espace a l'étiquette). Tant que le type n'est pas choisi, « Enregistrer » reste éteint. */
export function creationComplete(c) {
  if (!c) return false;
  const nom = String(c.nom ?? '').trim();
  return nom !== '' && nom.length <= NOM_MAX && typeConnu(c.type) && typeof c.etiquetteId === 'string' && c.etiquetteId !== '';
}
