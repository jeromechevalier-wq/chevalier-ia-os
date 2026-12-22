// Bons de livraison et repères (cadres jaunes) d'un fournisseur de factures électroniques (Factur-X) : règle PROPRE À CE FOURNISSEUR (fichier de fournisseurs/, visible dans Réglages › Lecture IA ›
// « Règles de lecture »). TOUT est INVENTÉ : SIREN, numéros, noms, textes. Aucune IA, aucun réseau.
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { pdf } from './_pdf-essai.js';
import { lireFacture } from '../functions/src/base/lecture-factures/moteur.js';
import { lireFacturX } from '../functions/src/base/lecture-factures/facturx.js';
import { documentsRelus } from '../functions/src/base/relecture-facture.js';
import { repererFacture } from '../functions/src/base/lecture-factures/reperes.js';
import { REGLES_FOURNISSEURS, reconnaitSiren, regleFacturXDuFournisseur, decrireReglesFournisseurs } from '../functions/src/base/lecture-factures/fournisseurs/index.js';
import fournisseurReel, { creerRegleFournisseurFacturX } from '../functions/src/base/lecture-factures/fournisseurs/fournisseur-facturx.js';

const SIREN = '111222333';   // inventé
const regle = creerRegleFournisseurFacturX({ sirens: [SIREN] });
const REGLES = Object.freeze([regle]);

// ---------- le XML Factur-X inventé : une ligne = [désignation, description, commande du client, montant]
const ligneXml = (n, [nom, description, commande, montant, depeche = '9999999999']) => `<ram:IncludedSupplyChainTradeLineItem><ram:AssociatedDocumentLineDocument><ram:LineID>${n}</ram:LineID></ram:AssociatedDocumentLineDocument>
<ram:SpecifiedTradeProduct><ram:SellerAssignedID>REF${n}</ram:SellerAssignedID><ram:Name>${nom}</ram:Name>${description === null ? '' : `<ram:Description>${description}</ram:Description>`}</ram:SpecifiedTradeProduct>
<ram:SpecifiedLineTradeAgreement>${commande === null ? '' : `<ram:BuyerOrderReferencedDocument><ram:IssuerAssignedID>${commande}</ram:IssuerAssignedID></ram:BuyerOrderReferencedDocument>`}<ram:NetPriceProductTradePrice><ram:ChargeAmount>${montant}</ram:ChargeAmount></ram:NetPriceProductTradePrice></ram:SpecifiedLineTradeAgreement>
<ram:SpecifiedLineTradeDelivery><ram:BilledQuantity unitCode="C62">1</ram:BilledQuantity><ram:DespatchAdviceReferencedDocument><ram:IssuerAssignedID>${depeche}</ram:IssuerAssignedID></ram:DespatchAdviceReferencedDocument></ram:SpecifiedLineTradeDelivery>
<ram:SpecifiedLineTradeSettlement><ram:ApplicableTradeTax><ram:RateApplicablePercent>20</ram:RateApplicablePercent></ram:ApplicableTradeTax><ram:SpecifiedTradeSettlementLineMonetarySummation><ram:LineTotalAmount>${montant}</ram:LineTotalAmount></ram:SpecifiedTradeSettlementLineMonetarySummation></ram:SpecifiedLineTradeSettlement></ram:IncludedSupplyChainTradeLineItem>`;
const xml = (lignes, siret = `${SIREN}00012`) => {
  const ht = lignes.reduce((t, l) => t + l[3], 0);
  return `<?xml version="1.0" encoding="UTF-8"?>
<rsm:CrossIndustryInvoice xmlns:rsm="urn:un:unece:uncefact:data:standard:CrossIndustryInvoice:100" xmlns:ram="urn:un:unece:uncefact:data:standard:ReusableAggregateBusinessInformationEntity:100" xmlns:udt="urn:un:unece:uncefact:data:standard:UnqualifiedDataType:100" xmlns:qdt="urn:un:unece:uncefact:data:standard:QualifiedDataType:100">
<rsm:ExchangedDocumentContext><ram:GuidelineSpecifiedDocumentContextParameter><ram:ID>urn:cen.eu:en16931:2017</ram:ID></ram:GuidelineSpecifiedDocumentContextParameter></rsm:ExchangedDocumentContext>
<rsm:ExchangedDocument><ram:ID>FX-0001</ram:ID><ram:TypeCode>380</ram:TypeCode><ram:IssueDateTime><udt:DateTimeString format="102">20320430</udt:DateTimeString></ram:IssueDateTime></rsm:ExchangedDocument>
<rsm:SupplyChainTradeTransaction>${lignes.map((l, i) => ligneXml(i + 1, l)).join('\n')}
<ram:ApplicableHeaderTradeAgreement><ram:SellerTradeParty><ram:Name>Fournisseur Inventé</ram:Name><ram:SpecifiedLegalOrganization><ram:ID schemeID="0009">${siret}</ram:ID></ram:SpecifiedLegalOrganization></ram:SellerTradeParty><ram:BuyerTradeParty><ram:Name>Client Inventé</ram:Name></ram:BuyerTradeParty></ram:ApplicableHeaderTradeAgreement>
<ram:ApplicableHeaderTradeSettlement><ram:InvoiceCurrencyCode>EUR</ram:InvoiceCurrencyCode><ram:SpecifiedTradeSettlementHeaderMonetarySummation><ram:TaxBasisTotalAmount>${ht}</ram:TaxBasisTotalAmount><ram:TaxTotalAmount currencyID="EUR">${(ht * 0.2).toFixed(2)}</ram:TaxTotalAmount><ram:GrandTotalAmount>${(ht * 1.2).toFixed(2)}</ram:GrandTotalAmount></ram:SpecifiedTradeSettlementHeaderMonetarySummation></ram:ApplicableHeaderTradeSettlement>
</rsm:SupplyChainTradeTransaction></rsm:CrossIndustryInvoice>`;
};
const BL = (n) => `Dont éco-contribution inventée HT : 0.10 Eur / PI N\uFFFD BL:${n}`;   // le « ° » arrive abîmé
const bonPdf = (n, jour, { variante = 0, ref = '.' } = {}) => [
  variante === 1 ? `AGENCE EXEMPLE - ATC | - BON ${n} du ${jour}/04/2032 - EnlevÈ - Magasin` : `AGENCE EXEMPLE - ATC 0001 - BON ${n} du ${jour}/04/2032 - Enlevé - Magasin`,
  `Ref. BC Client : | ${ref}`,
];
const ligneRang = (ref, nom, montant) => `${ref} | 1,0000 | ${nom} | 1,0000 | PI | ${String(montant).replace('.', ',')} | ${String(montant).replace('.', ',')} | K`;
const PIED = ['Total HT | 999,00', 'Net à payer TTC | 1198,80'];
// Facture inventée de 4 lignes sur 2 bons + 1 ligne de frais.
const LIGNES = [
  ['Article A', BL('1000000001'), 'Chantier Lot 9', 10], ['Article B', BL('1000000001'), 'Chantier Lot 9', 20],
  ['Article C', BL('1000000002'), '.', 30], ['Article D', null === 1 ? '' : BL('1000000002'), '.', 40],
  ['Frais  de gestion', BL('1000000001'), 'Chantier Lot 9', 6.25],
];
const PAGES = [[
  ...bonPdf('1000000001', '05', { ref: 'Chantier Lot 9' }), ligneRang('REF1', 'Article A', '10.00'), ligneRang('REF2', 'Article B', '20.00'),
  ...bonPdf('1000000002', '08', { variante: 1 }), ligneRang('REF3', 'Article C', '30.00'), ligneRang('REF4', 'Article D', '40.00'),
  ligneRang('REF5', 'Frais  de gestion', '6.25'), ...PIED,
]];
const fichier = (lignes = LIGNES, pages = PAGES, siret) => ({ nom: 'f.pdf', octets: pdf({ rangees: pages, joints: [{ nom: 'factur-x.xml', contenu: xml(lignes, siret) }] }) });
const lire = (f, regles = REGLES) => lireFacture({ fichier: f, modele: 'modele-essai', client: null, regles });
const bonsDe = (r) => r.scan.extraction.bons;

