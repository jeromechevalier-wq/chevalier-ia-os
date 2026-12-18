// Module Prévisionnel, PR 11 : lire une balance PDF (base/previsionnel-gestes.js l'appelle ; base/previsionnel-base.js branche le contexte et écrit les coûts).
// Règles (brief 11, critères 11.1 à 11.4) :
//  - d'abord NOTRE CODE sur le texte du PDF et la position de chaque morceau (previsionnel/balance-pdf.js) : cas normal, aucun appel à une IA ;
//  - l'IA seulement en REPLI, pour les rangées dont le code ne sait pas quelle colonne est le débit ou le crédit. Elle reçoit UN message fait de numéros de comptes de classes 6 et 7 et de leurs
//    nombres : jamais le PDF, une page, un libellé, ni une rangée d'un autre compte (clients, fournisseurs, salariés, banque : jamais gardées, jamais envoyées). Au moindre doute (garde,
//    previsionnel/garde-balance.js), RIEN ne part ;
//  - UN seul essai de 8 secondes au plus (la base coupe une requête à 10 secondes, porte-base.js DELAI_REQUETE_MS), et seulement si le document sera utilisé (décidé par l'appelant) ;
//  - 40 rangées ambiguës au plus (REPLI_MAX) : au-delà, aucune n'est envoyée, les comptes restent « non lus » ;
//  - la clé OpenRouter est celle du module, lue à l'exécution (`<ESPACE>_OPENROUTER_PREVISIONNEL`), jamais gardée ni journalisée ; `provider.data_collection: 'deny'` est posé par le client commun ;
//  - chaque appel qui a répondu est noté pour une ligne `couts_ia` (workflow « previsionnel », pièce jointe = identifiant du document) : `ecrireCouts` l'écrit après la transaction du geste,
//    sous le rôle `robot_lecture` (le seul à pouvoir écrire cette table), avec le coût converti en euros au taux fixe de la maison ;
//  - rien de ce qui est lu en dehors des montants n'est gardé : ni libellé de compte, ni texte extrait, ni message envoyé, ni réponse.
import { randomUUID } from 'node:crypto';
import { ouvrirPdf, PAGES_LECTURE_MAX, DELAI_LECTURE_PDF_MS } from './lecture-factures/pdf.js';
import { creerClientIA, jsonDeReponse, STATUTS_REFUS } from './lecture-factures/client-ia.js';
import { dollarsEnEuros, TAUX_DOLLAR_EN_EURO, TAUX_DOLLAR_EN_EURO_DATE } from './lecture-factures/conversion.js';
import { nomPourNommer } from '../securite/nom-espace.js';
import { lireBalancePdf, finaliserBalancePdf, MESSAGE_SCAN, MESSAGE_COLONNES } from '../previsionnel/balance-pdf.js';
import { gardeRangee, gardeMessage, COLONNES } from '../previsionnel/garde-balance.js';
import { SQL } from './previsionnel-sql.js';

/** Le modèle d'IA de la balance : valeur de départ, À FAIRE VALIDER PAR JÉROME (des numéros de comptes et des montants, sans libellé, partent chez l'hébergeur de ce modèle). */
export const MODELE_BALANCE = 'deepseek/deepseek-v4.1-flash';
export const MESSAGE_TROP_LONGUE = 'Lecture impossible : cette balance a trop de pages. Demande-la en Excel ou saisis les montants.';
export const MESSAGE_PDF_ILLISIBLE = 'Lecture impossible : demande la balance en Excel ou saisis les montants.';
/** UN seul essai de 8 secondes au plus (la base coupe une requête à 10 secondes : la transaction reste ouverte pendant l'appel). */
export const ESSAIS_IA = 1;
export const DELAI_IA_MS = 8_000;

export const CONSIGNE = [
  'Tu reçois des rangées d\'une balance comptable : un numéro de compte et les nombres de la rangée, dans l\'ordre de lecture.',
  'Pour chaque compte, indique quel nombre est le débit et quel nombre est le crédit, et réponds par UN SEUL objet JSON, sans texte autour :',
  '{"rangees":[{"compte":"...","debit":nombre ou null,"credit":nombre ou null}]}',
  'Chaque valeur est exactement l\'un des nombres reçus pour ce compte, ou null s\'il n\'y en a pas. N\'invente jamais un nombre.',
].join('\n');

