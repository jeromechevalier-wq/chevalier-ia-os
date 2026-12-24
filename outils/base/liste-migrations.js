// La liste du REJEU COMPLET se construit depuis le dossier outils/base/migrations (T61) : une nouvelle migration n'a plus à être ajoutée à la
// main dans les tests. tester.js écrit ce script dans son dossier temporaire et donne son chemin à psql ; un test SQL le joue par
// « \i :toutes_migrations » (51 et 56). Aucune exclusion : toutes les migrations, dans l'ordre de leurs noms. Sans la variable, psql s'arrête.
'use strict';

// fichiers : les chemins complets des migrations, déjà triés. Une ligne « \i '<chemin>' » par fichier.
const scriptDuRejeu = (fichiers) => fichiers.map((f) => `\\i '${f.replace(/\\/g, '\\\\').replace(/'/g, "\\'")}'\n`).join('');

module.exports = { scriptDuRejeu };
