// Couleurs et styles d'une case : thème avec teinte (ECMA-376, §18.8.19), couleurs indexées, rouge-vert-bleu.
import { lireXml } from '../excel-commun/xml.js';

const INDEXEES = ['000000', 'FFFFFF', 'FF0000', '00FF00', '0000FF', 'FFFF00', 'FF00FF', '00FFFF', '000000', 'FFFFFF', 'FF0000', '00FF00', '0000FF', 'FFFF00', 'FF00FF', '00FFFF',
  '800000', '008000', '000080', '808000', '800080', '008080', 'C0C0C0', '808080', '9999FF', '993366', 'FFFFCC', 'CCFFFF', '660066', 'FF8080', '0066CC', 'CCCCFF',
  '000080', 'FF00FF', 'FFFF00', '00FFFF', '800080', '800000', '008080', '0000FF', '00CCFF', 'CCFFFF', 'CCFFCC', 'FFFF99', '99CCFF', 'FF99CC', 'CC99FF', 'FFCC99',
  '3366FF', '33CCCC', '99CC00', 'FFCC00', 'FF9900', 'FF6600', '666699', '969696', '003366', '339966', '003300', '333300', '993300', '993366', '333399', '333333'];
// Thème Office par défaut si le classeur n'en a pas (ordre des indices : 0 clair1, 1 sombre1, 2 clair2, 3 sombre2, 4 à 9 accents, 10 et 11 liens).
const THEME_DEFAUT = ['FFFFFF', '000000', 'E7E6E6', '44546A', '4472C4', 'ED7D31', 'A5A5A5', 'FFC000', '5B9BD5', '70AD47', '0563C1', '954F72'];

export function rgbVersHls(r, g, b) {
  r /= 255; g /= 255; b /= 255;
  const max = Math.max(r, g, b), min = Math.min(r, g, b), l = (max + min) / 2;
  if (max === min) return [0, l, 0];
  const d = max - min;
  const s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
  let h;
  if (max === r) h = (g - b) / d + (g < b ? 6 : 0); else if (max === g) h = (b - r) / d + 2; else h = (r - g) / d + 4;
  return [h / 6, l, s];
}
export function hlsVersRgb(h, l, s) {
  if (s === 0) return [l, l, l].map((x) => Math.round(x * 255));
  const q = l < 0.5 ? l * (1 + s) : l + s - l * s, p = 2 * l - q;
  const f = (t) => { if (t < 0) t += 1; if (t > 1) t -= 1; if (t < 1 / 6) return p + (q - p) * 6 * t; if (t < 1 / 2) return q; if (t < 2 / 3) return p + (q - p) * (2 / 3 - t) * 6; return p; };
  return [f(h + 1 / 3), f(h), f(h - 1 / 3)].map((x) => Math.round(x * 255));
}
const hex2 = (n) => Math.max(0, Math.min(255, n)).toString(16).padStart(2, '0').toUpperCase();
/** Teinte (tint) d'une couleur de thème : on passe en teinte-luminosité-saturation, on éclaircit (tint > 0) ou on assombrit (tint < 0) la luminosité, on revient en rouge-vert-bleu. */
export function appliquerTeinte(hex6, tint) {
  const t = Number(tint);
  if (!t) return hex6.toUpperCase();
  const [h, l, s] = rgbVersHls(parseInt(hex6.slice(0, 2), 16), parseInt(hex6.slice(2, 4), 16), parseInt(hex6.slice(4, 6), 16));
  const l2 = t < 0 ? l * (1 + t) : l * (1 - t) + t;
  const [r, g, b] = hlsVersRgb(h, Math.max(0, Math.min(1, l2)), s);
  return hex2(r) + hex2(g) + hex2(b);
}

function trouver(obj, suffixe) {
  if (!obj || typeof obj !== 'object') return null;
  for (const [k, v] of Object.entries(obj)) {
    if (k === suffixe || k.endsWith(':' + suffixe)) return v;
    const r = trouver(v, suffixe); if (r) return r;
  }
  return null;
}

