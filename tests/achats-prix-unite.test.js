// Prix d'article avec son unité, partout pareil (décision de Jérôme du 07/12/2026) + ⓘ de la colonne « Poids ».
// U1 la table des unités ; U2 la fonction texte ; U3 les écrans passent par la fonction commune ; U4 l'ⓘ de « Acheté » ; U5 les exports ne changent pas.
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { libelleUniteAchat, normaliserUnite, prixParUnite, BULLE_UNITE_NON_LUE } from '../js/modules/achatscommun/unite-achat.js';
import { TEXTE_POIDS_CLASSES } from '../js/os/poids-euros.js';

const lire = (p) => readFileSync(new URL(`../${p}`, import.meta.url), 'utf8');
const NBSP = '\u00a0';

describe('U1 la table de traduction des unités', () => {
  test('U1 les abréviations lues sur les factures sont traduites', () => {
    for (const [brut, voulu] of [['Uni', 'unité'], ['U', 'unité'], ['u', 'unité'], ['PCE', 'unité'], ['Kil', 'kg'], ['KG', 'kg'], ['kg', 'kg'], ['ML', 'm'], ['m', 'm'], ['M2', 'm²'], ['m²', 'm²'], ['M3', 'm³'], ['L', 'L'], ['Lit', 'L'], ['T', 't'], ['par u', 'unité']]) {
      assert.equal(libelleUniteAchat(brut), voulu, brut);
    }
  });
  test('U1 une unité inconnue reste telle quelle (jamais devinée), une unité absente donne vide', () => {
    assert.equal(libelleUniteAchat('palette'), 'palette');
    assert.equal(libelleUniteAchat('tonne'), 'tonne'); // un mot écrit en entier n’est pas une abréviation
    assert.equal(libelleUniteAchat('  Rlx '), 'Rlx');
    assert.equal(libelleUniteAchat(''), '');
    assert.equal(libelleUniteAchat(null), '');
    assert.equal(libelleUniteAchat(undefined), '');
  });
});

describe('U2 prixParUnite : « prix € / unité »', () => {
  test('U2 10 € à l’unité et 1,18 € au kilo', () => {
    assert.equal(prixParUnite(10, 'Uni'), `10,00${NBSP}€ / unité`);
    assert.equal(prixParUnite(1.18, 'Kil'), `1,18${NBSP}€ / kg`);
    assert.equal(prixParUnite(96, 'couronne'), `96,00${NBSP}€ / couronne`);
  });
  test('U2 sans unité : le prix seul ; sans prix : rien', () => {
    assert.equal(prixParUnite(10, ''), `10,00${NBSP}€`);
    assert.equal(prixParUnite(null, 'kg'), '');
    assert.equal(BULLE_UNITE_NON_LUE, 'Unité non lue sur la facture.');
  });
});

