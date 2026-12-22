// LIRE LE PDF D'UNE FACTURE DANS LA RÉSERVE (22/12/2026) : « le fichier est absent » n'est pas « le serveur n'a pas le droit de lire la réserve ».
// Avant, toute erreur devenait « PDF introuvable » : une relecture entière échouait sans que personne ne sache qu'il manquait un droit au compte du serveur.
// `stockage.lire` rend null pour un fichier absent ; il LÈVE pour tout le reste. Aucun chemin, aucun nom de réserve ni de compte dans les phrases ni dans le journal.
import { ErreurPorte } from './porte-requetes.js';

export const RESERVE_REFUSEE = 'reserve_refusee';
export const RESERVE_INJOIGNABLE = 'reserve_injoignable';
export const MESSAGES_RESERVE = Object.freeze({
  [RESERVE_REFUSEE]: 'Le serveur n\'a pas le droit de lire la réserve des factures : ce droit est à donner à l\'installation de l\'espace. La facture n\'est pas en cause, rien n\'a été écrit.',
  [RESERVE_INJOIGNABLE]: 'La réserve des factures ne répond pas : réessaie dans un instant. La facture n\'est pas en cause, rien n\'a été écrit.',
});

/** Le code d'une erreur de la réserve : refus de droit (401, 403), ou toute autre panne. */
export const codeReserve = (e) => ([401, 403].includes(Number(e?.code ?? e?.status)) ? RESERVE_REFUSEE : RESERVE_INJOIGNABLE);

/** La ligne du journal du serveur : un code et le numéro de l'erreur, rien d'autre. */
export const ligneJournalReserve = (e) => ({ severity: 'ERROR', evenement: 'reserve_lecture', code: codeReserve(e), cause: String(e?.code ?? e?.name ?? 'inconnue').replace(/[^A-Za-z0-9_]/g, '_').slice(0, 30) });

/** Lit `factures/<chemin>` : { contenu, … }, ou null si le fichier est absent ou vide. Toute autre erreur : ErreurPorte 503 (`reserve_refusee` ou `reserve_injoignable`). */
export async function lireFichierFacture(stockage, bucket, chemin) {
  let fichier;
  try { fichier = await stockage.lire(bucket, `factures/${chemin}`); } catch (e) {
    const code = codeReserve(e);
    throw new ErreurPorte(503, code, MESSAGES_RESERVE[code]);
  }
  return fichier?.contenu?.length ? fichier : null;
}
