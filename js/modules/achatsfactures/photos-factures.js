// Les photos de factures (spec saisie-factures, 25/12/2026) : une photo (JPG, PNG, HEIC d'iPhone) devient un PDF SUR L'ORDINATEUR, puis suit exactement le chemin d'un PDF scanné (le serveur n'est pas touché).
// Un JPG qui tient dans la limite est posé TEL QUEL (mêmes octets que functions/src/base/lecture-factures/photo-en-pdf.js pour une page : un test compare) ; son sens de prise de vue devient la rotation de la page.
// HEIC, PNG et JPG trop lourds sont redessinés en JPEG. Aucune date ni nombre au hasard dans le PDF. L'original n'est pas gardé.
import { TAILLE_MAX_PDF } from '../achatscommun/pieces-refusees.js';

export const COTE_MAX_PHOTO = 2576;
export const POINTS_MAX_PHOTO = 64_000_000;
/** Plusieurs pages trop lourdes : on réduit par paliers ; en dessous du dernier (plancher), la facture est refusée. */
export const PALIERS = Object.freeze([{ cote: COTE_MAX_PHOTO, qualite: 0.9 }, { cote: 2000, qualite: 0.82 }, { cote: 1600, qualite: 0.75 }]);
export const PHRASE_PHOTO_ILLISIBLE = 'Cette photo ne s’ouvre pas. Reprends-la ou choisis-en une autre.';
export const PHRASE_PHOTO_TROP_GRANDE = 'Cette photo est trop grande. Reprends-la en qualité normale.';
export const PHRASE_TROP_DE_PAGES = 'Trop de pages pour une seule facture : envoie-la en deux fois ou en PDF.';
const DOSSIER_LIBHEIF = '../../../assets/vendor/libheif/libheif.js';
const ROTATIONS = Object.freeze({ 3: 180, 6: 90, 8: 270 });
const COTE_PAGE = 842; // le grand côté de la page, en points (A4)
const MARQUES_HEIC = new Set(['heic', 'heix', 'heim', 'heis', 'hevc', 'hevx', 'mif1', 'msf1']);

export class ErreurPhoto extends Error { constructor(message) { super(message); this.name = 'ErreurPhoto'; } }

const texte = (o, a, b) => String.fromCharCode(...o.subarray(a, b));

/** 'jpeg', 'png' ou 'heic' d'après le CONTENU (les premiers octets) ; null sinon. */
export function genreDePhoto(o) {
  if (o.length > 3 && o[0] === 0xff && o[1] === 0xd8 && o[2] === 0xff) return 'jpeg';
  if (o.length > 8 && o[0] === 0x89 && texte(o, 1, 4) === 'PNG') return 'png';
  if (o.length > 12 && texte(o, 4, 8) === 'ftyp') {
    const fin = Math.min(o.length, (o[2] << 8) | o[3]);
    const marques = [texte(o, 8, 12)];
    for (let p = 16; p + 4 <= fin; p += 4) marques.push(texte(o, p, p + 4));
    if (!marques.includes('avif') && marques.some((m) => MARQUES_HEIC.has(m))) return 'heic';
  }
  return null;
}

/** Ce fichier est-il à traiter comme une photo (nom ou type déclaré) ? Le contenu est vérifié ensuite. */
export const ressemblePhoto = (f) => /^image\/(jpeg|png|heic|heif)/i.test(f.type) || /\.(jpe?g|png|heic|heif)$/i.test(f.name);

function sensExif(s) {
  if (s.length < 14 || texte(s, 0, 6) !== 'Exif\0\0') return null;
  const t = s.subarray(6);
  const vue = new DataView(t.buffer, t.byteOffset, t.byteLength);
  const petit = texte(t, 0, 2) === 'II';
  const debut = vue.getUint32(4, petit);
  if (debut + 2 > t.length) return null;
  const n = vue.getUint16(debut, petit);
  for (let i = 0; i < n; i += 1) {
    const p = debut + 2 + i * 12;
    if (p + 12 > t.length) return null;
    if (vue.getUint16(p, petit) === 0x0112) return vue.getUint16(p + 8, petit);
  }
  return null;
}

