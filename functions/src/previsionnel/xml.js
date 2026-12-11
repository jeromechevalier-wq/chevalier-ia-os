// Outils XML du module « Prévisionnel » : lecture sûre (mêmes précautions que la lecture des factures) et petits utilitaires de texte.
// Lecture : fast-xml-parser, sans entité, sans DTD. Écriture : jamais en reconstruisant un fichier, seulement par modification ciblée du texte.
import { XMLParser, XMLValidator } from 'fast-xml-parser';
import { ErreurPrevisionnel } from './erreurs.js';

export const TAILLE_MAX_XML = 8 * 1024 * 1024; // une feuille ou une pièce du classeur : 8 Mo au plus

/** Texte d'une pièce XML (UTF-8, ou UTF-16 si signalé par sa marque d'ordre des octets). */
export function decoderOctets(octets) {
  const o = octets instanceof Uint8Array ? octets : new Uint8Array(octets);
  if (o[0] === 0xff && o[1] === 0xfe) return new TextDecoder('utf-16le').decode(o.subarray(2));
  if (o[0] === 0xfe && o[1] === 0xff) return new TextDecoder('utf-16be').decode(o.subarray(2));
  return new TextDecoder('utf-8').decode(o[0] === 0xef && o[1] === 0xbb && o[2] === 0xbf ? o.subarray(3) : o);
}

/** Refuse un XML trop gros, une déclaration de type de document ou d'entité, une feuille de style externe, un XML mal formé. */
export function verifierXml(texte, nom) {
  if (Buffer.byteLength(texte) > TAILLE_MAX_XML) throw new ErreurPrevisionnel('xml_trop_gros', `Une page du classeur (${nom}) est trop grosse (plus de 8 Mo) : je ne l'ouvre pas.`);
  // `<!` seulement pour un commentaire ou une section de texte brut (CDATA) : jamais <!DOCTYPE ni <!ENTITY.
  if (/<!(?!--|\[CDATA\[)/i.test(texte)) throw new ErreurPrevisionnel('xml_piege', 'Ce classeur contient une déclaration interdite (DTD ou entité) : je ne l\'ouvre pas.');
  if (/<\?xml-stylesheet/i.test(texte)) throw new ErreurPrevisionnel('xml_piege', 'Ce classeur contient une instruction de feuille de style : je ne l\'ouvre pas.');
  const ok = XMLValidator.validate(texte);
  if (ok !== true) throw new ErreurPrevisionnel('xml_invalide', `Une page du classeur (${nom}) est mal formée : je ne l'ouvre pas.`);
}

const TABLEAUX = new Set(['sheet', 'definedName', 'Relationship', 'si', 'r', 'font', 'fill', 'xf', 'rgbColor', 'Override', 'Default']);
const lecteur = new XMLParser({
  ignoreAttributes: false, attributeNamePrefix: '@_', removeNSPrefix: false,
  processEntities: false, htmlEntities: false, parseTagValue: false, parseAttributeValue: false, trimValues: false,
  isArray: (nom) => TABLEAUX.has(nom),
});
/** Lit une pièce XML déjà vérifiée. */
export function lireXml(texte, nom) {
  verifierXml(texte, nom);
  return lecteur.parse(texte);
}

const ENTITES = { amp: '&', lt: '<', gt: '>', quot: '"', apos: '\'' };
export function decoderEntites(texte) {
  if (typeof texte !== 'string' || !texte.includes('&')) return texte ?? '';
  return texte.replace(/&(?:#(\d{1,7})|#x([0-9a-fA-F]{1,6})|(amp|lt|gt|quot|apos));/g, (tout, dec, hex, nom) => {
    if (nom) return ENTITES[nom];
    const code = dec !== undefined ? Number(dec) : parseInt(hex, 16);
    if (!Number.isInteger(code) || code < 1 || code > 0x10ffff || (code >= 0xd800 && code <= 0xdfff)) return tout;
    return String.fromCodePoint(code);
  });
}
export const encoderTexte = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
export const encoderAttribut = (s) => encoderTexte(s).replace(/"/g, '&quot;');

/** Texte d'un nœud lu par fast-xml-parser : chaîne, ou { '#text': … }, ou liste d'éléments <r><t>. */
export function texteDe(noeud) {
  if (noeud == null) return '';
  if (typeof noeud === 'string') return decoderEntites(noeud);
  if (Array.isArray(noeud)) return noeud.map(texteDe).join('');
  if (typeof noeud === 'object') {
    let s = '';
    if (noeud.t != null) s += texteDe(noeud.t);
    if (noeud.r != null) s += texteDe(noeud.r);
    if (noeud['#text'] != null && noeud.t == null && noeud.r == null) s += decoderEntites(noeud['#text']);
    return s;
  }
  return String(noeud);
}

// ───────────── balises, au niveau du texte ─────────────
/** Lit la balise qui commence à xml[i] === '<'. Rend { nom, attrs (texte), auto, fermante, fin } ; null si ce n'est pas une balise simple. */
export function lireBalise(xml, i) {
  if (xml[i] !== '<') return null;
  const c = xml[i + 1];
  if (c === '!' || c === '?') return null;
  let j = i + 1;
  const fermante = c === '/';
  if (fermante) j++;
  const debutNom = j;
  while (j < xml.length && !/[\s/>]/.test(xml[j])) j++;
  const nom = xml.slice(debutNom, j);
  let guillemet = null;
  const debutAttrs = j;
  for (; j < xml.length; j++) {
    const ch = xml[j];
    if (guillemet) { if (ch === guillemet) guillemet = null; continue; }
    if (ch === '"' || ch === '\'') { guillemet = ch; continue; }
    if (ch === '>') break;
  }
  if (j >= xml.length) return null;
  let attrs = xml.slice(debutAttrs, j);
  const auto = attrs.endsWith('/');
  if (auto) attrs = attrs.slice(0, -1);
  return { nom, attrs, auto, fermante, debut: i, fin: j + 1 };
}

export function lireAttributs(texte) {
  const o = {};
  const re = /([^\s=/]+)\s*=\s*(?:"([^"]*)"|'([^']*)')/g;
  let m;
  while ((m = re.exec(texte))) o[m[1]] = m[2] ?? m[3];
  return o;
}

/** Réécrit la valeur (déjà décodée) d'un attribut de toutes les balises `<nom …>` du texte ; `fn(valeur) → nouvelle valeur` ou null pour ne rien changer. */
export function modifierAttribut(xml, nomBalise, nomAttribut, fn) {
  let sortie = '';
  let depuis = 0;
  const motif = `<${nomBalise}`;
  let i = xml.indexOf(motif);
  while (i !== -1) {
    const suite = xml[i + motif.length];
    if (suite === ' ' || suite === '/' || suite === '>' || suite === '\n' || suite === '\t' || suite === '\r') {
      const b = lireBalise(xml, i);
      if (b) {
        const brut = xml.slice(i, b.fin);
        const re = new RegExp(`(\\s${nomAttribut}\\s*=\\s*)(?:"([^"]*)"|'([^']*)')`);
        const m = re.exec(brut);
        if (m) {
          const nouveau = fn(decoderEntites(m[2] ?? m[3]));
          if (nouveau != null) {
            const remplacement = m[1] + '"' + encoderAttribut(nouveau) + '"';
            sortie += xml.slice(depuis, i) + brut.slice(0, m.index) + remplacement + brut.slice(m.index + m[0].length);
            depuis = b.fin;
          }
        }
        i = xml.indexOf(motif, b.fin);
        continue;
      }
    }
    i = xml.indexOf(motif, i + motif.length);
  }
  return sortie + xml.slice(depuis);
}
