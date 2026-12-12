// Module Trésorerie, PR 9 : LE SEUL fichier du serveur qui parle à un serveur d'envoi de courrier (verrouillé par le test « 5 » de tests/devis-garantie-email.test.js et par tests/tresorerie-courriel.test.js).
// Il envoie UN e-mail : celui du lundi (tresorerie-courriel.js), depuis la boîte de l'assistant de l'espace. Exception écrite à la règle « aucun e-mail ne part tout seul » (29/10/2026), pour cet e-mail seulement.
// Le réglage d'envoi est lu à l'exécution dans le secret `<ESPACE>_TRESORERIE_SMTP` (JSON { hote, port, utilisateur, mot_de_passe, de }), jamais écrit dans le dépôt, jamais journalisé.
// Toute panne devient une ErreurEnvoi à CODE FERMÉ : le texte de la bibliothèque (hôte, compte, réponse du serveur) n'est jamais repris. Pas de copie cachée. Une seule pièce jointe possible : le classeur Excel de la trésorerie (même fabricant que le bouton « Excel »), bornée par l'appelant.
import { randomBytes } from 'node:crypto';

/** La marque de l'identifiant des messages de cet e-mail : le Courrier écarte toute réponse qui la porte (courrier-releve.js, `PREFIXES_ID_ECARTES`). */
export const PREFIXE_ID_MESSAGE = 'tresorerie-lundi-';
export const CODES_ENVOI = Object.freeze(['reglage_smtp', 'smtp_injoignable', 'smtp_refuse', 'autre']);
const ADRESSE = /^[^\s@<>]+@[^\s@<>]+\.[^\s@<>]+$/;
const DOMAINE_DE = /@([A-Za-z0-9.-]+\.[A-Za-z]{2,})>?\s*$/;

export class ErreurEnvoi extends Error {
  constructor(code) { super(code); this.name = 'ErreurEnvoi'; this.code = CODES_ENVOI.includes(code) ? code : 'autre'; }
}

/** Lit et vérifie le réglage d'envoi (texte JSON ou objet). Rend { hote, port, utilisateur, mot_de_passe, de } ou null. Ne cite jamais la valeur lue. */
export function lireReglageEnvoi(brut) {
  let r;
  try { r = typeof brut === 'string' ? JSON.parse(brut) : brut; } catch { return null; }
  const port = Number(r?.port);
  const textes = ['hote', 'utilisateur', 'mot_de_passe', 'de'];
  if (!r || typeof r !== 'object' || !textes.every((k) => typeof r[k] === 'string' && r[k].trim()) || !Number.isInteger(port) || port < 1 || port > 65535) return null;
  if (!DOMAINE_DE.test(r.de.trim())) return null;
  return { hote: r.hote.trim(), port, utilisateur: r.utilisateur.trim(), mot_de_passe: r.mot_de_passe, de: r.de.trim() };
}

/** Un code d'erreur de la bibliothèque → un code fermé (jamais son texte). */
function codeDe(e) {
  const c = String(e?.code ?? '');
  if (['ECONNECTION', 'ETIMEDOUT', 'ESOCKET', 'EDNS', 'ECONNREFUSED', 'ECONNRESET', 'ENOTFOUND', 'ETLS'].includes(c)) return 'smtp_injoignable';
  if (['EAUTH', 'EENVELOPE', 'EMESSAGE', 'EREQUEST', 'EPROTOCOL'].includes(c) || Number(e?.responseCode) >= 400) return 'smtp_refuse';
  return 'autre';
}

/**
 * Envoie l'e-mail. `reglage` : la valeur du secret (texte ou objet) ; `a` et `cc` : des adresses déjà contrôlées par l'appelant (personnes autorisées) ; `texte` et `html` : le contenu.
 * `nodemailer` est injecté dans les essais, chargé à l'exécution sinon (aucun poids pour les autres fonctions). Rend { acceptes } ; lève ErreurEnvoi (code fermé).
 */
export async function envoyerCourriel({ reglage, a, cc = [], objet, texte, html, jour, piece = null, nodemailer = null }) {
  if (piece !== null && !(typeof piece?.nom === 'string' && Buffer.isBuffer(piece?.contenu))) throw new ErreurEnvoi('autre');
  const r = lireReglageEnvoi(reglage);
  if (!r) throw new ErreurEnvoi('reglage_smtp');
  if (!Array.isArray(a) || a.length === 0 || ![...a, ...cc].every((x) => typeof x === 'string' && ADRESSE.test(x))) throw new ErreurEnvoi('autre');
  const bib = nodemailer ?? (await import('nodemailer')).default;
  if (!bib || typeof bib.createTransport !== 'function') throw new ErreurEnvoi('autre');
  const domaine = DOMAINE_DE.exec(r.de)[1];
  let transport;
  try {
    transport = bib.createTransport({
      host: r.hote, port: r.port, secure: r.port === 465, requireTLS: r.port !== 465,
      auth: { user: r.utilisateur, pass: r.mot_de_passe },
      connectionTimeout: 20_000, greetingTimeout: 20_000, socketTimeout: 30_000, logger: false, debug: false,
    });
    const info = await transport.sendMail({
      from: r.de,
      to: a,
      cc: cc.length ? cc : undefined,
      subject: objet,
      text: texte,
      html,
      attachments: piece ? [{ filename: piece.nom, content: piece.contenu }] : undefined,
      messageId: `<${PREFIXE_ID_MESSAGE}${String(jour ?? '').replace(/[^0-9-]/g, '')}-${randomBytes(8).toString('hex')}@${domaine}>`,
    });
    if (!(Array.isArray(info?.accepted) && info.accepted.length)) throw new ErreurEnvoi('smtp_refuse');
    return { acceptes: info.accepted.length };
  } catch (e) {
    if (e instanceof ErreurEnvoi) throw e;
    throw new ErreurEnvoi(codeDe(e));
  } finally {
    try { transport?.close?.(); } catch { /* rien à dire */ }
  }
}
