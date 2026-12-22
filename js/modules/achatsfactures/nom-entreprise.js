// B7 (22/12/2026, dessin validé par le propriétaire) : sur la ligne « Destinataire » de « Nos contrôles », quand le contrôle est orange « l'adresse correspond, mais le nom lu
// est différent » : le nom lu et le bouton « Ajouter aux noms de l'entreprise ». Le clic passe par la porte `alias_client_ajouter` (origine « facture », journal : qui, par où) ;
// le nom rejoint les autres noms de l'entreprise (Réglages > Achats) et le contrôle de cette facture et de toutes celles qui portent ce nom passe au vert.
// Jamais d'ajout sans le clic d'une personne. Pas de bouton quand la porte dit que ce compte ne peut pas modifier les noms (compte lecteur, non titulaire) ou n'a pas répondu.
// L'écran ne calcule RIEN : le nom vient du contrôle (`nomAAjouter`, controles.js). Ici : la mise en forme, le texte et l'état du bouton.
import { h } from '../../os/ui.js';
import { texteAlias } from '../achatscommun/alias-saisie.js';

export const LIBELLE_AJOUTER_NOM = 'Ajouter aux noms de l’entreprise';
export const LIBELLE_AJOUT_EN_COURS = 'Enregistrement…';
/** « Nom lu : « … » » (le nom tel que la lecture l'a rangé). */
export const phraseNomLu = (nom) => `Nom lu : « ${nom} »`;
/** Le message d'un refus de la porte (texte choisi d'après le code, jamais d'après un message reçu). */
export const messageRefusNom = (e) => texteAlias(typeof e?.codeServeur === 'string' ? e.codeServeur : typeof e?.code === 'string' ? e.code : null, typeof e?.detail === 'string' ? e.detail : '');

/**
 * Le détail sous la phrase du contrôle « Destinataire » : null quand il n'y a rien à proposer.
 * `etat` : { peut (la porte a dit « peut modifier »), enCours, erreur } ; `ajouter(nom)` : le geste.
 */
export function dessinAjoutNom(c, { peut = false, enCours = false, erreur = '' } = {}, { ajouter } = {}) {
  if (c?.id !== 'destinataire' || typeof c.nomAAjouter !== 'string' || !c.nomAAjouter) return null;
  const nom = c.nomAAjouter;
  return h('div', { class: 'controle-iban-detail controle-ajout-nom', dataset: { role: 'ajout-nom' } },
    h('span', { class: 'ajout-nom-lu', dataset: { role: 'nom-lu-destinataire' } }, phraseNomLu(nom)),
    peut ? h('button', { type: 'button', class: 'bouton bouton-secondaire bouton-petit', dataset: { action: 'ajouter-nom-entreprise' }, disabled: enCours, onclick: () => ajouter?.(nom) },
      enCours ? LIBELLE_AJOUT_EN_COURS : LIBELLE_AJOUTER_NOM) : null,
    erreur ? h('span', { class: 'erreur', role: 'alert', dataset: { role: 'ajout-nom-erreur' } }, erreur) : null);
}
