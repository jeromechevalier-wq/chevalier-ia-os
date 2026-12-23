// L'étoile par lien (23/12/2026) : la logique de js/modules/regles/etoile-lien.js, sans navigateur. Données inventées.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { creerEtoilesLiens, doitDemander, SUITE_POUR_DEMANDER } from '../js/modules/regles/etoile-lien.js';
import { lireLiensFacture } from '../js/modules/achatsfactures/affectation-donnees.js';

const LIEN = { endroit: 'bon:1', texte_lu: 'Arthur', lien_id: 'l1', choix_id: 'c1', mode_ia: 'manuel', validations_de_suite: 3, retenable: true };

test('EL-1 la question : 3 validations de suite, étoile « je valide moi-même », et la case montre le choix du lien', () => {
  assert.equal(SUITE_POUR_DEMANDER, 3);
  assert.equal(doitDemander(LIEN, 'c1'), true);
  for (const [plus, valeur] of [[{ validations_de_suite: 2 }, 'c1'], [{ mode_ia: 'auto' }, 'c1'], [{ mode_ia: 'sans_ia' }, 'c1'], [{ lien_id: null }, 'c1'], [{}, 'c2'], [{}, null]]) assert.equal(doitDemander({ ...LIEN, ...plus }, valeur), false, JSON.stringify([plus, valeur]));
  assert.equal(doitDemander(null, 'c1'), false);
});
test('EL-2 sans la vue (base sans 178) : rien de présent, rien d’éteint ; étoile « sans IA » : éteinte ; texte non retenable : jamais « éteint »', () => {
  const e = creerEtoilesLiens({ regler: async () => {} });
  assert.deepEqual([e.present(), e.eteinte('bon:1'), e.sous('bon:1')], [false, false, []]);
  e.mettre([{ ...LIEN, mode_ia: 'sans_ia' }, { ...LIEN, endroit: 'bon:2', lien_id: null, mode_ia: null, retenable: false }]);
  assert.deepEqual([e.present(), e.eteinte('bon:1'), e.eteinte('bon:2'), e.texte('bon:1'), e.texte('bon:9')], [true, true, false, 'Arthur', null]);
});
test('EL-3 un choix sans réglage en attente ne règle rien : un lien ne change jamais tout seul', async () => {
  const appels = [];
  const e = creerEtoilesLiens({ regler: async (...a) => { appels.push(a); } });
  e.mettre([LIEN]);
  assert.equal(await e.apresChoix([{ endroit: 'bon:1', choixId: 'c1' }, { endroit: 'bon:9', choixId: 'c1' }]), false);
  assert.deepEqual(appels, []);
});
test('EL-4 la lecture des liens : la case demandée seulement ; vue absente, panne ou liste coupée : null, sans erreur', async () => {
  let vu;
  assert.deepEqual(await lireLiensFacture({ lire: async (vue, o) => { vu = [vue, o.filtres]; return { lignes: [LIEN] }; } }, 'f1', 'agence'), [LIEN]);
  assert.deepEqual(vu, ['v_liens_ia_facture', [['facture_id', 'eq', 'f1'], ['case_code', 'eq', 'agence']]]);
  assert.equal(await lireLiensFacture({ lire: async () => ({ lignes: [LIEN], tronque: true }) }, 'f1', 'agence'), null);
  assert.equal(await lireLiensFacture({ lire: async () => { throw Object.assign(new Error('x'), { code: 'relation_inconnue' }); } }, 'f1', 'agence'), null);
});
