// Coût de la hausse sur les fiches (23/12/2026) : la bulle simple validée, les mois du graphique, le fichier exporté et les lectures. Données inventées, exemple à 100 €.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { entetesBulle, fichierDetail, lignesBulle, moisDuCout, optionMois, phraseCalculCout, titreBulle, totalDetail } from '../js/modules/achatscommun/cout-hausses-fiche.js';
import { lireCoutFournisseur, lireDetailCout } from '../js/modules/achatscommun/cout-hausses-fiche-donnees.js';
import { construireCsv } from '../js/modules/achatscommun/csv.js';

const net = (t) => String(t).replace(/\s/g, ' ');
const carnet = (id, x = {}) => ({ carnet_id: id, article_fournisseur_id: `a-${id}`, designation: `Article ${id}`, reference: `R-${id}`, etat: 'calcule', unite_normalisee: 'palette', prix_reference: 100, reference_date: '2024-11-01', total_euros: 140, nb_hors_unite: 0, ...x });
const achat = (id, carnetId, date, q, prix, montant, x = {}) => ({ ligne_id: id, carnet_id: carnetId, facture_id: `f-${id}`, date_achat: date, quantite: q, unite_normalisee: 'palette', prix_paye: prix, compte: true, montant, ...x });
const BLOC = { carnets: [carnet('k1', { designation: 'Bloc béton' })], lignes: [achat('2', 'k1', '2026-09-04', 10, 110, 100), achat('1', 'k1', '2026-06-12', 10, 104, 40)], factures: new Map([['f-1', 'FA-1'], ['f-2', 'FA-2']]) };

test('CFI-1 la bulle validée : titre, phrase, en-têtes, 40 € + 100 € = 140 €, du plus ancien au plus récent', () => {
  assert.equal(titreBulle(2026), 'Ce que les hausses t’ont coûté depuis le 1er janvier 2026');
  assert.equal(phraseCalculCout(2026), 'On compare chaque achat au prix de l’article au 1er janvier 2026.');
  assert.deepEqual(entetesBulle(2025), ['Mois', 'Article', 'Acheté', 'Prix au 1er janvier 2025', 'Prix payé', 'En plus']);
  assert.deepEqual(lignesBulle(BLOC).map((l) => [l.mois, l.article, l.achete, l.reference, l.paye, l.enPlus].map(net)), [
    ['Juin 2026', 'Bloc béton', '10 palette', '100,00 €', '104,00 €', '40 €'], ['Septembre 2026', 'Bloc béton', '10 palette', '100,00 €', '110,00 €', '100 €']]);
  assert.equal(totalDetail(BLOC), 140);
});

test('CFI-2 même mois, même article, même prix : une ligne, sommes au centime ; un prix différent : une autre ligne', () => {
  const d = { ...BLOC, lignes: [achat('1', 'k1', '2026-06-02', 1, 100.1, 0.1), achat('2', 'k1', '2026-06-20', 2, 100.1, 0.2), achat('3', 'k1', '2026-06-21', 1, 95, -5)] };
  const l = lignesBulle(d);
  assert.deepEqual(l.map((x) => net(x.enPlus)), ['0,30 €', '−5 €']);
  assert.deepEqual(l.map((x) => x.baisse), [false, true]);
  assert.equal(net(l[0].achete), '3 palette');
});

test('CFI-3 premier achat : la ligne le dit ; autre unité : « En plus » vide avec sa raison, jamais 0 ; aucun montant : total inconnu', () => {
  const d = { carnets: [carnet('k1', { etat: 'premier_achat', reference_date: '2026-03-12', total_euros: 0 }), carnet('k2', { total_euros: null })],
    lignes: [achat('1', 'k1', '2026-03-12', 1, 100, 0), achat('2', 'k1', '2026-04-12', 5, 3, null, { compte: false, unite_normalisee: 'kg' })], factures: new Map() };
  const [premier, autre] = lignesBulle(d);
  assert.equal(premier.note, 'prix du premier achat, le 12/03/26');
  assert.equal(net(premier.enPlus), '0 €');
  assert.equal(autre.enPlus, null);
  assert.match(autre.raison, /autre unité/);
  assert.equal(totalDetail(d), 0);
  assert.equal(totalDetail({ carnets: [carnet('k2', { total_euros: null })] }), null);
});

