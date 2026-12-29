// Les raisons d'un 403 de Google qui veulent dire « Google refuse l'accès à ce Drive » : le client doit redonner son accord. Liste fermée : toute autre raison (API pas activée,
// quota du projet, règle du domaine…) n'est pas son affaire. Des mots rendus par Google, rien qui les appelle : le seul fichier qui parle à Google reste drive.js.
export const RAISONS_ACCES = new Set(['insufficientPermissions', 'insufficientFilePermissions', 'appNotAuthorizedToFile']);
