// Fabrique js/os/regles-lecture-donnees.js (un module qui ne contient que des données) : les règles de lecture propres à chaque fournisseur, telles que le code les déclare (functions/src/base/lecture-factures/fournisseurs/).
// L'onglet Réglages › Lecture IA › « Règles de lecture » lit ce fichier, en LECTURE SEULE (PR R-D, 16/12/2026 : version simple voulue par le propriétaire, sans porte ni outil d'assistant).
// Un module JavaScript plutôt qu'un .json : l'onglet le charge par import() (aucun appel réseau dans js/ hors de la couche d'accès, verrou de tests/supabase-acces.test.js).
// Usage (depuis la racine) : node scripts/fabriquer-regles-lecture.js   |   --verifier : échoue si le fichier n'est pas à jour (tests/lecture-ia-regles.test.js refait ce contrôle).
import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { dirname, join } from 'node:path';
import { decrireReglesFournisseurs } from '../functions/src/base/lecture-factures/fournisseurs/index.js';

export const RACINE = join(dirname(fileURLToPath(import.meta.url)), '..');
export const SORTIE = 'js/os/regles-lecture-donnees.js';

/** Le contenu attendu du fichier (un module dont la seule exportation est `{ source, fournisseurs }`). */
export function contenuReglesLecture(fournisseurs = decrireReglesFournisseurs()) {
  const donnees = { source: 'functions/src/base/lecture-factures/fournisseurs/', fournisseurs };
  return `// FABRIQUÉ par scripts/fabriquer-regles-lecture.js depuis ${donnees.source} : ne pas modifier à la main (tests/lecture-ia-regles.test.js le vérifie).\n`
    + `// Les règles de lecture propres à chaque fournisseur, montrées en lecture seule dans Réglages › Lecture IA › « Règles de lecture » (js/os/lecture-ia-regles.js).\n`
    + `export default ${JSON.stringify(donnees, null, 2)};\n`;
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  const chemin = join(RACINE, SORTIE);
  const attendu = contenuReglesLecture();
  if (process.argv.includes('--verifier')) {
    if (!existsSync(chemin) || readFileSync(chemin, 'utf8') !== attendu) {
      console.error(`${SORTIE} n'est pas à jour : lance node scripts/fabriquer-regles-lecture.js`);
      process.exit(1);
    }
    console.log(`${SORTIE} est à jour.`);
  } else {
    writeFileSync(chemin, attendu);
    console.log(`${SORTIE} écrit.`);
  }
}
