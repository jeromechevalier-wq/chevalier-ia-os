// Règle propre à un fournisseur de béton prêt à l'emploi (code spécifique voulu par le propriétaire le 22/12/2026) : lecture par le code, bons de livraison en blocs de lignes, chantier et adresse,
// pages de texte ignorées, avoir, cadres jaunes des lignes et des bons. Aucun appel réseau ; tout est INVENTÉ (sites, chantiers, adresses, numéros, montants), de la même FORME que ses factures.
// Le SIREN n'est jamais écrit ici : il est pris dans la règle. Ces tests servent seulement à ne rien casser : la qualité de la lecture se juge sur de vraies factures, hors dépôt.
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { pdf } from './_pdf-essai.js';
import { lireFacture, mettreEnForme, regleDuScanLu, lectureDeclaree } from '../functions/src/base/lecture-factures/moteur.js';
import { lirePdf } from '../functions/src/base/lecture-factures/pdf.js';
import { repererFacture } from '../functions/src/base/lecture-factures/reperes.js';
import { regleDuFournisseur, REGLES_FOURNISSEURS, decrireReglesFournisseurs } from '../functions/src/base/lecture-factures/fournisseurs/index.js';
import { controleLignes, PHRASE_RELECTURE_AVOIR, MENTION_RELECTURE_AVOIR } from '../js/modules/achatsfactures/controles.js';
import { titreBon, aDesBonsLisibles, FOURNISSEURS_AVEC_BONS } from '../js/modules/achatsfactures/lignes-facture.js';

const REGLE = REGLES_FOURNISSEURS.find((r) => r.id === 'lafarge');
const SIREN = REGLE.sirens[0];
const ESPACE = `${SIREN.slice(0, 3)} ${SIREN.slice(3, 6)} ${SIREN.slice(6)}`;
const faux = (...reponses) => {
  const vus = [];
  return { vus, completer: async (d) => { const r = reponses[vus.push(d) - 1]; assert.ok(r !== undefined, 'appel IA de trop'); return { texte: JSON.stringify(r), cout_dollars: 0.01, jetons_entree: 1, jetons_sortie: 1, id: `g${vus.length}`, modele: d.modele }; } };
};

// L'en-tête répété sur chaque page de la facture (titre, page, date, en-tête du tableau) ; la première page porte aussi les mentions du vendeur.
const TETE = (n, t, { titre = 'FACTURE', numero = '9000000001', rcs = `RCS ${ESPACE} VILLETEST` } = {}) => [
  '@@@@@;99999;C000000000;9000000001;;;FA;1;2026-06-30;XX;FR00;0,00;',
  `Page ${n} / ${t}`,
  `${titre} Nº ${numero}`,
  'du | 30/06/2026',
  ...(n === 1 ? ['AGENCE ESSAI', rcs, 'CLIENT ESSAI'] : []),
  'Date | Prix | Montant',
  'Site expéditeur | N° Bon | Libellé | Quantité | Unité | TVA',
  'livraison | eq /m3) | CO2 | GWR | unitaire | HT',
];
const CHANTIER = ['Chantier: 99999 CHANTIER ESSAI', 'DU TEST', '1 Rue Inventée', '99999 Villetest', 'Commande Nº: .'];
// Deux bons sur la page 1 (le second passe sur la page 2), puis un bon à lettre (même jour) et le sous-total du chantier.
const BON1 = [
  '05/06 SITE AB | 100001 BETON ESSAI C25/30 | 150 20 | - | 29 | GWR2 | 5 M3 | 100,00 | 500,00 | 1',
  'Temps d\'immobilisation Camion | 10 MIN | 2,00 | 20,00 | 1',
  'Voyage Incomplet | 2 M3 | 25,00 | 50,00 | 1',
  'Surcharge energie | 5 M3 | 4,00 | 20,00',
  'Contribution environnementale & Carbone | 5 M3 | 9,00 | 45,00',
  'Eco-participation | 5 M3 | 2,00 | 10,00',
];
const BON2 = [
  '06/06 | SITE CD | 100002 | BETON ESSAI C25/30 | 140 30 | - | 39 | GWR3 | 10 M3 | 100,00 | 1 000,00 | 1',
  'Temps d\'immobilisation Camion (15min) | 15 MIN | 1',
  'Surcharge energie | 10 M3 | 4,00 | 40,00',
];
const PAGE2 = [
  'Eco-participation | 10 M3 | 2,00 | 20,00',
  '06/06 SITE CD | 100002P Barbotine Pompe | 1 Pce | 30,00 | 30,00 | 1',
  'FORFAIT Pompe | 10 M3 | 10,00 | 100,00 | 1',
  'SOUS TOTAL CHANTIER | 15 M3 | 1 835,00',
  'frais de facturation | 12,00',
  'VOLUME TOTAL CLIENT + TOTAL HT | 15 M3 | 1 847,00',
];
const TOTAUX = [
  'CODE | TAUX TVA | MONTANT HT | MONTANT TVA | A PAYER TTC',
  'A PAYER TTC | 2 216,40 EUR',
  '1 | 20,00 | 1 847,00 | 369,40 | 2 216,40',
  'Surcharge energie | 60,00 | 12,00 | 72,00 | DATE D´ECHEANCE: | 15/08/2026',
  'MODE DE REGLEMENT: VIREMENT BANCAIRE',
];
// Une page de texte (conditions de vente), avec des mots et des nombres qui ressemblent aux totaux et aux lignes : jamais lue.
const TEXTE = ['CONDITIONS GENERALES DE VENTE', 'A PAYER TTC | 9 999,00 EUR', 'frais de facturation | 5,00', '01/01 SITE ZZ | 999999 TEXTE | 1 M3 | 1,00 | 1,00 | 1', 'VOLUME TOTAL CLIENT + TOTAL HT | 1 M3 | 1,00', '1 | 20,00 | 1,00 | 0,20 | 1,20'];
const FACTURE = (o = {}) => [[...TETE(1, 2, o), ...CHANTIER, ...BON1, ...BON2, 'SOUS-TOTAL HT: | 1 685,00'], [...TETE(2, 2, o), ...PAGE2, ...TOTAUX], TEXTE];
const doc = (pages = FACTURE()) => REGLE.lire(pages).documents[0];
const lire = (rangees, client = faux(), espace = { siren: '000000000' }) => lireFacture({ fichier: { nom: 'f.pdf', octets: pdf({ rangees }) }, client, espace });