describe('lecture : le XML Factur-X porte les bons', () => {
  test('le XML garde la description et la commande du client, JAMAIS le bon de livraison de la dépêche', () => {
    const l = lireFacturX(Buffer.from(xml(LIGNES))).lignes;
    assert.match(l[0].description, /BL:1000000001/);
    assert.equal(l[0].commande_client, 'Chantier Lot 9');
    assert.ok(l.every((x) => !JSON.stringify(x).includes('9999999999')), 'la dépêche trompeuse n\'est jamais lue');
  });
  test('chaque bon reçoit ses lignes (numéro lu malgré le « ° » abîmé), la date du PDF, la commande du client ; les frais restent hors bon', async () => {
    const r = await lire(fichier());
    assert.equal(r.ok, true);
    assert.equal(r.regle_fournisseur, 'fournisseur-facturx');
    assert.deepEqual(bonsDe(r), [
      { type: 'BL', numero: '1000000001', date: '2032-04-05', commande: null, chantier: 'Chantier Lot 9', premiere_ligne: 1, derniere_ligne: 2 },
      { type: 'BL', numero: '1000000002', date: '2032-04-08', commande: null, chantier: null, premiere_ligne: 3, derniere_ligne: 4 },
    ]);
    assert.deepEqual(r.scan.extraction.lignes_lues, [10, 20, 30, 40, 6.25]);
    assert.equal(r.lignes.length, 5, 'les lignes lues ne changent pas');
    assert.equal(r.scan.montant_ht, 106.25);
    assert.equal(r.scan.extraction.diagnostic_bons.bons, 'ranges');
  });
  test('« . » (référence vide) n\'est jamais un chantier ; une référence différente entre le XML et le PDF : bon gardé, chantier vide', async () => {
    const pages = [[...bonPdf('1000000001', '05', { ref: 'Autre texte' }), ligneRang('REF1', 'Article A', '10.00'), ligneRang('REF2', 'Article B', '20.00'),
      ...bonPdf('1000000002', '08'), ligneRang('REF3', 'Article C', '30.00'), ligneRang('REF4', 'Article D', '40.00'), ligneRang('REF5', 'Frais  de gestion', '6.25'), ...PIED]];
    const r = await lire(fichier(LIGNES, pages));
    assert.deepEqual(bonsDe(r).map((b) => [b.numero, b.chantier]), [['1000000001', null], ['1000000002', null]]);
    assert.equal(r.scan.extraction.diagnostic_bons.chantiers_a_verifier, 1);
  });
  test('« Chantier : … » imprimé sous le bon : c\'est lui le chantier, avec ou sans « Ref. BC Client » au-dessus ; vide ou plus loin que deux rangées : comme avant', async () => {
    const page = (sous1, sous2 = []) => [[bonPdf('1000000001', '05')[0], ...sous1, ligneRang('REF1', 'Article A', '10.00'), ligneRang('REF2', 'Article B', '20.00'),
      bonPdf('1000000002', '08')[0], ...sous2, ligneRang('REF3', 'Article C', '30.00'), ligneRang('REF4', 'Article D', '40.00'), ligneRang('REF5', 'Frais  de gestion', '6.25'), ...PIED]];
    const chantiers = async (...x) => bonsDe(await lire(fichier(LIGNES, page(...x)))).map((b) => b.chantier);
    const REF = 'Ref. BC Client : | Chantier Lot 9';
    assert.deepEqual(await chantiers([REF, 'Chantier : 1234567890 Les Essais'], ['Chantier : | 1234567891 Le Modèle']), ['1234567890 Les Essais', '1234567891 Le Modèle']);
    assert.deepEqual(await chantiers(['Ref. BC Client : | Autre texte', 'Chantier : 1234567890 Les Essais'], ['Ref. BC Client : | .', 'Chantier : .']), ['1234567890 Les Essais', null]);
    assert.deepEqual(await chantiers([REF, 'Chantier :'], ['Une rangée', 'Chantier : 1234567891 Le Modèle']), ['Chantier Lot 9', null]);
    assert.deepEqual(await chantiers([REF], []), ['Chantier Lot 9', null]);
  });
  test('garde-fou : un bon du XML sans rangée dans le PDF : rien n\'est rangé, « bl_a_verifier » et la raison', async () => {
    const pages = [[...bonPdf('1000000001', '05'), ligneRang('REF1', 'Article A', '10.00'), ligneRang('REF2', 'Article B', '20.00'), ligneRang('REF3', 'Article C', '30.00'), ...PIED]];
    const r = await lire(fichier(LIGNES, pages));
    assert.equal(r.ok, true);
    assert.equal(bonsDe(r), undefined);
    assert.ok(r.avertissements.includes('bl_a_verifier'));
    assert.deepEqual(r.scan.extraction.diagnostic_bons, { bons: 'abandon', raison: 'bl_absent_du_pdf' });
    assert.equal(r.lignes.length, 5);
  });
  test('garde-fou : une ligne sans numéro de bon, un numéro qui revient plus loin, un bon écrit deux fois dans le PDF : rien', async () => {
    const sansBl = [...LIGNES.slice(0, 2), ['Article C', 'Sans numéro', '.', 30], ...LIGNES.slice(3)];
    assert.equal((await lire(fichier(sansBl))).scan.extraction.diagnostic_bons.raison, 'ligne_sans_bl');
    const revient = [LIGNES[0], LIGNES[2], ['Article B', BL('1000000001'), '.', 20], LIGNES[3], LIGNES[4]];
    assert.equal((await lire(fichier(revient))).scan.extraction.diagnostic_bons.raison, 'bl_repete_plus_loin');
    const deux = [[...PAGES[0], ...bonPdf('1000000001', '05')]];
    assert.equal((await lire(fichier(LIGNES, deux))).scan.extraction.diagnostic_bons.raison, 'bl_plusieurs_fois_dans_le_pdf');
    const plusieurs = [['Article A', `${BL('1000000001')} ${BL('1000000002')}`, '.', 10], ...LIGNES.slice(1)];
    assert.equal((await lire(fichier(plusieurs))).scan.extraction.diagnostic_bons.raison, 'ligne_avec_plusieurs_bl');
    for (const mauvais of [await lire(fichier(sansBl)), await lire(fichier(revient))]) assert.equal(bonsDe(mauvais), undefined);
  });
  test('garde-fou : un ordre des bons différent de celui du PDF, des frais au milieu des bons : rien', async () => {
    const inverse = [[...bonPdf('1000000002', '08'), ligneRang('REF3', 'Article C', '30.00'), ligneRang('REF4', 'Article D', '40.00'), ...bonPdf('1000000001', '05'), ligneRang('REF1', 'Article A', '10.00'), ligneRang('REF2', 'Article B', '20.00'), ...PIED]];
    assert.equal((await lire(fichier(LIGNES, inverse))).scan.extraction.diagnostic_bons.raison, 'ordre_different_du_pdf');
    const milieu = [LIGNES[0], LIGNES[4], LIGNES[2], LIGNES[3], LIGNES[1]];
    assert.equal((await lire(fichier(milieu))).scan.extraction.diagnostic_bons.raison, 'frais_au_milieu_des_bons');
  });
  test('un PDF sans rangée de bon (texte vide) : rien, avec la raison', async () => {
    const r = await lire(fichier(LIGNES, [['Facture inventée', ...PIED]]));
    assert.deepEqual(r.scan.extraction.diagnostic_bons, { bons: 'abandon', raison: 'pdf_sans_rangee_de_bon' });
  });
  test('une date de bon impossible (31/02) : le bon est gardé, sa date est null', async () => {
    const pages = [[...bonPdf('1000000001', '31'), ligneRang('REF1', 'Article A', '10.00'), ligneRang('REF2', 'Article B', '20.00'), ...bonPdf('1000000002', '08'), ligneRang('REF3', 'Article C', '30.00'), ligneRang('REF4', 'Article D', '40.00'), ...PIED]];
    pages[0][0] = pages[0][0].replace('31/04/2032', '31/02/2032');
    const r = await lire(fichier(LIGNES, pages));
    assert.deepEqual(bonsDe(r).map((b) => b.date), [null, '2032-04-08']);
  });
  test('non-régression : un autre fournisseur (SIREN inconnu) ou sans règle est lu EXACTEMENT comme avant ; aucune clé de plus', async () => {
    const autre = fichier(LIGNES, PAGES, '444555666000012');
    const avec = await lire(autre);
    const sans = await lire(autre, []);
    assert.deepEqual(avec, sans);
    assert.equal(bonsDe(avec), undefined);
    assert.ok(!('diagnostic_bons' in avec.scan.extraction));
    assert.equal(avec.regle_fournisseur, null);
    // et la règle réelle (reconnue par empreinte) ne reconnaît pas un SIREN inventé
    assert.equal((await lireFacture({ fichier: fichier(), modele: 'm', client: null })).scan.extraction.bons, undefined);
  });
});

