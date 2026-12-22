// B7 (22/12/2026, dessin validé par le propriétaire) : sur la ligne « Destinataire » de « Nos contrôles », quand le contrôle est orange « l'adresse correspond, mais le nom lu
// est différent » : le nom lu et le bouton « Ajouter aux noms de l'entreprise ». Le clic passe par la porte `alias_client_ajouter` (origine « facture », journal : qui, par où) ;
// le nom rejoint les autres noms de l'entreprise (Réglages > Achats) et le contrôle de cette facture et de toutes celles qui portent ce nom passe au vert.
// Jamais d'ajout sans le clic d'une personne. Pas de bouton quand la porte dit que ce compte ne peut pas modifier les noms (compte lecteur, non titulaire) ou n'a pas répondu.
// L'écran ne calcule RIEN : le nom vient du contrôle (`nomAAjouter`, controles.js). Ici : la mise en forme, le texte et l'état du bouton.
import { h, valeurManquante } from '../../os/ui.js';
import { texteAlias } from '../achatscommun/alias-saisie.js';

export const LIBELLE_AJOUTER_NOM = 'Ajouter aux noms de l’entreprise';
export const LIBELLE_AJOUT_EN_COURS = 'Enregistrement…';
/** « Nom lu : « … » » (le nom tel que la lecture l'a rangé). */
export const phraseNomLu = (nom) => `Nom lu : « ${nom} »`;
/** Pourquoi le bouton n'est pas proposé (le nom lu reste affiché, suivi de « – ⓘ ») : `sansBouton` du contrôle (controles.js). */
export const BULLES_SANS_BOUTON = Object.freeze({
  adresse: 'Pas de bouton : l’adresse lue n’est pas exactement celle de Mon espace (rue et code postal). Vérifie sur le PDF ; si ce nom est bien celui de l’entreprise, ajoute-le dans Réglages › Achats, carte « Noms de l’entreprise sur les factures ».',
  marque: 'Pas de bouton : la lecture a peut-être échangé le fournisseur et le destinataire. Vérifie sur le PDF ; si ce nom est bien celui de l’entreprise, ajoute-le dans Réglages › Achats.',
  vendeur: 'Pas de bouton : ce nom est aussi celui du fournisseur de la facture. Vérifie sur le PDF.',
});
/** Le message d'un refus de la porte (texte choisi d'après le code, jamais d'après un message reçu). */
export const messageRefusNom = (e) => texteAlias(typeof e?.codeServeur === 'string' ? e.codeServeur : typeof e?.code === 'string' ? e.code : null, typeof e?.detail === 'string' ? e.detail : '');

/**
 * Le détail sous la phrase du contrôle « Destinataire » : null quand il n'y a rien à proposer.
 * `etat` : { peut (la porte a dit « peut modifier »), enCours, erreur } ; `ajouter(nom)` : le geste.
 */
export function dessinAjoutNom(c, { peut = false, enCours = false, erreur = '' } = {}, { ajouter } = {}) {
  if (c?.id !== 'destinataire') return null;
  const nom = typeof c.nomAAjouter === 'string' && c.nomAAjouter ? c.nomAAjouter : null;
  const lu = nom ?? (typeof c.nomLuDestinataire === 'string' && c.nomLuDestinataire ? c.nomLuDestinataire : null);
  if (!lu) return null;
  if (!nom) {
    return h('div', { class: 'controle-iban-detail controle-ajout-nom', dataset: { role: 'ajout-nom' } },
      h('span', {}, h('span', { class: 'ajout-nom-lu', dataset: { role: 'nom-lu-destinataire' } }, phraseNomLu(lu)), ' ',
        h('span', { dataset: { role: 'sans-bouton-nom' } }, valeurManquante(BULLES_SANS_BOUTON[c.sansBouton] ?? BULLES_SANS_BOUTON.adresse, LIBELLE_AJOUTER_NOM))));
  }
  return h('div', { class: 'controle-iban-detail controle-ajout-nom', dataset: { role: 'ajout-nom' } },
    h('span', { class: 'ajout-nom-lu', dataset: { role: 'nom-lu-destinataire' } }, phraseNomLu(nom)),
    peut ? h('button', { type: 'button', class: 'bouton bouton-secondaire bouton-petit', dataset: { action: 'ajouter-nom-entreprise' }, disabled: enCours, onclick: () => ajouter?.(nom) },
      enCours ? LIBELLE_AJOUT_EN_COURS : LIBELLE_AJOUTER_NOM) : null,
    erreur ? h('span', { class: 'erreur', role: 'alert', dataset: { role: 'ajout-nom-erreur' } }, erreur) : null);
}
