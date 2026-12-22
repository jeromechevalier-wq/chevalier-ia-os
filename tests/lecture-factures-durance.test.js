// Règle propre à un fournisseur de béton (code spécifique voulu par le propriétaire le 22/12/2026) : lecture par le code, livraisons datées, ville, taxes et gasoil, cadres jaunes des lignes et des livraisons.
// Aucun appel réseau ; tout est INVENTÉ (lieux, codes, numéros, montants). Le SIREN n'est jamais écrit ici : il est pris dans la règle. Ces tests servent seulement à ne rien casser :
// la qualité de la lecture se juge sur de vraies factures, hors dépôt.
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { pdf } from './_pdf-essai.js';
import { lireFacture, mettreEnForme } from '../functions/src/base/lecture-factures/moteur.js';
import { lirePdf } from '../functions/src/base/lecture-factures/pdf.js';
import { repererFacture } from '../functions/src/base/lecture-factures/reperes.js';
import { regleDuFournisseur, REGLES_FOURNISSEURS, decrireReglesFournisseurs } from '../functions/src/base/lecture-factures/fournisseurs/index.js';
import { recoller } from '../functions/src/base/lecture-factures/fournisseurs/durance.js';

const REGLE = REGLES_FOURNISSEURS.find((r) => r.id === 'durance');
const SIREN = REGLE.sirens[0];
const POINTS = `${SIREN.slice(0, 3)}.${SIREN.slice(3, 6)}.${SIREN.slice(6)}.00010`;
const faux = (...reponses) => {
  const vus = [];
  return { vus, completer: async (d) => { const r = reponses[vus.push(d) - 1]; assert.ok(r !== undefined, 'appel IA de trop'); return { texte: JSON.stringify(r), cout_dollars: 0.01, jetons_entree: 1, jetons_sortie: 1, id: `g${vus.length}`, modele: d.modele }; } };
};

const ENTETE = (siret = `SIRET ${POINTS}`) => [
  'EXEMPLE BETON',
  'FACTURE',
  'N | ° | facture | Date | Code client',
  '99 03 001 | 31/03/2026 | 000001',
  'CLIENT ESSAI',
  siret,
  'DATE | É | CH | É | ANCE : | 30/04/2026',
  'Lieu de Livraison | R | é | f | é | rence | Quantit | é | Prix unitaire HT | Total HT',
];
// Deux livraisons (la première avec un montant à espace de milliers et un lieu coupé par « À », la seconde avec un tiret dans le lieu), puis taxes et gasoil à part.
const TABLEAU = [
  '05/03 | - | BOURG | À | ESSAI | BX100 | 10,00 | 100,00 | 1 | 000,00',
  'POMPE ESSAI | PMPX',
  '1,00 | 100,00 | 100,00',
  '12/03 | - | HAMEAU | - | TEST | BX100 | 2,00 | 100,00 | 200,00',
  'TUYAU ESSAI | TUYX',
  '5,00 | 10,00 | 50,00',
  'TAXE | S | ESSAI | S | TXEX',
  '12,00 | 2,00 | 24,00',
  'INDEXATION ESSAI',
  'GSLX | 12,00 | 1,00 | 12,00',
  'SUITE | À | UNE EXPLICATION SANS CHIFFRE',
  'TEXTE D | É | EXPLICATION',
];
const PIED = ['Total HT | Total TVA 20 % | Total TTC', '1 | 386,00 | 277,20 | 1 | 663,20', 'S.A.R.L au capital de 1 000,00 Euros'];
const FACTURE = (tableau = TABLEAU, entete = ENTETE()) => [[...entete, ...tableau, ...PIED]];
const lire = (rangees, client = faux()) => lireFacture({ fichier: { nom: 'f.pdf', octets: pdf({ rangees }) }, client });
const doc = (rangees = FACTURE()) => REGLE.lire(rangees).documents[0];