describe('reconnaissance par le SIREN, sans l\'écrire en clair', () => {
  test('le SIREN est reconnu même écrit avec des espaces ou des tirets, ou comme SIRET de 14 chiffres ; jamais absent, à 8 ou 10 chiffres', () => {
    for (const bon of [SIREN, ' 111 222 333 ', '111-222-333', `${SIREN}00012`]) assert.equal(reconnaitSiren(regle, bon), true, bon);
    for (const mauvais of [null, undefined, '', '11122233', '1112223330', '111222334', '12345']) assert.equal(reconnaitSiren(regle, mauvais), false, String(mauvais));
    assert.equal(reconnaitSiren(null, SIREN), false);
    assert.equal(fournisseurReel.sirens.length, 1);
    assert.match(fournisseurReel.sirens[0], /^\d{9}$/);
    assert.ok(!('empreintesSiren' in fournisseurReel));
  });
  test('seulement par le SIREN (ou le SIRET de 14 chiffres), jamais par le nom', () => {
    assert.equal(regleFacturXDuFournisseur({ siret: `${SIREN}00012` }, REGLES), regle);
    assert.equal(regleFacturXDuFournisseur({ siren: SIREN }, REGLES), regle);
    assert.equal(regleFacturXDuFournisseur({ siren: '999888777' }, REGLES), null);
    assert.equal(regleFacturXDuFournisseur({}, REGLES), null);
    assert.equal(regleFacturXDuFournisseur({ siren: SIREN }, REGLES_FOURNISSEURS.filter((x) => x.id !== 'fournisseur-facturx')), null);
  });
  test('affichage dans Réglages › Lecture IA › Règles de lecture : nom court, phrases simples, date, SIREN non écrit', () => {
    const d = decrireReglesFournisseurs().find((x) => x.id === 'fournisseur-facturx');
    assert.equal(d.nom, 'Fournisseur Factur-X');
    assert.deepEqual(d.regles.map((x) => x.code), ['reconnaissance', 'bons', 'gestion_hors_bon', 'chantier_imprime', 'reference_commande', 'prudence_bons', 'unite_imprimee', 'cadres_bons']);
    assert.ok(d.regles.every((x) => x.nom && x.quoi && x.depuis === (['chantier_imprime', 'unite_imprimee'].includes(x.code) ? '2026-12-22' : '2026-12-20')));
    assert.deepEqual(d.reconnu_par.map((x) => x.replace(/\d/g, '9')), ['SIREN 999 999 999']);
    assert.equal(d.lecture_par_code, false);
  });
});

