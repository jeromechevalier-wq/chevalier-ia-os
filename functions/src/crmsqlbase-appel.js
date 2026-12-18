// Fonction appelable `crmsqlBase` (répertoire cœur, C2, 18/12/2026) : l'écran des fiches (plus tard) lit et écrit les personnes et les organisations dans la base Cloud SQL de la maison
// par CETTE fonction (service base/crmsql-base.js), jamais directement. Contrôle de l'appelant CÔTÉ SERVEUR, à chaque appel, AVANT d'ouvrir la base :
//  1. compte Google vérifié, parmi les comptes autorisés de la maison (exigerCompteAutorise, comme devisBase) ;
//  2. puis le service : configuration de la base (secret), mentions du jeton (role, espace_base) ; pas de droits par compte en C2.
// Pas d'interrupteur de module : ce n'est pas un module, c'est le socle (décision 49 de la spec « fusion fournisseurs / clients »).
// La voie est TOUJOURS « navigateur » (rôle porte, par_ou = ecran) : elle n'est jamais lue dans la demande.
// Limite connue : onCall ne contrôle pas la révocation du jeton (la porte le fait avec verifyIdToken(jeton, true)) ; même niveau que devisBase.
// Le journal Cloud ne reçoit ni e-mail, ni identifiant, ni valeur : liste blanche de champs ci-dessous.
import { HttpsError } from 'firebase-functions/v2/https';
import { exigerCompteAutorise } from './devis-appel.js';
import { ErreurCrmsqlBase, REFUS_CRMSQL } from './base/crmsql-base.js';
import { demandeEssaiABlanc, MESSAGE_ESSAI_A_BLANC_INVALIDE } from './base/porte-base.js';

const CHAMPS_JOURNAL = ['action', 'statut', 'code', 'dureeMs'];

/** Une ligne de journal : liste blanche de champs, valeurs courtes. */
export function ligneDeJournalCrmsqlBase(entree) {
  const ligne = { severity: entree.statut === 'erreur' ? 'ERROR' : 'INFO', message: 'crmsqlbase' };
  for (const c of CHAMPS_JOURNAL) {
    const v = entree[c];
    if (v === undefined || v === null) continue;
    ligne[c] = typeof v === 'string' ? v.slice(0, 40) : v;
  }
  return JSON.stringify(ligne);
}

/**
 * Code du service → code de l'appel. Les 21 refus métier de la base viennent de la carte du service (REFUS_CRMSQL, écrite une seule fois). Un code absent : `failed-precondition`.
 * L'écran et l'assistant décident d'après `details.code`, jamais d'après la phrase (trois refus rendent `already-exists`).
 */
export const CODES_APPEL_CRMSQL = Object.freeze({
  ...Object.fromEntries(Object.entries(REFUS_CRMSQL).map(([detail, r]) => [detail, r.appel])),
  acces_refuse: 'permission-denied', voie_refusee: 'permission-denied', acces_base: 'permission-denied',
  pas_branchee: 'failed-precondition', pas_branchee_secret: 'failed-precondition', pas_installe: 'failed-precondition',
  demande_invalide: 'invalid-argument', base: 'unavailable', refus_base: 'failed-precondition',
  essai_a_blanc_refuse: 'permission-denied', essai_a_blanc_impossible: 'failed-precondition',
});

/** Erreur du service → erreur de l'appel (message écrit pour l'utilisateur ; `details.code` lisible par une machine, `details.fiche_existante` pour un refus de doublon). */
export function enErreurAppelCrmsqlBase(e) {
  if (!(e instanceof ErreurCrmsqlBase)) return null;
  const details = { code: e.code, ...(e.details && Object.hasOwn(e.details, 'fiche_existante') ? { fiche_existante: e.details.fiche_existante } : {}) };
  return new HttpsError(Object.hasOwn(CODES_APPEL_CRMSQL, e.code) ? CODES_APPEL_CRMSQL[e.code] : 'failed-precondition', e.message, details);
}

/** `service` : { executer(appelant, demande) } (base/crmsql-base.js) ; `comptes` : comptes autorisés (par défaut, ceux de la maison). */
export function creerAppelCrmsqlBase({ service, comptes, journal = () => {}, maintenant = Date.now }) {
  return async function appel(requete) {
    const debut = maintenant();
    const demande = requete?.data && typeof requete.data === 'object' && !Array.isArray(requete.data) ? requete.data : {};
    const action = typeof demande.action === 'string' ? demande.action : 'inconnue';
    const noter = (statut, code) => journal({ action, statut, code, dureeMs: maintenant() - debut });
    let jeton;
    try {
      jeton = comptes === undefined ? await exigerCompteAutorise(requete) : await exigerCompteAutorise(requete, comptes);
    } catch (e) {
      noter('refus', 'compte');
      // Le texte de `exigerCompteAutorise` parle des devis : pour les fiches, même code, texte propre.
      if (e?.code === 'permission-denied') throw new HttpsError('permission-denied', 'Ce compte n\'a pas accès à cet espace.');
      throw e;
    }
    // Essai à blanc : demandé par l'EN-TÊTE de la requête HTTP seulement (jamais par `data`). Une valeur autre que « true » est refusée : un essai mal demandé n'est jamais fait pour de vrai.
    let aBlanc;
    try { aBlanc = demandeEssaiABlanc((nom) => requete?.rawRequest?.headers?.[nom]); } catch { noter('refus', 'essai_a_blanc_invalide'); throw new HttpsError('invalid-argument', MESSAGE_ESSAI_A_BLANC_INVALIDE); }
    try {
      // La voie est écrite ici, jamais lue dans la demande ; les mentions sont celles du jeton vérifié par onCall.
      return await service.executer({ voie: 'navigateur', email: jeton.email, mentions: jeton, ...(aBlanc ? { aBlanc: true } : {}) }, demande);
    } catch (e) {
      const erreur = enErreurAppelCrmsqlBase(e);
      if (erreur) throw erreur; // déjà noté par le service
      noter('erreur', String(e?.name ?? 'inconnue').slice(0, 30));
      throw new HttpsError('internal', 'Une erreur est survenue. Réessaie.');
    }
  };
}
