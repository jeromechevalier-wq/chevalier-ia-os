// La RELÈVE des boîtes du Courrier (PR 5, 07/12/2026) : lit les boîtes de l'assistant (courrier-imap.js, lecture seule), traduit chaque e-mail et le confie à la porte
// « déposer un e-mail » (courrier-base.js), qui porte les règles métier (anti-doublon, pièces, tailles, propositions). Aucune règle de dépôt ici.
// Ce que ce fichier décide : quels e-mails (reçus après la création de la boîte, pas encore vus), la trace (courrier_uids, 067) et les tournées.
// Un échec PROPRE (attrapé) s'écrit « echec » : réessayé sans limite, de plus en plus espacé. On n'abandonne que sur 3 essais SANS SUITE (le processus est tombé) :
// journal ERROR « email_abandonne » et un dépôt minimal, pour que l'e-mail existe à l'écran. Changer de boîte = ajouter une boîte avec un NOUVEAU code.
// JOURNAUX : des codes et des nombres seulement. Jamais un mot de passe, un hôte, un utilisateur, une adresse, un objet, ni le texte d'une erreur.
import { Readable } from 'node:stream';
import { simpleParser } from 'mailparser';
import { creerAccesBase, ConfigurationAbsente, UTILISATEUR_ROBOT_COURRIER } from './porte-base.js';
import { ErreurConnexionBase } from './cloudsql.js';
import { TAILLE_EMAIL_MAX } from './courrier-base.js';
import { nomPourNommer } from '../securite/nom-espace.js';

export const ESSAIS_MAX = 3;
export const EMAILS_PAR_TOURNEE = 50;
export const BUDGET_MS = 240_000;
export const DELAI_PAR_EMAIL_MS = 60_000;
export const BUDGET_CLASSEMENT_MS = 180_000;   // le classement automatique, après la lecture de toutes les boîtes
export const ATTENTE_MIN_MS = 5 * 60_000;
export const ATTENTE_MAX_MS = 6 * 3600_000;
export const CORPS_ANALYSE_MAX = 200_000;
export const IMAGE_DU_CORPS_MAX = 50 * 1024;
/** Les e-mails de NOS propres envois automatiques (identifiant de message) : une réponse qui les cite n'est jamais lue ni traitée (elle peut citer des montants). Voir base/tresorerie-courriel-envoi.js. */
export const PREFIXES_ID_ECARTES = Object.freeze(['tresorerie-lundi-', 'echeances-semaine-']);
/** L'objet exact de cet e-mail (le même que OBJET_COURRIEL de base/tresorerie-courriel-contenu.js, verrouillé par un test) : second critère, pour une réponse qui a perdu ses en-têtes. */
export const OBJET_ECARTE = 'Trésorerie, les factures à ne pas oublier';
/** L'objet du rappel des Échéances (« Échéances : N à traiter », base/echeances-courriel.js) : même second critère. */
export const OBJET_ECARTE_ECHEANCES = /^échéances\s*:\s*\d+\s+à traiter$/i;
const sansRe = (o) => String(o ?? '').replace(/^\s*((re|tr|fw|fwd|rv)\s*:\s*)+/i, '').trim().toLowerCase();
/** Vrai si ce message est un de nos e-mails automatiques (lundi de la Trésorerie, rappel des Échéances), une réponse, ou un avis de non-remise qui le cite (en-têtes, identifiant, source brute ou objet). */
export function estCourrielTresorerie({ source, tropLourd, messageId, inReplyTo, references, objet }) {
  const refs = [messageId, inReplyTo, ...(Array.isArray(references) ? references : [references])].filter((x) => typeof x === 'string');
  if (refs.some((x) => PREFIXES_ID_ECARTES.some((pf) => x.includes(`<${pf}`)))) return true;
  if (!tropLourd && PREFIXES_ID_ECARTES.some((pf) => new RegExp(`message-id:\\s*<${pf}`, 'i').test(String(source ?? '')))) return true;
  return sansRe(objet) === sansRe(OBJET_ECARTE) || OBJET_ECARTE_ECHEANCES.test(sansRe(objet));
}
/**
 * LISTE À PART (gabarit « fenêtre e-mail », 27/12/2026) : les e-mails qu'une PERSONNE envoie depuis l'écran (identifiant `courriel-app-…`, voir base/tresorerie-courriel-envoi.js).
 * Quand la boîte d'envoi est aussi une boîte relevée, la copie reçue porte les factures jointes : le Courrier ne doit pas les prendre pour des factures neuves.
 * À la différence de PREFIXES_ID_ECARTES, une RÉPONSE à ces e-mails est LUE (la réponse d'un fournisseur peut porter un avoir) : on ne regarde donc ni « en réponse à » ni « références », ni l'objet.
 */
