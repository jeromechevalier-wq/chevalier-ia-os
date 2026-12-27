// Machine à calculer les hausses, étape 4, partie sans écran : le message au fournisseur composé d'après les carnets de négociation. Logique pure, données inventées, exemples à 100 €.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { messageCarnets } from '../js/modules/achatscommun/negociation-message-carnets.js';

const plat = (s) => s.replace(/[\u202f\u00a0]/g, ' ');
const NUMEROS = new Map([['f0', 'FA-2026-0545'], ['f1', 'FA-2026-0811'], ['f2', 'FA-2026-1010'], ['f3', 'FA-2026-1077'], ['f4', 'FA-2026-1190'], ['g0', 'FA-2026-0488'], ['g1', 'FA-2026-1204']]);
/** Un achat tel que la base le range dans carnets_hausses_lignes. */
const achat = (facture, jour, quantite, prix, ecart, extra = {}) => ({
  ligne_id: `l-${facture}`, facture_id: facture, date_achat: jour, facture_arrivee_le: `${jour}T08:00:00Z`, quantite: String(quantite), prix_paye: String(prix), compte: true, raison: null,
  ecart_unitaire: String(ecart), montant: String(Math.round(quantite * ecart * 100) / 100), archive_le: null, ...extra,
});
const article = (id, designation, reference, carnet, lignes) => ({
  id, ligne: { designation, reference_fournisseur: reference }, lignes,
  carnet: { etat: 'calcule', unite_normalisee: 'unité', prix_reference: '100', origine_reference: 'achat', dernier_prix: lignes.at(-1)?.prix_paye ?? null,
    total_euros: String(lignes.reduce((s, l) => s + (l.compte ? Number(l.montant) : 0), 0)), ...carnet },
});
const ENDUIT = (carnet = {}) => article('d1', 'Enduit de façade gris 25 kg', 'EF-2504', { reference_facture_id: 'f0', reference_date: '2026-05-05', ...carnet },
  [achat('f1', '2026-06-12', 50, 104, 4), achat('f2', '2026-09-18', 30, 100, 0), achat('f3', '2026-10-02', 20, 95, -5), achat('f4', '2026-11-14', 25, 104, 4)]);
const PANNEAU = (carnet = {}) => article('d2', 'Panneau isolant 120 × 40', 'PI-120', { reference_facture_id: 'g0', reference_date: '2026-04-20', ...carnet }, [achat('g1', '2026-09-18', 25, 112, 12)]);
/** Que des baisses : 10 × −5 = −50 €. */
const TUILE = (carnet = {}) => article('d3', 'Tuile plate', 'TP-96', { reference_facture_id: 'f0', reference_date: '2026-05-05', ...carnet }, [achat('f3', '2026-10-02', 10, 95, -5)]);
const composer = (articles, options = {}) => { const r = messageCarnets(articles, { entreprise: 'Entreprise Test', numeros: NUMEROS, ...options }); return { ...r, texte: plat(r.texte) }; };

test('EN-1 deux articles : le message entier du modèle (200, 300, 500 €), le détail sous la signature', () => {
  const r = composer([ENDUIT(), PANNEAU()]);
  assert.equal(r.texte, [
    'Bonjour,', 'Nous avons relevé une hausse sur ces 2 articles.', 'Voir ci-dessous pour le détail du calcul des avoirs.', '',
    '1. Enduit de façade gris 25 kg (réf. EF-2504)',
    'Prix de référence : 100,00 € l’unité, facture FA-2026-0545 du 05/05/26',
    '12/06/26 : 104,00 € l’unité, facture FA-2026-0811, soit +4,0 %',
    '18/09/26 : 100,00 € l’unité, facture FA-2026-1010, pas d’écart',
    '02/10/26 : \u200795,00 € l’unité, facture FA-2026-1077, soit −5,0 %',
    '14/11/26 : 104,00 € l’unité, facture FA-2026-1190, soit +4,0 %',
    'Avoir demandé : 200,00 € HT', '',
    '2. Panneau isolant 120 × 40 (réf. PI-120)',
    'Prix de référence : 100,00 € l’unité, facture FA-2026-0488 du 20/04/26',
    '18/09/26 : 112,00 € l’unité, facture FA-2026-1204, soit +12,0 %',
    'Avoir demandé : 300,00 € HT', '',
    'Total de l’avoir demandé : 500,00 € HT', '',
    'Pouvons-nous revenir à ces prix de référence ?', '',
    'Cordialement,', 'Entreprise Test', '',
    '*** Détail du calcul des avoirs ***', '',
    '1. Enduit de façade gris 25 kg',
    '12/06/26 : 50 unités × 4,00 € = 200,00 €', '02/10/26 : 20 unités × −5,00 € = −100,00 €', '14/11/26 : 25 unités × 4,00 € = 100,00 €',
    'Total : 200,00 € HT', '',
    '2. Panneau isolant 120 × 40', '18/09/26 : 25 unités × 12,00 € = 300,00 €', 'Total : 300,00 € HT',
  ].join('\n'));
  assert.equal(r.total, 500);
  assert.deepEqual(r.aVerifier, []);
});