test('CFI-4 les mois : de janvier de la date choisie au mois en cours ; un mois sans achat est vide, une autre date de départ est ignorée ; une baisse descend en vert', () => {
  const m = (depart, mois, t) => ({ date_depart: depart, mois, total_euros: t });
  const lignes = [m('2025-01-01', '2025-06-01', 40), m('2025-01-01', '2026-02-01', -10), m('2026-01-01', '2026-02-01', 7)];
  const axe = moisDuCout(lignes, 2025, '2026-03-05');
  assert.equal(axe.length, 15);
  assert.deepEqual([axe[0], axe[5], axe[13], axe[14]], [{ mois: '2025-01', total: null }, { mois: '2025-06', total: 40 }, { mois: '2026-02', total: -10 }, { mois: '2026-03', total: null }]);
  assert.deepEqual(moisDuCout(lignes, 2026, '2026-03-05').map((x) => x.total), [null, 7, null]);
  const o = optionMois(axe, { hausse: 'orange', baisse: 'vert' });
  assert.equal(o.series[0].data[5].itemStyle.color, 'orange');
  assert.equal(o.series[0].data[13].itemStyle.color, 'vert');
  assert.equal(o.yAxis.min({ min: 5, max: 40 }), 0);
  assert.equal(o.yAxis.min({ min: -10, max: 40 }), -20);
  assert.equal(o.xAxis.data[0], 'janv.\n2025');
});

test('CFI-5 le fichier : un achat par ligne avec sa facture, le total, la remarque', () => {
  const f = fichierDetail(BLOC, { nom: 'Négoce Démo', annee: 2026, jour: '2026-12-23' });
  assert.equal(f.nom, 'cout-de-la-hausse-negoce-demo-depuis-2026-01-01-2026-12-23.csv');
  const csv = construireCsv(f.entetes, f.lignes);
  assert.match(csv, /12\/06\/26;FA-1;R-k1;Bloc béton;10,000;palette;100,00;104,00;40,00;\r\n/);
  assert.match(csv, /Total;;;;;;;;140,00;Coût de la hausse depuis le 01\/01\/26\r\n$/);
});

const client = (reponses) => { const demandes = []; return { demandes, lire: async (vue, d) => { demandes.push([vue, d]); const r = reponses[vue]; if (r instanceof Error) throw r; return r?.lignes ? r : { lignes: r ?? [], tronque: false }; } }; };

test('CFI-6 lire le bloc : les deux vues d’UN fournisseur ; l’une ratée, absente ou coupée : rien de partiel', async () => {
  const c = client({ v_carnets_hausses_fournisseurs: [{ date_depart: '2025-01-01' }], v_carnets_hausses_mois: [{ mois: '2025-06-01' }] });
  const r = await lireCoutFournisseur('f1', c);
  assert.deepEqual([r.lecture, r.lignes.length, r.mois.length], ['ok', 1, 1]);
  assert.ok(c.demandes.every(([, d]) => d.filtres[0].join() === 'fournisseur_id,eq,f1'));
  assert.deepEqual(await lireCoutFournisseur('f1', client({ v_carnets_hausses_mois: new Error('panne') })), { lecture: 'panne', lignes: [], mois: [] });
  assert.equal((await lireCoutFournisseur('f1', client({ v_carnets_hausses_mois: Object.assign(new Error('x'), { statut: 404, code: 'relation_inconnue' }) }))).lecture, 'absente');
  assert.equal((await lireCoutFournisseur('f1', client({ v_carnets_hausses_mois: { lignes: [], tronque: true } }))).lecture, 'trop');
});

test('CFI-7 lire le détail : la bonne date, les achats non archivés, les numéros de facture ; une lecture coupée lève une erreur ; sans carnet, rien d’autre n’est lu', async () => {
  const c = client({ v_carnets_hausses: BLOC.carnets, carnets_hausses_lignes: BLOC.lignes, factures: [{ id: 'f-1', numero: 'FA-1' }] });
  const d = await lireDetailCout({ articlesIds: ['a1', 'a2'], annee: 2025 }, c);
  assert.equal(d.factures.get('f-1'), 'FA-1');
  assert.deepEqual(c.demandes[0][1].filtres, [['article_fournisseur_id', 'in', ['a1', 'a2']], ['sorte', 'eq', 'annuel'], ['date_depart', 'eq', '2025-01-01']]);
  assert.deepEqual(c.demandes[1][1].filtres[1], ['archive_le', 'is', null]);
  await assert.rejects(lireDetailCout({ fournisseurId: 'f1', annee: 2025 }, client({ v_carnets_hausses: BLOC.carnets, carnets_hausses_lignes: { lignes: [], tronque: true } })));
  const sans = client({});
  await lireDetailCout({ fournisseurId: 'f1', annee: 2025 }, sans);
  assert.equal(sans.demandes.length, 1);
});
