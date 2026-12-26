// Serveur de test, PR 2 (06/12/2026), spec « environnement-test » : ce que fait le SERVEUR (functions/) pour le site de test.
// Critères : P1 la porte accepte le préfixe /base-porte de la réécriture Hosting (C7a) · P2 `basePorteTest` n'existe que si le projet l'active, avec son propre compte, 1 instance, 60 s
// (C3, C7b, C13, C17) · P3 la porte de test ne touche à AUCUN secret ni service de production (C3, C5, C14) · P4 le site de test est inscrit comme réservé (C17).
// Aucune adresse ni secret réel : le projet de l'essai est fictif.
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { normaliserChemin, analyserRoute } from '../functions/src/base/porte-requetes.js';
import { nomsSecretsPorte, ENVIRONNEMENTS } from '../functions/src/securite/environnements.js';
import { creerGestionnaireBasePorteTest } from '../functions/src/base/porte-serveur-test.js';
import { SQL_CATALOGUE_RELATIONS, SQL_CATALOGUE_FONCTIONS } from '../functions/src/base/porte-requetes.js';
import { creerGestionnaireBasePorte, creerLecteurConfiguration } from '../functions/src/base/porte-base.js';

const lire = (f) => readFileSync(new URL(`../${f}`, import.meta.url), 'utf8');
const INDEX = fileURLToPath(new URL('../functions/src/index.js', import.meta.url));

describe('P1 chemin : le préfixe de la réécriture Hosting est retiré (C7a)', () => {
  test('P1.1 « /base-porte » (réécriture du site de test) est retiré, comme « /basePorte » et « /basePorteTest » (adresse cloudfunctions.net)', () => {
    assert.equal(normaliserChemin('/base-porte/rest/v1/v_factures'), '/rest/v1/v_factures');
    assert.equal(normaliserChemin('/BASE-PORTE/action/archiver_facture'), '/action/archiver_facture');
    assert.equal(normaliserChemin('/base-porte'), '/');
    assert.equal(normaliserChemin('/base-porte/'), '/');
    assert.equal(normaliserChemin('/basePorteTest/rest/v1/x'), '/rest/v1/x');
    assert.equal(normaliserChemin('/basePorte/rest/v1/x'), '/rest/v1/x');
  });
  test('P1.2 avec ET sans préfixe, la même route (adresse directe de la fonction, et réécriture du site)', () => {
    for (const [methode, chemin] of [['GET', '/rest/v1/v_factures'], ['POST', '/rest/v1/rpc/une_fonction'], ['POST', '/action/archiver_facture'], ['POST', '/storage/v1/object/sign/factures/a.pdf'], ['GET', '/auth/v1/user']]) {
      assert.deepEqual(analyserRoute(methode, `/base-porte${chemin}`), analyserRoute(methode, chemin), chemin);
    }
    assert.equal(analyserRoute('GET', '/base-porte/rest/v1/v_factures').type, 'table');
  });
  test('P1.3 un seul préfixe est retiré ; un nom qui commence pareil n\'en est pas un ; un chemin sans barre devient « / »', () => {
    assert.equal(normaliserChemin('/base-porte/base-porte/rest/v1/x'), '/base-porte/rest/v1/x');
    assert.equal(normaliserChemin('/base-porteur/rest/v1/x'), '/base-porteur/rest/v1/x');
    assert.equal(normaliserChemin('/baseporteX/rest'), '/baseporteX/rest');
    assert.equal(normaliserChemin('base-porte/rest'), '/');
    assert.equal(analyserRoute('GET', '/base-porte/base-porte/rest/v1/x').type, 'inconnu', 'un double préfixe n\'ouvre rien');
  });
});

/** Charge functions/src/index.js dans un processus à part (comme maison-comptes-de-service.test.js) et rend le manifeste de `basePorteTest` (ou null). */
function manifesteBasePorteTest(env) {
  const code = `const m = await import(${JSON.stringify(INDEX)}); const e = m.basePorteTest?.__endpoint; process.stdout.write(JSON.stringify(e ? { compte: e.serviceAccountEmail, instances: e.maxInstances, delai: e.timeoutSeconds, memoire: e.availableMemoryMb, region: e.region, invoker: e.httpsTrigger?.invoker ?? null } : null));`;
  return JSON.parse(execFileSync(process.execPath, ['--input-type=module', '-e', code], { env: { PATH: process.env.PATH, ...env }, encoding: 'utf8' }));
}

