// Boîte à outils, partie pure (js/os/formats-communs.js, 27/12/2026). C1.1 : aucun import, aucun accès à la page. C1.2 : chaque fonction rend la même chose
// que son MODÈLE d'origine, lu dans le code du module (jamais recopié ici) : mêmes entrées données aux deux, mêmes sorties (cas vide, cas faux, cas juste).
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import * as Formats from '../js/os/formats-communs.js';
import { dateFr as dateFrModele } from '../js/modules/visites/logique.js';
import { euros as eurosModele } from '../js/modules/achatsfactures/logique.js';

const lire = (chemin) => readFileSync(fileURLToPath(new URL(`../${chemin}`, import.meta.url)), 'utf8');
const sansCommentaires = (code) => code.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '');

/** Un morceau du code d'un module, pris par une expression régulière : le test échoue s'il a bougé (le modèle doit rester lisible). */
function extraire(chemin, motif) {
  const trouve = motif.exec(lire(chemin));
  assert.ok(trouve, `${chemin} : modèle introuvable (${motif}). Le modèle a changé : relis la brique et ce test.`);
  return trouve[1];
}
// Les deux modèles qui vivent dans des fichiers d'écran (impossibles à importer sans navigateur) : leur texte est lu puis évalué tel quel.
const messageRefusModele = new Function(`return ${extraire('js/modules/visites/donnees.js', /^export const messageRefus = (.+);$/m)};`)();
const UUID_MODELE = new Function(`return ${extraire('js/modules/visites/ecrans.js', /^const UUID = (\/.+\/i);$/m)};`)();

