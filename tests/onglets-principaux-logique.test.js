// Onglets PRINCIPAUX des listes (décisions de Jérôme du 16/12/2026) : la logique pure (js/os/postes-coque.js : `ongletsPrincipaux`, `listeARetenir`), sans navigateur.
// Quels onglets, dans quel ordre, lequel est surligné, module absent, libellé du menu, famille Recherche, dernière liste vue (définition stricte).
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { ongletsPrincipaux, listeARetenir, familleAffichee, FAMILLES_DE_TRAVAIL, appliquerRoute, principalDePage } from '../js/os/postes-coque.js';
import { creerMagasinPostes } from '../js/os/postes.js';

const RACINE = join(dirname(fileURLToPath(import.meta.url)), '..');
const lire = (f) => readFileSync(join(RACINE, f), 'utf8');

const ENTREES = [
  { chemin: 'crm/accueil', libelle: 'Accueil' },
  { chemin: 'devis/liste', libelle: 'Devis' },
  { chemin: 'achatsfactures/liste/a-examiner', libelle: 'Factures en cours' },
  { chemin: 'tableauachats/prix-en-hausse', libelle: 'Prix en hausse' },
  { chemin: 'achatsfournisseurs/liste/negociations', libelle: 'Négociations' },
  { chemin: 'achatsarticles/liste/suggestions', libelle: 'Articles à rapprocher' },
  { chemin: 'achatsfournisseurs/liste', libelle: 'Fournisseurs', prefixe: 'achatsfournisseurs' },
  { chemin: 'achatschantiers/liste', libelle: 'Chantiers', prefixe: 'achatschantiers' },
  { chemin: 'achatsarticles/liste', libelle: 'Articles', prefixe: 'achatsarticles' },
  { chemin: 'achatsfactures/liste', libelle: 'Factures', prefixe: 'achatsfactures' },
];
const lienDe = (x) => `#/${x}`;
const op = (o) => ongletsPrincipaux({ entrees: ENTREES, lienDe, ...o });
const ids = (l) => l.map((o) => o.id);
const surlignes = (l) => l.filter((o) => o.surligne).map((o) => o.id);
const ctx = { entrees: ENTREES, sousEntree: [], accueil: 'crm/accueil', lienDe };

describe('Onglets principaux : quels onglets, quel ordre (OP1, OP5, OP6, OP7)', () => {
  test('OP1 famille Fournisseurs sur la liste des factures : seulement « Factures », surligné (un seul onglet principal, 16/12/2026)', () => {
    const l = op({ famille: 'fournisseurs', route: 'achatsfactures/liste' });
    assert.deepEqual(ids(l), ['factures']);
    assert.deepEqual(l.map((o) => o.titre), ['Factures']);
    assert.deepEqual(surlignes(l), ['factures']);
    assert.equal(l[0].adresse, '#/achatsfactures/liste');
    assert.equal(op({ famille: 'fournisseurs', route: 'achatsfournisseurs/liste' })[0].adresse, '#/achatsfournisseurs/liste');
  });
  test('OP1 « Factures en cours » allume « Factures » (même module)', () => {
    assert.deepEqual(surlignes(op({ famille: 'fournisseurs', route: 'achatsfactures/liste/a-examiner' })), ['factures']);
  });
  test('OP5 liste des fournisseurs : seulement « Fournisseurs », surligné', () => {
    const l = op({ famille: 'fournisseurs', route: 'achatsfournisseurs/liste' });
    assert.deepEqual(ids(l), ['fournisseurs']);
    assert.deepEqual(surlignes(l), ['fournisseurs']);
  });
  test('OP6 Chantiers : un seul onglet principal', () => {
    const l = op({ famille: 'chantiers', route: 'achatschantiers/liste' });
    assert.deepEqual(ids(l), ['chantiers']);
    assert.deepEqual(surlignes(l), ['chantiers']);
  });
  test('OP7 Articles : surligné sur la liste ET sur « Articles à rapprocher »', () => {
    assert.deepEqual(surlignes(op({ famille: 'articles', route: 'achatsarticles/liste' })), ['articles']);
    assert.deepEqual(surlignes(op({ famille: 'articles', route: 'achatsarticles/liste/suggestions' })), ['articles']);
  });
});

