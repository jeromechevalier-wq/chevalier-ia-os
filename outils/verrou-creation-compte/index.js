// Fonction bloquante « avant création » (Identity Platform). NE FAIT PARTIE NI de functions/ NI de functions-plateforme/ : aucun workflow ne la déploie.
// Installation à la main, par projet : docs/connexion-sans-google.md (section « Le verrou avant création »).
import { beforeUserCreated, HttpsError } from 'firebase-functions/v2/identity';
import { creationAutorisee, entreeDeLEvenement, MESSAGE_REFUS } from './regle.js';

export const verrouCreationCompte = beforeUserCreated({ region: 'europe-west9' }, (event) => {
  if (!creationAutorisee(entreeDeLEvenement(event))) throw new HttpsError('permission-denied', MESSAGE_REFUS); // aucun journal : une adresse n'est jamais écrite
});
