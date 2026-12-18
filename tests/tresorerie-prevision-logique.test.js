// Module Trésorerie, PR 6 : la logique de l'ÉCRAN Prévision (js/modules/tresorerie/logique-prevision.js) : formats, textes, barres et option du graphique. Aucune règle de calcul (elles sont dans
// les vues de la base). Aucun réseau, aucune horloge.
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  eurosPleins, eurosRonds, signeRond, euros, moins, plus, signe, lireSolde, libelleSemaine, sousBarre, phraseTrou, barres, optionGraphique, descriptionGraphique, titreSemaine, TEXTES_PREVISION, BULLES_PREVISION,
  ACTION_LIRE_PREVISION, ACTION_SAISIR_SOLDE,
} from '../js/modules/tresorerie/logique-prevision.js';
import { creerDonnees } from '../js/modules/tresorerie/donnees.js';

/** Les espaces insécables des nombres deviennent des espaces simples (le test se lit mieux). */
const n = (t) => String(t).replace(/[\u00a0\u202f]/g, ' ');
const SEM = (rang, debut, a_payer, a_recevoir, solde_fin) => ({ rang, debut, fin: debut, a_payer, a_recevoir, solde_fin });
const PREV = { solde_calcule: 10000000, semaines: [SEM(0, '2026-12-14', 7000000, 0, 3000000), SEM(1, '2026-12-21', 5000000, 0, -2000000), SEM(2, '2026-12-28', 0, 7700000, 5700000), SEM(3, '2027-01-04', 1500000, 0, 4200000)] };
const COULEURS = { ok: '#00aa00', retard: '#cc0000', texte: '#111111', texte2: '#666666', bordure: '#dddddd' };

