// Ligne 71 (21/12/2026) : accents cassés (« r�sine ») dans les désignations d'une facture électronique Factur-X dont le XML intégré est écrit
// en Latin-1 / Windows-1252 (un octet par lettre accentuée) sans le déclarer. TOUT est INVENTÉ : fournisseur, numéros, textes. Aucune IA, aucun réseau.
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { lireFacturX } from '../functions/src/base/lecture-factures/facturx.js';
import { decoderXml } from '../functions/src/base/lecture-factures/xml-sur.js';

const xml = (designation, declaration = ' encoding="UTF-8"') => `<?xml version="1.0"${declaration}?>
<rsm:CrossIndustryInvoice xmlns:rsm="urn:un:unece:uncefact:data:standard:CrossIndustryInvoice:100" xmlns:ram="urn:un:unece:uncefact:data:standard:ReusableAggregateBusinessInformationEntity:100" xmlns:udt="urn:un:unece:uncefact:data:standard:UnqualifiedDataType:100">
<rsm:ExchangedDocumentContext><ram:GuidelineSpecifiedDocumentContextParameter><ram:ID>urn:cen.eu:en16931:2017</ram:ID></ram:GuidelineSpecifiedDocumentContextParameter></rsm:ExchangedDocumentContext>
<rsm:ExchangedDocument><ram:ID>ESSAI-0001</ram:ID><ram:TypeCode>380</ram:TypeCode><ram:IssueDateTime><udt:DateTimeString format="102">20320430</udt:DateTimeString></ram:IssueDateTime></rsm:ExchangedDocument>
<rsm:SupplyChainTradeTransaction>
<ram:IncludedSupplyChainTradeLineItem><ram:AssociatedDocumentLineDocument><ram:LineID>1</ram:LineID></ram:AssociatedDocumentLineDocument>
<ram:SpecifiedTradeProduct><ram:SellerAssignedID>REF1</ram:SellerAssignedID><ram:Name>${designation}</ram:Name><ram:Description>Ligne inventée N° BL:1234567890</ram:Description></ram:SpecifiedTradeProduct>
<ram:SpecifiedLineTradeAgreement><ram:NetPriceProductTradePrice><ram:ChargeAmount>100</ram:ChargeAmount></ram:NetPriceProductTradePrice></ram:SpecifiedLineTradeAgreement>
<ram:SpecifiedLineTradeDelivery><ram:BilledQuantity unitCode="C62">1</ram:BilledQuantity></ram:SpecifiedLineTradeDelivery>
<ram:SpecifiedLineTradeSettlement><ram:ApplicableTradeTax><ram:RateApplicablePercent>20</ram:RateApplicablePercent></ram:ApplicableTradeTax><ram:SpecifiedTradeSettlementLineMonetarySummation><ram:LineTotalAmount>100</ram:LineTotalAmount></ram:SpecifiedTradeSettlementLineMonetarySummation></ram:SpecifiedLineTradeSettlement></ram:IncludedSupplyChainTradeLineItem>
<ram:ApplicableHeaderTradeAgreement><ram:SellerTradeParty><ram:Name>Négoce Inventé</ram:Name></ram:SellerTradeParty><ram:BuyerTradeParty><ram:Name>Client Inventé</ram:Name></ram:BuyerTradeParty></ram:ApplicableHeaderTradeAgreement>
<ram:ApplicableHeaderTradeSettlement><ram:InvoiceCurrencyCode>EUR</ram:InvoiceCurrencyCode><ram:SpecifiedTradeSettlementHeaderMonetarySummation><ram:TaxBasisTotalAmount>100</ram:TaxBasisTotalAmount><ram:TaxTotalAmount currencyID="EUR">20</ram:TaxTotalAmount><ram:GrandTotalAmount>120</ram:GrandTotalAmount><ram:DuePayableAmount>120</ram:DuePayableAmount></ram:SpecifiedTradeSettlementHeaderMonetarySummation></ram:ApplicableHeaderTradeSettlement>
</rsm:SupplyChainTradeTransaction></rsm:CrossIndustryInvoice>`;

// Le XML écrit en Windows-1252 (un octet par lettre accentuée, « € » = 0x80, « ’ » = 0x92), comme le fichier abîmé, mais qui se DÉCLARE en UTF-8.
const enWindows1252 = (texte) => Buffer.from([...texte].map((c) => {
  const speciaux = { '€': 0x80, '’': 0x92 };
  if (speciaux[c] !== undefined) return speciaux[c];
  const code = c.codePointAt(0);
  if (code > 0xff) throw new Error(`caractère hors Windows-1252 dans l'essai : ${c}`);
  return code;
}));
const designation = (octets) => lireFacturX(octets).lignes[0].designation;