test('EN-2 un seul article : le même bloc, sans numéro ni ligne de total général, au singulier', () => {
  const { texte, total } = composer([PANNEAU()]);
  assert.equal(texte, [
    'Bonjour,', 'Nous avons relevé une hausse sur cet article.', 'Voir ci-dessous pour le détail du calcul de l’avoir.', '',
    'Panneau isolant 120 × 40 (réf. PI-120)', 'Prix de référence : 100,00 € l’unité, facture FA-2026-0488 du 20/04/26',
    '18/09/26 : 112,00 € l’unité, facture FA-2026-1204, soit +12,0 %', 'Avoir demandé : 300,00 € HT', '',
    'Pouvons-nous revenir à ce prix de référence ?', '', 'Cordialement,', 'Entreprise Test', '',
    '*** Détail du calcul des avoirs ***', '', 'Panneau isolant 120 × 40', '18/09/26 : 25 unités × 12,00 € = 300,00 €', 'Total : 300,00 € HT',
  ].join('\n'));
  assert.equal(total, 300);
});

test('EN-4 les virgules des prix tombent l’une sous l’autre, milliers compris', () => {
  const a = article('d1', 'Benne', 'B-1', { prix_reference: '90', reference_facture_id: 'f0', reference_date: '2026-05-05' }, [achat('f1', '2026-06-12', 1, 1234, 1144), achat('f3', '2026-10-02', 1, 95, 5)]);
  const prix = messageCarnets([a], { numeros: NUMEROS }).texte.split('\n').filter((l) => /^\d\d\/\d\d\/\d\d : .*facture/.test(l));
  assert.equal(new Set(prix.map((l) => l.indexOf(','))).size, 1);
  assert.ok(prix[1].includes(': \u2007\u202f\u200795,00'), JSON.stringify(prix[1]));
});

test('EN-7 prix tapé : « Prix demandé », sans facture, sa propre question ; la question générale ne vise que les autres articles', () => {
  const tape = { ...PANNEAU({ prix_reference: '105', origine_reference: 'tape', reference_facture_id: null, reference_date: null, total_euros: '175' }), lignes: [achat('g1', '2026-09-18', 25, 112, 7)] };
  const seul = composer([tape]).texte;
  assert.ok(seul.includes(['Prix demandé : 105,00 € l’unité', '18/09/26 : 112,00 € l’unité, facture FA-2026-1204, soit +6,7 %', 'Avoir demandé : 175,00 € HT', 'Pouvons-nous passer, pour cet article, à 105,00 € l’unité ?'].join('\n')));
  assert.ok(!/revenir|Prix de référence/.test(seul));
  const deux = composer([ENDUIT(), tape]);
  assert.ok(deux.texte.includes('Pouvons-nous revenir à ce prix de référence ?'));
  assert.equal(deux.total, 375);
});

test('EN-7 prix convenu : cité comme tel, sans prétendre qu’une facture manque', () => {
  const { texte } = composer([PANNEAU({ origine_reference: 'prix_convenu', reference_facture_id: null, reference_date: null })]);
  assert.ok(texte.includes('Prix de référence : 100,00 € l’unité (prix convenu)\n'));
  assert.ok(!texte.includes('non retrouvée'));
});

