// Rangées d'un SCAN lues par OCR (PR « OCR des scans », 22/12/2026) : module PUR (aucune base, aucun réseau, aucune bibliothèque), testé seul.
// Il reçoit des MOTS posés sur la page (texte + boîte en fractions de la page, quelle que soit la source : OCR du serveur ou modèle de vision) et rend :
//   1. `rangeesDeMots` : les mots regroupés en rangées de morceaux, au format `pages_positionnees` des PDF à texte ({ t, cadre: { x, y, l, h } }), pour que `repererFacture` s'en serve tel quel ;
//   2. `cadresParMontant` : pour les lignes qu'il n'a pas repérées, la rangée qui porte le MONTANT HT de la ligne et une preuve qu'elle est bien la sienne (référence, mot de la désignation ou prix unitaire).
// RÈGLE D'OR (héritée de la 12c) : un faux cadre est pire que pas de cadre. Une ligne n'a de cadre que si UNE seule rangée convient (ou, pour des lignes jumelles, si l'ordre les départage sans doute).
import { norm } from './bons-livraison.js';
import { estEcoContribution } from './eco-contribution.js';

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

/** Les rangées des pages, dans l'ordre de lecture, sans celles qui sont sous la première rangée des totaux de leur page (`tout` : celles-là aussi). */
function rangeesAvantTotaux(pages, tout = false) {
  const rs = [];
  pages.forEach((rangs, p) => {
    let sousLesTotaux = false;
    (rangs ?? []).forEach((morceaux, i) => {
      if (!Array.isArray(morceaux) || !morceaux.length) return;
      const texte = morceaux.map((m) => m.t).join(' | ');
      const n = norm(texte);
      // Un en-tête de colonne (« Montant HT ») n'ouvre pas les totaux : il faut un montant sur la rangée.
      if (!tout && !sousLesTotaux && RE_DEBUT_TOTAUX.test(n) && morceaux.some((m) => decimauxDuTexte(m.t).length)) sousLesTotaux = true;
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
 * Puis un second passage pour les lignes sans aucune rangée candidate (`secondPassage` ; `ttc` : le total TTC lu de la facture, facultatif).
 * Rend [{ nature: 'ligne', position, page, x, y, largeur, hauteur }].
 */
export function cadresParMontant({ pages, lignes, dejaPosees = new Set(), rangeesPrises = new Set(), ttc = null }) {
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
  const sansRangee = aLire.filter((l) => !cands.get(l).length);
  for (const [l, r] of secondPassage({ rs, lignes, sansRangee, libres: (r) => !rangeesPrises.has(r.cle) && !voulue.has(r.cle), ttc: ttc === null ? NaN : Math.abs(Number(ttc)) })) poser(l, r);
  return sortie.sort((a, b) => a.position - b.position);
}

/** Les mots de règlement qu'une vraie ligne peut porter dans son libellé (« Échéance de facturation du … », « Versement d'acompte … »). Jamais « total », « TVA », « report ». */
const RE_REGLEMENT = /(?:^| )(?:acompte|reglement|echeance|solde|escompte)(?= |$)/g;
const nettoye = (x) => x.replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N}]+$/gu, '');
const motsBruts = (t) => String(t ?? '').toLowerCase().split(/[\s|]+/).map(nettoye).filter(Boolean);
/** Une rangée est-elle interdite à CETTE ligne ? Oui pour tout mot de total ou de règlement, sauf un mot de règlement écrit aussi dans la désignation de la ligne. */
function interdite(r, l) {
  if (!RE_PAS_UNE_LIGNE.test(r.n)) return false;
  const des = ` ${designationDuDocument(l.designation)} `;
  return RE_PAS_UNE_LIGNE.test(r.n.replace(RE_REGLEMENT, (m) => (des.includes(` ${m.trim()} `) ? ' ' : m)).replace(/ +/g, ' ').trim());
}
/** Hauteur de page, au plus, entre une désignation seule sur sa rangée et la rangée du montant, écrite une ou deux rangées plus bas. */
const ECART_LIBELLE_MAX = 0.05;
/**
 * SECOND PASSAGE (23/12/2026) : seulement pour les lignes qui n'ont AUCUNE rangée par la règle du montant (`sansRangee`), et seulement sur des rangées que personne ne veut (`libres`). Trois preuves, chacune entière :
 *   1. un mot de règlement écrit dans la désignation elle-même (« Échéance de facturation du 10/04 ») n'écarte plus la rangée, si elle porte le montant, deux mots de preuve au moins, et tous les codes et dates de la désignation ;
 *   2. la désignation ENTIÈRE est seule sur sa rangée, sans montant, et le montant est une ou deux rangées plus bas (devis d'avancement) : le cadre est celui de la rangée du montant ;
 *   3. facture d'UNE seule ligne imprimée en TTC : la rangée porte la désignation entière et finit par le total TTC lu de la facture.
 * Une seule rangée pour la ligne, une seule ligne pour la rangée ; sinon rien. Rend [[ligne, rangée]].
 */
function secondPassage({ rs, lignes, sansRangee, libres, ttc }) {
  const choix = new Map();
  const seule = lignes.filter((l) => l && !estEcoContribution(l.designation)).length === 1;
  for (const l of sansRangee) {
    if (estEcoContribution(l.designation)) continue;
    const des = designationDuDocument(l.designation);
    const ht = Math.abs(Number(l.montant_ht));
    const permises = rs.filter((r) => libres(r) && !interdite(r, l));
    const aMontant = permises.filter((r) => r.jetons.some((j) => egal(j.v, ht)));
    const mots = motsPreuve(designationDuDocument(l.designation));
    const codes = motsBruts(String(l.designation ?? '').replace(/\([^)]*\)/g, ' ')).filter((x) => x.length >= 4 && /\d/.test(x));
    let c = aMontant.filter((r) => RE_PAS_UNE_LIGNE.test(r.n) && mots.filter((m) => ` ${r.n} `.includes(` ${m} `)).length >= 2 && codes.every((x) => motsBruts(r.texte).includes(x)));
    if (!c.length && des.length >= 10) {
      const libelles = rs.filter((r) => r.n === des);
      if (libelles.length === 1 && !libelles[0].jetons.length) {
        const i = rs.indexOf(libelles[0]);
        const y = (r) => r.morceaux[0].cadre?.y ?? NaN;
        const dessous = rs.slice(i + 1, i + 3).filter((r) => r.page === rs[i].page && Math.abs(y(r) - y(rs[i])) <= ECART_LIBELLE_MAX);
        const k = dessous.findIndex((r) => aMontant.includes(r));
        // Entre les deux, jamais la désignation d'une autre ligne ; et le montant n'est écrit sur aucune autre rangée permise.
        if (k >= 0 && aMontant.length === 1 && !dessous.slice(0, k + 1).some((r) => lignes.some((x) => x !== l && designationDuDocument(x.designation).length >= 6 && r.n.includes(designationDuDocument(x.designation))))) c = [dessous[k]];
      }
    }
    if (!c.length && seule && des.length >= 10 && Number.isFinite(ttc) && ttc > 0 && !egal(ttc, ht)) c = permises.filter((r) => ` ${r.n} `.includes(` ${des} `) && r.jetons.length && egal(r.jetons.at(-1).v, ttc));
    if (c.length === 1) choix.set(l, c[0]);
  }
  const voulues = [...choix.values()];
  return [...choix].filter(([, r]) => voulues.filter((x) => x === r).length === 1);
}

// --- Lignes JUMELLES : le même article, au même montant, plusieurs fois sur la facture (par exemple sur deux bons) ---

/** Les groupes de lignes jumelles : même montant au centime, et même désignation (sans l'ajout entre parenthèses) ou même référence. Jamais une ligne à 0 €, une éco-contribution, ni une ligne ajoutée à la main. */
export function groupesDeJumelles(lignes) {
  const L = lignesOrdonnees(lignes);
  const groupes = [];
  const pareil = (a, b) => cts(a.montant_ht) === cts(b.montant_ht) && ((compact(designationSansAjout(a)).length >= 4 && compact(designationSansAjout(a)) === compact(designationSansAjout(b)))
    || (compact(a.reference_fournisseur).length >= 3 && compact(a.reference_fournisseur) === compact(b.reference_fournisseur)));
  for (const l of L) {
    const siens = groupes.filter((g) => g.some((x) => pareil(x, l)));
    if (!siens.length) { groupes.push([l]); continue; }
    siens[0].push(l);
    for (const g of siens.slice(1)) { siens[0].push(...g); groupes.splice(groupes.indexOf(g), 1); }
  }
  return groupes.filter((g) => g.length > 1).map((g) => g.sort((a, b) => Number(a.position) - Number(b.position)));
}
const designationSansAjout = (l) => String(l.designation ?? '').replace(/\([^)]*\)/g, ' ');
const lignesOrdonnees = (lignes) => (Array.isArray(lignes) ? lignes : []).filter((l) => l && !l.ajoutee_a_la_main && Number.isFinite(Number(l.montant_ht)) && Number(l.montant_ht) !== 0 && !estEcoContribution(l.designation))
  .sort((a, b) => Number(a.position) - Number(b.position));
