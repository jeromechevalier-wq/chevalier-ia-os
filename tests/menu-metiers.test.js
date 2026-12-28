// Menu « Achats » (A21, 30/11/2026), déplié par familles depuis le 23/12/2026 (proposition C validée par Jérôme) : la logique pure, un test par point (le nom commence par son numéro).
// Le rendu dans le navigateur (ordinateur et téléphone) : tests/e2e/menu-metiers.spec.js.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { blocsDuMenu, GROUPES_MENU, interrupteursDeLaMaison, reglagesDesModules, moduleDeRoute } from '../js/os/registre.js';
import { entreesAllumees, posteDeRoute } from '../js/os/postes-coque.js';
import { sansTresorerieSiNonAutorise } from '../js/os/comptes-maison.js';
import { annoncerCompteur, compteurDe, surCompteur, texteCompteur, compteurValide, avecDelai } from '../js/os/badges.js';
import { criteresDuFiltre, filtreEncorePose as factureFiltrePose, nombreAExaminer, FILTRE_A_EXAMINER } from '../js/modules/achatsfactures/compteur-menu.js';
import { CRITERES_VIDES } from '../js/modules/achatsfactures/logique.js';
import { nombreSuggestions, filtreEncorePose as articlesFiltrePose } from '../js/modules/achatsarticles/compteur-menu.js';
import { compterSuggestions } from '../js/modules/achatsarticles/donnees.js';
import { appliquerFiltreRapide } from '../js/modules/achatsarticles/selection.js';
import { CRITERES_ARTICLES_VIDES } from '../js/modules/achatsarticles/logique.js';
import { vueParId } from '../js/modules/achatsfactures/vues.js';
import { CLE_COMPTEUR_HAUSSES } from '../js/modules/tableauachats/compteur-hausses.js';

const ACHATS = ['achatsfournisseurs', 'achatschantiers', 'achatsarticles', 'achatsfactures', 'tableauachats'];
const toutes = () => blocsDuMenu(ACHATS)[0].sections.flat();
// Module « Chantier » réuni (L6, validé le 25/12/2026) : les mêmes modules donnent le bloc « Achats » puis le bloc « Chantier », qui porte « Chantiers ».
const deuxBlocs = () => blocsDuMenu(ACHATS).flatMap((b) => b.sections.flat());
const entree = (libelle) => toutes().find((e) => e.libelle === libelle);

// Stockage de l'appareil simulé (le navigateur a localStorage ; node non).
const memoire = new Map();
globalThis.localStorage = { getItem: (k) => (memoire.has(k) ? memoire.get(k) : null), setItem: (k, v) => memoire.set(k, String(v)), removeItem: (k) => memoire.delete(k) };

test('1 « Factures en cours » est la 1re entrée, sous « Factures » (1re famille, mot du menu « En cours »), compteur jaune, et ouvre la vue « Factures en cours » (l’ancienne page, en sommeil, garde son filtre « à examiner »)', () => {
  const b = blocsDuMenu(ACHATS)[0];
  assert.equal(b.titres[0], 'Factures');
  const e = b.sections[0][0];
  assert.equal(e.libelle, 'Factures en cours');
  assert.equal(e.court, 'En cours');
  assert.equal(e.chemin, 'achatsfactures/liste/a-examiner');
  assert.equal(e.compteur.couleur, 'jaune');
  const c = criteresDuFiltre(FILTRE_A_EXAMINER, CRITERES_VIDES);
  assert.deepEqual(c.statuts, ['a_valider']);
  assert.equal(factureFiltrePose(c), true);
  assert.equal(factureFiltrePose({ ...c, statuts: [] }), false, 'pastille retirée : le filtre est éteint');
  assert.deepEqual(criteresDuFiltre('autre-chose', CRITERES_VIDES).statuts, [], 'segment inconnu : aucun filtre');
  const f = [{ statut: 'a_valider', archivee_le: null }, { statut: 'a_valider', archivee_le: null }, { statut: 'acceptee', archivee_le: null }, { statut: 'refusee', archivee_le: '2026-11-01' }];
  assert.equal(nombreAExaminer(f, true), 2);
  assert.equal(nombreAExaminer(f, false), null, 'liste incomplète : nombre inconnu, jamais un faux chiffre');
});

test('LA-2 « Factures en cours » : la vue ouverte par le menu porte le même nom', () => {
  assert.equal(entree('Factures en cours').vue, 'a-controler');
  assert.equal(vueParId('a-controler').nom, 'Factures en cours');
  assert.equal(entree('Factures à contrôler'), undefined);
});

