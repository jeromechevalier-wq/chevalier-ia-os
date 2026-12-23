// AM3c (19/12/2026) : le schéma des listes Fournisseurs et Négociations dans l'adresse (étage 2 de l'outil commun). Aller-retour état de l'écran <-> adresse,
// valeurs inconnues ignorées, défauts du logiciel (différents selon la vue) absents de l'adresse. Données inventées.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { etatDeRequete, requeteDeEtat, etatVersValeurs, schemaFournisseurs } from '../js/modules/achatsfournisseurs/adresse-etat.js';
import { CRITERES_FOURNISSEURS_VIDES, CRITERES_TRI_FOURNISSEURS, STATUTS_FOURNISSEUR, STATUTS_VUE_NEGOCIATIONS } from '../js/modules/achatsfournisseurs/logique.js';

const TRI_TOUS = { critere: 'defaut', sens: 'asc' };
const TRI_NEG = { critere: 'priorite', sens: 'desc' };
const etat = (neg, majC = {}, maj = {}) => ({ criteres: { ...CRITERES_FOURNISSEURS_VIDES, statuts: neg ? [...STATUTS_VUE_NEGOCIATIONS] : [], ...majC }, tri: neg ? TRI_NEG : TRI_TOUS, vueNeg: 'kanban', ...maj });

test('état standard = adresse nue, dans les deux vues (les défauts diffèrent : statuts et tri de départ)', () => {
  assert.equal(requeteDeEtat(etat(false), false), '');
  assert.equal(requeteDeEtat(etat(true), true), '');
  // le même état serait NON standard dans l'autre vue
  assert.notEqual(requeteDeEtat(etat(true), false), '');
  assert.notEqual(requeteDeEtat(etat(false), true), '');
  assert.equal(etatDeRequete('', false).reconnus, false);
  assert.deepEqual(etatDeRequete('', true).etat.tri, TRI_NEG);
  assert.deepEqual(etatDeRequete('', true).etat.criteres.statuts, [...STATUTS_VUE_NEGOCIATIONS]);
});

test('chaque réglage seul fait l’aller-retour exact, dans la vue « Tous » puis « Négociations »', () => {
  for (const neg of [false, true]) {
    const cas = [
      etat(neg, {}, { tri: { critere: 'nom', sens: 'desc' } }),
      etat(neg, { fournisseurs: ['Fournisseur de test A', 'Autre & Cie'] }),
      etat(neg, { iban: 'FR76 3000' }),
      etat(neg, { facturesDe: '3', facturesA: '12' }),
      etat(neg, { coutDe: '100,5', coutA: '2000' }),
      etat(neg, { recentDe: '100', recentA: '2000' }),
      etat(neg, { periodeDe: '2026-01-01', periodeA: '2026-06-30' }),
      etat(neg, { periodeToutes: true }),
      etat(neg, { recherche: 'ciment' }),
      etat(neg, { statuts: ['a_negocier'] }),
      etat(neg, { statuts: ['a_decider', 'termine'] }),
    ];
    for (const e of cas) {
      const r = requeteDeEtat(e, neg);
      const lu = etatDeRequete(r, neg);
      assert.equal(lu.reconnus, true, r);
      assert.equal(lu.ignores.length, 0, r);
      assert.equal(requeteDeEtat(lu.etat, neg), r, `stable : ${r}`);
      const attendu = { ...e.criteres, statuts: STATUTS_FOURNISSEUR.filter((s) => e.criteres.statuts.includes(s)), facturesDe: lu.etat.criteres.facturesDe, facturesA: lu.etat.criteres.facturesA, coutDe: lu.etat.criteres.coutDe, coutA: lu.etat.criteres.coutA };
      assert.deepEqual(lu.etat.criteres, attendu, r);
      assert.deepEqual(lu.etat.tri, e.tri, r);
    }
  }
});

test('un état non standard écrit toujours tri et sens ; les montants se lisent comme les filtres de l’écran (virgule, espaces)', () => {
  assert.equal(requeteDeEtat(etat(false, { iban: 'FR76' }), false), 'tri=defaut&sens=asc&iban=FR76');
  assert.equal(requeteDeEtat(etat(true, { recherche: 'ciment' }), true), 'tri=priorite&sens=desc&q=ciment');
  const r = requeteDeEtat(etat(false, { coutDe: '1 000,50', facturesDe: '2' }), false);
  assert.equal(r, 'tri=defaut&sens=asc&factures_min=2&cout_min=1000.5');
  assert.equal(etatDeRequete(r, false).etat.criteres.coutDe, '1000.5');
});

test('la vue vient du chemin, jamais de la requête ; « affichage » (Kanban ou Liste) n’existe que dans « Négociations »', () => {
  assert.equal(etatDeRequete('vue=negociations', false).reconnus, false);
  assert.equal(etatDeRequete('affichage=liste', false).reconnus, false); // inconnu dans « Tous » : ignoré
  const l = etatDeRequete('affichage=liste', true);
  assert.equal(l.reconnus, true);
  assert.equal(l.etat.vueNeg, 'liste');
  assert.equal(requeteDeEtat(l.etat, true), 'tri=priorite&sens=desc&affichage=liste');
  assert.equal(requeteDeEtat({ ...etat(false), vueNeg: 'liste' }, false), ''); // « Tous » : l'affichage n'est jamais écrit
  assert.equal(etatDeRequete('affichage=kanban', true).etat.vueNeg, 'kanban');
  assert.equal(requeteDeEtat(etatDeRequete('affichage=kanban', true).etat, true), ''); // Kanban = standard
});

