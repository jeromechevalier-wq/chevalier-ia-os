// Relire PAR LE CODE toute facture (brief B6b, migration 140) : la MÉCANIQUE côté serveur (relecture-facture.js, version-regles-lecture.js, relecture-code-lot.js).
// Critères R3 bis, R4b (4), R10 à R14, R16, R17, R18 (partie JS) et R20. Lignes anonymes (« L1 », quantité 1, prix 100) ; la lecture du PDF est DONNÉE (fonction injectée) :
// aucun test ne dit qu'une facture « est bien lue » (la qualité se juge sur de vraies factures, hors dépôt).
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import os from 'node:os';
import path from 'node:path';
import fs from 'node:fs';
import { z } from 'zod';
import {
  completerCode, completerRemplacementCode, RELEVES_140, RELEVES_PAR_POSITION, ligneComparable, deciderRelecture, relireParCode, relireFacture, RESULTATS_CODE, RAISONS_CODE, SIGNALEMENTS_CODE, QUOI_FICHE,
} from '../functions/src/base/relecture-facture.js';
import { valeursRetirees } from '../functions/src/base/relecture-facture.js';
import { texteRapportCode, relireLotParCode } from '../functions/src/base/relecture-code-lot.js';
import { empreinteRegles, versionRegles, VERSION_INCONNUE } from '../functions/src/base/version-regles-lecture.js';
import { creerServiceRelectureCode, ACTION_RELIRE_CODE_ESSAYER, ACTION_RELIRE_CODE_LANCER, ACTION_RELIRE_CODE_LIRE, PREFIXE_RELIRE_CODE } from '../functions/src/base/relecture-code-lot.js';
import { creerAccesBase } from '../functions/src/base/porte-base.js';
import { essayer_relire_par_code_achat, lancer_relire_par_code_achat, lire_relectures_par_code_achat, OUTILS_ACHATS } from '../functions/src/mcp/outils/achats.js';
import { CONFIG, JEROME, F1, F2, SCAN, SCAN_NEUF, ligne, facture, lecture, fauxMonde, scanAffiche } from './faux-relecture-code.js';

const racine = fileURLToPath(new URL('..', import.meta.url));
const lire = (f) => readFileSync(path.join(racine, f), 'utf8');
const ROBOT = { voie: 'robot_lecture', utilisateur: 'robot:lecture' };
const ROUTINE = { voie: 'routine', utilisateur: 'robot:routine' };
const VERSION = 'abcdef012345';

/** Relit F1 dans un monde donné ; rend { r, monde }. */
async function relire(f, lu, { ecrire = true, version = VERSION, parOu = 'ecran', options = {} } = {}) {
  const m = fauxMonde({ factures: { [F1]: f }, lu: { [F1]: lu }, ...options });
  const acces = creerAccesBase({ ouvrirConnexion: m.ouvrirConnexion });
  const r = await relireParCode({ lireFacture: m.lireFacture, acces, robot: ROBOT, routine: ROUTINE, config: CONFIG, factureId: F1, qui: JEROME, parOu, stockage: m.stockage,
    espace: null, versionRegles: version, ecrire, maintenant: () => Date.parse('2026-12-22T10:00:00Z') });
  return { r, m };
}
const sansNegociation = (o) => assert.doesNotMatch(JSON.stringify(o), /n[ée]goci|contest|hausse/i, 'aucun mot sur une négociation');

describe('R3 bis : les relevés gardés par la relecture', () => {
  test('R3 bis completer et completerRemplacement gardent les dix relevés (dont totaux_imprimes, prix_nets_imprimes et mentions_imprimees) ; un contact seul suffit', () => {
    assert.deepEqual([...RELEVES_140].sort(), ['bons', 'contact_fournisseur', 'eco_unitaires', 'frais_imprimes', 'lignes_lues', 'mentions_imprimees', 'prix_catalogue', 'prix_nets_imprimes', 'remises_par_unite', 'totaux_imprimes']);
    const neuve = Object.fromEntries(RELEVES_140.map((c) => [c, { lu: c }]));
    const ajout = completerCode({}, neuve, { le: 'L', scan: 'S' });
    for (const c of RELEVES_140) assert.deepEqual(ajout[c], { lu: c }, c);
    const remp = completerRemplacementCode(neuve, { le: 'L', scan: 'S' });
    for (const c of RELEVES_140) assert.deepEqual(remp[c], { lu: c }, c);
    // Un contact seul (aujourd'hui perdu en silence) : complété.
    const contact = completerCode({ lignes_lues: [100] }, { lignes_lues: [100], contact_fournisseur: { courriel: 'x@exemple.test' } }, { le: 'L', scan: 'S' });
    assert.deepEqual(Object.keys(contact).sort(), ['contact_fournisseur', 'relecture']);
    // Les totaux imprimés seuls, et les prix nets imprimés seuls : complétés aussi.
    assert.ok(completerCode({}, { totaux_imprimes: { ht: 100 } }, {}).totaux_imprimes);
    assert.ok(completerCode({}, { prix_nets_imprimes: { 1: 100 } }, {}).prix_nets_imprimes);
    // Rien de neuf : null ; lignes remplacées : un relevé par position absent vaut null (aucun ancien ne survit à la mauvaise place).
    assert.equal(completerCode({ bons: [1] }, { bons: [1] }, {}), null);
    assert.equal(completerRemplacementCode({ lignes_lues: [1] }, {}).prix_nets_imprimes, null);
  });
  test('R3 bis lignes remplacées : aucun relevé d\'avant ne reste (tout est par position sauf le contact du fournisseur)', () => {
    assert.deepEqual([...RELEVES_PAR_POSITION].sort(), RELEVES_140.filter((c) => c !== 'contact_fournisseur').sort());
    // La lecture du jour n'apporte que les lignes : chaque relevé par position vaut null (il écrase l'ancien dans l'analyse copiée), le contact n'est pas touché.
    const remp = completerRemplacementCode({ lignes_lues: [100] }, { le: 'L', scan: 'S' });
    for (const c of RELEVES_PAR_POSITION.filter((x) => x !== 'lignes_lues')) assert.ok(Object.hasOwn(remp, c) && remp[c] === null, c);
    assert.ok(!Object.hasOwn(remp, 'contact_fournisseur'));
    const ancienne = { totaux_imprimes: { ht: 1 }, mentions_imprimees: ['m'], prix_nets_imprimes: [1], contact_fournisseur: { telephone: '0' } };
    const copiee = { ...ancienne, ...remp };
    for (const c of ['totaux_imprimes', 'mentions_imprimees', 'prix_nets_imprimes']) assert.equal(copiee[c], null, `${c} d'avant ne reste pas`);
    assert.deepEqual(copiee.contact_fournisseur, { telephone: '0' });
  });
  test('R3 ter la trace dit que les bons (et les lignes) viennent du code, et une relecture suivante ne le perd pas', () => {
    const bons = [{ numero: 'B1' }];
    const contact = { contact_fournisseur: { telephone: '0' } };
    const trace = (ancienne, nouvelle) => completerCode(ancienne, nouvelle, { le: 'L' }).relecture;
    assert.deepEqual(trace({ lecture: 'ia' }, { bons }), { le: 'L', bons_par_code: true });
    assert.deepEqual(trace({ lecture: 'ia', bons }, { ...contact }), { le: 'L' }, 'les bons de l\'IA restent ceux de l\'IA');
    assert.deepEqual(trace({ lecture: 'ia', bons }, { ...contact, bons: [] }), { le: 'L' });
    assert.deepEqual(trace({ relecture: { lignes_remplacees: { avant: 1, apres: 1 } } }, contact), { le: 'L', bons_par_code: true, lignes_par_code: true });
    assert.deepEqual(trace({ relecture: { bons_par_code: true, lignes_par_code: true } }, contact), { le: 'L', bons_par_code: true, lignes_par_code: true });
  });
  test('prix unitaire comparé finement : 1,234 et 1,23 ne sont pas « identiques »', () => {
    assert.notDeepEqual(ligneComparable(ligne(1, { prix: 1.234, montant: 1.23 })), ligneComparable(ligne(1, { prix: 1.23, montant: 1.23 })));
    assert.deepEqual(ligneComparable(ligne(1, { prix: 0.1 + 0.2, montant: 1 })), ligneComparable(ligne(1, { prix: 0.3, montant: 1 })));
  });

  test('R3 bis une lecture qui n\'apporte QUE contact_fournisseur rend « completee »', async () => {
    const { r, m } = await relire(facture(), lecture({ extraction: { contact_fournisseur: { courriel: 'x@exemple.test' } } }));
    assert.equal(r.resultat, 'completee');
    assert.deepEqual(Object.keys(m.ecritures.scans[0].ajout).sort(), ['contact_fournisseur', 'relecture']);
  });
});

