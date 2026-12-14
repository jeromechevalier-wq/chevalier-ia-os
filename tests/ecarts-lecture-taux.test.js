// PR R-A (migration 091) : le calcul PUR du taux d'erreur de la lecture de l'IA (functions/src/base/ecarts-lecture-taux.js) et les textes SQL de comptage, comparés à ceux que rejoue le test SQL.
// Chaque test commence par le numéro du critère du brief R-A. Données inventées.
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { calculerTaux, periodeParDefaut, SEUIL_MIN_LECTURES, SEUIL_ORANGE_PCT, SEUIL_ROUGE_PCT, PERIODE_DEFAUT_MOIS, PERIODE_MAX_MOIS } from '../functions/src/base/ecarts-lecture-taux.js';
import { DECLARATIONS, SQL_NUMERATEUR, SQL_LUS_ENTETE, SQL_LUS_LIGNES } from '../functions/src/base/ecarts-lecture-declarations.js';

describe('RA10 le taux (calcul pur)', () => {
  test('RA10 les constantes sont celles de la décision de Jérôme (5 lectures, 3 %, 10 %, 3 mois, 24 mois)', () => {
    assert.deepEqual([SEUIL_MIN_LECTURES, SEUIL_ORANGE_PCT, SEUIL_ROUGE_PCT, PERIODE_DEFAUT_MOIS, PERIODE_MAX_MOIS], [5, 3, 10, 3, 24]);
  });
  test('RA10 4 écarts sur 100 lectures = 4,0 % orange ; 2 sur 100 = 2,0 % ok ; 3 sur 100 = orange (borne comprise) ; 10 sur 100 = 10,0 % rouge', () => {
    assert.deepEqual(calculerTaux({ nb_ecarts: 4, nb_lus: 100 }), { nb_ecarts: 4, nb_lus: 100, taux_pct: 4, niveau: 'orange' });
    assert.deepEqual(calculerTaux({ nb_ecarts: 2, nb_lus: 100 }), { nb_ecarts: 2, nb_lus: 100, taux_pct: 2, niveau: 'ok' });
    assert.equal(calculerTaux({ nb_ecarts: 3, nb_lus: 100 }).niveau, 'orange');
    assert.deepEqual(calculerTaux({ nb_ecarts: 10, nb_lus: 100 }), { nb_ecarts: 10, nb_lus: 100, taux_pct: 10, niveau: 'rouge' });
  });
  test('RA10 moins de 5 lectures : « pas assez de données » (jamais 0 %, jamais un taux), 5 lectures exactes : calculé', () => {
    for (const lus of [0, 1, 4]) assert.deepEqual(calculerTaux({ nb_ecarts: 3, nb_lus: lus }), { nb_ecarts: 3, nb_lus: lus, taux_pct: null, niveau: 'insuffisant' });
    assert.deepEqual(calculerTaux({ nb_ecarts: 0, nb_lus: 5 }), { nb_ecarts: 0, nb_lus: 5, taux_pct: 0, niveau: 'ok' });
    assert.equal(calculerTaux({ nb_ecarts: 1, nb_lus: 5 }).niveau, 'rouge');   // 20 %
    for (const inconnu of [null, undefined, -1, 2.5, '12', NaN]) assert.equal(calculerTaux({ nb_ecarts: 1, nb_lus: inconnu }).niveau, 'insuffisant');
    assert.equal(calculerTaux().niveau, 'insuffisant');
  });
  test('RA10 les seuils se jugent sur le rapport EXACT, pas sur l\'arrondi (29 sur 1000 = 2,9 % ok ; 30 sur 1000 orange ; 99 sur 1000 = 9,9 % orange ; 100 sur 1000 rouge)', () => {
    assert.equal(calculerTaux({ nb_ecarts: 29, nb_lus: 1000 }).niveau, 'ok');
    assert.equal(calculerTaux({ nb_ecarts: 30, nb_lus: 1000 }).niveau, 'orange');
    assert.equal(calculerTaux({ nb_ecarts: 99, nb_lus: 1000 }).niveau, 'orange');
    assert.equal(calculerTaux({ nb_ecarts: 100, nb_lus: 1000 }).niveau, 'rouge');
    // 2,96 % s'arrondit à 3,0 mais reste « ok » : 296 sur 10000.
    const t = calculerTaux({ nb_ecarts: 296, nb_lus: 10000 });
    assert.equal(t.taux_pct, 3);
    assert.equal(t.niveau, 'ok');
  });
});

