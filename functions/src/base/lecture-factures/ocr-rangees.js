// Rangées d'un SCAN lues par OCR (PR « OCR des scans », 22/12/2026) : module PUR (aucune base, aucun réseau, aucune bibliothèque), testé seul.
// Il reçoit des MOTS posés sur la page (texte + boîte en fractions de la page, quelle que soit la source : OCR du serveur ou modèle de vision) et rend :
//   1. `rangeesDeMots` : les mots regroupés en rangées de morceaux, au format `pages_positionnees` des PDF à texte ({ t, cadre: { x, y, l, h } }), pour que `repererFacture` s'en serve tel quel ;
//   2. `cadresParMontant` : pour les lignes qu'il n'a pas repérées, la rangée qui porte le MONTANT HT de la ligne et une preuve qu'elle est bien la sienne (référence, mot de la désignation ou prix unitaire).
// RÈGLE D'OR (héritée de la 12c) : un faux cadre est pire que pas de cadre. Une ligne n'a de cadre que si UNE seule rangée convient (ou, pour des lignes jumelles, si l'ordre les départage sans doute).
import { norm, nombresDe } from './bons-livraison.js';

const arrondi = (v) => Math.round(v * 10000) / 10000;
const compact = (s) => norm(s).replace(/ /g, '');
const mediane = (xs) => { const s = [...xs].sort((a, b) => a - b); return s.length ? s[Math.floor(s.length / 2)] : 0; };

/** Un mot garde-t-il un sens ? Au moins une lettre ou un chiffre (les traits du tableau lus comme « | », « — », « _ » sont jetés). */
const RE_SENS = /[\p{L}\p{N}]/u;
/** Confiance minimale d'un mot de l'OCR du serveur (0 à 100) ; une source sans confiance (modèle de vision) n'est pas filtrée sur ce point. */
export const CONFIANCE_MIN = 20;

/**
 * Les mots utiles : texte non vide avec une lettre ou un chiffre, boîte finie dans la page, confiance suffisante si elle est donnée,
 * hauteur entre 0,35 et 3,5 fois la hauteur médiane des mots de la page (les « mots fantômes » lus dans un trait ou une tache sont très petits ou très hauts).
 * `mots` : [{ t, x0, y0, x1, y1 (fractions de la page, origine en haut à gauche), c (confiance, facultative) }].
 */
export function nettoyerMots(mots) {
  const bons = (Array.isArray(mots) ? mots : []).filter((m) => m && typeof m.t === 'string' && RE_SENS.test(m.t)
    && [m.x0, m.y0, m.x1, m.y1].every(Number.isFinite) && m.x1 > m.x0 && m.y1 > m.y0 && m.x0 >= -0.01 && m.y0 >= -0.01 && m.x1 <= 1.01 && m.y1 <= 1.01
    && !(Number.isFinite(m.c) && m.c < CONFIANCE_MIN));
  const h = mediane(bons.map((m) => m.y1 - m.y0));
  if (!(h > 0)) return [];
  return bons.filter((m) => { const hm = m.y1 - m.y0; return hm >= 0.35 * h && hm <= 3.5 * h; }).map((m) => ({ ...m, t: m.t.trim() }));
}

/**
 * Les mots d'une page regroupés en rangées (de haut en bas), chaque rangée en morceaux (de gauche à droite) : [[{ t, cadre: { x, y, l, h } }]].
 * Rangée : les mots sont pris de gauche à droite ; un mot rejoint la rangée dont le DERNIER mot (le plus à droite) a son centre à moins d'une demi-hauteur de mot du sien
 * (une page scannée un peu de travers garde ses rangées), sinon il en ouvre une. Morceau : deux mots voisins d'une rangée séparés de moins de 0,9 hauteur de mot
 * (un espace, ou le séparateur des milliers « 1 113,00 ») ; au-delà, c'est une autre colonne. Les nombres coupés en deux restent ainsi dans le même morceau.
 */