describe('L1. Reconnaissance par le SIREN seulement', () => {
  test('L1.1 SIREN lu, ou écrit sur la rangée « RCS » (espaces, points, collé) ; jamais par le nom ; un autre SIREN : jamais cette règle', () => {
    assert.equal(regleDuFournisseur({ siren: SIREN })?.id, 'lafarge');
    for (const s of [ESPACE, SIREN, `${SIREN.slice(0, 3)}.${SIREN.slice(3, 6)}.${SIREN.slice(6)}`]) assert.equal(regleDuFournisseur({ texte: `RCS ${s} VILLETEST` })?.id, 'lafarge', s);
    assert.deepEqual([REGLE.motsNom, REGLE.entetes], [[], []]);
    assert.equal(regleDuFournisseur({ nom: 'Exemple Bétons Lafarge' }), null);
    assert.notEqual(regleDuFournisseur({ siren: '000000000' })?.id, 'lafarge');
  });
  test('L1.2 « … - RCS <SIREN> VILLE » en fin de cellule, ou « SIRET <SIREN> <5 chiffres> » : lu ; le SIRET complet est gardé', () => {
    assert.equal(doc(FACTURE({ rcs: `SAS au capital de 1 000,00 | € | - RCS ${ESPACE} VILLETEST` })).lu.siret, null);
    assert.equal(doc(FACTURE({ rcs: `SIRET ${ESPACE} 00011 – APE 0000Z` })).lu.siret, `${SIREN}00011`);
  });
  test('L1.3 SIREN cité ailleurs (texte libre, page de conditions) : pas de lecture par le code', () => {
    const p = FACTURE({ rcs: `Référence citée ${ESPACE} chez un client` });
    p[2] = [...TEXTE, `RCS ${ESPACE} VILLETEST`];
    assert.deepEqual(REGLE.lire(p).documents, []);
  });
});

describe('L2. Type, numéro, date, échéance', () => {
  test('L2.1 « FACTURE Nº » : une facture ; numéro, date, échéance, totaux lus ; aucune lecture par l\'IA', async () => {
    const lu = await lire(FACTURE());
    assert.deepEqual([lu.ok, lu.regle_fournisseur, lu.scan.extraction.lecture], [true, 'lafarge', 'code']);
    assert.deepEqual([lu.scan.numero, lu.scan.date_facture, lu.scan.extraction.echeance, lu.scan.montant_ht, lu.scan.montant_tva, lu.scan.montant_ttc], ['9000000001', '2026-06-30', '2026-08-15', 1847, 369.4, 2216.4]);
    assert.equal(lu.scan.extraction.fournisseur.siren, SIREN);
    assert.equal(doc().avoir, false);
  });
  test('L2.2 « AVOIR Nº » : un avoir (le titre décide, jamais la ligne technique « ;Facture; » ou « ;Avoir; »)', () => {
    const p = FACTURE({ titre: 'AVOIR' });
    p[0] = ['#####DEMAT;Facture;0;', ...p[0]];
    p[1] = p[1].map((r) => (r.startsWith('A PAYER TTC') ? 'NET A VOTRE CREDIT TTC | 2 216,40 EUR' : r));
    assert.equal(doc(p).avoir, true);
    const q = FACTURE();
    q[0] = ['#####DEMAT;Avoir;0;', ...q[0]];
    assert.equal(doc(q).avoir, false);
  });
});

describe('L3. Totaux : seulement les pages à titre répété', () => {
  test('L3.1 des pages de texte avant, entre et après : lecture identique', () => {
    const [p1, p2] = FACTURE();
    const attendu = doc([p1, p2]);
    assert.deepEqual(doc([TEXTE, p1, TEXTE, p2, TEXTE, TEXTE]), attendu);
    assert.equal(attendu.lu.lignes.length, 13);
  });
  test('L3.2 totaux sur une page à part (après celle du total HT), puis quatre pages de texte : lu', () => {
    const [p1, p2] = FACTURE();
    const sansTotaux = p2.filter((r) => !TOTAUX.includes(r));
    const d = doc([p1, sansTotaux, [...TETE(3, 3), ...TOTAUX], TEXTE, TEXTE, TEXTE, TEXTE]);
    assert.deepEqual([d.lu.total_ht, d.lu.total_tva, d.lu.total_ttc], [1847, 369.4, 2216.4]);
  });
});

describe('L4 et L5. Bons = blocs de lignes', () => {
  test('L4.1 un bon par rangée datée ; site dans la cellule de la date ou à part ; N° collé ou dans sa cellule ; lettre suffixe = bon distinct ; année de la facture', () => {
    const d = doc();
    assert.deepEqual(d.bons.map((b) => [b.type, b.numero, b.date, b.site, b.premiere_ligne, b.derniere_ligne]), [
      ['BL', '100001', '2026-06-05', 'SITE AB', 1, 6],
      ['BL', '100002', '2026-06-06', 'SITE CD', 7, 10],
      ['BL', '100002P', '2026-06-06', 'SITE CD', 11, 12],
    ]);
    assert.deepEqual(d.lu.lignes.map((l) => l.designation).slice(0, 2), ['BETON ESSAI C25/30', 'Temps d\'immobilisation Camion']);
    assert.ok(!d.lu.lignes.some((l) => /100001|100002|SITE/.test(l.designation)), 'ni le N° de bon ni le site dans une désignation');
    assert.ok(d.lu.lignes.every((l) => l.reference === null));
  });
  test('L4.2 un bon d\'un mois après celui de la facture est de l\'année d\'avant', () => {
    const p = FACTURE();
    p[0] = p[0].map((r) => r.replace(/^05\/06 /, '28/12 '));
    assert.equal(doc(p).bons[0].date, '2025-12-28');
  });
  test('L4.3 une rangée datée SANS numéro de bon (son libellé commence plus haut) : une ligne hors de tout bon, jamais un bon inventé', () => {
    const p = [[...TETE(1, 1, { titre: 'AVOIR' }), 'Erreur de prix', 'Chantier: CHANTIER ESSAI', '1 Rue Inventée', '99999 Villetest', 'Bétons Courants', 'Dallage essai',
      '18/06 SITE AB | D20 XF1 CL0,40 | 10 M3 | 10,00 | 100,00 | 1', 'SOUS TOTAL CHANTIER | 10 M3 | 100,00', 'VOLUME TOTAL CLIENT + TOTAL HT | 10 M3 | 100,00',
      'NET A VOTRE CREDIT TTC | 120,00 EUR', '1 | 20,00 | 100,00 | 20,00 | 120,00']];
    const d = doc(p);
    assert.deepEqual(d.bons, []);
    assert.deepEqual(d.lu.lignes.map((l) => l.designation), ['Bétons Courants Dallage essai D20 XF1 CL0,40']);
    assert.equal(d.avoir, true);
  });
  test('L5.1 les lignes du bon passent à la page suivante ; les rangées répétées par page ne sont ni des lignes ni des coupures', () => {
    const d = doc();
    assert.equal(d.lu.lignes[9].designation, 'Eco-participation');
    assert.equal(d.bons[1].derniere_ligne, 10);
    assert.ok(!d.lu.lignes.some((l) => /SOUS-TOTAL|Page|FACTURE|livraison/.test(l.designation)));
  });
  test('L5.2 une ligne sans prix ni montant : montant 0, prix non lu (jamais inventé), quantité gardée', () => {
    const l = doc().lu.lignes[7];
    assert.deepEqual([l.designation, l.quantite, l.unite, l.prix_unitaire_ht, l.total_ht], ['Temps d\'immobilisation Camion (15min)', 15, 'MIN', null, 0]);
  });
  test('L5.3 une éco-participation reste une ligne, hors articles, quantité et prix imprimés gardés à part', () => {
    const d = doc();
    assert.deepEqual(d.lu.lignes.map((l) => l.frais === true), [false, false, false, false, false, true, false, false, false, true, false, false, true]);
    assert.deepEqual(d.imprimes.frais_imprimes, { 6: { quantite: 5, prix_unitaire_ht: 2 }, 10: { quantite: 10, prix_unitaire_ht: 2 } });
  });
});

