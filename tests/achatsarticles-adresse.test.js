// AM3d (19/12/2026) : le schéma de la liste « Articles » dans l'adresse (étage 2 de l'outil commun js/os/etat-adresse.js). Aller-retour critères et tri <-> adresse, valeurs invalides ignorées,
// défauts du logiciel absents de l'adresse. Données inventées (dépôt public) : aucun nom de client, aucun prénom.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { etatDeRequete, requeteDeEtat, etatVersValeurs, valeursVersEtat } from '../js/modules/achatsarticles/adresse-etat.js';
import { SCHEMA_ARTICLES, SENS_NATUREL, TRI_ADRESSE_DEFAUT, TRIS_ADRESSE, TRIS_ECRAN_ARTICLES, REQUETE_STANDARD } from '../js/modules/achatsarticles/adresse-schema.js';
import { CRITERES_ARTICLES_VIDES, CRITERES_TRI_ARTICLES, ETATS, TAILLES_ASSOCIATION } from '../js/modules/achatsarticles/logique.js';
import { TRI_ARTICLES_DEFAUT } from '../js/modules/achatsarticles/logique.js';
import { criteresDeTri, triApresClic } from '../js/modules/achatsarticles/vue-negociations.js';
import { STATUTS_FOURNISSEUR } from '../js/modules/achatscommun/statuts-fournisseurs.js';
import { ECRANS_BRANCHES } from '../js/os/etat-adresse.js';

const crit = (m = {}) => ({ ...CRITERES_ARTICLES_VIDES, statuts: [], aRelancer: false, ...m });
const DEFAUT = { critere: 'designation', sens: 'asc' };

test('1. état standard = adresse nue ; le tri du logiciel est celui de l’écran sans le départ « Poids € »', () => {
  assert.equal(requeteDeEtat(crit(), DEFAUT), '');
  assert.deepEqual(TRI_ADRESSE_DEFAUT, TRI_ARTICLES_DEFAUT);
  assert.equal(requeteDeEtat(CRITERES_ARTICLES_VIDES, undefined), '', 'critères d’avant (sans statuts) et tri absent : standard');
});

test('2. chaque réglage seul (et des mélanges) fait l’aller-retour exact', () => {
  const cas = [
    [crit(), { critere: 'achete', sens: 'desc' }],
    [crit(), { critere: 'fournisseur', sens: 'desc' }],
    [crit({ etats: ['suggere'] }), DEFAUT],
    [crit({ etats: ['a_rapprocher', 'valide'] }), DEFAUT],
    [crit({ fournisseurs: ['Bois du Sud', 'Fer & Fils'] }), DEFAUT],
    [crit({ poids: ['A', 'C'] }), DEFAUT],
    [crit({ article: 'planche sapin' }), DEFAUT],
    [crit({ prixDe: '12.5', prixA: '100' }), DEFAUT],
    [crit({ acheteDe: '1000' }), DEFAUT],
    [crit({ etats: ['valide'], tailles: ['groupe', 'seul'] }), DEFAUT],
    [crit({ statuts: ['a_negocier', 'en_negociation'], aRelancer: true }), { critere: 'nouvelles', sens: 'desc' }],
    [crit({ recherche: 'vis inox' }), DEFAUT],
    [crit({ etats: ['a_rapprocher'], fournisseurs: ['Bois du Sud'], poids: ['B'], article: 'vis', prixA: '40', acheteDe: '5', recherche: 'x y' }), { critere: 'prix', sens: 'asc' }],
  ];
  for (const [c, t] of cas) {
    const r = requeteDeEtat(c, t);
    const lu = etatDeRequete(r);
    assert.equal(lu.reconnus, true, r);
    assert.deepEqual(lu.criteres, c, r);
    assert.deepEqual(lu.tri, t, r);
    assert.equal(requeteDeEtat(lu.criteres, lu.tri), r, `stable : ${r}`);
    assert.equal(lu.ignores.length, 0, r);
  }
});

test('3. un état non standard écrit toujours tri et sens ; l’ordre d’écriture est celui du schéma', () => {
  assert.equal(requeteDeEtat(crit({ etats: ['suggere'] }), DEFAUT), 'tri=designation&sens=asc&etat=suggere');
  assert.equal(requeteDeEtat(crit({ etats: ['valide'], fournisseurs: ['A B'], poids: ['A'], recherche: 'rond' }), { critere: 'achete', sens: 'desc' }), 'tri=achete&sens=desc&etat=valide&fournisseur=A+B&poids=A&q=rond');
  assert.equal(requeteDeEtat(crit(), { critere: 'prix', sens: 'desc' }), 'tri=prix&sens=desc');
  assert.equal(requeteDeEtat(crit({ prixDe: '12,5', aRelancer: true }), DEFAUT), 'tri=designation&sens=asc&prix_min=12.5&a_relancer=oui');
});