export function rangeesDeMots(motsBruts) {
  const mots = nettoyerMots(motsBruts);
  if (!mots.length) return [];
  const H = mediane(mots.map((m) => m.y1 - m.y0));
  const cy = (m) => (m.y0 + m.y1) / 2;
  const rangs = [];
  for (const m of [...mots].sort((a, b) => a.x0 - b.x0 || a.y0 - b.y0)) {
    let meilleur = null;
    let ecart = Infinity;
    for (const r of rangs) {
      const d = r.at(-1);
      if (d.x1 > m.x0 + 0.5 * H) continue;   // le dernier mot de cette rangée chevauche ce mot : pas la même rangée
      const e = Math.abs(cy(d) - cy(m));
      if (e < 0.5 * Math.max(H, Math.min(d.y1 - d.y0, m.y1 - m.y0)) && e < ecart) { meilleur = r; ecart = e; }
    }
    if (meilleur) meilleur.push(m); else rangs.push([m]);
  }
  const centre = (r) => r.reduce((s, m) => s + cy(m), 0) / r.length;
  rangs.sort((a, b) => centre(a) - centre(b));
  return rangs.map((r) => {
    const morceaux = [];
    for (const m of r) {
      const d = morceaux.at(-1);
      if (d && m.x0 - d.x1 < 0.9 * H) { d.mots.push(m); d.x1 = Math.max(d.x1, m.x1); } else morceaux.push({ mots: [m], x1: m.x1 });
    }
    return morceaux.map(({ mots: ms }) => {
      const x0 = Math.max(0, Math.min(...ms.map((m) => m.x0))), y0 = Math.max(0, Math.min(...ms.map((m) => m.y0)));
      const x1 = Math.min(1, Math.max(...ms.map((m) => m.x1))), y1 = Math.min(1, Math.max(...ms.map((m) => m.y1)));
      const x = arrondi(x0), y = arrondi(y0);
      return { t: ms.map((m) => m.t).join(' '), cadre: { x, y, l: arrondi(arrondi(x1) - x), h: arrondi(arrondi(y1) - y) } };
    });
  });
}

// --- Repérage par le montant (scans) ---

const MOTS_VIDES = new Set(['de', 'du', 'des', 'la', 'le', 'les', 'et', 'un', 'une', 'au', 'aux', 'en', 'pour', 'sur', 'par', 'avec', 'dans', 'type', 'serie', 'location', 'livraison', 'bon', 'semaine', 'chantier']);
/** « total » mal lu par l'OCR (« T0TAL », « TOTA1 ») compte comme « total ». */
const TOTAL = 't[o0]ta[l1]';
/** Rangées de totaux, de reports, de TVA ou de règlement : jamais la rangée d'une ligne. */
const RE_PAS_UNE_LIGNE = new RegExp(`(?:^| )(?:sous ${TOTAL}|${TOTAL}|${TOTAL}s|${TOTAL}aux|t[o0]taux|net a payer|net ht|net ttc|montant ht|montant tva|montant ttc|base ht|tva|ttc|report|a reporter|acompte|reglement|echeance|solde|deja regle|escompte)(?: |$)`);
/** La PREMIÈRE rangée des totaux de la page (avec un montant) : aucune rangée en dessous n'est la rangée d'une ligne (une ligne de totaux mal lue y échapperait sinon). */
const RE_DEBUT_TOTAUX = new RegExp(`(?:^| )(?:${TOTAL} (?:ht|h t|ttc|net|general|facture|a payer)|net (?:ht|ttc|a payer)|base ht|montant (?:ht|ttc|net)|t[o0]taux)(?: |$)`);
/** Les décimaux d'un texte, avec leur place : `w` = -1 pour le texte entier lu sans ses espaces (nombre coupé : « 1 113,00 »), sinon le rang du mot. En valeur absolue. */
export function jetonsDecimaux(texte) {
  const sortie = [];
  const t = String(texte ?? '').replace(/[\u2212\u2013\u2012]/g, '-');
  [t.replace(/\s/g, ''), ...t.split(/\s+/)].forEach((x, i) => {
    const mm = x.replace(/€|eur$/i, '').match(/^-?(\d{1,3}(?:[.\s]\d{3})*|\d+)[.,](\d{2,3})-?$/);
    if (mm) { const v = Number(`${mm[1].replace(/[.\s]/g, '')}.${mm[2]}`); if (Number.isFinite(v)) sortie.push({ v: Math.abs(v), w: i - 1 }); }
  });
  return sortie;
}
/** Les décimaux d'un texte (« 1 113,00 », « 702,00 », « 18.12 »), en valeur absolue. */
export const decimauxDuTexte = (texte) => jetonsDecimaux(texte).map((j) => j.v);
/** Les lignes relues par l'IA portent souvent un ajout entre parenthèses (« (bon 123, livraison …) ») : il ne compte pas pour dire si deux désignations sont les mêmes. */
const designationDuDocument = (d) => norm(String(d ?? '').replace(/\([^)]*\)/g, ' '));
const egal = (a, b) => Math.abs(a - b) < 0.005;
/** Un morceau qui n'est qu'un nombre (montant, quantité, taux) : on n'y cherche jamais une référence. */
const RE_NOMBRE = /^[-+]?[\d\s.,%€]+$/;
/** Les mots qui prouvent une ligne : 4 lettres ou plus, hors mots vides et hors mots que l'IA ajoute en relisant (« bon », « semaine »…). */
export const motsPreuve = (designation) => [...new Set(norm(designation).split(' ').filter((m) => m.length >= 4 && /\p{L}/u.test(m) && !MOTS_VIDES.has(m)))];

