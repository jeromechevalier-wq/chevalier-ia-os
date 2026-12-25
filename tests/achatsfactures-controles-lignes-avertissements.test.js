// Contrôle « Lignes » (22/12/2026, décision du propriétaire) : quand l'addition des lignes tombe juste, « lignes lues en TTC, converties en HT »
// et « lecture propre au fournisseur en échec » (relue par l'IA) n'allument plus le point : le contrôle reste vert et garde la mention en petit.
// Un vrai écart, une lecture par le code restée seule, ou tout autre avertissement gardent l'alerte, mot pour mot. Exemples inventés à 100 €.
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { constatDe, controleLignes, controlerFacture, MENTION_TTC, MENTION_ECHEC_CODE } from '../js/modules/achatsfactures/controles.js';
import { calculerPastilles } from '../js/modules/achatsfactures/pastilles.js';
import { IDENT, listeCompleteIbanConnu, nombreLignes } from './_donnees-achatsfactures.js';

const ECHEC_CODE = 'lecture propre au fournisseur en échec : comparer avec le PDF';
const TTC = 'montants de lignes lus en TTC, convertis en HT : à vérifier';
const huit = Array.from({ length: 8 }, (_, i) => ({ position: i + 1 }));
const juste = (extraction) => ({ lignes_etat: 'lues', montant_ht: 100, lignes_somme_ht: 100, extraction });
const ecart = (extraction) => ({ lignes_etat: 'somme_ecart', montant_ht: 100, lignes_somme_ht: 98, extraction });
const PHRASE_ECART = 'L’IA a recopié les lignes de la facture. Quand on les additionne, on trouve 98,00 €. En bas de la facture, le total hors taxe écrit est 100,00 €. Il y a 2,00 € de différence : l’IA a oublié ou mal lu des lignes, ou la facture contient une erreur. Compare avec le PDF à gauche.';
const JUSTE = 'L’addition des lignes qu’elle a recopiées donne bien le total hors taxe écrit en bas : 100,00 €';
// Lue sans IA (code, XML, relue par le code ; B4, 25/12/2026) : les mêmes phrases, sans parler de l'IA.
const JUSTE_SANS_IA = JUSTE.replace('qu’elle a recopiées', 'lues');
const PHRASE_ECART_SANS_IA = PHRASE_ECART.replace('L’IA a recopié les lignes de la facture', 'Les lignes de la facture ont été lues sans IA').replace('l’IA a oublié ou mal lu des lignes', 'des lignes sont oubliées ou mal lues');
const eu = (s) => s.replace(/\u202f|\u00a0/g, ' ');

// Les autres avertissements et leurs mots d'alerte (inchangés).
const AUTRES = [
  [['documents_non_saisis'], 'PDF à plusieurs documents : n° 900000002 à saisir', { documents_non_saisis: [{ numero: '900000002' }] }],
  [['remise_a_verifier'], 'remise à vérifier : comparer avec le PDF'],
  [['bl_ambigu'], 'numéro de BL ambigu sur certaines lignes : comparer avec le PDF'],
  [['bl_pdf_sans_ligne'], 'un bon écrit sur le PDF n\'a aucune ligne rangée dessous : comparer avec le PDF'],
  [['bl_a_verifier'], 'numéros de BL à vérifier : comparer avec le PDF'],
  [['taux_tva_multiples'], 'plusieurs taux de TVA : taux des lignes non relevés'],
  [['pages_non_lues'], 'des pages du PDF ne sont pas lues'],
  [['pages_non_reconnues'], 'des pages du PDF ne sont pas lues'],
];

