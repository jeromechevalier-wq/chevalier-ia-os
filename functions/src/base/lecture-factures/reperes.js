// Repères des factures d'achat (PR 12c-1, 19/12/2026) : où est écrit, sur le PDF, chaque ligne lue, le numéro de chaque bon de livraison et la ligne où le chantier est identifié.
// Module PUR : il reçoit les pages avec positions (`lirePdf(..., { positions: true }).pages_positionnees`), les lignes enregistrées et les bons de l'extraction, et rend la liste des cadres à ranger
// ([{ nature, position, page, x, y, largeur, hauteur }], fractions de la page). Aucun appel, aucune base, aucun texte rendu : seulement des positions.
// RÈGLE D'OR : « un faux cadre est pire que pas de cadre ». Un repère n'est donné que si UNE SEULE rangée de tout le PDF convient ; zéro ou plusieurs : aucun repère (jamais « celle d'après la précédente »).
// Mêmes règles de lecture que `bons-livraison.js` (première cellule = référence, montant HT sur la rangée, en-têtes de bons) : on en importe les briques, sans les modifier.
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

/** Toutes les rangées du PDF, dans l'ordre : { page (à partir de 1), morceaux, texte (« a | b | c », comme `rangsDePage`), n (norm) }. */
function rangees(pages) {
  const sortie = [];
  (pages ?? []).forEach((rangs, p) => {
    for (const morceaux of rangs ?? []) {
      const texte = morceaux.map((m) => m.t).join(' | ');
      sortie.push({ page: p + 1, morceaux, texte, n: norm(texte), premiere: norm(texte.split(' | ')[0]) });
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

const porteMontant = (texte, v) => v !== null && v !== undefined && v !== '' && Number.isFinite(Number(v)) && Number(v) !== 0 && nombresDe(texte).some((x) => Math.abs(x - Math.abs(Number(v))) < 0.005);

// Un préfixe code devant la désignation (« CHON1 : Honoraires… », « PA LVC : … ») est écrit dans le Factur-X mais pas sur le PDF imprimé.
const RE_PREFIXE_CODE = /^[A-Z0-9][A-Z0-9 ./-]{0,11}\s:\s+/;
const TAUX_TVA = [0.055, 0.1, 0.2];
/** Le taux de TVA de la facture (5,5, 10 ou 20 % seulement, à 1 centime près), déduit de montant_tva / montant_ht de l'extraction ; sinon null (aucun repli TTC). */
export function tauxDeLaFacture(extraction) {
  if (extraction?.montant_ht === null || extraction?.montant_ht === undefined || extraction?.montant_tva === null || extraction?.montant_tva === undefined) return null;
  const ht = Number(extraction.montant_ht), tva = Number(extraction.montant_tva);
  if (!Number.isFinite(ht) || !Number.isFinite(tva) || ht <= 0) return null;
  return TAUX_TVA.find((t) => Math.abs(Math.round(ht * t * 100) - Math.round(tva * 100)) <= 1) ?? null;
}

/** Les rangées qui peuvent être CETTE ligne (jamais un en-tête de bon, un report ou un total de page). `taux` : taux de TVA de la facture (repli TTC), ou null. */
function candidates(rs, entetes, l, taux = null) {
  const ref = norm(l.reference_fournisseur);
  const aMontant = l.montant_ht !== null && l.montant_ht !== undefined && l.montant_ht !== '';
  const libre = (r, i) => !entetes[i] && !RE_REPORT.test(r.n);
  if (ref.length >= 3) {
    return rs.filter((r, i) => {
      if (!libre(r, i)) return false;
      if (!(r.premiere === ref || r.premiere.startsWith(`${ref} `))) return false;
      // Le montant d'abord ; à défaut de montant sur la ligne, la quantité (jamais la quantité si le montant existe : « 1 » est partout).
      return aMontant ? porteMontant(r.texte, l.montant_ht) : porteMontant(r.texte, l.quantite);
    });
  }
  // Sans référence : la désignation (jamais la quantité seule). D'abord telle que lue ; à défaut, sans son préfixe code. Montant HT d'abord ; le TTC seulement si le HT ne trouve aucune rangée.
  const brute = String(l.designation ?? '');
  const formes = [norm(brute)];
  if (RE_PREFIXE_CODE.test(brute)) formes.push(norm(brute.replace(RE_PREFIXE_CODE, '')));
  const trouver = (des, montant) => (des.length >= 6 && Number.isFinite(montant) ? rs.filter((r, i) => libre(r, i) && r.n.includes(des) && porteMontant(r.texte, montant)) : []);
  const ht = aMontant ? Number(l.montant_ht) : NaN;
  for (const des of formes) { const c = trouver(des, ht); if (c.length) return c; }
  if (taux && Number.isFinite(ht) && ht > 0) {
    const ttc = Math.round(ht * (1 + taux) * 100) / 100;
    // Repli TTC : le HT ne trouve aucune rangée ; la désignation reste exigée ; une seule rangée (sinon aucun repère).
    for (const des of formes) { const c = trouver(des, ttc); if (c.length) return c; }
  }
  return [];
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
  const sortie = [];
  const poser = (nature, position, cadre) => { if (cadre) sortie.push({ nature, position, ...cadre }); };
  // 1. Les lignes : une seule rangée du PDF entier doit convenir.
  for (const l of lignes) {
    if (l.ajoutee_a_la_main) continue;
    const c = candidates(rs, entetes, l, taux);
    if (c.length === 1) poser('ligne', Number(l.position), cadreDeRangee(c[0]));
  }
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
