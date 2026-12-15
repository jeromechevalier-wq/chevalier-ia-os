// Serveur de test, PR 1 (06/12/2026) : les fonctions de PRODUCTION refusent un appel venu du site de test (en-tête Origin), et la porte de test lit SES secrets.
// Spec « environnement-test » C1, C3, C5. Aucune connexion réelle : faux projet, fausses demandes. Données inventées (exemple.test).
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  ENVIRONNEMENTS, nomsSecretsPorte, estOrigineServeurTest, avecOrigineProduction, avecOrigineProductionHttp, MESSAGE_ORIGINE_TEST_REFUSEE,
} from '../functions/src/securite/environnements.js';
import { creerLecteurConfiguration, creerLecteurCleN8n, NOM_SECRET_PORTE, NOM_SECRET_N8N } from '../functions/src/base/porte-base.js';

const PROJET = 'maison-exemple';
const SITE_TEST = `https://${PROJET}-test.web.app`;
const lireSource = (chemin) => readFileSync(new URL(`../${chemin}`, import.meta.url), 'utf8');
const INDEX = lireSource('functions/src/index.js');

describe('O1 · noms propres à chaque environnement', () => {
  test('O1.1 la production garde ses noms d\'avant, la porte de test a les siens', () => {
    assert.deepEqual(nomsSecretsPorte('production'), { porte: 'BASE_PORTE', n8n: 'BASE_PORTE_N8N', copie: 'BASE_PORTE_COPIE' });
    assert.deepEqual(nomsSecretsPorte('test'), { porte: 'BASE_PORTE_TEST', n8n: 'BASE_PORTE_N8N_TEST', copie: 'BASE_PORTE_COPIE_TEST' });
    assert.equal(NOM_SECRET_PORTE, 'BASE_PORTE');
    assert.equal(NOM_SECRET_N8N, 'BASE_PORTE_N8N');
  });
  test('O1.2 rien n\'est partagé entre les deux environnements : secrets et compte de service distincts', () => {
    const { production: p, test: t } = ENVIRONNEMENTS;
    for (const champ of ['secretPorte', 'secretN8n', 'compteDeService']) assert.notEqual(p[champ], t[champ], champ);
    assert.match(t.secretPorte, /_TEST$/); assert.match(t.secretN8n, /_TEST$/);
    assert.equal(t.compteDeService, 'porte-test');
  });
  test('O1.3 un environnement inconnu lève : jamais de repli silencieux vers la production', () => {
    for (const mauvais of ['', 'prod', 'TEST', 'constructor', '__proto__', null, 42]) assert.throws(() => nomsSecretsPorte(mauvais), /inconnu/, String(mauvais));
  });
});

describe('O2 · les lecteurs de la porte lisent le secret qu\'on leur désigne', () => {
  const cle = 'k'.repeat(40);
  const config = JSON.stringify({ instance: 'projet-exemple:europe-west9:base', base: 'base_exemple', utilisateur: 'compte_exemple', mot_de_passe: 'x', espace: 'esp', bucket: 'reserve-exemple', cle_liens: 'c'.repeat(48), origines: ['https://exemple.test'] });
  test('O2.1 sans nom, la production lit BASE_PORTE et BASE_PORTE_N8N (comportement inchangé)', async () => {
    const lus = [];
    const lireSecret = async (nom) => { lus.push(nom); return nom.includes('N8N') ? cle : config; };
    await creerLecteurConfiguration({ lireSecret })();
    await creerLecteurCleN8n({ lireSecret })();
    assert.deepEqual(lus, ['BASE_PORTE', 'BASE_PORTE_N8N']);
  });
  test('O2.2 avec les noms de test, seuls BASE_PORTE_TEST et BASE_PORTE_N8N_TEST sont lus, jamais ceux de la production', async () => {
    const lus = [];
    const n = nomsSecretsPorte('test');
    const lireSecret = async (nom) => { lus.push(nom); return nom === n.n8n ? cle : config; };
    await creerLecteurConfiguration({ lireSecret, nomSecret: n.porte })();
    assert.equal(await creerLecteurCleN8n({ lireSecret, nomSecret: n.n8n })(), cle);
    assert.deepEqual(lus, ['BASE_PORTE_TEST', 'BASE_PORTE_N8N_TEST']);
  });
  test('O2.3 un secret de test absent : la porte de test refuse (aucun repli vers la production)', async () => {
    const lus = [];
    const lireSecret = async (nom) => { lus.push(nom); throw new Error('absent'); };
    await assert.rejects(() => creerLecteurConfiguration({ lireSecret, nomSecret: 'BASE_PORTE_TEST' })());
    await assert.rejects(() => creerLecteurCleN8n({ lireSecret, nomSecret: 'BASE_PORTE_N8N_TEST' })());
    assert.deepEqual(lus, ['BASE_PORTE_TEST', 'BASE_PORTE_N8N_TEST']);
  });
});