describe('Onglets principaux : surlignage (OP3, OP13, Fable 6)', () => {
  test('OP3 un onglet de chose actif : aucun onglet principal surligné (celui de la liste d’où l’on vient, ici inconnue : celui de l’entrée du menu de la chose)', () => {
    const l = op({ famille: 'fournisseurs', route: 'achatsfactures/fournisseur/f1/fa1', actif: true });
    assert.deepEqual(ids(l), ['fournisseurs']);
    assert.deepEqual(surlignes(l), []);
  });
  test('OP13 facture ouverte seule (Examiner) : « Factures » surligné', () => {
    const route = 'achatsfactures/examiner/fa1';
    const m = creerMagasinPostes();
    appliquerRoute(m, route, ctx);
    const famille = familleAffichee(m, route);
    assert.equal(famille, 'fournisseurs');
    assert.deepEqual(surlignes(op({ famille, route, actif: Boolean(m.actif()) })), ['factures']);
  });
  test('Fable 6 une facture en sous-onglet d’un chantier : famille Chantiers, ni « Factures » ni « Fournisseurs », rien de surligné', () => {
    const m = creerMagasinPostes();
    const route = 'achatsfactures/chantier/c1/fa1';
    appliquerRoute(m, route, ctx);
    const famille = familleAffichee(m, route);
    assert.equal(famille, 'chantiers');
    const l = op({ famille, route, actif: Boolean(m.actif()) });
    assert.deepEqual(ids(l), ['chantiers']);
    assert.deepEqual(surlignes(l), []);
  });
  test('Fable 6 une facture en sous-onglet d’un article : famille Articles, rien de surligné', () => {
    const m = creerMagasinPostes();
    const route = 'achatsfactures/article/a1/fa1';
    appliquerRoute(m, route, ctx);
    const famille = familleAffichee(m, route);
    assert.equal(famille, 'articles');
    assert.deepEqual(ids(op({ famille, route, actif: true })), ['articles']);
    assert.deepEqual(surlignes(op({ famille, route, actif: true })), []);
  });
});

describe('Onglets principaux : pages sans rangée, module absent, libellé (OP10, OP11, OP15)', () => {
  test('OP10 pages hors famille : aucun onglet principal', () => {
    for (const route of ['devis/liste', 'crm/accueil', 'tableauachats/prix-en-hausse', 'achatsfournisseurs/liste/negociations', 'tableauachats/tableau', 'reglages', 'courrier/liste']) {
      const m = creerMagasinPostes();
      const famille = familleAffichee(m, route);
      assert.deepEqual(op({ famille, route }), [], route);
    }
  });
  test('OP15 famille Recherche : aucun onglet principal', () => {
    assert.deepEqual(op({ famille: 'recherche', route: 'recherche/resultats/x' }), []);
    assert.deepEqual(op({ famille: null, route: 'devis/liste' }), []);
  });
  test('OP11 module Factures absent : seulement « Fournisseurs »', () => {
    const entrees = ENTREES.filter((e) => !e.chemin.startsWith('achatsfactures'));
    const l = ongletsPrincipaux({ famille: 'fournisseurs', route: 'achatsfournisseurs/liste', entrees, lienDe });
    assert.deepEqual(ids(l), ['fournisseurs']);
  });
  test('Fable 5 seulement « Négociations » au menu : aucun onglet « Fournisseurs » ; seulement « Factures en cours » : aucun onglet « Factures »', () => {
    const entrees = [{ chemin: 'achatsfournisseurs/liste/negociations', libelle: 'Négociations' }, { chemin: 'achatsfactures/liste/a-examiner', libelle: 'Factures en cours' }];
    assert.deepEqual(ongletsPrincipaux({ famille: 'fournisseurs', route: 'achatsfactures/examiner/x', entrees, lienDe }), []);
  });
  test('OP11 le nom est le libellé de l’entrée du menu ; libellé vide = le nom par défaut', () => {
    const entrees = [{ chemin: 'achatschantiers/liste', libelle: 'Nos chantiers' }];
    assert.equal(ongletsPrincipaux({ famille: 'chantiers', route: 'achatschantiers/liste', entrees, lienDe })[0].titre, 'Nos chantiers');
    const vides = [{ chemin: 'achatschantiers/liste', libelle: '  ' }, { chemin: 'achatsarticles/liste' }];
    assert.equal(ongletsPrincipaux({ famille: 'chantiers', route: 'x', entrees: vides, lienDe })[0].titre, 'Chantiers');
    assert.equal(ongletsPrincipaux({ famille: 'articles', route: 'x', entrees: vides, lienDe })[0].titre, 'Articles');
  });
  test('OP12 l’adresse garde le préfixe de l’espace (lienDe)', () => {
    const l = ongletsPrincipaux({ famille: 'chantiers', route: 'achatschantiers/liste', entrees: ENTREES, lienDe: (x) => `#/espace/demo/${x}` });
    assert.equal(l[0].adresse, '#/espace/demo/achatschantiers/liste');
  });
  test('Cas d’erreur : arguments absents ou faux, jamais d’exception', () => {
    assert.deepEqual(ongletsPrincipaux(), []);
    assert.deepEqual(ongletsPrincipaux({ famille: 'inconnue' }), []);
    assert.deepEqual(ongletsPrincipaux({ famille: 'chantiers', route: null, entrees: [null, { chemin: 'achatschantiers/liste' }] }).map((o) => o.id), ['chantiers']);
  });
});

