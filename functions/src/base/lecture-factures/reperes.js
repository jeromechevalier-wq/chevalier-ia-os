// Repères des factures d'achat (PR 12c-1, 19/12/2026) : où est écrit, sur le PDF, chaque ligne lue, le numéro de chaque bon de livraison et la ligne où le chantier est identifié.
// Module PUR : il reçoit les pages avec positions (`lirePdf(..., { positions: true }).pages_positionnees`), les lignes enregistrées et les bons de l'extraction, et rend la liste des cadres à ranger
// ([{ nature, position, page, x, y, largeur, hauteur }], fractions de la page). Aucun appel, aucune base, aucun texte rendu : seulement des positions.
// RÈGLE D'OR : « un faux cadre est pire que pas de cadre ». Un repère n'est donné que si UNE SEULE rangée de tout le PDF convient ; zéro ou plusieurs : aucun repère (jamais « celle d'après la précédente »).
// Mêmes règles de lecture que `bons-livraison.js` (référence = première cellule, ou deuxième après un numéro de ligne, montant HT sur la rangée, en-têtes de bons) : on en importe les briques, sans les modifier.
import { norm, nombresDe, enteteDeBon, RE_FIN_DE_BLOC } from './bons-livraison.js';

const arrondi = (v) => Math.round(v * 10000) / 10000;
const compact = (s) => norm(s).replace(/ /g, '');
const cts = (v) => (v === null || v === undefined || v === '' ? null : Math.round(Number(v) * 100));
// Une rangée de report ou de total de page n'est JAMAIS une ligne (le mot « total » seul n'exclut rien : une désignation peut le contenir).
const RE_REPORT = /^(report|total page|total a reporter|a reporter|sous total page)\b/;

/**
 * Copie, côté serveur, de `lectureQuiColle` de l'écran (js/modules/achatsfactures/lignes-facture.js) et de l'assistant (assistant-achats.js) : l'analyse n'est valable que si les lignes
 * enregistrées sont encore celles qu'elle a lues (même nombre, même montant HT LU à chaque position, lignes ajoutées à la main ignorées). Un test compare les trois sur les mêmes jeux.
 */
export function lectureQuiColle(extraction, toutes) {
  const lues = extraction?.lignes_lues;
  const lignes = Array.isArray(toutes) ? toutes.filter((l) => !l.ajoutee_a_la_main) : null;
  const montantLu = (l) => (l.valeur_lue_montant_ht !== undefined ? l.valeur_lue_montant_ht : l.montant_ht);
  return Array.isArray(lues) && lignes && lues.length === lignes.length && lignes.every((l, i) => Number(l.position) === i + 1 && cts(montantLu(l)) === cts(lues[i])) ? extraction : null;
}

/** Toutes les rangées du PDF, dans l'ordre : { page (à partir de 1), morceaux, texte (« a | b | c », comme `rangsDePage`), n (norm), premiere / deuxieme (1re et 2e cellule, norm), premiereBrute (1re cellule telle que lue), suite (texte sans la 1re cellule) }. */
function rangees(pages) {
  const sortie = [];
  (pages ?? []).forEach((rangs, p) => {
    for (const morceaux of rangs ?? []) {
      const texte = morceaux.map((m) => m.t).join(' | ');
      sortie.push({ page: p + 1, morceaux, texte, n: norm(texte), premiere: norm(texte.split(' | ')[0]), deuxieme: norm(texte.split(' | ')[1] ?? ''), premiereBrute: (texte.split(' | ')[0] ?? '').trim(), suite: texte.split(' | ').slice(1).join(' | ') });
    }
  });
  return sortie;
}

