// Onglets par famille (décisions de Jérôme du 06/12/2026, dessin validé « onglets-avant-apres ») : LOGIQUE PURE, sans navigateur.
// 1 le menu = une page (jamais d'onglet) ; 2 une chose = son onglet, une facture = l'onglet du fournisseur ; 3 deux entrées, une page, une mémoire ; 4 une barre par famille (les autres cachées,
// gardées) ; 5 « Tout fermer » ; 6 barre vide ; 7 mémoire de page ; B1 B2 C3 C6 de l'addendum (demandes vers une page, famille d'un poste, mémoires partagées).
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { creerMagasinPostes, cleDeChose, cleDeListe } from '../js/os/postes.js';
import {
  appliquerRoute, creerPostesDeEcran, posteDeRoute, familleDeType, familleDePage, familleAffichee, pageParDefaut, cibleDeFermeture, cibleSansOnglet, FAMILLES_DE_TRAVAIL, POSTES_DE_CHOSE, POSTES_PARTAGES,
} from '../js/os/postes-coque.js';
import { cibleDeRetour, noterOrigine } from '../js/modules/achatsarticles/origine-rapprochement.js';

const RACINE = join(dirname(fileURLToPath(import.meta.url)), '..');
const lire = (f) => readFileSync(join(RACINE, f), 'utf8');
const sansComm = (t) => t.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '').replace(/\s\/\/ .*$/gm, '');

// Les entrées du menu Achats (registre.js, lu seulement) et quelques autres modules.
const ENTREES = [
  { chemin: 'crm/accueil', libelle: 'Accueil' },
  { chemin: 'devis/liste', libelle: 'Devis' },
  { chemin: 'achatsfactures/liste/a-examiner', libelle: 'Nouvelles factures' },
  { chemin: 'tableauachats/prix-en-hausse', libelle: 'Prix en hausse' },
  { chemin: 'tableauachats/negociations', libelle: 'Négociations' },
  { chemin: 'achatsarticles/liste/suggestions', libelle: 'Articles à rapprocher' },
  { chemin: 'achatsfournisseurs/liste', libelle: 'Fournisseurs', prefixe: 'achatsfournisseurs' },
  { chemin: 'achatschantiers/liste', libelle: 'Chantiers' },
  { chemin: 'achatsarticles/liste', libelle: 'Tous les articles' },
  { chemin: 'achatsfactures/liste', libelle: 'Toutes les factures', prefixe: 'achatsfactures' },
];
const lienDe = (r) => `#/${r}`;
const ACCUEIL = 'crm/accueil';
const CTX = (extra = {}) => ({ entrees: ENTREES, sousEntree: [], accueil: ACCUEIL, lienDe, ...extra });
const aller = (m, route, extra = {}) => appliquerRoute(m, route, CTX(extra));

describe('1 le menu = une page', () => {
  test('1 chaque entrée du menu, l’accueil, Réglages et Journal s’affichent SANS créer d’onglet, même avec des onglets ouverts ; l’onglet actif est quitté, jamais fermé', () => {
    const m = creerMagasinPostes();
    aller(m, 'achatschantiers/chantier/c1');
    for (const route of [...ENTREES.map((e) => e.chemin), 'reglages', 'journal', 'crm/journal', 'pilotage/tableau']) {
      assert.equal(aller(m, route).action, 'page', route);
      assert.equal(m.actif(), null, route);
      assert.deepEqual(m.liste().map((p) => p.cle), [cleDeChose('chantier', 'c1')], route);
      assert.ok(!m.liste().some((p) => p.cle.startsWith('liste:')), route);
    }
  });
});

describe('2 une chose = son onglet ; une facture = l’onglet du fournisseur', () => {
  test('2 clic sur une facture : l’onglet du FOURNISSEUR, « Fiche fournisseur » puis la facture en sous-onglet active ; un chantier, un article : leur onglet', () => {
    const m = creerMagasinPostes();
    aller(m, 'achatsfactures/liste');
    aller(m, 'achatsfactures/fournisseur/fo1/f1');
    const a = m.actif();
    assert.deepEqual([a.cle, a.famille, a.fiche.titre, a.sousActif], [cleDeChose('fournisseur', 'fo1'), 'fournisseurs', 'Fiche fournisseur', 'facture:f1']);
    aller(m, 'achatschantiers/chantier/c1');
    assert.equal(m.actif().famille, 'chantiers');
    aller(m, 'achatsarticles/article/r1');
    assert.equal(m.actif().famille, 'articles');
    assert.equal(m.liste().length, 3);
  });
  test('2 la famille d’un ONGLET vient de son type (table POSTES_DE_CHOSE), jamais de la route : une facture de chantier reste dans la famille Chantiers', () => {
    for (const t of POSTES_DE_CHOSE) assert.ok(FAMILLES_DE_TRAVAIL.some((f) => f.id === t.famille), t.type);
    assert.deepEqual(['fournisseur', 'fournisseur-sans-fiche', 'chantier', 'article', 'article-a-creer', 'article-seul', 'recherche', 'inconnu'].map(familleDeType), ['fournisseurs', 'fournisseurs', 'chantiers', 'articles', 'articles', 'articles', 'recherche', null]);
    const m = creerMagasinPostes();
    aller(m, 'achatsfactures/chantier/c1/f9'); // adresse du module Factures, onglet du chantier
    assert.equal(m.actif().famille, 'chantiers');
  });
});