describe('P2 la fonction `basePorteTest` : déclarée seulement dans le projet qui l\'active', () => {
  test('P2.1 sans SERVEUR_TEST_ACTIF (CRM de Jérôme, tout autre projet) : la fonction n\'existe pas, aucun compte « porte-test » n\'est exigé au déploiement', () => {
    assert.equal(manifesteBasePorteTest({ GCLOUD_PROJECT: 'maison-essai' }), null);
    assert.equal(manifesteBasePorteTest({ GCLOUD_PROJECT: 'maison-essai', SERVEUR_TEST_ACTIF: 'non' }), null);
    assert.equal(manifesteBasePorteTest({ GCLOUD_PROJECT: 'maison-essai', SERVEUR_TEST_ACTIF: 'OUI' }), null, 'seule la valeur exacte « oui » active');
  });
  test('P2.2 avec SERVEUR_TEST_ACTIF=oui : compte de service `porte-test` du projet, UNE instance, 60 s (= la coupure de Hosting), 512 Mio, région Europe, appel public (la porte est le badge)', () => {
    const m = manifesteBasePorteTest({ GCLOUD_PROJECT: 'maison-essai', SERVEUR_TEST_ACTIF: 'oui' });
    assert.ok(m, 'la fonction doit être déclarée');
    assert.equal(m.compte, 'porte-test@maison-essai.iam.gserviceaccount.com');
    assert.notEqual(m.compte, 'porte-serveur@maison-essai.iam.gserviceaccount.com');
    assert.equal(m.instances, 1);
    assert.equal(m.delai, 60);
    assert.equal(m.memoire, 512);
    assert.deepEqual(m.region, ['europe-west9']);
    assert.deepEqual(m.invoker, ['public']);
  });
  test('P2.3 le nom du compte vient de la table des environnements (une seule place pour les noms)', () => {
    assert.equal(ENVIRONNEMENTS.test.compteDeService, 'porte-test');
    assert.ok(lire('functions/src/index.js').includes(`compteDeService('${ENVIRONNEMENTS.test.compteDeService}')`), 'le nom écrit dans index.js est celui de la table');
  });
});

