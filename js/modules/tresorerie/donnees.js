// Données du module Trésorerie : des appels aux PORTES du serveur (`clientBase.action`), jamais une table ni une vue en direct (la trésorerie contient des salaires).
// PR 3 : UNE lecture (le tableau). PR 4 : les lectures des fenêtres et les 13 écritures, une action chacune ; la règle métier (signe, échéance remplacée, délégation, doublon, avertissements)
// est derrière la porte, écrite une seule fois. Aucun appel réseau n'est écrit ici : `client` est donné (l'écran prend celui de js/os/acces-base.js ; les tests, un faux réseau). Aucune règle métier ici.
import { ACTION_LIRE_TABLEAU, ACTION_LIRE_TOUS_LES_MOIS } from './logique.js';
import { ACTIONS_ECRITURE as W, ACTIONS_LECTURE as R } from './logique-fenetres.js';
import { ACTIONS_ECRITURE_PR5 as W5, ACTIONS_LECTURE_PR5 as R5 } from './logique-societes.js';
import { ACTION_LIRE_PREVISION, ACTION_SAISIR_SOLDE } from './logique-prevision.js';
import { ACTION_EXPORTER_EXCEL, ACTION_LIRE_COPIE } from './logique-excel.js';
import { ACTION_LIRE_COURRIEL, ACTION_APERCU_COURRIEL } from './logique-courriel.js';
import { ACTION_REPRISE_APERCU, ACTION_REPRISE_LIRE, ACTION_REPRISE_APPLIQUER, ACTION_REPRISE_ANNULER } from './logique-reprise.js';
import { ACTIONS_DOUBLONS } from './logique-doublons.js';

const valeur = (x) => (typeof x === 'function' ? x() : x);

