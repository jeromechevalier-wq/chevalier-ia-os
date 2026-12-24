// Les RÈGLES du tri du Courrier (module Courrier V1, PR 3, 03/12/2026 ; spec §6 et §6.1) : fonctions PURES, sans base ni réseau, partagées par le dépôt (le robot propose
// une étiquette à chaque pièce déposée), par la porte « ajouter une règle » et par le tri. LA règle de comparaison est écrite UNE SEULE FOIS, ici (critère 3.22) : un test
// statique vérifie qu'aucun autre fichier du Courrier ne refait la recette (minuscules + retrait des accents + retrait des préfixes de réponse).
// Aucun appel à une IA, aucun score de confiance (D47, V1-10).
// Où vit la règle (D29, écart à la convention d'achats-base.js « la règle reste dans la base ») : ici, en JavaScript, parce que la forme comparée et le choix de la proposition
// ne s'écrivent qu'une fois pour le dépôt ET pour les portes. La base garde ce qu'elle garantit seule : numéro unique par espace, ajout seul, clés étrangères, bornes des textes,
// justesse cohérente, proposition figée au premier tri.

export const TEXTE_MIN = 2;
export const TEXTE_MAX = 80;
export const MOTIF_MAX = 500;

/** Textes affichés (spec §9, au « tu »). */
/** Classement automatique : au plus tant de classements vers Achats par jour (heure de Paris) et par espace. */
export const PLAFOND_AUTO_PAR_JOUR = 100;

export const MESSAGES_COURRIER = Object.freeze({
  auto_pas_pdf: 'Seuls les PDF sont classés automatiquement : à toi de valider.',
  auto_plafond: 'Plafond des classements automatiques du jour atteint : à toi de valider.',
  texte_trop_court: 'Écris au moins 2 caractères.',
  texte_trop_long: 'Ce texte est trop long (80 caractères au plus).',
  regle_existe: 'Cette règle existe déjà : retire-la d\'abord pour en changer l\'étiquette.',
  etiquette_non_active: 'Choisis une étiquette active.',
  etiquette_devenue_inactive: 'Cette étiquette n\'est plus active : choisis-en une autre.',
  deja_trie: 'Cette pièce vient d\'être triée par quelqu\'un d\'autre : recharge-la pour voir son état.',
  // PR 4 (pont vers Achats, §9) : une pièce déjà rangée dans Achats ne se re-trie pas ici (la correction se fait dans Achats).
  deja_rangee_facture: 'Déjà rangée dans Achats : toute correction se fait dans Factures.',
  deja_rangee_bl: 'Déjà rangée dans les BL : si c\'est une facture, ajoute-la avec + Facture.',
  rangement_echoue: 'Achats n\'a pas pu ranger cette pièce : réessaie.',
  // Pas dans §9 (« Décision prise seul », écrite dans la PR) : les cas que la spec n'a pas rédigés.
  regle_introuvable: 'Cette règle est introuvable.',
  regle_deja_retiree: 'Cette règle est déjà retirée.',
  piece_introuvable: 'Cette pièce est introuvable.',
  texte_prefixe: 'Ce texte commence par « RE : », « TR : » ou un autre préfixe de réponse : ces préfixes sont retirés des objets, commence par le vrai début de l\'objet.',
  piece_non_gardee: 'Cette pièce n\'a pas été enregistrée : seule l\'étiquette « Sans suite » est possible.',
  // Le motif facultatif du « Sans suite » (migration 188, 24/12/2026).
  motif_trop_long: 'Ce motif est trop long (500 caractères au plus).',
  motif_invalide: 'Ce motif contient des caractères refusés : retire-les et réessaie.',
  motif_hors_sans_suite: 'Le motif ne s’écrit que pour « Sans suite ».',
  motif_pas_installe: 'Le motif n’est pas encore disponible ici : valide sans motif.',
});

const PREFIXES = /^\s*(?:tr|re|fw|fwd|wg|aw|rv|ref)\s*:\s*/;

/** La clé du verrou d'espace des règles : UN seul endroit (le dépôt la prend en partagé, ajouter et retirer une règle en exclusif). */
export const cleVerrouRegles = (espace) => `courrier_regles:${espace}`;

/**
 * LA fonction de normalisation (critère 3.22) : minuscules, sans accents. Sert à la forme comparée d'une règle ET à celle d'un objet.
 * Les espaces du début et de la fin sont retirés (un objet « sans objet » ou un texte vide rend « »).
 */
export function formeComparee(texte) {
  return String(texte ?? '').toLowerCase().normalize('NFD').replace(/\p{M}+/gu, '').trim();
}

/**
 * L'objet nettoyé et comparé : on retire au début, autant de fois qu'ils se répètent (« TR : TR : RE : »), les préfixes « TR », « RE », « Fw », « Fwd », « WG », « AW », « RV »,
 * « Réf » suivis de « : » (avec ou sans espace avant, majuscules ou minuscules, accent ou non) ; puis la forme comparée.
 */
export function objetCompare(objet) {
  let t = formeComparee(objet);
  for (let i = 0; i < 100; i += 1) {   // autant de fois qu'ils se répètent ; la borne n'est qu'un garde-fou contre un texte piégé
    const suite = t.replace(PREFIXES, '');
    if (suite === t) break;
    t = suite;
  }
  return t.trim();
}