describe('P3 la porte de test ne touche à rien de la production', () => {
  const index = lire('functions/src/index.js');
  const fichierPorte = lire('functions/src/base/porte-serveur-test.js');
  const declaration = index.slice(index.indexOf('export const basePorteTest ='), index.indexOf(') : undefined;', index.indexOf('export const basePorteTest =')) + 14);

  test('P3.1 la déclaration et le fichier de la porte de test sont bien trouvés (le test ne tourne pas à vide)', () => {
    assert.ok(declaration.length > 200 && declaration.includes('creerGestionnaireBasePorteTest('), 'déclaration introuvable');
    assert.ok(fichierPorte.includes('export function creerGestionnaireBasePorteTest('));
  });
  test('P3.2 le fichier de la porte de test lit les secrets de TEST par son propre lecteur, son propre connecteur, son propre stockage', () => {
    assert.deepEqual(nomsSecretsPorte('test'), { porte: 'BASE_PORTE_TEST', n8n: 'BASE_PORTE_N8N_TEST', copie: 'BASE_PORTE_COPIE_TEST' });
    assert.match(fichierPorte, /nomsSecretsPorte\('test'\)/);
    assert.match(fichierPorte, /nomSecret: noms\.porte/);
    assert.match(fichierPorte, /nomSecret: noms\.n8n/);
    assert.match(fichierPorte, /lireSecret = creerLecteurSecrets\(\)/);
    assert.match(fichierPorte, /ouvrirConnexion = creerOuvreurCloudSql\(\)/);
    assert.match(fichierPorte, /stockage = creerStockageGcs\(\)/);
    for (const interdit of ['lecteurSecretsPorte', 'ouvreurPorte', 'serviceAchatsPorte', 'serviceCourrierPorte', 'serviceLecturePorte', 'NOM_SECRET_PORTE', 'NOM_SECRET_N8N', "'BASE_PORTE'", "'BASE_PORTE_N8N'", "porte-serveur'"]) {
      assert.ok(!fichierPorte.includes(interdit), `${interdit} ne doit pas apparaître dans la porte de test`);
    }
  });
  test('P3.3 chaque service de la porte de test reçoit la configuration de TEST (celle de la porte), et la lecture par IA n\'est pas branchée (clé de production)', () => {
    assert.equal((fichierPorte.match(/lireConfiguration,/g) ?? []).length, 5, 'porte, Achats, recherche des Achats, Courrier et « + Facture » lisent la même configuration de test');
    assert.match(fichierPorte, /serviceLecture: null,/);
    assert.ok(!/creerServiceLecture\(/.test(fichierPorte));
  });
  test('P3.4 la déclaration : pas de refus d\'origine de la production, pas d\'onCall, aucun secret ni compte de production ; le compte vient de la table des environnements', () => {
    assert.ok(!declaration.includes('avecOrigineProduction'));
    assert.ok(!declaration.includes('onCall('));
    assert.match(declaration, /cors: false/);
    assert.match(declaration, /compteDeService\('porte-test'\)/);
    for (const interdit of ['lecteurSecretsPorte', 'ouvreurPorte', 'porte-serveur', 'BASE_PORTE']) assert.ok(!declaration.includes(interdit), interdit);
  });
  test('P3.5 la porte de production reste telle quelle : ses secrets, son compte, son refus d\'origine', () => {
    const prod = index.slice(index.indexOf('export const basePorte = onRequest('), index.indexOf('export const basePorteTest ='));
    assert.match(prod, /compteDeService\('porte-serveur'\)/);
    assert.match(prod, /lireConfiguration: creerLecteurConfiguration\(\{ lireSecret: lecteurSecretsPorte \}\)/);
    assert.match(prod, /avecOrigineProductionHttp\(/);
    assert.match(prod, /maxInstances: 3/);
  });

  // Comportement de bout en bout (faux secrets, fausse base) : la porte de test, appelée par l'adresse du site (préfixe /base-porte).
  const SITE_TEST = 'https://maison-essai-test.web.app';
  const SITE_PROD = 'https://maison-essai.web.app';
  const CLE_TEST = 't'.repeat(64);
  const CLE_PROD = 'p'.repeat(64);
  const config = JSON.stringify({ instance: 'projet-essai:europe-west9:base', base: 'base_test', utilisateur: 'compte_test', mot_de_passe: 'mdp-essai', espace: 'espace-test', bucket: 'reserve-test', cle_liens: 'k'.repeat(48), origines: [SITE_TEST] });
  const JETON = { email: 'compte@exemple.test', email_verified: true, role: 'authenticated', espace_base: 'espace-test' };
  function monter(texteConfig = config) {
    const demandes = [];
    const requetesSql = [];
    const lireSecret = async (nom) => { demandes.push(nom); if (nom === 'BASE_PORTE_TEST') return texteConfig; if (nom === 'BASE_PORTE_N8N_TEST') return CLE_TEST; throw new Error(`secret refusé : ${nom}`); };
    const ouvrirConnexion = async () => ({
      async interroger(sql) {
        requetesSql.push(sql);
        if (sql === SQL_CATALOGUE_RELATIONS) return { rows: [{ relation: 'factures', colonne: 'id', type: 'uuid' }] };
        if (sql === SQL_CATALOGUE_FONCTIONS) return { rows: [] };
        return { rows: [] };
      },
      liberer() {},
    });
    const gestionnaire = creerGestionnaireBasePorteTest({
      verifierJeton: async (j) => { if (j !== 'bon') throw new Error('jeton invalide'); return JETON; },
      estCompteAutorise: async (e) => e === 'compte@exemple.test',
      comptesBase: ['compte@exemple.test'],
      lireModulesActifs: async () => [],
      lireSecret, ouvrirConnexion, stockage: { async ecrire() {}, async lire() { return null; } },
    });
    return { gestionnaire, demandes, requetesSql };
  }
  const requete = (methode, url, entetes = {}) => { const h = Object.fromEntries(Object.entries(entetes).map(([k, v]) => [k.toLowerCase(), v])); return { method: methode, originalUrl: url, url, headers: h, get: (n) => h[n.toLowerCase()] }; };
  const reponse = () => ({ statut: null, entetes: {}, corps: undefined, status(s) { this.statut = s; return this; }, set(k, v) { if (typeof k === 'object') Object.assign(this.entetes, k); else this.entetes[k] = v; return this; }, send(b) { this.corps = b; return this; }, end() { return this; }, json() { return JSON.parse(this.corps); } });
  const appeler = async (p, methode, url, entetes) => { const res = reponse(); await p.gestionnaire(requete(methode, url, entetes), res); return res; };

  test('P3.6 une lecture du site de test, par /base-porte, réussit : seul le secret de TEST est demandé (jamais BASE_PORTE ni BASE_PORTE_N8N)', async () => {
    const p = monter();
    const r = await appeler(p, 'GET', '/base-porte/rest/v1/factures?select=id&order=id.asc', { Authorization: 'Bearer bon', Origin: SITE_TEST });
    assert.equal(r.statut, 200);
    assert.equal(r.entetes['Access-Control-Allow-Origin'], SITE_TEST);
    assert.ok(p.demandes.length > 0);
    for (const nom of p.demandes) assert.ok(['BASE_PORTE_TEST', 'BASE_PORTE_N8N_TEST'].includes(nom), `secret demandé : ${nom}`);
    assert.ok(p.requetesSql.some((q) => /factures/.test(q)));
  });
  test('P3.7 contrôle inverse : depuis le site de PRODUCTION, la porte de test ne renvoie aucun en-tête CORS (origine absente du secret de test) et la clé n8n de production n\'ouvre rien', async () => {
    const p = monter();
    const prefl = await appeler(p, 'OPTIONS', '/base-porte/rest/v1/factures', { Origin: SITE_PROD });
    assert.equal(prefl.statut, 403);
    const lecture = await appeler(p, 'GET', '/base-porte/rest/v1/factures?select=id', { Authorization: 'Bearer bon', Origin: SITE_PROD });
    assert.equal(lecture.entetes['Access-Control-Allow-Origin'], undefined, 'aucune autorisation CORS pour la production');
    const n8n = await appeler(p, 'GET', '/base-porte/rest/v1/factures?select=id', { 'X-Porte-Cle': CLE_PROD });
    assert.equal(n8n.statut, 401);
    assert.deepEqual(p.requetesSql.filter((q) => /from\s+"?factures/i.test(q)), [], 'aucune requête de lecture de données n\'est partie');
  });
  test('P3.7b garde-fou : une configuration dont la base n\'a pas de marque de test (« essai » ou « test ») est refusée, aucune requête SQL ne part', async () => {
    const p = monter(config.replace('"base":"base_test"', '"base":"base_metier"'));
    assert.ok(p.demandes.length === 0);
    const r = await appeler(p, 'GET', '/base-porte/rest/v1/factures?select=id&order=id.asc', { Authorization: 'Bearer bon', Origin: SITE_TEST });
    assert.ok(r.statut >= 400, `statut ${r.statut}`);
    assert.deepEqual(p.requetesSql.filter((q) => /factures/i.test(q)), []);
    const bon = monter();
    assert.equal((await appeler(bon, 'GET', '/base-porte/rest/v1/factures?select=id&order=id.asc', { Authorization: 'Bearer bon', Origin: SITE_TEST })).statut, 200);
  });
  test('P3.8 la lecture automatique des factures par l\'IA est refusée sur le test (aucun service branché), sans écrire', async () => {
    const p = monter();
    const r = await appeler(p, 'POST', '/base-porte/action/achats_lancer_lecture_courrier', { Authorization: 'Bearer bon', Origin: SITE_TEST, 'Content-Type': 'application/json' });
    assert.ok(r.statut >= 400, `statut ${r.statut}`);
    assert.ok(!p.requetesSql.some((q) => /^(insert|update|delete)/i.test(q)));
  });
});

describe('P5 `espace_badge` : le badge des comptes (production) ouvre la porte de TEST, sur les données de l\'espace d\'essai', () => {
  const SECRET = { instance: 'projet-essai:europe-west9:base', base: 'base_test', utilisateur: 'compte_test', mot_de_passe: 'mdp-essai', espace: 'atelier-essai', bucket: 'reserve-test', cle_liens: 'k'.repeat(48), origines: ['https://maison-essai-test.web.app'] };
  const AVEC = { ...SECRET, espace_badge: 'atelier' };
  /** Lit la table `factures` avec un badge donné, par la porte de test (ou celle de production : `fabrique`). */
  async function lecture(secret, badge, { fabrique = 'test', mentions = {}, autorise = true } = {}) {
    const requetes = [];
    const lireSecret = async (nom) => { if (nom.startsWith('BASE_PORTE_N8N')) return 'n'.repeat(64); return JSON.stringify(secret); };
    const ouvrirConnexion = async () => ({
      async interroger(sql, valeurs) {
        requetes.push({ sql, valeurs });
        if (sql === SQL_CATALOGUE_RELATIONS) return { rows: [{ relation: 'factures', colonne: 'id', type: 'uuid' }] };
        return { rows: [] };
      },
      liberer() {},
    });
    const commun = {
      verifierJeton: async () => ({ email: 'compte@exemple.test', email_verified: true, role: 'authenticated', espace_base: badge, ...mentions }),
      estCompteAutorise: async () => autorise, ouvrirConnexion, stockage: { async ecrire() {}, async lire() { return null; } },
    };
    const gestionnaire = fabrique === 'test'
      ? creerGestionnaireBasePorteTest({ ...commun, comptesBase: [], lireModulesActifs: async () => [], lireSecret })
      : creerGestionnaireBasePorte({ ...commun, lireConfiguration: creerLecteurConfiguration({ lireSecret }), lireCleN8n: async () => 'n'.repeat(64) });
    const res = { statut: null, status(s) { this.statut = s; return this; }, set() { return this; }, send() { return this; }, end() { return this; } };
    const h = { authorization: 'Bearer bon' };
    const url = '/base-porte/rest/v1/factures?select=id&order=id.asc';
    await gestionnaire({ method: 'GET', originalUrl: url, url, headers: h, get: (n) => h[n.toLowerCase()] }, res);
    return { statut: res.statut, requetes, parametres: requetes.flatMap((q) => q.valeurs ?? []) };
  }

  test('P5.1 accepté : badge = espace_badge ; la base reçoit l\'espace des DONNÉES, jamais celui du badge', async () => {
    const r = await lecture(AVEC, 'atelier');
    assert.equal(r.statut, 200);
    assert.ok(r.parametres.includes('atelier-essai'));
    assert.ok(!r.parametres.includes('atelier'));
  });
  test('P5.2 refusé : tout autre badge (y compris l\'espace des données, ou aucun), sans aucune requête', async () => {
    for (const badge of ['autre', 'atelier-essai', '', undefined]) {
      const r = await lecture(AVEC, badge);
      assert.equal(r.statut, 403, String(badge));
      assert.equal(r.requetes.length, 0);
    }
  });
  test('P5.3 sans le champ : inchangé (le badge doit valoir `espace`)', async () => {
    assert.equal((await lecture(SECRET, 'atelier-essai')).statut, 200);
    assert.equal((await lecture(SECRET, 'atelier')).statut, 403);
  });
  test('P5.4 les autres contrôles restent : rôle, e-mail vérifié, compte autorisé, marque de test de la base', async () => {
    assert.equal((await lecture(AVEC, 'atelier', { mentions: { role: 'anon' } })).statut, 403);
    assert.equal((await lecture(AVEC, 'atelier', { mentions: { email_verified: false } })).statut, 403);
    assert.equal((await lecture(AVEC, 'atelier', { autorise: false })).statut, 403);
    const sansMarque = await lecture({ ...AVEC, base: 'base_metier' }, 'atelier');
    assert.ok(sansMarque.statut >= 400);
    assert.equal(sansMarque.requetes.length, 0);
  });
  test('P5.5 valeur mal formée : refus, aucune requête (même avec un badge au nom de `espace`)', async () => {
    for (const mauvais of ['', 'Atelier', 'a b', 'a'.repeat(41), null, 12, ['atelier']]) {
      const r = await lecture({ ...SECRET, espace_badge: mauvais }, 'atelier-essai');
      assert.ok(r.statut >= 400, JSON.stringify(mauvais));
      assert.equal(r.requetes.length, 0);
    }
  });
  test('P5.6 la porte de PRODUCTION ignore le champ : seul `espace` ouvre', async () => {
    assert.equal((await lecture(AVEC, 'atelier', { fabrique: 'production' })).statut, 403);
    assert.equal((await lecture(AVEC, 'atelier-essai', { fabrique: 'production' })).statut, 200);
  });
});

describe('P4 inscription du site de test (C17)', () => {
  test('P4.1 `basePorteTest` est déclarée réservée à Jérôme (absente de la plateforme des clients, avec sa raison)', () => {
    const ecarts = lire('tests/ecarts-fonctions.test.js');
    assert.match(ecarts, /^ {2}basePorteTest: 'normal : /m);
    assert.ok(!lire('functions-plateforme/src/index.js').includes('basePorteTest'));
  });
  test('P4.2 la ligne de .github/A-FAIRE.md existe (PR 2) et dit ce qui reste à créer', () => {
    const t = lire('.github/A-FAIRE.md');
    assert.match(t, /Serveur de test \(premier client\), PR 2/);
    assert.match(t, /SERVEUR_TEST_ACTIF/);
  });
});
