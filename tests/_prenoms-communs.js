// Liste COMMUNE de prénoms courants et fictifs, pour les tests qui vérifient qu'aucun prénom ne s'affiche dans l'application (règle « jamais de prénom »).
// Dépôt public : aucun prénom réel de l'entourage, d'un client ou d'un utilisateur ne s'écrit ici ; une liste de prénoms très courants suffit à attraper une fuite de texte.
export const PRENOMS_COMMUNS = Object.freeze(['Alice', 'Bob', 'Camille', 'Emma', 'Hugo', 'Léa', 'Marie', 'Pierre', 'Paul', 'Jean', 'Sophie', 'Julien', 'Nicolas', 'Thomas', 'Laurent', 'Céline', 'Isabelle']);
export const PRENOMS = new RegExp(`\\b(${PRENOMS_COMMUNS.join('|')})\\b`, 'i');