/** { largeur, hauteur, couleurs (1 ou 3), rotation } d'un JPEG ; null s'il est cassé ou d'un genre rare. Même lecture que celle du serveur. */
export function lireJpeg(o) {
  if (genreDePhoto(o) !== 'jpeg') return null;
  let rotation = 0;
  for (let p = 2; p + 4 <= o.length;) {
    if (o[p] !== 0xff) return null;
    const m = o[p + 1];
    if (m === 0xff) { p += 1; continue; }
    if (m === 0xda || m === 0xd9) return null;
    const fin = p + 2 + ((o[p + 2] << 8) | o[p + 3]);
    if (fin < p + 4 || fin > o.length) return null;
    if (m === 0xe1 && !rotation) rotation = ROTATIONS[sensExif(o.subarray(p + 4, fin))] ?? 0;
    if (m >= 0xc0 && m <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(m)) {
      if (fin < p + 10) return null;
      const [hauteur, largeur, couleurs] = [(o[p + 5] << 8) | o[p + 6], (o[p + 7] << 8) | o[p + 8], o[p + 9]];
      return hauteur && largeur && (couleurs === 1 || couleurs === 3) ? { largeur, hauteur, couleurs, rotation } : null;
    }
    p = fin;
  }
  return null;
}

const latin1 = (s) => Uint8Array.from(s, (c) => c.charCodeAt(0) & 0xff);

/** Le PDF dont chaque page porte une photo JPEG ; `pages` : [{ jpeg, largeur, hauteur, couleurs, rotation }]. */
export function pdfDesPhotos(pages) {
  const objets = [['<< /Type /Catalog /Pages 2 0 R >>'], [`<< /Type /Pages /Kids [${pages.map((_, i) => `${3 + 3 * i} 0 R`).join(' ')}] /Count ${pages.length} >>`]];
  pages.forEach((j, i) => {
    const e = COTE_PAGE / Math.max(j.largeur, j.hauteur);
    const [l, h] = [(j.largeur * e).toFixed(2), (j.hauteur * e).toFixed(2)];
    const dessin = `q ${l} 0 0 ${h} 0 0 cm /Im1 Do Q`;
    objets.push(
      [`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${l} ${h}] /Rotate ${j.rotation} /Contents ${4 + 3 * i} 0 R /Resources << /XObject << /Im1 ${5 + 3 * i} 0 R >> >> >>`],
      [`<< /Length ${dessin.length} >>\nstream\n${dessin}\nendstream`],
      [`<< /Type /XObject /Subtype /Image /Width ${j.largeur} /Height ${j.hauteur} /ColorSpace /${j.couleurs === 1 ? 'DeviceGray' : 'DeviceRGB'} /BitsPerComponent 8 /Filter /DCTDecode /Length ${j.jpeg.length} >>\nstream\n`, j.jpeg, '\nendstream'],
    );
  });
  const morceaux = [latin1('%PDF-1.4\n')];
  let taille = morceaux[0].length;
  const poser = (x) => { const b = typeof x === 'string' ? latin1(x) : x; morceaux.push(b); taille += b.length; };
  const places = objets.map((parts, i) => { const place = taille; poser(`${i + 1} 0 obj\n`); parts.forEach(poser); poser('\nendobj\n'); return place; });
  const table = taille;
  poser(`xref\n0 ${objets.length + 1}\n0000000000 65535 f \n${places.map((x) => `${String(x).padStart(10, '0')} 00000 n \n`).join('')}trailer\n<< /Size ${objets.length + 1} /Root 1 0 R >>\nstartxref\n${table}\n%%EOF\n`);
  const sortie = new Uint8Array(taille);
  let p = 0;
  for (const m of morceaux) { sortie.set(m, p); p += m.length; }
  return sortie;
}

let libheif = null;
async function chargerLibheif() {
  libheif ??= (async () => {
    const lib = (await import(new URL(DOSSIER_LIBHEIF, import.meta.url).href)).default();
    return lib.ready ? lib.ready : lib;
  })();
  try { return await libheif; } catch (e) { libheif = null; throw e; }
}

/** Ouvre une photo HEIC avec la bibliothèque : l'image principale seulement. Rend une toile. */
async function ouvrirHeic(octets) {
  let bibliotheque;
  try { bibliotheque = await chargerLibheif(); } catch { throw new ErreurPhoto('Impossible de préparer cette photo pour l’instant. Recharge la page puis réessaie.'); }
  let images = [];
  try {
    images = new bibliotheque.HeifDecoder().decode(octets);
    const image = images.find((i) => i.is_primary?.()) ?? images[0];
    if (!image) throw new ErreurPhoto(PHRASE_PHOTO_ILLISIBLE);
    const [l, h] = [image.get_width(), image.get_height()];
    if (l * h > POINTS_MAX_PHOTO) throw new ErreurPhoto(PHRASE_PHOTO_TROP_GRANDE);
    const toile = Object.assign(document.createElement('canvas'), { width: l, height: h });
    const contexte = toile.getContext('2d');
    const donnees = contexte.createImageData(l, h);
    await new Promise((ok, ko) => image.display(donnees, (d) => (d ? ok() : ko(new ErreurPhoto(PHRASE_PHOTO_ILLISIBLE)))));
    contexte.putImageData(donnees, 0, 0);
    return toile;
  } catch (e) {
    throw e instanceof ErreurPhoto ? e : new ErreurPhoto(PHRASE_PHOTO_ILLISIBLE);
  } finally { for (const i of images) i.free?.(); }
}

