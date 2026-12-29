// Module Trésorerie, PR 9 : LE SEUL fichier du serveur qui parle à un serveur d'envoi de courrier (verrouillé par le test « 5 » de tests/devis-garantie-email.test.js et par tests/tresorerie-courriel.test.js).
// Il sert deux e-mails de robots, depuis la MÊME boîte (celle de l'assistant de l'espace) : celui du lundi (tresorerie-courriel.js) et le rappel des Échéances (echeances-courriel.js, interrupteur éteint au départ). Exceptions écrites à la règle « aucun e-mail ne part tout seul » (29/10/2026 et 26/12/2026), pour ces deux e-mails seulement.
// Le réglage d'envoi des deux est lu à l'exécution dans le secret `<ESPACE>_TRESORERIE_SMTP` (JSON { hote, port, utilisateur, mot_de_passe, de }), jamais écrit dans le dépôt, jamais journalisé. Couper cette boîte coupe les deux e-mails.
// Troisième usage (27/12/2026, gabarit « fenêtre e-mail », E3) : l'e-mail qu'une PERSONNE envoie par le bouton « Envoyer » de l'écran (courriel-app.js), depuis la boîte d'envoi de l'espace (un AUTRE secret, lu par l'appelant).
// Quatrième usage (29/12/2026) : l'e-mail mensuel de la sauvegarde du client (sauvegarde-client/depot.js), par la même boîte d'envoi de l'espace, au seul compte écrit dans le réglage de la sauvegarde.
// Le troisième usage a seul : un identifiant unique par e-mail (`idUnique`, le numéro de demande), plusieurs pièces jointes (`pieces`), les adresses refusées rendues à l'appelant (`avecRefusees`) et des délais réglables (`delais`).
// Réglage de la boîte d'envoi par un titulaire (27/12/2026, E4, base/courriel-reglage.js) : la LISTE FERMÉE des serveurs d'envoi permis (`SERVEURS_BOITE`) et la vérification d'une connexion SANS rien envoyer
// (`verifierBoite`) vivent ICI : aucun autre fichier n'écrit un nom de serveur d'envoi, et aucun nom d'hôte ne vient jamais d'une demande.
// Toute panne devient une ErreurEnvoi à CODE FERMÉ : le texte de la bibliothèque (hôte, compte, réponse du serveur) n'est jamais repris. Pas de copie cachée, pas d'adresse de réponse. Les pièces jointes sont bornées par l'appelant.

