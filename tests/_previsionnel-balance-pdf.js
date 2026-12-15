// Fabrique une balance comptable PDF FICTIVE (comptes inventés 6xxxxx et 7xxxxx, montants à partir de 100 €) pour les essais de la lecture des balances PDF (PR 11).
// Chaque cellule est posée à une position x FIXE (colonnes : compte, libellé, débit, crédit) : le lecteur place un montant dans sa colonne d'après cette position.

export const COLONNES_X = { compte: 30, libelle: 90, debit: 330, credit: 430, milieu: 380 };
const echappe = (t) => String(t).replace(/[\\()]/g, (c) => `\\${c}`);
const montantTexte = (centimes) => { const e = Math.floor(centimes / 100), c = centimes % 100; return `${String(e).replace(/\B(?=(\d{3})+(?!\d))/g, ' ')},${String(c).padStart(2, '0')}`; };
export { montantTexte };

/** Un PDF : `pages` = [[ [ [x, texte], ... ] (une rangée) ]] ; rangées posées de haut en bas, 12 points d'écart. Page vide = []. */
export function pdfPositions(pages) {
  const objets = [];
  const ajouter = (corps) => { objets.push(corps); return objets.length; };
  const flux = (contenu) => `<< /Length ${Buffer.byteLength(contenu, 'latin1')} >>\nstream\n${contenu}\nendstream`;
  const police = ajouter('<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>');
  const poser = (rangs) => rangs.map((r, i) => r.map(([x, t]) => `BT /F1 7 Tf ${x} ${810 - i * 12} Td (${echappe(t)}) Tj ET`).join('\n')).join('\n') || '0 0 10 10 re f';
  const contenus = pages.map((p) => ajouter(flux(poser(p))));
  const noeud = objets.length + contenus.length + 1;
  const feuilles = contenus.map((cp) => ajouter(`<< /Type /Page /Parent ${noeud} 0 R /MediaBox [0 0 595 842] /Contents ${cp} 0 R /Resources << /Font << /F1 ${police} 0 R >> >> >>`));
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

const TITRES = [[COLONNES_X.compte, 'Compte'], [COLONNES_X.libelle, 'Libellé'], [COLONNES_X.debit, 'Débit'], [COLONNES_X.credit, 'Crédit']];

/**
 * Les comptes de la balance fabriquée (tous les 6 et 7 d'une balance de 10 pages) : [compte, libellé, débit, crédit] en centimes. 12 comptes 6 et 7 par page sur 9 pages, plus quelques
 * comptes de tiers (401, 411, 512 : jamais gardés) ; la dernière page porte le total.
 */
export function comptesDeLaBalance() {
  const lignes = [];
  for (let n = 0; n < 60; n += 1) lignes.push([`6${String(10000 + n * 10).padStart(5, '0')}`.slice(0, 6), `Charge ${n + 1}`, (100 + n * 7) * 100 + (n % 5) * 10, n % 9 === 0 ? 5000 : 0]);
  for (let n = 0; n < 30; n += 1) lignes.push([`7${String(10000 + n * 10).padStart(5, '0')}`.slice(0, 6), `Produit ${n + 1}`, n % 11 === 0 ? 3000 : 0, (500 + n * 13) * 100 + (n % 3) * 25]);
  return lignes;
}
export const TIERS = [['401000', 'Fournisseur 1', 100000, 4500000], ['411000', 'Client 1', 9900000, 0], ['512000', 'Banque 1', 12345600, 11000000]];

/**
 * Une balance PDF de 10 pages. `options` :
 *  - lignes (défaut : comptesDeLaBalance) ; tiers (défaut : TIERS) ; periode ('du 01/01/2026 au 31/03/2026') ;
 *  - total : true (défaut) pose « TOTAL GENERAL » ; totalFaux : ajoute des centimes au total imprimé (pour le contrôle 11.3) ;
 *  - ambigus : liste de comptes dont les montants sont posés ENTRE les colonnes (le code ne sait pas les ranger : repli) ;
 *  - sansTitresPage : numéro de page (1..) sans rangée de titres.
 * Rend { octets, lignes, pages: nombre de pages }.
 */
export function balancePdf({ lignes = comptesDeLaBalance(), tiers = TIERS, periode = 'du 01/01/2026 au 31/03/2026', total = true, totalFaux = 0, ambigus = [], sansTitresPage = null, pagesNb = 10 } = {}) {
  const toutes = [...lignes, ...tiers];
  const parPage = Math.ceil(toutes.length / (pagesNb - 1 || 1));
  const pages = [];
  for (let p = 0; p < pagesNb; p += 1) {
    const rangees = [];
    if (p === 0) { rangees.push([[COLONNES_X.compte, 'Balance generale']]); rangees.push([[COLONNES_X.compte, `Periode ${periode}`]]); }
    if (p + 1 !== sansTitresPage) rangees.push(TITRES);
    for (const [compte, libelle, debit, credit] of toutes.slice(p * parPage, (p + 1) * parPage)) {
      const ambigu = ambigus.includes(compte);
      const rang = [[COLONNES_X.compte, compte], [COLONNES_X.libelle, libelle]];
      if (ambigu) { rang.push([COLONNES_X.milieu, montantTexte(debit || credit)]); if (debit && credit) rang.push([COLONNES_X.credit, montantTexte(credit)]); }
      else { if (debit) rang.push([COLONNES_X.debit, montantTexte(debit)]); if (credit) rang.push([COLONNES_X.credit, montantTexte(credit)]); }
      rangees.push(rang);
    }
    if (total && p === pagesNb - 1) {
      const d = toutes.reduce((n, l) => n + l[2], 0) + totalFaux, c = toutes.reduce((n, l) => n + l[3], 0);
      rangees.push([[COLONNES_X.compte, 'TOTAL GENERAL'], [COLONNES_X.debit, montantTexte(d)], [COLONNES_X.credit, montantTexte(c)]]);
    }
    pages.push(rangees);
  }
  return { octets: pdfPositions(pages), lignes: toutes, pages: pagesNb };
}
