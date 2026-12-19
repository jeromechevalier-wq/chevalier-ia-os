// AM3b (19/12/2026) : le schéma de la liste « Prix et hausses » (étage 2 de l'outil commun). Aller-retour état de l'écran <-> adresse, valeurs invalides ignorées, défauts du logiciel absents de l'adresse.
// Données inventées (dépôt public) : aucun nom de client, aucun prénom.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { etatDeRequete, requeteDeEtat, etatVersValeurs, valeursVersEtat } from '../js/modules/tableauachats/adresse-etat.js';
import { SCHEMA_HAUSSES, SENS_NATUREL } from '../js/modules/tableauachats/adresse-schema.js';
import { etatInitial, etatValide } from '../js/modules/tableauachats/etat-hausses.js';
import { TRIS_HAUSSES, VUES_HAUSSES } from '../js/modules/tableauachats/vues-hausses.js';
import { FILTRES_ETAT } from '../js/modules/tableauachats/prix.js';
import { triSuivant } from '../js/modules/tableauachats/tri.js';
import { ECRANS_BRANCHES } from '../js/os/etat-adresse.js';

const avec = (vue, majF = {}, maj = {}) => { const e = etatInitial(vue); return { ...e, ...maj, filtresAjoutes: { ...e.filtresAjoutes, ...majF } }; };

test('1. état standard = adresse nue, pour chaque vue fournie', () => {
  for (const v of VUES_HAUSSES) assert.equal(requeteDeEtat(etatInitial(v.id)), '', v.id);
});