describe('L6. Chantier', () => {
  test('L6.1 nom sur deux rangées, adresse, code postal et ville : portés par chaque bon jusqu\'au sous-total du chantier', () => {
    assert.ok(doc().bons.every((b) => b.chantier === '99999 CHANTIER ESSAI DU TEST' && b.adresse_chantier === '1 Rue Inventée 99999 Villetest'));
  });
  test('L6.2 deux chantiers dans une facture : deux groupes ; du texte libre avant « Chantier: » n\'est pas le chantier', () => {
    const p = [[...TETE(1, 1), 'TEXTE LIBRE DE FACTURATION', 'Chantier: CHANTIER UN', '1 Rue Une', '99999 Villeun',
      '01/06 SITE AB | 200001 BETON ESSAI | 1 M3 | 100,00 | 100,00 | 1', 'SOUS TOTAL CHANTIER | 1 M3 | 100,00',
      'Chantier: CHANTIER DEUX', '2 Rue Deux', '99998 Villedeux',
      '02/06 SITE AB | 200002 BETON ESSAI | 2 M3 | 100,00 | 200,00 | 1', 'Surcharge energie | 2 M3 | 5,00 | 10,00', 'SOUS TOTAL CHANTIER | 2 M3 | 210,00',
      'frais de facturation | 10,00', 'VOLUME TOTAL CLIENT + TOTAL HT | 3 M3 | 320,00', 'A PAYER TTC | 384,00 EUR', '1 | 20,00 | 320,00 | 64,00 | 384,00']];
    const d = doc(p);
    assert.deepEqual(d.bons.map((b) => [b.numero, b.chantier, b.adresse_chantier, b.premiere_ligne, b.derniere_ligne]), [
      ['200001', 'CHANTIER UN', '1 Rue Une 99999 Villeun', 1, 1], ['200002', 'CHANTIER DEUX', '2 Rue Deux 99998 Villedeux', 2, 3]]);
  });
});

describe('L7 et L8. Frais de facturation, justesse au centime', () => {
  test('L7.1 frais de facturation : une ligne hors articles, hors de tout bon ; somme des lignes = total HT', () => {
    const d = doc();
    const f = d.lu.lignes.at(-1);
    assert.deepEqual([f.designation, f.total_ht, f.frais], ['frais de facturation', 12, true]);
    assert.ok(d.bons.every((b) => b.derniere_ligne < d.lu.lignes.length));
    assert.equal(Math.round(d.lu.lignes.reduce((s, l) => s + l.total_ht, 0) * 100), 184700);
  });
  test('L8.1 un montant mal lu, un sous-total ou un TTC qui ne tombe pas juste, une rangée chiffrée inconnue : rien n\'est rangé', () => {
    const remplacer = (de, par) => FACTURE().map((p) => p.map((r) => (r === de ? par : r)));
    assert.deepEqual(REGLE.lire(remplacer(BON1[2], 'Voyage Incomplet | 2 M3 | 25,00 | 51,00 | 1')).documents, []);
    assert.deepEqual(REGLE.lire(remplacer(PAGE2[3], 'SOUS TOTAL CHANTIER | 15 M3 | 1 836,00')).documents, []);
    assert.deepEqual(REGLE.lire(remplacer(TOTAUX[1], 'A PAYER TTC | 2 216,41 EUR')).documents, []);
    assert.deepEqual(REGLE.lire(remplacer(BON1[3], 'Surcharge energie | 5 M3 | ? | 20,00')).documents, []);
  });
  test('L8.2 par le moteur : lecture par le code juste, sans avertissement de lecture incomplète', async () => {
    const lu = await lire(FACTURE());
    assert.deepEqual(lu.scan.extraction.avertissements.filter((a) => /lecture_par_code|somme/.test(a)), []);
    assert.equal(lu.lignes.length, 13);
  });
});

describe('L9. Format ancien ou inconnu : abstention', () => {
  test('L9.1 ancien format, sans « Page n / T », sans en-tête de tableau, autre numéro sur une page, aucune page : { documents: [] }', () => {
    const ancien = [[`RCS ${ESPACE} VILLETEST`, 'Nº DE FACTURE | 9000000001', 'DATE FACTURE | 30/06/26', 'PAGE : 1', 'CHANTIER : CHANTIER ESSAI', '05 | SITE AB | 100001 | BETON ESSAI | 5 | M3 | 100,00 | 500,00',
      'TOTAL | CHANTIER | 5 M3', 'TOTAL HORS TAXE | 500,00', 'NET A PAYER | 600,00']];
    assert.deepEqual(REGLE.lire(ancien), { documents: [], releve: false, pagesInconnues: [] });
    assert.deepEqual(REGLE.lire(FACTURE().map((p) => p.filter((r) => !/^Page /.test(r)))).documents, []);
    assert.deepEqual(REGLE.lire(FACTURE().map((p) => p.filter((r) => !/^livraison \|/.test(r)))).documents, []);
    const deux = FACTURE();
    deux[1] = deux[1].map((r) => r.replace('FACTURE Nº 9000000001', 'FACTURE Nº 9000000002'));
    assert.deepEqual(REGLE.lire(deux).documents, []);
    assert.deepEqual(REGLE.lire([]).documents, []);
  });
});

describe('L9b. Poids CO2 et classe du béton', () => {
  test('L9b.1 lus sur la rangée du béton, rangés par position à part ; jamais dans la quantité, le prix ni la désignation', async () => {
    const d = doc();
    assert.deepEqual(d.imprimes.beton_imprime, { 1: { co2: 150, classe: 'GWR2' }, 7: { co2: 140, classe: 'GWR3' } });
    assert.deepEqual([d.lu.lignes[0].quantite, d.lu.lignes[0].prix_unitaire_ht, d.lu.lignes[0].total_ht], [5, 100, 500]);
    assert.ok(!/150|GWR/.test(d.lu.lignes[0].designation));
    const lu = await lire(FACTURE());
    assert.deepEqual(lu.scan.extraction.beton_imprime, d.imprimes.beton_imprime);
  });
});

// Les lignes telles que la lecture les range, pour le repérage.
const pourReperes = (d) => {
  const forme = mettreEnForme(d.lu, { parCode: true, typeAvoir: d.avoir });
  const lignes = forme.lignes.map((l, i) => ({ position: i + 1, ...l }));
  const extraction = { numero: d.numero, lignes_lues: lignes.map((l) => l.montant_ht), bons: d.bons, lecture: 'code', regle_fournisseur: 'lafarge', fournisseur: { siren: SIREN } };
  return { lignes, extraction };
};
const sansRegle = REGLES_FOURNISSEURS.filter((r) => r.id !== 'lafarge');
const cadresDe = async (rangees, regles = REGLES_FOURNISSEURS) => {
  const p = await lirePdf(pdf({ rangees }), { positions: true });
  const d = doc(rangees);
  const { lignes, extraction } = pourReperes(d);
  return { p, d, lignes, extraction, cadres: repererFacture({ pages: p.pages_positionnees, lignes, bons: d.bons, extraction, numero: d.numero, regles }) };
};

