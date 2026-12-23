// Machine à calculer les hausses, étape 4 (22/12/2026) : la partie pure de l'écran de négociation qui lit les carnets, et leur lecture (négociations, lignes, factures, carnets de l'année).
// Données inventées, exemple des dessins : enduit 200 €, panneau 300 €, total 500 € ; enjeu 660 € + 600 €. Aucun réseau.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { resumeCarteFiche } from '../js/modules/achatscommun/negociation-fournisseur-ecran.js';
import * as E from '../js/modules/achatscommun/negociation-carnets-ecran.js';
import { lireAvoirsDecisions, lireCarnetsNegociations, lireCarnetsAnnuels } from '../js/modules/achatscommun/negociation-carnets-donnees.js';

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

/** Une ligne de v_enjeux_hausses (170) : l'exemple à 300 €. */
const enjeu = (x = {}) => ({ article_fournisseur_id: 'h1', etat: 'hausse', unite_normalisee: 'palette', origine_avant: 'achat', prix_avant: '100.0000', date_avant: '2025-11-03', facture_avant_numero: 'FA-12', nb_factures_avant: 1,
  prix_actuel: '102.0000', date_actuel: '2026-11-23', quantite_12_mois: '150', enjeu_an: '300.00', ...x });
const lusEnjeux = (l) => ({ lecture: 'ok', parArticle: new Map(), enjeux: { lecture: 'ok', parArticle: new Map(l ? [['h1', l]] : []) } });

test('170 l’explication : le prix d’avant et sa facture, le prix d’aujourd’hui, la différence, la quantité, la multiplication ; une phrase par ligne', () => {
  const e = E.enjeuADecider(lusEnjeux(enjeu()), 'h1');
  assert.equal(ns(e.texte), '≈ 300 €');
  assert.equal(ns(e.court), '2,00 € de plus × 150 palettes');
  assert.deepEqual(e.aCote.split('\n').map(ns), ['Avant la hausse : 100,00 € / palette (facture FA-12 du 03/11/25).', 'Aujourd’hui : 102,00 € / palette (achat du 23/11/26).', 'C’est 2,00 € de plus par palette.',
    'Tu achètes 150 palettes en 12 mois : 2,00 € × 150 = 300,00 € de plus par an.', 'C’est une estimation, pour toi seulement.']);
});

test('170 l’explication dans les cas particuliers : prix obtenu, plusieurs factures, numéro pas lu, prix à 4 décimales, une seule unité ; jamais « dernier prix » ni « prix moyen »', () => {
  const dire = (x) => ns(E.enjeuADecider(lusEnjeux(enjeu(x)), 'h1').aCote).replaceAll('\n', ' ');
  assert.match(dire({ origine_avant: 'prix_obtenu', date_avant: '2026-11-04', facture_avant_numero: null, nb_factures_avant: null }), /\(prix obtenu en négociation le 04\/11\/26\)/);
  assert.match(dire({ nb_factures_avant: 2 }), /\(2 factures du 03\/11\/25\)/);
  assert.match(dire({ facture_avant_numero: null }), /\(facture sans numéro lu du 03\/11\/25\)/);
  assert.match(dire({ prix_avant: '1.1802', prix_actuel: '1.1854', quantite_12_mois: '1000', enjeu_an: '5.20', unite_normalisee: 'kg' }), /1,1802 € \/ kg.*1,1854 € \/ kg.*0,0052 € × 1 000 = 5,20 €/);
  assert.match(dire({ quantite_12_mois: '1', enjeu_an: '2.00' }), /1 palette en 12 mois/);
  assert.match(dire({ etat: 'pas_en_hausse', prix_actuel: '99', enjeu_an: '0' }), /Le prix n’est pas plus haut qu’avant/);
  for (const x of [{}, { origine_avant: 'prix_obtenu' }, { nb_factures_avant: 2 }]) assert.doesNotMatch(dire(x), /dernier prix|prix moyen|1er janvier/i);
});

test('170 un enjeu qui manque dit pourquoi, jamais 0 ; base sans 170 et panne : deux raisons ; le coût depuis janvier reste', () => {
  const vide = { enjeu_an: null };
  assert.match(E.enjeuADecider(lusEnjeux(enjeu({ ...vide, etat: 'sans_quantite' })), 'h1').raison, /Aucun achat depuis 12 mois/);
  assert.match(E.enjeuADecider(lusEnjeux(enjeu({ ...vide, etat: 'sans_prix_avant' })), 'h1').raison, /rien à comparer/);
  assert.match(E.enjeuADecider(lusEnjeux(null), 'h1').raison, /Aucun achat retrouvé/);
  const annuels = (lecture) => ({ lecture: 'ok', depuis: '2026-01-01', parArticle: new Map([['h1', carnet('x', { total_euros: '120' })]]), enjeux: { lecture, parArticle: new Map() } });
  assert.match(E.enjeuADecider(annuels('absente'), 'h1').raison, /pas encore installé/);
  assert.match(E.enjeuADecider(annuels('panne'), 'h1').raison, /n’a pas pu être lu/);
  assert.equal(ns(E.totauxADecider(annuels('panne'), ['h1']).montant.texte), '120,00 €');
});