/** Les rangées des pages, dans l'ordre de lecture, sans celles qui sont sous la première rangée des totaux de leur page. */
function rangeesAvantTotaux(pages) {
  const rs = [];
  pages.forEach((rangs, p) => {
    let sousLesTotaux = false;
    (rangs ?? []).forEach((morceaux, i) => {
      if (!Array.isArray(morceaux) || !morceaux.length) return;
      const texte = morceaux.map((m) => m.t).join(' | ');
      const n = norm(texte);
      // Un en-tête de colonne (« Montant HT ») n'ouvre pas les totaux : il faut un montant sur la rangée.
      if (!sousLesTotaux && RE_DEBUT_TOTAUX.test(n) && morceaux.some((m) => decimauxDuTexte(m.t).length)) sousLesTotaux = true;
      if (sousLesTotaux) return;
      rs.push({ cle: `${p + 1}:${i}`, page: p + 1, morceaux, n, texte,
        mots: morceaux.filter((m) => !RE_NOMBRE.test(String(m.t))).map((m) => compact(m.t)), entiers: morceaux.map((m) => compact(m.t)),
        jetons: morceaux.flatMap((m, k) => jetonsDecimaux(m.t).map((j) => ({ ...j, k }))) });
    });
  });
  return rs;
}
const aLaReference = (r, ref) => ref.length >= 3 && (r.entiers.includes(ref) || (ref.length >= 5 && /\p{L}/u.test(ref) && r.mots.some((m) => m.includes(ref))));
/** Une rangée porte-t-elle le montant HT de la ligne ET une preuve qu'elle est la sienne (référence, mot de la désignation ou prix unitaire) ? Rend la question posée à une rangée. */
function preuveDe(l) {
  const ht = Math.abs(Number(l.montant_ht));
  const ref = compact(l.reference_fournisseur);
  const pu = Math.abs(Number(l.prix_unitaire ?? l.pu));
  const mots = motsPreuve(l.designation);
  // Le prix unitaire : un AUTRE décimal que celui du montant (jamais le même nombre, ni le nombre entier qui le contient).
  const chevauche = (a, b) => a.k === b.k && (a.w === -1 || b.w === -1 || a.w === b.w);
  return (r) => {
    const ouMontant = r.jetons.filter((j) => egal(j.v, ht));
    if (!ouMontant.length) return false;
    if (aLaReference(r, ref) || mots.some((m) => ` ${r.n} `.includes(` ${m} `))) return true;
    return Number.isFinite(pu) && pu > 0 && !egal(pu, ht) && r.jetons.some((j) => egal(j.v, pu) && !ouMontant.some((o) => chevauche(o, j)));
  };
}

