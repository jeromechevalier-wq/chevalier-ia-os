// Cadres jaunes d'un PDF SCANNÉ (PR « OCR des scans », 22/12/2026). Sur un scan, l'IA lit bien le texte mais place mal ses cadres (décalage vertical irrégulier, PR 1339, cause 10) :
// ici, le texte est d'abord POSÉ sur la page, puis le CODE choisit la rangée de chaque ligne (règles de `reperes.js` et `ocr-rangees.js`). Deux sources de positions, mesurées sur dix vrais scans :
//   1. l'OCR du serveur (tesseract.js, langue française EMBALLÉE avec la fonction : aucun téléchargement à l'exécution, aucun appel réseau, gratuit) : il passe toujours en premier ;
//   2. seulement s'il reste des lignes sans cadre : UN appel à un modèle de vision par OpenRouter, qui rend les rangées à montant de chaque page avec leur boîte (jamais les lignes lues, ni un montant de la base).
// RÈGLE D'OR (héritée de la 12c) : un faux cadre est pire que pas de cadre. Les deux sources ne font que poser du texte sur la page ; c'est toujours le code qui décide, et une rangée ambiguë ne donne rien.
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { rangeesDeMots, cadresParMontant, cadreDeRangee } from './ocr-rangees.js';
import { repererFacture } from './reperes.js';
import { contenuAvecPdf, jsonDeReponse } from './client-ia.js';
import { MOTEUR_PDF_NATIF } from './moteur.js';
import { coutDeLAppel } from './reperes-ia.js';

const require = createRequire(import.meta.url);

/** Pages d'un scan passées à l'OCR au plus (une facture réelle en a bien moins ; au-delà, aucune page n'est lue et la facture reste sans cadre). */
export const PAGES_OCR_MAX = 30;
/** Côté le plus long de l'image donnée à l'OCR, en pixels : un scan plus grand est réduit (temps et mémoire). Mesuré sur dix vrais scans : 2 400 pixels donnent plus de lignes que 2 000 ou 3 000. */
export const COTE_MAX_OCR = 2400;
/** Le dossier du fichier de langue française de l'OCR (version « best_int », 0,7 Mo), livré par le paquet `@tesseract.js-data/fra` : jamais téléchargé à l'exécution. */
export function dossierLangue() {
  return join(dirname(require.resolve('@tesseract.js-data/fra/package.json')), '4.0.0_best_int');
}

let pdfjs = null;
async function chargerPdf() {
  if (!pdfjs) pdfjs = await import('pdfjs-dist/legacy/build/pdf.mjs');
  return pdfjs;
}

const produit = (a, b) => [a[0] * b[0] + a[2] * b[1], a[1] * b[0] + a[3] * b[1], a[0] * b[2] + a[2] * b[3], a[1] * b[2] + a[3] * b[3], a[0] * b[4] + a[2] * b[5] + a[4], a[1] * b[4] + a[3] * b[5] + a[5]];
const appliquer = (m, x, y) => [m[0] * x + m[2] * y + m[4], m[1] * x + m[3] * y + m[5]];

/**
 * Les pixels d'une image de pdfjs en niveaux de gris (un octet par pixel). `kind` : 1 = noir et blanc (1 bit par pixel, lignes complétées à l'octet, 1 = blanc), 2 = couleur (3 octets), 3 = couleur avec transparence (4 octets).
 * Rend null pour une forme inconnue.
 */
export function enGris({ width, height, kind, data }) {
  const n = width * height;
  if (!(width > 0) || !(height > 0) || !data) return null;
  const gris = new Uint8Array(n);
  if (kind === 1) {
    const parLigne = (width + 7) >> 3;
    if (data.length < parLigne * height) return null;
    for (let y = 0; y < height; y += 1) for (let x = 0; x < width; x += 1) gris[y * width + x] = (data[y * parLigne + (x >> 3)] >> (7 - (x & 7))) & 1 ? 255 : 0;
    return gris;
  }
  const pas = kind === 2 ? 3 : kind === 3 ? 4 : 0;
  if (!pas || data.length < n * pas) return null;
  for (let i = 0, j = 0; i < n; i += 1, j += pas) gris[i] = (data[j] * 299 + data[j + 1] * 587 + data[j + 2] * 114) / 1000;
  return gris;
}