test('valeurs inconnues ignorées sans erreur, valeurs valables gardées ; état toujours exploitable', () => {
  const r = etatDeRequete('tri=zzz&sens=haut&date_du=2026-02-30&cout_min=abc&factures_max=7&statut=inconnu&statut=termine&periode=jamais&affichage=carte&inconnu=1', true);
  assert.deepEqual(r.etat.tri, TRI_NEG);
  assert.equal(r.etat.criteres.facturesA, '7');
  assert.deepEqual(r.etat.criteres.statuts, ['termine']);
  assert.equal(r.etat.criteres.periodeDe, '');
  assert.equal(r.etat.criteres.coutDe, '');
  assert.equal(r.etat.criteres.periodeToutes, false);
  assert.equal(r.etat.vueNeg, 'kanban');
  assert.ok(r.ignores.length >= 5);
  for (const mauvaise of ['tri=zzz&sens=haut&statut=inconnu', '%', '<script>alert(1)</script>', 'q=' + 'x'.repeat(5000)]) {
    const m = etatDeRequete(mauvaise, false);
    assert.equal(m.reconnus, false, mauvaise.slice(0, 30));
    assert.deepEqual(m.etat.tri, TRI_TOUS);
    assert.deepEqual(m.etat.criteres, { ...CRITERES_FOURNISSEURS_VIDES });
  }
});

test('tri sans sens = sens naturel de la colonne ; sens seul = tri de départ de la vue ; chaque tri de l’écran est lisible', () => {
  assert.deepEqual(etatDeRequete('tri=total', false).etat.tri, { critere: 'total', sens: 'desc' });
  assert.deepEqual(etatDeRequete('tri=nom', false).etat.tri, { critere: 'nom', sens: 'asc' });
  assert.deepEqual(etatDeRequete('sens=asc', true).etat.tri, { critere: 'priorite', sens: 'asc' });
  assert.deepEqual(etatDeRequete('sens=desc', false).etat.tri, { critere: 'defaut', sens: 'desc' });
  for (const c of CRITERES_TRI_FOURNISSEURS) for (const sens of ['asc', 'desc']) assert.deepEqual(etatDeRequete(`tri=${c.id}&sens=${sens}`, false).etat.tri, { critere: c.id, sens });
});

test('les dates choisies éteignent « Toutes les factures » (comme la fenêtre Filtres) ; les statuts sont remis dans l’ordre de l’écran ; doublons retirés', () => {
  const r = etatDeRequete('periode=toutes&date_du=2026-01-01', false).etat.criteres;
  assert.equal(r.periodeToutes, false);
  assert.equal(r.periodeDe, '2026-01-01');
  assert.deepEqual(etatDeRequete('statut=termine&statut=a_decider&statut=termine', false).etat.criteres.statuts, ['a_decider', 'termine']);
  assert.equal(etatVersValeurs(etat(false, { statuts: ['termine', 'a_decider'] })).statuts[0], 'a_decider');
});

test('un état écrit puis relu donne la même adresse, avec ou sans le « ? » ; les noms de paramètres sont ceux de la spec (jamais renommés)', () => {
  const e = etat(true, { recherche: 'a & b', fournisseurs: ['X'] }, { vueNeg: 'liste', tri: { critere: 'avoir', sens: 'asc' } });
  const r = requeteDeEtat(e, true);
  assert.equal(requeteDeEtat(etatDeRequete(`?${r}`, true).etat, true), r);
  assert.deepEqual(schemaFournisseurs('tous').map((c) => c.param), ['tri', 'sens', 'statut', 'fournisseur', 'favoris', 'iban', 'factures_min', 'factures_max', 'cout_min', 'cout_max', 'recent_min', 'recent_max', 'date_du', 'date_au', 'periode', 'q']);
  assert.deepEqual(schemaFournisseurs('negociations').map((c) => c.param), ['tri', 'sens', 'statut', 'fournisseur', 'favoris', 'iban', 'factures_min', 'factures_max', 'cout_min', 'cout_max', 'recent_min', 'recent_max', 'date_du', 'date_au', 'periode', 'affichage', 'q']);
});

test('limite connue : dans « Négociations », aucun statut coché (état rare) n\'a pas d\'écriture propre : l\'adresse nue rend les statuts de la vue', () => {
  assert.equal(requeteDeEtat(etat(true, { statuts: [] }), true), 'tri=priorite&sens=desc'); // tri et sens (état non standard), pas de statut
  assert.deepEqual(etatDeRequete('tri=nom', true).etat.criteres.statuts, [...STATUTS_VUE_NEGOCIATIONS]);
});

test('NC1 : aucun prénom ni donnée réelle dans les fichiers de l’adresse', () => {
  for (const f of ['adresse-schema.js', 'adresse-etat.js']) {
    const t = readFileSync(new URL(`../js/modules/achatsfournisseurs/${f}`, import.meta.url), 'utf8');
    assert.doesNotMatch(t, /@[a-z0-9-]+\.(fr|com)/i, f); // aucune adresse e-mail ni donnée réelle
  }
});

test('étape 5 : les anciens réglages (« surcout_min », « surcout_max », tri « surcout » ou « hausse ») sont ignorés sans erreur ; les autres réglages du lien restent', () => {
  for (const ancien of ['surcout', 'hausse']) {
    const r = etatDeRequete(`tri=${ancien}&sens=desc&surcout_min=100&surcout_max=500&factures_min=2`, false);
    assert.equal(r.etat.criteres.facturesDe, '2');
    assert.deepEqual([r.etat.criteres.coutDe, r.etat.criteres.coutA], ['', '']);
    assert.notEqual(r.etat.tri.critere, ancien);
    assert.ok(r.ignores.length >= 3, r.ignores.join(', '));
  }
});
