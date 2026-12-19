// AM3e (19/12/2026) : le schéma du tableau de la Trésorerie dans l'adresse (étage 2 de l'outil commun). Aller-retour état de l'écran <-> adresse, valeurs inconnues ignorées,
// défauts du logiciel absents de l'adresse, noms de paramètres communs avec les autres listes. Données inventées.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { etatDeRequete, requeteDeEtat, etatVersValeurs, SCHEMA_TRESORERIE } from '../js/modules/tresorerie/adresse-etat.js';

const etat = (maj = {}) => ({ vue: 'tout', mois: null, recherche: '', colonnes: {}, tri: null, ...maj });
const MC = '2026-12';

test('état standard = adresse nue ; mois courant jamais écrit', () => {
  assert.equal(requeteDeEtat(etat(), MC), '');
  assert.equal(requeteDeEtat(etat({ mois: MC }), MC), '');
  assert.equal(requeteDeEtat(etat({ mois: '2026-11' }), MC), 'mois=2026-11&tri=classeur&sens=asc'); // comme les autres listes : le tri et son sens sont écrits dès que l'état n'est pas standard
  const lu = etatDeRequete('');
  assert.equal(lu.reconnus, false);
  assert.deepEqual(lu.etat, etat());
});

test('chaque réglage seul fait l’aller-retour exact et stable', () => {
  const cas = [
    etat({ vue: 'a_payer_7j' }), etat({ vue: 'delegation' }), etat({ mois: '2027-01' }), etat({ recherche: 'ciment & co' }),
    etat({ tri: { colonne: 'echeance', sens: 'desc', critere: 'principal' } }),
    etat({ tri: { colonne: 'etatRegle', sens: 'asc', critere: 'enPlus' } }),
    etat({ colonnes: { nom: { inclus: ['societe a', 'societe b'], de: null, a: null } } }),
    etat({ colonnes: { nom: { exclus: ['societe c', ''], de: null, a: null } } }),
    etat({ colonnes: { montant: { exclus: [], de: -20000, a: 150050 } } }),
    etat({ colonnes: { echeance: { exclus: [], de: '2026-12-01', a: '2026-12-31' } } }),
    etat({ colonnes: { etatRegle: { exclus: ['PAYÉ'], de: '2026-12-01', a: null } } }),
    etat({ colonnes: { par: { inclus: ['virement'], de: null, a: null }, date: { exclus: [], de: null, a: '2026-12-31' } } }),
    etat({ vue: 'en_retard', mois: '2026-10', recherche: 'x', tri: { colonne: 'montant', sens: 'desc', critere: 'principal' }, colonnes: { numero: { exclus: ['FA-1'], de: null, a: null } } }),
  ];
  for (const e of cas) {
    const r = requeteDeEtat(e, MC);
    const lu = etatDeRequete(r);
    assert.equal(lu.reconnus, true, r);
    assert.deepEqual(lu.ignores, [], r);
    assert.equal(requeteDeEtat(lu.etat, MC), r, `stable : ${r}`);
    assert.deepEqual({ ...lu.etat, mois: lu.etat.mois ?? MC }, { ...e, mois: e.mois ?? MC }, r);
  }
});

test('mêmes noms que les autres listes pour le tri, le sens, les dates, les montants et la recherche', () => {
  const lu = etatDeRequete('tri=montant&sens=desc&montant_min=10&montant_max=1 000,5&date_du=2026-01-01&date_au=2026-02-01&q=abc').etat;
  assert.deepEqual(lu.tri, { colonne: 'montant', sens: 'desc', critere: 'principal' });
  assert.deepEqual(lu.colonnes.montant, { exclus: [], de: 1000, a: 100050 });
  assert.deepEqual(lu.colonnes.date, { exclus: [], de: '2026-01-01', a: '2026-02-01' });
  assert.equal(lu.recherche, 'abc');
  assert.ok(['tri', 'sens', 'montant_min', 'montant_max', 'date_du', 'date_au', 'q'].every((p) => SCHEMA_TRESORERIE.some((c) => c.param === p)));
});

test('valeurs inconnues ou invalides ignorées sans erreur ; ancien nom de vue lu', () => {
  const lu = etatDeRequete('vue=nimporte&tri=zzz&sens=haut&mois=2026-13&date_du=pas-une-date&montant_min=abc&inconnu=1');
  assert.equal(lu.reconnus, false);
  assert.deepEqual(lu.etat, etat());
  assert.ok(lu.ignores.includes('mois') && lu.ignores.includes('vue') && lu.ignores.includes('inconnu'));
  const a = etatDeRequete('vue=clients_en_retard&zzz=1');
  assert.equal(a.etat.vue, 'a_encaisser_en_retard');
  assert.equal(a.reconnus, true);
  assert.deepEqual(etatDeRequete('<script>%').etat, etat());
  assert.deepEqual(etatDeRequete('nom=a&nom_sauf=b').etat.colonnes.nom.inclus, ['a']); // « gardées » l'emporte sur « sauf »
});

test('une vue inconnue dans l’état est écrite comme la vue de départ ; sens sans tri : asc', () => {
  assert.equal(etatVersValeurs(etat({ vue: 'inconnue' }), MC).vue, 'tout');
  assert.equal(etatVersValeurs(etat({ tri: { colonne: 'zzz', sens: 'desc', critere: 'principal' } }), MC).tri, 'classeur');
});