describe('Les trois étages (décision pure)', () => {
  const etat = { statut: 'acceptee', cles_a_jour: true, type_corrige: false, geste: false, saisie_a_la_main: false, tresorerie_engagee: false };
  const affiche = scanAffiche();
  const doc = (o = {}) => ({ scan: lecture(o).scan, lignes: lecture(o).lignes });
  test('étage 1 : en-tête différent = gardée (numéro, totaux, date) ; besoin de l\'IA, fichier, clés', () => {
    assert.deepEqual(deciderRelecture({ etat, affiche, rangees: [ligne(1)], document: doc({ scan: { numero: 'N-2' } }), repere: {} }).raisons, ['numero_different']);
    assert.deepEqual(deciderRelecture({ etat, affiche, rangees: [ligne(1)], document: doc({ scan: { montant_tva: 19 } }), repere: {} }).raisons, ['totaux_differents']);
    assert.deepEqual(deciderRelecture({ etat, affiche, rangees: [ligne(1)], document: doc({ scan: { date_facture: '2026-01-03' } }), repere: {} }).raisons, ['totaux_differents']);
    assert.deepEqual(deciderRelecture({ etat: { ...etat, raison_lecture: 'besoin_ia' }, affiche, rangees: [], document: null, repere: {} }).raisons, ['besoin_ia']);
    assert.deepEqual(deciderRelecture({ etat: { ...etat, cles_a_jour: false }, affiche, rangees: [], document: doc(), repere: {} }).raisons, ['cles']);
  });
  test('étage 3 : lignes justes et différentes = remplacées, que les anciennes fassent le total ou non, qu\'il y en ait ou non ; pas justes = gardées', () => {
    const neuves = [ligne(1, { quantite: 2, prix: 50 })];
    assert.equal(deciderRelecture({ etat, affiche, rangees: [ligne(1)], document: doc({ lignes: neuves }), repere: {} }).resultat, 'lignes_remplacees');
    assert.equal(deciderRelecture({ etat, affiche, rangees: [], document: doc({ lignes: neuves }), repere: {} }).resultat, 'lignes_remplacees');
    assert.equal(deciderRelecture({ etat, affiche, rangees: [ligne(1, { prix: 90 })], document: doc({ lignes: neuves }), repere: {} }).resultat, 'lignes_remplacees');
    const pasJuste = deciderRelecture({ etat, affiche, rangees: [ligne(1)], document: doc({ lignes: [ligne(1, { prix: 90 })] }), repere: {} });
    assert.equal(pasJuste.remplacer, false);
    assert.ok(pasJuste.raisons.includes('lecture_pas_juste'));
    assert.equal(deciderRelecture({ etat, affiche, rangees: [ligne(1)], document: doc(), repere: {} }).resultat, 'identique');
  });
  test('étage 3 : un geste, une saisie à la main, une facture rejetée gardent les lignes ; positions différentes = rien d\'écrit', () => {
    const neuves = [ligne(1, { quantite: 2, prix: 50 })];
    const geste = deciderRelecture({ etat: { ...etat, geste: true }, affiche, rangees: [ligne(1)], document: doc({ lignes: neuves, extraction: { bons: [{ numero: 'B1' }] } }), repere: {} });
    assert.equal(geste.remplacer, false);
    assert.deepEqual([geste.resultat, geste.raisons, geste.signalements], ['completee', ['geste_sur_ligne'], ['a_reprendre_a_la_main']]);
    const rejetee = deciderRelecture({ etat: { ...etat, statut: 'refusee' }, affiche, rangees: [ligne(1)], document: doc({ lignes: neuves }), repere: {} });
    assert.equal(rejetee.remplacer, false);
    assert.ok(rejetee.raisons.includes('rejetee'));
    const positions = deciderRelecture({ etat: { ...etat, saisie_a_la_main: true }, affiche, rangees: [ligne(1)], document: doc({ lignes: [ligne(1, { prix: 50 }), ligne(2, { prix: 50 })] }), repere: {} });
    assert.equal(positions.resultat, 'gardee');
    assert.ok(positions.raisons.includes('positions_differentes'));
  });
  test('listes fermées : jamais « ligne_touchee_introuvable » rendu ici (réservé à B6c)', () => {
    assert.ok(RAISONS_CODE.includes('ligne_touchee_introuvable'));
    assert.deepEqual([...RESULTATS_CODE], ['identique', 'completee', 'lignes_remplacees', 'type_change', 'gardee']);
    assert.deepEqual([...SIGNALEMENTS_CODE], ['tresorerie_engagee', 'a_reprendre_a_la_main', 'liens_a_refaire']);
    assert.doesNotMatch(lire('functions/src/base/relecture-facture.js').split('export const RAISONS_CODE')[0], /'ligne_touchee_introuvable'/);
  });
});

