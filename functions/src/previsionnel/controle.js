// Contrôle des totaux avant / après une écriture ou une insertion.
// Écart = le total d'une rubrique n'est pas la somme de son bloc, ou une formule dont la valeur change sans aucun lien avec les cases écrites.
// Un écart déjà présent AVANT notre travail (même montant) est « existant » (on avertit) ; un écart créé par nous est « nouveau » (on refuse).
import { ouvrirClasseur } from '../excel-commun/classeur.js';
import { Calcul, memeValeur } from './calcul.js';
import { etudier } from './structure.js';
import { referencesDe, numVersCol } from '../excel-commun/formules.js';

export function etudierOctets(octets) {
  const cl = ouvrirClasseur(octets);
  const calcul = new Calcul(cl);
  const E = etudier(cl, calcul);
  calcul.toutCalculer();
  return { cl, calcul, E };
}

export const ecartPublic = ({ cle, ...reste }) => reste;

function cartes(A) {
  const sortie = new Map();
  for (const f of A.calcul.feuilles.values()) {
    const m = new Map();
    for (const l of f.m.lignes) for (const c of l.cellules) m.set(c.ref, { c, formule: c.f ? A.calcul.texteFormule(f, c) : null });
    sortie.set(f.nom.toLowerCase(), m);
  }
  return sortie;
}

/** Formules dont la valeur change alors qu'elles ne dépendent d'aucune case modifiée (seulement quand les deux fichiers ont les mêmes cases). */
function sansLien(A, B) {
  const ca = cartes(A), cb = cartes(B);
  if (ca.size !== cb.size) return [];
  const modifiees = []; // { feuille, col, ligne }
  const formulesB = [];
  for (const [nom, mb] of cb) {
    const ma = ca.get(nom);
    if (!ma || ma.size !== mb.size) return [];
    for (const [ref, xb] of mb) {
      const xa = ma.get(ref);
      if (!xa || (xa.formule ?? null) !== (xb.formule ?? null)) return [];
      const f = B.calcul.feuille(nom);
      if (xb.formule == null) {
        if (!memeValeur(A.calcul.brut(A.calcul.feuille(nom), xa.c), B.calcul.brut(f, xb.c))) modifiees.push({ feuille: nom, col: xb.c.col, ligne: xb.c.ligne });
      } else formulesB.push({ feuille: nom, c: xb.c, f, texte: xb.formule });
    }
  }
  const touche = (r, nomCourant, liste) => {
    const nom = (r.feuille ?? nomCourant).toLowerCase();
    return liste.some((m) => m.feuille === nom && (r.c1 == null || (m.col >= r.c1 && m.col <= r.c2)) && (r.l1 == null || (m.ligne >= r.l1 && m.ligne <= r.l2)));
  };
  const liees = new Set();
  const dependances = formulesB.map((x) => ({ ...x, refs: referencesDe(x.texte) }));
  let change = true;
  const dependantes = [];
  while (change) {
    change = false;
    for (const d of dependances) {
      if (liees.has(d)) continue;
      if (d.refs.some((r) => touche(r, d.feuille, modifiees) || touche(r, d.feuille, dependantes))) { liees.add(d); dependantes.push({ feuille: d.feuille, col: d.c.col, ligne: d.c.ligne }); change = true; }
    }
  }
  const sortie = [];
  for (const d of dependances) {
    if (liees.has(d)) continue;
    const fa = A.calcul.feuille(d.feuille);
    const va = A.calcul.valeur(fa.nom, d.c.col, d.c.ligne), vb = B.calcul.valeur(d.f.nom, d.c.col, d.c.ligne);
    if (!memeValeur(va, vb)) {
      const cellule = numVersCol(d.c.col) + d.c.ligne;
      sortie.push({ type: 'sans_lien', cle: `sl|${d.feuille}|${cellule}`, feuille: d.f.nom, cellule, ligne: d.c.ligne, ecart: 0, lignes: [d.c.ligne], message: `La formule de la case ${cellule} (onglet « ${d.f.nom} ») a changé de valeur alors qu'elle ne dépend d'aucune case écrite.` });
    }
  }
  return sortie;
}

/**
 * @param {Uint8Array} avant le fichier d'origine
 * @param {Uint8Array} apres le fichier modifié
 * @returns {{ nouveaux: object[], existants: object[] }}
 */
export function controlerTotaux(avant, apres) {
  const A = etudierOctets(avant);
  const B = etudierOctets(apres);
  const parCle = new Map(A.E.ecarts.map((e) => [e.cle, e]));
  const nouveaux = [], existants = [];
  for (const e of B.E.ecarts) {
    const a = parCle.get(e.cle);
    if (a && a.ecart === e.ecart) existants.push(ecartPublic(e)); else nouveaux.push(ecartPublic(e));
  }
  for (const e of sansLien(A, B)) nouveaux.push(ecartPublic(e));
  return { nouveaux, existants };
}

