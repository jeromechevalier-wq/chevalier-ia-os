// Spec 10, PR 10c (16/12/2026) : la logique pure du geste « Rejeter » une facture (fenêtre « Rejeter la facture », facture suivante, vignette « Annuler » de 8 s).
// Aucune lecture ni écriture ici : les mots, les contrôles de la saisie, le corps envoyé à la porte `rejeter_facture` (migration 113) et le choix de la facture suivante.
// La base refait tous les contrôles (motif, phrase, statut vu, facture d'origine) : l'écran ne fait que guider. Fichier lu par la fenêtre (fenetre-rejet.js) et par la fiche (examiner.js).
import { euros, MESSAGE_REMIS } from './logique.js';

/** Les 4 motifs (dessin 2 validé le 15/12/2026), dans l'ordre de la fenêtre. `phraseObligatoire` : Fraude et Erreur demandent une explication. */
export const MOTIFS_REJET = Object.freeze([
  Object.freeze({ code: 'fraude', libelle: 'Fraude', aide: null, phraseObligatoire: true }),
  Object.freeze({ code: 'erreur', libelle: 'Erreur', aide: null, phraseObligatoire: true }),
  Object.freeze({ code: 'pas_une_facture', libelle: 'Ce n’est pas une facture', aide: '(relevé, attestation, situation de travaux…)', phraseObligatoire: false }),
  Object.freeze({ code: 'doublon', libelle: 'Doublon', aide: '(la même facture reçue deux fois)', phraseObligatoire: false }),
]);
export const PHRASE_MIN = 3;
export const PHRASE_MAX = 500;

export const TEXTES_REJET = Object.freeze({
  bouton: 'Rejeter',
  titre: 'Rejeter la facture',
  valider: 'Rejeter la facture',
  question: 'Pourquoi ?',
  questionAide: '(un seul choix)',
  explication: 'Explique en quelques mots',
  explicationAide: `(obligatoire pour Fraude et Erreur, au moins ${PHRASE_MIN} caractères)`,
  sansMotif: 'Choisis pourquoi tu rejettes la facture.',
  sansPhrase: `Explique en quelques mots (au moins ${PHRASE_MIN} caractères).`,
  erreur: 'Le rejet n’a pas pu être enregistré. Réessaie.',
  aChange: 'Cette facture vient de changer : recharge la page.',
  annulationPhrase: 'Rejet annulé tout de suite après',
  annulationErreur: 'Le rejet n’a pas pu être annulé. Ouvre la facture et clique « Rouvrir la facture ».', // relecture Fable (10) : « Annuler le rejet » n'arrive qu'avec la PR 10d
  annulationIndisponible: 'Rejet annulé : l’agence ou le chantier d’avant n’est plus disponible, la facture est « À traiter ».', // C11 (réponse `raison` de la porte)
  annulationReouverture: 'Rejet annulé : la facture est « À traiter », son agence et son chantier sont à choisir de nouveau.', // base sans la porte du rejet : l'annulation passe par l'ancienne réouverture, qui les vide
  avertDoublon: 'Une facture identique existe déjà : tu veux peut-être choisir « Doublon ».',
  avertChiffres: 'Cette facture comptait dans les chiffres des achats ; elle n’y comptera plus.',
});
/** Durée du message rouge d'une annulation ratée (comme les autres erreurs de la liste des factures). */
export const DUREE_ERREUR_ANNULATION = 6000;

export const motifRejet = (code) => MOTIFS_REJET.find((m) => m.code === code) ?? null;

/** Pourquoi « Rejeter la facture » est grisé (texte écrit sous les boutons), ou null quand on peut rejeter. Phrase facultative : vide, ou de 3 à 500 caractères. */
export function raisonRejetGrise(code, phrase) {
  const m = motifRejet(code);
  if (!m) return TEXTES_REJET.sansMotif;
  const n = String(phrase ?? '').trim().length;
  if (m.phraseObligatoire ? n < PHRASE_MIN : n > 0 && n < PHRASE_MIN) return TEXTES_REJET.sansPhrase;
  if (n > PHRASE_MAX) return TEXTES_REJET.sansPhrase;
  return null;
}

/**
 * Les avertissements orange de la fenêtre (jamais bloquants), dans l'ordre du dessin. `f` : la facture ; `numeroOriginalDe` : le numéro d'une facture déjà rejetée comme doublon
 * de celle-ci (vue `factures_rejets`, `original_de`), ou null ; `doublonVu` : un contrôle « Doublon » ou « Doublon probable » orange ou rouge ; `code` : le motif coché.
 * Une facture compte dans les chiffres quand son agence est choisie (statut `acceptee`) : avec un chantier relié, la phrase chiffrée (montant HT) ; sinon la phrase générale.
 */
