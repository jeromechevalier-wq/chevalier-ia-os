// Fonction appelable `devisBase` (Devis 0.2.0, 28/11/2026) : l'écran du catalogue de vente lit et écrit les articles et les familles dans la base Cloud SQL
// de la maison par CETTE fonction (service base/devis-base.js), jamais directement. Contrôle de l'appelant CÔTÉ SERVEUR, à chaque appel, AVANT d'ouvrir la base :
//  1. compte Google vérifié, parmi les comptes autorisés de la maison (exigerCompteAutorise, comme les devis et villageOr) ;
//  2. module « devisbase » allumé dans cet espace (champ `modules` de reglages_maison/ecran, même règle que le serveur MCP), OU (30/11/2026) module « devis » actif avec
//     la source des données du Devis réglée sur SQL (devisSurSql, même règle que l'écran ; source lue seulement si `modules` est présent et que devisbase ne suffit pas) ;
//     absent, illisible, non listé ou source Firebase : refus ;
//  3. puis le service : configuration de la base (secret), mentions du jeton (role, espace_base), droits du compte.
// La voie est TOUJOURS « navigateur » (rôle porte, par_ou = ecran) : elle n'est jamais lue dans la demande.
// Limite connue : onCall ne contrôle pas la révocation du jeton (la porte le fait avec verifyIdToken(jeton, true)) ; même niveau que les fonctions des devis.
// Le journal Cloud ne reçoit ni e-mail, ni identifiant, ni valeur : liste blanche de champs ci-dessous.
import { HttpsError } from 'firebase-functions/v2/https';
import { exigerCompteAutorise } from './devis-appel.js';
import { modulesActifsMaison } from './mcp/outils-maison.js';
import { ErreurDevisBase } from './base/devis-base.js';
import { devisSurSql } from '../partage/maison-modules.js';

export const MODULE_DEVISBASE = 'devisbase';
export const MESSAGE_ETEINT = 'Devis 0.2.0 n\'est pas allumé dans cet espace.';
const CHAMPS_JOURNAL = ['action', 'statut', 'code', 'dureeMs'];

/** Une ligne de journal : liste blanche de champs, valeurs courtes. */
export function ligneDeJournalDevisBase(entree) {
  const ligne = { severity: entree.statut === 'erreur' ? 'ERROR' : (entree.statut === 'signal_echec' ? 'WARNING' : 'INFO'), message: 'devisbase' };
  for (const c of CHAMPS_JOURNAL) {
    const v = entree[c];
    if (v === undefined || v === null) continue;
    ligne[c] = typeof v === 'string' ? v.slice(0, 40) : v;
  }
  return JSON.stringify(ligne);
}

/**
 * Vrai si le module « devisbase » est allumé : réglage `present` ET module actif selon le registre (modulesActifsMaison ignore un identifiant que le registre
 * ne déclare pas). `absent` (le CRM de Jérôme) ou `indisponible` : faux. Tant que `devisbase` n'est pas déclaré dans le registre, la fonction refuse donc tout le monde.
 */
export function devisBaseAllume(reglage, { actifs = modulesActifsMaison } = {}) {
  if (!reglage || reglage.etat !== 'present') return false;
  try { return actifs(reglage.brut).includes(MODULE_DEVISBASE); } catch { return false; }
}

/** Erreur du service → erreur de l'appel (message écrit pour l'utilisateur). */
const CODES_APPEL = Object.freeze({
  acces_refuse: 'permission-denied', voie_refusee: 'permission-denied', acces_base: 'permission-denied',
  pas_branchee: 'failed-precondition', pas_branchee_secret: 'failed-precondition', pas_installe: 'failed-precondition',
  demande_invalide: 'invalid-argument', base: 'unavailable',
});
export function enErreurAppelDevisBase(e) {
  if (!(e instanceof ErreurDevisBase)) return null;
  return new HttpsError(CODES_APPEL[e.code] ?? 'failed-precondition', e.message);
}

/**
 * `service` : { executer(appelant, demande) } (base/devis-base.js) ; `lireReglage` : async → { etat, brut } (lireModulesEcran) ;
 * `lireSource` : async → { etat, brut } (la source des données du Devis, lireSourceDevisEcran ; par défaut `absent` = Firebase) ;
 * `allume` : test du module (remplacé par les tests) ; `comptes` : comptes autorisés (par défaut, ceux de la maison).
 */
export function creerAppelDevisBase({ service, lireReglage, lireSource = async () => ({ etat: 'absent' }), comptes, allume = devisBaseAllume, journal = () => {}, maintenant = Date.now }) {
  return async function appel(requete) {
    const debut = maintenant();
    const demande = requete?.data && typeof requete.data === 'object' && !Array.isArray(requete.data) ? requete.data : {};
    const action = typeof demande.action === 'string' ? demande.action : 'inconnue';
    const noter = (statut, code) => journal({ action, statut, code, dureeMs: maintenant() - debut });
    let jeton;
    try {
      jeton = comptes === undefined ? await exigerCompteAutorise(requete) : await exigerCompteAutorise(requete, comptes);
    } catch (e) { noter('refus', 'compte'); throw e; }
    let reglage;
    try { reglage = await lireReglage(); } catch { reglage = { etat: 'indisponible' }; }
    let ouvert = allume(reglage);
    if (!ouvert && reglage?.etat === 'present') {
      // Module « devis » en mode SQL : la source n'est lue que si `modules` est présent et que « devisbase » ne suffit pas. Fermé par défaut.
      let source;
      try { source = await lireSource(); } catch { source = { etat: 'indisponible' }; }
      ouvert = source?.etat === 'present' && devisSurSql({ modules: reglage.brut, source: source.brut });
    }
    if (!ouvert) { noter('refus', 'module_eteint'); throw new HttpsError('permission-denied', MESSAGE_ETEINT); }
    try {
      // La voie est écrite ici, jamais lue dans la demande ; les mentions sont celles du jeton vérifié par onCall.
      return await service.executer({ voie: 'navigateur', email: jeton.email, mentions: jeton }, demande);
    } catch (e) {
      const erreur = enErreurAppelDevisBase(e);
      if (erreur) throw erreur; // déjà noté par le service
      noter('erreur', String(e?.name ?? 'inconnue').slice(0, 30));
      throw new HttpsError('internal', 'Une erreur est survenue. Réessaie.');
    }
  };
}