/** La marque de l'identifiant des messages de cet e-mail : le Courrier écarte toute réponse qui la porte (courrier-releve.js, `PREFIXES_ID_ECARTES`). */
export const PREFIXE_ID_MESSAGE = 'tresorerie-lundi-';
/** La marque du rappel des Échéances, écartée de la même façon par le Courrier. */
export const PREFIXE_ID_ECHEANCES = 'echeances-semaine-';
/** La marque d'un e-mail envoyé par une personne depuis l'écran. Le Courrier écarte ce message (notre copie), PAS ses réponses (courrier-releve.js, `PREFIXES_ID_COPIES_ECARTEES`). */
export const PREFIXE_ID_APP = 'courriel-app-';
/** Les délais d'un essai, en millisecondes : connexion, accueil du serveur, inactivité. Ceux des deux robots ; l'appelant peut seulement les RACCOURCIR. */
export const DELAIS_ENVOI = Object.freeze({ connexion: 20_000, accueil: 20_000, inactivite: 120_000 });
export const PIECES_MAX = 10;
export const CODES_ENVOI = Object.freeze(['reglage_smtp', 'smtp_injoignable', 'smtp_refuse', 'autre']);
const ADRESSE = /^[^\s@<>,;"()]+@[^\s@<>,;"()]+\.[^\s@<>,;"()]+$/;
const DOMAINE_DE = /@([A-Za-z0-9.-]+\.[A-Za-z]{2,})>?\s*$/;
const ID_UNIQUE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

// ---------------------------------------------------------------- E4 : les serveurs d'envoi qu'un titulaire peut brancher (spec § 5.3 et § 9)
// OVH seulement, ports 465 et 587 seulement. Un autre hébergeur = une PR relue. Le numéro (E-mail Pro, Exchange) est le chiffre écrit dans l'espace client OVH : des chiffres, bornés.
const SERVEURS_BOITE = Object.freeze({
  ovh_mxplan: Object.freeze({ numero: false, hote: () => 'smtp.mail.ovh.net', ports: Object.freeze([465, 587]) }),   // MX Plan et Zimbra : 465 puis 587 (les deux pages d'OVH ne disent pas la même chose)
  ovh_pro: Object.freeze({ numero: true, hote: (n) => `pro${n}.mail.ovh.net`, ports: Object.freeze([587]) }),
  ovh_exchange: Object.freeze({ numero: true, hote: (n) => `ex${n}.mail.ovh.net`, ports: Object.freeze([587]) }),
});
/** Les types de boîte permis (les mots de la demande) et ceux qui demandent un numéro de serveur. Aucun nom d'hôte ici : il ne sort pas de ce fichier. */
export const TYPES_BOITE = Object.freeze(Object.keys(SERVEURS_BOITE));
export const TYPES_BOITE_A_NUMERO = Object.freeze(TYPES_BOITE.filter((t) => SERVEURS_BOITE[t].numero));
const NUMERO_SERVEUR = /^[1-9][0-9]{0,2}$/;
/** Le numéro de serveur d'une demande, en texte (« 3 ») ; null s'il n'a pas la forme attendue (1 à 999, chiffres seulement). */
export const numeroDeServeur = (v) => { const t = typeof v === 'number' && Number.isInteger(v) ? String(v) : (typeof v === 'string' ? v.trim() : ''); return NUMERO_SERVEUR.test(t) ? t : null; };
/**
 * Les serveurs à essayer pour un type de boîte, dans l'ordre : [{ hote, port }], ou null si le type est hors de la liste fermée, si le numéro manque ou n'est pas un numéro,
 * ou si un numéro est donné à un type qui n'en a pas. C'est le SEUL endroit qui fabrique un nom d'hôte.
 */
export function serveursDeBoite(type, numero = null) {
  if (typeof type !== 'string' || !Object.hasOwn(SERVEURS_BOITE, type)) return null;
  const s = SERVEURS_BOITE[type];
  const sansNumero = numero === null || numero === undefined || numero === '';
  if (s.numero ? numeroDeServeur(numero) === null : !sansNumero) return null;
  const hote = s.hote(s.numero ? numeroDeServeur(numero) : null);
  return s.ports.map((port) => ({ hote, port }));
}

/**
 * L'inverse, pour réafficher le choix à l'écran des titulaires : { type } ou { type, numero } d'un réglage rangé, lu d'après son serveur d'envoi ; null s'il est hors de la liste fermée
 * (secret posé à la main). Ne rend jamais le nom d'hôte ni le port.
 */
export function typeDeBoite(reglage) {
  const hote = typeof reglage?.hote === 'string' ? reglage.hote.trim().toLowerCase() : '';
  const chiffres = /^[a-z]+([1-9][0-9]{0,2})\./.exec(hote)?.[1] ?? null;
  const type = TYPES_BOITE.find((t) => SERVEURS_BOITE[t].hote(SERVEURS_BOITE[t].numero ? chiffres : null) === hote);
  if (!type) return null;
  return SERVEURS_BOITE[type].numero ? { type, numero: chiffres } : { type };
}

const estPiece = (p) => typeof p?.nom === 'string' && p.nom !== '' && Buffer.isBuffer(p?.contenu);

export class ErreurEnvoi extends Error {
  /**
   * `avantContenu` : vrai seulement si l'échec a eu lieu AVANT l'envoi du contenu du message (connexion, négociation, authentification) : alors rien n'est parti et un nouvel essai est sans risque.
   * `sansConnexion` : vrai si l'échec a eu lieu avant TOUTE connexion (demande ou réglage refusés ici) : rien n'est parti, et réessayer tel quel ne sert à rien. Les deux robots ne le lisent pas.
   */
  constructor(code, avantContenu = false, sansConnexion = false) {
    super(code); this.name = 'ErreurEnvoi'; this.code = CODES_ENVOI.includes(code) ? code : 'autre'; this.avantContenu = avantContenu === true; this.sansConnexion = sansConnexion === true;
  }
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

/** Un délai demandé par l'appelant : un entier de 1 seconde au moins, jamais plus long que celui des robots. Tout le reste : le délai des robots. */
const delaiBorne = (v, defaut) => (Number.isInteger(v) && v >= 1000 && v <= defaut ? v : defaut);

/**
 * Envoie l'e-mail. `reglage` : la valeur du secret (texte ou objet) ; `a` et `cc` : des adresses déjà contrôlées par l'appelant (personnes autorisées) ; `texte` et `html` : le contenu.
 * `nodemailer` est injecté dans les essais, chargé à l'exécution sinon (aucun poids pour les autres fonctions). Rend { acceptes, rejetes } ; lève ErreurEnvoi (code fermé).
 * Pour l'e-mail d'une personne (`prefixeId` = PREFIXE_ID_APP) seulement : `idUnique` (obligatoire : le numéro de demande, qui remplace `jour`), `pieces` ([{ nom, contenu: Buffer }], 10 au plus),
 * `delais` ({ connexion, accueil, inactivite } en ms, raccourcis seulement) et `avecRefusees` (rend en plus `refusees` : les adresses refusées par le serveur d'envoi, jamais journalisées ici).
 */
export async function envoyerCourriel({ reglage, a, cc = [], objet, texte, html, jour, piece = null, pieces = null, prefixeId = PREFIXE_ID_MESSAGE, idUnique = null, marque = '', delais = null, avecRefusees = false, nodemailer = null }) {
  const app = prefixeId === PREFIXE_ID_APP;
  if (![PREFIXE_ID_MESSAGE, PREFIXE_ID_ECHEANCES, PREFIXE_ID_APP].includes(prefixeId)) throw new ErreurEnvoi('autre', false, true);
  // L'identifiant unique, les pièces multiples, les délais et les adresses refusées n'existent que pour l'e-mail d'une personne : un robot qui les demanderait est refusé.
  if (app ? !(typeof idUnique === 'string' && ID_UNIQUE.test(idUnique)) : (idUnique !== null || pieces !== null || delais !== null || avecRefusees !== false)) throw new ErreurEnvoi('autre', false, true);
  if (piece !== null && (!estPiece(piece) || pieces !== null)) throw new ErreurEnvoi('autre', false, true);
  if (pieces !== null && !(Array.isArray(pieces) && pieces.length <= PIECES_MAX && pieces.every(estPiece))) throw new ErreurEnvoi('autre', false, true);
  const r = lireReglageEnvoi(reglage);
  if (!r) throw new ErreurEnvoi('reglage_smtp', false, true);
  if (!Array.isArray(a) || a.length === 0 || !Array.isArray(cc) || ![...a, ...cc].every((x) => typeof x === 'string' && ADRESSE.test(x))) throw new ErreurEnvoi('autre', false, true);
  const dejaA = new Set(a.map((x) => x.toLowerCase()));
  const copies = [...new Set(cc.map((x) => x.toLowerCase()))].filter((x) => !dejaA.has(x));   // une adresse déjà destinataire n'est pas en copie
  let bib;
  try { bib = nodemailer ?? (await import('nodemailer')).default; } catch { throw new ErreurEnvoi('autre', false, true); }
  if (!bib || typeof bib.createTransport !== 'function') throw new ErreurEnvoi('autre', false, true);
  const jointes = piece ? [piece] : (pieces ?? []);
  const identifiant = app ? idUnique : String(jour ?? '').replace(/[^0-9-]/g, '');   // robots : fixe par jour (un deuxième envoi le même jour porterait le même identifiant) ; personne : unique par e-mail
  const domaine = DOMAINE_DE.exec(r.de)[1];
  const nette = String(marque).toLowerCase().replace(/[^a-z0-9]/g, '');
  const suffixe = nette ? `-${nette}` : '';   // deux espaces qui partagent un domaine n'ont pas le même identifiant
  let transport;
  try {
    transport = bib.createTransport({
      host: r.hote, port: r.port, secure: r.port === 465, requireTLS: r.port !== 465,
      auth: { user: r.utilisateur, pass: r.mot_de_passe },
      connectionTimeout: delaiBorne(delais?.connexion, DELAIS_ENVOI.connexion), greetingTimeout: delaiBorne(delais?.accueil, DELAIS_ENVOI.accueil), socketTimeout: delaiBorne(delais?.inactivite, DELAIS_ENVOI.inactivite), logger: false, debug: false,
    });
    const info = await transport.sendMail({
      from: r.de,
      to: a.map((address) => ({ address })),
      cc: copies.length ? copies.map((address) => ({ address })) : undefined,
      subject: objet,
      text: texte,
      html,
      attachments: jointes.length ? jointes.map((p) => ({ filename: p.nom, content: p.contenu })) : undefined,
      messageId: `<${prefixeId}${identifiant}${suffixe}@${domaine}>`,
    });
    const acceptes = Array.isArray(info?.accepted) ? info.accepted.length : 0;
    const rejetes = Array.isArray(info?.rejected) ? info.rejected.length : 0;
    if (acceptes === 0) throw new ErreurEnvoi('smtp_refuse', false);
    if (!avecRefusees) return { acceptes, rejetes };
    // Les adresses refusées par le serveur d'envoi, pour la phrase « Refusé pour : … » de l'écran : seulement des adresses de la demande, jamais un texte de la bibliothèque.
    const connues = new Map([...a, ...copies].map((x) => [x.toLowerCase(), x]));
    const refusees = [...new Set((Array.isArray(info?.rejected) ? info.rejected : []).map((x) => connues.get(String(typeof x === 'string' ? x : x?.address ?? '').toLowerCase())).filter(Boolean))];
    return { acceptes, rejetes, refusees };
  } catch (e) {
    if (e instanceof ErreurEnvoi) throw e;
    throw erreurDe(e);
  } finally {
    try { transport?.close?.(); } catch { /* rien à dire */ }
  }
}

/**
 * E4 : VÉRIFIE la connexion à une boîte d'envoi, SANS RIEN ENVOYER (la bibliothèque ouvre la connexion, s'identifie, et referme). Le serveur vient de la liste fermée (`type`, `numero`), jamais d'un nom d'hôte.
 * Pour un type à deux ports : 465 puis 587, on garde celui qui marche ; un refus de l'identifiant ou du mot de passe arrête tout de suite (l'autre port le refuserait aussi).
 * Rend le réglage à ranger dans le secret : { hote, port, utilisateur, mot_de_passe, de } (l'adresse est à la fois l'identifiant et l'expéditeur). Lève ErreurEnvoi (code fermé, jamais le texte de la bibliothèque) :
 * `reglage_smtp` (demande hors liste, avant toute connexion), `smtp_refuse` (identifiant ou mot de passe refusé), `smtp_injoignable` ou `autre` (pas de réponse). Rien n'est jamais journalisé ici.
 */
export async function verifierBoite({ type, numero = null, adresse, mot_de_passe, delais = null, nodemailer = null }) {
  const serveurs = serveursDeBoite(type, numero);
  if (!serveurs || typeof adresse !== 'string' || !ADRESSE.test(adresse) || !DOMAINE_DE.test(adresse) || typeof mot_de_passe !== 'string' || !mot_de_passe) throw new ErreurEnvoi('reglage_smtp', false, true);
  let bib;
  try { bib = nodemailer ?? (await import('nodemailer')).default; } catch { throw new ErreurEnvoi('autre', false, true); }
  if (!bib || typeof bib.createTransport !== 'function') throw new ErreurEnvoi('autre', false, true);
  let derniere = new ErreurEnvoi('autre', true);
  for (const { hote, port } of serveurs) {
    let transport;
    try {
      transport = bib.createTransport({
        host: hote, port, secure: port === 465, requireTLS: port !== 465,
        auth: { user: adresse, pass: mot_de_passe },
        connectionTimeout: delaiBorne(delais?.connexion, DELAIS_ENVOI.connexion), greetingTimeout: delaiBorne(delais?.accueil, DELAIS_ENVOI.accueil), socketTimeout: delaiBorne(delais?.inactivite, DELAIS_ENVOI.inactivite), logger: false, debug: false,
      });
      await transport.verify();
      return { hote, port, utilisateur: adresse, mot_de_passe, de: adresse };
    } catch (e) {
      derniere = new ErreurEnvoi(erreurDe(e).code, true);   // une vérification n'envoie aucun contenu : tout échec est « avant le contenu »
      if (derniere.code === 'smtp_refuse') throw derniere;
    } finally {
      try { transport?.close?.(); } catch { /* rien à dire */ }
    }
  }
  throw derniere;
}
