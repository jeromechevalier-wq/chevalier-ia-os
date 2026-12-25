// « Supprimer » une facture d'achat ou un bon de livraison, avec une trace (migration 206) : rien n'est effacé, la pièce est cachée et se remet.
// Ici : la fenêtre de confirmation, le message avec sa voie de retour et la fenêtre « Supprimés ». Aucune règle : la base décide (functions/src/base, fonctions supprimer_* et remettre_*).
import { h, dialogue, toast, valeurManquante } from '../../os/ui.js';
import { dateFr, eurosFacture } from './logique.js';

export const DUREE_RETOUR = 8000;
export const MOTS_SUPPRESSION = Object.freeze({
  supprimer: 'Supprimer',
  supprimes: 'Supprimés',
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

const nomDe = (l) => (l.objet_type === 'bl'
  ? ['Bon de livraison ', l.numero || l.nom_fichier || valeurManquante('Numéro non lu', 'Numéro du bon')]
  : [l.fournisseur || 'Fournisseur non lu', ' · ', l.numero || valeurManquante('Numéro non lu', 'Numéro de la facture')]);

/** La fenêtre « Supprimés » : une ligne par pièce, avec « Remettre ». `remettre(ligne)` : une promesse ; la ligne part quand elle réussit. */
export function ouvrirSupprimes(lignes, remettre) {
  const erreur = h('p', { class: 'erreur', role: 'alert', hidden: true });
  const liste = h('ul', { class: 'liste-supprimes', dataset: { role: 'liste-supprimes' } }, lignes.map((l) => {
    const rang = h('li', { dataset: { role: 'piece-supprimee', piece: l.objet_type, id: l.objet_id } },
      h('div', {}, h('b', {}, nomDe(l)),
        l.montant_ttc === null || l.montant_ttc === undefined ? null : ` · ${eurosFacture(Number(l.montant_ttc), l)}`,
        h('small', { class: 'aide' }, [`Supprimé le ${dateFr(l.supprime_le)} par ${l.supprime_par}`, l.raison].filter(Boolean).join(' · '))),
      h('button', { type: 'button', class: 'bouton bouton-secondaire bouton-petit', dataset: { action: 'remettre' }, onclick: async () => {
        erreur.hidden = true;
        try { await remettre(l); } catch (e) { erreur.textContent = e?.message || MOTS_SUPPRESSION.erreur; erreur.hidden = false; return; }
        rang.remove();
        toast(l.objet_type === 'bl' ? MOTS_SUPPRESSION.bl.remis : MOTS_SUPPRESSION.facture.remise);
      } }, MOTS_SUPPRESSION.remettre));
    return rang;
  }));
  return dialogue({ titre: MOTS_SUPPRESSION.supprimes, classe: 'dialogue-formulaire dialogue-supprimes', contenu: h('div', {}, erreur, liste), boutons: [{ libelle: 'Fermer', valeur: true }] });
}
