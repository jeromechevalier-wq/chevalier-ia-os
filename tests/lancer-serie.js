// `node lancer-serie.js <série> [options de node --test]` : joue les fichiers de la série (series.js). Appelé par les scripts test:* de package.json.
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { fichiersDeSerie } from './series.js';

const [serie, ...options] = process.argv.slice(2);
const fichiers = fichiersDeSerie(serie);
// Sans aucun nom, `node --test` irait chercher tout seul : on refuse plutôt que de jouer autre chose.
if (!fichiers.length) { console.error(`Aucun fichier dans la série « ${serie} ».`); process.exit(1); }
const r = spawnSync(process.execPath, ['--test', ...options, ...fichiers], { cwd: fileURLToPath(new URL('.', import.meta.url)), stdio: 'inherit' });
process.exit(r.status ?? 1);