/** Longueur en CARACTÈRES (points de code, comme char_length de la base). */
export const longueur = (texte) => Array.from(String(texte ?? '')).length;

/**
 * Contrôle le texte d'une règle tel que tapé : les fins de ligne et tabulations deviennent des espaces, les autres caractères de contrôle sont retirés, les espaces du début et de
 * la fin sont retirés AVANT le contrôle des 2 caractères (critère 3.22). Rend { texte, erreur } ; `erreur` est une clé de MESSAGES_COURRIER, ou null.
 */
export function texteDeRegle(brut) {
  const texte = String(brut ?? '').replace(/[\r\n\t]+/g, ' ').replace(/[\u0000-\u001f\u007f]/g, '').trim();
  const n = longueur(texte);
  if (n < TEXTE_MIN || longueur(formeComparee(texte)) < 1) return { texte, erreur: 'texte_trop_court' };
  if (n > TEXTE_MAX) return { texte, erreur: 'texte_trop_long' };
  if (PREFIXES.test(formeComparee(texte))) return { texte, erreur: 'texte_prefixe' };
  return { texte, erreur: null };
}

/**
 * Le motif d'un tri « Sans suite » tel que reçu : espaces du début et de la fin retirés ; vide = pas de motif (null). La porte ne corrige rien d'autre (l'écran a déjà remplacé
 * les sauts de ligne par un espace). Rend { motif, erreur } ; `erreur` est une clé de MESSAGES_COURRIER, ou null.
 */
export function motifDeTri(texte) {
  const motif = String(texte ?? '').trim();
  if (!motif) return { motif: null, erreur: null };
  if (longueur(motif) > MOTIF_MAX) return { motif: null, erreur: 'motif_trop_long' };
  if (/[\u0000-\u001f\u007f]/.test(motif)) return { motif: null, erreur: 'motif_invalide' };
  return { motif, erreur: null };
}

/**
 * La proposition d'UNE pièce (spec §6) : parmi les règles ACTIVES dont l'étiquette est ACTIVE, celles dont le texte comparé est le début de l'objet nettoyé ; la plus longue gagne,
 * à longueur égale le plus petit numéro ; une seule proposition par pièce.
 *  - `regles` : [{ regle_id, numero, debut_objet_compare, etiquette }] (règles actives seulement) ;
 *  - `etiquettes` : [{ code, module_cible, active }] (etiquettesActives de courrier-base.js) ;
 *  - `piece` : { raison_non_gardee } (null ou texte) ; `objet` : l'objet de l'e-mail.
 * Une règle qui oriente vers un autre module (module_cible ≠ « courrier » : Facture, BL) ne propose rien pour une pièce non gardée (on ne range pas en Facture un fichier qu'on n'a pas).
 * Rend { etiquette, regle_id, numero } ou { etiquette: null, regle_id: null, numero: null } (« Pas de proposition »).
 */
export function choisirProposition({ regles, etiquettes, piece, objet }) {
  const sans = { etiquette: null, regle_id: null, numero: null };
  const cible = objetCompare(objet);
  if (!cible) return sans;
  const parCode = new Map((etiquettes ?? []).map((e) => [e.code, e]));
  const nonGardee = Boolean(piece?.raison_non_gardee);
  let meilleure = null;
  for (const r of regles ?? []) {
    const e = parCode.get(r.etiquette);
    if (!e || e.active !== true) continue;                      // une règle dont l'étiquette n'est plus active ne propose rien
    if (nonGardee && e.module_cible !== 'courrier') continue;   // Facture, BL : rien pour une pièce non gardée
    const t = r.debut_objet_compare;
    if (!t || !cible.startsWith(t)) continue;                   // une règle ne regarde que le DÉBUT de l'objet
    const n = longueur(t);
    if (!meilleure || n > meilleure.n || (n === meilleure.n && r.numero < meilleure.r.numero)) meilleure = { r, n };
  }
  return meilleure ? { etiquette: meilleure.r.etiquette, regle_id: meilleure.r.regle_id, numero: meilleure.r.numero } : sans;
}

/** La justesse d'un tri (V1-3), écrite UNE fois, au tri : null sans proposition ; vrai si l'étiquette choisie est la proposée ; faux sinon. */
export const justesse = (etiquetteChoisie, etiquetteProposee) => (etiquetteProposee ? etiquetteChoisie === etiquetteProposee : null);

/** Le bilan d'une règle, « 13 pièces · 1 corrigée » (inventé), les mêmes mots qu'à l'écran ; null quand la règle n'a servi à aucune pièce triée (l'écran affiche « – » et un ⓘ, §9). */
export function bilanRegle({ nb_justes: justes, nb_triees: triees }) {
  const m = Number(triees);
  if (!Number.isFinite(m) || m <= 0) return null;
  const corrigees = Math.max(0, m - Number(justes ?? 0));
  const pieces = `${m} ${m > 1 ? 'pièces' : 'pièce'}`;
  return corrigees ? `${pieces} · ${corrigees} ${corrigees > 1 ? 'corrigées' : 'corrigée'}` : pieces;
}