describe('RA10 la période par défaut (bornes au fuseau de Paris, mois civils)', () => {
  test('RA10 le 15 décembre 2026 midi : du 1er octobre 00 h (heure de Paris) au 1er janvier 2027 00 h exclu', () => {
    const p = periodeParDefaut(Date.UTC(2026, 11, 15, 11, 0, 0));
    assert.equal(p.du, '2026-09-30T22:00:00.000Z');   // 1er octobre à minuit, heure d'été (UTC+2)
    assert.equal(p.au, '2026-12-31T23:00:00.000Z');   // 1er janvier à minuit, heure d'hiver (UTC+1)
  });
  test('RA10 le 31 décembre 23 h 30 heure de Paris est encore dans décembre ; le 1er janvier 00 h 10 est déjà dans janvier', () => {
    assert.equal(periodeParDefaut(Date.UTC(2026, 11, 31, 22, 30, 0)).au, '2026-12-31T23:00:00.000Z');
    assert.equal(periodeParDefaut(Date.UTC(2026, 11, 31, 23, 10, 0)).au, '2027-01-31T23:00:00.000Z');
  });
  test('RA10 la durée est bornée entre 1 et 24 mois', () => {
    const maintenant = Date.UTC(2026, 11, 15, 11, 0, 0);
    assert.equal(periodeParDefaut(maintenant, 1).du, '2026-11-30T23:00:00.000Z');
    assert.equal(periodeParDefaut(maintenant, 999).du, periodeParDefaut(maintenant, 24).du);
    assert.equal(periodeParDefaut(maintenant, 0).du, periodeParDefaut(maintenant, 1).du);
  });
});

describe('RA10 les requêtes de comptage du service sont celles du test SQL', () => {
  const sqlDuTest = readFileSync(new URL('../outils/base/tests/91_ecarts_lecture.sql', import.meta.url), 'utf8');
  const bloc = (nom) => {
    const m = sqlDuTest.match(new RegExp(`-- DECL-SQL-DEBUT ${nom}\\nprepare [a-z_]+ \\([^)]*\\) as\\n([\\s\\S]*?);\\n-- DECL-SQL-FIN ${nom}`));
    assert.ok(m, `bloc ${nom} introuvable dans le test SQL`);
    return m[1];
  };
  const net = (s) => s.replace(/\s+/g, ' ').trim();
  test('RA10 numérateur, factures lues et lignes lues : même texte (aux blancs près) que ce que le test SQL rejoue', () => {
    assert.equal(net(SQL_NUMERATEUR), net(bloc('numerateur')));
    assert.equal(net(SQL_LUS_ENTETE), net(bloc('lus_entete')));
    assert.equal(net(SQL_LUS_LIGNES), net(bloc('lus_lignes')));
  });
  test('RA10 chaque champ de la déclaration de facture_achat est dans la liste de la migration, et chaque champ « ligne_ » compte des lignes', () => {
    const migration = readFileSync(new URL('../outils/base/migrations/091_ecarts_lecture.sql', import.meta.url), 'utf8');
    const d = DECLARATIONS.facture_achat;
    assert.equal(d.champs.length, 16);
    for (const c of d.champs) { assert.ok(migration.includes(`'${c}'`), `${c} dans la migration`); assert.ok(d.libelles_champs[c], `${c} a un nom court`); }
    assert.deepEqual(d.champs.filter((c) => d.lus.de(c) === 'lignes'), d.champs.filter((c) => c.startsWith('ligne_')));
  });
});
