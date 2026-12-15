// Module Prévisionnel, PR 5 : les refus de la porte, en phrases claires. Jamais le texte brut d'une panne de la base (il pourrait citer un montant, un nom ou un fichier).
import { ErreurPorte } from './porte-requetes.js';
import { ErreurConnexionBase } from './cloudsql.js';
import { ErreurPrevisionnel } from '../previsionnel/index.js';

export const MESSAGES_PREVISIONNEL = Object.freeze({
  voie_refusee: 'Accès à la base refusé.',
  previsionnel_droit_refuse: 'Cet écran est réservé aux personnes autorisées.',
  porte_non_branchee: 'La base n\'est pas encore branchée.',
  demande_invalide: 'Demande invalide.',
  action_inconnue: 'Action inconnue.',
  non_installe: 'Le prévisionnel n\'est pas encore installé dans la base de cette maison.',
  base_injoignable: 'La base a un souci, réessaie dans un instant.',
  erreur_base: 'La base a un souci, réessaie dans un instant.',
  stockage_impossible: 'Le fichier n\'a pas pu être rangé. Rien n\'a été enregistré : réessaie dans un instant.',
  fichier_introuvable: 'Le fichier rangé est introuvable. Dépose-le de nouveau.',
  fichier_necessaire: 'Dépose d\'abord le fichier de l\'année.',
  fichier_trop_gros: 'Ce fichier est trop gros (maximum 10 Mo).',
  fichier_vide: 'Ce fichier est vide ou abîmé. Choisis un autre fichier.',
  pas_un_excel: 'Ce fichier n\'est pas un fichier Excel (.xlsx). Choisis un autre fichier.',
  type_inconnu: 'Ce fichier n\'est ni un PDF ni un fichier Excel (.xlsx). Choisis un autre fichier.',
  annee_introuvable: 'Je ne retrouve pas l\'année du fichier : rien n\'a été écrit.',
  ligne_introuvable: 'Cette ligne n\'existe plus.',
  ligne_archivee: 'Cette ligne est archivée.',
  document_introuvable: 'Ce document n\'existe plus.',
  changement_introuvable: 'Ce changement n\'existe plus.',
  question_introuvable: 'Cette question n\'existe plus.',
  question_deja_repondue: 'Cette question a déjà reçu une réponse.',
  deja_repondu: 'Ce changement a déjà reçu une réponse.',
  changement_pas_du_fichier: 'Seul un changement venu du fichier se confirme.',
  pas_un_doublon: 'Ce document n\'a pas de doublon : rien à choisir.',
  reponse_invalide: 'Cette réponse n\'est pas valable pour cette question.',
  montant_invalide: 'Ce montant n\'est pas valable (12 chiffres avant la virgule au plus, 2 après).',
  mois_invalide: 'Ce mois n\'est pas valable.',
  compte_hors_classes_6_7: 'Seuls les comptes de charges et de produits sont gardés.',
  genre_refuse: 'Ce genre de changement n\'est pas permis ici.',
  personne_requise: 'Ce geste se fait au nom d\'une personne.',
  essai_a_blanc_impossible: 'Cette action ne se fait pas à blanc : elle écrit un fichier. Rien n\'a été fait.',
  balance_illisible: 'Lecture impossible : dépose une balance plus nette ou saisis le montant.',
  fichier_illisible: 'Ce fichier est illisible : rien n\'a été écrit.',
  exportation_trop_grosse: 'L\'export est trop gros pour être rendu d\'un coup.',
});

/** Les « detail » des erreurs de la base (migration 081) que la porte sait expliquer, avec le statut HTTP. */
const DETAILS_BASE = Object.freeze({
  ligne_introuvable: 404, ligne_archivee: 409, document_introuvable: 404, changement_introuvable: 404, question_introuvable: 404, question_deja_repondue: 409, deja_repondu: 409,
  changement_pas_du_fichier: 409, montant_invalide: 400, mois_invalide: 400, genre_refuse: 400, personne_requise: 403, voie_refusee: 403, compte_hors_classes_6_7: 400,
  correspondance_autre_ligne: 409, rubrique_introuvable: 409, reponse_inconnue: 400, etat_refuse: 400, etat_inconnu: 400,
});

export const refus = (statut, code, message = MESSAGES_PREVISIONNEL[code]) => new ErreurPorte(statut, code, message ?? MESSAGES_PREVISIONNEL.erreur_base);

/** Les pannes, traduites (jamais le texte de `pg`, qui peut citer une valeur). */
export function traduireErreur(e) {
  if (e instanceof ErreurPorte) return e;
  if (e instanceof ErreurConnexionBase) return refus(503, 'base_injoignable');
  if (e instanceof ErreurPrevisionnel) return new ErreurPorte(422, e.code === 'balance_illisible' ? 'balance_illisible' : 'fichier_illisible', e.message);
  const code = typeof e?.code === 'string' ? e.code : '';
  if (code === '42P01' || code === '42883') return refus(503, 'non_installe');
  if (code === '42501') return refus(403, 'previsionnel_droit_refuse');
  const detail = typeof e?.detail === 'string' ? e.detail : '';
  if (code === 'P0001' && Object.hasOwn(DETAILS_BASE, detail)) return refus(DETAILS_BASE[detail], MESSAGES_PREVISIONNEL[detail] ? detail : 'demande_invalide');
  return refus(500, 'erreur_base');
}
