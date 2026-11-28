// Console > Conformité (28/11/2026) : tableau du robot mensuel et porte du robot. Un test par critère, le nom commence par son numéro (K1…).
// Les écrans (K6, K7, K10, K11, K12) sont aussi vus dans un navigateur : tests/e2e/console-conformite.spec.js. K8 (règles) : tests/regles.test.js.
// K4, K5 (écritures) et K9 (lecture) tournent aussi sur l'ÉMULATEUR Firestore (SDK d'administration réel) ; ces parties sont ignorées sans émulateur.
// Dépôt public : noms inventés seulement (« Maison Exemple », « atelierdupont », « projet-essai-… », hôtes en .exemple.test).
import './_fiche-essai.js';
import { test, describe, before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { initializeApp, deleteApp } from '../functions/node_modules/firebase-admin/lib/esm/app/index.js';
import { getFirestore } from '../functions/node_modules/firebase-admin/lib/esm/firestore/index.js';
import {
  validerDepot, clesDuPlan, planRobot, deposerConformite, lireConformite, creerPorteRobotConformite, actionsRobotConformite, ligneDeJournalRobot,
  decouperEnLots, ecrireLot, idPassage, normaliserAdresse, modulesDeLaFicheEcran, STATUTS_DEPOT, MAX_ESPACES_DEPOT, MAX_DEFAUTS_ESPACE, MAX_OPERATIONS_LOT,
} from '../functions/src/console/conformite.js';
import { creerAppelConsoleConformite, ligneDeJournalConsole, COMPTES_CONSOLE as LIRE_COMPTES } from '../functions/src/console/appel.js';
import { STATUTS_CONFORMITE, statutAffiche, ELEMENTS_CONFORMITE } from '../js/modules/console/conformite-statuts.js';
import { lignesConformite, ligneConformiteExport, textePassage, libelleModule, TEXTE_CONFORMITE_VIDE } from '../js/modules/console/logique.js';
import { COMPTE_BOT } from './_reglages-maison-essai.js';

const racine = fileURLToPath(new URL('../', import.meta.url));
const lire = (chemin) => readFileSync(`${racine}${chemin}`, 'utf8');
const JEROME = (await LIRE_COMPTES())[0];

// ---------------------------------------------------------------- outils
const AUD = 'https://europe-west9-projet-essai-os.cloudfunctions.net/consoleConformiteRobot';
const ROBOT = 'robot-conformite@projet-essai-os.iam.gserviceaccount.com';
const JETONS = {
  robot: { aud: AUD, email: ROBOT, email_verified: true },
  autre_compte: { aud: AUD, email: 'autre-robot@projet-essai-os.iam.gserviceaccount.com', email_verified: true },
  jerome: { aud: AUD, email: 'admin@exemple.test', email_verified: true },
  audience_fausse: { aud: 'https://europe-west9-projet-essai-os.cloudfunctions.net/autre', email: ROBOT, email_verified: true },
  non_verifie: { aud: AUD, email: ROBOT, email_verified: false },
  sans_email: { aud: AUD, email_verified: true },
};
const verifierJeton = async (jeton) => { if (!JETONS[jeton]) throw new Error('jeton invalide'); return JETONS[jeton]; };
const requete = ({ methode = 'POST', jeton, corps = { action: 'plan' } } = {}) => ({
  method: methode, headers: jeton === undefined ? {} : { 'x-robot-jeton': jeton }, body: corps,
  get(nom) { return this.headers[nom.toLowerCase()]; },
});
const reponse = () => ({ statusCode: null, corps: null, status(c) { this.statusCode = c; return this; }, json(b) { this.corps = b; return this; } });

/** Une base factice : compte les lectures et les écritures ; `piege` = lève dès qu'elle est touchée. */
function fausseBase({ fiche = { projet_plateforme_lie: 'projet-essai-app', console_active: true }, piege = false } = {}) { // verrou de la Console ouvert (28/11/2026)
  const compte = { ouvertures: 0, lectures: [], ecritures: 0 };
  const db = {
    collection(nom) {
      if (piege) throw new Error('base touchée');
      return { doc: (id) => ({ get: async () => { compte.lectures.push(`${nom}/${id}`); return { exists: fiche !== null, data: () => fiche }; }, set: () => { compte.ecritures += 1; } }) };
    },
    batch() { compte.ecritures += 1; return { set() {}, commit: async () => {} }; },
  };
  return { dbOs: () => { compte.ouvertures += 1; return db; }, compte };
}
function porte({ base = fausseBase(), planifier = async () => ({ espaces: [], motifs: [] }), deposer = async () => ({ motifs: [], espaces: 0, defauts: 0 }), journal } = {}) {
  return creerPorteRobotConformite({ verifierJeton, audience: () => AUD, compteRobot: () => ROBOT, dbOs: base.dbOs, planifier, deposer, journal });
}

const ELEMENT_OK = { statut: 'ok', defauts: [] };
const MAINTENANT = new Date('2027-06-01T00:00:00.000Z'); // heure du serveur simulée (injectée) : les dates des passages d'essai sont toutes avant
const passage = (extra = {}) => ({ le: '2026-12-01T03:00:00.000Z', declencheur: 'mensuel', version_robot: '1.0.0', test_portes: { statut: 'absent', par_module: {} }, ...extra });
const espaceDepot = (cle, extra = {}) => ({ cle, modules: [{ id: 'veille', version: null }], n8n: ELEMENT_OK, base: { statut: 'sans_base', defauts: [] }, ...extra });
const CLES = ['os', 'immeuble', 'maisonexemple', 'atelierdupont'];

const ESPACES_LISTE = [
  { id: 'maison-exemple', genre: 'maison', nom: 'Maison Exemple', etat: 'en_service', lecture_projet: 'projet-maison-1', base: { instance: 'projet-maison-1:europe-west9:base-essai', nom: 'achats' } },
  { id: 'atelierdupont', genre: 'appartement', nom: 'Atelier Dupont', etat: 'en_service', cree_le: '2026-11-29' },
  { id: 'maisonb', genre: 'maison', nom: 'Maison B', etat: 'a_venir', lecture_projet: 'projet-maison-2', cree_le: '2026-11-29' },
  { id: 'ancienne', genre: 'appartement', nom: 'Ancienne', etat: 'retire', retire_le: '2026-11-01' },
];

// ---------------------------------------------------------------- K1
describe('K1 consoleConformite : Jérôme seul (même contrôle que consoleEtat)', () => {
  const demande = (token) => ({ auth: token === undefined ? undefined : { token }, data: {} });
  let lu = 0;
  const appel = creerAppelConsoleConformite({ lireConformite: async () => { lu += 1; return { passage: null, lignes: [], motifs: [] }; } });
  const refus = (r, code) => assert.rejects(() => appel(r), (e) => e.code === code, `attendu ${code}`);

  test('K1 sans connexion : « Connexion nécessaire » ; e-mail non vérifié, bot, éditeur, lecteur, jeton d\'assistant : refusés sans rien lire ; Jérôme vérifié : accepté', async () => {
    await assert.rejects(() => appel(demande(undefined)), (e) => e.code === 'unauthenticated' && e.message === 'Connexion nécessaire.');
    await refus(demande({ email: JEROME, email_verified: false }), 'permission-denied');
    for (const email of [COMPTE_BOT, 'editeur@client-fictif.example', 'lecteur@client-fictif.example']) await refus(demande({ email, email_verified: true }), 'permission-denied');
    await refus(demande({ email_verified: true }), 'permission-denied'); // jeton d'assistant (sans e-mail)
    await refus(demande({ sub: 'bot', role: 'complet', email_verified: true }), 'permission-denied');
    assert.equal(lu, 0, 'rien n\'est lu avant le contrôle');
    assert.deepEqual(await appel(demande({ email: JEROME, email_verified: true })), { passage: null, lignes: [], motifs: [] });
    assert.equal(lu, 1);
    const enPanne = creerAppelConsoleConformite({ lireConformite: async () => { throw new Error('projet-piege-1'); } });
    await assert.rejects(() => enPanne(demande({ email: JEROME, email_verified: true })), (e) => e.code === 'internal' && !/projet-piege/.test(e.message));
  });
});

// ---------------------------------------------------------------- K2, K3
describe('K2 consoleConformiteRobot : seul le jeton du robot passe (même réponse 403 pour tous les autres)', () => {
  test('K2 sans en-tête, autre compte de service, Jérôme, audience fausse, e-mail non vérifié ou absent, jeton inconnu, GET : 403 identique ; jeton du robot : 200', async () => {
    const cas = [requete(), requete({ jeton: '' }), requete({ jeton: 'autre_compte' }), requete({ jeton: 'jerome' }), requete({ jeton: 'audience_fausse' }),
      requete({ jeton: 'non_verifie' }), requete({ jeton: 'sans_email' }), requete({ jeton: 'inconnu' }), requete({ methode: 'GET', jeton: 'robot' }), requete({ methode: 'PUT', jeton: 'robot' })];
    const corps = new Set();
    for (const r of cas) {
      const res = reponse();
      await porte()(r, res);
      assert.equal(res.statusCode, 403);
      corps.add(JSON.stringify(res.corps));
    }
    assert.equal(corps.size, 1, 'même réponse, aucun détail');
    const res = reponse();
    await porte({ planifier: async () => ({ espaces: [{ cle: 'os' }], motifs: [] }) })(requete({ jeton: 'robot' }), res);
    assert.equal(res.statusCode, 200);
    assert.deepEqual(res.corps, { espaces: [{ cle: 'os' }], motifs: [] });
  });
  test('K2 le vrai vérificateur (index.js) : google-auth-library, audience = adresse de la fonction, compte robot-conformite, en-tête X-Robot-Jeton', () => {
    const s = lire('functions/src/index.js');
    assert.match(s, /verifyIdToken\(\{ idToken: jeton, audience \}\)/);
    assert.match(s, /audience: \(\) => adresseFonction\('consoleConformiteRobot'\)/);
    assert.match(s, /compteRobot: \(\) => compteDeService\('robot-conformite'\)/);
    assert.match(lire('functions/src/console/conformite.js'), /req\.get\('X-Robot-Jeton'\)/);
    assert.doesNotMatch(lire('functions/src/console/conformite.js').replace(/\/\/.*$/gm, ''), /^import .*(firebase-admin|google-auth-library)/m);
  });
});

describe('K3 ordre des contrôles : jeton d\'abord, puis le garde-fou hors CRM, puis l\'action', () => {
  test('K3 sans jeton valide : 403 SANS AUCUNE lecture (base piégée jamais ouverte, aucune action)', async () => {
    const base = fausseBase({ piege: true });
    let actions = 0;
    const p = porte({ base, planifier: async () => { actions += 1; }, deposer: async () => { actions += 1; } });
    for (const r of [requete(), requete({ jeton: 'jerome' }), requete({ methode: 'GET' })]) {
      const res = reponse();
      await p(r, res);
      assert.equal(res.statusCode, 403);
    }
    assert.equal(base.compte.ouvertures, 0);
    assert.equal(actions, 0);
  });
  test('K3 jeton valide et projet lié vide (une maison) : 404, une seule lecture (reglages_maison/maison), aucune écriture, aucune action', async () => {
    for (const fiche of [{ projet_plateforme_lie: '' }, {}, null]) {
      const base = fausseBase({ fiche });
      let actions = 0;
      const res = reponse();
      await porte({ base, planifier: async () => { actions += 1; }, deposer: async () => { actions += 1; } })(requete({ jeton: 'robot', corps: { action: 'deposer', depot: {} } }), res);
      assert.equal(res.statusCode, 404);
      assert.deepEqual(base.compte.lectures, ['reglages_maison/maison']);
      assert.equal(base.compte.ecritures, 0);
      assert.equal(actions, 0);
    }
  });
  test('K3 action inconnue ou champ en plus : 400 ; dépôt refusé : 400 avec les motifs (sans valeur) ; options déclarées (Paris, 2 instances, 60 s, publique, sans CORS)', async () => {
    for (const corps of [{ action: 'supprimer' }, { action: 'plan', x: 1 }, null, 'pas du json']) {
      const res = reponse();
      await porte()(requete({ jeton: 'robot', corps }), res);
      assert.equal(res.statusCode, 400);
    }
    const res = reponse();
    await porte({ deposer: async () => ({ motifs: ['espace 1 : clé absente du plan'] }) })(requete({ jeton: 'robot', corps: { action: 'deposer', depot: {} } }), res);
    assert.equal(res.statusCode, 400);
    assert.deepEqual(res.corps, { ok: false, motifs: ['espace 1 : clé absente du plan'] });
    const s = lire('functions/src/index.js');
    assert.match(s, /^export const consoleConformiteRobot = onRequest\(\n {2}\{ region: 'europe-west9', maxInstances: 2, memory: '256MiB', timeoutSeconds: 60, invoker: 'public', cors: false, serviceAccount: COMPTE_AUTOMATISATIONS \}/m);
    assert.match(s, /^export const consoleConformite = onCall\(\n {2}\{ region: 'europe-west9', maxInstances: 2, memory: '256MiB', timeoutSeconds: 30, serviceAccount: COMPTE_AUTOMATISATIONS \}/m);
  });
});

// ---------------------------------------------------------------- K4, K5 (sans émulateur)
describe('K4 et K5 plan et dépôt (sans émulateur)', () => {
  test('K4 clés du plan : os et immeuble toujours, une seule fois, puis les espaces non retirés (nom sans tirets) ; registre vide : os et immeuble seulement', () => {
    assert.deepEqual(clesDuPlan(null), ['os', 'immeuble']);
    assert.deepEqual(clesDuPlan({ espaces: ESPACES_LISTE }), ['os', 'immeuble', 'maisonexemple', 'atelierdupont', 'maisonb']);
    const avecOs = { espaces: [{ id: 'os', genre: 'os', nom: 'CRM', etat: 'en_service' }, { id: 'immeuble', genre: 'immeuble', nom: 'Immeuble essai', etat: 'en_service' }, ...ESPACES_LISTE] };
    assert.deepEqual(clesDuPlan(avecOs), ['os', 'immeuble', 'maisonexemple', 'atelierdupont', 'maisonb']);
  });
  test('K4 adresse n8n comparée après normalisation (casse, espaces, barre finale) ; modules d\'une fiche « ecran » (absent = ceux du CRM sans la Console)', () => {
    assert.equal(normaliserAdresse(' HTTPS://N8N.exemple.test/ '), 'https://n8n.exemple.test');
    assert.equal(normaliserAdresse(null), '');
    assert.ok(!modulesDeLaFicheEcran(undefined).includes('console'));
    assert.ok(modulesDeLaFicheEcran(undefined).includes('affaires'));
    assert.deepEqual(modulesDeLaFicheEcran(['console']), []);
    assert.deepEqual(modulesDeLaFicheEcran('pas une liste'), []);
  });

  test('K5 dépôts invalides refusés EN ENTIER (depot null), motifs sans valeur reçue', () => {
    const ok = { passage: passage(), espaces: [espaceDepot('os')] };
    assert.ok(validerDepot(ok, { clesConnues: CLES, maintenant: MAINTENANT }).depot);
    const invalides = [
      { ...ok, inconnu: 1 },
      { ...ok, passage: { ...passage(), inconnu: 'secret-piege' } },
      { ...ok, espaces: [espaceDepot('os', { inconnu: 1 })] },
      { ...ok, espaces: [espaceDepot('cle-piege')] },
      { ...ok, espaces: [espaceDepot('os'), espaceDepot('os')] },
      { ...ok, espaces: [espaceDepot('os', { n8n: { statut: 'vert', defauts: [] } })] },
      { ...ok, espaces: [espaceDepot('os', { base: { statut: 'partage', defauts: [] } })] },
      { ...ok, espaces: [espaceDepot('os', { n8n: { statut: 'partage', defauts: [] } })] }, // « partagé » : seulement l'immeuble
      { ...ok, espaces: [espaceDepot('os', { alerte: { statut: 'inconnu', defauts: [] } })] },
      { ...ok, espaces: [espaceDepot('os', { n8n: { statut: 'defaut', defauts: [{ element: 'x'.repeat(201), detail: 'd' }] } })] },
      { ...ok, espaces: [espaceDepot('os', { n8n: { statut: 'defaut', defauts: [{ element: 'e', detail: 'd', en_plus: 1 }] } })] },
      { ...ok, espaces: [espaceDepot('os', { modules: [{ id: 'Veille', version: null }] })] },
      { ...ok, espaces: [espaceDepot('os', { modules: [{ id: 'veille', version: 'x'.repeat(201) }] })] },
      { ...ok, espaces: [espaceDepot('os', { modules: [{ id: 'veille', version: 'x'.repeat(41) }] })] }, // même limite (40) qu'à la relecture
      // Statut et défauts cohérents (relecture Fable de la PR 802) :
      { ...ok, espaces: [espaceDepot('os', { n8n: { statut: 'ok', defauts: [{ element: 'Nœud A', detail: 'écrit' }] } })] },
      { ...ok, espaces: [espaceDepot('os', { n8n: { statut: 'defaut', defauts: [] } })] },
      { ...ok, espaces: [espaceDepot('os', { base: { statut: 'sans_base', defauts: [{ element: 'table', detail: 'écriture possible' }] } })] },
      { ...ok, passage: passage({ le: new Date(MAINTENANT.getTime() + 24 * 3600 * 1000).toISOString() }) }, // date dans le futur (+1 jour)
      { ...ok, espaces: [espaceDepot('os', { modules: Array.from({ length: 41 }, (_, i) => ({ id: `m${i}`, version: null })) })] },
      { ...ok, passage: passage({ declencheur: 'nuit' }) },
      { ...ok, passage: passage({ le: 'hier' }) },
      { ...ok, passage: passage({ version_robot: 'v1' }) },
      { ...ok, passage: passage({ test_portes: { statut: 'vert', par_module: {} } }) },
      { ...ok, passage: passage({ test_portes: { statut: 'ok', par_module: { veille: -1 } } }) },
      { ...ok, espaces: Array.from({ length: MAX_ESPACES_DEPOT + 1 }, () => espaceDepot('os')) },
      { ...ok, espaces: [espaceDepot('os', { n8n: { statut: 'defaut', defauts: Array.from({ length: MAX_DEFAUTS_ESPACE + 1 }, (_, i) => ({ element: `n${i}`, detail: 'écrit' })) } })] },
      { ...ok, espaces: [espaceDepot('os', { n8n: { statut: 'defaut', defauts: Array.from({ length: 100 }, () => ({ element: 'n', detail: 'd' })) }, base: { statut: 'defaut', defauts: Array.from({ length: 101 }, () => ({ element: 'b', detail: 'd' })) } })] },
      null, 'texte', [],
    ];
    for (const [i, brut] of invalides.entries()) {
      const r = validerDepot(brut, { clesConnues: CLES, maintenant: MAINTENANT });
      assert.equal(r.depot, null, `cas ${i + 1}`);
      assert.equal(r.motifs.length, 1, `cas ${i + 1}`);
      assert.doesNotMatch(r.motifs[0], /piege|Veille|vert|nuit|hier|Nœud|table|2027/, `cas ${i + 1} : jamais une valeur reçue`);
    }
    const motif = (brut) => validerDepot(brut, { clesConnues: CLES, maintenant: MAINTENANT }).motifs[0];
    assert.equal(motif({ ...ok, espaces: [espaceDepot('os', { n8n: { statut: 'ok', defauts: [{ element: 'Nœud A', detail: 'écrit' }] } })] }), 'espace 1 : défauts n8n incohérents avec le statut');
    assert.equal(motif({ ...ok, passage: passage({ le: '2027-06-02T00:00:00.000Z' }) }), 'passage : date dans le futur');
  });
  test('K5 accepté : date du passage une heure avant l\'heure du serveur ; « à vérifier » avec ou sans défaut ; « défaut » avec un défaut ; version de 40 caractères', () => {
    const r = validerDepot({ passage: passage({ le: new Date(MAINTENANT.getTime() - 3600 * 1000).toISOString() }), espaces: [
      espaceDepot('os', { modules: [{ id: 'veille', version: 'x'.repeat(40) }], n8n: { statut: 'a_verifier', defauts: [{ element: 'Nœud A', detail: 'à regarder' }] }, alerte: { statut: 'a_verifier', defauts: [] } }),
      espaceDepot('immeuble', { modules: [], base: { statut: 'defaut', defauts: [{ element: 'table', detail: 'écriture possible' }] } }),
    ] }, { clesConnues: CLES, maintenant: MAINTENANT });
    assert.deepEqual(r.motifs, []);
    assert.equal(r.depot.espaces.length, 2);
  });
  test('K5 accepté : « partagé » sur l\'immeuble, sans alerte (rangé « non vérifié »), os et immeuble même absents de la liste unique (clés = clesDuPlan)', () => {
    const cles = clesDuPlan({ espaces: [ESPACES_LISTE[1]] }); // liste unique SANS os ni immeuble
    const r = validerDepot({ passage: passage(), espaces: [espaceDepot('os'), espaceDepot('immeuble', { modules: [], n8n: { statut: 'partage', defauts: [] } }), espaceDepot('atelierdupont')] }, { clesConnues: cles, maintenant: MAINTENANT });
    assert.deepEqual(r.motifs, []);
    assert.deepEqual(r.depot.espaces.map((e) => [e.cle, e.n8n.statut, e.alerte.statut]), [['os', 'ok', 'non_verifie'], ['immeuble', 'partage', 'non_verifie'], ['atelierdupont', 'ok', 'non_verifie']]);
    assert.equal(validerDepot({ passage: passage(), espaces: [espaceDepot('os', { alerte: { statut: 'ok', defauts: [] } })] }, { clesConnues: cles, maintenant: MAINTENANT }).depot.espaces[0].alerte.statut, 'ok');
    // 200 défauts exactement : accepté (le robot tronque lui-même au-delà).
    const plein = espaceDepot('os', { n8n: { statut: 'defaut', defauts: Array.from({ length: MAX_DEFAUTS_ESPACE }, (_, i) => ({ element: `n${i}`, detail: 'écrit' })) } });
    assert.ok(validerDepot({ passage: passage(), espaces: [plein] }, { clesConnues: cles, maintenant: MAINTENANT }).depot);
  });
  test('K5 test croisé : les statuts acceptés par le serveur sont EXACTEMENT les clés de STATUTS_CONFORMITE (écran et e-mail)', () => {
    assert.deepEqual(Object.keys(STATUTS_DEPOT), [...ELEMENTS_CONFORMITE]);
    for (const e of ELEMENTS_CONFORMITE) assert.deepEqual([...STATUTS_DEPOT[e]].sort(), Object.keys(STATUTS_CONFORMITE[e]).sort(), e);
    assert.doesNotMatch(lire('js/modules/console/conformite-statuts.js').replace(/\/\/.*$/gm, ''), /^import /m, 'conformite-statuts.js n\'importe rien');
  });
  test('K5 écritures groupées : 500 opérations au plus (501 refusées avant Firestore) ; 200 espaces = 401 opérations = un seul lot ; jamais de suppression', async () => {
    assert.equal(MAX_OPERATIONS_LOT, 500);
    assert.deepEqual(decouperEnLots(Array.from({ length: 1001 }, (_, i) => i)).map((l) => l.length), [500, 500, 1]);
    await assert.rejects(() => ecrireLot({ batch: () => assert.fail('jamais appelé') }, Array.from({ length: 501 }, () => ({}))), /500/);
    const tailles = [];
    const ref = { collection: () => ({ doc: () => ref }) };
    const db = { collection: () => ({ doc: () => ref }), batch: () => { const lot = { n: 0, set() { lot.n += 1; }, delete() { assert.fail('aucune suppression'); }, commit: async () => { tailles.push(lot.n); } }; return lot; } };
    const depot = validerDepot({ passage: passage(), espaces: Array.from({ length: 200 }, (_, i) => espaceDepot(`m${i}`)) }, { clesConnues: Array.from({ length: 200 }, (_, i) => `m${i}`), maintenant: MAINTENANT }).depot;
    const r = await deposerConformite({ db, depot, horodatage: () => 'maintenant' });
    assert.deepEqual(tailles, [401]);
    assert.equal(r.lots, 1);
    assert.equal(idPassage('2026-12-01T03:05:42.000Z'), '2026-12-01T03-05-42', 'les secondes : deux dépôts de la même minute ne s\'écrasent plus');
    const ecrits = [];
    const dbNote = { collection: () => ({ doc: () => ref }), batch: () => ({ set(_r, d) { ecrits.push(d); }, commit: async () => {} }) };
    await deposerConformite({ db: dbNote, depot, horodatage: () => 'maintenant' });
    assert.equal(ecrits.find((d) => d.cle === 'm0').par_ou, 'robot', 'la fiche note par où on a agi (règle du 28/11)');
    assert.doesNotMatch(lire('functions/src/console/conformite.js').replace(/\/\/.*$/gm, ''), /\.delete\(|recursiveDelete|\.update\(/);
  });
});

// ---------------------------------------------------------------- K6 (logique de l'écran, sans navigateur)
describe('K6 mise en forme de l\'écran (sans navigateur)', () => {
  test('K6 libellés et couleurs = STATUTS_CONFORMITE ; N = nombre de défauts de l\'élément ; statut inconnu jamais vert', () => {
    assert.deepEqual(statutAffiche('n8n', 'defaut', 3), { statut: 'defaut', libelle: 'Oui : 3 nœuds', couleur: 'rouge', infobulle: null });
    assert.equal(statutAffiche('n8n', 'defaut', 1).libelle, 'Oui : 1 nœud');
    assert.deepEqual(statutAffiche('n8n', 'partage', 0), { statut: 'partage', libelle: 'Partagé', couleur: 'gris', infobulle: 'n8n partagé : voir les appartements' });
    assert.equal(statutAffiche('n8n', 'a_verifier', 2).libelle, 'À vérifier : 2');
    assert.equal(statutAffiche('base', 'defaut', 2).libelle, 'Écriture possible : 2');
    assert.equal(statutAffiche('alerte', undefined).libelle, 'Non vérifié');
    assert.equal(statutAffiche('n8n', 'vert').couleur, 'gris');
    for (const e of ELEMENTS_CONFORMITE) for (const [s, d] of Object.entries(STATUTS_CONFORMITE[e])) assert.equal(statutAffiche(e, s, 0).couleur, d.couleur);
  });
  test('K6 une ligne par espace et par module, triée par défauts puis nom ; « — » sans version ni module ; « test absent » ; passage en phrase ; cas vide', () => {
    const lignes = lignesConformite({ lignes: [
      { cle: 'os', espace: 'Chevalier IA OS', module: 'veille', version: null, portes_en_double: null, n8n: ELEMENT_OK, base: { statut: 'sans_base', defauts: [] }, alerte: { statut: 'non_verifie', defauts: [] }, defauts: [], le: '2026-12-01T03:00:00.000Z' },
      { cle: 'maisonexemple', espace: 'Maison Exemple', module: null, version: null, portes_en_double: 2, n8n: { statut: 'defaut', defauts: [{ element: 'Nœud A', detail: 'écrit' }] }, base: ELEMENT_OK, alerte: ELEMENT_OK, defauts: [{ categorie: 'n8n', element: 'Nœud A', detail: 'écrit' }], le: null },
    ] });
    assert.deepEqual(lignes.map((l) => [l.espace, l.module, l.version, l.portes, l.nbDefauts]), [['Maison Exemple', '—', '—', '2', 1], ['Chevalier IA OS', libelleModule('veille'), '—', 'test absent', 0]]);
    assert.equal(lignes[0].elements.n8n.libelle, 'Oui : 1 nœud');
    assert.equal(lignes[1].elements.alerte.libelle, 'Non vérifié');
    assert.equal(lignes[0].verification, '—');
    assert.match(textePassage({ le: '2026-12-01T03:00:00.000Z', declencheur: 'mensuel', defauts: 3 }), /^Dernier passage du robot le 01\/12\/2026 à 04:00 \(mensuel\), 3 défauts\.$/);
    assert.equal(textePassage(null), null);
    assert.deepEqual(lignesConformite(null), []);
    assert.equal(TEXTE_CONFORMITE_VIDE, 'Aucun passage du robot pour l\'instant.');
  });
});

// ---------------------------------------------------------------- K9 (journal, export ; la lecture est vérifiée sur l'émulateur plus bas)
const PIEGES = /projet-piege|piege\.exemple\.test|base-piege|@|SECRET-PIEGE/;
describe('K9 aucune adresse, aucun projet, aucun e-mail, aucune valeur de secret dans le journal ni l\'export', () => {
  test('K9 journal de la porte du robot et de consoleConformite : action et statut seulement', async () => {
    const lignes = [];
    const p = porte({ journal: (e) => lignes.push(ligneDeJournalRobot(e)), planifier: async () => ({ espaces: [{ n8n_url: 'https://piege.exemple.test', lecture_projet: 'projet-piege-1' }] }) });
    for (const r of [requete({ jeton: 'robot' }), requete({ jeton: 'jerome' }), requete({ jeton: 'SECRET-PIEGE' })]) await p(r, reponse());
    const a = creerAppelConsoleConformite({ lireConformite: async () => ({}), journal: (e) => lignes.push(ligneDeJournalConsole(e)) });
    await a({ auth: { token: { email: JEROME, email_verified: true } } });
    await assert.rejects(() => a({ auth: { token: { email: 'intrus@exemple.test', email_verified: true } } }));
    assert.equal(lignes.length, 5);
    for (const l of lignes) { assert.doesNotMatch(l, PIEGES); assert.deepEqual(Object.keys(JSON.parse(l)), ['severity', 'message']); }
  });
  test('K9 l\'export ne garde que les libellés de l\'écran, même d\'une réponse trop bavarde', () => {
    const bavarde = { passage: { le: '2026-12-01T03:00:00.000Z', lecture_projet: 'projet-piege-1' }, lignes: [{ cle: 'os', espace: 'Chevalier IA OS', module: 'veille', n8n: { statut: 'ok', defauts: [], n8n_url: 'https://piege.exemple.test' }, base: { statut: 'ok', defauts: [] }, alerte: { statut: 'ok', defauts: [] }, defauts: [], lecture_projet: 'projet-piege-1', base_instance: 'base-piege' }] };
    const exp = lignesConformite(bavarde).map(ligneConformiteExport);
    assert.deepEqual(Object.keys(exp[0]), ['espace', 'module', 'version', 'portes_en_double', 'n8n_ecrit_dans_la_base', 'droits_de_la_base', 'alerte_des_refus', 'derniere_verification', 'defauts', 'detail']);
    assert.doesNotMatch(JSON.stringify(exp), PIEGES);
  });
});

// ---------------------------------------------------------------- K13
describe('K13 fonctions de Jérôme seul : RESERVEES_JEROME, AVANT_OS (compte des automatisations), absentes de l\'immeuble', () => {
  test('K13 consoleConformite et consoleConformiteRobot : réservées, compte des automatisations, ligne dans A-FAIRE, absentes de functions-plateforme/', () => {
    for (const f of ['consoleConformite', 'consoleConformiteRobot']) {
      assert.match(lire('tests/ecarts-fonctions.test.js'), new RegExp(`${f}: 'normal : outil d\\\\'exploitation de Jérôme \\(tableau de conformité et porte du robot mensuel, 28/11/2026\\)`), f);
      assert.match(lire('tests/maison-comptes-de-service.test.js'), new RegExp(`${f}: "automatisations-serveur@`), f);
      assert.match(lire('.github/A-FAIRE.md'), new RegExp(`\`${f}\``), f);
      assert.ok(!lire('functions-plateforme/src/index.js').includes(f), `${f} absente de l'immeuble`);
    }
    assert.match(lire('docs/console.md'), /## 14\. Tableau de conformité et porte du robot \(exception écrite du 28\/11\/2026\)/);
  });
});

// ---------------------------------------------------------------- émulateur
const emulateur = process.env.FIRESTORE_EMULATOR_HOST;
describe('K4, K5 et K9 sur Firestore (émulateur)', { skip: emulateur ? false : 'émulateur Firestore non démarré (lancer npm run test:module console)' }, () => {
  let appOs; let appApp; let appMaison; let dbOs; let dbApp; let dbMaison;
  const ouvrirBase = (projet) => { if (projet === 'projet-maison-1') return dbMaison; throw new Error('droit absent'); };
  const plan = (extra = {}) => planRobot({ db: dbOs, dbApp: async () => dbApp, ouvrirBase, projetCourant: 'demo-conformite-os', projetImmeuble: 'demo-conformite-app', ...extra });
  const semer = async ({ espaces = ESPACES_LISTE, n8nOs = 'https://n8n.exemple.test/', n8nApp = 'HTTPS://N8N.exemple.test' } = {}) => {
    if (espaces) await dbOs.doc('reglages_maison/registre_console').set({ espaces });
    await dbOs.doc('reglages_maison/maison').set({ n8n_url: n8nOs, projet_plateforme_lie: 'demo-conformite-app' });
    await dbApp.doc('reglages_maison/maison').set({ n8n_url: n8nApp });
    await dbApp.doc('clients/atelierdupont').set({ nom: 'Atelier Dupont (immeuble)', modules: { veille: true } });
    await dbMaison.doc('reglages_maison/maison').set({ n8n_url: 'https://n8n-maison.exemple.test' });
    await dbMaison.doc('reglages_maison/ecran').set({ modules: ['veille'] });
  };
  const actions = () => actionsRobotConformite({ db: () => dbOs, dbApp: async () => dbApp, ouvrirBase, projetCourant: () => 'demo-conformite-os', horodatage: () => new Date('2026-12-01T03:10:00Z'), maintenant: () => MAINTENANT });

  before(() => {
    appOs = initializeApp({ projectId: 'demo-conformite-os' }, 'test-conformite-os');
    appApp = initializeApp({ projectId: 'demo-conformite-app' }, 'test-conformite-app');
    appMaison = initializeApp({ projectId: 'demo-conformite-maison' }, 'test-conformite-maison');
    dbOs = getFirestore(appOs); dbApp = getFirestore(appApp); dbMaison = getFirestore(appMaison);
  });
  after(async () => { await deleteApp(appOs); await deleteApp(appApp); await deleteApp(appMaison); });
  beforeEach(async () => {
    for (const db of [dbOs, dbApp, dbMaison]) { await db.recursiveDelete(db.collection('reglages_maison')); await db.recursiveDelete(db.collection('clients')); }
  });

  test('K4 plan : os, immeuble (une fois chacun), espaces non retirés avec cle, id, genre, n8n_url, modules, lecture_projet, base ; maison illisible = présente avec motif', async () => {
    await semer({ espaces: [{ id: 'os', genre: 'os', nom: 'CRM', etat: 'en_service' }, { id: 'immeuble', genre: 'immeuble', nom: 'Immeuble essai', etat: 'en_service' }, ...ESPACES_LISTE] });
    const r = await plan();
    assert.deepEqual(r.espaces.map((e) => e.cle), ['os', 'immeuble', 'maisonexemple', 'atelierdupont', 'maisonb']);
    for (const e of r.espaces) assert.deepEqual(Object.keys(e).filter((k) => k !== 'n8n_partage'), ['cle', 'id', 'genre', 'n8n_url', 'modules', 'lecture_projet', 'base']);
    const [os, immeuble, maison, appart, illisible] = r.espaces;
    assert.equal(os.lecture_projet, 'demo-conformite-os');
    assert.equal(os.n8n_url, 'https://n8n.exemple.test/');
    assert.ok(os.modules.includes('affaires') && !os.modules.includes('console'));
    assert.equal(immeuble.lecture_projet, 'demo-conformite-app');
    assert.equal(immeuble.n8n_partage, true, 'même adresse (casse et barre finale différentes)');
    assert.deepEqual([maison.id, maison.genre, maison.n8n_url, maison.modules, maison.lecture_projet, maison.base], ['maison-exemple', 'maison', 'https://n8n-maison.exemple.test', ['veille'], 'projet-maison-1', { instance: 'projet-maison-1:europe-west9:base-essai', nom: 'achats' }]);
    assert.deepEqual([appart.genre, appart.modules, appart.n8n_url], ['appartement', ['veille'], 'https://n8n.exemple.test/']);
    assert.deepEqual([illisible.n8n_url, illisible.modules], [null, []]);
    assert.ok(r.motifs.some((m) => /réglages de la maison illisibles/.test(m)));
    assert.ok(!r.motifs.some((m) => /projet-maison|Maison/.test(m)), 'motifs sans valeur');
  });
  test('K4 registre vide : os et immeuble seulement ; adresse de l\'immeuble (ou du CRM) vide : n8n_partage faux', async () => {
    await semer({ espaces: null, n8nApp: '' });
    const r = await plan();
    assert.deepEqual(r.espaces.map((e) => e.cle), ['os', 'immeuble']);
    assert.equal(r.espaces[1].n8n_partage, false);
    assert.equal(r.espaces[1].n8n_url, null);
    await semer({ espaces: null, n8nOs: '', n8nApp: 'https://n8n.exemple.test' });
    assert.equal((await plan()).espaces[1].n8n_partage, false);
    await semer({ espaces: null, n8nOs: 'https://n8n.exemple.test', n8nApp: 'https://autre-n8n.exemple.test' });
    assert.equal((await plan()).espaces[1].n8n_partage, false);
  });

  test('K5 dépôt valide : fiche + historique + passage ; 2e dépôt : une ligne d\'historique de plus, rien de supprimé ; dépôt invalide : rien n\'est écrit', async () => {
    await semer({ espaces: [ESPACES_LISTE[1]] }); // liste unique SANS os ni immeuble : un dépôt qui les contient est accepté quand même
    const { deposer } = actions();
    const depot = { passage: passage(), espaces: [espaceDepot('os'), espaceDepot('immeuble', { modules: [], n8n: { statut: 'partage', defauts: [] } }), espaceDepot('atelierdupont', { n8n: { statut: 'defaut', defauts: [{ element: 'Nœud A', detail: 'écrit dans la base' }] } })] };
    const r1 = await deposer({ brut: depot, projetImmeuble: 'demo-conformite-app' });
    assert.deepEqual([r1.motifs, r1.espaces, r1.defauts], [[], 3, 1]);
    const fiche = (await dbOs.doc('reglages_maison/registre_console/conformite/atelierdupont').get()).data();
    assert.equal(fiche.n8n.statut, 'defaut');
    assert.equal(fiche.alerte.statut, 'non_verifie');
    const hist = (cle) => dbOs.collection(`reglages_maison/registre_console/conformite/${cle}/historique`).get().then((s) => s.size);
    assert.equal(await hist('atelierdupont'), 1);
    const p = (await dbOs.doc('reglages_maison/registre_console/conformite_passages/2026-12-01T03-00-00').get()).data();
    assert.deepEqual([p.declencheur, p.version_robot, p.espaces, p.defauts, p.test_portes.statut], ['mensuel', '1.0.0', 3, 1, 'absent']);
    await deposer({ brut: { ...depot, passage: passage({ le: '2027-01-01T03:00:00.000Z' }) }, projetImmeuble: 'demo-conformite-app' });
    assert.equal(await hist('atelierdupont'), 2);
    assert.equal((await dbOs.collection('reglages_maison/registre_console/conformite_passages').get()).size, 2);
    const avant = (await dbOs.collection('reglages_maison/registre_console/conformite').get()).size;
    const r3 = await deposer({ brut: { ...depot, espaces: [...depot.espaces, espaceDepot('inconnue')] }, projetImmeuble: 'demo-conformite-app' });
    assert.equal(r3.motifs.length, 1);
    assert.equal(await hist('atelierdupont'), 2, 'dépôt refusé : rien écrit');
    assert.equal((await dbOs.collection('reglages_maison/registre_console/conformite').get()).size, avant);
  });

  test('K9 lecture pour l\'écran : noms résolus (liste unique, appartement, « Chevalier IA OS », « Immeuble »), lignes à plat ; jamais projet, adresse n8n, base ni e-mail', async () => {
    await semer({ espaces: [{ ...ESPACES_LISTE[0], lecture_projet: 'projet-piege-1', base: { instance: 'projet-piege-1:europe-west9:base-piege', nom: 'achats' } }] });
    await dbMaison.doc('reglages_maison/maison').set({ n8n_url: 'https://piege.exemple.test' });
    const { deposer } = actions();
    const depot = { passage: passage({ test_portes: { statut: 'ok', par_module: { veille: 2 } } }), espaces: [
      espaceDepot('os', { modules: [{ id: 'veille', version: '1.2.0' }, { id: 'devis', version: null }] }),
      espaceDepot('immeuble', { modules: [], n8n: { statut: 'partage', defauts: [] } }),
      espaceDepot('maisonexemple', { modules: [], base: { statut: 'defaut', defauts: [{ element: 'table factures', detail: 'écriture possible' }] } }),
    ] };
    assert.deepEqual((await deposer({ brut: depot, projetImmeuble: 'demo-conformite-app' })).motifs, []);
    await dbOs.doc('reglages_maison/registre_console/conformite/os').set({ n8n_url: 'https://piege.exemple.test', lecture_projet: 'projet-piege-1', email: 'robot@piege.exemple.test' }, { merge: true }); // champs en trop : jamais rendus
    await dbOs.doc('reglages_maison/registre_console/conformite/atelierdupont').set({ cle: 'atelierdupont', modules: [], n8n: ELEMENT_OK, base: { statut: 'sans_base', defauts: [] } }); // appartement absent de la liste unique
    const r = await lireConformite({ db: dbOs, dbApp: async () => dbApp, projetCourant: 'demo-conformite-os', projetImmeuble: 'demo-conformite-app' });
    const parCle = Object.fromEntries(r.lignes.map((l) => [`${l.cle}:${l.module}`, l]));
    assert.equal(parCle['os:veille'].espace, 'Chevalier IA OS');
    assert.equal(parCle['os:veille'].portes_en_double, 2);
    assert.equal(parCle['os:devis'].portes_en_double, 0);
    assert.equal(parCle['immeuble:null'].espace, 'Immeuble');
    assert.equal(parCle['immeuble:null'].n8n.statut, 'partage');
    assert.equal(parCle['maisonexemple:null'].espace, 'Maison Exemple');
    assert.deepEqual(parCle['maisonexemple:null'].defauts, [{ categorie: 'base', element: 'table factures', detail: 'écriture possible' }]);
    assert.equal(parCle['atelierdupont:null'].espace, 'Atelier Dupont (immeuble)');
    assert.equal(parCle['atelierdupont:null'].alerte.statut, 'non_verifie');
    assert.equal(r.lignes.length, 5);
    assert.deepEqual(r.passage, { le: '2026-12-01T03:00:00.000Z', declencheur: 'mensuel', version_robot: '1.0.0', test_portes: 'ok', defauts: 1 });
    assert.doesNotMatch(JSON.stringify(r), PIEGES);
    assert.doesNotMatch(JSON.stringify(r), /lecture_projet|n8n_url|"base_|instance/);
  });
  test('K11 (serveur) aucun passage : { passage: null, lignes: [] }', async () => {
    const r = await lireConformite({ db: dbOs, dbApp: async () => dbApp });
    assert.deepEqual(r, { passage: null, lignes: [], motifs: [] });
  });
});