export function lireTheme(xml) {
  if (!xml) return THEME_DEFAUT;
  const schema = trouver(lireXml(xml, 'xl/theme/theme1.xml'), 'clrScheme');
  if (!schema) return THEME_DEFAUT;
  const ordre = ['lt1', 'dk1', 'lt2', 'dk2', 'accent1', 'accent2', 'accent3', 'accent4', 'accent5', 'accent6', 'hlink', 'folHlink'];
  return ordre.map((nom, i) => {
    const e = trouver(schema, nom);
    const c = e && typeof e === 'object' ? (trouver(e, 'srgbClr') ?? trouver(e, 'sysClr')) : null;
    const v = c && typeof c === 'object' ? (c['@_val'] && /^[0-9a-fA-F]{6}$/.test(c['@_val']) ? c['@_val'] : c['@_lastClr']) : null;
    return v && /^[0-9a-fA-F]{6}$/.test(v) ? v.toUpperCase() : THEME_DEFAUT[i];
  });
}

export function lireStyles(xmlStyles, xmlTheme) {
  const theme = lireTheme(xmlTheme);
  const doc = xmlStyles ? lireXml(xmlStyles, 'xl/styles.xml').styleSheet ?? {} : {};
  const personnalisees = doc.colors?.indexedColors?.rgbColor?.map((c) => (c['@_rgb'] ?? '').slice(-6).toUpperCase());
  function couleur(c) {
    if (!c || typeof c !== 'object') return null;
    if (c['@_rgb'] && /^[0-9a-fA-F]{6,8}$/.test(c['@_rgb'])) return '#' + c['@_rgb'].slice(-6).toUpperCase();
    if (c['@_theme'] !== undefined) {
      const base = theme[Number(c['@_theme'])];
      return base ? '#' + appliquerTeinte(base, c['@_tint'] ?? 0) : null;
    }
    if (c['@_indexed'] !== undefined) {
      const i = Number(c['@_indexed']);
      const hex = (personnalisees && personnalisees[i]) || INDEXEES[i];
      return hex ? '#' + hex : null; // 64 et 65 : couleur automatique du système
    }
    return null;
  }
  const bascule = (n) => n !== undefined && !(n && typeof n === 'object' && /^(0|false|none)$/i.test(n['@_val'] ?? ''));
  const polices = (doc.fonts?.font ?? []).map((f) => ({ couleur: couleur(f.color), gras: bascule(f.b), italique: bascule(f.i), souligne: bascule(f.u) }));
  const fonds = (doc.fills?.fill ?? []).map((f) => (f.patternFill?.['@_patternType'] === 'solid' ? couleur(f.patternFill.fgColor) : null));
  const xfs = doc.cellXfs?.xf ?? [];
  const codes = new Map([].concat(doc.numFmts?.numFmt ?? []).map((n) => [String(n['@_numFmtId']), String(n['@_formatCode'] ?? '')]));
  const pourcent = (id) => id === '9' || id === '10' || /%/.test(codes.get(id) ?? '');
  return {
    nombre: xfs.length,
    style(index) {
      const xf = xfs[Number(index ?? 0)];
      if (!xf) return null;
      const p = polices[Number(xf['@_fontId'] ?? 0)] ?? {};
      return { fond: fonds[Number(xf['@_fillId'] ?? 0)] ?? null, couleur: p.couleur ?? null, gras: !!p.gras, italique: !!p.italique, souligne: !!p.souligne };
    },
    /** Vrai si la case s'écrit en pourcentage dans le fichier (format 0 % ou personnalisé avec « % »). */
    pourcentage(index) { const xf = xfs[Number(index ?? 0)]; return !!xf && pourcent(String(xf['@_numFmtId'] ?? '0')); },
  };
}
