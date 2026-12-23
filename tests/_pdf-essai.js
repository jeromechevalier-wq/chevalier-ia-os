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

// PR « OCR des scans » (22/12/2026) : image noir et blanc INVENTÉE d'un petit tableau de facture (« Facture FA-130-001 », « Fournisseur 1 », REF-A1 Tube cuivre 16 mm 10 600,00,
// REF-A2 Raccord laiton 4 300,00, « Total HT 900,00 »), 1 240 × 1 754 points (A4 à 150 points par pouce), 1 bit par point compressé Flate ; fabriquée avec Pillow (police Arial 30). Aucune vraie facture.
const SCAN_TABLEAU = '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';

/** Un PDF d'une page A4 sans texte, dont le seul contenu est le tableau inventé ci-dessus, posé sur toute la page (`tourne` : page tournée d'un quart de tour, l'image suit ;
 * `couches` : le scan en deux couches, un fond blanc puis le texte seul, dans une image noire à trous). */
export function pdfScanTableau({ tourne = false, couches = false } = {}) {
  const image = Buffer.from(SCAN_TABLEAU, 'base64');
  const contenu = couches ? 'q 595 0 0 842 0 0 cm /Fond Do Q q 595 0 0 842 0 0 cm /Texte Do Q' : 'q 595 0 0 842 0 0 cm /Im1 Do Q';
  const objets = [
    '<< /Type /Catalog /Pages 2 0 R >>',
    '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
    `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842]${tourne ? ' /Rotate 90' : ''} /Contents 4 0 R /Resources << /XObject << ${couches ? '/Fond 6 0 R /Texte 7 0 R' : '/Im1 5 0 R'} >> >> >>`,
    `<< /Length ${contenu.length} >>\nstream\n${contenu}\nendstream`,
    `<< /Type /XObject /Subtype /Image /Width 1240 /Height 1754 /ColorSpace /DeviceGray /BitsPerComponent 1${couches ? ' /Decode [1 0]' : ''} /Filter /FlateDecode /Length ${image.length} >>\nstream\n${image.toString('latin1')}\nendstream`,
    ...(couches ? ['<< /Type /XObject /Subtype /Image /Width 1 /Height 1 /ColorSpace /DeviceGray /BitsPerComponent 8 /Filter /ASCIIHexDecode /Length 3 >>\nstream\nFF>\nendstream',
      '<< /Type /XObject /Subtype /Image /Width 1 /Height 1 /ColorSpace /DeviceGray /BitsPerComponent 8 /SMask 5 0 R /Filter /ASCIIHexDecode /Length 3 >>\nstream\n00>\nendstream'] : []),
  ];
  let sortie = '%PDF-1.4\n';
  const positions = [];
  objets.forEach((corps, i) => { positions.push(Buffer.byteLength(sortie, 'latin1')); sortie += `${i + 1} 0 obj\n${corps}\nendobj\n`; });
  const xref = Buffer.byteLength(sortie, 'latin1');
  sortie += `xref\n0 ${objets.length + 1}\n0000000000 65535 f \n${positions.map((p) => `${String(p).padStart(10, '0')} 00000 n \n`).join('')}`;
  sortie += `trailer\n<< /Size ${objets.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
  return Buffer.from(sortie, 'latin1');
}
