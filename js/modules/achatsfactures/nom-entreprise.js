// B7 puis A1 « Accepter ce nom » (22/12/2026, décision du propriétaire de 3 h 01 ; dessin page 3 validé) : sur la ligne « Destinataire » de « Nos contrôles », le nom lu et le
// bouton « Accepter ce nom ». Le clic passe par la porte `alias_client_accepter` { type: 'nom', facture_id, avertissement } : le SERVEUR relit la facture, rejoue le contrôle et prend
// lui-même le nom (journal : qui, quelle facture, malgré quel avertissement). Le nom rejoint les noms acceptés (Réglages › Achats) : cette facture et toutes celles qui portent ce nom
// passent au vert. Nom risqué : le premier clic remplace le bouton, DANS la ligne, par la phrase d'avertissement, « Accepter quand même » et « Annuler » (pas de fenêtre).
// Pas de bouton (le nom lu reste affiché, suivi de « – ⓘ ») : nom du fournisseur de la facture, lecture inversée, compte qui n'a pas le droit, porte des droits muette.
// L'écran ne calcule RIEN : le nom, le risque et l'avertissement viennent du contrôle (`nomAAccepter`, `avertissement`, `sansBouton` : controles.js).
import { h, valeurManquante } from '../../os/ui.js';
import { texteAlias } from '../achatscommun/alias-saisie.js';

export const LIBELLE_ACCEPTER_NOM = 'Accepter ce nom';
export const LIBELLE_ACCEPTER_QUAND_MEME = 'Accepter quand même';
export const LIBELLE_ANNULER_NOM = 'Annuler';
export const LIBELLE_AJOUT_EN_COURS = 'Enregistrement…';
/** « Nom lu : « … » » (le nom tel que la lecture l'a rangé). */
export const phraseNomLu = (nom) => `Nom lu : « ${nom} »`;
/** La phrase d'avertissement, par risque (le premier risque du contrôle). `adresse` : texte VALIDÉ (page 3) ; les trois autres : à remontrer au propriétaire. */
export const AVERTISSEMENTS_NOM = Object.freeze({
  adresse: 'L’adresse lue n’est pas celle de Mon espace. Vérifie sur le PDF que la facture est bien pour l’entreprise. Ce nom sera accepté sur toutes les factures.',
  marque: 'La lecture a peut-être échangé le fournisseur et le destinataire. Vérifie sur le PDF. Ce nom sera accepté sur toutes les factures.',
  forme: 'Même nom, mais autre forme juridique : c’est peut-être une autre société. Ce nom sera accepté sur toutes les factures.',
  rouge: 'Ni ce nom ni cette adresse ne sont ceux de l’entreprise : la facture est peut-être pour quelqu’un d’autre. Ce nom sera accepté sur toutes les factures.',
});
/** Pourquoi le bouton n'est pas proposé (le nom lu reste affiché, suivi de « – ⓘ »). */
export const BULLES_SANS_BOUTON = Object.freeze({
  vendeur: 'Pas de bouton : ce nom est aussi celui du fournisseur de la facture. Vérifie sur le PDF.',
  inverse: 'Pas de bouton : la lecture a sans doute échangé le fournisseur et le destinataire. Corrige le fournisseur de la facture.',
  droits: 'Seul le titulaire de l’espace peut accepter un nom.',
  indisponible: 'Pas disponible pour l’instant : recharge la page dans un instant.',
});
/** La bulle ⓘ du titre « Destinataire » (seulement quand la ligne « Nom lu » est affichée) : les deux gestes de la ligne, « Acquitter » (Acquitter 2) et « Accepter ce nom ». */
export const BULLE_TITRE_DESTINATAIRE = 'Acquitter : c’est bon pour cette facture seulement. Accepter : c’est bon pour cette facture et pour toutes les suivantes.';
/** Le message d'un refus de la porte (texte choisi d'après le code, jamais d'après un message reçu). */
// Relecture Fable de la PR 1309 (C5) : action inconnue (le serveur n'est pas encore republié) = « Pas disponible pour l'instant… », jamais « Réessaie » ; un refus de droits
// (le compte n'est plus titulaire depuis l'ouverture de la page) = le texte des droits de ce bouton.
const CODES_REFUS_NOM = Object.freeze({ action_inconnue: 'alias_indisponible', alias_reserve: 'alias_reserve_accepter' });
export const messageRefusNom = (e) => {
  const code = typeof e?.codeServeur === 'string' ? e.codeServeur : typeof e?.code === 'string' ? e.code : null;
  return texteAlias(CODES_REFUS_NOM[code] ?? code, typeof e?.detail === 'string' ? e.detail : '');
};

