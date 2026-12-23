// L'ancienne mise en page d'un fournisseur de béton (avant avril 2026), lue par le code (23/12/2026). Tout est INVENTÉ (sites, chantier, numéros, montants), de la même FORME que ses factures ; le SIREN vient
// de la règle. Ces tests gardent de casser : la qualité de la lecture se juge sur de vraies factures, hors dépôt.
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { pdf } from './_pdf-essai.js';
import { lireFacture } from '../functions/src/base/lecture-factures/moteur.js';
import { REGLES_FOURNISSEURS } from '../functions/src/base/lecture-factures/fournisseurs/index.js';

const REGLE = REGLES_FOURNISSEURS.find((r) => r.id === 'lafarge');
const SIREN = REGLE.sirens[0];
const ESPACE = `${SIREN.slice(0, 3)} ${SIREN.slice(3, 6)} ${SIREN.slice(6)}`;
const TETE = (n) => ['CLIENT ESSAI', 'FACTURE EN EURO', 'BONS | DU 01/06/25 AU 30/06/25', 'Nº DE FACTURE | 900000001', 'DATE FACTURE | 30/06/25', `PAGE : ${n}`, 'QUANTITE | QUANTITE | MONTANT', 'JOUR'];
const PIED = [`${ESPACE} RCS Villetest - Siret ${ESPACE} 00011 - APE 0000Z`, 'Conditions de ventes, voir au verso. | * = code T.V.A.'];
const PAGE1 = ['CHANTIER : RESIDENCE | ESSAI', 'VILLETEST | 1 | RUE | INVENTEE', 'R:',
  '05 | SITA | 100001 | BETON ESSAI | C25/30 | 42,5N | 4,00 | M3 | 100,00 | 400,00 | 1',
  '8X4.GOULOTTE | AA001AA | 4,00 | M3',
  'ECO-PARTICIPATION | PMCB | BPE | 4,00 | M3 | 1,50 | 6,00 | 1',
  '06 | SITB | 100002 | LOCATION CAMION',
  'BB002BB | 1,00 | P | 150,00 | 150,00 | 1',
  '- | A REPORTER | - | 556,00', 'F.F.'];
const PAGE2 = ['- REPORT | - | 556,00',
  'BETON ESSAI | C25/30 | 5,00 | M3 | 200,00 | 1000,00 | 1',
  'VILLETEST',
  '8X4.GOULOTTE | BB002BB | 5,00 | M3',
  'TOTAL | CHANTIER | 9,00 | M3',
  '(T14) | CONTRIBUTION | ENVIRONNEMENTALE | 9,00 | 4,00 | 36,00 | 1',
  'TOTAL | HORS | TAXE | 1592,00',
  'REGLEMENT PAR VIREMENT | DATE DE PAIEMENT :15/08/25 | F.F. | 8,00',
  '1 | 20,00 | 1600,00 | 320,00 | 1920,00', '1920,00 | EUR'];
const FACTURE = ({ p1 = PAGE1, p2 = PAGE2 } = {}) => [[...TETE(1), ...p1, ...PIED], ['Conditions générales de vente', 'pénalité de 40,00 euros'], [...TETE(2), ...p2, ...PIED]];
const doc = (f = FACTURE()) => REGLE.lire(f).documents[0] ?? null;
const change = (de, vers) => FACTURE().map((p) => p.map((r) => (r === de ? vers : r)));

