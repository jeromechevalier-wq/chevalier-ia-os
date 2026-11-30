// Menu « Achats » rangé par métiers (A21, dessin validé par Jérôme le 30/11/2026) : la logique pure, un test par point (le nom commence par son numéro).
// Le rendu dans le navigateur (ordinateur et téléphone) : tests/e2e/menu-metiers.spec.js.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { blocsDuMenu, GROUPES_MENU } from '../js/os/registre.js';
import { annoncerCompteur, compteurDe, surCompteur, texteCompteur, compteurValide, avecDelai } from '../js/os/badges.js';
import { criteresDuFiltre, filtreEncorePose as factureFiltrePose, nombreAExaminer, FILTRE_A_EXAMINER } from '../js/modules/achatsfactures/compteur-menu.js';
import { CRITERES_VIDES } from '../js/modules/achatsfactures/logique.js';
import { nombreSuggestions, filtreEncorePose as articlesFiltrePose } from '../js/modules/achatsarticles/compteur-menu.js';
import { compterSuggestions } from '../js/modules/achatsarticles/donnees.js';
import { appliquerFiltreRapide } from '../js/modules/achatsarticles/selection.js';
import { CRITERES_ARTICLES_VIDES } from '../js/modules/achatsarticles/logique.js';
import { haussesActuelles, nombreNouvelles, lireVisite, noterVisite, compteurHausses } from '../js/modules/tableauachats/hausses-nouvelles.js';

const ACHATS = ['achatsfournisseurs', 'achatschantiers', 'achatsarticles', 'achatsfactures', 'tableauachats'];
const toutes = () => blocsDuMenu(ACHATS)[0].sections.flat();
const entree = (libelle) => toutes().find((e) => e.libelle === libelle);

// Stockage de l'appareil simulé (le navigateur a localStorage ; node non).
const memoire = new Map();
globalThis.localStorage = { getItem: (k) => (memoire.has(k) ? memoire.get(k) : null), setItem: (k, v) => memoire.set(k, String(v)), removeItem: (k) => memoire.delete(k) };