describe('R4b (4) : le type et la Trésorerie', () => {
  test('R4b (4) gardé « tresorerie_engagee » quand le contrôle sous porte dit qu\'un paiement est engagé ; contrôle lu sous la porte', async () => {
    const { r, m } = await relire(facture({ statut: 'acceptee', tresorerie: true }), lecture({ scan: { type_document: 'avoir' } }));
    assert.equal(r.resultat, 'gardee');
    assert.deepEqual(r.raisons, ['tresorerie_engagee']);
    assert.deepEqual(r.signalements, ['tresorerie_engagee']);
    assert.equal(m.ecritures.scans.length, 0, 'aucun scan');
    assert.equal(m.ecritures.fiches.length, 1, 'mais une fiche d\'enquête');
    assert.ok(m.requetes.filter((q) => q.sql.includes('from public.tresorerie_lignes')).every((q) => q.role === 'porte'));
  });
  test('R4b type lu différent, rien d\'engagé : type_change, le scan relu porte le nouveau type et type_change dans relecture', async () => {
    const { r, m } = await relire(facture({ statut: 'acceptee' }), lecture({ scan: { type_document: 'avoir' } }));
    assert.equal(r.resultat, 'type_change');
    assert.equal(m.ecritures.scans[0].type, 'avoir');
    assert.equal(m.ecritures.scans[0].ajout.relecture.type_change, true);
    assert.equal(m.ecritures.remplacements.length, 0, 'aucune ligne remplacée');
    const corrige = await relire(facture({ statut: 'acceptee', type_corrige: true }), lecture({ scan: { type_document: 'avoir' } }));
    assert.deepEqual([corrige.r.resultat, corrige.r.raisons], ['gardee', ['type_corrige']]);
    const main = await relire(facture({ statut: 'acceptee', main: true }), lecture({ scan: { type_document: 'avoir' } }));
    assert.deepEqual([main.r.resultat, main.r.raisons], ['gardee', ['saisie_a_la_main']]);
  });
});

describe('R11 et R18 : la fiche d\'enquête', () => {
  test('R11 une fiche par relecture pour de bon, un test par résultat (lignes remplacées, type changé, complétée, gardée, identique)', async () => {
    const cas = [
      ['lignes_remplacees', facture(), lecture({ lignes: [ligne(1, { quantite: 2, prix: 50 })] })],
      ['type_change', facture(), lecture({ scan: { type_document: 'avoir' } })],
      ['completee', facture(), lecture({ extraction: { bons: [{ numero: 'B1' }] } })],
      ['gardee', facture(), lecture({ scan: { numero: 'N-9' } })],
      ['identique', facture(), lecture()],
    ];
    for (const [attendu, f, l] of cas) {
      const { r, m } = await relire(f, l);
      assert.equal(r.resultat, attendu, attendu);
      // Lignes ou type changés : relier suit, dans une autre transaction ; la fiche de la relecture porte la marque « liens à refaire » jusque-là, puis une fiche courte la lève.
      const relie = ['lignes_remplacees', 'type_change'].includes(attendu);
      assert.equal(m.ecritures.fiches.length, relie ? 2 : 1, `${attendu} : ${relie ? 'la fiche puis la fiche qui lève la marque' : 'une fiche'}`);
      assert.equal(m.ecritures.fiches[0].apres.signalements.includes('liens_a_refaire'), relie, `${attendu} : marque sur la fiche tant que relier n'a pas réussi`);
      if (relie) {
        assert.deepEqual(m.ecritures.fiches[1].apres.signalements, [], `${attendu} : la marque est levée`);
        assert.equal(m.ecritures.fiches[1].apres.liens_refaits, true);
        assert.equal(m.ecritures.fiches[1].role, 'robot_lecture');
      }
      const fiche = m.ecritures.fiches[0];
      assert.equal(fiche.role, 'robot_lecture', 'écrite dans la transaction d\'écriture');
      assert.equal(fiche.qui, JEROME);
      assert.deepEqual(Object.keys(fiche.avant).sort(), ['bons', 'cadres', 'entete', 'lignes', 'scan_id']);
      for (const k of ['quoi', 'lance_par', 'demandee_par_ou', 'version_regles', 'regle_fournisseur', 'resultat', 'raisons', 'lecture_du_jour', 'lignes_gardees', 'signalements', 'negociations_ouvertes', 'lot']) {
        assert.ok(Object.hasOwn(fiche.apres, k), `${attendu} : ${k}`);
      }
      assert.equal(fiche.apres.quoi, QUOI_FICHE);
      assert.deepEqual(fiche.apres.lignes_gardees, []);
    }
  });

  test('R18 enquête : je retrouve l\'avant et l\'après d\'une facture relue (agence choisie, lignes remplacées et type changé ; gardée ; trésorerie engagée)', async () => {
    const neuves = [ligne(1, { quantite: 2, prix: -50, montant: -100 })];
    const { r, m } = await relire(facture({ statut: 'acceptee' }), lecture({ scan: { type_document: 'avoir' }, lignes: neuves }));
    assert.deepEqual(r.mots, ['lignes_remplacees', 'type_change']);
    const f = m.ecritures.fiches[0];
    assert.equal(f.apres.lance_par, JEROME);
    // Même forme que la PR 1303 : la transaction d'écriture porte l'e-mail de la personne (qui du journal, archive_par), sous la voie de la lecture.
    assert.ok(m.ecritures.utilisateurs.filter((u) => u.role === 'robot_lecture').every((u) => u.utilisateur === JEROME && u.par_ou === 'robot:lecture'));
    assert.equal(m.ecritures.remplacements[0].qui, JEROME);
    assert.equal(m.ecritures.relier[0].utilisateur, JEROME, 'relier : au nom de la personne (lance_par dans son journal)');
    assert.equal(f.apres.demandee_par_ou, 'ecran');
    assert.equal(f.apres.version_regles, VERSION);
    assert.equal(f.avant.scan_id, SCAN);
    assert.equal(f.apres.scan_id, SCAN_NEUF);
    assert.equal(f.avant.entete.type_document, 'facture');
    assert.equal(f.apres.entete.type_document, 'avoir');
    assert.equal(f.avant.lignes[0].valeur_lue_quantite, 1, 'toutes les lignes d\'avant, valeurs comprises');
    assert.equal(f.apres.lignes[0].quantite, 2, 'toutes les lignes d\'après');
    assert.equal(f.apres.resultat, 'lignes_remplacees+type_change');
    // Gardée : la fiche dit pourquoi et porte la lecture du jour.
    const g = await relire(facture(), lecture({ scan: { numero: 'N-9' } }));
    assert.deepEqual(g.m.ecritures.fiches[0].apres.raisons, ['numero_different']);
    assert.equal(g.m.ecritures.fiches[0].apres.lecture_du_jour.entete.numero, 'N-9');
    // Trésorerie engagée : le signalement est dans la fiche.
    const t = await relire(facture({ statut: 'acceptee', tresorerie: true }), lecture({ scan: { type_document: 'avoir' } }));
    assert.deepEqual(t.m.ecritures.fiches[0].apres.signalements, ['tresorerie_engagee']);
  });

  test('R18 enquête : les cadres d\'APRÈS sont relus après l\'écriture (ils diffèrent de ceux d\'avant quand ils ont changé)', async () => {
    const { m } = await relire(facture(), lecture({ lignes: [ligne(1, { quantite: 2, prix: 50 })] }),
      { options: { cadres: [[{ nature: 'ligne', n: 1 }, { nature: 'numero', n: 1 }], [{ nature: 'numero', n: 1 }]] } });
    const f = m.ecritures.fiches[0];
    assert.deepEqual(f.avant.cadres, { ligne: 1, numero: 1 });
    assert.deepEqual(f.apres.cadres, { numero: 1 });
    assert.ok(m.requetes.some((q) => q.role === 'robot_lecture' && q.sql.includes('from public.factures_reperes r where r.facture_id')), 'relus dans la transaction d\'écriture');
  });
  test('R11 l\'échec de la fiche ANNULE l\'écriture (même transaction) : pas de relecture sans trace', async () => {
    await assert.rejects(relire(facture(), lecture({ extraction: { bons: [{ numero: 'B1' }] } }), { options: { erreurFiche: new Error('journal en panne') } }), /journal en panne/);
  });
});

