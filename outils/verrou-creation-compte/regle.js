// La règle du verrou « avant création de compte » (docs/connexion-sans-google.md). Fonction pure : AUCUN import (son test tourne sur GitHub sans installer ce dossier),
// aucune lecture de base, aucun appel réseau : une panne ou une lenteur ferait échouer les inscriptions.

/** Message de refus : neutre, il ne dit jamais si l'adresse est connue. */
export const MESSAGE_REFUS = "Ce compte ne peut pas être créé de cette façon. Utilisez la connexion Google ou le lien de connexion reçu par e-mail.";

/** Ce qui suit le dernier « : » de event.eventType (« …user.beforeCreate:emailLink » → « emailLink »), sinon ''. Seul champ qui distingue le lien du mot de passe. */
export function methodeDeCreation(eventType) {
  if (typeof eventType !== 'string') return '';
  const i = eventType.lastIndexOf(':');
  return i === -1 ? '' : eventType.slice(i + 1);
}

/** Fabrique l'entrée de la règle à partir de l'événement Firebase (ne lit ni additionalUserInfo.providerId ni credential). */
export function entreeDeLEvenement(event) {
  const donnees = event?.data;
  return {
    methode: methodeDeCreation(event?.eventType),
    emailVerifie: donnees?.emailVerified === true,
    email: typeof donnees?.email === 'string' ? donnees.email : '',
  };
}

/**
 * true = la création passe. Google passe ; un lien envoyé par e-mail passe (le lien prouve la boîte, même si le vrai Firebase envoyait emailVerified à faux) ;
 * une adresse déjà vérifiée à la création passe ; tout le reste est refusé (mot de passe, Microsoft non vérifié, sans adresse, anonyme, méthode absente ou inconnue).
 */
export function creationAutorisee({ methode, emailVerifie, email } = {}) {
  if (methode === 'google.com') return true;
  const adresse = typeof email === 'string' && email.trim() !== '';
  if (methode === 'emailLink' && adresse) return true;
  if (emailVerifie === true && adresse) return true;
  return false;
}