test('LA-3 plus aucune entrée « à venir » (« Rapprochement BL », « Factures », « Comptes » retirées du menu le 23/12/2026) : chaque entrée a une adresse', () => {
  assert.ok(deuxBlocs().every((e) => typeof e.chemin === 'string' && e.chemin !== '' && e.bientot === undefined));
  assert.ok(!deuxBlocs().some((e) => /^Rapprochement/.test(e.libelle)));
  assert.equal(toutes().length, 11); // 235 : + « Bons de livraison » ; 195 : + « Rapports » ; L6 : « Chantiers » est passée dans le bloc « Chantier »
  assert.equal(deuxBlocs().length, 12, 'aucune entrée perdue');
});

test('3 C8-3 « Prix en hausse » : le nombre de hausses À TRAITER (compté par la base), le nombre seul dans le badge ; ouvre Prix et hausses (pastille « À traiter »)', () => {
  const e = entree('Prix en hausse');
  assert.equal(e.chemin, 'tableauachats/prix-en-hausse');
  assert.equal(e.compteur.couleur, 'jaune');
  assert.equal(e.compteur.cle, CLE_COMPTEUR_HAUSSES);
  assert.equal(CLE_COMPTEUR_HAUSSES, 'achats.hausses-a-traiter');
  // Le nombre seul (« 20 », dessin validé du 30/11/2026) : pas de mot autour ; la phrase entière reste pour les lecteurs d'écran.
  assert.equal(e.compteur.apres, undefined);
  assert.equal(e.compteur.apresUn, undefined);
  assert.equal(texteCompteur(20, e.compteur), '20');
  assert.equal(texteCompteur(0, e.compteur), '✓');
  assert.equal(e.compteur.texte, 'hausses à décider');
});

test('3b « Négociations » (négociation des hausses, PR B1) : sous « Prix en hausse », nombre jaune des fournisseurs avec une négociation en cours, route exacte, coche verte à 0', () => {
  const e = entree('Négociations');
  assert.equal(e.chemin, 'achatsfournisseurs/liste/negociations'); // 06/12/2026 : la liste des fournisseurs filtrée « Négociations en cours »
  // N5 (11/12/2026) : l'ancien écran n'a plus d'entrée de menu (ni de nombre jaune) ; ses adresses ouvrent cette liste.
  assert.equal(blocsDuMenu(['tableauachats'])[0].sections.flat().some((x) => x.chemin === 'tableauachats/negociations'), false);
  assert.equal(e.icone, 'handshake');
  assert.equal(e.compteur.couleur, 'jaune');
  assert.equal(e.compteur.cle, 'achats.negociations-fournisseurs');
  assert.equal(e.compteur.texte, 'fournisseurs avec une négociation en cours');
  assert.equal(texteCompteur(4, e.compteur), '4');
  assert.equal(texteCompteur(0, e.compteur), '✓');
  assert.equal(texteCompteur(null, e.compteur), '', 'lecture inconnue : rien, jamais un faux 0');
  const libelles = blocsDuMenu(['tableauachats'])[0].sections.flat().map((x) => x.libelle);
  assert.ok(libelles.indexOf('Négociations') === libelles.indexOf('Prix en hausse') + 1, 'juste sous « Prix en hausse »');
});

test('4 « Articles à rapprocher » : nombre gris des suggestions de l’IA à valider ; ouvre Articles avec la pastille « Suggestions IA à valider » allumée', async () => {
  const e = entree('Articles à rapprocher');
  assert.equal(e.chemin, 'achatsarticles/liste/suggestions');
  assert.equal(e.compteur.couleur, 'gris');
  const articles = ['a1', 'a2', 'a3', 'a4'].map((id) => ({ id }));
  const rapp = [{ article_fournisseur_id: 'a1', article_reference_id: 'r1', valide_le: null }, { article_fournisseur_id: 'a2', article_reference_id: 'r1', valide_le: null },
    { article_fournisseur_id: 'a3', article_reference_id: 'r2', valide_le: '2026-11-01' }, { article_fournisseur_id: 'a4', article_reference_id: 'r3', valide_le: null }];
  assert.equal(nombreSuggestions(articles, rapp), 2, 'a4 seul pour sa référence : pas une suggestion (même règle que l’écran)');
  const client = { lire: async (table) => ({ lignes: table === 'articles_fournisseur' ? articles : rapp, tronque: false }) };
  assert.equal(await compterSuggestions(client), 2);
  assert.equal(await compterSuggestions({ lire: async (t) => ({ lignes: t === 'articles_fournisseur' ? articles : rapp, tronque: t !== 'articles_fournisseur' }) }), null);
  const c = appliquerFiltreRapide(CRITERES_ARTICLES_VIDES, 'suggere');
  assert.equal(articlesFiltrePose(c), true);
  assert.equal(articlesFiltrePose(appliquerFiltreRapide(c, 'suggere')), false, 'un second clic l’éteint');
});