describe('Onglets principaux : dernière liste vue, définition stricte (OP4, OP7, Fable 1)', () => {
  test('OP4 seules les listes du menu sont retenues', () => {
    assert.deepEqual(listeARetenir('achatsfactures/liste', ENTREES), { id: 'factures', route: 'achatsfactures/liste' });
    assert.deepEqual(listeARetenir('achatsfactures/liste/a-examiner', ENTREES), { id: 'factures', route: 'achatsfactures/liste/a-examiner' });
    assert.deepEqual(listeARetenir('achatsfournisseurs/liste', ENTREES), { id: 'fournisseurs', route: 'achatsfournisseurs/liste' });
    assert.deepEqual(listeARetenir('achatschantiers/liste', ENTREES), { id: 'chantiers', route: 'achatschantiers/liste' });
    assert.deepEqual(listeARetenir('achatsarticles/liste/suggestions', ENTREES), { id: 'articles', route: 'achatsarticles/liste/suggestions' });
  });
  test('Fable 1 jamais retenues : une facture seule, « Négociations », les adresses de passage, une page hors module', () => {
    for (const route of ['achatsfactures/examiner/fa1', 'achatsfournisseurs/liste/negociations', 'achatsfournisseurs/liste/f1', 'achatschantiers/liste/c1',
      'achatsarticles/liste/a1', 'achatsarticles/liste/groupe/g1', 'achatsfactures/fournisseur/f1/fa1', 'devis/liste', 'tableauachats/prix-en-hausse', '', null]) {
      assert.equal(listeARetenir(route, ENTREES), null, String(route));
    }
  });
  test('Fable (relecture PR) une autre page du module au menu n’est jamais retenue : seulement la liste de l’onglet ou ses sous-listes', () => {
    const entrees = [...ENTREES, { chemin: 'achatsfactures/tableau', libelle: 'Tableau' }, { chemin: 'achatsfactures/reglages', libelle: 'Réglages' }, { chemin: 'achatschantiers/carte', libelle: 'Carte' }];
    for (const route of ['achatsfactures/tableau', 'achatsfactures/reglages', 'achatschantiers/carte']) assert.equal(listeARetenir(route, entrees), null, route);
    assert.deepEqual(listeARetenir('achatsfactures/liste/a-examiner', entrees), { id: 'factures', route: 'achatsfactures/liste/a-examiner' });
  });
  test('Fable 1 fournisseur ouvert depuis « Négociations » puis clic sur « Fournisseurs » : la liste complète (rangée toujours là)', () => {
    const retenues = {};
    for (const route of ['achatsfournisseurs/liste/negociations', 'achatsfactures/fournisseur/f1']) { const r = listeARetenir(route, ENTREES); if (r) retenues[r.id] = r.route; }
    const l = op({ famille: 'fournisseurs', route: 'achatsfactures/fournisseur/f1', actif: true, derniereListe: retenues });
    assert.equal(l.find((o) => o.id === 'fournisseurs').route, 'achatsfournisseurs/liste');
  });
  test('Fable 1 facture ouverte seule puis clic sur « Factures » : une LISTE, jamais la facture', () => {
    const retenues = {};
    for (const route of ['achatsfactures/liste/a-examiner', 'achatsfactures/examiner/fa1']) { const r = listeARetenir(route, ENTREES); if (r) retenues[r.id] = r.route; }
    const l = op({ famille: 'fournisseurs', route: 'achatsfactures/examiner/fa1', derniereListe: retenues });
    assert.equal(l[0].route, 'achatsfactures/liste/a-examiner');
    assert.equal(l[0].adresse, '#/achatsfactures/liste/a-examiner');
    const sans = op({ famille: 'fournisseurs', route: 'achatsfactures/examiner/fa1' });
    assert.equal(sans[0].route, 'achatsfactures/liste');
  });
  test('OP7 Articles : retour à la dernière liste d’articles affichée', () => {
    const l = op({ famille: 'articles', route: 'achatsarticles/article/a1', actif: true, derniereListe: { articles: 'achatsarticles/liste/suggestions' } });
    assert.equal(l[0].route, 'achatsarticles/liste/suggestions');
    assert.equal(l[0].surligne, false);
  });
});

