// Rapport des achats par catégorie (195, 24/12/2026) : la logique de l'écran, les mots, le CSV, les adresses et le menu. Les chiffres de la base : outils/base/tests/195_rapport_achats_categories.sql ;
// la porte et l'assistant : tableauachats-rapport-serveur.test.js ; l'écran : e2e/tableauachats-rapport.spec.js. Données inventées.
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  FONCTION_RAPPORT, moisChoisi, requeteDuMois, bornesLecture, construireRapport, moisProposes, periodeAnnee, adresseACategoriser, csvRapport, nomCsv,
} from '../js/modules/tableauachats/rapport-logique.js';
import * as M from '../js/modules/tableauachats/rapport-mots.js';
import { calculerAchats, dernierMoisComplet } from '../js/modules/tableauachats/une-page-logique.js';
import { CATEGORIES_AFFECTATION } from '../js/modules/achatscommun/categories-achats.js';
import { CATEGORIES_AFFECTATION as DE_LA_FICHE } from '../js/modules/achatsfactures/affectation-mots.js';
import { SCHEMA_FACTURES, requeteDeValeurs } from '../js/modules/achatsfactures/adresse-schema.js';
import { blocsDuMenu } from '../js/os/registre.js';
import { entreesAllumees } from '../js/os/postes-coque.js';

const lire = (f) => readFileSync(new URL(`../${f}`, import.meta.url), 'utf8');
const AUJOURDHUI = '2026-12-24';
const r = (mois, ligne, montant, plus = {}) => ({ mois, ligne, montant_ht: montant, a_controler_ht: 0, factures: 1, ...plus });
const RANGEES = [
  { mois: '2025-03-01', ligne: 'premier_mois', montant_ht: null, a_controler_ht: null, factures: null },
  r('2026-11-01', 'materiaux', 12000.1, { a_controler_ht: 2000 }), r('2026-11-01', 'outils', 300.2), r('2026-11-01', 'aucun_chantier', 150), r('2026-11-01', 'a_choisir', 400, { a_controler_ht: 400 }),
  r('2026-10-01', 'materiaux', 9000), r('2026-10-01', 'locations', 100), r('2026-10-01', 'locations', -100),
  r('2026-01-01', 'engins', 500.5), r('2025-12-01', 'materiaux', 7000),
  { mois: '2026-11-01', ligne: 'sans_montant', montant_ht: null, a_controler_ht: null, factures: 2 },
];
const rapport = () => construireRapport(RANGEES, '2026-11-01', AUJOURDHUI);
const laLigne = (x, code) => x.lignes.find((l) => l.code === code);

