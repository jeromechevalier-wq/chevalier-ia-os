// Module Prévisionnel, PR 12 / 12b : où est écrit, sur le PDF, le chiffre lu ? Module PUR : aucune base, aucun réseau, aucun fichier ; il reçoit le texte du PDF AVEC les positions (previsionnel-balance-pdf.js,
// `extrairePages(octets, { cadres: true })`) et ce que la lecture a retenu (rangée du bulletin, cellules de la balance), et rend des cadres en FRACTIONS de la page (origine en haut à gauche).
// Règle (brief 12) : on cadre seulement ce dont on est sûr ; un faux surlignage est pire que pas de surlignage. Statuts : `trouve` (au moins un cadre), `plusieurs` (le chiffre est écrit à plusieurs endroits
// ou la rangée est douteuse : AUCUN cadre, mais `page` dit où regarder), `introuvable` (pas de cadre), `scan` (décidé par l'appelant : aucun texte). Jamais de texte du PDF dans la réponse : des nombres de position.
//
// Entrées : `pages` = [page] ; page = [rangée] (de haut en bas) ; rangée = [morceau] (de gauche à droite) ; morceau = { x, w, h, t, cadre: { x, y, l, h }, dir? } (x, w, h dans le plan du PDF ; `cadre` sur la page vue à l'écran).
// Les nombres se lisent avec les deux lecteurs qui existent déjà (`nombresDeRangee` du bulletin et `texteEnCentimes` de la balance) : aucune troisième lecture des nombres n'est écrite ici.
import { LIBELLES, majuscules, nombresDeRangee } from './bulletin.js';

export const STATUTS = Object.freeze(['trouve', 'plusieurs', 'introuvable', 'scan']);
/** Au plus trois cadres pour un même chiffre (base et montant égaux sur la rangée) ; au-delà, on ne sait plus lequel : aucun cadre. */
// Depuis la 12b l'écran ne demande plus ce calcul au clic : la règle sert à la LECTURE (un seul cadre par chiffre, voir previsionnel-reperes.js). Seuil conservé pour le statut `plusieurs`.
export const CADRES_MAX = 3;
/** Deux morceaux sont les deux moitiés d'un même nombre quand l'écart qui les sépare est plus petit que cette part de la hauteur du texte (environ un caractère). */
export const SEUIL_COLLAGE = 0.8;
const ROLES_BULLETIN = Object.freeze({ salaire_brut: 'brut', charges_patronales: 'charges' });

const introuvable = () => ({ statut: 'introuvable', reperes: [] });
const arrondi = (v) => Math.round(v * 10000) / 10000;
const ESPACES = /[\u00a0\u202f\u2009\u2007]/g;                  // espace insécable, fine insécable, fine, chiffres
const MOINS = /[\u2212\u2013\u2012\u2010\u2011]/g;              // signe moins typographique, demi-cadratin, tiret de chiffres, traits d'union : tous des « - »

/** Les morceaux d'une rangée qui se collent (« 1 » puis « 234,56 », un « - » à part) : [{ debut, fin }] (rangs de morceaux). */
function groupes(rangee) {
  const sortie = [];
  rangee.forEach((p, i) => {
    const g = sortie.at(-1);
    if (g) {
      const avant = rangee[g.fin];
      const hauteur = Math.max(Number(p.h) || 0, Number(avant.h) || 0, 1);
      if (avant.w > 0 && p.x - (avant.x + avant.w) < SEUIL_COLLAGE * hauteur) { g.fin = i; return; }
    }
    sortie.push({ debut: i, fin: i });
  });
  return sortie;
}

/** Le texte d'un groupe (espaces et signes moins ramenés à ' ' et '-', un pour un : les positions restent celles du texte du PDF) et d'où vient chaque caractère. */
function texteDeGroupe(rangee, g) {
  let texte = '';
  const morceaux = [];
  for (let k = g.debut; k <= g.fin; k += 1) {
    const t = String(rangee[k].t ?? '').replace(ESPACES, ' ').replace(MOINS, '-');
    if (texte && /[\d,.]$/.test(texte) && /^\d/.test(t)) texte += ' ';   // « 1 » « 234,56 » : un seul nombre, avec son espace de millier
    morceaux.push({ k, debut: texte.length, fin: texte.length + t.length });
    texte += t;
  }
  return { texte, morceaux };
}