describe('U1. Reconnaissance : par le SIREN seulement', () => {
  test('U1.1 SIREN écrit avec des points ou d\'un bloc : reconnu ; jamais par le nom', () => {
    assert.equal(regleDuFournisseur({ siren: SIREN })?.id, 'durance');
    assert.equal(regleDuFournisseur({ texte: ENTETE().join('\n') })?.id, 'durance');
    assert.equal(regleDuFournisseur({ texte: `SIRET ${SIREN}00010` })?.id, 'durance');
    assert.deepEqual([REGLE.motsNom, REGLE.entetes], [[], []]);
    assert.equal(regleDuFournisseur({ nom: 'Exemple Beton' }), null);
  });
  test('U1.2 SIREN cité ailleurs que sur la rangée « SIRET » : pas de lecture par le code', () => {
    const autre = FACTURE(TABLEAU, ENTETE(`Chantier pour ${POINTS}`));
    assert.deepEqual(REGLE.lire(autre).documents, []);
  });
});

describe('U2. Lecture juste au centime ; mise en page inconnue ou avoir : rien', () => {
  test('U2.1 numéro, dates, totaux, SIRET, lignes ; somme des lignes = total HT ; aucun appel IA', async () => {
    const lu = await lire(FACTURE());
    assert.deepEqual([lu.ok, lu.appels.length, lu.regle_fournisseur, lu.scan.extraction.lecture], [true, 0, 'durance', 'code']);
    assert.deepEqual([lu.scan.numero, lu.scan.date_facture, lu.scan.montant_ht, lu.scan.montant_tva, lu.scan.montant_ttc], ['99 03 001', '2026-03-31', 1386, 277.2, 1663.2]);
    assert.deepEqual([lu.scan.extraction.fournisseur.siren, lu.scan.extraction.echeance], [SIREN, '2026-04-30']);
    assert.equal(lu.lignes.reduce((s, l) => s + l.montant_ht, 0), 1386);
    assert.deepEqual(lu.lignes.map((l) => l.taux_tva), [20, 20, 20, 20, 20, 20]);
  });
  test('U2.2 pas d\'en-tête du tableau, pas de numéro, mot « AVOIR », total négatif : { documents: [] }', () => {
    assert.deepEqual(REGLE.lire([FACTURE()[0].filter((r) => !/^Lieu de Livraison/.test(r))]).documents, []);
    assert.deepEqual(REGLE.lire([FACTURE()[0].filter((r) => !/^99 03 001/.test(r))]).documents, []);
    assert.deepEqual(REGLE.lire([[...FACTURE()[0], 'AVOIR']]).documents, []);
    assert.deepEqual(REGLE.lire([FACTURE()[0].map((r) => (r === PIED[1] ? '-1 | 386,00 | 277,20 | 1 | 663,20' : r))]).documents, []);
  });
  test('U2.3 une rangée chiffrée non comprise : signalée, le document ne tombe pas juste', () => {
    const d = doc(FACTURE([...TABLEAU.slice(0, 3), '99 | ZZZ | 1,00 | 2,00 | 9,00', ...TABLEAU.slice(3)]));
    assert.deepEqual([d.nonComprises, d.avertissements], [1, ['lecture_par_code_incomplete']]);
  });
  test('U2.4 (lu dans le code, pas vu sur une vraie facture) une rangée « jj/mm - LIEU » sortie en deux rangées : non comprise, jamais une ligne ordinaire', () => {
    for (const morceaux of [['05/03 | - | BOURG ESSAI | BX100', '10,00 | 100,00 | 1 | 000,00'], ['05/03 | - | BOURG ESSAI', 'BX100 | 10,00 | 100,00 | 1 | 000,00']]) {
      const d = doc(FACTURE([...morceaux, ...TABLEAU.slice(1)]));
      assert.deepEqual([d.nonComprises, d.avertissements], [1, ['lecture_par_code_incomplete']]);
      assert.ok(!d.lu.lignes.some((l) => /BOURG/.test(l.designation)), 'la rangée datée n\'est pas lue comme une ligne ordinaire');
    }
  });
});

