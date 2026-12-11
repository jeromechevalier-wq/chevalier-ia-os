// Code partagé des modules Achats (Négociations, PR 2a, 07/12/2026) : les mots du suivi d'une négociation ouverte (état illisible, date du contact, facture d'origine…), la lecture de sa
// discussion dans v_discussions (`etatDeLigne`, aucune règle d'état ici) et la ligne telle que la lit la fenêtre « Contacter le fournisseur » (`ligneContact`). L'affichage du cadre est dans
// negociation-fournisseur-simple-vue.js.
import { discussionEnCours, enDiscussion } from './a-negocier.js';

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
