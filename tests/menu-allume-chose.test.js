// Menu de gauche allumé sur la CHOSE parente ouverte (décision de Jérôme du 06/12/2026, Q4) : logique pure de js/os/postes-coque.js (`entreeMenuDeChose`, `entreesAllumees`).
// Les adresses viennent des vrais fichiers de liens des modules Achats : si un format change, ces tests le voient. Noms inventés, aucun prénom.
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { entreesAllumees, entreeMenuDeChose, POSTES_DE_CHOSE } from '../js/os/postes-coque.js';
import { adresseFournisseur } from '../js/modules/achatscommun/onglet-fournisseur-liens.js';
import { adresseChantier, adresseFactureDeChantier } from '../js/modules/achatscommun/onglet-chantier-liens.js';
import { adresseArticle, adresseLueDeArticle, adresseFactureDeArticle } from '../js/modules/achatscommun/onglet-article-liens.js';
import { adresseRapprochement, adresseRapprochementDeArticle } from '../js/modules/achatscommun/onglet-rapprochement-liens.js';
import { GROUPES_MENU, MODULES_DECLARES, blocsDuMenu } from '../js/os/registre.js';
import { adresseSansFiche, adresseFacture } from '../js/modules/achatsfactures/onglets-liens.js';

const MENU = [
  { chemin: 'achatsfactures/liste/a-examiner', prefixe: undefined },
  { chemin: 'achatsfournisseurs/liste', prefixe: 'achatsfournisseurs' },
  { chemin: 'achatschantiers/liste', prefixe: 'achatschantiers' },
  { chemin: 'achatsarticles/liste', prefixe: 'achatsarticles' },
  { chemin: 'achatsfactures/liste', prefixe: 'achatsfactures' },
  { chemin: 'tableauachats/tableau', prefixe: 'tableauachats' },
];
const allumees = (route, entrees = MENU) => entreesAllumees(route, entrees, []).map((v, i) => (v ? entrees[i].chemin : null)).filter(Boolean);

describe('M1 fournisseur : sa fiche allume « Fournisseurs » ; une facture ouverte dedans allume « Factures » (20/12/2026)', () => {
  test('M1 la fiche et le fournisseur sans fiche allument Fournisseurs ; une facture ouverte dedans allume Factures (l’écran où l’on est)', () => {
    for (const a of [adresseFournisseur('fo1'), adresseSansFiche('Maison Fictive')]) assert.deepEqual(allumees(a), ['achatsfournisseurs/liste'], a);
    for (const a of [adresseFournisseur('fo1', 'f1'), adresseSansFiche('Maison Fictive', 'f1'), adresseSansFiche('', 'f2')]) assert.deepEqual(allumees(a), ['achatsfactures/liste'], a);
  });
});

describe('M2 chantier : sa fiche allume « Chantiers » ; une facture ouverte dedans allume « Factures » (20/12/2026)', () => {
  test('M2 fiche chantier et facture ouverte dans le chantier', () => {
    assert.deepEqual(allumees(adresseChantier('c1')), ['achatschantiers/liste']);
    assert.deepEqual(allumees(adresseFactureDeChantier('c1', 'f1')), ['achatsfactures/liste']);
  });
});

describe('M3 article : sa fiche, ses articles lus et les rapprochements allument « Tous les articles » ; une facture ouverte dedans allume « Factures » (20/12/2026)', () => {
  test('M3 fiche article, article lu, facture de l’article, rapprochement vers l’article et vers un nouvel article', () => {
    for (const a of [adresseArticle('a1'), adresseLueDeArticle('a1', 'l1'), adresseRapprochementDeArticle('a1', 'j1'), adresseRapprochement('j1')]) {
      assert.deepEqual(allumees(a), ['achatsarticles/liste'], a);
    }
    assert.deepEqual(allumees(adresseFactureDeArticle('a1', 'f1')), ['achatsfactures/liste']);
  });
});

describe('M4 changement d’onglet : l’entrée suit l’adresse de l’onglet actif', () => {
  test('M4 fournisseur, puis chantier, puis article, puis retour : une seule entrée allumée à chaque fois, la bonne', () => {
    const suite = [[adresseFournisseur('fo1'), 'achatsfournisseurs/liste'], [adresseChantier('c1'), 'achatschantiers/liste'], [adresseArticle('a1'), 'achatsarticles/liste'], [adresseFournisseur('fo1', 'f1'), 'achatsfactures/liste'], [adresseFournisseur('fo1'), 'achatsfournisseurs/liste']];
    for (const [a, entree] of suite) assert.deepEqual(allumees(a), [entree]);
  });
});

