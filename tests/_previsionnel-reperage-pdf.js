// Fabrique un PDF FICTIF dont chaque morceau de texte est posé à une position CHOISIE (PR 12 : le surlignage retrouve le chiffre à sa place). Aucun vrai document : libellés « Salarié 1 », comptes inventés.
// `pages` : [[{ x, y, t, taille? }]] ; x et y en points du PDF (origine en bas à gauche, page de 595 × 842), `taille` en points (8 par défaut). `rotation` : 0, 90, 180 ou 270 (rotation de la page).
// Helvetica, WinAnsi : ni le signe moins typographique ni l'espace fine ne s'y écrivent (ces cas se testent sur le module pur).
export const PAGE = Object.freeze({ largeur: 595, hauteur: 842 });
const echappe = (t) => String(t).replace(/[\\()]/g, (c) => `\\${c}`);

export function pdfLibre(pages, { rotation = 0 } = {}) {
  const objets = [];
  const ajouter = (corps) => { objets.push(corps); return objets.length; };
  const flux = (contenu) => `<< /Length ${Buffer.byteLength(contenu, 'latin1')} >>\nstream\n${contenu}\nendstream`;
  const police = ajouter('<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>');
  const poser = (morceaux) => morceaux.map((m) => `BT /F1 ${m.taille ?? 8} Tf ${m.x} ${m.y} Td (${echappe(m.t)}) Tj ET`).join('\n') || '0 0 10 10 re f';
  const contenus = pages.map((p) => ajouter(flux(poser(p))));
  const noeud = objets.length + contenus.length + 1;
  const feuilles = contenus.map((cp) => ajouter(`<< /Type /Page /Parent ${noeud} 0 R /MediaBox [0 0 ${PAGE.largeur} ${PAGE.hauteur}] ${rotation ? `/Rotate ${rotation} ` : ''}/Contents ${cp} 0 R /Resources << /Font << /F1 ${police} 0 R >> >> >>`));
  const pagesObj = ajouter(`<< /Type /Pages /Kids [${feuilles.map((p) => `${p} 0 R`).join(' ')}] /Count ${feuilles.length} >>`);
  const racine = ajouter(`<< /Type /Catalog /Pages ${pagesObj} 0 R >>`);
  let sortie = '%PDF-1.7\n';
  const positions = [];
  objets.forEach((corps, i) => { positions.push(Buffer.byteLength(sortie, 'latin1')); sortie += `${i + 1} 0 obj\n${corps}\nendobj\n`; });
  const xref = Buffer.byteLength(sortie, 'latin1');
  sortie += `xref\n0 ${objets.length + 1}\n0000000000 65535 f \n${positions.map((p) => `${String(p).padStart(10, '0')} 00000 n \n`).join('')}`;
  sortie += `trailer\n<< /Size ${objets.length + 1} /Root ${racine} 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
  return new Uint8Array(Buffer.from(sortie, 'latin1'));
}