export const PREFIXES_ID_COPIES_ECARTEES = Object.freeze(['courriel-app-']);
const ENTETES_AVIS = [/^content-type:\s*multipart\/report/im, /^from:.*\b(mailer-daemon|postmaster)\b/im, /^auto-submitted:\s*auto-(replied|generated)/im, /^return-path:\s*<>/im, /^x-failed-recipients:/im];
/** Vrai si les en-têtes du message (avant la première ligne vide) sont ceux d'un avis de non-remise. */
function estAvisDeNonRemise(source) {
  const texte = String(source ?? '');
  const fin = texte.search(/\r?\n\r?\n/);
  const entetes = fin === -1 ? texte : texte.slice(0, fin);
  return ENTETES_AVIS.some((r) => r.test(entetes));
}
/**
 * Vrai si ce message est NOTRE copie d'un e-mail envoyé depuis l'écran (son propre identifiant), ou un avis de non-remise qui l'embarque (source brute : l'avis recopie l'original, factures comprises).
 * Faux pour une réponse qui le cite : elle est lue comme tout autre e-mail.
 */
export function estCopieEnvoiApp({ source, tropLourd, messageId }) {
  if (typeof messageId === 'string' && PREFIXES_ID_COPIES_ECARTEES.some((pf) => messageId.trim().startsWith(`<${pf}`))) return true;
  if (tropLourd || !estAvisDeNonRemise(source)) return false;
  return PREFIXES_ID_COPIES_ECARTEES.some((pf) => new RegExp(`message-id:\\s*<${pf}`, 'i').test(String(source ?? '')));
}
export const OBJET_ABANDON = 'E-mail non lu, à ouvrir dans la boîte';
const RESTE_MIN_MS = 10_000;
const DELAI_FERMETURE_MS = 5_000;
const UN_JOUR_MS = 24 * 3600_000;
const ECHECS_DE_SUITE_MAX = 3;
export const RAISONS = Object.freeze({
  reglage: 'Réglage de la boîte incomplet', motDePasse: 'Mot de passe refusé', injoignable: 'Serveur injoignable', interrompue: 'Lecture interrompue',
});
const CODES_PAS_INSTALLE = new Set(['42P01', '42704', '3F000']);
const DROITS_MANQUANTS = '42501';
const ROBOT = Object.freeze({ voie: 'robot_courrier', utilisateur: UTILISATEUR_ROBOT_COURRIER });

export const SQL_INSTALLE = "select to_regclass('public.courrier_uids') is not null as installe";
// « depart » : la création de la boîte, ou son dernier changement d'adresse ou de secret s'il est plus récent.
export const SQL_BOITES = 'select v.boite_id, v.code, v.adresse, v.nom_secret, greatest(b.cree_le, coalesce((select max(j.cree_le) from public.courrier_boites_journal j '
  + 'where j.boite_id = b.id and j.geste = \'changee\'), b.cree_le)) as depart from public.v_courrier_boites v join public.courrier_boites b on b.id = v.boite_id where v.active order by v.code';