describe('LA. Ancienne mise en page du béton, lue par le code', () => {
  test('LA-1 en-tête, totaux, lignes avec quantité et prix ; le camion n\'est pas une ligne ; un libellé seul prend les nombres d\'après', () => {
    const d = doc();
    assert.deepEqual([d.numero, d.avoir, d.lu.date, d.lu.echeance, d.lu.siret, d.lu.total_ht, d.lu.total_tva, d.lu.total_ttc], ['900000001', false, '2025-06-30', '2025-08-15', `${SIREN}00011`, 1600, 320, 1920]);
    assert.deepEqual(d.lu.lignes.map((l) => [l.designation, l.quantite, l.unite, l.prix_unitaire_ht, l.total_ht, l.taux_tva, l.frais === true]), [
      ['BETON ESSAI C25/30 42,5N', 4, 'M3', 100, 400, 20, false],
      ['ECO-PARTICIPATION PMCB BPE', 4, 'M3', 1.5, 6, 20, true],
      ['LOCATION CAMION', 1, 'P', 150, 150, 20, false],
      ['BETON ESSAI C25/30', 5, 'M3', 200, 1000, 20, false],
      ['(T14) CONTRIBUTION ENVIRONNEMENTALE', 9, null, 4, 36, 20, false],
      ['F.F.', null, null, null, 8, 20, true]]);
  });
  test('LA-2 les bons : numéro, date (le mois vient de la période), chantier et adresse ; un bon continue sur la page d\'après ; contribution et frais hors bon', () => {
    assert.deepEqual(doc().bons.map((b) => [b.numero, b.date, b.site, b.chantier, b.adresse_chantier, b.premiere_ligne, b.derniere_ligne]), [
      ['100001', '2025-06-05', 'SITA', 'RESIDENCE ESSAI', 'VILLETEST 1 RUE INVENTEE', 1, 2], ['100002', '2025-06-06', 'SITB', 'RESIDENCE ESSAI', 'VILLETEST 1 RUE INVENTEE', 3, 4]]);
  });
  test('LA-3 au moindre doute, rien : report, total, produit ou quantité du camion faux, rangée chiffrée inconnue, jour ambigu, page qui manque, autre numéro, vendeur absent, avoir', () => {
    const non = (f, quoi) => assert.equal(doc(f), null, quoi);
    non(change('- REPORT | - | 556,00', '- REPORT | - | 556,01'), 'report');
    non(change('- | A REPORTER | - | 556,00', '- | A REPORTER | - | 555,99'), 'à reporter');
    non(change('TOTAL | HORS | TAXE | 1592,00', 'TOTAL | HORS | TAXE | 1592,01'), 'total');
    non(change('1920,00 | EUR', '1920,01 | EUR'), 'TTC');
    non(change('BB002BB | 1,00 | P | 150,00 | 150,00 | 1', 'BB002BB | 2,00 | P | 150,00 | 150,00 | 1'), 'produit');
    non(change('8X4.GOULOTTE | AA001AA | 4,00 | M3', '8X4.GOULOTTE | AA001AA | 3,00 | M3'), 'camion');
    non(change('VILLETEST', 'SUPPLEMENT | 12,00'), 'rangée chiffrée');
    non(change('R:', 'AUTRE'), 'fin du chantier');
    non(FACTURE().map((p) => p.map((r) => r.replace('DU 01/06/25', 'DU 01/05/25'))), 'le 5 mai ou le 5 juin');
    non(FACTURE().slice(0, 2), 'page 2 absente');
    non([FACTURE()[2], FACTURE()[0]], 'pages dans le désordre');
    non(FACTURE().map((p, i) => (i === 2 ? p.map((r) => r.replace('900000001', '900000002')) : p)), 'autre numéro');
    non(FACTURE().map((p) => p.filter((r) => !r.includes('RCS'))), 'vendeur');
    non(FACTURE().map((p) => p.map((r) => r.replace('FACTURE EN EURO', 'AVOIR EN EURO'))), 'avoir');
    non(FACTURE({ p1: PAGE1.map((r) => (r.startsWith('BB002BB') ? 'TEXTE LIBRE' : r)) }), 'libellé sans nombres');
  });
  test('LA-6 le véhicule n\'est pas dans le nom de la prestation : plaque et type retirés de leur rangée ; un type écrit dans le libellé reste ; montants, bons et cadres ne changent pas', () => {
    const LIBELLE = '06 | SITB | 100002 | LOCATION CAMION'; const NOMBRES = 'BB002BB | 1,00 | P | 150,00 | 150,00 | 1';
    const avec = (libelle, nombres) => FACTURE({ p1: PAGE1.flatMap((r) => (r === LIBELLE ? libelle : r === NOMBRES ? nombres : r)) });
    const cadres = (f) => {
      const rangees = f.flatMap((p, k) => p.map((texte, i) => ({ texte, page: k + 1, y: i })));
      return [...REGLE.cadresDeLignes({ rangees, lignes: doc(f).lu.lignes.map((l, i) => ({ position: i + 1, designation: l.designation, montant_ht: l.total_ht })), cadreDeRangee: (r) => ({ page: r.page, x: 0.1, y: r.y / 100, largeur: 0.8, hauteur: 0.01 }) })];
    };
    const B = '06 | SITB | 100002 | '; const N = '1,00 | P | 150,00 | 150,00 | 1';
    for (const [libelle, nombres, attendu] of [
      [`${B}RETOUR FORFAIT`, `8X4.GOULOTTE | BB002BB | ${N}`, 'RETOUR FORFAIT'],
      [`${B}RETOUR FORFAIT`, `8X4 | CC-003-CC | ${N}`, 'RETOUR FORFAIT'],
      [`${B}LOCATION CAMION 4X4 TOUR`, `BB002BB | ${N}`, 'LOCATION CAMION 4X4 TOUR'],
      [`${B}RETOUR FORFAIT`, `SUITE DU NOM | ${N}`, 'RETOUR FORFAIT SUITE DU NOM'],
      [`${B}RETOUR FORFAIT`, `8X4.GOULOTTE | ${N}`, 'RETOUR FORFAIT 8X4.GOULOTTE'],   // sans plaque : jamais vu, rien n'est retiré
    ]) {
      const f = avec(libelle, nombres); const d = doc(f);
      assert.equal(d.lu.lignes[2].designation, attendu);
      assert.deepEqual([d.lu.lignes.map((l) => l.total_ht), d.bons, cadres(f)], [doc().lu.lignes.map((l) => l.total_ht), doc().bons, cadres(FACTURE())], attendu);
    }
    assert.equal(doc(avec([], `${B}LOCATION CAMION | BB002BB | ${N}`)).lu.lignes[2].designation, 'LOCATION CAMION', 'tout sur une seule rangée');
  });
  test('LA-4 par le moteur, sur un vrai PDF : lue par le code ; l\'IA fermée ne l\'empêche pas ; une ligne sur deux pages garde son bon', async () => {
    const lu = await lireFacture({ fichier: { nom: 'f.pdf', octets: new Uint8Array(pdf({ rangees: FACTURE() })) }, modele: 'aucun', modeleSecours: 'aucun', positions: true, client: { completer: async () => { throw new Error('fermée'); } } });
    assert.deepEqual([lu.ok, lu.scan.extraction.lecture, lu.scan.extraction.regle_fournisseur, lu.scan.montant_ht, lu.lignes.length], [true, 'code', 'lafarge', 1600, 6]);
    assert.deepEqual(lu.scan.extraction.lignes_lues, [400, 6, 150, 1000, 36, 8]);
  });
  test('LA-5 les cadres : une ligne = sa rangée ; aucun pour l\'éco-participation ni « F.F. » ; aucun cadre de bon (le mois n\'est pas imprimé)', () => {
    const rangees = FACTURE().flatMap((p, k) => p.map((texte, i) => ({ texte, page: k + 1, y: i })));
    const lignes = doc().lu.lignes.map((l, i) => ({ position: i + 1, designation: l.designation, montant_ht: l.total_ht }));
    const cadres = REGLE.cadresDeLignes({ rangees, lignes, cadreDeRangee: (r) => ({ page: r.page, x: 0.1, y: r.y / 100, largeur: 0.8, hauteur: 0.01 }) });
    assert.deepEqual([...cadres.keys()], [1, 3, 4, 5]);
    assert.equal(cadres.get(4).page, 3);
    assert.equal(REGLE.blocsDesBons({ rangees, lignes }), null);
  });
});