describe('L10. Cadres jaunes de la règle', () => {
  test('L10.1 un cadre par ligne, la rangée entière, chacun sur sa rangée ; aucune éco-participation n\'a de cadre', async () => {
    const { cadres, lignes } = await cadresDe(FACTURE());
    const deLigne = cadres.filter((c) => c.nature === 'ligne').sort((a, b) => a.position - b.position);
    assert.deepEqual(deLigne.map((c) => c.position), lignes.filter((l) => !/^Eco-/.test(l.designation)).map((l) => l.position));
    assert.equal(new Set(deLigne.map((c) => `${c.page}:${c.y}`)).size, deLigne.length, 'jamais deux cadres sur la même rangée');
    assert.ok(deLigne.every((c) => c.x === deLigne[0].x && c.x < 0.05), 'chaque cadre part de la marge (rangée entière)');
    assert.ok(deLigne[0].largeur > deLigne.at(-1).largeur, 'la largeur suit la rangée (béton long, frais courts)');
  });
  test('L10.2 le cadre du bon est sur la rangée du béton (date, site, N° de bon) ; aucun cadre de chantier sur cette rangée', async () => {
    const { cadres } = await cadresDe(FACTURE());
    const bl = cadres.filter((c) => c.nature === 'bl');
    assert.deepEqual(bl.map((c) => c.position), [1, 7, 11]);
    for (const b of bl) assert.equal(b.y, cadres.find((c) => c.nature === 'ligne' && c.position === b.position).y);
    // MODIFIÉ par L11 (22/12/2026, demande du propriétaire) : le chantier a désormais son cadre (nom et adresse, au-dessus des bons) ; il n'est toujours JAMAIS sur la rangée du bon.
    const chantiers = cadres.filter((c) => c.nature === 'chantier');
    assert.deepEqual(chantiers.map((c) => c.position), [1, 7, 11]);
    assert.ok(chantiers.every((c) => !bl.some((b) => b.page === c.page && b.y === c.y)), 'aucun cadre de chantier sur la rangée du bon');
    assert.deepEqual(REGLE.rangeeDeBon(BON1[0]), { type: 'BL', numero: '100001', jour: '05', mois: '06', commande: null, chantier: null, commandeEtChantierAilleurs: true });
    assert.equal(REGLE.rangeeDeBon(BON1[1]), null);
  });
  test('L10.3 deux bons consécutifs avec les mêmes libellés et les mêmes montants (jumelles) : chaque ligne reçoit le cadre de SA rangée, sous SON bon, dans l\'ordre de lecture', async () => {
    const bon = (j, n) => [`0${j}/06 SITE AB | ${n} BETON ESSAI | 5 M3 | 100,00 | 500,00 | 1`, 'Temps d\'immobilisation Camion | 10 MIN | 2,00 | 20,00 | 1', 'Voyage Incomplet | 2 M3 | 25,00 | 50,00 | 1',
      'Surcharge energie | 5 M3 | 4,00 | 20,00', 'Contribution environnementale & Carbone | 5 M3 | 9,00 | 45,00', 'Eco-participation | 5 M3 | 2,00 | 10,00'];
    const p = [[...TETE(1, 1), ...CHANTIER, ...bon(1, 300001), ...bon(2, 300002), 'SOUS TOTAL CHANTIER | 10 M3 | 1 290,00', 'VOLUME TOTAL CLIENT + TOTAL HT | 10 M3 | 1 290,00',
      'A PAYER TTC | 1 548,00 EUR', '1 | 20,00 | 1 290,00 | 258,00 | 1 548,00']];
    const { cadres, d } = await cadresDe(p);
    assert.deepEqual(d.bons.map((b) => [b.premiere_ligne, b.derniere_ligne]), [[1, 6], [7, 12]]);
    const deLigne = cadres.filter((c) => c.nature === 'ligne').sort((a, b) => a.position - b.position);
    assert.deepEqual(deLigne.map((c) => c.position), [1, 2, 3, 4, 5, 7, 8, 9, 10, 11]);
    const ys = deLigne.map((c) => c.y);
    assert.deepEqual([...ys].sort((a, b) => a - b), ys, 'dans l\'ordre de lecture');
    const bl2 = cadres.find((c) => c.nature === 'bl' && c.position === 7).y;
    assert.ok(deLigne.filter((c) => c.position < 7).every((c) => c.y < bl2), 'les lignes du premier bon au-dessus du second bon');
    assert.ok(deLigne.filter((c) => c.position > 7).every((c) => c.y > bl2), 'les lignes du second bon sous sa rangée, jamais chez le voisin');
  });
  test('L10.4 preuve non tenue (une ligne de moins, un montant ou une désignation différents) : repli, exactement la règle commune ; jumelles sans zone prouvée : jamais le cadre du voisin', async () => {
    const { p, lignes, d } = await cadresDe(FACTURE());
    const sans = { numero: d.numero, fournisseur: { siren: SIREN } };
    const variantes = [lignes.slice(0, -1), lignes.map((l) => (l.position === 2 ? { ...l, montant_ht: 21 } : l)), lignes.map((l) => (l.position === 3 ? { ...l, designation: 'AUTRE' } : l))];
    for (const v of variantes) {
      assert.deepEqual(repererFacture({ pages: p.pages_positionnees, lignes: v, extraction: sans, numero: d.numero }),
        repererFacture({ pages: p.pages_positionnees, lignes: v, extraction: sans, numero: d.numero, regles: sansRegle }));
    }
    // Deux bons jumeaux, preuve de la règle cassée (une ligne lue en moins) et bons non lus par le code : aucune ligne jumelle ne reçoit une rangée de l'autre bon.
    const bon = (j, n) => [`0${j}/06 SITE AB | ${n} BETON ESSAI | 5 M3 | 100,00 | 500,00 | 1`, 'Surcharge energie | 5 M3 | 4,00 | 20,00'];
    const q = [[...TETE(1, 1), ...CHANTIER, ...bon(1, 300001), ...bon(2, 300002), 'SOUS TOTAL CHANTIER | 10 M3 | 1 040,00', 'VOLUME TOTAL CLIENT + TOTAL HT | 10 M3 | 1 040,00',
      'A PAYER TTC | 1 248,00 EUR', '1 | 20,00 | 1 040,00 | 208,00 | 1 248,00']];
    const pq = await lirePdf(pdf({ rangees: q }), { positions: true });
    const lu = pourReperes(doc(q)).lignes.slice(0, 3);
    const c = repererFacture({ pages: pq.pages_positionnees, lignes: lu, extraction: { numero: '9000000001', fournisseur: { siren: SIREN } }, numero: '9000000001' }).filter((x) => x.nature === 'ligne');
    assert.ok(!c.some((x) => x.position === 2), 'la surcharge jumelle n\'a pas de cadre sans preuve');
  });
  test('L10.5 facture de l\'ancien format lue par l\'IA (SIREN reconnu) : cadres identiques à ceux d\'avant ; autre SIREN : identiques aussi', async () => {
    const ancien = [[`RCS ${ESPACE} VILLETEST`, 'Nº DE FACTURE | 9000000001', 'CHANTIER : CHANTIER ESSAI', '05 | SITE AB | 100001 | BETON ESSAI | 5 | M3 | 100,00 | 500,00', 'NET A PAYER | 600,00']];
    const p = await lirePdf(pdf({ rangees: ancien }), { positions: true });
    const lignes = [{ position: 1, reference_fournisseur: '100001', designation: 'BETON ESSAI', quantite: 5, montant_ht: 500 }];
    for (const siren of [SIREN, '000000000']) {
      const extraction = { numero: '9000000001', lecture: 'ia', regle_fournisseur: null, fournisseur: { siren } };
      assert.deepEqual(repererFacture({ pages: p.pages_positionnees, lignes, extraction, numero: '9000000001' }),
        repererFacture({ pages: p.pages_positionnees, lignes, extraction, numero: '9000000001', regles: sansRegle }));
    }
  });
  test('L10.6 facture du format récent lue par l\'IA avec les mêmes lignes : la preuve tient, mêmes cadres de lignes ; pas de cadre de bon (bons non lus par le code)', async () => {
    const { p, lignes, d, cadres } = await cadresDe(FACTURE());
    const ia = { numero: d.numero, lecture: 'ia', regle_fournisseur: null, fournisseur: { siren: SIREN } };
    const parIa = repererFacture({ pages: p.pages_positionnees, lignes, extraction: ia, numero: d.numero });
    assert.deepEqual(parIa.filter((c) => c.nature === 'ligne'), cadres.filter((c) => c.nature === 'ligne'));
    assert.equal(parIa.filter((c) => c.nature === 'bl').length, 0);
  });
});

