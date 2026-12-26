// Étape du module Rentabilité pour la page Réglages > Déploiement (règle du 26/10/2026 : une fonction du serveur absente chez les clients se dit).
export const ETAPES_DEPLOIEMENT_RENTABILITE = Object.freeze([
  Object.freeze({ id: 'rentabilite-envois-plateforme', groupe: 'avant', module: 'rentabilite', type: 'manuel', libelle: 'Envoyer les achats au logiciel de chantier : absent chez les clients',
    reparation: 'Absent de la plateforme des clients (pas de base) et de l’assistant. Dans une maison qui a sa base : migration 209 à installer après la 207 ; aucun logiciel de chantier n’est branché pour les envois pour l’instant.' }),
]);
