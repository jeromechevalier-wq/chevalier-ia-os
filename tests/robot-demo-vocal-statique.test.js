// Robot « démo du devis vocal » (brief A4) : contrôles statiques du workflow et du code (dépôt PUBLIC). Lecture de fichiers seulement.
// Lancer : node --test tests/robot-demo-vocal-statique.test.js
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join, dirname, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import { contientNomClientEssaiEnDebutDeMot } from './_nom-client-essai.js';

const RACINE = join(dirname(fileURLToPath(import.meta.url)), '..');
const lire = (f) => readFileSync(join(RACINE, f), 'utf8');
const WORKFLOW = '.github/workflows/robot-demo-vocal.yml';

function fichiers(dossier) {
  const out = [];
  for (const n of readdirSync(join(RACINE, dossier))) {
    if (n === 'node_modules') continue;
    const p = join(dossier, n);
    if (statSync(join(RACINE, p)).isDirectory()) out.push(...fichiers(p)); else out.push(p);
  }
  return out;
}

/** Les étapes du job : morceaux du YAML qui commencent par « - name: » ou « - uses: » (6 espaces). */
function etapes(yml) {
  return yml.slice(yml.indexOf('    steps:')).split(/\n(?=      - )/).slice(1);
}

test('R12 workflow : cron du 1er et du 16, lancement manuel, droits minimaux, actions épinglées, aucun artefact ni cache ni navigateur, secrets lus par le tri et l\'identité seulement', () => {
  const yml = lire(WORKFLOW);
  assert.ok(yml.includes("- cron: '0 9 1,16 * *'"));
  assert.match(yml, /\n  workflow_dispatch:\n/);
  assert.match(yml, /\npermissions:\n  contents: read\n  id-token: write\n\n/);
  assert.ok(!/contents: write|write-all|pull-requests:|issues:/.test(yml));
  assert.match(yml, /\nconcurrency:\n  group: robot-demo-vocal\n/);
  assert.match(yml, /timeout-minutes: 20/);
  assert.match(yml, /runs-on: ubuntu-24\.04/);
  const uses = [...yml.matchAll(/uses:\s*(\S+)(.*)/g)];
  assert.ok(uses.length >= 3);
  for (const [, ref, reste] of uses) {
    assert.match(ref, /^[\w.-]+\/[\w.-]+@[0-9a-f]{40}$/, `action non épinglée : ${ref}`);
    assert.match(reste, /# v\d/, `version en commentaire : ${ref}`);
  }
  assert.ok(!/upload-artifact|actions\/cache|toJSON\(\s*secrets|GITHUB_STEP_SUMMARY|ACTIONS_STEP_DEBUG: *true|set -x|playwright|puppeteer|chromium/i.test(yml.replace(/^#.*$/gm, '')));
  assert.ok(!/cache:/.test(yml), 'aucun cache, même celui de setup-node');
  assert.match(yml, /persist-credentials: false/);
  // Toute installation npm sans scripts.
  const npm = [...yml.matchAll(/run: [^\n]*\bnpm (ci|i|install)\b[^\n]*/g)].map((m) => m[0]);
  assert.ok(npm.length >= 1);
  for (const c of npm) assert.match(c, /--ignore-scripts/, c);
  // Le tri des secrets avant le premier npm ci ; ses noms en arguments.
  const iTri = yml.indexOf('node scripts/robots/commun/secrets-tri.js');
  assert.ok(iTri > 0 && iTri < yml.indexOf('run: npm ci'), 'tri avant npm ci');
  // Seules l'étape de tri et l'étape d'identité Google lisent « secrets. ».
  const parEtape = etapes(yml);
  const lisent = parEtape.filter((e) => /\$\{\{\s*secrets\./.test(e));
  assert.equal(lisent.length, 2);
  assert.ok(lisent.some((e) => e.includes('name: Trier les secrets')));
  assert.ok(lisent.some((e) => e.includes('google-github-actions/auth@')));
  // Le tri reçoit chaque secret par son nom, un par un ; l'identité prend le compte dans un secret (il contient l'identifiant du projet).
  const tri = parEtape.find((e) => e.includes('name: Trier les secrets'));
  for (const n of ['SMTP_ROBOT', 'RECAP_DESTINATAIRE', 'OS_DEMO_VOCAL_PROJET', 'OS_DEMO_VOCAL_LIENS']) {
    assert.ok(tri.includes(`${n}: \${{ secrets.${n} }}`), n);
    assert.match(tri, new RegExp(`secrets-tri\\.js[^\\n]*\\b${n}\\b`), n);
  }
  assert.match(yml, /service_account: \$\{\{ secrets\.OS_DEMO_VOCAL_COMPTE \}\}/);
  assert.match(yml, /workload_identity_provider: \$\{\{ vars\.ROBOT_WIF_FOURNISSEUR \}\}/);
  // Le robot lui-même : pas de secret, la page par une variable, l'essai par une variable.
  const robot = parEtape.find((e) => e.includes('node scripts/robots/demo-vocal/robot.js'));
  assert.ok(robot && !/secrets\./.test(robot));
  assert.match(robot, /OS_DEMO_VOCAL_PAGE: \$\{\{ vars\.OS_DEMO_VOCAL_PAGE \}\}/);
  assert.match(robot, /ROBOT_ESSAI:/);
  assert.match(yml, /name: os - robot - démo du devis vocal/);
  // L'action d'identité n'exporte pas le projet dans l'environnement (journal public) ; le robot reçoit seulement le chemin du fichier d'identité.
  const identite = parEtape.find((e) => e.includes('google-github-actions/auth@'));
  assert.match(identite, /\n\s+id: identite\n/);
  assert.match(identite, /\n\s+export_environment_variables: false\n/);
  assert.match(robot, /GOOGLE_APPLICATION_CREDENTIALS: \$\{\{ steps\.identite\.outputs\.credentials_file_path \}\}/);
  // Jamais lancé depuis une autre branche que main.
  assert.match(yml, /\n    if: github\.ref == 'refs\/heads\/main'\n/);
});

test('R3 interdits du contrôle réduit : aucun navigateur, aucun envoi au serveur public, aucun jeton ni cadre anti-robot', () => {
  const code = fichiers('scripts/robots/demo-vocal').filter((f) => f.endsWith('.js'));
  assert.ok(code.length >= 6);
  for (const f of code) {
    const t = lire(f);
    assert.ok(!/turnstile_token|\/api\/demo\/chat|challenges\.cloudflare\.com/i.test(t), `${f} : interdit`);
    assert.ok(!/from ['"](playwright|puppeteer|@playwright\/test)|import\(['"](playwright|puppeteer)|require\(['"](playwright|puppeteer)/.test(t), `${f} : navigateur`);
    assert.ok(!/frameLocator|\.click\(|\.fill\(|page\.route|newPage\(/.test(t), `${f} : pilotage de page`);
    assert.ok(!/console\.(error|log|warn)\(|\b(e|err|erreur)\.(message|stack|cause)\b/.test(t), `${f} : message de bibliothèque`);
  }
  // Le seul POST du robot est celui du client n8n ; site.js ne fait que des GET.
  const site = lire('scripts/robots/demo-vocal/site.js');
  assert.ok(!/POST/.test(site));
  assert.match(site, /method: 'GET'/);
  const posts = code.filter((f) => /method: 'POST'/.test(lire(f)));
  assert.deepEqual(posts.map((f) => relative('scripts/robots/demo-vocal', f)), ['n8n.js']);
  // Le paquet des robots n'a aucun navigateur.
  const paquet = JSON.parse(lire('scripts/robots/package.json'));
  assert.ok(!Object.keys(paquet.dependencies || {}).some((d) => /playwright|puppeteer/.test(d)));
});

test('R14 aucun nom réel : ni adresse e-mail, ni service Cloud Run, ni hôte n8n, ni projet Google, ni domaine réel dans le code, les tests, le workflow et la doc des robots', () => {
  const code = fichiers('scripts/robots').filter((f) => !f.endsWith('package-lock.json'));
  const tests = readdirSync(join(RACINE, 'tests')).filter((f) => /^(_?robot-demo-vocal|robots-commun)/.test(f)).map((f) => `tests/${f}`);
  const tous = [...code, ...tests, WORKFLOW, 'docs/robots.md'];
  const RESERVES = /\.(test|example|invalid|localhost)$/;
  for (const f of tous) {
    const t = lire(f);
    for (const m of t.matchAll(/[A-Za-z0-9._%+-]+@([A-Za-z0-9.-]+\.[A-Za-z]{2,})/g)) assert.match(m[1], RESERVES, `${f} : adresse e-mail réelle`);
    assert.ok(!/run\.app/i.test(t), `${f} : service Cloud Run`);
    assert.ok(!/\bn8n\.[a-z0-9-]+\.[a-z]{2,}/i.test(t), `${f} : hôte n8n`);
    assert.ok(!/chevalier-ia-[a-z0-9]/i.test(t), `${f} : projet Google`);
    if (f !== 'tests/robot-demo-vocal-statique.test.js') assert.ok(!contientNomClientEssaiEnDebutDeMot(t) && !/\bmca[-\s]?etanch|audrey|charras|ingrid/i.test(t), `${f} : nom de client`); // ce fichier contient la liste elle-même
  }
  // Code, workflow et doc : aucun domaine réel (seulement des domaines réservés aux essais).
  for (const f of [...code, WORKFLOW, 'docs/robots.md']) {
    const t = lire(f);
    for (const m of t.matchAll(/\b([a-z0-9-]+\.)+(fr|com|net|org|io|eu|dev|app|cloud)\b/gi)) {
      // Seule exception (A63, 30/11/2026) : les adresses publiques des API de Google lues par le robot de conformité (rien de propre à Jérôme).
      if (f === 'scripts/robots/conformite/robot.js' && /^(sqladmin|monitoring)\.googleapis\.com$/i.test(m[0])) continue;
      assert.fail(`${f} : domaine réel « ${m[0]} »`);
    }
  }
});