describe('3 deux entrées, une page, une mémoire', () => {
  function ecran() {
    const magasin = creerMagasinPostes();
    const g = creerPostesDeEcran({ magasin, contexte: (d) => CTX({ demande: d }), lien: lienDe, naviguer() {}, adresseActuelle: () => false, redessiner() {}, appliquer() {}, avertir() {} });
    return { magasin, g };
  }
  test('3 « Nouvelles factures » puis « Toutes les factures » : aucun second onglet, la même mémoire (filtres, tri, page, défilement)', () => {
    const { magasin, g } = ecran();
    const etat = { recherche: 'béton', tri: { critere: 'date', sens: 'desc' }, page: 2, defilement: 300 };
    g.posteDeEcran('achatsfactures/liste/a-examiner').garder(etat);
    aller(magasin, 'achatsfactures/liste/a-examiner');
    aller(magasin, 'achatsfactures/liste');
    assert.deepEqual(g.posteDeEcran('achatsfactures/liste').etat, etat);
    assert.deepEqual(magasin.liste(), []);
  });
  test('C6 seules les entrées Factures, puis Fournisseurs et Négociations, partagent une mémoire : « Articles à rapprocher » et « Tous les articles » gardent chacune la leur', () => {
    assert.deepEqual(Object.keys(POSTES_PARTAGES).sort(), ['achatsfactures/liste', 'achatsfactures/liste/a-examiner', 'achatsfournisseurs/liste', 'achatsfournisseurs/liste/negociations']); // « Fournisseurs » et « Négociations » : une seule liste
    const { g } = ecran();
    g.posteDeEcran('achatsarticles/liste/suggestions').garder({ vue: 'a' });
    assert.equal(g.posteDeEcran('achatsarticles/liste').etat, null);
    assert.notEqual(posteDeRoute('achatsarticles/liste/suggestions', CTX()).cle, posteDeRoute('achatsarticles/liste', CTX()).cle);
  });
});