test('5 menu déplié par familles (23/12/2026) : Factures, Prix, Articles, puis Fournisseurs et « Tableau de bord des achats » seuls, « Chantiers » dans son bloc « Chantier » ; aucune vue perdue, adresses inchangées', () => {
  const b = blocsDuMenu(ACHATS)[0];
  assert.equal(b.familles, true);
  assert.deepEqual(b.titres, ['Factures', 'Livraisons', 'Prix', 'Articles', null]);
  assert.deepEqual(b.sections.map((l) => l.map((e) => [e.court ?? e.libelle, e.chemin])), [
    [['En cours', 'achatsfactures/liste/a-examiner'], ['Toutes', 'achatsfactures/liste'], ['Historique', 'achatsfactures/historique']],
    [['Bons de livraison', 'achatsfactures/bons']], // 235
    [['Prix en hausse', 'tableauachats/prix-en-hausse'], ['Négociations', 'achatsfournisseurs/liste/negociations']],
    [['Liste', 'achatsarticles/liste'], ['À rapprocher', 'achatsarticles/liste/suggestions']],
    [['Fournisseurs', 'achatsfournisseurs/liste'], ['Tableau de bord des achats', 'tableauachats/tableau'], ['Rapports', 'tableauachats/rapports']], // 195 : + « Rapports »
  ]);
  assert.deepEqual(blocsDuMenu(ACHATS).map((x) => x.id), ['achats', 'chantier']);
  assert.deepEqual(blocsDuMenu(ACHATS)[1].sections.map((l) => l.map((e) => [e.libelle, e.chemin])), [[['Chantiers', 'achatschantiers/liste']]]);
  // Le nom complet reste dans `libelle` : c'est lui que prennent les onglets de travail (« Factures », jamais « Toutes »).
  assert.deepEqual(['achatsfactures/liste', 'achatsarticles/liste'].map((c) => toutes().find((e) => e.chemin === c).libelle), ['Factures', 'Articles']);
  assert.ok(!toutes().some((e) => /Tableau de bord 2/.test(e.libelle)));
  // « Tableau de bord des factures (à décider) » et « Réglages des factures (à décider) » : débranchées le 01/12/2026, retirées le 23/12/2026, plus aucune entrée du menu.
  assert.deepEqual(toutes().filter((e) => /^achatsfactures\/(tableau|reglages)$/.test(e.chemin) || /à décider/.test(e.libelle)), []);
  // Une seule entrée « de référence » par module garde le préfixe (allumée sur tous ses écrans).
  for (const m of ACHATS) assert.equal(deuxBlocs().filter((e) => e.prefixe === m).length, 1, m);
});

test('6 le CRM (sans `rubriques`) ne change pas : pas de titre de section', () => {
  assert.ok(!GROUPES_MENU.find((g) => g.id === 'crm').rubriques);
  const crm = blocsDuMenu(['affaires', 'projets'])[0];
  assert.ok(crm.titres.every((t) => t === null));
});

test('10 compteur : 0 = coche verte, inconnu (lecture en cours ou en échec) = rien, jamais un faux 0 ; lecture limitée dans le temps', async () => {
  assert.equal(texteCompteur(0), '✓');
  assert.equal(texteCompteur(null), '');
  assert.equal(texteCompteur(53), '53');
  // Mots autour du nombre (mécanisme gardé : « IA 94 » d'Articles à rapprocher s'en sert ; « Prix en hausse » montre le nombre seul depuis le plan C8) ; la coche reste seule à 0.
  const hausses = { apres: 'nouvelles', apresUn: 'nouvelle' };
  assert.equal(texteCompteur(3, hausses), '3 nouvelles');
  assert.equal(texteCompteur(1, hausses), '1 nouvelle');
  assert.equal(texteCompteur(0, hausses), '✓');
  assert.equal(texteCompteur(94, { avant: 'IA' }), 'IA 94');
  assert.equal(texteCompteur(null, { avant: 'IA' }), '');
  for (const x of [undefined, -1, 1.5, '3', NaN]) assert.equal(compteurValide(x), null, String(x));
  const vus = [];
  const arret = surCompteur((cle, n) => vus.push([cle, n]));
  annoncerCompteur('essai', 3); annoncerCompteur('essai', 3); annoncerCompteur('essai', 0); annoncerCompteur('essai', 'abc');
  arret();
  assert.deepEqual(vus, [['essai', 3], ['essai', 0], ['essai', null]]);
  assert.equal(compteurDe('essai'), null);
  assert.equal(await avecDelai(() => new Promise(() => {}), 20), null, 'trop lent : inconnu');
  assert.equal(await avecDelai(async () => 4, 50), 4);
});

