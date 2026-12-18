// Module Prévisionnel, PR 10 : lire un bulletin de paie PDF (base/previsionnel-gestes.js l'appelle ; le service de previsionnel-base.js le branche).
// Règles (brief 10, critères 10.1 à 10.6) :
//  - d'abord NOTRE CODE sur le texte du PDF (previsionnel/bulletin.js) : cas normal, aucun appel à une IA ;
//  - l'IA seulement en repli, quand le code trouve la bonne rangée mais plusieurs nombres : elle reçoit UN message fait de NOS libellés (liste fermée) et de nombres, plus le mois « MM/AAAA ».
//    Jamais le fichier, une image ni un texte du PDF. Au moindre doute (garde, previsionnel/garde-bulletin.js), RIEN ne part ;
//  - la clé OpenRouter est celle du module, lue à l'exécution (`<ESPACE>_OPENROUTER_PREVISIONNEL`), jamais gardée ni journalisée ; `provider.data_collection: 'deny'` est posé par le client commun ;
//  - chaque appel qui a répondu est noté pour une ligne `couts_ia` (workflow « previsionnel », pièce jointe = identifiant du document) : `ecrireCouts` l'écrit après la transaction du geste,
//    sous le rôle `robot_lecture` (le seul à pouvoir écrire cette table), avec le coût converti en euros au taux fixe de la maison ;
//  - rien n'est gardé de ce qui est lu en dehors des montants (matricule : colonne `matricule_lu` du document) : ni le nom, ni la société, ni le texte extrait, ni le message envoyé, ni la réponse.
import { randomUUID } from 'node:crypto';
import { extrairePages } from './previsionnel-balance-pdf.js';
import { creerClientIA, jsonDeReponse, STATUTS_REFUS } from './lecture-factures/client-ia.js';
import { dollarsEnEuros, TAUX_DOLLAR_EN_EURO, TAUX_DOLLAR_EN_EURO_DATE } from './lecture-factures/conversion.js';
import { nomPourNommer } from '../securite/nom-espace.js';
import { lireBulletin, rangeesRetenues } from '../previsionnel/bulletin.js';
import { gardeRangee, gardeMessage } from '../previsionnel/garde-bulletin.js';
import { SQL } from './previsionnel-sql.js';

/**
 * Le modèle d'IA des bulletins : VIDE PAR DÉFAUT. Vide = aucun montant de salaire n'est envoyé à l'IA (le client IA n'est jamais créé, même si la clé commune du module est présente : message « La lecture automatique n’est pas réglée. »).
 * À renseigner SEULEMENT sur validation écrite de Jérôme (des montants de salaires, sans nom ni matricule, partiraient alors chez l'hébergeur du modèle).
 */
export const MODELE_BULLETINS = '';
export const MESSAGE_LECTURE_IMPOSSIBLE = 'Lecture impossible : dépose un PDF plus net ou saisis le montant.';
export const MESSAGE_LECTURE_NON_REGLEE = 'La lecture automatique n’est pas réglée.';
export const MESSAGE_LECTURE_IA_IMPOSSIBLE = 'Lecture automatique impossible pour ce bulletin : saisis le montant.';
export const MESSAGE_PLUSIEURS_BULLETINS = 'Ce PDF contient plusieurs bulletins : dépose un bulletin par fichier.';
/** UN seul essai de 20 secondes au plus par bulletin (la base coupe une transaction inactive à 60 secondes) : une panne laisse la case « – » avec son motif. */
export const ESSAIS_IA = 1;
const DELAI_IA_MS = 20_000;
/** Pas d'IA pour un fichier plus gros : un bulletin fait quelques Ko. */
export const TAILLE_MAX_BULLETIN = 5 * 1024 * 1024;