/** Le cadre d'une rangée : l'union des cadres de ses morceaux (4 décimales, dans la page). Un morceau sans cadre (texte tourné) : aucun cadre. */
function cadreDeRangee(r) {
  if (!r.morceaux.length || r.morceaux.some((m) => !m.cadre)) return null;
  let x1 = 1, y1 = 1, x2 = 0, y2 = 0;
  for (const { cadre: c } of r.morceaux) {
    if (![c.x, c.y, c.l, c.h].every(Number.isFinite)) return null;
    x1 = Math.min(x1, c.x); y1 = Math.min(y1, c.y); x2 = Math.max(x2, c.x + c.l); y2 = Math.max(y2, c.y + c.h);
  }
  const x = arrondi(Math.max(0, x1)), y = arrondi(Math.max(0, y1));
  const largeur = arrondi(Math.min(x2, 1) - x), hauteur = arrondi(Math.min(y2, 1) - y);
  if (!(largeur > 0) || !(hauteur > 0) || x > 1 || y > 1) return null;
  return { page: r.page, x, y, largeur: Math.min(largeur, arrondi(1 - x)), hauteur: Math.min(hauteur, arrondi(1 - y)) };
}

// `cellulesDecimales` lit aussi le moins final (« 40,32- ») que `nombresDe` ne comprend pas.
const porteMontant = (texte, v) => v !== null && v !== undefined && v !== '' && Number.isFinite(Number(v)) && Number(v) !== 0
  && (nombresDe(texte).some((x) => Math.abs(x - Math.abs(Number(v))) < 0.005) || cellulesDecimales(texte).some((x) => Math.abs(Math.abs(x) - Math.abs(Number(v))) < 0.005));

// Un préfixe code devant la désignation (« ABC1 : Honoraires… », « XY ZZ : … ») est écrit dans le Factur-X mais pas sur le PDF imprimé.
const RE_PREFIXE_CODE = /^[A-Z0-9][A-Z0-9 ./-]{0,11}\s:\s+/;
const TAUX_TVA = [0.055, 0.1, 0.2];
const centimes = (v) => Math.round(Number(v) * 100);
const nombreOuNull = (v) => (v === null || v === undefined || v === '' || !Number.isFinite(Number(v)) ? null : Number(v));
/** Le taux de TVA de la facture (5,5, 10 ou 20 %, à 1 centime près), déduit de montant_tva / montant_ht de l'extraction ; seulement si UN SEUL des trois convient (sinon null : aucun repli TTC). */
export function tauxDeLaFacture(extraction) {
  const ht = nombreOuNull(extraction?.montant_ht), tva = nombreOuNull(extraction?.montant_tva);
  if (ht === null || tva === null || ht <= 0) return null;
  const ok = TAUX_TVA.filter((t) => Math.abs(centimes(ht * t) - centimes(tva)) <= 1);
  return ok.length === 1 ? ok[0] : null;
}
/** Le taux à utiliser pour le repli TTC d'UNE ligne : celui de la ligne s'il est connu ET égal à celui de la facture ; sinon seulement si HT + TVA = TTC et qu'aucune ligne n'a un autre taux. */
function tauxPourLigne(l, taux, extraction, lignes) {
  if (taux === null) return null;
  const mien = nombreOuNull(l.taux_tva);
  if (mien !== null) return Math.abs(mien - taux * 100) < 0.01 ? taux : null;
  const ht = nombreOuNull(extraction?.montant_ht), tva = nombreOuNull(extraction?.montant_tva), ttc = nombreOuNull(extraction?.montant_ttc);
  if (ttc === null || Math.abs(centimes(ht) + centimes(tva) - centimes(ttc)) > 1) return null;
  const connus = lignes.filter((x) => !x.ajoutee_a_la_main).map((x) => nombreOuNull(x.taux_tva)).filter((t) => t !== null);
  return connus.every((t) => Math.abs(t - taux * 100) < 0.01) ? taux : null;
}
/** Le TTC doit être le MONTANT de la rangée : son dernier nombre (jamais un prix unitaire ou une quantité au milieu de la rangée). */
const porteTTC = (texte, ttc) => { const n = nombresDe(texte); return n.length > 0 && Math.abs(n[n.length - 1] - ttc) < 0.005; };