describe('O3 · reconnaître l\'origine du site de test', () => {
  test('O3.1 le site de test et son domaine jumeau sont reconnus, casse et barre finale comprises', () => {
    for (const o of [SITE_TEST, `https://${PROJET}-test.firebaseapp.com`, SITE_TEST.toUpperCase(), `${SITE_TEST}/`, `https://${PROJET}-test.web.app:443`, `https://${PROJET}-test.web.app.`]) assert.equal(estOrigineServeurTest(o, PROJET), true, o);
  });
  test('O3.2 un canal de prévisualisation du site de test est reconnu aussi', () => {
    assert.equal(estOrigineServeurTest(`https://${PROJET}-test--essai-ab12.web.app`, PROJET), true);
  });
  test('O3.3 le site de production, les autres sites et les valeurs étranges ne sont PAS reconnus', () => {
    for (const o of [`https://${PROJET}.web.app`, `https://${PROJET}.firebaseapp.com`, 'https://autre-test.web.app', `https://${PROJET}-test.web.app.exemple.test`,
      `https://exemple.test/${PROJET}-test.web.app`, `http://${PROJET}-test.web.app`, `https://x${PROJET}-test.web.app`, 'null', '', '   ', undefined, null, 12, 'pas une adresse']) {
      assert.equal(estOrigineServeurTest(o, PROJET), false, String(o));
    }
  });
  test('O3.4 projet inconnu : repli générique (tout site dont l\'identifiant finit par « -test »), la production reste acceptée', () => {
    assert.equal(estOrigineServeurTest('https://n-importe-quoi-test.web.app', null), true);
    assert.equal(estOrigineServeurTest('https://maison-exemple.web.app', null), false);
  });
});

const demande = (origin) => ({ rawRequest: { headers: origin === undefined ? {} : { origin } }, data: {}, auth: { token: { email: 'a@exemple.test' } } });

describe('O4 · enveloppe des fonctions appelables de production', () => {
  const avec = (appels, journal = () => {}) => avecOrigineProduction(async (r) => { appels.push(r); return 'ok'; }, { projet: PROJET, journal });
  test('O4.1 un appel venu du site de test est refusé (permission-denied) et le gestionnaire n\'est JAMAIS appelé', async () => {
    const appels = []; const journal = [];
    await assert.rejects(() => avec(appels, (e) => journal.push(e))(demande(SITE_TEST)), (e) => e.code === 'permission-denied' && e.message === MESSAGE_ORIGINE_TEST_REFUSEE);
    assert.equal(appels.length, 0);
    assert.deepEqual(journal, [{ evenement: 'origine_test_refusee' }]);
  });
  test('O4.2 un appel du site de production, d\'un autre site, ou sans origine passe', async () => {
    const appels = [];
    for (const o of [`https://${PROJET}.web.app`, 'https://exemple.test', undefined]) assert.equal(await avec(appels)(demande(o)), 'ok');
    assert.equal(await avec(appels)({ data: {} }), 'ok'); // sans rawRequest (appel de test unitaire ou interne)
    assert.equal(appels.length, 4);
  });
  test('O4.3 un journal qui plante ne change pas le refus', async () => {
    await assert.rejects(() => avec([], () => { throw new Error('journal'); })(demande(SITE_TEST)), (e) => e.code === 'permission-denied');
  });
});

