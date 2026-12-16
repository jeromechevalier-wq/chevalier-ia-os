// Module Trésorerie, PR 6 : la logique de l'ÉCRAN Prévision (js/modules/tresorerie/logique-prevision.js) : formats, textes, barres et option du graphique. Aucune règle de calcul (elles sont dans
// les vues de la base). Aucun réseau, aucune horloge.
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  euros, moins, plus, signe, lireSolde, libelleSemaine, sousBarre, phraseTrou, barres, optionGraphique, descriptionGraphique, titreSemaine, TEXTES_PREVISION, BULLES_PREVISION,
  ACTION_LIRE_PREVISION, ACTION_SAISIR_SOLDE,
} from '../js/modules/tresorerie/logique-prevision.js';
import { creerDonnees } from '../js/modules/tresorerie/donnees.js';

/** Les espaces insécables des nombres deviennent des espaces simples (le test se lit mieux). */
const n = (t) => String(t).replace(/[\u00a0\u202f]/g, ' ');
const SEM = (rang, debut, a_payer, a_recevoir, solde_fin) => ({ rang, debut, fin: debut, a_payer, a_recevoir, solde_fin });
const PREV = { solde_calcule: 10000000, semaines: [SEM(0, '2026-12-14', 7000000, 0, 3000000), SEM(1, '2026-12-21', 5000000, 0, -2000000), SEM(2, '2026-12-28', 0, 7700000, 5700000), SEM(3, '2027-01-04', 1500000, 0, 4200000)] };
const COULEURS = { ok: '#00aa00', retard: '#cc0000', texte: '#111111', texte2: '#666666', bordure: '#dddddd' };

describe('T-PR6.20 formats', () => {
  test('T-PR6.20 euros, moins, plus, signe : le signe est écrit comme dans le tableau, zéro sans signe', () => {
    assert.equal(euros(10000), '100,00');
    assert.equal(euros(-5000), '-50,00');
    assert.equal(euros(null), '');
    assert.equal(moins(10000), '-100,00');
    assert.equal(moins(0), '0,00');
    assert.equal(plus(10000), '+100,00');
    assert.equal(plus(0), '0,00');
    assert.equal(signe(-10000), '-100,00');
    assert.equal(n(signe(100000)), '+1 000,00');
    assert.equal(signe(null), '');
  });
  test('T-PR6.20 lireSolde : virgule, point, espaces, € et signe moins ; négatif permis ; le reste = null', () => {
    assert.equal(lireSolde('1 250,00'), 125000);
    assert.equal(lireSolde('100'), 10000);
    assert.equal(lireSolde('100,5'), 10050);
    assert.equal(lireSolde('100.50 €'), 10050);
    assert.equal(lireSolde('-300'), -30000);
    assert.equal(lireSolde('−300,50'), -30050);
    assert.equal(lireSolde('0'), 0);
    assert.equal(lireSolde('-0'), 0);
    for (const x of ['', ' ', 'abc', '1,234', '12e3', '--5', '1 2 3,4,5', null, undefined, '99999999999']) assert.equal(lireSolde(x), null, String(x));
  });
});

