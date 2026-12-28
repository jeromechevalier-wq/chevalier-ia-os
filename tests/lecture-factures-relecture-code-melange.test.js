// Relire PAR LE CODE, le CHOIX B (brief B6c, migration 141) : une ligne touchée par une personne est gardée, les autres sont remplacées. La MÉCANIQUE côté serveur
// (relecture-facture.js, relecture-code-lot.js). Critères C10 à C16 (C1 à C9 : outils/base/tests/141_relecture_code_ligne_touchee.sql, contre un vrai PostgreSQL).
// Lignes anonymes (« L1 », quantité 1, prix 100) ; la lecture du PDF est DONNÉE (fonction injectée) : aucun test ne dit qu'une facture « est bien lue ».
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { z } from 'zod';
import {
  jugerMelange, champsDifferents, deciderRelecture, relireParCode, archiverTousLesCadres, PRECISIONS_MELANGE, RAISONS_LIGNE_TOUCHEE, REFUS_BASE_GARDEE, RAISONS_CODE, RAISONS_EN_FRANCAIS,
} from '../functions/src/base/relecture-facture.js';
import { creerServiceRelectureCode, raisonRefusDetail, texteRapportCode, ACTION_RELIRE_CODE_ESSAYER, ACTION_RELIRE_CODE_LANCER, ACTION_RELIRE_CODE_LIRE } from '../functions/src/base/relecture-code-lot.js';
import { creerAccesBase } from '../functions/src/base/porte-base.js';
import { essayer_relire_par_code_achat, lancer_relire_par_code_achat } from '../functions/src/mcp/outils/achats.js';
import { CONFIG, JEROME, F1, F2, SCAN_NEUF, ligne, detail, facture, lecture, fauxMonde, scanAffiche } from './faux-relecture-code.js';

const racine = fileURLToPath(new URL('..', import.meta.url));
const lire = (f) => readFileSync(path.join(racine, f), 'utf8');
const ROBOT = { voie: 'robot_lecture', utilisateur: 'robot:lecture' };
const ROUTINE = { voie: 'routine', utilisateur: 'robot:routine' };
const VERSION = 'abcdef012345';
const TOTAUX = { montant_ht: 300, montant_tva: 60, montant_ttc: 360 };

/** Une facture de trois lignes de 100 € (300 € HT) ; la ligne 2 est touchée par défaut. */
const f3 = (plus = {}) => facture({ lignes: [ligne(1), ligne(2), ligne(3)], affiche: { ...TOTAUX, extraction: { lecture: 'code', lignes_lues: [100, 100, 100], fournisseur: { siren: '000000001' } } },
  touchees: { 2: 'reponse_ligne' }, ...plus });
/** La lecture du jour : la ligne 2 relue pareil, les lignes 1 et 3 relues « 2 à 50 € » (même montant). */
const relues = (lignes = [ligne(1, { quantite: 2, prix: 50 }), ligne(2), ligne(3, { quantite: 2, prix: 50 })], extraction = {}) => lecture({ scan: TOTAUX, lignes, extraction });

/** Relit F1 dans un monde où 141 est installée ; rend { r, m }. */
async function relire(f, lu, { ecrire = true, detail: avecDetail = false, options = {} } = {}) {
  const m = fauxMonde({ factures: { [F1]: f }, lu: { [F1]: lu }, installee141: true, ...options });
  const acces = creerAccesBase({ ouvrirConnexion: m.ouvrirConnexion });
  const r = await relireParCode({ lireFacture: m.lireFacture, acces, robot: ROBOT, routine: ROUTINE, config: CONFIG, factureId: F1, qui: JEROME, parOu: 'ecran', stockage: m.stockage,
    espace: null, versionRegles: VERSION, ecrire, detail: avecDetail, maintenant: () => Date.parse('2026-12-22T10:00:00Z') });
  return { r, m };
}
const rienEcrit = (m) => assert.deepEqual([m.ecritures.scans.length, m.ecritures.remplacements.length, m.ecritures.fiches.length, m.ecritures.journaux.length, m.ecritures.relier.length], [0, 0, 0, 0, 0], 'rien d\'écrit');
const service = (m) => creerServiceRelectureCode({ lireConfiguration: async () => CONFIG, ouvrirConnexion: m.ouvrirConnexion, stockage: m.stockage, lireFacture: m.lireFacture,
  comptesJerome: [JEROME], versionRegles: async () => VERSION });