// ---------- les cadres jaunes : pages avec positions inventées
const morceau = (t, y, x) => ({ t, x: 0, y: 0, w: 0, h: 8, cadre: { x, y, l: 0.08, h: 0.012 } });
const rangee = (y, ...textes) => textes.map((t, i) => morceau(t, y, 0.1 + 0.2 * i));
const lignePos = (position, ref, montant) => ({ position, reference_fournisseur: ref, designation: 'Désignation inventée', quantite: 1, montant_ht: montant });
const extraction = (montants) => ({ lignes_lues: montants, lecture: 'xml', regle_fournisseur: 'fournisseur-facturx', fournisseur: { siren: SIREN } });
const par = (liste, nature) => liste.filter((r) => r.nature === nature);
const bonDe = (numero, ligne, extra = {}) => ({ type: 'BL', numero, date: '2032-04-05', commande: null, chantier: 'Chantier Lot 9', premiere_ligne: ligne, derniere_ligne: ligne, ...extra });
const rep = (args) => repererFacture({ regles: REGLES, ...args });

describe('repères : le bon et sa référence de commande', () => {
  const pages = [[
    rangee(0.10, 'AGENCE EXEMPLE - ATC 0001 - BON 1000000001 du 05/04/2032 - Enlevé - Magasin'), rangee(0.13, 'Ref. BC Client :', 'Chantier Lot 9'), rangee(0.16, 'REF1', '1,0000', 'Article A', '10,00'),
    rangee(0.30, 'AGENCE EXEMPLE - ATC', '- BON 1000000002 du 08/04/2032 - EnlevÈ - Magasin'), rangee(0.33, 'Ref. BC Client :', '.'), rangee(0.36, 'REF2', '1,0000', 'Article B', '20,00'),
  ]];
  const lignes = [lignePos(1, 'REF1', 10), lignePos(2, 'REF2', 20)];
  const bons = [bonDe('1000000001', 1), bonDe('1000000002', 2, { date: '2032-04-08', chantier: null })];
  test('le bon est cadré sur sa rangée « BON … du … » (même coupée en deux cellules, « EnlevÈ »), la référence sur la rangée d\'après ; « . » : pas de cadre de chantier', () => {
    const liste = rep({ pages, lignes, bons, extraction: extraction([10, 20]) });
    assert.deepEqual(par(liste, 'bl').map((r) => [r.position, Math.round(r.y * 100)]), [[1, 10], [2, 30]]);
    assert.deepEqual(par(liste, 'chantier').map((r) => [r.position, Math.round(r.y * 100)]), [[1, 13]]);
    assert.equal(par(liste, 'ligne').length, 2);
  });
  test('« Chantier : … » imprimé : son cadre est posé sur SA rangée (sous la référence, ou juste sous le bon) ; un bon rangé avec l\'ancienne référence n\'a pas de cadre de chantier', () => {
    const p = [[pages[0][0], pages[0][1], rangee(0.145, 'Chantier : 1234567890 Les Essais'), pages[0][2], pages[0][3], rangee(0.33, 'Chantier : 1234567891 Le Modèle'), pages[0][5]]];
    const lus = [{ ...bons[0], chantier: '1234567890 Les Essais' }, { ...bons[1], chantier: '1234567891 Le Modèle' }];
    const cadres = (b) => par(rep({ pages: p, lignes, bons: b, extraction: extraction([10, 20]) }), 'chantier').map((r) => [r.position, Math.round(r.y * 1000)]);
    assert.deepEqual(cadres(lus), [[1, 145], [2, 330]]);
    assert.deepEqual(cadres([bons[0], lus[1]]), [[2, 330]]);
  });
  test('un contrôle qui échoue (date, type) : aucun cadre pour ce bon, les lignes restent', () => {
    for (const autre of [{ date: '2032-04-06' }, { date: '2032-05-05' }, { type: 'AV' }]) {
      const liste = rep({ pages, lignes, bons: [bonDe('1000000001', 1, autre), bons[1]], extraction: extraction([10, 20]) });
      assert.deepEqual(par(liste, 'bl').map((r) => r.position), [2], JSON.stringify(autre));
      assert.equal(par(liste, 'ligne').length, 2);
    }
  });
  test('la référence lue ne colle pas à la rangée d\'après (ou n\'est pas lue) : le bon est cadré (sa rangée est prouvée par son numéro et sa date), jamais de cadre de chantier ni sur la rangée du bon', () => {
    for (const chantier of ['Autre texte', null]) {
      const liste = rep({ pages, lignes, bons: [bonDe('1000000001', 1, { chantier }), bons[1]], extraction: extraction([10, 20]) });
      assert.deepEqual(par(liste, 'bl').map((r) => r.position), [1, 2], String(chantier));
      assert.deepEqual(par(liste, 'chantier'), [], String(chantier));
    }
  });
  test('le même numéro écrit deux fois dans le PDF : aucun cadre', () => {
    const p = [[...pages[0], rangee(0.5, 'AGENCE EXEMPLE - ATC 0001 - BON 1000000001 du 05/04/2032 - Enlevé - Magasin')]];
    assert.deepEqual(par(rep({ pages: p, lignes, bons, extraction: extraction([10, 20]) }), 'bl').map((r) => r.position), [2]);
  });
  test('la référence est sur la rangée suivante seulement : si la rangée d\'après est un autre bon, pas de cadre de chantier', () => {
    const p = [[rangee(0.10, 'AGENCE EXEMPLE - ATC 0001 - BON 1000000001 du 05/04/2032 - Enlevé - Magasin'), rangee(0.13, 'AGENCE EXEMPLE - ATC 0001 - BON 1000000002 du 08/04/2032 - Enlevé - Magasin'), rangee(0.16, 'REF1', '1,0000', 'Article A', '10,00'), rangee(0.2, 'REF2', '1,0000', 'Article B', '20,00')]];
    const liste = rep({ pages: p, lignes, bons: [bons[0], { ...bons[1], chantier: null }], extraction: extraction([10, 20]) });
    assert.deepEqual(par(liste, 'chantier'), []);
  });
  test('des lignes lues par l\'IA (et non par le fichier électronique) : aucun cadre de bon', () => {
    const liste = rep({ pages, lignes, bons, extraction: { ...extraction([10, 20]), lecture: 'ia' } });
    assert.deepEqual(par(liste, 'bl').concat(par(liste, 'chantier')), []);
  });
  test('un fournisseur sans cette règle (autre règle, autre SIREN, sans règle) : comme avant, aucun cadre de bon, mêmes cadres de lignes', () => {
    for (const ex of [{ ...extraction([10, 20]), regle_fournisseur: null }, { ...extraction([10, 20]), fournisseur: { siren: '999888777' } }, { ...extraction([10, 20]), regle_fournisseur: 'simc' }]) {
      const liste = rep({ pages, lignes, bons, extraction: ex });
      assert.deepEqual(par(liste, 'bl').concat(par(liste, 'chantier')), []);
      assert.equal(par(liste, 'ligne').length, 2);
    }
  });
});