export const CONSIGNE = [
  'Tu reçois des nombres tirés d\'un bulletin de paie, rangés sous des libellés fixes (par exemple salaire_brut) et le mois au format MM/AAAA.',
  'Pour chaque libellé, choisis LE nombre qui est le montant du mois et réponds par UN SEUL objet JSON, sans texte autour, avec les mêmes libellés.',
  'Chaque valeur est exactement l\'un des nombres reçus pour ce libellé, ou null si tu ne sais pas. N\'invente jamais un nombre.',
].join('\n');

/** Le nom du secret de la clé OpenRouter du module : identifiant de l'espace sans tirets, en majuscules. */
export const nomSecretPrevisionnel = (espace) => `${nomPourNommer(String(espace), { majuscules: true }) ?? 'ESPACE_INVALIDE'}_OPENROUTER_PREVISIONNEL`;

/**
 * Le contexte d'UNE demande : le client IA n'est créé que si on en a besoin (la clé est lue alors, à l'exécution) ; les appels faits sont notés pour `ecrireCouts`.
 *  - lireSecret(nom) : async → la clé ; absente ou illisible = pas d'IA ; creerClient({ cle }) : le client (les essais injectent un faux, jamais le vrai service).
 */
export function creerContexteBulletins({ lireSecret = null, creerClient = ({ cle }) => creerClientIA({ cle }), modele = MODELE_BULLETINS, espace }) {
  let client;   // undefined = pas encore cherché ; null = pas de clé
  const ctx = {
    appels: [],
    modele,
    /** Le client IA, ou null si la clé n'est pas réglée. */
    async ia() {
      if (client !== undefined) return client;
      client = null;
      if (typeof lireSecret === 'function' && typeof modele === 'string' && modele.trim()) {
        try { const cle = await lireSecret(nomSecretPrevisionnel(espace)); if (typeof cle === 'string' && cle.trim()) client = creerClient({ cle: cle.trim() }); } catch { client = null; }
      }
      return client;
    },
  };
  return ctx;
}

/**
 * Le texte d'un PDF rangé par rangées : { pages, positions } ou { illisible: true }. Lit les 80 premières pages au plus (pdf.js). PR 12b : UNE seule extraction, avec les positions (`positions` : les morceaux avec leur cadre
 * sur la page) ; `pages` en est le texte, rangée par rangée, morceaux joints par « | » : exactement ce que rendait `rangsDePage` du lecteur commun (un test le verrouille).
 */
export async function lireRangeesPdf(octets) {
  try {
    if (!octets?.length || octets.length > TAILLE_MAX_BULLETIN) return { illisible: true };
    const e = await extrairePages(octets, { cadres: true, tronquer: true });
    if (e.illisible) return { illisible: true };
    return { pages: e.pages.map((page) => page.map((rangee) => rangee.map((m) => m.t).join(' | '))), positions: e.pages };
  } catch { return { illisible: true }; }
}

/** Lecture « identité » par le code : mois, matricule, société, nom (le nom ne sort jamais du serveur) ; ne demande rien à l'IA. */
export async function lireIdentite(octets) {
  const p = await lireRangeesPdf(octets);
  if (p.illisible) return { statut: 'illisible', motif: 'pdf_illisible' };
  const lecture = lireBulletin(p.pages);
  if (!lecture.texte) return { statut: 'illisible', motif: 'scan' };
  if (lecture.plusieurs) return { statut: 'illisible', motif: 'plusieurs' };
  return { statut: 'ok', lecture, positions: p.positions };
}

const enEuros = (centimes) => Number((centimes / 100).toFixed(2));
const enCentimes = (euros) => Math.round(euros * 100);

