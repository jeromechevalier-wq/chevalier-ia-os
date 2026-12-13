// Une feuille de calcul (xl/worksheets/sheetN.xml) lue au niveau du TEXTE : on garde le texte d'origine de chaque ligne et de chaque case,
// et on ne réécrit que ce qui change. Tout le reste du fichier XML (colonnes, fusions, impressions, styles) reste identique, caractère pour caractère.
import { lireBalise, lireAttributs, decoderEntites, encoderTexte } from './xml.js';
import { numVersCol, lireRef, texteVersUnites, unitesVersTexte } from './formules.js';
import { ErreurPrevisionnel } from './erreurs.js';

const mal = () => new ErreurPrevisionnel('feuille_illisible', 'Une page du classeur est illisible : je ne l\'ouvre pas.');

function lireCellule(brut, ouvrante, fermanteIdx) {
  const attrs = lireAttributs(ouvrante.attrs);
  const ref = attrs.r;
  const p = ref ? lireRef(ref) : null;
  if (!p) throw mal();
  const interne = ouvrante.auto ? '' : brut.slice(ouvrante.fin - ouvrante.debut, fermanteIdx);
  let f = null;
  let v = null;
  let is = null;
  const mf = /<f(\s[^>]*?)?(?:\/>|>([\s\S]*?)<\/f>)/.exec(interne);
  if (mf) {
    const a = lireAttributs(mf[1] ?? '');
    f = { type: a.t ?? null, ref: a.ref ?? null, si: a.si ?? null, texte: mf[2] !== undefined ? decoderEntites(mf[2]) : '', attrs: mf[1] ?? '' };
  }
  const mv = /<v>([\s\S]*?)<\/v>/.exec(interne);
  if (mv) v = decoderEntites(mv[1]);
  else if (/<v\/>/.test(interne)) v = '';
  const mi = /<is>([\s\S]*?)<\/is>/.exec(interne);
  if (mi) is = mi[1];
  return { ref, col: p.col, ligne: p.ligne, attrs, s: attrs.s ?? null, t: attrs.t ?? null, f, v, is, brut, modifie: false };
}

export function serialiserCellule(c) {
  if (!c.modifie) return c.brut;
  const attrs = Object.entries(c.attrs).map(([k, v]) => ` ${k}="${v}"`).join('');
  let interne = '';
  if (c.f) {
    const attrsF = c.f.attrs ?? '';
    interne += c.f.texte === '' && c.f.type === 'shared' ? `<f${attrsF}/>` : `<f${attrsF}>${encoderTexte(c.f.texte)}</f>`;
  }
  if (c.v != null) interne += `<v>${encoderTexte(c.v)}</v>`;
  if (c.is != null) interne += `<is>${c.is}</is>`;
  return interne === '' ? `<c${attrs}/>` : `<c${attrs}>${interne}</c>`;
}

export function serialiserLigne(l) {
  if (!l.modifie && !l.cellules.some((c) => c.modifie)) return l.brut;
  const ouvrant = `<row${Object.entries(l.attrs).map(([k, v]) => ` ${k}="${v}"`).join('')}`;
  if (!l.cellules.length) return ouvrant + '/>';
  return `${ouvrant}>${l.cellules.map(serialiserCellule).join('')}</row>`;
}

/** Ouvre le texte d'une feuille. */
export function ouvrirFeuille(xml) {
  const iDebut = xml.indexOf('<sheetData');
  if (iDebut === -1) throw mal();
  const bd = lireBalise(xml, iDebut);
  if (!bd || bd.nom !== 'sheetData') throw mal();
  const entete = xml.slice(0, bd.fin);
  let pied;
  const lignes = [];
  let corpsFin;
  if (bd.auto) { corpsFin = bd.fin; pied = xml.slice(bd.fin); } else {
    corpsFin = xml.indexOf('</sheetData>', bd.fin);
    if (corpsFin === -1) throw mal();
    pied = xml.slice(corpsFin);
    let i = bd.fin;
    while (i < corpsFin) {
      const lt = xml.indexOf('<', i);
      if (lt === -1 || lt >= corpsFin) break;
      const br = lireBalise(xml, lt);
      if (!br || br.nom !== 'row') throw mal();
      const attrs = lireAttributs(br.attrs);
      const num = Number(attrs.r);
      if (!Number.isInteger(num)) throw mal();
      let finLigne = br.fin;
      const cellules = [];
      if (!br.auto) {
        let j = br.fin;
        for (;;) {
          const lt2 = xml.indexOf('<', j);
          if (lt2 === -1) throw mal();
          const b2 = lireBalise(xml, lt2);
          if (!b2) throw mal();
          if (b2.fermante && b2.nom === 'row') { finLigne = b2.fin; break; }
          if (b2.nom !== 'c') { // extLst ou autre élément inattendu dans une ligne : on le saute tel quel
            if (b2.auto) { j = b2.fin; continue; }
            const ferm = xml.indexOf(`</${b2.nom}>`, b2.fin);
            if (ferm === -1) throw mal();
            j = ferm + b2.nom.length + 3; continue;
          }
          let finCell = b2.fin;
          let idxFerm = 0;
          if (!b2.auto) { const ferm = xml.indexOf('</c>', b2.fin); if (ferm === -1) throw mal(); idxFerm = ferm - b2.fin; finCell = ferm + 4; }
          const brut = xml.slice(lt2, finCell);
          cellules.push(lireCellule(brut, b2, b2.auto ? 0 : idxFerm + (b2.fin - b2.debut)));
          j = finCell;
        }
      }
      lignes.push({ num, attrs, cellules, brut: xml.slice(lt, finLigne), modifie: false });
      i = finLigne;
    }
  }
  const parLigne = new Map(lignes.map((l) => [l.num, l]));
  return { entete, pied, lignes, parLigne, original: xml };
}