describe('repères : départage des lignes par le bon', () => {
  // Le même article au même montant dans deux bons : sans le bon, aucune des deux lignes n'a de cadre.
  const pages = [[
    rangee(0.10, 'AGENCE EXEMPLE - ATC 0001 - BON 1000000001 du 05/04/2032 - Enlevé - Magasin'), rangee(0.13, 'Ref. BC Client :', '.'), rangee(0.16, 'REF1', '1,0000', 'Article A', '10,00'),
    rangee(0.30, 'AGENCE EXEMPLE - ATC 0001 - BON 1000000002 du 08/04/2032 - Enlevé - Magasin'), rangee(0.33, 'Ref. BC Client :', '.'), rangee(0.36, 'REF1', '1,0000', 'Article A', '10,00'),
  ]];
  const lignes = [lignePos(1, 'REF1', 10), lignePos(2, 'REF1', 10)];
  const bons = [bonDe('1000000001', 1, { chantier: null }), bonDe('1000000002', 2, { date: '2032-04-08', chantier: null })];
  test('chaque ligne prend la rangée de SON bon', () => {
    const liste = rep({ pages, lignes, bons, extraction: extraction([10, 10]) });
    assert.deepEqual(par(liste, 'ligne').map((r) => [r.position, Math.round(r.y * 100)]).sort(), [[1, 16], [2, 36]]);
    const avant = rep({ pages, lignes, bons: [], extraction: { ...extraction([10, 10]), regle_fournisseur: null } });
    assert.deepEqual(par(avant, 'ligne'), [], 'sans le bon : aucun cadre (comme avant)');
  });
  test('sans preuve du bon (rangée absente), rien n\'est départagé pour ce bon ; le bon prouvé voisin est départagé dans SA zone seulement', () => {
    const liste = rep({ pages, lignes, bons: [bons[0], bonDe('1000000009', 2, { chantier: null })], extraction: extraction([10, 10]) });
    assert.deepEqual(par(liste, 'ligne').map((r) => [r.position, Math.round(r.y * 100)]), [[1, 16]]);
  });
  // Modifié le 21/12/2026 (règle commune des cadres, critère C3 du brief) : deux lignes jumelles du MÊME bon prouvé sont départagées par l'ordre des lignes dans la zone de ce bon
  // (avant : aucune des deux). La rangée jumelle du bon voisin n'est jamais prise.
  test('deux lignes du même bon sur le même article : départagées par l\'ordre dans la zone de leur bon, jamais sur la rangée de l\'autre bon', () => {
    const p = [[pages[0][0], pages[0][1], pages[0][2], rangee(0.18, 'REF1', '1,0000', 'Article A', '10,00'), pages[0][3], pages[0][4], rangee(0.4, 'REF9', '1,0000', 'Autre', '5,00')]];
    const liste = rep({ pages: p, lignes: [lignePos(1, 'REF1', 10), lignePos(2, 'REF1', 10), lignePos(3, 'REF9', 5)], bons: [bonDe('1000000001', 1, { derniere_ligne: 2, chantier: null }), bonDe('1000000002', 3, { date: '2032-04-08', chantier: null })], extraction: extraction([10, 10, 5]) });
    assert.deepEqual(par(liste, 'ligne').map((r) => [r.position, Math.round(r.y * 100)]).sort((x, y) => x[0] - y[0]), [[1, 16], [2, 18], [3, 40]]);
  });
  test('un cadre déjà posé n\'est jamais déplacé ni effacé', () => {
    const lignes2 = [lignePos(1, 'REF1', 10), lignePos(2, 'REF7', 7)];
    const p = [[...pages[0], rangee(0.4, 'REF7', '1,0000', 'Article G', '7,00')]];
    const b = [bonDe('1000000001', 1, { chantier: null }), bonDe('1000000002', 2, { date: '2032-04-08', chantier: null })];
    const avec = rep({ pages: p, lignes: lignes2, bons: b, extraction: extraction([10, 7]) });
    const sans = rep({ pages: p, lignes: lignes2, bons: [], extraction: { ...extraction([10, 7]), regle_fournisseur: null } });
    for (const c of par(sans, 'ligne')) assert.deepEqual(par(avec, 'ligne').find((x) => x.position === c.position), c);
  });
});