/**
 * Pour chaque ligne lue (jamais ajoutée à la main) avec un montant HT non nul : les rangées dont un morceau porte le montant HT au centime ET qui portent une preuve :
 *   - sa référence : un morceau qui EST la référence, ou une référence de 5 caractères au moins avec une lettre, cherchée hors des morceaux-nombres (jamais dans les chiffres d'un montant) ;
 *   - ou un mot de sa désignation (4 lettres ou plus, hors mots vides) ;
 *   - ou son prix unitaire (différent du montant), lu dans un AUTRE morceau que celui du montant.
 * Jamais une rangée de totaux, de TVA, de report ou de règlement, ni une rangée sous la première rangée des totaux de sa page. Décision :
 *   - une seule rangée candidate, voulue par cette seule ligne : cadre ;
 *   - lignes JUMELLES (mêmes rangées candidates), autant que leurs rangées : même désignation, la n-ième ligne (ordre des positions) prend la n-ième rangée (ordre de lecture) ;
 *     (l'ajout entre parenthèses de la relecture, « (bon …) », ne compte pas) ; désignations différentes, chaque ligne doit être départagée par un mot qui n'appartient qu'à elle, sur une seule rangée ; sinon aucun cadre ;
 *   - sinon : aucun cadre.
 * `pages` : `pages_positionnees` (rangées de morceaux) ; `dejaPosees` : positions déjà repérées (rien n'est refait pour elles) ; `rangeesPrises` : clés « page:indice » déjà données.
 * Rend [{ nature: 'ligne', position, page, x, y, largeur, hauteur }].
 */
export function cadresParMontant({ pages, lignes, dejaPosees = new Set(), rangeesPrises = new Set() }) {
  if (!Array.isArray(pages) || !Array.isArray(lignes)) return [];
  const rs = rangeesAvantTotaux(pages);
  const aLire = lignes.filter((l) => l && !l.ajoutee_a_la_main && !dejaPosees.has(Number(l.position)) && Number.isFinite(Number(l.montant_ht)) && Number(l.montant_ht) !== 0);
  const candidatesDe = (l) => { const prouve = preuveDe(l); return rs.filter((r) => !rangeesPrises.has(r.cle) && !RE_PAS_UNE_LIGNE.test(r.n) && prouve(r)); };
  const cands = new Map(aLire.map((l) => [l, candidatesDe(l)]));
  // Groupes de lignes qui veulent exactement le même ensemble de rangées.
  const groupes = new Map();
  for (const [l, c] of cands) {
    if (!c.length) continue;
    const cle = c.map((r) => r.cle).join(',');
    if (!groupes.has(cle)) groupes.set(cle, { rangees: c, lignes: [] });
    groupes.get(cle).lignes.push(l);
  }
  // Une rangée voulue par deux groupes différents n'est donnée à personne.
  const voulue = new Map();
  for (const g of groupes.values()) for (const r of g.rangees) voulue.set(r.cle, (voulue.get(r.cle) ?? 0) + 1);
  const sortie = [];
  const poser = (l, r) => { const cadre = cadreDeRangee(r); if (cadre) sortie.push({ nature: 'ligne', position: Number(l.position), ...cadre }); };
  for (const g of groupes.values()) {
    if (g.rangees.length !== g.lignes.length || g.rangees.some((r) => voulue.get(r.cle) > 1)) continue;
    const ls = [...g.lignes].sort((a, b) => Number(a.position) - Number(b.position));
    if (new Set(ls.map((l) => designationDuDocument(l.designation))).size <= 1) {
      const ordre = [...g.rangees].sort((a, b) => a.page - b.page || rs.indexOf(a) - rs.indexOf(b));
      ls.forEach((l, k) => poser(l, ordre[k]));
      continue;
    }
    // Désignations différentes : chaque ligne doit avoir UNE rangée, et une seule, qui porte un mot n'appartenant qu'à elle ; deux lignes jamais sur la même rangée.
    // Un mot propre : un mot de preuve, ou un code chiffré de 4 caractères au moins, écrit tel quel (« 2026.42 » : la semaine d'une ligne d'intérim).
    const codes = (d) => String(d ?? '').replace(/\([^)]*\)/g, ' ').toLowerCase().split(/\s+/).map((x) => x.replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N}]+$/gu, '')).filter((x) => x.length >= 4 && /\d/.test(x));
    const motsDe = new Map(ls.map((l) => [l, [...motsPreuve(l.designation).map((m) => ({ m, code: false })), ...codes(l.designation).map((m) => ({ m, code: true }))]]));
    const porte = (r, { m, code }) => (code ? r.texte.toLowerCase().split(/[\s|]+/).map((x) => x.replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N}]+$/gu, '')).includes(m) : ` ${r.n} `.includes(` ${m} `));
    const choix = ls.map((l) => {
      const propres = motsDe.get(l).filter((x) => ls.every((o) => o === l || !motsDe.get(o).some((y) => y.m === x.m)));
      const rangs = g.rangees.filter((r) => propres.some((x) => porte(r, x)));
      return rangs.length === 1 ? rangs[0] : null;
    });
    if (choix.every(Boolean) && new Set(choix.map((r) => r.cle)).size === choix.length) ls.forEach((l, k) => poser(l, choix[k]));
  }
  return sortie.sort((a, b) => a.position - b.position);
}

