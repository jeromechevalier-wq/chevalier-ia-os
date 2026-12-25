// Faux essai de la base, pour tests/base-jetable.test.js : un vrai serveur jetable, puis la sortie demandée (fin, exit, erreur, attendre, enfant-tue, trop-bavard).
import { spawnSync } from 'node:child_process';
import path from 'node:path';
import baseJetable from '../outils/base/base-jetable.js';

const [mode, bin] = process.argv.slice(2);
const jetable = baseJetable.creer('bj-', { bin });
const donnees = path.join(jetable.dossier, 'd');
const lancer = (n, a) => {
  const r = spawnSync(path.join(bin, n), a, { encoding: 'utf8' });
  if (r.status !== 0) throw new Error(`${n} : ${r.stderr}`);
};
lancer('initdb', ['-D', donnees, '-U', 'essai', '--auth=trust', '-E', 'UTF8', '--locale=C', '--no-instructions']);
lancer('pg_ctl', ['start', '-D', donnees, '-w', '-l', path.join(jetable.dossier, 'log'), '-o', `-k "${jetable.dossier}" -c listen_addresses='' -c fsync=off`]);
console.log(`PRET ${jetable.dossier}`);

if (mode === 'fin') jetable.ranger();
// Sortie trop grosse : spawnSync tue le programme avec SIGTERM, ce n'est pas une demande d'arrêt.
if (mode === 'trop-bavard') { baseJetable.siInterrompu(spawnSync('sh', ['-c', 'yes | head -c 100000; sleep 5'], { maxBuffer: 10 })); jetable.ranger(); }
if (mode === 'enfant-tue') baseJetable.siInterrompu(spawnSync('sh', ['-c', 'kill -TERM $$']));
if (mode === 'exit') process.exit(3);
if (mode === 'erreur') throw new Error('erreur voulue');
if (mode === 'attendre') setTimeout(() => process.exit(4), 120000);   // jamais laissé pour toujours, même si l'essai meurt