/** Les lignes d'un groupe, réunies par « entre-deux » : la même ligne encadrée juste avant et la même juste après (les jumelles ne bornent rien). `place(position)` : le rang de lecture du cadre, ou null. */
function entreDeux(groupe, L, place) {
  const paquets = new Map();
  for (const l of groupe) {
    const bornes = L.filter((x) => !groupe.includes(x) && place(Number(x.position)) !== null);
    const avant = bornes.filter((x) => Number(x.position) < Number(l.position)).at(-1);
    const apres = bornes.find((x) => Number(x.position) > Number(l.position));
    const cle = `${avant?.position ?? ''}|${apres?.position ?? ''}`;
    if (!paquets.has(cle)) paquets.set(cle, { debut: avant ? place(Number(avant.position)) : -Infinity, fin: apres ? place(Number(apres.position)) : Infinity, lignes: [] });
    paquets.get(cle).lignes.push(l);
  }
  return [...paquets.values()];
}
/** Deux montants lus qui ne diffèrent que d'UN chiffre (« 80,01 » pour « 80,00 ») : une faute de l'OCR possible. */
const unChiffrePres = (a, b) => { const x = a.toFixed(2), y = b.toFixed(2); return x.length === y.length && [...x].filter((ch, i) => ch !== y[i]).length === 1; };
/** Un prix unitaire écrit en entier dans un morceau, avec 2 à 5 décimales (« 1,8900 »). */
const portePrix = (r, prix) => r.morceaux.some((m) => /^\d+[.,]\d{2,5}$/.test(String(m.t).trim()) && Math.abs(Number(String(m.t).trim().replace(',', '.')) - prix) < 0.00005);
const memeRangee = (cadre, r) => {
  const c = cadreDeRangee(r);
  if (!c || c.page !== cadre.page) return 0;
  const l = Math.min(c.x + c.largeur, cadre.x + cadre.largeur) - Math.max(c.x, cadre.x), h = Math.min(c.y + c.hauteur, cadre.y + cadre.hauteur) - Math.max(c.y, cadre.y);
  return l > 0 && h > 0 ? (l * h) / Math.min(c.largeur * c.hauteur, cadre.largeur * cadre.hauteur) : 0;
};