describe('Les six conditions (fonction pure jugerMelange) : la ligne touchée se retrouve-t-elle à coup sûr ?', () => {
  const rangees = [ligne(1), ligne(2), ligne(3)];
  const touchees = [{ ligne_id: 'ligne-2', position: 2, raison: 'reponse_ligne' }];
  const norm = (ls) => ls.map((l) => String(l.designation ?? '').toLowerCase());
  const juger = (o = {}) => {
    const r = o.rangees ?? rangees; const lignes = o.lignes ?? relues().lignes;
    return jugerMelange({ rangees: r, touchees, lignes, normalisees: Object.fromEntries(r.map((l) => [l.id, String(l.designation ?? '').toLowerCase()])), nouvellesNormalisees: norm(lignes),
      reponsesBons: [], bonsRelus: [], detail: r.map(detail), ht: 300, type: 'facture', ...(o.plus ?? {}) });
  };
  test('toutes vraies : la ligne 2 est gardée, avec sa raison', () => {
    assert.deepEqual(juger(), { ok: true, gardees: [{ ligne_id: 'ligne-2', position: 2, raison: 'reponse_ligne' }] });
    assert.deepEqual([...PRECISIONS_MELANGE], ['nombre_de_lignes', 'montant', 'produit', 'jumelle', 'bon', 'total_apres_melange']);
    assert.deepEqual([...RAISONS_LIGNE_TOUCHEE], ['correction', 'reponse_ligne', 'reponse_bon', 'hausse', 'compte', 'bl']);
  });
  test('(1) nombre_de_lignes : 4 lignes relues au lieu de 3 ; positions d\'avant qui ne vont pas de 1 à n', () => {
    assert.deepEqual(juger({ lignes: [ligne(1), ligne(2), ligne(3, { prix: 50 }), ligne(4, { prix: 50 })] }), { ok: false, precision: 'nombre_de_lignes', position: 2 });
    assert.equal(juger({ rangees: [ligne(1), ligne(2), { ...ligne(3), position: 4 }] }).precision, 'nombre_de_lignes');
  });
  test('(2) montant : 90 au lieu de 100 à la position touchée ; un montant vide n\'est jamais égal', () => {
    assert.deepEqual(juger({ lignes: [ligne(1, { prix: 110 }), ligne(2, { prix: 90 }), ligne(3)] }), { ok: false, precision: 'montant', position: 2 });
    assert.equal(juger({ lignes: [ligne(1, { prix: 200 }), { ...ligne(2), montant_ht: null }, ligne(3)] }).precision, 'montant');
  });
  test('(3) produit : autre référence ; sans référence, autre désignation ; sans référence, même désignation = le même produit', () => {
    assert.deepEqual(juger({ lignes: [ligne(1, { quantite: 2, prix: 50 }), ligne(2, { ref: 'R9' }), ligne(3)] }), { ok: false, precision: 'produit', position: 2 });
    assert.equal(juger({ lignes: [ligne(1, { quantite: 2, prix: 50 }), { ...ligne(2, { ref: '' }), designation: 'autre chose' }, ligne(3)] }).precision, 'produit');
    assert.equal(juger({ lignes: [ligne(1, { quantite: 2, prix: 50 }), ligne(2, { ref: '' }), ligne(3)] }).ok, true);
    // Sans référence ET sans désignation des deux côtés : on ne sait pas, donc ce n'est pas « le même produit ».
    assert.equal(juger({ rangees: [ligne(1), { ...ligne(2, { ref: '' }), designation: '' }, ligne(3)], lignes: [ligne(1, { quantite: 2, prix: 50 }), { ...ligne(2, { ref: '' }), designation: '' }, ligne(3)] }).precision, 'produit');
  });
  test('(4) jumelle : une ligne hors de T a le même produit et le même montant, dans l\'ancienne lecture ou dans la nouvelle seulement', () => {
    assert.deepEqual(juger({ rangees: [ligne(1), ligne(2), ligne(3, { ref: 'L2' })], lignes: [ligne(1, { quantite: 2, prix: 50 }), ligne(2), ligne(3, { ref: 'L2' })] }), { ok: false, precision: 'jumelle', position: 2 });
    assert.equal(juger({ lignes: [ligne(1, { quantite: 2, prix: 50 }), ligne(2), ligne(3, { ref: 'L2' })] }).precision, 'jumelle');
    // Même produit mais AUTRE montant : pas une jumelle.
    assert.equal(juger({ rangees: [ligne(1, { prix: 120 }), ligne(2), ligne(3, { ref: 'L2', prix: 80 })], lignes: [ligne(1, { quantite: 2, prix: 60 }), ligne(2), ligne(3, { ref: 'L2', prix: 80 })] }).ok, true);
  });
  test('(5) bon : le bon relu doit porter le même numéro aux mêmes positions, une seule fois, sans autre bon par-dessus', () => {
    const t2 = [{ ligne_id: 'ligne-2', position: 2, raison: 'reponse_bon' }, { ligne_id: 'ligne-3', position: 3, raison: 'reponse_bon' }];
    const lignes = [ligne(1, { quantite: 2, prix: 50 }), ligne(2), ligne(3)];
    const BL7 = { numero: 'BL7', premiere_ligne: 2, derniere_ligne: 3 };
    const avec = (bonsRelus, reponsesBons = [{ bon_numero: 'BL7', lignes_du_bon: ['ligne-2', 'ligne-3'] }], lignesLues = [100, 100, 100]) => juger({ lignes, plus: { touchees: t2, reponsesBons, bonsRelus, lignesLues } });
    // Relecture Fable du 22/12, constat 1 : le bon répondu est relu aux bonnes positions, mais la base ne rendrait plus AUCUN bon après le mélange (affichage tout ou rien).
    for (const [quoi, bons, lues] of [
      ['un autre bon, ailleurs, dernière ligne > nombre de lignes', [BL7, { numero: 'BL9', premiere_ligne: 4, derniere_ligne: 5 }], [100, 100, 100]],
      ['un autre bon, ailleurs, numéro vide', [{ numero: '', premiere_ligne: 1, derniere_ligne: 1 }, BL7], [100, 100, 100]],
      ['relevé des montants lus absent', [BL7], null],
      ['relevé des montants lus : autre montant en position 1', [BL7], [90, 100, 100]],
      ['relevé des montants lus : pas autant d\'éléments que de lignes', [BL7], [100, 100]],
      ['relevé des montants lus : un texte', [BL7], ['100', 100, 100]],
      ['un autre bon, ailleurs, position non entière', [BL7, { numero: 'BL6', premiere_ligne: 1, derniere_ligne: 1.5 }], [100, 100, 100]],
      ['un autre bon, ailleurs, première ligne < 1', [BL7, { numero: 'BL6', premiere_ligne: 0, derniere_ligne: 0 }], [100, 100, 100]],
    ]) assert.deepEqual(avec(bons, undefined, lues), { ok: false, precision: 'bon', position: 2 }, quoi);
    // Le numéro du bon répondu n'est pas un texte dans l'analyse relue : la base ne le rendrait pas.
    assert.equal(juger({ lignes, plus: { touchees: t2, reponsesBons: [{ bon_numero: '7', lignes_du_bon: ['ligne-2', 'ligne-3'] }], bonsRelus: [{ numero: 7, premiere_ligne: 2, derniere_ligne: 3 }], lignesLues: [100, 100, 100] } }).precision, 'bon');
    // Sans réponse de bon en vigueur, le relevé des montants ne compte pas (rien à garder de ce côté).
    assert.equal(juger({ lignes, plus: { lignesLues: null, bonsRelus: [{ numero: '', premiere_ligne: 9, derniere_ligne: 9 }] } }).ok, true);
    assert.equal(avec([{ numero: 'BL6', premiere_ligne: 1, derniere_ligne: 1 }, { numero: 'BL7', premiere_ligne: 2, derniere_ligne: 3 }]).ok, true);
    for (const [quoi, bons] of [
      ['autres positions', [{ numero: 'BL7', premiere_ligne: 1, derniere_ligne: 2 }]], ['bon plus lu', []], ['bon lu deux fois', [{ numero: 'BL7', premiere_ligne: 2, derniere_ligne: 3 }, { numero: 'BL7', premiere_ligne: 2, derniere_ligne: 3 }]],
      ['un autre bon recouvre', [{ numero: 'BL7', premiere_ligne: 2, derniere_ligne: 3 }, { numero: 'BL8', premiere_ligne: 1, derniere_ligne: 2 }]],
      ['positions en texte', [{ numero: 'BL7', premiere_ligne: '2', derniere_ligne: '3' }]], ['un autre bon illisible', [{ numero: 'BL7', premiere_ligne: 2, derniere_ligne: 3 }, 'bon']],
    ]) assert.deepEqual(avec(bons), { ok: false, precision: 'bon', position: 2 }, quoi);
    // Une ligne figée du bon n'est plus en cours : refus. Un bon qui ne couvre plus AUCUNE ligne en cours : sa réponse n'a plus d'endroit, elle ne bloque pas.
    assert.equal(avec([{ numero: 'BL7', premiere_ligne: 2, derniere_ligne: 3 }], [{ bon_numero: 'BL7', lignes_du_bon: ['ligne-2', 'ligne-3', 'ligne-disparue'] }]).precision, 'bon');
    assert.equal(avec([], [{ bon_numero: 'BL9', lignes_du_bon: ['ligne-disparue'] }]).ok, true);
  });
  test('(6) total_apres_melange : la valeur CORRIGÉE de la ligne gardée compte ; dans la tolérance, le mélange passe', () => {
    const corrige = (montant) => ({ detail: rangees.map((l) => (l.position === 2 ? { ...detail(l), montant_ht: montant, champs_corriges: ['ligne_montant_ht'] } : detail(l))) });
    assert.deepEqual(juger({ plus: corrige(120) }), { ok: false, precision: 'total_apres_melange', position: 2 });
    assert.equal(juger({ plus: corrige(100.03) }).ok, true);
    // Une AUTRE correction (quantité) ne change pas le total.
    assert.equal(juger({ plus: { detail: rangees.map((l) => (l.position === 2 ? { ...detail(l), quantite: 3, champs_corriges: ['ligne_quantite'] } : detail(l))) } }).ok, true);
  });
  test('(6) avoir : les lignes sont négatives, le total HT du scan est positif : la valeur absolue de la somme est comparée', () => {
    const neg = [ligne(1, { prix: -100 }), ligne(2, { prix: -100 }), ligne(3, { prix: -100 })];
    const relu = [ligne(1, { quantite: 2, prix: -50 }), ligne(2, { prix: -100 }), ligne(3, { quantite: 2, prix: -50 })];
    assert.equal(juger({ rangees: neg, lignes: relu, plus: { type: 'avoir' } }).ok, true);
    assert.equal(juger({ rangees: neg, lignes: relu, plus: { type: 'facture' } }).precision, 'total_apres_melange');
  });
  test('l\'ordre des conditions : la première fausse est rendue (nombre avant montant, montant avant produit)', () => {
    assert.equal(juger({ lignes: [ligne(1), ligne(2, { prix: 90, ref: 'R9' }), ligne(3), ligne(4, { prix: 10 })] }).precision, 'nombre_de_lignes');
    assert.equal(juger({ lignes: [ligne(1, { prix: 110 }), ligne(2, { prix: 90, ref: 'R9' }), ligne(3)] }).precision, 'montant');
  });
  test('champsDifferents : les colonnes où la lecture du jour n\'est pas la valeur courante', () => {
    assert.deepEqual(champsDifferents(ligne(2), detail(ligne(2))), []);
    assert.deepEqual(champsDifferents(ligne(2, { quantite: 2, prix: 50 }), detail(ligne(2))), ['quantite', 'prix_unitaire_ht']);
  });
});

