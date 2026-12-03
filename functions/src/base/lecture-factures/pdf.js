// Lecteur de PDF (PR 7a) : texte et pièces jointes intégrées, avec pdfjs-dist (version exacte dans functions/package.json). Aucun appel réseau, aucune exécution de script du PDF.
let pdfjs = null;
async function charger() {
  if (!pdfjs) pdfjs = await import('pdfjs-dist/legacy/build/pdf.mjs');
  return pdfjs;
}

/** Taille maximale d'un PDF lu en V1 (10 Mo, comme « + Facture »). */
export const TAILLE_MAX_PDF = 10 * 1024 * 1024;
/** Nombre de pages dont on lit le texte pour décider « texte » ou « scan » (le début d'une facture suffit). */
const PAGES_TEXTE = 3;

/** Ouvre un PDF. Lève une erreur si le fichier est illisible. */
export async function ouvrirPdf(octets) {
  const lib = await charger();
  const copie = new Uint8Array(octets); // pdfjs prend possession du tampon
  const tache = lib.getDocument({
    data: copie, isEvalSupported: false, useSystemFonts: false, disableFontFace: true, verbosity: 0,
    stopAtErrors: false,
  });
  return tache.promise;
}

/** Texte des premières pages (espaces réduits), nombre de pages et pièces jointes intégrées [{ nom, octets }]. */
export async function lirePdf(octets) {
  const doc = await ouvrirPdf(octets);
  try {
    let texte = '';
    for (let n = 1; n <= Math.min(doc.numPages, PAGES_TEXTE); n++) {
      const page = await doc.getPage(n);
      const contenu = await page.getTextContent();
      texte += `${contenu.items.map((i) => i.str ?? '').join(' ')}\n`;
    }
    const joints = [];
    const pieces = (await doc.getAttachments()) ?? {};
    for (const [cle, p] of Object.entries(pieces)) {
      if (p?.content) joints.push({ nom: String(p.filename || cle), octets: new Uint8Array(p.content) });
    }
    return { texte: texte.replace(/\s+/g, ' ').trim(), pages: doc.numPages, joints };
  } finally {
    await doc.destroy();
  }
}