/**
 * Réduit une image en niveaux de gris pour que son plus long côté ne dépasse pas `coteMax` : chaque pixel d'arrivée est la moyenne des pixels de départ qu'il couvre (rapport quelconque, pas seulement entier).
 * Les essais sur dix vrais scans (22/12/2026) : l'OCR retrouve plus de lignes vers 2 400 pixels de haut qu'à la pleine définition d'un scan à 300 points par pouce.
 */
export function reduire({ largeur, hauteur, gris }, coteMax = COTE_MAX_OCR) {
  const r = Math.max(largeur, hauteur) / coteMax;
  if (r <= 1) return { largeur, hauteur, gris };
  const l = Math.max(1, Math.round(largeur / r)), h = Math.max(1, Math.round(hauteur / r));
  const sortie = new Uint8Array(l * h);
  for (let y = 0; y < h; y += 1) {
    const ya = Math.floor(y * r), yb = Math.min(hauteur, Math.max(ya + 1, Math.floor((y + 1) * r)));
    for (let x = 0; x < l; x += 1) {
      const xa = Math.floor(x * r), xb = Math.min(largeur, Math.max(xa + 1, Math.floor((x + 1) * r)));
      let s = 0;
      for (let yy = ya; yy < yb; yy += 1) for (let xx = xa; xx < xb; xx += 1) s += gris[yy * largeur + xx];
      sortie[y * l + x] = s / ((yb - ya) * (xb - xa));
    }
  }
  return { largeur: l, hauteur: h, gris: sortie };
}

/** L'image en fichier PGM (format sans compression lu par l'OCR) : en-tête « P5 », puis les octets gris. */
export function pgm({ largeur, hauteur, gris }) {
  return Buffer.concat([Buffer.from(`P5\n${largeur} ${hauteur}\n255\n`, 'latin1'), Buffer.from(gris.buffer, gris.byteOffset, gris.byteLength)]);
}

/**
 * Le passage d'un point de l'image (u, v en fractions de l'image, origine en haut à gauche) à la page vue à l'écran (fractions de la page) : rend une fonction, ou null si l'image est tournée
 * de travers ou penchée (la page ne garde alors aucun mot : jamais un cadre posé « à peu près »). `ctm` : la matrice de dessin de l'image ; `vue` : la matrice et la taille de la page de pdfjs.
 */
export function passageImagePage(ctm, vue) {
  const m = produit(vue.transform, ctm);
  const droit = Math.abs(m[1]) < 1e-6 * Math.abs(m[0]) && Math.abs(m[2]) < 1e-6 * Math.abs(m[3]);
  const tourne = Math.abs(m[0]) < 1e-6 * Math.abs(m[1]) && Math.abs(m[3]) < 1e-6 * Math.abs(m[2]);
  if (!droit && !tourne) return null;
  return (u, v) => { const [x, y] = appliquer(m, u, 1 - v); return [x / vue.largeur, y / vue.hauteur]; };
}

/**
 * Les images des pages d'un PDF scanné : pour chaque page, la PLUS GRANDE image dessinée si elle couvre au moins la moitié de la page, en niveaux de gris, avec son passage vers la page ;
 * sinon null (page sans image de scan, ou image penchée). Aucune exécution de script du PDF, aucun appel réseau. `nbPages` au plus PAGES_OCR_MAX.
 */