export function serialiserFeuille(f) {
  return f.entete + f.lignes.map(serialiserLigne).join('') + f.pied;
}

export const cellule = (f, col, ligne) => f.parLigne.get(ligne)?.cellules.find((c) => c.col === col) ?? null;
export function bornes(f) {
  let maxCol = 1, maxLigne = 1;
  for (const l of f.lignes) { if (l.cellules.length) maxLigne = Math.max(maxLigne, l.num); for (const c of l.cellules) maxCol = Math.max(maxCol, c.col); }
  return { maxCol, maxLigne };
}

/** Pose (ou vide) un montant en centimes entiers dans une case ; crée la case si elle manque, avec le style donné. */
export function poserMontant(f, col, ligne, centimes, styleSiNouvelle) {
  const l = f.parLigne.get(ligne);
  if (!l) throw new ErreurPrevisionnel('ligne_introuvable', `La ligne ${ligne} n'existe pas dans le classeur.`);
  let c = l.cellules.find((x) => x.col === col);
  if (!c) {
    c = { ref: numVersCol(col) + ligne, col, ligne, attrs: { r: numVersCol(col) + ligne }, s: null, t: null, f: null, v: null, is: null, brut: '', modifie: true };
    if (styleSiNouvelle != null) { c.attrs.s = styleSiNouvelle; c.s = styleSiNouvelle; }
    const k = l.cellules.findIndex((x) => x.col > col);
    if (k === -1) l.cellules.push(c); else l.cellules.splice(k, 0, c);
  }
  if (c.f) throw new ErreurPrevisionnel('case_calculee', `La case ${c.ref} contient une formule : je ne l'écrase jamais.`);
  delete c.attrs.t; c.t = null;
  c.is = null;
  c.v = centimes == null ? null : unitesVersTexte(centimes);
  c.modifie = true;
}

/** Remplace le résultat gardé d'une case à formule (la formule elle-même ne change pas). `valeur` : nombre en centimes, texte, booléen ou ErreurValeur. */
export function poserCache(c, valeur) {
  if (valeur == null) { c.v = null; delete c.attrs.t; c.t = null; }
  else if (typeof valeur === 'number') { c.v = unitesVersTexte(valeur); delete c.attrs.t; c.t = null; }
  else if (typeof valeur === 'string') { c.v = valeur; c.attrs.t = 'str'; c.t = 'str'; }
  else if (typeof valeur === 'boolean') { c.v = valeur ? '1' : '0'; c.attrs.t = 'b'; c.t = 'b'; }
  else { c.v = String(valeur); c.attrs.t = 'e'; c.t = 'e'; }
  c.modifie = true;
}

/** Déplie les formules partagées (t="shared") en formules ordinaires, pour pouvoir les décaler une par une. */
export function deplierPartagees(f, deplacer) {
  const maitres = new Map();
  for (const l of f.lignes) for (const c of l.cellules) if (c.f && c.f.type === 'shared' && c.f.texte !== '') maitres.set(c.f.si, c);
  let nombre = 0;
  for (const l of f.lignes) for (const c of l.cellules) {
    if (!c.f || c.f.type !== 'shared') continue;
    const m = maitres.get(c.f.si);
    if (!m) throw new ErreurPrevisionnel('formule_partagee_illisible', 'Une formule partagée du classeur n\'a pas de formule d\'origine : je ne la décale pas.');
    const texte = c === m ? c.f.texte : deplacer(m.f.texte, c.ligne - m.ligne, c.col - m.col);
    c.f = { type: null, ref: null, si: null, texte, attrs: '' };
    c.modifie = true;
    nombre++;
  }
  return nombre;
}