const unir = (liste) => {
  const x1 = Math.min(...liste.map((c) => c.x)), y1 = Math.min(...liste.map((c) => c.y));
  const x2 = Math.max(...liste.map((c) => c.x + c.l)), y2 = Math.max(...liste.map((c) => c.y + c.h));
  return { x: arrondi(x1), y: arrondi(y1), l: arrondi(x2 - x1), h: arrondi(y2 - y1) };
};
/** Une partie d'un morceau (de la fraction `a` à `b` de son texte) : le texte est supposé réparti également sur le morceau, dans son sens d'écriture à l'écran. */
function partie(piece, a, b) {
  const c = piece.cadre;
  if (a <= 0 && b >= 1) return c;
  const dir = piece.dir ?? 'gd';
  if (dir === 'gd') return { x: c.x + a * c.l, y: c.y, l: (b - a) * c.l, h: c.h };
  if (dir === 'dg') return { x: c.x + (1 - b) * c.l, y: c.y, l: (b - a) * c.l, h: c.h };
  if (dir === 'hb') return { x: c.x, y: c.y + a * c.h, l: c.l, h: (b - a) * c.h };
  return { x: c.x, y: c.y + (1 - b) * c.h, l: c.l, h: (b - a) * c.h };
}

// Un montant : deux décimales après une virgule ou un point (comme `nombresDeRangee`), avec son signe devant, derrière, entre parenthèses, ou la lettre D ou C (sens débit ou crédit) collée derrière.
const MONTANT = /(?<![\d,.])(\()?([-+])?(\d[\d .,]*?[,.]\d{2})(?!\d)(-)?(\))?(?:\s?([DC])(?![A-Za-z]))?/g;

/**
 * Les montants écrits dans une rangée : [{ abs (centimes), signe: 'moins' | 'plus' | 'aucun' | 'sens', cadre, k0, decalage }]. `abs` vient de `nombresDeRangee` ; `signe` dit comment le PDF écrit le signe :
 * `moins` (-, −, –, 1 234,56-, parenthèses), `plus` (+ explicite), `aucun` (rien : nombre positif), `sens` (lettre D ou C : le sens dépend du compte, aucun signe à comparer). Le cadre englobe le nombre ET son signe
 * (morceau à part, parenthèses, lettre). `k0` : le rang du premier morceau du nombre ; `decalage` : sa place dans ce morceau.
 */
export function montantsDeRangee(rangee) {
  const sortie = [];
  for (const g of groupes(rangee)) {
    const { texte, morceaux } = texteDeGroupe(rangee, g);
    for (const m of texte.matchAll(MONTANT)) {
      const v = nombresDeRangee(m[3]);
      if (v.length !== 1) continue;
      if (m[2] === '-' && m[4] === '-') continue;   // « -1,00- » : écrit de deux façons, on ne devine pas
      const parentheses = m[1] && m[5];
      let signe = 'aucun';
      if (m[6]) signe = 'sens';
      else if (parentheses || m[2] === '-' || m[4] === '-') signe = 'moins';
      else if (m[2] === '+') signe = 'plus';
      const debut = m.index, fin = m.index + m[0].length;
      const cadres = [];
      let k0 = null, decalage = 0;
      for (const s of morceaux) {
        if (s.fin === s.debut) continue;
        const a = Math.max(debut, s.debut), b = Math.min(fin, s.fin);
        if (b <= a) continue;
        const piece = rangee[s.k];
        if (!piece.cadre) continue;
        if (k0 === null) { k0 = s.k; decalage = a - s.debut; }
        cadres.push(partie(piece, (a - s.debut) / (s.fin - s.debut), (b - s.debut) / (s.fin - s.debut)));
      }
      if (!cadres.length) continue;
      sortie.push({ abs: Math.abs(v[0]), signe, cadre: unir(cadres), k0, decalage });
    }
  }
  return sortie;
}

const texteDeRangee = (rangee) => rangee.map((p) => p.t).join(' | ');
const norm1 = (t) => String(t ?? '').replace(ESPACES, ' ').toUpperCase();

/** Les montants écrits APRÈS le libellé (`motif`) dans la rangée : les seuls que la lecture du bulletin lit (`texteApres`). [] si le libellé ne se retrouve pas morceau par morceau. */
function montantsApresLibelle(rangee, motif) {
  let kFin = -1;
  for (let k = 0; k < rangee.length; k += 1) {
    if (motif.test(majuscules(texteDeRangee(rangee.slice(0, k + 1))))) { kFin = k; break; }
  }
  if (kFin === -1) return [];
  const seul = motif.exec(norm1(rangee[kFin].t));
  const finLibelle = seul ? seul.index + seul[0].length : String(rangee[kFin].t ?? '').length;   // le libellé tient dans un seul morceau, ou finit avec lui
  return montantsDeRangee(rangee).filter((t) => t.k0 > kFin || (t.k0 === kFin && t.decalage >= finLibelle));
}