/** Les rangées qui peuvent être CETTE ligne (jamais un en-tête de bon, un report ou un total de page). `repli` : { taux, autresHT (centimes des montants HT des AUTRES lignes) } pour le repli TTC, ou null. */
function candidates(rs, entetes, l, repli = null, toutes = null) {
  const ref = norm(l.reference_fournisseur);
  const aMontant = l.montant_ht !== null && l.montant_ht !== undefined && l.montant_ht !== '';
  const libre = (r, i) => !entetes[i] && !RE_REPORT.test(r.n);
  if (ref.length >= 3) {
    // Montant nul (validé le 20/12, durci à la relecture) : la référence ne doit apparaître que sur UNE rangée du PDF, le DERNIER décimal de cette rangée vaut 0, et aucune autre ligne lue ne porte la même
    // référence avec un montant non nul présent sur cette rangée (sinon c'est la rangée de l'autre ligne : colonne de remise ou de quantité à 0,00).
    if (aMontant && Number(l.montant_ht) === 0) {
      const memes = rs.filter((r, i) => libre(r, i) && (r.premiere === ref || r.premiere.startsWith(`${ref} `) || (/^\d{1,3}\.?$/.test(r.premiereBrute) && (r.deuxieme === ref || (/\p{L}/u.test(ref) && r.deuxieme.startsWith(`${ref} `))))));
      if (memes.length !== 1) return [];
      const dernier = dernierDecimalSigne(memes[0].texte);
      if (dernier === null || Math.abs(dernier) > 0.0049) return [];
      const payante = (toutes ?? []).some((x) => x !== l && norm(x.reference_fournisseur) === ref && nombreOuNull(x.montant_ht) !== null && nombreOuNull(x.montant_ht) !== 0 && porteMontant(memes[0].texte, x.montant_ht));
      return payante ? [] : memes;
    }
    return rs.filter((r, i) => {
      if (!libre(r, i)) return false;
      // La référence est la première cellule ; ou la deuxième quand la première est un numéro de ligne (1 à 3 chiffres, point final permis : « 1 », « 012 », « 3. »).
      // Dans ce second cas : égalité stricte si la référence est toute en chiffres (« 100 » n'est pas le prix « 100,00 »), et le montant (ou la quantité) se cherche SANS le numéro de ligne.
      const enPremier = r.premiere === ref || r.premiere.startsWith(`${ref} `);
      if (enPremier) return aMontant ? porteMontant(r.texte, l.montant_ht) : porteMontant(r.texte, l.quantite);
      const avecLettre = /\p{L}/u.test(ref);
      const apresNumero = /^\d{1,3}\.?$/.test(r.premiereBrute) && (r.deuxieme === ref || (avecLettre && r.deuxieme.startsWith(`${ref} `)));
      if (!apresNumero) return false;
      return aMontant ? porteMontant(r.suite, l.montant_ht) : porteMontant(r.suite, l.quantite);
    });
  }
  // Sans référence : la désignation (jamais la quantité seule). D'abord telle que lue ; à défaut, sans son préfixe code. Montant HT d'abord ; le TTC seulement si le HT ne trouve aucune rangée.
  const brute = String(l.designation ?? '');
  const formes = [norm(brute)];
  if (RE_PREFIXE_CODE.test(brute)) formes.push(norm(brute.replace(RE_PREFIXE_CODE, '')));
  const trouver = (des, montant, porte) => (des.length >= 6 && Number.isFinite(montant) ? rs.filter((r, i) => libre(r, i) && r.n.includes(des) && porte(r.texte, montant)) : []);
  const ht = aMontant ? Number(l.montant_ht) : NaN;
  for (const des of formes) { const c = trouver(des, ht, porteMontant); if (c.length) return c; }
  if (repli?.taux && Number.isFinite(ht) && ht > 0) {
    const ttc = Math.round(ht * (1 + repli.taux) * 100) / 100;
    // Repli TTC : le HT ne trouve aucune rangée ; la désignation reste exigée ; jamais si ce TTC est le montant HT d'une autre ligne (la rangée serait la sienne).
    if (repli.autresHT.has(centimes(ttc))) return [];
    for (const des of formes) { const c = trouver(des, ttc, porteTTC); if (c.length) return c; }
  }
  return [];
}

