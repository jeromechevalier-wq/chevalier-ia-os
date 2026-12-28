// Les essais de la base ne laissent rien derrière eux (outils/base/base-jetable.js).
// Les prudences du balayage se jouent partout. Les essais avec un VRAI serveur jetable sont sautés quand PostgreSQL manque (coche « Tests ») ;
// sur GitHub ils sont joués par le job « Base » (.github/workflows/base.yml). Aucune vraie base, aucun réseau.
import assert from 'node:assert/strict';
import { test, describe } from 'node:test';
import { spawn, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import baseJetable from '../outils/base/base-jetable.js';
import { rejoueTout } from '../outils/base/sans-autovacuum.js';

const BIN = process.env.PG_BIN || path.join(os.homedir(), 'Applications/Postgres.app/Contents/Versions/17/bin');
const SANS_POSTGRES = ['initdb', 'pg_ctl'].some((n) => !fs.existsSync(path.join(BIN, n))) && `PostgreSQL absent (${BIN})`;
const FAUX_ESSAI = fileURLToPath(new URL('./_base-jetable-essai.js', import.meta.url));

const serveurs = (dossier) => spawnSync('ps', ['-ww', '-axo', 'command='], { encoding: 'utf8' }).stdout
  .split('\n').filter((l) => l.includes('postgres') && l.includes(path.basename(dossier)));
const rienNeReste = (dossier) => {
  assert.equal(fs.existsSync(dossier), false, `dossier restant : ${dossier}`);
  assert.deepEqual(serveurs(dossier), [], 'serveur restant');
};

// Lance le faux essai ; rend { enfant, pret (son dossier), fin }.
function lancer(mode) {
  const enfant = spawn(process.execPath, [FAUX_ESSAI, mode, BIN], { stdio: ['ignore', 'pipe', 'pipe'] });
  let sortie = '';
  let erreurs = '';
  const fin = new Promise((ok) => { enfant.on('close', (code, signal) => ok({ code, signal })); });
  const pret = new Promise((ok, ko) => {
    enfant.stdout.on('data', (d) => { sortie += d; const m = /^PRET (.+)$/m.exec(sortie); if (m) ok(m[1]); });
    enfant.stderr.on('data', (d) => { erreurs += d; });
    fin.then(() => ko(new Error(`le faux essai n'a pas démarré : ${erreurs}`)));
  });
  return { enfant, pret, fin };
}

// Sans PostgreSQL. Un rejeu complet en une transaction avec l'autovacuum allumé = interblocage au hasard (outils/base/sans-autovacuum.js).
test('BJ10 un essai qui rejoue toutes les migrations le fait sans autovacuum', () => {
  const dossier = fileURLToPath(new URL('../outils/base/', import.meta.url));
  const essais = fs.readdirSync(dossier).filter((f) => /^tester(-.*)?\.m?js$/.test(f));
  const lire = (nom) => fs.readFileSync(path.join(dossier, nom), 'utf8');
  const rejouent = essais.filter((f) => lire(f).includes('scriptDuRejeu('));
  assert.ok(rejouent.length >= 3, `rejeux reconnus : ${rejouent.join(', ')}`);
  for (const nom of rejouent) assert.match(lire(nom), /sansAutovacuum\(sqlSuper, /, `${nom} : le rejeu complet doit passer par sansAutovacuum`);
  // Ceux-là ne jouent aucun fichier de tests : éteint dès le démarrage.
  for (const nom of ['tester-installer.mjs', 'tester-tresorerie-rejeu.mjs']) {
    const texte = lire(nom);
    assert.equal(texte.match(/-c autovacuum=off/g)?.length, texte.match(/\['start', '-D'/g)?.length, `${nom} : chaque démarrage sans autovacuum`);
  }
});

test('BJ11 sans-autovacuum reconnaît un rejeu complet, pas un test qui rejoue une migration isolée', () => {
  const tests = fileURLToPath(new URL('../outils/base/tests/', import.meta.url));
  const reconnus = fs.readdirSync(tests).filter((f) => f.endsWith('.sql') && rejoueTout(path.join(tests, f)));
  assert.deepEqual(reconnus, ['51_espace_id_partout.sql', '56_rejeu_robot_courrier.sql']);
});

describe('base jetable : rien ne reste', { skip: SANS_POSTGRES, timeout: 120000 }, () => {
  for (const [mode, nom, code] of [['fin', 'BJ1 fin normale', 0], ['exit', 'BJ2 process.exit', 3], ['erreur', 'BJ3 erreur non rattrapée', 1], ['trop-bavard', 'BJ9 sortie trop grosse d\'un programme : l\'essai continue', 0], ['enfant-tue', 'BJ8 essai synchrone : un programme tué par SIGTERM l\'interrompt', 143]]) {
    test(nom, async () => {
      const e = lancer(mode);
      const dossier = await e.pret;
      assert.equal((await e.fin).code, code);
      rienNeReste(dossier);
    });
  }

  for (const [signal, code] of [['SIGTERM', 143], ['SIGINT', 130], ['SIGHUP', 129]]) {
    test(`BJ4 ${signal}`, async () => {
      const e = lancer('attendre');
      const dossier = await e.pret;
      assert.equal(serveurs(dossier).length, 1, 'le serveur tourne');
      e.enfant.kill(signal);
      assert.equal((await e.fin).code, code);
      rienNeReste(dossier);
    });
  }

  test('BJ5 SIGKILL, puis un nouveau passage : les restes sont rangés ; un essai vivant n\'est pas touché', async () => {
    const vivant = lancer('attendre');
    const mort = lancer('attendre');
    const [dossierVivant, dossierMort] = [await vivant.pret, await mort.pret];
    mort.enfant.kill('SIGKILL');
    await mort.fin;
    assert.equal(serveurs(dossierMort).length, 1, 'après SIGKILL le serveur est resté');

    const suivant = lancer('fin');
    const dossierSuivant = await suivant.pret;
    assert.equal((await suivant.fin).code, 0);
    rienNeReste(dossierMort);
    rienNeReste(dossierSuivant);
    assert.equal(serveurs(dossierVivant).length, 1, 'l\'essai vivant garde son serveur');

    vivant.enfant.kill('SIGTERM');
    await vivant.fin;
    rienNeReste(dossierVivant);
  });
});

describe('base jetable : ce que le balayage ne touche pas', () => {
  // Un pid qui n'existe plus.
  const pidMort = () => spawnSync(process.execPath, ['-e', '']).pid;
  const dossierMarque = (t, plus = {}) => {
    const d = fs.mkdtempSync(path.join(os.tmpdir(), 'bj-'));
    t.after(() => fs.rmSync(d, { recursive: true, force: true }));
    if (plus !== null) fs.writeFileSync(path.join(d, baseJetable.MARQUEUR), JSON.stringify({ marque: baseJetable.MARQUE, dossier: path.basename(d), pid: pidMort(), debut: 0, ...plus }));
    return d;
  };

  test('BJ6 sans marqueur, marqueur d\'un autre dossier, propriétaire vivant, lien symbolique', (t) => {
    const sans = dossierMarque(t, null);
    const autre = dossierMarque(t, { dossier: 'bj-ailleurs' });
    const vivant = dossierMarque(t, { pid: process.pid, debut: null });
    const cible = dossierMarque(t, null);
    const lien = path.join(os.tmpdir(), `bj-lien-${process.pid}`);
    fs.writeFileSync(path.join(cible, baseJetable.MARQUEUR), JSON.stringify({ marque: baseJetable.MARQUE, dossier: path.basename(lien), pid: pidMort(), debut: 0 }));
    fs.symlinkSync(cible, lien);
    t.after(() => fs.rmSync(lien, { force: true }));
    baseJetable.balayer(BIN);
    for (const d of [sans, autre, vivant, cible, lien]) assert.equal(fs.existsSync(d), true, d);
  });

  test('BJ7 propriétaire mort ou pid réutilisé : rangé, sans signaler un processus qui n\'est pas le serveur du dossier', (t) => {
    const mort = dossierMarque(t);
    const reutilise = dossierMarque(t, { pid: process.pid });   // notre pid, mais une heure de début d'il y a longtemps
    const temoin = spawn(process.execPath, ['-e', 'setTimeout(() => {}, 60000)'], { stdio: 'ignore' });
    t.after(() => temoin.kill());
    fs.mkdirSync(path.join(mort, 'd'));
    fs.writeFileSync(path.join(mort, 'd', 'postmaster.pid'), `${temoin.pid}\n`);
    baseJetable.balayer(BIN);
    assert.equal(fs.existsSync(mort), false);
    assert.equal(fs.existsSync(reutilise), false);
    assert.doesNotThrow(() => process.kill(temoin.pid, 0));
    assert.equal(temoin.exitCode, null);
  });
});
