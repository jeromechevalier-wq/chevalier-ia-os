// Courrier, PR « Examiner » (04/12/2026), critère EX.7 : contrôles statiques du geste « Voir la facture → » (sans serveur ni navigateur).
// (a) A.8 : l'écran d'une facture ne sait pas d'où elle vient (aucun mot « courrier » dans le code, commentaires retirés, de js/modules/achatsfactures/) ;
// (b) la route rendue par la porte d'Achats est une route que Courrier accepte et qu'Achats sait afficher.
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { join } from 'node:path';
import { routeInterne, lienDeRangement } from '../js/modules/courrier/logique.js';

const RACINE = fileURLToPath(new URL('..', import.meta.url));
const lire = (relatif) => readFileSync(join(RACINE, relatif), 'utf8');
const sansComm = (t) => t.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '').replace(/\s\/\/ .*$/gm, '');
const UUID = '3f2b8c1e-9d4a-4e6b-8a7c-1b2d3e4f5a6b';

describe('EX.7 le lien « Voir la facture → »', () => {
  test('EX.7a le code des fichiers de js/modules/achatsfactures/ (commentaires retirés) ne cite jamais Courrier', () => {
    const dossier = 'js/modules/achatsfactures';
    const fichiers = readdirSync(join(RACINE, dossier)).filter((f) => f.endsWith('.js'));
    assert.ok(fichiers.length > 10, 'le dossier du module Factures est lu');
    const trouves = fichiers.filter((f) => /courrier/i.test(sansComm(lire(`${dossier}/${f}`))) || /courriel:courrier/i.test(sansComm(lire(`${dossier}/${f}`))));
    assert.deepEqual(trouves, [], 'A.8 : « Voir dans Courrier » depuis une facture n\'existe pas en V1');
  });

  test('EX.7b la route rendue par la porte d\'Achats est acceptée par Courrier et affichée par Achats', () => {
    const porte = lire('functions/src/base/achats-pont-courrier.js');
    assert.match(porte, /`achatsfactures\/examiner\/\$\{[^}]+\}`/, 'la porte construit achatsfactures/examiner/<id de la fiche>');
    assert.match(lire('js/modules/achatsfactures/index.js'), /segs\[0\] === 'examiner' && !!segs\[1\]/, 'Achats sait afficher examiner/<id>');
    const route = `achatsfactures/examiner/${UUID}`;
    assert.equal(routeInterne(route), route);
    assert.equal(routeInterne(`#/${route}`), route, 'avec ou sans le # du routeur');
    assert.deepEqual(lienDeRangement('Voir la facture →', route), { libelle: 'Voir la facture', route, href: `#/${route}` });
  });

  test('EX.7b un lien vide ou hors application ne donne jamais de lien (BL, adresse externe)', () => {
    assert.equal(lienDeRangement(null, null), null);
    assert.equal(lienDeRangement('Voir la facture →', null), null);
    assert.equal(lienDeRangement('Voir la facture →', 'https://exemple-hors-application.test/facture'), null);
    assert.equal(lienDeRangement(null, `achatsfactures/examiner/${UUID}`), null, 'jamais de lien sans libellé');
  });
});
