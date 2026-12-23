// Colonne « Surcoût sur un an » de « Tous les articles » : logique pure (aucun réseau, aucun écran). Un test par critère, le nom commence par son numéro.
//  S1 la case d'un article (garde-fous de la fiche : même groupe, même moins cher, même période ; prix égaux = 0 €) ; S2 la case d'un groupe (total, total partiel « au moins », jamais de chiffre inventé) ;
//  S3 le tri (plus grand d'abord, absent en dernier dans les deux sens) ; S4 les textes ; S5 le fichier exporté ; S6 la lecture de toutes les cartes (plafond de pages, panne).
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { calculerSurcouts, texteMontantSurcout, celluleExportSurcout, BULLES_SURCOUT } from '../js/modules/achatsarticles/surcout-liste.js';
import { construireArbre } from '../js/modules/achatsarticles/arbre.js';
import { criteresDeTri, triApresClic, trierAvecNegociation } from '../js/modules/achatsarticles/vue-negociations.js';
import { ANNEE_COUT, anneesDesCouts, coutArticle, coutGroupe, entetesCout, idCout, valeurCout } from '../js/modules/achatscommun/cout-hausses-liste.js';
import { articlesCsv } from '../js/modules/achatsarticles/export.js';
import { lireTousSurcoutsArticles } from '../js/modules/achatsarticles/donnees.js';

const REF = (id) => ({ id, nom: `Groupe ${id}`, unite_reference: 'u' });
const art = (id, prix, refId = null, etat = 'valide') => ({
  article: { id, designation: `Article ${id}`, reference: null, unite: 'u' }, fournisseur: `Four ${id}`, etat, stats: { nbLignes: 1, dernierPrix: prix, derniereDate: null },
  reference: refId ? REF(refId) : null, rapprochement: refId ? { article_reference_id: refId, coefficient: 1, valide_le: '2026-03-01T10:00:00Z' } : null, poids: null });
const carte = (id, { moins = null, surcout = null, ref = 'R1', periode = 12, prix = 10 } = {}) => [id, { article_fournisseur_id: id, periode_mois: periode, article_reference_id: ref, article_moins_cher_id: moins, surcout_an: surcout, prix_dernier: prix }];

// R1 : a2 et a3 à 10 €, a1 à 12 € (120 € en trop) ; R2 : prix égaux ; R3 : c2 (le plus cher) a son chiffre, c3 non ; R4 : aucun chiffre ; R5 : garde-fous ; R6 : un seul article validé
const LISTE = [
  art('a2', 10, 'R1'), art('a3', 10, 'R1'), art('a1', 12, 'R1'),
  art('b1', 10, 'R2'), art('b2', 10, 'R2'),
  art('c1', 10, 'R3'), art('c2', 14, 'R3'), art('c3', 12, 'R3'),
  art('d1', 10, 'R4'), art('d2', 12, 'R4'),
  art('e1', 10, 'R5'), art('e2', 12, 'R5'), art('e3', 12, 'R5'),
  art('f1', 10, 'R6'),
  art('g1', 10, null, 'suggere'), art('g2', 10, null, 'a_rapprocher'),
];
const CARTES = new Map([
  carte('a1', { moins: 'a2', surcout: 120, prix: 12 }), carte('a2'), carte('a3'),
  carte('b1', { ref: 'R2' }), carte('b2', { ref: 'R2' }),
  carte('c1', { ref: 'R3' }), carte('c2', { moins: 'c1', surcout: 100, ref: 'R3', prix: 14 }), // c3 : pas de carte
  carte('d1', { ref: 'R4' }), // d2 : pas de carte
  carte('e1', { ref: 'R5' }), carte('e2', { moins: 'e1', surcout: 50, ref: 'AUTRE', prix: 12 }), carte('e3', { moins: 'e1', surcout: 50, ref: 'R5', periode: 24, prix: 12 }),
]);
const C = calculerSurcouts(LISTE, CARTES, 12);
const x = (id) => LISTE.find((a) => a.article.id === id);
const grp = (id) => ({ referenceId: id, articles: LISTE.filter((a) => a.reference?.id === id) });

