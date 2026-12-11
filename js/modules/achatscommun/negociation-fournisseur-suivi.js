// Code partagé des modules Achats (Négociations, PR 2a, 07/12/2026 ; en cartes depuis le 11/12/2026) : le suivi de CHAQUE négociation ouverte du cadre du fournisseur : l'état (« À négocier » ou
// « En négociation », lu dans v_discussions : aucune règle d'état ici), les dates, la dernière note, l'origine (facture, prix facturé, prix de référence) et, quand l'hôte fournit `gestes`,
// les actions qui existent déjà : « Noter le résultat » (fenêtre commune) et « Noter un suivi » (la note seule). Donnée manquante : « – » suivi du ⓘ.
import { h, icone, valeurManquante } from '../../os/ui.js';
import { lien } from '../../os/router.js';
import { formater } from './formats-prix.js';
import { jjmm } from './qui-quand.js';
import { libelleEtatDiscussion } from './negociations.js';
import { TEXTES as TEXTES_NEGOCIER, TEXTES_CONTACT, discussionEnCours, enDiscussion, noteSuiviVisible, numeroFacture } from './a-negocier.js';

export const TEXTES_SUIVI = Object.freeze({
  etatIllisible: 'L’état de cette négociation n’a pas pu être lu : les boutons reviennent quand la lecture marche.',
  pasInstalle: 'Pas disponible pour l’instant : la mise à jour « À négocier » n’est pas encore installée dans la base de cette maison.',
  dateContact: 'Date du contact non lue : la négociation est marquée contactée sans date.',
  sansFacture: 'Article décidé sans facture d’origine.',
  sansFactureNiReference: 'Article décidé sans facture d’origine : pas de prix facturé ni de prix de référence à montrer.',
  champ: 'Noter un suivi',
  enregistrer: 'Enregistrer la note',
  ouvrirFacture: 'Ouvrir la facture',
});

/**
 * La négociation ouverte d'une ligne du cadre, lue dans v_discussions (`discussions` : { lecture: 'ok'|'absente'|'panne', lignes }). Rend { d, raison } : `d` null quand l'état ne peut pas
 * être montré, `raison` étant alors la phrase du ⓘ. Jamais d'état deviné.
 */
export function etatDeLigne(discussions, ligne) {
  const manque = (raison) => ({ d: null, raison });
  if (!discussions || discussions.lecture === 'panne') return manque(TEXTES_SUIVI.etatIllisible);
  if (discussions.lecture === 'absente') return manque(TEXTES_SUIVI.pasInstalle);
  const d = discussionEnCours((discussions.lignes ?? []).map(enDiscussion).filter((x) => x?.decision_id === ligne.decision_id), ligne.article_fournisseur_id);
  return d && (d.etat === 'a_negocier' || d.etat === 'en_discussion') ? { d, raison: '' } : manque(TEXTES_SUIVI.etatIllisible);
}

/** La ligne telle que la lit la fenêtre « Contacter le fournisseur » : la négociation (v_negociations) et sa discussion (v_discussions) jointes. */
export const ligneContact = (ligne, d) => ({ ...ligne, ...d, etat: ligne.etat, prix_avant: ligne.prix_avant, etat_discussion: d.etat, discussion: d });

/** La pastille d'état, à côté du nom de l'article (la date du contact est écrite une seule fois, avec les autres dates). */
export function pastilleEtat({ d, raison }) {
  if (!d) return h('span', { dataset: { role: 'etat-negociation' } }, valeurManquante(raison, 'État de la négociation'));
  return h('span', { dataset: { role: 'etat-negociation' } },
    h('span', { class: `ct-pastille ct-pastille-${d.etat === 'en_discussion' ? 'discussion' : 'negocier'}`, dataset: { role: 'pastille-etat', etat: d.etat } }, libelleEtatDiscussion(d.etat)));
}

/** « contacté le 04/12 » d'une négociation contactée ; « contacté le – ⓘ » sans date ; null sinon. */
export function contacteLe({ d }) {
  if (d?.etat !== 'en_discussion') return null;
  return h('span', { dataset: { role: 'contacte-le' } }, 'contacté le ', jjmm(d.contacte_le) || valeurManquante(TEXTES_SUIVI.dateContact, 'Date du contact'));
}

/**
 * L'origine : { court, noeud }. Sans facture d'origine ni prix de référence : « Facture d'origine : – ⓘ » (une seule cause, un seul ⓘ), assez courte (`court`) pour suivre les dates.
 * Avec une facture : la ligne complète et « Ouvrir la facture ».
 */
