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

// AD1 : `vendeur` et `expedition` = [rue, code postal, ville] INVENTÉS, adresse du vendeur et lieu d'expédition (ShipFromTradeParty) ; absents = comme avant.
const adresseXml = (a) => (a ? `<ram:PostalTradeAddress><ram:PostcodeCode>${a[1]}</ram:PostcodeCode><ram:LineOne>${a[0]}</ram:LineOne><ram:CityName>${a[2]}</ram:CityName></ram:PostalTradeAddress>` : '');
const E = (contexte, lignes = '', totaux = '', { vendeur = null, expedition = null } = {}) => `<?xml version="1.0" encoding="UTF-8"?>
<rsm:CrossIndustryInvoice xmlns:rsm="urn:un:unece:uncefact:data:standard:CrossIndustryInvoice:100" xmlns:ram="urn:un:unece:uncefact:data:standard:ReusableAggregateBusinessInformationEntity:100" xmlns:udt="urn:un:unece:uncefact:data:standard:UnqualifiedDataType:100">
<rsm:ExchangedDocumentContext><ram:GuidelineSpecifiedDocumentContextParameter><ram:ID>${contexte}</ram:ID></ram:GuidelineSpecifiedDocumentContextParameter></rsm:ExchangedDocumentContext>
<rsm:ExchangedDocument><ram:ID>FA-2026-0042</ram:ID><ram:TypeCode>380</ram:TypeCode><ram:IssueDateTime><udt:DateTimeString format="102">20261115</udt:DateTimeString></ram:IssueDateTime></rsm:ExchangedDocument>
<rsm:SupplyChainTradeTransaction>${lignes}
<ram:ApplicableHeaderTradeAgreement><ram:SellerTradeParty><ram:Name>Fournisseur Exemple SARL</ram:Name><ram:SpecifiedLegalOrganization><ram:ID schemeID="0002">12345678900011</ram:ID></ram:SpecifiedLegalOrganization>${adresseXml(vendeur)}</ram:SellerTradeParty><ram:BuyerTradeParty><ram:Name>Client Exemple</ram:Name></ram:BuyerTradeParty></ram:ApplicableHeaderTradeAgreement>
${expedition ? `<ram:ApplicableHeaderTradeDelivery><ram:ShipFromTradeParty><ram:Name>Dépôt</ram:Name>${adresseXml(expedition)}</ram:ShipFromTradeParty></ram:ApplicableHeaderTradeDelivery>` : '<ram:ApplicableHeaderTradeDelivery/>'}
<ram:ApplicableHeaderTradeSettlement><ram:InvoiceCurrencyCode>EUR</ram:InvoiceCurrencyCode><ram:SpecifiedTradeSettlementPaymentMeans><ram:PayeePartyCreditorFinancialAccount><ram:IBANID>FR7612345678901234567890123</ram:IBANID></ram:PayeePartyCreditorFinancialAccount></ram:SpecifiedTradeSettlementPaymentMeans>${totaux}</ram:ApplicableHeaderTradeSettlement>
</rsm:SupplyChainTradeTransaction></rsm:CrossIndustryInvoice>`;

const TOTAUX = '<ram:SpecifiedTradeSettlementHeaderMonetarySummation><ram:TaxBasisTotalAmount>100.00</ram:TaxBasisTotalAmount><ram:TaxTotalAmount currencyID="EUR">20.00</ram:TaxTotalAmount><ram:GrandTotalAmount>120.00</ram:GrandTotalAmount><ram:DuePayableAmount>120.00</ram:DuePayableAmount></ram:SpecifiedTradeSettlementHeaderMonetarySummation>';
const LIGNES = [['1', 'Tube cuivre 16 mm', 'TC16', '10', '6.00', '60.00'], ['2', 'Raccord laiton', 'RL1', '4', '10.00', '40.00']].map(([n, nom, ref, q, pu, t]) => `<ram:IncludedSupplyChainTradeLineItem><ram:AssociatedDocumentLineDocument><ram:LineID>${n}</ram:LineID></ram:AssociatedDocumentLineDocument><ram:SpecifiedTradeProduct><ram:SellerAssignedID>${ref}</ram:SellerAssignedID><ram:Name>${nom}</ram:Name></ram:SpecifiedTradeProduct><ram:SpecifiedLineTradeAgreement><ram:NetPriceProductTradePrice><ram:ChargeAmount>${pu}</ram:ChargeAmount></ram:NetPriceProductTradePrice></ram:SpecifiedLineTradeAgreement><ram:SpecifiedLineTradeDelivery><ram:BilledQuantity unitCode="C62">${q}</ram:BilledQuantity></ram:SpecifiedLineTradeDelivery><ram:SpecifiedLineTradeSettlement><ram:ApplicableTradeTax><ram:RateApplicablePercent>20.00</ram:RateApplicablePercent></ram:ApplicableTradeTax><ram:SpecifiedTradeSettlementLineMonetarySummation><ram:LineTotalAmount>${t}</ram:LineTotalAmount></ram:SpecifiedTradeSettlementLineMonetarySummation></ram:SpecifiedLineTradeSettlement></ram:IncludedSupplyChainTradeLineItem>`).join('');