describe('S1. la case d’un article', () => {
  test('S1a. le montant de la carte (surcout_an), exact, quand la base compare le même moins cher, le même groupe et la même période', () => {
    assert.deepEqual(C.article(x('a1')), { etat: 'montant', montant: 120, partiel: false });
  });
  test('S1b. les moins chers (A = B = 10 €, C = 12 €) coûtent 0 € : leur carte n’a pas de chiffre, la comparaison de prix le dit', () => {
    assert.equal(C.article(x('a2')).montant, 0);
    assert.equal(C.article(x('a3')).montant, 0);
  });
  test('S1c. prix égaux dans le groupe (A = B = 10 €) : 0 € pour les deux', () => {
    assert.equal(C.article(x('b1')).montant, 0);
    assert.equal(C.article(x('b2')).montant, 0);
  });
  test('S1d. garde-fous de la fiche : carte d’un AUTRE groupe, ou d’une autre période : « – » avec la phrase de la fiche, jamais le chiffre de la carte', () => {
    assert.deepEqual(C.article(x('e2')), { etat: 'manque', bulle: BULLES_SURCOUT.article });
    assert.deepEqual(C.article(x('e3')), { etat: 'manque', bulle: BULLES_SURCOUT.article });
  });
  test('S1e. article groupé sans carte : « – » avec sa raison ; article non rapproché : « Pas de comparaison » ; groupe d’un seul article : rien à comparer', () => {
    assert.equal(C.article(x('c3')).etat, 'manque');
    assert.equal(C.article(x('g1')).bulle, BULLES_SURCOUT['non-groupe']);
    assert.equal(C.article(x('g2')).bulle, BULLES_SURCOUT['non-groupe']);
    assert.equal(C.article(x('f1')).bulle, BULLES_SURCOUT.seul);
  });
  test('S1f. en lecture, lecture en échec, liste trop longue : trois états distincts, aucun montant', () => {
    assert.equal(calculerSurcouts(LISTE, undefined, 12).article(x('a1')).etat, 'lecture');
    assert.equal(calculerSurcouts(LISTE, 'panne', 12).article(x('a1')).etat, 'non-lu');
    assert.equal(calculerSurcouts(LISTE, 'trop', 12).groupe(grp('R1')).etat, 'trop');
  });
});

describe('S2. la case d’un groupe : le total de la fenêtre et de la fiche', () => {
  test('S2a. A = B = 10 €, C = 12 € : le groupe vaut 120 € (le surcoût de C seul), non partiel', () => {
    assert.deepEqual(C.groupe(grp('R1')), { etat: 'montant', montant: 120, partiel: false });
  });
  test('S2b. prix égaux : 0 €', () => {
    assert.equal(C.groupe(grp('R2')).montant, 0);
    assert.equal(C.groupe(grp('R2')).partiel, false);
  });
  test('S2c. un fournisseur plus cher sans chiffre : le total PARTIEL (au moins 100 €), l’ⓘ nomme le fournisseur sans chiffre', () => {
    const g = C.groupe(grp('R3'));
    assert.equal(g.etat, 'montant');
    assert.equal(g.montant, 100);
    assert.equal(g.partiel, true);
    assert.ok(g.bulle.includes('Four c3'));
    assert.ok(g.bulle.includes('pas assez de données pour le calculer'));
  });
  test('S2d. aucun chiffre du plus cher : « – » avec la raison du groupe (pas de total inventé) ; garde-fous : carte d’un autre groupe = « – »', () => {
    assert.equal(C.groupe(grp('R4')).etat, 'manque');
    assert.equal(C.groupe(grp('R5')).etat, 'manque');
  });
});

// Étape 6 de la machine à calculer les hausses (23/12/2026) : la LISTE trie et exporte « Coût de la hausse depuis le 01/01/.. » à la place du surcoût. Les mêmes montants qu'en S1 et S2, lus dans les carnets.
const LUS = { lecture: 'ok', lignes: [['a1', '120', '12', '1000'], ['a2', '0', '0', '100'], ['c2', '100', '10', '1000'], ['b1', '-5', '-5', '100'], ['c3', null, null, null]]
  .map(([article_fournisseur_id, total_euros, pourcentage, depense_ht]) => ({ article_fournisseur_id, date_depart: `${ANNEE_COUT}-01-01`, etat: total_euros === null ? 'aucun_achat' : 'calcule', total_euros, pourcentage, depense_ht, nb_hors_unite: 0 })) };