export function avertissementsRejet({ f, numeroOriginalDe = null, doublonVu = false, code = null }) {
  const liste = [];
  if (f?.statut === 'acceptee') {
    const chantier = f.chantier_id ? f.chantiers?.nom ?? null : null;
    const ht = typeof f.montant_ht === 'number' && Number.isFinite(f.montant_ht) ? euros(f.montant_ht) : null;
    if (chantier && ht) liste.push(`Cette facture comptait pour ${ht} dans le chantier « ${chantier} » ; elle n’y comptera plus.`);
    else if (chantier) liste.push(`Cette facture comptait dans le chantier « ${chantier} » ; elle n’y comptera plus.`);
    else liste.push(TEXTES_REJET.avertChiffres);
  }
  if (numeroOriginalDe) liste.push(`Cette facture est l’original d’un doublon déjà rejeté (facture ${numeroOriginalDe}).`);
  if (doublonVu && code && code !== 'doublon') liste.push(TEXTES_REJET.avertDoublon);
  return liste;
}

/**
 * Le corps envoyé à la porte `rejeter_facture`. `original_id` (S2) seulement avec le motif « Doublon » et une facture trouvée par le contrôle « Doublon » (jamais la facture elle-même) ;
 * `ancien_statut_vu` = le statut lu juste avant (la base refuse `a_change` s'il a bougé). Une phrase vide part en null.
 */
export function corpsRejet({ f, code, phrase, autreId = null }) {
  const p = String(phrase ?? '').trim();
  const original = code === 'doublon' && autreId && autreId !== f.id ? autreId : null;
  return { facture_id: f.id, motif_type: code, phrase: p || null, ...(original ? { original_id: original } : {}), ancien_statut_vu: f.statut };
}

/** Le texte de la phrase d'un ancien refus (base sans la porte du rejet) : « Fraude : <phrase> », ou le libellé seul. */
export function motifEnTexte(code, phrase) {
  const m = motifRejet(code);
  const p = String(phrase ?? '').trim();
  return m ? (p ? `${m.libelle} : ${p}` : m.libelle) : p;
}

const CODES_A_RECHARGER_REJET = new Set(['a_change', 'deja_rejetee']);
/** Le message rouge de la fenêtre quand le rejet échoue : « recharge la page » si la facture a bougé ; sinon la phrase générale, suivie de celle du serveur s'il en a une. */
export function messageErreurRejet(e, messageParDefaut = '') {
  if (CODES_A_RECHARGER_REJET.has(e?.code) || CODES_A_RECHARGER_REJET.has(e?.codeServeur)) return TEXTES_REJET.aChange; // relecture Fable (8) : « déjà rejetée » = la facture a changé
  const serveur = e instanceof Error && typeof e.message === 'string' ? e.message.trim() : '';
  return serveur && serveur !== messageParDefaut && serveur !== TEXTES_REJET.erreur ? `${TEXTES_REJET.erreur} ${serveur}` : TEXTES_REJET.erreur;
}

/** Le nom de la facture dans la vignette et son lien : « <fournisseur> <numéro> » (dessin 4), ce qui existe des deux. */
export function nomFactureRejetee(fournisseur, numero) {
  return [fournisseur, numero].map((x) => String(x ?? '').trim()).filter(Boolean).join(' ');
}
export const texteVignetteRejet = (nom) => (nom ? `Facture ${nom} rejetée` : 'Facture rejetée');
/**
 * Le message après un « Annuler » réussi, d'après la réponse de `annuler_rejet_facture` ({ retour, raison }) : « Remis en place », ou (raison non nulle : l'agence ou le chantier d'avant
 * a disparu) la phrase C11 ; `raison: 'reouverture'` (base sans la porte du rejet : ancienne réouverture) dit que l'agence et le chantier sont à choisir de nouveau.
 */
export function texteRemise(reponse) {
  const raison = reponse && typeof reponse === 'object' ? reponse.raison ?? null : null;
  if (!raison) return MESSAGE_REMIS;
  return raison === 'reouverture' ? TEXTES_REJET.annulationReouverture : TEXTES_REJET.annulationIndisponible;
}
export const texteOuvrir = (nom) => (nom ? `Ouvrir ${nom}` : 'Ouvrir la facture');

/**
 * La facture à ouvrir après le rejet de `id` (C7) : dans `ids` (la liste d'où l'on vient, dans son ordre), la suivante ; si c'était la dernière, la première qui reste ;
 * null s'il n'en reste aucune (ou si `id` n'est pas dans la liste) : on ouvre alors la liste.
 */
export function factureApresRejet(ids, id) {
  if (!Array.isArray(ids)) return null;
  const i = ids.indexOf(id);
  if (i < 0) return null;
  const reste = ids.filter((x) => x !== id);
  if (reste.length === 0) return null;
  return ids[i + 1] ?? reste[0];
}