/**
 * L'ORDRE DES LIGNES PRIME pour les jumelles (23/12/2026). Cause du faux cadre mesuré : l'OCR avait lu « 80,01 » sur la seconde rangée ; la première restait la seule au bon montant et allait à la ligne
 * dont la référence était bien lue, la SECONDE ; l'autre prenait ensuite la rangée restante. Ici, une fois tous les cadres choisis, chaque paquet de jumelles est relu entre ses voisines encadrées :
 *   - autant de rangées semblables que de jumelles dans cet entre-deux : la n-ième ligne a la n-ième rangée (un cadre déjà bon reste tel quel) ;
 *   - sinon : aucun cadre pour ces jumelles (« un doute = rien ») ;
 *   - une de ces rangées prouve aussi une autre ligne restée sans cadre, quel que soit son montant : aucun cadre non plus (la rangée est peut-être la sienne) ;
 *   - une rangée sous les totaux de sa page (récapitulatif) ne compte jamais ;
 *   - même référence mais désignations différentes (un numéro de contrat d'intérim, deux numéros de bon) : le contrôle peut retirer un cadre, jamais en ajouter ni en déplacer.
 * Rangée semblable : le montant et une preuve ; ou la référence (ou la désignation entière), le prix unitaire exact et un montant faux d'un seul chiffre. `deja` : jamais retirés ni déplacés ; s'ils
 * contredisent l'ordre, rien n'est ajouté à côté d'eux. Rend la liste des cadres.
 */