describe('4 une barre par famille', () => {
  function plein() {
    const m = creerMagasinPostes();
    for (const c of ['c1', 'c2', 'c3']) aller(m, `achatschantiers/chantier/${c}`);
    aller(m, 'achatsfactures/fournisseur/fo1');
    aller(m, 'achatsfactures/fournisseur/fo2/f7');
    aller(m, 'achatsarticles/article/r1');
    return m;
  }
  test('4 la barre ne montre que les onglets de la famille affichée ; jamais deux familles côte à côte', () => {
    const m = plein();
    assert.deepEqual(m.liste('chantiers').map((p) => p.cle), ['c1', 'c2', 'c3'].map((c) => cleDeChose('chantier', c)));
    assert.deepEqual(m.liste('fournisseurs').map((p) => p.cle), [cleDeChose('fournisseur', 'fo1'), cleDeChose('fournisseur', 'fo2')]);
    assert.equal(familleAffichee(m, 'achatsarticles/article/r1', ACCUEIL), 'articles'); // l'onglet actif décide
    aller(m, 'achatschantiers/liste');
    assert.equal(familleAffichee(m, 'achatschantiers/liste', ACCUEIL), 'chantiers'); // une page : sa famille par début de route
    aller(m, 'achatsfactures/liste/a-examiner');
    assert.equal(familleAffichee(m, 'achatsfactures/liste/a-examiner', ACCUEIL), 'fournisseurs');
    for (const f of ['chantiers', 'fournisseurs', 'articles']) assert.ok(m.liste(f).every((p) => p.famille === f), f);
  });
  test('4 les onglets des autres familles sont CACHÉS, pas perdus : sous-onglets et état retrouvés en revenant', () => {
    const m = plein();
    m.garderEtat(cleDeChose('chantier', 'c2'), { deplie: true });
    aller(m, 'achatsfactures/fournisseur/fo2/f7');
    assert.equal(m.actif().sousActif, 'facture:f7');
    aller(m, 'achatschantiers/liste');
    aller(m, 'achatschantiers/chantier/c2');
    assert.deepEqual(m.actif().etat, { deplie: true });
    assert.deepEqual(m.trouver(cleDeChose('fournisseur', 'fo2')).sous.map((s) => s.cle), ['facture:f7']);
  });
  test('4 fermer l’onglet actif : son voisin DANS SA FAMILLE (gauche, sinon droite), jamais un onglet d’une autre famille', () => {
    const m = plein();
    aller(m, 'achatschantiers/chantier/c1');
    assert.equal(m.fermer(cleDeChose('chantier', 'c1')).actif.cle, cleDeChose('chantier', 'c2'));
    const fam = m.liste('fournisseurs');
    assert.deepEqual(cibleDeFermeture(fam, cleDeChose('fournisseur', 'fo1')), { adresse: fam[1].adresse });
    aller(m, 'achatsarticles/article/r1');
    assert.equal(m.fermer(cleDeChose('article', 'r1')).actif, null); // plus aucun article : la coque revient à la dernière page
  });
  test('B2 un onglet ouvert par demande puis remplacé en place (« Créer la fiche ») garde sa famille', () => {
    const m = creerMagasinPostes();
    aller(m, 'achatsfactures/fournisseur-sans-fiche/ACME/f1');
    const ancien = m.actif().cle;
    assert.equal(m.actif().famille, 'fournisseurs');
    const p = { cle: cleDeChose('fournisseur', 'fo9'), type: 'fournisseur', titre: 'Matériaux Essai' };
    aller(m, 'achatsfactures/fournisseur/fo9', { demande: { poste: p, adresse: '#/achatsfactures/fournisseur/fo9', remplacer: ancien } });
    assert.equal(m.trouver(ancien), null);
    assert.equal(m.actif().famille, 'fournisseurs');
    assert.deepEqual(m.liste('fournisseurs').map((x) => x.cle), [p.cle]);
  });
});

describe('5 « Tout fermer »', () => {
  test('5 ferme tous les onglets de la famille, sans confirmation, sans toucher aux autres familles ; l’actif fermé : plus d’actif', () => {
    const m = creerMagasinPostes();
    for (const c of ['c1', 'c2']) aller(m, `achatschantiers/chantier/${c}`);
    aller(m, 'achatsfactures/fournisseur/fo1/f1');
    aller(m, 'achatsfactures/fournisseur/fo2');
    assert.deepEqual(m.fermerFamille('fournisseurs'), [cleDeChose('fournisseur', 'fo1'), cleDeChose('fournisseur', 'fo2')]);
    assert.equal(m.actif(), null);
    assert.deepEqual(m.liste().map((p) => p.cle), [cleDeChose('chantier', 'c1'), cleDeChose('chantier', 'c2')]);
    assert.deepEqual(m.fermerFamille('fournisseurs'), []); // plus rien : sans effet
  });
  test('5 après « Tout fermer » de l’onglet actif : la dernière page affichée, sinon la page par défaut de la famille, sinon l’accueil', () => {
    const m = creerMagasinPostes();
    assert.deepEqual(cibleSansOnglet({ dernierePage: m.dernierePage(), pageDefaut: pageParDefaut('fournisseurs') }), { route: 'achatsfournisseurs/liste' });
    aller(m, 'achatsfactures/liste/a-examiner');
    aller(m, 'achatsfactures/fournisseur/fo1');
    assert.deepEqual(cibleSansOnglet({ dernierePage: m.dernierePage(), pageDefaut: pageParDefaut('fournisseurs') }), { route: 'achatsfactures/liste/a-examiner' });
    assert.deepEqual(cibleSansOnglet({ pageDefaut: pageParDefaut('recherche') }), { accueil: true });
  });
  test('5 la coque branche « Tout fermer » : nom accessible, texte visible, hors de la ligne des onglets, masqué sans onglet ; fermetures en attente = une liste de clés', () => {
    const barre = sansComm(lire('js/os/barre-postes.js'));
    assert.match(barre, /'aria-label': 'Fermer tous les onglets de cette famille'/);
    assert.match(barre, /'Tout fermer'\)/);
    assert.match(barre, /toutFermer\.hidden = postes\.length === 0/);
    assert.match(barre, /h\('div', \{ class: 'barre-postes-cadre'[^)]*\}, principauxCadre, liste, autres, toutFermer\)/); // 16/12/2026 : les onglets principaux, à gauche, avant la ligne des onglets
    const shell = sansComm(lire('js/os/shell.js'));
    assert.match(shell, /surToutFermer\(\)/);
    assert.match(shell, /magasinPostes\.fermerFamille\(famille\)/);
    assert.match(shell, /let fermetureEnAttente = \[\]/);
    assert.doesNotMatch(sansComm(shell.slice(shell.indexOf('surToutFermer()'), shell.indexOf('surChoixCache('))), /confirm\(|fenetreAction/);
  });
});

