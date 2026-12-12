// Verrou « avant création de compte » (docs/connexion-sans-google.md, section « Le verrou avant création »). Sans navigateur, sans émulateur, sans installer outils/verrou-creation-compte/.
// L'essai sur l'émulateur est un script lancé à la main : outils/verrou-creation-compte/essai-emulateur.mjs.
import './_fiche-essai.js';
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync, statSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { creationAutorisee, entreeDeLEvenement, methodeDeCreation, MESSAGE_REFUS } from '../outils/verrou-creation-compte/regle.js';
import { estRefusDeCreation, messageRefusDeCreation, DEBUT_REFUS_VERROU, MESSAGE_UTILISER_LIEN } from '../js/os/connexion-logique.js';
import { pageAutorisation, DEBUT_REFUS_VERROU as DEBUT_PAGE } from '../functions/src/oauth/page.js';

const RACINE = fileURLToPath(new URL('..', import.meta.url));
const lire = (f) => readFileSync(join(RACINE, f), 'utf8');
const PREFIXE = 'providers/cloud.auth/eventTypes/user.beforeCreate:';
const evenement = (methode, email, emailVerified, providerId = methode) => ({ eventType: `${PREFIXE}${methode}`, data: { email, emailVerified }, additionalUserInfo: { providerId } });
const decide = (e) => creationAutorisee(entreeDeLEvenement(e));

function fichiers(dossier) {
  const sortie = [];
  for (const nom of readdirSync(join(RACINE, dossier))) {
    if (nom === 'node_modules') continue;
    const chemin = join(dossier, nom);
    if (statSync(join(RACINE, chemin)).isDirectory()) sortie.push(...fichiers(chemin));
    else if (/\.(js|mjs|json|yml)$/.test(nom)) sortie.push(chemin);
  }
  return sortie;
}

