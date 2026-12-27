// « Factures.xlsx » : le tableau facile à lire, avec le nom de chaque PDF. Un .xlsx neuf, sans dépendance (le zip d'excel-commun).
import { ecrireZip } from '../excel-commun/zip-classeur.js';

export const ENTETES = Object.freeze(['Date', 'Fournisseur', 'Numéro', 'Type', 'Total HT', 'TVA', 'Total TTC', 'Chantier', 'Statut', 'Fichier PDF']);
const LARGEURS = [12, 32, 20, 10, 13, 13, 13, 28, 14, 70];
const NS = 'http://schemas.openxmlformats.org/spreadsheetml/2006/main';
const REL = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
const ENTETE_XML = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n';
const xml = (t) => String(t).replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F￾￿]/g, '').slice(0, 32767)
  .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const colonne = (i) => String.fromCharCode(65 + i);

// Styles : 0 normal, 1 titre en gras, 2 date, 3 montant.
const STYLES = `<styleSheet xmlns="${NS}"><fonts count="2"><font><sz val="11"/><name val="Calibri"/></font><font><b/><sz val="11"/><name val="Calibri"/></font></fonts>`
  + '<fills count="2"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill></fills><borders count="1"><border/></borders>'
  + '<cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs><cellXfs count="4">'
  + '<xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/><xf numFmtId="0" fontId="1" fillId="0" borderId="0" xfId="0" applyFont="1"/>'
  + '<xf numFmtId="14" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1"/><xf numFmtId="4" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1"/>'
  + '</cellXfs></styleSheet>';

const texte = (ref, v, style = 0) => (v === null || v === undefined || v === '' ? '' : `<c r="${ref}" t="inlineStr"${style ? ` s="${style}"` : ''}><is><t xml:space="preserve">${xml(v)}</t></is></c>`);
const nombre = (ref, v, style) => (v === null || v === undefined || v === '' || !Number.isFinite(Number(v)) ? '' : `<c r="${ref}" s="${style}"><v>${Number(v)}</v></c>`);
// Numéro de jour d'Excel (1 = 01/01/1900, avec son 29/02/1900 fictif).
const jourExcel = (iso) => (/^\d{4}-\d{2}-\d{2}$/.test(iso ?? '') ? Math.round((Date.parse(`${iso}T00:00:00Z`) - Date.UTC(1899, 11, 30)) / 86_400_000) : null);
const TYPES = { facture: 'Facture', avoir: 'Avoir' };

/** `factures` : les lignes de SQL_FACTURES, avec `fichiers` (les noms des PDF). */
export function classeurFactures(factures) {
  const lignes = [ENTETES.map((e, i) => texte(`${colonne(i)}1`, e, 1)).join('')];
  factures.forEach((f, n) => {
    const r = (i) => `${colonne(i)}${n + 2}`;
    lignes.push([
      nombre(r(0), jourExcel(f.date_facture), 2), texte(r(1), f.fournisseur), texte(r(2), f.numero), texte(r(3), TYPES[f.type_document] ?? f.type_document),
      nombre(r(4), f.montant_ht, 3), nombre(r(5), f.montant_tva, 3), nombre(r(6), f.montant_ttc, 3), texte(r(7), f.chantier), texte(r(8), f.statut),
      texte(r(9), (f.fichiers ?? []).join(' | ')),
    ].join(''));
  });
  const fin = `${colonne(ENTETES.length - 1)}${lignes.length}`;
  const feuille = `<worksheet xmlns="${NS}"><sheetViews><sheetView workbookViewId="0"><pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/></sheetView></sheetViews>`
    + `<cols>${LARGEURS.map((l, i) => `<col min="${i + 1}" max="${i + 1}" width="${l}" customWidth="1"/>`).join('')}</cols>`
    + `<sheetData>${lignes.map((c, i) => `<row r="${i + 1}">${c}</row>`).join('')}</sheetData><autoFilter ref="A1:${fin}"/></worksheet>`;
  const piece = (nom, contenu) => ({ nom, octets: Buffer.from(ENTETE_XML + contenu, 'utf8') });
  return ecrireZip([
    piece('[Content_Types].xml', '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/>'
      + '<Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>'
      + '<Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/></Types>'),
    piece('_rels/.rels', `<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="${REL}/officeDocument" Target="xl/workbook.xml"/></Relationships>`),
    piece('xl/workbook.xml', `<workbook xmlns="${NS}" xmlns:r="${REL}"><sheets><sheet name="Factures" sheetId="1" r:id="rId1"/></sheets></workbook>`),
    piece('xl/_rels/workbook.xml.rels', `<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="${REL}/worksheet" Target="worksheets/sheet1.xml"/><Relationship Id="rId2" Type="${REL}/styles" Target="styles.xml"/></Relationships>`),
    piece('xl/styles.xml', STYLES),
    piece('xl/worksheets/sheet1.xml', feuille),
  ]);
}