export async function imagesDesPages(octets, { pagesMax = PAGES_OCR_MAX } = {}) {
  const lib = await chargerPdf();
  const tache = lib.getDocument({ data: new Uint8Array(octets), isEvalSupported: false, useSystemFonts: false, disableFontFace: true, verbosity: 0, stopAtErrors: false, isOffscreenCanvasSupported: false });
  try {
    const doc = await tache.promise;
    if (doc.numPages > pagesMax) return null;
    const sortie = [];
    for (let n = 1; n <= doc.numPages; n += 1) {
      const page = await doc.getPage(n);
      const v = page.getViewport({ scale: 1 });
      const vue = { transform: v.transform, largeur: v.width, hauteur: v.height };
      const { fnArray, argsArray } = await page.getOperatorList();
      const pile = [];
      let ctm = [1, 0, 0, 1, 0, 0];
      let meilleure = null;
      for (let i = 0; i < fnArray.length; i += 1) {
        const f = fnArray[i];
        if (f === lib.OPS.save) pile.push(ctm);
        else if (f === lib.OPS.restore) ctm = pile.pop() ?? [1, 0, 0, 1, 0, 0];
        else if (f === lib.OPS.transform) ctm = produit(ctm, argsArray[i]);
        else if (f === lib.OPS.paintImageXObject || f === lib.OPS.paintInlineImageXObject) {
          const passage = passageImagePage(ctm, vue);
          const coins = passage ? [passage(0, 0), passage(1, 1)] : null;
          const aire = coins ? Math.abs((coins[1][0] - coins[0][0]) * (coins[1][1] - coins[0][1])) : 0;
          if (passage && aire >= 0.5 && (!meilleure || aire > meilleure.aire)) meilleure = { aire, passage, ref: f === lib.OPS.paintImageXObject ? argsArray[i][0] : null, inline: f === lib.OPS.paintInlineImageXObject ? argsArray[i][0] : null };
        }
      }
      let image = null;
      if (meilleure) {
        const donnees = meilleure.inline ?? await new Promise((ok) => {
          const objs = String(meilleure.ref).startsWith('g_') ? page.commonObjs : page.objs;
          const minuterie = setTimeout(() => ok(null), 10_000);
          try { objs.get(meilleure.ref, (d) => { clearTimeout(minuterie); ok(d); }); } catch { clearTimeout(minuterie); ok(null); }
        });
        const gris = donnees ? enGris(donnees) : null;
        if (gris) image = { ...reduire({ largeur: donnees.width, hauteur: donnees.height, gris }), passage: meilleure.passage };
      }
      sortie.push(image);
      page.cleanup();
    }
    return sortie;
  } finally {
    try { await tache.destroy(); } catch { /* déjà détruite */ }
  }
}

/**
 * Le lecteur OCR (tesseract.js) : un travailleur, langue française lue dans le dossier emballé (`dossierLangue`), réglage « texte épars » (PSM 11, le meilleur des essais sur des tableaux de factures).
 * `lire(image)` rend les mots [{ t, c, x0, y0, x1, y1 }] en fractions de l'IMAGE (origine en haut à gauche) ; `fermer()` libère le travailleur. `creerTravailleur` est injectable (les essais n'utilisent jamais le vrai moteur).
 */
export async function creerLecteurOCR({ creerTravailleur = null } = {}) {
  const fabrique = creerTravailleur ?? (async () => {
    const { createWorker } = require('tesseract.js');
    const w = await createWorker('fra', 1, { langPath: dossierLangue(), cacheMethod: 'none', gzip: true });
    await w.setParameters({ tessedit_pageseg_mode: '11' });
    return w;
  });
  const travailleur = await fabrique();
  return {
    async lire(image) {
      const { data } = await travailleur.recognize(pgm(image), {}, { blocks: true });
      const mots = [];
      for (const b of data?.blocks ?? []) for (const p of b.paragraphs ?? []) for (const l of p.lines ?? []) for (const w of l.words ?? []) {
        const { x0, y0, x1, y1 } = w.bbox ?? {};
        if (![x0, y0, x1, y1].every(Number.isFinite)) continue;
        mots.push({ t: String(w.text ?? ''), c: Number(w.confidence), x0: x0 / image.largeur, y0: y0 / image.hauteur, x1: x1 / image.largeur, y1: y1 / image.hauteur });
      }
      return mots;
    },
    async fermer() { try { await travailleur.terminate(); } catch { /* déjà arrêté */ } },
  };
}