describe('C10 : l\'essai dit ce que l\'écriture fera', () => {
  for (const [nom, fabrique, lu] of [
    ['mélange (ligne 2 gardée, lignes 1 et 3 remplacées)', () => f3(), () => relues()],
    ['ligne touchée introuvable (montant)', () => f3(), () => relues([ligne(1, { prix: 110 }), ligne(2, { prix: 90 }), ligne(3)])],
    ['ligne corrigée gardée', () => f3({ touchees: { 2: 'correction' }, corrections: { 2: { quantite: 3, champs_corriges: ['ligne_quantite'] } } }), () => relues()],
    ['geste de toute la facture', () => f3({ gesteFacture: true }), () => relues()],
  ]) {
    test(`C10 ${nom} : même résultat, mêmes raisons, même précision, mêmes lignes gardées ; l'essai n'écrit rien`, async () => {
      const essai = await relire(fabrique(), lu(), { ecrire: false });
      rienEcrit(essai.m);
      assert.equal(essai.m.requetes.some((q) => q.role === 'robot_lecture'), false, 'l\'essai ne passe jamais par le rôle d\'écriture');
      const vrai = await relire(fabrique(), lu());
      const dit = (r) => [r.resultat, r.raisons, r.precision ?? null, r.position ?? null, r.lignes_gardees, r.lignes];
      // (Le signalement « liens à refaire » n'existe qu'après une écriture : il n'est pas dans l'essai.)
      assert.deepEqual(dit(essai.r), dit(vrai.r));
      assert.deepEqual(essai.r.signalements, vrai.r.signalements.filter((s) => s !== 'liens_a_refaire'));
    });
  }
  test('C10 le mélange : ce qui est rendu et écrit (2 remplacées, 1 gardée ; la raison geste_sur_ligne ne reste que pour toute la facture)', async () => {
    const { r, m } = await relire(f3(), relues());
    assert.equal(r.resultat, 'lignes_remplacees');
    assert.deepEqual(r.lignes_gardees, [{ position: 2, raison: 'reponse_ligne' }]);
    assert.deepEqual(r.raisons, []);
    assert.equal(m.ecritures.remplacements.length, 1);
    assert.equal(m.ecritures.remplacements[0].lignes.length, 3, 'la lecture du jour est donnée EN ENTIER à la base (elle garde elle-même la ligne touchée)');
    assert.deepEqual(m.ecritures.scans[0].ajout.relecture.lignes_gardees, [{ position: 2, raison: 'reponse_ligne' }], 'le scan relu dit quelles lignes sont gardées');
    assert.deepEqual(m.ecritures.scans[0].ajout.lignes_lues, [100, 100, 100], 'les relevés par position viennent de la nouvelle lecture');
    assert.equal(m.ecritures.relier.length, 1, 'relier (liens et carnets) est appelée comme dans B6b');
    const toute = await relire(f3({ gesteFacture: true }), relues());
    assert.deepEqual([toute.r.resultat, toute.r.raisons, toute.r.lignes_gardees], ['gardee', ['geste_sur_ligne'], []]);
    assert.equal(toute.m.ecritures.remplacements.length, 0);
    assert.ok(RAISONS_CODE.includes('ligne_touchee_introuvable') && RAISONS_EN_FRANCAIS.ligne_touchee_introuvable);
  });
  test('C10 ligne touchée introuvable : gardée, précision et position, à reprendre à la main, RIEN n\'est écrit dans les lignes ni les scans', async () => {
    const { r, m } = await relire(f3(), relues([ligne(1, { prix: 110 }), ligne(2, { prix: 90 }), ligne(3)]));
    assert.deepEqual([r.resultat, r.raisons, r.precision, r.position, r.signalements], ['gardee', ['ligne_touchee_introuvable'], 'montant', 2, ['a_reprendre_a_la_main']]);
    assert.deepEqual([m.ecritures.scans.length, m.ecritures.remplacements.length, m.ecritures.relier.length], [0, 0, 0]);
    assert.equal(m.ecritures.fiches.length, 1, 'une fiche d\'enquête le dit');
  });
});

