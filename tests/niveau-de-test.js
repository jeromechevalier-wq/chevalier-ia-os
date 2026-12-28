// Décide du niveau de test d'une PR : rapide, docs, plateforme ou complet.
// Appelé par le job « Niveau de test » de .github/workflows/tests.yml (lit des variables d'environnement, écrit $GITHUB_OUTPUT).
// La décision est une fonction pure (decider) pour être testée hors réseau : tests/actions-temps.test.js.
// Mêmes règles qu'avant (19/10, 21/10 et 25/10/2026) + la voie « docs » (31/10/2026) : une PR qui ne change QUE de la documentation
// ne lance ni navigateur ni émulateurs, seulement les 7 fichiers de test qui lisent docs/ (npm run test:docs, environ 1 à 2 minutes).
import { appendFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';
import { fichiersDeSerie } from './series.js';

// Fichiers sensibles : règles de sécurité, configuration Firebase, workflows GitHub, outillage des tests (pas les fichiers de test eux-mêmes).
export const SENSIBLES = /^(firestore\.rules$|storage\.rules$|firebase[^/]*\.json$|\.github\/workflows\/|tests\/(lancer-tout\.js|lancer-serie\.js|series\.js|series\.json|niveau-de-test\.js|ports\.js|playwright\.config\.js|package-lock\.json|e2e\/outils\.js|e2e\/serveur\.js)$)/;
// Documentation seule : non publiée par Hosting (hosting.ignore de firebase.json) ou hors de tout déploiement.
export const DOCS = /^(docs\/|wiki\/|README\.md$|CLAUDE\.md$|PROMPT-CONSTRUCTION\.md$|\.github\/A-FAIRE\.md$)/;
// Les essais de la base (outils/base/tester-*.mjs, 26/12/2026) : le job « Essais base » tourne si le choix en retient au moins un.
const essaisBase = createRequire(import.meta.url)('../outils/base/choisir-essais.js');
const SPEC = /^tests\/e2e\/[A-Za-z0-9._-]+\.spec\.js$/;
// La base (22/12/2026) : une PR qui touche ces chemins lance en plus le job « Base » (.github/workflows/base.yml : le passage entier de
// outils/base/tester.js sur un PostgreSQL jetable), que la coche « Tests » attend. Mêmes chemins que le déclencheur « push » de base.yml.
// Pas functions/src/base/ : aucun test SQL ne lit ce dossier. Pas les fichiers .md de outils/base/ (REGLES.md seul ne change aucun test).
export const CHEMINS_BASE = /^(outils\/base\/(?!.*\.md$)|\.github\/workflows\/base\.yml$)/;

export function decider({ evenement, completDemande, etiquettes = '', fichiers = [], fichiersAjoutesOuModifies = [], changements = [] }) {
  let complet = false;
  if (evenement === 'workflow_dispatch') {
    complet = String(completDemande) === 'true';
  } else {
    if (`,${etiquettes},`.includes(',tests-complets,')) complet = true;
    if (fichiers.some((f) => SENSIBLES.test(f))) complet = true;
  }
  let plateforme = '';
  if (evenement === 'pull_request' && !complet && fichiers.some((f) => f.startsWith('functions-plateforme/'))) plateforme = 'true';
  // Un essai des séries de la plateforme ajouté ou modifié : « rapide » ne le jouerait pas, sa propre PR lance donc ces séries.
  if (evenement === 'pull_request' && !complet) {
    const series = ['storage', 'outil-client', 'automatisations'].flatMap((s) => fichiersDeSerie(s));
    if (fichiersAjoutesOuModifies.some((f) => series.includes(f.replace(/^tests\//, '')))) plateforme = 'true';
  }
  let specs = '';
  if (evenement === 'pull_request') {
    specs = fichiersAjoutesOuModifies.filter((f) => SPEC.test(f)).map((f) => `${f.replace(/^tests\//, '')} `).join('');
  }
  const docs = evenement === 'pull_request' && !complet && fichiers.length > 0 && fichiers.every((f) => DOCS.test(f));
  // Indépendant du niveau (rapide ou complet) ; jamais avec « docs » (aucun de ces chemins n'est de la documentation seule).
  const base = evenement === 'pull_request' && fichiers.some((f) => CHEMINS_BASE.test(f));
  // Palier complet : « depuis » est vide dans tests.yml, donc tous les essais, s'il y en a au moins un de concerné.
  const essais = evenement === 'pull_request' && changements.length > 0 && essaisBase.choisir(changements).essais.length > 0;
  return { complet, plateforme, specs, docs, base, essais };
}

let gitEnPanne = false;
function git(...args) {
  try {
    return execFileSync('git', args, { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 }).split('\n').filter(Boolean);
  } catch (e) {
    console.error('git a échoué :', e.message);
    gitEnPanne = true;
    return [];
  }
}

function main() {
  const { EVENEMENT, COMPLET_DEMANDE, ETIQUETTES = '', BASE = '', GITHUB_OUTPUT } = process.env;
  const pr = EVENEMENT === 'pull_request' && BASE;
  // --no-renames : un fichier déplacé compte pour son ANCIEN et son NOUVEAU nom (sinon une migration sortie de outils/base/ ne serait pas vue).
  const fichiers = pr ? git('diff', '--name-only', '--no-renames', BASE, 'HEAD') : [];
  const ajoutes = pr ? git('diff', '--name-only', '--no-renames', '--diff-filter=AM', BASE, 'HEAD') : [];
  const statuts = pr ? git('diff', '--name-status', '--no-renames', BASE, 'HEAD') : [];
  const changements = statuts.map((l) => { const [statut, fichier] = l.split('\t'); return { statut, fichier }; });
  // Liste des fichiers illisible : on ne décide pas sur « rien n'a changé » (les tests de la base seraient sautés) ; le job échoue, « Tests » est rouge.
  if (pr && gitEnPanne) {
    console.error('Impossible de lire les fichiers changés par la PR : aucun niveau choisi, la coche « Tests » sera rouge. Relancer le job.');
    process.exit(1);
  }
  const r = decider({ evenement: EVENEMENT, completDemande: COMPLET_DEMANDE, etiquettes: ETIQUETTES, fichiers, fichiersAjoutesOuModifies: ajoutes, changements });
  const sortie = { complet: String(r.complet), plateforme: r.plateforme, specs: r.specs, docs: String(r.docs), base: String(r.base), essais: String(r.essais) };
  const niveau = r.complet ? 'complet' : r.docs ? 'docs' : 'rapide';
  console.log(`Niveau : ${niveau} (${fichiers.length} fichier(s) changé(s)). Parcours de la PR : ${r.specs.trim() || 'aucun'}. Tests de la base : ${r.base ? 'oui' : 'non'}. Essais de la base : ${r.essais ? 'oui' : 'non'}.`);
  if (r.complet) {
    if (`,${ETIQUETTES},`.includes(',tests-complets,')) console.log('Étiquette tests-complets : palier complet.');
    const sensibles = fichiers.filter((f) => SENSIBLES.test(f));
    if (sensibles.length) console.log(`Fichiers sensibles touchés : palier complet.\n${sensibles.join('\n')}`);
  }
  const lignes = Object.entries(sortie).map(([k, v]) => `${k}=${v}`).join('\n') + '\n';
  if (GITHUB_OUTPUT) appendFileSync(GITHUB_OUTPUT, lignes); else process.stdout.write(lignes);
}

if (process.argv[1] === fileURLToPath(import.meta.url)) main();
