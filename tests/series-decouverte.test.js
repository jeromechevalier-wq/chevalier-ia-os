// La découverte des fichiers de test (series.js) : un fichier neuf est joué sans liste à modifier, et rien de ce qui demande le navigateur ou un autre émulateur ne glisse dans la mauvaise série.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { SERIES, fichiersDeSerie, fichiersDuDossier, lireAnciens, serieDuNom } from './series.js';

const lire = (f) => readFileSync(new URL(f, import.meta.url), 'utf8');
const disque = fichiersDuDossier();
const anciens = lireAnciens();
const toutes = () => Object.fromEntries(SERIES.map((s) => [s, fichiersDeSerie(s)]));

test('SD-1 un fichier neuf est joué sans modifier de liste : logique par défaut, sinon la série écrite dans son nom', () => {
  const avec = (f) => SERIES.filter((s) => fichiersDeSerie(s, { disque: [...disque, f], anciens }).includes(f));
  assert.deepEqual(avec('zz-neuf.test.js'), ['logique']);
  for (const s of SERIES) assert.deepEqual(avec(`zz-neuf.${s}.test.js`), [s], s);
  assert.throws(() => avec('zz-neuf.fonction.test.js'), /inconnue/, 'une faute de frappe dans le nom doit arrêter les tests');
});

test('SD-2 le navigateur, les aides et les sous-dossiers ne sont jamais pris', () => {
  assert.ok(readdirSync(new URL('./e2e/', import.meta.url)).some((f) => f.endsWith('.spec.js')), 'parcours navigateur introuvables');
  for (const [serie, fichiers] of Object.entries(toutes())) {
    for (const f of fichiers) {
      assert.match(f, /^[^/_][^/]*\.test\.js$/, `${serie} : ${f}`);
      assert.doesNotMatch(lire(`./${f}`), /^import [^\n]*from '@playwright\/test'/m, `${f} est un parcours navigateur : à ranger dans e2e/ en .spec.js`);
    }
  }
});

test('SD-3 les tests des autres émulateurs restent hors de la série logique, et le test mis de côté n\'est joué nulle part', () => {
  const series = toutes();
  for (const [s, f] of [['storage', 'regles-storage'], ['outil-client', 'outil-client'], ['automatisations', 'automatisations-synchro'], ['porte', 'porte-firestore'], ['regles', 'regles']]) {
    assert.ok(series[s].includes(`${f}.test.js`), `${f} absent de ${s}`);
    assert.ok(!series.logique.includes(`${f}.test.js`), `${f} ne doit pas être dans logique`);
  }
  for (const f of anciens.jamais) for (const s of SERIES) assert.ok(!series[s].includes(f), `${f} dans ${s}`);
});

test('SD-4 series.json reste exact : chaque fichier cité existe et n\'est rangé qu\'une fois', () => {
  const { logiqueAussi, jamais, ...listes } = anciens;
  const cites = [...Object.values(listes).flat(), ...jamais];
  for (const f of cites) assert.ok(existsSync(new URL(`./${f}`, import.meta.url)), f);
  assert.equal(new Set(cites).size, cites.length, 'fichier cité deux fois');
  for (const f of logiqueAussi) assert.ok(cites.includes(f), `${f} : joué dans logique sans rien avoir à y faire`);
  assert.throws(() => fichiersDeSerie('logique', { disque: disque.filter((f) => f !== cites[0]), anciens }), /absent de tests/, 'un fichier disparu doit se voir');
});

test('SD-5 chaque script test:<série> de package.json joue sa série', () => {
  const { scripts } = JSON.parse(lire('./package.json'));
  for (const s of SERIES) assert.match(scripts[`test:${s}`], new RegExp(`node lancer-serie\\.js ${s}( --test-concurrency=1)?("|$)`), s);
  for (const s of ['regles', 'porte', 'storage', 'automatisations', 'outil-client']) assert.ok(scripts[`test:${s}`].includes('--test-concurrency=1'), `${s} : un fichier à la fois`);
  assert.ok(serieDuNom('series-decouverte.test.js') === null);
});
