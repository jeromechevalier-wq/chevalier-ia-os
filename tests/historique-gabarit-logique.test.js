// H1 (17/12/2026) : la logique PURE du gabarit « Historique » commun (js/os/historique-gabarit-logique.js). Aucun mot d'un module, aucun réseau, aucune horloge. Données inventées.
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  jourDe, heureDe, titreJour, grouperParJour, cleTexte, choixVides, nbCasesCochees, filtreActif, filtrerEntrees, fusionnerPages, texteCompteur, texteToutCharge,
  pastillesActives, retirerCase, casVide, plageValide,
} from '../js/os/historique-gabarit-logique.js';

const e = (id, quand, sur = {}) => ({ id, quand, ...sur });

describe('H1-2 jour et heure, sans fuseau', () => {
  test('H1-2 « Jeudi 17 décembre 2026 » ; le jour vient de la partie date (jamais de toISOString)', () => {
    assert.equal(titreJour('2026-12-17'), 'Jeudi 17 décembre 2026');
    assert.equal(titreJour('2026-01-01'), 'Jeudi 1 janvier 2026');
    assert.equal(titreJour('2026-08-02'), 'Dimanche 2 août 2026');
    assert.equal(titreJour(''), '');
    assert.equal(jourDe('2026-12-17 23:59'), '2026-12-17');
    assert.equal(heureDe('2026-12-17 16:05'), '16:05');
    assert.equal(heureDe('2026-12-17T08:30:00'), '08:30');
    assert.equal(heureDe(null), '');
  });
  test('H1-2 grouper par jour garde l\'ordre (du plus récent au plus ancien)', () => {
    const g = grouperParJour([e('a', '2026-12-17 16:05'), e('b', '2026-12-17 09:00'), e('c', '2026-12-16 18:00')]);
    assert.deepEqual(g.map((x) => [x.jour, x.titre, x.entrees.map((y) => y.id)]), [['2026-12-17', 'Jeudi 17 décembre 2026', ['a', 'b']], ['2026-12-16', 'Mercredi 16 décembre 2026', ['c']]]);
    assert.deepEqual(grouperParJour([]), []);
  });
});

describe('H1-12 / H1-13 recherche et cases', () => {
  const entrees = [e('a', '2026-12-17 10:00', { s: 'Société A', t: 'x' }), e('b', '2026-12-17 09:00', { s: 'Société B', t: 'y' }), e('c', '2026-12-17 08:00', { s: 'Société Â', t: 'y' })];
  const filtres = [{ cle: 't', garde: (x, c) => c.includes(x.t), options: () => [{ valeur: 'x', libelle: 'Type X' }, { valeur: 'y', libelle: 'Type Y' }] }, { cle: 's', garde: (x, c) => c.includes(x.s) }];
  const lire = { texteRecherche: (x) => x.s, filtres };
  test('H1-12 la recherche ignore la casse et les accents', () => {
    assert.deepEqual(filtrerEntrees(entrees, { recherche: 'societe a' }, lire).map((x) => x.id), ['a', 'c']);
    assert.equal(cleTexte('  Société   Â '), 'societe a');
  });
  test('H1-13 « ou » dans un filtre, « et » entre filtres ; rien de coché = tout', () => {
    assert.deepEqual(filtrerEntrees(entrees, { choix: { t: ['x', 'y'], s: [] } }, lire).map((x) => x.id), ['a', 'b', 'c']);
    assert.deepEqual(filtrerEntrees(entrees, { choix: { t: ['y'], s: ['Société B'] } }, lire).map((x) => x.id), ['b']);
    assert.deepEqual(filtrerEntrees(entrees, { choix: choixVides(filtres) }, lire).length, 3);
    assert.deepEqual(choixVides(filtres), { t: [], s: [] });
  });
  test('H1-13 nombre de cases, filtre actif, pastilles et croix', () => {
    const choix = { t: ['y'], s: ['Société B'] };
    assert.equal(nbCasesCochees(choix), 2);
    assert.equal(filtreActif({ recherche: ' ', choix: { t: [] } }), false);
    assert.equal(filtreActif({ recherche: 'a', choix: {} }), true);
    assert.deepEqual(pastillesActives(filtres, choix, entrees), [{ cle: 't', valeur: 'y', libelle: 'Type Y' }, { cle: 's', valeur: 'Société B', libelle: 'Société B' }]);
    assert.deepEqual(retirerCase(choix, 't', 'y'), { t: [], s: ['Société B'] });
  });
});

