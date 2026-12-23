// Repères (cadres jaunes) du bon de livraison et de son chantier pour un fournisseur dont le PDF écrit « jj/mm BL No <numéro> … | Chantier : … » sur UNE rangée.
// Règle PROPRE AU FOURNISSEUR (fichier de fournisseurs/, visible dans Réglages › Lecture IA › « Règles de lecture »). Données INVENTÉES, aucune IA, aucun réseau.
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { repererFacture } from '../functions/src/base/lecture-factures/reperes.js';
import { repererFactureAvant } from './_reperes-main-ref.js';
import { REGLES_FOURNISSEURS, decrireReglesFournisseurs } from '../functions/src/base/lecture-factures/fournisseurs/index.js';

const regle = REGLES_FOURNISSEURS.find((r) => r.id === 'simc');
const morceau = (t, y, x) => ({ t, x: 0, y: 0, w: 0, h: 8, cadre: { x, y, l: 0.08, h: 0.012 } });
const rangee = (y, ...textes) => textes.map((t, i) => morceau(t, y, 0.1 + 0.2 * i));
const bonRangee = (y, jjmm, numero, { type = 'BL', commande = 'C77', chantier = 'Lot 9', suffixe = '' } = {}) =>
  rangee(y, `${jjmm} ${type} No`, `${numero}${suffixe}`, ...(commande ? [`V/commande ${commande}`] : []), ...(chantier ? [`Chantier : ${chantier}`] : []));
const ligneRef = (position, ref, montant) => ({ position, reference_fournisseur: ref, designation: 'Désignation inventée', quantite: 4, montant_ht: montant });
const bon = (numero, ligne, extra = {}) => ({ type: 'BL', numero, date: '2032-03-12', commande: 'C77', chantier: 'Lot 9', premiere_ligne: ligne, derniere_ligne: ligne, ...extra });
const extraction = (montants, extra = {}) => ({ lignes_lues: montants, lecture: 'code', regle_fournisseur: regle.id, fournisseur: { siren: regle.sirens[0] }, ...extra });
const par = (liste, nature) => liste.filter((r) => r.nature === nature);
const sansNature = (r) => ({ ...r, nature: null });

