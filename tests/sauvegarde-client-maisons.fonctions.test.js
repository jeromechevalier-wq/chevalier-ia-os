// Sauvegarde du client : ses fonctions (compte de service réservé) ne sont déclarées, donc publiées, que dans les maisons préparées.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { MAISONS_PREPAREES, empreinteMaison, maisonPreparee } from '../functions/src/sauvegarde-client/maisons-preparees.js';
import { ligneMaison } from '../scripts/maison/sauvegarde-client-preparer.js';

const chemin = (c) => fileURLToPath(new URL(c, import.meta.url));
const manifeste = (projet, preparee = false) => JSON.parse(execFileSync(process.execPath,
  [...(preparee ? ['--import', new URL('./_maison-preparee-essai.js', import.meta.url).href] : []), chemin('./_manifeste-comptes.js'), chemin('../functions/src/index.js')],
  { env: { PATH: process.env.PATH, ...(projet ? { GCLOUD_PROJECT: projet } : {}) }, encoding: 'utf8' }));
const FONCTIONS = ['sauvegardeClientAccord', 'sauvegardeClientMensuelle', 'sauvegardeClientSuite'];

test('C2-48 maison non préparée : aucune des trois fonctions, aucune fonction n’exige le compte « sauvegarde-client »', () => {
  for (const projet of ['chevalier-ia-os', 'maison-essai', null]) {
    const m = manifeste(projet);
    assert.ok(Object.keys(m).length > 25, 'le manifeste est bien lu');
    for (const nom of FONCTIONS) assert.ok(!(nom in m), `${nom} déclarée (${projet})`);
    assert.ok(!JSON.stringify(m).includes('sauvegarde-client@'), `compte exigé (${projet})`);
  }
});

test('C2-49 maison préparée : les trois fonctions, sous le compte de la sauvegarde ; les autres fonctions ne changent pas', () => {
  const sans = manifeste('maison-essai');
  const avec = manifeste('maison-essai', true);
  for (const nom of FONCTIONS) {
    assert.equal(avec[nom], 'sauvegarde-client@maison-essai.iam.gserviceaccount.com', nom);
    delete avec[nom];
  }
  assert.deepEqual(avec, sans);
});

test('C2-50 la liste versionnée ne contient que des empreintes (jamais un nom de projet) ; le script donne la ligne à ajouter', () => {
  for (const e of MAISONS_PREPAREES) assert.match(e, /^[0-9a-f]{64}$/);
  assert.equal(maisonPreparee('maison-essai', [empreinteMaison('maison-essai')]), true);
  assert.equal(maisonPreparee('maison-autre', [empreinteMaison('maison-essai')]), false);
  assert.equal(maisonPreparee('', [empreinteMaison('')]), false);
  assert.equal(ligneMaison(['--projet', 'maison-essai']).ligne, `  '${empreinteMaison('maison-essai')}',`);
  assert.throws(() => ligneMaison([]), /Usage/);
  assert.throws(() => ligneMaison(['--projet', 'Pas Un Projet']), /Usage/);
});
