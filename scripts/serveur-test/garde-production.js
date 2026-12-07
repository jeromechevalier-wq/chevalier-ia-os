// Garde contre la suppression de la porte de test par une publication de PRODUCTION faite depuis un poste (lancée par scripts/preparer-fonctions.js,
// donc par le « predeploy » des fonctions, AVANT que l'outil analyse le code). Sans SERVEUR_TEST_ACTIF=oui, `basePorteTest` n'est pas déclarée et l'outil
// propose de la supprimer. Ici : si le projet visé a déjà cette fonction, la ligne est ajoutée à functions/.env.<projet>. Aucun nom de projet dans le dépôt.
// Ne fait rien hors d'une publication, ni pour les projets « default » et « plateforme » du .firebaserc COMMITÉ (un alias ajouté sur le poste ne compte pas), ni quand le fichier dit déjà oui ou non.
import { readFileSync, appendFileSync, existsSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { homedir } from 'node:os';
import { join, dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

/** Noms des fonctions du projet (lecture seule). Lève si Google ne peut pas être interrogé. */
function listerFonctions(projet) {
  const local = join(homedir(), '.local', 'google-cloud-sdk', 'bin', 'gcloud');
  return execFileSync(existsSync(local) ? local : 'gcloud', ['functions', 'list', `--project=${projet}`, '--format=value(name)'], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], timeout: 120000 }).split('\n');
}

/** Les deux projets du dépôt qui n'ont pas de serveur de test, lus dans la version commitée. Illisible : aucun (on interroge Google). */
function projetsSansServeurTest(racine) {
  try {
    const { projects = {} } = JSON.parse(execFileSync('git', ['show', 'HEAD:.firebaserc'], { cwd: racine, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }));
    return [projects.default, projects.plateforme];
  } catch { return []; }
}

export function garderPorteDeTest({ env = process.env, racine, lister = listerFonctions } = {}) {
  const projet = env.GCLOUD_PROJECT;
  const dossier = env.RESOURCE_DIR; // posé par l'outil de publication seulement
  if (!projet || !dossier || projet.startsWith('demo-')) return 'hors publication';
  if (projetsSansServeurTest(racine).includes(projet)) return 'projet sans serveur de test';
  const fichier = join(dossier, `.env.${projet}`);
  const contenu = existsSync(fichier) ? readFileSync(fichier, 'utf8') : '';
  if (/^[ \t]*SERVEUR_TEST_ACTIF[ \t]*=[ \t]*(["']?)(oui|non)\1[ \t\r]*$/m.test(contenu)) return 'déjà dit';
  const inconnu = (raison) => new Error(`PUBLICATION ARRÊTÉE : impossible de savoir si ce projet a un serveur de test (${raison}). Vérifier « gcloud auth login », ou écrire dans functions/.env.<projet> la ligne SERVEUR_TEST_ACTIF=oui (il en a un) ou SERVEUR_TEST_ACTIF=non (il n'en a pas), puis relancer.`);
  let noms;
  try { noms = lister(projet).map((n) => n.trim()); } catch (e) { throw inconnu(String(e.stderr || e.message).trim().split('\n')[0]); }
  const a = (fonction) => noms.some((n) => new RegExp(`(^|/)${fonction}$`, 'i').test(n));
  if (!a('basePorteTest')) {
    // Un projet de production a toujours « basePorte » : sans elle, la liste est vide ou partielle et ne prouve rien.
    if (!a('basePorte')) throw inconnu('liste des fonctions vide ou incomplète');
    return 'pas de porte de test';
  }
  appendFileSync(fichier, `${contenu && !contenu.endsWith('\n') ? '\n' : ''}SERVEUR_TEST_ACTIF=oui\n`);
  return 'porte de test gardée';
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    if (garderPorteDeTest({ racine: join(dirname(fileURLToPath(import.meta.url)), '..', '..') }) === 'porte de test gardée') console.log('Serveur de test détecté : SERVEUR_TEST_ACTIF=oui ajouté, la porte de test est conservée.');
  } catch (e) { console.error(e.message); process.exit(1); }
}