describe('cadres des bons : règle propre à un fournisseur', () => {
  const pages = [[bonRangee(0.1, '12/03', '5001'), rangee(0.2, 'REF-1', 'Article', '4', '600,00'), bonRangee(0.4, '13/03', '5002', { chantier: 'dépôt', commande: null }), rangee(0.5, 'REF-2', 'Article', '2', '150,00')]];
  const lignes = [ligneRef(1, 'REF-1', 600), ligneRef(2, 'REF-2', 150)];
  const bons = [bon('5001', 1), bon('5002', 2, { date: '2032-03-13', commande: null, chantier: 'dépôt' })];

  test('le bon et son chantier (ou « dépôt ») sont posés sur la même rangée, avec la date en tête', () => {
    const liste = repererFacture({ pages, lignes, bons, extraction: extraction([600, 150]) });
    assert.deepEqual(par(liste, 'bl').map((r) => r.position), [1, 2]);
    assert.deepEqual(par(liste, 'chantier').map((r) => r.position), [1, 2]);
    for (const p of [1, 2]) assert.deepEqual(sansNature(par(liste, 'bl').find((r) => r.position === p)), sansNature(par(liste, 'chantier').find((r) => r.position === p)));
    assert.ok(Math.abs(par(liste, 'bl')[0].y - 0.1) < 0.01 && Math.abs(par(liste, 'bl')[1].y - 0.4) < 0.01);
    assert.equal(par(liste, 'ligne').length, 2);
  });
  test('un avoir (AV) est posé de même', () => {
    const p = [[bonRangee(0.1, '12/03', '5001', { type: 'AV' }), rangee(0.2, 'REF-1', 'Article', '4', '600,00')]];
    const liste = repererFacture({ pages: p, lignes: [ligneRef(1, 'REF-1', 600)], bons: [bon('5001', 1, { type: 'AV' })], extraction: extraction([600]) });
    assert.equal(par(liste, 'bl').length, 1);
    assert.equal(par(liste, 'chantier').length, 1);
  });
  test('chantier absent de la rangée : le bon seul', () => {
    const p = [[bonRangee(0.1, '12/03', '5001', { chantier: null }), rangee(0.2, 'REF-1', 'Article', '4', '600,00')]];
    const liste = repererFacture({ pages: p, lignes: [ligneRef(1, 'REF-1', 600)], bons: [bon('5001', 1, { chantier: null })], extraction: extraction([600]) });
    assert.equal(par(liste, 'bl').length, 1);
    assert.deepEqual(par(liste, 'chantier'), []);
  });
  test('deux rangées de même numéro (suffixes différents) : appariées dans l\'ordre', () => {
    const p = [[bonRangee(0.1, '12/03', '5001', { suffixe: '-1', chantier: 'Lot 9' }), rangee(0.2, 'REF-1', 'Article', '4', '600,00'), bonRangee(0.4, '12/03', '5001', { chantier: 'Lot 3' }), rangee(0.5, 'REF-2', 'Article', '2', '150,00')]];
    const bs = [bon('5001-1', 1), bon('5001', 2, { chantier: 'Lot 3' })];
    const liste = repererFacture({ pages: p, lignes, bons: bs, extraction: extraction([600, 150]) });
    assert.deepEqual(par(liste, 'bl').map((r) => [r.position, Math.round(r.y * 10)]), [[1, 1], [2, 4]]);
    const memeNumero = [[bonRangee(0.1, '12/03', '5001'), rangee(0.2, 'REF-1', 'Article', '4', '600,00'), bonRangee(0.4, '12/03', '5001', { chantier: 'Lot 3' }), rangee(0.5, 'REF-2', 'Article', '2', '150,00')]];
    const l2 = repererFacture({ pages: memeNumero, lignes, bons: [bon('5001', 1), bon('5001', 2, { chantier: 'Lot 3' })], extraction: extraction([600, 150]) });
    assert.deepEqual(par(l2, 'bl').map((r) => [r.position, Math.round(r.y * 10)]), [[1, 1], [2, 4]]);
    // l'ordre ne se devine pas : un chantier lu qui ne correspond pas à la rangée de son rang, rien.
    const l3 = repererFacture({ pages: memeNumero, lignes, bons: [bon('5001', 1, { chantier: 'Lot 3' }), bon('5001', 2)], extraction: extraction([600, 150]) });
    assert.deepEqual(par(l3, 'bl'), []);
  });
  test('un numéro écrit aussi dans une autre facture du relevé (rangée en trop) : rien', () => {
    const p = [[bonRangee(0.1, '12/03', '5001'), rangee(0.2, 'REF-1', 'Article', '4', '600,00'), bonRangee(0.8, '12/03', '5001')]];
    const liste = repererFacture({ pages: p, lignes: [ligneRef(1, 'REF-1', 600)], bons: [bon('5001', 1)], extraction: extraction([600]) });
    assert.deepEqual(par(liste, 'bl'), []);
    assert.deepEqual(par(liste, 'chantier'), []);
    assert.equal(par(liste, 'ligne').length, 1, 'les lignes restent posées');
  });
  test('moins de rangées que de bons : rien', () => {
    const liste = repererFacture({ pages, lignes, bons: [...bons, bon('5001', 2)], extraction: extraction([600, 150]) });
    assert.deepEqual(par(liste, 'bl').filter((r) => r.position === 1), []);
  });
  test('date, commande ou type qui ne correspondent pas : rien', () => {
    for (const autre of [{ date: '2032-03-14' }, { date: '2032-04-12' }, { commande: 'C99' }, { commande: null }, { type: 'AV' }, { type: undefined }, { chantier: 'Lot 1' }, { chantier: null }]) {
      const liste = repererFacture({ pages: [pages[0].slice(0, 2)], lignes: [lignes[0]], bons: [bon('5001', 1, autre)], extraction: extraction([600]) });
      assert.deepEqual(par(liste, 'bl'), [], JSON.stringify(autre));
      assert.deepEqual(par(liste, 'chantier'), [], JSON.stringify(autre));
    }
  });
  test('le fournisseur n\'est pas reconnu (autre règle, SIREN autre, pas de règle) : comme avant, aucun cadre de bon', () => {
    for (const ex of [extraction([600], { regle_fournisseur: null }), extraction([600], { fournisseur: { siren: '000000000' } }), extraction([600], { fournisseur: null }), extraction([600], { regle_fournisseur: 'inconnu' })]) {
      const liste = repererFacture({ pages: [pages[0].slice(0, 2)], lignes: [lignes[0]], bons: [bon('5001', 1)], extraction: ex });
      assert.deepEqual(par(liste, 'bl'), []);
      assert.equal(par(liste, 'ligne').length, 1);
    }
  });
  test('non-régression : un fournisseur sans règle se comporte exactement comme avant ; avec la règle, aucun cadre de ligne n\'est changé', () => {
    const classique = [[rangee(0.1, 'BL n° 100201 du 05/11/2032'), rangee(0.15, 'Chantier CH-45'), rangee(0.2, 'REF-1', 'Article', '4', '600,00')]];
    const args = { pages: classique, lignes: [ligneRef(1, 'REF-1', 600)], bons: [{ numero: '100201', chantier: 'CH-45', premiere_ligne: 1, derniere_ligne: 1 }], extraction: { lignes_lues: [600] } };
    assert.deepEqual(repererFacture(args), repererFactureAvant(args));
    const avec = repererFacture({ pages, lignes, bons, extraction: extraction([600, 150]) });
    assert.deepEqual(par(avec, 'ligne'), par(repererFactureAvant({ pages, lignes, bons, extraction: extraction([600, 150]) }), 'ligne'));
  });
  test('les lignes enregistrées ont changé (analyse qui ne colle plus) : aucun cadre de bon', () => {
    const liste = repererFacture({ pages, lignes, bons, extraction: extraction([600, 999]) });
    assert.deepEqual(liste, []);
  });
  test('relecture : deux bons de même numéro dont un seul est conforme : rien pour les deux', () => {
    const p = [[bonRangee(0.1, '12/03', '5001'), rangee(0.2, 'REF-1', 'Article', '4', '600,00'), bonRangee(0.4, '12/03', '5001', { chantier: 'Lot 3' }), rangee(0.5, 'REF-2', 'Article', '2', '150,00')]];
    const liste = repererFacture({ pages: p, lignes, bons: [bon('5001', 1), bon('5001', 2, { chantier: 'Lot 7' })], extraction: extraction([600, 150]) });
    assert.deepEqual(par(liste, 'bl'), []);
    assert.deepEqual(par(liste, 'chantier'), []);
  });
  test('relecture : un bon dont la première ligne n\'existe pas ou a été ajoutée à la main : aucun cadre', () => {
    const un = [pages[0].slice(0, 2)];
    for (const b of [bon('5001', 9), bon('5001', 2)]) assert.deepEqual(par(repererFacture({ pages: un, lignes: [lignes[0]], bons: [b], extraction: extraction([600]) }), 'bl'), []);
    const main = [{ ...lignes[0] }, { ...ligneRef(2, 'REF-X', 5), ajoutee_a_la_main: true }];
    assert.deepEqual(par(repererFacture({ pages: un, lignes: main, bons: [bon('5001', 2)], extraction: extraction([600]) }), 'bl'), []);
  });
  test('relecture : sans `lignes_lues` (analyse non prouvée) : aucun cadre de bon', () => {
    const { lignes_lues, ...sans } = extraction([600]);
    const liste = repererFacture({ pages: [pages[0].slice(0, 2)], lignes: [lignes[0]], bons: [bon('5001', 1)], extraction: sans });
    assert.deepEqual(par(liste, 'bl'), []);
  });
  test('relecture : un bon vide suivi d\'un autre bon : une seule position, jamais deux cadres pour la même', () => {
    const p = [[bonRangee(0.1, '12/03', '5001'), bonRangee(0.2, '12/03', '5002'), rangee(0.3, 'REF-1', 'Article', '4', '600,00')]];
    const bs = [bon('5001', 1, { derniere_ligne: 0 }), bon('5002', 1)];
    const liste = repererFacture({ pages: p, lignes: [lignes[0]], bons: bs, extraction: extraction([600]) });
    assert.deepEqual(par(liste, 'bl').map((r) => [r.position, Math.round(r.y * 10)]), [[1, 2]]);
    assert.equal(par(liste, 'chantier').length, 1);
  });
  test('relecture : bons lus par l\'IA (ou format XML) : la règle est inactive', () => {
    for (const lecture of ['ia', 'xml', undefined]) {
      const liste = repererFacture({ pages: [pages[0].slice(0, 2)], lignes: [lignes[0]], bons: [bon('5001', 1)], extraction: extraction([600], { lecture }) });
      assert.deepEqual(par(liste, 'bl'), [], String(lecture));
    }
  });
  test('relecture : un numéro à tiret n\'est pas le même numéro sans tiret', () => {
    const p = [[bonRangee(0.1, '12/03', '50011'), rangee(0.2, 'REF-1', 'Article', '4', '600,00')]];
    assert.deepEqual(par(repererFacture({ pages: p, lignes: [lignes[0]], bons: [bon('5001-1', 1)], extraction: extraction([600]) }), 'bl'), []);
    const q = [[bonRangee(0.1, '12/03', '5001', { suffixe: '-1' }), rangee(0.2, 'REF-1', 'Article', '4', '600,00')]];
    assert.equal(par(repererFacture({ pages: q, lignes: [lignes[0]], bons: [bon('5001-1', 1)], extraction: extraction([600]) }), 'bl').length, 1);
  });
  test('la règle est décrite pour l\'écran (nom court, phrase, date) sans autre texte écrit en dur', () => {
    const d = decrireReglesFournisseurs().find((f) => f.id === regle.id).regles.find((x) => x.code === 'cadres_bons');
    assert.equal(d.nom, 'Cadres jaunes des bons');
    assert.equal(d.depuis, '2026-12-20');
  });
  test('500 tirages à graine fixe : tout cadre de bon posé est sur la vraie rangée du bon, jamais deux fois la même rangée', () => {
    let s = 20261220;
    const alea = (n) => { s = (s * 1664525 + 1013904223) % 4294967296; return Math.floor((s / 4294967296) * n); };
    let poses = 0, faux = 0;
    for (let t = 0; t < 500; t += 1) {
      const n = 1 + alea(4);
      const rangs = [], lg = [], bs = [], vrai = new Map();
      let y = 0.05;
      const numeros = Array.from({ length: n }, () => String(7000 + alea(4)));   // des numéros qui se répètent parfois
      numeros.forEach((num, k) => {
        const jour = String(10 + alea(3)), chantier = alea(3) === 0 ? null : alea(2) ? 'dépôt' : `Lot ${alea(5)}`, commande = alea(2) ? `C${alea(3)}` : null;
        y += 0.06; rangs.push(bonRangee(y, `${jour}/03`, num, { chantier, commande }));
        vrai.set(k, y);
        y += 0.03; rangs.push(rangee(y, `R${k}`, 'Article', '1', `${100 + k},00`));
        lg.push(ligneRef(k + 1, `R${k}`, 100 + k));
        const b = bon(num, k + 1, { date: `2032-03-${jour}`, chantier, commande });
        if (alea(8) === 0) b.date = '2032-03-30';   // une donnée lue qui ne colle pas à la rangée
        if (alea(8) === 0) b.commande = 'Z';
        bs.push(b);
      });
      if (alea(3) === 0) { y += 0.06; rangs.push(bonRangee(y, '11/03', numeros[0])); }   // le même numéro dans une autre facture du relevé
      const liste = repererFacture({ pages: [rangs], lignes: lg, bons: bs, extraction: extraction(lg.map((l) => l.montant_ht)) });
      const cles = new Set();
      for (const r of par(liste, 'bl')) {
        poses += 1;
        const k = r.position - 1;
        if (Math.abs(r.y - vrai.get(k)) > 0.005) faux += 1;
        const cle = `${r.page}:${r.y}`;
        assert.ok(!cles.has(cle), 'une rangée donnée à deux bons');
        cles.add(cle);
        if (bs[k].chantier) assert.equal(par(liste, 'chantier').filter((c) => c.position === r.position && c.y === r.y).length, 1);
      }
    }
    assert.equal(faux, 0);
    assert.ok(poses > 100, `assez de cadres posés (${poses})`);
  });
});