describe('H1-11 pages et textes du compteur', () => {
  test('H1-11 les pages réunies sans doublon, dans l\'ordre', () => {
    assert.deepEqual(fusionnerPages([e('a'), e('b')], [e('b'), e('c')]).map((x) => x.id), ['a', 'b', 'c']);
    assert.deepEqual(fusionnerPages([], [e('a'), e('a')]).map((x) => x.id), ['a']);
  });
  test('H1-12 compteur : « 8 changements », « 1 changement », « 0 changement », « 4 changements sur 9 chargés »', () => {
    assert.equal(texteCompteur(8, 8), '8 changements');
    assert.equal(texteCompteur(1, 1), '1 changement');
    assert.equal(texteCompteur(0, 0), '0 changement');
    assert.equal(texteCompteur(4, 9, true), '4 changements sur 9 chargés');
    assert.equal(texteCompteur(1, 1, true), '1 changement sur 1 chargé');
    assert.equal(texteToutCharge(150), 'Tout est chargé pour cette période (150 changements).');
    assert.equal(texteToutCharge(1), 'Tout est chargé pour cette période (1 changement).');
  });
});

describe('H1-14 / H1-16 cas vides, H1-10 période personnalisée', () => {
  test('H1-14 le bon cas vide', () => {
    assert.equal(casVide({ filtre: false, periode: 'aujourdhui' }), 'aujourdhui');
    assert.equal(casVide({ filtre: false, periode: 'semaine' }), 'periode');
    assert.equal(casVide({ filtre: true, periode: 'aujourdhui' }), 'filtre');
  });
  test('H1-10 / H2-22 une période personnalisée : vraies dates, Du ≤ Au, 92 jours au plus', () => {
    assert.equal(plageValide('2026-12-01', '2026-12-17'), true);
    assert.equal(plageValide('2026-12-17', '2026-12-01'), false);
    assert.equal(plageValide('2026-02-31', '2026-03-01'), false);
    assert.equal(plageValide('2026-09-16', '2026-12-17'), true, '92 jours d’écart : permis');
    assert.equal(plageValide('2026-09-15', '2026-12-17'), false, '93 jours d’écart : refusé');
    assert.equal(plageValide('2025-12-18', '2026-12-17'), false, 'un an : refusé');
    assert.equal(plageValide('', '2026-12-17'), false);
  });
});

describe('H1-21 ordinateur seulement, aucun mot d\'un module dans le gabarit', () => {
  const css = readFileSync(new URL('../css/historique-gabarit.css', import.meta.url), 'utf8');
  const js = readFileSync(new URL('../js/os/historique-gabarit.js', import.meta.url), 'utf8') + readFileSync(new URL('../js/os/historique-gabarit-logique.js', import.meta.url), 'utf8');
  test('H1-21 aucune règle pour le téléphone, aucune couleur en dur', () => {
    assert.ok(!/@media/.test(css));
    assert.ok(!/#[0-9a-f]{3,8}\b|rgb\(|hsl\(/i.test(css));
  });
  test('H1-21 le gabarit ne connaît aucun module (ni trésorerie, ni facture, ni société)', () => {
    assert.ok(!/tresorerie|facture|soci[ée]t[ée]/i.test(js));
  });
  test('H1 / H2 / H5 (22/12/2026) le gabarit commun ne dessine plus aucun bouton « Défaire » ni colonne d\'action ; un changement déjà défait reste barré « défait » ; 29/12 : au plus l\'action que le module donne (« Remettre »)', () => {
    const code = js.split('\n').filter((l) => !/^\s*(\/\/|\*|\/\*)/.test(l)).join('\n');
    assert.doesNotMatch(code, /defaire|Défaire|undo-2|Remettre|defaisable/);
    // 29/12/2026 (validé) : une action FACULTATIVE au bout de la ligne ; sans elle (défaut), aucun bouton ; toujours quatre colonnes.
    assert.match(code, /action = \(\) => null/);
    assert.match(code, /colonnes: Object\.freeze\(\['Quand', 'Qui', 'Sur quoi', 'Ce qui s’est passé'\]\)/);
    assert.match(code, /defait: 'défait'/);
  });
});
