// Fabrique une balance comptable .xlsx FICTIVE (comptes inventés 6xxxxx et 7xxxxx, montants ronds) pour les essais de la porte du Prévisionnel. Même fabricant que tests/previsionnel-balance.test.js.
import { zipper, dec } from './_previsionnel-classeur.js';

const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
const LETTRES = 'ABCDEFGH';
/** Une balance .xlsx : `haut` = lignes de texte au-dessus, `titres` = en-têtes, `lignes` = [compte, intitulé, débit, crédit] (montants en centimes ; compte nombre ou texte). */
export function balance({ haut = [], titres = ['Compte', 'Intitulé', 'Débit', 'Crédit'], lignes = [], onglet = 'Balance' }) {
  const rows = []; let r = 1;
  const txt = (ref, t) => `<c r="${ref}" t="inlineStr"><is><t>${esc(t)}</t></is></c>`;
  const cellule = (ref, v) => (v == null ? '' : typeof v === 'string' ? txt(ref, v) : `<c r="${ref}"><v>${dec(v)}</v></c>`);
  for (const h of haut) { rows.push(`<row r="${r}">${[].concat(h).map((v, i) => (typeof v === 'number' ? `<c r="${LETTRES[i] + r}"><v>${v}</v></c>` : cellule(LETTRES[i] + r, v))).join('')}</row>`); r++; }
  rows.push(`<row r="${r}">${titres.map((t, i) => txt(LETTRES[i] + r, t)).join('')}</row>`); r++;
  for (const [compte, ...autres] of lignes) {
    const c = typeof compte === 'number' ? `<c r="A${r}"><v>${compte}</v></c>` : txt('A' + r, compte);
    rows.push(`<row r="${r}">${c}${autres.map((v, i) => cellule(LETTRES[i + 1] + r, v)).join('')}</row>`); r++;
  }
  const feuille = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetData>${rows.join('')}</sheetData></worksheet>`;
  const wb = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets><sheet name="${esc(onglet)}" sheetId="1" r:id="rId1"/></sheets></workbook>`;
  const types = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/></Types>';
  const racine = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>';
  const rels = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/></Relationships>';
  return zipper([['[Content_Types].xml', types], ['_rels/.rels', racine], ['xl/workbook.xml', wb], ['xl/_rels/workbook.xml.rels', rels], ['xl/worksheets/sheet1.xml', feuille]]);
}
export const HAUT = (debut, fin) => ['Balance générale', `Période du ${debut} au ${fin}`];