test('EN-14 avoir négatif : « Pas d’avoir demandé », l’article reste cité et ne réduit pas le total des autres', () => {
  const { texte, total } = composer([ENDUIT(), TUILE(), PANNEAU()]);
  assert.ok(texte.includes('2. Tuile plate (réf. TP-96)\nPrix de référence : 100,00 € l’unité, facture FA-2026-0545 du 05/05/26\n02/10/26 : 95,00 € l’unité, facture FA-2026-1077, soit −5,0 %\nPas d’avoir demandé\n'));
  assert.equal(total, 500);
  assert.ok(texte.startsWith('Bonjour,\nNous avons relevé une hausse sur 2 de ces 3 articles.\n'), 'la tuile n’a pas monté');
  assert.ok(texte.includes('Total de l’avoir demandé : 500,00 € HT'));
  const detail = texte.split('*** Détail du calcul des avoirs ***')[1];
  assert.ok(!detail.includes('Tuile') && !texte.includes('−50,00'), 'aucun montant négatif à déduire');
  assert.ok(detail.includes('\n3. Panneau isolant 120 × 40\n'), 'le détail garde le numéro du haut');
});

test('EN-14 seulement des baisses : ni total, ni détail, ni question qui réclamerait un prix plus haut', () => {
  const { texte, total } = composer([TUILE()]);
  assert.equal(total, 0);
  assert.ok(texte.includes('Pas d’avoir demandé'));
  assert.ok(!/Total|\*\*\*|ci-dessous|Pouvons-nous|hausse/.test(texte), texte);
  assert.ok(texte.startsWith('Bonjour,\nVoici les prix relevés sur cet article.\n'), 'pas de « hausse » quand le prix n’a fait que baisser');
  assert.ok(composer([TUILE(), TUILE()]).texte.startsWith('Bonjour,\nVoici les prix relevés sur ces 2 articles.\n'));
  // avoir négatif mais dernier prix au-dessus de la référence : la demande de prix garde son sens
  assert.ok(composer([TUILE({ dernier_prix: '104' })]).texte.includes('Pouvons-nous revenir à ce prix de référence ?'));
});

test('avoir demandé mais dernier prix revenu sous la référence : pas de question qui réclamerait une hausse', () => {
  // 50 × 4 = 200 €, puis 10 × −5 = −50 € : avoir 150 €, dernier prix payé 95 € pour une référence à 100 €.
  const a = article('d1', 'Sable', 'S-1', { reference_facture_id: 'f0', reference_date: '2026-05-05' }, [achat('f1', '2026-06-12', 50, 104, 4), achat('f3', '2026-10-02', 10, 95, -5)]);
  const { texte, total } = composer([a]);
  assert.equal(total, 150);
  assert.ok(texte.includes('Avoir demandé : 150,00 € HT') && texte.includes('Nous avons relevé une hausse sur cet article.'));
  assert.ok(!texte.includes('Pouvons-nous'), texte);
  const tape = { ...a, carnet: { ...a.carnet, origine_reference: 'tape', reference_facture_id: null } };
  assert.ok(!composer([tape]).texte.includes('Pouvons-nous'));
  // sans « dernier prix » dans le carnet, celui du dernier achat compté fait foi
  assert.ok(!composer([{ ...a, carnet: { ...a.carnet, dernier_prix: null } }]).texte.includes('Pouvons-nous'));
});

test('prix de référence à 0 : jamais de pourcentage infini', () => {
  const a = article('d1', 'Cale', 'C-1', { prix_reference: '0', reference_facture_id: 'f0', reference_date: '2026-05-05' }, [achat('f1', '2026-06-12', 10, 4, 4)]);
  const { texte } = composer([a]);
  assert.ok(!/∞|Infinity|NaN/.test(texte) && texte.includes('soit +4,00 €'), texte);
});