test('4. valeurs invalides ignorées : aucune exception, valeurs valables gardées', () => {
  const r = etatDeRequete('tri=zzz&sens=haut&poids=Z&poids=B&etat=rien&etat=valide&rapprochement=zz&negociation=x&a_relancer=non&prix_min=abc&fournisseur=Bois+du+Sud&inconnu=1');
  assert.deepEqual(r.tri, DEFAUT);
  assert.deepEqual(r.criteres.poids, ['B']);
  assert.deepEqual(r.criteres.etats, ['valide']);
  assert.deepEqual(r.criteres.fournisseurs, ['Bois du Sud']);
  assert.deepEqual(r.criteres.tailles, []);
  assert.deepEqual(r.criteres.statuts, []);
  assert.equal(r.criteres.aRelancer, false);
  assert.equal(r.criteres.prixDe, '');
  for (const p of ['inconnu', 'tri', 'sens', 'poids', 'etat', 'rapprochement', 'negociation', 'a_relancer', 'prix_min']) assert.ok(r.ignores.includes(p), p);
  for (const mauvaise of ['tri=zzz&sens=haut', 'poids=Z', '%', '<script>alert(1)</script>', 'vue=tous', 'montant_min=12', '']) {
    const m = etatDeRequete(mauvaise);
    assert.equal(m.reconnus, false, mauvaise);
    assert.deepEqual(m.criteres, crit(), mauvaise);
    assert.deepEqual(m.tri, DEFAUT, mauvaise);
  }
  assert.equal(etatDeRequete(`q=${'x'.repeat(5000)}`).reconnus, false);
  assert.equal(etatDeRequete(undefined).reconnus, false);
});

test('5. tri sans sens = sens du premier clic de la colonne (le même que l’écran) ; sens sans tri = tri du logiciel', () => {
  for (const c of criteresDeTri()) {
    assert.equal(SENS_NATUREL[c.id], triApresClic({ critere: 'autre-colonne', sens: 'asc' }, c.id).sens, c.id);
    assert.deepEqual(etatDeRequete(`tri=${c.id}`).tri, { critere: c.id, sens: SENS_NATUREL[c.id] }, c.id);
  }
  assert.deepEqual(etatDeRequete('sens=desc').tri, { critere: 'designation', sens: 'desc' });
  assert.deepEqual(etatDeRequete('etat=suggere').tri, DEFAUT);
});

test('6. les noms et les listes de valeurs sont ceux de l’écran (jamais renommés), et les tris de l’assistant y sont tous', () => {
  assert.deepEqual(SCHEMA_ARTICLES.map((c) => c.param), ['tri', 'sens', 'etat', 'fournisseur', 'favoris', 'poids', 'article', 'prix_min', 'prix_max', 'achete_min', 'achete_max', 'rapprochement', 'negociation', 'a_relancer', 'q']);
  assert.deepEqual(SCHEMA_ARTICLES.find((c) => c.param === 'etat').autorises, ETATS.map((e) => e.id));
  assert.deepEqual(SCHEMA_ARTICLES.find((c) => c.param === 'rapprochement').autorises, TAILLES_ASSOCIATION.map((t) => t.id));
  assert.deepEqual(SCHEMA_ARTICLES.find((c) => c.param === 'negociation').autorises, [...STATUTS_FOURNISSEUR]);
  assert.deepEqual(TRIS_ADRESSE, criteresDeTri().map((c) => c.id));
  for (const id of CRITERES_TRI_ARTICLES.map((c) => c.id)) assert.ok(TRIS_ECRAN_ARTICLES.includes(id) && TRIS_ADRESSE.includes(id), id);
  // Cohérence avec l'assistant (functions/src/mcp/outils/liste-articles.js, MCP1-C) : ses tris et ses états sont lus par l'écran de la même façon.
  const outil = readFileSync(fileURLToPath(new URL('../functions/src/mcp/outils/liste-articles.js', import.meta.url)), 'utf8');
  const tris = /TRIS_ARTICLES_OUTIL = Object\.freeze\(\[([^\]]*)\]/.exec(outil)[1].match(/'([a-z_]+)'/g).map((x) => x.slice(1, -1));
  assert.ok(tris.length >= 5);
  for (const t of tris) assert.ok(TRIS_ADRESSE.includes(t), `tri de l'assistant « ${t} » absent de l'adresse`);
  const sens = /SENS_NATUREL_ARTICLES = Object\.freeze\(\{([^}]*)\}/.exec(outil)[1];
  for (const t of tris) assert.match(sens, new RegExp(`${t}: '${SENS_NATUREL[t]}'`), `sens naturel de ${t}`);
});

test('7. des critères d’un état gardé d’avant (sans statuts, états inconnus) donnent une adresse valable', () => {
  assert.equal(requeteDeEtat({ ...CRITERES_ARTICLES_VIDES, etats: ['refuse'] }, DEFAUT), '', 'ancien filtre « Refusés » ignoré');
  assert.deepEqual(etatVersValeurs({ recherche: 'x' }, { critere: 'prix', sens: 'asc' }).etats, []);
  assert.deepEqual(valeursVersEtat({}).criteres, crit());
  assert.deepEqual(valeursVersEtat(undefined).tri, DEFAUT);
});

test('8. l’écran est déclaré dans la liste des écrans branchés et lit / écrit l’adresse', () => {
  assert.ok(ECRANS_BRANCHES.includes('achatsarticles'));
  const lire = (f) => readFileSync(fileURLToPath(new URL(`../js/modules/achatsarticles/${f}`, import.meta.url)), 'utf8');
  assert.match(lire('ecrans.js'), /requete: segs\.length === 1 \? requeteCourante\(\) : ''/); // seule la liste seule lit l'adresse (jamais suggestions, un seul article, groupe)
  const e = lire('ecran.js');
  assert.match(e, /etatDeRequete\(requete\)/);
  assert.match(e, /requeteDeEtat\(criteres, tri\)/);
});

test('9. la liste standard écrite en toutes lettres est reconnue comme réglage et redonne l’état standard', () => {
  const lu = etatDeRequete(REQUETE_STANDARD);
  assert.equal(lu.reconnus, true);
  assert.deepEqual(lu.ignores, []);
  assert.equal(requeteDeEtat(lu.criteres, lu.tri), '');
});