describe('L12 et L13. Réglages et écran', () => {
  test('L12.1 règles décrites ; consigne valable pour tous les formats (aucun mot propre à une mise en page)', () => {
    const x = decrireReglesFournisseurs().find((r) => r.id === 'lafarge');
    assert.equal(x.lecture_par_code, true);
    for (const c of ['reconnaissance', 'lecture_par_code', 'type', 'pages_ignorees', 'totaux', 'bons', 'chantier', 'lignes_du_bon', 'eco_participation', 'indicateurs_beton', 'cout_facturation', 'format_ancien', 'cadres_lignes', 'cadres_bons', 'consigne_ia']) {
      assert.ok(x.regles.some((r) => r.code === c), c);
    }
    assert.match(REGLE.consigne, /bloc de plusieurs lignes/);
    // « FACTURE Nº » est permis depuis LAF2-av : cité seulement comme exemple de titre à recopier (phrase mesurée sur de vraies factures).
    assert.doesNotMatch(REGLE.consigne, /Chantier:|SOUS TOTAL|VOLUME TOTAL/);
  });
  test('L13.1 titre d\'un bon à l\'écran : « BL n° … · jj/mm · Chantier : … » ; la facture a des bons lisibles', () => {
    assert.equal(titreBon(doc().bons[0]), 'BL n° 100001 · 05/06 · Chantier : 99999 CHANTIER ESSAI DU TEST');
    assert.ok(FOURNISSEURS_AVEC_BONS.regles.includes('lafarge'));
    assert.ok(aDesBonsLisibles({ extraction: { regle_fournisseur: 'lafarge' } }));
  });
});

describe('L14. Abstentions ajoutées après relecture', () => {
  const remplacer = (de, par) => FACTURE().map((p) => p.map((r) => (r === de ? par : r)));
  test('L14.1 un second « Chantier: » sans « SOUS TOTAL CHANTIER » avant lui : abstention', () => {
    const p = FACTURE();
    p[0] = p[0].flatMap((r) => (r === BON2[0] ? ['Chantier: AUTRE CHANTIER', '2 Rue Deux', '99998 Villedeux', r] : [r]));
    assert.deepEqual(REGLE.lire(p).documents, []);
  });
  test('L14.2 une rangée entre le nom et le code postal qui ne commence pas par un chiffre : chantier non donné, lignes lues quand même', () => {
    const p = FACTURE().map((pg) => pg.map((r) => (r === '1 Rue Inventée' ? 'Rue Inventée' : r)));
    const d = doc(p);
    assert.ok(d, 'la lecture ne tombe pas');
    assert.equal(d.lu.lignes.length, 13);
    assert.ok(d.bons.length === 3 && d.bons.every((b) => b.chantier === null && b.adresse_chantier === null));
  });
  test('L14.3 un N° de bon collé au libellé : 5 chiffres au moins, sinon abstention ; dans sa propre cellule, 4 chiffres suffisent', () => {
    assert.deepEqual(REGLE.lire(remplacer(BON1[0], '05/06 SITE AB | 1001 BETON ESSAI C25/30 | 150 20 | - | 29 | GWR2 | 5 M3 | 100,00 | 500,00 | 1')).documents, []);
    assert.equal(REGLE.rangeeDeBon('05/06 SITE AB | 1001 BETON ESSAI | 5 M3 | 100,00 | 500,00 | 1'), null);
    const d = doc(remplacer(BON2[0], '06/06 | SITE CD | 1002 | BETON ESSAI C25/30 | 140 30 | - | 39 | GWR3 | 10 M3 | 100,00 | 1 000,00 | 1'));
    assert.equal(d.bons[1].numero, '1002');
  });
  test('L14.4 un montant au milieu d\'une rangée de forme inconnue : abstention ; un code collé à des lettres (« CL0,40 ») n\'est pas un montant', () => {
    const p = FACTURE();
    p[0] = p[0].flatMap((r) => (r === BON1[1] ? ['Remise exceptionnelle 5,00 accordée', r] : [r]));
    assert.deepEqual(REGLE.lire(p).documents, []);
    const q = FACTURE();
    q[0] = q[0].flatMap((r) => (r === BON1[1] ? ['Note : béton CL0,40 demandé', r] : [r]));
    assert.ok(doc(q), 'du texte libre sans montant ne fait pas abstenir');
  });
  test('L14.5 une date de bon impossible (jour 32, mois 13) : jamais un bon, abstention', () => {
    assert.deepEqual(REGLE.lire(remplacer(BON1[0], BON1[0].replace('05/06', '32/06'))).documents, []);
    assert.deepEqual(REGLE.lire(remplacer(BON1[0], BON1[0].replace('05/06', '05/13'))).documents, []);
    assert.equal(REGLE.rangeeDeBon(BON1[0].replace('05/06', '00/06')), null);
  });
});

