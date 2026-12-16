// Chantier A14 (16/12/2026) : filtre et tri par colonne, comme Excel. La logique commune (js/os/feuille-excel.js) et les colonnes de la Trésorerie (js/modules/tresorerie/logique.js).
// Aucun réseau, aucune horloge. Données inventées.
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import {
  valeursDeColonne, ligneGardee, trierLignes, filtrerEtTrier, filtreColonneActif, texteFiltreColonne, centimesSaisis, numerosDeLignes, cleValeur,
} from '../js/os/feuille-excel.js';
import { COLONNES_FILTRE, totauxAffiches, totalSigne, texteCompte } from '../js/modules/tresorerie/logique.js';
import { construireTableau } from '../functions/src/base/tresorerie-onglets.js';

const DEF = Object.fromEntries(COLONNES_FILTRE.map((d) => [d.id, d]));
let n = 0;
const brute = (sur = {}) => {
  n += 1;
  return {
    echeance_id: `e${n}`, ligne_id: `l${n}`, societe_id: 's1', origine: 'saisie', nom: 'Société A', sens: 'fournisseur', famille: 'normal', numero: `F-${n}`, date_piece: '2026-12-01',
    montant_signe: -10000, avoir: false, date_lue: null, date_saisie: '2026-12-20', date_echeance: '2026-12-20', regle_le: null, moyen: 'virement', delegation: false, delegation_payee_le: null,
    urgent: false, a_confirmer: false, rang: 1, nb_parts: 1, ...sur,
  };
};
const AUJOURDHUI = '2026-12-15';
const BRUTES = () => [
  brute({ nom: 'Société A', montant_signe: -10000, date_echeance: '2026-12-08', date_saisie: '2026-12-08' }),
  brute({ nom: 'Société B', montant_signe: -20000, moyen: 'cheque' }),
  brute({ nom: 'Société C', sens: 'client', montant_signe: 50000, date_echeance: '2026-12-27', date_saisie: '2026-12-27' }),
  brute({ nom: 'Société D', delegation: true, montant_signe: -30000 }),
  brute({ nom: 'Société D', delegation: true, montant_signe: 5000, avoir: true }),
  brute({ nom: 'Société F', sens: 'client', delegation: true, montant_signe: 9000 }),   // ligne client marquée délégation : hors du total (correction de la PR 1202)
  brute({ nom: null, montant_signe: null, date_echeance: null, date_saisie: null, moyen: null }),
  brute({ nom: 'Société E', montant_signe: -7000, regle_le: '2026-12-03', date_echeance: '2026-12-02', date_saisie: '2026-12-02' }),
];
const tableau = (vue = 'mois') => construireTableau(BRUTES(), { aujourdhui: AUJOURDHUI, vue });

