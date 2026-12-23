// Tableau de comparaison du groupe, COMMUN à la fiche d'un article et à la fenêtre « Groupe » (décision de Jérôme du 06/12/2026, Q3) : logique pure, aucun réseau ni écran.
// Un test par critère, le nom commence par son numéro. Q3-1 l'écart (rouge dès 5 %) ; Q3-2 « en trop / an » ; Q3-3 la fiche rend toujours les mêmes chiffres qu'avant le partage ; Q3-4 UNE seule implémentation.
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { ecartDe, enTropDe } from '../js/modules/achatsarticles/comparaison-groupe-logique.js';
import { modeleFiche } from '../js/modules/achatsarticles/fiche-article-logique.js';

describe('Q3-1 l’écart d’un article plus cher que le moins cher', () => {
  test('Q3-1 100 € et 105 € : +5,0 %, fort (rouge dès 5 %) ; 104,90 € : +4,9 %, pas fort', () => {
    assert.deepEqual(ecartDe(105, 100), { euros: 5, pct: 5, fort: true });
    const e = ecartDe(104.9, 100);
    assert.equal(e.pct, 4.9);
    assert.equal(e.fort, false);
  });
  test('Q3-1 sans prix ou sans moins cher valable : null (la case dira « – ⓘ »)', () => {
    assert.equal(ecartDe(null, 100), null);
    assert.equal(ecartDe(105, 0), null);
    assert.equal(ecartDe(105, null), null);
    assert.equal(ecartDe(Number.NaN, 100), null);
  });
});

describe('Q3-2 « en trop / an » d’un article', () => {
  const comparaison = { idMin: 'b' };
  const carte = (o = {}) => ({ article_moins_cher_id: 'b', article_reference_id: 'R1', periode_mois: 12, surcout_an: 120, ...o });
  const base = { id: 'a', moinsCher: false, compare: true, comparaison, refId: 'R1', periodeMois: 12 };
  test('Q3-2 le moins cher : 0 €, même sans lecture de la base', () => {
    assert.deepEqual(enTropDe({ ...base, id: 'b', moinsCher: true, cartes: null }), { valeur: 0 });
  });
  test('Q3-2 même moins cher, même article interne, même période : le chiffre de la base, arrondi comme Prix et hausses', () => {
    assert.deepEqual(enTropDe({ ...base, cartes: new Map([['a', carte()]]) }), { valeur: 120, brut: 120 });
    assert.equal(enTropDe({ ...base, cartes: new Map([['a', carte({ surcout_an: 1234 })]]) }).valeur, 1200);
  });
  test('Q3-2 un autre moins cher, un autre groupe ou une autre période : « – ⓘ » (jamais un chiffre faux)', () => {
    for (const autre of [{ article_moins_cher_id: 'c' }, { article_reference_id: 'R2' }, { periode_mois: 24 }, { surcout_an: null }]) {
      assert.equal(enTropDe({ ...base, cartes: new Map([['a', carte(autre)]]) }).manque, true);
    }
    assert.equal(enTropDe({ ...base, cartes: new Map() }).manque, true);
  });
  test('Q3-2 la base n’a pas pu être lue : `lecture` le dit (la bulle n’est pas « pas assez de données ») ; un article non comparé : « – ⓘ »', () => {
    assert.deepEqual(enTropDe({ ...base, cartes: null }), { manque: true, lecture: true });
    assert.deepEqual(enTropDe({ ...base, compare: false, cartes: new Map([['a', carte()]]) }), { manque: true, lecture: false });
  });
});