// Correctif S (signe) : les valeurs décimales d'une rangée, avec leur signe. Le moins peut être « - », le moins typographique « − » (U+2212), devant ou derrière (« 40,32- »).
const cellulesDecimales = (texte) => {
  const sortie = [];
  for (const c of texte.split(' | ')) {
    const m = c.trim().replace(/\s/g, '').replace(/[\u2212\u2013\u2012]/g, '-').match(/^(-?)(\d+[.,]\d+)(-?)(?:€|eur)?$/i);
    if (m) sortie.push((m[1] || m[3] ? -1 : 1) * Number(m[2].replace(',', '.')));
  }
  return sortie;
};
/** Le dernier décimal de la rangée, avec son signe ; null s'il n'y en a pas. */
function dernierDecimalSigne(texte) {
  const d = cellulesDecimales(texte);
  return d.length ? d[d.length - 1] : null;
}
const egal = (a, b) => Math.abs(a - b) < 0.005;
/**
 * La colonne « montant » est PROUVÉE quand au moins une ligne à candidat unique (avant S) a son dernier décimal égal à son HT signé, et qu'aucune ligne à candidat unique ne dit le contraire.
 * Sans cette preuve, le dernier décimal peut être un TTC, un total ou une remise : S ne sert alors qu'à écarter le signe contraire.
 */
function colonneMontantProuvee(aLire, base) {
  let pour = false, contre = false;
  for (const l of aLire) {
    const c = base.get(l), ht = nombreOuNull(l.montant_ht);
    if (c.length !== 1 || ht === null) continue;
    const d = dernierDecimalSigne(c[0].texte);
    if (d === null) continue;
    if (egal(d, ht)) pour = true; else contre = true;
  }
  return pour && !contre;
}
/** S : quand plusieurs rangées conviennent. Colonne prouvée : ne garder que celles dont le dernier décimal égale le HT AVEC SON SIGNE. Sinon : écarter seulement celles dont le dernier décimal vaut exactement -HT. Jamais de liste vide. */
function departagerParSigne(c, l, prouvee) {
  const ht = nombreOuNull(l.montant_ht);
  if (c.length < 2 || ht === null || ht === 0) return c;
  const gardees = prouvee
    ? c.filter((r) => { const d = dernierDecimalSigne(r.texte); return d !== null && egal(d, ht); })
    : c.filter((r) => { const d = dernierDecimalSigne(r.texte); return !(d !== null && egal(d, -ht)); });
  return gardees.length ? gardees : c;
}
/** B4 : une rangée qui porte une cellule égale à -HT et aucune égale à +HT est celle de la ligne de signe contraire. */
function ecarterSigneContraire(c, l) {
  const ht = nombreOuNull(l.montant_ht);
  if (ht === null || ht === 0) return c;
  return c.filter((r) => { const v = cellulesDecimales(r.texte); return !(v.some((x) => egal(x, -ht)) && !v.some((x) => egal(x, ht))); });
}

// Correctif F (désignation par mots) : seulement si la référence ne donne aucune rangée.
const MOTS_VIDES = new Set(['de', 'du', 'des', 'la', 'le', 'les', 'et', 'un', 'une', 'a', 'au', 'aux', 'en', 'pour', 'sur', 'par', 'avec']);
const motsSignificatifs = (texte) => [...new Set(norm(texte).split(' ').filter((m) => m.length >= 3 && !MOTS_VIDES.has(m)))];
const RE_TOTAL = /^(sous total|total)\b/;
/** Cette cellule ressemble à une référence : un seul mot, au moins 3 caractères, au moins un chiffre (« ZZZ-9 », « 4512A »). */
const ressembleAReference = (cellule) => /^\S{3,}$/.test(String(cellule).trim()) && /\d/.test(cellule);
/**
 * Les rangées qui portent TOUS les mots significatifs de la désignation (3 lettres ou plus, sans mots vides), avec le HT pour DERNIER décimal ; à rendre seulement si UNE seule rangée convient.
 * Au moins 3 mots, ou 2 mots qui font toute la désignation d'une cellule de la rangée. Jamais un total ou sous-total ; si la ligne a une référence, jamais une rangée qui commence par une autre référence.
 */