export const SQL_VERROU = 'select pg_advisory_xact_lock(hashtextextended($1, 0))';
export const SQL_EN_COURS = 'select exists (select 1 from public.courrier_tournees d where d.boite_id = $1 and d.etat = \'en_cours\' and d.cree_le > now() - interval \'6 minutes\' '
  + 'and not exists (select 1 from public.courrier_tournees f where f.debut_id = d.id)) as en_cours';
export const SQL_TOURNEE = 'insert into public.courrier_tournees (boite_id, etat, nb_courriels, raison, debut_id) values ($1, $2, $3, $4, $5) returning id';
export const SQL_ETATS = 'select uid, count(*) filter (where etat = \'essai\') as essais, count(*) filter (where etat = \'echec\') as echecs, bool_or(etat = \'vu\') as vu, '
  + 'max(cree_le) filter (where etat = \'echec\') as dernier_echec from public.courrier_uids where boite_id = $1 and uidvalidity = $2 group by uid';
// Après un changement d'UIDVALIDITY (le serveur renumérote), on ne retélécharge pas tout : on repart du dernier e-mail reçu sous les anciens numéros (un jour de marge).
export const SQL_DERNIER_ANCIEN = 'select max(recu_le) as dernier from public.courrier_courriels where boite_id = $1 and imap_uidvalidity is distinct from $2';
export const SQL_TRACE = 'insert into public.courrier_uids (boite_id, uidvalidity, uid, etat) values ($1, $2, $3, $4)';

/** Le nom que DOIT porter le secret d'une boîte : une ligne de la base ne peut pas désigner un autre secret. */
export const nomSecretBoite = (espace, code) => `${nomPourNommer(String(espace), { majuscules: true }) ?? 'ESPACE_INVALIDE'}_COURRIER_IMAP_${String(code).toUpperCase()}`;

/** Le réglage lu dans le secret, ou null. L'erreur de JSON.parse cite le texte lu (donc le mot de passe) : elle est avalée ici, jamais propagée. */
export function lireReglage(texte) {
  let r;
  try { r = JSON.parse(String(texte)); } catch { return null; }
  const plein = (v) => typeof v === 'string' && v.trim() !== '';
  if (!r || !plein(r.hote) || !plein(r.utilisateur) || !plein(r.mot_de_passe) || !Number.isInteger(r.port)) return null;
  return { hote: r.hote.trim(), port: r.port, utilisateur: r.utilisateur.trim(), mot_de_passe: r.mot_de_passe, serveur_auth: plein(r.serveur_auth) ? r.serveur_auth.trim().toLowerCase() : null };
}

const EN_TETES_UNIQUES = new Set(['from', 'to', 'subject', 'date', 'message-id', 'delivered-to', 'x-original-to', 'authentication-results', 'content-type', 'content-transfer-encoding']);

/**
 * Les en-têtes en double : seul le PREMIER (le plus haut) compte. Seule la zone des en-têtes est relue : sans doublon, le tampon reçu est rendu tel quel ; avec doublon,
 * deux morceaux [en-têtes nettoyés, vue sur la suite] (jamais de copie complète de l'e-mail ; le fichier brut gardé n'est pas touché).
 */
export function garderPremiersEntetes(brut) {
  const positions = [brut.indexOf('\r\n\r\n'), brut.indexOf('\n\n')].filter((i) => i >= 0);
  const fin = positions.length ? Math.min(...positions) : brut.length;
  const vus = new Set();
  let garde = true;
  let retire = false;
  const lignes = brut.toString('latin1', 0, fin).split(/\r?\n/).filter((ligne) => {
    if (/^[ \t]/.test(ligne)) return garde;   // suite de l'en-tête précédent
    const nom = ligne.slice(0, Math.max(0, ligne.indexOf(':'))).trim().toLowerCase();
    garde = !(EN_TETES_UNIQUES.has(nom) && vus.has(nom));
    vus.add(nom);
    if (!garde) retire = true;
    return garde;
  });
  return retire ? [Buffer.from(lignes.join('\r\n'), 'latin1'), brut.subarray(fin)] : [brut];
}

