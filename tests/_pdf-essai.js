// Fabrique de petits PDF INVENTÉS pour les tests de lecture des factures (fournisseur et lignes factices, exemple.test).
// pdf({ texte, joints: [{ nom, contenu, compresse? }] }) -> Uint8Array ; un PDF sans texte (texte '') imite un scan.
import { deflateSync } from 'node:zlib';

// `rangees` : plusieurs pages, chacune une liste de rangées « cellule | cellule » posées de haut en bas (une page vide : []).
export function pdf({ texte = '', joints = [], rangees = null, image = false } = {}) {
  const objets = [];
  const ajouter = (corps) => { objets.push(corps); return objets.length; };
  const flux = (dict, contenu) => `<< ${dict} /Length ${Buffer.byteLength(contenu, 'latin1')} >>\nstream\n${contenu}\nendstream`;
  const police = ajouter('<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>');
  const echappe = (t) => t.replace(/[\\()]/g, (c) => `\\${c}`);
  const poser = (rangs) => rangs.map((r, i) => {
    let x = 20;
    return r.split(' | ').map((c) => { const t = `BT /F1 6 Tf ${x} ${810 - i * 12} Td (${echappe(c)}) Tj ET`; x += c.length * 4 + 30; return t; }).join('\n');
  }).join('\n') || '0 0 10 10 re f';
  // `image` : une petite image inventée (1 point gris) posée en haut de la première page, comme un logo d'en-tête.
  const img = image ? ajouter(flux('/Type /XObject /Subtype /Image /Width 1 /Height 1 /ColorSpace /DeviceGray /BitsPerComponent 8', 'x')) : 0;
  const logo = image ? 'q 50 0 0 50 20 760 cm /Im1 Do Q\n' : '';
  const contenus = (rangees ? rangees.map(poser) : [texte ? `BT /F1 11 Tf 40 780 Td (${echappe(texte)}) Tj ET` : '0 0 10 10 re f']).map((c, i) => ajouter(flux('', i === 0 ? logo + c : c)));
  const pages = objets.length + contenus.length + 1; // numéro réservé du nœud « Pages »
  const feuilles = contenus.map((cp) => ajouter(`<< /Type /Page /Parent ${pages} 0 R /MediaBox [0 0 595 842] /Contents ${cp} 0 R /Resources << /Font << /F1 ${police} 0 R >>${image ? ` /XObject << /Im1 ${img} 0 R >>` : ''} >> >>`));
  const noeudPages = ajouter(`<< /Type /Pages /Kids [${feuilles.map((p) => `${p} 0 R`).join(' ')}] /Count ${feuilles.length} >>`);
  const noms = [];
  for (const j of joints) {
    // `compresse` : le contenu est écrit compressé (Flate), comme un vrai PDF ; sert au test « bombe » (un petit fichier qui se décompresse en très gros).
    const ef = ajouter(j.compresse ? flux('/Type /EmbeddedFile /Subtype /text#2Fxml /Filter /FlateDecode', deflateSync(Buffer.from(j.contenu)).toString('latin1')) : flux('/Type /EmbeddedFile /Subtype /text#2Fxml', j.contenu));
    const fs = ajouter(`<< /Type /Filespec /F (${j.nom}) /UF (${j.nom}) /EF << /F ${ef} 0 R >> >>`);
    noms.push(`(${j.nom}) ${fs} 0 R`);
  }
  const names = noms.length ? ` /Names << /EmbeddedFiles << /Names [${noms.join(' ')}] >> >>` : '';
  const racine = ajouter(`<< /Type /Catalog /Pages ${noeudPages} 0 R${names} >>`);
  let sortie = '%PDF-1.7\n';
  const positions = [];
  objets.forEach((corps, i) => { positions.push(Buffer.byteLength(sortie, 'latin1')); sortie += `${i + 1} 0 obj\n${corps}\nendobj\n`; });
  const xref = Buffer.byteLength(sortie, 'latin1');
  sortie += `xref\n0 ${objets.length + 1}\n0000000000 65535 f \n${positions.map((p) => `${String(p).padStart(10, '0')} 00000 n \n`).join('')}`;
  sortie += `trailer\n<< /Size ${objets.length + 1} /Root ${racine} 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
  return new Uint8Array(Buffer.from(sortie, 'latin1'));
}

const E = (contexte, lignes = '', totaux = '') => `<?xml version="1.0" encoding="UTF-8"?>
<rsm:CrossIndustryInvoice xmlns:rsm="urn:un:unece:uncefact:data:standard:CrossIndustryInvoice:100" xmlns:ram="urn:un:unece:uncefact:data:standard:ReusableAggregateBusinessInformationEntity:100" xmlns:udt="urn:un:unece:uncefact:data:standard:UnqualifiedDataType:100">
<rsm:ExchangedDocumentContext><ram:GuidelineSpecifiedDocumentContextParameter><ram:ID>${contexte}</ram:ID></ram:GuidelineSpecifiedDocumentContextParameter></rsm:ExchangedDocumentContext>
<rsm:ExchangedDocument><ram:ID>FA-2026-0042</ram:ID><ram:TypeCode>380</ram:TypeCode><ram:IssueDateTime><udt:DateTimeString format="102">20261115</udt:DateTimeString></ram:IssueDateTime></rsm:ExchangedDocument>
<rsm:SupplyChainTradeTransaction>${lignes}
<ram:ApplicableHeaderTradeAgreement><ram:SellerTradeParty><ram:Name>Fournisseur Exemple SARL</ram:Name><ram:SpecifiedLegalOrganization><ram:ID schemeID="0002">12345678900011</ram:ID></ram:SpecifiedLegalOrganization></ram:SellerTradeParty><ram:BuyerTradeParty><ram:Name>Client Exemple</ram:Name></ram:BuyerTradeParty></ram:ApplicableHeaderTradeAgreement>
<ram:ApplicableHeaderTradeDelivery/>
<ram:ApplicableHeaderTradeSettlement><ram:InvoiceCurrencyCode>EUR</ram:InvoiceCurrencyCode><ram:SpecifiedTradeSettlementPaymentMeans><ram:PayeePartyCreditorFinancialAccount><ram:IBANID>FR7612345678901234567890123</ram:IBANID></ram:PayeePartyCreditorFinancialAccount></ram:SpecifiedTradeSettlementPaymentMeans>${totaux}</ram:ApplicableHeaderTradeSettlement>
</rsm:SupplyChainTradeTransaction></rsm:CrossIndustryInvoice>`;

const TOTAUX = '<ram:SpecifiedTradeSettlementHeaderMonetarySummation><ram:TaxBasisTotalAmount>100.00</ram:TaxBasisTotalAmount><ram:TaxTotalAmount currencyID="EUR">20.00</ram:TaxTotalAmount><ram:GrandTotalAmount>120.00</ram:GrandTotalAmount><ram:DuePayableAmount>120.00</ram:DuePayableAmount></ram:SpecifiedTradeSettlementHeaderMonetarySummation>';
const LIGNES = [['1', 'Tube cuivre 16 mm', 'TC16', '10', '6.00', '60.00'], ['2', 'Raccord laiton', 'RL1', '4', '10.00', '40.00']].map(([n, nom, ref, q, pu, t]) => `<ram:IncludedSupplyChainTradeLineItem><ram:AssociatedDocumentLineDocument><ram:LineID>${n}</ram:LineID></ram:AssociatedDocumentLineDocument><ram:SpecifiedTradeProduct><ram:SellerAssignedID>${ref}</ram:SellerAssignedID><ram:Name>${nom}</ram:Name></ram:SpecifiedTradeProduct><ram:SpecifiedLineTradeAgreement><ram:NetPriceProductTradePrice><ram:ChargeAmount>${pu}</ram:ChargeAmount></ram:NetPriceProductTradePrice></ram:SpecifiedLineTradeAgreement><ram:SpecifiedLineTradeDelivery><ram:BilledQuantity unitCode="C62">${q}</ram:BilledQuantity></ram:SpecifiedLineTradeDelivery><ram:SpecifiedLineTradeSettlement><ram:ApplicableTradeTax><ram:RateApplicablePercent>20.00</ram:RateApplicablePercent></ram:ApplicableTradeTax><ram:SpecifiedTradeSettlementLineMonetarySummation><ram:LineTotalAmount>${t}</ram:LineTotalAmount></ram:SpecifiedTradeSettlementLineMonetarySummation></ram:SpecifiedLineTradeSettlement></ram:IncludedSupplyChainTradeLineItem>`).join('');

/** XML Factur-X inventé : profil 'en16931' (avec 2 lignes), 'minimum' ou 'basicwl' (sans lignes). */
export function xmlFacturX(profil = 'en16931') {
  if (profil === 'minimum') return E('urn:factur-x.eu:1p0:minimum', '', TOTAUX);
  if (profil === 'basicwl') return E('urn:factur-x.eu:1p0:basicwl', '', TOTAUX);
  return E('urn:cen.eu:en16931:2017', LIGNES, TOTAUX);
}
