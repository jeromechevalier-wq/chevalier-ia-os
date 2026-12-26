// Module Échéances (E3) : logique pure de l'alerte, du bloc de la fiche fournisseur et de la recherche « Concerne ». Données inventées.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { lignesAlerte, fichesDuSousTraitant, groupesSousTraitants } from '../js/modules/echeances/sur-fournisseur-logique.js';

const lire = (f) => readFileSync(new URL(`../${f}`, import.meta.url), 'utf8');

test('E3-2 l’alerte dit 3 documents au plus, puis le nombre qui reste ; « depuis N jours » ou la date', () => {
  const doc = (i, x = {}) => ({ document: `Attestation ${i}`, date_fin: '2026-11-30', jours: -i, fiche_id: `f${i}`, ...x });
  const r = lignesAlerte([1, 2, 3, 4, 5].map((i) => doc(i)));
  assert.deepEqual([r.lignes.length, r.reste], [3, 2]);
  assert.deepEqual(r.lignes.map((l) => l.depuis), ['expiré depuis 1 jour', 'expiré depuis 2 jours', 'expiré depuis 3 jours']);
  assert.equal(lignesAlerte([doc(1, { jours: undefined })]).lignes[0].depuis, 'expiré le 30/11/2026');
});

test('E3 le bloc de la fiche : ce fournisseur seulement, en cours, par date de fin', () => {
  const f = (id, date_fin, x = {}) => ({ id, date_fin, etat: 'a_jour', concerne: { sorte: 'sous_traitant', id: 'A' }, ...x });
  const r = fichesDuSousTraitant([f(1, null), f(2, '2027-02-01'), f(3, '2027-01-01'), f(4, '2027-01-01', { etat: 'retiree' }), f(5, '2027-01-01', { concerne: { sorte: 'sous_traitant', id: 'B' } })], 'A');
  assert.deepEqual(r.map((x) => x.id), [3, 2, 1]);
});

test('E3-1 la recherche propose d’abord les cochés, puis les autres fournisseurs déjà enregistrés', () => {
  const g = groupesSousTraitants([{ id: 1, nom: 'Autre' }, { id: 2, nom: 'Coché', sous_traitant: true }], () => true);
  assert.deepEqual(g.map((x) => x.resultats.map((r) => r.id)), [[2], [1]]);
  assert.match(g[1].titre, /déjà enregistrés/);
});

test('E3-5 l’alerte n’entre ni dans les contrôles, ni dans le statut, ni dans un compteur', () => {
  for (const f of ['js/modules/achatsfactures/controles.js', 'js/modules/achatsfactures/pastilles.js', 'js/modules/achatsfactures/statut-controles.js', 'functions/src/base/compteurs-menu.js']) {
    assert.doesNotMatch(lire(f), /alerte_fournisseur|alerteFournisseur|echeances-liees/, f);
  }
});
