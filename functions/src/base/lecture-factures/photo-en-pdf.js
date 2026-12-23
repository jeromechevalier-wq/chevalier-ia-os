// Une photo JPEG posée telle quelle dans un PDF d'une page (T57, 23/12/2026 : les bons de livraison arrivent en photo). Elle suit ainsi le même chemin que les scans PDF (même pièce envoyée,
// même modèle). La photo n'est ni relue ni recompressée ; le sens de prise de vue (EXIF) devient la rotation de la page : un bon photographié debout n'arrive pas couché.
// Aucune dépendance, aucun appel réseau.

const ROTATIONS = Object.freeze({ 3: 180, 6: 90, 8: 270 });
const COTE_MAX = 842; // le grand côté de la page, en points (A4)

export const estJpeg = (o) => Boolean(o && o.length > 3 && o[0] === 0xff && o[1] === 0xd8 && o[2] === 0xff);

/** Le sens de prise de vue écrit dans un segment EXIF (1 à 8), ou null. */
function sensExif(seg) {
  if (seg.length < 14 || seg.toString('latin1', 0, 6) !== 'Exif\0\0') return null;
  const t = seg.subarray(6);
  const petit = t.toString('latin1', 0, 2) === 'II';
  const u16 = (p) => (petit ? t.readUInt16LE(p) : t.readUInt16BE(p));
  const debut = petit ? t.readUInt32LE(4) : t.readUInt32BE(4);
  if (debut + 2 > t.length) return null;
  const n = u16(debut);
  for (let i = 0; i < n; i += 1) {
    const p = debut + 2 + i * 12;
    if (p + 12 > t.length) return null;
    if (u16(p) === 0x0112) return u16(p + 8);
  }
  return null;
}

/** { largeur, hauteur, couleurs (1 ou 3), rotation } d'un JPEG ; null s'il est cassé ou d'un genre rare (quatre couleurs). */
export function lireJpeg(octets) {
  if (!estJpeg(octets)) return null;
  const o = Buffer.from(octets.buffer, octets.byteOffset, octets.length);
  let rotation = 0;
  for (let p = 2; p + 4 <= o.length;) {
    if (o[p] !== 0xff) return null;
    const m = o[p + 1];
    if (m === 0xff) { p += 1; continue; }
    if (m === 0xda || m === 0xd9) return null; // l'image commence sans dimensions
    const fin = p + 2 + o.readUInt16BE(p + 2);
    if (fin < p + 4 || fin > o.length) return null;
    if (m === 0xe1 && !rotation) rotation = ROTATIONS[sensExif(o.subarray(p + 4, fin))] ?? 0;
    if (m >= 0xc0 && m <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(m)) {
      if (fin < p + 10) return null;
      const [hauteur, largeur, couleurs] = [o.readUInt16BE(p + 5), o.readUInt16BE(p + 7), o[p + 9]];
      return hauteur && largeur && (couleurs === 1 || couleurs === 3) ? { largeur, hauteur, couleurs, rotation } : null;
    }
    p = fin;
  }
  return null;
}

/** Le PDF d'une page qui porte la photo, ou null si la photo ne se lit pas. */
export function pdfDePhoto(octets) {
  const j = lireJpeg(octets);
  if (!j) return null;
  const e = COTE_MAX / Math.max(j.largeur, j.hauteur);
  const [l, h] = [(j.largeur * e).toFixed(2), (j.hauteur * e).toFixed(2)];
  const dessin = `q ${l} 0 0 ${h} 0 0 cm /Im1 Do Q`;
  const objets = [
    ['<< /Type /Catalog /Pages 2 0 R >>'],
    ['<< /Type /Pages /Kids [3 0 R] /Count 1 >>'],
    [`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${l} ${h}] /Rotate ${j.rotation} /Contents 4 0 R /Resources << /XObject << /Im1 5 0 R >> >> >>`],
    [`<< /Length ${dessin.length} >>\nstream\n${dessin}\nendstream`],
    [`<< /Type /XObject /Subtype /Image /Width ${j.largeur} /Height ${j.hauteur} /ColorSpace /${j.couleurs === 1 ? 'DeviceGray' : 'DeviceRGB'} /BitsPerComponent 8 /Filter /DCTDecode /Length ${octets.length} >>\nstream\n`, octets, '\nendstream'],
  ];
  const morceaux = [Buffer.from('%PDF-1.4\n', 'latin1')];
  let taille = morceaux[0].length;
  const poser = (x) => { const b = typeof x === 'string' ? Buffer.from(x, 'latin1') : Buffer.from(x); morceaux.push(b); taille += b.length; };
  const places = objets.map((parts, i) => { const place = taille; poser(`${i + 1} 0 obj\n`); parts.forEach(poser); poser('\nendobj\n'); return place; });
  const table = taille;
  poser(`xref\n0 ${objets.length + 1}\n0000000000 65535 f \n${places.map((x) => `${String(x).padStart(10, '0')} 00000 n \n`).join('')}trailer\n<< /Size ${objets.length + 1} /Root 1 0 R >>\nstartxref\n${table}\n%%EOF\n`);
  return new Uint8Array(Buffer.concat(morceaux));
}
