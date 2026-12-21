// Lecture d'un XML de facture SANS entité externe ni DTD (PR 7a, critère 7a.3).
// Règle : tout ce qui commence par `<!` et n'est ni un commentaire ni un CDATA (donc `<!DOCTYPE`, `<!ENTITY`, `<!ELEMENT`…) est refusé AVANT toute lecture ;
// la bibliothèque (fast-xml-parser) ne résout de toute façon aucune entité (`processEntities: false`) et ne fait aucun appel réseau.
import { XMLParser } from 'fast-xml-parser';

/** Taille maximale d'un XML de facture (2 Mo : une facture lisible fait quelques dizaines de Ko). */
export const TAILLE_MAX_XML = 2 * 1024 * 1024;

export class ErreurXml extends Error {
  constructor(code, message) { super(message); this.name = 'ErreurXml'; this.code = code; }
}

const UTF8_STRICT = new TextDecoder('utf-8', { fatal: true });
const WINDOWS_1252 = new TextDecoder('windows-1252');

/** Longueur de la suite UTF-8 VALIDE qui commence à l'octet i (1 à 4), ou 0 si l'octet n'ouvre pas une suite valide (mêmes bornes que le décodeur UTF-8 du standard). */
function longueurUtf8(o, i) {
  const b = o[i];
  if (b < 0x80) return 1;
  let n;
  let min = 0x80;
  let max = 0xbf;
  if (b >= 0xc2 && b <= 0xdf) n = 2;
  else if (b >= 0xe0 && b <= 0xef) { n = 3; if (b === 0xe0) min = 0xa0; if (b === 0xed) max = 0x9f; }
  else if (b >= 0xf0 && b <= 0xf4) { n = 4; if (b === 0xf0) min = 0x90; if (b === 0xf4) max = 0x8f; }
  else return 0;
  if (i + n > o.length || o[i + 1] < min || o[i + 1] > max) return 0;
  for (let k = 2; k < n; k += 1) if (o[i + k] < 0x80 || o[i + k] > 0xbf) return 0;
  return n;
}

/** Pour les morceaux UTF-8 valides lus au milieu du fichier : une marque d'ordre des octets (U+FEFF) placée là est gardée, pas avalée. */
const UTF8_MORCEAU = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true });
/** Les cinq octets sans lettre en Windows-1252 (0x81, 0x8D, 0x8F, 0x90, 0x9D) : « � » visible plutôt qu'un caractère de contrôle invisible. */
const SANS_LETTRE_1252 = /[\u0081\u008d\u008f\u0090\u009d]/g;

/**
 * Octets qui ne sont pas de l'UTF-8 valide, sans déclaration Latin-1 : les suites UTF-8 valides sont lues en UTF-8, les octets isolés en Windows-1252
 * (« é » écrit sur un seul octet devient « é », et non plus « � »). Un fichier entièrement en Latin-1 qui se déclare UTF-8 (ou ne déclare rien) est donc lu juste,
 * et un fichier UTF-8 abîmé par quelques octets Latin-1 garde ses vrais caractères UTF-8.
 * Limites connues, acceptées : un UTF-8 tronqué (« € » coupé, octet de suite isolé) donne des lettres Latin-1 (« â‚ », « © ») et plus de « � » ;
 * dans un fichier tout en Latin-1, une majuscule accentuée collée à un signe de 0x80 à 0xBF (« É» », « É° ») forme par hasard de l'UTF-8 valide et est lue ainsi (rare, comme avant).
 * Un décodage par SUITE d'octets invalides ou ASCII (pas par octet), morceaux joints à la fin : temps proportionnel à la taille, même pour un fichier piégé de 2 Mo.
 */
function decoderMixte(o) {
  const morceaux = [];
  let debut = 0;
  let i = 0;
  while (i < o.length) {
    const n = longueurUtf8(o, i);
    if (n) { i += n; continue; }
    if (i > debut) morceaux.push(UTF8_MORCEAU.decode(o.subarray(debut, i)));
    let j = i + 1;
    // Les octets ASCII se lisent pareil en Windows-1252 : ils restent dans la suite, seule une vraie suite UTF-8 de 2 à 4 octets l'arrête.
    while (j < o.length && longueurUtf8(o, j) <= 1) j += 1;
    morceaux.push(WINDOWS_1252.decode(o.subarray(i, j)).replace(SANS_LETTRE_1252, '\uFFFD'));
    i = j;
    debut = j;
  }
  if (debut < o.length) morceaux.push(UTF8_MORCEAU.decode(o.subarray(debut)));
  return morceaux.join('');
}

/** Texte du XML (UTF-8, ou UTF-16 si signalé par sa marque d'ordre des octets). */
export function decoderXml(contenu) {
  if (typeof contenu === 'string') return contenu;
  const o = contenu instanceof Uint8Array ? contenu : new Uint8Array(contenu);
  if (o[0] === 0xff && o[1] === 0xfe) return new TextDecoder('utf-16le').decode(o.subarray(2));
  if (o[0] === 0xfe && o[1] === 0xff) return new TextDecoder('utf-16be').decode(o.subarray(2));
  const brut = o[0] === 0xef && o[1] === 0xbb && o[2] === 0xbf ? o.subarray(3) : o;
  try { return UTF8_STRICT.decode(brut); } catch { /* pas de l'UTF-8 valide : voir ci-dessous */ }
  // Octets qui ne sont pas de l'UTF-8 valide (« é » écrit sur un octet) : si l'en-tête du XML déclare un codage Latin-1 / Windows-1252, tout le fichier est lu ainsi.
  const declare = /^\s*<\?xml[^>]*\bencoding\s*=\s*["']([^"']+)["']/i.exec(Buffer.from(brut.subarray(0, 200)).toString('latin1'))?.[1]?.toLowerCase() ?? '';
  if (/^(iso-?8859-?1|latin-?1|windows-?1252|cp1252|iso-?8859-?15)$/.test(declare)) return WINDOWS_1252.decode(brut);
  // Ligne 71 (21/12/2026) : sinon (déclaré UTF-8, rien de déclaré, autre déclaration), l'ancien décodage UTF-8 tolérant changeait chaque accent en « � » (perdu pour de bon).
  // Les octets invalides sont maintenant lus en Windows-1252, un par un ; le reste du fichier reste lu en UTF-8.
  return decoderMixte(brut);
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