describe('V1 la règle du verrou (fonction pure)', () => {
  test('V1.1 Google passe, vérifié ou non', () => {
    assert.equal(decide(evenement('google.com', 'a@exemple.fr', true)), true);
    assert.equal(decide(evenement('google.com', 'a@exemple.fr', false)), true);
  });
  test('V1.2 le lien envoyé par e-mail passe, même si Firebase le donnait non vérifié ; il passe par le type d’événement, pas par providerId (« password » pour les deux)', () => {
    assert.equal(decide(evenement('emailLink', 'a@exemple.fr', true, 'password')), true);
    assert.equal(decide(evenement('emailLink', 'a@exemple.fr', false, 'password')), true);
  });
  test('V1.3 l’inscription par mot de passe est refusée, vérifiée ou non… sauf adresse déjà vérifiée à la création (règle commune)', () => {
    assert.equal(decide(evenement('password', 'a@exemple.fr', false, 'password')), false);
    assert.equal(decide(evenement('password', '', false, 'password')), false);
  });
  test('V1.4 Microsoft : non vérifié refusé, vérifié passe', () => {
    assert.equal(decide(evenement('microsoft.com', 'a@entreprise.fr', false)), false);
    assert.equal(decide(evenement('microsoft.com', 'a@outlook.com', true)), true);
  });
  test('V1.5 tout le reste est refusé : sans adresse, anonyme, méthode absente, inconnue ou vide, événement vide', () => {
    assert.equal(decide(evenement('microsoft.com', '', true)), false);
    assert.equal(decide(evenement('emailLink', '', true)), false);
    assert.equal(decide(evenement('emailLink', '   ', false)), false);
    assert.equal(decide(evenement('anonymous', undefined, false)), false);
    assert.equal(decide(evenement('phone', undefined, false)), false);
    assert.equal(decide(evenement('github.com', 'a@exemple.fr', false)), false);
    assert.equal(decide({ eventType: 'user.beforeCreate', data: { email: 'a@exemple.fr', emailVerified: false } }), false);
    assert.equal(decide({ data: { email: 'a@exemple.fr', emailVerified: false } }), false);
    assert.equal(decide({}), false);
    assert.equal(decide(undefined), false);
    assert.equal(creationAutorisee(), false);
  });
  test('V1.6 la méthode est ce qui suit le dernier « : »', () => {
    assert.equal(methodeDeCreation(`${PREFIXE}emailLink`), 'emailLink');
    assert.equal(methodeDeCreation(`${PREFIXE}google.com`), 'google.com');
    assert.equal(methodeDeCreation('sans-deux-points'), '');
    assert.equal(methodeDeCreation(undefined), '');
  });
  test('V1.7 un emailVerified qui n’est pas exactement vrai ne compte pas', () => {
    for (const v of ['true', 1, 'oui', null, undefined]) assert.equal(creationAutorisee({ methode: 'password', emailVerifie: v, email: 'a@exemple.fr' }), false, String(v));
  });
  test('V1.8 message de refus : français, neutre (ni adresse ni mot qui dise si elle est connue), même début que celui reconnu par l’écran', () => {
    assert.ok(MESSAGE_REFUS.startsWith(DEBUT_REFUS_VERROU));
    assert.equal(DEBUT_REFUS_VERROU, DEBUT_PAGE);
    assert.doesNotMatch(MESSAGE_REFUS, /@|déjà|existe|connu|inconnu|introuvable/i);
  });
  test('V1.9 règle sans import, sans réseau, sans journal', () => {
    const regle = lire('outils/verrou-creation-compte/regle.js');
    assert.doesNotMatch(regle, /^\s*import\s/m);
    assert.doesNotMatch(regle, /fetch\(|console\.|require\(|process\./);
    const index = lire('outils/verrou-creation-compte/index.js');
    assert.doesNotMatch(index, /console\.|logger|fetch\(|firestore|getAuth|getFirestore/i);
    assert.doesNotMatch(index, /beforeUserSignedIn/);
    assert.match(index, /beforeUserCreated\(\{ region: 'europe-west9' \}/);
  });
});

describe('V2 le verrou n’est jamais déployé par accident', () => {
  test('V2.1 aucune fonction bloquante (Identity Platform) dans functions/ ni functions-plateforme/', () => {
    for (const dossier of ['functions/src', 'functions-plateforme/src', 'functions-plateforme']) {
      if (!existsSync(join(RACINE, dossier))) continue;
      for (const f of fichiers(dossier)) {
        if (f.startsWith('functions-plateforme/src') && dossier === 'functions-plateforme') continue;
        const t = lire(f);
        assert.doesNotMatch(t, /beforeUserCreated|beforeUserSignedIn|firebase-functions\/v2\/identity|firebase-functions\/v1\/auth|verrouCreationCompte/, f);
      }
    }
    assert.doesNotMatch(lire('functions/package.json'), /verrou/);
  });
  test('V2.2 firebase.json et firebase.plateforme.json ne connaissent pas le verrou ; leurs codebases restent default et plateforme', () => {
    for (const f of ['firebase.json', 'firebase.plateforme.json']) assert.doesNotMatch(lire(f), /verrou/i, f);
    assert.deepEqual(JSON.parse(lire('firebase.json')).functions.map((x) => x.codebase), ['default']);
    assert.deepEqual(JSON.parse(lire('firebase.plateforme.json')).functions.map((x) => x.codebase), ['plateforme']);
  });
  test('V2.3 firebase.verrou.json : un seul codebase « verrou », dans outils/, avec ses émulateurs', () => {
    const c = JSON.parse(lire('firebase.verrou.json'));
    assert.equal(c.functions.length, 1);
    assert.equal(c.functions[0].codebase, 'verrou');
    assert.equal(c.functions[0].source, 'outils/verrou-creation-compte');
    assert.ok(c.emulators?.auth?.port && c.emulators?.functions?.port);
    assert.equal(c.hosting, undefined);
    assert.equal(c.firestore, undefined);
  });
  test('V2.4 aucun workflow ne déploie ni ne nomme le verrou', () => {
    for (const f of readdirSync(join(RACINE, '.github/workflows'))) assert.doesNotMatch(lire(`.github/workflows/${f}`), /verrou-creation-compte|firebase\.verrou|verrouCreationCompte/, f);
  });
  test('V2.5 le dossier n’est pas servi avec le site (outils/** exclu) ni compté dans les fichiers de l’appli', () => {
    const ignore = JSON.parse(lire('firebase.json')).hosting.ignore;
    assert.ok(ignore.includes('outils/**'));
    assert.ok(ignore.includes('firebase.*.json'));
    assert.equal(existsSync(join(RACINE, 'functions-verrou')), false);
  });
  test('V2.6 versions épinglées comme functions/, node 22', () => {
    const p = JSON.parse(lire('outils/verrou-creation-compte/package.json'));
    const f = JSON.parse(lire('functions/package.json'));
    assert.equal(p.dependencies['firebase-functions'], f.dependencies['firebase-functions']);
    assert.equal(p.dependencies['firebase-admin'], f.dependencies['firebase-admin']);
    assert.equal(p.engines.node, '22');
    assert.ok(existsSync(join(RACINE, 'outils/verrou-creation-compte/package-lock.json')));
  });
});

describe('V3 l’écran reconnaît le refus du verrou', () => {
  const erreurVerrou = { code: 'auth/internal-error', message: `Firebase: ((HTTP request to http://127.0.0.1:5101/demo-verrou/europe-west9/verrouCreationCompte returned HTTP error 403: {"error":{"message":${JSON.stringify(MESSAGE_REFUS)},"status":"PERMISSION_DENIED"}})) (auth/internal-error).` };
  test('V3.1 reconnu sur l’erreur constatée à l’émulateur, et seulement elle', () => {
    assert.equal(estRefusDeCreation(erreurVerrou), true);
    assert.equal(estRefusDeCreation({ code: 'auth/internal-error', message: 'Firebase: Error (auth/internal-error).' }), false);
    assert.equal(estRefusDeCreation({ code: 'auth/network-request-failed', message: DEBUT_REFUS_VERROU }), false);
    assert.equal(estRefusDeCreation(null), false);
    assert.equal(estRefusDeCreation(undefined), false);
  });
  test('V3.2 le message : le lien n’est proposé que s’il est allumé', () => {
    assert.equal(messageRefusDeCreation({ lienEmail: true }), MESSAGE_UTILISER_LIEN);
    assert.match(MESSAGE_UTILISER_LIEN, /lien de connexion par e-mail/);
    assert.doesNotMatch(messageRefusDeCreation({ lienEmail: false }), /lien/);
    assert.doesNotMatch(messageRefusDeCreation(undefined), /lien/);
  });
  test('V3.3 js/os/auth.js : la fenêtre ET le retour de redirection reconnaissent le refus', () => {
    const auth = lire('js/os/auth.js');
    const fenetre = auth.slice(auth.indexOf('export async function connecterMicrosoft'), auth.indexOf('// ----------------------------------------------------------------'));
    assert.match(fenetre, /estRefusDeCreation\(e\)\) return messageRefusDeCreation\(/);
    const redirection = auth.slice(auth.indexOf('getRedirectResult(auth).catch'), auth.indexOf('getRedirectResult(auth).catch') + 400);
    assert.match(redirection, /estRefusDeCreation\(e\) \? messageRefusDeCreation\(/);
  });
  test('V3.4 page OAuth : avec Microsoft, le refus affiche l’orientation vers le lien ; sans Microsoft, rien ne change', () => {
    const demande = { client_id: 'cli_essai', redirect_uri: 'https://claude.ai/api/mcp/auth_callback', code_challenge: 'a'.repeat(43) };
    const avec = pageAutorisation(demande, { moyens: { microsoft: true, lienEmail: true } });
    assert.ok(avec.includes(`e.code === 'auth/internal-error' && String(e.message || '').includes(${JSON.stringify(DEBUT_REFUS_VERROU)})`));
    assert.match(avec, /connecte-toi d’abord à l’application dans ce navigateur avec le lien reçu par e-mail/);
    const sans = pageAutorisation(demande, { moyens: { microsoft: false, lienEmail: false } });
    assert.ok(!sans.includes('auth/internal-error'));
    assert.ok(!pageAutorisation(demande, {}).includes('auth/internal-error'));
  });
});
