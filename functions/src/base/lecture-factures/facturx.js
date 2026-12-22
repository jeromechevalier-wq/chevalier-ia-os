// Lecture du Factur-X (PR 7a, critères 7a.1 et 7a.2) : le XML intégré au PDF (syntaxe CII) est lu SANS appel à l'IA.
// Profils sans lignes (MINIMUM, BASIC WL) : l'en-tête est lu, les lignes sont marquées « à lire comme un PDF » (le traitement par l'IA est la PR 7b).
// Le XML seul (UBL ou CII hors d'un PDF) reste « non lu en V1 » (Q4) : ce lecteur ne sert que pour le XML tiré d'un PDF.
import { lireXmlSur, decoderEntites } from './xml-sur.js';

const NOMS_CONNUS = ['factur-x.xml', 'zugferd-invoice.xml', 'xrechnung.xml'];

const nœud = (o, ...chemin) => chemin.reduce((n, k) => (n && typeof n === 'object' ? n[k] : undefined), o);
const liste = (v) => (v === undefined || v === null ? [] : Array.isArray(v) ? v : [v]);
const texte = (v) => {
  if (v === undefined || v === null) return null;
  const t = typeof v === 'object' ? v['#text'] : v;
  return t === undefined || t === null || String(t).trim() === '' ? null : decoderEntites(String(t).trim());   // entités décodées ici (le lecteur XML n'en résout aucune)
};
/** Un champ répété (TaxTotalAmount en deux devises) : celui de la devise de la facture, sinon le premier. */
const parDevise = (v, devise) => {
  const l = liste(v);
  return (devise && l.find((x) => x && typeof x === 'object' && x['@_currencyID'] === devise)) ?? l[0];
};
const nombre = (v) => { const t = texte(v); if (t === null) return null; const n = Number(t); return Number.isFinite(n) ? n : null; };
/** Date CII (format 102 : AAAAMMJJ, ou 610 : AAAAMM) -> AAAA-MM-JJ. */
const dateIso = (v) => {
  const t = texte(nœud(v, 'DateTimeString') ?? v);
  if (!t) return null;
  const m = /^(\d{4})(\d{2})(\d{2})$/.exec(t) ?? /^(\d{4})-(\d{2})-(\d{2})/.exec(t);
  return m ? `${m[1]}-${m[2]}-${m[3]}` : null;
};

/** Le profil d'après l'identifiant de contexte (ex. « urn:factur-x.eu:1p0:basicwl »). */
export function profilFacturX(identifiant) {
  const id = String(identifiant ?? '').toLowerCase();
  if (id.includes('minimum')) return 'MINIMUM';
  if (id.includes('basicwl')) return 'BASIC WL';
  if (id.endsWith(':basic') || id.endsWith('#basic')) return 'BASIC';
  if (id.includes('extended')) return 'EXTENDED';
  if (id.includes('en16931') || id.includes('comfort')) return 'EN 16931';
  return id ? 'INCONNU' : null;
}
const PROFILS_SANS_LIGNES = new Set(['MINIMUM', 'BASIC WL']);

/** Choisit, parmi les pièces jointes d'un PDF, celle qui est un XML de facture (nom connu d'abord). Rend { nom, octets } ou null. */
export function choisirXmlFacture(joints) {
  const xml = (joints ?? []).filter((j) => /\.xml$/i.test(j.nom));
  for (const n of NOMS_CONNUS) {
    const trouve = xml.find((j) => j.nom.toLowerCase() === n);
    if (trouve) return trouve;
  }
  return xml.find((j) => /invoice|facture|factur/i.test(j.nom)) ?? xml[0] ?? null;
}

/** Vrai si l'objet lu est une facture CII (racine CrossIndustryInvoice). */
export const estCii = (objet) => Boolean(objet?.CrossIndustryInvoice);

/**
 * Lit un XML Factur-X (octets ou texte). Rend :
 * { profil, entete, lignes, lignes_a_lire_comme_pdf, raison_lignes }
 * Lève ErreurXml si le XML est piégé, trop gros ou illisible, et une Error simple si la racine n'est pas une facture CII.
 */