describe('Q3-3 la fiche d’un article rend les mêmes chiffres qu’avant le partage du calcul', () => {
  const REF = { id: 'R1', nom: 'Planche', unite_reference: 'u' };
  const art = (id, prix) => ({ article: { id, designation: `Article ${id}`, reference: null, unite: 'u' }, fournisseur: `Four ${id}`, etat: 'valide', stats: { nbLignes: 1, dernierPrix: prix, derniereDate: null },
    reference: REF, rapprochement: { article_reference_id: 'R1', coefficient: 1, valide_le: '2026-03-01T10:00:00Z' }, poids: null });
  const liste = [art('b', 10), art('c', 10), art('a', 12)];
  const cartes = new Map([['a', { article_fournisseur_id: 'a', article_moins_cher_id: 'b', article_reference_id: 'R1', periode_mois: 12, surcout_an: 120 }]]);
  test('Q3-3 moins cher, écart de 20 % (fort) et « en trop » de 120 € pour le plus cher ; 0 € pour les moins chers', () => {
    const m = modeleFiche({ liste, refId: 'R1', lignes: [], surcouts: cartes, fenetre: null, periodeMois: 12 });
    const r = Object.fromEntries(m.membres.map((x) => [x.id, x]));
    assert.equal(r.a.ecart.pct, 20);
    assert.equal(r.a.ecart.fort, true);
    assert.equal(r.a.enTrop.valeur, 120);
    assert.equal(r.a.moinsCher, false);
    assert.equal(r.b.moinsCher, true);
    assert.equal(r.b.ecart, null);
    assert.deepEqual(r.b.enTrop, { valeur: 0 });
    assert.equal(m.resume.surcout.valeur, 120);
  });
  test('Q3-3 sans lecture de la base : « en trop » manque et le dit (lecture)', () => {
    const m = modeleFiche({ liste, refId: 'R1', lignes: [], surcouts: null, fenetre: null, periodeMois: 12 });
    assert.deepEqual(m.membres.find((x) => x.id === 'a').enTrop, { manque: true, lecture: true });
  });
});

describe('Q3-4 UNE seule implémentation du tableau', () => {
  const lire = (f) => readFileSync(new URL(`../js/modules/achatsarticles/${f}`, import.meta.url), 'utf8');
  test('Q3-4 la fiche et la fenêtre appellent les mêmes cellules (tableau-groupe.js) et le même calcul (comparaison-groupe-logique.js)', () => {
    const fiche = lire('fiche-article.js'), fenetre = lire('ecran-association.js'), logique = lire('fiche-article-logique.js');
    for (const f of [fiche, fenetre]) {
      assert.match(f, /from '\.\/tableau-groupe\.js'/);
      for (const nom of ['contenuFournisseur', 'contenuPrix', 'contenuEcart', 'contenuDepense', 'enTeteComparaison']) assert.match(f, new RegExp(nom));
      assert.doesNotMatch(f, /class: `fa-ecart/, 'la cellule de l’écart n’est écrite qu’une fois');
    }
    for (const f of [logique, fenetre]) { assert.match(f, /ecartDe/); assert.match(f, /enTropDe/); }
    // 23/12/2026 : la fenêtre garde « Surcoût sur un an » ; la fiche dit le coût de la hausse (la case des listes).
    assert.match(fenetre, /contenuEnTrop/);
    assert.match(fiche, /celluleCout\(coutArticle/);
  });
  test('Q3-4 la fenêtre n’a plus sa propre courbe en base 100 : la courbe est celle de la fiche (en euros à l’unité)', () => {
    assert.match(lire('ecran-association.js'), /enEuro: true/);
    assert.doesNotMatch(lire('ecran-association.js'), /noteDansInfo/);
  });
});

describe('Q3-5 premierDernier : le calcul reste (la ligne « Premier → dernier prix » est supprimée de l’écran le 19/12/2026, SIMPLIF-FICHE)', () => {
  const series = [
    { id: 'a', lettre: 'A', rang: 0, unite: 'm', points: [{ date: '2026-01-10', prix: 10 }, { date: '2026-03-10', prix: 11 }] },
    { id: 'b', lettre: 'B', rang: 1, unite: 'm', points: [{ date: '2026-02-10', prix: 12 }] },
    { id: 'c', lettre: 'C', rang: 2, unite: 'm', points: [] },
  ];
  test('Q3-5 +10,0 % pour 10 → 11 € ; une seule date d’achat : variation absente (« – ⓘ » à l’écran) ; sans achat : pas de ligne', async () => {
    const { premierDernier } = await import('../js/modules/achatsarticles/comparaison-groupe-logique.js');
    const l = premierDernier(series, { du: '2026-01-01', au: '2026-12-31' });
    assert.deepEqual(l.map((x) => [x.lettre, x.premier, x.dernier, x.pct]), [['A', 10, 11, 10], ['B', 12, 12, null]]);
  });
  test('Q3-5 un article masqué (décoché) disparaît, une date hors période aussi', async () => {
    const { premierDernier } = await import('../js/modules/achatsarticles/comparaison-groupe-logique.js');
    assert.deepEqual(premierDernier(series, { du: '2026-01-01', au: '2026-12-31' }, ['a']).map((x) => x.lettre), ['B']);
    assert.deepEqual(premierDernier(series, { du: '2026-02-01', au: '2026-12-31' }).map((x) => [x.lettre, x.pct]), [['A', null], ['B', null]]);
  });
});