describe('U3 à U5. Les trois formes de ligne', () => {
  test('U3.1 la rangée datée ouvre une livraison ; désignation = « RÉF jj/mm - LIEU » ; lieu en plusieurs cellules et avec un tiret lu en entier', () => {
    const d = doc();
    assert.deepEqual(d.bons, [
      { type: 'LIV', numero: '05/03 - BOURG À ESSAI', date: '2026-03-05', commande: null, chantier: 'BOURG À ESSAI', libelle_chantier: 'Lieu', premiere_ligne: 1, derniere_ligne: 2 },
      { type: 'LIV', numero: '12/03 - HAMEAU - TEST', date: '2026-03-12', commande: null, chantier: 'HAMEAU - TEST', libelle_chantier: 'Lieu', premiere_ligne: 3, derniere_ligne: 4 },
    ]);
    assert.deepEqual([d.lu.lignes[0].reference, d.lu.lignes[0].designation], ['BX100', 'BX100 05/03 - BOURG À ESSAI']);
    assert.ok(!d.lu.lignes.filter((l) => l.reference !== 'BX100').some((l) => /BOURG|HAMEAU/.test(l.designation)), 'le lieu n\'est jamais recopié dans une autre ligne');
  });
  test('U3.2 une livraison du mois d\'après celui de la facture est de l\'année d\'avant ; même date et même lieu deux fois : suffixe « (2) »', () => {
    const d = doc(FACTURE(['28/12 | - | VILLE ESSAI | BX100 | 1,00 | 100,00 | 100,00', '28/12 | - | VILLE ESSAI | BX100 | 12,86 | 100,00 | 1 | 286,00']));
    assert.deepEqual(d.bons.map((b) => [b.numero, b.date]), [['28/12 - VILLE ESSAI', '2025-12-28'], ['28/12 - VILLE ESSAI (2)', '2025-12-28']]);
  });
  test('U4.1 « TEXTE | RÉF » + rangée faite SEULEMENT de nombres : une ligne ; recollée seulement si quantité × prix = total', () => {
    const d = doc();
    assert.deepEqual([d.lu.lignes[1].reference, d.lu.lignes[1].designation, d.lu.lignes[1].quantite, d.lu.lignes[1].prix_unitaire_ht, d.lu.lignes[1].total_ht], ['PMPX', 'POMPE ESSAI', 1, 100, 100]);
    const faux1 = doc(FACTURE(TABLEAU.map((r) => (r === '1,00 | 100,00 | 100,00' ? '1,00 | 100,00 | 101,00' : r))));
    assert.equal(faux1.lu.lignes.length, 5);
    assert.ok(faux1.nonComprises >= 1);
  });
  test('U5.1 « TEXTE » + « RÉF | nombres » : une ligne ; les rangées d\'explication sans chiffres ne sont jamais des lignes', () => {
    const d = doc();
    assert.deepEqual([d.lu.lignes[5].reference, d.lu.lignes[5].designation, d.lu.lignes[5].total_ht], ['GSLX', 'INDEXATION ESSAI', 12]);
    assert.equal(d.lu.lignes.length, 6);
  });
});

describe('U6 et U7. Milliers coupés, mots recollés', () => {
  test('U6.1 « 1 | 000,00 » lu 1 000,00 dans une ligne et dans les totaux', () => {
    const d = doc();
    assert.deepEqual([d.lu.lignes[0].total_ht, d.lu.total_ht, d.lu.total_ttc], [1000, 1386, 1663.2]);
  });
  test('U6.2 la découpe des milliers est choisie par le calcul : « 10,00 | 1 | 000,00 | 10 | 000,00 » = 10 × 1 000 = 10 000', () => {
    const d = doc(FACTURE(['05/03 | - | VILLE | BX100 | 10,00 | 1 | 000,00 | 10 | 000,00']));
    assert.deepEqual([d.lu.lignes[0].quantite, d.lu.lignes[0].prix_unitaire_ht, d.lu.lignes[0].total_ht], [10, 1000, 10000]);
  });
  test('U7.1 lettre accentuée dans un mot, lettre seule qui est un mot, consonne seule de fin de mot', () => {
    assert.equal(recoller(['OBLIG', 'É', 'S DE VOUS']), 'OBLIGÉS DE VOUS');
    assert.equal(recoller(['BOURG', 'À', 'ESSAI']), 'BOURG À ESSAI');
    assert.equal(recoller(['TAXE', 'S', 'ESSAI']), 'TAXES ESSAI');
    assert.equal(recoller(['R', 'é', 'f', 'é', 'rence']), 'Référence');
    assert.equal(doc().lu.lignes[4].designation, 'TAXES ESSAIS');
  });
});