export function jumellesDansLOrdre({ pages, lignes, cadres, deja = [] }) {
  const groupes = groupesDeJumelles(lignes);
  if (!groupes.length || !Array.isArray(pages)) return cadres;
  const L = lignesOrdonnees(lignes);
  // Toutes les rangées servent à situer les cadres ; seules celles au-dessus des totaux de leur page peuvent être la rangée d'une jumelle (jamais un récapitulatif imprimé dessous).
  const rs = rangeesAvantTotaux(pages, true);
  const avantTotaux = new Set(rangeesAvantTotaux(pages).map((r) => r.cle));
  const rangDe = (c) => { let m = null, v = 0.5; rs.forEach((r, i) => { const x = memeRangee(c, r); if (x >= v && (m === null || x > v)) { m = i; v = x; } }); return m; };
  const deLigne = new Map(cadres.filter((c) => c.nature === 'ligne').map((c) => [Number(c.position), { c, rang: rangDe(c) }]));
  const place = (p) => deLigne.get(p)?.rang ?? null;
  const intouchables = new Set(deja);
  const retires = new Set();
  const ajoutes = [];
  for (const g of groupes) {
    const positions = new Set(g.map((l) => Number(l.position)));
    const prises = new Set([...deLigne].filter(([p]) => !positions.has(p)).map(([, x]) => x.rang));
    const ht = Math.abs(Number(g[0].montant_ht));
    const preuves = g.map(preuveDe);
    const refs = [...new Set(g.map((l) => compact(l.reference_fournisseur)).filter((x) => x.length >= 3))];
    const libelles = [...new Set(g.map((l) => designationDuDocument(l.designation)).filter((x) => x.length >= 6))];
    const memeLibelle = new Set(g.map((l) => compact(designationSansAjout(l)))).size === 1;
    const prix = [...new Set(g.map((l) => Math.abs(Number(l.prix_unitaire ?? l.pu))).filter((x) => Number.isFinite(x) && x > 0))];
    // Une AUTRE ligne, sans cadre (ou au cadre sans rangée), quel que soit son montant : si une rangée de l'entre-deux la prouve aussi, cette rangée est peut-être la sienne. Un doute = rien.
    // Seule exception : son montant n'est que le prix unitaire des jumelles ET son propre prix unitaire (le même article acheté une fois), la rangée finit par le montant des jumelles
    // et ne porte ce nombre qu'UNE fois. La rangée de l'autre ligne le porte deux fois (prix et montant) : elle reste la sienne, même si sa dernière colonne (un taux) vaut le montant des jumelles.
    const rivales = L.filter((x) => !positions.has(Number(x.position)) && place(Number(x.position)) === null).map((x) => {
      const prouve = preuveDe(x);
      const sien = Math.abs(Number(x.montant_ht));
      const achatUnique = cts(sien) !== cts(ht) && prix.some((v) => cts(v) === cts(sien)) && cts(x.prix_unitaire ?? x.pu) === cts(sien);
      return (r) => prouve(r) && !(achatUnique && montantDeFin(r) === cts(ht) && r.jetons.filter((j) => j.w !== -1 && egal(j.v, sien)).length === 1);
    });
    const semblable = (r) => g.some((l) => !interdite(r, l)) && (preuves.some((p) => p(r))
      || ((refs.some((x) => aLaReference(r, x)) || libelles.some((x) => ` ${r.n} `.includes(` ${x} `))) && prix.some((x) => portePrix(r, x)) && r.jetons.some((j) => unChiffrePres(j.v, ht))));
    const candidates = rs.map((r, i) => i).filter((i) => !prises.has(i) && avantTotaux.has(rs[i].cle) && semblable(rs[i]));
    for (const { debut, fin, lignes: ls } of entreDeux(g, L, place)) {
      const ici = candidates.filter((i) => i > debut && i < fin);
      const siens = ls.map((l) => deLigne.get(Number(l.position)) ?? null);
      const ailleurs = [...deLigne].some(([p, x]) => intouchables.has(x.c) && positions.has(p) && !ls.some((l) => Number(l.position) === p) && ici.includes(x.rang));   // la rangée d'une jumelle déjà rangée
      const accord = !ailleurs && ici.length === ls.length && !ici.some((i) => rivales.some((p) => p(rs[i]))) && siens.every((x, k) => !x || !intouchables.has(x.c) || x.rang === ici[k]);
      ls.forEach((l, k) => {
        if (siens[k] && (intouchables.has(siens[k].c) || (accord && siens[k].rang === ici[k]))) return;
        if (siens[k]) retires.add(siens[k].c);
        const cadre = accord && memeLibelle ? cadreDeRangee(rs[ici[k]]) : null;
        if (cadre) ajoutes.push({ nature: 'ligne', position: Number(l.position), ...cadre });
      });
    }
  }
  return retires.size || ajoutes.length ? [...cadres.filter((c) => !retires.has(c)), ...ajoutes] : cadres;
}