/**
 * « reussie » / « echouee » / « absente », d'après le premier Authentication-Results seulement, et seulement s'il est signé du serveur de NOTRE boîte (`serveurAuth`).
 * Sans `serveurAuth` réglé : toujours « absente » (n'importe qui peut écrire cet en-tête).
 * Un résultat DMARC « pass » ou « fail » décide seul ; sans lui, SPF et DKIM.
 */
export function lireAuthentification(ligne, serveurAuth) {
  if (!serveurAuth || !ligne) return 'absente';
  const valeur = String(ligne).replace(/^[^:]*:/, '').replace(/\r?\n/g, ' ').replace(/\([^()]*\)/g, ' ');
  const [serveur, ...resultats] = valeur.split(';');
  if (serveur.trim().split(/\s+/)[0].toLowerCase() !== serveurAuth) return 'absente';
  const de = (methode) => resultats.map((r) => new RegExp(`^\\s*${methode}\\s*=\\s*([a-z]+)`, 'i').exec(r)?.[1]?.toLowerCase()).filter(Boolean);
  const dmarc = de('dmarc');
  if (dmarc.includes('fail') || dmarc.includes('permerror')) return 'echouee';
  if (dmarc.includes('pass')) return 'reussie';
  const spf = de('spf');
  const dkim = de('dkim');
  if (spf.includes('pass') || dkim.includes('pass')) return 'reussie';
  const rate = (liste) => liste.some((x) => x === 'fail' || x === 'softfail' || x === 'permerror');
  return rate(spf) && rate(dkim) ? 'echouee' : 'absente';
}

/** Une petite image placée DANS le corps (logo de signature) n'est pas une pièce jointe ; au-delà de 50 Ko, c'est une pièce (une photo collée dans le message). */
const imageDuCorps = (a) => String(a.contentType ?? '').startsWith('image/') && (a.related === true || (Boolean(a.cid) && a.contentDisposition !== 'attachment'))
  && Number(a.size ?? a.content?.length ?? 0) <= IMAGE_DU_CORPS_MAX;

// Les caractères écrits en code dans le HTML (« &eacute; », « &#233; ») : les noms des caractères 160 à 255, DANS L'ORDRE, puis les signes courants du français.
const NOMS_LATINS = ('nbsp iexcl cent pound curren yen brvbar sect uml copy ordf laquo not shy reg macr deg plusmn sup2 sup3 acute micro para middot cedil sup1 ordm raquo frac14 frac12 frac34 iquest '
  + 'Agrave Aacute Acirc Atilde Auml Aring AElig Ccedil Egrave Eacute Ecirc Euml Igrave Iacute Icirc Iuml ETH Ntilde Ograve Oacute Ocirc Otilde Ouml times Oslash Ugrave Uacute Ucirc Uuml Yacute THORN szlig '
  + 'agrave aacute acirc atilde auml aring aelig ccedil egrave eacute ecirc euml igrave iacute icirc iuml eth ntilde ograve oacute ocirc otilde ouml divide oslash ugrave uacute ucirc uuml yacute thorn yuml').split(' ');
const ENTITES = new Map([...NOMS_LATINS.map((nom, i) => [nom, String.fromCodePoint(160 + i)]), ['nbsp', ' '], ['amp', '&'], ['lt', '<'], ['gt', '>'], ['quot', '"'], ['apos', '\''],
  ['euro', '€'], ['OElig', 'Œ'], ['oelig', 'œ'], ['lsquo', '‘'], ['rsquo', '’'], ['ldquo', '“'], ['rdquo', '”'], ['ndash', '–'], ['mdash', '—'], ['hellip', '…']]);