/** « Semaine 2026.06 », seule (avec « total » ou « sous-total » au plus) : la rangée qui FERME un bloc d'intérim quand elle porte un montant, celle qui l'ouvre sinon. */
const RE_SEMAINE_SEULE = /^(?:(?:sous )?total )?semaine (20\d{2}) (\d{2})$/;
const cts = (v) => Math.round(Math.abs(Number(v)) * 100);
/** Le montant d'une rangée du tableau, en centimes : le dernier décimal de son dernier morceau, qui ne porte que des nombres ; sinon null. */
function montantDeFin(r) {
  const k = r.morceaux.length - 1;
  if (!RE_NOMBRE.test(String(r.morceaux[k].t))) return null;
  const js = r.jetons.filter((j) => j.k === k);
  const j = js.find((x) => x.w === -1) ?? js.at(-1);
  return j ? cts(j.v) : null;
}
/**
 * Les blocs « une semaine » du papier : les rangées à montant entre deux fermetures, puis la rangée « Semaine AAAA.SS | … | total ». `complet` : leur somme fait ce total AU CENTIME, donc aucune
 * rangée du bloc ne manque et aucune n'est en trop. Le total d'une personne (la somme de ses semaines), imprimé juste après une fermeture, n'est pas une ligne.
 */
function blocsSemaine(rs) {
  const blocs = [];
  let rangees = []; let cumul = 0; let ferme = false;
  for (const r of rs) {
    const v = montantDeFin(r);
    if (!v) continue;
    if (RE_SEMAINE_SEULE.test(r.n)) continue;   // l'en-tête du bloc, sans montant (« 2026.06 » n'en est pas un)
    const s = RE_SEMAINE_SEULE.exec(norm(r.morceaux.filter((m) => !RE_NOMBRE.test(String(m.t))).map((m) => m.t).join(' ')));
    if (s) {
      blocs.push({ semaine: `${s[1]} ${s[2]}`, total: v, rangees, complet: rangees.length > 0 && rangees.reduce((t, x) => t + x.v, 0) === v });
      rangees = []; cumul += v; ferme = true;
      continue;
    }
    if (ferme && v === cumul) { cumul = 0; ferme = false; continue; }
    ferme = false;
    if (!RE_PAS_UNE_LIGNE.test(r.n)) rangees.push({ r, v });
  }
  return blocs;
}
/**
 * INTÉRIM : les mêmes montants reviennent chaque semaine, le montant seul ne dit pas de quelle semaine est la rangée. L'ordre du BLOC le prouve, et lui seul. Des cadres pour tout un bloc, ou rien :
 *   - le bloc du papier est complet (somme = total imprimé, au centime), et aucun autre total de la même semaine n'a ce montant ;
 *   - UNE seule suite de lignes voisines a exactement ses montants, dans le même ordre, et chacune de ces lignes dit la même semaine (« semaine 2026.06 » dans sa désignation) ;
 *   - les blocs retenus se suivent dans le même ordre sur le papier et dans les lignes (sinon aucun cadre, pour toute la facture) ;
 *   - deux montants égaux dans un même bloc : rien (l'ordre de lecture de deux lignes voisines n'est pas une preuve) ;
 *   - chaque ligne garde sa propre preuve (`preuveDe`), et les cadres déjà posés sont d'accord : une ligne du bloc déjà encadrée l'est sur une rangée prise, une ligne sans cadre a sa rangée libre.
 */
