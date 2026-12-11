// Fabrique un classeur Excel (.xlsx) FICTIF pour les tests du module « Prévisionnel » : aucune donnée réelle.
// Forme : un onglet de ~110 lignes de postes, 12 colonnes de mois, une colonne de comptes, ~300 formules (sommes de blocs, un contrôle qui additionne
// des cases une par une, un ratio), des formules partagées, 3 fusions, des couleurs de thème avec teinte ; un second onglet qui lit le premier.
// Noms « Salarié 1 », comptes inventés 6xxxxx et 7xxxxx, montants à partir de 100 €. Le fichier est écrit ici avec SON PROPRE écrivain de zip (indépendant du code testé).
import { deflateRawSync, inflateRawSync, crc32 } from 'node:zlib';

const MOIS_ENTETE = ['Janvier', 'FÉVRIER', 'mars', 'Avril', 'MAI', 'juin', 'Juillet', 'Août', 'SEPTEMBRE', 'Octobre', 'Novembre', 'DÉCEMBRE'];
export const NOM_ONGLET = 'Prévisionnel';
export const NOM_SYNTHESE = 'Synthèse';
const LETTRES = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ';
const COLS_MOIS = Array.from({ length: 12 }, (_, i) => LETTRES[2 + i]); // C à N
const COL_TOTAL = 'O';

const BLOCS = [
  { titre: 'PRODUITS', n: 6, compte: 700000, nom: 'Produit', nombre: true },
  { titre: 'ACHATS ET SOUS-TRAITANCE', n: 14, compte: 601000, nom: 'Achat' },
  { titre: 'SALAIRES BRUTS', n: 30, compte: 641000, nom: 'Salarié' },
  { titre: 'CHARGES SOCIALES', n: 20, compte: 645000, nom: 'Charge sociale' },
  { titre: 'FRAIS GÉNÉRAUX', n: 24, compte: 606000, nom: 'Frais' },
  { titre: 'IMPÔTS ET TAXES', n: 6, compte: 635000, nom: 'Impôt' },
  { titre: 'AMORTISSEMENTS', n: 6, compte: 681000, nom: 'Amortissement' },
];

const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
/** centimes entiers → texte décimal du XML (sans passer par un flottant) */
export const dec = (c) => { const s = c < 0 ? '-' : ''; const a = Math.abs(c); const e = Math.floor(a / 100), k = a % 100; return s + e + (k ? '.' + String(k).padStart(2, '0').replace(/0$/, '') : ''); };
export const montantDe = (k, mois) => 10000 + 1000 * k + 100 * mois; // montant fictif en centimes (à partir de 100 €)