/** Le contrôle montre-t-il une ligne « Nom lu » ? (la bulle ⓘ du titre et la demande des droits en dépendent) */
export const montreNomLu = (c) => c?.id === 'destinataire' && typeof c.nomLuDestinataire === 'string' && c.nomLuDestinataire !== '';

/**
 * Le détail sous la phrase du contrôle « Destinataire » : null quand il n'y a rien à montrer.
 * `etat` : { peut (true : la porte dit « peut modifier » ; false : non ; 'panne' : la porte n'a pas répondu ; null : pas encore de réponse), enCours, erreur, ouvert (l'avertissement
 * est déplié) } ; gestes : `accepter(avertissement)`, `ouvrir()`, `annuler()`.
 */
export function dessinAjoutNom(c, { peut = null, enCours = false, erreur = '', ouvert = false } = {}, { accepter, ouvrir, annuler } = {}) {
  if (!montreNomLu(c)) return null;
  const nom = typeof c.nomAAccepter === 'string' && c.nomAAccepter ? c.nomAAccepter : null;
  const ligneNom = (...suite) => h('span', {}, h('span', { class: 'ajout-nom-lu', dataset: { role: 'nom-lu-destinataire' } }, phraseNomLu(c.nomLuDestinataire)), ...suite);
  const manque = (bulle) => [' ', h('span', { dataset: { role: 'sans-bouton-nom' } }, valeurManquante(bulle, LIBELLE_ACCEPTER_NOM))];
  const cadre = (...enfants) => h('div', { class: 'controle-iban-detail controle-ajout-nom', dataset: { role: 'ajout-nom' } }, ...enfants);
  if (!nom) return cadre(ligneNom(...manque(BULLES_SANS_BOUTON[c.sansBouton] ?? BULLES_SANS_BOUTON.vendeur)));
  if (peut === false) return cadre(ligneNom(...manque(BULLES_SANS_BOUTON.droits)));
  if (peut === 'panne') return cadre(ligneNom(...manque(BULLES_SANS_BOUTON.indisponible)));
  if (peut !== true) return cadre(ligneNom());
  const avertissement = typeof c.avertissement === 'string' && AVERTISSEMENTS_NOM[c.avertissement] ? c.avertissement : null;
  const message = erreur ? h('span', { class: 'erreur', role: 'alert', dataset: { role: 'ajout-nom-erreur' } }, erreur) : null;
  if (avertissement && ouvert) {
    return cadre(ligneNom(),
      // Retouche du 22/12/2026 (réponse 2 du propriétaire, retour au dessin page 3) : AUCUN bouton mis en avant. La souris est encore sur la place du bouton cliqué, donc au-dessus
      // de « Accepter quand même » : son survol jaune n'apparaît qu'après un mouvement de la souris (`survolAttendu`, css/achatsfactures.css). Le focus va sur « Annuler » (examiner.js).
      h('div', { class: 'controle-avertissement-nom', role: 'group', 'aria-label': 'Avertissement avant d’accepter ce nom', dataset: { role: 'avertissement-nom', risque: avertissement, survolAttendu: '' },
        onpointermove: (e) => { delete e.currentTarget.dataset.survolAttendu; } },
        h('p', { class: 'controle-avertissement-phrase', dataset: { role: 'avertissement-nom-phrase' } }, AVERTISSEMENTS_NOM[avertissement]),
        h('div', { class: 'groupe-boutons' },
          h('button', { type: 'button', class: 'bouton bouton-secondaire bouton-petit', dataset: { action: 'accepter-nom-quand-meme' }, disabled: enCours, onclick: () => accepter?.(avertissement) },
            enCours ? LIBELLE_AJOUT_EN_COURS : LIBELLE_ACCEPTER_QUAND_MEME),
          h('button', { type: 'button', class: 'bouton bouton-secondaire bouton-petit', dataset: { action: 'annuler-accepter-nom' }, disabled: enCours, onclick: () => annuler?.() }, LIBELLE_ANNULER_NOM))),
      message);
  }
  return cadre(ligneNom(),
    h('button', { type: 'button', class: 'bouton bouton-secondaire bouton-petit', dataset: { action: 'accepter-nom' }, disabled: enCours, onclick: () => (avertissement ? ouvrir?.() : accepter?.(null)) },
      enCours ? LIBELLE_AJOUT_EN_COURS : LIBELLE_ACCEPTER_NOM),
    message);
}
