// Machine à calculer les hausses, étape 4 (22/12/2026) : la partie pure de l'écran de négociation qui lit les carnets, et leur lecture (négociations, lignes, factures, carnets de l'année).
// Données inventées, exemple des dessins : enduit 200 €, panneau 300 €, total 500 € ; enjeu 660 € + 600 €. Aucun réseau.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as E from '../js/modules/achatscommun/negociation-carnets-ecran.js';
import { lireCarnetsNegociations, lireCarnetsAnnuels } from '../js/modules/achatscommun/negociation-carnets-donnees.js';

const ns = (t) => String(t ?? '').replace(/[\u202f\u00a0]/g, ' ');
const carnet = (id, x = {}) => ({ decision_id: id, carnet_id: `k-${id}`, etat: 'ouvert', date_reference: '2026-06-12', unite_normalisee: 'u', prix_reference: '100', origine_reference: 'dernier_prix', reference_facture_id: 'f0', reference_date: '2026-05-05', total_euros: '200', pourcentage: '4',
  nb_hors_unite: 0, copie_le: null, copie_total_euros: null, quantite_12_mois: '165', enjeu_an: '660', ...x });
const lus = (carnets, plus = {}) => ({ lecture: 'ok', complet: true, parDecision: new Map(carnets.map((c) => [c.decision_id, c])), lignes: new Map(), factures: new Map(), ...plus });
const DEUX = () => [carnet('a'), carnet('b', { total_euros: '300', quantite_12_mois: '50', enjeu_an: '600' })];

test('EN-5 et EN-17 : les deux totaux des négociations en cours, 500,00 € et ≈ 1 260 € ; aucun article : 0 €', () => {
  const t = E.totauxEnCours(lus(DEUX()), ['a', 'b']);
  assert.equal(ns(t.montant.texte), '500,00 €');
  assert.equal(ns(t.enjeu.texte), '≈ 1 260 €');
  const vide = E.totauxEnCours(lus([]), []);
  assert.equal(ns(vide.montant.texte), '0 €');
  assert.equal(ns(vide.enjeu.texte), '0 €');
});

