// Code partagé des modules Achats (Négociations, PR 2a, 07/12/2026) : les GESTES du cadre « À négocier chez ce fournisseur » (fiche commune), un seul objet pour les trois hôtes
// (écran Fournisseurs, volet de Factures, onglet Fournisseurs du Tableau de bord). Aucune règle ni porte nouvelle : les helpers communs de a-negocier-donnees.js (`geste`, `noterSuivi`,
// lecture de l'agence et de la hausse). `client` et `actions` sont facultatifs (valeur ou fonction) ; sans eux, ils sont chargés à la demande par os/acces-base.
import { geste, noterSuivi, lireAgenceFacture, lireHausseArticle } from './a-negocier-donnees.js';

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
    lireNomEntreprise: () => lireNomEntreprise(),
  };
}
