// Le dossier d'une base PostgreSQL JETABLE des essais (outils/base/tester*.mjs et tester.js) : créé ici, rangé ici, toujours.
// Avant ce fichier, un essai interrompu (limite de temps, Ctrl-C, fermeture du terminal, kill) laissait son serveur allumé et son dossier.
//   - fin normale, erreur, process.exit, SIGINT / SIGTERM / SIGHUP : « pg_ctl stop -D <dossier>/d » puis effacement de CE dossier ;
//   - SIGKILL (rien ne peut être joué) : chaque dossier porte un marqueur avec le pid de son propriétaire ; le prochain essai qui démarre
//     range les dossiers marqués dont le propriétaire n'existe plus.
// Prudences : jamais de kill (seulement pg_ctl sur le -D du dossier) ; rien sans marqueur, rien hors de os.tmpdir(), rien derrière un lien
// symbolique, rien dont le propriétaire vit ; dans le doute on laisse.
// Convention : le serveur d'un essai vit dans <dossier>/d.
// Une partie synchrone longue retarde le traitement d'un signal jusqu'à son prochain tour (ou sa fin) : voir siInterrompu.
'use strict';

const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');

const MARQUEUR = '.base-jetable.json';
const MARQUE = 'chevalier-base-jetable-1';
const ECART_DEBUT_MS = 10000;   // sous Linux l'heure de début d'un processus peut bouger d'une seconde ou deux

const SIGNAUX = { SIGHUP: 1, SIGINT: 2, SIGTERM: 15 };
const actifs = new Set();
let branche = false;

const uid = () => (process.getuid ? process.getuid() : null);
const lstat = (p) => { try { return fs.lstatSync(p); } catch { return null; } };
const aNous = (st) => uid() === null || st.uid === uid();

// Un champ de « ps » pour un processus ; null si « ps » ne répond pas.
function ps(champ, pid) {
  const r = spawnSync('ps', ['-ww', '-o', `${champ}=`, '-p', String(pid)], { encoding: 'utf8', env: { PATH: '/bin:/usr/bin', LC_ALL: 'C', TZ: 'UTC' } });
  const texte = r.status === 0 ? r.stdout.trim() : '';
  return texte || null;
}
function existe(pid) {
  try { process.kill(pid, 0); return true; } catch (e) { return e.code !== 'ESRCH'; }   // signal 0 : ne fait que demander
}
const debutDe = (pid) => { const t = ps('lstart', pid); const d = t ? Date.parse(`${t} UTC`) : NaN; return Number.isFinite(d) ? d : null; };

function proprietaireVivant({ pid, debut }) {
  if (!existe(pid)) return false;
  const actuel = debutDe(pid);
  // Numéro réutilisé par un autre processus : son heure de début n'est pas celle notée. Heure illisible : on le croit vivant.
  return !(actuel !== null && typeof debut === 'number' && Math.abs(actuel - debut) > ECART_DEBUT_MS);
}

// Arrête LE serveur de <dossier>/d. Rend vrai quand il ne reste aucun serveur dessus.
function arreter(dossier, bin) {
  const donnees = path.join(dossier, 'd');
  const st = lstat(donnees);
  if (!st) return true;
  if (!st.isDirectory()) return false;
  const fichierPid = path.join(donnees, 'postmaster.pid');
  let pid;
  try { pid = Number.parseInt(fs.readFileSync(fichierPid, 'utf8'), 10); } catch (e) { return e.code === 'ENOENT'; }
  if (!(pid > 1) || !existe(pid)) return true;
  // pg_ctl signale le numéro écrit dans postmaster.pid sans le vérifier : on vérifie que c'est bien le serveur de CE dossier.
  const commande = ps('command', pid);
  if (commande === null) return !existe(pid);
  if (!commande.includes('postgres') || !commande.includes(path.basename(dossier))) return true;
  for (const mode of ['fast', 'immediate']) {
    const r = spawnSync(path.join(bin, 'pg_ctl'), ['stop', '-D', donnees, '-m', mode, '-w', '-t', '60'], { encoding: 'utf8' });
    if (r.status === 0 || !lstat(fichierPid)) return true;
    console.error(`Arrêt difficile (${mode}) : ${r.stderr || r.error?.message}`);
  }
  return false;
}

