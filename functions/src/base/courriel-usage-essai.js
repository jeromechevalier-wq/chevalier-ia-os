// L'usage « essai » de l'envoi d'un e-mail depuis l'écran (gabarit « fenêtre e-mail », E3) : un e-mail d'essai, sans sujet métier.
// Qui : les comptes titulaires de l'espace seulement. Sujet : aucun (cible vide). Pièces proposées par l'appli : aucune. Pièces ajoutées par la personne : permises. Geste métier : aucun.
// La forme d'un usage est décrite dans courriel-usages.js. Un usage = un fichier à lui + une ligne dans le registre + son mot dans la liste fermée de la base (liste_courriels_usages).
const objetVide = (v) => v !== null && typeof v === 'object' && !Array.isArray(v) && Object.keys(v).length === 0;

export const usageEssai = Object.freeze({
  nom: 'essai',
  /** Les comptes titulaires seulement, contrôlés par le serveur à chaque appel. */
  async peutEnvoyer({ qui, outils }) {
    return typeof outils?.estTitulaire === 'function' && (await outils.estTitulaire(qui)) === true;
  },
  /** Aucun sujet : la cible doit être vide. */
  cible: (cible) => (objetVide(cible) ? {} : null),
  controler: null,
  piecesAjoutees: true,
  geste: null,
});
