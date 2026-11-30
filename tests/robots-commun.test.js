// Partie commune des robots (brief A4, C7 du 28/11/2026) : tri des secrets, e-mail, journal public. Sans réseau, sans secret réel.
// Lancer : node --test tests/robots-commun.test.js
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { EventEmitter } from 'node:events';
import { mkdtempSync, readFileSync, rmSync, statSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { FICHIER_SECRETS, sousValeurs, trier } from '../scripts/robots/commun/secrets-tri.js';
import { ErreurRobot, codeDe, creerJournal, installerFilet } from '../scripts/robots/commun/journal.js';
import { envoyerCourriel, lireSmtp } from '../scripts/robots/commun/courriel.js';
import { fauxNodemailer, SMTP } from './_robot-demo-vocal-monde.js';

const TRI = fileURLToPath(new URL('../scripts/robots/commun/secrets-tri.js', import.meta.url));
const dossierTemporaire = () => mkdtempSync(join(tmpdir(), 'robots-commun-'));
const ErreurCode = (code) => (e) => e instanceof ErreurRobot && e.code === code && e.message === code;

test('R15 secrets-tri.js : aucun import hors de « node: »', () => {
  const t = readFileSync(TRI, 'utf8');
  const imports = [...t.matchAll(/(?:^|\n)\s*import\s[^;]*?from\s+['"]([^'"]+)['"]/g), ...t.matchAll(/import\(\s*['"]([^'"]+)['"]\s*\)/g), ...t.matchAll(/require\(\s*['"]([^'"]+)['"]\s*\)/g)].map((m) => m[1]);
  assert.ok(imports.length >= 3);
  for (const i of imports) assert.match(i, /^node:/, i);
});

test('R15 secrets-tri.js : masque chaque sous-valeur (JSON, hôte, lignes), pas les valeurs de moins de 4 caractères ; fichier en droits 600 ; seulement des noms et un compte', () => {
  const dossier = dossierTemporaire();
  try {
    const lignes = [];
    const env = {
      SMTP_ROBOT: JSON.stringify(SMTP),
      LIENS: JSON.stringify({ n8n: 'https://console-piege.exemple.test/a/b', liste: ['valeur-piege-1', 'abc'] }),
      SIMPLE: 'secret-simple-piege\nligne-deux-piege',
      COURT: 'xyz',
      VIDE: '   ',
    };
    const r = trier({ noms: ['SMTP_ROBOT', 'LIENS', 'SIMPLE', 'COURT', 'VIDE', 'ABSENT'], env, dossier, ecrire: (l) => lignes.push(l) });
    const masques = lignes.filter((l) => l.startsWith('::add-mask::')).map((l) => l.slice(12));
    for (const v of [env.SMTP_ROBOT, SMTP.hote, SMTP.utilisateur, SMTP.mot_de_passe, SMTP.de, 'https://console-piege.exemple.test/a/b', 'console-piege.exemple.test', 'valeur-piege-1', 'secret-simple-piege', 'ligne-deux-piege']) {
      assert.ok(masques.includes(v), `masque absent : ${v}`);
    }
    for (const court of ['465', 'abc', 'xyz']) assert.ok(!masques.includes(court), `valeur courte masquée : ${court}`);
    // Les masques d'abord ; ensuite seulement des noms et un compte, jamais une valeur.
    const premiere = lignes.findIndex((l) => !l.startsWith('::add-mask::'));
    assert.ok(lignes.slice(premiere).every((l) => !l.startsWith('::add-mask::')));
    assert.deepEqual(lignes.slice(premiere), ['secret absent : VIDE', 'secret absent : ABSENT', 'secrets présents : 4 sur 6']);
    // Le fichier : droits 600, les secrets présents seulement.
    const chemin = join(dossier, FICHIER_SECRETS);
    assert.equal(r.chemin, chemin);
    assert.equal(statSync(chemin).mode & 0o777, 0o600);
    assert.deepEqual(Object.keys(JSON.parse(readFileSync(chemin, 'utf8'))).sort(), ['COURT', 'LIENS', 'SIMPLE', 'SMTP_ROBOT']);
    assert.deepEqual(r.presents.sort(), ['COURT', 'LIENS', 'SIMPLE', 'SMTP_ROBOT']);
    // Noms invalides ou absents : refus, rien d'écrit.
    const l2 = [];
    assert.equal(trier({ noms: ['minuscules'], env, dossier, ecrire: (l) => l2.push(l) }).erreur, 'E_NOM_SECRET');
    assert.equal(trier({ noms: [], env, dossier, ecrire: (l) => l2.push(l) }).erreur, 'E_NOM_SECRET');
    assert.equal(trier({ noms: ['A'], env, dossier: '', ecrire: (l) => l2.push(l) }).erreur, 'E_DOSSIER_TEMPORAIRE');
    assert.deepEqual(l2, ['::error::E_NOM_SECRET', '::error::E_NOM_SECRET', '::error::E_DOSSIER_TEMPORAIRE']);
    assert.deepEqual(sousValeurs('{pas du json'), ['{pas du json']);
    // GitHub décode %25, %0D, %0A dans une commande : ils sont encodés.
    const l4 = [];
    trier({ noms: ['POURCENT'], env: { POURCENT: 'abc%0Adef%25' }, dossier, ecrire: (l) => l4.push(l) });
    assert.equal(l4[0], '::add-mask::abc%250Adef%2525');
  } finally { rmSync(dossier, { recursive: true, force: true }); }
});

test('R15 secrets-tri.js lancé comme le workflow : noms en arguments, fichier écrit, code 0 ; nom invalide : code 2', () => {
  const dossier = dossierTemporaire();
  try {
    const s = spawnSync(process.execPath, [TRI, 'UN_SECRET', 'AUTRE'], { env: { PATH: process.env.PATH, RUNNER_TEMP: dossier, UN_SECRET: 'valeur-du-secret-piege' }, encoding: 'utf8' });
    assert.equal(s.status, 0);
    assert.deepEqual(s.stdout.trim().split('\n'), ['::add-mask::valeur-du-secret-piege', 'secret absent : AUTRE', 'secrets présents : 1 sur 2']);
    assert.ok(existsSync(join(dossier, FICHIER_SECRETS)));
    const mauvais = spawnSync(process.execPath, [TRI, 'mauvais-nom'], { env: { PATH: process.env.PATH, RUNNER_TEMP: dossier }, encoding: 'utf8' });
    assert.equal(mauvais.status, 2);
    assert.equal(mauvais.stdout.trim(), '::error::E_NOM_SECRET');
  } finally { rmSync(dossier, { recursive: true, force: true }); }
});

test('R15 courriel.js avec un faux nodemailer : réglage SMTP, envoi, refus et pannes donnent un code seul', async () => {
  const nm = fauxNodemailer();
  const r = await envoyerCourriel({ nodemailer: nm, smtp: JSON.stringify(SMTP), a: 'jerome-piege@exemple.test', objet: 'Objet', html: '<p>x</p>', texte: 'x', piecesEnLigne: [{ nom: 'a.png', contenu: Buffer.from('x'), cid: 'image' }] });
  assert.deepEqual(r, { acceptes: 1 });
  assert.equal(nm.transports[0].host, SMTP.hote);
  assert.equal(nm.transports[0].port, 465);
  assert.equal(nm.transports[0].secure, true);
  assert.deepEqual(nm.transports[0].auth, { user: SMTP.utilisateur, pass: SMTP.mot_de_passe });
  assert.equal(nm.transports[0].logger, false);
  assert.deepEqual(nm.envois[0].attachments, [{ filename: 'a.png', content: Buffer.from('x'), cid: 'image' }]);
  assert.equal(nm.envois[0].from, SMTP.de);
  assert.equal(nm.envois[0].to, 'jerome-piege@exemple.test', 'un seul destinataire : celui donné');
  assert.equal(nm.fermetures, 1);
  // Port 587 : STARTTLS exigé.
  const nm587 = fauxNodemailer();
  await envoyerCourriel({ nodemailer: nm587, smtp: { ...SMTP, port: '587' }, a: 'a@exemple.test', objet: 'o', html: 'h', texte: 't' });
  assert.deepEqual([nm587.transports[0].secure, nm587.transports[0].requireTLS], [false, true]);
  // Pannes : jamais le message de la bibliothèque.
  const panne = fauxNodemailer({ panne: new Error(`535 Authentication failed for ${SMTP.utilisateur} on ${SMTP.hote}`) });
  await assert.rejects(envoyerCourriel({ nodemailer: panne, smtp: SMTP, a: 'a@exemple.test', objet: 'o', html: 'h', texte: 't' }), ErreurCode('E_COURRIEL'));
  assert.equal(panne.fermetures, 1);
  await assert.rejects(envoyerCourriel({ nodemailer: fauxNodemailer({ acceptes: false }), smtp: SMTP, a: 'a@exemple.test', objet: 'o', html: 'h', texte: 't' }), ErreurCode('E_COURRIEL_REFUSE'));
  await assert.rejects(envoyerCourriel({ nodemailer: nm, smtp: SMTP, a: 'pas une adresse', objet: 'o', html: 'h', texte: 't' }), ErreurCode('E_DESTINATAIRE'));
  await assert.rejects(envoyerCourriel({ nodemailer: null, smtp: SMTP, a: 'a@exemple.test', objet: 'o', html: 'h', texte: 't' }), ErreurCode('E_COURRIEL'));
  for (const mauvais of ['pas du json', '{}', JSON.stringify({ ...SMTP, port: 'abc' }), JSON.stringify({ ...SMTP, mot_de_passe: '' }), null]) {
    assert.throws(() => lireSmtp(mauvais), ErreurCode('E_SMTP_REGLAGE'), String(mauvais));
  }
  // courriel.js n'importe pas nodemailer lui-même.
  assert.ok(!/nodemailer['"]/.test(readFileSync(new URL('../scripts/robots/commun/courriel.js', import.meta.url), 'utf8').split('\n').filter((l) => /^\s*import\b/.test(l)).join('\n')));
});

test('R15 journal : erreur n\'écrit qu\'un code ; une erreur de bibliothèque devient E_INATTENDU ; le filet n\'écrit qu\'un code ; masque d\'une adresse et de son hôte', () => {
  const lignes = [];
  const j = creerJournal({ ecrire: (l) => lignes.push(l) });
  j.erreur('E_N8N_PANNE');
  j.erreur('message libre avec https://hote-piege.exemple.test');
  j.erreur(codeDe(new Error('ECONNREFUSED https://hote-piege.exemple.test')));
  j.erreur(codeDe(new ErreurRobot('E_SECRETS', { cause: 'x' })));
  j.compte('appels n8n', 2);
  j.compte('libellé : piégé\nsur deux lignes', 'pas un nombre');
  j.etape('Étape', true, 1234);
  j.etape('Étape', false, -5);
  j.masquer('https://hote-piege.exemple.test/chemin?x=1');
  j.masquer('abc');
  j.resultat(false);
  assert.deepEqual(lignes, [
    '::error::E_N8N_PANNE', '::error::E_INCONNU', '::error::E_INATTENDU', '::error::E_SECRETS',
    'appels n8n : 2', 'libellé   piégé sur deux lignes : 0', '✓ Étape (1.2 s)', '✗ Étape (0.0 s)',
    '::add-mask::https://hote-piege.exemple.test/chemin?x=1', '::add-mask::hote-piege.exemple.test',
    'résultat : PROBLÈME',
  ]);
  assert.equal(new ErreurRobot('pas un code').message, 'E_INCONNU');
  // Filet : une exception non attrapée n'écrit que le code, puis sort en 1.
  const proc = new EventEmitter();
  let sortie = null;
  proc.exit = (c) => { sortie = c; };
  const l3 = [];
  installerFilet({ processus: proc, journal: creerJournal({ ecrire: (l) => l3.push(l) }) });
  proc.emit('uncaughtException', new Error('fuite https://hote-piege.exemple.test'));
  proc.emit('unhandledRejection', new Error('fuite'));
  assert.deepEqual(l3, ['::error::E_INATTENDU', '::error::E_INATTENDU']);
  assert.equal(sortie, 1);
});
