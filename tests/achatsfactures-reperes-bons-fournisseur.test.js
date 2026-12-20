// Repères (cadres jaunes) du bon de livraison et de son chantier pour un fournisseur dont le PDF écrit « jj/mm BL No <numéro> … | Chantier : … » sur UNE rangée.
// Règle PROPRE AU FOURNISSEUR (fichier de fournisseurs/, visible dans Réglages › Lecture IA › « Règles de lecture »). Données INVENTÉES, aucune IA, aucun réseau.
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { repererFacture } from '../functions/src/base/lecture-factures/reperes.js';
import { repererFactureAvant } from './_reperes-main-ref.js';
import { REGLES_FOURNISSEURS, decrireReglesFournisseurs } from '../functions/src/base/lecture-factures/fournisseurs/index.js';

const regle = REGLES_FOURNISSEURS.find((r) => typeof r.rangeeDeBon === 'function');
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
