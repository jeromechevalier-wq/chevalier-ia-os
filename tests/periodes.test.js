// Périodes toutes faites des filtres « Du / Au » (js/os/periodes.js, demande du propriétaire du 08/12/2026) : calcul en heure locale, semaine lundi → dimanche.
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { PERIODES, calculerPeriode, periodeCorrespondante, jourTexte } from '../js/os/periodes.js';

const au = (cle, y, m, j) => calculerPeriode(cle, new Date(y, m - 1, j, 12));
const dit = (x) => `${x.du}→${x.au}`;

describe('periodes : calcul des plages', () => {
  test('P1 l’ordre et les libellés des choix sont ceux de la demande', () => {
    assert.deepEqual(PERIODES.map((p) => p.libelle), ['Personnalisé', 'Aujourd’hui', 'Hier', 'Semaine courante', 'Semaine précédente', 'Mois courant', 'Mois précédent', '12 derniers mois', 'Année courante']);
  });
  test('P2 Personnalisé et une clé inconnue ne calculent rien', () => {
    assert.equal(calculerPeriode('personnalise'), null);
    assert.equal(calculerPeriode('nimporte'), null);
  });
  test('P3 Aujourd’hui / Hier, y compris au 1er janvier (hier = 31 décembre) et au 1er mars (hier = 28 février, 29 en bissextile)', () => {
    assert.equal(dit(au('aujourdhui', 2026, 12, 8)), '2026-12-08→2026-12-08');
    assert.equal(dit(au('hier', 2027, 1, 1)), '2026-12-31→2026-12-31');
    assert.equal(dit(au('hier', 2027, 3, 1)), '2027-02-28→2027-02-28');
    assert.equal(dit(au('hier', 2028, 3, 1)), '2028-02-29→2028-02-29');
  });
  test('P4 semaine = lundi à dimanche : un dimanche appartient à la semaine qui se termine ce jour-là', () => {
    assert.equal(dit(au('semaine', 2026, 12, 8)), '2026-12-07→2026-12-13'); // mardi
    assert.equal(dit(au('semaine', 2026, 12, 7)), '2026-12-07→2026-12-13'); // lundi
    assert.equal(dit(au('semaine', 2026, 12, 6)), '2026-11-30→2026-12-06'); // dimanche
    assert.equal(dit(au('semaine_precedente', 2026, 12, 8)), '2026-11-30→2026-12-06');
  });
  test('P5 la semaine à cheval sur deux années', () => {
    assert.equal(dit(au('semaine', 2027, 1, 1)), '2026-12-28→2027-01-03'); // vendredi 1er janvier 2027
    assert.equal(dit(au('semaine_precedente', 2027, 1, 1)), '2026-12-21→2026-12-27');
    assert.equal(dit(au('semaine_precedente', 2027, 1, 4)), '2026-12-28→2027-01-03'); // lundi 4 janvier
  });
  test('P6 mois courant et précédent : fins de mois (30, 31, février bissextile) et janvier → décembre', () => {
    assert.equal(dit(au('mois', 2026, 12, 8)), '2026-12-01→2026-12-31');
    assert.equal(dit(au('mois', 2026, 11, 30)), '2026-11-01→2026-11-30');
    assert.equal(dit(au('mois', 2028, 2, 10)), '2028-02-01→2028-02-29');
    assert.equal(dit(au('mois', 2027, 2, 10)), '2027-02-01→2027-02-28');
    assert.equal(dit(au('mois_precedent', 2027, 1, 15)), '2026-12-01→2026-12-31');
    assert.equal(dit(au('mois_precedent', 2026, 12, 31)), '2026-11-01→2026-11-30');
    assert.equal(dit(au('mois_precedent', 2026, 3, 31)), '2026-02-01→2026-02-28');
    assert.equal(dit(au('mois_precedent', 2028, 3, 31)), '2028-02-01→2028-02-29');
  });
  test('P7 12 derniers mois : douze mois glissants, bornes comprises, 29 février géré', () => {
    assert.equal(dit(au('douze_mois', 2026, 12, 8)), '2025-12-09→2026-12-08');
    assert.equal(dit(au('douze_mois', 2027, 1, 1)), '2026-01-02→2027-01-01');
    assert.equal(dit(au('douze_mois', 2028, 2, 29)), '2027-03-01→2028-02-29');
    assert.equal(dit(au('douze_mois', 2027, 2, 28)), '2026-03-01→2027-02-28');
    assert.equal(dit(au('douze_mois', 2028, 12, 31)), '2028-01-01→2028-12-31');
  });
  test('P8 année courante : 1er janvier → 31 décembre, aux deux bouts de l’année', () => {
    assert.equal(dit(au('annee', 2026, 1, 1)), '2026-01-01→2026-12-31');
    assert.equal(dit(au('annee', 2026, 12, 31)), '2026-01-01→2026-12-31');
  });
  test('P9 heure locale : une heure tardive ou matinale ne change pas le jour (aucun passage par UTC)', () => {
    const tard = calculerPeriode('aujourdhui', new Date(2026, 11, 31, 23, 59, 59));
    const tot = calculerPeriode('aujourdhui', new Date(2027, 0, 1, 0, 0, 1));
    assert.equal(dit(tard), '2026-12-31→2026-12-31');
    assert.equal(dit(tot), '2027-01-01→2027-01-01');
    assert.equal(jourTexte(new Date(2026, 0, 1, 0, 30)), '2026-01-01');
  });
  test('P10 chaque plage est dans l’ordre (du ≤ au) pour chaque jour de plusieurs années', () => {
    for (let d = new Date(2026, 0, 1, 12); d.getFullYear() < 2030; d = new Date(d.getFullYear(), d.getMonth(), d.getDate() + 1, 12)) {
      for (const p of PERIODES.slice(1)) { const x = calculerPeriode(p.cle, d); assert.ok(x.du <= x.au, `${p.cle} ${jourTexte(d)}`); }
    }
  });
  test('P11 periodeCorrespondante : une plage identique est reconnue, sinon (ou dates vides) « Personnalisé »', () => {
    const t = new Date(2026, 11, 8, 12);
    assert.equal(periodeCorrespondante('2026-12-01', '2026-12-31', t), 'mois');
    assert.equal(periodeCorrespondante('2026-12-02', '2026-12-31', t), 'personnalise');
    assert.equal(periodeCorrespondante('', '', t), 'personnalise');
    assert.equal(periodeCorrespondante('2026-12-01', '', t), 'personnalise');
  });
});