test('2. chaque réglage seul (et des mélanges) fait l’aller-retour exact et donne un état valide', () => {
  const cas = [
    avec('tous', {}, { tri: { critere: 'nom', sens: 'asc' } }),
    avec('tous', {}, { tri: { critere: 'ecart_pct', sens: 'asc' } }),
    avec('tous', { fournisseurs: ['Aciers Fictifs', 'Négoce & Cie'] }),
    avec('tous', { poids: ['A', 'C'] }),
    ...FILTRES_ETAT.map((e) => avec('tous', { etat: e.id })),
    avec('tous', { hausses: true }),
    avec('tous', {}, { recherche: 'rond béton' }),
    avec('a-negocier', { fournisseurs: ['Négoce Inventé'], poids: ['B'], etat: 'suggere', hausses: true }, { recherche: 'x y', tri: { critere: 'variation_pct', sens: 'asc' } }),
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

test('3. un état non standard écrit toujours tri et sens ; l’ordre d’écriture est celui du schéma', () => {
  assert.equal(requeteDeEtat(avec('tous', { hausses: true })), 'tri=depense&sens=desc&hausses=oui');
  assert.equal(requeteDeEtat(avec('tous', { fournisseurs: ['A B'], poids: ['A'], etat: 'valide' }, { recherche: 'rond' })), 'tri=depense&sens=desc&fournisseur=A+B&poids=A&etat=valide&q=rond');
  assert.equal(requeteDeEtat(avec('tous', {}, { tri: { critere: 'nom', sens: 'asc' } })), 'tri=nom&sens=asc');
});

test('4. valeurs invalides ignorées : aucune exception, état valide, valeurs valables gardées', () => {
  const r = etatDeRequete('tri=zzz&sens=haut&poids=Z&poids=B&etat=rien&hausses=non&fournisseur=Aciers+Fictifs&inconnu=1', 'tous');
  assert.equal(etatValide(r.etat), true);
  assert.deepEqual(r.etat.tri, { critere: 'depense', sens: 'desc' });
  assert.deepEqual(r.etat.filtresAjoutes.poids, ['B']);
  assert.deepEqual(r.etat.filtresAjoutes.fournisseurs, ['Aciers Fictifs']);
  assert.equal(r.etat.filtresAjoutes.etat, null);
  assert.equal(r.etat.filtresAjoutes.hausses, false);
  assert.ok(r.ignores.includes('inconnu') && r.ignores.includes('tri') && r.ignores.includes('etat'));
  for (const mauvaise of ['tri=zzz&sens=haut', 'poids=Z', '%', '<script>alert(1)</script>', 'vue=tous', 'montant_min=12']) {
    const m = etatDeRequete(mauvaise, 'tous');
    assert.equal(m.reconnus, false, mauvaise);
    assert.equal(etatValide(m.etat), true);
    assert.ok(m.ignores.length > 0);
  }
  assert.equal(etatDeRequete(`q=${'x'.repeat(5000)}`, 'tous').reconnus, false);
  assert.equal(etatDeRequete(undefined, 'tous').reconnus, false);
});

test('5. tri sans sens = sens du premier clic de la colonne (le même que l’écran) ; sens sans tri = tri du logiciel', () => {
  for (const c of TRIS_HAUSSES) {
    const apresPremierClic = triSuivant({ cle: 'autre', sens: 'asc' }, { cle: c.cle, droite: c.cle !== 'nom' && c.cle !== 'etat_rang' });
    assert.equal(SENS_NATUREL[c.cle], apresPremierClic.sens, c.cle);
    assert.deepEqual(etatDeRequete(`tri=${c.cle}`, 'tous').etat.tri, { critere: c.cle, sens: SENS_NATUREL[c.cle] }, c.cle);
  }
  assert.deepEqual(etatDeRequete('sens=asc', 'tous').etat.tri, { critere: 'depense', sens: 'asc' });
  assert.deepEqual(etatDeRequete('hausses=oui', 'tous').etat.tri, { critere: 'depense', sens: 'desc' });
});

test('6. la vue vient du chemin, jamais de la requête ; « En discussion » (ancienne pastille) n’est jamais écrit', () => {
  assert.equal(etatDeRequete('tri=nom', 'a-negocier').etat.vue, 'a-negocier');
  assert.equal(etatDeRequete('tri=nom', 'vue-inconnue').etat.vue, 'a-traiter');
  assert.equal(etatDeRequete('tri=nom', null).etat.vue, 'a-traiter');
  assert.equal(requeteDeEtat(avec('tous', { discussion: true })), '');
  assert.equal(etatVersValeurs(avec('tous')).recherche, '');
});

test('7. les noms de paramètres et les listes de valeurs sont ceux de l’écran (jamais renommés)', () => {
  assert.deepEqual(SCHEMA_HAUSSES.map((c) => c.param), ['tri', 'sens', 'fournisseur', 'poids', 'etat', 'hausses', 'q']);
  assert.deepEqual(SCHEMA_HAUSSES[0].choix, TRIS_HAUSSES.map((c) => c.cle));
  assert.deepEqual(SCHEMA_HAUSSES.find((c) => c.param === 'etat').choix, FILTRES_ETAT.map((e) => e.id));
  assert.deepEqual(SCHEMA_HAUSSES.find((c) => c.param === 'poids').autorises, ['A', 'B', 'C']);
});

test('8. un état O1 rendu par valeursVersEtat est toujours valide, même avec des valeurs plates absentes', () => {
  assert.equal(etatValide(valeursVersEtat({}, 'tous')), true);
  assert.equal(etatValide(valeursVersEtat(undefined, 'a-traiter')), true);
  assert.deepEqual(valeursVersEtat({}, 'tous'), etatInitial('tous'));
});

test('9. l’écran est déclaré dans la liste des écrans branchés, et l’écran active l’adresse sur ses deux routes', () => {
  assert.ok(ECRANS_BRANCHES.includes('tableauachats'));
  const ecrans = readFileSync(fileURLToPath(new URL('../js/modules/tableauachats/ecrans.js', import.meta.url)), 'utf8');
  assert.equal((ecrans.match(/etatDansAdresse/g) ?? []).length, 2); // « Prix en hausse » (menu) et « Prix et hausses » (tableau de bord)
});