describe('C11 : l\'enquête. Je retrouve la ligne gardée et pourquoi', () => {
  test('C11 par la fiche d\'enquête : le sort de CHAQUE ligne, la raison de la ligne gardée, la ligne d\'avant, la ligne d\'après (la même), la lecture du jour et « differe »', async () => {
    const m = fauxMonde({ factures: { [F1]: f3({ touchees: { 2: 'correction' }, corrections: { 2: { quantite: 3, champs_corriges: ['ligne_quantite'] } } }) }, lu: { [F1]: relues() }, installee141: true });
    const s = service(m);
    const r = await s.executer({ voie: 'navigateur', email: JEROME }, { action: ACTION_RELIRE_CODE_LANCER, factures: [F1], attendu: 1 });
    assert.equal(r.factures[0].resultat, 'lignes_remplacees');
    // Par la seule vue v_relectures_code (la lecture des fiches, sous la porte).
    const { fiches } = await s.executer({ voie: 'navigateur', email: JEROME }, { action: ACTION_RELIRE_CODE_LIRE, facture_id: F1, journal_id: 1 });
    const fiche = fiches[0];
    assert.deepEqual(fiche.lignes_apres.map((l) => [l.position, l.sort, l.raison ?? null]), [[1, 'remplacee', null], [2, 'gardee', 'correction'], [3, 'remplacee', null]]);
    assert.deepEqual(fiche.lignes_gardees, [{ ligne_id: 'ligne-2', position: 2, raison: 'correction', differe: ['quantite'] }]);
    const avant = fiche.lignes_avant.find((l) => l.position === 2); const apres = fiche.lignes_apres.find((l) => l.position === 2);
    assert.equal(avant.id, 'ligne-2');
    const { sort, raison, ...sansSort } = apres;
    assert.deepEqual(sansSort, avant, 'la ligne d\'après est la ligne d\'avant, sans un champ de différence');
    assert.equal(avant.quantite, 3, 'la valeur corrigée par la personne');
    assert.equal(fiche.lecture_du_jour.lignes.length, 3, 'la lecture du jour à TOUTES les positions');
    assert.equal(fiche.lecture_du_jour.lignes[1].quantite, 1, 'ce que le code a lu aujourd\'hui pour la ligne gardée');
    assert.ok(fiche.signalements.includes('a_reprendre_a_la_main'), 'la lecture du jour diffère de la ligne gardée : une personne regarde');
    assert.notEqual(fiche.lignes_apres[0].id, fiche.lignes_avant[0].id, 'la ligne 1 est une ligne neuve');
  });
  test('C11 réponse de bon : la fiche dit le bon de chaque ligne gardée', async () => {
    const f = f3({ touchees: { 2: 'reponse_bon', 3: 'reponse_bon' }, reponsesBons: [{ bon_numero: 'BL7', lignes_du_bon: ['ligne-2', 'ligne-3'] }] });
    const { r, m } = await relire(f, relues([ligne(1, { quantite: 2, prix: 50 }), ligne(2), ligne(3)], { bons: [{ numero: 'BL7', premiere_ligne: 2, derniere_ligne: 3 }] }));
    assert.deepEqual(r.lignes_gardees, [{ position: 2, raison: 'reponse_bon' }, { position: 3, raison: 'reponse_bon' }]);
    assert.deepEqual(m.ecritures.fiches[0].apres.lignes_gardees.map((g) => [g.position, g.bon_numero, g.differe]), [[2, 'BL7', []], [3, 'BL7', []]]);
    assert.deepEqual(r.signalements.filter((s) => s === 'a_reprendre_a_la_main'), [], 'rien ne diffère : personne n\'a à regarder');
    // Le bon relu à d'autres positions : rien n'est remplacé.
    const autre = await relire(f3({ touchees: { 2: 'reponse_bon', 3: 'reponse_bon' }, reponsesBons: [{ bon_numero: 'BL7', lignes_du_bon: ['ligne-2', 'ligne-3'] }] }),
      relues([ligne(1, { quantite: 2, prix: 50 }), ligne(2), ligne(3)], { bons: [{ numero: 'BL7', premiere_ligne: 1, derniere_ligne: 2 }] }));
    assert.deepEqual([autre.r.resultat, autre.r.precision, autre.r.position], ['gardee', 'bon', 2]);
  });
  test('C11 facture « ligne touchée introuvable » : la précision, la position, toutes les lignes inchangées, et la facture est dans « à reprendre »', async () => {
    const m = fauxMonde({ factures: { [F1]: f3() }, lu: { [F1]: relues([ligne(1, { quantite: 2, prix: 50 }), ligne(2), ligne(3, { ref: 'L2' })]) }, installee141: true });
    const s = service(m);
    const r = await s.executer({ voie: 'navigateur', email: JEROME }, { action: ACTION_RELIRE_CODE_LANCER, factures: [F1], attendu: 1 });
    assert.deepEqual([r.factures[0].resultat, r.factures[0].raisons, r.factures[0].precision, r.factures[0].position], ['gardee', ['ligne_touchee_introuvable'], 'jumelle', 2]);
    assert.equal(r.totaux.raisons.ligne_touchee_introuvable, 1);
    const fiche = m.ecritures.fiches[0].apres;
    assert.deepEqual(fiche.ligne_touchee_introuvable, { precision: 'jumelle', position: 2 });
    assert.deepEqual(fiche.lignes_gardees, [{ ligne_id: 'ligne-2', position: 2, raison: 'reponse_ligne', differe: [], retrouvee: false }]);
    assert.deepEqual(fiche.lignes.map((l) => l.sort), ['inchangee', 'inchangee', 'inchangee']);
    assert.equal(fiche.lecture_du_jour.lignes.length, 3);
    const aReprendre = await s.executer({ voie: 'navigateur', email: JEROME }, { action: ACTION_RELIRE_CODE_LIRE, a_reprendre: true });
    assert.deepEqual(aReprendre.fiches.map((x) => x.facture_id), [F1]);
    // Le rapport du lanceur le dit en mots, sans contenu de facture.
    const texte = texteRapportCode({ essai: false, arret: 'fin', factures: r.factures, totaux: r.totaux, non_relues: 0 });
    assert.match(texte, /ligne touchée introuvable : jumelle, position 2/);
  });
});

