// Module Trésorerie, D2b (19/12/2026) : la logique pure PROPRE à la fenêtre d'ajout (mots selon le sens, « Enregistrer » prêt, corps envoyé). Ce qui est propre à la case elle-même (liste, filtres,
// « + Créer ») est dans js/os/case-fiche/logique.js, redonné ici pour les fichiers qui le lisaient à cet endroit.
import { creationComplete } from '../../os/case-fiche/logique.js';
import { TEXTES_AJOUT as T } from './logique-fenetres.js';

export {
  NOM_DU_TYPE, TYPES_A_LA_CREATION, TYPES_DU_FILTRE, TYPES_FICHE, NOM_MAX, compteDuType, rangerChoix, ligneDeFiche, couleurSure, lignesProposees, ligneCreerVisible, texteAffiner, phraseDuFiltre, typeParDefaut, etiquetteDuType, creationComplete,
} from '../../os/case-fiche/logique.js';

/** Les mots d'une fenêtre selon son sens : « sortie » (décaissement) = Bénéficiaire ; « entree » (encaissement) = Payeur. */
export const libelleAvecQui = (sens) => (sens === 'entree' ? T.payeur : T.beneficiaire);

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

/**
 * « Enregistrer » est prêt : une personne en face (une fiche choisie OU un « + Créer » complet), un montant entier de centimes > 0 et une échéance réelle (obligatoire, décision 64).
 * Le contrôle de la base reste le vrai (montant, fiche archivée…) : ici seulement le confort d'un bouton éteint.
 */
export function ajoutPret({ choix, creation, montant, echeance }) {
  return (Boolean(choix) || creationComplete(creation)) && Number.isInteger(montant) && montant > 0 && dateReelle(echeance);
}

/**
 * Ce qu'on envoie à la porte d’ajout du serveur : `sens` (« sortie » / « entree »), UNE personne en face (`avec_qui` = fiche choisie, ou `nouvelle_fiche` = « + Créer » : nom et type), le montant en centimes
 * entiers et l'échéance ; N° de facture, date de facture et note seulement s'ils sont remplis. Jamais de société, d'avoir, de moyen ni de délégation (retirés de l'ajout). `confirmerDoublon` : seulement après « Créer quand même ».
 */
export function corpsAjout({ sens, choix, creation, montant, echeance, numero = '', datePiece = '', note = '', confirmerDoublon = false }) {
  const enFace = choix
    ? { avec_qui: { genre: choix.genre, id: choix.id } }
    : { nouvelle_fiche: { nom: String(creation.nom).trim(), etiquette_id: creation.etiquetteId, ...(confirmerDoublon ? { confirmer_doublon: true } : {}) } };   // jamais de genre : le serveur le déduit du type
  const texte = String(note ?? '').trim();
  const piece = String(numero ?? '').trim();
  return { sens, ...enFace, montant, echeance, ...(piece ? { numero: piece } : {}), ...(datePiece ? { date_piece: datePiece } : {}), ...(texte ? { note: texte } : {}) };   // pas de note : la clé n'est pas envoyée (rien ne change sans la migration 252)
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
    return { sorte: 'doublon', ficheExistante: f && typeof f.id === 'string' && ['personne', 'organisation'].includes(f.genre) ? { genre: f.genre, id: f.id } : null };   // le serveur complète le genre (les deux tables sont cherchées) ; sinon null
  }
  if (erreur?.code === 'reseau' || erreur?.code === 'reponse') return { sorte: 'inconnu' };
  return { sorte: 'refus' };
}