// Brief B4 (22/12/2026) : rangée de bon PROPRE au fournisseur Denier (« B.L N° … DU jj/mm/aaaa », « ° » parfois cassé en « ∞ » ; « CHANTIER … » sur la rangée d'après). Données INVENTÉES.
// Changement COMMUN de reperes.js (22/12/2026, écrit en tête de la PR) : la règle de bons du fournisseur est essayée AVANT la règle commune ; avant, une rangée que la règle commune prenait
// pour un en-tête (« B.L N° … », même sans numéro lisible) n'était jamais proposée au fournisseur : D14.3, D15.1 et D16.1 en dépendent.
describe('cadres des bons : règle propre au fournisseur Denier (brief B4)', () => {
  const denier = REGLES_FOURNISSEURS.find((r) => r.id === 'denier');
  const exD = (montants, extra = {}) => ({ lignes_lues: montants, lecture: 'code', regle_fournisseur: 'denier', fournisseur: { siren: denier.sirens[0] }, ...extra });
  const bl = (y, numero, jjmmaaaa, degre = '°') => rangee(y, 'B.L', `N${degre}`, `${numero} DU`, jjmmaaaa);
  const ligneD = (position, ref, designation, quantite, montant) => ({ position, reference_fournisseur: ref, designation, quantite, montant_ht: montant });
  const bonD = (numero, date, premiere, derniere = premiere, chantier = null) => ({ type: 'BL', numero, date, commande: null, chantier, premiere_ligne: premiere, derniere_ligne: derniere });

  test('D14.2 bis lue par l\'IA puis relue par le code (`lecture` reste « ia ») : le bon au « ° » cassé a son cadre dès que la trace dit que les bons viennent du code ; sinon aucun', () => {
    const p = [[bl(0.1, '0BD00001', '08/01/2032', '∞'), rangee(0.16, 'ART1', 'Produit inventé', '2,000', '50,000', '12,000', '44,000', '88,00')]];
    const cadres = (relecture) => par(repererFacture({ pages: p, lignes: [ligneD(1, 'ART1', 'Produit inventé', 2, 88)], bons: [bonD('0BD00001', '2032-01-08', 1)], extraction: exD([88], { lecture: 'ia', ...(relecture ? { relecture } : {}) }) }), 'bl').length;
    assert.equal(cadres({ lecture: 'code', lignes_remplacees: { avant: 1, apres: 1 } }), 1);
    assert.equal(cadres({ lecture: 'code', bons_par_code: true }), 1);
    assert.deepEqual([cadres(null), cadres({ lecture: 'code' })], [0, 0]);
  });
  test('D14.2 « ° » intact : le cadre du bon est sur la rangée « B.L … » ; celui du chantier sur la rangée « CHANTIER … » quand son texte est prouvé', () => {
    const p = [[bl(0.1, '0BD00001', '08/01/2032'), rangee(0.13, 'CHANTIER', 'EXEMPLE'), rangee(0.16, 'ART1', 'Produit inventé', '2,000', '50,000', '12,000', '44,000', '88,00')]];
    const liste = repererFacture({ pages: p, lignes: [ligneD(1, 'ART1', 'Produit inventé', 2, 88)], bons: [bonD('0BD00001', '2032-01-08', 1, 1, 'EXEMPLE')], extraction: exD([88]) });
    assert.deepEqual(par(liste, 'bl').map((r) => Math.round(r.y * 100)), [10]);
    assert.deepEqual(par(liste, 'chantier').map((r) => Math.round(r.y * 100)), [13]);
    assert.equal(par(liste, 'ligne').length, 1);
  });
  test('D14.3 « ° » cassé en « ∞ » : le cadre du bon est posé par la règle du fournisseur', () => {
    const p = [[bl(0.1, '0BD00001', '08/01/2032', '∞'), rangee(0.16, 'ART1', 'Produit exemple', '2,000', '50,000', '12,000', '44,000', '88,00')]];
    const liste = repererFacture({ pages: p, lignes: [ligneD(1, 'ART1', 'Produit exemple', 2, 88)], bons: [bonD('0BD00001', '2032-01-08', 1)], extraction: exD([88]) });
    assert.deepEqual(par(liste, 'bl').map((r) => Math.round(r.y * 100)), [10]);
  });
  test('D14.4 sur le carburant, la rangée du véhicule sous le bon ne reçoit jamais de cadre de chantier ni de ligne', () => {
    const p = [[bl(0.1, '00000001', '08/01/2032'), rangee(0.13, 'VEHICULE1'), rangee(0.16, 'GO', 'Gazole moteur', '50,000', '2,000', '0,040', '1,960', '98,00')]];
    const liste = repererFacture({ pages: p, lignes: [ligneD(1, 'GO', 'Gazole moteur', 50, 81.67)], bons: [bonD('00000001', '2032-01-08', 1)], extraction: exD([81.67], { montant_ht: 81.67, montant_tva: 16.33, montant_ttc: 98 }) });
    assert.deepEqual(par(liste, 'chantier'), []);
    assert.ok(par(liste, 'ligne').every((r) => Math.round(r.y * 100) !== 13));
  });
  test('D15.1 jumelles (deux rangées identiques sous deux bons) : chacune encadrée dans la zone de SON bon', () => {
    const jumelle = (y) => rangee(y, 'G', 'Gravats', '0,220', '16,000', '16,000', '3,52');
    const p = [[bl(0.1, '0BD00001', '08/01/2032', '∞'), jumelle(0.13), bl(0.2, '0BD00002', '09/01/2032', '∞'), jumelle(0.23)]];
    const lignes = [ligneD(1, 'G', 'Gravats', 0.22, 3.52), ligneD(2, 'G', 'Gravats', 0.22, 3.52)];
    const liste = repererFacture({ pages: p, lignes, bons: [bonD('0BD00001', '2032-01-08', 1), bonD('0BD00002', '2032-01-09', 2)], extraction: exD([3.52, 3.52]) });
    assert.deepEqual(par(liste, 'ligne').map((r) => [r.position, Math.round(r.y * 100)]), [[1, 13], [2, 23]]);
  });
  test('D15.2 deux jumelles sous le MÊME bon : jamais un cadre deviné (ordre seulement si la zone est prouvée, sinon rien)', () => {
    const jumelle = (y) => rangee(y, 'G', 'Gravats', '0,220', '16,000', '16,000', '3,52');
    const p = [[bl(0.1, '0BD00001', '08/01/2032'), jumelle(0.13), jumelle(0.16)]];
    const lignes = [ligneD(1, 'G', 'Gravats', 0.22, 3.52), ligneD(2, 'G', 'Gravats', 0.22, 3.52)];
    const liste = repererFacture({ pages: p, lignes, bons: [bonD('0BD00001', '2032-01-08', 1, 2)], extraction: exD([3.52, 3.52]) });
    const poses = par(liste, 'ligne').map((r) => [r.position, Math.round(r.y * 100)]);
    assert.ok(poses.length === 0 || JSON.stringify(poses) === JSON.stringify([[1, 13], [2, 16]]), JSON.stringify(poses));
  });
  test('D16.1 bon en bas de page, ligne en haut de la page suivante : la zone du bon continue, la ligne est encadrée', () => {
    const jumelle = (y) => rangee(y, 'G', 'Gravats', '0,220', '16,000', '16,000', '3,52');
    const p = [[bl(0.1, '0BD00001', '08/01/2032'), jumelle(0.13), bl(0.9, '0BD00002', '09/01/2032')], [rangee(0.05, 'Code', 'Désignation', 'Quantité'), jumelle(0.12)]];
    const lignes = [ligneD(1, 'G', 'Gravats', 0.22, 3.52), ligneD(2, 'G', 'Gravats', 0.22, 3.52)];
    const liste = repererFacture({ pages: p, lignes, bons: [bonD('0BD00001', '2032-01-08', 1), bonD('0BD00002', '2032-01-09', 2)], extraction: exD([3.52, 3.52]) });
    assert.deepEqual(par(liste, 'ligne').map((r) => [r.position, r.page]), [[1, 1], [2, 2]]);
  });
  test('D17.1 code court (1 ou 2 lettres) : le cadre se trouve par la désignation (matériaux, montant HT imprimé)', () => {
    const p = [[bl(0.1, '0BD00001', '08/01/2032'), rangee(0.13, 'ZC', 'Déchets inventés mélangés', '1,500', '15,000', '15,000', '22,50')]];
    const liste = repererFacture({ pages: p, lignes: [ligneD(1, 'ZC', 'Déchets inventés mélangés', 1.5, 22.5)], bons: [bonD('0BD00001', '2032-01-08', 1)], extraction: exD([22.5]) });
    assert.deepEqual(par(liste, 'ligne').map((r) => Math.round(r.y * 100)), [13]);
  });
});

