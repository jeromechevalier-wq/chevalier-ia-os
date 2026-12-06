// Colonne « Surcoût sur un an » de « Tous les articles » : logique pure (aucun réseau, aucun écran). Un test par critère, le nom commence par son numéro.
//  S1 la case d'un article (montant de la carte, 0 € pour le moins cher, raisons) ; S2 la case d'un groupe (somme, jamais un total partiel) ; S3 le tri (plus grand d'abord, absent en dernier dans les deux sens) ;
//  S4 les textes ; S5 le fichier exporté ; S6 la lecture de toutes les cartes (plafond de pages, panne).
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { preparerSurcouts, surcoutArticle, surcoutGroupe, valeurTriSurcout, texteMontantSurcout, celluleExportSurcout, BULLES_SURCOUT } from '../js/modules/achatsarticles/surcout-liste.js';
import { trierArticles, lignesAssociations, triApresClicColonneArticle, CRITERES_TRI_ARTICLES } from '../js/modules/achatsarticles/logique.js';
import { articlesCsv } from '../js/modules/achatsarticles/export.js';
import { lireTousSurcoutsArticles } from '../js/modules/achatsarticles/donnees.js';

const REF = (id, nom) => ({ id, nom, unite_reference: 'u' });
const art = (id, etat = 'valide', extra = {}) => ({ article: { id, designation: `Article ${id}`, reference: null, unite: 'u' }, fournisseur: `F${id}`, etat, stats: { nbLignes: 1, dernierPrix: 10, derniereDate: null },
  reference: etat === 'valide' ? REF('R1', 'Groupe R1') : null, rapprochement: etat === 'valide' ? { coefficient: 1 } : null, poids: null, ...extra });
const carte = (id, surcout_an, moins = null) => [id, { article_fournisseur_id: id, periode_mois: 12, article_reference_id: 'R1', article_moins_cher_id: moins, surcout_an }];
// a1 : 250 € en trop ; a2 : le moins cher (carte sans chiffre, désigné par a1 et a3) ; a3 : 40 € ; a4 : validé mais sans carte ; a5 : suggéré
const LUS = preparerSurcouts(new Map([carte('a1', 250, 'a2'), carte('a2', null, null), carte('a3', 40, 'a2')]));

describe('S1. la case d’un article', () => {
  test('S1a. le montant de la carte (surcout_an), exact', () => {
    assert.deepEqual(surcoutArticle(art('a1'), LUS), { etat: 'montant', montant: 250 });
  });
  test('S1b. le moins cher du groupe coûte 0 € en trop (désigné par la carte d’un autre article)', () => {
    assert.deepEqual(surcoutArticle(art('a2'), LUS), { etat: 'montant', montant: 0 });
  });
  test('S1c. article validé sans carte ni chiffre : « incomplet » (raison, jamais une ligne perdue) ; article non rapproché : « non-groupe »', () => {
    assert.equal(surcoutArticle(art('a4'), LUS).etat, 'incomplet');
    assert.equal(surcoutArticle(art('a5', 'suggere'), LUS).etat, 'non-groupe');
    assert.equal(surcoutArticle(art('a6', 'a_rapprocher'), LUS).etat, 'non-groupe');
  });
  test('S1d. en lecture, lecture en échec, liste trop longue : trois états distincts, aucun montant', () => {
    assert.equal(surcoutArticle(art('a1'), undefined).etat, 'lecture');
    assert.equal(surcoutArticle(art('a1'), 'panne').etat, 'non-lu');
    assert.equal(surcoutArticle(art('a1'), 'trop').etat, 'trop');
  });
});

describe('S2. la case d’un groupe : la somme, jamais un total partiel', () => {
  test('S2a. somme des articles du groupe (250 + 0 + 40)', () => {
    assert.deepEqual(surcoutGroupe({ articles: [art('a1'), art('a2'), art('a3')] }, LUS), { etat: 'montant', montant: 290 });
  });
  test('S2b. un seul membre sans chiffre : « – » (incomplet-groupe), pas 250', () => {
    assert.equal(surcoutGroupe({ articles: [art('a1'), art('a4')] }, LUS).etat, 'incomplet-groupe');
  });
  test('S2c. en lecture / panne / trop : l’état de la lecture, pas une raison de groupe', () => {
    assert.equal(surcoutGroupe({ articles: [art('a1')] }, undefined).etat, 'lecture');
    assert.equal(surcoutGroupe({ articles: [art('a1')] }, 'panne').etat, 'non-lu');
    assert.equal(surcoutGroupe({ articles: [art('a1')] }, 'trop').etat, 'trop');
  });
});

