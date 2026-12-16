// PR R-A (migration 091), seuils de RÉUSSITE de R-C1 : le calcul PUR du taux de réussite de la lecture de l'IA (functions/src/base/ecarts-lecture-taux.js) et les textes SQL de comptage, comparés à ceux que rejoue le test SQL.
// Chaque test commence par le numéro du critère du brief R-A. Données inventées.
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { calculerTaux, periodeParDefaut, SEUIL_MIN_LECTURES, SEUIL_VERT_PCT, SEUIL_ORANGE_PCT, PERIODE_DEFAUT_MOIS, PERIODE_MAX_MOIS } from '../functions/src/base/ecarts-lecture-taux.js';
import { DECLARATIONS, SQL_NUMERATEUR, SQL_LUS_ENTETE, SQL_LUS_LIGNES } from '../functions/src/base/ecarts-lecture-declarations.js';

describe('RC1-1 le taux de RÉUSSITE (calcul pur, seuils de R-C1 qui remplacent les seuils d\'erreur 3 % / 10 % de R-A)', () => {
  test('RC1-1 les constantes sont celles de la décision de Jérôme du 15/12 (5 lectures, vert 95 %, orange 90 %, 3 mois, 24 mois)', () => {
    assert.deepEqual([SEUIL_MIN_LECTURES, SEUIL_VERT_PCT, SEUIL_ORANGE_PCT, PERIODE_DEFAUT_MOIS, PERIODE_MAX_MOIS], [5, 95, 90, 3, 24]);
  });
  test('RC1-1 100 lectures et 0, 4, 5, 6, 10, 11 écarts : 100 % vert, 96,0 % vert, 95,0 % vert, 94,0 % orange, 90,0 % orange, 89,0 % rouge', () => {
    const attendu = { 0: [100, 'vert'], 4: [96, 'vert'], 5: [95, 'vert'], 6: [94, 'orange'], 10: [90, 'orange'], 11: [89, 'rouge'] };
    for (const [e, [taux, niveau]] of Object.entries(attendu)) {
      assert.deepEqual(calculerTaux({ nb_ecarts: Number(e), nb_lus: 100 }), { nb_ecarts: Number(e), nb_lus: 100, taux_reussite_pct: taux, niveau }, `${e} écarts`);
    }
    assert.ok(!('taux_pct' in calculerTaux({ nb_ecarts: 4, nb_lus: 100 })), 'plus aucun taux d\'erreur rendu');
  });
  test('RC1-1 moins de 5 lectures : « pas assez de données » (jamais 0 %, jamais un taux) ; lectures inconnues : insuffisant, jamais zéro ; 5 lectures exactes : calculé', () => {
    for (const lus of [0, 1, 4]) assert.deepEqual(calculerTaux({ nb_ecarts: 3, nb_lus: lus }), { nb_ecarts: 3, nb_lus: lus, taux_reussite_pct: null, niveau: 'insuffisant' });
    assert.deepEqual(calculerTaux({ nb_ecarts: 0, nb_lus: 5 }), { nb_ecarts: 0, nb_lus: 5, taux_reussite_pct: 100, niveau: 'vert' });
    assert.deepEqual(calculerTaux({ nb_ecarts: 1, nb_lus: 5 }), { nb_ecarts: 1, nb_lus: 5, taux_reussite_pct: 80, niveau: 'rouge' });
    for (const inconnu of [null, undefined, -1, 2.5, '12', NaN]) assert.deepEqual(calculerTaux({ nb_ecarts: 1, nb_lus: inconnu }).taux_reussite_pct, null);
    assert.equal(calculerTaux().niveau, 'insuffisant');
  });
  test('RC1-1 arrondi VERS LE BAS à 0,1 % : 1 écart sur 10 000 lectures = 99,9 % (jamais 100 % tant qu\'il reste un écart) ; plus d\'écarts que de lectures : 0 %, jamais négatif', () => {
    assert.equal(calculerTaux({ nb_ecarts: 1, nb_lus: 10000 }).taux_reussite_pct, 99.9);
    assert.equal(calculerTaux({ nb_ecarts: 1, nb_lus: 3000 }).taux_reussite_pct, 99.9);   // 99,966… : vers le bas
    assert.equal(calculerTaux({ nb_ecarts: 2, nb_lus: 3 * 1000 }).taux_reussite_pct, 99.9);
    assert.equal(calculerTaux({ nb_ecarts: 1, nb_lus: 6 }).taux_reussite_pct, 83.3);       // 83,33…
    assert.deepEqual(calculerTaux({ nb_ecarts: 9, nb_lus: 6 }), { nb_ecarts: 9, nb_lus: 6, taux_reussite_pct: 0, niveau: 'rouge' });
  });
  test('RC1-1 les seuils se jugent sur le rapport EXACT, en entiers, pas sur l\'arrondi (50 sur 1000 = 95,0 % vert ; 51 sur 1000 = 94,9 % orange ; 100 sur 1000 orange ; 101 sur 1000 rouge)', () => {
    assert.equal(calculerTaux({ nb_ecarts: 50, nb_lus: 1000 }).niveau, 'vert');
    assert.equal(calculerTaux({ nb_ecarts: 51, nb_lus: 1000 }).niveau, 'orange');
    assert.equal(calculerTaux({ nb_ecarts: 100, nb_lus: 1000 }).niveau, 'orange');
    assert.equal(calculerTaux({ nb_ecarts: 101, nb_lus: 1000 }).niveau, 'rouge');
    // 94,96 % s'afficherait 94,9 (vers le bas) et reste orange : 504 sur 10 000 ; 95,04 % reste vert : 496 sur 10 000.
    assert.deepEqual([calculerTaux({ nb_ecarts: 504, nb_lus: 10000 }).taux_reussite_pct, calculerTaux({ nb_ecarts: 504, nb_lus: 10000 }).niveau], [94.9, 'orange']);
    assert.deepEqual([calculerTaux({ nb_ecarts: 496, nb_lus: 10000 }).taux_reussite_pct, calculerTaux({ nb_ecarts: 496, nb_lus: 10000 }).niveau], [95, 'vert']);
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