describe('O5 · enveloppe des fonctions HTTP de production', () => {
  const reponse = () => ({ statut: null, corps: null, status(s) { this.statut = s; return this; }, json(c) { this.corps = c; return this; } });
  test('O5.1 requête du site de test (y compris OPTIONS) : 403, gestionnaire non appelé', () => {
    for (const method of ['GET', 'POST', 'OPTIONS']) {
      let appele = 0; const res = reponse();
      avecOrigineProductionHttp(() => { appele++; }, { projet: PROJET })({ method, headers: { origin: SITE_TEST } }, res);
      assert.equal(res.statut, 403, method); assert.equal(res.corps.code, 'origine_refusee'); assert.equal(appele, 0);
    }
  });
  test('O5.2 requête de la production ou sans origine : le gestionnaire est appelé', () => {
    let appele = 0; const res = reponse();
    const g = avecOrigineProductionHttp(() => { appele++; return 'fait'; }, { projet: PROJET });
    assert.equal(g({ headers: { origin: `https://${PROJET}.web.app` } }, res), 'fait');
    assert.equal(g({ headers: {} }, res), 'fait');
    assert.equal(appele, 2); assert.equal(res.statut, null);
  });
});

describe('O6 · index.js : chaque fonction de production passe par l\'enveloppe', () => {
  test('O6.1 aucun `onCall(` en direct : seulement la fabrique onCallProduction', () => {
    const directs = [...INDEX.matchAll(/(?<![A-Za-z_])onCall\(/g)];
    assert.equal(directs.length, 1, 'un seul onCall( : celui de la fabrique');
    assert.match(INDEX, /const onCallProduction = \(options, gestionnaire\) => onCall\(options, avecOrigineProduction\(gestionnaire,/);
  });
  test('O6.2 la porte de la base (basePorte) et le dépôt (depotdocument) sont enveloppés', () => {
    assert.match(INDEX, /export const basePorte = onRequest\([\s\S]*?avecOrigineProductionHttp\(creerGestionnaireBasePorte\(/);
    assert.match(INDEX, /export const depotdocument = onRequest\([\s\S]*?avecOrigineProductionHttp\(\(req, res\) =>/);
  });
  test('O6.3 aucune fonction de production ne lit les secrets de test ni ne tourne sous le compte de test ; seule la déclaration de basePorteTest nomme ce compte (PR 2 : un seul endroit, le reste est dans base/porte-serveur-test.js)', () => {
    for (const interdit of ['BASE_PORTE_TEST', 'BASE_PORTE_N8N_TEST']) assert.ok(!INDEX.includes(interdit), interdit);
    assert.equal(INDEX.split('porte-test').length - 1, 1, 'le compte de test n\'est écrit qu\'une fois : dans la déclaration de basePorteTest');
    const decl = INDEX.slice(INDEX.indexOf('export const basePorteTest ='));
    assert.ok(decl.includes("compteDeService('porte-test')"), 'le compte de test n\'est nommé que dans la déclaration de basePorteTest');
    assert.ok(!/lireSecret\(\s*['"]BASE_PORTE_(N8N_)?TEST/.test(INDEX));
  });
  test('O6.4 les listes de fonctions des deux index (ecarts-fonctions) voient toujours les fonctions enveloppées', () => {
    const noms = [...INDEX.matchAll(/^export const ([A-Za-z_]\w*)\s*=\s*(onCall\w*)\(/gm)].map((m) => m[1]);
    for (const n of ['devisBase', 'villageOr', 'baseAccorderAcces', 'devisPdf', 'veille', 'consoleEtat']) assert.ok(noms.includes(n), n);
  });
});