/**
 * Les rangées lues sur l'IMAGE (le sens de lecture du scan), portées sur la page vue à l'écran : chaque cadre de morceau passe par `passage` (une page tournée d'un quart de tour garde
 * ses rangées ; leurs cadres sont alors posés en hauteur, comme le texte à l'écran).
 */
export function rangeesSurLaPage(rangs, passage) {
  const arrondi = (v) => Math.round(Math.min(1, Math.max(0, v)) * 10000) / 10000;
  return rangs.map((r) => r.map((m) => {
    const a = passage(m.cadre.x, m.cadre.y), z = passage(m.cadre.x + m.cadre.l, m.cadre.y + m.cadre.h);
    const x = arrondi(Math.min(a[0], z[0])), y = arrondi(Math.min(a[1], z[1]));
    return { t: m.t, cadre: { x, y, l: arrondi(arrondi(Math.max(a[0], z[0])) - x), h: arrondi(arrondi(Math.max(a[1], z[1])) - y) } };
  }));
}

/**
 * Les pages d'un scan au format `pages_positionnees` (rangées de morceaux), lues par l'OCR du serveur. Une page sans image de scan : aucune rangée. Rend null si le PDF ne s'ouvre pas ou a trop de pages.
 * `lecteur` : injectable (essais) ; sinon un lecteur tesseract créé puis fermé ici.
 */
export async function pagesParOCR(octets, { lecteur = null, images = null } = {}) {
  const imgs = images ?? await imagesDesPages(octets);
  if (!Array.isArray(imgs)) return null;
  if (!imgs.some(Boolean)) return imgs.map(() => []);
  const l = lecteur ?? await creerLecteurOCR();
  try {
    const pages = [];
    for (const img of imgs) pages.push(img ? rangeesSurLaPage(rangeesDeMots(await l.lire(img)), img.passage) : []);
    return pages;
  } finally {
    if (!lecteur) await l.fermer();
  }
}

/** Les lignes qui DEVRAIENT avoir un cadre de ligne : lues (jamais ajoutées à la main) et d'un montant HT non nul (une ligne à 0 € n'a de cadre que par la règle du code, quand elle le donne). */
export const lignesAReperer = (lignes) => (Array.isArray(lignes) ? lignes : []).filter((l) => l && !l.ajoutee_a_la_main && Number.isFinite(Number(l.montant_ht)) && Number(l.montant_ht) !== 0);

/** Une rangée déjà couverte par un cadre posé : même page, et la moitié au moins de la plus petite des deux surfaces en commun (une page tournée a des rangées en hauteur). */
function couverte(cadre, poses) {
  return poses.some((p) => {
    if (p.page !== cadre.page) return false;
    const l = Math.min(p.x + p.largeur, cadre.x + cadre.largeur) - Math.max(p.x, cadre.x);
    const h = Math.min(p.y + p.hauteur, cadre.y + cadre.hauteur) - Math.max(p.y, cadre.y);
    return l > 0 && h > 0 && l * h >= 0.5 * Math.min(p.largeur * p.hauteur, cadre.largeur * cadre.hauteur);
  });
}

/**
 * Les cadres d'un scan à partir de rangées posées (par l'OCR ou par l'IA) : d'abord la règle commune (`repererFacture`, la même que pour un PDF à texte), puis, pour les lignes qui restent,
 * le repérage par le montant (`cadresParMontant`). `deja` : des cadres déjà posés par une source précédente (gardés tels quels ; leurs positions et leurs rangées ne sont jamais reprises).
 * Rend la liste complète (cadres déjà posés compris), au format de `noterReperesFacture`.
 */