describe('relectures de la PR : cas limites', () => {
  const ligne = (n, ref, montant) => rangee(n, ref, '1,0000', 'Article A', `${montant},00`);
  const ouvre = (y, numero, jour) => rangee(y, `AGENCE EXEMPLE - ATC 0001 - BON ${numero} du ${jour}/04/2032 - Enlevé - Magasin`);
  const suite = (y, t = '.') => rangee(y, 'Ref. BC Client :', t);
  test('A : un bon prouvé dont la ligne est illisible ne prend JAMAIS la rangée jumelle d\'un bon voisin non prouvé', () => {
    const pages = [[ouvre(0.10, '1000000001', '05'), suite(0.13), ouvre(0.30, '1000000002', '08'), suite(0.33), ligne(0.36, 'REF1', '10')]];
    const lignes = [lignePos(1, 'REF1', 10), lignePos(2, 'REF1', 10)];
    const bons = [bonDe('1000000001', 1, { chantier: null }), bonDe('1000000002', 2, { chantier: null, date: '2032-05-01' })];   // le bon 2 n'est pas prouvé (date)
    const liste = rep({ pages, lignes, bons, extraction: extraction([10, 10]) });
    assert.deepEqual(par(liste, 'bl').map((r) => r.position), [1]);
    assert.deepEqual(par(liste, 'ligne'), [], 'ni la ligne 1 ni la ligne 2 : la rangée jumelle reste sans cadre');
  });
  test('la zone du DERNIER bon s\'arrête aux totaux, pas à la fin du PDF : la rangée jumelle d\'une page jointe n\'est jamais prise', () => {
    const pages = [[ouvre(0.10, '1000000001', '05'), suite(0.13), ligne(0.16, 'REF1', '10'), rangee(0.20, 'Total HT', '10,00'), rangee(0.5, 'Page jointe'), ligne(0.6, 'REF1', '10')]];
    const liste = rep({ pages, lignes: [lignePos(1, 'REF1', 10)], bons: [bonDe('1000000001', 1, { chantier: null })], extraction: extraction([10]) });
    assert.deepEqual(par(liste, 'ligne').map((r) => Math.round(r.y * 100)), [16]);
  });
  test('une rangée trouvée seulement par l\'écart de signe n\'est pas prouvée dans un PDF qui porte aussi un autre document (garde de l\'étape 2 gardée par le départage)', () => {
    const pages = [[rangee(0.05, 'Avoir', 'n 55'), ouvre(0.10, '1000000001', '05'), suite(0.13), ligne(0.16, 'REF1', '11'), rangee(0.19, 'REF1', '-1,0000', 'Article A', '-11,00')]];
    const liste = rep({ pages, lignes: [lignePos(1, 'REF1', 11)], bons: [bonDe('1000000001', 1, { chantier: null })], extraction: extraction([11]) });
    assert.deepEqual(par(liste, 'ligne'), []);
    assert.deepEqual(par(liste, 'bl').map((r) => r.position), [1]);
  });
  test('deux lignes du même bon pour UNE seule rangée candidate : aucune n\'est posée (garde « voulue par une seule ligne »)', () => {
    const pages = [[ouvre(0.10, '1000000001', '05'), suite(0.13), ligne(0.16, 'REF1', '10'), ouvre(0.30, '1000000002', '08'), suite(0.33), ligne(0.36, 'REF1', '10')]];
    const lignes = [lignePos(1, 'REF1', 10), lignePos(2, 'REF1', 10), lignePos(3, 'REF1', 10)];
    const bons = [bonDe('1000000001', 1, { derniere_ligne: 2, chantier: null }), bonDe('1000000002', 3, { chantier: null, date: '2032-04-08' })];
    const liste = rep({ pages, lignes, bons, extraction: extraction([10, 10, 10]) });
    assert.deepEqual(par(liste, 'ligne').map((r) => r.position), [3], 'seule la ligne seule de son bon');
  });
  test('un bon qui n\'est pas le dernier d\'un bon prouvé : un bon non prouvé coupe la zone du précédent', () => {
    const pages = [[ouvre(0.10, '1000000001', '05'), suite(0.13), ouvre(0.30, '1000000002', '08'), suite(0.33), ligne(0.36, 'REF1', '10')]];
    const bons = [bonDe('1000000001', 1, { chantier: null }), bonDe('1000000002', 2, { chantier: null, type: 'AV' })];
    const liste = rep({ pages, lignes: [lignePos(1, 'REF1', 10), lignePos(2, 'REF1', 10)], bons, extraction: extraction([10, 10]) });
    assert.deepEqual(par(liste, 'ligne'), []);
  });
  test('garde « les lignes du XML sont les lignes lues » : une ligne du XML sans désignation (écartée à la lecture) : rien n\'est rangé', async () => {
    const lignes = [LIGNES[0], ['', BL('1000000001'), '.', 5], LIGNES[1], LIGNES[2], LIGNES[3], LIGNES[4]];
    const r = await lire(fichier(lignes));
    assert.equal(r.lignes.length, 5);
    assert.equal(bonsDe(r), undefined);
    assert.deepEqual(r.scan.extraction.diagnostic_bons, { bons: 'abandon', raison: 'lignes_xml_differentes_des_lignes_lues' });
  });
  test('une autre ligne de frais (« Frais de port ») portant un numéro de bon est hors bon, comme la ligne de gestion ; au milieu des bons : rien', async () => {
    const un = [LIGNES[0], LIGNES[1], ['Frais de port', BL('1000000001'), '.', 8]];
    const pages = [[...bonPdf('1000000001', '05', { ref: 'Chantier Lot 9' }), ligneRang('REF1', 'Article A', '10.00'), ligneRang('REF2', 'Article B', '20.00'), ligneRang('REF3', 'Frais de port', '8.00'), ...PIED]];
    const r = await lire(fichier(un, pages));
    assert.deepEqual(bonsDe(r).map((b) => [b.numero, b.premiere_ligne, b.derniere_ligne]), [['1000000001', 1, 2]]);
    const milieu = [LIGNES[0], ['Frais de port', BL('1000000001'), '.', 8], LIGNES[1]];
    assert.equal((await lire(fichier(milieu, pages))).scan.extraction.diagnostic_bons.raison, 'frais_au_milieu_des_bons');
  });
  test('de bout en bout : lecture avec positions puis repères sur la même facture', async () => {
    const r = await lireFacture({ fichier: fichier(), modele: 'm', client: null, regles: REGLES, positions: true });
    assert.equal(r.ok, true);
    const lg = r.lignes.map((l, i) => ({ position: i + 1, reference_fournisseur: l.reference_fournisseur, designation: l.designation, quantite: l.quantite, montant_ht: l.montant_ht }));
    const liste = repererFacture({ pages: r.pages_positionnees, lignes: lg, bons: r.scan.extraction.bons, extraction: r.scan.extraction, numero: r.scan.extraction.numero, regles: REGLES });
    assert.deepEqual(par(liste, 'bl').map((c) => c.position), [1, 3]);
    assert.deepEqual(par(liste, 'chantier').map((c) => c.position), [1]);
    assert.equal(par(liste, 'ligne').length, 5);
  });
  test('accents : un XML qui se déclare en Latin-1 est lu avec ses accents ; l\'UTF-8 ne change pas ; une autre déclaration avec des octets Latin-1 est lue avec ses accents (ligne 71)', () => {
    const latin1 = Buffer.from(xml(LIGNES).replace('encoding="UTF-8"', 'encoding="ISO-8859-1"').replace('Article A', 'Cartouche résine'), 'latin1');
    assert.equal(lireFacturX(latin1).lignes[0].designation, 'Cartouche résine');
    const utf8 = Buffer.from(xml(LIGNES).replace('Article A', 'Cartouche résine'), 'utf8');
    assert.equal(lireFacturX(utf8).lignes[0].designation, 'Cartouche résine');
    const sansDeclaration = Buffer.from(xml(LIGNES).replace(' encoding="UTF-8"', '').replace('Article A', 'Cartouche résine'), 'utf8');
    assert.equal(lireFacturX(sansDeclaration).lignes[0].designation, 'Cartouche résine');
    const autre = Buffer.from(xml(LIGNES).replace('encoding="UTF-8"', 'encoding="UTF-16"').replace('Article A', 'Cartouche r\u00e9sine'), 'latin1');
    // Ligne 71 (21/12/2026) : avant, une déclaration inconnue gardait « � » ; les octets qui ne sont pas de l'UTF-8 sont maintenant lus en Windows-1252.
    assert.equal(lireFacturX(autre).lignes[0].designation, 'Cartouche résine');
  });
});

describe('relecture d\'une facture déjà lue', () => {
  const doc = (lecture, regle_fournisseur) => ({ scan: { extraction: { lecture, regle_fournisseur } } });
  test('« Relire » garde les documents lus par le code, et ceux lus dans le fichier électronique par la règle d\'un fournisseur qui y lit ses bons ; jamais ceux lus par l\'IA', () => {
    const lu = { ...doc('xml', 'fournisseur-facturx'), autres: [doc('code', 'simc'), doc('ia', 'simc'), doc('xml', null), doc('xml', 'simc')] };
    assert.deepEqual(documentsRelus(lu).map((d) => [d.scan.extraction.lecture, d.scan.extraction.regle_fournisseur]), [['xml', 'fournisseur-facturx'], ['code', 'simc']]);
  });
});