describe('R12, R13, R14 : essai, gratuit, rejouable', () => {
  test('R12 l\'essai n\'écrit rien et ne journalise rien ; ses mots sont ceux de l\'écriture qui suit', async () => {
    const l = lecture({ lignes: [ligne(1, { quantite: 2, prix: 50 })], extraction: { bons: [{ numero: 'B1' }] } });
    const essai = await relire(facture(), l, { ecrire: false });
    assert.deepEqual([essai.m.ecritures.scans.length, essai.m.ecritures.fiches.length, essai.m.ecritures.remplacements.length, essai.m.ecritures.relier.length], [0, 0, 0, 0]);
    assert.ok(essai.m.requetes.every((q) => !q.sql.startsWith('insert')), 'aucune écriture');
    assert.ok(essai.m.requetes.filter((q) => q.sql.startsWith('begin')).every((q) => /read only/.test(q.sql)), 'transactions en lecture seule');
    const vrai = await relire(facture(), l);
    assert.deepEqual([essai.r.resultat, essai.r.raisons, essai.r.signalements], [vrai.r.resultat, vrai.r.raisons, vrai.r.signalements]);
  });
  test('R13 gratuit : aucun client d\'IA dans ce chemin ; une facture « besoin_ia » est gardée, coût 0', async () => {
    for (const f of ['functions/src/base/relecture-facture.js', 'functions/src/base/relecture-code-lot.js', 'functions/src/base/version-regles-lecture.js']) {
      assert.doesNotMatch(lire(f), /client-ia|creerClientIA|openrouter/i, f);
    }
    const { r, m } = await relire(facture(), 'ia');
    assert.deepEqual([r.resultat, r.raisons], ['gardee', ['besoin_ia']]);
    assert.equal(m.appelsIa.n, 0, 'aucun appel parti');
  });
  test('R14 rejouable : mêmes règles = « identique », aucun scan, AUCUNE fiche de plus ; autre version = une fiche ; agence choisie avec lignes sans article = relier rappelée', async () => {
    const derniere = { resultat: 'identique', raisons: [], version_regles: VERSION, scan_apres: SCAN };
    const meme = await relire(facture({ derniere }), lecture());
    assert.equal(meme.r.resultat, 'identique');
    assert.deepEqual([meme.m.ecritures.scans.length, meme.m.ecritures.fiches.length], [0, 0]);
    const autre = await relire(facture({ derniere }), lecture(), { version: 'fedcba987654' });
    assert.equal(autre.m.ecritures.fiches.length, 1);
    const sans = await relire(facture({ statut: 'acceptee', derniere, sansArticle: 2 }), lecture());
    assert.equal(sans.m.ecritures.relier.length, 1);
    assert.equal(sans.m.ecritures.relier[0].role, 'porte', 'relier sous le rôle porte');
  });
  test('carnets : relier (et donc les carnets des hausses) est appelé après TOUTE écriture, type seul compris ; jamais pour une facture rejetée', async () => {
    const type = await relire(facture({ statut: 'acceptee' }), lecture({ scan: { type_document: 'avoir' } }));
    assert.equal(type.r.resultat, 'type_change');
    assert.equal(type.m.ecritures.relier.length, 1, 'type seul changé : relier appelé');
    // Constat 5a du croisement 137 × 140 : un scan seulement complété (relevés) ne change ni les lignes ni le type : rien à refaire.
    const complete = await relire(facture({ statut: 'acceptee' }), lecture({ extraction: { bons: [{ numero: 'B1' }] } }));
    assert.equal(complete.r.resultat, 'completee');
    assert.equal(complete.m.ecritures.relier.length, 0, 'scan seulement complété : relier pas appelé');
    const completeSans = await relire(facture({ statut: 'acceptee', sansArticle: 1 }), lecture({ extraction: { bons: [{ numero: 'B1' }] } }));
    assert.equal(completeSans.m.ecritures.relier.length, 1, 'complété avec des lignes sans article (facture dont l\'agence est choisie) : relier appelé');
    const garde = await relire(facture({ statut: 'acceptee' }), lecture({ scan: { numero: 'N-9' } }));
    assert.equal(garde.m.ecritures.relier.length, 0, 'rien écrit : pas de relier');
    assert.match(lire('outils/base/migrations/140_relecture_code_toute_facture.sql'), /if v_statut = 'acceptee' and to_regprocedure\('public\.carnets_refaire_factures\(uuid\[\], boolean\)'\) is not null then/);
  });
  test('R14 l\'échec de relier_lignes_relues n\'annule pas la relecture : liens_a_refaire', async () => {
    const { r, m } = await relire(facture({ statut: 'acceptee' }), lecture({ lignes: [ligne(1, { quantite: 2, prix: 50 })] }), { options: { erreurRelier: new Error('panne') } });
    assert.equal(r.liens_a_refaire, true);
    assert.ok(r.signalements.includes('liens_a_refaire'));
    assert.equal(m.ecritures.scans.length, 1);
  });
});