describe('R5 logique du rapport par catégorie', () => {
  test('R5-1 (C14) le total et le « dont à contrôler » sont ceux d’« Achats HT » du tableau de bord, et le mois ouvert est le même', () => {
    const f = (mois, montant, statut = 'acceptee') => ({ mois, montant_ht: montant, statut, type_document: montant < 0 ? 'avoir' : 'facture', date_future: false });
    const factures = [f('2026-11-01', 1000.1), f('2026-11-01', 200.2, 'a_valider'), f('2026-11-01', -100), f('2026-11-01', 999, 'refusee'), f('2026-10-01', 500)];
    const td = calculerAchats(factures, AUJOURDHUI);
    // Ce que la base rend pour ces factures (test SQL 195 : la somme des lignes égale la somme des factures non rejetées).
    const x = construireRapport([r('2026-11-01', 'materiaux', 900.1), r('2026-11-01', 'a_choisir', 200.2, { a_controler_ht: 200.2 }), r('2026-10-01', 'materiaux', 500)], td.mois, AUJOURDHUI);
    assert.equal(x.total.mois, Math.round(td.total * 100) / 100);
    assert.equal(x.aControler.mois, td.aControler);
    assert.equal(moisChoisi(null, AUJOURDHUI), dernierMoisComplet(AUJOURDHUI).mois);
    assert.equal(moisChoisi(null, '2026-12-24'), '2026-11-01');
    assert.equal(moisChoisi(null, '2026-12-05'), '2026-10-01');
  });

  test('R5-2 (C15) l’année va de janvier au mois choisi ; en janvier, « janvier » seul et le mois précédent est décembre d’avant', () => {
    const x = rapport();
    assert.equal(laLigne(x, 'materiaux').annee, 21000.1); // décembre 2025 n'y est pas
    assert.equal(laLigne(x, 'engins').annee, 500.5);
    assert.equal(x.total.annee, 22350.8);
    assert.equal(periodeAnnee('2026-11-01'), 'janvier à novembre');
    const janvier = construireRapport(RANGEES, '2026-01-01', AUJOURDHUI);
    assert.equal(periodeAnnee('2026-01-01'), 'janvier');
    assert.equal(janvier.moisPrecedent, '2025-12-01');
    assert.equal(laLigne(janvier, 'materiaux').precedent, 7000);
    assert.equal(janvier.total.annee, 500.5);
    assert.deepEqual(bornesLecture('2026-01-01'), { p_du: '2025-12-01', p_au: '2026-01-01' });
    assert.deepEqual(bornesLecture('2026-11-01'), { p_du: '2026-01-01', p_au: '2026-11-01' });
  });

  test('R5-3 (C16) dix lignes toujours, les mots de la fiche, case sans achat = rien, parts qui s’annulent = 0', () => {
    const x = rapport();
    assert.deepEqual(x.lignes.map((l) => l.mot), [...CATEGORIES_AFFECTATION.map((c) => c.mot), M.MOT_AUCUN, M.MOT_A_CHOISIR]);
    assert.equal(DE_LA_FICHE, CATEGORIES_AFFECTATION, 'une seule liste');
    assert.equal(laLigne(x, 'equipements').mois, null);
    assert.equal(laLigne(x, 'locations').precedent, 0);
    assert.equal(x.sansMontant, 2);
    assert.equal(x.total.mois, 12850.3);
    const vide = construireRapport([], '2026-11-01', AUJOURDHUI);
    assert.equal(vide.lignes.length, 10);
    assert.equal(vide.total.mois, null);
    assert.equal(vide.aucuneFacture, true);
    assert.throws(() => construireRapport({ erreur: 1 }, '2026-11-01', AUJOURDHUI), /reponse_illisible/);
    assert.throws(() => construireRapport([r('2026-11-01', 'inconnue', 1)], '2026-11-01', AUJOURDHUI), /reponse_illisible/);
    assert.throws(() => construireRapport([r('2026-11-01', 'materiaux', null)], '2026-11-01', AUJOURDHUI), /reponse_illisible/);
  });

  test('R5-4 (C17) l’ancienne liste (repli sans 203) suit le schéma de la liste ; ?mois lu et écrit ; futur ou invalide : dernier mois complet', () => {
    const defauts = Object.fromEntries(SCHEMA_FACTURES.map((c) => [c.cle, c.defaut]));
    const a = adresseACategoriser('2026-11-01');
    assert.equal(a.chemin, 'achatsfactures/liste');
    assert.equal(a.requete.toString(), requeteDeValeurs({ ...defauts, tri: 'date', sens: 'desc', du: '2026-11-01', au: '2026-11-30', avCategories: 'a_faire' }));
    assert.equal(moisChoisi('2026-09', AUJOURDHUI), '2026-09-01');
    assert.equal(String(requeteDuMois('2026-09-01')), 'mois=2026-09');
    for (const faux of ['2027-01', '2026-13', 'n’importe', '', '2026-9']) assert.equal(moisChoisi(faux, AUJOURDHUI), '2026-11-01', faux);
    assert.equal(moisChoisi('2026-12', AUJOURDHUI), '2026-12-01', 'le mois en cours se choisit');
    const liste = moisProposes('2025-03-01', AUJOURDHUI, '2026-11-01');
    assert.deepEqual([liste[0], liste.at(-1), liste.length], ['2026-12-01', '2025-03-01', 22]);
    assert.deepEqual(moisProposes(null, AUJOURDHUI, '2026-11-01'), ['2026-12-01', '2026-11-01']);
    assert.equal(rapport().enCours, false);
    assert.equal(construireRapport(RANGEES, '2026-12-01', AUJOURDHUI).enCours, true);
    assert.equal(rapport().arreteAu, '2026-12-10');
    assert.equal(construireRapport(RANGEES, '2026-10-01', AUJOURDHUI).arreteAu, null);
  });

  test('R5-5 (C18) le tableau téléchargé : au centime, dix lignes, Total, « dont à contrôler », case vide = vide', () => {
    const lignes = csvRapport(rapport()).replace(/^﻿/, '').trim().split('\r\n');
    assert.equal(lignes.length, 13);
    assert.equal(lignes[0], 'Catégorie;Novembre 2026;Octobre 2026;Année 2026');
    assert.equal(lignes[1], 'Matériaux;12000,10;9000,00;21000,10');
    assert.equal(lignes[4], 'Équipements;;;');
    assert.match(lignes[11], /^Total;12850,30;9000,00;22350,80$/);
    assert.match(lignes[12], /^dont à contrôler;2400,00;0,00;2400,00$/);
    assert.equal(nomCsv('2026-11-01'), 'rapport-achats-categories-2026-11.csv');
    assert.equal(FONCTION_RAPPORT, 'rapport_categories_achat');
  });

  test('R5-5 jamais « -0 € » : entre -0,50 et 0 on écrit « 0 € », à l’écran comme dans la phrase « à contrôler »', () => {
    for (const n of [0, -0, -0.01, -0.3, -0.49]) {
      assert.equal(M.euros0(n), M.euros0(0));
      assert.equal(M.phraseAControler('2026-11-01', n).montant, M.phraseAControler('2026-11-01', 0).montant);
    }
    assert.match(M.euros0(-0.6), /^-1/);
    assert.match(M.euros0(-100), /^-100/);
    assert.match(readFileSync(new URL('../js/modules/tableauachats/rapport.js', import.meta.url), 'utf8'), /const euros = .*M\.euros0\(n\)/);
  });
  test('R5-5 les phrases du rapport', () => {
    assert.equal(M.phraseArrete('2026-12-10'), 'Dernier mois terminé, arrêté au 10 décembre 2026.');
    assert.equal(M.phraseMoisEnCours('2026-12-01'), 'Décembre 2026 n’est pas terminé : des factures vont encore arriver.');
    assert.equal(M.phraseAucuneFacture('2025-02-01'), 'Aucune facture datée de février 2025.');
    assert.match(M.phraseSansMontant('2026-11-01', 2), /^2 factures de novembre n’ont pas de montant hors taxes/);
    const c = M.phraseAControler('2026-10-01', 2400);
    assert.match(`${c.avant}${c.montant}${c.apres}`, /^Dans le total d’octobre : 2\s400\s€ de factures encore à contrôler\.$/);
  });

  test('R5-8 le menu : « Rapports » juste sous le tableau de bord ; une seule entrée allumée sur chacun ; module éteint : plus d’entrée', () => {
    const achats = ['achatsfournisseurs', 'achatschantiers', 'achatsarticles', 'achatsfactures', 'tableauachats'];
    const bloc = blocsDuMenu(achats)[0];
    const derniere = bloc.sections.at(-1).map((e) => e.libelle);
    assert.deepEqual(derniere.slice(-2), ['Tableau de bord des achats', 'Rapports']);
    const entrees = bloc.sections.flat();
    const allumees = (route) => entreesAllumees(route, entrees, []).map((v, i) => (v ? entrees[i].chemin : null)).filter(Boolean);
    assert.deepEqual(allumees('tableauachats/rapports'), ['tableauachats/rapports']);
    assert.deepEqual(allumees('tableauachats/tableau'), ['tableauachats/tableau']);
    assert.ok(!blocsDuMenu(achats.filter((m) => m !== 'tableauachats'))[0].entrees.some((e) => e.chemin === 'tableauachats/rapports'));
    assert.match(lire('js/modules/tableauachats/ecrans.js'), /segs\[0\] === 'rapports'/);
  });

  test('R5-8 jamais de rouge dans la feuille du rapport, aucun calcul de montant dans le fichier qui dessine', () => {
    const css = lire('css/tableauachats.css').split('/* Rapport des achats par catégorie')[1].split('*/').slice(1).join('*/'); // sans le commentaire de tête
    assert.ok(css);
    assert.doesNotMatch(css, /rouge|danger|\bred\b|#[0-9a-f]{3,6}/i);
    assert.doesNotMatch(lire('js/modules/tableauachats/rapport.js'), /montant_ht|reduce\(|Math\./);
  });
});