describe('C12 : sans la migration 141, le comportement de B6b', () => {
  test('C12 sans 141 : une facture avec un geste garde toutes ses lignes (geste_sur_ligne), rien de 141 n\'est lu ni rendu', async () => {
    const m = fauxMonde({ factures: { [F1]: f3({ geste: true }) }, lu: { [F1]: relues() } });   // installee141 : non
    const acces = creerAccesBase({ ouvrirConnexion: m.ouvrirConnexion });
    const r = await relireParCode({ lireFacture: m.lireFacture, acces, robot: ROBOT, routine: ROUTINE, config: CONFIG, factureId: F1, qui: JEROME, parOu: 'ecran', stockage: m.stockage,
      espace: null, versionRegles: VERSION, ecrire: true, maintenant: () => Date.parse('2026-12-22T10:00:00Z') });
    assert.ok(r.raisons.includes('geste_sur_ligne'));
    assert.equal(m.ecritures.remplacements.length, 0);
    assert.equal(Object.hasOwn(r, 'lignes_gardees'), false, 'aucune clé de 141 dans le bilan');
    assert.equal(m.requetes.some((q) => /ligne_lue_touchee\(l\.id\)|as geste_facture|normaliser_texte/.test(q.sql)), false, 'aucune lecture de 141');
    const fiche = m.ecritures.fiches[0].apres;
    assert.equal(fiche.lignes.some((l) => Object.hasOwn(l, 'sort')), false, 'la fiche garde la forme de B6b');
    assert.deepEqual(fiche.lignes_gardees, []);
  });
  test('C12 avec 141 et aucune ligne touchée : toutes les lignes sont remplacées comme dans B6b (cadres : tous archivés d\'abord)', async () => {
    const { r, m } = await relire(f3({ touchees: {} }), relues());
    assert.deepEqual([r.resultat, r.lignes_gardees], ['lignes_remplacees', []]);
    assert.deepEqual(m.ecritures.fiches[0].apres.lignes.map((l) => l.sort), ['remplacee', 'remplacee', 'remplacee']);
    assert.equal(m.requetes.some((q) => /normaliser_texte/.test(q.sql)), false, 'aucune lecture de plus sans ligne touchée');
  });
  test('C12 le fichier des tests de B6b n\'est pas modifié par cette PR (il passe tel quel) et la décision pure garde sa forme sans 141', () => {
    const etat = { statut: 'acceptee', cles_a_jour: true, type_corrige: false, geste: false, saisie_a_la_main: false, tresorerie_engagee: false };
    const d = deciderRelecture({ etat, affiche: scanAffiche(), rangees: [ligne(1)], document: { scan: lecture().scan, lignes: [ligne(1, { quantite: 2, prix: 50 })] }, repere: {} });
    assert.deepEqual(Object.keys(d).sort(), ['ajout', 'mots', 'raisons', 'remplacer', 'resultat', 'signalements', 'typeChange']);
  });
});

describe('C13 : seules des positions touchées diffèrent de la relecture', () => {
  test('C13 identique, aucune ligne archivée, signalement « à reprendre à la main » avec « differe »', async () => {
    const lu = relues([ligne(1), ligne(2, { quantite: 2, prix: 50 }), ligne(3)]);
    const { r, m } = await relire(f3({ touchees: { 2: 'correction' }, corrections: { 2: { quantite: 3, champs_corriges: ['ligne_quantite'] } } }), lu);
    assert.equal(r.resultat, 'identique');
    assert.deepEqual(r.signalements, ['a_reprendre_a_la_main']);
    assert.deepEqual([m.ecritures.scans.length, m.ecritures.remplacements.length], [0, 0], 'aucune ligne archivée, aucun scan');
    const fiche = m.ecritures.fiches[0].apres;
    assert.deepEqual(fiche.lignes_gardees, [{ ligne_id: 'ligne-2', position: 2, raison: 'correction', differe: ['quantite', 'prix_unitaire_ht'] }]);
    assert.deepEqual(fiche.lignes.map((l) => l.sort), ['inchangee', 'inchangee', 'inchangee']);
    assert.ok(fiche.signalements.includes('a_reprendre_a_la_main'));
  });
  test('C13 le montant lu de la ligne touchée a changé : les relevés par position ne sont PAS posés (ils se poseraient sur la mauvaise ligne)', async () => {
    const lu = relues([ligne(1), ligne(2, { prix: 90 }), ligne(3)], { bons: [{ numero: 'B1', premiere_ligne: 1, derniere_ligne: 1 }] });
    // (Cette lecture ne fait pas le total : rien ne serait remplacé de toute façon ; elle ne doit rien COMPLÉTER non plus.)
    const { r, m } = await relire(f3(), lu);
    assert.equal(m.ecritures.scans.length, 0);
    assert.ok(r.signalements.includes('a_reprendre_a_la_main'));
    assert.equal(r.resultat, 'identique');
  });
  test('C13 rien ne diffère nulle part : identique, AUCUN signalement (une ligne touchée seule ne met pas la facture « à reprendre »)', async () => {
    const { r } = await relire(f3(), relues([ligne(1), ligne(2), ligne(3)]));
    assert.deepEqual([r.resultat, r.signalements, r.lignes_gardees], ['identique', [], []]);
  });
});