describe('T-PR6.21 les barres et les phrases', () => {
  test('T-PR6.21 une barre « Aujourd\'hui » (le solde calculé) puis une par semaine, la semaine en cours comprise', () => {
    const b = barres(PREV);
    assert.deepEqual(b.map((x) => [x.id, x.libelle, x.valeur]), [
      ['aujourdhui', 'Aujourd’hui', 10000000], ['semaine-0', 'Cette semaine', 3000000], ['semaine-1', 'Sem. du 21/12', -2000000], ['semaine-2', 'Sem. du 28/12', 5700000], ['semaine-3', 'Sem. du 04/01', 4200000]]);
  });
  test('T-PR6.21 sans solde calculé ou sans semaine : aucune barre (jamais un graphique à zéro)', () => {
    assert.deepEqual(barres({ solde_calcule: null, semaines: [] }), []);
    assert.deepEqual(barres({ solde_calcule: 100, semaines: [] }), []);
    assert.deepEqual(barres(null), []);
  });
  test('T-PR6.21 sous chaque barre : ce qu\'on paie, ce qu\'on encaisse (mot du 16/12/2026), ou « rien de prévu »', () => {
    assert.equal(sousBarre(SEM(1, '2026-12-21', 5000000, 0, 0)), 'paie 50 000 €');
    assert.equal(sousBarre(SEM(2, '2026-12-28', 0, 7700000, 0)), 'encaisse 77 000 €');
    assert.equal(sousBarre(SEM(2, '2026-12-28', 1050, 2000, 0)), 'paie 11 €\nencaisse 20 €');
    assert.equal(sousBarre(SEM(4, '2027-01-11', 0, 0, 0)), 'rien de prévu');
    assert.equal(libelleSemaine(SEM(0, '2026-12-14')), 'Cette semaine');
  });
  test('T-PR6.21 la phrase rouge : la première semaine sous zéro, avec son manque ; rien si tout passe', () => {
    assert.equal(phraseTrou(PREV), 'Semaine du 21/12 : il manquera 20 000 €.');
    assert.equal(phraseTrou({ semaines: [SEM(0, '2026-12-14', 0, 0, 0), SEM(1, '2026-12-21', 0, 0, 100)] }), null);
    assert.equal(phraseTrou({ semaines: [] }), null);
    assert.equal(phraseTrou(null), null);
  });
  test('T-PR6.21 la phrase rouge : la semaine en cours, et le nombre d\'autres semaines sous zéro', () => {
    assert.equal(phraseTrou({ semaines: [SEM(0, '2026-12-14', 0, 0, -1000), SEM(1, '2026-12-21', 0, 0, -2000)] }), 'Cette semaine : il manquera 10 € (1 autre semaine est aussi sous zéro).');
    assert.match(phraseTrou({ semaines: [SEM(1, '2026-12-21', 0, 0, -1000), SEM(2, '2026-12-28', 0, 0, -2000), SEM(3, '2027-01-04', 0, 0, -3000)] }), /\(2 autres semaines sont aussi sous zéro\)\.$/);
  });
  test('T-PR6.21 les titres de détail', () => {
    assert.equal(titreSemaine(SEM(1, '2026-12-21')), 'Factures de la semaine du 21/12');
    assert.match(titreSemaine(SEM(0, '2026-12-14')), /^Factures de cette semaine/);
  });
});

