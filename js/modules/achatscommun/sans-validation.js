// « Plus de validation » (PR B2 et B3, 23/12/2026 ; décisions du 22/12) : ce que les écrans Achats disent et font quand l'interrupteur `sans_validation_actif()` de l'espace (145) est
// ALLUMÉ. Interrupteur éteint, base sans 145, base Supabase ou porte plus ancienne : `allume` faux, et les écrans restent EXACTEMENT ceux d'avant (aucun mot d'ici ne s'affiche).
// Ce fichier ne sait qu'une chose : LIRE l'interrupteur ; rien, à l'écran, ne l'allume.
import { estBaseSupabase } from './base-supabase.js';
import { cleInstantane } from './instantanes.js';

const ACTION = 'comptage_interrupteur';
/** Le « oui » ou le « non » est gardé cinq minutes : une seule lecture pour toutes les fiches et les listes ouvertes à la suite. Une panne n'est jamais gardée. */
export const DUREE_MEMOIRE_MS = 5 * 60 * 1000;
let memoire = null; // { cle, quand, promesse }
/** Le serveur vient de dire autre chose (`pas_allume`) : la prochaine page relit l'interrupteur. */
export const oublierInterrupteur = () => { memoire = null; };

const absente = (e) => Boolean(e && typeof e === 'object' && (e.statut === 404 || ['action_inconnue', 'relation_inconnue', 'fonction_inconnue', 'action_refusee'].includes(e.codeServeur ?? e.code)));

/** { allume: bool, panne: bool }. Action absente : éteint. Lecture en échec : éteint ET `panne` (la fiche dit « – ⓘ » à la place de la phrase du comptage). Ne lève jamais. */
export async function lireInterrupteur(client, maintenant = Date.now) {
  if (!client || typeof client.action !== 'function' || client.interrupteurComptage === false || estBaseSupabase(client)) return { allume: false, panne: false };
  const cle = cleInstantane(client, 'interrupteur-comptage');
  if (memoire && cle && memoire.cle === cle && maintenant() - memoire.quand < DUREE_MEMOIRE_MS) return memoire.promesse;
  const ici = { cle, quand: maintenant(), promesse: null };
  ici.promesse = client.action(ACTION, {}).then((r) => ({ allume: r?.allume === true, panne: false }), (e) => {
    if (absente(e)) return { allume: false, panne: false };
    if (memoire === ici) memoire = null;
    console.warn('Achats : interrupteur des contrôles illisible', e?.codeServeur ?? e?.code ?? e?.message);
    return { allume: false, panne: true };
  });
  memoire = ici;
  return ici.promesse;
}

// Les mots vivent dans un fichier sans import (la liste des factures est copiée côté serveur pour le chiffre du menu) ; les écrans continuent de les prendre ici.
export { ETATS_FACTURE, TEXTES_SANS_VALIDATION, motEtatFacture, bulleRejetee, MOTS_FILTRES_SANS_VALIDATION, MOTS_LISTE_SANS_VALIDATION } from './mots-sans-validation.js';
