// AM3 (18/12/2026) : le schéma de la liste des Factures (étage 2 de l'outil commun). Aller-retour état de l'écran <-> adresse, valeurs invalides, défauts du logiciel.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { etatDeRequete, requeteDeEtat, etatVersValeurs, SCHEMA_FACTURES } from '../js/modules/achatsfactures/adresse-etat.js';
import { etatInitial, etatValide } from '../js/modules/achatsfactures/etat-vues.js';
import { centimesSaisis } from '../js/modules/achatsfactures/logique.js';

const avec = (vue, majF = {}, maj = {}) => { const e = etatInitial(vue); return { ...e, ...maj, filtresAjoutes: { ...e.filtresAjoutes, ...majF } }; };

test('2. état standard = adresse nue ; chaque critère seul fait l’aller-retour exact et donne un état valide', () => {
  assert.equal(requeteDeEtat(etatInitial('toutes')), '');
  const cas = [
    avec('toutes', {}, { tri: { critere: 'montant', sens: 'asc' } }),
    avec('toutes', { statuts: ['refusee', 'a_valider'] }),
    avec('toutes', { fournisseurs: ['Fournisseur Exemple', 'Autre & Cie'] }),
    avec('toutes', { chantiers: ['Chantier non affecté'] }),
    avec('toutes', { numero: 'F-0001' }),
    avec('toutes', { du: '2026-03-01', au: '2026-03-31' }),
    avec('toutes', { montantDe: '100', montantA: '1500' }),
    avec('toutes', { decideeDu: '2026-02-01', decideeAu: '2026-02-28' }),
    avec('toutes', { controles: 'oui' }), avec('toutes', { controles: 'non' }),
    avec('toutes', { tests: 'exclure' }), avec('toutes', { tests: 'seulement' }),
    avec('toutes', {}, { recherche: 'exemple' }),
    avec('a-controler', { statuts: ['acceptee'], numero: 'F', montantDe: '-100', tests: 'seulement' }, { recherche: 'x y', tri: { critere: 'fournisseur', sens: 'desc' } }),
  ];
  for (const e of cas) {
    const r = requeteDeEtat(e);
    const { etat, reconnus } = etatDeRequete(r, e.vue);
    assert.equal(reconnus, true, r);
    assert.equal(etatValide(etat), true, r);
    assert.deepEqual(etat, e, r);
    assert.equal(requeteDeEtat(etat), r, `stable : ${r}`);
  }
});

test('2. un état non standard écrit toujours tri et sens ; les montants font l’aller-retour en valeur (centimes)', () => {
  assert.equal(requeteDeEtat(avec('toutes', { statuts: ['refusee'] })), 'tri=date&sens=desc&statut=refusee');
  assert.equal(requeteDeEtat(avec('toutes', {}, { tri: { critere: 'montant', sens: 'desc' }, recherche: 'exemple' })), 'tri=montant&sens=desc&q=exemple');
  const r = requeteDeEtat(avec('toutes', { montantDe: '100,50', montantA: '1 000' }));
  const lu = etatDeRequete(r, 'toutes').etat.filtresAjoutes;
  assert.equal(centimesSaisis(lu.montantDe), 10050);
  assert.equal(centimesSaisis(lu.montantA), 100000);
  assert.equal(requeteDeEtat(etatDeRequete(r, 'toutes').etat), r); // pas de réécriture en boucle
});

test('3. valeurs invalides ignorées : aucune exception, état valide, valeurs valables gardées', () => {
  const r = etatDeRequete('tri=zzz&sens=haut&date_du=2026-02-30&montant_min=abc&statut=inconnu&statut=refusee&tests=oui&controles=peut-être&montant_max=-100', 'toutes');
  assert.equal(etatValide(r.etat), true);
  assert.deepEqual(r.etat.tri, { critere: 'date', sens: 'desc' });
  assert.deepEqual(r.etat.filtresAjoutes.statuts, ['refusee']);
  assert.equal(r.etat.filtresAjoutes.du, '');
  assert.equal(r.etat.filtresAjoutes.montantDe, '');
  assert.equal(r.etat.filtresAjoutes.montantA, '-100');
  assert.equal(r.etat.filtresAjoutes.tests, '');
  assert.equal(r.etat.filtresAjoutes.controles, '');
  for (const mauvaise of ['tri=zzz&sens=haut&statut=inconnu', '%', '<script>alert(1)</script>']) {
    const m = etatDeRequete(mauvaise, 'toutes');
    assert.equal(m.reconnus, false, mauvaise);
    assert.equal(etatValide(m.etat), true);
    assert.ok(m.ignores.length > 0);
  }
  assert.equal(etatDeRequete('q=' + 'x'.repeat(5000), 'toutes').reconnus, false);
});

test('4. tri sans sens = sens naturel de la colonne ; sens sans tri = tri par défaut ; adresse partielle = défauts du logiciel ; tests=inclure = standard', () => {
  assert.deepEqual(etatDeRequete('tri=fournisseur', 'toutes').etat.tri, { critere: 'fournisseur', sens: 'asc' });
  assert.deepEqual(etatDeRequete('tri=montant', 'toutes').etat.tri, { critere: 'montant', sens: 'desc' });
  assert.deepEqual(etatDeRequete('sens=asc', 'toutes').etat.tri, { critere: 'date', sens: 'asc' });
  assert.deepEqual(etatDeRequete('statut=refusee', 'toutes').etat.tri, { critere: 'date', sens: 'desc' });
  const t = etatDeRequete('tests=inclure', 'toutes');
  assert.equal(t.etat.filtresAjoutes.tests, '');
  assert.equal(requeteDeEtat(t.etat), '');
});

test('4. l’ancien « inclure » de l’état de l’écran est écrit comme standard ; la vue vient du chemin, jamais de la requête', () => {
  assert.equal(requeteDeEtat(avec('toutes', { tests: 'inclure' })), '');
  assert.equal(etatDeRequete('vue=a-controler', 'toutes').reconnus, false);
  assert.equal(etatDeRequete('tri=montant', 'a-controler').etat.vue, 'a-controler');
  assert.equal(etatVersValeurs(avec('toutes')).recherche, '');
});

test('les noms de paramètres sont ceux du brief (jamais renommés)', () => {
  assert.deepEqual(SCHEMA_FACTURES.map((c) => c.param), ['tri', 'sens', 'statut', 'fournisseur', 'chantier', 'numero', 'date_du', 'date_au', 'montant_min', 'montant_max', 'decidee_du', 'decidee_au', 'controles', 'bl', 'etape_chantier', 'chantiers_faits', 'categories_faites', 'malgre_alerte', 'tests', 'q']);
});

test('2. une seule lecture d’un montant : celle des filtres de l’écran (« 1e3 », « .5 », « 100. » comme à l’écran) ; au-delà de 12 chiffres, ignoré', () => {
  assert.equal(etatDeRequete('montant_min=1e3', 'toutes').etat.filtresAjoutes.montantDe, '1000');
  assert.equal(etatDeRequete('montant_min=.5', 'toutes').etat.filtresAjoutes.montantDe, '0.5');
  assert.equal(centimesSaisis(etatDeRequete('montant_max=100.', 'toutes').etat.filtresAjoutes.montantA), 10000);
  assert.equal(etatDeRequete(`montant_min=${'9'.repeat(20)}`, 'toutes').reconnus, false);
  const e = avec('toutes', { montantDe: '1e3' });
  assert.match(requeteDeEtat(e), /montant_min=1000$/); // un montant que l'écran sait lire est écrit (plus de filtre « invisible » dans l'adresse)
});
