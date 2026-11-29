// Écritures du module Articles : TOUTES passent par les actions métier (js/os/acces-base.js > actionsBase : porte de la base depuis la PR A1 du 29/11/2026,
// webhook avec un ticket neuf pour une base Supabase). Seules les suggestions de l'IA passent encore par n8n.
// Jamais d'écriture directe dans la base depuis le navigateur. Les corps des appels sont fabriqués par logique.js (testés).
import { actionsBase, connexionPrete } from '../../os/acces-base.js';
import { corpsAnnulationRefus, corpsCreationReference, corpsDissociation, corpsRefus, corpsRenommage, corpsValidation } from './logique.js';

async function appeler(action, champs) {
  await connexionPrete();
  return actionsBase().appelerActionMetier(action, champs);
}

export const creerArticleReference = (nom, unite) => appeler('creer_article_reference', corpsCreationReference(nom, unite));
export const validerRapprochement = (articleFournisseurId, articleReferenceId, coefficient) => appeler('valider_rapprochement', corpsValidation(articleFournisseurId, articleReferenceId, coefficient));
export const refuserSuggestion = (articleFournisseurId) => appeler('refuser_suggestion', corpsRefus(articleFournisseurId));
/**
 * A57 : « Annuler » juste après un refus (bandeau de 8 secondes). La base ne garde plus de refus : l'écran renvoie la suggestion qu'il avait lue
 * (même article interne, même coefficient) et elle revient, suggérée par l'IA. Plus de « Reprendre » (plus d'état « Refusé »).
 */
export const annulerRefusSuggestion = (articleFournisseurId, articleReferenceId, coefficient) =>
  appeler('annuler_refus_suggestion', corpsAnnulationRefus(articleFournisseurId, articleReferenceId, coefficient));

/** Dissocie un rapprochement VALIDÉ : l'article redevient « à rapprocher ». */
export const dissocierRapprochement = (articleFournisseurId) => appeler('dissocier_rapprochement', corpsDissociation(articleFournisseurId));
/** Renomme un article de référence (même identifiant : les articles déjà liés suivent). Refus « nom_deja_pris » (code de l'erreur) si une autre référence porte ce nom. */
export const renommerReference = (articleReferenceId, nom) => appeler('renommer_reference', corpsRenommage(articleReferenceId, nom));

/** L'IA propose des GROUPES d'au moins 2 articles (jamais validés). Peut durer plusieurs minutes. */
export async function demanderSuggestions() {
  await connexionPrete();
  return actionsBase().demanderSuggestions();
}