describe('A14 logique commune du filtre et du tri', () => {
  test('A14-L1 valeurs à cocher : ordre A→Z, nombre de lignes, case vide « (sans nom) » toujours en dernier', () => {
    const v = valeursDeColonne(tableau().lignes, DEF.nom);
    assert.deepEqual(v.map((e) => e.texte), ['Société A', 'Société B', 'Société C', 'Société D', 'Société E', 'Société F', '(sans nom)']);
    assert.equal(v.find((e) => e.cle === 'societe d').nb, 2);
    assert.deepEqual(v.at(-1), { cle: '', texte: '(sans nom)', nb: 1, vide: true });
    const par = valeursDeColonne(tableau().lignes, DEF.par);
    assert.deepEqual(par.map((e) => e.texte), ['VIR', 'PREL', 'CB', 'CHQ', 'TRAITE', '(non renseigné)']);
    assert.equal(valeursDeColonne([], DEF.nom).at(-1).nb, 0, 'la case vide est là même à 0 ligne');
  });
  test('A14-L2 filtre : valeurs décochées, fourchette ; une case vide ne dépend que de sa case « (sans …) »', () => {
    const lignes = tableau().lignes;
    assert.equal(filtreColonneActif(null), false);
    assert.equal(filtreColonneActif({ exclus: [], de: null, a: null }), false);
    const sansA = filtrerEtTrier(lignes, COLONNES_FILTRE, { filtres: { nom: { exclus: ['societe a'] } } });
    assert.ok(sansA.every((l) => l.nom !== 'Société A'));
    assert.equal(sansA.length, lignes.length - 1);
    const fourchette = filtrerEtTrier(lignes, COLONNES_FILTRE, { filtres: { montant: { exclus: [], de: -20000, a: 0 } } });
    assert.ok(fourchette.every((l) => l.montant === null || (l.montant >= -20000 && l.montant <= 0)));
    assert.ok(fourchette.some((l) => l.montant === null), 'la ligne sans montant reste (sa case est cochée)');
    const sansVide = filtrerEtTrier(lignes, COLONNES_FILTRE, { filtres: { montant: { exclus: [''], de: -20000, a: 0 } } });
    assert.ok(sansVide.every((l) => l.montant !== null));
    // Second critère (réglé le) d'ÉTAT : une ligne pas réglée est hors de la fourchette.
    const regle = lignes.filter((l) => ligneGardee(l, DEF.etatRegle, { exclus: [], de: '2026-12-01', a: '2026-12-10' }));
    assert.deepEqual(regle.map((l) => l.nom), ['Société E']);
  });
  test('A14-L3 tri : montants petit→grand et l\'inverse, cases vides toujours en bas, texte à la française ; un seul tri', () => {
    const lignes = tableau().lignes;
    const asc = trierLignes(lignes, DEF.montant, { sens: 'asc' }).map((l) => l.montant);
    const desc = trierLignes(lignes, DEF.montant, { sens: 'desc' }).map((l) => l.montant);
    assert.equal(asc.at(-1), null);
    assert.equal(desc.at(-1), null);
    assert.deepEqual(asc.slice(0, -1), [...asc.slice(0, -1)].sort((a, b) => a - b));
    assert.deepEqual(desc.slice(0, -1), [...desc.slice(0, -1)].sort((a, b) => b - a));
    const parNom = trierLignes(lignes, DEF.nom, { sens: 'desc' }).map((l) => l.nom);
    assert.equal(parNom[0], 'Société F');
    assert.equal(parNom.at(-1), null);
    const reglees = trierLignes(lignes, DEF.etatRegle, { sens: 'asc', critere: 'enPlus' });
    assert.equal(reglees[0].nom, 'Société E');
    const t = filtrerEtTrier(lignes, COLONNES_FILTRE, { tri: { colonne: 'montant', sens: 'asc' } });
    assert.equal(t.length, lignes.length);
  });
  test('A14-L4 numéros : filtre = numéros d\'origine ; tri = 1 à N', () => {
    const lignes = tableau().lignes;
    const filtrees = filtrerEtTrier(lignes, COLONNES_FILTRE, { filtres: { nom: { exclus: ['societe a'] } } });
    const f = numerosDeLignes(lignes, filtrees);
    assert.equal(f.filtre, true);
    assert.notDeepEqual(f.numeros, filtrees.map((_, i) => i + 1));
    const triees = filtrerEtTrier(lignes, COLONNES_FILTRE, { tri: { colonne: 'montant', sens: 'desc' } });
    assert.deepEqual(numerosDeLignes(lignes, triees, { trie: true }).numeros, triees.map((_, i) => i + 1));
  });
  test('A14-L5 pastilles : valeurs gardées si moins nombreuses, sinon « sauf » ; fourchettes', () => {
    const lignes = tableau().lignes;
    assert.equal(texteFiltreColonne(DEF.par, { exclus: ['prelevement', 'cb', 'cheque', 'traite', ''] }, lignes), 'VIR');
    assert.equal(texteFiltreColonne(DEF.nom, { exclus: ['societe c'] }, lignes), 'sauf Société C');
    assert.equal(texteFiltreColonne(DEF.montant, { exclus: [], de: -20000, a: 0 }, lignes), 'entre -200,00 et 0,00');
    assert.equal(texteFiltreColonne(DEF.echeance, { exclus: [], de: '2026-12-01', a: null }, lignes), 'à partir du 01/12/26');
    assert.equal(texteFiltreColonne(DEF.etatRegle, { exclus: [], de: '2026-12-01', a: '2026-12-10' }, lignes), 'réglé entre le 01/12/26 et le 10/12/26');
  });
  test('A14-L6 montants tapés : « -200,00 », « 1 000 », « −50 » ; illisible = NaN ; vide = null', () => {
    assert.equal(centimesSaisis('-200,00'), -20000);
    assert.equal(centimesSaisis('1 000'), 100000);
    assert.equal(centimesSaisis('−50'), -5000);
    assert.equal(centimesSaisis(''), null);
    assert.ok(Number.isNaN(centimesSaisis('abc')));
    assert.equal(cleValeur(null), '');
  });
});

