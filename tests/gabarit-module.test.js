// Le gabarit reste vivant (gabarit 2E) : « le témoin = le résultat du générateur » (G1 à G4), le générateur n'écrit rien sans --oui (C2.8), la fiche dit vrai (C2.10).
// Tout se joue dans des dossiers temporaires : rien n'est écrit dans le dépôt. Aucune dépendance, aucune base.
import { describe, test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { pathToFileURL } from 'node:url';
import * as G from '../scripts/nouveau-module.mjs';

const RACINE = G.RACINE;
/** Les façons dont le code nomme le MODULE témoin (le mot « témoin » a d'autres sens ailleurs : un nœud témoin, une phrase témoin…). */
const NOMME_LE_TEMOIN = /modules\/temoin|temoin-base|outils\/temoin|['"]temoin['"]|['"`]temoin\/|temoin_|OUTILS_TEMOIN|serviceTemoinPorte|creerServiceTemoin|Fiches témoin/;
const ESSAI = Object.freeze({ id: 'essaigabarit', libelle: 'Essai gabarit' });
const lire = (f, racine = RACINE) => readFileSync(join(racine, f), 'utf8');
const dossiers = [];
const temporaire = () => { const d = mkdtempSync(join(tmpdir(), 'gabarit-')); dossiers.push(d); return d; };
after(() => { for (const d of dossiers) rmSync(d, { recursive: true, force: true }); });

let PROPRES; let COMMUNS;
before(() => { PROPRES = G.fichiersPropres(RACINE, 'temoin'); COMMUNS = G.fichiersCommuns(RACINE).filter((f) => !f.includes('temoin')); });

const poser = (racine, f, contenu) => { mkdirSync(dirname(join(racine, f)), { recursive: true }); writeFileSync(join(racine, f), contenu); };
/** Le texte d'un fichier commun, ses zones vidées (les repères restent). */
function vide(texte) {
  const lignes = texte.split('\n');
  for (const { debut, fin } of [...G.zonesDe(texte)].reverse()) lignes.splice(debut + 1, fin - debut - 1);
  return lignes.join('\n');
}
/** Une copie de ce qu'il faut pour créer un module et le faire tourner : l'écran en entier, les fichiers communs, les migrations. */
function projetDEssai() {
  const d = temporaire();
  const fichiers = G.listerFichiers(RACINE).filter((f) => /^(js|css|outils\/base\/migrations)\//.test(f) || /(^|\/)package\.json$/.test(f) || f === 'index.html' || f === 'scripts/prechargement.js');
  for (const f of new Set([...fichiers, ...COMMUNS, ...PROPRES])) { mkdirSync(dirname(join(d, f)), { recursive: true }); cpSync(join(RACINE, f), join(d, f)); }
  return d;
}
const empreintes = (racine) => Object.fromEntries(G.listerFichiers(racine).map((f) => [f, createHash('sha256').update(readFileSync(join(racine, f))).digest('hex')]));

describe('G1 et G2 : aller-retour des noms et des fichiers communs', () => {
  test('G1 témoin → « essaigabarit » → témoin : le résultat est le témoin du dépôt, octet pour octet ; G2 les lignes communes retirées reviennent exactement', () => {
    assert.ok(PROPRES.length >= 20, `le témoin a des fichiers (${PROPRES.length})`);
    assert.ok(COMMUNS.length >= 8, `des fichiers communs portent des repères (${COMMUNS.length})`);
    const aller = temporaire();
    for (const f of COMMUNS) poser(aller, f, lire(f));
    G.ecrire(G.preparer({ cible: aller, vers: ESSAI, essaiExact: true }), aller);
    // Retour : dans une copie des fichiers communs PRIVÉE des lignes du témoin.
    const retour = temporaire();
    for (const f of COMMUNS) poser(retour, f, vide(lire(f)));
    const plan = G.preparer({ source: aller, cible: retour, de: ESSAI, vers: G.TEMOIN, essaiExact: true });
    assert.deepEqual(plan.fichiers.map((f) => f.chemin).sort(), [...PROPRES].sort());
    for (const { chemin, contenu } of plan.fichiers) assert.equal(contenu, lire(chemin), `${chemin} : un remplacement de nom casse ou oublie quelque chose`);
    assert.deepEqual(plan.communs.map((f) => f.chemin).sort(), [...COMMUNS].sort());
    for (const { chemin, contenu } of plan.communs) assert.equal(contenu, lire(chemin), `${chemin} : les lignes reposées ne sont pas celles du dépôt`);
  });
  test('G2 hors des repères, plus aucune ligne de code ne nomme le témoin (une ligne ajoutée à la main serait oubliée par le générateur)', () => {
    const code = G.listerFichiers(RACINE).filter((f) => /^(js|functions\/src|tests)\/.*\.js$/.test(f) && !f.includes('temoin') && f !== 'js/os/prechargement-liste.js' && f !== 'tests/gabarit-module.test.js');
    const oublis = [];
    for (const f of code) {
      const lignes = (COMMUNS.includes(f) ? vide(lire(f)) : lire(f)).split('\n');
      lignes.forEach((l, i) => { if (!/^\s*(\/\/|\*|\/\*)/.test(l) && NOMME_LE_TEMOIN.test(l)) oublis.push(`${f}:${i + 1} ${l.trim().slice(0, 100)}`); });
    }
    assert.deepEqual(oublis, []);
  });
  test('G2 un repère mal fermé ou un verrou mal placé arrête tout', () => {
    assert.throws(() => G.zonesDe('// gabarit:debut a\nx'), /sans sa fin/);
    assert.throws(() => G.zonesDe('// gabarit:debut a\n// gabarit:ab\n'), /sans sa fin/);
    assert.throws(() => G.zonesDe('// gabarit:debut a\n// gabarit:a\n// gabarit:debut a\n// gabarit:a'), /deux fois/);
    assert.throws(() => G.sansVerrous('// gabarit:verrou-debut\nx'), /pas fermé/);
    assert.throws(() => G.sansVerrous('// gabarit:verrou-fin'), /mal placé/);
    assert.equal(G.sansVerrous('a\n  // gabarit:verrou-debut\n  b\n  // gabarit:verrou-sinon\n  // c // d\n  // gabarit:verrou-fin\ne'), 'a\n  c // d\ne');
    assert.equal(G.sansVerrous('-- gabarit:verrou-debut\nb\n-- gabarit:verrou-sinon\n-- -- c\n-- gabarit:verrou-fin'), '-- c');
  });
});

describe('G3 : un module neuf, sans rien d’oublié', () => {
  let d; let dit;
  before(async () => {
    d = projetDEssai();
    dit = [];
    assert.equal(await G.lancer([ESSAI.id, '--libelle', ESSAI.libelle, '--oui'], { racine: d, dire: (l) => dit.push(l) }), 0, dit.join('\n'));
  });
  const neufs = () => G.listerFichiers(d).filter((f) => f.includes(ESSAI.id));
  test('G3 chaque fichier du témoin a son jumeau, plus aucun « temoin » dedans, chaque fichier JavaScript passe `node --check`', () => {
    assert.equal(neufs().length, PROPRES.length - 1); // le retour arrière de la base s'appelle « <numéro>-revenir.sql »
    for (const f of neufs()) {
      assert.doesNotMatch(lire(f, d), /temoin|Temoin|TEMOIN|témoin|Témoin|gabarit:verrou|module d'exemple/, f);
      if (/\.(js|mjs)$/.test(f)) { const r = spawnSync(process.execPath, ['--check', join(d, f)], { encoding: 'utf8' }); assert.equal(r.status, 0, `${f} : ${r.stderr}`); }
    }
    for (const f of COMMUNS.filter((x) => x.endsWith('.js'))) assert.equal(spawnSync(process.execPath, ['--check', join(d, f)]).status, 0, f);
  });
  test('G3 le registre généré le déclare sans `gabarit`, réservé et sur réglage : il naît éteint ; le témoin reste un module d’exemple', async () => {
    const R = await import(pathToFileURL(join(d, 'js/os/registre.js')).href);
    const m = R.moduleDeclare(ESSAI.id);
    assert.deepEqual([m.nom, m.gabarit, m.seulJerome, m.surReglage], [ESSAI.libelle, undefined, true, true]);
    assert.equal(R.IDS_MODULES.includes(ESSAI.id), false);
    assert.equal(R.moduleDeclare('temoin').gabarit, true);
    assert.deepEqual(R.verifierActivation([ESSAI.id], { maison: true }).actifs, [ESSAI.id]);
  });
  test('G3 sa base est la prochaine migration (test et retour arrière avec elle), sa ligne « absent chez les clients » est écrite', () => {
    const n = String(G.prochainNumero(RACINE)).padStart(3, '0');
    for (const f of [`outils/base/migrations/${n}_${ESSAI.id}.sql`, `outils/base/tests/${n}_${ESSAI.id}.sql`, `outils/base/scripts/${n}-revenir.sql`]) assert.ok(existsSync(join(d, f)), f);
    assert.ok(!existsSync(join(d, `outils/base/gabarit/${ESSAI.id}.sql`)));
    assert.match(lire('.github/A-FAIRE.md', d), /Module « Essai gabarit »[^\n]*absent chez les clients/);
  });
  test('G3 les tests de logique du module neuf passent', () => {
    const env = { ...process.env };
    delete env.NODE_TEST_CONTEXT;
    const r = spawnSync(process.execPath, ['--test', join(d, `tests/${ESSAI.id}-logique.test.js`)], { encoding: 'utf8', env });
    assert.equal(r.status, 0, r.stdout.slice(-4000) + r.stderr);
    assert.match(r.stdout, /pass [1-9]/);
  });
  test('G3 un second passage est refusé (le module existe déjà)', async () => {
    const vus = [];
    assert.equal(await G.lancer([ESSAI.id, '--libelle', 'Autre nom', '--oui'], { racine: d, dire: (l) => vus.push(l) }), 1);
    assert.match(vus.join(' '), /existe déjà|déjà pris/);
  });
});

describe('G4 : le témoin ne montre que des briques', () => {
  test('G4 le test anti-copie n’a aucune exception dans js/modules/temoin/', () => {
    assert.ok(existsSync(join(RACINE, 'tests/pas-de-copie.test.js')));
    assert.doesNotMatch(lire('tests/pas-de-copie.test.js'), /modules\/temoin\//);
  });
});

describe('C2.8 rien n’est écrit sans --oui', () => {
  test('C2.8 sans option comme avec --essai : la liste est dite, aucun fichier ne change', async () => {
    const d = projetDEssai();
    const avant = empreintes(d);
    for (const options of [[], ['--essai']]) {
      const vus = [];
      assert.equal(await G.lancer([ESSAI.id, '--libelle', ESSAI.libelle, ...options], { racine: d, dire: (l) => vus.push(l) }), 0, vus.join('\n'));
      assert.match(vus[0], /^ESSAI : rien n'est écrit/);
      assert.match(vus.join('\n'), /js\/modules\/essaigabarit\/index\.js/);
      assert.deepEqual(empreintes(d), avant);
    }
  });
  test('C2.8 un nom refusé, une demande incomplète : rien d’écrit', async () => {
    const d = projetDEssai();
    const avant = empreintes(d);
    const cas = [['ab'], ['Essai'], ['essai-gabarit'], ['temoin'], ['nouveautemoin'], ['gabarit'], ['echeances'], ['visites'], ['crmsql'], ['essaigabarit', '--libelle', 'Un « nom »'], ['essaigabarit', '--libelle', 'Visites']];
    for (const [nom, ...reste] of cas) {
      const args = [nom, ...(reste.length ? reste : ['--libelle', 'Un nom neuf']), '--oui'];
      assert.equal(await G.lancer(args, { racine: d, dire: () => {} }), 1, args.join(' '));
    }
    for (const args of [[], ['a', 'b'], ['essaigabarit', '--oui', '--essai'], ['essaigabarit', '--force']]) assert.equal(await G.lancer(args, { racine: d, dire: () => {} }), 2, args.join(' '));
    assert.equal(await G.lancer(['essaigabarit', '--libelle', 'Essai', '--numero', '1', '--oui'], { racine: d, dire: () => {} }), 1);
    assert.deepEqual(empreintes(d), avant);
  });
});

describe('C2.10 la fiche « Créer un module » décrit le gabarit', () => {
  const fiche = lire('docs/creer-un-module.md');
  test('C2.10 le générateur est la première étape ; on ne copie plus « Veille » ; la règle restrictive d’un module sensible est dite', () => {
    const premiere = fiche.slice(fiche.indexOf('\n## '), fiche.indexOf('\n## ', fiche.indexOf('\n## ') + 4));
    assert.match(premiere, /node scripts\/nouveau-module\.mjs <nom> --libelle/);
    assert.doesNotMatch(fiche, /Veille|modules\/veille/);
    assert.match(fiche, /RESTRICTIVE[^\n]*01_structure\.sql/);
  });
  test('C2.10 chaque fichier nommé existe', () => {
    const cites = [...fiche.matchAll(/`((?:js|css|docs|tests|scripts|outils|functions|functions-plateforme)\/[\w./-]+\.(?:js|mjs|md|json|css|sql))(?::\d+)?`/g)].map((m) => m[1]);
    assert.ok(cites.length >= 20, `trop peu de fichiers cités (${cites.length})`);
    for (const f of cites) assert.ok(existsSync(join(RACINE, f)), `fichier cité introuvable : ${f}`);
  });
});