test('170 une négociation : l’explication part de SON prix de référence et cite sa facture', () => {
  const l = lus([carnet('a', { prix_reference: '100', dernier_prix: '104', unite_normalisee: 'u', origine_reference: 'dernier_prix', reference_date: '2026-05-05', reference_facture_id: 'f0' })]);
  l.factures = new Map([['f0', { numero: 'FA-488' }]]);
  const e = E.enjeuDe(l, 'a');
  assert.match(ns(e.aCote).replaceAll('\n', ' '), /^Prix de référence : 100,00 € \/ unité \(facture FA-488 du 05\/05\/26\)\. Aujourd’hui : 104,00 € \/ unité\..*4,00 € × 165 = 660,00 € de plus par an/);
  assert.match(ns(E.enjeuDe(lus([carnet('a', { prix_reference: '100', dernier_prix: '104', origine_reference: 'tape' })]), 'a').aCote), /\(le prix que tu as tapé\)/);
});

test('EN-17 « À décider » : coût depuis janvier et enjeu, article sans carnet compté à part', () => {
  const annuels = { lecture: 'ok', depuis: '2026-01-01', parArticle: new Map([['h1', carnet('x', { total_euros: '120', enjeu_an: '0' })], ['h2', carnet('y', { total_euros: '80.5', enjeu_an: '0' })]]),
    enjeux: { lecture: 'ok', parArticle: new Map([['h1', enjeu()], ['h2', enjeu({ enjeu_an: '700', quantite_12_mois: '350' })]]) } }; // 170 : l'enjeu ne vient plus du carnet de l'année (0 € après le 1er janvier)
  const t = E.totauxADecider(annuels, ['h1', 'h2', 'h3']);
  assert.equal(ns(t.montant.texte), '200,50 €');
  assert.equal(ns(t.enjeu.texte), '≈ 1 000 €');
  assert.equal(t.montant.sans, 1);
  assert.equal(ns(E.TEXTES_CARNETS_ECRAN.titreADecider), 'À décider : coût de la hausse récente');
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
  const de = (vue) => c.appels.filter(([v]) => v === vue);
  assert.deepEqual([de('v_carnets_hausses').length, de('v_enjeux_hausses').length, c.appels.length], [3, 3, 6]); // 170 : l'enjeu, par les mêmes paquets
  assert.ok(!de('v_carnets_hausses')[0][1].colonnes.includes('enjeu_an'), 'l’ancien enjeu (depuis le 1er janvier) n’est plus lu');
  assert.ok(!JSON.stringify(de('v_enjeux_hausses')).includes('date_depart'), 'l’enjeu ne dépend pas de l’année');
  const sans = await lireCarnetsAnnuels(['h1'], client({ v_carnets_hausses: [carnet('x', { article_fournisseur_id: 'h1' })], v_enjeux_hausses: () => { throw erreur(404, 'relation_inconnue'); } }));
  assert.deepEqual([sans.lecture, sans.parArticle.size, sans.enjeux.lecture], ['ok', 1, 'absente'], 'base sans 170 : le coût depuis janvier reste');
  const vide = client({});
  assert.equal((await lireCarnetsAnnuels([], vide)).lecture, 'ok');
  assert.equal(vide.appels.length, 0);
});

