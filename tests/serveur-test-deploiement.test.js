// Serveur de test de SCAB 04, PR 5 : les workflows de déploiement. Sans réseau, sans secret : lit les fichiers.
// Verrou principal : le workflow de TEST ne contient aucune cible de production ; le workflow de PRODUCTION est manuel, confirmé, et n'utilise jamais le test.
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { RACINE, FONCTIONS_TEST, problemesConfigTest, problemeCompte, valeurOnly } from '../scripts/serveur-test-scab04.js';

const lire = (f) => readFileSync(join(RACINE, f), 'utf8');
const sansCommentaires = (t) => t.replace(/^\s*#.*$/gm, '');
const TEST = sansCommentaires(lire('.github/workflows/scab04-deploiement-test.yml'));
const PROD = sansCommentaires(lire('.github/workflows/scab04-deploiement-production.yml'));
const SITE = 'un-site-test';

describe('Workflow de TEST : aucune cible de production', () => {
  test('nom conforme à la règle des espaces et déclencheurs : fusion sur main + lancement manuel, rien d\'autre', () => {
    assert.match(TEST, /^name: scab04 - Déploiement serveur de test$/m);
    assert.match(TEST, /push:\s*\n\s*branches:\s*\n\s*- main/);
    assert.match(TEST, /workflow_dispatch:/);
    assert.ok(!/schedule:|pull_request|workflow_run/.test(TEST));
  });
  test('il ne lit que les valeurs du TEST : aucun secret de production, du CRM ou de la plateforme', () => {
    const secrets = [...TEST.matchAll(/secrets\.([A-Z0-9_]+)/g)].map((m) => m[1]);
    assert.deepEqual([...new Set(secrets)], ['SCAB04_FIREBASE_SERVICE_ACCOUNT_TEST']);
    assert.ok(!/_PROD\b|CHEVALIER_IA_OS|CHEVALIER_IA_APP/.test(TEST));
  });
  test('chaque « firebase deploy » utilise la configuration de test, un « --only » nommé, jamais firebase.json', () => {
    const lignes = TEST.split('\n').filter((l) => /firebase-tools@[\d.]+ deploy/.test(l));
    assert.equal(lignes.length, 1);
    for (const l of lignes) {
      assert.match(l, /--config firebase\.scab04-test\.json/);
      assert.match(l, /--only "\$cible"/);
      assert.match(l, /--project "\$PROJET_FIREBASE"/);
    }
    assert.ok(!/firebase\.json|firebase\.plateforme\.json/.test(TEST));
    assert.ok(!/--only\s+"?(hosting|functions|firestore|storage|tout)\b/.test(TEST), 'aucune cible générale en dur');
  });
  test('le verrou tourne AVANT la publication, et la publication ne part que si tout est branché', () => {
    const iVerrou = TEST.indexOf('serveur-test-scab04.js verifier');
    const iDeploy = TEST.indexOf('firebase-tools@');
    assert.ok(iVerrou > 0 && iVerrou < iDeploy);
    assert.match(TEST, /Publier le site de test[\s\S]*?if: \$\{\{ steps\.pret\.outputs\.pret == 'oui' \}\}/);
  });
  test('dépôt public : aucun nom de projet, de site ni de client en dur', () => {
    for (const t of [TEST, PROD, lire('scripts/serveur-test-scab04.js')]) {
      assert.ok(!/scab04-test|chevalier-ia-scab04|scab04essai/i.test(t.replace(/SCAB04_[A-Z_]+|scab04-deploiement-[a-z]+\.yml|scripts\/serveur-test-scab04\.js|firebase\.scab04-test\.json|serveur-test-scab04/gi, '')));
      assert.ok(!/AIza|private_key|BEGIN [A-Z ]*KEY/.test(t));
    }
  });
  test('droits minimaux et un seul déploiement à la fois', () => {
    assert.match(TEST, /permissions:\s*\n\s*contents: read/);
    assert.match(TEST, /concurrency:[\s\S]*?cancel-in-progress: false/);
  });
});

describe('Workflow de PRODUCTION : manuel, confirmé, jamais le test', () => {
  test('uniquement « workflow_dispatch » : jamais automatique', () => {
    assert.match(PROD, /^name: scab04 - Déploiement serveur de production \(manuel\)$/m);
    assert.match(PROD, /workflow_dispatch:/);
    assert.ok(!/^\s{2}(push|schedule|pull_request|pull_request_target|workflow_run|release|repository_dispatch):/m.test(PROD));
  });
  test('phrase de confirmation, commit déjà essayé sur le test et présent dans main', () => {
    assert.match(PROD, /JE POUSSE EN PRODUCTION/);
    assert.match(PROD, /merge-base --is-ancestor/);
    assert.match(PROD, /scab04-deploiement-test\.yml\/runs\?head_sha=/);
  });
  test('il n\'utilise jamais la configuration ni le secret du test, et vérifie que la clé n\'est pas celle du test', () => {
    assert.ok(!/firebase\.scab04-test\.json|_TEST\b/.test(PROD));
    assert.match(PROD, /--config firebase\.json/);
    assert.match(PROD, /attendu:"production"/);
    assert.deepEqual([...new Set([...PROD.matchAll(/secrets\.([A-Z0-9_]+)/g)].map((m) => m[1]))], ['SCAB04_FIREBASE_SERVICE_ACCOUNT_PROD']);
  });
  test('l\'hébergement depuis GitHub exige d\'accepter la perte des photos de connexion (elles sont sur le Mac)', () => {
    assert.match(PROD, /hosting\|tout\) if \[ "\$SANS_PHOTOS" != "oui" \]/);
  });
});

describe('Verrou du fichier de configuration de test (scripts/serveur-test-scab04.js)', () => {
  const bon = { functions: [{ source: 'functions', codebase: 'default' }], hosting: { site: SITE, public: '.', rewrites: [{ source: '/espace/**', destination: '/espace/index.html' }, { source: '/base-porte/**', run: { serviceId: 'basePorteTest', region: 'europe-west9' } }] } };
  test('une configuration de test correcte passe', () => assert.deepEqual(problemesConfigTest(bon, { siteTest: SITE }), []));
  test('un autre site que celui du test est refusé', () => {
    assert.ok(problemesConfigTest({ hosting: { site: 'site-de-production' } }, { siteTest: SITE }).length);
    assert.ok(problemesConfigTest(bon, { siteTest: 'site-de-production' }).length, 'SITE_TEST sans « -test »');
  });
  test('une réécriture vers une fonction de production est refusée (mcp, porte, basePorte…)', () => {
    for (const id of ['mcp', 'porte', 'basePorte', 'devisBase', 'depotdocument', 'basePorteTestBis']) {
      const c = { hosting: { site: SITE, rewrites: [{ source: '/x', run: { serviceId: id } }] } };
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
    const v = valeurOnly(SITE);
    assert.equal(v, `hosting:${SITE},${FONCTIONS_TEST.map((f) => `functions:${f}`).join(',')}`);
    for (const f of FONCTIONS_TEST) assert.match(f, /Test$/);
  });
  test('si firebase.scab04-test.json existe (PR 2/3), il respecte le verrou ; il ne touche pas firebase.json', () => {
    if (!existsSync(join(RACINE, 'firebase.scab04-test.json'))) return; // absent tant que la PR qui le crée n'est pas fusionnée
    const c = JSON.parse(lire('firebase.scab04-test.json'));
    const site = (Array.isArray(c.hosting) ? c.hosting[0] : c.hosting).site;
    assert.deepEqual(problemesConfigTest(c, { siteTest: site }), []);
  });
});