describe('Un seul onglet principal à la fois (seconde décision du 16/12/2026)', () => {
  test('OP1 (un seul) page de la liste des factures, « Factures en cours » ou facture seule : seulement « Factures », même si la dernière liste était « Fournisseurs »', () => {
    for (const route of ['achatsfactures/liste', 'achatsfactures/liste/a-examiner', 'achatsfactures/examiner/fa1']) {
      assert.deepEqual(ids(op({ famille: 'fournisseurs', route, principalDOrigine: 'fournisseurs' })), ['factures'], route);
    }
  });
  test('OP2 (un seul) page de la liste des fournisseurs : seulement « Fournisseurs », même si la dernière liste était « Factures »', () => {
    assert.deepEqual(ids(op({ famille: 'fournisseurs', route: 'achatsfournisseurs/liste', principalDOrigine: 'factures' })), ['fournisseurs']);
  });
  test('OP3 (un seul) onglet de chose actif : celui de la liste d’où CET onglet a été ouvert, non surligné ; sa dernière liste vue est gardée', () => {
    const route = 'achatsfactures/fournisseur/f1/fa1';
    const depuisFactures = op({ famille: 'fournisseurs', route, actif: true, principalDOrigine: 'factures', derniereListe: { factures: 'achatsfactures/liste/a-examiner' } });
    assert.deepEqual(ids(depuisFactures), ['factures']);
    assert.deepEqual(surlignes(depuisFactures), []);
    assert.equal(depuisFactures[0].route, 'achatsfactures/liste/a-examiner');
    assert.deepEqual(ids(op({ famille: 'fournisseurs', route, actif: true, principalDOrigine: 'fournisseurs' })), ['fournisseurs']);
    // une origine d'une AUTRE famille ou inconnue ne compte pas : repli sur l'entrée du menu de la chose
    assert.deepEqual(ids(op({ famille: 'fournisseurs', route, actif: true, principalDOrigine: 'chantiers' })), ['fournisseurs']);
    assert.deepEqual(ids(op({ famille: 'fournisseurs', route, actif: true, principalDOrigine: null })), ['fournisseurs']);
    // (indicatif, pas une preuve de la coque : le magasin seul) 3 factures sous 2 fournisseurs = 2 onglets pères, 2 et 1 sous-onglets de facture ; la preuve est l'e2e OP3
    const m = creerMagasinPostes();
    for (const r of ['achatsfactures/fournisseur/f1/fa1', 'achatsfactures/fournisseur/f1/fa2', 'achatsfactures/fournisseur/f2/fa3']) appliquerRoute(m, r, ctx);
    const peres = m.liste('fournisseurs');
    assert.equal(peres.length, 2);
    assert.deepEqual(peres.map((p) => p.sous.map((x) => x.cle)), [['facture:fa1', 'facture:fa2'], ['facture:fa3']]);
  });
  test('OP4 (un seul) Chantiers et Articles ne changent pas : leur unique onglet, surligné sur la liste, non surligné sur une chose', () => {
    assert.deepEqual(ids(op({ famille: 'chantiers', route: 'achatschantiers/liste', principalDOrigine: 'factures' })), ['chantiers']);
    assert.deepEqual(surlignes(op({ famille: 'chantiers', route: 'achatschantiers/chantier/c1', actif: true })), []);
    assert.deepEqual(ids(op({ famille: 'articles', route: 'achatsarticles/article/a1', actif: true, principalDOrigine: 'fournisseurs' })), ['articles']);
  });
  test('principalDePage : par début d’adresse, « Négociations » compte pour « Fournisseurs », rien hors des listes', () => {
    assert.equal(principalDePage('achatsfactures/liste/a-examiner'), 'factures');
    assert.equal(principalDePage('achatsfournisseurs/liste/negociations'), 'fournisseurs');
    assert.equal(principalDePage('achatschantiers/liste'), 'chantiers');
    assert.equal(principalDePage('achatsarticles/liste/suggestions'), 'articles');
    for (const r of ['devis/liste', 'tableauachats/prix-en-hausse', '', null]) assert.equal(principalDePage(r), null, String(r));
  });
});