// Efface un dossier : un vrai dossier, à nous, posé directement dans os.tmpdir(). Le marqueur part en DERNIER, pour qu'un effacement
// interrompu soit repris au passage suivant.
function effacer(dossier) {
  const st = lstat(dossier);
  if (!st || !st.isDirectory() || !aNous(st) || path.dirname(path.resolve(dossier)) !== path.resolve(os.tmpdir())) return;
  for (const n of fs.readdirSync(dossier)) if (n !== MARQUEUR) fs.rmSync(path.join(dossier, n), { recursive: true, force: true });
  fs.rmSync(dossier, { recursive: true, force: true });
}

// Les dossiers marqués d'essais morts.
function balayer(bin) {
  const tmp = os.tmpdir();
  for (const entree of fs.readdirSync(tmp, { withFileTypes: true })) {
    if (!entree.isDirectory()) continue;   // un lien symbolique n'est pas un dossier ici
    try {
      const dossier = path.join(tmp, entree.name);
      const marqueur = path.join(dossier, MARQUEUR);
      const st = lstat(marqueur);
      if (!st || !st.isFile() || !aNous(st)) continue;
      const m = JSON.parse(fs.readFileSync(marqueur, 'utf8'));
      if (m.marque !== MARQUE || m.dossier !== entree.name || !Number.isInteger(m.pid) || m.pid <= 1 || proprietaireVivant(m)) continue;
      if (arreter(dossier, bin)) {
        effacer(dossier);
        console.log(`Reste d'un essai interrompu rangé : ${dossier}`);
      }
    } catch { /* un autre essai le range en même temps, ou dossier illisible : on le laisse */ }
  }
}

const toutRanger = () => { for (const j of [...actifs]) j.ranger(); };

function interrompre(signal) {
  try { console.error(`\nInterrompu (${signal}) : arrêt de la base jetable.`); } catch { /* terminal déjà fermé */ }
  toutRanger();
  process.exit(128 + SIGNAUX[signal]);
}

function brancher() {
  if (branche) return;
  branche = true;
  process.on('exit', toutRanger);
  for (const signal of Object.keys(SIGNAUX)) process.on(signal, () => interrompre(signal));
}

// Pour un essai tout synchrone, qui ne laisse pas passer le signal reçu : à appeler après chaque « spawnSync ». Un programme lancé et tué par
// un signal d'arrêt (envoyé à tout le groupe) interrompt l'essai tout de suite, sans attendre sa fin (ou un « kill -9 »).
function siInterrompu(r) {
  // r.error : c'est spawnSync lui-même qui a tué (sortie trop grosse, délai) : personne n'a demandé l'arrêt.
  if (!r.error && Object.hasOwn(SIGNAUX, r.signal ?? '')) {
    console.error(`Un programme lancé par l'essai a été arrêté par ${r.signal}.`);
    interrompre(r.signal);
  }
  return r;
}

/**
 * Crée le dossier temporaire d'un essai (après avoir rangé les restes des essais morts).
 * bin : le dossier de pg_ctl ; garder : à la fin le serveur est arrêté mais le dossier reste (et n'est plus jamais balayé).
 * Rend { dossier, ranger() } ; ranger() rend faux si le serveur n'a pas pu être arrêté (dossier alors laissé, repris plus tard).
 */
function creer(prefixe, { bin, garder = false }) {
  try { balayer(bin); } catch (e) { console.error(`Balayage des anciens essais impossible : ${e.message}`); }
  brancher();
  const dossier = fs.mkdtempSync(path.join(os.tmpdir(), prefixe));   // chemin court : la prise locale ne dépasse pas 103 caractères
  fs.writeFileSync(path.join(dossier, MARQUEUR), JSON.stringify({ marque: MARQUE, dossier: path.basename(dossier), pid: process.pid, debut: debutDe(process.pid) }));
  let resultat = null;
  const jetable = {
    dossier,
    ranger() {
      if (resultat !== null) return resultat;
      try {
        resultat = arreter(dossier, bin);
        if (resultat && garder) fs.rmSync(path.join(dossier, MARQUEUR), { force: true });
        else if (resultat) effacer(dossier);
      } catch (e) {
        console.error(`Rangement incomplet : ${e.message}`);
        resultat = false;
      }
      if (garder || !resultat) console.log(`Dossier gardé : ${dossier}`);
      actifs.delete(jetable);
      return resultat;
    },
  };
  actifs.add(jetable);
  return jetable;
}

module.exports = { creer, balayer, siInterrompu, MARQUEUR, MARQUE };