describe('S3. le tri', () => {
  const liste = ['a3', 'a1', 'a4', 'a2'].map((id) => art(id));
  const val = (x) => valeurTriSurcout(surcoutArticle(x, LUS));
  const ids = (l) => l.map((x) => x.article.id);
  test('S3a. le critère existe, le premier clic va du plus grand au plus petit, le second inverse', () => {
    assert.equal(CRITERES_TRI_ARTICLES.find((c) => c.id === 'surcout')?.sens, 'desc');
    const t1 = triApresClicColonneArticle({ critere: 'designation', sens: 'asc' }, 'surcout');
    assert.deepEqual(t1, { critere: 'surcout', sens: 'desc' });
    assert.deepEqual(triApresClicColonneArticle(t1, 'surcout'), { critere: 'surcout', sens: 'asc' });
  });
  test('S3b. du plus grand au plus petit : 250, 40, 0, puis l’article sans chiffre en dernier', () => {
    assert.deepEqual(ids(trierArticles(liste, { critere: 'surcout', sens: 'desc' }, val)), ['a1', 'a3', 'a2', 'a4']);
  });
  test('S3c. dans l’autre sens, la valeur absente reste en dernier', () => {
    assert.deepEqual(ids(trierArticles(liste, { critere: 'surcout', sens: 'asc' }, val)), ['a2', 'a3', 'a1', 'a4']);
  });
  test('S3d. surcoût pas lu (toutes les valeurs absentes) : rien ne casse, tous les articles restent', () => {
    const r = trierArticles(liste, { critere: 'surcout', sens: 'desc' }, (x) => valeurTriSurcout(surcoutArticle(x, undefined)));
    assert.equal(r.length, 4);
  });
  test('S3e. les lignes « groupe » : triées par la somme, un groupe sans chiffre en dernier dans les deux sens', () => {
    const g = (id, ref, nom) => art(id, 'valide', { reference: REF(ref, nom) });
    const membres = [g('a1', 'R1', 'Gros'), g('a3', 'R1', 'Gros'), g('b1', 'R2', 'Petit'), g('b2', 'R2', 'Petit'), g('c1', 'R3', 'Inconnu'), g('c2', 'R3', 'Inconnu')];
    const lus = preparerSurcouts(new Map([carte('a1', 250, 'a3'), carte('a3', 0), carte('b1', 10, 'b2'), carte('b2', 0)]));
    const v = (l) => valeurTriSurcout(surcoutGroupe(l, lus));
    const crit = { article: '', prixDe: '', prixA: '', acheteDe: '', acheteA: '', fournisseurs: [], etats: [], tailles: [], poids: [] };
    const noms = (tri) => lignesAssociations(membres, crit, tri, v).map((l) => l.nom);
    assert.deepEqual(noms({ critere: 'surcout', sens: 'desc' }), ['Gros', 'Petit', 'Inconnu']);
    assert.deepEqual(noms({ critere: 'surcout', sens: 'asc' }), ['Petit', 'Gros', 'Inconnu']);
  });
});

describe('S4. les textes', () => {
  test('S4a. le montant est arrondi comme la fiche et précédé de « ≈ » ; zéro s’écrit « 0 € »', () => {
    const net = (t) => t.replace(/\s/g, ' ');
    assert.equal(net(texteMontantSurcout(0)), '0 €');
    assert.equal(net(texteMontantSurcout(247)), '≈ 250 €');
    assert.equal(net(texteMontantSurcout(1234)), '≈ 1 200 €');
  });
  test('S4b. chaque état sans montant a sa bulle, et une bulle n’est jamais vide', () => {
    for (const e of ['non-lu', 'trop', 'non-groupe', 'incomplet', 'incomplet-groupe']) assert.ok(BULLES_SURCOUT[e] && BULLES_SURCOUT[e].length > 10, e);
  });
});

describe('S5. le fichier exporté', () => {
  const liste = [art('a1'), art('a4')];
  const surcoutDe = (x) => celluleExportSurcout(surcoutArticle(x, LUS));
  test('S5a. deux colonnes de plus : le chiffre arrondi comme l’écran, et la remarque quand il manque', () => {
    const lignes = articlesCsv(liste, surcoutDe).split('\r\n');
    assert.ok(lignes[0].endsWith(';Surcoût sur un an;Remarque surcoût'));
    assert.ok(lignes[1].endsWith(';250;'));
    assert.ok(lignes[2].includes(';;Pas assez de données'));
  });
  test('S5b. sans fonction de surcoût (sauvegarde complète des Réglages) : le fichier d’avant, à l’identique', () => {
    assert.ok(!articlesCsv(liste).includes('Surcoût'));
  });
});

describe('S6. la lecture de toutes les cartes', () => {
  const client = (r) => ({ lire: async (vue, o) => { assert.equal(vue, 'v_hausses_cartes'); assert.equal(o.filtres, undefined); return r; } });
  test('S6a. une lecture complète rend la Map ; coupée par le plafond de pages : « trop » ; en échec : « panne » sans lever d’erreur', async () => {
    const m = await lireTousSurcoutsArticles(client({ lignes: [{ article_fournisseur_id: 'a1', surcout_an: '250', article_moins_cher_id: 'a2', periode_mois: 12 }], tronque: false }));
    assert.equal(m.get('a1').surcout_an, 250);
    assert.equal(await lireTousSurcoutsArticles(client({ lignes: [], tronque: true })), 'trop');
    assert.equal(await lireTousSurcoutsArticles({ lire: async () => { throw new Error('x'); } }), 'panne');
  });
});
