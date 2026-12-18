// Module Prévisionnel, PR 12 : la RÈGLE du repérage (functions/src/previsionnel/reperage.js, module pur) sur des rangées écrites à la main : aucun PDF, aucune base, aucun réseau. Données INVENTÉES (« Salarié 1 », comptes 6xxxxx et 7xxxxx).
// Numéros = ceux du brief 12 : 12.3 doublon, 12.4 total de page, 12.5 signe moins (six écritures + signe à part), 12.6 débit et crédit, 12.7 morceaux.
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { lireBulletin } from '../functions/src/previsionnel/bulletin.js';
import { lireBalancePdf, montantPdf } from '../functions/src/previsionnel/balance-pdf.js';
import { repererBulletin, repererBalance, montantsDeRangee, CADRES_MAX } from '../functions/src/previsionnel/reperage.js';
import { COLONNES_X } from './_previsionnel-balance-pdf.js';

const L = 595, H = 842;
/** Un morceau de texte posé au point (x, y) du PDF, avec son cadre sur la page (fractions) : la largeur par défaut est celle de Helvetica 8 points, à peu près. */
const morceau = (x, t, { y = 700, h = 8, w = null } = {}) => {
  const largeur = w ?? t.length * 4.2;
  const r4 = (v) => Math.round(v * 10000) / 10000;   // comme le serveur : quatre décimales
  return { x, y, w: largeur, h, t, cadre: { x: r4(x / L), y: r4((H - y - h) / H), l: r4(largeur / L), h: r4(h / H) }, dir: 'gd' };
};
/** Une rangée : [[x, texte, options?]…] posée à la hauteur `y`. */
const rangee = (y, ...cellules) => cellules.map(([x, t, o]) => morceau(x, t, { y, ...(o ?? {}) }));
const textes = (pages) => pages.map((p) => p.map((r) => r.map((m) => m.t).join(' | ')));
const lectureDe = (pages) => lireBulletin(textes(pages));
const brut = (pages, valeur) => repererBulletin({ pages, lecture: lectureDe(pages), cle: 'salaire_brut', valeur });
const unBrut = (cellules, valeur) => brut([[rangee(700, [40, 'Salaire Brut'], ...cellules)]], valeur);
const E = 100;

