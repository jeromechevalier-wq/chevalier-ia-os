// Données du module Trésorerie : des appels aux PORTES du serveur (`clientBase.action`), jamais une table ni une vue en direct (la trésorerie contient des salaires).
// PR 3 : UNE lecture (le tableau). PR 4 : les lectures des fenêtres et les 13 écritures, une action chacune ; la règle métier (signe, échéance remplacée, délégation, doublon, avertissements)
// est derrière la porte, écrite une seule fois. Aucun appel réseau n'est écrit ici : `client` est donné (l'écran prend celui de js/os/acces-base.js ; les tests, un faux réseau). Aucune règle métier ici.
import { ACTION_LIRE_TABLEAU } from './logique.js';
import { ACTIONS_ECRITURE as W, ACTIONS_LECTURE as R } from './logique-fenetres.js';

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
    // Lectures des fenêtres
    lireFenetre: ({ echeanceId = null } = {}) => appeler(R.fenetre, echeanceId ? { echeance_id: echeanceId } : {}),
    lireHistorique: (ligneId) => appeler(R.historique, { ligne_id: ligneId }),
    lireRetirees: () => appeler(R.retirees),
    chercherDoublon: ({ societeId = null, nom = null, numero }) => appeler(R.doublon, { ...(societeId ? { societe_id: societeId } : {}), ...(nom ? { nom } : {}), numero }),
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
    defaire: (historiqueId) => appeler(W.defaire, { historique_id: historiqueId }),
    ajouter: (corps) => appeler(W.ajouter, corps),
  };
}