describe('6 rien d’ouvert : barre vide', () => {
  test('6 l’accueil (logo) et les pages hors famille (Devis, Réglages, Prix en hausse, Négociations, Pilotage) n’ont aucune famille : aucune barre, aucun onglet « Accueil »', () => {
    for (const route of [ACCUEIL, 'devis/liste', 'reglages', 'tableauachats/tableau/hausses', 'tableauachats/negociations', 'achatsfournisseurs/liste/negociations', 'achatsfournisseurs/liste/negociations/fo1', 'pilotage/tableau', '']) assert.equal(familleDePage(route, ACCUEIL), null, route);
    const m = creerMagasinPostes();
    aller(m, 'achatschantiers/chantier/c1');
    aller(m, ACCUEIL);
    assert.equal(familleAffichee(m, ACCUEIL, ACCUEIL), null);
    assert.ok(!m.liste().some((p) => p.type === 'accueil'));
  });
  test('6 un espace dont l’accueil EST la liste des fournisseurs : retour sur cette liste avec un onglet fournisseur ouvert = famille Fournisseurs, onglets visibles', () => {
    const m = creerMagasinPostes();
    const accueil = 'achatsfournisseurs/liste';
    appliquerRoute(m, accueil, CTX({ accueil }));
    appliquerRoute(m, 'achatsfactures/fournisseur/fo1', CTX({ accueil }));
    appliquerRoute(m, accueil, CTX({ accueil }));
    assert.equal(familleDePage(accueil, accueil), 'fournisseurs');
    assert.equal(familleAffichee(m, accueil, accueil), 'fournisseurs');
    assert.deepEqual(m.liste(familleAffichee(m, accueil, accueil)).map((p) => p.cle), [cleDeChose('fournisseur', 'fo1')]);
  });
  test('6 un onglet « Résultats » ouvert reste visible sur une page hors famille (une personne, une organisation) ; sans lui, aucune barre', () => {
    const m = creerMagasinPostes();
    assert.equal(familleAffichee(m, 'crm/personnes/p1', ACCUEIL), null);
    appliquerRoute(m, 'recherche/resultats/point q', CTX());
    appliquerRoute(m, 'crm/personnes/p1', CTX());
    assert.equal(familleAffichee(m, 'crm/personnes/p1', ACCUEIL), 'recherche');
    assert.equal(familleAffichee(m, 'achatschantiers/liste', ACCUEIL), 'chantiers'); // une page d'une famille garde SA barre
  });
  test('6 la rangée masquée met la hauteur des barres à 0 (pas de bande vide) ; chaque onglet porte sa croix', () => {
    const css = lire('css/os.css');
    assert.match(css, /\.coquille\.sans-postes \.barre-postes-cadre \{ display: none; \}/);
    assert.match(css, /\.coquille\.sans-postes \{ --h-barres-postes: 0px; \}/);
    assert.match(sansComm(lire('js/os/shell.js')), /classList\.toggle\('sans-postes', postes\.length === 0 && principaux\.length === 0\)/); // 16/12/2026 : ni onglet de travail ni onglet principal
  });
});