describe('PR 12 : repérer le chiffre sur un bulletin', () => {
  test('12.1 le cadre englobe le nombre lu, en fractions de la page', () => {
    const pages = [[rangee(700, [40, 'Salaire Brut'], [300, '2600.00', { w: 29 }])]];
    const r = brut(pages, 2600 * E);
    assert.equal(r.statut, 'trouve');
    assert.deepEqual(r.reperes, [{ page: 1, ...pages[0][0][1].cadre, role: 'brut' }]);
    assert.ok(r.reperes[0].x > 0.45 && r.reperes[0].x < 0.55 && r.reperes[0].l > 0 && r.reperes[0].l < 0.1, 'des fractions de la page, jamais des points');
  });

  test('12.3 le même chiffre écrit 2 ou 3 fois dans la rangée retenue : un cadre sur CHACUN ; 4 fois : aucun cadre, « plusieurs »', () => {
    const fois = (n) => [[40, 'Salaire Brut'], ...Array.from({ length: n }, (_, i) => [200 + i * 80, '2500.00'])];
    for (const n of [1, 2, 3]) {
      const r = brut([[rangee(700, ...fois(n))]], 2500 * E);
      assert.equal(r.statut, 'trouve', `${n} fois`);
      assert.equal(r.reperes.length, n);
    }
    assert.equal(CADRES_MAX, 3);
    const quatre = brut([[rangee(700, ...fois(4))]], 2500 * E);
    assert.deepEqual(quatre, { statut: 'plusieurs', reperes: [], page: 1 }, 'plus de trois : on ne sait plus lequel, aucun cadre, la page s\'ouvre');
  });

  test('12.3 une autre rangée du même libellé porte le même chiffre (report de page) : « plusieurs », aucun cadre, la page de la rangée retenue', () => {
    const pages = [[rangee(700, [40, 'Salaire Brut'], [300, '2500.00'])], [rangee(700, [40, 'Salaire Brut'], [300, '2500.00'])]];
    assert.deepEqual(brut(pages, 2500 * E), { statut: 'plusieurs', reperes: [], page: 1 });
  });

  test('12.4 un total ou un report qui porte le même chiffre n\'est jamais cadré à la place de la rangée lue', () => {
    // la lecture retient « TOTAL BRUT » (le total d'abord) : c'est SA rangée qu'on cadre ; la rangée « Salaire Brut » du détail et « Report » ne sont pas des concurrentes (autre libellé)
    const pages = [[rangee(700, [40, 'Salaire Brut'], [300, '2500.00']), rangee(600, [40, 'TOTAL BRUT'], [300, '2500.00']), rangee(500, [40, 'REPORT TOTAL BRUT'], [300, '2500.00'])]];
    const lecture = lectureDe(pages);
    const r = repererBulletin({ pages, lecture, cle: 'salaire_brut', valeur: 2500 * E });
    assert.equal(lecture.rangees.salaire_brut.pos[1], 1, 'la lecture retient « TOTAL BRUT » (par priorité) : la rangée du report n\'est pas celle-là');
    assert.equal(r.statut, 'trouve', 'le report n\'est pas une concurrente : il n\'est jamais cadré');
    assert.deepEqual(r.reperes, [{ page: 1, ...pages[0][1][1].cadre, role: 'brut' }], 'le cadre est sur le total retenu, pas sur le report');
    // une rangée « report » ou « total page » retenue par la lecture : jamais cadrée
    const rep = [[rangee(700, [40, 'REPORT SALAIRE BRUT'], [300, '2500.00'])]];
    assert.equal(brut(rep, 2500 * E).statut, 'introuvable');
    const tp = [[rangee(700, [40, 'TOTAL PAGE BRUT'], [300, '2500.00'])]];
    assert.equal(brut(tp, 2500 * E).statut, 'introuvable');
    // sans report : un seul cadre, sur le total retenu
    const seul = [[rangee(700, [40, 'Salaire Brut'], [300, '2500.00']), rangee(600, [40, 'TOTAL BRUT'], [300, '2500.00'])]];
    const s = brut(seul, 2500 * E);
    assert.equal(s.statut, 'trouve');
    assert.deepEqual(s.reperes, [{ page: 1, ...seul[0][1][1].cadre, role: 'brut' }]);
  });

  describe('12.5 le signe moins : six écritures et un signe à part', () => {
    const cas = [
      ['-1 234,56', -123456], ['\u22121 234,56', -123456], ['\u20131 234,56', -123456], ['1 234,56-', -123456], ['(1 234,56)', -123456],
      ['1 234,56 D', 123456], ['1 234,56 C', -123456], ['1 234,56', 123456], ['+1 234,56', 123456],
    ];
    for (const [ecrit, valeur] of cas) {
      test(`« ${ecrit} » pour ${valeur / 100} € : un cadre qui englobe le nombre ET son signe`, () => {
        const piece = morceau(300, ecrit, { w: ecrit.length * 4.2 });
        const pages = [[[morceau(40, 'Salaire Brut'), piece]]];
        const r = brut(pages, valeur);
        assert.equal(r.statut, 'trouve');
        assert.deepEqual(r.reperes, [{ page: 1, ...piece.cadre, role: 'brut' }]);
      });
    }
    test('un signe moins qui est un morceau À PART : le cadre englobe le signe et le nombre', () => {
      const moins = morceau(300, '-', { w: 3 }), nombre = morceau(303.5, '1 234,56', { w: 34 });
      const pages = [[[morceau(40, 'Salaire Brut'), moins, nombre]]];
      const r = brut(pages, -123456);
      assert.equal(r.statut, 'trouve');
      assert.equal(r.reperes.length, 1);
      assert.equal(r.reperes[0].x, Math.round(moins.cadre.x * 10000) / 10000, 'le cadre commence au signe');
      assert.ok(Math.abs(r.reperes[0].x + r.reperes[0].l - (nombre.cadre.x + nombre.cadre.l)) < 0.0002, 'et finit au nombre');
      const apres = [[[morceau(40, 'Salaire Brut'), morceau(300, '1 234,56', { w: 34 }), morceau(334.5, '-', { w: 3 })]]];
      assert.equal(brut(apres, -123456).statut, 'trouve', 'le signe peut aussi suivre le nombre');
    });
    test('un signe qui contredit la valeur lue : aucun cadre (« introuvable »), jamais un faux surlignage', () => {
      for (const [ecrit, valeur] of [['+120,00', -12000], ['120,00', -12000], ['-120,00', 12000], ['(120,00)', 12000], ['120,00-', 12000]]) {
        const r = unBrut([[300, ecrit, { w: 30 }]], valeur);
        assert.deepEqual(r, { statut: 'introuvable', reperes: [] }, `${ecrit} contre ${valeur}`);
      }
    });
    test('zéro : jamais cadré', () => {
      for (const ecrit of ['0,00', '-0,00']) assert.deepEqual(unBrut([[300, ecrit]], 0), { statut: 'introuvable', reperes: [] });
    });
    test('un nombre écrit de deux façons à la fois (« -1,00- ») n\'est pas deviné', () => {
      assert.deepEqual(unBrut([[300, '-100,00-', { w: 30 }]], -10000), { statut: 'introuvable', reperes: [] });
    });
  });

  test('12.7 un montant coupé en morceaux (« 1 », « 234,56 ») ou écrit avec une espace insécable ou fine : retrouvé, un seul cadre', () => {
    const un = morceau(300, '1', { w: 4 }), deux = morceau(305, '234,56', { w: 25 });
    const r = unBrut([[300, '1', { w: 4 }], [305, '234,56', { w: 25 }]], 123456);
    assert.equal(r.statut, 'trouve');
    assert.equal(r.reperes.length, 1, 'un seul cadre, pas un par morceau');
    assert.ok(Math.abs(r.reperes[0].x - un.cadre.x) < 0.0002 && Math.abs(r.reperes[0].x + r.reperes[0].l - (deux.cadre.x + deux.cadre.l)) < 0.0002);
    for (const espace of ['\u00a0', '\u202f', '\u2009']) {
      const piece = morceau(300, `1${espace}234,56`, { w: 34 });
      const s = brut([[[morceau(40, 'Salaire Brut'), piece]]], 123456);
      assert.deepEqual(s.reperes.map((x) => [x.page, x.x, x.y, x.l, x.h]), [[1, piece.cadre.x, piece.cadre.y, piece.cadre.l, piece.cadre.h].map((v) => (typeof v === 'number' ? Math.round(v * 10000) / 10000 : v))], `espace U+${espace.charCodeAt(0).toString(16)}`);
    }
    // deux montants séparés d'une vraie colonne ne se collent pas
    const deuxMontants = montantsDeRangee(rangee(700, [300, '2500.00', { w: 29 }], [400, '100.00', { w: 25 }]));
    assert.deepEqual(deuxMontants.map((t) => t.abs), [250000, 10000]);
  });

  test('un nombre au milieu d\'un long morceau (une rangée écrite d\'un seul bloc) : le cadre est sur la bonne partie du morceau', () => {
    const bloc = morceau(40, 'Salaire Brut 2600.00', { w: 100 });
    const r = brut([[[bloc]]], 260000);
    assert.equal(r.statut, 'trouve');
    assert.ok(r.reperes[0].x > bloc.cadre.x + bloc.cadre.l * 0.5 && r.reperes[0].x + r.reperes[0].l <= bloc.cadre.x + bloc.cadre.l + 0.0002, 'dans la moitié droite du bloc');
  });

  test('les chiffres d\'avant le libellé et d\'une autre rangée ne comptent pas ; la valeur n\'est pas dans la rangée : « introuvable »', () => {
    assert.equal(brut([[rangee(700, [20, '2500.00'], [80, 'Salaire Brut'], [300, '2600.00'])]], 2500 * E).statut, 'introuvable');
    assert.equal(unBrut([[300, '2600.00']], 2500 * E).statut, 'introuvable');
    assert.equal(repererBulletin({ pages: [[rangee(700, [40, 'Nom'], [300, '2600.00'])]], lecture: { rangees: {} }, cle: 'salaire_brut', valeur: 260000 }).statut, 'introuvable', 'rangée non retenue par la lecture');
    assert.equal(unBrut([[300, '2600.00']], null).statut, 'introuvable');
  });

  test('les charges patronales : le rôle est « charges »', () => {
    const pages = [[rangee(700, [40, 'TOTAL PATRONAL'], [300, '1 000,50', { w: 34 }])]];
    const r = repererBulletin({ pages, lecture: lectureDe(pages), cle: 'charges_patronales', valeur: 100050 });
    assert.equal(r.statut, 'trouve');
    assert.equal(r.reperes[0].role, 'charges');
  });

  test('la réponse ne porte aucun texte du PDF : des nombres et un rôle', () => {
    const r = unBrut([[300, '2600.00', { w: 29 }]], 260000);
    assert.deepEqual(Object.keys(r).sort(), ['reperes', 'statut']);
    assert.deepEqual(Object.keys(r.reperes[0]).sort(), ['h', 'l', 'page', 'role', 'x', 'y']);
    assert.ok(!JSON.stringify(r).includes('Salaire') && !JSON.stringify(r).includes('2600'));
  });
});

