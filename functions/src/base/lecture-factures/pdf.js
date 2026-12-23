// Lecteur de PDF (PR 7a) : texte et pièces jointes intégrées, avec pdfjs-dist (version exacte dans functions/package.json). Aucun appel réseau, aucune exécution de script du PDF.
import { rangeesAvecPositions, vueDePage } from '../pdf-positions.js';

let pdfjs = null;
async function charger() {
  if (!pdfjs) pdfjs = await import('pdfjs-dist/legacy/build/pdf.mjs');
  return pdfjs;
}

/** Taille maximale d'un PDF lu en V1 (10 Mo, comme « + Facture »). */
export { TAILLE_MAX_PDF } from '../../../partage/pieces-refusees.js';
/** Nombre de pages dont on lit le texte pour décider « texte » ou « scan » (le début d'une facture suffit). */
const PAGES_TEXTE = 3;
/** Nombre de pages dont on garde les rangées (lecture par code d'un fournisseur, reconnaissance) : toutes les pages d'une facture réelle ; au-delà, le PDF est signalé. */
export const PAGES_LECTURE_MAX = 80;
/** Les morceaux de texte d'une page rangés comme on les lit : de haut en bas, puis de gauche à droite, les morceaux d'une même rangée séparés par « | ». */
export function rangsDePage(items) {
  const morceaux = items.filter((i) => i.str?.trim()).map((i) => ({ x: i.transform[4], y: i.transform[5], t: i.str.trim() })).sort((a, b) => b.y - a.y);
  const rangs = [];
  let ancre = null;
  for (const m of morceaux) {
    if (ancre === null || ancre - m.y > 2.5) { rangs.push([]); ancre = m.y; }
    rangs.at(-1).push(m);
  }
  return rangs.map((r) => r.sort((a, b) => a.x - b.x).map((m) => m.t).join(' | '));
}

/** Vrai si la page dessine au moins une image, faux si non, null si la lecture des opérations de la page échoue (on ne sait pas : l'appelant reste prudent). */
async function pageAvecImage(page, lib) {
  try {
    const { fnArray } = await page.getOperatorList();
    const ops = [lib.OPS.paintImageXObject, lib.OPS.paintInlineImageXObject, lib.OPS.paintImageMaskXObject, lib.OPS.paintImageXObjectRepeat, lib.OPS.paintInlineImageXObjectGroup]
      .filter((o) => o !== undefined);
    return fnArray.some((f) => ops.includes(f));
  } catch { return null; }
}

/** Temps maximal pour lire un PDF (PR 7b, relecture de la PR 927) : un PDF piégé ne bloque pas la fonction. */
export const DELAI_LECTURE_PDF_MS = 20_000;
/** Seules les pièces jointes « .xml » de cette taille au plus sont recopiées (un XML de facture fait quelques dizaines de Ko ; même plafond que xml-sur.js). */
export const TAILLE_MAX_PIECE_XML = 2 * 1024 * 1024;

/** Ouvre un PDF et rend { tache, promesse }. Si l'ouverture échoue, la tâche pdfjs est détruite (pas de travailleur laissé en vie). */
function ouvrir(octets, lib) {
  const copie = new Uint8Array(octets); // pdfjs prend possession du tampon
  const tache = lib.getDocument({
    data: copie, isEvalSupported: false, useSystemFonts: false, disableFontFace: true, verbosity: 0,
    stopAtErrors: false,
  });
  const promesse = tache.promise.catch(async (e) => { try { await tache.destroy(); } catch { /* déjà détruite */ } throw e; });
  return { tache, promesse };
}

/** Ouvre un PDF. Lève une erreur si le fichier est illisible. */
export async function ouvrirPdf(octets) {
  return ouvrir(octets, await charger()).promesse;
}

/**
 * Texte des premières pages (espaces réduits), rangées de TOUTES les pages (80 au plus), nombre de pages et pièces jointes intégrées [{ nom, octets }] : SEULES les pièces « .xml » de 2 Mo au plus sont recopiées.
 * Le temps est borné (Promise.race, `delaiMs`) : au-delà, la tâche pdfjs est détruite et la lecture échoue (« PDF trop long à lire »).
 * `positions` (PR 12c-1) : rend EN PLUS `pages_positionnees` (les mêmes pages, en rangées de morceaux avec leur cadre sur la page vue à l'écran), dans la MÊME boucle de pages et avec les MÊMES morceaux ;
 * sans l'option, l'objet rendu a exactement les cinq clés d'avant et `getViewport` n'est pas appelé.
 */
export async function lirePdf(octets, { delaiMs = DELAI_LECTURE_PDF_MS, positions = false } = {}) {
  const lib = await charger();
  const { tache, promesse } = ouvrir(octets, lib);
  let minuterie;
  const limite = new Promise((_, rejeter) => { minuterie = setTimeout(() => rejeter(new Error('PDF trop long à lire')), delaiMs); });
  const travail = (async () => {
    const doc = await promesse;
    let texte = '';
    const rangs = [];
    let pagesPositionnees = positions === true ? [] : null;
    // La première page porte-t-elle une image (logo, en-tête du fournisseur en image) ? null = on n'a pas pu le voir.
    let images = null;
    for (let n = 1; n <= Math.min(doc.numPages, PAGES_LECTURE_MAX); n++) {
      const page = await doc.getPage(n);
      const contenu = await page.getTextContent();
      if (n <= PAGES_TEXTE) texte += `${contenu.items.map((i) => i.str ?? '').join(' ')}\n`;
      rangs.push(rangsDePage(contenu.items));
      if (positions === true && pagesPositionnees) {
        try { pagesPositionnees.push(rangeesAvecPositions(contenu.items, vueDePage(page))); } catch { pagesPositionnees = null; }   // une position qui plante ne perd jamais une lecture
      }
      if (n === 1) images = await pageAvecImage(page, lib);
    }
    const joints = [];
    const pieces = (await doc.getAttachments()) ?? {};
    for (const [cle, p] of Object.entries(pieces)) {
      const nom = String(p?.filename || cle);
      if (p?.content && /\.xml$/i.test(nom) && p.content.byteLength <= TAILLE_MAX_PIECE_XML) joints.push({ nom, octets: new Uint8Array(p.content) });
    }
    const sortie = { texte: texte.replace(/\s+/g, ' ').trim(), pages: doc.numPages, rangs, joints, images };
    if (positions === true) sortie.pages_positionnees = pagesPositionnees ?? [];
    return sortie;
  })();
  travail.catch(() => {}); // une lecture qui finit après le délai ne laisse pas d'erreur non rattrapée
  try {
    return await Promise.race([travail, limite]);
  } finally {
    clearTimeout(minuterie);
    try { await tache.destroy(); } catch { /* déjà détruite */ }
  }
}
