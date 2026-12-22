// PR 12c-2 (19/12/2026) : la logique PURE du cadre jaune de la page Examiner (js/modules/achatsfactures/reperes-facture.js) et la lecture des repères avec la page (plan de lectures, données).
// Critères : 12c.4 (une lecture de plus, indépendante du nombre de repères), 12c.5 (cadre d'une ligne, jamais celui d'une autre), 12c.6 (bon : BL puis chantier), 12c.7 (repli : bulles), 12c.8 (ligne ajoutée à la main),
// 12c.12 (table absente : liste vide, sans erreur), 12c.17 (facture décidée). Données INVENTÉES ; dépôt public.
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { reperesLus, indexerReperes, rangeeReperable, cadresDeLigne, cadresDeBon, ligneDuBon, statutReperes, bulleReperes, etiquetteLigne, etiquetteBon, phraseReperes, TEXTES_REPERES } from '../js/modules/achatsfactures/reperes-facture.js';
import { etapeSuivante, jouerPlan } from '../js/modules/achatsfactures/lectures-page.js';
import { creerDonneesExaminer } from '../js/modules/achatsfactures/donnees-examiner.js';
import { TABLE_REPERES, COLONNES_REPERES } from '../js/modules/achatsfactures/logique.js';
import { LECTURES_NAVIGATEUR, LECTURES_ASSISTANT } from '../functions/src/base/porte-base.js';

const brut = (o = {}) => ({ ligne_id: 'l1', nature: 'ligne', page: 1, x: '0.100000', y: '0.200000', largeur: '0.600000', hauteur: '0.040000', ...o });

describe('12c.5 les repères lus sont mis en forme, jamais devinés', () => {
  test('les nombres de la base (texte) deviennent des nombres ; l\'ordre des clés est celui du lecteur commun', () => {
    assert.deepEqual(reperesLus([brut()]), [{ ligne_id: 'l1', nature: 'ligne', page: 1, x: 0.1, y: 0.2, l: 0.6, h: 0.04 }]);
  });
  test('un repère mal formé est écarté : nature inconnue, page absente, nombre illisible, cadre hors de la page', () => {
    const mauvais = [brut({ nature: 'total' }), brut({ page: 0 }), brut({ page: null }), brut({ x: null }), brut({ x: 'abc' }), brut({ largeur: '0' }), brut({ x: '0.7', largeur: '0.6' }), brut({ ligne_id: null })];
    assert.deepEqual(reperesLus(mauvais), []);
    assert.deepEqual(reperesLus(null), []);
    assert.deepEqual(reperesLus([brut(), brut({ page: 2, ligne_id: 'l2' })]).length, 2);
  });
  test('le cadre d\'une ligne est celui de CETTE ligne, jamais d\'une autre ; une ligne inconnue ou une lecture manquante : aucun cadre', () => {
    const index = indexerReperes(reperesLus([brut(), brut({ ligne_id: 'l2', y: '0.5' })]));
    assert.equal(cadresDeLigne(index, 'l2')[0].y, 0.5);
    assert.equal(cadresDeLigne(index, 'l1')[0].y, 0.2);
    assert.deepEqual(cadresDeLigne(index, 'l9'), []);
    assert.deepEqual(cadresDeLigne(null, 'l1'), []);
    assert.deepEqual(cadresDeLigne(index, null), []);
    assert.equal(cadresDeLigne(index, 'l1')[0].libelle, TEXTES_REPERES.libelles.ligne);
    assert.deepEqual(Object.keys(cadresDeLigne(index, 'l1')[0]).sort(), ['h', 'l', 'libelle', 'page', 'role', 'x', 'y']);
  });
  test('deux repères pour le même élément : aucun cadre (ambigu), les autres éléments gardent le leur', () => {
    const index = indexerReperes(reperesLus([brut(), brut({ y: '0.6' }), brut({ nature: 'bl', page: 2 })]));
    assert.deepEqual(cadresDeLigne(index, 'l1'), []);
    assert.equal(cadresDeBon(index, 'l1').length, 1);
  });
});