// Règle COMMUNE (22/12/2026) : total de la ligne tel qu'imprimé (`totaux_imprimes`, relevé par position d'une lecture par code). Données INVENTÉES, aucun fournisseur reconnu.
describe('cadres des lignes : total imprimé quand le montant rangé n\'est pas celui écrit (colonnes en TTC)', () => {
  const ex = (montants, extra = {}) => ({ lignes_lues: montants, lecture: 'code', regle_fournisseur: null, montant_ht: 33, montant_tva: 6.6, montant_ttc: 39.6, ...extra });
  const p = [[rangee(0.1, 'REF1', 'Produit inventé', '20,000', '2,000', '0,020', '1,980', '39,60')]];
  const ligne = [ligneRef(1, 'REF1', 33)];
  test('TI.1 référence de 3 caractères ou plus, rangée qui n\'imprime que le TTC : sans relevé, aucun cadre (comme avant) ; avec le total imprimé, le cadre est posé', () => {
    assert.deepEqual(par(repererFacture({ pages: p, lignes: ligne, extraction: ex([33]) }), 'ligne'), []);
    assert.deepEqual(par(repererFacture({ pages: p, lignes: ligne, extraction: ex([33], { totaux_imprimes: { 1: 39.6 } }) }), 'ligne').map((r) => Math.round(r.y * 100)), [10]);
  });
  test('TI.2 au centime : un total imprimé qui diffère d\'un centime ne pose aucun cadre (jamais de tolérance inventée)', () => {
    assert.deepEqual(par(repererFacture({ pages: p, lignes: ligne, extraction: ex([33], { totaux_imprimes: { 1: 39.61 } }) }), 'ligne'), []);
  });
  test('TI.3 le total imprimé n\'est que le DERNIER nombre de la rangée (jamais un prix ou une quantité au milieu)', () => {
    assert.deepEqual(par(repererFacture({ pages: p, lignes: ligne, extraction: ex([33], { totaux_imprimes: { 1: 20 } }) }), 'ligne'), []);
  });
  test('TI.4 sans référence : la désignation et le total imprimé, sans dépendre de l\'arrondi du TTC recalculé', () => {
    const q = [[rangee(0.1, 'Produit inventé long', '50,000', '2,000', '0,040', '1,960', '118,41')]];
    const l = [{ position: 1, reference_fournisseur: null, designation: 'Produit inventé long', quantite: 50, montant_ht: 98.68 }];
    const e = { lignes_lues: [98.68], lecture: 'code', montant_ht: 98.68, montant_tva: 19.73, montant_ttc: 118.41 };
    assert.deepEqual(par(repererFacture({ pages: q, lignes: l, extraction: e }), 'ligne'), [], '98,68 × 1,2 = 118,42 : le TTC recalculé ne retrouve pas la rangée');
    assert.equal(par(repererFacture({ pages: q, lignes: l, extraction: { ...e, totaux_imprimes: { 1: 118.41 } } }), 'ligne').length, 1);
  });
  test('TI.5 analyse qui ne colle plus aux lignes : le relevé est ignoré', () => {
    assert.deepEqual(par(repererFacture({ pages: p, lignes: ligne, extraction: ex([34], { totaux_imprimes: { 1: 39.6 } }) }), 'ligne'), []);
  });
});

