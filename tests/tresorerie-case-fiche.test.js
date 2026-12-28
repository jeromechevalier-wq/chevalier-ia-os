// La case commune « fiche » (js/os/case-fiche/), sortie de la Trésorerie : ses réglages pour un autre écran, et le verrou « aucune lecture ni écriture par elle-même ». Données inventées.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { rangerChoix } from '../js/os/case-fiche/logique.js';

const RACINE = fileURLToPath(new URL('..', import.meta.url));

test('CASE.1 sans les fournisseurs des Achats : ils ne sont pas proposés et leur liste coupée ne compte pas', () => {
  const reponse = { fournisseurs: [{ id: 'f1', nom: 'Fournisseur Essai' }], organisations: [{ id: 'o1', nom: 'Alpha Essai', type: null }], personnes: [], etiquettes: [], plus: { fournisseurs: true } };
  const r = rangerChoix(reponse, { avecFournisseurs: false });
  assert.deepEqual(r.lignes.map((l) => l.id), ['o1']);
  assert.equal(r.plus, false);
  assert.equal(rangerChoix(reponse).lignes.length, 2);   // par défaut (Trésorerie) : inchangé
});

test('CASE.2 la case ne parle à aucun serveur : les lectures sont fournies par le module appelant', () => {
  for (const f of readdirSync(join(RACINE, 'js/os/case-fiche'))) {
    const code = readFileSync(join(RACINE, 'js/os/case-fiche', f), 'utf8');
    assert.doesNotMatch(code, /appelerCrmsql|crmsql-appel|gstatic|modules\//, f);
  }
});
