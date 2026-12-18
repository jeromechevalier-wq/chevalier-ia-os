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
    /** Écrire un montant (centimes entiers, ou null = case vidée). `ancienneVue` : ce que l'écran montrait (la base dit « valeur changée entre-temps » sinon). `confirme` : après l'avertissement d'un mois déjà validé. */
    changerMontant: ({ ligneId, mois, montant, ancienneVue = null, confirme = false }) => action(ACTIONS.changerMontant, { ligne_id: ligneId, mois, montant, ancienne_vue: ancienneVue, ...(confirme ? { confirme: true } : {}) }),
    /** Remettre la valeur lue (un changement de plus : rien ne s'efface). */
    revenirValeurLue: ({ ligneId, mois, confirme = false }) => action(ACTIONS.revenirValeurLue, { ligne_id: ligneId, mois, ...(confirme ? { confirme: true } : {}) }),
    /** L'historique d'une case : { changements: [{ ancienne, nouvelle, genre, quand, qui, par_ou… }] }, le plus récent d'abord. */
    lireHistoriqueCase: ({ ligneId, mois }) => action(ACTIONS.historiqueCase, { ligne_id: ligneId, mois }),
    validerMois: ({ annee, mois }) => action(ACTIONS.validerMois, { annee, mois }),
    rouvrirMois: ({ annee, mois }) => action(ACTIONS.rouvrirMois, { annee, mois }),
    /** Un document du mois (`contenu` en base64) : `genre` 'bulletin' ou 'balance', `mois` 1 à 12. Rend { etat, lecture, mois_range?, avertissements } : doublon, autre mois, nombre de cases remplies… */
    deposerDocument: ({ genre, nom, contenu, annee, mois, confirme = false }) => action(ACTIONS.deposerDocument, { genre, nom, contenu, annee, mois, ...(confirme ? { confirme: true } : {}) }),
    /** Retire un document : le fichier est gardé de côté, ses valeurs lues ne comptent plus (une correction à la main reste). */
    retirerDocument: ({ documentId, confirme = false }) => action(ACTIONS.retirerDocument, { document_id: documentId, ...(confirme ? { confirme: true } : {}) }),
    /** « Garder celui-ci » : le document devient le document utilisé, l'autre (du même mois) est mis de côté. */
    choisirDoublon: ({ documentId, confirme = false }) => action(ACTIONS.choisirDoublon, { document_id: documentId, ...(confirme ? { confirme: true } : {}) }),
    /** Le mois réel d'une balance rangée « autre mois » : { mois_reel: { annee, mois } | null } (lu dans le fichier gardé, à la demande). */
    lireMoisDocument: ({ documentId }) => action(ACTIONS.lireMoisDocument, { document_id: documentId }),
    /** Le document tel qu'il est rangé : { nom, mime, contenu (base64) }. C'est la SEULE façon d'obtenir un PDF (jamais un lien). */
    lireDocument: ({ documentId }) => action(ACTIONS.lireDocument, { document_id: documentId }),
    /** D'où vient une case : { source, document, precedent, calcul, valeur, valeur_lue, corrigee, reperes: [{ page, x, y, l, h, role }] } (PR 12b : les cadres déjà rangés, fractions de la page). */
    lireOrigineCase: ({ ligneId, mois }) => action(ACTIONS.lireOrigineCase, { ligne_id: ligneId, mois }),
    /** PR 12b : range les repères d'un document lu avant la migration 125 (titulaires seulement ; `essai` : n'écrit rien ; `refaire` : archive puis réécrit). Rend des nombres seulement. */
    rattraperReperes: ({ documentId, essai = false, refaire = false }) => action(ACTIONS.rattraperReperes, { document_id: documentId, ...(essai ? { essai: true } : {}), ...(refaire ? { refaire: true } : {}) }),
    /** Réponse à une question du mois (ici : garder la correction à la main ou prendre le nouveau chiffre du nouveau document). */
    repondreQuestion: ({ questionId, reponse, confirme = false }) => action(ACTIONS.repondreQuestion, { question_id: questionId, reponse, ...(confirme ? { confirme: true } : {}) }),
    /** Toutes les données du module (réglages > sauvegarde) : valeurs, corrections, réponses du récapitulatif, mois, gestes… */
    exporter: () => action(ACTIONS.exporter, {}),
  };
}