describe('Croisement avec les carnets des hausses (137) : la marque « liens à refaire » (relecture Fable du 22/12)', () => {
  const panne = () => Object.assign(new Error('interblocage'), { code: '40P01' });
  test('C1 seconde transaction en échec après des lignes remplacées : la marque reste sur la fiche d\'enquête, le code est dit, rien n\'est avalé', async () => {
    const { r, m } = await relire(facture({ statut: 'acceptee' }), lecture({ lignes: [ligne(1, { quantite: 2, prix: 50 })] }), { options: { erreurRelier: panne() } });
    assert.equal(r.resultat, 'lignes_remplacees');
    assert.deepEqual([r.liens_a_refaire, r.liens_erreur], [true, '40P01']);
    assert.ok(r.signalements.includes('liens_a_refaire'));
    assert.equal(m.ecritures.fiches.length, 1, 'la fiche de la relecture, écrite AVANT relier, porte déjà la marque : rien de plus');
    assert.ok(m.ecritures.fiches[0].apres.signalements.includes('liens_a_refaire'), 'la marque est dans la fiche d\'enquête (base), pas seulement dans le bilan');
  });
  test('C2 seconde transaction en échec sans écriture (lignes sans article) : une fiche courte POSE la marque, avec le code', async () => {
    const derniere = { resultat: 'identique', raisons: [], version_regles: VERSION, scan_apres: SCAN, signalements: [] };
    const { r, m } = await relire(facture({ statut: 'acceptee', derniere, sansArticle: 2 }), lecture(), { options: { erreurRelier: Object.assign(new Error('délai'), { code: '57014' }) } });
    assert.deepEqual([r.resultat, r.liens_a_refaire, r.liens_erreur], ['identique', true, '57014']);
    assert.equal(m.ecritures.fiches.length, 1);
    assert.deepEqual(m.ecritures.fiches[0].apres.signalements, ['liens_a_refaire']);
    assert.equal(m.ecritures.fiches[0].apres.liens_erreur, '57014');
    assert.equal(m.ecritures.fiches[0].role, 'robot_lecture', 'même voie que l\'écriture');
    assert.equal(m.ecritures.fiches[0].qui, JEROME);
  });
  test('C3 rattrapage : la dernière fiche porte la marque ; liens à jour et rien à écrire : relier est rappelée et une fiche courte lève la marque', async () => {
    const derniere = { resultat: 'identique', raisons: [], version_regles: VERSION, scan_apres: SCAN, signalements: ['liens_a_refaire'] };
    const { r, m } = await relire(facture({ statut: 'acceptee', derniere, sansArticle: 0 }), lecture());
    assert.equal(r.resultat, 'identique');
    assert.equal(m.ecritures.relier.length, 1, 'relier rappelée sur la marque, même sans ligne sans article');
    assert.equal(m.ecritures.scans.length, 0);
    assert.equal(m.ecritures.fiches.length, 1, 'une fiche courte, et une seule');
    assert.deepEqual(m.ecritures.fiches[0].apres.signalements, [], 'la marque est levée');
    assert.equal(m.ecritures.fiches[0].apres.liens_refaits, true);
    assert.equal(r.liens_a_refaire, false);
    assert.equal(r.liens.carnets_refaits, false, 'carnets_refaits : rendu par la base (ici le faux : false)');
    // Même rattrapage, nouvel échec : la marque déjà en base n'est pas réécrite.
    const encore = await relire(facture({ statut: 'acceptee', derniere, sansArticle: 0 }), lecture(), { options: { erreurRelier: panne() } });
    assert.deepEqual([encore.r.liens_a_refaire, encore.m.ecritures.fiches.length], [true, 0]);
  });
  test('C3 bis une coupure entre les deux transactions laisse la marque : la fiche de la relecture la porte avant relier', async () => {
    const { m } = await relire(facture({ statut: 'acceptee' }), lecture({ scan: { type_document: 'avoir' } }), { options: { erreurRelier: new Error('coupure') } });
    assert.ok(m.ecritures.fiches[0].apres.signalements.includes('liens_a_refaire'));
    const i = m.requetes.findIndex((q) => q.sql.includes("journaliser_modification('factures', "));
    const j = m.requetes.findIndex((q) => q.sql.includes('relier_lignes_relues'));
    assert.ok(i >= 0 && j > i, 'la fiche marquée est écrite avant relier');
  });
  test('C4 la transaction de relier se donne 60 s (constat 4), pour elle seule', async () => {
    const { m } = await relire(facture({ statut: 'acceptee' }), lecture({ lignes: [ligne(1, { quantite: 2, prix: 50 })] }));
    const j = m.requetes.findIndex((q) => q.sql.includes('relier_lignes_relues'));
    assert.match(m.requetes[j - 1].sql, /set_config\('statement_timeout', '60000', true\)/);
    assert.equal(m.requetes[j - 1].role, 'porte');
    assert.equal(m.requetes.filter((q) => q.sql.includes("'60000'")).length, 1, 'les autres transactions gardent le délai de la porte');
  });
});

