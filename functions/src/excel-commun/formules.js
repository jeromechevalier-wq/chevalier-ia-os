// Formules d'un classeur : découpage en jetons (sans perte), décalage des références, petit moteur de calcul.
// Règle : on ne touche JAMAIS au texte d'une formule avec une expression régulière appliquée au texte entier ; on découpe en jetons
// (chaînes, noms de feuilles, $A$1, plages, 3:7, autre feuille) et on ne modifie que les jetons de référence.
// Valeurs du moteur : un nombre est exprimé en CENTIMES (100,00 € = 10000) ; un texte ; un booléen ; null (case vide) ; ou une ErreurValeur (#DIV/0!…).
// Les produits et les quotients gardent cette échelle : (a × b) / 100 et (a × 100) / b, donc un ratio de 0,35 vaut 35 et se réécrit 0.35.

export const LONGUEUR_MAX_FORMULE = 8192; // la limite d'Excel : au-delà, la formule n'est pas lue (ni découpée)
export class ErreurNonGeree extends Error { constructor(raison) { super(raison); this.name = 'ErreurNonGeree'; this.raison = raison; } }
export class ErreurValeur { constructor(code) { this.code = code; } toString() { return this.code; } }

// ───────────── colonnes ─────────────
export function colVersNum(lettres) { let n = 0; for (const c of lettres.toUpperCase()) n = n * 26 + (c.charCodeAt(0) - 64); return n; }
export function numVersCol(n) { let s = ''; while (n > 0) { const r = (n - 1) % 26; s = String.fromCharCode(65 + r) + s; n = Math.floor((n - 1) / 26); } return s; }
export function lireRef(ref) { const m = /^\$?([A-Za-z]{1,3})\$?(\d+)$/.exec(ref); return m ? { col: colVersNum(m[1]), ligne: Number(m[2]) } : null; }