const TRI = idCout(ANNEE_COUT);
describe('S3. le tri', () => {
  const val = (a, annee) => valeurCout(coutArticle(LUS, a.article.id, annee));
  const ids = (l) => l.map((a) => a.article.id);
  const sous = ['a1', 'a2', 'c2', 'c3', 'g1'].map(x);
  test('S3a. le critère existe, le premier clic va du plus grand au plus petit, le second inverse ; les anciens tris ne sont plus proposés', () => {
    assert.equal(criteresDeTri().find((c) => c.id === TRI)?.sens, 'desc');
    const t1 = triApresClic({ critere: 'designation', sens: 'asc' }, TRI);
    assert.deepEqual(t1, { critere: TRI, sens: 'desc' });
    assert.deepEqual(triApresClic(t1, TRI), { critere: TRI, sens: 'asc' });
    for (const id of ['surcout', 'hausse']) assert.ok(!criteresDeTri().some((c) => c.id === id), id);
  });
  test('S3b. du plus grand au plus petit : 120, 100, 0, puis les articles sans chiffre en dernier', () => {
    const r = ids(trierAvecNegociation(sous, { critere: TRI, sens: 'desc' }, undefined, val));
    assert.deepEqual(r.slice(0, 3), ['a1', 'c2', 'a2']);
    assert.deepEqual(r.slice(3).sort(), ['c3', 'g1']);
  });
  test('S3c. dans l’autre sens, les valeurs absentes restent en dernier', () => {
    const r = ids(trierAvecNegociation(sous, { critere: TRI, sens: 'asc' }, undefined, val));
    assert.deepEqual(r.slice(0, 3), ['a2', 'c2', 'a1']);
    assert.deepEqual(r.slice(3).sort(), ['c3', 'g1']);
  });
  test('S3d. coût pas lu (toutes les valeurs absentes) : rien ne casse, tous les articles restent', () => {
    assert.equal(trierAvecNegociation(sous, { critere: TRI, sens: 'desc' }, undefined, (a, annee) => valeurCout(coutArticle(undefined, a.article.id, annee))).length, 5);
  });
  test('S3e. les lignes « groupe » : triées par la somme de leurs articles, les groupes sans chiffre en dernier dans les deux sens', () => {
    const groupe = (g, annee) => valeurCout(coutGroupe(LUS, g.articles.map((a) => a.article.id), annee));
    const noms = (sens) => construireArbre({ liste: LISTE, passants: LISTE, tri: { critere: TRI, sens }, valeurCoutArticle: val, valeurCoutGroupe: groupe }).filter((n) => n.type === 'groupe').map((n) => n.id);
    const desc = noms('desc'), asc = noms('asc');
    assert.deepEqual(desc.slice(0, 3), ['R1', 'R3', 'R2']); // 120, 100, -5
    assert.deepEqual(asc.slice(0, 3), ['R2', 'R3', 'R1']);
    for (const r of [desc, asc]) for (const sans of ['R4', 'R5']) assert.ok(r.indexOf(sans) >= 3, `${sans} reste après les articles internes chiffrés`);
  });
});

describe('S4. les textes', () => {
  test('S4a. arrondi comme la fiche, « ≈ » + espace insécable ; zéro « 0 € » ; sous 0,50 € « moins de 1 € » ; partiel « au moins »', () => {
    assert.equal(texteMontantSurcout(0), '0 €');
    assert.equal(texteMontantSurcout(247), '≈ 250 €');
    assert.match(texteMontantSurcout(1234), /^≈ 1[\s  ]200 €$/);
    assert.equal(texteMontantSurcout(0.3), 'moins de 1 €');
    assert.equal(texteMontantSurcout(100, true), 'au moins ≈ 100 €');
  });
  test('S4b. chaque raison a sa bulle, jamais vide ; la liste trop longue ne dit pas « réessaie » (rien à réessayer)', () => {
    for (const [cle, t] of Object.entries(BULLES_SURCOUT)) assert.ok(t && t.length > 10, cle);
    assert.ok(!BULLES_SURCOUT.trop.includes('réessaie'));
  });
});

describe('S5. le fichier exporté', () => {
  const liste = [x('a1'), x('c3'), x('c2')];
  const lignes = articlesCsv(liste, { annees: [ANNEE_COUT], coutDe: (a, annee) => coutArticle(LUS, a.article.id, annee) }).split('\r\n');
  test('S5a. pour chaque date, le montant et le pourcentage ; la remarque quand ils manquent (colonnes vides, jamais 0)', () => {
    assert.ok(lignes[0].endsWith(`;${entetesCout([ANNEE_COUT]).join(';')};Remarque coût de la hausse`));
    assert.ok(lignes[1].endsWith(';120;12;'));
    assert.match(lignes[2], /;;;Coût de la hausse : Aucun achat depuis le 01\/01\/\d\d : rien à compter\.$/);
  });
  test('S5b. l’ancienne case (fenêtre « Groupe ») : au centime ; un total partiel garde son chiffre et dit pourquoi dans la remarque', () => {
    assert.equal(celluleExportSurcout({ etat: 'montant', montant: 247.456, partiel: false }).valeur, 247.46);
    const c = celluleExportSurcout(C.groupe(grp('R3')));
    assert.equal(c.valeur, 100);
    assert.ok(c.remarque.includes('Four c3'));
  });
  test('S5c. sans le coût des hausses (sauvegarde complète des Réglages) : le fichier d’avant, à l’identique ; les colonnes « Surcoût » et « Hausse » n’existent plus', () => {
    assert.ok(!articlesCsv(liste).includes('Coût de la hausse'));
    assert.doesNotMatch(lignes[0], /Surcoût|Hausse sur un an/);
    assert.deepEqual(anneesDesCouts(LUS), [ANNEE_COUT, ANNEE_COUT - 1]);
  });
});

