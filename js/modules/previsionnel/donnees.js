// Données du module Prévisionnel (PR 6) : TOUT passe par les actions `previsionnel_*` de la porte (jamais une table ni une vue en direct : le tableau contient des salaires ; jamais
// `js/os/actions-metier.js`, réservé aux Achats). Aucun appel réseau n'est écrit ici : `client` est donné (l'écran prend celui de js/os/acces-base.js ; les tests, un faux réseau).
// Aucune règle métier : le serveur lit le fichier, rapproche les lignes et dit pourquoi une case manque.
import { ACTIONS } from './logique.js';

const valeur = (x) => (typeof x === 'function' ? x() : x);

/** @param {{ client: object|Function }} dep */
export function creerDonnees({ client }) {
  const action = (nom, corps) => valeur(client).action(nom, corps);
  return {
    /** L'état d'un mois (`mois` : 1 à 12, ou rien = le premier mois à faire ; `annee` : rien = l'année du dernier fichier). */
    lireEtat: ({ annee = null, mois = null } = {}) => action(ACTIONS.lireEtat, { ...(annee ? { annee } : {}), ...(mois ? { mois } : {}) }),
    /** Dépose le fichier (`contenu` en base64). `confirmerAncien` : « Continuer quand même » après l'alerte « ce fichier semble ancien ». */
    deposerFichier: ({ nom, contenu, confirmerAncien = false }) => action(ACTIONS.deposerFichier, { nom, contenu, ...(confirmerAncien ? { confirmer_ancien: true } : {}) }),
    /** Réponse à une case changée dans le fichier : 'c_est_bon' ou 'revenir' (`confirme` : après l'avertissement d'un mois déjà validé). */
    repondreRetouche: ({ changementId, reponse, confirme = false }) => action(ACTIONS.confirmerFichier, { changement_id: changementId, reponse, ...(confirme ? { confirme: true } : {}) }),
    /** Le fichier rempli : { nom, contenu (base64), avertissements } ou { aucun_fichier: true }. */
    telecharger: ({ annee = null } = {}) => action(ACTIONS.telecharger, annee ? { annee } : {}),
  };
}