describe('Onglets principaux : statique', () => {
  test('chaque famille déclare ses onglets principaux ; Recherche : aucun', () => {
    const p = Object.fromEntries(FAMILLES_DE_TRAVAIL.map((f) => [f.id, (f.principaux ?? []).map((x) => x.id)]));
    assert.deepEqual(p, { chantiers: ['chantiers'], fournisseurs: ['factures', 'fournisseurs'], articles: ['articles'], echeances: ['echeances', 'salaries', 'materiel'], visites: ['visites'],
      // gabarit:debut familles
      temoin: ['temoin'],
      // gabarit:familles
      recherche: [] });
  });
  test('la barre les dessine dans un conteneur frère de la barre des onglets de travail, sans croix ni classe de poste', () => {
    const src = lire('js/os/barre-postes.js');
    assert.match(src, /role: 'onglets-principaux'/);
    assert.match(src, /'aria-label': 'Listes'/);
    assert.match(src, /principauxCadre, liste, autres, toutFermer/);
    const fab = /function fabriquerPrincipal[\s\S]*?\n {2}\}/.exec(src)[0];
    assert.doesNotMatch(fab, /poste|fermer|data-onglet|class: 'onglet'/);
  });
  test('la coque ne masque la rangée que sans onglet de travail NI onglet principal ; rien n’est écrit dans le stockage', () => {
    const src = lire('js/os/shell.js');
    assert.match(src, /toggle\('sans-postes', postes\.length === 0 && principaux\.length === 0\)/);
    const bloc = /const dernieresListes[\s\S]*?const barreSousPostes/.exec(src)[0];
    assert.doesNotMatch(bloc, /localStorage|sessionStorage/);
  });
  test('CSS : le surlignage reprend les variables de l’onglet actif, aucune couleur en dur', () => {
    const css = lire('css/os.css');
    const bloc = /\.barre-principaux \{[\s\S]*?\.onglet-principal:focus-visible[^\n]*\n/.exec(css)[0];
    assert.doesNotMatch(bloc, /#[0-9a-fA-F]{3,8}\b|rgb\(|hsl\(/);
    assert.match(bloc, /\.onglet-principal\.actif \{ border-top-color: var\(--accent-trait\); background: var\(--panneau\); color: var\(--texte\); font-weight: var\(--poids-moyen\); \}/);
    assert.doesNotMatch(bloc, /@media/);
  });
});