export function cadresDuScan({ pages, lignes, extraction = null, bons = [], autresNumeros = [], deja = [] }) {
  if (!Array.isArray(pages) || !pages.length) return [...deja];
  const posees = new Set(deja.filter((c) => c.nature === 'ligne').map((c) => Number(c.position)));
  const sortie = [...deja];
  let parCode = [];
  try { parCode = repererFacture({ pages, lignes, bons, extraction, autresNumeros }); } catch { parCode = []; }
  for (const c of parCode) {
    if (c.nature === 'ligne' && posees.has(Number(c.position))) continue;
    if (c.nature !== 'ligne' && sortie.some((x) => x.nature === c.nature && x.position === c.position)) continue;
    if (c.nature === 'ligne' && couverte(c, sortie.filter((x) => x.nature === 'ligne'))) continue;
    sortie.push(c);
    if (c.nature === 'ligne') posees.add(Number(c.position));
  }
  const prises = new Set();
  pages.forEach((rangs, p) => (rangs ?? []).forEach((r, i) => { const c = Array.isArray(r) && r.length ? cadreDeRangee({ page: p + 1, morceaux: r }) : null; if (c && couverte(c, sortie)) prises.add(`${p + 1}:${i}`); }));
  for (const c of cadresParMontant({ pages, lignes, dejaPosees: posees, rangeesPrises: prises })) { sortie.push(c); posees.add(c.position); }
  return sortie;
}

// --- La source payante : un modèle de vision par OpenRouter ---

/** Le modèle de vision qui pose les rangées (mesuré le 22/12/2026 sur dix vrais scans : toutes ses rangées jugées à l'œil étaient justes ; environ 0,01 à 0,05 dollar et 20 à 55 secondes par facture). */
export const MODELE_RANGEES_SCAN = 'google/gemini-3.8-flash';
/** Délai de l'appel (une facture de six pages a pris 53 secondes à l'essai). */
export const DELAI_RANGEES_SCAN_MS = 150_000;
/** Au-delà, aucun appel : la réponse serait trop longue (une page rend 1 000 à 3 000 jetons). */
export const PAGES_RANGEES_MAX = 12;
const JETONS_RANGEES_MAX = 32_000;

/** La consigne (texte exact). Rien de la base n'y est écrit : ni ligne, ni montant, ni nom. */
export const CONSIGNE_RANGEES = 'Tu reçois une facture (PDF scanné). Repère sur chaque page les RANGÉES du document qui portent au moins un montant (nombre avec des décimales : lignes du tableau, sous-totaux, totaux, TVA). Ignore les autres rangées.\n'
  + 'Pour chaque rangée : "page" (1 pour la première page), "box_2d" = [ymin, xmin, ymax, xmax] de la rangée entière en entiers de 0 à 1000 (fraction de la hauteur et de la largeur de la page ; origine en haut à gauche ; '
  + 'la boîte serre le texte de la rangée, de sa première à sa dernière cellule), et "cellules" = le texte de chaque cellule de la rangée, de gauche à droite, recopié EXACTEMENT (chiffres, virgules, espaces).\n'
  + 'Une rangée = une seule ligne de texte à l\'écran ; ne fusionne jamais deux lignes. Dans l\'ordre de lecture, de haut en bas.';
/** La forme imposée de la réponse (sortie structurée) : sans elle, le modèle change parfois le nom des clés. */
export const SCHEMA_RANGEES = Object.freeze({
  type: 'object', additionalProperties: false, required: ['rangees'],
  properties: { rangees: { type: 'array', items: { type: 'object', additionalProperties: false, required: ['page', 'box_2d', 'cellules'], properties: { page: { type: 'integer' }, box_2d: { type: 'array', items: { type: 'integer' } }, cellules: { type: 'array', items: { type: 'string' } } } } } },
});

