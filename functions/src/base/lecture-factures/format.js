// Tri du format d'un fichier de facture (PR 7a, critères 7a.1 et 7a.5). V1 = PDF seulement (décision de Jérôme du 03/12/2026, Q4) :
// XML seul et images sont classés « non lus en V1 » sans aucune lecture. Rien n'est branché : aucun écran, aucune porte n'appelle ce fichier.
import { lirePdf, TAILLE_MAX_PDF } from './pdf.js';
import { choisirXmlFacture, estCii, lireFacturX } from './facturx.js';
import { ErreurXml, lireXmlSur } from './xml-sur.js';

export const FORMATS = Object.freeze({
  PDF_TEXTE: 'pdf_texte',
  PDF_SCANNE: 'pdf_scanne',
  FACTURX: 'facturx',
  TYPE_NON_ENREGISTRE: 'type_non_enregistre',
  NON_LU_V1: 'non_lu_v1',
  PDF_ILLISIBLE: 'pdf_illisible',
  XML_REFUSE: 'xml_refuse',
});

/** Nombre minimal de caractères de texte extractible pour dire « PDF texte » (sinon : scan). */
export const TEXTE_MINIMUM = 40;

const ENTETE_PDF = '%PDF-';
/** Comme les lecteurs de PDF, on accepte la marque dans les 1024 premiers octets (décision prise seul : un PDF valide peut avoir quelques octets avant). */
const commencePdf = (o) => Buffer.from(o.subarray(0, 1024)).toString('latin1').includes(ENTETE_PDF);
const estPng = (o) => o[0] === 0x89 && o[1] === 0x50 && o[2] === 0x4e && o[3] === 0x47;
const estJpeg = (o) => o[0] === 0xff && o[1] === 0xd8 && o[2] === 0xff;

/**
 * Classe un fichier. Entrée : { nom, type_mime?, octets }. Sortie : { format, raison, pages?, facturx? (lecture du XML) , xml_nom? }.
 * Ne fait AUCUN appel réseau ni à l'IA.
 */
export async function trierFormat({ nom = '', type_mime = '', octets, positions = false }) {
  const o = octets instanceof Uint8Array ? octets : new Uint8Array(octets ?? []);
  const nomMin = String(nom).toLowerCase();
  const mime = String(type_mime).toLowerCase();
  const nomPdf = nomMin.endsWith('.pdf') || mime === 'application/pdf';

  if (nomPdf) {
    if (!commencePdf(o)) return { format: FORMATS.TYPE_NON_ENREGISTRE, raison: 'Le fichier se dit PDF mais ne commence pas par %PDF-.' };
    return trierPdf(o, positions);
  }
  if (nomMin.endsWith('.xml') || mime.includes('xml')) return { format: FORMATS.NON_LU_V1, raison: 'xml_seul : lu en V2 seulement (Q4).' };
  if (/\.(jpe?g|png|gif|tiff?|webp|heic)$/.test(nomMin) || mime.startsWith('image/') || estPng(o) || estJpeg(o)) {
    return { format: FORMATS.NON_LU_V1, raison: 'image : lue en V2 seulement (Q4).' };
  }
  if (commencePdf(o)) return trierPdf(o, positions); // nom sans extension, contenu PDF
  return { format: FORMATS.TYPE_NON_ENREGISTRE, raison: 'Type de fichier non enregistré.' };
}

async function trierPdf(o, positions = false) {
  if (o.byteLength > TAILLE_MAX_PDF) return { format: FORMATS.PDF_ILLISIBLE, raison: `PDF trop gros (${o.byteLength} octets, maximum ${TAILLE_MAX_PDF}).` };
  let lu;
  try { lu = await lirePdf(o, positions ? { positions: true } : {}); } catch (e) { return { format: FORMATS.PDF_ILLISIBLE, raison: `PDF illisible : ${e.message}` }; }
  const xml = choisirXmlFacture(lu.joints);
  let xml_ignore = null;
  if (xml) {
    try {
      const objet = lireXmlSur(xml.octets);
      if (estCii(objet)) return { format: FORMATS.FACTURX, raison: 'XML de facture intégré au PDF.', pages: lu.pages, scanne: lu.texte.length < TEXTE_MINIMUM, rangs: lu.rangs, xml_nom: xml.nom, xml_octets: xml.octets, ...(positions ? { pages_positionnees: lu.pages_positionnees } : {}) };
    } catch (e) {
      // Décision prise seul (PR 7b, règle « l'outil avertit, il ne bloque pas ») : un XML joint douteux (DTD, entité, trop gros, illisible) n'empêche pas de lire le PDF lisible :
      // le XML est IGNORÉ (jamais lu, jamais exécuté), le PDF est lu comme un PDF, et un avertissement `xml_ignore` garde la trace.
      xml_ignore = { nom: xml.nom, code: e instanceof ErreurXml ? e.code : 'xml_invalide', raison: e.message };
    }
  }
  const format = lu.texte.length >= TEXTE_MINIMUM ? FORMATS.PDF_TEXTE : FORMATS.PDF_SCANNE;
  return {
    format, raison: format === FORMATS.PDF_TEXTE ? `${lu.texte.length} caractères de texte.` : 'Moins de 40 caractères de texte : lecture des images des pages.', pages: lu.pages, texte: lu.texte, rangs: lu.rangs, images: lu.images,
    ...(xml_ignore ? { xml_ignore } : {}), ...(positions ? { pages_positionnees: lu.pages_positionnees } : {}),
  };
}

/**
 * Tri puis, pour un Factur-X, lecture du XML (sans IA). Rend le résultat du tri, avec `lecture` pour un Factur-X.
 * (La lecture des autres PDF par l'IA est la PR 7b.)
 */
export async function analyserFichier(fichier) {
  const tri = await trierFormat(fichier);
  if (tri.format !== FORMATS.FACTURX) return tri;
  const { xml_octets: xml, ...reste } = tri;
  return { ...reste, lecture: lireFacturX(xml) };
}