describe('M5 sans coque d’onglets (routes qui ne sont pas des choses) : comportement inchangé', () => {
  test('M5 listes et pages ordinaires allument les mêmes entrées qu’avant (préfixe, plus précise)', () => {
    assert.deepEqual(allumees('achatsfactures/liste'), ['achatsfactures/liste']);
    assert.deepEqual(allumees('achatsfactures/liste/a-examiner'), ['achatsfactures/liste/a-examiner']);
    assert.deepEqual(allumees(adresseFacture('f1')), ['achatsfactures/liste']); // la page Examiner garde « Toutes les factures »
    assert.deepEqual(allumees('achatsfournisseurs/liste'), ['achatsfournisseurs/liste']);
    assert.deepEqual(allumees('tableauachats/tableau/hausses'), ['tableauachats/tableau']);
    assert.equal(entreeMenuDeChose('achatsfactures/liste'), null);
    assert.equal(entreeMenuDeChose(''), null);
    assert.equal(entreeMenuDeChose('achatsfactures/fournisseur/'), null); // adresse mal formée : jamais d'exception
    assert.equal(entreeMenuDeChose('achatsfactures/fournisseur-sans-fiche/  '), null); // identifiant fait d'espaces : même rejet que posteDeChose
    assert.equal(entreeMenuDeChose('achatsfactures/fournisseur-sans-fiche/%20'.replace('%20', ' ')), null);
  });
});

describe('M6 un module sans l’entrée parente ne casse rien', () => {
  test('M6 sans « Fournisseurs » au menu, l’onglet d’un fournisseur retombe sur la règle d’avant ; menu vide : rien d’allumé', () => {
    const sans = MENU.filter((e) => e.chemin !== 'achatsfournisseurs/liste');
    assert.deepEqual(allumees(adresseFournisseur('fo1', 'f1'), sans), ['achatsfactures/liste']);
    assert.deepEqual(allumees(adresseChantier('c1'), []), []);
  });
  test('M6 chaque ligne de POSTES_DE_CHOSE qui nomme une entrée la nomme sous forme de chemin de menu (module/écran), jamais vide', () => {
    for (const t of POSTES_DE_CHOSE.filter((x) => x.entreeMenu)) assert.match(t.entreeMenu, /^[a-z]+\/[a-z-]+$/, t.type);
    assert.ok(POSTES_DE_CHOSE.filter((x) => x.entreeMenu).length >= 5);
  });
});

describe('M7 chaque entrée désignée existe dans le menu du registre', () => {
  test('M7 chaque `entreeMenu` de POSTES_DE_CHOSE est le chemin d\u2019une entrée des rubriques du registre ou d\u2019un module à part (un renommage ne passe pas en silence)', () => {
    const chemins = new Set(GROUPES_MENU.flatMap((g) => (g.rubriques ?? []).flatMap((r) => r.entrees.map((e) => e.chemin))).filter(Boolean));
    // Un module hors de tout groupe (Échéances) forme son propre bloc, sans rubriques : ses entrées réellement montrées au menu comptent aussi.
    const seuls = blocsDuMenu(MODULES_DECLARES.map((m) => m.id)).filter((b) => !GROUPES_MENU.some((g) => g.id === b.id));
    for (const e of seuls.flatMap((b) => b.sections.flat())) chemins.add(e.chemin);
    for (const t of POSTES_DE_CHOSE.filter((x) => x.entreeMenu)) assert.ok(chemins.has(t.entreeMenu), `${t.type} : ${t.entreeMenu}`);
  });
});

describe('M8 (décision du 20/12/2026, qui remplace celle du 07/12) : le menu montre l’écran où l’on est vraiment, jamais celui d’où l’on vient', () => {
  const allumees = (route, ...reste) => entreesAllumees(route, MENU, [], ...reste).map((v, i) => (v ? MENU[i].chemin : null)).filter(Boolean);
  test('M8 une chose ouverte depuis une autre liste allume l’écran de SA chose parente ; une origine passée par un ancien appelant est ignorée ; une page ordinaire s’allume elle-même', () => {
    assert.deepEqual(allumees(adresseFournisseur('fo1'), 'achatsfactures/liste'), ['achatsfournisseurs/liste']);
    assert.deepEqual(allumees(adresseChantier('c1'), 'achatsfactures/liste'), ['achatschantiers/liste']);
    assert.deepEqual(allumees(adresseFournisseur('fo1')), ['achatsfournisseurs/liste']);
    assert.deepEqual(allumees('achatsfournisseurs/liste', 'achatsfactures/liste'), ['achatsfournisseurs/liste']);
    // Une FACTURE ouverte, même dans l'onglet d'un fournisseur, est l'écran « Factures » ; sans cette entrée au menu, repli sur l'écran de la chose.
    assert.deepEqual(allumees(adresseFournisseur('fo1', 'f1')), ['achatsfactures/liste']);
    assert.deepEqual(entreesAllumees(adresseFournisseur('fo1', 'f1'), [{ chemin: 'achatsfournisseurs/liste' }]), [true]);
    assert.equal(entreesAllumees.length, 2, 'plus de paramètre « origine » (le troisième, `sousEntree`, a une valeur par défaut)');
  });
});