describe('U8. Taxes et gasoil', () => {
  test('U8.1 hors articles, quantité et prix imprimés gardés par position, hors de toute livraison', async () => {
    const d = doc();
    assert.deepEqual(d.lu.lignes.map((l) => l.frais === true), [false, false, false, false, true, true]);
    assert.deepEqual(d.imprimes, { frais_imprimes: { 5: { quantite: 12, prix_unitaire_ht: 2 }, 6: { quantite: 12, prix_unitaire_ht: 1 } } });
    assert.ok(d.bons.every((b) => b.derniere_ligne < 5));
    const lu = await lire(FACTURE());
    assert.deepEqual([lu.lignes[4].quantite, lu.lignes[4].prix_unitaire_ht], [null, null], 'le moteur les garde hors articles');
    assert.deepEqual(lu.scan.extraction.frais_imprimes, { 5: { quantite: 12, prix_unitaire_ht: 2 }, 6: { quantite: 12, prix_unitaire_ht: 1 } });
  });
});

// Les lignes telles que la lecture les range, pour le repérage.
const pourReperes = (d) => {
  const forme = mettreEnForme(d.lu, { parCode: true });
  const lignes = forme.lignes.map((l, i) => ({ position: i + 1, ...l }));
  const extraction = { numero: d.numero, lignes_lues: lignes.map((l) => l.montant_ht), bons: d.bons, lecture: 'code', regle_fournisseur: 'durance', fournisseur: { siren: SIREN } };
  return { lignes, extraction };
};
const sansRegle = REGLES_FOURNISSEURS.filter((r) => r.id !== 'durance');

