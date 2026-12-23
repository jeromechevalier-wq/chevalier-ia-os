// « Plus de validation » (145), PR B2 (23/12/2026) : l'action de LECTURE `comptage_interrupteur` de la porte : l'interrupteur `sans_validation_actif()` de l'espace est-il allumé ?
// Écran seulement (service d'écran dont le préfixe est le nom ENTIER de l'action) : ni n8n, ni robot, ni assistant. Rend { allume } et rien d'autre. Lecture seule : ce fichier n'allume rien.
// Base sans la migration 145 : `allume: false` (tout marche comme avant). Une panne est une ERREUR, jamais « éteint » : l'écran sait faire la différence.
// Réservé à la maison qui a la base (RESERVEES_JEROME, .github/A-FAIRE.md) : rien dans functions-plateforme/ (l'écran y reçoit « action inconnue » et reste comme avant).
import { creerAccesBase, ConfigurationAbsente } from './porte-base.js';
import { ErreurPorte } from './porte-requetes.js';
import { ErreurConnexionBase } from './cloudsql.js';
import { sansValidationActif } from './compter-facture.js';

export const ACTION_INTERRUPTEUR = 'comptage_interrupteur';
const MESSAGE_ACCES_REFUSE = 'Accès à la base refusé.';
const MESSAGE_PAS_BRANCHEE = 'La base n\'est pas encore branchée.';
const MESSAGE_SOUCI = 'La base a un souci, réessaie dans un instant.';

/** Le service, branché dans la route /action de la porte. `executer(appelant, demande)` : appelant = { voie, email } ; demande = { action } seulement. */
export function creerServiceInterrupteurComptage({ lireConfiguration, ouvrirConnexion, maintenant = Date.now, journal = () => {} }) {
  const acces = creerAccesBase({ ouvrirConnexion, maintenant });
  async function executer(appelant, demande) {
    const debut = maintenant();
    const noter = (statut, code) => journal({ evenement: ACTION_INTERRUPTEUR, action: ACTION_INTERRUPTEUR, statut, ...(code ? { code: String(code).slice(0, 40) } : {}), dureeMs: maintenant() - debut });
    const refuser = (e) => { noter(e.statut >= 500 ? 'erreur' : 'refus', e.code); throw e; };
    if (appelant?.voie !== 'navigateur') refuser(new ErreurPorte(403, 'voie_refusee', MESSAGE_ACCES_REFUSE));
    const qui = typeof appelant.email === 'string' ? appelant.email.trim().toLowerCase() : '';
    if (!qui.includes('@')) refuser(new ErreurPorte(403, 'acces_refuse', MESSAGE_ACCES_REFUSE));
    if (!demande || typeof demande !== 'object' || Array.isArray(demande) || Object.keys(demande).some((k) => k !== 'action')) refuser(new ErreurPorte(400, 'demande_invalide', 'Demande invalide.'));
    let config;
    try { config = await lireConfiguration(); } catch (e) { refuser(new ErreurPorte(503, e instanceof ConfigurationAbsente ? 'porte_non_branchee' : 'secret', MESSAGE_PAS_BRANCHEE)); }
    let allume;
    try { allume = await acces.dansTransaction(config, { voie: 'navigateur', utilisateur: qui }, true, (cx, cat) => sansValidationActif(cx, cat)); } catch (e) {
      refuser(e instanceof ErreurPorte ? e : new ErreurPorte(503, e instanceof ErreurConnexionBase ? 'base_injoignable' : 'erreur_base', MESSAGE_SOUCI));
    }
    noter('ok');
    return { ok: true, allume: allume === true };
  }
  return { prefixe: ACTION_INTERRUPTEUR, ecranSeulement: true, executer, actions: Object.freeze([ACTION_INTERRUPTEUR]) };
}
