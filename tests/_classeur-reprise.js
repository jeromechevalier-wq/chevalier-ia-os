// Fabrique des classeurs .xlsx INVENTÉS pour essayer la reprise du classeur (Trésorerie, PR 10). Jamais le vrai classeur du client : le dépôt est public. Données inventées seulement
// (« Société A », 100 €…). Un classeur = des onglets ; un onglet = des lignes ; une case = un texte, un nombre, ou null (vide). Les textes sont écrits en ligne (« inlineStr »), les nombres tels quels.
import { ecrireZip } from '../functions/src/previsionnel/zip-classeur.js';
import { numVersCol } from '../functions/src/previsionnel/formules.js';

const echapper = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
/** Numéro de série Excel d'une date « AAAA-MM-JJ » (système 1900). */
export const serie = (iso) => Math.round((Date.UTC(Number(iso.slice(0, 4)), Number(iso.slice(5, 7)) - 1, Number(iso.slice(8, 10))) - Date.UTC(1899, 11, 30)) / 86_400_000);

function feuilleXml(lignes, fusions) {
  const rows = lignes.map((cases, i) => {
    const cells = cases.map((v, j) => {
      if (v === null || v === undefined) return '';
      const ref = `${numVersCol(j + 1)}${i + 1}`;
      if (typeof v === 'number') return `<c r="${ref}"><v>${v}</v></c>`;
      return `<c r="${ref}" t="inlineStr"><is><t>${echapper(v)}</t></is></c>`;
    }).join('');
    return `<row r="${i + 1}">${cells}</row>`;
  }).join('');
  const f = fusions.length ? `<mergeCells count="${fusions.length}">${fusions.map((r) => `<mergeCell ref="${r}"/>`).join('')}</mergeCells>` : '';
  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetData>${rows}</sheetData>${f}</worksheet>`;
}

/** @param {{ nom: string, lignes: Array<Array<string|number|null>>, fusions?: string[] }[]} onglets */
export function fabriquerClasseurEssai(onglets, { date1904 = false } = {}) {
  const parts = [
    { nom: '[Content_Types].xml', octets: Buffer.from(`<?xml version="1.0" encoding="UTF-8"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>${onglets.map((_, i) => `<Override PartName="/xl/worksheets/sheet${i + 1}.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>`).join('')}</Types>`) },
    { nom: '_rels/.rels', octets: Buffer.from('<?xml version="1.0" encoding="UTF-8"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>') },
    { nom: 'xl/workbook.xml', octets: Buffer.from(`<?xml version="1.0" encoding="UTF-8"?><workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">${date1904 ? '<workbookPr date1904="1"/>' : ''}<sheets>${onglets.map((o, i) => `<sheet name="${echapper(o.nom)}" sheetId="${i + 1}" r:id="rId${i + 1}"/>`).join('')}</sheets></workbook>`) },
    { nom: 'xl/_rels/workbook.xml.rels', octets: Buffer.from(`<?xml version="1.0" encoding="UTF-8"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${onglets.map((_, i) => `<Relationship Id="rId${i + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet${i + 1}.xml"/>`).join('')}</Relationships>`) },
    ...onglets.map((o, i) => ({ nom: `xl/worksheets/sheet${i + 1}.xml`, octets: Buffer.from(feuilleXml(o.lignes, o.fusions ?? [])) })),
  ];
  return ecrireZip(parts);
}

/** Le plan de lecture d'essai (la mise en page du classeur INVENTÉ de ces essais : onglets « <Mois> <année> », tableau A à H, liste de droite J à N). */
export const PLAN_ESSAI = () => ({
  version: 1,
  annee_debut: 2026,
  onglets: [{ motif: '^([A-Za-zéûè]+) (\\d{4})$', groupe_mois: 1, groupe_annee: 2 }],
  zones: [
    { nom: 'tableau', premiere_ligne: 5, colonnes: { societe: 'A', numero: 'B', date_piece: 'C', montant: 'D', echeance: 'E', etat: 'F', regle_le: 'G', moyen: 'H' } },
    { nom: 'liste de droite', premiere_ligne: 5, sens_par_defaut: 'fournisseur', colonnes: { societe: 'J', numero: 'K', date_piece: 'L', montant: 'M', echeance: 'N' } },
  ],
  signes: { fournisseur: 'negatif', client: 'positif' },
  etats: { payes: ['PAYE', 'PAYÉ'], delegation: ['DELEGATION'], a_payer: ['A PAYER'] },
  moyens: { virement: ['VIR'], prelevement: ['PREL'], cb: ['CB'], cheque: ['CHQ'], traite: ['TRAITE'] },
  sens_societes: { 'Société A': 'fournisseur', 'Société B': 'fournisseur', 'Société C': 'client', 'Société E': 'fournisseur', 'Société F': 'fournisseur', 'Société G': 'fournisseur', 'Société H': 'fournisseur' },
  alias_societes: { 'Soc. B': 'Société B' },
});

/** Quatre lignes d'en-tête (rien à lire), puis les lignes données (ligne 5 et suivantes). */
export const entete = () => [['Trésorerie'], [], ['FOURN.', 'N°', 'DATE', 'MONTANT', 'ÉCHÉANCE', 'ÉTAT', 'RÉGLÉ LE', 'PAR'], []];