/** Le nom du secret de la clé OpenRouter du module : identifiant de l'espace sans tirets, en majuscules. */
export const nomSecretPrevisionnel = (espace) => `${nomPourNommer(String(espace), { majuscules: true }) ?? 'ESPACE_INVALIDE'}_OPENROUTER_PREVISIONNEL`;

/**
 * Le contexte d'UNE demande : le client IA n'est créé que si on en a besoin (la clé est lue alors, à l'exécution) ; les appels faits sont notés pour `ecrireCouts`.
 *  - lireSecret(nom) : async → la clé ; absente ou illisible = pas d'IA ; creerClient({ cle }) : le client (les essais injectent un faux, jamais le vrai service).
 */
export function creerContexteBalance({ lireSecret = null, creerClient = ({ cle }) => creerClientIA({ cle }), modele = MODELE_BALANCE, espace }) {
  let client;   // undefined = pas encore cherché ; null = pas de clé
  return {
    appels: [],
    modele,
    async ia() {
      if (client !== undefined) return client;
      client = null;
      if (typeof lireSecret === 'function' && typeof modele === 'string' && modele.trim()) {
        try { const cle = await lireSecret(nomSecretPrevisionnel(espace)); if (typeof cle === 'string' && cle.trim()) client = creerClient({ cle: cle.trim() }); } catch { client = null; }
      }
      return client;
    },
  };
}

/**
 * Les morceaux de texte d'une page, rangés par rangées (de haut en bas, puis de gauche à droite) avec leur position : [[{ x, w, t, y, h }]]. Même regroupement que `rangsDePage` (lecteur des factures).
 * `x`, `w`, `t` sont lus par la balance ; PR 12 ajoute `y` (ligne de base) et `h` (hauteur du texte), et, si `vue` est donnée (`vue` : { largeur, hauteur, rectangle([x1, y1, x2, y2]) → [x1, y1, x2, y2] de la page
 * vue à l'écran, avec sa rotation, origine en haut à gauche }), `cadre` : le morceau en fractions de la page { x, y, l, h } et `dir` (le sens d'écriture à l'écran), pour que le surlignage retrouve le chiffre.
 */
export function rangeesAvecPositions(items, vue = null) {
  const morceaux = items.filter((i) => i.str?.trim()).map((i) => {
    const m = { x: i.transform[4], y: i.transform[5], w: Number.isFinite(i.width) ? i.width : 0, t: i.str.trim() };
    m.h = Number.isFinite(i.height) && i.height > 0 ? i.height : Math.abs(i.transform[3]) || 8;
    if (vue && !i.transform[1] && !i.transform[2]) { const c = cadreDuMorceau(m, vue); m.cadre = c.cadre; m.dir = vue.dir; }   // un morceau tourné dans la page : aucun cadre
    return m;
  }).sort((a, b) => b.y - a.y);
  const rangs = [];
  let ancre = null;
  for (const m of morceaux) {
    if (ancre === null || ancre - m.y > 2.5) { rangs.push([]); ancre = m.y; }
    rangs.at(-1).push(m);
  }
  return rangs.map((r) => r.sort((a, b) => a.x - b.x));
}
/** Le rectangle d'un morceau sur la page vue à l'écran, en fractions de la page (marge d'un dixième de la hauteur du texte autour, le trait ne mange pas les chiffres). */
function cadreDuMorceau(m, vue) {
  const marge = m.h * 0.12;
  const [x1, y1, x2, y2] = vue.rectangle([m.x - marge, m.y - 0.22 * m.h - marge, m.x + m.w + marge, m.y + 0.9 * m.h + marge]);
  const gauche = Math.min(x1, x2), haut = Math.min(y1, y2);
  const borne = (v) => Math.min(1, Math.max(0, v));
  const arrondi = (v) => Math.round(borne(v) * 10000) / 10000;
  const x = arrondi(gauche / vue.largeur), y = arrondi(haut / vue.hauteur);
  return { cadre: { x, y, l: arrondi(arrondi(Math.max(x1, x2) / vue.largeur) - x), h: arrondi(arrondi(Math.max(y1, y2) / vue.hauteur) - y) } };
}
/** Le sens d'écriture à l'écran selon la rotation de la page : 'gd' (gauche à droite), 'hb' (haut en bas), 'dg', 'bh'. */
const SENS = { 0: 'gd', 90: 'hb', 180: 'dg', 270: 'bh' };