/** UN SEUL passage (« &amp;eacute; » reste « &eacute; ») ; un nom inconnu ou un numéro impossible reste tel quel. */
const decoderEntitesHtml = (texte) => texte.replace(/&(#[xX][0-9a-fA-F]{1,6}|#[0-9]{1,7}|[a-zA-Z][a-zA-Z0-9]{1,11});/g, (tout, nom) => {
  if (nom[0] !== '#') return ENTITES.get(nom) ?? tout;
  const n = /^#x/i.test(nom) ? parseInt(nom.slice(2), 16) : parseInt(nom.slice(1), 10);
  if (n === 160) return ' ';
  return n <= 0x10ffff && (n < 0xd800 || n > 0xdfff) ? String.fromCodePoint(n) : tout;
});

/**
 * Le texte d'un corps écrit seulement en HTML : balises, styles et scripts retirés. UN SEUL PARCOURS vers l'avant (aucune expression qui revient en arrière), sur
 * 200 000 caractères au plus : un HTML piégé ne gèle jamais le serveur.
 */
export function sansBalises(html) {
  const t = String(html).slice(0, CORPS_ANALYSE_MAX);
  const bouts = [];
  let i = 0;
  while (i < t.length) {
    const o = t.indexOf('<', i);
    const f = o < 0 ? -1 : t.indexOf('>', o + 1);
    if (f < 0) { bouts.push(t.slice(i)); break; }
    bouts.push(t.slice(i, o));
    const nom = /^\/?[a-z0-9]*/i.exec(t.slice(o + 1, o + 12))[0].toLowerCase();
    i = f + 1;
    if (nom === 'style' || nom === 'script') {
      const fermeture = new RegExp(`</${nom}`, 'ig');
      fermeture.lastIndex = i;
      const c = fermeture.exec(t);
      const apres = c ? t.indexOf('>', c.index) : -1;
      i = apres < 0 ? t.length : apres + 1;
    }
    bouts.push(['br', '/p', '/div', '/tr'].includes(nom) ? '\n' : ' ');
  }
  return decoderEntitesHtml(bouts.join('')).replace(/[ \t]+/g, ' ').trim();
}

/** Traduit un e-mail vers ce qu'attend la porte de dépôt. `source` : l'e-mail entier, ou les en-têtes seuls si `tropLourd`. Ne lève jamais : illisible sinon. */
export async function traduire(source, { tropLourd = false, uid, uidvalidity, recuLe, adresseBoite, serveurAuth }) {
  const base = {
    recuLe, imapUid: uid, imapUidvalidity: uidvalidity, adresseReception: adresseBoite,
    brut: tropLourd ? null : source, tropLourd, pieces: [], corps: '', objet: '', authentification: 'absente',
  };
  let m;
  try {
    // skipHtmlToText : la conversion de la bibliothèque n'est pas bornée, la nôtre (sansBalises) l'est.
    m = await simpleParser(Readable.from(garderPremiersEntetes(source), { objectMode: false }), { skipHtmlToText: true, skipImageLinks: true, skipTextToHtml: true, skipTextLinks: true });
  } catch {
    return { ...base, illisible: true };
  }
  const entete = (nom) => (m.headerLines ?? []).find((l) => l.key === nom)?.line ?? null;
  const valeur = (nom) => entete(nom)?.replace(/^[^:]*:/, '').replace(/\r?\n/g, ' ').trim() || null;
  return {
    ...base,
    messageId: m.messageId,
    aEcarter: estCourrielTresorerie({ source, tropLourd, messageId: m.messageId, inReplyTo: m.inReplyTo, references: m.references, objet: m.subject })
      || estCopieEnvoiApp({ source, tropLourd, messageId: m.messageId }),
    objet: m.subject ?? '',
    expediteurBrut: m.from?.text,
    expediteurNom: m.from?.value?.[0]?.name,
    destinataire: Array.isArray(m.to) ? m.to[0]?.text : m.to?.text,
    adresseReception: valeur('delivered-to') ?? valeur('x-original-to') ?? adresseBoite,
    // Une date d'en-tête illisible : la bibliothèque met l'heure de LECTURE, qui changerait la clé à chaque relecture (le même e-mail déposé deux fois). Elle reste vide.
    dateCourriel: Number.isNaN(Date.parse(valeur('date'))) ? null : m.date,
    authentification: lireAuthentification(entete('authentication-results'), serveurAuth),
    corps: tropLourd ? '' : (m.text ? m.text.slice(0, CORPS_ANALYSE_MAX) : (m.html ? sansBalises(m.html) : '')),   // le TEXTE seulement, 200 000 caractères au plus
    illisible: !m.headerLines?.some((l) => ['from', 'subject', 'date', 'message-id'].includes(l.key)),
    pieces: tropLourd ? [] : (m.attachments ?? []).filter((a) => !imageDuCorps(a))
      .map((a) => ({ nom: a.filename, type: a.contentType, contenu: a.content, taille: a.size })),
  };
}

