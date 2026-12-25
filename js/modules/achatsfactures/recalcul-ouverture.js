// Statut des contrôles des factures, A2a (25/12/2026) : à l'ouverture de la liste, l'écran demande au serveur de traiter la file des contrôles à refaire (action
// `recalculer_controles`, functions/src/base/controles-recalcul.js). Rien ne s'affiche, la liste n'attend pas la réponse et calcule toujours ses pastilles elle-même.
import { estBaseSupabase } from '../achatscommun/base-supabase.js';
import { cleInstantane } from '../achatscommun/instantanes.js';

export const ACTION_RECALCUL = 'recalculer_controles';
/** Un aller-retour rapide entre deux écrans ne renvoie pas la demande (une mémoire par base et espace). */
export const DUREE_MEMOIRE_RECALCUL_MS = 30_000;
const demandes = new Map(); // clé de la base → heure de la dernière demande

/** L'action n'existe pas ici (porte plus ancienne, base sans 138, clients de la plateforme) : silence. */
const absente = (e) => Boolean(e && typeof e === 'object' && (e.statut === 404 || ['action_inconnue', 'relation_inconnue', 'fonction_inconnue', 'action_refusee'].includes(e.codeServeur ?? e.code)));

/** Envoie la demande (corps vide : la porte n'accepte rien d'autre que l'action). Ne lève jamais, ne relance jamais. */
export async function demanderRecalculControles(client, maintenant = Date.now) {
  try {
    if (!client || typeof client.action !== 'function' || client.recalculControles === false || estBaseSupabase(client)) return;
    const cle = cleInstantane(client, 'recalcul-controles');
    if (cle) {
      const avant = demandes.get(cle);
      if (avant !== undefined && maintenant() - avant < DUREE_MEMOIRE_RECALCUL_MS) return;
      demandes.set(cle, maintenant());
    }
    await client.action(ACTION_RECALCUL, {});
  } catch (e) {
    if (!absente(e)) console.warn('Factures : recalcul des contrôles non demandé', e?.codeServeur ?? e?.code ?? 'inconnu');
  }
}