export function lireFacturX(contenuXml) {
  const objet = lireXmlSur(contenuXml);
  const racine = objet.CrossIndustryInvoice;
  if (!racine) throw new Error('Ce XML n\'est pas une facture Factur-X (racine CrossIndustryInvoice absente).');

  const profil = profilFacturX(texte(nœud(racine, 'ExchangedDocumentContext', 'GuidelineSpecifiedDocumentContextParameter', 'ID')));
  const doc = racine.ExchangedDocument ?? {};
  const transaction = racine.SupplyChainTradeTransaction ?? {};
  const accord = transaction.ApplicableHeaderTradeAgreement ?? {};
  const reglement = transaction.ApplicableHeaderTradeSettlement ?? {};
  const totaux = reglement.SpecifiedTradeSettlementHeaderMonetarySummation ?? {};
  const vendeur = accord.SellerTradeParty ?? {};
  const acheteur = accord.BuyerTradeParty ?? {};
  const moyen = liste(reglement.SpecifiedTradeSettlementPaymentMeans)[0] ?? {};
  const livraison = transaction.ApplicableHeaderTradeDelivery ?? {};
  // AD1 (22/12/2026) : un lieu (adresse en une ligne, code postal, ville) tel qu'écrit dans le XML ; null sans code postal NI ville. Le contrôle de forme est fait par moteur.js (depotSur).
  const lieu = (a) => {
    const o = a && typeof a === 'object' ? a : {};
    const [ligne, cp, ville] = [o.LineOne, o.PostcodeCode, o.CityName].map(texte);
    return cp || ville ? { adresse: [ligne, cp, ville].filter(Boolean).join(' '), code_postal: cp, ville } : null;
  };

  const entete = {
    numero: texte(doc.ID),
    type_code: texte(doc.TypeCode),
    date: dateIso(doc.IssueDateTime),
    echeance: dateIso(nœud(liste(reglement.SpecifiedTradePaymentTerms)[0], 'DueDateDateTime')),
    devise: texte(reglement.InvoiceCurrencyCode),
    fournisseur: texte(vendeur.Name),
    fournisseur_siret: texte(nœud(vendeur, 'SpecifiedLegalOrganization', 'ID')),
    // Le schéma de l'identifiant légal du vendeur (0002 = SIREN, 0009 = SIRET…) : 9 chiffres ne sont un SIREN que dans le schéma 0002 (voir moteur.js, sirenFacturX).
    fournisseur_id_schema: ((v) => (v && typeof v === 'object' ? texte(v['@_schemeID']) : null))(nœud(vendeur, 'SpecifiedLegalOrganization', 'ID')),
    fournisseur_tva: texte(nœud(liste(vendeur.SpecifiedTaxRegistration)[0], 'ID')),
    fournisseur_adresse: ((a) => [a.LineOne, a.PostcodeCode, a.CityName].map(texte).filter(Boolean).join(' ') || null)(vendeur.PostalTradeAddress ?? {}),
    // AD1 : l'adresse du vendeur découpée (2e preuve du dépôt) et le lieu d'EXPÉDITION (« ShipFromTradeParty », 1re preuve : d'où la marchandise est partie).
    fournisseur_lieu: lieu(vendeur.PostalTradeAddress),
    expedition_lieu: lieu(nœud(livraison, 'ShipFromTradeParty', 'PostalTradeAddress')),
    client: texte(acheteur.Name),
    client_siret: texte(nœud(acheteur, 'SpecifiedLegalOrganization', 'ID')),
    client_adresse: ((a) => [a.LineOne, a.PostcodeCode, a.CityName].map(texte).filter(Boolean).join(' ') || null)(acheteur.PostalTradeAddress ?? {}),
    iban: texte(nœud(moyen, 'PayeePartyCreditorFinancialAccount', 'IBANID')),
    total_ht: nombre(parDevise(totaux.TaxBasisTotalAmount, texte(reglement.InvoiceCurrencyCode))),
    total_tva: nombre(parDevise(totaux.TaxTotalAmount, texte(reglement.InvoiceCurrencyCode))),
    total_ttc: nombre(parDevise(totaux.GrandTotalAmount, texte(reglement.InvoiceCurrencyCode))),
    a_payer: nombre(parDevise(totaux.DuePayableAmount, texte(reglement.InvoiceCurrencyCode))),
  };

  const brutes = liste(transaction.IncludedSupplyChainTradeLineItem);
  const lignes = brutes.map((l, i) => ({
    numero: texte(nœud(l, 'AssociatedDocumentLineDocument', 'LineID')) ?? String(i + 1),
    designation: texte(nœud(l, 'SpecifiedTradeProduct', 'Name')),
    reference: texte(nœud(l, 'SpecifiedTradeProduct', 'SellerAssignedID')),
    quantite: nombre(nœud(l, 'SpecifiedLineTradeDelivery', 'BilledQuantity')),
    unite: decoderEntites(nœud(l, 'SpecifiedLineTradeDelivery', 'BilledQuantity', '@_unitCode') ?? null),
    prix_unitaire_ht: nombre(nœud(l, 'SpecifiedLineTradeAgreement', 'NetPriceProductTradePrice', 'ChargeAmount')),
    tva_taux: nombre(nœud(liste(nœud(l, 'SpecifiedLineTradeSettlement', 'ApplicableTradeTax'))[0], 'RateApplicablePercent')),
    total_ht: nombre(nœud(l, 'SpecifiedLineTradeSettlement', 'SpecifiedTradeSettlementLineMonetarySummation', 'LineTotalAmount')),
    // Texte libre de la ligne (« Description ») et référence de commande du client (« BuyerOrderReferencedDocument ») : gardés seulement quand ils existent, pour les règles propres à un fournisseur.
    // JAMAIS « DespatchAdviceReferencedDocument » : chez certains vendeurs il répète le premier bon de livraison sur toutes les lignes.
    ...(texte(nœud(l, 'SpecifiedTradeProduct', 'Description')) ? { description: texte(nœud(l, 'SpecifiedTradeProduct', 'Description')) } : {}),
    ...(texte(nœud(l, 'SpecifiedLineTradeAgreement', 'BuyerOrderReferencedDocument', 'IssuerAssignedID')) ? { commande_client: texte(nœud(l, 'SpecifiedLineTradeAgreement', 'BuyerOrderReferencedDocument', 'IssuerAssignedID')) } : {}),
  }));

  const sansLignes = PROFILS_SANS_LIGNES.has(profil) || lignes.length === 0;
  return {
    profil,
    entete,
    lignes: sansLignes ? [] : lignes,
    lignes_a_lire_comme_pdf: sansLignes,
    raison_lignes: sansLignes ? (PROFILS_SANS_LIGNES.has(profil) ? `profil ${profil} : pas de lignes dans le XML` : 'aucune ligne dans le XML') : null,
  };
}
