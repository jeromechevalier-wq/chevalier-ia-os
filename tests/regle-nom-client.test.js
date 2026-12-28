// Règle de nom des workflows d'un client (18/10/2026) : « client-<identifiant>-… ». Test très léger : logique pure, sans Firebase, sans émulateur, sans réseau.
// Lancer : node --test tests/regle-nom-client.test.js
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { classer, classerSansEtiquette, nomClientOk } from '../functions-plateforme/src/etiquettes.js';

const ctx = { connus: new Set(['alma-bertin']), actifs: new Set(['alma-bertin']) };
const wf = (name, tags = ['client-alma-bertin']) => ({ id: 'w1', name, active: true, tags });

test('N1 un nom « client-<identifiant>-… » est copié chez le client', () => {
  assert.equal(nomClientOk('client-alma-bertin-lire-la-fiche', 'alma-bertin'), true);
  assert.equal(classer([wf('client-alma-bertin-lire-la-fiche')], ctx).parClient.get('alma-bertin').length, 1);
});

test('N2 un nom libre ou à l\'ancienne est signalé « nom-different » et n\'est pas copié', () => {
  for (const nom of ['PROD - Alma suivi élève - Mon mois', 'alma-bertin-mon-mois', 'client-alma-bertinx']) {
    const r = classer([wf(nom)], ctx);
    assert.equal(r.parClient.size, 0, nom);
    assert.equal(r.signalements[0].raison, 'nom-different', nom);
    assert.equal(r.signalements[0].categorie, 'non-reconnu', nom);
    assert.equal(r.signalements[0].lignes.find((l) => l.signe === 'Nom').ok, false, nom);
  }
});

test('N3 le nom d\'un AUTRE client reste « signes-differents »', () => {
  const r = classer([wf('client-boris-x')], { connus: new Set(['alma-bertin', 'boris']), actifs: new Set(['alma-bertin', 'boris']) });
  assert.equal(r.signalements[0].raison, 'signes-differents');
});

test('N5 le nom suit la porte à la lettre ; étiquette « alma » + nom « alma-bertin » = signes différents, jamais « en règle »', () => {
  assert.equal(nomClientOk('CLIENT-Alma-Bertin-X', 'alma-bertin'), true);
  for (const nom of ['client-alma-bertin x', 'client_alma-bertin-x', '', undefined]) assert.equal(nomClientOk(nom, 'alma-bertin'), false, String(nom));
  const ctx2 = { connus: new Set(['alma', 'alma-bertin']), actifs: new Set(['alma', 'alma-bertin']) };
  const r = classer([wf('client-alma-bertin-x', ['client-alma'])], ctx2);
  assert.equal(r.parClient.size, 0);
  assert.equal(r.signalements[0].raison, 'signes-differents');
  assert.equal(r.signalements[0].lignes.find((l) => l.signe === 'Nom').ok, false);
});

test('N4 un workflow sans étiquette de propriétaire est signalé ; interne, client et archivé ne le sont pas', () => {
  const w = (id, tags, archive = false) => ({ id, name: `x-${id}`, active: true, archive, tags });
  const { signalements } = classerSansEtiquette([w('a', []), w('b', ['domaine-marketing']), w('c', ['interne']), w('d', ['Client-Alma']), w('e', [], true)]);
  assert.deepEqual(signalements.map((s) => s.workflowId), ['a', 'b']);
  assert.equal(signalements[0].raison, 'sans-etiquette');
  assert.equal(signalements[0].categorie, 'non-reconnu');
  assert.match(signalements[1].lignes[0].texte, /domaine-marketing/);
});
