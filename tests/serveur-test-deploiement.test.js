// Serveur de test d'un espace client, PR 5 : les workflows de déploiement. Sans réseau, sans secret : lit les fichiers.
// Verrou principal : le workflow de TEST ne contient aucune cible de production ; le workflow de PRODUCTION est manuel, confirmé, et n'utilise jamais le test.
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync, mkdtempSync, mkdirSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { RACINE, FONCTIONS_TEST, ETAPE_PUBLICATION, SECTION_FONCTIONS_TEST, problemesConfigTest, problemesCible, problemesProjet, preparerPublication, problemeCompte, valeurOnly, etapePubliee } from '../scripts/serveur-test-verrou.js';
import { connexionDuSiteTest } from '../js/os/serveur.js';

const lire = (f) => readFileSync(join(RACINE, f), 'utf8');
const sansCommentaires = (t) => t.replace(/^\s*#.*$/gm, '');
const TEST = sansCommentaires(lire('.github/workflows/serveur-test-deploiement.yml'));
const PROD = sansCommentaires(lire('.github/workflows/serveur-production-deploiement.yml'));
const SITE = 'un-site-test';

describe('Workflow de TEST : aucune cible de production', () => {
  test('nom conforme à la règle des espaces et déclencheurs : fusion sur main + lancement manuel, rien d\'autre', () => {
    assert.match(TEST, /^name: Serveur de test - Déploiement$/m);
    assert.match(TEST, /push:\s*\n\s*branches:\s*\n\s*- main/);
    assert.match(TEST, /workflow_dispatch:/);
    assert.ok(!/schedule:|pull_request|workflow_run/.test(TEST));
  });
  test('il ne lit que les valeurs du TEST : aucun secret de production, du CRM ou de la plateforme', () => {
    const secrets = [...TEST.matchAll(/secrets\.([A-Z0-9_]+)/g)].map((m) => m[1]);
    assert.deepEqual([...new Set(secrets)].sort(), ['SERVEUR_CLE_PUBLIQUE_TEST', 'SERVEUR_ESPACE_BADGE', 'SERVEUR_PROJET_FIREBASE', 'SERVEUR_SITE_TEST', 'SERVEUR_TEST_COMPTE_DE_SERVICE']);
    assert.ok(!/_PROD\b|CHEVALIER_IA_OS|CHEVALIER_IA_APP/.test(TEST));
  });
  test('chaque « firebase deploy » utilise la configuration de test, un « --only » nommé, jamais firebase.json', () => {
    const lignes = TEST.split('\n').filter((l) => /firebase-tools@[\d.]+ deploy/.test(l));
    assert.equal(lignes.length, 1);
    for (const l of lignes) {
      assert.match(l, /--config firebase\.serveur-test\.json/);
      assert.match(l, /--only "\$cible"/);
      assert.match(l, /--project "\$PROJET_FIREBASE"/);
    }
    assert.ok(!/firebase\.json|firebase\.plateforme\.json/.test(TEST));
    assert.ok(!/--only\s+"?(hosting|functions|firestore|storage|tout)\b/.test(TEST), 'aucune cible générale en dur');
  });
  test('le verrou tourne AVANT la publication, et la publication ne part que si tout est branché', () => {
    const iVerrou = TEST.indexOf('serveur-test-verrou.js verifier');
    const iDeploy = TEST.indexOf('firebase-tools@');
    assert.ok(iVerrou > 0 && iVerrou < iDeploy);
    assert.match(TEST, /Publier le site de test[\s\S]*?if: \$\{\{ steps\.pret\.outputs\.pret == 'oui' \}\}/);
  });
  test('dépôt public : aucun nom de projet, de site ni de client en dur', () => {
    for (const t of [TEST, PROD, lire('scripts/serveur-test-verrou.js')]) {
      assert.ok(!/chevalier-ia-[a-z0-9]/i.test(t));
      assert.ok(!/AIza|private_key|BEGIN [A-Z ]*KEY/.test(t));
    }
  });
  test('droits minimaux, un seul déploiement à la fois (groupe commun test + production), environnement serveur-test', () => {
    assert.match(TEST, /permissions:\s*\n\s*contents: read/);
    assert.match(TEST, /concurrency:\s*\n\s*group: serveur-deploiement\n\s*cancel-in-progress: false/);
    assert.match(PROD, /group: serveur-deploiement\n/);
    assert.match(TEST, /environment: serveur-test/);
    assert.match(PROD, /environment: serveur-production/);
  });
  test('refus hors de main en toute première étape', () => {
    const premiere = TEST.slice(TEST.indexOf('steps:'));
    assert.ok(premiere.indexOf('refs/heads/main') < premiere.indexOf('actions/checkout'));
  });
  test('pas branché (valeur ou fichier de configuration manquant) : avertissement + résumé, main ne casse pas ; lancement manuel : échec', () => {
    assert.match(TEST, /firebase\.serveur-test\.json \]/);
    assert.match(TEST, /::warning::/);
    assert.match(TEST, /GITHUB_STEP_SUMMARY/);
    assert.match(TEST, /workflow_dispatch" \]; then exit 1/);
  });
  test('l\'étape de publication porte le nom que cherche la production', () => assert.ok(TEST.includes(`name: ${ETAPE_PUBLICATION}`)));
});

describe('Workflow de PRODUCTION : manuel, confirmé, jamais le test', () => {
  test('uniquement « workflow_dispatch » : jamais automatique', () => {
    assert.match(PROD, /^name: Serveur de production - Déploiement \(manuel\)$/m);
    assert.match(PROD, /workflow_dispatch:/);
    assert.ok(!/^\s{2}(push|schedule|pull_request|pull_request_target|workflow_run|release|repository_dispatch):/m.test(PROD));
  });
  test('phrase de confirmation, commit déjà essayé sur le test et présent dans main', () => {
    assert.match(PROD, /JE POUSSE EN PRODUCTION/);
    assert.match(PROD, /merge-base --is-ancestor/);
    assert.match(PROD, /serveur-test-deploiement\.yml\/runs\?head_sha=/);
  });
  test('il n\'utilise jamais la configuration ni le secret du test, et vérifie que la clé n\'est pas celle du test', () => {
    assert.ok(!/firebase\.serveur-test\.json|_TEST\b/.test(PROD));
    assert.match(PROD, /--config firebase\.json/);
    assert.match(PROD, /attendu:"production"/);
    assert.deepEqual([...new Set([...PROD.matchAll(/secrets\.([A-Z0-9_]+)/g)].map((m) => m[1]))], ['SERVEUR_PROJET_FIREBASE', 'SERVEUR_PROD_COMPTE_DE_SERVICE']);
  });
  test('« déjà publié en test » = étape de publication RÉUSSIE (un run « non branché » ou « sauté » ne compte pas)', () => {
    assert.match(PROD, /runs\/\$id\/jobs/);
    assert.match(PROD, /serveur-test-verrou\.js etape-publiee/);
    const job = (conclusion) => ({ jobs: [{ steps: [{ name: 'Autre', conclusion: 'success' }, { name: ETAPE_PUBLICATION, conclusion }] }] });
    assert.equal(etapePubliee(job('success')), true);
    assert.equal(etapePubliee(job('skipped')), false);
    assert.equal(etapePubliee(job('failure')), false);
    assert.equal(etapePubliee({ jobs: [] }), false);
    assert.equal(etapePubliee(null), false);
  });
  test('le commit est validé par une expression bash (pas de grep)', () => {
    assert.match(PROD, /\[\[ ! "\$COMMIT" =~ \^\[0-9a-f\]\{40\}\$ \]\]/);
    assert.ok(!/grep -Eq/.test(PROD));
  });
  test('l\'hébergement depuis GitHub exige d\'accepter la perte des photos de connexion (elles sont sur le Mac)', () => {
    assert.match(PROD, /hosting\|tout\) if \[ "\$SANS_PHOTOS" != "oui" \]/);
  });
});

describe('Verrou du fichier de configuration de test (scripts/serveur-test-verrou.js)', () => {
  const bon = { functions: [{ ...SECTION_FONCTIONS_TEST }], hosting: { target: 'serveur-test', public: '.', rewrites: [{ source: '/espace/**', destination: '/espace/index.html' }, { source: '/base-porte/**', run: { serviceId: 'basePorteTest', region: 'europe-west9' } }] } };
  test('SITE_TEST doit valoir <projet>-test et la clé est obligatoire (verifier, via le script)', async () => {
    const { execFileSync } = await import('node:child_process');
    const lancer = (env) => { try { execFileSync(process.execPath, [join(RACINE, 'scripts/serveur-test-verrou.js'), 'verifier'], { env: { PATH: process.env.PATH, ...env }, stdio: 'pipe' }); return 0; } catch (e) { return e.status; } };
    // le fichier de test peut être absent (PR 2/3) : dans les deux cas, ces appels doivent échouer
    assert.equal(lancer({ PROJET_FIREBASE: 'p', SITE_TEST: 'autre-test', COMPTE_DE_SERVICE: '{"client_email":"x-test@p.iam"}' }), 1);
    assert.equal(lancer({ PROJET_FIREBASE: 'p', SITE_TEST: 'p-test' }), 1);
  });
  test('une configuration de test correcte passe', () => assert.deepEqual(problemesConfigTest(bon, { siteTest: SITE }), []));
  test('un autre site que celui du test est refusé', () => {
    assert.ok(problemesConfigTest({ hosting: { target: 'serveur-test', site: 'site-de-production' } }, { siteTest: SITE }).length);
    assert.ok(problemesConfigTest(bon, { siteTest: 'site-de-production' }).length, 'SITE_TEST sans « -test »');
  });
  test('une réécriture vers une fonction de production est refusée (mcp, porte, basePorte…)', () => {
    for (const id of ['mcp', 'porte', 'basePorte', 'devisBase', 'depotdocument', 'basePorteTestBis']) {
      const c = { hosting: { target: 'serveur-test', rewrites: [{ source: '/x', run: { serviceId: id } }] } };
      assert.ok(problemesConfigTest(c, { siteTest: SITE }).length, id);
    }
  });
  test('règles Firestore, Storage et autres services partagés interdits', () => {
    for (const s of ['firestore', 'storage', 'database', 'extensions']) assert.ok(problemesConfigTest({ ...bon, [s]: {} }, { siteTest: SITE }).length, s);
  });
  test('pas de section hosting = rien à publier = refus ; configuration illisible refusée', () => {
    assert.ok(problemesConfigTest({ functions: [] }, { siteTest: SITE }).length);
    assert.ok(problemesConfigTest(null, { siteTest: SITE }).length);
  });
  test('la clé de déploiement : test pour le test, autre chose pour la production', () => {
    assert.equal(problemeCompte('deploiement-test@projet.iam.gserviceaccount.com', { attendu: 'test' }), '');
    assert.ok(problemeCompte('deploiement@projet.iam.gserviceaccount.com', { attendu: 'test' }));
    assert.equal(problemeCompte('deploiement@projet.iam.gserviceaccount.com', { attendu: 'production' }), '');
    assert.ok(problemeCompte('deploiement-test@projet.iam.gserviceaccount.com', { attendu: 'production' }));
    assert.ok(problemeCompte('pas une adresse', { attendu: 'test' }));
  });
  test('« --only » nomme le site de test et les fonctions de test, rien de général', () => {
    const v = valeurOnly();
    assert.equal(v, `hosting:serveur-test,${FONCTIONS_TEST.map((f) => `functions:${f}`).join(',')}`);
    for (const f of FONCTIONS_TEST) assert.match(f, /Test$/);
  });
  test('le vrai firebase.serveur-test.json respecte le verrou', () => {
    const c = JSON.parse(lire('firebase.serveur-test.json'));
    assert.deepEqual(problemesConfigTest(c, { siteTest: 'un-site-test' }), []);
  });
});

describe('A9 : le test publie vraiment la porte de test, et rien ne peut viser la production', () => {
  const vraie = JSON.parse(lire('firebase.serveur-test.json'));
  const PROJET = 'projet-exemple';
  const racineTemporaire = () => {
    const r = mkdtempSync(join(tmpdir(), 'a9-'));
    mkdirSync(join(r, 'functions'));
    writeFileSync(join(r, '.firebaserc'), lire('.firebaserc'));
    return r;
  };
  const env = { PROJET_FIREBASE: PROJET, SITE_TEST: `${PROJET}-test`, CLE_PUBLIQUE_TEST: 'cle-publique-exemple', ESPACE_BADGE: 'exemple' };

  test('A9.1 chaque cible de « --only » a sa section dans le vrai fichier de test (sinon firebase-tools l\'écarte sans erreur)', () => {
    for (const c of valeurOnly().split(',')) assert.ok(c.split(':')[0] in vraie, c);
  });
  test('A9.2 le verrou refuse : sans « functions », deux ensembles de code, autre source, commande de préparation ajoutée, crochet sur le site, section inconnue', () => {
    const refus = (c) => assert.ok(problemesConfigTest(c, { siteTest: SITE }).length, JSON.stringify(c).slice(0, 200));
    const { functions: f, ...sans } = vraie;
    refus(sans);
    refus({ ...vraie, functions: [...f, { ...f[0], codebase: 'autre' }] });
    refus({ ...vraie, functions: [{ ...f[0], source: 'functions-plateforme' }] });
    refus({ ...vraie, functions: [{ ...f[0], codebase: 'autre' }] });
    refus({ ...vraie, functions: [{ ...f[0], predeploy: [...f[0].predeploy, 'firebase deploy'] }] });
    refus({ ...vraie, hosting: { ...vraie.hosting, predeploy: 'firebase deploy' } });
    refus({ ...vraie, hosting: [vraie.hosting, vraie.hosting] });
    refus({ ...vraie, apps: {} });
  });
  test('A9.3 « --only » : toute cible de production est refusée', () => {
    assert.deepEqual(problemesCible(valeurOnly()), []);
    for (const c of ['functions', 'hosting', 'firestore:rules', 'storage', 'functions:basePorte', 'functions:mcp', `${valeurOnly()},functions`, '']) assert.ok(problemesCible(c).length, c);
  });
  test('A9.4 les projets de production du dépôt (.firebaserc) sont refusés, comme un nom mal formé', () => {
    const projets = Object.values(JSON.parse(lire('.firebaserc')).projects);
    assert.ok(projets.length >= 2);
    for (const p of projets) assert.ok(problemesProjet(p).length, 'projet de production accepté');
    for (const p of ['', undefined, '../x', 'a b']) assert.ok(problemesProjet(p).length);
    assert.deepEqual(problemesProjet(PROJET), []);
    for (const p of projets) assert.throws(() => preparerPublication({ ...env, PROJET_FIREBASE: p, SITE_TEST: `${p}-test` }, racineTemporaire()), /Verrou/);
  });
  test('A9.5 la préparation active la porte de test et fabrique une connexion que la page de test accepte', () => {
    const r = racineTemporaire();
    preparerPublication(env, r);
    assert.equal(readFileSync(join(r, 'functions', `.env.${PROJET}`), 'utf8'), 'SERVEUR_TEST_ACTIF=oui\n');
    const c = JSON.parse(readFileSync(join(r, 'connexion-base.json'), 'utf8'));
    assert.deepEqual(Object.keys(c).sort(), Object.keys(JSON.parse(lire('outils/serveur-test/connexion-base.exemple.json'))).sort());
    assert.equal(connexionDuSiteTest(c, `https://${PROJET}-test.web.app`).ok, true);
    assert.ok(!vraie.hosting.ignore.includes('connexion-base.json'), 'le fichier est bien publié avec le site de test');
  });
  test('A9.6 une valeur manquante ou un autre site : rien n\'est écrit', () => {
    for (const mauvais of [{ CLE_PUBLIQUE_TEST: '' }, { CLE_PUBLIQUE_TEST: '{"cle_liens":"x"}' }, { ESPACE_BADGE: '' }, { SITE_TEST: PROJET }]) {
      const r = racineTemporaire();
      assert.throws(() => preparerPublication({ ...env, ...mauvais }, r), /Verrou/);
      assert.ok(!existsSync(join(r, 'connexion-base.json')) && !existsSync(join(r, 'functions', `.env.${PROJET}`)));
    }
  });
  test('A9.7 test : site contrôlé et préparation AVANT la publication, valeurs contrôlées par « branché ? »', () => {
    const iDeploy = TEST.indexOf('firebase-tools@');
    for (const s of ['verifier-site.js', 'serveur-test-verrou.js preparer']) assert.ok(TEST.indexOf(s) > 0 && TEST.indexOf(s) < iDeploy, s);
    for (const v of ['CLE_PUBLIQUE_TEST', 'ESPACE_BADGE']) assert.match(TEST, new RegExp(`\\[ -z "\\$${v}" \\] && manque=`));
  });
  test('A9.8 production : la porte de test est déclarée AVANT « firebase deploy » (sinon « --force » la supprime)', () => {
    const i = PROD.indexOf("printf 'SERVEUR_TEST_ACTIF=oui\\n' > \"functions/.env.$PROJET_FIREBASE\"");
    assert.ok(i > 0 && i < PROD.indexOf('firebase-tools@'));
  });
  test('A9.9 aucune valeur d\'infrastructure en « variable » GitHub (les journaux d\'un dépôt public l\'afficheraient)', () => {
    for (const t of [TEST, PROD]) assert.ok(!/\bvars\./.test(t));
  });
});