function candidatesParMots(rs, entetes, l) {
  const ht = nombreOuNull(l.montant_ht);
  const mots = motsSignificatifs(l.designation);
  if (mots.length < 2 || ht === null || ht === 0) return [];
  const aRef = norm(l.reference_fournisseur).length > 0;
  const trouvees = rs.filter((r, i) => {
    if (entetes[i] || RE_REPORT.test(r.n) || RE_TOTAL.test(r.n)) return false;
    if (!mots.every((m) => ` ${r.n} `.includes(` ${m} `))) return false;
    const d = dernierDecimalSigne(r.texte);
    if (d === null || !egal(d, ht)) return false;
    const cellules = r.texte.split(' | ');
    if (aRef && (ressembleAReference(cellules[0]) || (/^\d{1,3}\.?$/.test(cellules[0].trim()) && ressembleAReference(cellules[1] ?? '')))) return false;
    if (mots.length >= 3) return true;
    return cellules.some((c) => { const w = motsSignificatifs(c); return w.length === mots.length && mots.every((m) => w.includes(m)); });
  });
  return trouvees.length === 1 ? trouvees : [];
}
/** Le PDF est un relevé de plusieurs factures (« relevé de factures », ou au moins deux numéros de facture différents) : l'ordre des lignes n'y est pas celui d'une seule facture. */
function estUnReleve(rs) {
  if (rs.some((r) => /\breleve de factures?\b/.test(r.n))) return true;
  const numeros = new Set();
  for (const r of rs) for (const m of r.n.matchAll(/\bfacture (?:n|no|numero) (?:[a-z]+ )?([a-z0-9]*\d[a-z0-9]*)/g)) numeros.add(m[1]);
  return numeros.size >= 2;
}

/**
 * Correctif O (ordre) : les lignes de la facture sont dans l'ordre du PDF. `choix` : [{ l, rangees: [indices dans rs, croissants] }] pour les lignes qui ont au moins une rangée candidate, dans l'ordre des positions.
 * Une ligne n'est posée que si TOUTES les solutions complètes strictement croissantes (une rangée par ligne, de plus en plus bas) lui donnent la même rangée ; aucune solution : rien. Rend Map(ligne -> indice de rangée).
 */
function appariementParOrdre(choix) {
  const n = choix.length, avant = [], apres = new Array(n);
  for (let i = 0; i < n; i += 1) {
    const plancher = i === 0 ? -1 : Math.min(...avant[i - 1]);
    avant[i] = new Set(choix[i].rangees.filter((r) => r > plancher));
    if (!avant[i].size) return new Map();
  }
  for (let i = n - 1; i >= 0; i -= 1) {
    const plafond = i === n - 1 ? Infinity : Math.max(...apres[i + 1]);
    apres[i] = new Set(choix[i].rangees.filter((r) => r < plafond));
  }
  const sortie = new Map();
  for (let i = 0; i < n; i += 1) {
    const possibles = [...avant[i]].filter((r) => apres[i].has(r));
    if (possibles.length === 1) sortie.set(choix[i].l, possibles[0]);
  }
  return sortie;
}

/**
 * Les repères d'une facture. `lignes` : [{ position, reference_fournisseur, designation, quantite, montant_ht (valeur LUE), ajoutee_a_la_main }] ; `bons` : `extraction.bons` ;
 * `extraction` : si elle porte `lignes_lues` et que les lignes ne collent plus, rien (même règle que l'écran). Les lignes ajoutées à la main n'ont jamais de repère.
 * Rend [{ nature: 'ligne' | 'bl' | 'chantier', position, page, x, y, largeur, hauteur }] ; [] si rien de sûr.
 */
