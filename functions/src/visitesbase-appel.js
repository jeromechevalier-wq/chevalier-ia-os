// Fonction appelable `visitesBase` (module « Visites », PR 1) : l'écran (à venir) lit et écrit les visites par CETTE fonction (service base/visites-base.js), jamais directement.
// Contrôle CÔTÉ SERVEUR à chaque appel, AVANT d'ouvrir la base : compte autorisé de la maison, puis (dans le service) module « visites » allumé, configuration, mentions du jeton.
// La voie est TOUJOURS « navigateur » : jamais lue dans la demande. Journal : liste blanche de champs.
import { HttpsError } from 'firebase-functions/v2/https';
import { exigerCompteAutorise } from './devis-appel.js';
import { ErreurVisites, REFUS_VISITES, ACTIONS_VISITES } from './base/visites-base.js';
import { demandeEssaiABlanc, MESSAGE_ESSAI_A_BLANC_INVALIDE } from './base/porte-base.js';

const CHAMPS_JOURNAL = ['action', 'statut', 'code', 'dureeMs'];

export function ligneDeJournalVisites(entree) {
  const ligne = { severity: entree.statut === 'erreur' ? 'ERROR' : 'INFO', message: 'visitesbase' };
  for (const c of CHAMPS_JOURNAL) {
    const v = entree[c];
    if (v === undefined || v === null) continue;
    ligne[c] = typeof v === 'string' ? v.slice(0, 40) : v;
  }
  return JSON.stringify(ligne);
}

export const CODES_APPEL_VISITES = Object.freeze({
  ...Object.fromEntries(Object.entries(REFUS_VISITES).map(([detail, r]) => [detail, r.appel])),
  acces_refuse: 'permission-denied', voie_refusee: 'permission-denied', acces_base: 'permission-denied', essai_a_blanc_refuse: 'permission-denied',
  demande_invalide: 'invalid-argument', photo_refusee: 'invalid-argument', base: 'unavailable',
});

/** `service` : { executer(appelant, demande) } ; `comptes` : comptes autorisés (par défaut, ceux de la maison). */
export function creerAppelVisitesBase({ service, comptes, journal = () => {} }) {
  return async function appel(requete) {
    const demande = requete?.data && typeof requete.data === 'object' && !Array.isArray(requete.data) ? requete.data : {};
    const action = ACTIONS_VISITES.includes(demande.action) ? demande.action : 'inconnue';   // liste fermée : jamais un texte de la demande au journal
    let jeton;
    try {
      jeton = comptes === undefined ? await exigerCompteAutorise(requete) : await exigerCompteAutorise(requete, comptes);
    } catch (e) {
      journal({ action, statut: 'refus', code: 'compte' });
      if (e?.code === 'permission-denied') throw new HttpsError('permission-denied', 'Ce compte n\'a pas accès à cet espace.');
      throw e;
    }
    let aBlanc;
    try { aBlanc = demandeEssaiABlanc((nom) => requete?.rawRequest?.headers?.[nom]); } catch { throw new HttpsError('invalid-argument', MESSAGE_ESSAI_A_BLANC_INVALIDE); }
    try {
      return await service.executer({ voie: 'navigateur', email: jeton.email, mentions: jeton, ...(aBlanc ? { aBlanc: true } : {}) }, demande);
    } catch (e) {
      if (e instanceof ErreurVisites) throw new HttpsError(Object.hasOwn(CODES_APPEL_VISITES, e.code) ? CODES_APPEL_VISITES[e.code] : 'failed-precondition', e.message, { code: e.code });
      journal({ action, statut: 'erreur', code: String(e?.name ?? 'inconnue').slice(0, 30) });
      throw new HttpsError('internal', 'Une erreur est survenue. Réessaie.');
    }
  };
}