describe('7 mémoire de page', () => {
  test('7 les réglages d’une liste survivent à un passage par une autre page et par un onglet ; illisibles : valeurs par défaut', () => {
    const m = creerMagasinPostes();
    const g = creerPostesDeEcran({ magasin: m, contexte: (d) => CTX({ demande: d }), lien: lienDe, naviguer() {}, adresseActuelle: () => false, redessiner() {}, appliquer() {}, avertir() {} });
    g.posteDeEcran('achatsfournisseurs/liste').garder({ criteres: { recherche: 'verdon' }, deplies: ['fo1'], defilement: 120 });
    aller(m, 'achatsfournisseurs/liste');
    aller(m, 'devis/liste');
    aller(m, 'achatsfactures/fournisseur/fo1');
    aller(m, 'achatsfournisseurs/liste');
    assert.deepEqual(g.posteDeEcran('achatsfournisseurs/liste').etat, { criteres: { recherche: 'verdon' }, deplies: ['fo1'], defilement: 120 });
    assert.throws(() => m.garderPage(cleDeListe('achatsfournisseurs/liste'), { x: () => 1 }));
    assert.equal(m.lirePage('liste:inconnue'), null);
    assert.equal(m.lirePage(cleDeListe('achatsfournisseurs/liste')).defilement, 120); // l'ancien état reste
  });
  test('7 tous les écrans qui gardent un état de liste passent par le même contrat (`poste.garder`, `poste.etat`) : aucun n’écrit ailleurs', () => {
    for (const f of ['js/modules/achatsfournisseurs/ecran.js', 'js/modules/achatschantiers/ecran.js', 'js/modules/achatsarticles/ecran.js', 'js/modules/achatsfactures/ecrans.js', 'js/modules/tableauachats/ecrans.js']) {
      const code = sansComm(lire(f));
      assert.match(code, /poste\??\.garder/, f);
      assert.doesNotMatch(code, /cleDeListe|garderPage|localStorage\.setItem\('onglet/, f);
    }
  });
});

describe('B1 les gestes « retour à la liste » ne créent jamais d’onglet de liste', () => {
  test('B1 fiche chantier (« Voir les factures sans chantier ») et fiche article (« Modifier ») naviguent vers la PAGE, sans clé `liste:`', () => {
    const chantier = sansComm(lire('js/modules/achatschantiers/fiche-chantier.js'));
    assert.match(chantier, /demanderFiltreFactures\(FILTRE_SANS_CHANTIER\);\s*naviguer\(ROUTE_FACTURES\)/);
    const article = sansComm(lire('js/modules/achatsarticles/fiche-article.js'));
    assert.match(article, /naviguer\(adresseModifierGroupe\(id\)\)/);
    for (const code of [chantier, article]) assert.doesNotMatch(code, /cleDeListe/);
    const m = creerMagasinPostes();
    aller(m, 'achatschantiers/chantier/c1');
    aller(m, 'achatsfactures/liste');
    aller(m, 'achatsarticles/article/r1');
    aller(m, 'achatsarticles/liste/groupe/r1');
    assert.ok(!m.liste().some((p) => p.cle.startsWith('liste:')));
  });
  test('B1 rapprochement : « Annuler » depuis « Nouvel article » revient à la PAGE de la liste d’origine, l’onglet « Nouvel article » disparaît, aucun onglet de liste', () => {
    const m = creerMagasinPostes();
    let route = null;
    const g = creerPostesDeEcran({ magasin: m, contexte: (d) => CTX({ demande: d }), lien: lienDe, naviguer: (r) => { route = r; }, adresseActuelle: () => false, redessiner() {}, appliquer() {}, avertir() {} });
    noterOrigine('a1.a2', { type: 'achatsarticles/liste', titre: 'Tous les articles' });
    aller(m, 'achatsarticles/rapprochement/a1.a2');
    const poste = g.posteDeEcran('achatsarticles/rapprochement/a1.a2');
    const c = cibleDeRetour('a1.a2');
    assert.equal(c.cle, undefined);
    poste.ouvrirOnglet({ ...c, remplacerParCelui: true });
    assert.equal(route, 'achatsarticles/liste');
    appliquerRoute(m, route, CTX({ demande: g.prendreDemande() }));
    assert.deepEqual(m.liste(), []);
    assert.equal(m.dernierePage(), 'achatsarticles/liste');
  });
  test('B1 rapprochement d’un article existant : le sous-onglet se ferme, la liste s’ouvre en page, l’onglet de l’article reste', () => {
    const m = creerMagasinPostes();
    const g = creerPostesDeEcran({ magasin: m, contexte: (d) => CTX({ demande: d }), lien: lienDe, naviguer() {}, adresseActuelle: () => false, redessiner() {}, appliquer() {}, avertir() {} });
    aller(m, 'achatsarticles/rapprochement/r1/a1.a2');
    const poste = g.posteDeEcran('achatsarticles/rapprochement/r1/a1.a2');
    poste.fermerSous();
    poste.ouvrirOnglet({ ...cibleDeRetour('zz') });
    appliquerRoute(m, 'achatsarticles/liste/suggestions', CTX({ demande: g.prendreDemande() }));
    assert.deepEqual(m.liste().map((p) => [p.cle, p.sous.length]), [[cleDeChose('article', 'r1'), 0]]);
  });
});