/** @param {{ client: object|Function }} dep */
export function creerDonnees({ client }) {
  const appeler = (nom, corps = {}) => valeur(client).action(nom, corps);
  /** Le tableau d'un mois (`mois` : « AAAA-MM », ou rien = le mois courant) et d'une vue : 'mois' (défaut), 'en_retard' ou 'sans_date'. */
  async function lireTableau({ mois = null, vue = 'mois' } = {}) {
    const corps = { ...(mois ? { mois } : {}), vue };
    return appeler(ACTION_LIRE_TABLEAU, corps);
  }
  return {
    lireTableau,
    // Tous les mois d'un coup, pour la recherche (lecture seule, sans paramètre)
    lireTousLesMois: () => appeler(ACTION_LIRE_TOUS_LES_MOIS),
    // Lectures des fenêtres
    lireFenetre: ({ echeanceId = null } = {}) => appeler(R.fenetre, echeanceId ? { echeance_id: echeanceId } : {}),
    lireHistorique: (ligneId) => appeler(R.historique, { ligne_id: ligneId }),
    lireRetirees: () => appeler(R.retirees),
    // H1 (17/12/2026) : l'écran « Historique » (toutes les lignes, sur une période). `avant` : le numéro d'ordre de la dernière entrée déjà reçue (page suivante).
    lireHistoriqueGlobal: ({ du, au, avant = null, limite = 100 }) => appeler(R.historiqueGlobal, { du, au, ...(avant ? { avant } : {}), limite }),
    // Écritures : le centime reste un entier, la date un texte AAAA-MM-JJ
    regler: (echeanceId, date = null, moyen = null) => appeler(W.regler, { echeance_id: echeanceId, ...(date ? { date } : {}), ...(moyen ? { moyen } : {}) }),
    remettreAPayer: (echeanceId) => appeler(W.remettreAPayer, { echeance_id: echeanceId }),
    changerDate: (echeanceId, date) => appeler(W.changerDate, { echeance_id: echeanceId, date }),
    decouper: (ligneId, parts) => appeler(W.decouper, { ligne_id: ligneId, parts }),
    redecouper: (ligneId, parts) => appeler(W.redecouper, { ligne_id: ligneId, parts }),
    marquerUrgent: (ligneId, urgent) => appeler(W.urgent, { ligne_id: ligneId, urgent }),
    corriger: (ligneId, champs) => appeler(W.corriger, { ligne_id: ligneId, champs }),
    delegation: (echeanceId, delegation) => appeler(W.delegation, { echeance_id: echeanceId, delegation }),
    delegationPayee: (echeanceId, date) => appeler(W.delegationPayee, { echeance_id: echeanceId, ...(date ? { date } : {}) }),
    retirer: (ligneId, raison) => appeler(W.retirer, { ligne_id: ligneId, raison }),
    remettre: (ligneId) => appeler(W.remettre, { ligne_id: ligneId }),
    // D2b (19/12/2026) : « + Ajouter ▾ » = UNE porte, la porte d’ajout du serveur (sens, une personne en face OU une nouvelle fiche, montant en centimes, échéance) ; l'écran n'envoie que ce que logique-avec-qui.js (corpsAjout) fabrique.
    ajouterMouvement: (corps) => appeler(W.ajouterMouvement, corps),
    // PR 6 : la Prévision (lecture) et le solde lu à la banque (ajout seul : une saisie de plus, les anciennes restent) ; `montant` en centimes entiers, `date` AAAA-MM-JJ
    lirePrevision: () => appeler(ACTION_LIRE_PREVISION),
    saisirSolde: (montant, date) => appeler(ACTION_SAISIR_SOLDE, { montant, date }),
    // PR 7 : le fichier Excel (base64, fabriqué par le serveur). T1a : `complet` (section « Sauvegarde ») = la sauvegarde complète ; le bouton « Excel » du tableau n'envoie rien.
    exporterExcel: ({ complet = false } = {}) => appeler(ACTION_EXPORTER_EXCEL, complet === true ? { complet: true } : {}),
    // PR 8 : la dernière copie de nuit réussie et le dernier échec (section « Sauvegarde » des Réglages)
    lireCopie: () => appeler(ACTION_LIRE_COPIE),
    // PR 9 : l'e-mail du lundi (état des réglages, aperçu du contenu : lectures seules)
    lireCourriel: () => appeler(ACTION_LIRE_COURRIEL),
    apercuCourriel: () => appeler(ACTION_APERCU_COURRIEL),
    // PR 10 : la reprise du classeur (le lot est le fichier de reprise ; la phrase est celle que le serveur a demandée de recopier)
    apercuReprise: (lot) => appeler(ACTION_REPRISE_APERCU, { lot }),
    lireReprises: () => appeler(ACTION_REPRISE_LIRE),
    appliquerReprise: (lot, confirmation) => appeler(ACTION_REPRISE_APPLIQUER, { lot, confirmation }),
    annulerReprise: (lot, raison, confirmation) => appeler(ACTION_REPRISE_ANNULER, { lot, raison, confirmation }),
    // T2 : les doublons possibles (bandeau du tableau) : la lecture, « C'est la même (relier) » et « Ce sont deux factures »
    lireDoublons: () => appeler(ACTIONS_DOUBLONS.lire),
    // 200 : « Reporter le paiement ici » (la même facture sur deux lignes)
    reporterPaiement: (ligneGardeeId, lignePayeeId) => appeler(W.reporter, { ligne_gardee_id: ligneGardeeId, ligne_payee_id: lignePayeeId }),
    relier: (ligneAchatsId, ligneAutreId) => appeler(ACTIONS_DOUBLONS.relier, { ligne_achats_id: ligneAchatsId, ligne_autre_id: ligneAutreId }),
    pasDoublon: (ligneAId, ligneBId) => appeler(ACTIONS_DOUBLONS.pasDoublon, { ligne_a_id: ligneAId, ligne_b_id: ligneBId }),
    // PR 5 : l'écran « Sociétés » et les dépenses qui reviennent
    lireSocietes: () => appeler(R5.societes),
    lireRepetitions: () => appeler(R5.repetitions),
    creerSociete: ({ nom, sens, salaires = false, fournisseurId = null }) => appeler(W5.creerSociete, { nom, sens, salaires, fournisseur_id: fournisseurId }),
    modifierSociete: (societeId, champs) => appeler(W5.modifierSociete, { societe_id: societeId, champs }),
    fusionnerSocietes: (garderId, absorberId) => appeler(W5.fusionnerSocietes, { garder_id: garderId, absorber_id: absorberId }),
    creerRepetition: ({ societeId, periodicite, jour, montant, moyen = null, avoir = false }) => appeler(W5.creerRepetition, { societe_id: societeId, periodicite, jour, montant, ...(moyen ? { moyen } : {}), avoir }),
    modifierRepetition: (repetitionId, champs) => appeler(W5.modifierRepetition, { repetition_id: repetitionId, champs }),
    arreterRepetition: (repetitionId) => appeler(W5.arreterRepetition, { repetition_id: repetitionId }),
  };
}
