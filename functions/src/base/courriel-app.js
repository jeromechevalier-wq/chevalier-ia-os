// Gabarit « fenêtre e-mail », PR E3 : le SERVICE D'ÉCRAN qui envoie l'e-mail qu'une personne vient d'écrire (bouton « Envoyer »). Préfixe `courriel_`, écran seulement.
// Cinq actions (la cinquième, `courriel_suivi`, E5 : une lecture, voir plus bas) : `courriel_etat` (la boîte d'envoi de l'espace est-elle branchée ?), `courriel_envoyer`, et, pour les comptes TITULAIRES seulement (PR E4, Réglages > « Boîte d'envoi des e-mails ») :
// `courriel_regler` (teste la connexion, range le secret, envoie un e-mail d'essai à la boîte elle-même) et `courriel_debrancher`. Leurs contrôles sans réseau sont dans courriel-reglage.js.
// RÈGLES :
//  - Personne d'autre qu'une personne à l'écran : toute voie autre que `navigateur` (assistant, n8n, robots) est refusée ICI, avant la base ; rien n'est branché dans le serveur de l'assistant ;
//    la base refuse aussi (règle par ligne « écran seulement » de la migration 231).
//  - L'expéditeur vient TOUJOURS du secret de l'espace (`<ESPACE>_COURRIEL_ENVOI_SMTP`), jamais de la demande. Ni copie cachée ni adresse de réponse. La valeur du secret n'est jamais rendue ni journalisée ;
//    seule l'adresse nue de la boîte est rendue à l'écran (« De : »).
//  - Usages en LISTE FERMÉE (courriel-usages.js) : qui peut envoyer, quel sujet, quelles pièces, quel geste métier. Un usage inconnu est refusé.
//  - L'ordre d'un envoi (spec § 6.4 et § 17) : 1. contrôles sans base ; 2. droits de l'usage, lecture du secret (il donne l'adresse mise en copie) ; 3. transaction 1 : réservation du numéro de
//    demande (`courriel_reserver` : déjà vu, à confirmer, plafond du jour) puis contrôle du sujet et des pièces par l'usage ; 4. lecture des pièces proposées, poids recompté ici ; 5. envoi
//    (un seul nouvel essai, seulement si la boîte n'a pas répondu AVANT le contenu) ; 6. transaction 2 : l'issue (`courriel_noter_issue`) et le geste métier de l'usage ;
//    7. si la transaction 2 est annulée alors que l'e-mail est parti : transaction 3, « parti, geste non joué ».
//  - Jamais « parti » pour un e-mail pas parti, jamais « rien n'est parti » dans le doute : une coupure pendant l'envoi, ou un envoi qui dépasse son temps, n'écrit AUCUNE issue et répond « incertain ».
//  - Durée bornée : la porte coupe à 120 s ; l'envoi (essai et nouvel essai) doit finir avant BUDGET_ENVOI_MS, ce qui laisse le temps d'écrire l'issue.
//  - Journal : une ligne par envoi, liste blanche (ligneDeJournalCourrielApp) : des codes et des nombres. Jamais une adresse, un objet, un texte, un nom de fichier ni le texte d'une erreur.
//  - Régler la boîte (E4) : le serveur d'envoi vient d'une LISTE FERMÉE (dans le fichier d'envoi), jamais de la demande. Connexion refusée : rien n'est écrit. Connexion acceptée : le secret est écrit
//    par l'écrivain injecté, PUIS l'e-mail d'essai part, à la boîte elle-même et à elle seule. Le mot de passe n'est jamais relu, renvoyé ni journalisé.
// L'envoi lui-même est injecté (`envoyer`), la vérification d'une connexion aussi (`verifier`) : le seul fichier qui parle à un serveur d'envoi reste tresorerie-courriel-envoi.js.
import { randomUUID } from 'node:crypto';
import { creerAccesBase } from './porte-base.js';
import { ErreurPorte } from './porte-requetes.js';
import { ErreurConnexionBase } from './cloudsql.js';
import { lireReglageEnvoi, typeDeBoite, CODES_ENVOI, PREFIXE_ID_APP } from './tresorerie-courriel-envoi.js';
import { lireFichierFacture } from './reserve-factures.js';
import { nomPourNommer } from '../securite/nom-espace.js';
import { CONTROLE_OBJET } from '../../partage/email-logique.js';
import { USAGES_COURRIEL, RefusUsage, usageValide } from './courriel-usages.js';
import { lireSuivi, referencesValides } from './courriel-suivi.js';
import { ACTIONS_REGLAGE_COURRIEL, BUDGET_VERIFICATION_MS, BUDGET_ECRITURE_MS, OBJET_ESSAI, MESSAGE_ESSAI, controlerReglage, refusReglage, refusNonTitulaire, texteBoiteBranchee, texteBoiteDebranchee, brancheLe } from './courriel-reglage.js';

export const PREFIXE_COURRIEL_APP = 'courriel_';
export const ACTIONS_COURRIEL_APP = Object.freeze(['courriel_etat', 'courriel_envoyer', ...ACTIONS_REGLAGE_COURRIEL, 'courriel_suivi']);
/** Les refus rendus à l'écran (spec § 17.1) : liste fermée, les phrases sont dans la brique d'écran. */
export const CODES_REFUS_COURRIEL = Object.freeze(['pas_branche', 'boite_refusee', 'boite_injoignable', 'envoi_refuse', 'plafond', 'adresse_refusee', 'piece_refusee', 'trop_lourd', 'texte_refuse', 'usage_refuse', 'autre']);

