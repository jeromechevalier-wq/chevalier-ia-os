// L'exception « session perdue par l'émulateur » du contrôle de console reste étroite (tests/e2e/_erreurs-console.js).
import test from 'node:test';
import assert from 'node:assert/strict';
import { ERREUR_SESSION_EMULATEUR } from './e2e/_erreurs-console.js';

const message = (suite, statut = '400 (Bad Request)', hote = '127.0.0.1:8080') => `Failed to load resource: the server responded with a status of ${statut} (http://${hote}/google.firestore.v1.Firestore/${suite})`;
const BASE = 'channel?VER=8&database=projects%2Fdemo-chevalier-ia-os-w0%2Fdatabases%2F(default)';

test('session ouverte perdue : lecture, envoi et fermeture, sur Listen et Write', () => {
  for (const canal of ['Listen', 'Write']) {
    for (const fin of ['&RID=rpc&SID=3-ULGzy_8%3D%3D&AID=0&CI=0&TYPE=xmlhttp&zx=a&t=1', '&SID=abc%3D%3D&RID=49983&AID=271&zx=a&t=1', '&SID=abc%3D%3D&RID=49984&TYPE=terminate&zx=a']) {
      assert.match(message(`${canal}/${BASE}${fin}`), ERREUR_SESSION_EMULATEUR);
    }
  }
});

test('le reste est toujours signalé : ouverture refusée, autre code, autre serveur, autre porte, phrase de l’appli', () => {
  const session = `Listen/${BASE}&RID=rpc&SID=abc&AID=0`;
  for (const m of [
    message(`Listen/${BASE}&RID=49982&CVER=22&t=1`),
    message(session, '403 (Forbidden)'),
    message(session, '500 (Internal Server Error)'),
    message(session, '400 (Bad Request)', 'firestore.googleapis.com'),
    message(`Commit/${BASE}&SID=abc&AID=0`),
    `pageerror: ${message(session)}`,
    'Uncaught Error in snapshot listener: FirebaseError: Missing or insufficient permissions.',
  ]) assert.doesNotMatch(m, ERREUR_SESSION_EMULATEUR);
});