// LAF2 : un scan (aucun texte) reconnu par le SIREN de sa première lecture est relu UNE fois avec la consigne du fournisseur. Lectures INVENTÉES.
describe('LS. Scans relus une fois avec la consigne', () => {
  // `frais` : la première lecture range la surcharge en « frais » (quantité et prix vidés par le moteur), comme la relecture sans la phrase de la consigne.
  const LU = ({ frais = false, ...plus } = {}) => ({
    fournisseur: 'Fournisseur Exemple', siret: `${SIREN}00011`, siren: SIREN, numero: '9000000001', date: '2026-06-30', echeance: '2026-08-15',
    total_ht: 130, total_tva: 26, total_ttc: 156, destinataire: { nom: 'Client Exemple', siren: '999999999' },
    lignes: [
      { designation: 'BETON ESSAI', quantite: 1, unite: 'M3', prix_unitaire_ht: 100, total_ht: 100, taux_tva: 20, bon_livraison: '100001' },
      { designation: 'Surcharge energie', quantite: 5, unite: 'M3', prix_unitaire_ht: 4, total_ht: 20, taux_tva: 20, bon_livraison: '100001', ...(frais ? { frais: true } : {}) },
      { designation: 'Eco-participation', quantite: 5, unite: 'M3', prix_unitaire_ht: 2, total_ht: 10, taux_tva: 20, bon_livraison: '100001', frais: true },
    ],
    ...plus,
  });
  const scan = (client) => lireFacture({ fichier: { nom: 'f.pdf', octets: pdf({ texte: '' }) }, client, espace: { siren: '999999999', noms: ['Client Exemple'] } });
  const texteEnvoye = (d) => d.messages[0].content.find((x) => x.type === 'text')?.text ?? '';
  const prix = (lu) => lu.lignes.map((l) => [l.quantite, l.prix_unitaire_ht, l.montant_ht]);
  const forme = () => mettreEnForme(LU(), { espace: { siren: '999999999' } });

  test('LS-1 un scan dont la lecture donne ce SIREN : règle reconnue, relu UNE fois avec la consigne (2 appels), étape de coût distincte', async () => {
    assert.equal(regleDuScanLu(forme())?.id, 'lafarge');
    assert.equal(regleDuScanLu(mettreEnForme(LU({ siren: null, siret: null }), { espace: {} })), null, 'sans SIREN lu : jamais reconnu');
    const client = faux(LU({ frais: true }), LU());
    const lu = await scan(client);
    assert.equal(client.vus.length, 2);
    assert.ok(!texteEnvoye(client.vus[0]).includes(REGLE.consigne));
    assert.ok(texteEnvoye(client.vus[1]).includes(REGLE.consigne));
    assert.deepEqual([lu.regle_fournisseur, lu.appels.map((a) => a.etape)], ['lafarge', ['lecture', 'lecture_regle']]);
  });
  test('LS-2 fournisseur et client inversés, fournisseur écarté ou douteux : jamais de relecture', () => {
    const { extraction } = forme().scan;
    for (const k of ['inversion', 'fournisseur_ecarte', 'fournisseur_doute']) assert.equal(regleDuScanLu({ scan: { extraction: { ...extraction, [k]: 'x' } } }), null, k);
  });
  test('LS-3 la même règle sans `relireLesScans` : jamais reconnue', () => {
    assert.equal(regleDuScanLu(forme(), REGLES_FOURNISSEURS.map((r) => (r.id === 'lafarge' ? { ...r, relireLesScans: false } : r))), null);
  });
  test('LS-4 un PDF à texte est toujours lu par le code : aucune relecture (`lecture_regle`)', async () => {
    const lu = await lire(FACTURE());
    assert.equal(lu.scan.extraction.lecture, 'code');
    assert.ok(!lu.appels.some((a) => a.etape === 'lecture_regle'));
  });
  test('LS-5 relecture fausse, ou autre numéro, autre date, autre total : la première lecture reste, avec l\'avertissement', async () => {
    for (const plus of [{ total_ht: 999 }, { numero: '9000000002' }, { date: '2026-06-29' }, { total_ht: 120, total_tva: 24, total_ttc: 144, lignes: LU().lignes.slice(0, 2) }]) {
      const lu = await scan(faux(LU({ frais: true }), LU(plus)));
      assert.deepEqual([lu.scan.numero, lu.scan.date_facture, lu.scan.montant_ht, lu.lignes.length], ['9000000001', '2026-06-30', 130, 3], JSON.stringify(plus));
      assert.deepEqual(prix(lu)[1], [null, null, 20]);
      assert.ok(lu.avertissements.includes('relecture_scan_non_retenue'));
    }
  });
  test('LS-6 la règle « scans relus » est décrite dans les Réglages', () => {
    assert.ok(decrireReglesFournisseurs().find((r) => r.id === 'lafarge').regles.some((r) => r.code === 'scans_relus'));
  });
  test('LS-9 la consigne : les lignes d\'un bon ne sont jamais des frais, avec quantité et prix ; la relecture gardée les remplit', async () => {
    assert.match(REGLE.consigne, /surcharge énergie, contribution environnementale, voyage incomplet, temps d'immobilisation, pompe\) sont des lignes ordinaires, jamais des frais : "frais": false/);
    const lu = await scan(faux(LU({ frais: true }), LU()));
    assert.deepEqual(prix(lu).slice(0, 2), [[1, 100, 100], [5, 4, 20]]);
  });
  test('LS-10 l\'éco-participation reste un frais : montant gardé, sans quantité ni prix, même après la relecture', async () => {
    assert.match(REGLE.consigne, /Seules l'éco-participation et les frais de facturation restent des frais\./);
    const lu = await scan(faux(LU({ frais: true }), LU()));
    assert.deepEqual(prix(lu)[2], [null, null, 10]);
  });
});

// LAF2-av : un avoir scanné, imprimé sans signe moins, est rangé en avoir seulement sur la preuve de son titre imprimé. Lectures INVENTÉES.
describe('AV. Avoir scanné : la preuve imprimée', () => {
  const NUMERO = 'AV00000001';
  const LIGNE = { designation: 'BETON ESSAI', quantite: 1, unite: 'M3', prix_unitaire_ht: 100, total_ht: 100, taux_tva: 20 };
  const LU = (plus = {}) => ({ fournisseur: 'Fournisseur Exemple', siret: `${SIREN}00011`, siren: SIREN, numero: NUMERO, date: '2026-06-01', total_ht: 100, total_tva: 20, total_ttc: 120,
    destinataire: { nom: 'Client Exemple', siren: '999999999' }, lignes: [{ ...LIGNE }], ...plus });
  const NEGATIF = { total_ht: -100, total_tva: -20, total_ttc: -120 };
  const PREUVE = { titre_document: `AVOIR Nº ${NUMERO}`, mention_net: 'NET A VOTRE CREDIT' };
  const AVOIR = (plus = {}) => LU({ ...NEGATIF, ...PREUVE, ...plus });
  const FAUSSE = { total_ttc: 999 };   // une première lecture qui ne tombe pas juste
  const scan = (premiere, seconde, regles) => lireFacture({ fichier: { nom: 'f.pdf', octets: pdf({ texte: '' }) }, client: faux(premiere, seconde), espace: { siren: '999999999', noms: ['Client Exemple'] }, ...(regles ? { regles } : {}) });
  const avecRegle = (plus) => REGLES_FOURNISSEURS.map((r) => (r.id === 'lafarge' ? { ...r, ...plus } : r));
  const SANS_CROCHET = avecRegle({ prouveAvoir: undefined });
  const totaux = (lu) => [lu.scan.montant_ht, lu.scan.montant_tva, lu.scan.montant_ttc];
  const estAvoir = (lu, quoi) => {
    assert.deepEqual([lu.scan.type_document, lu.regle_fournisseur, ...totaux(lu)], ['avoir', 'lafarge', 100, 20, 120], quoi);
    assert.ok(lu.avertissements.includes('relecture_scan_avoir') && !lu.avertissements.includes('relecture_scan_non_retenue'), quoi);
    assert.ok(lu.scan.extraction.avertissements.includes('relecture_scan_avoir'), quoi);
  };
  const resteFacture = (lu, quoi) => {
    assert.deepEqual([lu.ok, lu.scan.type_document, lu.scan.numero, lu.scan.date_facture, lu.regle_fournisseur], [true, 'facture', NUMERO, '2026-06-01', null], quoi);
    assert.ok(lu.avertissements.includes('relecture_scan_non_retenue') && !lu.avertissements.includes('relecture_scan_avoir'), quoi);
  };

  test('AV-1 première lecture facture, relecture avoir avec ses deux mentions : rangé en avoir, montants positifs, avertissement, copies gardées dans l\'analyse', async () => {
    const lu = await scan(LU(), AVOIR());
    estAvoir(lu);
    assert.deepEqual(lu.lignes.map((l) => [l.quantite, l.prix_unitaire_ht, l.montant_ht]), [[1, 100, 100]]);
    assert.deepEqual([lu.scan.extraction.titre_document, lu.scan.extraction.mention_net], [PREUVE.titre_document, PREUVE.mention_net]);
  });
  test('AV-2 relecture négative SANS preuve : la facture reste une facture', async () => {
    for (const plus of [{ titre_document: undefined, mention_net: undefined }, { titre_document: `FACTURE Nº ${NUMERO}` }, { titre_document: 'FACTURE D\'AVOIR' }, { titre_document: 'AVOIR', mention_net: 'NET A PAYER' },
      { titre_document: null, mention_net: 'CREDIT' }, { titre_document: ['AVOIR'], mention_net: { t: 'CREDIT' } }, { titre_document: 1, mention_net: true }]) {
      const lu = await scan(LU(), AVOIR(plus));
      resteFacture(lu, JSON.stringify(plus));
      assert.deepEqual(totaux(lu), [100, 20, 120]);
    }
  });
  test('AV-3 preuve vraie mais autre numéro, autre date ou un autre montant : la première lecture reste', async () => {
    const ligne = (n) => [{ ...LIGNE, prix_unitaire_ht: n, total_ht: n }];
    for (const plus of [{ numero: 'AV00000002' }, { date: '2026-06-02' }, { total_ht: -90, total_tva: -30, lignes: ligne(90) }, { total_tva: -10, total_ttc: -110 }, { total_ht: -90, total_ttc: -110, lignes: ligne(90) },
      { total_ht: -90 }, { total_tva: -10 }, { total_ttc: -110 }]) resteFacture(await scan(LU(), AVOIR(plus)), JSON.stringify(plus));
  });
  test('AV-4 sens inverse : un avoir ne redevient jamais une facture', async () => {
    const lu = await scan(LU(NEGATIF), LU({ titre_document: `FACTURE Nº ${NUMERO}`, mention_net: 'NET A PAYER' }));
    assert.deepEqual([lu.scan.type_document, lu.regle_fournisseur], ['avoir', null]);
    assert.ok(lu.avertissements.includes('relecture_scan_non_retenue'));
  });
  test('AV-5 première lecture qui ne tombe pas juste : avoir refusé sans preuve, gardé avec preuve (les deux codes si le numéro change aussi)', async () => {
    resteFacture(await scan(LU(FAUSSE), AVOIR({ titre_document: null })));
    estAvoir(await scan(LU(FAUSSE), AVOIR()));
    const autre = await scan(LU({ ...FAUSSE, numero: 'AV00000009' }), AVOIR());
    estAvoir(autre);
    assert.ok(autre.avertissements.includes('relecture_scan_autre_numero'));
  });
  test('AV-6 une vraie facture relue : facture, relecture gardée, aucun avertissement de relecture', async () => {
    const lu = await scan(LU(), LU({ titre_document: `FACTURE Nº ${NUMERO}`, mention_net: 'A PAYER TTC' }));
    assert.deepEqual([lu.scan.type_document, lu.regle_fournisseur, lu.avertissements.filter((a) => a.startsWith('relecture_scan'))], ['facture', 'lafarge', []]);
  });
  test('AV-7 `prouveAvoir` en panne, ou qui rend autre chose que `true` : pas de preuve, aucune erreur levée', async () => {
    for (const prouveAvoir of [() => { throw new Error('panne'); }, () => 'oui', () => undefined]) {
      for (const premiere of [LU(), LU(FAUSSE)]) resteFacture(await scan(premiere, AVOIR(), avecRegle({ prouveAvoir })));
    }
  });
  test('AV-8 règle SANS `prouveAvoir` : le comportement d\'avant (refusée si la première est juste, gardée sinon, sans avertissement d\'avoir)', async () => {
    resteFacture(await scan(LU(), AVOIR(), SANS_CROCHET));
    const lu = await scan(LU(FAUSSE), AVOIR(), SANS_CROCHET);
    assert.deepEqual([lu.scan.type_document, lu.regle_fournisseur, lu.avertissements.filter((a) => a.startsWith('relecture_scan'))], ['avoir', 'lafarge', []]);
  });
  test('AV-9 `relecture_scan_avoir` est un code du moteur : l\'IA ne peut jamais le donner', () => {
    const piege = { avertissementsIa: ['relecture_scan_avoir', 'annulee_remplacee'] };
    assert.deepEqual(lectureDeclaree(piege, { avertissements: piege.avertissementsIa }).avertissements, ['annulee_remplacee']);
  });
  test('AV-10 `prouveAvoir` : table de vérité, consigne et clés lues', () => {
    const CREDIT = 'NET A VOTRE CREDIT TTC';
    for (const [titre, net] of [['AVOIR Nº 1', CREDIT], ['AVOIR N° 1', CREDIT], ['Avoir nº 1', 'net à votre crédit'], ['  AVOIR   Nº 1', 'NET  A VOTRE   CREDIT'], ['AVOIR', CREDIT],
      ['AVOIR Nº 1 Facture Ref. Nº 2', CREDIT], ['Avoir n° 1 facture réf n° 2', CREDIT], ['AVOIR Nº 1\nFacture  Ref. Nº 2', CREDIT]]) assert.equal(REGLE.prouveAvoir({ titre_document: titre, mention_net: net }), true, `${titre} / ${net}`);
    for (const [titre, net] of [['AVOIR SUR FACTURE Nº 2', CREDIT], ['FACTURE Nº 1 Facture Ref. Nº 2', CREDIT], ['Facture Ref. Nº 2 AVOIR Nº 1', CREDIT], ['AVOIRS', CREDIT], ['AVOIRE Nº 1', CREDIT], ['FACTURE D\'AVOIR', CREDIT], ['', CREDIT],
      ['AVOIR Nº 1', 'CREDIT A PAYER'], ['AVOIR Nº 1', 'A PAYER TTC'], ['AVOIR Nº 1', 'Montant TTC'], ['AVOIR Nº 1', 'CREDITS'], ['AVOIR Nº 1', '']]) assert.equal(REGLE.prouveAvoir({ titre_document: titre, mention_net: net }), false, `${titre} / ${net}`);
    for (const j of [null, undefined, {}, []]) assert.equal(REGLE.prouveAvoir(j), false);
    assert.ok(REGLE.consigne.includes('"total_ht", "total_tva" et "total_ttc" NÉGATIFS, même si la page les imprime sans signe ; quantités, prix et montants des lignes positifs, tels qu\'imprimés. Une facture : totaux positifs, toujours.'));
    assert.deepEqual(REGLE.clesLues.map((c) => c.cle), ['titre_document', 'mention_net']);
    assert.deepEqual(lectureDeclaree(REGLE, PREUVE).cles, PREUVE, 'aucune des deux clés n\'est réservée au moteur');
  });
  test('AV-11 écran : une mention en petit quand l\'addition tombe juste, sinon la phrase d\'alerte', () => {
    const f = (somme, codes = ['relecture_scan_avoir']) => controleLignes({ type_document: 'avoir', lignes_etat: somme === 100 ? 'lues' : 'somme_ecart', montant_ht: 100, lignes_somme_ht: somme, extraction: { lecture: 'ia', regle_fournisseur: 'lafarge', avertissements: codes } }, [{ position: 1 }]);
    const ok = f(100);
    assert.equal(ok.etat, 'ok');
    assert.ok(ok.phrase.includes(MENTION_RELECTURE_AVOIR));
    for (const k of [f(90), f(100, ['relecture_scan_avoir', 'relecture_scan_autre_numero'])]) {
      assert.notEqual(k.etat, 'ok');
      assert.ok(k.phrase.includes(PHRASE_RELECTURE_AVOIR));
    }
    assert.ok(!f(100, []).phrase.includes('avoir d\'après'));
  });
  test('AV-12 la règle « avoir scanné » est décrite dans les Réglages', () => {
    assert.ok(decrireReglesFournisseurs().find((r) => r.id === 'lafarge').regles.some((r) => r.code === 'avoir_scanne'));
  });
  test('AV-14 lignes d\'un avoir prouvé toutes en négatif : rangées en positif, la réponse de l\'IA n\'est pas modifiée', async () => {
    const variantes = [[{ ...LIGNE, total_ht: -100 }], [{ ...LIGNE, total_ht: -100, quantite: -1 }], [{ ...LIGNE, total_ht: '-100,00', quantite: '-1', prix_unitaire_ht: -100 }],
      [{ ...LIGNE, total_ht: -60, prix_unitaire_ht: 60 }, { ...LIGNE, designation: 'POMPE ESSAI', total_ht: -40, quantite: -1, prix_unitaire_ht: 40 }, { ...LIGNE, designation: 'LIGNE A ZERO', total_ht: 0, prix_unitaire_ht: 0 }]];
    for (const lignes of variantes) {
      const reponse = AVOIR({ lignes });
      const avant = structuredClone(reponse);
      const lu = await scan(LU(), reponse);
      estAvoir(lu, JSON.stringify(lignes));
      assert.equal(lu.lignes.length, lignes.length);
      assert.ok(lu.lignes.every((l) => l.montant_ht >= 0 && l.quantite > 0 && l.prix_unitaire_ht >= 0), JSON.stringify(lu.lignes));
      assert.deepEqual(reponse, avant);
    }
  });
  test('AV-15 signes mêlés : relecture refusée ; règle sans `prouveAvoir` : les lignes négatives ne sont jamais retournées', async () => {
    const melees = [{ ...LIGNE, total_ht: -150, prix_unitaire_ht: 150 }, { ...LIGNE, designation: 'POMPE ESSAI', total_ht: 50, prix_unitaire_ht: 50 }];
    for (const premiere of [LU(), LU(FAUSSE)]) resteFacture(await scan(premiere, AVOIR({ lignes: melees })));
    const lu = await scan(LU(FAUSSE), AVOIR({ lignes: [{ ...LIGNE, total_ht: -100 }] }), SANS_CROCHET);
    assert.deepEqual([lu.scan.type_document, lu.lignes[0].montant_ht], ['avoir', -100]);
  });
  test('AV-17 frais de pied négatifs d\'un avoir prouvé : retournés comme les lignes ; signes mêlés ou addition fausse : refusée ; réponse de l\'IA intacte', async () => {
    const frais = (m) => [{ designation: 'FRAIS ESSAI', total_ht: m, taux_tva: 20 }];
    const l = (m) => [{ ...LIGNE, total_ht: m, prix_unitaire_ht: 90 }];
    for (const plus of [{ lignes: l(90), frais_pied: frais(-10) }, { lignes: l(-90), frais_pied: frais(-10) }, { lignes: l(-90), frais_pied: frais('-10,00') }, { lignes: l(90), frais_pied: frais(10) },
      { lignes: l(-90), frais_pied: [...frais(-10), { designation: 'Total TVA', total_ht: 20 }] }]) {
      const reponse = AVOIR(plus);
      const avant = structuredClone(reponse);
      const lu = await scan(LU(), reponse);
      estAvoir(lu, JSON.stringify(plus));
      assert.deepEqual(lu.lignes.map((x) => x.montant_ht), [90, 10], JSON.stringify(plus));
      assert.deepEqual(reponse, avant);
    }
    const seuls = await scan(LU(), AVOIR({ lignes: [], frais_pied: frais(-100) }));   // les frais sont la seule ligne : montant positif
    estAvoir(seuls);
    assert.deepEqual(seuls.lignes.map((x) => x.montant_ht), [100]);
    for (const plus of [{ lignes: l(90), frais_pied: [...frais(-20), { designation: 'PORT ESSAI', total_ht: 10 }] }, { lignes: l(110), frais_pied: frais(-10) }]) resteFacture(await scan(LU(), AVOIR(plus)), JSON.stringify(plus));
    const sans = await scan(LU(FAUSSE), AVOIR({ lignes: [], frais_pied: frais(-100) }), SANS_CROCHET);
    assert.deepEqual(sans.lignes.map((x) => x.montant_ht), [-100]);
  });
  test('AV-16 le titre qui porte aussi « Facture Ref. » : un avoir reste un avoir, une facture reste une facture', async () => {
    estAvoir(await scan(LU(), AVOIR({ titre_document: `AVOIR Nº ${NUMERO} Facture Ref. Nº FA00000001` })));
    const lu = await scan(LU(), LU({ titre_document: 'FACTURE Nº FA00000001 Facture Ref. Nº FA00000002', mention_net: 'NET A PAYER' }));
    assert.deepEqual([lu.scan.type_document, lu.avertissements.includes('relecture_scan_avoir')], ['facture', false]);
  });
});