describe('oracle : 500 tirages à graine fixe', () => {
  test('aucun faux cadre (un numéro répété : apparié dans l\'ordre, rangée par rangée), aucune rangée donnée à deux cadres, chaque ligne reste dans la zone de son bon', () => {
    let s = 20261220;
    const alea = (n) => { s = (s * 1664525 + 1013904223) % 4294967296; return Math.floor((s / 4294967296) * n); };
    let blPoses = 0, chPoses = 0, lignesPosees = 0, faux = 0;
    for (let t = 0; t < 500; t += 1) {
      const nb = 1 + alea(5);
      const rangs = [], lg = [], bs = [], texteDeRangee = [], bonDeLaLigne = [];
      let y = 0.02, pos = 0;
      const ajouter = (texte) => { y += 0.012; rangs.push(rangee(y, ...texte.split(' | '))); texteDeRangee.push(texte); return rangs.length - 1; };
      const usines = ['AGENCE EXEMPLE - ATC 0001 - BON ', 'AGENCE EXEMPLE - ATC | - BON '];
      const numeros = Array.from({ length: nb }, (_, k) => String(1000000000 + k * (alea(6) === 0 ? 0 : 1)));   // parfois un numéro répété
      numeros.forEach((num, k) => {
        const ref = alea(3) === 0 ? '.' : `Texte ${alea(3)}`;
        const ouverture = ajouter(`${usines[alea(2)]}${num} du ${10 + alea(15)}/04/2032 - ${alea(2) ? 'Enlevé' : 'EnlevÈ'} - Magasin`);
        ajouter(`Ref. BC Client : | ${ref}`);
        const nl = 1 + alea(3);
        const premiere = pos + 1;
        for (let j = 0; j < nl; j += 1) {
          pos += 1;
          const article = alea(2) ? 'REF1' : `REF${pos + 10}`;   // le même article revient souvent
          const montant = alea(2) ? 10 : 10 + pos;
          ajouter(`${article} | 1,0000 | Article | 1,0000 | PI | ${montant},00 | ${montant},00 | K`);
          lg.push(lignePos(pos, article, montant));
          bonDeLaLigne.push(k);
        }
        const date = /BON \d+ du (\d+)\/04/.exec(texteDeRangee[ouverture]);
        bs.push({ type: 'BL', numero: num, date: `2032-04-${String(date[1]).padStart(2, '0')}`, commande: null, chantier: ref === '.' ? null : ref, premiere_ligne: premiere, derniere_ligne: pos, ouverture });
        if (alea(10) === 0) bs.at(-1).date = '2032-05-01';   // une donnée lue qui ne colle pas
      });
      const liste = rep({ pages: [rangs], lignes: lg, bons: bs.map(({ ouverture, ...b }) => b), extraction: extraction(lg.map((l) => l.montant_ht)) });
      const rangeeDe = (c) => rangs.findIndex((r) => Math.abs(r[0].cadre.y - c.y) < 1e-4);
      const vus = new Map();
      for (const c of liste) {
        const i = rangeeDe(c);
        assert.ok(i >= 0);
        const cle = `${c.nature === 'ligne' ? 'l' : 'b'}${i}`;
        if (c.nature === 'bl') {
          blPoses += 1;
          const b = bs[bonDeLaLigne[c.position - 1]];
          if (i !== b.ouverture) faux += 1;
        } else if (c.nature === 'chantier') {
          chPoses += 1;
          const b = bs[bonDeLaLigne[c.position - 1]];
          if (i !== b.ouverture + 1 || !texteDeRangee[i].endsWith(b.chantier ?? '\u0000')) faux += 1;
        } else {
          lignesPosees += 1;
          const k = bonDeLaLigne[c.position - 1];
          const debut = bs[k].ouverture, fin = k + 1 < bs.length ? bs[k + 1].ouverture : rangs.length;
          const l = lg[c.position - 1];
          if (!(i > debut && i < fin) || !texteDeRangee[i].startsWith(`${l.reference_fournisseur} |`) || !texteDeRangee[i].includes(`${l.montant_ht},00`)) faux += 1;
        }
        if (vus.has(cle)) assert.fail('une rangée donnée à deux cadres de même sorte');
        vus.set(cle, 1);
      }
    }
    assert.equal(faux, 0);
    assert.ok(blPoses > 200 && chPoses > 50 && lignesPosees > 500, `assez de cadres posés (${blPoses}, ${chPoses}, ${lignesPosees})`);
  });
});

describe('oracle 2 : bons non prouvés, jumelles et rangées illisibles (500 tirages à graine fixe)', () => {
  test('une ligne n\'est jamais cadrée hors de la zone de SON bon (bornée par tout bon voisin, prouvé ou non), ni deux fois sur la même rangée', () => {
    let s = 20261221;
    const alea = (n) => { s = (s * 1664525 + 1013904223) % 4294967296; return Math.floor((s / 4294967296) * n); };
    let lignesPosees = 0, faux = 0, jumellesEvitees = 0;
    for (let t = 0; t < 500; t += 1) {
      const nb = 2 + alea(4);
      const rangs = [], lg = [], bs = [], textes = [], zoneDe = [], lignesDuBon = [];
      let y = 0.02, pos = 0;
      const ajouter = (texte) => { y += 0.012; rangs.push(rangee(y, ...texte.split(' | '))); textes.push(texte); return rangs.length - 1; };
      for (let k = 0; k < nb; k += 1) {
        const num = String(1000000000 + k);
        const ouverture = ajouter(`AGENCE EXEMPLE - ATC 0001 - BON ${num} du 1${k}/04/2032 - Enlevé - Magasin`);
        ajouter('Ref. BC Client : | .');
        const premiere = pos + 1;
        const nl = 1 + alea(3);
        for (let j = 0; j < nl; j += 1) {
          pos += 1;
          const montant = alea(4) === 0 ? 10 + pos : 10;   // surtout le même article au même montant
          lg.push(lignePos(pos, 'REF1', montant));
          zoneDe[pos] = k;
          if (alea(4) === 0) jumellesEvitees += 1; else ajouter(`REF1 | 1,0000 | Article | 1,0000 | PI | ${montant},00 | ${montant},00 | K`);   // rangée illisible : absente
        }
        bs.push({ type: 'BL', numero: num, date: alea(3) === 0 ? '2032-05-30' : `2032-04-1${k}`, commande: null, chantier: null, premiere_ligne: premiere, derniere_ligne: pos, ouverture });
        lignesDuBon.push([premiere, pos]);
      }
      const liste = rep({ pages: [rangs], lignes: lg, bons: bs.map(({ ouverture, ...b }) => b), extraction: extraction(lg.map((l) => l.montant_ht)) });
      const vus = new Set();
      for (const c of par(liste, 'ligne')) {
        const i = rangs.findIndex((r) => Math.abs(r[0].cadre.y - c.y) < 1e-4);
        const k = zoneDe[c.position];
        const debut = bs[k].ouverture, fin = k + 1 < bs.length ? bs[k + 1].ouverture : rangs.length;
        lignesPosees += 1;
        if (!(i > debut && i < fin)) faux += 1;
        if (!textes[i].includes(`${lg[c.position - 1].montant_ht},00`)) faux += 1;
        assert.ok(!vus.has(i), 'une rangée donnée à deux lignes');
        vus.add(i);
      }
    }
    assert.equal(faux, 0);
    assert.ok(lignesPosees > 300 && jumellesEvitees > 100, `assez de cas (${lignesPosees}, ${jumellesEvitees})`);
  });
});

