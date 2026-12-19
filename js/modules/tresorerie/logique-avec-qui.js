// Module Trésorerie, D2b (19/12/2026) : la LOGIQUE PURE de la case « avec qui » (Bénéficiaire d'un décaissement, Payeur d'un encaissement) et du bloc « + Créer ». Aucun import de réseau, aucune horloge,
// aucun écran : on y décide seulement comment ranger les réponses de la porte `choix_avec_qui` (fournisseurs des Achats, puis fiches du base des fiches : personnes et organisations mélangées),
// quand montrer « + Créer », quelle étiquette proposer, si « Enregistrer » est prêt et ce qu'on envoie. La règle métier (sens, une seule personne en face, montant, fiche archivée, doublon de
// nom) est dans la base : ici on ne fait que présenter et contrôler la FORME de ce que la personne tape.
import { cleNom } from './logique.js';
import { TEXTES_AJOUT as T } from './logique-fenetres.js';

/** L'étiquette proposée à la création d'une fiche, par SENS (le code, jamais le nom affiché) : « Tiers » pour un décaissement, « Client » pour un encaissement. */
export const ETIQUETTE_PROPOSEE = Object.freeze({ sortie: 'tiers', entree: 'client' });
/** Pastilles d'étiquette montrées par fiche : deux au plus, puis « +N ». */
export const PASTILLES_MAX = 2;
/** Un nom de fiche : 200 caractères au plus (comme la saisie d'une société). */
export const NOM_MAX = 200;
/** Les deux genres d'une nouvelle fiche ; l'organisation est proposée d'abord. */
export const TYPES_FICHE = Object.freeze(['organisation', 'personne']);

/** Les mots d'une fenêtre selon son sens : « sortie » (décaissement) = Bénéficiaire ; « entree » (encaissement) = Payeur. */
export const libelleAvecQui = (sens) => (sens === 'entree' ? T.payeur : T.beneficiaire);

const tableau = (x) => (Array.isArray(x) ? x : []);
const etiquettesDe = (liste) => tableau(liste).filter((e) => e && typeof e.id === 'string' && typeof e.nom === 'string').map((e) => ({ id: e.id, nom: e.nom, couleur: typeof e.couleur === 'string' ? e.couleur : null, code: typeof e.code === 'string' ? e.code : null }));

/** « Personne de <organisation> » pour une personne rattachée à une organisation ; sinon le genre seul (deux fiches de même nom se distinguent à la pastille et au survol). */
function survolDeFiche(genre, organisation) {
  if (genre === 'organisation') return T.survolOrganisation;
  return typeof organisation?.nom === 'string' && organisation.nom ? T.survolPersonneDe(organisation.nom) : T.survolPersonne;
}

/**
 * La réponse de `choix_avec_qui` rangée pour l'écran :
 *  - `fournisseurs` : les fournisseurs des Achats (ordre du serveur : nom simplifié) ;
 *  - `fiches` : personnes ET organisations mélangées, triées par nom simplifié, puis genre, puis identifiant (un seul groupe, décision 7 du brief) ;
 *  - `plus` : { fournisseurs, fiches } vrai quand le serveur a coupé la liste (30 par groupe) : l'écran dit « Tape pour affiner » ;
 *  - `etiquettes` : les étiquettes de l'espace (pour le bloc « + Créer »).
 * Chaque ligne a une `cle` unique (genre + identifiant). Une réponse illisible rend des listes vides (jamais d'exception).
 */
export function rangerChoix(reponse) {
  const r = reponse && typeof reponse === 'object' ? reponse : {};
  const fournisseurs = tableau(r.fournisseurs).filter((f) => f && typeof f.id === 'string' && typeof f.nom === 'string')
    .map((f) => ({ cle: `fournisseur:${f.id}`, genre: 'fournisseur', id: f.id, nom: f.nom, etiquettes: [], survol: T.survolFournisseur }));
  const organisations = tableau(r.organisations).filter((o) => o && typeof o.id === 'string' && typeof o.nom === 'string')
    .map((o) => ({ cle: `organisation:${o.id}`, genre: 'organisation', id: o.id, nom: o.nom, etiquettes: etiquettesDe(o.etiquettes), survol: survolDeFiche('organisation', null) }));
  const personnes = tableau(r.personnes).filter((p) => p && typeof p.id === 'string' && typeof p.nom === 'string')
    .map((p) => ({ cle: `personne:${p.id}`, genre: 'personne', id: p.id, nom: p.nom, etiquettes: etiquettesDe(p.etiquettes), survol: survolDeFiche('personne', p.organisation) }));
  const fiches = [...organisations, ...personnes].sort((a, b) => (cleNom(a.nom) < cleNom(b.nom) ? -1 : cleNom(a.nom) > cleNom(b.nom) ? 1 : a.genre.localeCompare(b.genre) || a.id.localeCompare(b.id)));
  const plus = r.plus && typeof r.plus === 'object' ? r.plus : {};
  return { fournisseurs, fiches, plus: { fournisseurs: plus.fournisseurs === true, fiches: plus.organisations === true || plus.personnes === true }, etiquettes: etiquettesDe(r.etiquettes) };
}

/** Une fiche relue (`lire_fiche`, après un doublon de nom) rangée comme une ligne de la liste ; null si elle est illisible ou archivée (on ne choisit pas une fiche archivée : le serveur la refuserait). */
export function ligneDeFiche(fiche) {
  if (!fiche || typeof fiche.id !== 'string' || typeof fiche.nom !== 'string' || !['personne', 'organisation'].includes(fiche.genre) || fiche.archivee === true) return null;
  return { cle: `${fiche.genre}:${fiche.id}`, genre: fiche.genre, id: fiche.id, nom: fiche.nom, etiquettes: etiquettesDe(fiche.etiquettes), survol: survolDeFiche(fiche.genre, fiche.organisation) };
}

