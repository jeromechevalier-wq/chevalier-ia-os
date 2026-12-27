// C2.1 : l'outil de mesure d'un module (outils/mesure-module.mjs) compte juste, refuse clairement, et n'écrit rien.
// Le test fabrique un petit dépôt git d'essai dans le dossier temporaire du système (qui se vide tout seul) : jamais le vrai dépôt, jamais le réseau.
import test, { before } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, mkdirSync, writeFileSync, appendFileSync, readdirSync, statSync, realpathSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { coucheDe, familleDe, lireArguments, ErreurMesure } from '../outils/mesure-module.mjs';

const OUTIL = fileURLToPath(new URL('../outils/mesure-module.mjs', import.meta.url));
let depot;
let avantPr12;

function git(...args) {
  const r = spawnSync('git', ['-c', 'user.name=Essai', '-c', 'user.email=essai@exemple.test', '-c', 'commit.gpgsign=false', '-c', 'core.hooksPath=/dev/null', ...args], {
    cwd: depot,
    encoding: 'utf8',
    env: { ...process.env, GIT_CONFIG_GLOBAL: '/dev/null', GIT_CONFIG_SYSTEM: '/dev/null' },
  });
  assert.equal(r.status, 0, `git ${args.join(' ')} : ${r.stderr}`);
  return r.stdout.trim();
}
function ecrire(chemin, contenu) {
  mkdirSync(dirname(join(depot, chemin)), { recursive: true });
  writeFileSync(join(depot, chemin), contenu);
}
const lignes = (n) => Array.from({ length: n }, (_, i) => `ligne ${i + 1}\n`).join('');
const valider = (message) => (git('add', '-A'), git('commit', '-q', '-m', message));
function outil(...args) {
  const r = spawnSync(process.execPath, [OUTIL, ...args], { cwd: depot, encoding: 'utf8' });
  return { code: r.status, sortie: r.stdout, erreur: r.stderr };
}
/** Tout ce que contient le dépôt d'essai (dossier .git compris) : chemin, taille, date de modification. */
function photo(dossier = depot) {
  return readdirSync(dossier, { withFileTypes: true }).flatMap((e) => {
    const chemin = join(dossier, e.name);
    if (e.isDirectory()) return photo(chemin);
    const s = statSync(chemin);
    return [`${chemin} ${s.size} ${s.mtimeMs}`];
  }).sort();
}

before(() => {
  depot = realpathSync(mkdtempSync(join(tmpdir(), 'mesure-module-')));
  git('init', '-q', '-b', 'main');
  // Le socle commun, avant le module.
  ecrire('js/os/registre.js', lignes(3));
  ecrire('functions/src/index.js', lignes(4));
  ecrire('tests/series.json', lignes(2));
  ecrire('index.html', lignes(2));
  valider('Socle commun');

  // PR 1 : le module « demo » (2 commits), fichiers propres et fichiers communs retouchés.
  git('checkout', '-q', '-b', 'pr-1');
  ecrire('js/modules/demo/index.js', lignes(2));
  ecrire('js/modules/demo/ecran-liste.js', lignes(10));
  ecrire('css/demo.css', 'a{}\nb{}\nsans fin de ligne'); // 2 fins de ligne : compté 2, comme `wc -l`
  ecrire('functions/src/base/demo-base.js', lignes(7));
  ecrire('functions/src/demobase-appel.js', lignes(3));
  appendFileSync(join(depot, 'js/os/registre.js'), lignes(2));
  appendFileSync(join(depot, 'functions/src/index.js'), lignes(5));
  valider('Demo : écrans et serveur');
  ecrire('functions/src/mcp/outils/demo.js', lignes(6));
  ecrire('outils/base/migrations/900_demo.sql', lignes(8));
  ecrire('outils/base/tests/900_demo.sql', lignes(4));
  ecrire('tests/demo-service.test.js', lignes(11));
  ecrire('tests/e2e/_faux-demo.js', lignes(5));
  ecrire('docs/DEMO-notes.md', lignes(1)); // majuscules : compté quand même, couche « Autres »
  ecrire('outils/base/REGLES.md', lignes(1));
  ecrire('.github/A-FAIRE.md', lignes(2));
  appendFileSync(join(depot, 'tests/series.json'), lignes(1));
  valider('Demo : assistant, base et tests');
  git('checkout', '-q', 'main');
  ecrire('LISEZ-MOI.md', lignes(1));
  valider('Autre travail pendant ce temps');
  git('merge', '-q', '--no-ff', 'pr-1', '-m', 'Merge pull request #1 from essai/demo');
  avantPr12 = git('rev-parse', 'HEAD');

  // PR 12 : une retouche plus tard (un fichier commun déjà touché par la PR 1, un nouveau, un propre).
  git('checkout', '-q', '-b', 'pr-12');
  appendFileSync(join(depot, 'js/os/registre.js'), lignes(1));
  appendFileSync(join(depot, 'index.html'), lignes(3));
  appendFileSync(join(depot, 'js/modules/demo/index.js'), lignes(1));
  valider('Demo : retouche');
  git('checkout', '-q', 'main');
  git('merge', '-q', '--no-ff', 'pr-12', '-m', 'Merge pull request #12 from essai/demo-retouche');
});