// ---------- AG-B (22/12/2026) : l'unité imprimée dans la colonne « UV » du PDF. TOUT est inventé.
describe('AG-B : l\'unité imprimée du PDF', () => {
  const ligne = (x = {}) => ({ reference: 'REF1', designation: 'Bloc inventé 20', quantite: 0.6, unite: 'C62', prix_unitaire_ht: 200, total_ht: 120, ...x });
  const rang = (x = {}) => { const r = { ref: 'REF1', nb: '60,0000', nom: 'Bloc inventé 20', q: '0,6000', u: 'CT', p: '200,00', m: '120,00', ...x }; return `${r.ref} | ${r.nb} | ${r.nom} | ${r.q} | ${r.u} | ${r.p} | ${r.m} | K`; };
  const unites = (lignes, rangees, avoir = false) => regle.lireUnitesFacturX({ lignes, rangs: [rangees], avoir });

  test('AG-B1 l\'unité imprimée est rendue telle quelle, quel que soit le code du fichier électronique ; un montant à 1 000 € et plus aussi', () => {
    for (const u of ['CT', 'SA', 'PI', 'PN', 'BT', 'LO', 'H', 'UN', 'MU', 'BL', 'BI', 'HM', 'M2', 'T']) assert.deepEqual(unites([ligne()], [rang({ u })]), [u], u);
    for (const code of ['C62', 'MTR', 'TNE', null]) assert.deepEqual(unites([ligne({ unite: code })], [rang()]), ['CT']);
    assert.deepEqual(unites([ligne({ quantite: 6, total_ht: 1200 })], [rang({ q: '6,0000', m: '1 200,00' })]), ['CT']);
    assert.deepEqual(unites([ligne()], [rang().replace(' | K', '')]), ['CT'], 'sans code de TVA');
  });
  test('AG-B1 de bout en bout : seule l\'unité change, jamais la quantité, le prix, le montant ni les bons', async () => {
    const pages = [PAGES[0].map((r) => (r.startsWith('REF1 ') ? r.replace('| PI |', '| CT |') : r.startsWith('REF3 ') ? r.replace('30,00 | 30,00', '30,00 | 31,00') : r))];
    const r = await lire(fichier(LIGNES, pages));
    assert.deepEqual(r.lignes.map((l) => l.unite), ['CT', 'PI', 'C62', 'PI', 'C62'], 'REF3 : montant différent ; REF5 : frais');
    const sans = await lire(fichier(LIGNES, pages), Object.freeze([Object.freeze({ ...regle, lireUnitesFacturX: undefined })]));
    assert.deepEqual(sans.lignes.map((l) => l.unite), Array(5).fill('C62'));
    const nu = (x) => ({ scan: x.scan, lignes: x.lignes.map(({ unite, ...l }) => l), avertissements: x.avertissements });
    assert.deepEqual(nu(r), nu(sans));
  });
  test('AG-B1 avoir : le PDF imprime quantité et montant avec le signe inverse du fichier électronique', async () => {
    const pdfAvoir = [rang({ nb: '-60,0000', q: '-0,6000', m: '-120,00' })];
    assert.deepEqual(unites([ligne()], pdfAvoir, true), ['CT']);
    assert.deepEqual(unites([ligne()], pdfAvoir, false), [null], 'hors avoir, un signe différent n\'est pas une preuve');
    assert.deepEqual(unites([ligne({ quantite: -0.6, total_ht: -120 })], [rang()], true), ['CT'], 'ligne reprise dans un avoir');
    const pages = [PAGES[0].map((r) => r.replaceAll('| 1,0000 |', '| -1,0000 |').replace(/(\| PI \| [\d,]+ \| )([\d,]+)/, '$1-$2'))];
    const f = { nom: 'a.pdf', octets: pdf({ rangees: pages, joints: [{ nom: 'factur-x.xml', contenu: xml(LIGNES).replace('<ram:TypeCode>380<', '<ram:TypeCode>381<') }] }) };
    const r = await lire(f);
    assert.equal(r.scan.type_document, 'avoir');
    assert.deepEqual(r.lignes.map((l) => l.unite), ['PI', 'PI', 'PI', 'PI', 'C62']);
  });
  test('AG-B2 rangée absente, référence, désignation ou nombre différent, unité douteuse : rien, sans erreur', () => {
    for (const x of [{ ref: 'REF2' }, { nom: 'Autre bloc' }, { q: '0,7000' }, { p: '201,00' }, { m: '120,01' }, { u: '12' }, { u: 'CENT' }, { u: '' }]) assert.deepEqual(unites([ligne()], [rang(x)]), [null], JSON.stringify(x));
    assert.deepEqual(unites([ligne()], []), [null]);
    assert.deepEqual(unites([ligne({ reference: null }), ligne({ quantite: null })], [rang()]), [null, null]);
    assert.deepEqual(regle.lireUnitesFacturX(), []);
    assert.deepEqual(regle.lireUnitesFacturX({ lignes: [ligne()], rangs: null }), [null]);
  });
  test('AG-B2 rangées identiques en double : acceptées avec la même unité, refusées avec deux unités', () => {
    assert.deepEqual(unites([ligne(), ligne()], [rang(), rang()]), ['CT', 'CT']);
    assert.deepEqual(unites([ligne(), ligne()], [rang(), rang({ u: 'PI' })]), [null, null]);
  });
  test('AG-B3 une ligne de frais garde l\'unité du fichier électronique', () => {
    assert.deepEqual(unites([ligne({ designation: 'Frais de gestion' })], [rang({ nom: 'Frais de gestion' })]), [null]);
  });
  test('AG-B5 la règle est décrite dans « Règles de lecture »', () => {
    assert.ok(fournisseurReel.regles.some((r) => r.code === 'unite_imprimee'));
  });
});