/** La couleur d'une pastille : un hexadécimal de la palette, sinon aucune (la pastille prend alors la couleur neutre). */
export const couleurSure = (c) => (typeof c === 'string' && /^#[0-9a-fA-F]{6}$/.test(c) ? c : null);

/** Deux pastilles au plus, puis « +N » (N = le nombre de pastilles en plus). */
export function pastillesDe(etiquettes) {
  const liste = tableau(etiquettes);
  return { visibles: liste.slice(0, PASTILLES_MAX), reste: Math.max(0, liste.length - PASTILLES_MAX) };
}

/** Toutes les lignes proposées, dans l'ordre d'affichage (fournisseurs puis fiches) : sert à la navigation au clavier. */
export const lignesProposees = (rangees) => [...rangees.fournisseurs, ...rangees.fiches];

/**
 * « + Créer « <saisie> » » : visible dès qu'un texte non vide est tapé ET qu'aucune ligne proposée ne porte exactement ce nom (comparaison simplifiée : simple confort d'affichage ; la base seule décide
 * d'un doublon de nom).
 */
export function ligneCreerVisible(texte, rangees) {
  const t = String(texte ?? '').trim();
  if (t === '') return false;
  const cle = cleNom(t);
  return !lignesProposees(rangees).some((l) => cleNom(l.nom) === cle);
}

/** Le mot « tape pour affiner » à dire sous la liste (fiches d'abord), ou null quand rien n'a été coupé. */
export function texteAffiner(rangees) {
  if (rangees.plus.fiches) return T.tapePourAffinerFiches;
  if (rangees.plus.fournisseurs) return T.tapePourAffinerFournisseurs;
  return null;
}

/** L'étiquette proposée (par son CODE) pour ce sens ; à défaut la première de la liste ; null si l'espace n'en a aucune. */
export function etiquetteParDefaut(etiquettes, sens) {
  const liste = tableau(etiquettes);
  return liste.find((e) => e.code === ETIQUETTE_PROPOSEE[sens]) ?? liste[0] ?? null;
}

/** Une date AAAA-MM-JJ RÉELLE (le 30 février n'en est pas une). */
export function dateReelle(texte) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(texte ?? ''));
  if (!m) return false;
  const [a, mois, j] = [Number(m[1]), Number(m[2]), Number(m[3])];
  if (mois < 1 || mois > 12 || j < 1) return false;
  const bissextile = (a % 4 === 0 && a % 100 !== 0) || a % 400 === 0;
  const jours = [31, bissextile ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31][mois - 1];
  return j <= jours;   // calcul à la main : ni horloge ni objet Date dans la logique du module
}

/** Le bloc « + Créer » est complet : un nom (1 à 200 caractères), un type connu, une étiquette choisie. */
export function creationComplete(c) {
  if (!c) return false;
  const nom = String(c.nom ?? '').trim();
  return nom !== '' && nom.length <= NOM_MAX && TYPES_FICHE.includes(c.type) && typeof c.etiquetteId === 'string' && c.etiquetteId !== '';
}

/**
 * « Enregistrer » est prêt : une personne en face (une fiche choisie OU un « + Créer » complet), un montant entier de centimes > 0 et une échéance réelle (obligatoire, décision 64).
 * Le contrôle de la base reste le vrai (montant, fiche archivée…) : ici seulement le confort d'un bouton éteint.
 */
export function ajoutPret({ choix, creation, montant, echeance }) {
  return (Boolean(choix) || creationComplete(creation)) && Number.isInteger(montant) && montant > 0 && dateReelle(echeance);
}

/**
 * Ce qu'on envoie à la porte d’ajout du serveur : `sens` (« sortie » / « entree »), UNE personne en face (`avec_qui` = fiche choisie, ou `nouvelle_fiche` = « + Créer »), le montant en centimes
 * entiers et l'échéance. Jamais de société, d'avoir, de numéro, de moyen ni de délégation (retirés de l'ajout). `confirmerDoublon` : seulement après « Créer quand même ».
 */
export function corpsAjout({ sens, choix, creation, montant, echeance, confirmerDoublon = false }) {
  const enFace = choix
    ? { avec_qui: { genre: choix.genre, id: choix.id } }
    : { nouvelle_fiche: { genre: creation.type, nom: String(creation.nom).trim(), etiquette_id: creation.etiquetteId, ...(confirmerDoublon ? { confirmer_doublon: true } : {}) } };
  return { sens, ...enFace, montant, echeance };
}

/**
 * Classe l'échec d'un envoi (`erreur` : celle du client de la base) :
 *  - « doublon » : la base refuse un nom (ou un SIREN) déjà pris ; `ficheExistante` : { genre, id } ou null (jamais un nom : le serveur n'en donne pas) ;
 *  - « inconnu » : panne de réseau ou réponse perdue (ce n'est PAS un refus du serveur) : on ne sait pas si c'est enregistré ;
 *  - « refus » : le serveur a refusé, rien n'est écrit ; la phrase est celle du serveur.
 */
export function classerEchecAjout(erreur) {
  const code = typeof erreur?.codeServeur === 'string' ? erreur.codeServeur : '';
  if (code === 'doublon_nom' || code === 'siren_en_double') {
    const f = erreur?.ficheExistante;
    return { sorte: 'doublon', ficheExistante: f && typeof f.id === 'string' && ['personne', 'organisation'].includes(f.genre) ? { genre: f.genre, id: f.id } : null };
  }
  if (erreur?.code === 'reseau' || erreur?.code === 'reponse') return { sorte: 'inconnu' };
  return { sorte: 'refus' };
}
