// Écritures du module Articles : TOUTES passent par les actions métier (js/os/acces-base.js > actionsBase : porte de la base depuis la PR A1 du 29/11/2026,
// webhook avec un ticket neuf pour une base Supabase). Seules les suggestions de l'IA passent encore par n8n.
// Jamais d'écriture directe dans la base depuis le navigateur. Les corps des appels sont fabriqués par logique.js (testés).
import { actionsBase, connexionPrete } from '../../os/acces-base.js';
import { invaliderDictionnaire } from './donnees.js';
import { corpsAnnulationRefus, corpsCreationReference, corpsDefaireGroupe, corpsDissociation, corpsOubliRefus, corpsRefus, corpsRenommage, corpsSansEquivalent, corpsValidation } from './logique.js';

async function appeler(action, champs) {
  await connexionPrete();
  return actionsBase().appelerActionMetier(action, champs);
}

/** 062 (nom court) : le nom court d'un article fournisseur (seul champ permis ; vide ou null = retour à la vraie désignation). Le dictionnaire se relit et les écrans ouverts se redessinent. */
export async function modifierNomCourtArticle(id, nomCourt) {
  await appeler('modifier_article_fournisseur', { id, champs: { nom_court: nomCourt } });
  await invaliderDictionnaire();
}
export const creerArticleReference = (nom, unite) => appeler('creer_article_reference', corpsCreationReference(nom, unite));
export const validerRapprochement = (articleFournisseurId, articleReferenceId, coefficient) => appeler('valider_rapprochement', corpsValidation(articleFournisseurId, articleReferenceId, coefficient));
export const refuserSuggestion = (articleFournisseurId) => appeler('refuser_suggestion', corpsRefus(articleFournisseurId));
/**
 * A57 : « Annuler » juste après un refus (bandeau de 8 secondes). L'écran renvoie la suggestion qu'il avait lue (même article interne, même coefficient)
 * et elle revient, suggérée par l'IA ; 040 : la base archive aussi le refus de la paire. Plus de « Reprendre ».
 */
export const annulerRefusSuggestion = (articleFournisseurId, articleReferenceId, coefficient) =>
  appeler('annuler_refus_suggestion', corpsAnnulationRefus(articleFournisseurId, articleReferenceId, coefficient));
/** 040 : « Autoriser l’IA à le reproposer » : la base archive le refus en cours de la paire ; l'IA pourra la reproposer. Base Supabase : refus « non_disponible ». */
export const oublierRefus = (articleFournisseurId, articleReferenceId) =>
  appeler('oublier_refus_suggestion', corpsOubliRefus(articleFournisseurId, articleReferenceId));

/** Dissocie un rapprochement VALIDÉ : l'article redevient « à rapprocher ». */
export const dissocierRapprochement = (articleFournisseurId) => appeler('dissocier_rapprochement', corpsDissociation(articleFournisseurId));
/**
 * A75 : marque UN article libre « Sans équivalent » (migration 035, porte seulement) : la base crée (ou reprend) son article interne et le rapprochement validé,
 * coefficient 1. Rend { ok, article_reference_id }. Base Supabase : refus « non_disponible ». « Annuler » = dissocierRapprochement.
 */
export const marquerSansEquivalent = (articleFournisseurId) => appeler('marquer_sans_equivalent', corpsSansEquivalent(articleFournisseurId));
/** A43 b : défait TOUT un groupe (tous les articles validés de la référence) en UN appel. Base Supabase : refus « non_disponible » (l'écran fait alors la série d'avant). */
export const defaireGroupe = (articleReferenceId, articleFournisseurIds) => appeler('defaire_groupe', corpsDefaireGroupe(articleReferenceId, articleFournisseurIds));
/** Renomme un article de référence (même identifiant : les articles déjà liés suivent). Refus « nom_deja_pris » (code de l'erreur) si une autre référence porte ce nom. */
export const renommerReference = (articleReferenceId, nom) => appeler('renommer_reference', corpsRenommage(articleReferenceId, nom));

/** C3-2a (097) : AJOUTE une note à un article interne (une note n'est jamais réécrite) ; la date et l'auteur sont posés par la base. Base sans 097 : refus « pas_installe » ; Supabase : « non_disponible ». */
export const ajouterNoteArticle = (articleReferenceId, texte) => appeler('ajouter_note_article_reference', { article_reference_id: articleReferenceId, texte });
/** C3-2a (097) : change l'unité de référence d'un article interne (seul chemin : la fonction de la base ; elle ne touche ni coefficients ni unités lues sur les factures). */
export const changerUniteReference = (articleReferenceId, uniteReference) => appeler('changer_unite_reference', { id: articleReferenceId, unite_reference: uniteReference });

/** L'IA propose des GROUPES d'au moins 2 articles (jamais validés). Base Supabase : le webhook n8n d'avant (peut durer plusieurs minutes). */
export async function demanderSuggestions() {
  await connexionPrete();
  return actionsBase().demanderSuggestions();
}
/**
 * 090 (SIA) : les suggestions par la porte du serveur (base Cloud SQL). `null` = cette base n'a pas la porte (Supabase : l'écran garde `demanderSuggestions`).
 * Rend les quatre gestes { etat, lancer, continuer, arreter } que la boucle de suggestions-ia.js appelle ; chacun rend le corps de la porte `{ ok, passe, … }`.
 */
export async function suggestionsParLaPorte() {
  await connexionPrete();
  const a = actionsBase();
  if (typeof a.suggestionsParLaPorteDisponible !== 'function' || !a.suggestionsParLaPorteDisponible()) return null;
  return {
    etat: (id) => a.suggestionsParLaPorte('etat', id), lancer: () => a.suggestionsParLaPorte('lancer'),
    continuer: (id) => a.suggestionsParLaPorte('continuer', id), arreter: (id) => a.suggestionsParLaPorte('arreter', id),
  };
}
/** 090 (SIA) : « C'est un article » : l'article de cette ligne revient dans la liste (rien n'est supprimé, tout est réversible). Base Supabase : refus « non_disponible ». */
export async function choisirNatureArticle(articleFournisseurId, nature = 'article') {
  await connexionPrete();
  return actionsBase().choisirNature(articleFournisseurId, nature);
}