export function cadresParSemaine({ pages, lignes, dejaPosees = new Set(), rangeesPrises = new Set() }) {
  if (!Array.isArray(pages) || !Array.isArray(lignes)) return [];
  const L = lignes.filter((l) => l && !l.ajoutee_a_la_main && Number.isFinite(Number(l.montant_ht)) && Number(l.montant_ht) !== 0).sort((a, b) => Number(a.position) - Number(b.position))
    .map((l) => ({ l, v: cts(l.montant_ht), semaines: [...new Set([...norm(l.designation).matchAll(/(?<=^| )semaine (20\d{2} \d{2})(?= |$)/g)].map((m) => m[1]))] }));
  if (!L.some((x) => x.semaines.length)) return [];
  const blocs = blocsSemaine(rangeesAvantTotaux(pages));
  const choix = [];
  for (const b of blocs) {
    const n = b.rangees.length;
    if (!b.complet || new Set(b.rangees.map((x) => x.v)).size !== n || blocs.filter((x) => x.semaine === b.semaine && x.total === b.total).length !== 1) continue;
    const suites = [];
    for (let i = 0; i + n <= L.length; i += 1) if (b.rangees.every((x, k) => L[i + k].v === x.v && L[i + k].semaines.length === 1 && L[i + k].semaines[0] === b.semaine)) suites.push(i);
    if (suites.length === 1) choix.push(b.rangees.map((x, k) => ({ l: L[suites[0] + k].l, r: x.r })));
  }
  // Les blocs se suivent dans le même ordre sur le papier et dans les lignes. Sinon une suite a été donnée au bloc d'une autre personne : on ne sait plus laquelle, rien.
  if (choix.some((c, i) => i > 0 && Number(c[0].l.position) <= Number(choix[i - 1].at(-1).l.position))) return [];
  const voulues = new Map();
  for (const c of choix) for (const { l } of c) voulues.set(l, (voulues.get(l) ?? 0) + 1);
  const sortie = [];
  for (const c of choix) {
    if (!c.every(({ l, r }) => voulues.get(l) === 1 && dejaPosees.has(Number(l.position)) === rangeesPrises.has(r.cle) && preuveDe(l)(r))) continue;
    const cadres = c.filter(({ l }) => !dejaPosees.has(Number(l.position))).map(({ l, r }) => ({ l, cadre: cadreDeRangee(r) }));
    if (cadres.every((x) => x.cadre)) for (const { l, cadre } of cadres) sortie.push({ nature: 'ligne', position: Number(l.position), ...cadre });
  }
  return sortie.sort((a, b) => a.position - b.position);
}

/** Le cadre d'une rangée : l'union des cadres de ses morceaux (4 décimales, dans la page) ; null si un morceau n'a pas de cadre lisible. */
export function cadreDeRangee(r) {
  let x1 = 1, y1 = 1, x2 = 0, y2 = 0;
  for (const { cadre: c } of r.morceaux) {
    if (!c || ![c.x, c.y, c.l, c.h].every(Number.isFinite)) return null;
    x1 = Math.min(x1, c.x); y1 = Math.min(y1, c.y); x2 = Math.max(x2, c.x + c.l); y2 = Math.max(y2, c.y + c.h);
  }
  const x = arrondi(Math.max(0, x1)), y = arrondi(Math.max(0, y1));
  const largeur = arrondi(Math.min(x2, 1) - x), hauteur = arrondi(Math.min(y2, 1) - y);
  if (!(largeur > 0) || !(hauteur > 0)) return null;
  return { page: r.page, x, y, largeur: Math.min(largeur, arrondi(1 - x)), hauteur: Math.min(hauteur, arrondi(1 - y)) };
}