describe('R10 et R16 : droits du service et de l\'assistant', () => {
  const service = (m) => creerServiceRelectureCode({ lireConfiguration: async () => CONFIG, ouvrirConnexion: m.ouvrirConnexion, stockage: m.stockage, lireFacture: m.lireFacture,
    comptesJerome: [JEROME], versionRegles: async () => VERSION });
  const monde = () => fauxMonde({ factures: { [F1]: facture(), [F2]: facture() } });
  test('R10 écran : voie de l\'écran + compte de Jérôme ; refusés : n8n, autre compte, robots, assistants', async () => {
    const m = monde(); const s = service(m);
    const r = await s.executer({ voie: 'navigateur', email: JEROME }, { action: ACTION_RELIRE_CODE_ESSAYER, factures: [F1] });
    assert.equal(r.ok, true);
    const avant = m.ouvertures.n;
    for (const [appelant, code] of [
      [{ voie: 'n8n', email: JEROME }, 'voie_refusee'], [{ voie: 'navigateur', email: 'editeur@client.test' }, 'reserve_jerome'], [{ voie: 'navigateur', email: '' }, 'reserve_jerome'],
      [{ voie: 'robot_lecture', email: JEROME }, 'voie_refusee'], [{ voie: 'routine', email: JEROME }, 'voie_refusee'], [{ voie: 'assistant_claude', email: JEROME }, 'voie_refusee'],
    ]) {
      await assert.rejects(s.executer(appelant, { action: ACTION_RELIRE_CODE_ESSAYER, factures: [F1] }), (e) => e.code === code, JSON.stringify(appelant));
    }
    assert.equal(m.ouvertures.n, avant, 'base jamais ouverte pour un refus');
  });
  test('R10 assistant : voie nommée + compte de Jérôme + profil ; refusés : assistant sans nom, éditeur ou lecteur d\'un espace, assistant d\'un client, profil lecture pour lancer, sans OUI', async () => {
    const m = monde(); const s = service(m);
    const ok = await s.executerAssistant({ voie: 'assistant_chatgpt', email: JEROME, profil: 'lecture' }, { action: ACTION_RELIRE_CODE_ESSAYER, factures: [F1] });
    assert.equal(ok.essai, true);
    const avant = m.ouvertures.n;
    for (const [appelant, demande, code] of [
      [{ voie: 'assistant', email: JEROME, profil: 'complet' }, { action: ACTION_RELIRE_CODE_ESSAYER, factures: [F1] }, 'voie_refusee'],
      [{ voie: 'n8n', email: JEROME, profil: 'complet' }, { action: ACTION_RELIRE_CODE_ESSAYER, factures: [F1] }, 'voie_refusee'],
      [{ voie: 'assistant_claude', email: 'editeur@client.test', profil: 'complet' }, { action: ACTION_RELIRE_CODE_ESSAYER, factures: [F1] }, 'reserve_jerome'],
      [{ voie: 'assistant_claude', email: 'lecteur@client.test', profil: 'lecture' }, { action: ACTION_RELIRE_CODE_LIRE, facture_id: F1 }, 'reserve_jerome'],
      [{ voie: 'assistant_claude', email: '', profil: 'complet' }, { action: ACTION_RELIRE_CODE_ESSAYER, factures: [F1] }, 'reserve_jerome'],
      [{ voie: 'assistant_claude', email: JEROME, profil: 'lecture' }, { action: ACTION_RELIRE_CODE_LANCER, factures: [F1], attendu: 1, confirmation: 'OUI' }, 'profil_insuffisant'],
      [{ voie: 'assistant_claude', email: JEROME, profil: 'complet' }, { action: ACTION_RELIRE_CODE_LANCER, factures: [F1], attendu: 1 }, 'confirmation_obligatoire'],
      [{ voie: 'assistant_claude', email: JEROME, profil: 'complet' }, { action: ACTION_RELIRE_CODE_LANCER, factures: [F1], confirmation: 'OUI' }, 'attendu_obligatoire'],
      [{ voie: 'assistant_claude', email: JEROME, profil: 'complet' }, { action: ACTION_RELIRE_CODE_ESSAYER, factures: [F1], fournisseur_id: F2 }, 'portee_invalide'],
    ]) {
      await assert.rejects(s.executerAssistant(appelant, demande), (e) => e.code === code, `${JSON.stringify(appelant)} ${demande.action}`);
    }
    assert.equal(m.ouvertures.n, avant, 'aucune base ouverte, sauf la portée invalide jugée avant la base');
    await assert.rejects(s.executerAssistant({ voie: 'assistant_claude', email: JEROME, profil: 'ecriture' }, { action: ACTION_RELIRE_CODE_LANCER, factures: [F1], attendu: 2, confirmation: 'OUI' }),
      (e) => e.code === 'essai_perime', 'le nombre annoncé par l\'essai a changé');
    assert.equal(m.ecritures.fiches.length, 0, 'rien d\'écrit');
    assert.equal(ok.a_relire, 1, 'l\'essai annonce le nombre à redonner');
    const lance = await s.executerAssistant({ voie: 'assistant_claude', email: JEROME, profil: 'ecriture' }, { action: ACTION_RELIRE_CODE_LANCER, factures: [F1], attendu: 1, confirmation: 'OUI' });
    assert.match(lance.lot, /^assistant:claude:\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z:[0-9a-f]{8}$/, 'identifiant de lot de la PR 1303');
    assert.equal(lance.essai, false);
    assert.equal(m.ecritures.fiches.length, 1, 'identique, sans fiche avant : une fiche (par où = assistant:claude)');
    assert.equal(m.ecritures.fiches[0].apres.demandee_par_ou, 'assistant:claude');
  });
  test('R16 les trois outils de l\'assistant : noms, profils, stricts, OUI exigé par le schéma, 25 factures au plus', () => {
    assert.ok(OUTILS_ACHATS.includes(essayer_relire_par_code_achat) && OUTILS_ACHATS.includes(lancer_relire_par_code_achat) && OUTILS_ACHATS.includes(lire_relectures_par_code_achat));
    assert.deepEqual(lancer_relire_par_code_achat.profils, ['ecriture', 'complet']);
    assert.deepEqual(essayer_relire_par_code_achat.profils, ['lecture', 'ecriture', 'complet']);
    const schema = z.strictObject(lancer_relire_par_code_achat.schema);
    assert.equal(schema.safeParse({ factureIds: [F1], attendu: 1 }).success, false, 'sans OUI');
    assert.equal(schema.safeParse({ factureIds: [F1], confirmation: 'OUI' }).success, false, 'sans le nombre de l\'essai');
    assert.equal(schema.safeParse({ factureIds: [F1], attendu: 1, confirmation: 'OUI' }).success, true);
    assert.equal(z.strictObject(essayer_relire_par_code_achat.schema).safeParse({ factureIds: Array.from({ length: 26 }, () => F1) }).success, false, '26 factures');
    assert.equal(PREFIXE_RELIRE_CODE, 'achats_relire_code_');
    assert.match(lire('functions/src/index.js'), /serviceReglesBlocPorte, serviceRelectureCodePorte,/);
    assert.match(lire('functions/src/index.js'), /creerServiceRelectureCode\(\{[\s\S]{0,400}comptesJerome: COMPTES_BASE/);
  });
  test('R16 l\'ancien geste de l\'écran (relire: true) passe par le même cœur quand 140 est là', async () => {
    const m = fauxMonde({ factures: { [F1]: facture() }, lu: { [F1]: lecture({ extraction: { bons: [{ numero: 'B1' }] } }) } });
    const acces = creerAccesBase({ ouvrirConnexion: m.ouvrirConnexion });
    const r = await relireFacture({ lireFacture: m.lireFacture, acces, robot: ROBOT, config: CONFIG, factureId: F1, qui: JEROME, stockage: m.stockage, espace: null, versionRegles: VERSION });
    assert.equal(r.resultat, 'completee');
    assert.equal(m.ecritures.fiches[0].apres.demandee_par_ou, 'ecran');
    assert.match(lire('functions/src/base/relecture-facture.js'), /demandee_par_ou: parOu/);
    assert.doesNotMatch(lire('functions/src/base/relecture-facture.js'), /demandee_par_ou: 'ecran'/);
  });
});

describe('R17 : sans la migration 140, le comportement d\'aujourd\'hui', () => {
  test('R17 sans 140 ni 070 : « pas installée », rien d\'écrit, jamais une erreur 500', async () => {
    const m = fauxMonde({ factures: { [F1]: facture() }, installee: false });
    const acces = creerAccesBase({ ouvrirConnexion: m.ouvrirConnexion });
    await assert.rejects(relireFacture({ lireFacture: m.lireFacture, acces, robot: ROBOT, config: CONFIG, factureId: F1, qui: JEROME, stockage: m.stockage, espace: null }),
      (e) => e.code === 'relecture_pas_installee' && e.statut === 503);
    assert.equal(m.ecritures.fiches.length + m.ecritures.scans.length, 0);
  });
});

describe('R20 : une négociation ouverte ne change rien', () => {
  test('R20 facture dont un article a une négociation ouverte : relue et remplacée comme les autres ; aucun mot dans le résultat ; la fiche porte negociations_ouvertes = 1', async () => {
    const { r, m } = await relire(facture({ statut: 'acceptee', negociations: 1 }), lecture({ lignes: [ligne(1, { quantite: 2, prix: 50 })] }));
    assert.equal(r.resultat, 'lignes_remplacees');
    sansNegociation(r);
    assert.equal(m.ecritures.fiches[0].apres.negociations_ouvertes, 1);
    assert.ok(m.requetes.filter((q) => q.sql.includes('count(distinct h.id)')).every((q) => q.role === 'porte'), 'comptage lu sous la porte');
    assert.ok(!m.requetes.some((q) => /(insert into|update|delete from) public\.(decisions_hausses|contestations|negociation)/.test(q.sql)), 'rien d\'écrit sur une négociation');
  });
});

describe('La version des règles', () => {
  test('empreinte pure : 12 caractères, l\'ordre donné ne compte pas, le chemin compte ; rien = « inconnue »', () => {
    const a = [{ chemin: 'a.js', contenu: 'x' }, { chemin: 'b/c.js', contenu: 'y' }];
    const e = empreinteRegles(a);
    assert.match(e, /^[0-9a-f]{12}$/);
    assert.equal(empreinteRegles([...a].reverse()), e);
    assert.notEqual(empreinteRegles([{ chemin: 'z.js', contenu: 'x' }, a[1]]), e);
    assert.notEqual(empreinteRegles([{ chemin: 'a.js', contenu: 'x2' }, a[1]]), e);
    assert.equal(empreinteRegles([]), VERSION_INCONNUE);
  });
  test('lue sur les fichiers de lecture-factures (dans le paquet déployé : functions/ sans liste de fichiers) ; dossier illisible = « inconnue »', async () => {
    assert.match(await versionRegles(), /^[0-9a-f]{12}$/);
    const vide = fs.mkdtempSync(path.join(os.tmpdir(), 'regles-'));
    fs.writeFileSync(path.join(vide, 'a.js'), 'x');
    assert.match(await versionRegles({ dossier: vide }), /^[0-9a-f]{12}$/);
    assert.equal(await versionRegles({ dossier: path.join(vide, 'absent') }), VERSION_INCONNUE);
    const pkg = JSON.parse(lire('functions/package.json'));
    assert.equal(pkg.files, undefined, 'aucune liste de fichiers : le dossier entier est envoyé');
  });
});

// A18 (migration 150) : le regroupement suit la référence corrigée. Décision du propriétaire du 22/12/2026 : SEULEMENT si l'ancien article n'a plus aucune ligne et si sa référence
// fausse contenait la référence imprimée ; sinon rien ne bouge. Code propre à un seul fournisseur (sa règle le demande) ; la base juge chaque cas (test SQL 150). Données inventées.
describe('VR : une quantité ou un prix qu\'une ligne relue n\'a plus est dit, avec son sort (port, ligne offerte)', () => {
  const offerte = (n, o = {}) => ({ ...ligne(n, { prix: 0, montant: 0 }), ...o });
  const videe = (n, montant = 0) => ({ ...ligne(n, { montant }), quantite: null, prix_unitaire_ht: null, unite: null });
  const avant = () => facture({ lignes: [ligne(1), offerte(2)] });   // neuve à chaque fois : le faux monde y écrit
  test('VR-1 ligne offerte : la quantité imprimée est « gardée à part », le prix « pas imprimé » ; l\'essai le dit (positions et sorts), la fiche prévue donne les valeurs', async () => {
    const lu = lecture({ lignes: [ligne(1), videe(2)], extraction: { frais_imprimes: { 2: { quantite: 1, prix_unitaire_ht: null } } } });
    const { r, m } = await relire(avant(), lu, { ecrire: false });
    assert.equal(r.resultat, 'lignes_remplacees');
    assert.deepEqual(r.valeurs_retirees, [{ position: 2, champ: 'quantite', sort: 'gardee_a_part' }, { position: 2, champ: 'prix_unitaire_ht', sort: 'non_imprimee' }]);
    assert.equal(m.ecritures.scans.length + m.ecritures.fiches.length, 0, 'l\'essai n\'écrit rien');
    const ecrit = await relire(avant(), lu);
    assert.deepEqual(ecrit.r.valeurs_retirees, r.valeurs_retirees);
    assert.deepEqual(ecrit.m.ecritures.scans[0].ajout.frais_imprimes, { 2: { quantite: 1, prix_unitaire_ht: null } }, 'la quantité imprimée est écrite dans le scan relu');
    assert.deepEqual(ecrit.m.ecritures.fiches[0].apres.valeurs_retirees, [{ position: 2, champ: 'quantite', avant: 1, sort: 'gardee_a_part', imprimee: 1 }, { position: 2, champ: 'prix_unitaire_ht', avant: 0, sort: 'non_imprimee' }]);
  });
  test('VR-2 sans aucun relevé imprimé : « perdue » ; le rapport du lot le compte et l\'écrit, sans aucune valeur', async () => {
    const { r } = await relire(avant(), lecture({ lignes: [ligne(1), videe(2)] }), { ecrire: false });
    assert.deepEqual(r.valeurs_retirees.map((v) => v.sort), ['perdue', 'perdue']);
    const lot = await relireLotParCode({ ids: [F1], relireUne: async () => r });
    assert.deepEqual([lot.totaux.valeurs_perdues, lot.totaux.valeurs_gardees_a_part, lot.totaux.valeurs_non_imprimees], [2, 0, 0]);
    assert.deepEqual(lot.factures[0].valeurs_retirees, r.valeurs_retirees);
    const texte = texteRapportCode(lot);
    assert.match(texte, /Quantités et prix retirés des lignes : 0 gardé\(s\) à part ; 0 pas imprimé\(s\) ; 2 perdu\(s\)/);
    assert.match(texte, /retirés des lignes : quantité ligne 2 \(PERDU\), prix ligne 2 \(PERDU\)/);
  });
  test('VR-3 deux lignes échangées, une valeur corrigée, une ligne gardée, une ligne disparue : aucune fausse alerte ; cas vide', () => {
    const eco = { ...ligne(1, { ref: null, montant: 0.04 }), quantite: null, prix_unitaire_ht: null };
    const art = ligne(2, { quantite: 5, prix: 20 });
    assert.deepEqual(valeursRetirees({ rangees: [eco, art], lignes: [{ ...art, position: 1 }, { ...eco, position: 2 }] }), []);
    assert.deepEqual(valeursRetirees({ rangees: [ligne(1)], lignes: [ligne(1, { quantite: 2, prix: 50 })] }), []);
    assert.deepEqual(valeursRetirees({ rangees: [offerte(1)], lignes: [videe(1)], gardees: [{ position: 1 }] }), []);
    assert.deepEqual(valeursRetirees({ rangees: [ligne(1)], lignes: [videe(1, 50)] }), [], 'pas de ligne du même montant : pas jugée');
    assert.deepEqual(valeursRetirees({}), []);
  });
  test('VR-4 un prix imprimé à part (port, éco-contribution) est « gardé à part » ; une facture gardée ou identique ne dit rien', async () => {
    const port = valeursRetirees({ rangees: [ligne(1, { prix: 7 })], lignes: [videe(1, 7)], extraction: { frais_imprimes: { 1: { quantite: 1, prix_unitaire_ht: 7 } } } });
    assert.deepEqual(port.map((v) => [v.champ, v.sort, v.imprimee]), [['quantite', 'gardee_a_part', 1], ['prix_unitaire_ht', 'gardee_a_part', 7]]);
    const eco = valeursRetirees({ rangees: [ligne(1, { prix: 7 })], lignes: [videe(1, 7)], extraction: { eco_unitaires: { 1: 7 } } });
    assert.deepEqual(eco.map((v) => v.sort), ['perdue', 'gardee_a_part']);
    assert.deepEqual((await relire(facture(), lecture())).r.valeurs_retirees, []);
    assert.deepEqual((await relire(facture({ statut: 'refusee', lignes: [ligne(1), offerte(2)] }), lecture({ lignes: [ligne(1), videe(2)] }))).r.valeurs_retirees, []);
  });
});

describe('A18 : le regroupement suit la référence corrigée (propre à un fournisseur)', () => {
  const remplacees = lecture({ extraction: { regle_fournisseur: 'wurth' }, lignes: [ligne(1, { quantite: 2, prix: 50 })] });
  test('A18-1 règle qui le demande + 150 installée + lignes remplacées : appelé APRÈS relier, dans la même transaction, sous la porte, au nom de la personne ; le bilan compte', async () => {
    const regroupement = { suivis: 1, regroupements: [{ ancien: 'a', nouveau: 'b', article_reference_id: 'g' }], laisses: [] };
    const { r, m } = await relire(facture({ statut: 'acceptee' }), remplacees, { options: { installee150: true, regroupement } });
    assert.equal(r.resultat, 'lignes_remplacees');
    assert.equal(m.ecritures.regroupements.length, 1, 'appelé une fois');
    assert.equal(m.ecritures.regroupements[0].role, 'porte', 'sous la porte');
    assert.equal(m.ecritures.regroupements[0].utilisateur, JEROME, 'au nom de la personne qui a lancé');
    assert.equal(r.liens.regroupements_suivis, 1, 'le bilan compte les regroupements suivis');
    const i = (motif) => m.requetes.findIndex((q) => q.sql.includes(motif));
    assert.ok(i('relier_lignes_relues') >= 0 && i('relier_lignes_relues') < i('regroupement_suit_reference($1)'), 'après relier');
    const entre = m.requetes.slice(i('relier_lignes_relues'), i('regroupement_suit_reference($1)')).map((q) => q.sql);
    assert.ok(!entre.some((s) => /^(commit|begin)/.test(s)), 'dans la même transaction que relier');
  });
  test('A18-2 une autre règle de lecture (ou aucune) : jamais appelé, même avec 150 installée', async () => {
    for (const regle of ['simc', 'sylvestre', null]) {
      const { r, m } = await relire(facture({ statut: 'acceptee' }), lecture({ extraction: { regle_fournisseur: regle }, lignes: [ligne(1, { quantite: 2, prix: 50 })] }),
        { options: { installee150: true } });
      assert.equal(m.ecritures.relier.length, 1, `${regle} : relier appelé comme avant`);
      assert.equal(m.ecritures.regroupements.length, 0, `${regle} : regroupement jamais appelé`);
      assert.equal(r.liens.regroupements_suivis, 0);
    }
  });
  test('A18-3 sans la migration 150 : rien n\'est appelé, aucune erreur, le reste comme avant (cas vide)', async () => {
    const { r, m } = await relire(facture({ statut: 'acceptee' }), remplacees, { options: { installee150: false } });
    assert.equal(r.resultat, 'lignes_remplacees');
    assert.equal(r.liens_a_refaire, false);
    assert.equal(m.ecritures.relier.length, 1);
    assert.equal(m.ecritures.regroupements.length, 0);
    assert.equal(r.liens.regroupements_suivis, 0);
  });
  test('A18-4 l\'essai n\'appelle rien ; une facture rejetée non plus', async () => {
    const essai = await relire(facture({ statut: 'acceptee' }), remplacees, { ecrire: false, options: { installee150: true } });
    assert.equal(essai.m.ecritures.regroupements.length, 0, 'essai : rien');
    const rejetee = await relire(facture({ statut: 'refusee' }), remplacees, { options: { installee150: true } });
    assert.equal(rejetee.m.ecritures.regroupements.length, 0, 'rejetée : rien');
  });
  test('A18-5 cas d\'erreur : la base refuse → la transaction de relier est annulée, la marque « liens à refaire » est posée (rattrapée au passage suivant), rien n\'est avalé', async () => {
    const erreur = Object.assign(new Error('refus'), { code: 'P0001' });
    const { r, m } = await relire(facture({ statut: 'acceptee' }), remplacees, { options: { installee150: true, erreurRegroupement: erreur } });
    assert.equal(r.liens_a_refaire, true);
    assert.equal(r.liens_erreur, 'P0001');
    assert.ok(r.signalements.includes('liens_a_refaire'));
    assert.equal(m.ecritures.scans.length, 1, 'la relecture déjà écrite reste');
  });
  test('A18-6 code propre au fournisseur : une seule règle le demande ; la règle est décrite (Réglages › Règles de lecture)', async () => {
    const { regroupementSuitReference } = await import('../functions/src/base/relecture-facture.js');
    const { REGLES_FOURNISSEURS } = await import('../functions/src/base/lecture-factures/fournisseurs/index.js');
    assert.deepEqual(REGLES_FOURNISSEURS.filter((x) => x.regroupementSuitReferenceCorrigee === true).map((x) => x.id), ['wurth']);
    assert.equal(regroupementSuitReference('wurth'), true);
    for (const x of ['simc', 'durance', '', null, undefined, 'inconnue']) assert.equal(regroupementSuitReference(x), false, String(x));
    const w = REGLES_FOURNISSEURS.find((x) => x.id === 'wurth');
    assert.ok(w.regles.some((x) => x.code === 'regroupement_suit' && /plus aucune ligne/.test(x.quoi) && /contenait la référence imprimée/.test(x.quoi)));
  });
  test('A18-7 la base juge : les conditions de la décision sont écrites dans la migration 150 (contenue, plus aucune ligne, jamais un choix écrasé, dans le doute rien)', () => {
    const sql = lire('outils/base/migrations/150_regroupement_suit_reference.sql');
    assert.match(sql, /strpos\(ao\.reference_normalisee, an\.reference_normalisee\) > 0/, 'la référence fausse CONTIENT la référence imprimée');
    assert.match(sql, /'ancien_a_des_lignes'/, 'l\'ancien n\'a plus aucune ligne');
    assert.match(sql, /'nouveau_deja_regroupe'/, 'jamais un regroupement écrasé');
    assert.match(sql, /'refus_sur_nouveau'/, 'jamais un refus écrasé');
    assert.match(sql, /'plusieurs'/, 'dans le doute, rien');
    assert.match(sql, /'unite_differente'/, 'même unité, sinon le coefficient serait faux');
    assert.match(sql, /'nouveau_pas_un_article'/, 'un « pas un article » choisi par une personne n\'est jamais regroupé');
    assert.match(sql, /n\.position = o\.position or \(n\.designation_normalisee = o\.designation_normalisee and n\.montant_ht = o\.montant_ht\)/, 'la MÊME ligne de la facture');
    const code = sql.split('\n').filter((l) => !/^\s*--/.test(l)).join('\n');   // le code seul, sans les commentaires
    assert.doesNotMatch(code, /security definer/i);
    assert.doesNotMatch(code, /\bdelete from\b/i, 'jamais effacé : archivé');
  });
  test('A18-8 le lot compte les regroupements suivis et le dit dans son rapport', async () => {
    const { totauxVides, compter } = await import('../functions/src/base/relecture-code-lot.js');
    const t = compter(totauxVides(), { mots: [], raisons: [], signalements: [], liens: { regroupements_suivis: 2 } });
    assert.equal(t.regroupements_suivis, 2);
    assert.match(lire('functions/src/base/relecture-code-lot.js'), /regroupements suivis : \$\{t\.regroupements_suivis \?\? 0\}/);
  });
});