/** XML Factur-X inventé : profil 'en16931' (avec 2 lignes), 'minimum' ou 'basicwl' (sans lignes). */
export function xmlFacturX(profil = 'en16931', adresses = {}) {
  if (profil === 'minimum') return E('urn:factur-x.eu:1p0:minimum', '', TOTAUX, adresses);
  if (profil === 'basicwl') return E('urn:factur-x.eu:1p0:basicwl', '', TOTAUX, adresses);
  return E('urn:cen.eu:en16931:2017', LIGNES, TOTAUX, adresses);
}

// Image noir et blanc INVENTÉE (cadre, pavé noir, « SCAN ESSAI », « Facture inventee », 8 traits), 600 × 800 points, compressée CCITT groupe 4
// comme un scan de photocopieur ; fabriquée le 16/12/2026 avec Pillow (TIFF « group4 », bande unique extraite). Aucune vraie facture.
const SCAN_G4 = 'JqBtAv//////yGhlC////ngNgan/////////////////////////////////yGkupf//////////////////////////////////////////////////////////////////////////////////////////////////////////+P//////////////////////////////////////////////////////////////////5BVOQMUIZApyDc/4IMEDIbKEF/IPxDYrBBggyGyhDH/oMJrfoNBr/poO/007/00+/TT/9NNP9NNP/mY6Jy9/Mx5mP/6Twg3PLfPgXTpPPL/02k63/TdNrf/vTf3++///pdP//0//Y7BLd/Y2K3/3j88v3f/8GlT9/BwdP/s6hit7fs6gwdQ0b/4P/+VAoOD//Yf+37DYf/7D0m/9hsNJv/b/2/bb//Df+/hsN//hvSb78NhtJv/IMun+/PhqSBGn/4N8ffg2Dcf+D2QXdPb8HB0/93g//d//Ia9voP2PIZVuR2//gvdJ74Lgun/3tr/33//raz4J39dZ8E/7aTDCSTf7aTaSTf/DViv3kmYaw1//Y3/9jY//6aVvfqlb/2mFXvtNV/4aDS/4aDS/+wgYLvfYTC7/wYIREREGCBghEfxEf///////////////////////////////////////////yGsEIHocgeDX5A8Cwf/C4X/XX/C4X/XX///nwPCx///8hl0IZ55BkwhfIKXkFXyBf8gv5DR/+EGEGCOrPiHyPQYQZAv5LggyPyF8IMheCDBHUQMIP/CYQf+oQfp+EHp4QYQf/af+kn6fp6emn/qv8afG2knHpp/6Pm5m3/zO8nb+Z2Tt8zszv8lx3ScGfE+gg3070gg3Tgz4gQbQQb/wa6b/k4n67X6///x+C/qn9/p9+np/9Uh/pb63pbr1tb/yGCP//+1////yFq/6j/eo/44/58FH//+1///1///////RIX//96///5mf/58NL+s+Gz8+Gg+GQDf+l///t////XkS///6////bg/9v/2/22//XX18i3+9ZFv/It5Fv/vuu17QP+O0D/tA7QP/1bWzD2u2l/tpfZh20m0v9jio2Pj/aj+OOP/2n9r/a92mv9khNrZ0Xa/dr9pr/acNO14YX9Bhe4YQYX+GFYYQaDBeGF/hheGgwgwvxERERERERERER////////////////////////////////////////////////////////IaTIJf////////////////////j///////////////////////+Q0mQS/////////////////////H///////////////////////8hpMgl////////////////////+P///////////////////////5DSZBL////////////////////8f///////////////////////yGkyCX////////////////////4////////////////////////kNJkEv////////////////////x////////////////////////IaTIJf////////////////////j///////////////////////+Q0mQS/////////////////////H/////////////////////////////////////////////////////////////////////////////////////////////////4////H//////gAgAg==';

/** Un PDF d'une page A4 sans texte, dont le seul contenu est l'image CCITT ci-dessus (pdf.js ne la dessine qu'avec son décodeur jbig2.wasm). */
export function pdfScanCcitt() {
  const image = Buffer.from(SCAN_G4, 'base64');
  const contenu = 'q 595 0 0 842 0 0 cm /Im1 Do Q';
  const objets = [
    '<< /Type /Catalog /Pages 2 0 R >>',
    '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Contents 4 0 R /Resources << /XObject << /Im1 5 0 R >> >> >>',
    `<< /Length ${contenu.length} >>\nstream\n${contenu}\nendstream`,
    `<< /Type /XObject /Subtype /Image /Width 600 /Height 800 /ColorSpace /DeviceGray /BitsPerComponent 1 /Filter /CCITTFaxDecode /DecodeParms << /K -1 /Columns 600 /Rows 800 /BlackIs1 true >> /Length ${image.length} >>\nstream\n${image.toString('latin1')}\nendstream`,
  ];
  let sortie = '%PDF-1.4\n';
  const positions = [];
  objets.forEach((corps, i) => { positions.push(Buffer.byteLength(sortie, 'latin1')); sortie += `${i + 1} 0 obj\n${corps}\nendobj\n`; });
  const xref = Buffer.byteLength(sortie, 'latin1');
  sortie += `xref\n0 ${objets.length + 1}\n0000000000 65535 f \n${positions.map((p) => `${String(p).padStart(10, '0')} 00000 n \n`).join('')}`;
  sortie += `trailer\n<< /Size ${objets.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
  return Buffer.from(sortie, 'latin1');
}