/**
 * Le texte d'un PDF, page par page, avec les positions : { pages } ou { illisible: motif }. Le temps est borné ; la tâche du lecteur est toujours détruite.
 * `cadres` (PR 12) : ajoute à chaque morceau son cadre sur la page vue à l'écran (le surlignage) ; `delaiMs` : le temps accordé (les essais l'écourtent) ; `tronquer` (PR 12b, le bulletin) : au-delà de 80 pages,
 * seules les 80 premières sont lues (comme `lirePdf`), au lieu de refuser le document.
 */
export async function extrairePages(octets, { cadres = false, delaiMs = DELAI_LECTURE_PDF_MS, tronquer = false } = {}) {
  let doc = null, minuterie;
  try {
    const fin = Date.now() + delaiMs;   // la lecture d'un PDF peut ne jamais rendre la main : le délai est aussi contrôlé entre deux pages
    const limite = new Promise((_, rejeter) => { minuterie = setTimeout(() => rejeter(new Error('PDF trop long à lire')), delaiMs); });
    const travail = (async () => {
      doc = await ouvrirPdf(octets);
      if (doc.numPages > PAGES_LECTURE_MAX && !tronquer) return { illisible: 'trop_longue' };
      const pages = [];
      for (let n = 1; n <= Math.min(doc.numPages, PAGES_LECTURE_MAX); n += 1) {   // `tronquer` (le bulletin) : les 80 premières pages, comme le lecteur commun des factures
        if (Date.now() > fin) throw new Error('PDF trop long à lire');
        const page = await doc.getPage(n);
        let vue = null;
        if (cadres) {
          const v = page.getViewport({ scale: 1 });
          vue = { largeur: v.width, hauteur: v.height, dir: SENS[((Number(page.rotate) % 360) + 360) % 360] ?? 'gd', rectangle: (r) => v.convertToViewportRectangle(r) };
        }
        pages.push(rangeesAvecPositions((await page.getTextContent()).items, vue));
      }
      return { pages };
    })();
    travail.catch(() => {});
    return await Promise.race([travail, limite]);
  } catch { return { illisible: 'pdf_illisible' }; } finally {
    clearTimeout(minuterie);
    try { await doc?.destroy(); } catch { /* déjà détruit */ }
  }
}

const enEuros = (centimes) => Number((centimes / 100).toFixed(2));

/**
 * La lecture PAR LE CODE d'un PDF : { statut: 'illisible', motif, message } ou { statut: 'ok', lecture, pages }. Aucun appel à une IA. `lecture.repli` : les rangées que le code ne sait pas ranger.
 */
export async function lireParLeCode(octets) {
  const e = await extrairePages(octets, { cadres: true });   // PR 12b : les cadres des chiffres sont calculés ICI, à la lecture (le clic n'ouvre plus le PDF)
  if (e.illisible) return { statut: 'illisible', motif: e.illisible, message: e.illisible === 'trop_longue' ? MESSAGE_TROP_LONGUE : MESSAGE_PDF_ILLISIBLE };
  let lecture;
  try { lecture = lireBalancePdf(e.pages); } catch { return { statut: 'illisible', motif: 'pdf_illisible', message: MESSAGE_PDF_ILLISIBLE }; }
  if (lecture.scan) return { statut: 'illisible', motif: 'scan', message: MESSAGE_SCAN };
  if (lecture.colonnesIntrouvables) return { statut: 'illisible', motif: 'colonnes', message: MESSAGE_COLONNES, nonLus: lecture.nonLus ?? [] };   // aucun repli : rien n'est envoyé à une IA quand les titres de colonnes ne se reconnaissent pas
  return { statut: 'ok', lecture, pages: e.pages };
}

