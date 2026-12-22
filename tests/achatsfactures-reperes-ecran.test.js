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
  test('la phrase sous le tableau : « Ligne 3 : cadre posé sur la facture. » ou « Ligne 3 : » (l\'écran ajoute « – ⓘ »)', () => {
    assert.equal(phraseReperes(etiquetteLigne({ position: 3 }), 'trouve'), 'Ligne 3 : cadre posé sur la facture.');
    assert.equal(phraseReperes(etiquetteLigne({ position: 3 }), 'introuvable'), 'Ligne 3 :');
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

// ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------
// C7 (22/12/2026) : lignes cliquables et cadrées sur les factures SANS empreinte `lignes_lues` (anciennes factures, factures sans bons ni prix imprimés). Règle : le cadre d'une ligne n'est montré
// que si son repère pointe l'identifiant même de cette ligne lue ; si un seul repère de la facture pointe un identifiant inconnu, aucun cadre de la facture n'est montré. Données INVENTÉES.
import { etatReperes, rangeesCliquables, cadresDeLignesPermis, cadresAPoser, cadreDuNumero, ETATS_REPERES } from '../js/modules/achatsfactures/reperes-facture.js';
import { lectureQuiColle, bonsDe } from '../js/modules/achatsfactures/lignes-facture.js';

const c7Lignes = () => [
  { id: 'a1', position: 1, designation: 'Ciment gris 35 kg', montant_ht: '100.00', valeur_lue_montant_ht: '100.00' },
  { id: 'a2', position: 2, designation: 'Sable 0/4', montant_ht: '50.00', valeur_lue_montant_ht: '50.00' },
  { id: 'a3', position: 3, designation: 'Gravier 6/10', montant_ht: '25.00', valeur_lue_montant_ht: '25.00' },
];
const c7Repere = (ligne_id, o = {}) => brut({ ligne_id, y: String(0.1 * Number(ligne_id.slice(1))), ...o });
const c7Index = (reps, lignes = c7Lignes()) => indexerReperes(reperesLus(reps), lignes);
const c7Etat = (extraction, lignes, index) => etatReperes(extraction, lignes, index, lectureQuiColle(extraction, lignes) !== null);
// Copie FIGÉE de la règle d'avant C7 (une rangée n'était cliquable que si l'empreinte collait). Ne pas modifier.
const cliquableAvantC7 = (l, extraction, toutes) => Boolean(lectureQuiColle(extraction, toutes) && l && l.id && !l.ajoutee_a_la_main && !l.ligne_vide);
const cliquableC7 = (l, extraction, toutes, index) => rangeeReperable(l, rangeesCliquables(c7Etat(extraction, toutes, index)));
const cadresC7 = (extraction, toutes, index, ligneId) => (cadresDeLignesPermis(c7Etat(extraction, toutes, index)) ? cadresDeLigne(index, ligneId) : []);

describe('C7 lignes cliquables sur les factures sans empreinte lignes_lues', () => {
  test('C7-1 sans lignes_lues, un repère par ligne lue, identifiants concordants : chaque rangée lue est cliquable et reçoit le cadre de CETTE ligne', () => {
    const lignes = c7Lignes();
    const index = c7Index([c7Repere('a1'), c7Repere('a2'), c7Repere('a3')]);
    assert.equal(c7Etat({}, lignes, index), 'sans_empreinte_prouve');
    for (const l of lignes) {
      assert.equal(cliquableC7(l, {}, lignes, index), true);
      const [c] = cadresC7({}, lignes, index, l.id);
      assert.deepEqual({ page: c.page, x: c.x, y: c.y, l: c.l, h: c.h }, { page: 1, x: 0.1, y: Math.round(0.1 * l.position * 10000) / 10000, l: 0.6, h: 0.04 });
    }
    assert.equal(phraseReperes('Ligne 2', statutReperes(cadresC7({}, lignes, index, 'a2'), {}, 'sans_empreinte_prouve')), 'Ligne 2 : cadre posé sur la facture.');
    // extraction absente (null) : même état (pas d'empreinte)
    assert.equal(c7Etat(null, lignes, index), 'sans_empreinte_prouve');
  });
  test('C7-1 une ligne lue sans repère (les autres prouvés) : cliquable, sans cadre, bulle « Repère non trouvé » inchangée', () => {
    const lignes = c7Lignes();
    const index = c7Index([c7Repere('a1'), c7Repere('a3')]);
    assert.equal(c7Etat({}, lignes, index), 'sans_empreinte_prouve');
    assert.equal(cliquableC7(lignes[1], {}, lignes, index), true);
    const statut = statutReperes(cadresC7({}, lignes, index, 'a2'), {}, 'sans_empreinte_prouve');
    assert.equal(statut, 'introuvable');
    assert.equal(bulleReperes(statut), TEXTES_REPERES.introuvable);
    assert.equal(phraseReperes('Ligne 2', statut), 'Ligne 2 :');
  });
  test('C7-2 une ligne ajoutée à la main et une ligne vide ne sont jamais cliquables (12c.8 conservé)', () => {
    const lignes = [...c7Lignes(), { id: 'm1', position: null, designation: 'Ajout', ajoutee_a_la_main: true }, { id: 'v1', position: 4, designation: '', ligne_vide: true }];
    const index = c7Index([c7Repere('a1'), c7Repere('a2'), c7Repere('a3')], lignes);
    assert.equal(c7Etat({}, lignes, index), 'sans_empreinte_prouve');
    assert.equal(cliquableC7(lignes[3], {}, lignes, index), false);
    assert.equal(cliquableC7(lignes[4], {}, lignes, index), false);
  });
  test('C7-3 un repère pointe un identifiant absent des lignes lues affichées (incoherent) : aucun cadre de ligne, ni sur cette ligne ni sur les autres ; bulle « Cadre non disponible » ; le numéro reste', () => {
    const lignes = c7Lignes();
    const index = c7Index([c7Repere('a1'), c7Repere('a2'), c7Repere('a9')]);
    assert.equal(c7Etat({}, lignes, index), 'incoherent');
    for (const l of lignes) {
      assert.equal(cliquableC7(l, {}, lignes, index), true);
      assert.deepEqual(cadresC7({}, lignes, index, l.id), []);
      const statut = statutReperes(cadresC7({}, lignes, index, l.id), {}, 'incoherent');
      assert.equal(statut, 'non_disponible');
      assert.equal(bulleReperes(statut), 'Cadre non disponible : les lignes de cette facture ne sont plus celles qui ont été lues.');
      assert.equal(phraseReperes('Ligne 1', statut), 'Ligne 1 :');
    }
    // le cadre du NUMÉRO de la facture reste posé par défaut, comme avant C7 (aucune fonctionnalité perdue)
    const avecNumero = c7Index([c7Repere('a1'), c7Repere('a9'), brut({ ligne_id: 'a1', nature: 'facture', y: '0.02' })]);
    assert.equal(c7Etat({}, lignes, avecNumero), 'incoherent');
    assert.deepEqual(cadresAPoser(avecNumero, [], false, true).liste.map((c) => c.role), ['facture']);
    // un repère pointant une ligne AJOUTÉE À LA MAIN (pas une ligne lue) : incoherent
    const avecAjout = [...c7Lignes(), { id: 'm1', ajoutee_a_la_main: true, position: null }];
    assert.equal(c7Etat({}, avecAjout, c7Index([c7Repere('a1'), brut({ ligne_id: 'm1' })], avecAjout)), 'incoherent');
    // une ligne VIDÉE par une personne garde son identifiant et son repère : connue, la facture reste prouvée ; la ligne vidée reste non cliquable
    const avecVide = [...c7Lignes(), { id: 'v1', ligne_vide: true, position: 4 }];
    const indexVide = c7Index([c7Repere('a1'), brut({ ligne_id: 'v1' })], avecVide);
    assert.equal(c7Etat({}, avecVide, indexVide), 'sans_empreinte_prouve');
    assert.equal(cliquableC7(avecVide[3], {}, avecVide, indexVide), false);
    // un identifiant VRAIMENT absent, même à côté d'une ligne vidée : incoherent
    assert.equal(c7Etat({}, avecVide, c7Index([c7Repere('a1'), brut({ ligne_id: 'v1' }), brut({ ligne_id: 'x7' })], avecVide)), 'incoherent');
    // un repère de BON ou de CHANTIER qui pointe une ligne inconnue suffit aussi
    assert.equal(c7Etat({}, lignes, c7Index([c7Repere('a1'), brut({ ligne_id: 'a8', nature: 'bl' })])), 'incoherent');
  });
  test('C7-4 lignes_lues présent et qui colle : aucun changement (mêmes rangées cliquables, mêmes cadres, bons et prix imprimés)', () => {
    const lignes = c7Lignes();
    const extraction = { lignes_lues: [100, 50, 25], bons: [{ numero: 'BL-1', premiere_ligne: 1, derniere_ligne: 3 }], prix_catalogue: { 1: 120 } };
    for (const reps of [[c7Repere('a1'), c7Repere('a2'), c7Repere('a3')], [c7Repere('a1')], [], [c7Repere('a1'), c7Repere('a9')]]) {
      const index = c7Index(reps);
      assert.equal(c7Etat(extraction, lignes, index), 'colle');
      for (const l of lignes) {
        assert.equal(cliquableC7(l, extraction, lignes, index), cliquableAvantC7(l, extraction, lignes));
        assert.deepEqual(cadresC7(extraction, lignes, index, l.id), cadresDeLigne(index, l.id));
      }
    }
    assert.equal(bonsDe(lectureQuiColle(extraction, lignes), 3).length, 1);
    assert.equal(statutReperes([], {}, 'colle'), 'introuvable');
  });
  test('C7-5 lignes_lues présent mais qui ne colle plus (lecture_changee) : jamais un cadre ; au clic « Ligne n : – ⓘ » « Cadre non disponible »', () => {
    const lignes = c7Lignes();
    const index = c7Index([c7Repere('a1'), c7Repere('a2'), c7Repere('a3')]);
    for (const extraction of [{ lignes_lues: [100, 50] }, { lignes_lues: [100, 50, 99] }, { lignes_lues: 'abîmé' }]) {
      assert.equal(c7Etat(extraction, lignes, index), 'lecture_changee');
      for (const l of lignes) {
        assert.equal(cliquableAvantC7(l, extraction, lignes), false);   // avant : non cliquable, silencieux
        assert.equal(cliquableC7(l, extraction, lignes, index), true);
        assert.deepEqual(cadresC7(extraction, lignes, index, l.id), []);
        assert.equal(bulleReperes(statutReperes([], extraction, 'lecture_changee')), TEXTES_REPERES.nonDisponible);
      }
    }
  });
  test('C7-6 aucun repère actif « ligne » (cas vide) : rangées lues cliquables, « pas encore de cadres » (CAD ; non cliquables avant) ; ligne ajoutée à la main ou vidée : jamais', () => {
    const lignes = c7Lignes();
    for (const index of [c7Index([]), new Map(), c7Index([brut({ ligne_id: 'a1', nature: 'bl' })])]) {
      for (const extraction of [{}, { lignes_lues: [1, 2] }]) {
        assert.equal(c7Etat(extraction, lignes, index), 'aucun_repere');
        for (const l of lignes) assert.equal(cliquableC7(l, extraction, lignes, index), !l.ajoutee_a_la_main && !l.ligne_vide);
        assert.equal(bulleReperes(statutReperes([], extraction, 'aucun_repere')), TEXTES_REPERES.sansCadres);
      }
    }
  });
  test('C7-7 les bons et les prix imprimés restent derrière lectureQuiColle : rien de neuf sur une facture sans empreinte', () => {
    const lignes = c7Lignes();
    const extraction = { bons: [{ numero: 'BL-1', premiere_ligne: 1, derniere_ligne: 3 }], prix_catalogue: { 1: 120 } };   // sans lignes_lues
    const index = c7Index([c7Repere('a1'), c7Repere('a2'), c7Repere('a3'), brut({ ligne_id: 'a1', nature: 'bl', y: '0.05' })]);
    assert.equal(c7Etat(extraction, lignes, index), 'sans_empreinte_prouve');
    assert.equal(lectureQuiColle(extraction, lignes), null);
    assert.deepEqual(bonsDe(lectureQuiColle(extraction, lignes), 3), []);   // avant comme après : aucun bon, aucun prix imprimé
  });
  test('C7-8 une éco-contribution reste sans cadre ; deux repères de même nature pour la même ligne : aucun des deux', () => {
    const lignes = [...c7Lignes(), { id: 'e1', position: 4, designation: 'Eco-contribution DEEE', montant_ht: '1.00' }];
    const index = c7Index([c7Repere('a1'), c7Repere('a2'), c7Repere('a3'), brut({ ligne_id: 'e1', y: '0.6' })], lignes);
    assert.equal(c7Etat({}, lignes, index), 'sans_empreinte_prouve');
    assert.deepEqual(cadresC7({}, lignes, index, 'e1'), []);
    const ambigu = c7Index([c7Repere('a1'), c7Repere('a2'), brut({ ligne_id: 'a2', y: '0.7' }), c7Repere('a3')]);
    assert.equal(c7Etat({}, c7Lignes(), ambigu), 'sans_empreinte_prouve');
    assert.deepEqual(cadresC7({}, c7Lignes(), ambigu, 'a2'), []);
    assert.equal(cadresC7({}, c7Lignes(), ambigu, 'a1').length, 1);
  });
  test('C7-9 une seule fonction d\'état : tableau « Les lignes » et étapes (examiner.js) passent par etatReperes / rangeesCliquables', async () => {
    const { readFile } = await import('node:fs/promises');
    const src = await readFile(new URL('../js/modules/achatsfactures/examiner.js', import.meta.url), 'utf8');
    assert.match(src, /choixLigne: \(l\) => \(l\?\.id && rangeeReperable\(l, rangeesCliquables\(etatDesReperes\(\)\)\)/);
    assert.match(src, /const cliquables = rangeesCliquables\(etatDesReperes\(\)\);/);
    assert.doesNotMatch(src, /rangeeReperable\(l, lu !== null\)/);
    assert.doesNotMatch(src, /rangeeReperable\(l, lectureQuiColle/);
    const etape = await readFile(new URL('../js/modules/achatsfactures/affectation-etape.js', import.meta.url), 'utf8');
    assert.doesNotMatch(etape, /rangeeReperable/);   // l'étape passe par repere().choixLigne, jamais par sa propre règle
  });
  test('C7-10 lecture des repères en échec (index nul) : aucun_repere, rangées lues cliquables, « Les cadres n\'ont pas pu être chargés » (CAD ; non cliquables avant), sans erreur', () => {
    const lignes = c7Lignes();
    assert.equal(c7Etat({}, lignes, null), 'aucun_repere');
    assert.equal(c7Etat({}, lignes, indexerReperes(null, lignes)), 'aucun_repere');
    for (const l of lignes) assert.equal(cliquableC7(l, {}, lignes, null), !l.ajoutee_a_la_main && !l.ligne_vide);
    assert.equal(bulleReperes(statutReperes([], {}, 'aucun_repere', { nonCharges: true })), TEXTES_REPERES.nonCharges);
  });
  test('C7-11 le cadre du numéro de la facture n\'est pas un repère de ligne : seul, aucun_repere pour les lignes, cadre du numéro montré comme avant', () => {
    const lignes = c7Lignes();
    const index = c7Index([brut({ ligne_id: 'a1', nature: 'facture', y: '0.02' })]);
    assert.equal(c7Etat({}, lignes, index), 'aucun_repere');
    assert.equal(cadresAPoser(index, [], false, true).liste.length, 1);
    assert.equal(cadreDuNumero(index)[0].role, 'facture');
    // rangé sous une ligne qui n'existe plus : il ne rend PAS la facture incohérente (hors de la règle d'identifiants)
    const ailleurs = c7Index([c7Repere('a1'), brut({ ligne_id: 'zz', nature: 'facture', y: '0.02' })]);
    assert.equal(c7Etat({}, lignes, ailleurs), 'sans_empreinte_prouve');
  });
  test('C7-12 la fonction d\'état est pure et ne lève jamais', () => {
    const bizarres = [undefined, null, 0, 'x', [], {}, new Map(), new Map([[1, null]]), new Map([[{}, { ligne: {} }]])];
    for (const a of bizarres) for (const b of bizarres) for (const c of bizarres) {
      const e = etatReperes(a, b, c, false);
      assert.ok(ETATS_REPERES.includes(e), String(e));
    }
    const lignes = [{ id: 7, position: 1 }, { id: null }, null, 'x'];
    const index = new Map([[7, { ligne: { page: 1, x: 0.1, y: 0.1, l: 0.1, h: 0.1, nature: 'ligne' } }]]);
    assert.equal(etatReperes({}, lignes, index, false), 'sans_empreinte_prouve');   // identifiant non texte : comparé en texte
    const gele = Object.freeze(c7Lignes().map((l) => Object.freeze(l)));
    assert.doesNotThrow(() => etatReperes(Object.freeze({}), gele, c7Index([c7Repere('a1')]), false));
  });
});