describe('U3 chaque écran passe par la fonction commune', () => {
  const ecrans = [
    ['liste des Articles', 'js/modules/achatsarticles/ecran.js', 'prixAvecUnite'],
    ['fiche article', 'js/modules/achatsarticles/fiche-article.js', 'prixAvecUnite'],
    ['tableau de comparaison', 'js/modules/achatsarticles/tableau-groupe.js', 'prixAvecUnite'],
    ['fenêtre Groupe', 'js/modules/achatsarticles/ecran-association.js', 'contenuPrix'],
    ['hausses (Prix et hausses)', 'js/modules/tableauachats/onglet-prix.js', 'prixAvecUnite'],
    // LF-d (16/12/2026, exception écrite dans docs/consignes-ui.md) : dans le tableau « Les lignes » d'une facture, l'unité s'écrit une fois, dans « Qté », traduite par la table commune.
    ['page Examiner d’une facture (unité dans « Qté »)', 'js/modules/achatsfactures/examiner.js', 'libelleUniteAchat'],
    ['courbes', 'js/modules/achatscommun/courbe-groupe.js', 'libelleUniteAchat'],
  ];
  for (const [nom, fichier, mot] of ecrans) test(`U3 ${nom} appelle ${mot}`, () => assert.ok(lire(fichier).includes(mot), fichier));
  test('U3 (LF-d) le tableau des lignes d’une facture n’écrit plus « / unité » dans ses cases de prix : plus de prixAvecUnite ni de « / » dans examiner.js', () => {
    const examiner = lire('js/modules/achatsfactures/examiner.js');
    assert.ok(!examiner.includes('prixAvecUnite') && !examiner.includes('avecUnite('), 'les prix du tableau sont écrits seuls');
    assert.ok(!/` \/ \$\{/.test(examiner), 'aucun « / <unité> » construit à la main');
    assert.match(examiner, /quantiteUnite\(l\.quantite, u\)/, 'la quantité porte l’unité traduite');
  });
  test('U3 plus d’ancienne fonction « par unité » à côté du prix dans la liste des Articles', () => {
    assert.ok(!lire('js/modules/achatsarticles/ecran.js').includes("const parUnite = (unite) =>"));
    assert.ok(!lire('js/modules/tableauachats/onglet-prix.js').includes('export const prixUnite'));
  });
});

describe('U4 l’ⓘ de l’en-tête « Acheté »', () => {
  test('U4 le texte dit A, B et C avec les seuils de la base (80 %, puis 15 % de plus)', () => {
    assert.equal(TEXTE_POIDS_CLASSES, 'Fort : les premiers 80 % de tes achats. Moyen : les 15 % suivants. Faible : les 5 % restants et les articles sans achat.');
    const sql = lire('outils/base/migrations/035_poids_et_sans_equivalent.sql');
    assert.ok(sql.includes('0.8 - 0.0000001') && sql.includes('0.95 - 0.0000001'));
  });
  test('U4 la liste branche l’ⓘ sur la colonne « Poids »', () => assert.match(lire('js/modules/achatsarticles/ecran.js'), /c\.id === 'poids' \? iconeInfo\(TEXTE_POIDS_CLASSES/));
});

describe('U5 les exports gardent l’unité brute', () => {
  test('U5 aucun fichier d’export n’importe la table des unités', () => {
    for (const f of ['js/modules/tableauachats/csv.js', 'js/modules/tableauachats/negociations-logique.js']) assert.ok(!lire(f).includes('unite-achat'), f);
  });
});

// NG2 (17/12/2026) : les codes d'unité normalisés des factures électroniques s'écrivent en mots, partout à l'écran ; les exports gardent le code brut ; le menu des unités ne change pas.
describe('NG-13 les codes normalisés sont traduits', () => {
  test('NG-13 C62, H87, KGM, MTR, MTK, MTQ, LTR, TNE', () => {
    for (const [brut, voulu] of [['C62', 'unité'], ['H87', 'unité'], ['KGM', 'kg'], ['MTR', 'm'], ['MTK', 'm²'], ['MTQ', 'm³'], ['LTR', 'L'], ['TNE', 't'], ['c62', 'unité'], [' C62 ', 'unité']]) {
      assert.equal(libelleUniteAchat(brut), voulu, brut);
    }
  });
  test('AG-B4 les abréviations imprimées CT, SA, PI, PQ, RL ; une abréviation inconnue reste telle quelle', () => {
    for (const [brut, voulu] of [['CT', 'cent'], ['SA', 'sac'], ['PI', 'unité'], ['PQ', 'paquet'], ['RL', 'rouleau'], ['PN', 'PN'], ['BT', 'BT'], ['LO', 'LO']]) assert.equal(libelleUniteAchat(brut), voulu, brut);
  });
  test('NG-13 un prix « 100,00 € » en C62 s’écrit « / unité » ; une unité inconnue reste telle quelle', () => {
    assert.equal(prixParUnite(100, 'C62'), `100,00${NBSP}€ / unité`);
    assert.equal(libelleUniteAchat('XYZ'), 'XYZ');
    assert.equal(libelleUniteAchat('palette'), 'palette');
  });
  test('NG-13 les exports n’importent pas la table, et les libellés du Devis (m2, m3, boîte) ne changent pas', async () => {
    for (const f of ['js/modules/tableauachats/csv.js', 'js/modules/tableauachats/negociations-logique.js', 'js/modules/achatsarticles/export.js']) assert.ok(!lire(f).includes('unite-achat'), f);
    const { LIBELLES_UNITE_DEVIS } = await import('../js/os/unites-libelles.js');
    assert.deepEqual({ ...LIBELLES_UNITE_DEVIS }, { m2: 'm²', m3: 'm³', boite: 'boîte' });
  });
  test('NG-13 le menu des unités garde le libellé brut d’une unité hors liste (MTR reste MTR)', async () => {
    const { optionsMenuUnite } = await import('../js/modules/achatscommun/unite-achat.js');
    const r = optionsMenuUnite({ valeur: 'MTR', unites: ['u', 'm', 'kg'] });
    assert.deepEqual(r.options.at(-1), { valeur: 'MTR', libelle: 'MTR' });
  });
  test('NG-13 la ligne de prix du cadre des négociations passe par la table (plus de « / C62 » brut)', () => {
    assert.match(lire('js/modules/achatscommun/negociation-fournisseur-simple-vue.js'), /\/ \$\{libelleUniteAchat\(x\.unite\)\}/);
  });
});

// 147 (22/12/2026) : « Piè » (pièce) imprimé par un fournisseur lu par le code s'affiche « unité », comme « pce » ; la copie de normaliser_unite de l'écran suit la base
// (147 : pie, uni → u ; kil → kg), sans faux positif.
describe('147 les abréviations imprimées « Piè », « Uni », « Kil »', () => {
  test('147.1 affichage : « Piè », « PIE », « Pièce », « pieces » → unité ; « Uni » → unité ; « Kil » → kg', () => {
    for (const brut of ['Piè', 'PIE', 'pie', 'Pièce', 'pieces', 'Uni']) assert.equal(libelleUniteAchat(brut), 'unité', brut);
    assert.equal(libelleUniteAchat('Kil'), 'kg');
  });
  test('147.2 affichage : « pied », « BAR », « AER » restent tels quels', () => {
    for (const brut of ['pied', 'BAR', 'AER', 'COU', 'ETU']) assert.equal(libelleUniteAchat(brut), brut, brut);
  });
  test('147.3 normaliserUnite (copie de la base) : pie, uni → u ; kil → kg ; pas de faux positif', () => {
    for (const [brut, voulu] of [['Piè', 'u'], ['P.I.E.', 'u'], ['Uni', 'u'], ['Kil', 'kg'], ['PCE', 'u'], ['kilo', 'kg'],
      ['pied', 'pied'], ['pieds', 'pieds'], ['km', 'km'], ['kl', 'kl'], ['unit', 'unit'], ['2 pc', '2pc'], ['pc/m', 'pcm'], ['BAR', 'bar']]) {
      assert.equal(normaliserUnite(brut), voulu, brut);
    }
  });
  test('147.4 la copie de l’écran et normaliser_unite de la migration 147 donnent le même code pour chaque mot de leurs listes', () => {
    const sql = readFileSync(new URL('../outils/base/migrations/147_unites_imprimees.sql', import.meta.url), 'utf8');
    const corps = sql.slice(sql.indexOf('create or replace function public.normaliser_unite'), sql.indexOf('$f$;'));
    const regles = [...corps.matchAll(/when x (?:in \(([^)]*)\)|= ('[^']*')) then '([^']*)'/g)]
      .map((m) => [(m[1] ?? m[2]).split(',').map((x) => x.trim().replace(/^'|'$/g, '')), m[3]]);
    assert.ok(regles.length >= 10, 'les « when x » de la migration sont lus');
    const motsSql = new Set();
    for (const [mots, code] of regles) for (const mot of mots) { motsSql.add(mot); assert.equal(normaliserUnite(mot), code, `${mot} → ${code}`); }
    for (const mot of ['pie', 'uni', 'kil']) assert.ok(motsSql.has(mot), `${mot} dans la migration`);
    // Et l'inverse : chaque mot de la copie JavaScript est dans la migration (lu dans le source de l'écran).
    const js = readFileSync(new URL('../js/modules/achatscommun/unite-achat.js', import.meta.url), 'utf8');
    const fn = js.slice(js.indexOf('export function normaliserUnite'), js.indexOf('return x;', js.indexOf('export function normaliserUnite')));
    const motsJs = [...fn.matchAll(/\[([^\]]*)\]\.includes\(x\)/g)].flatMap((m) => m[1].split(',').map((x) => x.trim().replace(/^'|'$/g, '')));
    assert.ok(motsJs.length >= 30, 'les listes de la copie JavaScript sont lues');
    assert.deepEqual([...new Set(motsJs)].sort(), [...motsSql].sort(), 'mêmes mots des deux côtés');
  });
});
