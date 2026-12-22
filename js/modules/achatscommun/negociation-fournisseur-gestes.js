// Code partagé des modules Achats (Négociations, PR 2a, 07/12/2026) : les GESTES du cadre « À négocier chez ce fournisseur » (fiche commune), un seul objet pour les trois hôtes
// (écran Fournisseurs, volet de Factures, onglet Fournisseurs du Tableau de bord). Aucune règle ni porte nouvelle : les helpers communs de a-negocier-donnees.js (`geste`, `noterSuivi`,
// lecture de l'agence et de la hausse). `client` et `actions` sont facultatifs (valeur ou fonction) ; sans eux, ils sont chargés à la demande par os/acces-base.
import { geste, noterSuivi, lireAgenceFacture, lireHausseArticle } from './a-negocier-donnees.js';
import { lireFacturesHausse } from './negociation-message-donnees.js';

const PAS_DISPONIBLE = 'Pas disponible pour l’instant.';
/** Un appel de porte de N1/N2 : une base qui n'a pas encore la migration répond `pas_installe` : un message vrai, la saisie reste. */
async function porte(nom, corps, actions) {
  let a = actions;
  if (!a) { const m = await import('../../os/acces-base.js'); await m.connexionPrete(); a = m.actionsBase(); }
  try { return await a.appelerActionMetier(nom, corps); } catch (e) {
    if (e?.codeServeur === 'pas_installe' || e?.code === 'pas_installe') { const r = new Error(PAS_DISPONIBLE); r.code = 'pas_installe'; throw r; }
    throw e;
  }
}
const valeur = (x) => (typeof x === 'function' ? x() : x);

/** Le nom officiel de l'entreprise de l'espace, pour signer le texte de contact ; illisible ou non renseigné : ''. Ne lève jamais. */
export async function lireNomEntreprise(lireIdentite) {
  try {
    const lire = lireIdentite ?? (await import('../../os/identite-legale-donnees.js')).lireIdentiteLegale;
    return String((await lire()).raison_sociale ?? '').trim();
  } catch { return ''; }
}

export function creerGestesNegociation({ client, actions } = {}) {
  return {
    contacter: (corps) => geste('noter_contact_decision', corps, valeur(actions)),
    noterResultat: (corps) => geste('noter_resultat_decision', corps, valeur(actions)),
    noterSuivi: (corps) => noterSuivi(corps, valeur(actions)),
    lireAgence: (factureId) => lireAgenceFacture(factureId, valeur(client)),
    lireHausse: (articleId) => lireHausseArticle(articleId, valeur(client)),
    lireFactures: (items) => lireFacturesHausse(items, valeur(client)),
    lireNomEntreprise: () => lireNomEntreprise(),
    // N1 : les contacts du fournisseur
    ajouterContact: (corps) => porte('ajouter_contact_fournisseur', corps, valeur(actions)),
    modifierContact: (corps) => porte('modifier_contact_fournisseur', corps, valeur(actions)),
    retirerContact: (corps) => porte('retirer_contact_fournisseur', corps, valeur(actions)),
    remettreContact: (corps) => porte('remettre_contact_fournisseur', corps, valeur(actions)),
    // N2 : un appel, le message copié, l'annulation, la décision d'une hausse (« Négocier », « Accepter »)
    noterAppel: (corps) => porte('noter_appel_fournisseur', corps, valeur(actions)),
    noterContactsGroupes: (corps) => porte('noter_contacts_groupes', corps, valeur(actions)),
    annulerContactsGroupes: (corps) => porte('annuler_contacts_groupes', corps, valeur(actions)),
    deciderHausse: (corps) => porte('decider_hausse', corps, valeur(actions)),
    // 118 (NG1) : 1 à 25 hausses acceptées d'un coup, tout ou rien (la porte accepter_hausses, gardée pour l'assistant) ; plus aucun bouton à l'écran depuis le 22/12/2026
    accepterHausses: (corps) => porte('accepter_hausses', corps, valeur(actions)),
  };
}
