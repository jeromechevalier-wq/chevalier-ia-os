// Garde (22/12/2026) : tout fichier de test du dépôt est joué par GitHub, ou figure dans EXCEPTIONS avec sa raison.
// Pourquoi : un fichier qu'aucune série ne prend ne tourne jamais et personne ne voit qu'il est rouge (les séries se construisent seules, voir series.js).
// « Joué par GitHub » = atteint depuis une commande `run:` de tests.yml ou tests-nuit.yml, en suivant les `npm run`, lancer-serie.js et lancer-tout.js.
// test:docs ne compte pas : cette voie ne tourne que pour une PR de documentation seule. Un workflow de déploiement ne compte pas non plus.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { fichiersDeSerie } from './series.js';

const RACINE = fileURLToPath(new URL('..', import.meta.url));
const lire = (f) => readFileSync(join(RACINE, f), 'utf8');

// Chemin depuis la racine → pourquoi GitHub ne le joue pas. Une exception se retire dès que le fichier est joué (TI-3 le demande).
const EXCEPTIONS = {
  'tests/instantanes.test.js': 'Rouge au 22/12/2026 : « P1.0 chaque module a SA mémoire » exige le texte exact de arreterEcrans() des Factures, qui vide maintenant plus de mémoires. Test à mettre à jour à part, puis à retirer de « jamais » dans tests/series.json.',
};

const WORKFLOWS = ['.github/workflows/tests.yml', '.github/workflows/tests-nuit.yml'];
const VOIES_PARTIELLES = new Set(['test:docs']);
const EST_UN_TEST = /\.(test|spec)\.(js|mjs|cjs|ts)$/;
const sansCommentaires = (t, debut) => t.split('\n').filter((l) => !l.trimStart().startsWith(debut)).join('\n');

/** Les fichiers joués (chemins depuis la racine) et `navigateur` : vrai si la suite Playwright entière est lancée. */
function joues({ workflows, scripts, lanceur, serie = fichiersDeSerie }) {
  const fichiers = new Set();
  const vus = new Set();
  let navigateur = false;
  const suivre = (texte) => {
    if (/lancer-tout\.js[^\n]*--e2e --project=/.test(texte)) navigateur = true; // sans nom de spec : toute la suite, découpée en parties
    for (const [f] of texte.matchAll(/[\w./-]+\.test\.(?:js|mjs|cjs|ts)(?![\w.])/g)) fichiers.add(`tests/${f}`);
    for (const [, s] of texte.matchAll(/lancer-serie\.js ([\w-]+)/g)) for (const f of serie(s)) fichiers.add(`tests/${f}`);
    // `npm run X` partout ; 'test:X' entre apostrophes : la façon dont lancer-tout.js lit les listes.
    for (const m of texte.matchAll(/npm run ([\w:-]+)|'(test:[\w-]+)'/g)) {
      const nom = m[1] ?? m[2];
      if (vus.has(nom) || VOIES_PARTIELLES.has(nom)) continue;
      vus.add(nom);
      const script = scripts[nom] ?? '';
      suivre(script);
      if (script.includes('lancer-tout.js')) suivre(sansCommentaires(lanceur, '//'));
    }
  };
  for (const w of workflows) suivre(sansCommentaires(w, '#'));
  return { fichiers, navigateur };
}

const orphelins = (tests, { fichiers, navigateur }) => tests.filter((f) => !fichiers.has(f) && !(navigateur && /^tests\/e2e\/.*\.spec\.js$/.test(f)));

// Les fichiers suivis par Git et ceux qui viennent d'être créés (pas encore ajoutés) ; jamais les copies ignorées (node_modules, partage/).
const TESTS = execFileSync('git', ['ls-files', '-z', '--cached', '--others', '--exclude-standard'], { cwd: RACINE, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 })
  .split('\0').filter((f) => EST_UN_TEST.test(f) && existsSync(join(RACINE, f)));
const JOUES = joues({ workflows: WORKFLOWS.map(lire), scripts: JSON.parse(lire('tests/package.json')).scripts, lanceur: lire('tests/lancer-tout.js') });

test('TI-1 la lecture des listes marche : les séries connues et le navigateur sont bien trouvés', () => {
  assert.ok(TESTS.length > 500, `seulement ${TESTS.length} fichiers de test trouvés`);
  assert.equal(JOUES.navigateur, true, 'la suite navigateur n\'est plus lancée par GitHub');
  // Un fichier par série : règles, logique, statique, fonctions, porte, storage, outil client, automatisations.
  for (const f of ['regles', 'logique', 'statique', 'mcp', 'porte-firestore', 'regles-storage', 'outil-client', 'automatisations-synchro']) {
    assert.ok(JOUES.fichiers.has(`tests/${f}.test.js`), `${f}.test.js n'est plus joué par GitHub`);
  }
});

test('TI-2 aucun fichier de test oublié : chacun est joué par GitHub ou figure dans EXCEPTIONS', () => {
  const oublies = orphelins(TESTS, JOUES).filter((f) => !Object.hasOwn(EXCEPTIONS, f));
  assert.deepEqual(oublies, [], `Jamais joués par GitHub :\n  ${oublies.join('\n  ')}\nPoser le fichier directement dans tests/ sous le nom <nom>.test.js (logique) ou <nom>.<série>.test.js (voir series.js) ; un parcours navigateur va dans tests/e2e/<nom>.spec.js.`);
});

test('TI-3 chaque exception est encore vraie et justifiée', () => {
  const restants = orphelins(TESTS, JOUES);
  for (const [f, raison] of Object.entries(EXCEPTIONS)) {
    assert.ok(restants.includes(f), `${f} : joué ou disparu, retirer son exception`);
    assert.ok(raison.trim().length >= 40, `${f} : écrire la raison de l'exception`);
  }
});

test('TI-4 la garde attrape un oubli : hors liste, liste jamais lancée, voie docs seule, commentaire, mauvais dossier', () => {
  const faux = joues({
    workflows: ['# npm run test:commentaire\nrun: npm run test:rapide\nrun: npm run test:docs\nrun: node lancer-tout.js --e2e --project=ordinateur --shard=1/8'],
    scripts: {
      'test:rapide': 'node lancer-tout.js --rapide', 'test:logique': 'node --test a.test.js', 'test:docs': 'node --test docs.test.js',
      'test:jamais': 'node --test jamais.test.js', 'test:commentaire': 'node --test commentaire.test.js',
    },
    lanceur: "// interieur('test:jamais')\netape('logique', 'npm run test:logique')",
  });
  const tests = ['a', 'oublie', 'docs', 'jamais', 'commentaire'].map((n) => `tests/${n}.test.js`).concat('tests/e2e/x.spec.js', 'tests/y.spec.js', 'tests/e2e/z.test.js', 'functions/a.test.js');
  assert.deepEqual(orphelins(tests, faux), ['tests/oublie.test.js', 'tests/docs.test.js', 'tests/jamais.test.js', 'tests/commentaire.test.js', 'tests/y.spec.js', 'tests/e2e/z.test.js', 'functions/a.test.js']);
});

test('TI-5 une série n\'est comptée que si GitHub la lance vraiment', () => {
  const faux = joues({
    workflows: ['run: npm run test:a'], lanceur: '', serie: (s) => [`${s}.test.js`],
    scripts: { 'test:a': 'node lancer-serie.js jouee', 'test:b': 'node lancer-serie.js oubliee' },
  });
  assert.deepEqual([...faux.fichiers], ['tests/jouee.test.js']);
});
