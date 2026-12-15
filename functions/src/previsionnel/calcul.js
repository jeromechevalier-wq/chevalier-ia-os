// Recalcul des formules d'un classeur ouvert (toutes les feuilles), case par case, avec le petit moteur de `formules.js`.
// Une formule qu'on ne sait pas calculer garde sa valeur d'origine et est listée (formulesNonCalculees).
import { analyser, evaluer, ErreurNonGeree, ErreurValeur, deplacerRelatives, texteVersUnites, numVersCol } from '../excel-commun/formules.js';
import { cellule as trouverCellule, bornes } from '../excel-commun/feuille.js';
import { decoderEntites } from '../excel-commun/xml.js';

// Longueur maximale d'une chaîne de cases qui dépendent l'une de l'autre (A1 = A2 + 1, A2 = A3 + 1…) : fixée par le code, pas par la pile de Node.
export const CHAINE_MAX = 300;

export class Calcul {
  constructor(cl) {
    this.cl = cl;
    this.feuilles = new Map(cl.feuilles.map((f) => [f.nom.toLowerCase(), { ...f, m: cl.modeleDe(f) }]));
    this.maitres = new Map();
    for (const f of this.feuilles.values()) {
      const m = new Map();
      for (const l of f.m.lignes) for (const c of l.cellules) if (c.f?.type === 'shared' && c.f.texte !== '') m.set(c.f.si, c);
      this.maitres.set(f, m);
    }
    this.memo = new Map();
    this.enCours = new Set();
    this.nonCalculees = new Map(); // clé → { feuille, cellule, formule, raison }
    this.bornesMemo = new Map();
  }

  feuille(nom) { return this.feuilles.get(String(nom).toLowerCase()) ?? null; }

  /** Texte de la formule d'une case (formule partagée dépliée). */
  texteFormule(f, c) {
    if (!c.f) return null;
    if (c.f.type === 'shared' && c.f.texte === '') {
      const m = this.maitres.get(f)?.get(c.f.si);
      if (!m) return '';
      try { return deplacerRelatives(m.f.texte, c.ligne - m.ligne, c.col - m.col); } catch (e) { if (e instanceof ErreurNonGeree) return ''; throw e; }
    }
    return c.f.texte;
  }

  /** Valeur gardée dans le fichier (ou valeur d'une case sans formule). */
  brut(f, c) {
    if (c.v == null && c.is == null) return null;
    switch (c.t) {
      case 's': { const i = Number(c.v); return this.cl.lesChaines()[i] ?? ''; }
      case 'str': return c.v;
      case 'inlineStr': return c.is == null ? '' : [...c.is.matchAll(/<t(?:\s[^>]*)?>([\s\S]*?)<\/t>/g)].map((m) => decoderEntites(m[1])).join('');
      case 'b': return c.v === '1';
      case 'e': return new ErreurValeur(c.v);
      case 'd': return c.v;
      default: return c.v === '' ? null : texteVersUnites(c.v);
    }
  }

  bornes(nom) {
    const f = this.feuille(nom);
    if (!f) return { maxCol: 1, maxLigne: 1 };
    if (!this.bornesMemo.has(f)) this.bornesMemo.set(f, bornes(f.m));
    return this.bornesMemo.get(f);
  }

  /** Valeur d'une case (calculée si elle a une formule qu'on sait calculer). null = vide. */
  valeur(nomFeuille, col, ligne) {
    const f = this.feuille(nomFeuille);
    if (!f) return new ErreurValeur('#REF!');
    const c = trouverCellule(f.m, col, ligne);
    if (!c) return null;
    if (!c.f) return this.brut(f, c);
    return this.valeurFormule(f, c).valeur;
  }

  valeurFormule(f, c) {
    const cle = `${f.nom.toLowerCase()}!${c.col}:${c.ligne}`;
    if (this.memo.has(cle)) return this.memo.get(cle);
    const cache = () => this.brut(f, c);
    const garder = (raison) => {
      const r = { valeur: cache(), calculee: false, raison };
      this.nonCalculees.set(cle, { feuille: f.nom, cellule: numVersCol(c.col) + c.ligne, formule: this.texteFormule(f, c) ?? '', raison });
      this.memo.set(cle, r);
      return r;
    };
    if (this.enCours.has(cle)) {
      const r = { valeur: cache(), calculee: false, raison: 'référence circulaire' };
      this.nonCalculees.set(cle, { feuille: f.nom, cellule: numVersCol(c.col) + c.ligne, formule: this.texteFormule(f, c) ?? '', raison: r.raison });
      return r;
    }
    if (this.enCours.size >= CHAINE_MAX) return garder('chaîne de cases trop longue, non gérée'); // limite fixe : la pile de Node ne décide jamais
    if (c.f.type === 'array') return garder('formule matricielle non gérée');
    this.enCours.add(cle);
    try {
      const texte = this.texteFormule(f, c);
      const ast = analyser(texte);
      let v = evaluer(ast, { feuille: f.nom, lire: (n, col, l) => this.valeur(n, col, l), bornes: (n) => this.bornes(n) });
      if (v == null) v = 0;
      const r = { valeur: v, calculee: true, raison: null };
      this.memo.set(cle, r);
      return r;
    } catch (e) {
      if (e instanceof ErreurNonGeree) return garder(e.raison);
      if (e instanceof RangeError) return garder('chaîne de cases trop profonde, non gérée');
      throw e;
    } finally { this.enCours.delete(cle); }
  }

  /** Calcule toutes les formules ; rend la liste des formules non calculées. */
  toutCalculer() {
    for (const f of this.feuilles.values()) for (const l of f.m.lignes) for (const c of l.cellules) if (c.f) this.valeurFormule(f, c);
    return [...this.nonCalculees.values()];
  }
}

/** Valeur en centimes entiers pour l'API (null si vide, texte ou erreur). */
export function enCentimes(v) { return typeof v === 'number' && Number.isFinite(v) ? Math.round(v) : null; }
export function memeValeur(a, b) {
  if (typeof a === 'number' && typeof b === 'number') return Math.abs(a - b) < 1e-6;
  if (a instanceof ErreurValeur && b instanceof ErreurValeur) return a.code === b.code;
  return (a ?? null) === (b ?? null);
}