// ───────────── jetons ─────────────
const RE_PREFIXE = /(?:'(?:[^']|'')+'|[\p{L}\p{N}_.]+)!/uy;
const FIN_REF = '(?![\\p{L}\\p{N}_(.])';
const RE_PLAGE = new RegExp(`\\$?[A-Za-z]{1,3}\\$?\\d+(?::\\$?[A-Za-z]{1,3}\\$?\\d+)?${FIN_REF}`, 'uy');
const RE_COLONNES = new RegExp(`\\$?[A-Za-z]{1,3}:\\$?[A-Za-z]{1,3}${FIN_REF}`, 'uy');
const RE_LIGNES = new RegExp(`\\$?\\d+:\\$?\\d+${FIN_REF}`, 'uy');
const RE_ERREUR = /#(?:DIV\/0!|REF!|N\/A|NAME\?|VALUE!|NUM!|NULL!)/y;
const RE_NOMBRE = /(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?/y;
const RE_IDENT = /[\p{L}_\\][\p{L}\p{N}_.]*/uy;
const RE_ESPACE = /\s+/y;

function essayer(re, texte, i) { re.lastIndex = i; return re.exec(texte); }
function partieCellule(s) { const m = /^(\$?)([A-Za-z]{1,3})(\$?)(\d+)$/.exec(s); return { ac: !!m[1], c: colVersNum(m[2]), al: !!m[3], l: Number(m[4]) }; }
function partieColonne(s) { const m = /^(\$?)([A-Za-z]{1,3})$/.exec(s); return { ac: !!m[1], c: colVersNum(m[2]) }; }
function partieLigne(s) { const m = /^(\$?)(\d+)$/.exec(s); return { al: !!m[1], l: Number(m[2]) }; }
export const nomFeuilleDe = (prefixe) => {
  if (!prefixe) return null;
  const brut = prefixe.slice(0, -1);
  return brut.startsWith('\'') ? brut.slice(1, -1).replace(/''/g, '\'') : brut;
};

export function tokeniser(texte) {
  if (String(texte).length > LONGUEUR_MAX_FORMULE) throw new ErreurNonGeree('formule trop longue, non gérée');
  const jetons = [];
  let i = 0;
  const n = texte.length;
  while (i < n) {
    let m;
    if ((m = essayer(RE_ESPACE, texte, i))) { jetons.push({ k: 'espace', t: m[0] }); i += m[0].length; continue; }
    if (texte[i] === '"') {
      let j = i + 1;
      for (;;) {
        if (j >= n) { j = n; break; }
        if (texte[j] === '"') { if (texte[j + 1] === '"') { j += 2; continue; } j++; break; }
        j++;
      }
      const t = texte.slice(i, j);
      jetons.push({ k: 'chaine', t, v: t.slice(1, t.endsWith('"') && t.length > 1 ? -1 : undefined).replace(/""/g, '"') });
      i = j; continue;
    }
    if ((m = essayer(RE_ERREUR, texte, i))) { jetons.push({ k: 'erreur', t: m[0] }); i += m[0].length; continue; }
    // Référence (avec ou sans nom de feuille).
    const pre = essayer(RE_PREFIXE, texte, i);
    const j = pre ? i + pre[0].length : i;
    let ref = null;
    if ((m = essayer(RE_PLAGE, texte, j))) {
      const [x, y] = m[0].split(':');
      ref = { genre: y ? 'plage' : 'cellule', a: partieCellule(x), b: y ? partieCellule(y) : null };
    } else if ((m = essayer(RE_COLONNES, texte, j))) {
      const [x, y] = m[0].split(':');
      ref = { genre: 'colonnes', a: partieColonne(x), b: partieColonne(y) };
    } else if ((m = essayer(RE_LIGNES, texte, j))) {
      const [x, y] = m[0].split(':');
      ref = { genre: 'lignes', a: partieLigne(x), b: partieLigne(y) };
    }
    if (ref) {
      const t = texte.slice(i, j + m[0].length);
      jetons.push({ k: 'ref', t, pre: pre ? pre[0] : '', feuille: pre ? nomFeuilleDe(pre[0]) : null, ...ref });
      i += t.length; continue;
    }
    if (pre) { // « Feuille!NomDéfini » ou texte inattendu après le nom de feuille
      const id = essayer(RE_IDENT, texte, j);
      const t = id ? texte.slice(i, j + id[0].length) : pre[0];
      jetons.push({ k: 'nom', t }); i += t.length; continue;
    }
    if ((m = essayer(RE_NOMBRE, texte, i))) { jetons.push({ k: 'nombre', t: m[0], v: Number(m[0]) }); i += m[0].length; continue; }
    if ((m = essayer(RE_IDENT, texte, i))) {
      const mot = m[0];
      const suite = texte[i + mot.length];
      if (suite === '(') jetons.push({ k: 'fonction', t: mot, nom: mot.toUpperCase().replace(/^_XLFN\./, '') });
      else if (/^(TRUE|FALSE)$/i.test(mot)) jetons.push({ k: 'bool', t: mot, v: mot.toUpperCase() === 'TRUE' });
      else jetons.push({ k: 'nom', t: mot });
      i += mot.length; continue;
    }
    const deux = texte.slice(i, i + 2);
    if (deux === '<=' || deux === '>=' || deux === '<>') { jetons.push({ k: 'op', t: deux }); i += 2; continue; }
    const c = texte[i];
    if ('+-*/^&=<>%'.includes(c)) { jetons.push({ k: 'op', t: c }); i++; continue; }
    if (c === '(') { jetons.push({ k: 'parO', t: c }); i++; continue; }
    if (c === ')') { jetons.push({ k: 'parF', t: c }); i++; continue; }
    if (c === ',' || c === ';') { jetons.push({ k: 'sep', t: c }); i++; continue; }
    jetons.push({ k: 'autre', t: c }); i++;
  }
  return jetons;
}

const partieTexte = (p, genre) => {
  if (genre === 'lignes') return (p.al ? '$' : '') + p.l;
  if (genre === 'colonnes') return (p.ac ? '$' : '') + numVersCol(p.c);
  return (p.ac ? '$' : '') + numVersCol(p.c) + (p.al ? '$' : '') + p.l;
};
export const texteRef = (j) => j.pre + partieTexte(j.a, j.genre) + (j.b ? ':' + partieTexte(j.b, j.genre) : '');
export const assembler = (jetons) => jetons.map((j) => (j.k === 'ref' ? texteRef(j) : j.t)).join('');

const memeNom = (a, b) => a != null && b != null && a.toLowerCase() === b.toLowerCase();

/** Applique `fn(jeton)` (qui modifie le jeton sur place) à chaque référence ; rend le nouveau texte. */
export function transformerRefs(formule, fn) {
  const jetons = tokeniser(formule);
  for (const j of jetons) if (j.k === 'ref') { j.a = { ...j.a }; if (j.b) j.b = { ...j.b }; fn(j); }
  return assembler(jetons);
}

/**
 * Insertion de `n` lignes à la ligne `p` (les lignes ≥ p descendent de n) : décale les références qui visent la feuille `nomFeuille`.
 * `surFeuille` : vrai si la formule est écrite sur cette feuille (les références sans nom de feuille la visent).
 * Une plage 5:9 dont la fin descend (9 ≥ p) alors que le début reste (5 < p) s'agrandit : c'est ce qui rend les sommes « englobantes ».
 */
export function decalerLignes(formule, { nomFeuille, surFeuille, p, n }) {
  return transformerRefs(formule, (j) => {
    const vise = j.feuille == null ? surFeuille : memeNom(j.feuille, nomFeuille);
    if (!vise || j.genre === 'colonnes') return;
    if (j.a.l >= p) j.a.l += n;
    if (j.b && j.b.l >= p) j.b.l += n;
  });
}

/** Formule partagée : recopie de la formule maîtresse `dl` lignes plus bas et `dc` colonnes plus à droite (seules les parties sans $ bougent). */
export function deplacerRelatives(formule, dl, dc) {
  return transformerRefs(formule, (j) => {
    for (const p of [j.a, j.b]) {
      if (!p) continue;
      if (p.c !== undefined && !p.ac) p.c += dc;
      if (p.l !== undefined && !p.al) p.l += dl;
    }
  });
}

/** Références d'une formule : [{ feuille (null = la feuille de la formule), c1, l1, c2, l2 }] ; c/l null quand la plage est ouverte (A:C, 3:7). */
export function referencesDe(formule) {
  const sortie = [];
  let jetons;
  try { jetons = tokeniser(formule); } catch (e) { if (e instanceof ErreurNonGeree) return sortie; throw e; }
  for (const j of jetons) {
    if (j.k !== 'ref') continue;
    const a = j.a, b = j.b ?? j.a;
    const c1 = a.c ?? null, c2 = b.c ?? null, l1 = a.l ?? null, l2 = b.l ?? null;
    sortie.push({ feuille: j.feuille, c1: c1 == null ? null : Math.min(c1, c2), c2: c1 == null ? null : Math.max(c1, c2), l1: l1 == null ? null : Math.min(l1, l2), l2: l1 == null ? null : Math.max(l1, l2) });
  }
  return sortie;
}

// ───────────── analyse ─────────────
const FONCTIONS = new Set(['SUM', 'ROUND', 'IF', 'ABS', 'MIN', 'MAX', 'IFERROR']);
export const FONCTIONS_GEREES = FONCTIONS;
// Limites FIXES de profondeur (et non « jusqu'à ce que la pile déborde ») : la profondeur que la pile supporte change d'une machine à l'autre,
// et d'un appel à l'autre selon l'état du compilateur de Node. Sans elles, la même formule était parfois lue, parfois « trop profonde ».
// Excel refuse plus de 64 niveaux d'imbrication ; nos limites sont très au-delà de tout classeur réel et très en deçà de ce que la pile supporte.
export const PROFONDEUR_MAX_IMBRICATION = 400; // niveaux d'analyse imbriqués : une parenthèse en compte 2, un signe « - » ou une fonction 1 à 2 ; assez large pour les 64 niveaux d'Excel, quelle que soit leur combinaison
export const PROFONDEUR_MAX_ARBRE = 1500; // hauteur de l'arbre à calculer (une longue chaîne 1+1+1… est une hauteur, pas une imbrication) ; l'ancien code calculait seul 2000 termes
const MSG_PROFONDE = 'formule trop profonde, non gérée';

export function analyser(texte) {
  const jetons = tokeniser(texte).filter((j) => j.k !== 'espace');
  let pos = 0;
  const voir = () => jetons[pos];
  const prendre = () => jetons[pos++];
  let niveau = 0; // imbrication en cours
  const hauteurs = new WeakMap(); // hauteur de chaque nœud (une feuille vaut 1)
  const h = (n) => hauteurs.get(n) ?? 1;
  const noeud = (n, ...enfants) => { const x = 1 + Math.max(0, ...enfants.map(h)); if (x > PROFONDEUR_MAX_ARBRE) throw new ErreurNonGeree(MSG_PROFONDE); hauteurs.set(n, x); return n; };
  const descendre = (f) => { if (++niveau > PROFONDEUR_MAX_IMBRICATION) throw new ErreurNonGeree(MSG_PROFONDE); try { return f(); } finally { niveau--; } };
  const attendre = (k) => { const j = prendre(); if (!j || j.k !== k) throw new ErreurNonGeree('formule illisible'); return j; };

  function expr() { return descendre(exprSimple); }
  function exprSimple() {
    let g = ajout();
    for (;;) {
      const j = voir();
      if (j && j.k === 'op' && ['=', '<>', '<', '>', '<=', '>='].includes(j.t)) { prendre(); const b = ajout(); g = noeud({ t: 'bin', op: j.t, a: g, b }, g, b); } else return g;
    }
  }
  function ajout() {
    let g = produit();
    for (;;) {
      const j = voir();
      if (j && j.k === 'op' && (j.t === '+' || j.t === '-')) { prendre(); const b = produit(); g = noeud({ t: 'bin', op: j.t, a: g, b }, g, b); } else return g;
    }
  }
  function produit() {
    let g = unaire();
    for (;;) {
      const j = voir();
      if (j && j.k === 'op' && (j.t === '*' || j.t === '/')) { prendre(); const b = unaire(); g = noeud({ t: 'bin', op: j.t, a: g, b }, g, b); } else return g;
    }
  }
  function unaire() { return descendre(unaireSimple); }
  function unaireSimple() {
    const j = voir();
    if (j && j.k === 'op' && j.t === '-') { prendre(); const a = unaire(); return noeud({ t: 'neg', a }, a); }
    if (j && j.k === 'op' && j.t === '+') { prendre(); return unaire(); }
    return primaire();
  }
  function primaire() {
    const j = prendre();
    if (!j) throw new ErreurNonGeree('formule incomplète');
    switch (j.k) {
      case 'nombre': return { t: 'nombre', v: j.v * 100 };
      case 'chaine': return { t: 'texte', v: j.v };
      case 'bool': return { t: 'bool', v: j.v };
      case 'erreur': return { t: 'erreur', v: j.t };
      case 'ref': return { t: 'ref', feuille: j.feuille, genre: j.genre, a: j.a, b: j.b };
      case 'parO': { const e = expr(); attendre('parF'); return e; }
      case 'fonction': {
        if (!FONCTIONS.has(j.nom)) throw new ErreurNonGeree(`fonction ${j.nom} non gérée`);
        attendre('parO');
        const args = [];
        if (voir() && voir().k !== 'parF') {
          for (;;) {
            const s = voir();
            if (!s || s.k === 'sep' || s.k === 'parF') throw new ErreurNonGeree('argument vide non géré');
            args.push(expr());
            if (voir() && voir().k === 'sep') { prendre(); continue; }
            break;
          }
        }
        attendre('parF');
        return noeud({ t: 'fn', nom: j.nom, args }, ...args);
      }
      case 'op': throw new ErreurNonGeree(`opérateur ${j.t} non géré`);
      case 'nom': throw new ErreurNonGeree(`nom défini « ${j.t} » non géré`);
      default: throw new ErreurNonGeree('formule non gérée');
    }
  }
  const ast = expr();
  if (pos < jetons.length) {
    const j = jetons[pos];
    throw new ErreurNonGeree(j.k === 'op' ? `opérateur ${j.t} non géré` : 'formule non gérée');
  }
  return ast;
}

// ───────────── calcul ─────────────
const arrondiBruit = (x) => (Number.isFinite(x) ? Number(x.toPrecision(14)) : x);
const arrondiCalcul = (x) => (Number.isFinite(x) ? Number(x.toPrecision(14)) : new ErreurValeur('#NUM!'));
const estErreur = (v) => v instanceof ErreurValeur;

function enNombre(v) {
  if (v == null) return 0;
  if (typeof v === 'number') return v;
  if (typeof v === 'boolean') return v ? 100 : 0;
  if (estErreur(v)) return v;
  if (typeof v === 'string') {
    if (v.trim() === '') return new ErreurValeur('#VALUE!');
    const x = Number(v.replace(',', '.'));
    return Number.isFinite(x) ? arrondiBruit(x * 100) : new ErreurValeur('#VALUE!');
  }
  return new ErreurValeur('#VALUE!');
}
const vrai = (v) => (typeof v === 'boolean' ? v : typeof v === 'number' ? v !== 0 : typeof v === 'string' ? v.toUpperCase() === 'TRUE' : false);

/**
 * ctx : { feuille (nom de la feuille de la formule), lire(feuille, col, ligne) → valeur, bornes(feuille) → { maxCol, maxLigne } }
 * Lève ErreurNonGeree pour ce qu'on ne sait pas calculer (le calcul de la case est alors abandonné : on garde sa valeur d'avant).
 */
export function evaluer(ast, ctx) {
  function plage(noeud) {
    const feuille = noeud.feuille ?? ctx.feuille;
    const b = noeud.b ?? noeud.a;
    const { maxCol, maxLigne } = ctx.bornes(feuille);
    let c1 = noeud.a.c ?? 1, c2 = b.c ?? maxCol, l1 = noeud.a.l ?? 1, l2 = b.l ?? maxLigne;
    if (noeud.genre === 'lignes') { c1 = 1; c2 = maxCol; }
    if (noeud.genre === 'colonnes') { l1 = 1; l2 = maxLigne; }
    [c1, c2] = [Math.min(c1, c2), Math.max(c1, c2)]; [l1, l2] = [Math.min(l1, l2), Math.max(l1, l2)];
    // Toute plage est bornée à la zone réellement utilisée de la feuille : ce qui est au-delà est vide (et ne coûte rien).
    const valeurs = [];
    for (let l = l1; l <= Math.min(l2, maxLigne); l++) {
      for (let c = c1; c <= Math.min(c2, maxCol); c++) valeurs.push(ctx.lire(feuille, c, l));
    }
    return valeurs;
  }
  const estPlage = (n) => n.t === 'ref' && n.genre !== 'cellule';
  function scalaire(n) {
    if (n.t === 'ref') {
      if (n.genre !== 'cellule') throw new ErreurNonGeree('plage utilisée comme valeur seule non gérée');
      return ctx.lire(n.feuille ?? ctx.feuille, n.a.c, n.a.l);
    }
    return ev(n);
  }
  function nombres(args) { // pour SUM, MIN, MAX : plages = nombres seulement ; valeurs directes = converties
    const sortie = [];
    for (const a of args) {
      if (estPlage(a)) { for (const v of plage(a)) { if (estErreur(v)) return v; if (typeof v === 'number') sortie.push(v); } continue; }
      const v = scalaire(a);
      if (a.t === 'ref') { if (estErreur(v)) return v; if (typeof v === 'number') sortie.push(v); continue; }
      const x = enNombre(v); if (estErreur(x)) return x; sortie.push(x);
    }
    return sortie;
  }
  function ev(n) {
    switch (n.t) {
      case 'nombre': case 'texte': case 'bool': return n.v;
      case 'erreur': return new ErreurValeur(n.v);
      case 'ref': return scalaire(n);
      case 'neg': { const x = enNombre(scalaire(n.a)); return estErreur(x) ? x : -x; }
      case 'bin': {
        const va = scalaire(n.a), vb = scalaire(n.b);
        if (['=', '<>', '<', '>', '<=', '>='].includes(n.op)) {
          if (estErreur(va)) return va; if (estErreur(vb)) return vb;
          const x = va == null ? (typeof vb === 'string' ? '' : 0) : va, y = vb == null ? (typeof va === 'string' ? '' : 0) : vb;
          const cmp = typeof x === 'string' && typeof y === 'string' ? x.toLowerCase().localeCompare(y.toLowerCase()) : (typeof x === typeof y ? (x < y ? -1 : x > y ? 1 : 0) : (typeof x === 'string' ? 1 : -1));
          return { '=': cmp === 0, '<>': cmp !== 0, '<': cmp < 0, '>': cmp > 0, '<=': cmp <= 0, '>=': cmp >= 0 }[n.op];
        }
        const x = enNombre(va), y = enNombre(vb);
        if (estErreur(x)) return x; if (estErreur(y)) return y;
        if (n.op === '+') return arrondiCalcul(x + y);
        if (n.op === '-') return arrondiCalcul(x - y);
        if (n.op === '*') return arrondiCalcul((x * y) / 100);
        if (y === 0) return new ErreurValeur('#DIV/0!');
        return arrondiCalcul((x * 100) / y);
      }
      case 'fn': return fonction(n);
      default: throw new ErreurNonGeree('formule non gérée');
    }
  }
  function fonction(n) {
    const { nom, args } = n;
    if (nom === 'IF') {
      if (args.length < 2 || args.length > 3) throw new ErreurNonGeree('IF : nombre d\'arguments non géré');
      const c = scalaire(args[0]); if (estErreur(c)) return c;
      if (vrai(c)) return scalaire(args[1]);
      return args[2] ? scalaire(args[2]) : false;
    }
    if (nom === 'IFERROR') {
      if (args.length !== 2) throw new ErreurNonGeree('IFERROR : nombre d\'arguments non géré');
      const v = scalaire(args[0]);
      return estErreur(v) ? scalaire(args[1]) : v;
    }
    if (nom === 'ABS') {
      if (args.length !== 1) throw new ErreurNonGeree('ABS : nombre d\'arguments non géré');
      const x = enNombre(scalaire(args[0])); return estErreur(x) ? x : Math.abs(x);
    }
    if (nom === 'ROUND') {
      if (args.length !== 2) throw new ErreurNonGeree('ROUND : nombre d\'arguments non géré');
      const x = enNombre(scalaire(args[0])), d = enNombre(scalaire(args[1]));
      if (estErreur(x)) return x; if (estErreur(d)) return d;
      const chiffres = Math.trunc(d / 100);
      const facteur = 10 ** chiffres;
      const y = Number((Math.abs(x / 100) * facteur).toPrecision(12));
      return arrondiCalcul((Math.sign(x) * Math.round(y) / facteur) * 100);
    }
    const liste = nombres(args);
    if (estErreur(liste)) return liste;
    if (nom === 'SUM') return arrondiCalcul(liste.reduce((s, v) => s + v, 0));
    if (nom === 'MIN') { let m = Infinity; for (const x of liste) if (x < m) m = x; return liste.length ? m : 0; }
    if (nom === 'MAX') { let m = -Infinity; for (const x of liste) if (x > m) m = x; return liste.length ? m : 0; }
    throw new ErreurNonGeree(`fonction ${nom} non gérée`);
  }
  return ev(ast);
}

// ───────────── nombres ↔ texte du XML (le seul endroit où il y a des décimales) ─────────────
/** « 100 » ou « 1.0E2 » (euros, texte du XML) → 10000 (centimes, non arrondi : un ratio de 0,3333 reste précis). */
export function texteVersUnites(s) {
  const x = Number(String(s).trim());
  return Number.isFinite(x) ? arrondiBruit(x * 100) : null;
}
/** Idem, arrondi au centime entier (pour l'API). */
export function texteVersCentimes(s) { const u = texteVersUnites(s); return u == null ? null : Math.round(u); }
/** Centimes → texte du XML (euros). Un entier est écrit exactement, sans passer par un décimal flottant. */
export function unitesVersTexte(u) {
  if (Number.isInteger(u)) {
    const signe = u < 0 ? '-' : '';
    const a = Math.abs(u);
    const euros = Math.floor(a / 100), cts = a % 100;
    return signe + euros + (cts ? '.' + String(cts).padStart(2, '0').replace(/0$/, '') : '');
  }
  return String(Number((u / 100).toPrecision(15)));
}
