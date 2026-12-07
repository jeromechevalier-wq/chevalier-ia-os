// Serveur de test d'un espace client : sa publication à la main (publier.js) et le workflow de production. Sans réseau, sans secret.
// Verrou principal : la publication de TEST ne peut viser aucune cible de production ; la PRODUCTION est manuelle, confirmée, et ne supprime pas la porte de test.
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync, mkdtempSync, mkdirSync, writeFileSync, copyFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { execFileSync } from 'node:child_process';
import { join } from 'node:path';
import { RACINE, FONCTIONS_TEST, CONTEXTE_PREUVE, SECTION_FONCTIONS_TEST, problemesConfigTest, problemesCible, problemesProjet, preparerPublication, problemeCompte, valeurOnly } from '../scripts/serveur-test-verrou.js';
import { publier } from '../scripts/serveur-test/publier.js';
import { garderPorteDeTest } from '../scripts/serveur-test/garde-production.js';
import { connexionDuSiteTest } from '../js/os/serveur.js';

const lire = (f) => readFileSync(join(RACINE, f), 'utf8');
const sansCommentaires = (t) => t.replace(/^\s*#.*$/gm, '');
const PROD = sansCommentaires(lire('.github/workflows/serveur-production-deploiement.yml'));
const SITE = 'un-site-test';

describe('Workflow de PRODUCTION : manuel, confirmé, jamais le test', () => {
  test('uniquement « workflow_dispatch » : jamais automatique', () => {
    assert.match(PROD, /^name: Serveur de production - Déploiement \(manuel\)$/m);
    assert.match(PROD, /workflow_dispatch:/);
    assert.ok(!/^\s{2}(push|schedule|pull_request|pull_request_target|workflow_run|release|repository_dispatch):/m.test(PROD));
  });
  test('phrase de confirmation, commit déjà essayé sur le test et présent dans main', () => {
    assert.match(PROD, /JE POUSSE EN PRODUCTION/);
    assert.match(PROD, /merge-base --is-ancestor/);
    assert.ok(PROD.includes("commits/$COMMIT/status"));
  });
  test('dépôt public et exclusivité : aucun nom de projet en dur, un seul déploiement à la fois, environnement de production', () => {
    for (const f of ['.github/workflows/serveur-production-deploiement.yml', 'scripts/serveur-test-verrou.js', 'scripts/serveur-test/publier.js', 'scripts/serveur-test/garde-production.js']) {
      assert.ok(!/chevalier-ia-[a-z0-9]/i.test(sansCommentaires(lire(f))), f);
      assert.ok(!/AIza|private_key|BEGIN [A-Z ]*KEY/.test(lire(f)), f);
    }
    assert.match(PROD, /group: serveur-deploiement\n/);
    assert.match(PROD, /environment: serveur-production/);
  });
  test('il n\'utilise jamais la configuration ni le secret du test, et vérifie que la clé n\'est pas celle du test', () => {
    assert.ok(!/firebase\.serveur-test\.json|_TEST\b/.test(PROD));
    assert.match(PROD, /--config firebase\.json/);
    assert.match(PROD, /attendu:"production"/);
    assert.deepEqual([...new Set([...PROD.matchAll(/secrets\.([A-Z0-9_]+)/g)].map((m) => m[1]))], ['SERVEUR_PROJET_FIREBASE', 'SERVEUR_PROD_COMPTE_DE_SERVICE']);
  });
  test('M1 « déjà publié en test » = la marque du commit, la même que celle que pose publier.js ; aucun workflow de publication automatique du test', () => {
    assert.ok(PROD.includes(`select(.context == "${CONTEXTE_PREUVE}")`));
    assert.match(PROD, /\[ "\$etat" != "success" \]/);
    assert.match(PROD, /statuses: read/);
    assert.ok(!existsSync(join(RACINE, '.github/workflows/serveur-test-deploiement.yml')));
    assert.ok(PROD.indexOf('serveur-test/publie') < PROD.indexOf('firebase-tools@'));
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
  test('A9.8 production : la porte de test est déclarée AVANT « firebase deploy » (sinon « --force » la supprime)', () => {
    const i = PROD.indexOf("printf 'SERVEUR_TEST_ACTIF=oui\\n' > \"functions/.env.$PROJET_FIREBASE\"");
    assert.ok(i > 0 && i < PROD.indexOf('firebase-tools@'));
  });
  test('A9.9 aucune valeur d\'infrastructure en « variable » GitHub (les journaux d\'un dépôt public l\'afficheraient)', () => {
    assert.ok(!/\bvars\./.test(PROD));
  });
});

describe('Publication du test à la main (publier.js)', () => {
  const PROJET = 'projet-exemple';
  const SHA = 'a'.repeat(40);
  /** Faux exécuteur : note les commandes, et « git worktree add » copie les fichiers utiles. */
  const faux = ({ echec, sansFonctions = false } = {}) => {
    const appels = [];
    const executer = (c, a, o = {}) => {
      const ligne = [c, ...a].join(' ');
      appels.push({ ligne, cwd: o.cwd });
      if (echec && ligne.includes(echec)) throw new Error('échec simulé');
      if (a[0] === 'worktree' && a[1] === 'add') {
        const copie = a[4];
        mkdirSync(join(copie, 'functions'), { recursive: true });
        for (const f of ['.firebaserc', 'firebase.serveur-test.json']) copyFileSync(join(RACINE, f), join(copie, f));
        if (sansFonctions) { const { functions: _, ...reste } = JSON.parse(lire('firebase.serveur-test.json')); writeFileSync(join(copie, 'firebase.serveur-test.json'), JSON.stringify(reste)); }
      }
      return a[0] === 'rev-parse' ? `${SHA}\n` : '';
    };
    return { appels, executer };
  };
  const base = (f, plus) => ({ projet: PROJET, env: {}, executer: f.executer, dire: () => {}, lireSite: async () => ({ clePublique: 'cle-exemple', espace: 'exemple' }), ...plus });

  test('M2 une seule publication, cibles nommées, configuration de test, jamais « --force », depuis une copie neuve ; la marque après', async () => {
    const f = faux();
    await publier(base(f));
    const deploys = f.appels.filter((a) => / deploy /.test(a.ligne));
    assert.equal(deploys.length, 1);
    assert.ok(deploys[0].ligne.includes(`--only ${valeurOnly()} --config firebase.serveur-test.json --project ${PROJET} --non-interactive`));
    assert.ok(!deploys[0].ligne.includes('--force'));
    assert.notEqual(deploys[0].cwd, RACINE);
    assert.ok(!existsSync(deploys[0].cwd), 'la copie temporaire est retirée');
    const marque = f.appels.findIndex((a) => a.ligne.includes(`statuses/${SHA}`));
    assert.ok(marque > f.appels.indexOf(deploys[0]) && f.appels[marque].ligne.includes(`context=${CONTEXTE_PREUVE}`));
  });
  test('M3 projet de production du dépôt : aucune commande ; commit hors de main, publication en échec ou à blanc : aucune marque', async () => {
    for (const p of Object.values(JSON.parse(lire('.firebaserc')).projects)) {
      const f = faux();
      await assert.rejects(publier(base(f, { projet: p })), /Rien n'est publié/);
      assert.equal(f.appels.length, 0);
    }
    for (const [echec, plus] of [['merge-base', {}], ['diff --quiet', {}], [' deploy ', {}], [undefined, { aBlanc: true }]]) {
      const f = faux({ echec });
      if (echec) await assert.rejects(publier(base(f, plus))); else await publier(base(f, plus));
      assert.ok(!f.appels.some((a) => a.ligne.includes('statuses/')), String(echec));
      if (echec === 'merge-base' || echec === 'diff --quiet' || plus.aBlanc) assert.ok(!f.appels.some((a) => a.ligne.startsWith('npx')));
    }
  });
});

describe('Publication du test à la main : refus et messages', () => {
  const lireSite = async () => ({ clePublique: 'cle-exemple', espace: 'exemple' });
  const lancer = (surAppel) => {
    const appels = [];
    const executer = (c, a) => { appels.push([c, ...a].join(' ')); surAppel(c, a); return a[0] === 'rev-parse' ? `${'a'.repeat(40)}\n` : ''; };
    return { appels, resultat: publier({ projet: 'projet-exemple', env: {}, executer, lireSite, dire: () => {} }) };
  };
  const copier = (a, config) => {
    if (a[0] !== 'worktree' || a[1] !== 'add') return;
    mkdirSync(join(a[4], 'functions'), { recursive: true });
    copyFileSync(join(RACINE, '.firebaserc'), join(a[4], '.firebaserc'));
    writeFileSync(join(a[4], 'firebase.serveur-test.json'), config);
  };
  test('M7 configuration refusée dans la copie : aucune commande npm ni npx', async () => {
    const { functions: _, ...sans } = JSON.parse(lire('firebase.serveur-test.json'));
    const r = lancer((c, a) => copier(a, JSON.stringify(sans)));
    await assert.rejects(r.resultat, /section « functions »/);
    assert.ok(!r.appels.some((l) => /^(npm|npx|gh) /.test(l)));
  });
  test('M8 publié mais marque impossible : le message le dit ; commit hors de main : dit en clair', async () => {
    const r = lancer((c, a) => { copier(a, lire('firebase.serveur-test.json')); if (c === 'gh') throw new Error('x'); });
    await assert.rejects(r.resultat, /EST publié.*n'a pas pu être marqué/);
    assert.ok(r.appels.some((l) => / deploy /.test(l)));
    await assert.rejects(lancer((c, a) => { if (a[0] === 'merge-base') throw new Error('Command failed'); }).resultat, /n'est pas dans main/);
  });
});

describe('Production depuis un poste : la porte de test n\'est pas proposée à la suppression', () => {
  const poste = (contenu) => {
    const dossier = mkdtempSync(join(tmpdir(), 'garde-'));
    if (contenu !== undefined) writeFileSync(join(dossier, '.env.projet-exemple'), contenu);
    return { env: { GCLOUD_PROJECT: 'projet-exemple', RESOURCE_DIR: dossier }, fichier: join(dossier, '.env.projet-exemple') };
  };
  const avec = () => ['projects/x/locations/y/functions/basePorte', 'basePorteTest'];
  test('M4 le projet a la porte de test : la ligne est ajoutée sans écraser le reste', () => {
    const p = poste('AUTRE=1');
    assert.equal(garderPorteDeTest({ env: p.env, racine: RACINE, lister: avec }), 'porte de test gardée');
    assert.equal(readFileSync(p.fichier, 'utf8'), 'AUTRE=1\nSERVEUR_TEST_ACTIF=oui\n');
  });
  test('M5 pas de porte de test : rien ; impossible de savoir : publication arrêtée ; « non » écrit : on n\'interroge pas', () => {
    const p = poste();
    assert.equal(garderPorteDeTest({ env: p.env, racine: RACINE, lister: () => ['basePorte', ''] }), 'pas de porte de test');
    assert.ok(!existsSync(p.fichier));
    for (const liste of [[''], [], ['mcp', 'porte']]) assert.throws(() => garderPorteDeTest({ env: p.env, racine: RACINE, lister: () => liste }), /vide ou incomplète/);
    for (const ligne of ['SERVEUR_TEST_ACTIF=non\r\n', 'SERVEUR_TEST_ACTIF="non"\n', "SERVEUR_TEST_ACTIF='non'"]) assert.equal(garderPorteDeTest({ env: poste(ligne).env, racine: RACINE, lister: avec }), 'déjà dit', ligne);
    const panne = () => { throw new Error('x'); };
    assert.throws(() => garderPorteDeTest({ env: p.env, racine: RACINE, lister: panne }), /PUBLICATION ARRÊTÉE/);
    assert.equal(garderPorteDeTest({ env: poste('SERVEUR_TEST_ACTIF=non\n').env, racine: RACINE, lister: panne }), 'déjà dit');
  });
  test('M9 alias local ajouté à .firebaserc : la garde interroge quand même', () => {
    const depot = mkdtempSync(join(tmpdir(), 'alias-'));
    const git = (...a) => execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@t.invalid', '-c', 'commit.gpgsign=false', ...a], { cwd: depot, stdio: 'pipe' });
    writeFileSync(join(depot, '.firebaserc'), lire('.firebaserc'));
    git('init', '-q'); git('add', '.firebaserc'); git('commit', '-qm', 'x');
    const rc = JSON.parse(lire('.firebaserc'));
    rc.projects.client = 'projet-exemple';
    writeFileSync(join(depot, '.firebaserc'), JSON.stringify(rc));
    assert.equal(garderPorteDeTest({ env: poste().env, racine: depot, lister: avec }), 'porte de test gardée');
    assert.equal(garderPorteDeTest({ env: { GCLOUD_PROJECT: rc.projects.default, RESOURCE_DIR: '/x' }, racine: depot, lister: avec }), 'projet sans serveur de test');
  });
  test('M6 sans effet hors publication et pour les projets du dépôt ; branchée sur la préparation que lance « predeploy »', () => {
    const panne = () => { throw new Error('ne doit pas être appelé'); };
    for (const env of [{}, { GCLOUD_PROJECT: 'projet-exemple' }, { GCLOUD_PROJECT: 'demo-x', RESOURCE_DIR: '/x' }]) assert.equal(garderPorteDeTest({ env, racine: RACINE, lister: panne }), 'hors publication');
    for (const p of Object.values(JSON.parse(lire('.firebaserc')).projects)) assert.equal(garderPorteDeTest({ env: { GCLOUD_PROJECT: p, RESOURCE_DIR: '/x' }, racine: RACINE, lister: panne }), 'projet sans serveur de test');
    assert.match(lire('scripts/preparer-fonctions.js'), /if \(process\.env\.RESOURCE_DIR\) \{\s*try \{ execFileSync\(process\.execPath, \[join\(racine, 'scripts', 'serveur-test', 'garde-production\.js'\)\]/);
  });
});