describe('T-PR6.22 l\'option du graphique', () => {
  const liste = barres(PREV);
  const o = optionGraphique(liste, COULEURS);
  test('T-PR6.22 vert au-dessus de zéro, rouge sous zéro (la couleur vient du thème donné), montant en euros pleins', () => {
    const d = o.series[0].data;
    assert.deepEqual(d.map((x) => x.value), [100000, 30000, -20000, 57000, 42000]);
    assert.deepEqual(d.map((x) => x.itemStyle.color), ['#00aa00', '#00aa00', '#cc0000', '#00aa00', '#00aa00']);
    assert.equal(d[2].label.position, 'bottom');
    assert.equal(d[0].label.position, 'top');
    assert.equal(o.series[0].label.formatter({ value: -20000 }), '−20 000 €');
    assert.match(o.series[0].label.formatter({ value: 100000 }), /^100 000 €$/);
  });
  test('T-PR6.22 la ligne du zéro est tracée à part et l\'axe des semaines reste en bas (les noms ne touchent pas une barre rouge)', () => {
    assert.equal(o.xAxis.axisLine.onZero, false);
    assert.deepEqual(o.series[0].markLine.data, [{ yAxis: 0 }]);
    assert.equal(o.xAxis.triggerEvent, true, 'un clic sur le nom d\'une semaine marche aussi');
    assert.ok(o.yAxis.min < -20000 && o.yAxis.max > 100000, 'de la place pour les montants écrits au bout des barres');
  });
  test('T-PR6.22 sans barre négative, l\'axe part de zéro', () => {
    const p = optionGraphique(barres({ solde_calcule: 1000, semaines: [SEM(0, '2026-12-14', 0, 0, 2000)] }), COULEURS);
    assert.equal(p.yAxis.min, 0);
  });
  test('T-PR6.22 les deux sens la même semaine : chacun sur sa ligne, arrondis à l\'euro ; de la place sous l\'axe pour deux lignes', () => {
    assert.equal(optionGraphique(liste, COULEURS).grid.bottom, 74);
    assert.equal(sousBarre(SEM(2, '2026-12-28', 1050, 2000, 0)).split('\n').length, 2);
  });
  test('T-PR6.22 le nom de chaque semaine et sa ligne « paie / encaisse » sont sur l\'axe', () => {
    const f = o.xAxis.axisLabel.formatter;
    assert.equal(f('aujourdhui'), 'Aujourd’hui');
    assert.equal(f('semaine-1'), 'Sem. du 21/12\npaie 50 000 €');
  });
  test('T-PR6.22 aucune couleur écrite en dur dans le code de l\'écran ni de la logique : elles sont lues dans le thème', () => {
    for (const f of ['logique-prevision.js', 'ecran-prevision.js']) {
      const code = readFileSync(new URL(`../js/modules/tresorerie/${f}`, import.meta.url), 'utf8').replace(/\/\/.*$/gm, '').replace(/\/\*[\s\S]*?\*\//g, '');
      assert.doesNotMatch(code, /#[0-9a-fA-F]{3,8}\b/, f);
      assert.doesNotMatch(code, /rgb\(|hsl\(/, f);
    }
  });
  test('T-PR6.22 le graphique se lit aussi à voix haute : une phrase avec chaque barre', () => {
    assert.equal(descriptionGraphique(liste), 'Ce qui restera sur le compte : Aujourd’hui 100 000 €, Cette semaine 30 000 €, Sem. du 21/12 moins 20 000 €, Sem. du 28/12 57 000 €, Sem. du 04/01 42 000 €.');
  });
});

describe('T-PR6.23 textes et appels', () => {
  test('T-PR6.23 la phrase « sans solde » est celle de la spec, la même sur les cases et à la place du graphique', () => {
    assert.equal(BULLES_PREVISION.aucunSolde, 'Tape le solde lu à la banque.');
    assert.match(BULLES_PREVISION.graphique, /^Tape le solde lu à la banque/);
  });
  test('T-PR6.23 les deux cases se nomment comme dans la spec', () => {
    assert.equal(TEXTES_PREVISION.paye, 'Payé depuis cette saisie');
    assert.equal(TEXTES_PREVISION.soldeCalcule, 'Solde calculé aujourd’hui');
    assert.equal(TEXTES_PREVISION.vaRester, 'Va rester à la fin du mois');
    assert.equal(TEXTES_PREVISION.aPayer, 'Encore à payer d’ici la fin du mois');
  });
  test('T-PR6.23 donnees : lirePrevision n\'envoie rien, saisirSolde envoie des centimes entiers et une date', async () => {
    const appels = [];
    const d = creerDonnees({ client: { action: async (nom, corps) => { appels.push([nom, corps]); return { ok: true }; } } });
    await d.lirePrevision();
    await d.saisirSolde(125000, '2026-12-15');
    assert.deepEqual(appels, [[ACTION_LIRE_PREVISION, {}], [ACTION_SAISIR_SOLDE, { montant: 125000, date: '2026-12-15' }]]);
    assert.equal(ACTION_LIRE_PREVISION, 'tresorerie_lire_prevision');
    assert.equal(ACTION_SAISIR_SOLDE, 'tresorerie_saisir_solde');
  });
});
