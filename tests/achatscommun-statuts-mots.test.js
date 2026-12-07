// A15 critère 6 (07/12/2026) : les anciens mots ne s'affichent plus nulle part hors « Prix et hausses » (écran gardé tel quel). Recherche dans les sources : seuls les commentaires en parlent encore.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync, statSync } from 'node:fs';

const racine = new URL('..', import.meta.url).pathname;
const fichiers = (d) => readdirSync(`${racine}${d}`).flatMap((n) => (statSync(`${racine}${d}/${n}`).isDirectory() ? fichiers(`${d}/${n}`) : n.endsWith('.js') ? [`${d}/${n}`] : []));
const PRIX_ET_HAUSSES = ['hausses-logique', 'onglet-prix', 'vues-hausses', 'etat-hausses', 'csv', 'mots-hausses'].map((n) => `js/modules/tableauachats/${n}.js`);
const sansCommentaires = (s) => s.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:\\'"`])\/\/.*$/gm, '$1');

test('6 aucun « En discussion » ni « Négociation terminée » affiché hors « Prix et hausses » (js/ et functions/src)', () => {
  const restes = [...fichiers('js'), ...fichiers('functions/src')].filter((f) => !PRIX_ET_HAUSSES.includes(f))
    .flatMap((f) => sansCommentaires(readFileSync(`${racine}${f}`, 'utf8')).split('\n').filter((l) => /[Ee]n discussion|Négociation terminée/.test(l)).map((l) => `${f} : ${l.trim().slice(0, 120)}`));
  assert.deepEqual(restes, []);
});