describe('A14 Trésorerie : totaux des lignes affichées', () => {
  test('A14-L7 sans filtre, les totaux du navigateur sont EXACTEMENT ceux du serveur (mois, En retard, Sans date) ; délégation nette', () => {
    for (const vue of ['mois', 'en_retard', 'sans_date']) {
      const t = tableau(vue);
      assert.deepEqual(totauxAffiches(t.lignes), t.totaux, vue);
    }
    assert.equal(totauxAffiches(tableau().lignes).delegation, 25000, 'facture 300 € moins avoir 50 €, ligne client exclue');
  });
  test('A14-L8 avec un filtre : totaux, total signé et ligne de compte des seules lignes affichées', () => {
    const lignes = tableau().lignes;
    const b = filtrerEtTrier(lignes, COLONNES_FILTRE, { filtres: { nom: { exclus: ['societe a', 'societe c', 'societe d', 'societe e', 'societe f', ''] } } });
    assert.deepEqual(totauxAffiches(b), { a_payer: 20000, a_recevoir: 0, delegation: 0 });
    assert.equal(totalSigne(b), -20000);
    assert.match(texteCompte(1, 4, -10000), /^1 facture affichée sur 4 · -100,00\s€$/);
    assert.match(texteCompte(2, 4, -30000), /^2 factures affichées sur 4/);
  });
  test('D1-L1 « garder seulement Société A » : valeurs GARDÉES (inclus), qui tiennent d\'un onglet à l\'autre ; « sauf … » reste en exclus ; une clé par colonne (cleNom)', () => {
    const lignes = tableau().lignes;
    const seuleA = { inclus: ['societe a'], de: null, a: null };
    assert.equal(filtreColonneActif(seuleA), true);
    const gardees = filtrerEtTrier(lignes, COLONNES_FILTRE, { filtres: { nom: seuleA } });
    assert.ok(gardees.length > 0 && gardees.every((l) => l.nom === 'Société A'));
    // Un autre onglet avec une société nouvelle : elle reste cachée (un filtre « sauf » la laisserait passer).
    const autreMois = [...lignes, { ...lignes[0], nom: 'Société Nouvelle', echeance_id: 'nouv' }];
    assert.ok(filtrerEtTrier(autreMois, COLONNES_FILTRE, { filtres: { nom: seuleA } }).every((l) => l.nom === 'Société A'));
    assert.ok(filtrerEtTrier(autreMois, COLONNES_FILTRE, { filtres: { nom: { exclus: ['societe c'] } } }).some((l) => l.nom === 'Société Nouvelle'));
    assert.equal(texteFiltreColonne(DEF.nom, seuleA, lignes), 'Société A');
    assert.equal(texteFiltreColonne(DEF.nom, { inclus: [] }, lignes), 'aucune valeur');
    // La clé de la colonne des noms ignore la casse et les accents : « société a » et « Société A » ne font qu'une case.
    const casse = [...lignes, { ...lignes[0], nom: 'societe a', echeance_id: 'casse' }];
    const caseA = valeursDeColonne(casse, DEF.nom).filter((e) => e.cle === 'societe a');
    assert.equal(caseA.length, 1);
    assert.equal(caseA[0].nb, lignes.filter((l) => l.nom === 'Société A').length + 1);
  });
});
