// Module Trésorerie, PR 9 : LE SEUL fichier du serveur qui parle à un serveur d'envoi de courrier (verrouillé par le test « 5 » de tests/devis-garantie-email.test.js et par tests/tresorerie-courriel.test.js).
// Il sert deux e-mails, depuis la MÊME boîte (celle de l'assistant de l'espace) : celui du lundi (tresorerie-courriel.js) et le rappel des Échéances (echeances-courriel.js, interrupteur éteint au départ). Exceptions écrites à la règle « aucun e-mail ne part tout seul » (29/10/2026 et 26/12/2026), pour ces deux e-mails seulement.
// Le réglage d'envoi des deux est lu à l'exécution dans le secret `<ESPACE>_TRESORERIE_SMTP` (JSON { hote, port, utilisateur, mot_de_passe, de }), jamais écrit dans le dépôt, jamais journalisé. Couper cette boîte coupe les deux e-mails.
// Toute panne devient une ErreurEnvoi à CODE FERMÉ : le texte de la bibliothèque (hôte, compte, réponse du serveur) n'est jamais repris. Pas de copie cachée. Une seule pièce jointe possible : le classeur Excel de la trésorerie (même fabricant que le bouton « Excel »), bornée par l'appelant.

/** La marque de l'identifiant des messages de cet e-mail : le Courrier écarte toute réponse qui la porte (courrier-releve.js, `PREFIXES_ID_ECARTES`). */
export const PREFIXE_ID_MESSAGE = 'tresorerie-lundi-';
/** La marque du rappel des Échéances, écartée de la même façon par le Courrier. */
export const PREFIXE_ID_ECHEANCES = 'echeances-semaine-';
export const CODES_ENVOI = Object.freeze(['reglage_smtp', 'smtp_injoignable', 'smtp_refuse', 'autre']);
const ADRESSE = /^[^\s@<>,;"()]+@[^\s@<>,;"()]+\.[^\s@<>,;"()]+$/;
const DOMAINE_DE = /@([A-Za-z0-9.-]+\.[A-Za-z]{2,})>?\s*$/;

export class ErreurEnvoi extends Error {
  /** `avantContenu` : vrai seulement si l'échec a eu lieu AVANT l'envoi du contenu du message (connexion, négociation, authentification) : alors rien n'est parti et un nouvel essai est sans risque. */
  constructor(code, avantContenu = false) { super(code); this.name = 'ErreurEnvoi'; this.code = CODES_ENVOI.includes(code) ? code : 'autre'; this.avantContenu = avantContenu === true; }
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

// La bibliothèque ne dit PAS à quel moment une connexion a lâché : une coupure ou un silence pendant ou après le contenu arrive avec ECONNECTION, ETIMEDOUT ou ESOCKET et la commande « CONN », comme avant.
// Sont donc « avant le contenu » les seuls cas certains ci-dessous ; tout le reste est un doute.
const CODES_AVANT = ['EDNS', 'ETLS', 'EAUTH', 'ECONNREFUSED', 'ENOTFOUND'];
const RESEAU_AVANT = ['ECONNREFUSED', 'ENOTFOUND'];   // gardés par la bibliothèque dans `originalCode` quand elle range l'échec sous ESOCKET
const DELAIS_AVANT = ['CONNECT_TIMEOUT', 'GREETING_TIMEOUT', 'UPGRADE_TIMEOUT'];   // connexion, salutation du serveur, passage en STARTTLS (jamais SOCKET_TIMEOUT)
/** Un échec de la bibliothèque → un code fermé (jamais son texte) + « est-ce survenu avant l'envoi du contenu ? ». Un doute (coupure, silence) = pas avant : jamais de nouvel essai. */
function erreurDe(e) {
  const c = String(e?.code ?? '');
  const avant = CODES_AVANT.includes(c) || RESEAU_AVANT.includes(String(e?.originalCode ?? '')) || DELAIS_AVANT.includes(e?.timeoutType);
  if (['ECONNECTION', 'ETIMEDOUT', 'ESOCKET', 'EDNS', 'ECONNREFUSED', 'ECONNRESET', 'ENOTFOUND', 'ETLS'].includes(c)) return new ErreurEnvoi('smtp_injoignable', avant);
  if (c === 'EAUTH') return new ErreurEnvoi('smtp_refuse', true);   // refus du mot de passe : rien n'est parti
  if (['EAUTH', 'EENVELOPE', 'EMESSAGE', 'EREQUEST', 'EPROTOCOL'].includes(c) || Number(e?.responseCode) >= 400) return new ErreurEnvoi('smtp_refuse', false);
  return new ErreurEnvoi('autre', false);
}

/**
 * Envoie l'e-mail. `reglage` : la valeur du secret (texte ou objet) ; `a` et `cc` : des adresses déjà contrôlées par l'appelant (personnes autorisées) ; `texte` et `html` : le contenu.
 * `nodemailer` est injecté dans les essais, chargé à l'exécution sinon (aucun poids pour les autres fonctions). Rend { acceptes, rejetes } ; lève ErreurEnvoi (code fermé).
 */
export async function envoyerCourriel({ reglage, a, cc = [], objet, texte, html, jour, piece = null, prefixeId = PREFIXE_ID_MESSAGE, marque = '', nodemailer = null }) {
  if (![PREFIXE_ID_MESSAGE, PREFIXE_ID_ECHEANCES].includes(prefixeId)) throw new ErreurEnvoi('autre');
  if (piece !== null && !(typeof piece?.nom === 'string' && Buffer.isBuffer(piece?.contenu))) throw new ErreurEnvoi('autre');
  const r = lireReglageEnvoi(reglage);
  if (!r) throw new ErreurEnvoi('reglage_smtp');
  if (!Array.isArray(a) || a.length === 0 || ![...a, ...cc].every((x) => typeof x === 'string' && ADRESSE.test(x))) throw new ErreurEnvoi('autre');
  const dejaA = new Set(a.map((x) => x.toLowerCase()));
  const copies = [...new Set(cc.map((x) => x.toLowerCase()))].filter((x) => !dejaA.has(x));   // une adresse déjà destinataire n'est pas en copie
  const bib = nodemailer ?? (await import('nodemailer')).default;
  if (!bib || typeof bib.createTransport !== 'function') throw new ErreurEnvoi('autre');
  const domaine = DOMAINE_DE.exec(r.de)[1];
  const nette = String(marque).toLowerCase().replace(/[^a-z0-9]/g, '');
  const suffixe = nette ? `-${nette}` : '';   // deux espaces qui partagent un domaine n'ont pas le même identifiant
  let transport;
  try {
    transport = bib.createTransport({
      host: r.hote, port: r.port, secure: r.port === 465, requireTLS: r.port !== 465,
      auth: { user: r.utilisateur, pass: r.mot_de_passe },
      connectionTimeout: 20_000, greetingTimeout: 20_000, socketTimeout: 120_000, logger: false, debug: false,
    });
    const info = await transport.sendMail({
      from: r.de,
      to: a.map((address) => ({ address })),
      cc: copies.length ? copies.map((address) => ({ address })) : undefined,
      subject: objet,
      text: texte,
      html,
      attachments: piece ? [{ filename: piece.nom, content: piece.contenu }] : undefined,
      messageId: `<${prefixeId}${String(jour ?? '').replace(/[^0-9-]/g, '')}${suffixe}@${domaine}>`,   // fixe par jour : un deuxième envoi le même jour porterait le même identifiant
    });
    const acceptes = Array.isArray(info?.accepted) ? info.accepted.length : 0;
    const rejetes = Array.isArray(info?.rejected) ? info.rejected.length : 0;
    if (acceptes === 0) throw new ErreurEnvoi('smtp_refuse', false);
    return { acceptes, rejetes };
  } catch (e) {
    if (e instanceof ErreurEnvoi) throw e;
    throw erreurDe(e);
  } finally {
    try { transport?.close?.(); } catch { /* rien à dire */ }
  }
}