test('1 le nombre « Factures en cours » et la bulle du village partagent UNE lecture (5 s) ; une erreur n\'est jamais gardée', async () => {
  const { lireAExaminerPartage, GARDE_LECTURE_PARTAGEE } = await import('../js/modules/achatsfactures/compteur-menu.js');
  let t = 1000;
  const horloge = () => t;
  let appels = 0;
  const lire = async () => { appels += 1; return 12; };
  const [a, b] = await Promise.all([lireAExaminerPartage(lire, horloge), lireAExaminerPartage(lire, horloge)]);
  assert.deepEqual([a, b, appels], [12, 12, 1]);
  t += GARDE_LECTURE_PARTAGEE - 1;
  assert.equal(await lireAExaminerPartage(lire, horloge), 12);
  assert.equal(appels, 1);
  t += 2;
  await lireAExaminerPartage(lire, horloge);
  assert.equal(appels, 2);
  t += GARDE_LECTURE_PARTAGEE + 1;
  await assert.rejects(lireAExaminerPartage(async () => { appels += 1; throw new Error('panne'); }, horloge));
  assert.equal(await lireAExaminerPartage(lire, horloge), 12);
  assert.equal(appels, 4);
});

test('3 après une décision, le nombre « Factures en cours » est relu (lecture neuve) et annoncé ; une lecture en échec n\'annonce rien', async () => {
  const { relireApresDecision, lireAExaminerPartage, CLE_COMPTEUR_FACTURES } = await import('../js/modules/achatsfactures/compteur-menu.js');
  const annonces = [];
  const annoncer = (cle, n) => annonces.push([cle, n]);
  await lireAExaminerPartage(async () => 5); // lecture gardée 5 s
  await relireApresDecision(async () => 4, annoncer);
  assert.deepEqual(annonces, [[CLE_COMPTEUR_FACTURES, 4]]);
  await relireApresDecision(async () => { throw new Error('panne'); }, annoncer);
  await relireApresDecision(async () => null, annoncer);
  assert.equal(annonces.length, 1);
});

// ————— Trésorerie A (16/12/2026, dessin « écran complet » validé par Jérôme, point 1) : le bloc Trésorerie en 3 rubriques titrées —————
const TRESO = () => blocsDuMenu(['tresorerie']).find((b) => b.id === 'comptabilite');
const resumeTreso = (b) => b.sections.map((l, i) => [b.titres[i], l.map((e) => [e.libelle, e.chemin])]);
const ATTENDU_TRESO = [
  ['Suivre l’argent', [['Échéancier', 'tresorerie/tableau'], ['Historique', 'tresorerie/historique']]],   // H1 (17/12/2026) : « Historique » juste sous « Échéancier »
  ['Prévoir', [['Solde à venir', 'tresorerie/prevision']]],
  ['Références', [['Sociétés', 'tresorerie/societes'], ['Dépenses récurrentes', 'tresorerie/repetitions']]],
];

test('A1 le bloc Trésorerie : « Suivre l’argent » (Échéancier), « Prévoir » (Solde à venir), « Références » (Sociétés, Dépenses récurrentes), dans cet ordre ; chaque entrée porte le module (sinon le bloc disparaît)', () => {
  const b = TRESO();
  assert.ok(b, 'le bloc existe');
  assert.deepEqual(resumeTreso(b), ATTENDU_TRESO);
  const g = GROUPES_MENU.find((x) => x.id === 'comptabilite');
  assert.deepEqual(g.modules, ['tresorerie', 'previsionnel']);
  assert.ok(g.rubriques.filter((r) => r.fiche === 'Trésorerie').flatMap((r) => r.entrees).every((e) => e.module === 'tresorerie'));
  assert.deepEqual([g.nom, g.libelleMenu, g.iconeMenu], ['Comptabilité', 'Comptabilité', 'briefcase']);
  assert.deepEqual([b.libelle, b.icone], ['Comptabilité', 'briefcase']);
  // Une seule entrée « de référence » porte le préfixe du module : « Échéancier ».
  assert.deepEqual(b.sections.flat().filter((e) => e.prefixe).map((e) => [e.libelle, e.prefixe]), [['Échéancier', 'tresorerie']]);
});