test('C2.1 : fichiers et lignes propres au module, par couche', () => {
  const r = outil('demo', '--json');
  assert.equal(r.code, 0, r.erreur);
  const m = JSON.parse(r.sortie);
  assert.equal(m.module, 'demo');
  assert.equal(m.communs, null);
  assert.deepEqual(m.propres.couches, [
    { couche: 'Écrans', fichiers: 3, lignes: 3 + 10 + 2 },
    { couche: 'Serveur', fichiers: 2, lignes: 7 + 3 },
    { couche: 'Assistant', fichiers: 1, lignes: 6 },
    { couche: 'Base', fichiers: 2, lignes: 8 + 4 },
    { couche: 'Tests', fichiers: 2, lignes: 11 + 5 },
    { couche: 'Autres', fichiers: 1, lignes: 1 },
  ]);
  assert.equal(m.propres.fichiers, 11);
  assert.equal(m.propres.lignes, 60);
  assert.equal(m.propres.detail.find((f) => f.chemin === 'css/demo.css').lignes, 2);
});

test('C2.1 : fichiers communs retouchés par une PR, rangés par famille', () => {
  const m = JSON.parse(outil('demo', '--pr', '1', '--json').sortie);
  assert.deepEqual(m.communs.prs, [1]);
  assert.equal(m.communs.commits, 2);
  assert.deepEqual(m.communs.familles, [
    { famille: 'Coque des écrans', fichiers: 1, ajoutees: 2 },
    { famille: 'Serveur', fichiers: 1, ajoutees: 5 },
    { famille: 'Base', fichiers: 1, ajoutees: 1 },
    { famille: 'Tests', fichiers: 1, ajoutees: 1 },
    { famille: 'Clients et divers', fichiers: 1, ajoutees: 2 },
  ]);
  assert.equal(m.communs.fichiers, 5);
  assert.equal(m.communs.ajoutees, 11);
  // Ni un fichier propre au module, ni le travail fait ailleurs pendant ce temps (LISEZ-MOI.md), ni la PR 12 (« #1 » n'est pas « #12 »).
  assert.deepEqual(m.communs.detail.map((f) => f.chemin), ['.github/A-FAIRE.md', 'functions/src/index.js', 'js/os/registre.js', 'outils/base/REGLES.md', 'tests/series.json']);
});

test('C2.1 : plusieurs PR, un fichier commun touché deux fois est compté une fois', () => {
  const m = JSON.parse(outil('demo', '--pr', '1,12', '--json').sortie);
  assert.equal(m.communs.commits, 3);
  assert.equal(m.communs.fichiers, 6);
  assert.equal(m.communs.ajoutees, 11 + 1 + 3);
  assert.deepEqual(m.communs.detail.find((f) => f.chemin === 'js/os/registre.js'), { chemin: 'js/os/registre.js', famille: 'Coque des écrans', ajoutees: 3, prs: [1, 12] });
  assert.deepEqual(m.communs.familles[0], { famille: 'Coque des écrans', fichiers: 2, ajoutees: 6 });
});