describe('Relecture Fable du 22/12, constat 3 : un scan seulement « complété » ne fait pas perdre son endroit à une réponse de bon', () => {
  const BL7 = { numero: 'BL7', premiere_ligne: 2, derniere_ligne: 3 };
  const avecBon = () => f3({ touchees: { 2: 'reponse_bon', 3: 'reponse_bon' }, reponsesBons: [{ bon_numero: 'BL7', lignes_du_bon: ['ligne-2', 'ligne-3'] }],
    affiche: { ...TOTAUX, extraction: { lecture: 'code', lignes_lues: [100, 100, 100], bons: [BL7], fournisseur: { siren: '000000001' } } } });
  const memesLignes = (bons) => relues([ligne(1), ligne(2), ligne(3)], { bons });
  for (const [quoi, bons] of [
    ['le bon répondu n\'est plus lu', [{ numero: 'BL6', premiere_ligne: 1, derniere_ligne: 1 }]],
    ['le bon répondu est lu ailleurs', [{ numero: 'BL7', premiere_ligne: 1, derniere_ligne: 2 }]],
    ['un autre bon est mal formé', [BL7, { numero: '', premiere_ligne: 1, derniere_ligne: 1 }]],
  ]) {
    test(`lignes identiques, ${quoi} : les relevés ne sont PAS posés, aucun scan, la facture est « à reprendre » ; l'essai dit pareil`, async () => {
      const essai = await relire(avecBon(), memesLignes(bons), { ecrire: false });
      const { r, m } = await relire(avecBon(), memesLignes(bons));
      assert.deepEqual([r.resultat, r.signalements], ['identique', ['a_reprendre_a_la_main']]);
      assert.deepEqual([essai.r.resultat, essai.r.signalements], [r.resultat, r.signalements]);
      assert.deepEqual([m.ecritures.scans.length, m.ecritures.remplacements.length], [0, 0]);
      assert.equal(m.ecritures.fiches.length, 1, 'une fiche d\'enquête le dit');
    });
  }
  test('témoin : le bon répondu est relu aux mêmes positions, avec un bon de plus ailleurs : le scan est complété', async () => {
    const { r, m } = await relire(avecBon(), memesLignes([{ numero: 'BL6', premiere_ligne: 1, derniere_ligne: 1 }, BL7]));
    assert.deepEqual([r.resultat, r.signalements], ['completee', []]);
    assert.equal(m.ecritures.scans.length, 1);
    assert.deepEqual(m.ecritures.scans[0].ajout.bons.map((b) => b.numero), ['BL6', 'BL7']);
  });
  test('sans réponse de bon (une réponse de ligne seulement) : le relevé des bons se pose comme dans B6b', async () => {
    const f = f3({ affiche: { ...TOTAUX, extraction: { lecture: 'code', lignes_lues: [100, 100, 100], bons: [BL7], fournisseur: { siren: '000000001' } } } });
    const { r, m } = await relire(f, memesLignes([{ numero: 'BL7', premiere_ligne: 1, derniere_ligne: 2 }]));
    assert.equal(r.resultat, 'completee');
    assert.equal(m.ecritures.scans.length, 1);
  });
});

