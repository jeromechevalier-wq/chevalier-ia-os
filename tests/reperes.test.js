// Repères de temps du chargement (js/os/reperes.js, solution 1 de docs/etude-lenteur-affichage.md, 07/12/2026). Sans navigateur ni réseau : un faux `performance`.
import { test, describe, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { RACINE, sansCommentaires } from '../scripts/prechargement.js';
import { repere, resume, ecrireResume, oublierResume, PREFIXE, REPERES } from '../js/os/reperes.js';

const lire = (f) => readFileSync(join(RACINE, f), 'utf8');
function fauxPerf(temps = {}) {
  const marques = [];
  return { marques, mark: (nom) => marques.push({ name: nom, startTime: temps[nom.slice(PREFIXE.length)] ?? 0 }), getEntriesByName: (nom) => marques.filter((m) => m.name === nom) };
}

describe('Repères du chargement', () => {
  beforeEach(() => oublierResume());

  test('R1 un repère n\'est posé qu\'une fois par page ; sans performance.mark, rien et aucune erreur', () => {
    const perf = fauxPerf();
    assert.equal(repere('noyau', perf), true);
    assert.equal(repere('noyau', perf), false);
    assert.equal(perf.marques.length, 1);
    assert.equal(perf.marques[0].name, 'chevalier:noyau');
    assert.equal(repere('noyau', {}), false);
    assert.equal(repere('noyau', null), false);
    assert.equal(repere('noyau', { mark: () => { throw new Error('x'); }, getEntriesByName: () => [] }), false);
  });

  test('R2 le résumé tient en une ligne : étapes dans l\'ordre d\'arrivée, durées depuis l\'ouverture et écart avec l\'étape d\'avant, « — » pour un repère absent', () => {
    const perf = fauxPerf({ noyau: 812.4, connexion: 1450.2, modules: 2100, ecran: 2200 });
    for (const [n] of REPERES.filter(([n]) => n !== 'lecture')) repere(n, perf);
    const ligne = resume(perf);
    assert.equal(ligne, 'chargement : noyau 812 ms · connexion 1450 ms (+638) · modules 2100 ms (+650) · écran affiché 2200 ms (+100) · première lecture —');
    const tard = fauxPerf({ noyau: 10, connexion: 20, modules: 30, ecran: 40, lecture: 55 });
    for (const [n] of REPERES) repere(n, tard);
    assert.equal(resume(tard), 'chargement : noyau 10 ms · connexion 20 ms (+10) · modules 30 ms (+10) · écran affiché 40 ms (+10) · première lecture 55 ms (+15)');
    assert.ok(!ligne.includes('\n'));
    assert.equal(resume({}), 'chargement : noyau — · connexion — · modules — · première lecture — · écran affiché —');
  });

  test('R3 le résumé ne contient aucune donnée personnelle : seulement des noms d\'étapes, des nombres et des séparateurs', () => {
    const perf = fauxPerf({ noyau: 1, connexion: 2, modules: 3, lecture: 4, ecran: 5 });
    for (const [n] of REPERES) repere(n, perf);
    const sans = resume(perf).replace(/chargement : |noyau|connexion|modules|première lecture|écran affiché|ms|[\d\s·()+—]/g, '');
    assert.equal(sans, '', `reste : « ${sans} »`);
  });

  test('R4 le résumé s\'écrit une seule fois par page, et tant qu\'un repère manque il le dit par « — »', () => {
    const perf = fauxPerf();
    for (const [n] of REPERES.filter(([n]) => n !== 'lecture')) repere(n, perf);
    assert.ok(resume(perf).includes('première lecture —'));
    const lignes = [];
    assert.equal(ecrireResume(perf, (t) => lignes.push(t)), true);
    assert.equal(ecrireResume(perf, (t) => lignes.push(t)), false);
    assert.equal(lignes.length, 1);
    assert.match(sansCommentaires(lire('js/os/reperes.js')), /nom === 'ecran' \|\| nom === 'lecture'/, 'le résumé part quand l\'écran ET la première lecture sont là, quel que soit l\'ordre');
  });

  test('R5 les cinq repères sont posés aux bons endroits, chez Jérôme (js/main.js) et chez un client (js/os/espace-modules.js)', () => {
    assert.match(lire('js/main.js'), /^repere\('noyau'\)/m);
    assert.match(lire('js/main.js'), /async function ouvrirSession\(compte\) \{\n  repere\('connexion'\)/);
    assert.match(lire('js/os/espace-modules.js'), /repere\('connexion'\)/);
    assert.match(lire('js/os/montage.js'), /repere\('modules'\)/);
    assert.match(lire('js/modules/crm/donnees.js'), /repere\('lecture'\)/);
    assert.match(lire('js/os/ecrans-differes.js'), /ecranAffiche\(\)/);
  });
});