describe('ligne 71 : accents d\'un XML Factur-X écrit en Latin-1 / Windows-1252 sans le déclarer', () => {
  for (const [nom, texte] of [
    ['é', 'Cartouche de scellement résine'],
    ['è', 'Lattes pour cloison légère et pièce'],
    ['à', 'Mortier prêt à gâcher'],
    ['ç', 'Façade enduit maçon'],
    ['ô', 'Contrôle de pose côté rue'],
    ['euro', 'Éco-participation 0,50 €'],
    ['apostrophe typographique', 'Bande d’étanchéité'],
  ]) {
    test(`71-${nom} : « ${texte} » est lu sans « � »`, () => {
      const lu = designation(enWindows1252(xml(texte)));
      assert.equal(lu, texte);
      assert.ok(!lu.includes('\uFFFD'));
    });
  }
  test('71-sans déclaration : même lecture quand le XML ne déclare aucun codage', () => {
    assert.equal(designation(enWindows1252(xml('Cartouche de scellement résine', ''))), 'Cartouche de scellement résine');
  });
  test('71-description : le « ° » de « N° BL » de la description est lu aussi', () => {
    assert.equal(lireFacturX(enWindows1252(xml('Article'))).lignes[0].description, 'Ligne inventée N° BL:1234567890');
  });
  test('71-déclaré Latin-1 : toujours lu en Windows-1252 (comportement de la PR 1280 gardé)', () => {
    assert.equal(designation(enWindows1252(xml('Façade résine 10 €', ' encoding="ISO-8859-1"'))), 'Façade résine 10 €');
  });
  test('71-UTF-8 correct : un document UTF-8 valide reste lu exactement pareil', () => {
    const texte = 'Cartouche résine, pièce, à, ç, ô, 10 €, l’étanchéité';
    const octets = Buffer.from(xml(texte), 'utf8');
    assert.equal(designation(octets), texte);
    assert.equal(decoderXml(octets), new TextDecoder('utf-8').decode(octets));
    // Avec la marque UTF-8 en tête : idem.
    assert.equal(designation(Buffer.concat([Buffer.from([0xef, 0xbb, 0xbf]), octets])), texte);
  });
  test('71-mélange : un fichier UTF-8 abîmé par quelques octets Latin-1 garde ses vrais caractères UTF-8', () => {
    const octets = Buffer.concat([Buffer.from('Cl\u00e9 ', 'utf8'), Buffer.from([0x72, 0xe9, 0x73, 0x69, 0x6e, 0x65]), Buffer.from(' 5 \u20ac', 'utf8')]);
    assert.equal(decoderXml(octets), 'Clé résine 5 €');
  });
  test('71-octets en fin de fichier : un octet de tête UTF-8 coupé à la fin est lu en Windows-1252, sans plantage', () => {
    assert.equal(decoderXml(Buffer.from([0x61, 0xe9])), 'aé');
    assert.equal(decoderXml(Buffer.from([0x61, 0xc3])), 'aÃ');
  });
  test('71-suites de 3 et 4 octets : un « € » et un émoji UTF-8 valides au milieu d\'octets isolés restent justes', () => {
    const octets = Buffer.concat([Buffer.from([0xe9]), Buffer.from('\u20ac', 'utf8'), Buffer.from([0xe8]), Buffer.from('\u{1F9F1}', 'utf8'), Buffer.from([0xe0])]);
    assert.equal(decoderXml(octets), 'é\u20acè\u{1F9F1}à');
  });
  test('71-octets sans lettre (0x81, 0x8D, 0x8F, 0x90, 0x9D) : « � » visible, jamais un caractère invisible', () => {
    assert.equal(decoderXml(Buffer.from([0x61, 0x81, 0x8d, 0x8f, 0x90, 0x9d, 0xe9])), 'a\uFFFD\uFFFD\uFFFD\uFFFD\uFFFDé');
  });
  test('71-marque d\'ordre des octets au milieu du fichier : gardée', () => {
    assert.equal(decoderXml(Buffer.from([0x61, 0xe9, 0xef, 0xbb, 0xbf, 0x62])), 'aé\uFEFFb');
  });
  test('71-durée : 2 Mo d\'octets invalides décodés en temps raisonnable (borne large)', () => {
    for (const octet of [0xe9, 0x80]) {
      const gros = Buffer.alloc(2 * 1024 * 1024, octet);
      const t0 = performance.now();
      const texte = decoderXml(gros);
      const ms = performance.now() - t0;
      assert.equal(texte.length, gros.length);
      assert.ok(ms < 1000, `décodage trop lent : ${Math.round(ms)} ms`);
    }
    const alterne = Buffer.alloc(2 * 1024 * 1024);
    for (let k = 0; k < alterne.length; k += 2) { alterne[k] = 0x61; alterne[k + 1] = 0xe9; }
    const t0 = performance.now();
    assert.equal(decoderXml(alterne).length, alterne.length);
    assert.ok(performance.now() - t0 < 1000, 'un octet sur deux invalide : trop lent');
  });
});