const avecDelai = (promesse, ms) => {
  let minuteur;
  return Promise.race([promesse, new Promise((_, rejeter) => { minuteur = setTimeout(() => rejeter(new Error('delai_depasse')), ms); })]).finally(() => clearTimeout(minuteur));
};

/**
 * Tout est injecté : `lireConfiguration`, `ouvrirConnexion` (comme la porte), `lireSecret(nom)`, `ouvrirBoite(reglage)` (courrier-imap.js ; les tests donnent une fausse),
 * `creerDepot(config)` → { deposer } (créé APRÈS la configuration : elle porte la réserve de fichiers), `journal(evenement)`, `maintenant`.
 */
export function creerServiceReleve({ lireConfiguration, ouvrirConnexion, lireSecret, ouvrirBoite, creerDepot, journal = () => {}, maintenant = Date.now, delaiParEmailMs = DELAI_PAR_EMAIL_MS }) {
  const acces = creerAccesBase({ ouvrirConnexion, maintenant });
  const lire = (config, sql, valeurs) => acces.dansTransaction(config, ROBOT, true, async (cx) => (await cx.interroger(sql, valeurs)).rows);
  const ecrire = (config, sql, valeurs) => acces.dansTransaction(config, ROBOT, false, async (cx) => (await cx.interroger(sql, valeurs)).rows);

  /** Réserve la tournée (verrou court) : l'identifiant de la ligne « en_cours », ou null si une autre tourne (« sautee_verrou »). */
  async function commencer(config, boite) {
    return acces.dansTransaction(config, ROBOT, false, async (cx) => {
      await cx.interroger(SQL_VERROU, [`courrier_releve:${config.espace}:${boite.boite_id}`]);
      if ((await cx.interroger(SQL_EN_COURS, [boite.boite_id])).rows[0]?.en_cours) {
        await cx.interroger(SQL_TOURNEE, [boite.boite_id, 'sautee_verrou', null, null, null]);
        return null;
      }
      return (await cx.interroger(SQL_TOURNEE, [boite.boite_id, 'en_cours', null, null, null])).rows[0].id;
    });
  }

  /** L'e-mail abandonné existe à l'écran : rien n'est retéléchargé (c'est peut-être son contenu qui fait tomber la lecture). Le repère rend sa clé unique. */
  const minimal = (boite, m, uidvalidity) => ({
    recuLe: m.date, imapUid: m.uid, imapUidvalidity: uidvalidity, adresseReception: boite.adresse, brut: null, pieces: [], illisible: true, authentification: 'absente',
    objet: OBJET_ABANDON, corps: `Cet e-mail n'a pas pu être lu. Ouvrez-le dans la boîte (repère ${uidvalidity}-${m.uid}).`,
  });

  /** Lit UNE boîte. Rend { raison (null = la boîte a été lue), deposes, echecs }. `fin` : la fin du budget de la tournée, qui borne tous les délais. */
  async function lireBoite(config, boite, depot, fin, aClasser) {
    const bilan = { raison: null, deposes: 0, echecs: 0 };
    const borner = (promesse, ms = delaiParEmailMs) => avecDelai(promesse, Math.max(1, Math.min(ms, fin - maintenant())));
    let reglage = null;
    if (boite.nom_secret === nomSecretBoite(config.espace, boite.code)) {
      try { reglage = lireReglage(await borner(lireSecret(boite.nom_secret))); } catch { reglage = null; }
    }
    if (!reglage) return { ...bilan, raison: RAISONS.reglage };
    let messagerie;
    const ouverture = Promise.resolve().then(() => ouvrirBoite(reglage));
    try { messagerie = await borner(ouverture); } catch (e) {
      ouverture.then((tard) => tard.fermer()).catch(() => {});   // ouverte après le délai : on la referme
      return { ...bilan, raison: e?.authenticationFailed ? RAISONS.motDePasse : RAISONS.injoignable };
    }
    try {
      const uidvalidity = messagerie.uidvalidity;
      const ancien = (await lire(config, SQL_DERNIER_ANCIEN, [boite.boite_id, uidvalidity]))[0]?.dernier;
      const depart = new Date(Math.max(new Date(boite.depart).getTime(), ancien ? new Date(ancien).getTime() - UN_JOUR_MS : 0));
      let liste;
      try { liste = await borner(messagerie.lister(depart)); } catch { return { ...bilan, raison: RAISONS.interrompue }; }
      const etats = new Map((await lire(config, SQL_ETATS, [boite.boite_id, uidvalidity])).map((l) => [Number(l.uid), l]));
      const sansSuite = (e) => (e ? Number(e.essais) - Number(e.echecs) : 0);
      const aLire = liste.filter((m) => {
        const e = etats.get(m.uid);
        if (!e) return true;
        if (e.vu) return false;
        if (sansSuite(e) >= ESSAIS_MAX || !Number(e.echecs)) return true;
        const attente = Math.min(ATTENTE_MIN_MS * 2 ** (Number(e.echecs) - 1), ATTENTE_MAX_MS);
        return maintenant() - new Date(e.dernier_echec).getTime() >= attente;
      });
      let deSuite = 0;
      for (const m of aLire.slice(0, EMAILS_PAR_TOURNEE)) {
        if (fin - maintenant() < RESTE_MIN_MS || deSuite >= ECHECS_DE_SUITE_MAX) break;
        const tracer = (etat) => ecrire(config, SQL_TRACE, [boite.boite_id, uidvalidity, m.uid, etat]);
        const deposer = (courriel) => depot.deposer(boite.code, courriel).then(async (r) => {
          await tracer('vu');
          if (!r.deja) bilan.deposes += 1;
          if (r.classer) aClasser.push(r.classer);
        });
        if (sansSuite(etats.get(m.uid)) >= ESSAIS_MAX) {
          journal({ severity: 'ERROR', action: 'courrier_releve', statut: 'erreur', code: 'email_abandonne', uid: m.uid, uidvalidity });
          // Si ce dépôt échoue, rien n'est écrit : il sera retenté à la prochaine tournée.
          try { await borner(deposer(minimal(boite, m, uidvalidity))); } catch { bilan.echecs += 1; deSuite += 1; }
          continue;
        }
        // La trace AVANT le téléchargement : un essai resté sans « vu » ni « echec » veut dire que le processus est tombé.
        await tracer('essai');
        try {
          const tropLourd = m.taille > TAILLE_EMAIL_MAX;
          const source = await borner(tropLourd ? messagerie.entetes(m.uid) : messagerie.source(m.uid));
          const courriel = await traduire(source, {
            tropLourd, uid: m.uid, uidvalidity, recuLe: m.date, adresseBoite: boite.adresse, serveurAuth: reglage.serveur_auth,
          });
          if (courriel.aEcarter) { await tracer('vu'); deSuite = 0; continue; }   // une réponse à l'un de nos e-mails automatiques, ou notre copie d'un e-mail envoyé depuis l'écran : jamais déposée, jamais lue par une IA
          await borner(deposer(courriel));
          deSuite = 0;
        } catch {
          bilan.echecs += 1;
          deSuite += 1;
          await tracer('echec').catch(() => {});
        }
      }
      return bilan;
    } finally {
      await avecDelai(Promise.resolve(messagerie.fermer()), DELAI_FERMETURE_MS).catch(() => {});
    }
  }

  /** Le classement automatique, APRÈS les dépôts : son propre budget, hors du délai par e-mail ; il ne compte jamais un e-mail en échec. */
  async function classerEnsuite(aClasser, budgetClassementMs, dire) {
    const fin = maintenant() + budgetClassementMs;
    for (const classer of aClasser) {
      const reste = fin - maintenant();
      try {
        if (reste <= 0) throw new Error('budget');
        await avecDelai(classer(() => maintenant() < fin), reste);
      } catch {
        dire('classement_interrompu', {}, 'erreur');
        return;
      }
    }
  }

  /** LA ROUTINE (toutes les 5 minutes). Ne lève jamais : une panne est journalisée par un code. */
  async function routine({ budgetMs = BUDGET_MS, budgetClassementMs = BUDGET_CLASSEMENT_MS } = {}) {
    const debut = maintenant();
    const dire = (code, plus = {}, statut = 'ok') => journal({ action: 'courrier_releve', statut, code, dureeMs: maintenant() - debut, ...plus });
    const rien = (motif) => { dire('rien_a_lire', { message: 'courrier : rien à lire', motif }); return { rien: true, motif }; };
    try {
      let config;
      try { config = await lireConfiguration(); } catch (e) { return rien(e instanceof ConfigurationAbsente ? 'pas_branchee' : 'configuration_illisible'); }
      let boites;
      try {
        if (!(await lire(config, SQL_INSTALLE, []))[0]?.installe) return rien('pas_installe');
        boites = await lire(config, SQL_BOITES, []);
      } catch (e) {
        if (e instanceof ErreurConnexionBase || e?.code === DROITS_MANQUANTS) {
          const code = e?.code === DROITS_MANQUANTS ? 'droits_manquants' : 'base_injoignable';
          dire(code, { severity: 'ERROR' }, 'erreur');
          return { erreur: true, motif: code };
        }
        if (CODES_PAS_INSTALLE.has(e?.code)) return rien('pas_installe');
        throw e;
      }
      if (!boites.length) return rien('aucune_boite');
      const depot = creerDepot(config);
      const total = { boites: 0, deposes: 0, echecs: 0, ratees: 0 };
      const aClasser = [];
      for (const boite of boites) {
        if (maintenant() - debut > budgetMs) break;
        try {
          const id = await commencer(config, boite);
          if (!id) continue;
          let b;
          try { b = await lireBoite(config, boite, depot, debut + budgetMs, aClasser); } catch { b = { raison: RAISONS.interrompue, deposes: 0, echecs: 0 }; }
          // « ratee » seulement si la boîte n'a pas pu être lue ; des e-mails en échec dans une boîte lue = « reussie », avec leur nombre.
          const note = b.raison ?? (b.echecs ? `E-mails en échec : ${b.echecs}` : null);
          await ecrire(config, SQL_TOURNEE, [boite.boite_id, b.raison ? 'ratee' : 'reussie', b.deposes, note, id]);
          total.boites += 1; total.deposes += b.deposes; total.echecs += b.echecs; total.ratees += b.raison ? 1 : 0;
        } catch {
          dire('boite_en_erreur', {}, 'erreur');
        }
      }
      dire('releve', total, total.ratees || total.echecs ? 'erreur' : 'ok');
      await classerEnsuite(aClasser, budgetClassementMs, dire);
      return total;
    } catch {
      dire('releve_en_panne', {}, 'erreur');
      return { erreur: true };
    }
  }

  return { routine };
}
