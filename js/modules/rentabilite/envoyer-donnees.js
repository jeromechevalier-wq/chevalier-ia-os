// « Envoyer les achats » : les actions `envois_` de la porte, seulement par la couche des actions (js/os/actions-metier.js). Rien n'est écrit dans le navigateur.
const valeur = (x) => (typeof x === 'function' ? x() : x);

export function creerDonneesEnvoi({ actions }) {
  const appeler = (nom, corps = {}) => valeur(actions).appelerActionMetier(nom, corps);
  return {
    lire: () => appeler('envois_lire'),
    recapituler: (choix) => appeler('envois_recapitulatif', choix),
    lancer: (choix) => appeler('envois_lancer', choix),
    etat: (lotId = null) => appeler('envois_etat', lotId ? { lot_id: lotId } : {}),
    verifier: (envoiId) => appeler('envois_verifier', { envoi_id: envoiId }),
    historique: () => appeler('envois_historique'),
    connexion: () => appeler('envois_connexion'),
    connecter: () => appeler('envois_connecter'),
    reglerDepart: (depuisLe) => appeler('envois_regler_depart', { depuis_le: depuisLe }),
  };
}