/** Un appel à l'IA (UN seul essai). Rend { reponse } ou { refus: statut } ou { panne: true }. */
async function appelerIA(ctx, client, messages, piece) {
  for (let essai = 1; essai <= ESSAIS_IA; essai += 1) {
    try {
      const rep = await client.completer({ modele: ctx.modele, messages, extra: { max_tokens: 2000, reasoning: { effort: 'none' } }, delaiMs: DELAI_IA_MS });
      const cout = typeof rep.cout_dollars === 'number' ? dollarsEnEuros(rep.cout_dollars) : null;
      ctx.appels.push({ piece, etape: 'lecture-balance', modele: rep.modele ?? ctx.modele, jetons_entree: rep.jetons_entree ?? null, jetons_sortie: rep.jetons_sortie ?? null,
        cout_eur: cout, taux_usd_eur: cout === null ? null : TAUX_DOLLAR_EN_EURO, date_taux: cout === null ? null : TAUX_DOLLAR_EN_EURO_DATE, id: rep.id ?? `previsionnel/${randomUUID()}` });
      return { reponse: rep };
    } catch (e) {
      // un appel qui échoue est noté aussi (coût et jetons inconnus : null), pour que les essais ratés se voient dans les statistiques
      ctx.appels.push({ piece, etape: 'lecture-balance-echec', modele: ctx.modele, jetons_entree: null, jetons_sortie: null, cout_eur: null, taux_usd_eur: null, date_taux: null, id: `previsionnel/${randomUUID()}` });
      if (STATUTS_REFUS.includes(e?.statut) || e?.statut === 429) return { refus: e.statut };
    }
  }
  return { panne: true };
}

/**
 * Le repli : demande à l'IA, pour les rangées que le code n'a pas su ranger, quel nombre est le débit et quel nombre est le crédit. Rend
 *   { reponses: [{ compte, debit, credit }] (centimes, déjà vérifiées : chaque valeur est l'un des nombres envoyés), modele?, motif? }.
 * `motif` dit pourquoi rien n'a été demandé ou lu : 'ia_non_regle' (clé absente), 'garde' (un doute : rien n'est parti), 'ia_refus', 'ia_indisponible', 'reponse_mal_formee'.
 * `piece` : l'identifiant du document (pour la ligne de coût) ; `ctx.appels` reçoit l'appel fait.
 */