// CAD-F (23/12/2026) : la règle du fournisseur donne la PLACE de la date et des totaux quand leurs titres sont dessinés sur le papier à en-tête ; le code commun vérifie la valeur avant de poser.
describe('CAD-F date et totaux : place donnée par la règle du fournisseur', () => {
  const NUMERO = '320300001';
  const LIGNES = [ligneRef(1, 'REF-1', 990), { position: 2, reference_fournisseur: null, designation: 'FRAIS FIXE', quantite: null, montant_ht: 10 }];
  const lue = (extra = {}) => extraction([990, 10], { numero: NUMERO, date_facture: '2032-03-31', montant_ht: 1000, montant_tva: 200, montant_ttc: 1200, ...extra });
  const enTete = (numero = NUMERO, date = ['31 MARS', '2032 .LCR 30 jours']) => rangee(0.1, '10001', numero, ...date, '30/04/32', '1');
  const pied = ({ numero = NUMERO, tva = [rangee(0.92, '10001', '(1) TVA', '20.00%x', '1 000,00=', '200,00 TVA=200,00')] } = {}) => [
    rangee(0.9, 'FRAIS FIXE', '10,00 E (1)', 'TOTAL HT = 1 000,00 TOTAL HT EC = 5,00'), ...tva, rangee(0.94, numero, '1 200,00 EUR'), rangee(0.96, '1 200,00')];
  const facture = (o = {}) => [[enTete(), rangee(0.2, 'REF-1', 'Article', '4', '990,00')], [enTete(), ...pied(o)]];
  const champs = (pages, plus = {}) => {
    const diagnostic = {};
    const liste = repererFacture({ pages, lignes: LIGNES, extraction: lue(), diagnostic, ...plus }).filter((r) => /^(date|total_)/.test(r.nature));
    return { places: Object.fromEntries(liste.map((r) => [r.nature, [r.page, Math.round(r.y * 100)]])), liste, raisons: diagnostic.entete ?? {} };
  };
  const regleAvec = (champsDEntete) => REGLES_FOURNISSEURS.map((r) => (r.id === 'simc' ? { ...r, champsDEntete } : r));

  test('CAD-F1 les quatre cadres sont posés : la date sur la première page, les totaux en pied ; un seul par champ', () => {
    const { places, liste, raisons } = champs(facture());
    assert.deepEqual(places, { date: [1, 10], total_ht: [2, 90], total_tva: [2, 92], total_ttc: [2, 94] });
    assert.equal(liste.length, 4);
    assert.ok(liste.every((r) => r.position === 1));
    assert.deepEqual(raisons, {});
  });
  test('CAD-F2 sans la place donnée par la règle (ou si elle plante) : comme avant, avec la raison nommée', () => {
    for (const f of [undefined, () => null, () => { throw new Error('essai'); }]) {
      const { liste, raisons } = champs(facture(), { regles: regleAvec(f) });
      assert.deepEqual(liste, []);
      assert.deepEqual(raisons, { date: 'non_trouve', total_ht: 'non_trouve', total_tva: 'ambigu', total_ttc: 'non_trouve' });
    }
    assert.deepEqual(champs(facture(), { extraction: lue({ fournisseur: { siren: '123456782' } }) }).liste, [], 'un autre fournisseur ne prend jamais cette règle');
  });
  test('CAD-F3 la place ne porte pas la valeur lue : aucun cadre pour ce champ', () => {
    assert.deepEqual(champs(facture(), { extraction: lue({ date_facture: '2032-03-30', montant_ht: 1001, montant_tva: 201, montant_ttc: 1201 }) }).liste, []);
    // Une place trop large, à côté ou hors de la rangée est refusée par le code commun.
    for (const place of [{ rangee: 3, debut: 0, fin: 40 }, { rangee: 0, debut: 0, fin: 5 }, { rangee: 99, debut: 0, fin: 5 }, { rangee: 3, debut: 9, fin: 2 }, {}]) {
      assert.deepEqual(champs(facture(), { regles: regleAvec(() => ({ date: place, total_ht: place, total_ttc: place })) }).liste, []);
    }
  });
  test('CAD-F4 facture et avoir dans le même fichier, page de relevé en tête : chacun ses cadres, l\'avoir en négatif', () => {
    const AVOIR = '320300002';
    const releve = [rangee(0.1, '10001', NUMERO, 'MARS', '2032', '30/04/32', 'RELEVE', '1'), rangee(0.94, NUMERO, '1 080,00 EUR')];
    const pageAvoir = [enTete(AVOIR, ['31 MARS', '2032 AVOIR']), rangee(0.2, 'REF-9', 'Retour', '-4', '-100,00'), rangee(0.9, 'TOTAL HT = -100,00 TOTAL HT EC = 0,00'),
      rangee(0.92, '10001', '(1) TVA', '20.00%x', '-100,00=', '-20,00 TVA=-20,00'), rangee(0.94, AVOIR, '-120,00 EUR')];
    const pages = [releve, ...facture(), pageAvoir];
    assert.deepEqual(champs(pages, { autresNumeros: [AVOIR] }).places, { date: [2, 10], total_ht: [3, 90], total_tva: [3, 92], total_ttc: [3, 94] });
    const avoir = { numero: AVOIR, date_facture: '2032-03-31', montant_ht: -100, montant_tva: -20, montant_ttc: -120, lignes_lues: [-100] };
    const l = [{ ...ligneRef(1, 'REF-9', -100), quantite: -4 }];
    for (const autresNumeros of [[NUMERO], []]) assert.deepEqual(champs(pages, { lignes: l, extraction: lue(avoir), autresNumeros }).places, { date: [4, 10], total_ht: [4, 90], total_tva: [4, 92], total_ttc: [4, 94] });
  });
  test('CAD-F5 deux taux de TVA : le total de TVA n\'est pas imprimé, aucun cadre ; les autres restent', () => {
    const tva = [rangee(0.92, '10001', '(1) TVA', '5.50%x', '200,00=', '11,00 TVA=11,00'), rangee(0.93, '10001', '(2) TVA', '20.00%x', '800,00=', '160,00 TVA=160,00')];
    const { places } = champs(facture({ tva }), { extraction: lue({ montant_tva: 171 }) });
    assert.deepEqual(Object.keys(places), ['date', 'total_ht', 'total_ttc']);
  });
  test('CAD-F6 la date en un seul morceau (« 30 SEPTEMBRE2032 ») est cadrée aussi', () => {
    const p = facture(); p[0][0] = enTete(NUMERO, ['30 SEPTEMBRE2032 .LCR 30 jours']); p[1][0] = p[0][0];
    assert.deepEqual(champs(p, { extraction: lue({ date_facture: '2032-09-30' }) }).places.date, [1, 10]);
  });
});