test('C2.1 : la sortie texte est un tableau en français', () => {
  const r = outil('demo', '--pr', '1,12');
  assert.equal(r.code, 0, r.erreur);
  assert.match(r.sortie, /Module « demo »/);
  assert.match(r.sortie, /^Écrans\s+3\s+15$/m);
  assert.match(r.sortie, /^Total\s+11\s+60$/m);
  assert.match(r.sortie, /Fichiers communs retouchés par 2 PR \(#1, #12\), 3 commits/);
  assert.match(r.sortie, /^Total\s+6\s+15$/m);
  assert.match(outil('demo').sortie, /Fichiers communs : non mesurés/);
});

test('C2.1 : --ref mesure un commit plus ancien', () => {
  const m = JSON.parse(outil('demo', '--ref', avantPr12, '--json').sortie);
  assert.equal(m.commit, avantPr12);
  assert.equal(m.propres.lignes, 59); // sans la ligne ajoutée par la PR 12
});

test('C2.1 : cas vide, un module sans aucun fichier est dit clairement', () => {
  const r = outil('absent');
  assert.equal(r.code, 1);
  assert.equal(r.sortie, '');
  assert.match(r.erreur, /Aucun fichier pour le module « absent »/);
});

test('C2.1 : cas d\'erreur, nom de module refusé', () => {
  for (const nom of ['ab', 'Demo', 'demo-2', 'unnombeaucouptroplong', 'dé mo', '../demo']) {
    const r = outil(nom);
    assert.equal(r.code, 1, nom);
    assert.match(r.erreur, /Nom de module refusé.*3 à 16 minuscules et chiffres/, nom);
  }
  assert.equal(outil().code, 1);
  assert.match(outil().erreur, /Usage :/);
});

test('C2.1 : cas d\'erreur, PR introuvable, numéro illisible, option inconnue, commit inconnu', () => {
  const introuvable = outil('demo', '--pr', '1,999');
  assert.equal(introuvable.code, 1);
  assert.match(introuvable.erreur, /PR introuvable.*#999/);
  assert.doesNotMatch(introuvable.erreur, /#1[,\s]/);
  // La PR 12 n'existe pas encore dans l'historique du commit d'avant.
  assert.match(outil('demo', '--ref', avantPr12, '--pr', '12').erreur, /PR introuvable.*#12/);
  assert.match(outil('demo', '--pr', 'abc').erreur, /Numéro de PR illisible/);
  assert.match(outil('demo', '--pr').erreur, /Il manque la valeur après --pr/);
  assert.match(outil('demo', '--ecrire').erreur, /Option inconnue/);
  const commit = outil('demo', '--ref', 'pas-un-commit');
  assert.equal(commit.code, 1);
  assert.match(commit.erreur, /Commit introuvable/);
});

test('C2.1 : hors d\'un dépôt git, un message clair et rien d\'autre', () => {
  const ailleurs = realpathSync(mkdtempSync(join(tmpdir(), 'mesure-module-vide-')));
  const r = spawnSync(process.execPath, [OUTIL, 'demo'], { cwd: ailleurs, encoding: 'utf8', env: { ...process.env, GIT_CEILING_DIRECTORIES: dirname(ailleurs) } });
  assert.equal(r.status, 1);
  assert.match(r.stderr, /Commit introuvable/);
  assert.deepEqual(readdirSync(ailleurs), []);
});

test('C2.1 : l\'outil n\'écrit rien, le dépôt d\'essai reste identique', () => {
  const avant = photo();
  assert.ok(avant.length > 20);
  assert.equal(outil('demo').code, 0);
  assert.equal(outil('demo', '--pr', '1,12', '--json').code, 0);
  assert.equal(outil('demo', '--ref', avantPr12, '--pr', '1').code, 0);
  assert.equal(outil('absent').code, 1);
  assert.equal(outil('demo', '--pr', '999').code, 1);
  assert.deepEqual(photo(), avant);
  assert.equal(git('status', '--porcelain'), '');
});

test('C2.1 : rangement par couche et par famille, lecture de la ligne de commande', () => {
  assert.equal(coucheDe('tests/mcp-demo.test.js'), 'Tests');
  assert.equal(coucheDe('functions/src/mcp/outils/demo.js'), 'Assistant');
  assert.equal(coucheDe('functions-plateforme/src/demo.js'), 'Serveur');
  assert.equal(coucheDe('outils/base/tester-demo.mjs'), 'Base');
  assert.equal(coucheDe('scripts/demo.js'), 'Autres');
  assert.equal(familleDe('index.html'), 'Coque des écrans');
  assert.equal(familleDe('functions/src/mcp/gestionnaire.js'), 'Serveur');
  assert.equal(familleDe('docs/page.html'), 'Clients et divers');
  assert.deepEqual(lireArguments(['demo', '--pr', '#3, 4,3', '--json']), { nom: 'demo', prs: [3, 4], ref: 'HEAD', json: true });
  assert.throws(() => lireArguments(['demo', 'autre']), ErreurMesure);
});