export async function completerParIA(lecture, pages, ctx, piece) {
  if (!lecture.repli.length) return { reponses: [] };
  const client = await ctx.ia();
  if (!client) return { reponses: [], motif: 'ia_non_regle' };
  // Garde 1 : chaque rangée source retenue (et ses voisines collées à elle). Au moindre doute, RIEN ne part.
  const texte = (p, i) => (pages[p]?.[i] ?? []).map((c) => c.t).join(' ');
  for (const r of lecture.repli) {
    const [p, i] = r.pos;
    if (!gardeRangee({ texte: r.texte, avant: i > 0 ? texte(p, i - 1) : '', apres: texte(p, i + 1) }).ok) return { reponses: [], motif: 'garde' };
  }
  // un compte n'est envoyé qu'une fois (saut de page, report : la dernière rangée, comme pour la lecture par le code)
  const parCompte = new Map(lecture.repli.map((r) => [r.compte, r]));
  const message = { colonnes: [...COLONNES], rangees: [...parCompte.values()].map((r) => ({ compte: r.compte, nombres: r.nombres.map(enEuros) })) };
  // Garde 2 : le message construit, valeur par valeur.
  if (!gardeMessage(message).ok) return { reponses: [], motif: 'garde' };
  const r = await appelerIA(ctx, client, [{ role: 'system', content: CONSIGNE }, { role: 'user', content: JSON.stringify(message) }], piece);
  if (r.refus !== undefined) return { reponses: [], motif: 'ia_refus' };
  if (r.panne) return { reponses: [], motif: 'ia_indisponible' };
  const objet = r.reponse.tronquee ? null : jsonDeReponse(r.reponse.texte);
  if (!objet || !Array.isArray(objet.rangees)) return { reponses: [], motif: 'reponse_mal_formee' };
  // La réponse est contrôlée rangée par rangée : un compte envoyé (une seule fois), chaque valeur est l'un des nombres envoyés pour lui (ou null). Une rangée douteuse reste « non lue ».
  const envoyes = new Map([...parCompte.values()].map((x) => [x.compte, x.nombres]));
  const vus = new Set(), reponses = [];
  for (const x of objet.rangees) {
    if (x === null || typeof x !== 'object' || typeof x.compte !== 'string' || !envoyes.has(x.compte) || vus.has(x.compte)) continue;
    vus.add(x.compte);
    const nombres = [...envoyes.get(x.compte)];
    const prendre = (v) => {
      if (v === null || v === undefined) return 0;
      if (typeof v !== 'number') return null;
      const i = nombres.findIndex((n) => enEuros(n) === v);   // exactement la valeur envoyée, jamais un arrondi
      if (i < 0) return null;
      const c = nombres[i];
      nombres.splice(i, 1);   // un même nombre n'est pas pris deux fois (sauf s'il a été envoyé deux fois)
      return c;
    };
    const debit = prendre(x.debit), credit = prendre(x.credit);
    if (debit === null || credit === null || (x.debit == null && x.credit == null)) continue;   // une rangée sans aucun nombre choisi n'est pas lue : on ne devine pas un zéro
    reponses.push({ compte: x.compte, debit, credit });
  }
  return { reponses, modele: String(r.reponse.modele ?? ctx.modele).slice(0, 100) };
}

/**
 * Lecture complète : le code, puis (seulement si `iaPermise`) le repli. Rend { statut: 'illisible', motif, message } ou
 *   { statut: 'ok', periode, comptes, comptesIA, nonLus, controle, avertissements, lecteur: 'code' | 'ia', modele?, motifIA? }.
 * `iaPermise` : vrai seulement si le document sera utilisé (décidé par l'appelant, après le verrou).
 */
export async function lireBalanceDePdf(octets, ctx, { piece, iaPermise = false } = {}) {
  const l = await lireParLeCode(octets);
  if (l.statut !== 'ok') return l;
  return terminer(l, ctx, piece, iaPermise);
}
/** La suite d'une lecture déjà faite par le code (l'appelant a regardé la période avant de décider d'appeler l'IA). */
export async function terminer(l, ctx, piece, iaPermise) {
  let ia = { reponses: [] };
  if (iaPermise && l.lecture.repli.length) ia = await completerParIA(l.lecture, l.pages, ctx, piece);
  const fin = finaliserBalancePdf(l.lecture, ia.reponses);
  return { statut: 'ok', ...fin, lecteur: fin.comptesIA.length ? 'ia' : 'code', ...(fin.comptesIA.length ? { modele: ia.modele } : {}), ...(ia.motif ? { motifIA: ia.motif } : {}) };
}

/** La période d'un PDF de balance, par le code seul (pour dire de quel mois il est). null si elle ne se lit pas. */
export async function periodeDuPdf(octets) {
  const l = await lireParLeCode(octets);
  return l.statut === 'ok' ? l.lecture.periode : null;
}

/** Écrit une ligne `couts_ia` par appel (sous le rôle `robot_lecture`, dans `cx`). `espace` : l'identifiant de l'espace. */
export async function ecrireCouts(cx, espace, appels) {
  for (const a of appels) {
    await cx.interroger(SQL.cout_ia, [a.piece ?? null, a.etape, null, a.modele, a.jetons_entree, a.jetons_sortie,
      `${nomPourNommer(String(espace)) ?? espace} - previsionnel`, a.cout_eur, a.taux_usd_eur, a.date_taux, a.id]);
  }
}