/**
 * La réponse du modèle → pages au format `pages_positionnees` (une rangée = ses cellules, chacune avec le cadre de la rangée). Une rangée n'est GARDÉE que si : page entière de 1 à `nbPages`,
 * boîte de 4 entiers de 0 à 1000, ymin < ymax, xmin < xmax, hauteur de 0,4 % à 6 % de la page, au moins une cellule non vide ; deux rangées d'une même page qui se recouvrent de plus de la moitié
 * de la plus petite hauteur sont jetées toutes les deux (on ne sait pas laquelle est juste).
 */
export function pagesDeReponseRangees(json, nbPages) {
  const pages = Array.from({ length: Math.max(0, nbPages | 0) }, () => []);
  const brutes = [];
  for (const r of Array.isArray(json?.rangees) ? json.rangees : []) {
    if (!r || typeof r !== 'object' || !Number.isInteger(r.page) || r.page < 1 || r.page > pages.length) continue;
    const b = r.box_2d;
    if (!Array.isArray(b) || b.length !== 4 || !b.every((v) => Number.isInteger(v) && v >= 0 && v <= 1000)) continue;
    const [y0, x0, y1, x1] = b;
    if (!(y1 > y0) || !(x1 > x0) || (y1 - y0) < 4 || (y1 - y0) > 60) continue;
    const cellules = (Array.isArray(r.cellules) ? r.cellules : []).filter((c) => typeof c === 'string' && c.trim()).map((c) => c.replace(/\s+/g, ' ').trim().slice(0, 200));
    if (!cellules.length) continue;
    brutes.push({ page: r.page, y: y0 / 1000, h: (y1 - y0) / 1000, cadre: { x: x0 / 1000, y: y0 / 1000, l: (x1 - x0) / 1000, h: (y1 - y0) / 1000 }, cellules });
  }
  const jetees = new Set();
  for (let i = 0; i < brutes.length; i += 1) for (let j = i + 1; j < brutes.length; j += 1) {
    const a = brutes[i], b = brutes[j];
    if (a.page === b.page && (Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y)) > 0.5 * Math.min(a.h, b.h)) { jetees.add(i); jetees.add(j); }
  }
  brutes.forEach((r, i) => { if (!jetees.has(i)) pages[r.page - 1].push(r); });
  return pages.map((rs) => rs.sort((a, b) => a.y - b.y).map((r) => r.cellules.map((t) => ({ t, cadre: { ...r.cadre } }))));
}

/**
 * UN appel au modèle de vision pour UN PDF scanné (jamais de reprise automatique payante). Rend { pages (format `pages_positionnees`), appel (coût, comme `coutDeLAppel`), tronquee }.
 * Réponse coupée ou illisible : aucune rangée, le coût est noté quand même. Une erreur du client remonte telle quelle (statut conservé).
 */
export async function lireRangeesParIA({ client, octets, nbPages, nomFichier = 'facture.pdf', delaiMs = DELAI_RANGEES_SCAN_MS }) {
  const rep = await client.completer({
    modele: MODELE_RANGEES_SCAN, moteurPdf: MOTEUR_PDF_NATIF, delaiMs,
    extra: { max_tokens: JETONS_RANGEES_MAX, response_format: { type: 'json_schema', json_schema: { name: 'rangees', strict: true, schema: SCHEMA_RANGEES } } },
    messages: [{ role: 'user', content: contenuAvecPdf({ consigne: CONSIGNE_RANGEES, nomFichier, octets }) }],
  });
  const appel = { ...coutDeLAppel(rep), modele: rep?.modele ?? MODELE_RANGEES_SCAN };   // le modèle réellement servi, sinon celui demandé (jamais celui de l'ancienne voie)
  if (rep?.tronquee === true) return { pages: [], appel, tronquee: true };
  let pages = [];
  try { const json = jsonDeReponse(rep?.texte); pages = json ? pagesDeReponseRangees(json, nbPages) : []; } catch { pages = []; }
  return { pages, appel, tronquee: false };
}