/** Le signe écrit contredit-il le signe de la valeur lue ? (`sens` D ou C : aucune comparaison ; rien d'écrit = positif ; « + » écrit = positif.) */
const contredit = (t, valeur) => t.signe !== 'sens' && (t.signe === 'moins') !== (valeur < 0);

/**
 * Le bulletin : le cadre du chiffre d'une case (brut ou charges patronales).
 *  - `pages` : le PDF avec positions ; `lecture` : la sortie de `lireBulletin` (la rangée retenue : `lecture.rangees[cle].pos` = [page, rangée]) ; `cle` : 'salaire_brut' ou 'charges_patronales' ;
 *  - `valeur` : la VALEUR LUE de la case, en centimes, signée (jamais la valeur corrigée à la main).
 * Rend { statut, reperes: [{ page (à partir de 1), x, y, l, h, role }], page? } (`page` : seulement pour `plusieurs`, la page de la rangée la plus probable).
 */
export function repererBulletin({ pages, lecture, cle, valeur }) {
  if (!Number.isSafeInteger(valeur) || valeur === 0 || !ROLES_BULLETIN[cle]) return introuvable();
  const pos = lecture?.rangees?.[cle]?.pos;
  const rangee = pos ? pages?.[pos[0]]?.[pos[1]] : null;
  if (!rangee) return introuvable();
  const maj = majuscules(texteDeRangee(rangee));
  const motif = LIBELLES[cle].find((re) => re.test(maj));
  if (!motif) return introuvable();
  if (/\bREPORTS?\b|\bTOTAL PAGE\b/.test(maj)) return introuvable();   // un report ou un total de page n'est jamais cadré
  const voulu = Math.abs(valeur);
  const candidats = montantsApresLibelle(rangee, motif).filter((t) => t.abs === voulu);
  // Une autre rangée porte le même libellé ET le même chiffre : on ne sait pas laquelle la lecture a retenue « pour de bon » (report de page, répétition) : aucun cadre, la page probable s'ouvre.
  const concurrente = pages.some((page, p) => page.some((autre, r) => (p !== pos[0] || r !== pos[1]) && motif.test(majuscules(texteDeRangee(autre)))
    && !/\bREPORTS?\b|\bTOTAL PAGE\b/.test(majuscules(texteDeRangee(autre))) && montantsApresLibelle(autre, motif).some((t) => t.abs === voulu)));
  if (!candidats.length) return introuvable();
  if (candidats.length > CADRES_MAX || concurrente) return { statut: 'plusieurs', reperes: [], page: pos[0] + 1 };
  if (candidats.some((t) => contredit(t, valeur))) return introuvable();   // le PDF écrit un autre signe que la base : un doute, pas une erreur à masquer
  return { statut: 'trouve', reperes: candidats.map((t) => ({ page: pos[0] + 1, ...t.cadre, role: ROLES_BULLETIN[cle] })) };
}

/**
 * La balance : les cellules lues comme débit et comme crédit de chaque compte de la case.
 *  - `lecture` : la sortie de `lireBalancePdf` (`lus` et `positions` : [page, rangée, cellule]) ;
 *  - `attendus` : [{ compte, debit, credit }] (centimes) : ce que la base a gardé pour ce compte dans CE document (requête `soldes`) ;
 *  - `valeurDeCellule(texte)` → centimes ou null : la lecture d'une cellule (celle de la balance).
 * Pour chaque compte : si ce qui a été relu n'est pas ce que la base a gardé, aucun cadre pour ce compte ; sinon la cellule du débit et celle du crédit, chacune seulement si son nombre n'est pas nul.
 */
export function repererBalance({ pages, lecture, attendus, valeurDeCellule }) {
  const reperes = [];
  for (const a of attendus ?? []) {
    const lu = lecture?.lus?.get(a.compte), pos = lecture?.positions?.get(a.compte);
    if (!lu || !pos || lu.debit !== a.debit || lu.credit !== a.credit) continue;
    for (const role of ['debit', 'credit']) {
      const voulu = a[role];
      if (!voulu || !pos[role]) continue;   // vide, 0,00 : jamais cadré
      const [p, r, k] = pos[role];
      const piece = pages?.[p]?.[r]?.[k];
      if (!piece?.cadre || valeurDeCellule(piece.t) !== voulu) continue;
      reperes.push({ page: p + 1, ...piece.cadre, role, compte: a.compte });
    }
  }
  return reperes.length ? { statut: 'trouve', reperes } : introuvable();
}