describe('C14 : l\'essai détaillé d\'UNE facture', () => {
  const comparable = (apres) => {
    const { prevue, lot, scan_id: scanId, cadres, ...reste } = apres;
    return { ...reste, lignes: reste.lignes.map((l) => (l.sort === 'remplacee' ? { ...l, id: null, article_fournisseur_id: null } : l)) };
  };
  for (const [nom, fabrique, lu] of [
    ['mélange', () => f3({ touchees: { 2: 'correction' }, corrections: { 2: { quantite: 3, champs_corriges: ['ligne_quantite'] } } }), () => relues()],
    ['ligne touchée introuvable', () => f3(), () => relues([ligne(1, { prix: 110 }), ligne(2, { prix: 90 }), ligne(3)])],
    ['toutes les lignes remplacées', () => f3({ touchees: {} }), () => relues()],
    ['identique', () => f3(), () => relues([ligne(1), ligne(2), ligne(3)])],
  ]) {
    test(`C14 ${nom} : la fiche prévue (prevue: true) est la fiche écrite juste après, hors identifiants des lignes neuves ; l'essai n'écrit rien`, async () => {
      const essai = fauxMonde({ factures: { [F1]: fabrique() }, lu: { [F1]: lu() }, installee141: true });
      const e = await service(essai).executer({ voie: 'navigateur', email: JEROME }, { action: ACTION_RELIRE_CODE_ESSAYER, factures: [F1], detail: true });
      rienEcrit(essai);
      assert.equal(e.fiche_prevue.apres.prevue, true);
      const vrai = fauxMonde({ factures: { [F1]: fabrique() }, lu: { [F1]: lu() }, installee141: true });
      await service(vrai).executer({ voie: 'navigateur', email: JEROME }, { action: ACTION_RELIRE_CODE_LANCER, factures: [F1], attendu: 1 });
      const ecrite = vrai.ecritures.fiches[0];
      assert.deepEqual(comparable(e.fiche_prevue.apres), comparable(ecrite.apres));
      assert.deepEqual(e.fiche_prevue.avant, ecrite.avant);
      assert.equal(e.fiche_prevue.apres.scan_id === null || e.fiche_prevue.apres.scan_id === ecrite.avant.scan_id, true, 'le scan relu n\'existe pas encore dans l\'essai');
      assert.equal(ecrite.apres.scan_id, vrai.ecritures.scans.length ? SCAN_NEUF : ecrite.avant.scan_id);
    });
  }
  test('C14 sans detail : la réponse de B6b, sans fiche ; detail demande UNE facture, en essai seulement', async () => {
    const m = fauxMonde({ factures: { [F1]: f3(), [F2]: f3() }, lu: { [F1]: relues(), [F2]: relues() }, installee141: true });
    const s = service(m); const moi = { voie: 'navigateur', email: JEROME };
    assert.equal(Object.hasOwn(await s.executer(moi, { action: ACTION_RELIRE_CODE_ESSAYER, factures: [F1] }), 'fiche_prevue'), false);
    for (const d of [{ action: ACTION_RELIRE_CODE_ESSAYER, factures: [F1, F2], detail: true }, { action: ACTION_RELIRE_CODE_ESSAYER, tout_l_espace: true, detail: true },
      { action: ACTION_RELIRE_CODE_ESSAYER, factures: [F1], detail: false }, { action: ACTION_RELIRE_CODE_LANCER, factures: [F1], attendu: 1, detail: true }]) {
      await assert.rejects(s.executer(moi, d), (e) => e.code === 'demande_invalide', JSON.stringify(d));
    }
    rienEcrit(m);
  });
  test('C14 refusé aux mêmes appelants que la lecture des fiches (R10 de B6b) : la base n\'est jamais ouverte', async () => {
    const m = fauxMonde({ factures: { [F1]: f3() }, lu: { [F1]: relues() }, installee141: true });
    const s = service(m); const d = { action: ACTION_RELIRE_CODE_ESSAYER, factures: [F1], detail: true };
    for (const [appelant, code] of [
      [{ voie: 'n8n', email: JEROME }, 'voie_refusee'], [{ voie: 'navigateur', email: 'editeur@client.test' }, 'reserve_jerome'], [{ voie: 'navigateur', email: '' }, 'reserve_jerome'],
      [{ voie: 'robot_lecture', email: JEROME }, 'voie_refusee'], [{ voie: 'routine', email: JEROME }, 'voie_refusee'], [{ voie: 'assistant_claude', email: JEROME }, 'voie_refusee'],
    ]) await assert.rejects(s.executer(appelant, d), (e) => e.code === code, JSON.stringify(appelant));
    for (const [appelant, code] of [
      [{ voie: 'assistant', email: JEROME, profil: 'complet' }, 'voie_refusee'], [{ voie: 'assistant_claude', email: 'editeur@client.test', profil: 'complet' }, 'reserve_jerome'],
      [{ voie: 'navigateur', email: JEROME, profil: 'complet' }, 'voie_refusee'], [{ voie: 'assistant_claude', email: JEROME, profil: 'aucun' }, 'profil_insuffisant'],
    ]) await assert.rejects(s.executerAssistant(appelant, d), (e) => e.code === code, JSON.stringify(appelant));
    assert.equal(m.ouvertures.n, 0, 'base jamais ouverte pour un refus');
    // L'assistant de la personne autorisée, en lecture : la fiche prévue.
    const r = await s.executerAssistant({ voie: 'assistant_claude', email: JEROME, profil: 'lecture' }, d);
    assert.equal(r.fiche_prevue.apres.prevue, true);
    rienEcrit(m);
  });
  test('C14 l\'outil de l\'assistant accepte detail (vrai seulement) ; lancer ne l\'accepte pas', () => {
    const essai = z.strictObject(essayer_relire_par_code_achat.schema);
    assert.equal(essai.safeParse({ factureIds: [F1], detail: true }).success, true);
    assert.equal(essai.safeParse({ factureIds: [F1], detail: false }).success, false);
    assert.equal(z.strictObject(lancer_relire_par_code_achat.schema).safeParse({ factureIds: [F1], attendu: 1, confirmation: 'OUI', detail: true }).success, false);
    assert.match(lire('functions/src/base/assistant-achats.js'), /essayerRelireParCode\(\{ email, voie, profil, factureIds, fournisseurId, toutLEspace, suite, detail \}\)/);
  });
  test('C14 le lanceur refuse --detail vers un dossier du dépôt, sans --ids d\'UNE facture, ou pour de bon', () => {
    const depot = '/tmp/depot';
    assert.equal(raisonRefusDetail({ dossier: undefined, racine: depot }), null, 'sans --detail : rien ne change');
    assert.equal(raisonRefusDetail({ dossier: '/tmp/ailleurs', racine: depot, ids: [F1] }), null);
    for (const dossier of [depot, `${depot}/sorties`, `${depot}/outils/../sorties`, `/tmp/x/../depot/y`]) assert.match(raisonRefusDetail({ dossier, racine: depot, ids: [F1] }), /jamais dans le dépôt/, dossier);
    assert.equal(raisonRefusDetail({ dossier: '/tmp/depot-voisin', racine: depot, ids: [F1] }), null, 'un dossier voisin au nom proche n\'est pas le dépôt');
    assert.match(raisonRefusDetail({ dossier: '/tmp/ailleurs', racine: depot, ids: [F1, F2] }), /UNE seule facture/);
    assert.match(raisonRefusDetail({ dossier: '/tmp/ailleurs', racine: depot, ids: null }), /UNE seule facture/);
    assert.match(raisonRefusDetail({ dossier: '/tmp/ailleurs', racine: depot, ids: [F1], pourDeBon: true }), /essai/);
    assert.match(raisonRefusDetail({ dossier: undefined, demande: true, racine: depot, ids: [F1] }), /Donne --detail/);
    const lanceur = lire('outils/base/relire-par-code-lot.mjs');
    assert.match(lanceur, /raisonRefusDetail\(\{[\s\S]{0,300}racine: RACINE/);
    assert.match(lanceur, /if \(refusDetail\) arret\(refusDetail\);/);
  });
});

describe('C15 : les cadres d\'une ligne gardée', () => {
  test('C15 avec une ligne gardée, les cadres d\'avant ne sont JAMAIS tous archivés d\'abord (la base n\'archive que ceux des lignes archivées : test SQL 141, C15)', () => {
    assert.equal(archiverTousLesCadres({ remplacer: true, gardees: [] }), true, 'toutes les lignes remplacées : comme B6b');
    assert.equal(archiverTousLesCadres({ remplacer: true }), true, 'sans 141 : comme B6b');
    assert.equal(archiverTousLesCadres({ remplacer: true, gardees: [{ ligne_id: 'ligne-2', position: 2, raison: 'correction' }] }), false, 'une ligne gardée');
    assert.equal(archiverTousLesCadres({ remplacer: false, gardees: [] }), false);
    assert.match(lire('functions/src/base/relecture-facture.js'), /noterReperesFacture\(cx, factureId, reperes, \{ remplacer: archiverTousLesCadres\(d\) \}\)/);
  });
});

describe('C16 : un refus de la base pendant l\'écriture devient « gardée »', () => {
  // « geste_sur_ligne » avec 141 dans la base : la fonction de 140 rejouée sans 141, ou un geste de toute la facture posé depuis la lecture (relecture Fable du 22/12, constat 2).
  for (const detailRefus of [...REFUS_BASE_GARDEE, 'geste_sur_ligne']) {
    test(`C16 ${detailRefus} : gardée, statut 200, transaction annulée, une fiche d'enquête « gardée »`, async () => {
      // Le texte du message est celui de la base (la position n'est que là).
      const message = detailRefus === 'ligne_touchee_introuvable' ? 'Relecture par le code : une ligne touchée par une personne ne se retrouve pas à coup sûr (jumelle, position 2) : aucune ligne n\'est remplacée' : 'refus de la base';
      const erreur = Object.assign(new Error(message), { code: 'P0001', detail: detailRefus, hint: detailRefus === 'ligne_touchee_introuvable' ? 'jumelle' : 'reponse_ligne' });
      const m = fauxMonde({ factures: { [F1]: f3() }, lu: { [F1]: relues() }, installee141: true, erreurRemplacer: erreur });
      const r = await service(m).executer({ voie: 'navigateur', email: JEROME }, { action: ACTION_RELIRE_CODE_LANCER, factures: [F1], attendu: 1 });
      assert.equal(r.ok, true, 'jamais une erreur');
      assert.equal(r.arret, 'fin');
      const f = r.factures[0];
      assert.deepEqual([f.resultat, f.raisons, f.signalements, f.ecrit, f.fiche], ['gardee', [detailRefus === 'ligne_touchee_introuvable' ? 'ligne_touchee_introuvable' : 'geste_sur_ligne'], ['a_reprendre_a_la_main'], false, true]);
      if (detailRefus === 'ligne_touchee_introuvable') assert.deepEqual([f.precision, f.position], ['jumelle', 2], 'la précision et la position, relue du message de la base');
      // La transaction de l'écriture (scan compris) est ANNULÉE, puis la fiche « gardée » est écrite seule dans une autre transaction.
      const sqls = m.requetes.map((q) => q.sql);
      const iScan = sqls.findIndex((x) => x.startsWith('insert into public.factures_scans'));
      const iAnnule = sqls.findIndex((x, i) => i > iScan && /^rollback/.test(x));
      const iFiche = sqls.findIndex((x) => x.includes("journaliser_modification('factures', "));
      assert.ok(iScan >= 0 && iAnnule > iScan && iFiche > iAnnule, 'scan, puis annulation, puis fiche');
      assert.equal(sqls.slice(iScan, iAnnule).some((x) => /^commit/.test(x)), false, 'rien n\'est validé avant l\'annulation');
      assert.equal(m.ecritures.fiches.length, 1);
      const fiche = m.ecritures.fiches[0];
      assert.deepEqual([fiche.apres.resultat, fiche.apres.refus_base, fiche.apres.scan_id], ['gardee', detailRefus, fiche.avant.scan_id]);
      assert.deepEqual(fiche.apres.lignes.map((l) => l.sort), ['inchangee', 'inchangee', 'inchangee']);
      if (detailRefus === 'ligne_touchee_introuvable') assert.deepEqual(fiche.apres.ligne_touchee_introuvable, { precision: 'jumelle', position: 2 });
      assert.equal(m.ecritures.relier.length, 0, 'rien à relier : rien n\'a changé');
    });
  }
  test('C16 sans 141 dans la base, « geste_sur_ligne » pendant l\'écriture reste « la facture a changé » (B6b, inchangé)', async () => {
    const erreur = Object.assign(new Error('refus de la base'), { code: 'P0001', detail: 'geste_sur_ligne' });
    const m = fauxMonde({ factures: { [F1]: f3({ touchees: {} }) }, lu: { [F1]: relues() }, erreurRemplacer: erreur });
    const r = await service(m).executer({ voie: 'navigateur', email: JEROME }, { action: ACTION_RELIRE_CODE_LANCER, factures: [F1], attendu: 1 });
    assert.deepEqual(r.factures[0], { factureId: F1, refus: 'facture_changee' });
    assert.equal(m.ecritures.fiches.length, 0);
  });
  test('C16 la base ne garde pas les lignes prévues par le serveur : tout est annulé (« la facture a changé »), jamais une fiche fausse', async () => {
    // Le monde garde la ligne 3 en plus (un geste posé entre la lecture et l'écriture) : la base rend deux lignes gardées, le serveur en attendait une.
    const f = f3();
    const m = fauxMonde({ factures: { [F1]: f }, lu: { [F1]: () => { f.touchees = { 2: 'reponse_ligne', 3: 'correction' }; return relues(); } }, installee141: true });
    const r = await service(m).executer({ voie: 'navigateur', email: JEROME }, { action: ACTION_RELIRE_CODE_LANCER, factures: [F1], attendu: 1 });
    assert.deepEqual(r.factures[0], { factureId: F1, refus: 'facture_changee' });
    assert.equal(m.ecritures.fiches.length, 0);
  });
});
