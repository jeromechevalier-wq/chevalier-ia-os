// Devis 0.2.0, PR 7a (28/11/2026) : correspondance des types d'articles entre les CODES de la base (migration 018) et les types du Devis 0.1.0
// (js/modules/devisbase/types-base.js, seul endroit qui connaît les deux vocabulaires). Critère A7. Données INVENTÉES.
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { TYPES_BASE, CODES_TYPES, versBase, depuisBase, libelleTypeBase, TYPE_COMPOSE } from '../js/modules/devisbase/types-base.js';
import { TYPES_ARTICLE, libelleType } from '../js/modules/devis/articles.js';
import { libelleType as libelleEcran, OPTIONS_TYPE_FAMILLE } from '../js/modules/devisbase/logique.js';
import { CODES_TYPES_MCP } from '../functions/src/mcp/outils/devis-base.js';

const lire = (chemin) => readFileSync(new URL(`../${chemin}`, import.meta.url), 'utf8');

describe('A7 correspondance des types (types-base.js)', () => {
  test('A7.1 les 7 types : aller-retour exact, dans les deux sens ; les anciens types sont ceux du Devis 0.1.0 (TYPES_ARTICLE), un pour un', () => {
    assert.deepEqual(CODES_TYPES, ['type01', 'type02', 'compose', 'type03', 'type04', 'type05', 'texte']);
    assert.deepEqual(TYPES_BASE.map((t) => t.ancien).sort(), TYPES_ARTICLE.map((t) => t.id).sort());
    for (const t of TYPES_BASE) {
      assert.equal(versBase(t.ancien), t.code);
      assert.equal(depuisBase(t.code), t.ancien);
      assert.equal(depuisBase(versBase(t.ancien)), t.ancien);
      assert.equal(versBase(depuisBase(t.code)), t.code);
    }
    assert.equal(versBase('fourniture'), 'type01');
    assert.equal(versBase('ouvrage'), TYPE_COMPOSE);
  });
  test('A7.2 code inconnu → null (dans les deux sens), y compris un code donné du mauvais côté', () => {
    for (const x of ['magie', '', null, undefined, 'Type01', 'TYPE01']) { assert.equal(versBase(x), null, String(x)); assert.equal(depuisBase(x), null, String(x)); }
    assert.equal(depuisBase('fourniture'), null, 'un ancien type n\'est pas un code');
    assert.equal(versBase('type01'), null, 'un code n\'est pas un ancien type');
    assert.equal(libelleTypeBase('fourniture'), '');
  });
  test('A7.3 libelleTypeBase sans réglage = les mots d\'aujourd\'hui (ceux de libelleType du Devis 0.1.0), le composé suit le mot du métier', () => {
    for (const t of TYPES_BASE) assert.equal(libelleTypeBase(t.code), libelleType(t.ancien), t.code);
    assert.deepEqual(CODES_TYPES.map((c) => libelleTypeBase(c)), ['Fourniture', 'Main d’œuvre', 'Ouvrage', 'Sous-traitance', 'Matériel', 'Divers', 'Texte']);
    for (const mot of ['prestation', 'forfait']) {
      assert.equal(libelleTypeBase(TYPE_COMPOSE, { motOuvrage: mot }), libelleType('ouvrage', { motOuvrage: mot }), mot);
    }
    assert.equal(libelleTypeBase(TYPE_COMPOSE, { motOuvrage: 'lot' }), 'Lot');
  });
  test('A7.4 libellé réglé (reglages.libellesTypes) quand il existe et n\'est pas vide ; sinon le mot par défaut', () => {
    assert.equal(libelleTypeBase('type01', { libellesTypes: { type01: '  Matière  ' } }), 'Matière');
    assert.equal(libelleTypeBase('type01', { libellesTypes: { type01: '   ' } }), 'Fourniture');
    assert.equal(libelleTypeBase('type02', { libellesTypes: { type01: 'Matière' } }), 'Main d’œuvre');
    assert.equal(libelleTypeBase(TYPE_COMPOSE, { libellesTypes: { compose: 'Ensemble' }, motOuvrage: 'prestation' }), 'Ensemble');
    assert.equal(libelleTypeBase('type01', { libellesTypes: { type01: 42 } }), 'Fourniture', 'une valeur qui n\'est pas un texte est ignorée');
  });
  test('A7.5 l\'écran du 0.2.0 affiche les mêmes mots et le même ordre qu\'avant (« Texte » avant « Divers ») ; un code inconnu reste affiché tel quel', () => {
    assert.deepEqual(OPTIONS_TYPE_FAMILLE.map((o) => [o.valeur, o.libelle]), [
      ['type01', 'Fourniture'], ['type02', 'Main d’œuvre'], ['compose', 'Ouvrage'], ['type03', 'Sous-traitance'], ['type04', 'Matériel'], ['texte', 'Texte'], ['type05', 'Divers'],
      ['', 'Aucun (non classé)'],
    ]);
    assert.equal(libelleEcran('type04'), 'Matériel');
    assert.equal(libelleEcran('bizarre'), 'bizarre');
  });
  test('A7.6 la liste des codes recopiée dans l\'outil MCP (qui n\'importe pas partage/) est la même ; types-base.js n\'importe que ouvrages.js du Devis 0.1.0', () => {
    assert.deepEqual([...CODES_TYPES_MCP], [...CODES_TYPES]);
    assert.deepEqual([...lire('js/modules/devisbase/types-base.js').matchAll(/^import .* from '([^']+)'/gm)].map((m) => m[1]), ['../devis/ouvrages.js']);
    assert.match(lire('scripts/preparer-fonctions.js'), /writeFileSync\(join\(destination, 'types-base\.js'\)/);
    // Pas vers la plateforme clients (functions/src/base/ n'y existe pas).
    assert.doesNotMatch(lire('scripts/preparer-fonctions.js').split('const destinationServeur')[1], /types-base/);
  });
});