/** Un nombre écrit seul dans un mot (« 33,50 », « 5 »), en valeur absolue ; sinon null. */
const nombreSeul = (x) => (/^-?\d+(?:[.,]\d{1,5})?-?$/.test(x) ? Math.abs(Number(x.replace(/-/g, '').replace(',', '.'))) : null);
/** La quantité et le prix unitaire de la ligne sont-ils écrits sur la rangée, dans deux mots différents ? */
function porteLeCalcul(r, q, pu) {
  const nombres = r.texte.split(/[\s|]+/).map(nombreSeul).filter((v) => v !== null);
  const i = nombres.findIndex((v) => Math.abs(v - q) < 0.0005);
  return i >= 0 && nombres.some((v, k) => k !== i && Math.abs(v - pu) < 0.00005);
}
/**
 * LE SOUS-TOTAL PRIS POUR LA LIGNE (23/12/2026). Cause du faux cadre mesuré : l'OCR n'avait pas lu le montant sur la vraie rangée (« quantité | prix | ») ; le sous-total de la personne, dessous,
 * restait la seule rangée au bon montant, avec un mot de la désignation. Ici, pour une ligne dont quantité × prix unitaire fait le montant au centime : si la rangée encadrée porte le montant sans le
 * prix unitaire, et si une AUTRE rangée, que personne n'a, porte la quantité, le prix unitaire et une preuve de la ligne (référence ou mot de la désignation), c'est elle la rangée de la ligne ;
 * s'il y en a plusieurs : aucun cadre. Deux lignes au même calcul : rien ne bouge ici. Jamais une rangée de totaux, ni sous les totaux. `deja` : jamais touchés. Rend la liste des cadres (la même si rien ne change).
 */