test('EN-13 : sans carnet, prix de référence inconnu, base pas à jour, panne : jamais 0, chacun avec sa raison ; un article inconnu à côté d’un connu est compté à part', () => {
  const c = lus([carnet('a'), carnet('b', { carnet_id: null, etat: 'sans_carnet', total_euros: null, enjeu_an: null })]);
  const b = E.avoirDe(c, 'b');
  assert.equal(b.valeur, null);
  assert.match(b.raison, /pas de carnet/);
  const t = E.totauxEnCours(c, ['a', 'b']);
  assert.equal(ns(t.montant.texte), '200,00 €');
  assert.equal(t.montant.sans, 1);
  assert.match(E.bulleTotal('Phrase.', t.montant), /^Phrase\. 1 article sans calcul : .*pas de carnet/);
  assert.equal(E.totauxEnCours(c, ['b']).montant.texte, null);
  assert.match(E.avoirDe({ lecture: 'absente' }, 'a').raison, /pas encore installé/);
  assert.match(E.avoirDe({ lecture: 'panne' }, 'a').raison, /n'a pas pu être lu/);
  assert.match(E.avoirDe(null, 'a').raison, /n'a pas pu être lu/);
});

test('EN-13 base sans la migration 162 : l’avoir est là, l’enjeu dit qu’il n’est pas installé ; avec elle, quantité inconnue : une autre raison', () => {
  const sans = [carnet('a', { enjeu_an: undefined, quantite_12_mois: undefined })];
  assert.equal(ns(E.avoirDe(lus(sans, { complet: false }), 'a').texte), '200,00 €');
  assert.equal(E.enjeuDe(lus(sans, { complet: false }), 'a').raison, E.TEXTES_CARNETS_ECRAN.enjeuPasInstalle);
  assert.notEqual(E.enjeuDe(lus([carnet('a', { enjeu_an: null })]), 'a').raison, E.TEXTES_CARNETS_ECRAN.enjeuPasInstalle);
});

test('EN-13 un achat dans une autre unité : le montant reste, la bulle parle en mots (« unité », pas « u »)', () => {
  const c = lus([carnet('a', { nb_hors_unite: 1 })], { lignes: new Map([['k-a', [{ compte: false, unite_normalisee: 'm2', date_achat: '2026-09-04' }]]]) });
  const m = E.avoirDe(c, 'a');
  assert.equal(m.valeur, 200);
  assert.equal(m.aCote, '1 achat non compté : facturé en m² au lieu d’unité le 04/09/26.');
});

test('EN-14 un avoir négatif (−60 €) : « Pas d’avoir demandé », il n’enlève rien aux autres (500,00 €)', () => {
  const c = lus([...DEUX(), carnet('m', { total_euros: '-60' })]);
  assert.match(E.avoirDe(c, 'm').texte, /^Pas d.avoir demandé$/);
  assert.equal(ns(E.totauxEnCours(c, ['a', 'b', 'm']).montant.texte), '500,00 €');
  assert.match(E.totauxEnCours(c, ['m']).montant.texte, /^Pas d.avoir demandé$/);
});

test('EN-10 « Montant changé » : une phrase par copie, les articles copiés ensemble comparés ensemble ; montant inconnu ou inchangé : rien', () => {
  const le = '2026-12-22T09:00:00Z';
  const deux = (total, x = {}) => lus([carnet('a', { copie_le: le, copie_total_euros: '200', total_euros: total, ...x }), carnet('b', { copie_le: le, copie_total_euros: '300', total_euros: '300' })]);
  assert.deepEqual(E.montantsChanges(deux('150'), ['a', 'b']).map(ns), ['Montant changé depuis la copie du message du 22/12 : 500,00 € → 450,00 €']);
  assert.deepEqual(E.montantsChanges(deux('200'), ['a', 'b']), []);
  assert.deepEqual(E.montantsChanges(deux(null), ['a', 'b']), []);
  assert.deepEqual(E.montantsChanges(deux('150', { copie_total_euros: null }), ['a', 'b']), []);
  assert.deepEqual(E.montantsChanges({ lecture: 'panne' }, ['a']), []);
});

test('EN-11 les factures d’un carnet : celle du prix de référence puis les achats comptés ; un prix tapé ne cite pas de facture de référence', () => {
  const lignes = new Map([['k-a', [{ compte: true, facture_id: 'f2', date_achat: '2026-07-10' }, { compte: true, facture_id: 'f1', date_achat: '2026-06-12' }, { compte: false, facture_id: 'f3', date_achat: '2026-08-01' }]]]);
  const factures = new Map([['f0', { numero: 'FA-0' }], ['f1', { numero: 'FA-1' }]]);
  assert.deepEqual(E.facturesDuCarnet(lus([carnet('a')], { lignes, factures }), 'a').map((f) => [f.factureId, f.numero]), [['f0', 'FA-0'], ['f1', 'FA-1'], ['f2', null]]);
  assert.deepEqual(E.facturesDuCarnet(lus([carnet('a', { origine_reference: 'tape' })], { lignes, factures }), 'a').map((f) => f.factureId), ['f1', 'f2']);
});

test('EN-17 « À décider » : coût depuis janvier et enjeu, article sans carnet compté à part', () => {
  const annuels = { lecture: 'ok', complet: true, depuis: '2026-01-01', parArticle: new Map([['h1', carnet('x', { total_euros: '120', enjeu_an: '300' })], ['h2', carnet('y', { total_euros: '80.5', enjeu_an: '700' })]]) };
  const t = E.totauxADecider(annuels, ['h1', 'h2', 'h3']);
  assert.equal(ns(t.montant.texte), '200,50 €');
  assert.equal(ns(t.enjeu.texte), '≈ 1 000 €');
  assert.equal(t.montant.sans, 1);
  assert.equal(ns(E.TEXTES_CARNETS_ECRAN.titreADecider('2026-01-01')), 'Hausses à décider depuis le 01/01/26');
});

// ---------------------------------------------------------------- la lecture
const erreur = (statut, code) => Object.assign(new Error('refus simulé'), { statut, status: statut, code });
/** Un faux client : `reponses[vue]` = lignes, ou une fonction (options) qui rend des lignes ou lève. */
const client = (reponses) => { const appels = []; return { appels, lire: async (vue, o) => { appels.push([vue, o]); const r = reponses[vue]; return { lignes: typeof r === 'function' ? r(o) : r ?? [], tronque: false }; } }; };

test('EN-22 la lecture : négociations, puis lignes et factures ; aucun carnet : aucune autre lecture', async () => {
  const c = client({ v_carnets_negociations: DEUX(), carnets_hausses_lignes: [{ carnet_id: 'k-a', facture_id: 'f1', compte: true }], factures: [{ id: 'f1', numero: 'FA-1', fichier_path: 'x/1.pdf' }] });
  const r = await lireCarnetsNegociations('f-a', c);
  assert.equal(r.lecture, 'ok');
  assert.equal(r.complet, true);
  assert.equal(r.parDecision.size, 2);
  assert.equal(r.lignes.get('k-a').length, 1);
  assert.deepEqual(r.factures.get('f1'), { numero: 'FA-1', chemin: 'x/1.pdf' });
  const vide = client({ v_carnets_negociations: [] });
  assert.equal((await lireCarnetsNegociations('f-a', vide)).lecture, 'ok');
  assert.equal(vide.appels.length, 1);
});

test('EN-22 une panne sur les lignes : « panne », rien n’est montré à moitié', async () => {
  const r = await lireCarnetsNegociations('f-a', client({ v_carnets_negociations: DEUX(), carnets_hausses_lignes: () => { throw erreur(500); } }));
  assert.equal(r.lecture, 'panne');
});

test('EN-17 les carnets de l’année : par paquets, depuis le 1er janvier de Paris ; aucun article : aucune lecture', async () => {
  const ids = Array.from({ length: 170 }, (_, i) => `h${i}`);
  const c = client({ v_carnets_hausses: [] });
  const r = await lireCarnetsAnnuels(ids, c, new Date('2026-12-31T23:30:00Z')); // à Paris, on est déjà le 01/01/2027
  assert.equal(r.depuis, '2027-01-01');
  assert.equal(c.appels.length, 3);
  const vide = client({});
  assert.equal((await lireCarnetsAnnuels([], vide)).lecture, 'ok');
  assert.equal(vide.appels.length, 0);
});