export function origine({ d, raison }) {
  const bloc = (court, ...enfants) => ({ court, noeud: h(court ? 'span' : 'p', { class: 'nf-origine', dataset: { role: 'origine' } }, enfants) });
  if (!d) return bloc(false, 'Origine : ', valeurManquante(raison, 'Origine de la négociation'));
  const prix = (v, pourquoi, libelle) => (v !== null ? formater(v, 'prix') : valeurManquante(pourquoi, libelle));
  if (!d.facture_origine_id) {
    const sansReference = d.prix_reference_garde === null;
    return bloc(sansReference, sansReference ? 'facture d’origine : ' : 'Facture d’origine : ',
      valeurManquante(sansReference ? TEXTES_SUIVI.sansFactureNiReference : TEXTES_SUIVI.sansFacture, 'Facture d’origine'),
      sansReference ? null : [' · référence ', formater(d.prix_reference_garde, 'prix')]);
  }
  return bloc(false, `Facture n° ${numeroFacture(d.facture_origine_numero)}${d.facture_origine_date ? ` du ${jjmm(d.facture_origine_date)}` : ''} · facturé `, prix(d.prix_facture_origine, TEXTES_CONTACT.prixInconnu, 'Prix facturé'),
    ' · référence ', prix(d.prix_reference_garde, TEXTES_CONTACT.sansReference, 'Prix de référence'), ' · ',
    h('a', { class: 'ct-lien', href: lien(`achatsfactures/examiner/${d.facture_origine_id}`), dataset: { role: 'ouvrir-facture' } }, TEXTES_SUIVI.ouvrirFacture));
}

/**
 * Les actions d'UN article : résultat et note (le contact est groupé, au-dessus des cartes). « Noter un suivi » ouvre le champ et « Enregistrer la note » (il reste ouvert quand une saisie
 * attend : `ouverts` et `brouillons` survivent aux redessins). État illisible : tout est grisé (la raison est dans le ⓘ de la pastille).
 */
export function actionsArticle({ ligne, etat, brouillons, ouverts, surResultat, surSuivi }) {
  const { d } = etat;
  const id = ligne.decision_id;
  const discussion = d?.etat === 'en_discussion';
  const resultat = !d || discussion
    ? h('button', { type: 'button', class: 'bouton bouton-secondaire bouton-petit', disabled: !d, dataset: { action: 'noter-resultat', decision: id }, onclick: () => { void surResultat(ligne, d); } }, icone('handshake', { taille: 16 }), TEXTES_NEGOCIER.noterResultat)
    : h('button', { type: 'button', class: 'ct-lien', dataset: { action: 'noter-resultat', decision: id }, onclick: () => { void surResultat(ligne, d); } }, TEXTES_NEGOCIER.noterResultat);
  const champ = h('textarea', { class: 'champ', rows: 1, id: `nf-suivi-${id}`, disabled: !d, dataset: { champ: 'suivi', decision: id } });
  champ.value = brouillons.get(id) ?? '';
  const enregistrer = h('button', { type: 'button', class: 'bouton bouton-secondaire bouton-petit', disabled: !d || !champ.value.trim(), dataset: { action: 'enregistrer-suivi', decision: id }, onclick: () => { void surSuivi(ligne, enregistrer); } }, TEXTES_SUIVI.enregistrer);
  champ.addEventListener('input', () => { brouillons.set(id, champ.value); enregistrer.disabled = !champ.value.trim(); });
  const zone = h('div', { class: 'nf-suivi', id: `nf-suivi-zone-${id}`, hidden: !(ouverts.has(id) || champ.value) },
    h('label', { class: 'nf-sous', for: `nf-suivi-${id}` }, TEXTES_SUIVI.champ), champ, enregistrer);
  const ouvrir = h('button', { type: 'button', class: 'bouton bouton-secondaire bouton-petit', disabled: !d, 'aria-controls': zone.id, 'aria-expanded': String(!zone.hidden), dataset: { action: 'ouvrir-suivi', decision: id },
    onclick: () => {
      zone.hidden = !zone.hidden;
      ouvrir.setAttribute('aria-expanded', String(!zone.hidden));
      if (zone.hidden) ouverts.delete(id); else { ouverts.add(id); champ.focus(); }
    } }, TEXTES_SUIVI.champ);
  return h('div', { class: 'nf-gestes', dataset: { role: 'gestes' } }, h('div', { class: 'nf-gestes-boutons' }, resultat, ouvrir), zone);
}