/** Un appel à l'IA, avec un essai de plus pour une panne passagère. Rend { reponse } ou { refus: statut } ou { panne: true }. */
async function appelerIA(ctx, client, messages, piece) {
  for (let essai = 1; essai <= ESSAIS_IA; essai += 1) {
    try {
      const rep = await client.completer({ modele: ctx.modele, messages, extra: { max_tokens: 300, reasoning: { effort: 'none' } }, delaiMs: DELAI_IA_MS });
      const cout = typeof rep.cout_dollars === 'number' ? dollarsEnEuros(rep.cout_dollars) : null;
      ctx.appels.push({ piece, etape: 'lecture-bulletin', modele: rep.modele ?? ctx.modele, jetons_entree: rep.jetons_entree ?? null, jetons_sortie: rep.jetons_sortie ?? null,
        cout_eur: cout, taux_usd_eur: cout === null ? null : TAUX_DOLLAR_EN_EURO, date_taux: cout === null ? null : TAUX_DOLLAR_EN_EURO_DATE, id: rep.id ?? `previsionnel/${randomUUID()}` });
      return { reponse: rep };
    } catch (e) {
      if (STATUTS_REFUS.includes(e?.statut) || e?.statut === 429) return { refus: e.statut };
    }
  }
  return { panne: true };
}

/**
 * Les montants d'un bulletin déjà lu par le code (`lecture`, de lireBulletin). Rend :
 *  { montants: { brut, patronal } (centimes ou null), lecteur: 'code' | 'ia', motif? }.
 * Aucun appel si le code a tout lu. Sinon : garde, puis UN message de nos libellés et de nombres. `motif` dit pourquoi un montant manque :
 *  'rangees_introuvables' (aucune rangée utile), 'ia_non_regle' (clé absente ou modèle vide), 'garde' (un doute : rien n'est parti), 'ia_refus', 'ia_indisponible', 'reponse_mal_formee'.
 * `piece` : l'identifiant du document (pour la ligne de coût) ; `ctx.appels` reçoit les appels faits.
 */
export async function lireMontants(lecture, ctx, piece = null, moisDepot = null) {
  const montants = { brut: lecture.brut, patronal: lecture.patronal };
  const demande = Object.keys(lecture.ambigus);   // libellés trouvés, mais plusieurs nombres
  if (!demande.length) {
    if (montants.brut === null && montants.patronal === null) return { montants, lecteur: 'code', motif: 'rangees_introuvables' };
    return { montants, lecteur: 'code' };
  }
  // Le mois envoyé est celui du DÉPÔT, jamais un mois lu dans le PDF ; un bulletin d'un autre mois n'est pas utilisé : aucun appel.
  const mois = moisDepot ? `${String(moisDepot.mois).padStart(2, '0')}/${moisDepot.annee}` : null;
  if (!mois) return { montants, lecteur: 'code', motif: 'rangees_introuvables' };
  if (lecture.mois && (lecture.mois.annee !== moisDepot.annee || lecture.mois.mois !== moisDepot.mois)) return { montants, lecteur: 'code', motif: 'autre_mois' };
  const client = await ctx.ia();
  if (!client) return { montants, lecteur: 'code', motif: 'ia_non_regle' };
  // Garde 1 : chaque rangée source retenue (et ses voisines).
  for (const r of rangeesRetenues(lecture, demande)) if (!gardeRangee(r, lecture.nom).ok) return { montants, lecteur: 'code', motif: 'garde' };
  const message = { mois };
  for (const cle of demande) message[cle] = lecture.ambigus[cle].map(enEuros);
  // Garde 2 : le message construit, valeur par valeur.
  if (!gardeMessage(message, { nom: lecture.nom, matricule: null }).ok) return { montants, lecteur: 'code', motif: 'garde' };
  const r = await appelerIA(ctx, client, [{ role: 'system', content: CONSIGNE }, { role: 'user', content: JSON.stringify(message) }], piece);
  if (r.refus !== undefined) return { montants, lecteur: 'code', motif: 'ia_refus' };
  if (r.panne) return { montants, lecteur: 'code', motif: 'ia_indisponible' };
  const objet = r.reponse.tronquee ? null : jsonDeReponse(r.reponse.texte);
  if (!objet) return { montants, lecteur: 'code', motif: 'reponse_mal_formee' };
  // La réponse est contrôlée : chaque valeur est l'un des nombres envoyés (ou null) ; sinon rien n'est écrit.
  const choisis = {};
  for (const cle of demande) {
    const v = objet[cle];
    if (v === null || v === undefined) continue;
    if (typeof v !== 'number' || !lecture.ambigus[cle].includes(enCentimes(v))) return { montants, lecteur: 'code', motif: 'reponse_mal_formee' };
    choisis[cle] = enCentimes(v);
  }
  const sortie = { brut: montants.brut ?? choisis.salaire_brut ?? null, patronal: montants.patronal ?? choisis.charges_patronales ?? null };
  const parIA = ('salaire_brut' in choisis) || ('charges_patronales' in choisis);
  return { montants: sortie, lecteur: parIA ? 'ia' : 'code', modele: parIA ? String(r.reponse.modele ?? ctx.modele).slice(0, 100) : undefined,
    deLIA: { brut: montants.brut === null && sortie.brut !== null, patronal: montants.patronal === null && sortie.patronal !== null } };
}