describe('S6. la lecture de toutes les cartes', () => {
  const client = (r) => ({ lire: async (vue, o) => { assert.equal(vue, 'v_hausses_cartes'); assert.equal(o.filtres, undefined); assert.ok(o.colonnes.includes('prix_dernier')); return r; } });
  test('S6a. une lecture complète rend la Map (avec le dernier prix) ; coupée par le plafond de pages : « trop » ; en échec : « panne » sans lever d’erreur', async () => {
    const m = await lireTousSurcoutsArticles(client({ lignes: [{ article_fournisseur_id: 'a1', surcout_an: '250', article_moins_cher_id: 'a2', periode_mois: 12, prix_dernier: '12.5' }], tronque: false }));
    assert.equal(m.get('a1').surcout_an, 250);
    assert.equal(m.get('a1').prix_dernier, 12.5);
    assert.equal(await lireTousSurcoutsArticles(client({ lignes: [], tronque: true })), 'trop');
    assert.equal(await lireTousSurcoutsArticles({ lire: async () => { throw new Error('x'); } }), 'panne');
  });
});

// Suggestions de l'IA rangées dans l'arbre (14/12/2026) : la base ne compare que les articles validés ; la suggestion et l'article interne proposé disent pourquoi (« – ⓘ »).
describe('S7 suggestion de l’IA dans l’arbre', () => {
  const c = calculerSurcouts(LISTE, CARTES, 12);
  test('la case d’une suggestion dit que la base ne compare que les articles validés', () => {
    const x = { ...art('s1', 10, 'R7', 'suggere'), rapprochement: { article_reference_id: 'R7', coefficient: 1, valide_le: null } };
    assert.deepEqual(c.article(x), { etat: 'manque', bulle: BULLES_SURCOUT.suggestion });
  });
  test('un article interne proposé (aucun article validé) ne reçoit pas « n’a qu’un article validé »', () => {
    assert.deepEqual(c.groupe({ referenceId: 'R7', nbValides: 0 }), { etat: 'manque', bulle: BULLES_SURCOUT.suggestion });
    assert.deepEqual(c.groupe({ referenceId: 'R7' }), { etat: 'manque', bulle: BULLES_SURCOUT.seul }); // comme avant
  });
});

// Relecture du 14/12/2026 (I1) : jamais un chiffre qui contredit « le moins cher · à valider ». Un groupe MIXTE (validés + suggestion) :
//  - la suggestion est la moins chère : « – ⓘ » partout (articles validés et groupe), avec la raison ;
//  - la suggestion est plus chère : les validés gardent la base, le groupe dit « au moins » (la suggestion n'est pas encore comptée) ;
//  - vue « Rapprochés » (valideSeul) : strictement comme avant.
describe('I1 groupe mixte', () => {
  const sug = (id, prix, ref) => ({ ...art(id, prix, ref, 'suggere'), rapprochement: { article_reference_id: ref, coefficient: 1, valide_le: null } });
  const mixte = (prixSuggestion) => {
    const liste = [art('m1', 10, 'RM'), art('m2', 12, 'RM'), sug('m3', prixSuggestion, 'RM')];
    const cartes = new Map([carte('m1', { ref: 'RM' }), carte('m2', { moins: 'm1', surcout: 100, ref: 'RM', prix: 12 })]);
    return calculerSurcouts(liste, cartes, 12);
  };
  const g = { referenceId: 'RM', nbValides: 2 };
  test('la suggestion est la moins chère : « – ⓘ » avec la raison, pour chaque article validé et pour le groupe', () => {
    const c = mixte(9);
    for (const id of ['m1', 'm2']) assert.deepEqual(c.article(art(id, 10, 'RM')), { etat: 'manque', bulle: BULLES_SURCOUT.moinsCherSuggere });
    assert.deepEqual(c.groupe(g), { etat: 'manque', bulle: BULLES_SURCOUT.moinsCherSuggere });
  });
  test('la suggestion est plus chère : les validés gardent le chiffre de la base, le groupe dit « au moins »', () => {
    const c = mixte(15);
    assert.deepEqual(c.article(art('m2', 12, 'RM')), { etat: 'montant', montant: 100, partiel: false });
    const r = c.groupe(g);
    assert.equal(r.etat, 'montant'); assert.equal(r.montant, 100); assert.equal(r.partiel, true);
    assert.match(r.bulle, /suggestion de l’IA n’est pas encore compté/);
  });
  test('vue « Rapprochés » (valideSeul) : comme avant, le total des validés, sans « au moins »', () => {
    assert.deepEqual(mixte(9).groupe({ ...g, valideSeul: true }), { etat: 'montant', montant: 100, partiel: false });
    assert.deepEqual(mixte(15).groupe({ ...g, valideSeul: true }), { etat: 'montant', montant: 100, partiel: false });
  });
});