describe('12c.6 le titre d\'un bon pose le numéro de BL puis le chantier, jamais plus d\'un cadre par nature', () => {
  const index = indexerReperes(reperesLus([brut({ ligne_id: 'l2' }), brut({ ligne_id: 'l2', nature: 'bl', page: 2, y: '0.1' }), brut({ ligne_id: 'l2', nature: 'chantier', page: 2, y: '0.14' })]));
  test('BL puis chantier, rattachés à la première ligne du bon ; sans chantier : le BL seul ; sans rien : aucun', () => {
    const c = cadresDeBon(index, 'l2');
    assert.deepEqual(c.map((x) => x.role), ['bl', 'chantier']);
    assert.deepEqual(c.map((x) => x.libelle), ['Numéro de BL', 'Chantier']);
    assert.equal(cadresDeBon(indexerReperes(reperesLus([brut({ ligne_id: 'l2', nature: 'bl' })])), 'l2').length, 1);
    assert.deepEqual(cadresDeBon(index, 'l1'), []);
    assert.deepEqual(cadresDeBon(null, 'l2'), []);
  });
  test('la ligne qui ouvre un bon est la ligne LUE de cette position (jamais une ligne ajoutée à la main)', () => {
    const lignes = [{ id: 'a', position: 1 }, { id: 'main', position: 2, ajoutee_a_la_main: true }, { id: 'b', position: 2 }];
    assert.equal(ligneDuBon(lignes, { premiere_ligne: 2 }).id, 'b');
    assert.equal(ligneDuBon(lignes, { premiere_ligne: 7 }), null);
    assert.equal(ligneDuBon(null, { premiere_ligne: 1 }), null);
  });
});