function crc(b) { return crc32(b) >>> 0; }
/** Écrivain de zip minimal (indépendant du code testé). */
export function zipper(entrees) {
  const morceaux = []; const rep = []; let pos = 0;
  for (const [nom, contenu] of entrees) {
    const n = Buffer.from(nom, 'utf8'); const d = Buffer.from(contenu, typeof contenu === 'string' ? 'utf8' : undefined);
    const c = deflateRawSync(d); const k = crc(d);
    const l = Buffer.alloc(30); l.writeUInt32LE(0x04034b50, 0); l.writeUInt16LE(20, 4); l.writeUInt16LE(0x0800, 6); l.writeUInt16LE(8, 8); l.writeUInt16LE(0x6000, 10); l.writeUInt16LE(0x5a21, 12);
    l.writeUInt32LE(k, 14); l.writeUInt32LE(c.length, 18); l.writeUInt32LE(d.length, 22); l.writeUInt16LE(n.length, 26);
    const g = Buffer.alloc(46); g.writeUInt32LE(0x02014b50, 0); g.writeUInt16LE(20, 4); g.writeUInt16LE(20, 6); g.writeUInt16LE(0x0800, 8); g.writeUInt16LE(8, 10); g.writeUInt16LE(0x6000, 12); g.writeUInt16LE(0x5a21, 14);
    g.writeUInt32LE(k, 16); g.writeUInt32LE(c.length, 20); g.writeUInt32LE(d.length, 24); g.writeUInt16LE(n.length, 28); g.writeUInt32LE(pos, 42);
    morceaux.push(l, n, c); rep.push(Buffer.concat([g, n])); pos += 30 + n.length + c.length;
  }
  const r = Buffer.concat(rep); const f = Buffer.alloc(22); f.writeUInt32LE(0x06054b50, 0); f.writeUInt16LE(rep.length, 8); f.writeUInt16LE(rep.length, 10); f.writeUInt32LE(r.length, 12); f.writeUInt32LE(pos, 16);
  return Buffer.concat([...morceaux, r, f]);
}
/** Lecteur de zip minimal pour les tests : { nom → texte UTF-8 } et l'ordre des noms. */
export function extraire(octets) {
  const fin = octets.lastIndexOf(Buffer.from([0x50, 0x4b, 0x05, 0x06]));
  const n = octets.readUInt16LE(fin + 10); let p = octets.readUInt32LE(fin + 16);
  const sortie = new Map();
  for (let i = 0; i < n; i++) {
    const methode = octets.readUInt16LE(p + 10), cs = octets.readUInt32LE(p + 20), ln = octets.readUInt16LE(p + 28), le = octets.readUInt16LE(p + 30), lc = octets.readUInt16LE(p + 32), lo = octets.readUInt32LE(p + 42);
    const nom = octets.subarray(p + 46, p + 46 + ln).toString('utf8');
    const deb = lo + 30 + octets.readUInt16LE(lo + 26) + octets.readUInt16LE(lo + 28);
    const brut = octets.subarray(deb, deb + cs);
    sortie.set(nom, (methode === 8 ? inflateRawSync(brut) : brut).toString('utf8'));
    p += 46 + ln + le + lc;
  }
  return sortie;
}
/** Toutes les cases d'une feuille : Map réf → { s, t, v, f (texte ou null), partage (« si:ref » ou null), brut } — lecture par expression régulière, pour les tests seulement. */
export function casesDe(xml) {
  const sortie = new Map();
  const re = /<c\s([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g;
  let m;
  while ((m = re.exec(xml))) {
    const a = {}; for (const x of m[1].matchAll(/([\w:]+)="([^"]*)"/g)) a[x[1]] = x[2];
    const inner = m[2] ?? '';
    const f = /<f([^>]*?)(?:\/>|>([\s\S]*?)<\/f>)/.exec(inner);
    const v = /<v>([\s\S]*?)<\/v>/.exec(inner);
    const fa = f ? Object.fromEntries([...f[1].matchAll(/([\w:]+)="([^"]*)"/g)].map((x) => [x[1], x[2]])) : null;
    sortie.set(a.r, { s: a.s ?? null, t: a.t ?? null, v: v ? v[1] : null, f: f ? (f[2] ?? '') : null, fa, inline: /<is>/.test(inner) ? inner : null, brut: m[0] });
  }
  return sortie;
}

/**
 * @param {object} [o] options : graphique, commentaire, tableau, formuleInconnue, ligneHorsSomme (titre du bloc dont la somme oublie la dernière ligne),
 *   extras (mise en forme conditionnelle, validation, lien), deuxCandidats, sansMois, sansAnnee, sansCalcChain
 */
export function fabriquerClasseur(o = {}) {
  const sst = []; const sstIndex = new Map();
  const chaine = (t) => { if (!sstIndex.has(t)) { sstIndex.set(t, sst.length); sst.push(t); } return sstIndex.get(t); };
  const grille = new Map(); // ligne → Map(col → cellule)
  const poser = (ref, c) => { const m = /^([A-Z]+)(\d+)$/.exec(ref); const l = Number(m[2]); if (!grille.has(l)) grille.set(l, new Map()); grille.get(l).set(m[1], { ref, ...c }); };
  const repere = { colonnesMois: Object.fromEntries(COLS_MOIS.map((c, i) => [i + 1, c])), colonneComptes: 'B', colonneTotal: COL_TOTAL, rubriques: [], lignes: [] };
  const val = new Map(); // "C12" → centimes (valeurs calculées par le fabricant, sans le code testé)
  const get = (ref) => val.get(ref) ?? 0;

  // En-tête
  poser('A1', { s: 1, str: o.sansAnnee ? 'PRÉVISIONNEL' : 'PRÉVISIONNEL 2026' });
  for (const c of 'BCDEF') poser(c + '1', { s: 1 });
  poser('A2', { s: 3, str: 'Montants en euros' }); poser('B2', { s: 3 }); poser('C2', { s: 9, str: 'Prévu' });
  for (let i = 1; i < 12; i++) poser(COLS_MOIS[i] + '2', { s: 9 });
  poser('A3', { s: 2, str: 'Poste' }); poser('B3', { s: 2, str: 'N° de compte' });
  COLS_MOIS.forEach((c, i) => poser(c + '3', o.sansMois ? { s: 2, str: 'M' + (i + 1) } : (i % 3 === 0 ? { s: 2, inline: MOIS_ENTETE[i] } : { s: 2, str: MOIS_ENTETE[i] })));
  poser(COL_TOTAL + '3', { s: 2, str: 'Total' });
  repere.ligneEntete = 3;

  let r = 4; let k = 0; let si = 0;
  const titres = [];
  for (const b of BLOCS) {
    const titre = r; titres.push(titre);
    const premier = r + 1, dernier = r + b.n;
    const lignes = [];
    for (let j = 0; j < b.n; j++) {
      const lr = premier + j; k++;
      poser('A' + lr, { s: 3, str: `${b.nom} ${j + 1}` });
      poser('B' + lr, b.nombre ? { s: 3, num: String(b.compte + j) } : { s: 3, str: String(b.compte + j) });
      COLS_MOIS.forEach((c, i) => { const m = i + 1; if (m <= 3) { const x = montantDe(k, m); val.set(c + lr, x); poser(c + lr, { s: 4, num: dec(x) }); } else poser(c + lr, { s: 4 }); });
      lignes.push(lr); repere.lignes.push(lr);
    }
    // somme du bloc (formule partagée sur les 12 mois) ; option : la somme oublie la dernière ligne
    const fin = o.ligneHorsSomme === b.titre ? dernier - 1 : dernier;
    poser('A' + titre, { s: 5, str: b.titre }); poser('B' + titre, { s: 5 });
    COLS_MOIS.forEach((c, i) => {
      let t = 0; for (let lr = premier; lr <= fin; lr++) t += get(c + lr);
      val.set(c + titre, t);
      poser(c + titre, i === 0 ? { s: 6, f: `SUM(C${premier}:C${fin})`, partage: { si: si, ref: `C${titre}:N${titre}` }, num: dec(t) } : { s: 6, f: '', partage: { si }, num: dec(t) });
    });
    si++;
    // total de l'année : formule partagée vers le bas sur les lignes du bloc, normale sur le titre
    for (let lr = premier; lr <= dernier; lr++) {
      let t = 0; for (const c of COLS_MOIS) t += get(c + lr);
      val.set(COL_TOTAL + lr, t);
      poser(COL_TOTAL + lr, lr === premier ? { s: 4, f: `SUM(C${lr}:N${lr})`, partage: { si, ref: `O${premier}:O${dernier}` }, num: dec(t) } : { s: 4, f: '', partage: { si }, num: dec(t) });
    }
    si++;
    let tt = 0; for (const c of COLS_MOIS) tt += get(c + titre);
    val.set(COL_TOTAL + titre, tt); poser(COL_TOTAL + titre, { s: 6, f: `SUM(C${titre}:N${titre})`, num: dec(tt) });
    repere.rubriques.push({ ligne: titre, titre: b.titre, lignes, plageFin: fin, dernier });
    r = dernier + 2; // une ligne blanche entre deux blocs
  }
  const [tP, tA, tS, tC, tF, tI, tM] = titres;
  // Total des charges (cases additionnées une par une), résultat, ratio
  const ligneTotal = r, ligneRes = r + 1, ligneRatio = r + 2, ligneControle = r + 3, ligneEcart = r + 4;
  poser('A' + ligneTotal, { s: 5, str: 'TOTAL DES CHARGES' }); poser('B' + ligneTotal, { s: 5 });
  poser('A' + ligneRes, { s: 5, str: 'RÉSULTAT' }); poser('B' + ligneRes, { s: 5 });
  poser('A' + ligneRatio, { s: 7, str: 'Marge (ratio)' });
  poser('A' + ligneControle, { s: 8, str: 'CONTRÔLE SALAIRES' }); poser('B' + ligneControle, { s: 8 });
  poser('A' + ligneEcart, { s: 10, str: 'ÉCART DU CONTRÔLE' }); poser('B' + ligneEcart, { s: 10 });
  const lignesSal = repere.rubriques[2].lignes;
  COLS_MOIS.forEach((c, i) => {
    const tc = [tA, tS, tC, tF, tI, tM].reduce((s, t) => s + get(c + t), 0);
    val.set(c + ligneTotal, tc); poser(c + ligneTotal, { s: 6, f: [tA, tS, tC, tF, tI, tM].map((t) => c + t).join('+'), num: dec(tc) });
    const res = get(c + tP) - tc; val.set(c + ligneRes, res); poser(c + ligneRes, { s: 6, f: `${c}${tP}-${c}${ligneTotal}`, num: dec(res) });
    const prod = get(c + tP); const ratio = prod === 0 ? 0 : Math.round((res / prod) * 10000) / 10000;
    poser(c + ligneRatio, i === 0 ? { s: 7, f: `IFERROR(ROUND(C${ligneRes}/C${tP},4),0)`, partage: { si, ref: `C${ligneRatio}:N${ligneRatio}` }, num: String(ratio) } : { s: 7, f: '', partage: { si }, num: String(ratio) });
    const ctl = lignesSal.reduce((s, lr) => s + get(c + lr), 0);
    val.set(c + ligneControle, ctl); poser(c + ligneControle, { s: 8, f: lignesSal.map((lr) => c + lr).join('+'), num: dec(ctl) });
    poser(c + ligneEcart, { s: 10, f: `${c}${tS}-${c}${ligneControle}`, num: dec(get(c + tS) - ctl) });
  });
  si++;
  for (const l of [ligneTotal, ligneRes, ligneControle, ligneEcart]) {
    let t = 0; for (const c of COLS_MOIS) t += get(c + l);
    poser(COL_TOTAL + l, { s: 6, f: `SUM(C${l}:N${l})`, num: dec(t) }); val.set(COL_TOTAL + l, t);
  }
  Object.assign(repere, { ligneTotal, ligneRes, ligneRatio, ligneControle, ligneEcart, titres });
  let derniereLigne = ligneEcart;
  if (o.formuleInconnue) {
    const lr = ligneEcart + 1; derniereLigne = lr;
    poser('A' + lr, { s: 3, str: 'INDICATEUR' });
    COLS_MOIS.forEach((c) => { const a = repere.rubriques[0].lignes; const x = a.reduce((s, q) => s + (get(c + q) / 100) ** 2, 0); poser(c + lr, { s: 4, f: `SUMPRODUCT(${c}${a[0]}:${c}${a[a.length - 1]},${c}${a[0]}:${c}${a[a.length - 1]})`, num: String(Number(x.toPrecision(15))) }); });
    repere.ligneInconnue = lr;
  }
  repere.derniereLigne = derniereLigne;

  // ── XML de la feuille ──
  const cellXml = (c) => {
    const s = c.s != null ? ` s="${c.s}"` : '';
    if (c.str !== undefined) return `<c r="${c.ref}"${s} t="s"><v>${chaine(c.str)}</v></c>`;
    if (c.inline !== undefined) return `<c r="${c.ref}"${s} t="inlineStr"><is><t>${esc(c.inline)}</t></is></c>`;
    if (c.f !== undefined) {
      let f;
      if (c.partage) f = c.f === '' ? `<f t="shared" si="${c.partage.si}"/>` : `<f t="shared" ref="${c.partage.ref}" si="${c.partage.si}">${esc(c.f)}</f>`;
      else f = `<f>${esc(c.f)}</f>`;
      return `<c r="${c.ref}"${s}>${f}<v>${c.num}</v></c>`;
    }
    if (c.num !== undefined) return `<c r="${c.ref}"${s}><v>${c.num}</v></c>`;
    return `<c r="${c.ref}"${s}/>`;
  };
  const ordre = (a, b) => (a.length - b.length) || (a < b ? -1 : 1);
  const lignesXml = [...grille.keys()].sort((a, b) => a - b).map((l) => {
    const cs = [...grille.get(l).entries()].sort((a, b) => ordre(a[0], b[0])).map(([, c]) => cellXml(c)).join('');
    const ht = l === 1 ? ' ht="24" customHeight="1"' : '';
    return `<row r="${l}" spans="1:15"${ht}>${cs}</row>`;
  }).join('');
  const extras = o.extras ? `<conditionalFormatting sqref="C5:N10 C20:N30"><cfRule type="cellIs" dxfId="0" priority="1" operator="lessThan"><formula>0</formula></cfRule></conditionalFormatting><dataValidations count="1"><dataValidation type="decimal" operator="greaterThanOrEqual" allowBlank="1" showErrorMessage="1" sqref="C5:N10"><formula1>0</formula1></dataValidation></dataValidations><hyperlinks><hyperlink ref="A${tS}" location="'${NOM_SYNTHESE}'!A1" display="Synthèse"/></hyperlinks>` : '';
  const milieu = tS + 5;
  const feuille1 = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><dimension ref="A1:O${derniereLigne}"/><sheetViews><sheetView workbookViewId="0"><pane xSplit="2" ySplit="3" topLeftCell="C4" activePane="bottomRight" state="frozen"/><selection pane="bottomRight" activeCell="C4" sqref="C4"/></sheetView></sheetViews><sheetFormatPr defaultRowHeight="15"/><cols><col min="1" max="1" width="42.7109375" customWidth="1"/><col min="2" max="2" width="14" customWidth="1"/><col min="3" max="15" width="12.7109375" customWidth="1"/></cols><sheetData>${lignesXml}</sheetData><autoFilter ref="A3:O${derniereLigne}"/><mergeCells count="3"><mergeCell ref="A1:F1"/><mergeCell ref="A2:B2"/><mergeCell ref="C2:N2"/></mergeCells>${extras}<pageMargins left="0.7" right="0.7" top="0.75" bottom="0.75" header="0.3" footer="0.3"/><pageSetup paperSize="9" orientation="landscape"/><rowBreaks count="1" manualBreakCount="1"><brk id="${milieu}" max="16383" man="1"/></rowBreaks>${o.graphique ? '<drawing r:id="rId1"/>' : ''}${o.commentaire ? '<legacyDrawing r:id="rId1"/>' : ''}${o.tableau ? '<tableParts count="1"><tablePart r:id="rId1"/></tableParts>' : ''}</worksheet>`;

  // ── Second onglet : lit le premier (une valeur, une somme sur une plage du bloc des salaires) ──
  const q = `'${NOM_ONGLET}'`;
  const rowsS = [];
  const sCell = (ref, c) => c.str !== undefined ? `<c r="${ref}" t="s"><v>${chaine(c.str)}</v></c>` : `<c r="${ref}"><f>${esc(c.f)}</f><v>${c.v}</v></c>`;
  const totalAnnee = (l) => get(COL_TOTAL + l);
  const lignesS = [
    ['Total des produits', `${q}!O${tP}`, totalAnnee(tP)],
    ['Total des charges', `${q}!O${ligneTotal}`, totalAnnee(ligneTotal)],
    ['Résultat', `${q}!O${ligneRes}`, totalAnnee(ligneRes)],
    ['Salaires de janvier', `SUM(${q}!C${lignesSal[0]}:C${lignesSal[lignesSal.length - 1]})`, get('C' + tS)],
  ];
  rowsS.push(`<row r="1"><c r="A1" t="s"><v>${chaine('Synthèse')}</v></c></row>`);
  lignesS.forEach(([libelle, f, v], i) => rowsS.push(`<row r="${i + 2}">${sCell('A' + (i + 2), { str: libelle })}${sCell('B' + (i + 2), { f, v: dec(v) })}</row>`));
  if (o.deuxCandidats) {
    rowsS.push(`<row r="10">${MOIS_ENTETE.map((m, i) => sCell(LETTRES[i] + 10, { str: m })).join('')}</row>`);
  }
  const feuille2 = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><dimension ref="A1:L10"/><sheetData>${rowsS.join('')}</sheetData></worksheet>`;
  repere.synthese = { totalProduits: 'B2', totalCharges: 'B3', resultat: 'B4', salairesJanvier: 'B5' };

  // ── pièces communes ──
  const imprimable = `'${NOM_ONGLET}'!$A$1:$O$${derniereLigne}`;
  const classeur = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><bookViews><workbookView xWindow="0" yWindow="0" windowWidth="28800" windowHeight="12300"/></bookViews><sheets><sheet name="${NOM_ONGLET}" sheetId="1" r:id="rId1"/><sheet name="${NOM_SYNTHESE}" sheetId="2" r:id="rId2"/></sheets><definedNames><definedName name="_xlnm._FilterDatabase" localSheetId="0" hidden="1">'${NOM_ONGLET}'!$A$3:$O$${derniereLigne}</definedName><definedName name="_xlnm.Print_Area" localSheetId="0">${imprimable}</definedName><definedName name="_xlnm.Print_Titles" localSheetId="0">'${NOM_ONGLET}'!$3:$3</definedName></definedNames><calcPr calcId="191029"/></workbook>`;
  const types = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/><Override PartName="/xl/worksheets/sheet2.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/><Override PartName="/xl/theme/theme1.xml" ContentType="application/vnd.openxmlformats-officedocument.theme+xml"/><Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/><Override PartName="/xl/sharedStrings.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sharedStrings+xml"/>${o.sansCalcChain ? '' : '<Override PartName="/xl/calcChain.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.calcChain+xml"/>'}</Types>`;
  const relsRacine = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>`;
  const relsClasseur = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/><Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet2.xml"/><Relationship Id="rId3" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/theme" Target="theme/theme1.xml"/><Relationship Id="rId4" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/><Relationship Id="rId5" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/sharedStrings" Target="sharedStrings.xml"/>${o.sansCalcChain ? '' : '<Relationship Id="rId6" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/calcChain" Target="calcChain.xml"/>'}</Relationships>`;
  const theme = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<a:theme xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" name="Test"><a:themeElements><a:clrScheme name="Test"><a:dk1><a:sysClr val="windowText" lastClr="000000"/></a:dk1><a:lt1><a:sysClr val="window" lastClr="FFFFFF"/></a:lt1><a:dk2><a:srgbClr val="44546A"/></a:dk2><a:lt2><a:srgbClr val="E7E6E6"/></a:lt2><a:accent1><a:srgbClr val="4472C4"/></a:accent1><a:accent2><a:srgbClr val="ED7D31"/></a:accent2><a:accent3><a:srgbClr val="A5A5A5"/></a:accent3><a:accent4><a:srgbClr val="FFC000"/></a:accent4><a:accent5><a:srgbClr val="5B9BD5"/></a:accent5><a:accent6><a:srgbClr val="70AD47"/></a:accent6><a:hlink><a:srgbClr val="0563C1"/></a:hlink><a:folHlink><a:srgbClr val="954F72"/></a:folHlink></a:clrScheme></a:themeElements></a:theme>`;
  // Styles : 0 défaut ; 1 titre (gras, fond accent 1 éclairci de 80 %) ; 2 en-tête (gras, fond blanc assombri de 5 %) ; 3 libellé ; 4 montant ; 5 titre de rubrique ; 6 total ; 7 ratio (italique, souligné, gris indexé 22) ;
  // 8 contrôle (fond indexé 22) ; 9 sous-titre (fond rgb) ; 10 écart (police accent 2 assombrie de 25 %, gras)
  const styles = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><numFmts count="1"><numFmt numFmtId="164" formatCode="#,##0.00\\ &quot;€&quot;"/></numFmts><fonts count="5"><font><sz val="11"/><name val="Calibri"/></font><font><b/><sz val="11"/><name val="Calibri"/></font><font><b/><sz val="11"/><color theme="1"/><name val="Calibri"/></font><font><i/><u/><sz val="11"/><color indexed="22"/><name val="Calibri"/></font><font><b/><sz val="11"/><color theme="5" tint="-0.249977111117893"/><name val="Calibri"/></font></fonts><fills count="6"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill><fill><patternFill patternType="solid"><fgColor theme="4" tint="0.79998168889431442"/><bgColor indexed="64"/></patternFill></fill><fill><patternFill patternType="solid"><fgColor theme="0" tint="-4.9989318521683403E-2"/><bgColor indexed="64"/></patternFill></fill><fill><patternFill patternType="solid"><fgColor rgb="FFFFC000"/><bgColor indexed="64"/></patternFill></fill><fill><patternFill patternType="solid"><fgColor indexed="22"/><bgColor indexed="64"/></patternFill></fill></fills><borders count="1"><border><left/><right/><top/><bottom/><diagonal/></border></borders><cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs><cellXfs count="11"><xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/><xf numFmtId="0" fontId="1" fillId="2" borderId="0" xfId="0" applyFont="1" applyFill="1"/><xf numFmtId="0" fontId="1" fillId="3" borderId="0" xfId="0" applyFont="1" applyFill="1"/><xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/><xf numFmtId="164" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1"/><xf numFmtId="0" fontId="1" fillId="2" borderId="0" xfId="0" applyFont="1" applyFill="1"/><xf numFmtId="164" fontId="1" fillId="2" borderId="0" xfId="0" applyNumberFormat="1" applyFont="1" applyFill="1"/><xf numFmtId="0" fontId="3" fillId="0" borderId="0" xfId="0" applyFont="1"/><xf numFmtId="164" fontId="0" fillId="5" borderId="0" xfId="0" applyFill="1"/><xf numFmtId="0" fontId="0" fillId="4" borderId="0" xfId="0" applyFill="1"/><xf numFmtId="164" fontId="4" fillId="0" borderId="0" xfId="0" applyFont="1"/></cellXfs><cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles><dxfs count="1"><dxf><font><color rgb="FFFF0000"/></font></dxf></dxfs></styleSheet>`;
  const calcChain = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<calcChain xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><c r="C${tP}" i="1"/></calcChain>`;

  const entrees = [['[Content_Types].xml', types], ['_rels/.rels', relsRacine], ['docProps/app.xml', '<?xml version="1.0" encoding="UTF-8"?><Properties xmlns="http://schemas.openxmlformats.org/officeDocument/2006/extended-properties"><Application>Test</Application></Properties>'], ['xl/workbook.xml', classeur], ['xl/_rels/workbook.xml.rels', relsClasseur], ['xl/theme/theme1.xml', theme], ['xl/styles.xml', styles]];
  const sstXml = () => `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<sst xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" count="${sst.length}" uniqueCount="${sst.length}">${sst.map((t) => `<si><t>${esc(t)}</t></si>`).join('')}</sst>`;
  entrees.push(['xl/worksheets/sheet1.xml', feuille1], ['xl/worksheets/sheet2.xml', feuille2], ['xl/sharedStrings.xml', sstXml()]);
  if (!o.sansCalcChain) entrees.push(['xl/calcChain.xml', calcChain]);
  if (o.graphique) { entrees.push(['xl/worksheets/_rels/sheet1.xml.rels', '<?xml version="1.0"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/drawing" Target="../drawings/drawing1.xml"/></Relationships>'], ['xl/drawings/drawing1.xml', '<?xml version="1.0"?><xdr:wsDr xmlns:xdr="http://schemas.openxmlformats.org/drawingml/2006/spreadsheetDrawing"/>'], ['xl/charts/chart1.xml', '<?xml version="1.0"?><c:chartSpace xmlns:c="http://schemas.openxmlformats.org/drawingml/2006/chart"/>']); }
  if (o.commentaire) { entrees.push(['xl/worksheets/_rels/sheet1.xml.rels', '<?xml version="1.0"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/vmlDrawing" Target="../drawings/vmlDrawing1.vml"/></Relationships>'], ['xl/comments1.xml', '<?xml version="1.0"?><comments xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><authors><author>Test</author></authors><commentList/></comments>']); }
  if (o.tableau) { entrees.push(['xl/worksheets/_rels/sheet1.xml.rels', '<?xml version="1.0"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/table" Target="../tables/table1.xml"/></Relationships>'], ['xl/tables/table1.xml', '<?xml version="1.0"?><table xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" id="1" name="Tableau1" displayName="Tableau1" ref="A3:O10"/>']); }
  return { octets: zipper(entrees), repere, valeurs: val };
}

/** Reconstruit un classeur en changeant le texte de certaines pièces : `fn(nom, texte)` rend le nouveau texte (ou undefined pour ne rien changer). */
export function retoucher(octets, fn) {
  const pieces = extraire(octets);
  return zipper([...pieces.entries()].map(([nom, texte]) => [nom, fn(nom, texte) ?? texte]));
}