test('1 « Factures à contrôler » est la 1re entrée, sous « Contrôler ce qu’on paie » (1re rubrique), compteur jaune, et ouvre la liste avec le filtre « à examiner »', () => {
  const b = blocsDuMenu(ACHATS)[0];
  assert.equal(b.titres[0], 'Contrôler ce qu’on paie');
  const e = b.sections[0][0];
  assert.equal(e.libelle, 'Factures à contrôler');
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

test('2 « BL et factures à rapprocher » : grisé « bientôt », sans adresse (non cliquable), visible dès que le module Factures est allumé', () => {
  const e = entree('BL et factures à rapprocher');
  assert.equal(e.bientot, true);
  assert.equal(e.chemin, undefined);
  assert.equal(e.compteur, undefined);
  assert.ok(blocsDuMenu(['achatsfactures'])[0].sections.flat().some((x) => x.bientot));
  assert.ok(!blocsDuMenu(['achatsfournisseurs'])[0].sections.flat().some((x) => x.bientot));
});

test('3 « Hausses de prix » : nouvelles hausses depuis la dernière visite (par compte), ouvre Prix et hausses avec « Hausses seulement »', () => {
  const e = entree('Hausses de prix');
  assert.equal(e.chemin, 'tableauachats/tableau/hausses');
  assert.equal(e.compteur.couleur, 'jaune');
  // Le nombre seul dans le badge (« 53 », Jérôme, 30/11/2026) : pas de mot après le nombre, la phrase entière reste pour les lecteurs d'écran.
  assert.equal(e.compteur.apres, undefined);
  assert.equal(e.compteur.apresUn, undefined);
  assert.equal(texteCompteur(53, e.compteur), '53');
  assert.equal(e.compteur.texte, 'nouvelles hausses depuis ta dernière visite');
  const jour = '2026-11-30';
  const l = (id, art, date, prix) => ({ ligne_id: id, facture_id: `f-${id}`, date_prix: date, fournisseur: 'Fournisseur fictif', article_fournisseur_id: art, quantite: 1, montant_ht: prix, designation: art });
  const donnees = { lignes: [l('1', 'a1', '2026-09-01', 100), l('2', 'a1', '2026-11-01', 110), l('3', 'a2', '2026-09-01', 100), l('4', 'a2', '2026-11-01', 90), l('5', 'a3', '2026-09-02', 100), l('6', 'a3', '2026-11-02', 120)], attributs: [] };
  assert.deepEqual(haussesActuelles(donnees, jour).sort(), ['a1', 'a3']);
  assert.equal(nombreNouvelles(['a1', 'a3'], null), 2, 'jamais visité : toutes les hausses sont nouvelles');
  assert.equal(compteurHausses(donnees, 'u1', jour), 2);
  noterVisite('u1', ['a1']);
  assert.deepEqual([...lireVisite('u1').ids], ['a1']);
  assert.equal(compteurHausses(donnees, 'u1', jour), 1, 'a3 n’était pas vue');
  assert.equal(compteurHausses(donnees, 'u2', jour), 2, 'la visite est propre à chaque compte');
  noterVisite('u1', ['a1', 'a3']);
  assert.equal(compteurHausses(donnees, 'u1', jour), 0);
  assert.equal(compteurHausses({ ...donnees, tronque: true }, 'u1', jour), null, 'lecture coupée : rien n’est montré');
  memoire.set('chevalier-os.achats.hausses-vues.u3', '{abîmé');
  assert.equal(lireVisite('u3'), null, 'stockage abîmé : comme jamais visité, sans erreur');
});

test('4 « Articles à grouper » : nombre gris des suggestions de l’IA à valider ; ouvre Articles avec la pastille « Suggestions IA à valider » allumée', async () => {
  const e = entree('Articles à grouper');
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

test('5 Pilotage : « Tableau de bord des achats » (plus « Tableau de bord 2 ») ; Références : Fournisseurs, Chantiers, Tous les articles, Toutes les factures (sans filtre)', () => {
  const b = blocsDuMenu(ACHATS)[0];
  assert.deepEqual(b.titres, ['Contrôler ce qu’on paie', 'Surveiller les prix', 'Références', 'Pilotage']);
  assert.deepEqual(b.sections[2].map((e) => [e.libelle, e.chemin]), [['Fournisseurs', 'achatsfournisseurs/liste'], ['Chantiers', 'achatschantiers/liste'], ['Tous les articles', 'achatsarticles/liste'], ['Toutes les factures', 'achatsfactures/liste']]);
  assert.deepEqual(b.sections[3].map((e) => [e.libelle, e.chemin]), [['Tableau de bord des achats', 'tableauachats/tableau']]);
  assert.ok(!toutes().some((e) => /Tableau de bord 2/.test(e.libelle)));
  // L'ancien tableau de bord (celui des factures, achatsfactures/tableau) n'est pas au menu (son code reste) ; aucune entrée du menu Achats n'y mène.
  assert.ok(!toutes().some((e) => e.chemin === 'achatsfactures/tableau'));
  // Une seule entrée « de référence » par module garde le préfixe (allumée sur tous ses écrans).
  for (const m of ACHATS) assert.equal(toutes().filter((e) => e.prefixe === m).length, 1, m);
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
  // Mots autour du nombre (mécanisme gardé, « IA 94 » d'Articles à grouper s'en sert ; « Hausses de prix » montre le nombre seul depuis le 30/11/2026) ; la coche reste seule à 0.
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

test('1 le nombre « Factures à contrôler » et la bulle du village partagent UNE lecture (5 s) ; une erreur n\'est jamais gardée', async () => {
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

test('3 la lecture des prix faite par le menu est reprise UNE fois par l\'écran dans la minute ; ensuite, ou si elle a échoué, l\'écran relit', async () => {
  const { lirePrixPourMenu, lirePrixPourEcran, GARDE_PRIX_MENU } = await import('../js/modules/tableauachats/hausses-nouvelles.js');
  let t = 0; const horloge = () => t; let lectures = 0;
  const lire = async () => { lectures += 1; return { lignes: [], n: lectures }; };
  await lirePrixPourMenu(lire, horloge);
  assert.equal((await lirePrixPourEcran(lire, horloge)).n, 1); // reprise
  assert.equal((await lirePrixPourEcran(lire, horloge)).n, 2); // une seule fois
  await lirePrixPourMenu(lire, horloge);
  t += GARDE_PRIX_MENU;
  assert.equal((await lirePrixPourEcran(lire, horloge)).n, 4); // trop ancienne : relue
  await assert.rejects(lirePrixPourMenu(async () => { throw new Error('panne'); }, horloge));
  assert.equal((await lirePrixPourEcran(lire, horloge)).n, 5); // la panne du menu n'est jamais donnée à l'écran
});

test('3 après une décision, le nombre « Factures à contrôler » est relu (lecture neuve) et annoncé ; une lecture en échec n\'annonce rien', async () => {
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
