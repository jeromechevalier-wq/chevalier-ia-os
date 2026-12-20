// Lecture d'un XML de facture SANS entité externe ni DTD (PR 7a, critère 7a.3).
// Règle : tout ce qui commence par `<!` et n'est ni un commentaire ni un CDATA (donc `<!DOCTYPE`, `<!ENTITY`, `<!ELEMENT`…) est refusé AVANT toute lecture ;
// la bibliothèque (fast-xml-parser) ne résout de toute façon aucune entité (`processEntities: false`) et ne fait aucun appel réseau.
import { XMLParser } from 'fast-xml-parser';

/** Taille maximale d'un XML de facture (2 Mo : une facture lisible fait quelques dizaines de Ko). */
export const TAILLE_MAX_XML = 2 * 1024 * 1024;

export class ErreurXml extends Error {
  constructor(code, message) { super(message); this.name = 'ErreurXml'; this.code = code; }
}

/** Texte du XML (UTF-8, ou UTF-16 si signalé par sa marque d'ordre des octets). */
export function decoderXml(contenu) {
  if (typeof contenu === 'string') return contenu;
  const o = contenu instanceof Uint8Array ? contenu : new Uint8Array(contenu);
  if (o[0] === 0xff && o[1] === 0xfe) return new TextDecoder('utf-16le').decode(o.subarray(2));
  if (o[0] === 0xfe && o[1] === 0xff) return new TextDecoder('utf-16be').decode(o.subarray(2));
  const brut = o[0] === 0xef && o[1] === 0xbb && o[2] === 0xbf ? o.subarray(3) : o;
  try { return new TextDecoder('utf-8', { fatal: true }).decode(brut); } catch { /* pas de l'UTF-8 valide : voir ci-dessous */ }
  // Octets qui ne sont pas de l'UTF-8 valide (« é » écrit sur un octet) : seulement si l'en-tête du XML déclare un codage Latin-1 / Windows-1252, ils sont lus ainsi (sinon chaque accent devenait « � »).
  // Tout autre cas reste lu comme avant (UTF-8 tolérant).
  const declare = /^\s*<\?xml[^>]*\bencoding\s*=\s*["']([^"']+)["']/i.exec(Buffer.from(brut.subarray(0, 200)).toString('latin1'))?.[1]?.toLowerCase() ?? '';
  if (/^(iso-?8859-?1|latin-?1|windows-?1252|cp1252|iso-?8859-?15)$/.test(declare)) return new TextDecoder('windows-1252').decode(brut);
  return new TextDecoder('utf-8').decode(brut);
}

const ENTITES = Object.freeze({ amp: '&', lt: '<', gt: '>', quot: '"', apos: '\'' });
/**
 * Décode NOUS-MÊMES les 5 entités standard et les références numériques (&#233; &#xE9;) d'un texte lu : le lecteur ne résout aucune entité (processEntities est faux, sécurité),
 * donc « Dupont &amp; Fils » arriverait tel quel. Toute autre entité (&nom;) reste intacte ; une référence numérique hors Unicode reste intacte.
 */
export function decoderEntites(texte) {
  if (typeof texte !== 'string' || !texte.includes('&')) return texte;
  return texte.replace(/&(?:#(\d{1,7})|#x([0-9a-fA-F]{1,6})|(amp|lt|gt|quot|apos));/g, (tout, dec, hex, nom) => {
    if (nom) return ENTITES[nom];
    const code = dec !== undefined ? Number(dec) : parseInt(hex, 16);
    if (!Number.isInteger(code) || code < 1 || code > 0x10ffff || (code >= 0xd800 && code <= 0xdfff)) return tout;
    return String.fromCodePoint(code);
  });
}

/** Lit un XML et rend l'objet (préfixes d'espace de noms retirés ; attributs sous « @_ »). Lève ErreurXml : xml_trop_gros, xml_piege, xml_invalide. */
export function lireXmlSur(contenu) {
  const taille = typeof contenu === 'string' ? Buffer.byteLength(contenu) : contenu.byteLength;
  if (taille > TAILLE_MAX_XML) throw new ErreurXml('xml_trop_gros', `XML trop gros (${taille} octets, maximum ${TAILLE_MAX_XML}).`);
  const texte = decoderXml(contenu);
  // `<!` autorisé seulement pour un commentaire (`<!--`) ou une section de texte brut (`<![CDATA[`).
  if (/<!(?!--|\[CDATA\[)/i.test(texte)) throw new ErreurXml('xml_piege', 'XML refusé : déclaration de type de document ou d\'entité (DTD, ENTITY) interdite.');
  // Une instruction de traitement d'une feuille de style ou d'un schéma externe n'a rien à faire dans une facture.
  if (/<\?xml-stylesheet/i.test(texte)) throw new ErreurXml('xml_piege', 'XML refusé : instruction de feuille de style interdite.');
  try {
    const lecteur = new XMLParser({
      ignoreAttributes: false, attributeNamePrefix: '@_', removeNSPrefix: true,
      processEntities: false, htmlEntities: false, parseTagValue: false, parseAttributeValue: false, trimValues: true,
    });
    return lecteur.parse(texte);
  } catch (e) {
    throw new ErreurXml('xml_invalide', `XML illisible : ${e.message}`);
  }
}
