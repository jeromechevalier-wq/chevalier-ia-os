// Serveur de test, PR 3 (06/12/2026) : verrous statiques de la configuration du site de test et du contrôle des verrous de la base. Aucun accès réseau.
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const RACINE = join(dirname(fileURLToPath(import.meta.url)), '..');
const lire = (p) => readFileSync(join(RACINE, p), 'utf8');
const test_ = JSON.parse(lire('firebase.scab04-test.json'));
const prod = JSON.parse(lire('firebase.json'));

describe('serveur de test : firebase.scab04-test.json', () => {
  test('C4 le site de test n\'a que /espace/** et /base-porte/** ; aucune fonction de production nommée', () => {
    const h = test_.hosting;
    assert.ok(!Array.isArray(h), 'un seul site');
    assert.deepEqual(h.rewrites.map((r) => r.source), ['/espace/**', '/base-porte/**']);
    const vers = h.rewrites.filter((r) => r.run);
    assert.deepEqual(vers.map((r) => r.run.serviceId), ['baseportetest']);
    assert.equal(vers[0].run.region, 'europe-west9');
    for (const interdit of ['mcp', 'oauth', 'porte"', 'depotdocument', 'tableaudebord', 'well-known', 'devisbase', 'villageor']) {
      assert.ok(!JSON.stringify(h.rewrites).includes(interdit), `réécriture interdite : ${interdit}`);
    }
    assert.ok(!('firestore' in test_) && !('functions' in test_) && !('emulators' in test_), 'le fichier de test ne déploie que le site');
  });
  test('C8 le site de test passe par une cible (aucun nom de client dans le dépôt public) et ne publie pas ses propres fichiers de configuration', () => {
    assert.equal(test_.hosting.target, 'serveur-test');
    assert.ok(!('site' in test_.hosting));
    assert.ok(test_.hosting.ignore.includes('firebase.*.json') && test_.hosting.ignore.includes('.firebaserc'));
    assert.equal(test_.hosting.public, '.');
  });
  test('C8 firebase.json reste celui d\'un seul site, sans cible ni mention du serveur de test', () => {
    assert.ok(!Array.isArray(prod.hosting));
    assert.ok(!('target' in prod.hosting) && !('site' in prod.hosting));
    assert.ok(!lire('firebase.json').includes('baseportetest'));
    assert.ok(!lire('.firebaserc').includes('serveur-test'));
  });
  test('les en-têtes de sécurité sont les mêmes que ceux de la production', () => {
    assert.deepEqual(test_.hosting.headers, prod.hosting.headers);
  });
});

describe('serveur de test : contrôle des verrous de la base', () => {
  const sql = lire('scripts/serveur-test/verifier-verrous.sql').replace(/''/g, "'");
  test('lecture seule : aucune instruction qui écrit', () => {
    const code = sql.split('\n').filter((l) => !l.trim().startsWith('--')).join('\n');
    assert.ok(!/\b(insert|update|delete|drop|alter|create|grant|revoke|truncate)\b/i.test(code), 'le contrôle ne doit rien écrire');
    assert.ok(/default_transaction_read_only/.test(code));
  });
  test('contrôle les verrous attendus (PUBLIC, croisé, compte ordinaire) et ne nomme aucun client ni mot de passe', () => {
    for (const mot of ['PUBLIC n\'a pas CONNECT sur la base de production', 'PUBLIC n\'a pas CONNECT sur la base de test', 'le compte de test n\'a pas CONNECT sur la base de production',
      'le compte de production n\'a pas CONNECT sur la base de test', 'simple compte de connexion', 'aucun autre compte de connexion']) assert.ok(sql.includes(mot), mot);
    assert.ok(!/scab|mot_de_passe|AIza|BEGIN PRIVATE/i.test(sql));
  });
});

describe('serveur de test : le dépôt public ne contient ni secret ni adresse d\'infrastructure dans les fichiers de cette PR', () => {
  const fichiers = ['firebase.scab04-test.json', 'scripts/serveur-test/LISEZ-MOI.md', 'scripts/serveur-test/verifier-verrous.sql'];
  test('aucune adresse IP, clé, chaîne de connexion ni adresse e-mail', () => {
    for (const f of fichiers) {
      const t = lire(f);
      assert.ok(!/\b\d{1,3}\.\d{1,3}\.\d{1,3}\.\d{1,3}\b/.test(t.replace(/127\.0\.0\.1/g, '')), `${f} : adresse IP`);
      assert.ok(!/AIza[0-9A-Za-z_-]{35}|-----BEGIN|postgres(ql)?:\/\/|@[a-z0-9-]+\.iam\.gserviceaccount\.com|[\w.]+@[\w.]+\.(com|fr)/i.test(t), `${f} : secret ou adresse`);
    }
  });
});