// ---------------------------------------------------------------- limites (les mêmes qu'à l'écran, js/os/email-logique.js : un test les compare)
export const MAX_ADRESSES = 10;
export const MAX_LONGUEUR_ADRESSE = 254;
export const MAX_OBJET = 200;
export const MAX_MESSAGE = 20000;
export const MAX_PIECES = 10;
export const POIDS_MAX = 10 * 1024 * 1024;
export const MAX_NOM_PIECE = 100;
export const EXTENSIONS_PERMISES = Object.freeze(['pdf', 'jpg', 'jpeg', 'png', 'xlsx', 'docx', 'csv', 'txt']);
/** 50 e-mails par jour et par espace (choix validé n° 5) : compté par la base. */
export const PLAFOND_JOUR = 50;

// ---------------------------------------------------------------- durées
/** La porte (fonction basePorte) coupe une demande à 120 secondes. */
export const LIMITE_PORTE_MS = 120_000;
/** L'envoi (essai et nouvel essai) doit être fini à ce moment-là, compté depuis l'arrivée de la demande : il reste 30 s pour écrire l'issue et répondre. */
export const BUDGET_ENVOI_MS = 90_000;
/** Aucun essai ne commence s'il lui reste moins que cela. */
export const RESTE_MIN_ESSAI_MS = 15_000;
/** La lecture des pièces proposées dans la réserve. */
export const BUDGET_PIECES_MS = 30_000;
/** Les délais d'un essai (connexion, accueil du serveur, inactivité), plus courts que ceux des robots. */
export const DELAIS_ESSAI = Object.freeze({ connexion: 10_000, accueil: 10_000, inactivite: 30_000 });

export const MESSAGE_ALERTE_BOITE = 'courriel app : boite refusee';
export const MESSAGE_ALERTE_TRACE = 'courriel app : trace non ecrite';

const MESSAGES = Object.freeze({
  pas_branche: 'L’envoi depuis l’appli n’est pas branché dans cet espace.',
  boite_refusee: 'La boîte d’envoi refuse la connexion. Rien n’est parti.',
  boite_injoignable: 'La boîte d’envoi ne répond pas. Rien n’est parti.',
  envoi_refuse: 'Le serveur d’envoi a refusé l’e-mail. Rien n’est parti.',
  plafond: 'Le maximum d’e-mails du jour est atteint pour cet espace.',
  adresse_refusee: 'Une adresse a été refusée. Rien n’est parti.',
  piece_refusee: 'Une pièce jointe a été refusée. Rien n’est parti.',
  trop_lourd: 'Trop lourd : 10 Mo au plus pour toutes les pièces. Rien n’est parti.',
  texte_refuse: 'L’objet ou le message a été refusé. Rien n’est parti.',
  usage_refuse: 'Cet e-mail ne peut pas être envoyé depuis l’appli.',
  autre: 'L’e-mail n’a pas pu partir. Rien n’est parti.',
});
const STATUTS = Object.freeze({ adresse_refusee: 400, piece_refusee: 400, trop_lourd: 400, texte_refuse: 400, autre: 400, usage_refuse: 403 });
/** Un refus rendu à l'écran : un code de la liste fermée, sa phrase fixe. Tout refus dit « rien n'est parti ». */
export const refusCourriel = (code) => {
  const c = CODES_REFUS_COURRIEL.includes(code) ? code : 'autre';
  return new ErreurPorte(STATUTS[c] ?? 409, c, MESSAGES[c]);
};

// ---------------------------------------------------------------- le secret
/** Le nom du secret de la boîte d'envoi de l'espace : `<ESPACE>_COURRIEL_ENVOI_SMTP` (construit comme celui de l'e-mail du lundi ; jamais une valeur de la base ni de la demande). */
export const nomSecretCourrielApp = (espace) => `${nomPourNommer(String(espace), { majuscules: true }) ?? 'ESPACE_INVALIDE'}_COURRIEL_ENVOI_SMTP`;