export function repererFacture({ pages, lignes, bons = [], extraction = null }) {
  if (!Array.isArray(pages) || !pages.length || !Array.isArray(lignes) || !lignes.length) return [];
  const colle = lectureQuiColle(extraction, lignes);
  if (Array.isArray(extraction?.lignes_lues) && !colle) return [];
  const rs = rangees(pages);
  if (!rs.length) return [];
  const entetes = rs.map((r) => enteteDeBon(r.texte));
  const taux = tauxDeLaFacture(extraction);
  const aLire = lignes.filter((l) => !l.ajoutee_a_la_main);
  const sortie = [];
  const poser = (nature, position, cadre) => { if (cadre) sortie.push({ nature, position, ...cadre }); };
  // 1. Les lignes : une seule rangée du PDF entier doit convenir, ET cette rangée ne doit convenir qu'à UNE seule ligne (sinon aucune des deux n'a de repère : un faux cadre est pire que pas de cadre).
  //    Après la recherche normale : S (signe) sur les cas ambigus, F (mots de la désignation) si la référence ne donne rien, puis O (ordre des lignes) pour départager ce qui reste.
  const base = new Map();
  for (const l of aLire) {
    const tl = tauxPourLigne(l, taux, extraction, lignes);
    const autresHT = new Set(aLire.filter((x) => x !== l && nombreOuNull(x.montant_ht) !== null).map((x) => centimes(x.montant_ht)));
    let c = candidates(rs, entetes, l, tl ? { taux: tl, autresHT } : null, aLire);
    if (!c.length) c = candidatesParMots(rs, entetes, l);
    base.set(l, c);
  }
  const prouvee = colonneMontantProuvee(aLire, base);
  const cands = new Map();
  for (const l of aLire) cands.set(l, ecarterSigneContraire(departagerParSigne(base.get(l), l, prouvee), l));
  const posees = new Map();
  const comptes = new Map();
  for (const c of cands.values()) if (c.length === 1) comptes.set(c[0], (comptes.get(c[0]) ?? 0) + 1);
  for (const [l, c] of cands) if (c.length === 1 && comptes.get(c[0]) === 1) posees.set(l, c[0]);
  // O n'agit que sur UNE facture dont les positions de lignes sont toutes différentes (jamais sur un relevé de plusieurs factures).
  const positionsUniques = new Set(aLire.map((l) => Number(l.position))).size === aLire.length && aLire.every((l) => Number.isFinite(Number(l.position)));
  const choix = !positionsUniques || estUnReleve(rs) ? [] : aLire.filter((l) => cands.get(l).length > 0).sort((x, y) => Number(x.position) - Number(y.position))
    .map((l) => ({ l, rangees: cands.get(l).map((r) => rs.indexOf(r)).sort((x, y) => x - y) }));
  const dejaDonnees = new Set(posees.values());
  for (const [l, i] of appariementParOrdre(choix)) if (!posees.has(l) && !dejaDonnees.has(rs[i])) { posees.set(l, rs[i]); dejaDonnees.add(rs[i]); }
  for (const [l, r] of posees) poser('ligne', Number(l.position), cadreDeRangee(r));
  // 2. Les bons : l'en-tête dont le numéro est celui du bon (un seul dans tout le PDF), puis la rangée du chantier dans le bloc de ce bon.
  const parNumero = (b) => rs.map((_, i) => i).filter((i) => entetes[i]?.numero && compact(entetes[i].numero) === compact(b.numero));
  const positions = new Set(lignes.filter((l) => !l.ajoutee_a_la_main).map((l) => Number(l.position)));
  // Les bons ne servent que si l'analyse permet de dire que les lignes sont encore celles lues (comme l'écran).
  for (const b of colle && Array.isArray(bons) ? bons : []) {
    if (!b || typeof b.numero !== 'string' || !compact(b.numero) || !Number.isInteger(b.premiere_ligne) || !positions.has(b.premiere_ligne)) continue;
    const hits = parNumero(b);
    if (hits.length !== 1) continue;
    const debut = hits[0];
    poser('bl', b.premiere_ligne, cadreDeRangee(rs[debut]));
    const chantier = norm(b.chantier);
    if (!chantier) continue;
    let fin = rs.length;
    for (let i = debut + 1; i < rs.length; i += 1) if (entetes[i] || RE_FIN_DE_BLOC.test(rs[i].n)) { fin = i; break; }
    const dans = rs.slice(debut, fin).filter((r) => ` ${r.n} `.includes(` ${chantier} `));
    if (dans.length === 1) poser('chantier', b.premiere_ligne, cadreDeRangee(dans[0]));
  }
  return sortie;
}
