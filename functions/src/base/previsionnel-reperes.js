// Module Prévisionnel, PR 12b : les REPÈRES du surlignage (où est écrit sur le PDF le chiffre lu), notés À LA LECTURE du document et lus au clic sur une case.
// Table `previsionnel_reperes` (migration 125) : une ligne = un cadre (page, x, y, largeur, hauteur en fractions de la page) ; jamais de texte du PDF, jamais de montant.
// Le clic n'ouvre JAMAIS le fichier : `lireReperes` lit seulement la table (une requête pour savoir si elle existe, une pour les repères).
// Le code marche SANS la migration : avant d'écrire ou de lire, il demande à la base si la table existe (réponse jamais gardée) ; absente = aucun repère, aucune erreur.
// Un seul cadre par chiffre : un bulletin ne rend un cadre que si le chiffre est écrit UNE fois sur la rangée retenue ; une balance, la cellule exacte du débit et celle du crédit de chaque compte lu.
import { SQL } from './previsionnel-sql.js';
import { repererBulletin, repererBalance } from '../previsionnel/reperage.js';
import { montantPdf } from '../previsionnel/balance-pdf.js';

const NATURES = new Set(['brut', 'charges', 'debit', 'credit']);
const CLES_BULLETIN = Object.freeze({ salaire_brut: 'brut', charges_patronales: 'charges' });
const arrondi = (v) => Math.round(v * 10000) / 10000;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

/** La table des repères existe-t-elle ? (une requête, jamais gardée en mémoire : une transaction qui échoue annule tout, on ne peut pas « essayer puis rattraper »). */
export async function reperesInstalles(cx) {
  return (await cx.interroger(SQL.reperes_installee, [])).rows[0]?.installe === true;
}

/** Un cadre de la règle (fractions de la page, 4 décimales) → une ligne de la table, ou null si elle ne tiendrait pas dans la page (la base refuse ce qui sort de la page). */
function ligneDe({ nature, cle = null, valeurLueId = null, cadre }) {
  if (!NATURES.has(nature) || !Number.isInteger(cadre.page) || cadre.page < 1 || cadre.page > 10000) return null;
  const x = arrondi(cadre.x), y = arrondi(cadre.y);
  if (![x, y, cadre.l, cadre.h].every((v) => Number.isFinite(v)) || x < 0 || y < 0 || x > 1 || y > 1) return null;
  const largeur = arrondi(Math.min(cadre.l, 1 - x)), hauteur = arrondi(Math.min(cadre.h, 1 - y));
  if (largeur <= 0 || hauteur <= 0) return null;
  return { nature, cle, valeur_lue_id: valeurLueId, page: cadre.page, x, y, largeur, hauteur };
}

/**
 * Bulletin : les repères des valeurs LUES (valeur finale écrite, celle du code ou celle choisie par l'IA).
 *  - `pages` : le PDF avec positions ; `lecture` : la sortie de `lireBulletin` ; `valeurs` : [{ cle: 'salaire_brut' | 'charges_patronales', centimes, valeurLueId }].
 * Un repère seulement si le chiffre est écrit EXACTEMENT UNE fois après le libellé de la rangée retenue (zéro ou plusieurs : aucun repère, jamais deviné).
 */
export function reperesBulletin({ pages, lecture, valeurs }) {
  const sortie = [];
  for (const v of valeurs ?? []) {
    if (!CLES_BULLETIN[v.cle] || !UUID.test(String(v.valeurLueId ?? ''))) continue;
    let r;
    try { r = repererBulletin({ pages, lecture, cle: v.cle, valeur: v.centimes }); } catch { continue; }
    if (r.statut !== 'trouve' || r.reperes.length !== 1) continue;
    const l = ligneDe({ nature: CLES_BULLETIN[v.cle], valeurLueId: v.valeurLueId, cadre: r.reperes[0] });
    if (l) sortie.push(l);
  }
  return sortie;
}

/**
 * Balance : pour chaque compte gardé (`comptes` : [{ compte, debit, credit }] en centimes, ce que la base a gardé), la cellule du débit et celle du crédit, chacune seulement si son nombre n'est pas nul
 * et si ce qui est relu est exactement ce que la base a gardé. Un compte lu par l'IA, non lu ou qui diffère : aucun repère.
 */
export function reperesBalance({ pages, lecture, comptes }) {
  let r;
  try { r = repererBalance({ pages, lecture, attendus: comptes, valeurDeCellule: montantPdf }); } catch { return []; }
  return r.reperes.map((c) => ligneDe({ nature: c.role, cle: c.compte, cadre: c })).filter(Boolean);
}

/** Le plafond de la fonction de la base (une liste plus longue y est refusée). */
export const REPERES_MAX = 5000;

/**
 * Note les repères d'UN document en UN seul appel (rien si la liste est vide, la table n'est alors pas interrogée). Rend { notes, archives }.
 * Un repère est un confort : à la LECTURE d'un document (`strict` faux), une erreur d'écriture des repères n'annule JAMAIS le dépôt (point de reprise : on revient avant l'appel, on rend `erreur: true`,
 * la case montrera « ⓘ » seul) et une liste de plus de 5000 repères n'est pas écrite. Pour le rattrapage (`strict` vrai), l'erreur remonte.
 */
export async function noterReperes(cx, documentId, liste, { remplacer = false, strict = false } = {}) {
  if (!liste.length && !remplacer) return { notes: 0, archives: 0 };
  if (liste.length > REPERES_MAX) {
    if (strict) throw Object.assign(new Error('reperes_invalides'), { statut: 400, code: 'reperes_invalides' });
    return { notes: 0, archives: 0, trop: true };
  }
  if (!(await reperesInstalles(cx))) return { notes: 0, archives: 0, absente: true };
  const ecrire = async () => {
    const r = (await cx.interroger(SQL.f_noter_reperes, [documentId, JSON.stringify(liste), remplacer === true])).rows[0]?.r;
    const o = typeof r === 'string' ? JSON.parse(r) : r;
    return { notes: Number(o?.notes) || 0, archives: Number(o?.archives) || 0 };
  };
  if (strict) return ecrire();
  await cx.interroger(SQL.reperes_point_reprise, []);
  try {
    const sortie = await ecrire();
    await cx.interroger(SQL.reperes_liberer_point, []);
    return sortie;
  } catch {
    await cx.interroger(SQL.reperes_retour_point, []);
    return { notes: 0, archives: 0, erreur: true };
  }
}

const n4 = (t) => Math.round(Number(t) * 10000) / 10000;
/**
 * Les cadres rangés pour une case : ceux de la valeur lue (bulletin) ou des comptes de la case (balance), sur le SEUL document d'où vient la valeur lue. [{ page, x, y, l, h, role }], jamais de texte.
 * Deux requêtes au plus, quel que soit le nombre de cadres. Table absente : [].
 */
export async function lireReperes(cx, { documentId, valeurLueId = null, comptes = null }) {
  if (!documentId || (!valeurLueId && !(Array.isArray(comptes) && comptes.length))) return [];
  if (!(await reperesInstalles(cx))) return [];
  const lignes = (await cx.interroger(SQL.reperes_lire, [documentId, valeurLueId, Array.isArray(comptes) && comptes.length ? comptes : null])).rows;
  return lignes.map((r) => ({ page: Number(r.page), x: n4(r.x), y: n4(r.y), l: n4(r.largeur), h: n4(r.hauteur), role: r.nature }));
}