/** Lecture PAR LE CODE SEUL d'un PDF déjà rangé (sans le moindre appel IA) : { statut, lecture, montants, lecteur: 'code' }. Un nombre resté ambigu donne un montant null (la case reste « – »). */
export async function lireParLeCode(octets) {
  const id = await lireIdentite(octets);
  if (id.statut !== 'ok') return id;
  return { statut: 'ok', lecture: id.lecture, positions: id.positions, montants: { brut: id.lecture.brut, patronal: id.lecture.patronal }, lecteur: 'code' };
}

/** Lecture complète d'un PDF : identité puis montants. Rend { statut: 'ok', lecture, montants, lecteur, modele, motif? } ou { statut: 'illisible', motif }. */
export async function lireBulletinPdf(octets, ctx, piece = null, moisDepot = null) {
  const id = await lireIdentite(octets);
  if (id.statut !== 'ok') return id;
  const m = await lireMontants(id.lecture, ctx, piece, moisDepot);
  return { statut: 'ok', lecture: id.lecture, positions: id.positions, ...m };
}

/** « Essai à blanc » : ce qui PARTIRAIT vers l'IA pour ce PDF, sans rien envoyer. Rend { partirait, rangees, motif? } : aucun texte, aucun nombre. Sert le script hors dépôt. */
export async function essaiABlanc(octets, moisDepot = null) {
  const id = await lireIdentite(octets);
  if (id.statut !== 'ok') return { partirait: false, rangees: 0, motif: id.motif };
  const { lecture } = id;
  const demande = Object.keys(lecture.ambigus);
  if (!demande.length) return { partirait: false, rangees: 0, motif: 'le_code_suffit' };
  const mois = moisDepot ?? lecture.mois;
  const retenues = rangeesRetenues(lecture, demande);
  for (const r of retenues) if (!gardeRangee(r, lecture.nom).ok) return { partirait: false, rangees: retenues.length, motif: 'garde' };
  const message = { mois: mois ? `${String(mois.mois).padStart(2, '0')}/${mois.annee}` : null };
  for (const cle of demande) message[cle] = lecture.ambigus[cle].map(enEuros);
  if (!mois || !gardeMessage(message, { nom: lecture.nom }).ok) return { partirait: false, rangees: retenues.length, motif: 'garde' };
  return { partirait: true, rangees: retenues.length };
}

/** Écrit une ligne `couts_ia` par appel (sous le rôle `robot_lecture`, dans `cx`). `espace` : l'identifiant de l'espace (pour le nom de la clé). */
export async function ecrireCouts(cx, espace, appels, nbElements = null) {
  for (const a of appels) {
    await cx.interroger(SQL.cout_ia, [a.piece ?? null, a.etape, i(nbElements), a.modele, a.jetons_entree, a.jetons_sortie,
      `${nomPourNommer(String(espace)) ?? espace} - previsionnel`, a.cout_eur, a.taux_usd_eur, a.date_taux, a.id]);
  }
}
const i = (n) => (Number.isInteger(n) ? n : null);
