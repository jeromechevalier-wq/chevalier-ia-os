// Serveur de test, PR 3 (06/12/2026) : verrous statiques de la configuration du site de test et du contrôle des verrous de la base. Aucun accès réseau.
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { verifierNomSite } from '../scripts/serveur-test/verifier-site.js';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const RACINE = join(dirname(fileURLToPath(import.meta.url)), '..');
const lire = (p) => readFileSync(join(RACINE, p), 'utf8');
const test_ = JSON.parse(lire('firebase.serveur-test.json'));
const prod = JSON.parse(lire('firebase.json'));

describe('serveur de test : firebase.serveur-test.json', () => {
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
    assert.deepEqual(test_.functions, prod.functions, 'même déclaration des fonctions que la configuration principale');
    assert.ok(!('firestore' in test_) && !('storage' in test_) && !('emulators' in test_), 'ni règles ni émulateurs dans le fichier de test');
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
  const code = sql.split('\n').filter((l) => !l.trim().startsWith('--')).join('\n');
  test('lecture seule : seule la table temporaire du bilan est écrite', () => {
    const sansBilan = code.replace(/create temp table bilan[^;]*;/gi, '').replace(/insert into bilan\s*\([^)]*\)/gi, '');
    assert.ok(!/\b(insert|update|delete|drop|alter|create|grant|revoke|truncate)\b/i.test(sansBilan), 'le contrôle ne doit rien écrire d\'autre');
    assert.ok(/set default_transaction_read_only = on/.test(code));
  });
  test('contrôle les verrous attendus, dans les deux sens, et FAIT ÉCHOUER la commande au moindre ECHEC', () => {
    for (const mot of ['PUBLIC n\'a pas CONNECT sur', 'le compte de test n\'a pas CONNECT sur la base de production', 'le compte de production n\'a pas CONNECT sur la base de test',
      'simple compte de connexion', 'aucun autre compte de connexion ne peut entrer dans', 'inherit false', 'la base de test existe', 'le compte de test existe']) assert.ok(sql.includes(mot), mot);
    assert.ok(/pg_has_role\(:'compte_test'/.test(code), 'appartenance directe ET indirecte');
    assert.ok(/raise exception/i.test(code) && /where not ok/.test(code), 'un ECHEC lève une erreur');
  });
});

describe('serveur de test : nom du site', () => {
  test('le site de test vaut exactement <projet>-test', () => {
    assert.equal(verifierNomSite('mon-projet', 'mon-projet-test').ok, true);
    for (const [p, s] of [['mon-projet', 'mon-projet'], ['mon-projet', 'autre-test'], ['mon-projet', 'mon-projet-test2'], ['mon-projet', ' mon-projet-test'], ['mon-projet', ''], ['', 'x-test'], [undefined, undefined]]) {
      assert.equal(verifierNomSite(p, s).ok, false, `${p} / ${s}`);
    }
  });
});

describe('serveur de test : verrouillage de firebase.json', () => {
  test('les deux fichiers de production ignorent firebase.*.json', () => {
    for (const f of ['firebase.json', 'firebase.plateforme.json']) assert.ok(JSON.parse(lire(f)).hosting.ignore.includes('firebase.*.json'), f);
  });
});

describe('serveur de test : le dépôt public ne contient ni client, ni secret, ni adresse d\'infrastructure dans les fichiers de cette PR', () => {
  const fichiers = ['firebase.serveur-test.json', 'scripts/serveur-test/LISEZ-MOI.md', 'scripts/serveur-test/verifier-verrous.sql', 'scripts/serveur-test/verifier-site.js'];
  const client = new RegExp(`${'sc'}${'ab'}\\s*0?4|mot_de_passe|AIza|BEGIN PRIVATE`, 'i');
  test('aucun identifiant de client, adresse IP, clé, chaîne de connexion ni adresse e-mail', () => {
    for (const f of fichiers) {
      const t = lire(f);
      assert.ok(!client.test(t), `${f} : identifiant de client ou secret`);
      assert.ok(!/\b\d{1,3}\.\d{1,3}\.\d{1,3}\.\d{1,3}\b/.test(t.replace(/127\.0\.0\.1/g, '')), `${f} : adresse IP`);
      assert.ok(!/AIza[0-9A-Za-z_-]{35}|-----BEGIN|postgres(ql)?:\/\/|@[a-z0-9-]+\.iam\.gserviceaccount\.com|[\w.]+@[\w.]+\.(com|fr)/i.test(t), `${f} : secret ou adresse`);
    }
  });
  test('les comptes et rôles de l\'infrastructure ne sont pas nommés dans le mode d\'emploi', () => {
    const t = lire('scripts/serveur-test/LISEZ-MOI.md');
    assert.ok(!/porte[-_]test|porte_fn|porte-serveur|robot_|cloudsqlsuperuser/.test(t));
  });
});