describe('Contrôle « Lignes » : vert quand l\'addition tombe juste', () => {
  test('C-1 lecture IA, somme juste, lecture du fournisseur incomplète : vert, avec la mention', () => {
    const k = controleLignes(juste({ lecture: 'ia', regle_fournisseur: 'exemple', avertissements: ['lecture_par_code_incomplete'] }), huit);
    assert.equal(k.etat, 'ok');
    assert.equal(eu(k.phrase), `${JUSTE} (${MENTION_ECHEC_CODE}).`);
    assert.equal(MENTION_ECHEC_CODE, 'lue par l\'IA : la lecture propre au fournisseur n\'a pas abouti');
    assert.doesNotMatch(k.phrase, /en échec|comparer avec le PDF|règle propre/);
  });
  test('C-2 même cas avec une lecture du fournisseur impossible : vert', () => {
    const k = controleLignes(juste({ lecture: 'ia', avertissements: ['lecture_par_code_impossible'] }), huit);
    assert.equal(k.etat, 'ok');
    assert.equal(eu(k.phrase), `${JUSTE} (${MENTION_ECHEC_CODE}).`);
  });
  test('C-2 bis lue par l\'IA, puis lignes remplacées par une relecture de notre code : plus jamais « lue par l\'IA » ; seulement complétée : la mention reste', () => {
    for (const av of ['lecture_par_code_incomplete', 'lecture_par_code_impossible']) {
      const x = { lecture: 'ia', regle_fournisseur: 'exemple', avertissements: [av] };
      for (const relecture of [{ lecture: 'code', lignes_remplacees: { avant: 8, apres: 8 } }, { lecture: 'code', lignes_par_code: true }]) {
        const k = controleLignes(juste({ ...x, relecture }), huit);
        assert.deepEqual([k.etat, eu(k.phrase)], ['ok', `${JUSTE_SANS_IA} (règle propre au fournisseur).`]);
        assert.equal(controleLignes(ecart({ ...x, relecture }), huit).phrase.includes('en échec'), false);
        assert.match(controleLignes(juste({ ...x, avertissements: [av, 'bl_ambigu'], relecture }), huit).phrase, /BL ambigu/);
      }
      assert.equal(controleLignes(juste({ ...x, relecture: { lecture: 'code', bons_par_code: true } }), huit).phrase.replace(/\u202f|\u00a0/g, ' '), `${JUSTE} (${MENTION_ECHEC_CODE}).`);
    }
  });
  test('C-3 lecture par le code, somme juste, lecture du fournisseur incomplète : alerte, phrase d\'avant', () => {
    const k = controleLignes(juste({ lecture: 'code', regle_fournisseur: 'exemple', avertissements: ['lecture_par_code_incomplete'] }), huit);
    assert.equal(k.etat, 'alerte');
    assert.equal(constatDe(k).constat, `8 lignes = total HT ; ${ECHEC_CODE}`); // le constat rangé dans la base : les mots d'avant
      assert.equal(eu(k.phrase), `${JUSTE_SANS_IA}. À vérifier aussi : ${ECHEC_CODE}.`);
  });
  test('C-4 lecture absente (anciennes lectures) ou XML : alerte, comme avant', () => {
    for (const lecture of [undefined, 'xml']) {
      for (const av of ['lecture_par_code_incomplete', 'lecture_par_code_impossible']) {
        const k = controleLignes(juste({ ...(lecture ? { lecture } : {}), avertissements: [av] }), huit);
        assert.equal(k.etat, 'alerte', `${lecture} / ${av}`);
        assert.equal(constatDe(k).constat, `8 lignes = total HT ; ${ECHEC_CODE}`); // le constat rangé dans la base : les mots d'avant
      assert.equal(eu(k.phrase), `${lecture ? JUSTE_SANS_IA : JUSTE}. À vérifier aussi : ${ECHEC_CODE}.`);
      }
    }
  });
  test('C-5 lignes en TTC : somme juste = vert avec la mention ; somme en écart = alerte, mots d\'avant', () => {
    const v = controleLignes(juste({ lecture: 'code', avertissements: ['lignes_lues_en_ttc'] }), huit);
    assert.equal(v.etat, 'ok');
    assert.equal(eu(v.phrase), `${JUSTE_SANS_IA} (${MENTION_TTC}).`);
    assert.equal(MENTION_TTC, 'lignes imprimées en TTC sur le document, converties en HT');
    const o = controleLignes(ecart({ lecture: 'code', avertissements: ['lignes_lues_en_ttc'] }), huit);
    assert.equal(o.etat, 'alerte');
    assert.equal(eu(o.phrase), `${PHRASE_ECART_SANS_IA} À vérifier aussi : ${TTC}.`);
    assert.equal(eu(constatDe(o).constat), `Somme des lignes ≠ total HT (écart 2,00 €) ; ${TTC} · somme des lignes 98,00 € ; total HT 100,00 €`);
    // La règle du fournisseur qui a lu les lignes reste dite, à sa place (en premier).
    const r = controleLignes(juste({ lecture: 'code', regle_fournisseur: 'exemple', avertissements: ['lignes_lues_en_ttc'] }), huit);
    assert.equal(eu(r.phrase), `${JUSTE_SANS_IA} (règle propre au fournisseur ; ${MENTION_TTC}).`);
  });
  test('C-6 les deux ensemble, somme juste (le cas de la capture) : vert, phrase exacte, et la liste ne montre aucun point', () => {
    const x = { lecture: 'ia', regle_fournisseur: 'exemple', avertissements: ['lecture_par_code_incomplete', 'lignes_lues_en_ttc'] };
    const k = controleLignes(juste(x), huit);
    assert.equal(k.etat, 'ok');
    assert.equal(eu(k.phrase), 'L’addition des lignes qu’elle a recopiées donne bien le total hors taxe écrit en bas : 100,00 € (lignes imprimées en TTC sur le document, converties en HT ; lue par l\'IA : la lecture propre au fournisseur n\'a pas abouti).');
    // La liste : la facture verte des données de test, avec ces deux avertissements, reste verte (aucun point).
    const liste = listeCompleteIbanConnu().map((f) => (f.id === 'a12' ? { ...f, extraction: { ...f.extraction, ...x } } : f));
    const p = calculerPastilles(liste, nombreLignes(), true, true, IDENT);
    assert.equal(p.a12.niveau, 'ok');
    assert.equal(p.a12.points, undefined);
  });
  test('C-7 sauvetage par l\'IA dont la somme ne tombe pas juste : alerte, mots d\'avant', () => {
    const k = controleLignes(ecart({ lecture: 'ia', avertissements: ['lecture_par_code_incomplete', 'somme_lignes_differente_ht'] }), huit);
    assert.equal(k.etat, 'alerte');
    assert.equal(eu(k.phrase), `${PHRASE_ECART} À vérifier aussi : ${ECHEC_CODE}.`);
    assert.equal(eu(constatDe(k).constat), `Somme des lignes ≠ total HT (écart 2,00 €) ; ${ECHEC_CODE} · somme des lignes 98,00 € ; total HT 100,00 €`);
    // Les deux avertissements ensemble, somme en écart : alerte, les deux mots d'avant.
    const d = controleLignes(ecart({ lecture: 'ia', avertissements: ['lecture_par_code_incomplete', 'lignes_lues_en_ttc'] }), huit);
    assert.equal(d.etat, 'alerte');
    assert.equal(eu(d.phrase), `${PHRASE_ECART} À vérifier aussi : ${ECHEC_CODE} ; ${TTC}.`);
    assert.equal(eu(constatDe(d).constat), `Somme des lignes ≠ total HT (écart 2,00 €) ; ${ECHEC_CODE} ; ${TTC} · somme des lignes 98,00 € ; total HT 100,00 €`);
  });
  test('C-8 chaque autre avertissement garde son alerte mot pour mot, seul ou avec les deux avertissements devenus verts', () => {
    for (const [av, mots, plus = {}] of AUTRES) {
      const seul = controleLignes(juste({ lecture: 'ia', avertissements: av, ...plus }), huit);
      assert.equal(seul.etat, 'alerte', av[0]);
      assert.equal(constatDe(seul).constat, `8 lignes = total HT ; ${mots}`, av[0]); // le constat rangé dans la base : les mots d'avant
      assert.equal(eu(seul.phrase), `${JUSTE}. À vérifier aussi : ${mots}.`, av[0]);
      const ensemble = controleLignes(juste({ lecture: 'ia', regle_fournisseur: 'exemple', avertissements: ['lecture_par_code_incomplete', 'lignes_lues_en_ttc', ...av], ...plus }), huit);
      assert.equal(ensemble.etat, 'alerte', av[0]);
      // Ordre d'avant : documents non saisis, échec du fournisseur, remise, TTC, BL, TVA, pages.
      const attendu = av[0] === 'documents_non_saisis' ? [mots, ECHEC_CODE, TTC] : av[0] === 'remise_a_verifier' ? [ECHEC_CODE, mots, TTC] : [ECHEC_CODE, TTC, mots];
      assert.equal(constatDe(ensemble).constat, `8 lignes = total HT ; ${attendu.join(' ; ')}`, av[0]); // le constat rangé dans la base : les mots d'avant
      assert.equal(eu(ensemble.phrase), `${JUSTE}. À vérifier aussi : ${attendu.join(' ; ')}.`, av[0]);
      assert.doesNotMatch(ensemble.phrase, /\(/);
      assert.equal(ensemble.titre, 'Des lignes sont à vérifier', av[0]);
    }
  });
  test('C-9 parité : la pastille de la liste et les contrôles de la fiche donnent le même état (C-1 à C-8)', () => {
    const cas = [
      [{ lecture: 'ia', avertissements: ['lecture_par_code_incomplete'] }, 'ok'],
      [{ lecture: 'ia', avertissements: ['lecture_par_code_impossible'] }, 'ok'],
      [{ lecture: 'code', avertissements: ['lecture_par_code_incomplete'] }, 'alerte'],
      [{ avertissements: ['lecture_par_code_incomplete'] }, 'alerte'],
      [{ lecture: 'xml', avertissements: ['lecture_par_code_impossible'] }, 'alerte'],
      [{ lecture: 'code', avertissements: ['lignes_lues_en_ttc'] }, 'ok'],
      [{ lecture: 'ia', avertissements: ['lecture_par_code_incomplete', 'lignes_lues_en_ttc'] }, 'ok'],
      [{ lecture: 'ia', avertissements: ['lecture_par_code_incomplete', 'lignes_lues_en_ttc', 'bl_a_verifier'] }, 'alerte'],
      [{ lecture: 'ia', avertissements: ['taux_tva_multiples'] }, 'alerte'],
    ];
    for (const [x, attendu] of cas) {
      const liste = listeCompleteIbanConnu().map((f) => (f.id === 'a12' ? { ...f, extraction: { ...f.extraction, ...x } } : f));
      const a12 = liste.find((f) => f.id === 'a12');
      const fiche = controlerFacture(a12, liste.filter((f) => f.id !== 'a12' && f.fournisseur_siren === a12.fournisseur_siren), [{ position: 1 }], IDENT).find((c) => c.id === 'lignes');
      const p = calculerPastilles(liste, nombreLignes(), true, true, IDENT).a12;
      assert.equal(fiche.etat, attendu, JSON.stringify(x));
      assert.equal(p.niveau, attendu === 'ok' ? 'ok' : 'danger', JSON.stringify(x));
    }
    // Somme en écart : orange dans la fiche comme dans la liste.
    const liste = listeCompleteIbanConnu().map((f) => (f.id === 'a12' ? { ...f, lignes_etat: 'somme_ecart', lignes_somme_ht: 98, extraction: { ...f.extraction, lecture: 'ia', avertissements: ['lignes_lues_en_ttc'] } } : f));
    assert.equal(calculerPastilles(liste, nombreLignes(), true, true, IDENT).a12.niveau, 'danger');
  });
});
