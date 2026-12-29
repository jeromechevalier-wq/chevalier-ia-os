// Sauvegarde du client : donne la ligne qui déclare une maison préparée (functions/src/sauvegarde-client/maisons-preparees.js). Ne touche à rien, n'appelle pas Google.
// À faire seulement APRÈS les gestes chez Google (.github/A-FAIRE.md) : sans le compte `sauvegarde-client`, la publication des fonctions de cette maison échouerait.
// Usage : node scripts/maison/sauvegarde-client-preparer.js --projet <projet>
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { empreinteMaison, maisonPreparee } from '../../functions/src/sauvegarde-client/maisons-preparees.js';

export function ligneMaison(args) {
  const projet = args[args.indexOf('--projet') + 1];
  if (args.indexOf('--projet') < 0 || !/^[a-z][a-z0-9-]{4,61}[a-z0-9]$/.test(projet ?? '')) throw new Error('Usage : --projet <projet Google de la maison>');
  return { deja: maisonPreparee(projet), ligne: `  '${empreinteMaison(projet)}',` };
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    const { deja, ligne } = ligneMaison(process.argv.slice(2));
    console.log(deja ? 'Cette maison est déjà préparée.' : `Ajouter dans MAISONS_PREPAREES (functions/src/sauvegarde-client/maisons-preparees.js), par une PR :\n${ligne}`);
  } catch (e) { console.error(e.message); process.exit(1); }
}