/** L'image ouverte : par le navigateur d'abord ; la bibliothèque seulement s'il ne sait pas (HEIC). Le sens de prise de vue est appliqué. */
async function ouvrirImage(blob, genre, octets) {
  try { return await createImageBitmap(blob); } catch {
    if (genre !== 'heic') throw new ErreurPhoto(PHRASE_PHOTO_ILLISIBLE);
    return ouvrirHeic(octets);
  }
}

/** Redessine l'image en JPEG, grand côté au plus `cote`, sur fond blanc. */
async function enJpeg(image, { cote, qualite }) {
  const e = Math.min(1, cote / Math.max(image.width, image.height));
  const [l, h] = [Math.max(1, Math.round(image.width * e)), Math.max(1, Math.round(image.height * e))];
  const toile = Object.assign(document.createElement('canvas'), { width: l, height: h });
  const contexte = toile.getContext('2d');
  contexte.fillStyle = '#fff';
  contexte.fillRect(0, 0, l, h);
  contexte.imageSmoothingQuality = 'high';
  contexte.drawImage(image, 0, 0, l, h);
  const blob = await new Promise((ok) => toile.toBlob(ok, 'image/jpeg', qualite));
  if (!blob) throw new ErreurPhoto(PHRASE_PHOTO_ILLISIBLE);
  const jpeg = new Uint8Array(await blob.arrayBuffer());
  return { jpeg, largeur: l, hauteur: h, couleurs: lireJpeg(jpeg)?.couleurs ?? 3, rotation: 0 };
}

/** La marge gardée pour l'habillage du PDF autour de la photo. */
const MARGE = 4096;

/** Une photo prête : sa page JPEG, et de quoi la réduire encore (l'original). Lève ErreurPhoto si elle ne s'ouvre pas. */
export async function preparerPhoto(f) {
  const octets = new Uint8Array(await f.arrayBuffer());
  const genre = genreDePhoto(octets);
  if (!genre) throw new ErreurPhoto(PHRASE_PHOTO_ILLISIBLE);
  const lu = genre === 'jpeg' ? lireJpeg(octets) : null;
  if (lu && lu.largeur * lu.hauteur > POINTS_MAX_PHOTO) throw new ErreurPhoto(PHRASE_PHOTO_TROP_GRANDE);
  const image = await ouvrirImage(f, genre, octets);
  try {
    if (image.width * image.height > POINTS_MAX_PHOTO) throw new ErreurPhoto(PHRASE_PHOTO_TROP_GRANDE);
    // Un JPG qui tient : posé tel quel, sans recompression (les mêmes octets partout : le doublon par empreinte marche).
    const page = lu && octets.length + MARGE <= TAILLE_MAX_PDF ? { jpeg: octets, ...lu } : await enJpeg(image, PALIERS[0]);
    return { page, original: f, genre, octets: genre === 'heic' ? octets : null };
  } finally { image.close?.(); }
}

const nomPdf = (nom) => `${nom.replace(/\.(jpe?g|png|heic|heif)$/i, '')}.pdf`;
const enFichier = (octets, nom) => new File([octets], nomPdf(nom), { type: 'application/pdf' });

/** Les pages d'une facture, dans l'ordre naturel des noms (IMG_9 avant IMG_10). */
export const ordreNaturel = (a, b) => a.localeCompare(b, 'fr', { numeric: true, sensitivity: 'base' });

/** Le PDF d'une facture à partir de ses photos préparées (déjà dans l'ordre). Trop lourd : réduction par paliers, puis refus. */
export async function fichierDesPhotos(photos) {
  let pages = photos.map((p) => p.page);
  for (let palier = 1; ; palier += 1) {
    const pdf = pdfDesPhotos(pages);
    if (pdf.length <= TAILLE_MAX_PDF) return enFichier(pdf, photos[0].original.name);
    if (palier >= PALIERS.length) throw new ErreurPhoto(PHRASE_TROP_DE_PAGES);
    pages = [];
    for (const p of photos) {
      const image = await ouvrirImage(p.original, p.genre, p.octets);
      try { pages.push(await enJpeg(image, PALIERS[palier])); } finally { image.close?.(); }
    }
  }
}
