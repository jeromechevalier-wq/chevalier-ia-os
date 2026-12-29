// Étape du module témoin pour la page Réglages > Déploiement (une fonction du serveur absente chez les clients se dit). Visible en mode d'essai seulement.
export const ETAPES_DEPLOIEMENT_TEMOIN = Object.freeze([
  Object.freeze({ id: 'temoin-plateforme', groupe: 'avant', module: 'temoin', type: 'manuel', libelle: 'Fiches témoin : absent chez les clients',
    reparation: 'Module d’exemple : absent de la plateforme des clients (pas de base) et jamais allumé ailleurs. Sa table n’est installée dans aucune vraie base, et ses deux outils d’assistant ne sont proposés nulle part hors du mode d’essai.' }),
]);