export function rangeeDuCalcul({ pages, lignes, cadres, deja = [] }) {
  if (!Array.isArray(pages)) return cadres;
  const intouchables = new Set(deja);
  const rs = rangeesAvantTotaux(pages);
  const deLigne = cadres.filter((c) => c.nature === 'ligne');
  const surLaRangee = (r) => deLigne.filter((c) => memeRangee(c, r) >= 0.5);
  const remplaces = new Map();
  const L = lignesOrdonnees(lignes);
  const memeCalcul = (a, b) => egal(Math.abs(Number(a.quantite)), Math.abs(Number(b.quantite))) && egal(Math.abs(Number(a.prix_unitaire ?? a.pu)), Math.abs(Number(b.prix_unitaire ?? b.pu)));
  for (const l of L) {
    if (L.some((x) => x !== l && memeCalcul(x, l))) continue;   // le même calcul deux fois sur la facture : la rangée libre peut être celle de l'autre ligne (`jumellesDansLOrdre` décide)
    const cadre = deLigne.find((c) => Number(c.position) === Number(l.position));
    if (!cadre || intouchables.has(cadre)) continue;
    const [q, pu, ht] = [l.quantite, l.prix_unitaire ?? l.pu, l.montant_ht].map((v) => Math.abs(Number(v)));
    if (!(q > 0 && pu > 0) || cts(q * pu) !== cts(ht) || egal(pu, ht) || egal(q, ht)) continue;
    const sienne = rs.filter((r) => memeRangee(cadre, r) >= 0.5);
    if (sienne.length !== 1 || !sienne[0].jetons.some((j) => egal(j.v, ht)) || sienne[0].jetons.some((j) => egal(j.v, pu)) || portePrix(sienne[0], pu)) continue;
    const mots = motsPreuve(designationDuDocument(l.designation)); const ref = compact(l.reference_fournisseur);
    const autres = rs.filter((r) => r !== sienne[0] && !RE_PAS_UNE_LIGNE.test(r.n) && porteLeCalcul(r, q, pu) && (aLaReference(r, ref) || mots.some((m) => ` ${r.n} `.includes(` ${m} `))) && !surLaRangee(r).length);
    if (autres.length) remplaces.set(cadre, autres.length === 1 ? autres[0] : null);
  }
  if (!remplaces.size) return cadres;
  const voulues = [...remplaces.values()].filter(Boolean);
  return cadres.map((c) => {
    if (!remplaces.has(c)) return c;
    const r = remplaces.get(c);
    const neuf = r && voulues.filter((x) => x === r).length === 1 ? cadreDeRangee(r) : null;   // deux lignes pour la même rangée : aucune des deux
    return neuf ? { nature: 'ligne', position: c.position, ...neuf } : null;
  }).filter(Boolean);
}

/**
 * Le même contrôle SANS les rangées, pour des cadres rangés par un ancien essai : les positions des jumelles dont les cadres ne sont pas sûrs. Sûr = toutes les jumelles d'un même entre-deux sont encadrées,
 * de haut en bas dans l'ordre des lignes, entre leurs voisines encadrées. Un cadre plus haut que large (page tournée) ne se compare pas : pas sûr.
 */
export function jumellesDouteuses({ lignes, cadres }) {
  const deLigne = new Map(cadres.filter((c) => c.nature === 'ligne').map((c) => [Number(c.position), c.hauteur > c.largeur ? NaN : c.page + c.y + c.hauteur / 2]));
  const L = lignesOrdonnees(lignes);
  const place = (p) => deLigne.get(p) ?? null;
  const douteuses = new Set();
  for (const g of groupesDeJumelles(lignes)) for (const { debut, fin, lignes: ls } of entreDeux(g, L, place)) {
    const suite = [debut, ...ls.map((l) => place(Number(l.position)) ?? NaN), fin];
    if (!suite.every((v, i) => i === 0 || v > suite[i - 1])) for (const l of ls) douteuses.add(Number(l.position));
  }
  return douteuses;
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