describe('T-PR6.20 formats', () => {
  test('T-PR6.20 une somme s\u2019écrit comme dans le tableau de la Trésorerie : « 1\u00a0000,00\u00a0€ », U+00A0 des milliers et avant « € », jamais U+202F', () => {
    for (const t of [eurosPleins(100000), eurosRonds(100000), signeRond(100000), euros(100000)]) assert.ok(!/\u202f/.test(t), 'pas d\u2019espace fine');
    assert.equal(eurosPleins(100000), '1\u00a0000,00\u00a0€');
    assert.equal(eurosRonds(100000), '1\u00a0000,00\u00a0€');
    assert.equal(signeRond(-100000), '−1\u00a0000,00\u00a0€');
    assert.equal(eurosPleins(-1050), '10,50\u00a0€');
    assert.equal(euros(100000), '1\u00a0000,00');
    assert.equal(euros(-100000), '-1\u00a0000,00');
    assert.equal(moins(100000), '-1\u00a0000,00');
    assert.equal(plus(100000), '+1\u00a0000,00');
  });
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
    assert.equal(lireSolde('100.50\u00a0€'), 10050);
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
    assert.equal(sousBarre(SEM(1, '2026-12-21', 5000000, 0, 0)), 'paie 50\u00a0000,00\u00a0€');
    assert.equal(sousBarre(SEM(2, '2026-12-28', 0, 7700000, 0)), 'encaisse 77\u00a0000,00\u00a0€');
    assert.equal(sousBarre(SEM(2, '2026-12-28', 1050, 2000, 0)), 'paie 10,50\u00a0€\nencaisse 20,00\u00a0€');
    assert.equal(sousBarre(SEM(4, '2027-01-11', 0, 0, 0)), 'rien de prévu');
    assert.equal(libelleSemaine(SEM(0, '2026-12-14')), 'Cette semaine');
  });
  test('T-PR6.21 la phrase rouge : la première semaine sous zéro, avec son manque ; rien si tout passe', () => {
    assert.equal(phraseTrou(PREV), 'Semaine du 21/12 : il manquera 20\u00a0000,00\u00a0€.');
    assert.equal(phraseTrou({ semaines: [SEM(0, '2026-12-14', 0, 0, 0), SEM(1, '2026-12-21', 0, 0, 100)] }), null);
    assert.equal(phraseTrou({ semaines: [] }), null);
    assert.equal(phraseTrou(null), null);
  });
  test('T-PR6.21 la phrase rouge : la semaine en cours, et le nombre d\'autres semaines sous zéro', () => {
    assert.equal(phraseTrou({ semaines: [SEM(0, '2026-12-14', 0, 0, -1000), SEM(1, '2026-12-21', 0, 0, -2000)] }), 'Cette semaine : il manquera 10,00\u00a0€ (1 autre semaine est aussi sous zéro).');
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
    assert.equal(o.series[0].label.formatter({ value: -20000 }), '−20\u00a0000,00\u00a0€');
    assert.match(o.series[0].label.formatter({ value: 100000 }), /^100\u00a0000,00\u00a0€$/);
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
    assert.equal(f('semaine-1'), 'Sem. du 21/12\npaie 50\u00a0000,00\u00a0€');
  });
  test('T-PR6.22 aucune couleur écrite en dur dans le code de l\'écran ni de la logique : elles sont lues dans le thème', () => {
    for (const f of ['logique-prevision.js', 'ecran-prevision.js']) {
      const code = readFileSync(new URL(`../js/modules/tresorerie/${f}`, import.meta.url), 'utf8').replace(/\/\/.*$/gm, '').replace(/\/\*[\s\S]*?\*\//g, '');
      assert.doesNotMatch(code, /#[0-9a-fA-F]{3,8}\b/, f);
      assert.doesNotMatch(code, /rgb\(|hsl\(/, f);
    }
  });
  test('T-PR6.22 le graphique se lit aussi à voix haute : une phrase avec chaque barre', () => {
    assert.equal(descriptionGraphique(liste), 'Ce qui restera sur le compte : Aujourd’hui 100\u00a0000,00\u00a0€, Cette semaine 30\u00a0000,00\u00a0€, Sem. du 21/12 moins 20\u00a0000,00\u00a0€, Sem. du 28/12 57\u00a0000,00\u00a0€, Sem. du 04/01 42\u00a0000,00\u00a0€.');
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

// ————— 16/12/2026 soir : graphique « Le solde, du plus bas au plus haut » (dessins solde-plus-bas-plus-haut 2 à 5). Un test par critère (G1 à G8 ; G9 et G10 dans le navigateur). —————
import {
  calculerJours, regrouper, finHorizon, lundiDe, phraseAlerte, creuxDuMois, texteCreux, derniereFacture, phraseDerniereFacture, phraseDuree, lignesBulle, optionBasHaut, titrePeriode,
  descriptionBasHaut, VUES_BARRES, VUE_BARRES_DEFAUT, finRepetitionsMontree, phraseFinRepetitions, placerBulle, mouvementsConnus,
} from '../js/modules/tresorerie/logique-prevision.js';

const M = (id, date, montant, repetition = false) => ({ id, date, montant, repetition });
/** Le jeu du dessin : 100 000,00 € aujourd'hui (16/12) ; −90 000,00 € le 18/12 (il reste 10 000,00 € le matin du 22/12) ; le 22/12 : −30 000,00 € (Société B) et +15 000,00 € (Société E) ; puis des factures
 * jusqu'au 15/01 et un loyer qui revient chaque mois. */
const JEU = () => ({
  aujourdhui: '2026-12-16', fin_mois: '2026-12-31', solde_calcule: 10000000,
  mouvements: [
    M('f18', '2026-12-18', -9000000), M('b', '2026-12-22', -3000000), M('e', '2026-12-22', 1500000), M('e2', '2026-12-29', 6200000),
    M('f15', '2027-01-15', -1500000), M('loyer1', '2027-01-20', -100000, true), M('loyer2', '2027-02-20', -100000, true), M('loyer3', '2027-03-20', -100000, true),
  ],
  lignes: { b: { nom: 'Société B', numero: 'FA-202', montant: -3000000 }, e: { nom: 'Société E', numero: 'FC-77', montant: 1500000 }, f18: { nom: 'Société A', numero: 'FA-1', montant: -9000000 } },
});
const JOURS = () => calculerJours(JEU());

describe('G graphique « plus bas / plus haut »', () => {
  test('G1 trois tailles de barres, « Semaine » par défaut : 3 mois = 91 jours, 14 semaines (lundi → dimanche), 4 mois du calendrier', () => {
    assert.deepEqual(VUES_BARRES.map(([, l]) => l), ['Jour', 'Semaine', 'Mois']);
    assert.equal(VUE_BARRES_DEFAUT, 'semaine');
    assert.equal(finHorizon('2026-12-16'), '2027-03-16');
    assert.equal(finHorizon('2026-11-30'), '2027-02-28', 'un 30 devient le dernier jour d’un mois plus court');
    assert.equal(lundiDe('2026-12-16'), '2026-12-14');
    assert.equal(regrouper(JOURS(), 'jour').length, 91);
    const semaines = regrouper(JOURS(), 'semaine');
    assert.equal(semaines.length, 14);
    assert.deepEqual([semaines[0].debut, semaines[0].fin, semaines[1].debut, semaines[1].fin], ['2026-12-16', '2026-12-20', '2026-12-21', '2026-12-27']);
    assert.deepEqual(regrouper(JOURS(), 'mois').map((p) => p.libelle.split('\n')[0]), ['déc. (dès le 16)', 'janv.', 'févr.', 'mars (au 16)']);
  });
  test('G2 une période : plus bas = le plus bas de ses jours, plus haut = le plus haut, début = premier matin, fin = dernier soir ; la barre est rouge sous 0 €, verte au-dessus, avec ses deux petits traits', () => {
    const s = regrouper(JOURS(), 'semaine')[1];   // semaine du 21/12
    assert.deepEqual({ matin: s.matin, bas: s.bas, haut: s.haut, soir: s.soir, jour_bas: s.jour_bas }, { matin: 1000000, bas: -2000000, haut: 2500000, soir: -500000, jour_bas: '2026-12-22' });
    const COUL = { ...COULEURS, fond: '#ffffff' };
    const o = optionBasHaut([s], COUL);
    const serie = o.series[0];
    assert.equal(serie.type, 'custom');
    assert.equal(serie.markLine.data[0].yAxis, 0, 'la ligne 0,00 € est marquée');
    assert.equal(serie.markLine.data[0].label.formatter, '0,00\u00a0€');
    const api = { value: (k) => serie.data[0].value[k], coord: ([, v]) => [100, v === 0 ? 0 : -v], size: () => [40, 0] };
    const dessin = serie.renderItem({}, api).children;
    const rects = dessin.filter((d) => d.type === 'rect');
    assert.deepEqual(rects.map((r) => r.style.fill), [COUL.ok, COUL.retard], 'vert au-dessus, rouge dessous');
    const verte = rects[0].shape; const rouge = rects[1].shape;
    assert.deepEqual([verte.y, verte.y + verte.height], [-25000, 0], 'verte de 0,00\u00a0€ à 25\u00a0000,00\u00a0€');
    assert.deepEqual([rouge.y, rouge.y + rouge.height], [0, 20000], 'rouge de −20\u00a0000,00\u00a0€ à 0,00\u00a0€');
    const traits = dessin.filter((d) => d.type === 'line');
    assert.equal(traits.length, 2);
    assert.ok(traits[0].shape.x2 <= rects[0].shape.x && traits[0].shape.y1 === -10000, 'petit trait à gauche : 10\u00a0000,00\u00a0€ (début)');
    assert.ok(traits[1].shape.x1 >= rects[0].shape.x + rects[0].shape.width && traits[1].shape.y1 === 5000, 'petit trait à droite : −5\u00a0000,00\u00a0€ (fin)');
    assert.ok(dessin.some((d) => d.type === 'text' && /plus bas −20 000,00 € \(le 22\/12\)/.test(n(d.style.text))), 'le mot accompagne le rouge');
  });
  test('G3 l’exemple du dessin : matin 10 000 €, paiement −30 000 €, encaissement +15 000 € → plus bas −20 000 €, plus haut 25 000 €, fin du jour −5 000 €', () => {
    const j = JOURS().find((d) => d.jour === '2026-12-22');
    assert.deepEqual({ matin: j.matin, bas: j.bas, haut: j.haut, soir: j.soir }, { matin: 1000000, bas: -2000000, haut: 2500000, soir: -500000 });
  });
  test('G3 mêmes mouvements que le calcul de la page : aujourd’hui reçoit les retards et les « à payer » sans date ; un « à encaisser » sans date n’est pas compté ; la fin du mois retombe sur « Va rester »', () => {
    const prev = { aujourdhui: '2026-12-16', solde_calcule: 10000000, mouvements: [M('retard', '2026-12-02', -2000000), M('sd', null, -10000), M('rsd', null, 99900), M('rec-retard', '2026-12-10', 30000), M('d', '2026-12-31', -50000), M('j', '2027-01-02', -70000), M('loin', '2027-06-01', -1)] };
    const jours = calculerJours(prev);
    assert.deepEqual(jours[0].payer_ids.sort(), ['retard', 'sd']);
    assert.deepEqual(jours[0].recevoir_ids, ['rec-retard']);
    const vaRester = 10000000 - 2000000 - 10000 + 30000 - 50000;   // solde − à payer d'ici la fin du mois (sans date compris) + à encaisser d'ici la fin du mois
    assert.equal(jours.find((d) => d.jour === '2026-12-31').soir, vaRester);
    assert.equal(jours[jours.length - 1].soir, vaRester - 70000, 'au-delà des 3 mois, rien n’est compté');
    assert.deepEqual(calculerJours({ ...prev, solde_calcule: null }), [], 'sans solde : aucune barre');
    const bord = calculerJours({ aujourdhui: '2026-12-16', solde_calcule: 0, mouvements: [M('dernier-jour', '2027-03-16', -100), M('lendemain', '2027-03-17', -1000)] });
    assert.equal(bord[bord.length - 1].jour, '2027-03-16');
    assert.deepEqual(bord[bord.length - 1].payer_ids, ['dernier-jour'], 'le 16/03 est compté');
    assert.equal(bord[bord.length - 1].soir, -100, 'le 17/03 ne l’est pas');
  });
  test('G3 aucun mouvement : des barres plates au niveau du solde', () => {
    const p = regrouper(calculerJours({ aujourdhui: '2026-12-16', solde_calcule: 500000, mouvements: [] }), 'semaine');
    assert.ok(p.every((x) => x.bas === 500000 && x.haut === 500000 && x.matin === 500000 && x.soir === 500000));
    assert.equal(phraseAlerte(p), null);
  });
  test('G4 la bulle : « date · plus bas X · fin Y », puis les paiements et les encaissements avec le vrai nom, 3 au plus par sorte, puis « + N autres »', () => {
    const j = regrouper(JOURS(), 'jour').find((p) => p.debut === '2026-12-22');
    assert.deepEqual(lignesBulle(j, JEU().lignes).map((l) => n(l.texte)), ['22/12 · plus bas −20 000,00 € · fin −5 000,00 €', 'Paiements :', 'Société B · FA-202 · −30 000,00 €', 'Encaissements :', 'Société E · FC-77 · +15 000,00 €']);
    const lignes = Object.fromEntries(['a', 'b', 'c', 'd', 'e'].map((x, i) => [x, { nom: `Société ${x.toUpperCase()}`, numero: null, montant: -(i + 1) * 100 }]));
    const p = { taille: 'semaine', rang: 1, nom: 'Semaine du 21/12', debut: '2026-12-21', bas: -1500, soir: -1500, payer_ids: ['a', 'b', 'c', 'd', 'e'], recevoir_ids: [] };
    assert.deepEqual(lignesBulle(p, lignes).map((l) => n(l.texte)), ['Semaine du 21/12 · plus bas −15,00 € · fin −15,00 €', 'Paiements :', 'Société E · −5,00 €', 'Société D · −4,00 €', 'Société C · −3,00 €', '+ 2 autres']);
  });
  test('G5 la phrase rouge suit la taille des barres ; rien si le compte ne passe jamais sous zéro', () => {
    assert.equal(n(phraseAlerte(regrouper(JOURS(), 'jour'))), 'Le 22/12 : le compte passe à −20 000,00 €');
    assert.equal(n(phraseAlerte(regrouper(JOURS(), 'semaine'))), 'Semaine du 21/12 : le compte passe à −20 000,00 €');
    assert.equal(n(phraseAlerte(regrouper(JOURS(), 'mois'))), 'Décembre : le compte passe à −20 000,00 €');
    assert.equal(phraseAlerte(regrouper(calculerJours({ ...JEU(), solde_calcule: 99000000 }), 'semaine')), null);
  });
  test('G6 case « Fin du mois » : « ⚠ passe à −20 000 € le 22/12 » si le plus bas passe sous zéro avant la fin du mois ; sinon rien (« ça passe »)', () => {
    const c = creuxDuMois(JOURS(), '2026-12-31');
    assert.deepEqual(c, { montant: -2000000, jour: '2026-12-22' });
    assert.equal(n(texteCreux(c)), '⚠ passe à −20 000,00 € le 22/12');
    assert.equal(creuxDuMois(calculerJours({ ...JEU(), solde_calcule: 99000000 }), '2026-12-31'), null);
    const tard = calculerJours({ aujourdhui: '2026-12-16', solde_calcule: 1000, mouvements: [M('x', '2027-01-05', -5000)] });
    assert.equal(creuxDuMois(tard, '2026-12-31'), null, 'un creux du mois suivant ne compte pas pour ce mois');
  });
  test('G7 la date de la dernière facture connue (hors dépenses qui reviennent) ; rien si on ne peut pas la calculer', () => {
    assert.equal(derniereFacture(JEU()), '2027-01-15');
    assert.equal(n(phraseDerniereFacture('2027-01-15')), 'Après le 15/01 : seulement les dépenses qui reviennent (les factures ne sont pas encore arrivées).');
    assert.equal(derniereFacture({ ...JEU(), mouvements: JEU().mouvements.filter((m) => m.repetition) }), null, 'que des dépenses qui reviennent');
    assert.equal(derniereFacture({ ...JEU(), mouvements: JEU().mouvements.map(({ repetition, ...m }) => m) }), null, 'l’origine n’est pas connue');
    assert.equal(derniereFacture({ ...JEU(), mouvements: [M('x', '2027-05-01', -1)] }), null, 'après la fin du graphique');
    assert.equal(derniereFacture({ ...JEU(), mouvements: [M('x', '2026-12-01', -1)] }), '2026-12-16', 'toutes les factures connues sont en retard : le repère est aujourd’hui');
    const o = optionBasHaut(regrouper(JOURS(), 'semaine'), { ...COULEURS, fond: '#fff' }, { repere: '2027-01-15' });
    const trait = o.series[0].markLine.data.find((d) => d.xAxis);
    assert.equal(trait.xAxis, 'semaine-2027-01-11', 'le trait est sur la semaine qui contient le 15/01');
    assert.equal(trait.lineStyle.type, 'dashed');
    assert.equal(trait.label.formatter, '15/01');
    assert.equal(optionBasHaut(regrouper(JOURS(), 'semaine'), { ...COULEURS, fond: '#fff' }).series[0].markLine.data.length, 1, 'sans date : ni trait');
  });
  test('G8 sous le titre : « sur 3 mois, du 16/12 au 16/03 »', () => {
    assert.equal(phraseDuree('2026-12-16'), 'sur 3 mois, du 16/12 au 16/03');
  });
  test('G10 les titres des factures d’une barre et la phrase lue à voix haute', () => {
    const [s0, s1] = regrouper(JOURS(), 'semaine');
    assert.match(titrePeriode(s0), /^Factures de cette semaine \(retards et lignes sans date comprises\)$/);
    assert.equal(titrePeriode(s1), 'Factures de la semaine du 21/12');
    assert.equal(titrePeriode(regrouper(JOURS(), 'jour')[6]), 'Factures du 22/12');
    assert.equal(titrePeriode(regrouper(JOURS(), 'mois')[1]), 'Factures de janvier');
    assert.match(n(descriptionBasHaut([s1])), /^Le solde, du plus bas au plus haut : Semaine du 21\/12, de −20 000,00 € à 25 000,00 €, fin −5 000,00 €\.$/);
  });
});

describe('G relecture Fable du 16/12 (PR 1210)', () => {
  test('G7 les dépenses qui reviennent ne sont créées que jusqu’au dernier jour du 2e mois suivant : second trait et « Après le 28/02 : les dépenses qui reviennent ne sont pas encore comptées. » (aujourd’hui = 31/12)', () => {
    const prev = { aujourdhui: '2026-12-31', fin_repetitions: '2027-02-28', solde_calcule: 100, mouvements: [] };
    assert.equal(finRepetitionsMontree(prev), '2027-02-28');
    assert.equal(n(phraseFinRepetitions('2027-02-28')), 'Après le 28/02 : les dépenses qui reviennent ne sont pas encore comptées.');
    const o = optionBasHaut(regrouper(calculerJours(prev), 'semaine'), { ...COULEURS, fond: '#fff' }, { repereRepetitions: '2027-02-28' });
    const trait = o.series[0].markLine.data.find((d) => d.xAxis);
    assert.equal(trait.xAxis, 'semaine-2027-02-22');
    assert.equal(trait.lineStyle.type, 'dotted');
    assert.equal(finRepetitionsMontree({ ...prev, fin_repetitions: '2027-03-31' }), null, 'au bout du graphique : rien à dire');
    assert.equal(finRepetitionsMontree({ ...prev, fin_repetitions: undefined }), null, 'serveur pas à jour : rien');
  });
  test('G2 serveur pas encore à jour (aucun champ « mouvements ») : aucun jour, et la case « Fin du mois » ne conclut pas « ça passe »', () => {
    const prev = { aujourdhui: '2026-12-16', solde_calcule: 10000, fin_mois: '2026-12-31' };
    assert.equal(mouvementsConnus(prev), false);
    assert.deepEqual(calculerJours(prev), []);
    assert.equal(creuxDuMois(calculerJours(prev), prev.fin_mois), undefined);
    assert.equal(mouvementsConnus({ ...prev, mouvements: [] }), true);
    assert.equal(creuxDuMois(calculerJours({ ...prev, mouvements: [] }), prev.fin_mois), null, 'mouvements connus, aucun creux : « ça passe »');
  });
  test('G4 la bulle se pose au-dessus du haut de la barre ; sinon à côté, jamais sous la ligne 0 €', () => {
    const taille = { contentSize: [200, 80], viewSize: [800, 280] };
    assert.deepEqual(placerBulle({ x: 300, large: 20, haut: 150, zero: 200 }, [0, 0], taille), [200, 62]);
    const [x, y] = placerBulle({ x: 300, large: 20, haut: 40, zero: 200 }, [0, 0], taille);
    assert.equal(x, 320);
    assert.ok(y + 80 <= 200, 'au-dessus de la ligne 0,00\u00a0€');
    assert.equal(placerBulle({ x: 700, large: 20, haut: 40, zero: 200 }, [0, 0], taille)[0], 480, 'trop près du bord droit : à gauche');
    assert.deepEqual(placerBulle({ x: 100, large: 10, haut: 150, zero: 200 }, [0, 0], taille, 84), [84, 62], 'jamais sur les montants de l’axe');
  });
  test('G1 en vue « Jour », la barre prend tout le pas (une ligne continue) et « Aujourd’hui » est écrit au-dessus de la première', () => {
    const jours = regrouper(JOURS(), 'jour');
    const serie = optionBasHaut(jours, { ...COULEURS, fond: '#fff' }).series[0];
    const api = { value: (k) => serie.data[0].value[k], coord: ([, v]) => [100, v === 0 ? 0 : -v], size: () => [10, 0] };
    const dessin = serie.renderItem({}, api).children;
    assert.equal(dessin.find((d) => d.type === 'rect').shape.width, 10);
    assert.ok(dessin.some((d) => d.type === 'text' && d.style.text === 'Aujourd’hui'));
  });
});