describe('U10. Cadres des lignes fournis par la règle du fournisseur', () => {
  test('U10.1 preuve tenue : chaque ligne reçoit UN cadre, la rangée entière (deux rangées pour les formes b et c)', async () => {
    const rangees = FACTURE();
    const p = await lirePdf(pdf({ rangees }), { positions: true });
    const d = doc(rangees);
    const { lignes, extraction } = pourReperes(d);
    const cadres = repererFacture({ pages: p.pages_positionnees, lignes, bons: d.bons, extraction, numero: d.numero });
    const deLigne = cadres.filter((c) => c.nature === 'ligne').sort((a, b) => a.position - b.position);
    assert.deepEqual(deLigne.map((c) => c.position), [1, 2, 3, 4, 5, 6]);
    // une rangée : hauteur d'une rangée ; deux rangées : plus haute
    assert.ok(deLigne[1].hauteur > deLigne[0].hauteur * 1.5, 'forme b : texte ET chiffres');
    assert.ok(deLigne[5].hauteur > deLigne[0].hauteur * 1.5, 'forme c : texte ET chiffres');
    for (let k = 1; k < deLigne.length; k += 1) assert.ok(deLigne[k].y >= deLigne[k - 1].y + deLigne[k - 1].hauteur - 0.0001, 'jamais deux cadres sur la même rangée');
  });
  test('U10.2 lignes jumelles dans deux livraisons et dans la même livraison : chacune sur SA rangée', async () => {
    const rangees = FACTURE(['05/03 | - | VILLE UN | BX100 | 1,00 | 100,00 | 100,00', 'POMPE ESSAI | PMPX', '1,00 | 100,00 | 100,00', 'POMPE ESSAI | PMPX', '1,00 | 100,00 | 100,00',
      '06/03 | - | VILLE DEUX | BX100 | 1,00 | 100,00 | 100,00', 'POMPE ESSAI | PMPX', '1,00 | 100,00 | 100,00', 'TAXE | S | ESSAI | TXEX', '493,00 | 2,00 | 986,00']);
    const p = await lirePdf(pdf({ rangees }), { positions: true });
    const d = doc(rangees);
    const { lignes, extraction } = pourReperes(d);
    const ys = repererFacture({ pages: p.pages_positionnees, lignes, bons: d.bons, extraction, numero: d.numero }).filter((c) => c.nature === 'ligne').sort((a, b) => a.position - b.position).map((c) => c.y);
    assert.equal(ys.length, 6);
    assert.deepEqual([...ys].sort((a, b) => a - b), ys, 'dans l\'ordre imprimé');
    assert.equal(new Set(ys).size, 6);
  });
  test('U10.3 une ligne de moins, un montant différent, une référence différente : repli, exactement la règle commune', async () => {
    const rangees = FACTURE();
    const p = await lirePdf(pdf({ rangees }), { positions: true });
    const d = doc(rangees);
    const { lignes, extraction } = pourReperes(d);
    const sans = { numero: d.numero, fournisseur: { siren: SIREN } };   // sans lignes_lues : la règle commune ne coupe rien
    const variantes = [lignes.slice(0, -1), lignes.map((l) => (l.position === 2 ? { ...l, montant_ht: 101 } : l)), lignes.map((l) => (l.position === 3 ? { ...l, reference_fournisseur: 'AUTRE1' } : l))];
    for (const v of variantes) {
      const avec = repererFacture({ pages: p.pages_positionnees, lignes: v, extraction: sans, numero: d.numero });
      const commun = repererFacture({ pages: p.pages_positionnees, lignes: v, extraction: sans, numero: d.numero, regles: sansRegle });
      assert.deepEqual(avec, commun);
    }
    assert.ok(extraction);
  });
  test('U10.4 règle d\'un autre SIREN, ou facture sans SIREN : sortie identique à celle d\'avant, cadre par cadre', async () => {
    const rangees = FACTURE();
    const p = await lirePdf(pdf({ rangees }), { positions: true });
    const d = doc(rangees);
    const { lignes, extraction } = pourReperes(d);
    for (const siren of ['000000000', null]) {
      const ex = { ...extraction, fournisseur: { siren } };
      assert.deepEqual(repererFacture({ pages: p.pages_positionnees, lignes, bons: d.bons, extraction: ex, numero: d.numero }),
        repererFacture({ pages: p.pages_positionnees, lignes, bons: d.bons, extraction: ex, numero: d.numero, regles: sansRegle }));
    }
  });
  test('U10.5 une règle qui plante ou rend un cadre impossible : la règle commune seule', async () => {
    const rangees = FACTURE();
    const p = await lirePdf(pdf({ rangees }), { positions: true });
    const d = doc(rangees);
    const { lignes, extraction } = pourReperes(d);
    const attendu = repererFacture({ pages: p.pages_positionnees, lignes, bons: d.bons, extraction, numero: d.numero, regles: [...sansRegle, { ...REGLE, cadresDeLignes: undefined }] });
    for (const cadresDeLignes of [() => { throw new Error('essai'); }, () => new Map([[99, { page: 1, x: 0, y: 0, largeur: 1, hauteur: 1 }]]), () => new Map([[1, { page: 1, x: 0, y: 0, largeur: 0, hauteur: 1 }]])]) {
      const regle = { ...REGLE, cadresDeLignes };
      assert.deepEqual(repererFacture({ pages: p.pages_positionnees, lignes, bons: d.bons, extraction, numero: d.numero, regles: [...sansRegle, regle] }), attendu);
    }
  });
  test('U10.6 un cadre qui ne tient pas dans la page (page 0, x ou y négatif, dépasse à droite ou en bas) : la règle commune seule', async () => {
    const rangees = FACTURE();
    const p = await lirePdf(pdf({ rangees }), { positions: true });
    const d = doc(rangees);
    const { lignes, extraction } = pourReperes(d);
    const attendu = repererFacture({ pages: p.pages_positionnees, lignes, bons: d.bons, extraction, numero: d.numero, regles: [...sansRegle, { ...REGLE, cadresDeLignes: undefined }] });
    const bon = { page: 1, x: 0.1, y: 0.1, largeur: 0.5, hauteur: 0.02 };
    const tous = (mauvais) => () => new Map(lignes.map((l) => [Number(l.position), Number(l.position) === 1 ? { ...bon, ...mauvais } : bon]));
    for (const mauvais of [{ page: 0 }, { x: -0.01 }, { y: -0.01 }, { x: 0.6 }, { y: 0.99 }]) {
      const regle = { ...REGLE, cadresDeLignes: tous(mauvais) };
      assert.deepEqual(repererFacture({ pages: p.pages_positionnees, lignes, bons: d.bons, extraction, numero: d.numero, regles: [...sansRegle, regle] }), attendu, JSON.stringify(mauvais));
    }
    // contre-épreuve : des cadres qui tiennent tout juste dans la page sont pris
    const juste = { ...REGLE, cadresDeLignes: tous({ x: 0.5, largeur: 0.5, y: 0.98 }) };
    const pris = repererFacture({ pages: p.pages_positionnees, lignes, bons: d.bons, extraction, numero: d.numero, regles: [...sansRegle, juste] }).filter((c) => c.nature === 'ligne' && c.position === 1);
    assert.deepEqual(pris.map((c) => [c.x, c.largeur, c.y]), [[0.5, 0.5, 0.98]]);
  });
});