test('EN-13 sans carnet : l’article reste cité, aucun montant inventé, aucun total, et l’écran est prévenu', () => {
  const sans = { id: 'd9', ligne: { designation: 'Mortier', reference_fournisseur: null }, carnet: { etat: 'sans_carnet', total_euros: null }, lignes: [] };
  const r = composer([ENDUIT(), sans]);
  assert.ok(r.texte.includes('\n2. Mortier\n'));
  assert.equal(r.total, null);
  assert.ok(!r.texte.includes('Total de l’avoir') && !r.texte.includes(' 0,00') && !r.texte.includes('Pas d’avoir'));
  assert.deepEqual(r.aVerifier, [{ id: 'd9', raison: 'sans_montant' }]);
});

test('EN-13 des achats manquent à la lecture : signalé, le total du carnet n’est jamais remplacé', () => {
  const a = ENDUIT(); a.lignes = a.lignes.slice(0, 3);
  const r = composer([a]);
  assert.equal(r.total, 200);
  assert.deepEqual(r.aVerifier, [{ id: 'd1', raison: 'detail_incomplet' }]);
});

test('EN-13 un achat dans une autre unité ou une ligne archivée n’est pas cité', () => {
  const a = PANNEAU();
  a.lignes.push(achat('f1', '2026-10-01', 2, 900, 0, { compte: false, raison: 'autre_unite', ecart_unitaire: null, montant: null }), achat('f2', '2026-10-01', 2, 900, 800, { archive_le: '2026-12-01' }));
  const r = composer([a]);
  assert.ok(!r.texte.includes('900,00'));
  assert.deepEqual(r.aVerifier, []);
});

test('factures introuvables : « facture non retrouvée », jamais une case vide', () => {
  const { texte } = composer([PANNEAU()], { numeros: new Map() });
  assert.ok(texte.includes('Prix de référence : 100,00 € l’unité, facture non retrouvée\n'));
  assert.ok(texte.includes('18/09/26 : 112,00 € l’unité, facture non retrouvée, soit +12,0 %'));
});

test('petits écarts : deux prix différents ne s’écrivent pas pareil, et le calcul montré redonne le montant', () => {
  const a = article('d1', 'Vis', 'V-1', { prix_reference: '0.34', reference_facture_id: 'f0', reference_date: '2026-05-05' }, [achat('f1', '2026-06-12', 1000, 0.3401, 0.0001)]);
  const { texte } = composer([a]);
  assert.ok(texte.includes('12/06/26 : 0,3401 € l’unité, facture FA-2026-0811, soit +0,03 %'), texte);
  assert.ok(texte.includes('1 000 unités × 0,0001 € = 0,10 €'), texte);
});

test('les achats sont rangés par date, quel que soit l’ordre reçu', () => {
  const a = ENDUIT(); a.lignes.reverse();
  assert.equal(composer([a]).texte, composer([ENDUIT()]).texte);
});

test('EN-15, EN-17 jamais de montant par an ni d’autre fournisseur, même présents dans les données reçues', () => {
  const a = { ...ENDUIT({ enjeu_par_an: 480, pourcentage: '4' }), moinsCherAilleurs: { fournisseur: 'Fournisseur B', prix: 88 } };
  a.ligne = { ...a.ligne, enjeu_an: 480, moins_cher_fournisseur: 'Fournisseur B' };
  const { texte } = composer([a]);
  assert.ok(!/par an|\/ ?an\b|sur un an|480|Fournisseur B|88,00|ailleurs/i.test(texte), texte);
});

test('sans nom d’entreprise : rien après « Cordialement, » ; aucun article coché : texte vide', () => {
  assert.ok(composer([PANNEAU()], { entreprise: '' }).texte.includes('Cordialement,\n\n***'));
  assert.deepEqual(messageCarnets([]), { texte: '', total: null, aVerifier: [] });
});

test('arrondi des demis : 0,09 € sur une référence de 0,80 € s’écrit +11,3 %', () => {
  const r = composer([article('d9', 'Vis', 'V-1', { prix_reference: '0.80', reference_facture_id: 'f0', reference_date: '2026-05-05' }, [achat('f1', '2026-06-12', 1000, 0.89, 0.09)])]);
  assert.match(r.texte, /\+11,3 %/);
});