// ------------------------------------------------------------------ 23/12/2026 : la carte « Négociations » de la fiche dit le même enjeu que l'écran Négociations
test('40-6 la carte de la fiche = la somme des deux « Enjeu par an » de l’écran Négociations, jamais un autre calcul ; un montant inconnu est dit, jamais compté 0', () => {
  const enjeux = (l) => ({ enjeux: { lecture: 'ok', parArticle: new Map(l.map((x) => [x.article_fournisseur_id, x])) } });
  const annuels = enjeux([{ article_fournisseur_id: 'x', etat: 'hausse', prix_avant: '100', prix_actuel: '102', quantite_12_mois: '150', enjeu_an: '300' }, { article_fournisseur_id: 'y', etat: 'sans_quantite', enjeu_an: null }]);
  const enCours = E.totauxEnCours(lus(DEUX()), ['a', 'b']);
  const de = (articles, lu = true) => resumeCarteFiche({ nbEnCours: 2, chiffres: E.chiffresCarte({ lu, enCours, aDecider: E.totauxADecider(annuels, articles) }) });
  const tout = de(['x']);
  assert.deepEqual(tout.parties, ['2 en cours', '1 hausse à décider']);
  assert.equal(ns(tout.enJeu.texte), '1 560 € / an en jeu'); // 660 + 600 + 300
  assert.equal(tout.enJeu.bulle, null);
  const partiel = de(['x', 'y']);
  assert.equal(ns(partiel.enJeu.texte), '1 560 € / an en jeu');
  assert.match(partiel.enJeu.bulle, /^1 article sans calcul : Aucun achat depuis 12 mois.*[^.]\.$/);
  assert.equal(de(['x'], false).enJeu, null);
  // Base sans les carnets, ou lecture en panne : « – ⓘ » avec la raison de l'écran, jamais 0 € ni l'ancien calcul.
  const sans = resumeCarteFiche({ nbEnCours: 1, chiffres: E.chiffresCarte({ lu: true, enCours: E.totauxEnCours({ lecture: 'absente' }, ['a']), aDecider: E.totauxADecider(null, []) }) });
  assert.equal(sans.enJeu.texte, null);
  assert.match(sans.enJeu.manque, /pas encore installé.*[^.]\.$/);
});
test('40-6 la carte ne lit ni les achats ni les factures des carnets : une seule lecture, le même enjeu', async () => {
  const vues = [];
  const client = { lire: async (vue) => { vues.push(vue); return { lignes: vue === 'v_carnets_negociations' ? DEUX() : [] }; } };
  const r = await lireCarnetsNegociations('f-a', client, { sansAchats: true });
  assert.deepEqual(vues, ['v_carnets_negociations']);
  assert.equal(r.lecture, 'ok');
  assert.equal(E.totauxEnCours(r, ['a', 'b']).enjeu.valeur, 1260);
});

// ------------------------------------------------------------------ Étape 7 des hausses (spec § 3.2) : « … € de hausses en négociation »
test('EP7-1 la carte dit la somme des avoirs demandés des négociations en cours, la même que la case de gauche de l’écran Négociations', () => {
  const enCours = E.totauxEnCours(lus(DEUX()), ['a', 'b']);
  const r = resumeCarteFiche({ chiffres: E.chiffresCarte({ lu: true, enCours, aDecider: E.totauxADecider(null, []) }) });
  assert.equal(r.enNegociation.texte, `${enCours.montant.texte} de hausses en négociation`);
  assert.equal(ns(r.enNegociation.texte), '500,00 € de hausses en négociation');
  assert.equal(r.enNegociation.bulle, null);
});
test('EP7-2 montant inconnu : la raison, jamais 0 ; en partie inconnu : le montant et sa bulle ; rien en cours : rien ; avoir nul : « Pas d’avoir demandé »', () => {
  const carte = (carnets, ids) => resumeCarteFiche({ chiffres: E.chiffresCarte({ lu: true, enCours: E.totauxEnCours(carnets, ids), aDecider: { nb: 1, montant: {}, enjeu: { valeur: 5, sans: 0, raisons: [] } } }) }).enNegociation;
  const absente = carte({ lecture: 'absente' }, ['a']);
  assert.deepEqual([absente.texte, absente.bulle], [null, null]);
  assert.match(absente.manque, /pas encore installé/);
  const partiel = carte(lus(DEUX()), ['a', 'b', 'inconnue']);
  assert.equal(ns(partiel.texte), '500,00 € de hausses en négociation');
  assert.match(partiel.bulle, /^1 article sans calcul : .*pas de carnet/);
  assert.equal(carte(lus(DEUX()), []), null);
  assert.equal(carte(lus(DEUX().map((c) => ({ ...c, total_euros: '-60' }))), ['a', 'b']).texte, 'Pas d’avoir demandé');
});
test('EP8-8 les avoirs des bandeaux d’une facture : une lecture par paquet de décisions, rien sans décision, jamais d’erreur levée', async () => {
  const appels = [];
  const c = { lire: async (vue, o) => { appels.push([vue, o.filtres]); return { lignes: DEUX() }; } };
  const r = await lireAvoirsDecisions(['a', 'b'], c);
  assert.deepEqual([r.lecture, r.lignes.length], ['ok', 2]);
  assert.deepEqual(appels, [['v_carnets_negociations', [['decision_id', 'in', ['a', 'b']]]]]);
  await lireAvoirsDecisions([], c);
  assert.equal(appels.length, 1);
  assert.equal((await lireAvoirsDecisions(['a'], { lire: async () => { throw erreur(404, 'relation_inconnue'); } })).lecture, 'absente');
  assert.deepEqual(await lireAvoirsDecisions(['a'], { lire: async () => ({ lignes: [], tronque: true }) }), { lecture: 'panne', lignes: [] });
});