describe('C1.1 formats-communs.js est un fichier pur', () => {
  const source = lire('js/os/formats-communs.js');
  test('C1.1 aucun import (ni en tête, ni à la demande)', () => {
    assert.equal(source.split('\n').filter((l) => /^import/.test(l)).length, 0);
    assert.doesNotMatch(sansCommentaires(source), /\bimport\s*[({'"]|\brequire\s*\(/);
  });
  test('C1.1 aucun accès à la page ni au navigateur', () => {
    assert.doesNotMatch(sansCommentaires(source), /\b(document|window|navigator|localStorage|sessionStorage|globalThis)\b/);
  });
  test('C1.1 les cinq fonctions annoncées sont exportées', () => {
    for (const nom of ['dateFr', 'euros', 'estIdentifiant', 'sansCodeHttp', 'messageRefus']) assert.equal(typeof Formats[nom], 'function', nom);
  });
  test('C1.1 le fichier d’écran existe et n’importe que ui.js et formats-communs.js', () => {
    const imports = [...lire('js/os/outils-ecran.js').matchAll(/^import .* from '(.+)';$/gm)].map((m) => m[1]);
    assert.deepEqual(imports.sort(), ['./formats-communs.js', './ui.js']);
    assert.doesNotMatch(sansCommentaires(lire('js/os/outils-ecran.js')), /\bimport\s*\(/);
  });
});

describe('C1.2 chaque format rend la même chose que son modèle', () => {
  test('C1.2 dateFr : cas vide, cas faux, cas juste (modèle : visites/logique.js)', () => {
    const vides = [undefined, null, ''];
    const faux = ['27/12/2026', 'demain', '2026-1-5', '26-12-27', ' 2026-12-27'];
    const justes = ['2026-12-27', '2026-01-05', '2026-12-27T08:15:00.000Z', '2026-12-27 08:15', '1999-02-28'];
    for (const entree of [...vides, ...faux, ...justes]) assert.equal(Formats.dateFr(entree), dateFrModele(entree), `dateFr(${JSON.stringify(entree)})`);
    for (const entree of [...vides, ...faux]) assert.equal(Formats.dateFr(entree), '');
    assert.equal(Formats.dateFr('2026-12-27'), '27/12/2026');
    assert.equal(Formats.dateFr('2026-12-27T08:15:00.000Z'), '27/12/2026');
  });

  test('C1.2 euros : cas vide, cas juste (modèle : achatsfactures/logique.js)', () => {
    for (const entree of [undefined, null, 0, 100, 1234.5, 1234.567, -250, 0.1, 1000000]) assert.equal(Formats.euros(entree), eurosModele(entree), `euros(${entree})`);
    assert.equal(Formats.euros(null), '—');
    assert.equal(Formats.euros(undefined), '—');
    assert.equal(Formats.euros(1234.5), (1234.5).toLocaleString('fr-FR', { style: 'currency', currency: 'EUR' }));
    assert.match(Formats.euros(1234.5), /^1\s234,50\s€$/);
  });
  test('C1.2 euros : `vide` dit quoi écrire sans montant, et ne change rien quand il y en a un', () => {
    assert.equal(Formats.euros(null, { vide: '' }), '');
    assert.equal(Formats.euros(undefined, { vide: '–' }), '–');
    assert.equal(Formats.euros(null, {}), '—');
    assert.equal(Formats.euros(0, { vide: '' }), eurosModele(0), 'zéro est un montant');
    assert.equal(Formats.euros(100, { vide: '' }), eurosModele(100));
  });
  test('C1.2 euros : cas faux, un texte n’est pas un montant ; la brique le rend tel quel, comme le modèle', () => {
    assert.equal(Formats.euros('abc'), eurosModele('abc'));
    assert.equal(Formats.euros('12'), eurosModele('12'));
  });

  test('C1.2 estIdentifiant : cas vide, cas faux, cas juste (modèle : la formule UUID de visites/ecrans.js)', () => {
    const entrees = [undefined, null, '', 'liste', '123', '3f2b8c1e-5a4d-4e6f-9a7b-0c1d2e3f4a5b', '3F2B8C1E-5A4D-4E6F-9A7B-0C1D2E3F4A5B',
      '3f2b8c1e-5a4d-4e6f-9a7b-0c1d2e3f4a5', '3f2b8c1e5a4d4e6f9a7b0c1d2e3f4a5b', ' 3f2b8c1e-5a4d-4e6f-9a7b-0c1d2e3f4a5b', 'zf2b8c1e-5a4d-4e6f-9a7b-0c1d2e3f4a5b'];
    for (const entree of entrees) assert.equal(Formats.estIdentifiant(entree), UUID_MODELE.test(entree), `estIdentifiant(${JSON.stringify(entree)})`);
    assert.equal(Formats.estIdentifiant('3f2b8c1e-5a4d-4e6f-9a7b-0c1d2e3f4a5b'), true);
    assert.equal(Formats.estIdentifiant(''), false);
    assert.equal(Formats.estIdentifiant('liste'), false);
  });

  const refus = (message, details) => Object.assign(new Error(message), details === undefined ? {} : { details });
  const ERREURS = [
    ['rien', undefined], ['null', null], ['objet vide', {}],
    ['panne sans phrase du serveur', refus('internal')],
    ['réseau coupé', refus('Failed to fetch [503]')],
    ['refus du serveur', refus('Cette visite est déjà relue. [400]', { code: 'deja_relue' })],
    ['refus du serveur, espaces avant le code', refus('Adresse trop longue.   [422]', { code: 'adresse_longue' })],
    ['refus du serveur sans code HTTP', refus('Visite introuvable.', { code: 'visite_introuvable' })],
    ['refus du serveur, code HTTP au milieu', refus('Erreur [400] à la ligne 3', { code: 'ligne' })],
    ['code sans phrase', refus('', { code: 'muet' })],
    ['détails sans code', refus('Texte du serveur [400]', {})],
  ];
  test('C1.2 messageRefus : cas vide, cas faux, cas juste (modèle : visites/donnees.js)', () => {
    for (const [nom, e] of ERREURS) assert.equal(Formats.messageRefus(e), messageRefusModele(e), nom);
    assert.equal(Formats.messageRefus(ERREURS[5][1]), 'Cette visite est déjà relue.');
    assert.equal(Formats.messageRefus(undefined), 'La demande n’a pas abouti. Vérifie ta connexion et réessaie.');
    assert.equal(Formats.messageRefus(refus('internal')), Formats.REFUS_PAR_DEFAUT);
  });
  test('C1.2 messageRefus : `defaut` remplace la phrase quand le serveur n’a rien écrit, jamais la phrase du serveur', () => {
    assert.equal(Formats.messageRefus(refus('internal'), { defaut: 'La lecture a échoué.' }), 'La lecture a échoué.');
    assert.equal(Formats.messageRefus(null, { defaut: '' }), '');
    assert.equal(Formats.messageRefus(ERREURS[5][1], { defaut: 'La lecture a échoué.' }), 'Cette visite est déjà relue.');
  });
  test('C1.2 sansCodeHttp : retire le « [400] » final comme le modèle, et rien d’autre', () => {
    for (const message of ['Cette visite est déjà relue. [400]', 'Adresse trop longue.   [422]', 'Visite introuvable.', 'Erreur [400] à la ligne 3', '[500]', 'Texte [40]', 'Texte [4000]']) {
      assert.equal(Formats.sansCodeHttp(message), messageRefusModele(refus(message, { code: 'c' })), message);
    }
    assert.equal(Formats.sansCodeHttp('Cette visite est déjà relue. [400]'), 'Cette visite est déjà relue.');
    assert.equal(Formats.sansCodeHttp('[500]'), '');
    assert.equal(Formats.sansCodeHttp(''), '');
    assert.equal(Formats.sansCodeHttp(undefined), '');
    assert.equal(Formats.sansCodeHttp(null), '');
  });
});
