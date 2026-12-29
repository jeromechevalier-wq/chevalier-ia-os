// « Supprimer » une facture d'achat ou un bon de livraison, avec une trace (migration 206) : rien n'est effacé, la pièce est cachée et se remet.
// Ici : la fenêtre de confirmation et le message avec sa voie de retour (une pièce supprimée se remet aussi depuis l'écran « Historique »). Aucune règle : la base décide (functions/src/base, fonctions supprimer_* et remettre_*).
import { h, dialogue, toast } from '../../os/ui.js';

export const DUREE_RETOUR = 8000;
export const MOTS_SUPPRESSION = Object.freeze({
  supprimer: 'Supprimer',
  remettre: 'Remettre',
  pourquoi: 'Pourquoi ? (facultatif)',
  facture: { titre: 'Supprimer la facture ?', phrase: 'Elle ne comptera plus nulle part. Tu confirmes ?', fait: 'Facture supprimée', remise: 'Facture remise' },
  bl: { titre: 'Supprimer le bon de livraison ?', phrase: 'Il ne sera plus proposé ni lié à une facture. Tu confirmes ?', fait: 'Bon de livraison supprimé', remis: 'Bon de livraison remis' },
  annuler: 'Annuler',
  erreur: 'Ça n’a pas marché : réessaie.',
});
/** La fenêtre « Supprimer … ? » : rend { raison } si la personne confirme, sinon null. `quoi` : 'facture' ou 'bl'. */
export async function demanderSuppression(quoi, nom) {
  const m = MOTS_SUPPRESSION[quoi];
  const champ = h('input', { type: 'text', class: 'champ', maxlength: 200, autocomplete: 'off', dataset: { champ: 'raison-suppression' } });
  const ok = await dialogue({
    titre: m.titre, classe: 'dialogue-formulaire',
    contenu: h('div', {}, h('p', {}, h('b', {}, nom)), h('p', {}, m.phrase), h('label', { class: 'raison-suppression' }, MOTS_SUPPRESSION.pourquoi, champ)),
    boutons: [{ libelle: MOTS_SUPPRESSION.annuler, valeur: false }, { libelle: MOTS_SUPPRESSION.supprimer, valeur: true, style: 'principal' }],
  });
  if (ok !== true) return null;
  const raison = champ.value.trim();
  return raison ? { raison } : {};
}

/** « … supprimé », avec la voie de retour pendant 8 secondes. `remettre` : une promesse ; son refus est dit. */
export function direSupprime(quoi, remettre) {
  toast(MOTS_SUPPRESSION[quoi].fait, { duree: DUREE_RETOUR, action: { libelle: MOTS_SUPPRESSION.annuler, surClic: () => { remettre().catch((e) => toast(e?.message || MOTS_SUPPRESSION.erreur, { type: 'erreur' })); } } });
}