// ---------------------------------------------------------------- adresses
// LA règle unique de l'écran, du serveur et de la base : `est_email` (migration 009, ASCII, majuscules ou minuscules) et 254 caractères au plus. Aucun espace, aucun retour à la ligne, aucun signe d'en-tête.
const FORME_ADRESSE = /^[a-z0-9._%+'-]+@[a-z0-9-]+(\.[a-z0-9-]+)*\.[a-z]{2,}$/i;
export const adresseValide = (a) => typeof a === 'string' && a.length <= MAX_LONGUEUR_ADRESSE && FORME_ADRESSE.test(a);
/** L'adresse nue de l'expéditeur du secret (« Nom <adresse> » ou « adresse ») ; null si elle ne suit pas la règle. */
export function adresseNue(de) {
  const texte = String(de ?? '').trim();
  const m = /<([^<>]*)>$/.exec(texte);
  const a = (m ? m[1] : texte).trim();
  return adresseValide(a) ? a : null;
}

// ---------------------------------------------------------------- textes
// Objet : une ligne, jamais un second en-tête glissé dedans. La règle (CONTROLE_OBJET) est celle de l'écran : js/os/email-logique.js.
// Message : texte simple ; retours à la ligne et tabulations permis, aucun autre caractère de contrôle.
const CONTROLE_MESSAGE = /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/;

// ---------------------------------------------------------------- pièces ajoutées
/** L'extension d'un nom de fichier, en minuscules ; '' s'il n'y en a pas. */
export function extension(nom) {
  const m = /\.([A-Za-z0-9]{1,8})$/.exec(String(nom ?? '').trim());
  return m ? m[1].toLowerCase() : '';
}
/** Le nom d'une pièce, nettoyé comme à l'écran : pas de chemin, pas de caractère de contrôle ni de signe d'en-tête, 100 caractères au plus (l'extension est gardée). '' = nom illisible. */
export function nomPropre(nom) {
  let n = String(nom ?? '').split(/[\\/]/).pop().replace(/[\u0000-\u001f\u007f-\u009f\u2028\u2029"<>|:*?]/g, ' ').replace(/\s+/g, ' ').trim();
  if (!n || /^\.+$/.test(n)) return '';
  if (n.length > MAX_NOM_PIECE) {
    const ext = extension(n);
    n = ext ? `${n.slice(0, MAX_NOM_PIECE - ext.length - 1).trim()}.${ext}` : n.slice(0, MAX_NOM_PIECE);
  }
  return n;
}
/** Le nom d'une pièce proposée par l'appli (rendu par l'usage, ex. « FA-1 du 12/03/26.pdf ») : une barre n'y est pas un chemin, elle devient un tiret. */
export const nomPieceProposee = (nom) => nomPropre(String(nom ?? '').replace(/[\\/]+/g, '-'));
const debute = (contenu, octets) => contenu.length >= octets.length && octets.every((o, i) => contenu[i] === o);
const PDF = [0x25, 0x50, 0x44, 0x46, 0x2d];                           // « %PDF- »
const JPG = [0xff, 0xd8, 0xff];
const PNG = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];
const CLASSEUR = [0x50, 0x4b, 0x03, 0x04];                            // .xlsx et .docx : toujours ce début
/** Les premiers octets sont-ils ceux du type annoncé par le nom ? Vérifié pour PDF, JPG, PNG (spec § 4.4) et pour .xlsx / .docx. Un fichier CSV ou texte n'a pas de début fixe. */
export function premiersOctetsDuType(ext, contenu) {
  if (ext === 'pdf') return debute(contenu, PDF);
  if (ext === 'jpg' || ext === 'jpeg') return debute(contenu, JPG);
  if (ext === 'png') return debute(contenu, PNG);
  if (ext === 'xlsx' || ext === 'docx') return debute(contenu, CLASSEUR);
  return true;
}
const BASE64 = /^[A-Za-z0-9+/]*={0,2}$/;
const BASE64_MAX = Math.ceil(POIDS_MAX / 3) * 4;   // 10 Mo une fois en base64 (comme le dépôt d'une facture)

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const objetSimple = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
const sansDoublon = (liste) => { const vus = new Set(); return liste.filter((x) => { const k = x.toLowerCase(); if (vus.has(k)) return false; vus.add(k); return true; }); };

/**
 * Les contrôles SANS BASE d'une demande `courriel_envoyer` (contrat du § 17.1). Rend la demande propre :
 * { usage, cible, demandeId, a, cc, copieAMoi, objet, message, proposees (uuid), ajoutees ([{ nom, contenu: Buffer }]), poidsAjoute, renvoyer }, ou lève le refus (code fermé).
 * Un champ inconnu de la demande (un expéditeur, une copie cachée…) n'est jamais lu.
 */
export function controlerDemande(d) {
  if (!objetSimple(d)) throw refusCourriel('autre');
  if (typeof d.demande_id !== 'string' || !UUID.test(d.demande_id)) throw refusCourriel('autre');
  if (typeof d.usage !== 'string' || !/^[a-z][a-z0-9_]{1,39}$/.test(d.usage)) throw refusCourriel('usage_refuse');
  if (!objetSimple(d.cible ?? {})) throw refusCourriel('usage_refuse');
  for (const c of ['copie_a_moi', 'renvoyer']) if (d[c] !== undefined && typeof d[c] !== 'boolean') throw refusCourriel('autre');

  // Adresses : la règle unique, 10 au plus dans chaque champ, au moins une dans « À ».
  const a = d.a;
  const cc = d.cc ?? [];
  if (!Array.isArray(a) || !Array.isArray(cc) || a.length < 1 || a.length > MAX_ADRESSES || cc.length > MAX_ADRESSES || ![...a, ...cc].every(adresseValide)) throw refusCourriel('adresse_refusee');
  const destinataires = sansDoublon(a);
  const dejaA = new Set(destinataires.map((x) => x.toLowerCase()));
  const copies = sansDoublon(cc).filter((x) => !dejaA.has(x.toLowerCase()));

  // Objet : une ligne, 200 caractères. Message : 20 000 caractères.
  if (typeof d.objet !== 'string' || typeof d.message !== 'string') throw refusCourriel('texte_refuse');
  const objet = d.objet.trim();
  if (!objet || objet.length > MAX_OBJET || CONTROLE_OBJET.test(d.objet)) throw refusCourriel('texte_refuse');
  if (!/\S/.test(d.message) || d.message.length > MAX_MESSAGE || CONTROLE_MESSAGE.test(d.message)) throw refusCourriel('texte_refuse');

  // Pièces proposées : des identifiants seulement (jamais un chemin de fichier). Pièces ajoutées : { nom, contenu en base64 }.
  const proposees = d.pieces_proposees ?? [];
  const brutes = d.pieces_ajoutees ?? [];
  if (!Array.isArray(proposees) || !Array.isArray(brutes) || proposees.length + brutes.length > MAX_PIECES) throw refusCourriel('piece_refusee');
  if (!proposees.every((id) => typeof id === 'string' && UUID.test(id)) || new Set(proposees.map((id) => id.toLowerCase())).size !== proposees.length) throw refusCourriel('piece_refusee');
  if (!brutes.every((p) => objetSimple(p) && typeof p.nom === 'string' && typeof p.contenu === 'string')) throw refusCourriel('piece_refusee');
  if (brutes.reduce((s, p) => s + p.contenu.length, 0) > BASE64_MAX + 4 * brutes.length) throw refusCourriel('trop_lourd');   // avant de décoder quoi que ce soit
  const ajoutees = [];
  let poidsAjoute = 0;
  for (const p of brutes) {
    const nom = nomPropre(p.nom);
    const ext = extension(nom);
    if (!nom || !EXTENSIONS_PERMISES.includes(ext) || p.contenu.length % 4 !== 0 || !BASE64.test(p.contenu)) throw refusCourriel('piece_refusee');
    const contenu = Buffer.from(p.contenu, 'base64');
    if (contenu.length === 0 || !premiersOctetsDuType(ext, contenu)) throw refusCourriel('piece_refusee');
    poidsAjoute += contenu.length;
    ajoutees.push({ nom, contenu });
  }
  if (poidsAjoute > POIDS_MAX) throw refusCourriel('trop_lourd');

  return { usage: d.usage, cible: d.cible ?? {}, demandeId: d.demande_id.toLowerCase(), a: destinataires, cc: copies, copieAMoi: d.copie_a_moi === true, objet, message: d.message,
    proposees: proposees.map((id) => id.toLowerCase()), ajoutees, poidsAjoute, renvoyer: d.renvoyer === true };
}

// ---------------------------------------------------------------- l'issue d'un essai d'envoi
/**
 * Ce qu'un échec du fichier d'envoi veut dire pour l'écran. Rend { certain, code, reessayer } :
 *  - certain (rien n'est parti) avec le code rendu à l'écran : `boite_refusee` (réglage ou mot de passe refusé, AVANT le contenu), `boite_injoignable` (pas de réponse AVANT le contenu :
 *    le seul cas où un nouvel essai est permis), `envoi_refuse` (le serveur d'envoi a refusé l'e-mail), `autre` (demande refusée avant toute connexion) ;
 *  - pas certain : une coupure ou un délai dépassé PENDANT l'envoi du contenu, ou une panne qu'on ne sait pas lire : « incertain », jamais de nouvel essai.
 */
export function lireEchecEnvoi(e) {
  const code = CODES_ENVOI.includes(e?.code) ? e.code : 'autre';
  const avant = e?.avantContenu === true;
  if (code === 'reglage_smtp') return { certain: true, code: 'boite_refusee', reessayer: false };
  if (code === 'smtp_refuse') return { certain: true, code: avant ? 'boite_refusee' : 'envoi_refuse', reessayer: false };
  if (code === 'smtp_injoignable' && avant) return { certain: true, code: 'boite_injoignable', reessayer: true };
  if (e?.sansConnexion === true) return { certain: true, code: 'autre', reessayer: false };
  return { certain: false, code: 'incertain', reessayer: false };
}

// ---------------------------------------------------------------- journal
const NOMBRES_JOURNAL = ['dureeMs', 'destinataires', 'copies', 'pieces_proposees', 'pieces_ajoutees', 'poids', 'acceptes', 'refusees', 'essais', 'port'];
const MOTS_JOURNAL = ['evenement', 'action', 'usage', 'statut', 'code', 'metier', 'type', 'essai'];   // `type` : le mot du type de boîte (liste fermée) ; `essai` : ce que l'e-mail d'essai est devenu ; `port` : 465 ou 587
const MOT = /^[a-z][a-z0-9_]{0,39}$/;
/** Une ligne du journal du serveur : LISTE BLANCHE. Des mots courts sans signe (jamais une adresse : « @ » et « . » n'y passent pas) et des nombres ; un message fixe pour l'alerte. */
export function ligneDeJournalCourrielApp(entree) {
  const ligne = { severity: entree?.severity === 'ERROR' ? 'ERROR' : (entree?.severity === 'WARNING' ? 'WARNING' : 'INFO') };
  if ([MESSAGE_ALERTE_BOITE, MESSAGE_ALERTE_TRACE].includes(entree?.message)) ligne.message = entree.message;
  for (const c of MOTS_JOURNAL) if (typeof entree?.[c] === 'string' && MOT.test(entree[c])) ligne[c] = entree[c];
  for (const c of NOMBRES_JOURNAL) if (Number.isFinite(entree?.[c])) ligne[c] = Math.round(entree[c]);
  return JSON.stringify(ligne);
}

// ---------------------------------------------------------------- le service
const SQL_ETAT = 'select public.courriel_lire_etat($1::integer) as r';
const SQL_RESERVER = 'select public.courriel_reserver($1::uuid, $2::text, $3::jsonb, $4::text[], $5::text[], $6::uuid[], $7::integer, $8::integer, $9::bigint, $10::boolean, $11::integer) as r';
const SQL_ISSUE = 'select public.courriel_noter_issue($1::uuid, $2::text, $3::text, $4::timestamptz, $5::integer, $6::boolean, $7::uuid, $8::bigint) as r';
const CODES_PAS_INSTALLE = new Set(['42P01', '42883', '42704', '3F000']);
/** Les refus de la base (P0001, code dans `detail`) → les codes rendus à l'écran. */
const REFUS_BASE = Object.freeze({ plafond: 'plafond', adresse_refusee: 'adresse_refusee', usage_refuse: 'usage_refuse', cible_invalide: 'usage_refuse', pieces_invalides: 'piece_refusee' });
const DEPASSE = Symbol('depasse');

/** Par défaut : une attente qu'on peut annuler (la minuterie ne retient jamais le processus). */
function attendreParDefaut(ms) {
  let minuterie;
  const promesse = new Promise((resoudre) => { minuterie = setTimeout(resoudre, ms); });
  promesse.annuler = () => clearTimeout(minuterie);
  return promesse;
}

/**
 * Fabrique le service. Tout est injecté (les essais tournent sans base, sans secret et sans réseau) :
 *  lireConfiguration, ouvrirConnexion : ceux de la porte ; lireSecret(nom) : le lecteur de secrets de la porte ; stockage : la réserve des factures (pièces proposées) ;
 *  estCompteAutorise(email) : un compte qui écrit dans l'espace ; outilsUsages : ce que les usages reçoivent pour décider qui peut envoyer (ex. estTitulaire) ;
 *  envoyer(args) : `envoyerCourriel` du fichier d'envoi ; usages : le registre (liste fermée) ; maintenant, attendre(ms), journal.
 *  Pour régler la boîte (E4) : ecrireSecret(nom, texte) : l'écrivain de secrets (absent : « pas possible pour l'instant ») ; verifier(args) : `verifierBoite` du fichier d'envoi ;
 *  numeroDemande() : le numéro de demande de l'e-mail d'essai (un uuid neuf). Le compte titulaire est reconnu par `outilsUsages.estTitulaire`, le même que pour l'usage « essai ».
 * Rend { executer, actions, prefixe, ecranSeulement }.
 */
export function creerServiceCourrielApp({ lireConfiguration, ouvrirConnexion, lireSecret, ecrireSecret = null, stockage = null, estCompteAutorise, outilsUsages = {}, envoyer, verifier = null, usages = USAGES_COURRIEL,
  numeroDemande = randomUUID, maintenant = Date.now, attendre = attendreParDefaut, journal = () => {} }) {
  const acces = creerAccesBase({ ouvrirConnexion, maintenant });
  // Seules les déclarations bien formées, rangées sous leur propre nom, sont servies.
  const registre = new Map(Object.entries(usages ?? {}).filter(([nom, u]) => usageValide(u) && u.nom === nom));
  const outils = Object.freeze({ ...outilsUsages });

  /** Une promesse bornée : rend DEPASSE si elle n'a pas fini à temps (sa réponse tardive est ignorée, jamais une promesse rejetée sans personne pour l'entendre). */
  async function borner(promesse, ms) {
    promesse.catch(() => {});
    const limite = attendre(Math.max(0, ms));
    try { return await Promise.race([promesse, Promise.resolve(limite).then(() => DEPASSE)]); } finally { limite?.annuler?.(); }
  }

  /** La boîte d'envoi de l'espace : { reglage, de, depuis, choix } (de = l'adresse nue ; depuis = la date du branchement, ou null ; choix = le type et le numéro, ou null), ou null si elle n'est pas branchée (secret absent, illisible, « débranché », ou expéditeur hors règle). */
  async function lireBoite(config) {
    let brut = null;
    try { brut = await lireSecret(nomSecretCourrielApp(config.espace)); } catch { return null; }
    const reglage = lireReglageEnvoi(brut);
    const de = reglage ? adresseNue(reglage.de) : null;
    return de ? { reglage, de, depuis: brancheLe(brut), choix: typeDeBoite(reglage) } : null;
  }

  /** Ce compte est-il titulaire de l'espace ? Demandé au serveur à CHAQUE appel ; une panne ou une fiche illisible = non. */
  async function estTitulaire(qui) {
    try { return typeof outils.estTitulaire === 'function' && (await outils.estTitulaire(qui)) === true; } catch { return false; }
  }

  function traduire(e) {
    if (e instanceof ErreurPorte) return e;
    if (e instanceof RefusUsage) return refusCourriel(e.code);
    if (CODES_PAS_INSTALLE.has(e?.code)) return refusCourriel('pas_branche');   // base sans la migration 231 : l'envoi n'est pas branché dans cet espace
    if (e?.code === 'P0001') {
      const detail = typeof e.detail === 'string' ? e.detail : '';
      if (detail === 'acces_refuse') return new ErreurPorte(403, 'acces_refuse', 'Accès à la base refusé.');
      return refusCourriel(REFUS_BASE[detail] ?? 'autre');
    }
    if (e instanceof ErreurConnexionBase) return new ErreurPorte(503, 'base_injoignable', 'La base a un souci, réessaie dans un instant.');
    return new ErreurPorte(500, 'base', 'La base a un souci, réessaie dans un instant.');
  }

  /** Ce que la base dit des envois de l'espace (lève si la base ne répond pas, ou sans la migration 231). */
  const lireEnvois = (config, qui) => acces.dansTransaction(config, { voie: 'navigateur', utilisateur: qui }, true, async (cx) => (await cx.interroger(SQL_ETAT, [PLAFOND_JOUR])).rows[0]?.r);

  // ————— courriel_etat —————
  // `pourReglage` (E4) : l'écran des Réglages d'un TITULAIRE reçoit en plus `branche_le` (la date du branchement, ou null) et, s'ils se reconnaissent, `type` et `numero` (jamais le serveur). Tout autre compte, ou toute autre demande : la réponse du contrat, sans rien de plus.
  async function etat(config, qui, pourReglage = false) {
    const plus = (depuis) => (pourReglage ? { branche_le: depuis } : {});
    const pasBranche = { branche: false, de: null, restant_aujourd_hui: null, ...plus(null) };
    const boite = await lireBoite(config);
    if (!boite) return pasBranche;
    let lu;
    try {
      lu = await lireEnvois(config, qui);
    } catch (e) {
      if (CODES_PAS_INSTALLE.has(e?.code)) return pasBranche;
      throw e;
    }
    const restant = Number(lu?.restant);
    return { branche: true, de: boite.de, restant_aujourd_hui: Number.isInteger(restant) && restant >= 0 ? restant : null, ...plus(boite.depuis), ...(pourReglage ? boite.choix : null) };
  }

  // ————— courriel_suivi (E5) —————
  // Une LECTURE pour l'écran d'un usage (courriel-suivi.js) : parmi ces références de gestes métier, lesquelles viennent d'un e-mail parti, quand et à qui.
  // Mêmes gardes que l'envoi : usage connu, compte permis par l'usage. Rien n'est écrit. Base sans la migration 231 : aucune ligne (l'écran montre alors ses contacts comme avant).
  async function suivi(config, qui, d) {
    const usage = typeof d.usage === 'string' ? registre.get(d.usage) : null;
    if (!usage) throw refusCourriel('usage_refuse');
    if (!referencesValides(d.references)) throw refusCourriel('autre');
    let peut = false;
    try { peut = (await usage.peutEnvoyer({ qui, outils })) === true; } catch { peut = false; }
    if (!peut) throw refusCourriel('usage_refuse');
    if (!d.references.length) return { envois: [] };
    try {
      return { envois: await acces.dansTransaction(config, { voie: 'navigateur', utilisateur: qui }, true, (cx) => lireSuivi(cx, usage.nom, d.references)) };
    } catch (e) {
      if (CODES_PAS_INSTALLE.has(e?.code)) return { envois: [] };
      throw e;
    }
  }

  // ————— courriel_envoyer —————
  /** Ce qu'on rend pour un numéro de demande DÉJÀ VU : jamais un second envoi. */
  function rendreDejaVu(r) {
    if (r.etat === 'parti') return { etat: 'deja_parti', parti_le: r.parti_le ?? null };
    // Un échec noté : le même refus qu'alors (rien n'est parti ; l'écran prend alors un nouveau numéro de demande).
    if (r.etat === 'echec') throw refusCourriel(r.code);
    return { etat: 'incertain' };   // en cours (une autre demande l'envoie peut-être en ce moment) ou incertain
  }

  /** `boiteDonnee` (E4, e-mail d'essai seulement) : la boîte qui vient d'être vérifiée et rangée, pour ne pas dépendre d'une relecture du secret. */
  async function envoyerDemande(config, qui, d, debut, noter, boiteDonnee = null) {
    const demande = controlerDemande(d);
    noter.usage = demande.usage;
    const usage = registre.get(demande.usage);
    if (!usage) throw refusCourriel('usage_refuse');
    const cible = usage.cible(demande.cible);
    if (!objetSimple(cible)) throw refusCourriel('usage_refuse');
    if (demande.proposees.length && !usage.controler) throw refusCourriel('piece_refusee');
    if (demande.ajoutees.length && usage.piecesAjoutees !== true) throw refusCourriel('piece_refusee');
    let peut = false;
    try { peut = (await usage.peutEnvoyer({ qui, outils })) === true; } catch { peut = false; }
    if (!peut) throw refusCourriel('usage_refuse');

    // La boîte : son adresse nue est mise en copie visible si la personne l'a demandé (jamais en double, jamais comptée dans les 10).
    const boite = boiteDonnee ?? await lireBoite(config);
    if (!boite) throw refusCourriel('pas_branche');
    const dansLaDemande = new Set([...demande.a, ...demande.cc].map((x) => x.toLowerCase()));
    const copies = demande.copieAMoi && !dansLaDemande.has(boite.de.toLowerCase()) ? [...demande.cc, boite.de] : demande.cc;
    Object.assign(noter, { destinataires: demande.a.length, copies: copies.length, pieces_proposees: demande.proposees.length, pieces_ajoutees: demande.ajoutees.length, poids: demande.poidsAjoute });

    const ecran = (travail, options) => acces.dansTransaction(config, { voie: 'navigateur', utilisateur: qui }, false, travail, null, options);

    // Transaction 1 : la réservation d'abord (un numéro déjà vu ne regarde rien d'autre), puis le contrôle du sujet et des pièces par l'usage (une levée annule la réservation).
    const reserve = await ecran(async (cx) => {
      const r = (await cx.interroger(SQL_RESERVER, [demande.demandeId, demande.usage, JSON.stringify(cible), demande.a, copies, demande.proposees, demande.proposees.length,
        demande.ajoutees.length, demande.proposees.length ? null : demande.poidsAjoute, demande.renvoyer, PLAFOND_JOUR])).rows[0]?.r;
      if (r?.resultat !== 'reserve') return { r };
      let pieces = [];
      if (usage.controler) {
        const rendu = await usage.controler(cx, { cible, pieces: [...demande.proposees], qui });
        pieces = Array.isArray(rendu?.pieces) ? rendu.pieces : [];
        const conformes = pieces.length === demande.proposees.length && pieces.every((p, i) => objetSimple(p) && String(p.id).toLowerCase() === demande.proposees[i]
          && typeof p.chemin === 'string' && p.chemin !== '' && nomPieceProposee(p.nom) !== '');
        if (!conformes) throw refusCourriel('piece_refusee');
      }
      return { r, pieces };
    }, { sansSuite: true });
    const r = reserve.r;
    if (r?.resultat === 'deja_vu') return rendreDejaVu(r);
    if (r?.resultat === 'a_confirmer') return { etat: 'a_confirmer', minutes: Number.isFinite(Number(r.minutes)) ? Number(r.minutes) : 0 };
    if (r?.resultat !== 'reserve' || typeof r.envoi_id !== 'string') throw new ErreurPorte(500, 'base', 'La base a un souci, réessaie dans un instant.');
    const envoiId = r.envoi_id;

    /** Un échec CERTAIN après la réservation : son issue est écrite (la ligne ne compte plus dans le plafond), puis le refus part à l'écran. */
    const echouer = async (code) => {
      try {
        await ecran((cx) => cx.interroger(SQL_ISSUE, [envoiId, 'echec', code, null, 0, false, null, null]), { sansSuite: true });
      } catch { journal({ severity: 'ERROR', message: MESSAGE_ALERTE_TRACE, evenement: 'courriel_app', action: 'courriel_envoyer', usage: demande.usage, code: 'echec_non_note' }); }
      return refusCourriel(code);
    };

    // Les pièces proposées : lues ICI dans la réserve, par le chemin que l'usage a rendu. Le poids total est recompté par le serveur.
    const jointes = [];
    let poids = demande.poidsAjoute;
    if (reserve.pieces.length) {
      let lues;
      try {
        lues = await borner(Promise.all(reserve.pieces.map((p) => lireFichierFacture(stockage, config.bucket, p.chemin))), Math.min(BUDGET_PIECES_MS, debut + BUDGET_ENVOI_MS - maintenant()));
      } catch { throw await echouer('autre'); }
      if (lues === DEPASSE) throw await echouer('autre');
      for (const [i, fichier] of lues.entries()) {
        const contenu = fichier?.contenu;
        if (!Buffer.isBuffer(contenu) || contenu.length === 0) throw await echouer('piece_refusee');   // pas de fichier pour cette pièce
        poids += contenu.length;
        jointes.push({ nom: nomPieceProposee(reserve.pieces[i].nom), contenu });
      }
      if (poids > POIDS_MAX) throw await echouer('trop_lourd');
    }
    jointes.push(...demande.ajoutees);
    noter.poids = poids;

    // L'envoi. Un seul nouvel essai, et seulement si la boîte n'a pas répondu AVANT le contenu. Toujours le même identifiant de message : le numéro de demande.
    const args = { reglage: boite.reglage, a: demande.a, cc: copies, objet: demande.objet, texte: demande.message, pieces: jointes, prefixeId: PREFIXE_ID_APP, idUnique: demande.demandeId,
      marque: config.espace, delais: DELAIS_ESSAI, avecRefusees: true };
    let recu = null;
    for (let essai = 1; ; essai += 1) {
      const reste = debut + BUDGET_ENVOI_MS - maintenant();
      if (reste < RESTE_MIN_ESSAI_MS) throw await echouer(essai === 1 ? 'autre' : 'boite_injoignable');   // plus le temps d'essayer : rien n'est parti
      noter.essais = essai;
      let issue;
      try {
        const rendu = await borner(Promise.resolve().then(() => envoyer(args)), reste);
        if (rendu === DEPASSE) return { etat: 'incertain' };   // l'envoi a dépassé son temps : on ne sait pas ; AUCUNE issue écrite
        recu = rendu;
        break;
      } catch (e) { issue = lireEchecEnvoi(e); }
      if (!issue.certain) return { etat: 'incertain' };        // coupure pendant l'envoi : AUCUNE issue écrite, jamais de nouvel essai
      if (issue.code === 'boite_refusee') journal({ severity: 'ERROR', message: MESSAGE_ALERTE_BOITE, evenement: 'courriel_app', action: 'courriel_envoyer', usage: demande.usage, code: 'boite_refusee' });
      if (!issue.reessayer || essai >= 2) throw await echouer(issue.code);
    }

    // Parti. Transaction 2 : le geste métier de l'usage et l'issue « parti », ensemble.
    const partiLe = new Date(maintenant()).toISOString();
    const refusees = Array.isArray(recu?.refusees) ? recu.refusees.filter(adresseValide).slice(0, 2 * MAX_ADRESSES + 1) : [];
    const nbRefusees = Math.min(2 * MAX_ADRESSES + 1, Math.max(refusees.length, Number.isInteger(recu?.rejetes) ? recu.rejetes : 0));
    Object.assign(noter, { acceptes: Number.isInteger(recu?.acceptes) ? recu.acceptes : 0, refusees: nbRefusees });
    const issueParti = (cx, joue, reference) => cx.interroger(SQL_ISSUE, [envoiId, 'parti', null, partiLe, nbRefusees, joue, reference, poids]);
    let metier = usage.geste ? 'fait' : 'aucun';
    try {
      await ecran(async (cx) => {
        let reference = null;
        if (usage.geste) {
          const rendu = await usage.geste(cx, { cible, qui, envoiId, partiLe });
          reference = typeof rendu === 'string' && UUID.test(rendu) ? rendu : null;
        }
        await issueParti(cx, Boolean(usage.geste), reference);
      }, { sansSuite: !usage.geste });
    } catch {
      // Transaction 2 annulée alors que l'e-mail EST parti : transaction 3, l'issue « parti » seule (avec un geste métier : « parti, geste non joué »). Jamais un nouvel envoi.
      if (usage.geste) metier = 'refuse';
      let ecrit = false;
      try { await ecran((cx) => issueParti(cx, false, null), { sansSuite: true }); ecrit = true; } catch { ecrit = false; }
      // Sans trace écrite, la ligne reste « en cours » puis se lit « incertain » ; l'écran, lui, sait que l'e-mail est parti.
      if (!ecrit) journal({ severity: 'ERROR', message: MESSAGE_ALERTE_TRACE, evenement: 'courriel_app', action: 'courriel_envoyer', usage: demande.usage, code: 'parti_non_note' });
    }
    noter.metier = metier;
    return { etat: 'parti', parti_le: partiLe, refusees, metier };
  }

  // ————— courriel_regler, courriel_debrancher (E4, titulaires seulement : contrôlé dans `executer`, avant tout) —————
  /** Écrit le secret de la boîte, dans un temps borné. Tout échec (droit manquant, panne, écrivain absent, temps dépassé) : `pas_possible`, sans autre détail. */
  async function rangerSecret(config, texte) {
    if (typeof ecrireSecret !== 'function') throw refusReglage('pas_possible');
    let rendu;
    try { rendu = await borner(Promise.resolve().then(() => ecrireSecret(nomSecretCourrielApp(config.espace), texte)), BUDGET_ECRITURE_MS); } catch { throw refusReglage('pas_possible'); }
    if (rendu === DEPASSE) throw refusReglage('pas_possible');
  }

  async function regler(config, qui, d, debut, noter) {
    const demande = controlerReglage(d, { adresseValide });
    noter.type = demande.type;
    if (typeof verifier !== 'function') throw refusReglage('pas_possible');
    // 0. La base a-t-elle de quoi envoyer ? Sans la migration 231, `courriel_etat` dirait « pas branché » : rien n'est testé, envoyé ni rangé.
    try { await lireEnvois(config, qui); } catch (e) { throw CODES_PAS_INSTALLE.has(e?.code) ? refusReglage('pas_installe') : e; }
    // 1. La connexion, SANS rien envoyer. Le serveur d'envoi est choisi par le fichier d'envoi dans sa liste fermée, à partir du type et du numéro. Refusée ou sans réponse : rien n'est écrit.
    let verifie;
    try {
      verifie = await borner(Promise.resolve().then(() => verifier({ type: demande.type, numero: demande.numero, adresse: demande.adresse, mot_de_passe: demande.motDePasse, delais: DELAIS_ESSAI })), BUDGET_VERIFICATION_MS);
    } catch (e) {
      throw refusReglage(e?.code === 'reglage_smtp' ? 'reglage_refuse' : (e?.code === 'smtp_refuse' ? 'boite_refusee' : 'boite_injoignable'));
    }
    if (verifie === DEPASSE) throw refusReglage('boite_injoignable');
    // Ce que le lecteur du réglage relira : la même boîte, la même adresse. Sinon rien n'est écrit.
    const reglage = lireReglageEnvoi(verifie);
    if (!reglage || reglage.utilisateur !== demande.adresse || adresseNue(reglage.de) !== demande.adresse || reglage.mot_de_passe !== demande.motDePasse) throw refusReglage('pas_possible');
    noter.port = reglage.port;
    // 2. Le secret, par l'écrivain injecté.
    const depuis = new Date(maintenant()).toISOString();
    await rangerSecret(config, texteBoiteBranchee(reglage, Date.parse(depuis)));
    // 3. L'e-mail d'essai, APRÈS l'écriture : à la boîte elle-même, et à elle SEULE (ni copie, ni autre adresse, ni pièce : rien de la demande n'y entre). Il passe par le chemin d'un envoi
    //    ordinaire (usage « essai ») : il est réservé, compté dans le plafond du jour et son issue est notée par les fonctions de la base. Son échec ne défait pas le branchement.
    let essai = 'echec';
    try {
      const rendu = await envoyerDemande(config, qui, { usage: 'essai', cible: {}, demande_id: numeroDemande(), a: [demande.adresse], cc: [], copie_a_moi: false, objet: OBJET_ESSAI, message: MESSAGE_ESSAI,
        pieces_proposees: [], pieces_ajoutees: [], renvoyer: true }, debut, noter, { reglage, de: demande.adresse, depuis });
      essai = rendu?.etat === 'parti' ? 'parti' : 'incertain';
    } catch (e) { essai = traduire(e).code === 'plafond' ? 'plafond' : 'echec'; }
    noter.essai = essai;
    return { branche: true, de: demande.adresse, branche_le: depuis, ...typeDeBoite(reglage), essai };
  }

  async function debrancher(config) {
    await rangerSecret(config, texteBoiteDebranchee(maintenant()));
    return { branche: false, de: null, branche_le: null };
  }

  async function executer(appelant, corps) {
    const debut = maintenant();
    const d = objetSimple(corps) ? corps : {};
    const action = ACTIONS_COURRIEL_APP.includes(d.action) ? d.action : null;
    const noter = {};   // les nombres de la ligne de journal, remplis au fil de l'envoi
    const ecrire = (statut, code) => journal({ severity: statut === 'erreur' ? 'ERROR' : 'INFO', evenement: 'courriel_app', action: action ?? 'inconnue', statut, ...(code ? { code } : {}), ...noter, dureeMs: maintenant() - debut });
    const refuser = (erreur) => { ecrire(erreur.statut >= 500 ? 'erreur' : 'refus', erreur.code); throw erreur; };

    // Écran seulement : refus AVANT la base, avant la configuration, avant le secret.
    if (appelant?.voie !== 'navigateur') refuser(new ErreurPorte(403, 'voie_refusee', 'Accès à la base refusé.'));
    if (!action) refuser(new ErreurPorte(404, 'action_inconnue', 'Action inconnue.'));
    if (appelant.aBlanc === true) refuser(new ErreurPorte(400, 'essai_a_blanc_impossible', 'Cette action ne se fait pas en essai à blanc.'));
    const qui = typeof appelant.email === 'string' ? appelant.email.trim().toLowerCase() : '';
    let autorise = false;
    try { autorise = qui.includes('@') && (await estCompteAutorise(qui)) === true; } catch { autorise = false; }
    if (!autorise) refuser(new ErreurPorte(403, 'acces_refuse', 'Accès à la base refusé.'));
    // Régler ou débrancher la boîte : comptes titulaires seulement, AVANT la configuration, le secret, la base et toute connexion.
    const reglage = ACTIONS_REGLAGE_COURRIEL.includes(action);
    if (reglage && !(await estTitulaire(qui))) refuser(refusNonTitulaire());
    let config;
    try { config = await lireConfiguration(); } catch { refuser(new ErreurPorte(503, 'porte_non_branchee', 'La base n’est pas branchée.')); }
    let reponse;
    try {
      if (action === 'courriel_etat') reponse = await etat(config, qui, d.reglage === true && (await estTitulaire(qui)));
      else if (action === 'courriel_regler') reponse = await regler(config, qui, d, debut, noter);
      else if (action === 'courriel_debrancher') reponse = await debrancher(config);
      else if (action === 'courriel_suivi') reponse = await suivi(config, qui, d);
      else reponse = await envoyerDemande(config, qui, d, debut, noter);
    } catch (e) { refuser(traduire(e)); }
    ecrire('ok', action === 'courriel_envoyer' ? reponse.etat : undefined);
    return reponse;
  }

  return { executer, actions: ACTIONS_COURRIEL_APP, prefixe: PREFIXE_COURRIEL_APP, ecranSeulement: true };
}