test('A3 chaque entrée s’allume seule sur sa page ; une adresse inconnue du module allume « Échéancier » ; le poste prend le nom de l’entrée', () => {
  const entrees = TRESO().sections.flat().map((e) => ({ chemin: e.chemin, prefixe: e.prefixe, libelle: e.libelle }));
  const allume = (route) => entrees.filter((_, i) => entreesAllumees(route, entrees)[i]).map((e) => e.libelle);
  assert.deepEqual(allume('tresorerie/tableau'), ['Échéancier']);
  assert.deepEqual(allume('tresorerie/prevision'), ['Solde à venir']);
  assert.deepEqual(allume('tresorerie/societes'), ['Sociétés']);
  assert.deepEqual(allume('tresorerie/repetitions'), ['Dépenses récurrentes']);
  assert.deepEqual(allume('tresorerie/historique'), ['Historique']);   // H1-1
  assert.deepEqual(allume('tresorerie/xyz'), ['Échéancier']);
  const titre = (route) => posteDeRoute(route, { entrees, lienDe: (x) => `#/${x}` }).titre;
  assert.equal(titre('tresorerie/tableau'), 'Échéancier');   // A11 : le poste (onglet de l’application) dit « Échéancier »
  assert.equal(titre('tresorerie/prevision'), 'Solde à venir');
  assert.equal(titre('tresorerie/historique'), 'Historique');
});

test('A4 un compte sans le droit : ni le bloc, ni une entrée, ni un titre de rubrique Trésorerie (le module est retiré avant le menu) ; « Modules actifs » et Réglages › Trésorerie ne changent pas', () => {
  const choix = { accueil: 'tresorerie/prevision', modules: [{ id: 'tresorerie', entreeMenu: 'tresorerie/tableau' }, { id: 'achatsfactures', entreeMenu: 'achatsfactures/liste' }] };
  const moduleDeLaRoute = (r) => moduleDeRoute(String(r).split('/')[0])?.id ?? null;
  const sans = sansTresorerieSiNonAutorise(choix, { voit: false, moduleDeLaRoute });
  assert.deepEqual(sans.modules.map((m) => m.id), ['achatsfactures']);
  assert.equal(sans.accueil, 'achatsfactures/liste', 'l’accueil « Solde à venir » passe au premier module visible');
  const blocs = blocsDuMenu(sans.modules.map((m) => m.id));
  assert.equal(blocs.some((b) => b.id === 'comptabilite'), false);
  assert.equal(blocs.flatMap((b) => b.sections.flat()).some((e) => String(e.chemin ?? '').startsWith('tresorerie/')), false);
  // L’identifiant du groupe = celui du module : une seule ligne « Trésorerie » dans « Modules actifs », les 3 sections de Réglages dans le même ordre.
  assert.deepEqual(interrupteursDeLaMaison(['tresorerie']).map((l) => [l.id, l.libelle, l.modules]), [['tresorerie', 'Trésorerie', ['tresorerie']]]);
  const r = reglagesDesModules(['tresorerie']).find((x) => x.id === 'tresorerie');
  assert.deepEqual(r.sections.map((x) => x.id), ['reglages-export-tresorerie', 'reglages-courriel-tresorerie', 'reglages-reprise-tresorerie']);
  assert.equal(r.libelle, 'Trésorerie');
  assert.equal(r.ouvrir, 'tresorerie/tableau');
});

test('A5 seule la Trésorerie allumée : le même menu à 3 rubriques ; avec les Achats : le menu Achats ne change pas et la Trésorerie garde ses « Références »', () => {
  assert.deepEqual(resumeTreso(TRESO()), ATTENDU_TRESO);
  const blocs = blocsDuMenu([...ACHATS, 'tresorerie']);
  assert.deepEqual(blocs.map((b) => b.id).sort(), ['achats', 'chantier', 'comptabilite']);   // l’ordre des blocs reste celui des modules déclarés (inchangé)
  const achats = blocs.find((b) => b.id === 'achats');
  assert.deepEqual(achats.titres, ['Factures', 'Livraisons', 'Prix', 'Articles', null]);
  assert.equal(TRESO().familles, undefined, 'la Trésorerie garde ses rubriques en petites capitales');
  assert.deepEqual(achats.sections, blocsDuMenu(ACHATS)[0].sections);
  assert.deepEqual(resumeTreso(blocs.find((b) => b.id === 'comptabilite')), ATTENDU_TRESO);
});