describe('12c.7 et 12c.8 quand il n\'y a pas de cadre : un ⓘ seul, jamais une ligne qui disparaît', () => {
  test('statuts et bulles : trouvé (aucune bulle), introuvable, scanné', () => {
    assert.equal(statutReperes([{}], null), 'trouve');
    assert.equal(statutReperes([], {}), 'introuvable');
    assert.equal(statutReperes([], undefined), 'introuvable');
    assert.equal(statutReperes([], { format: 'pdf_scanne' }), 'scan');
    assert.equal(statutReperes([{}], { format: 'pdf_scanne' }), 'trouve');
    assert.equal(bulleReperes('trouve'), null);
    assert.equal(bulleReperes('introuvable'), 'Repère non trouvé : l\'élément est lu mais je ne sais pas où il est écrit sur la page.');
    assert.match(bulleReperes('scan'), /^Document scanné : l'élément ne peut pas être entouré\./);
  });
  test('la phrase sous le tableau : « Ligne 3 : cadre posé sur la facture. » ou « Ligne 3 » seul (le ⓘ est ajouté par l\'écran)', () => {
    assert.equal(phraseReperes(etiquetteLigne({ position: 3 }), 'trouve'), 'Ligne 3 : cadre posé sur la facture.');
    assert.equal(phraseReperes(etiquetteLigne({ position: 3 }), 'introuvable'), 'Ligne 3');
    assert.equal(etiquetteBon({ numero: 'B-1' }), 'BL n° B-1');
    assert.equal(etiquetteBon({ numero: 'R-1', type: 'AV' }), 'Retour n° R-1');
    assert.equal(etiquetteBon({ numero: '05/08 - LIEU EXEMPLE', type: 'LIV', date: '2026-08-05' }), 'Livraison du 05/08', 'livraison sans numéro imprimé : jamais le numéro fabriqué');
    assert.equal(etiquetteBon({ numero: '05/08 - LIEU EXEMPLE', type: 'LIV', date: null }), 'Livraison');
  });
  test('seule une rangée LUE, reconnue, dont les lignes enregistrées sont celles qui ont été lues, est cliquable', () => {
    assert.equal(rangeeReperable({ id: 'l1' }, true), true);
    assert.equal(rangeeReperable({ id: 'l1', ajoutee_a_la_main: true }, true), false);   // 12c.8
    assert.equal(rangeeReperable({ id: 'l1', ligne_vide: true }, true), false);
    assert.equal(rangeeReperable({ id: 'l1' }, false), false);   // lignes différentes de celles lues
    assert.equal(rangeeReperable({}, true), false);
    assert.equal(rangeeReperable(null, true), false);
  });
});

describe('12c.4 et 12c.12 les repères sont lus AVEC la page : une lecture de plus, quel que soit leur nombre', () => {
  const unFaux = (tables) => ({
    appels: [],
    async lire(table, o) {
      this.appels.push([table, o]);
      if (!tables[table]) throw Object.assign(new Error('relation inconnue'), { statut: 404, codeServeur: 'relation_inconnue' });
      return { lignes: tables[table], tronque: false, message: '' };
    },
  });
  test('le plan de lectures ajoute UNE lecture « reperes » (table, colonnes, repères actifs de la facture), et une seule pour 5 ou 500 repères', () => {
    const plan = (etat) => etapeSuivante('f1', etat);
    const premier = plan(new Map());
    const R = new Map([['facture', { lignes: [{ id: 'f1', statut: 'a_valider', fournisseur: 'Fournisseur 1', extraction: {} }] }], ['etat', { lignes: [] }]]);
    const tour2 = plan(R).filter((d) => d.nom === 'reperes');
    assert.equal(premier.filter((d) => d.nom === 'reperes').length, 0);
    assert.equal(tour2.length, 1);
    assert.equal(tour2[0].table, TABLE_REPERES);
    assert.deepEqual(tour2[0].colonnes, COLONNES_REPERES);
    assert.deepEqual(tour2[0].filtres, [['facture_id', 'eq', 'f1'], ['archive_le', 'is', null]]);
  });
  test('la table des repères est lue par l\'écran seulement : dans LECTURES_NAVIGATEUR, jamais dans la liste de l\'assistant', () => {
    assert.ok(LECTURES_NAVIGATEUR.includes('factures_reperes'));
    assert.ok(!LECTURES_ASSISTANT.includes('factures_reperes'));
  });
  test('lireReperes : une seule requête, les repères mis en forme ; table absente, refus, panne ou base Supabase : null, sans lever', async () => {
    const tables = { factures_reperes: [brut(), brut({ ligne_id: 'l2' }), brut({ ligne_id: 'l3', nature: 'bl' })] };
    const client = unFaux(tables);
    const dn = creerDonneesExaminer({ client, actions: {} });
    const l = await dn.lireReperes('f1');
    assert.equal(l.length, 3);
    assert.equal(client.appels.length, 1);
    assert.equal(client.appels[0][0], 'factures_reperes');
    const manquante = creerDonneesExaminer({ client: unFaux({}), actions: {} });
    assert.equal(await manquante.lireReperes('f1'), null);
    const panne = creerDonneesExaminer({ client: { lire: async () => { throw new Error('panne'); } }, actions: {} });
    assert.equal(await panne.lireReperes('f1'), null);
  });
  test('table absente dans le plan : la lecture est omise, la page continue (aucune erreur)', async () => {
    const tables = { factures: [{ id: 'f1', statut: 'a_valider', fournisseur: 'Fournisseur 1', extraction: {} }] };
    const client = { async lire(t, o) { if (!tables[t]) throw Object.assign(new Error('x'), { statut: 404 }); return { lignes: tables[t].filter((x) => (o.filtres ?? []).every(([c, op, v]) => op !== 'eq' || String(x[c]) === String(v))), tronque: false }; } };
    const j = await jouerPlan(client, 'f1');
    assert.equal(j.facture, 'ok');
    assert.ok(j.lectures.every((l) => l.table !== 'factures_reperes'));
  });
});
