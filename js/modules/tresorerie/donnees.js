// Données du module Trésorerie (PR 3) : UNE lecture, par l'action `tresorerie_lire_tableau` de la porte (jamais une table ni une vue en direct : la trésorerie contient des salaires).
// Aucun appel réseau n'est écrit ici : `client` est donné (l'écran prend celui de js/os/acces-base.js ; les tests, un faux réseau). Aucune règle métier : le serveur calcule tout.
import { ACTION_LIRE_TABLEAU } from './logique.js';

const valeur = (x) => (typeof x === 'function' ? x() : x);

/** @param {{ client: object|Function }} dep */
export function creerDonnees({ client }) {
  /** Le tableau d'un mois (`mois` : « AAAA-MM », ou rien = le mois courant) et d'une vue : 'mois' (défaut), 'en_retard' ou 'sans_date'. */
  async function lireTableau({ mois = null, vue = 'mois' } = {}) {
    const corps = { ...(mois ? { mois } : {}), vue };
    return valeur(client).action(ACTION_LIRE_TABLEAU, corps);
  }
  return { lireTableau };
}