describe('U11. Cadres des livraisons', () => {
  test('U11.1 `rangeeDeBon` reconnaît la rangée datée ; la livraison et sa ville sont encadrées sur cette rangée', async () => {
    assert.deepEqual(REGLE.rangeeDeBon('05/03 | - | BOURG | À | ESSAI | BX100 | 10,00 | 100,00 | 1 | 000,00'), { type: 'LIV', numero: '05/03 - BOURG À ESSAI', jour: '05', mois: '03', commande: null, chantier: 'BOURG À ESSAI' });
    assert.equal(REGLE.rangeeDeBon('POMPE ESSAI | PMPX'), null);
    const rangees = FACTURE();
    const p = await lirePdf(pdf({ rangees }), { positions: true });
    const d = doc(rangees);
    const { lignes, extraction } = pourReperes(d);
    const cadres = repererFacture({ pages: p.pages_positionnees, lignes, bons: d.bons, extraction, numero: d.numero });
    assert.deepEqual(cadres.filter((c) => c.nature === 'bl').map((c) => c.position), [1, 3]);
    assert.deepEqual(cadres.filter((c) => c.nature === 'chantier').map((c) => c.position), [1, 3]);
    const ligne1 = cadres.find((c) => c.nature === 'ligne' && c.position === 1);
    assert.equal(cadres.find((c) => c.nature === 'bl' && c.position === 1).y, ligne1.y, 'la rangée datée');
  });
  test('U11.2 deux livraisons de même date et même lieu : aucun cadre pour ces deux-là (jamais un cadre deviné)', async () => {
    const rangees = FACTURE(['28/02 | - | VILLE ESSAI | BX100 | 1,00 | 100,00 | 100,00', '28/02 | - | VILLE ESSAI | BX100 | 12,86 | 100,00 | 1 | 286,00']);
    const p = await lirePdf(pdf({ rangees }), { positions: true });
    const d = doc(rangees);
    const { lignes, extraction } = pourReperes(d);
    const cadres = repererFacture({ pages: p.pages_positionnees, lignes, bons: d.bons, extraction, numero: d.numero });
    assert.equal(cadres.filter((c) => c.nature === 'bl').length, 0);
    assert.equal(cadres.filter((c) => c.nature === 'ligne').length, 2, 'les lignes, elles, gardent leur cadre');
  });
});

describe('U13. Réglages', () => {
  test('U13.1 règles décrites, consigne pour l\'IA', () => {
    const x = decrireReglesFournisseurs().find((r) => r.id === 'durance');
    assert.equal(x.lecture_par_code, true);
    assert.ok(['reconnaissance', 'lecture_par_code', 'livraisons_datees', 'lieu', 'formes_de_ligne', 'milliers', 'mots_recolles', 'taxes_gasoil', 'cadres_lignes', 'cadres_livraisons', 'avoir', 'consigne_ia'].every((c) => x.regles.some((r) => r.code === c)));
    assert.match(REGLE.consigne, /ouvre une livraison/);
  });
});