describe('PR 12 : repérer le chiffre sur une balance', () => {
  const C = COLONNES_X;
  const TITRES = (y) => rangee(y, [C.compte, 'Compte'], [C.libelle, 'Libelle'], [C.debit, 'Debit', { w: 22 }], [C.credit, 'Credit', { w: 22 }]);
  const compte = (y, num, debit, credit) => rangee(y, [C.compte, num, { w: 26 }], [C.libelle, 'Intitule du compte'], ...(debit ? [[C.debit, debit, { w: 34 }]] : []), ...(credit ? [[C.credit, credit, { w: 34 }]] : []));
  const attendu = (num, debit, credit) => ({ compte: num, debit: debit * E, credit: credit * E });
  const repere = (pages, attendus) => repererBalance({ pages, lecture: lireBalancePdf(pages), attendus, valeurDeCellule: montantPdf });

  test('12.6 une charge : la cellule du débit ; un produit : celle du crédit ; une cellule vide ou à 0,00 n\'est jamais cadrée', () => {
    const pages = [[TITRES(800), compte(780, '601000', '310 000,00', null), compte(768, '701000', null, '9 000,00'), compte(756, '606000', '100,00', '0,00')]];
    const r = repere(pages, [attendu('601000', 310000, 0), attendu('701000', 0, 9000), attendu('606000', 100, 0)]);
    assert.equal(r.statut, 'trouve');
    assert.deepEqual(r.reperes.map((x) => x.role), ['debit', 'credit', 'debit']);
    assert.deepEqual(r.reperes[0], { page: 1, ...pages[0][1][2].cadre, role: 'debit', compte: '601000' });
    assert.deepEqual(r.reperes[1], { page: 1, ...pages[0][2][2].cadre, role: 'credit', compte: '701000' });
    assert.equal(r.reperes.length, 3, 'le crédit à 0,00 du compte 606000 n\'a pas de cadre');
  });

  test('12.6 débit ET crédit non nuls : les deux cellules sont cadrées (le solde n\'est pas imprimé)', () => {
    const pages = [[TITRES(800), compte(780, '606000', '5 000,00', '1 200,00')]];
    const r = repere(pages, [attendu('606000', 5000, 1200)]);
    assert.deepEqual(r.reperes.map((x) => x.role), ['debit', 'credit']);
    assert.notDeepEqual([r.reperes[0].x, r.reperes[0].y], [r.reperes[1].x, r.reperes[1].y]);
  });

  test('12.6 le nombre relu n\'est pas celui gardé en base : aucun cadre pour ce compte', () => {
    const pages = [[TITRES(800), compte(780, '601000', '310 000,00', null)]];
    assert.deepEqual(repere(pages, [attendu('601000', 310001, 0)]), { statut: 'introuvable', reperes: [] });
    assert.deepEqual(repere(pages, [attendu('999999', 1, 0)]), { statut: 'introuvable', reperes: [] }, 'un compte absent de ce document est simplement sans cadre');
  });

  test('12.4 le même montant sur la rangée d\'un compte et sur un « total page » : le cadre est sur le compte', () => {
    const total = rangee(740, [C.compte, 'TOTAL PAGE', { w: 40 }], [C.debit, '310 000,00', { w: 34 }], [C.credit, '0,00', { w: 14 }]);
    const pages = [[TITRES(800), compte(780, '601000', '310 000,00', null), total]];
    const r = repere(pages, [attendu('601000', 310000, 0)]);
    assert.equal(r.reperes.length, 1);
    assert.deepEqual(r.reperes[0], { page: 1, ...pages[0][1][2].cadre, role: 'debit', compte: '601000' });
    assert.notEqual(r.reperes[0].y, pages[0][2][1].cadre.y);
  });

  test('chaque compte est cadré sur SA page', () => {
    const pages = [[TITRES(800), compte(780, '601000', '100,00', null)], [TITRES(800), compte(780, '602000', '200,00', null)]];
    const r = repere(pages, [attendu('601000', 100, 0), attendu('602000', 200, 0)]);
    assert.deepEqual(r.reperes.map((x) => x.page), [1, 2]);
  });

  test('un montant écrit avec le signe derrière (« 234,56- ») est cadré avec son signe : la cellule entière', () => {
    const pages = [[TITRES(800), compte(780, '601000', '234,56-', null)]];
    const r = repererBalance({ pages, lecture: lireBalancePdf(pages), attendus: [{ compte: '601000', debit: -23456, credit: 0 }], valeurDeCellule: montantPdf });
    assert.equal(r.statut, 'trouve');
    assert.deepEqual(r.reperes[0], { page: 1, ...pages[0][1][2].cadre, role: 'debit', compte: '601000' });
  });
});

test('le module est pur : aucun fichier, aucun réseau, aucune base', () => {
  const source = readFileSync(new URL('../functions/src/previsionnel/reperage.js', import.meta.url), 'utf8');
  const imports = [...source.matchAll(/^import .* from '([^']+)'/gm)].map((m) => m[1]);
  assert.deepEqual(imports, ['./bulletin.js']);
  assert.ok(!/\b(fetch|fs|process\.env|XMLHttpRequest)\b/.test(source.replace(/\/\/.*$/gm, '')));
});
