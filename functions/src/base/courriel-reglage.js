// Gabarit « fenêtre e-mail », PR E4 : RÉGLER la boîte d'envoi de l'espace depuis les Réglages (actions `courriel_regler` et `courriel_debrancher` du service d'écran `courriel_`, base/courriel-app.js).
// Ce fichier ne garde que ce qui se vérifie SANS réseau, sans secret et sans base : la forme de la demande, les refus (codes fermés, phrases fixes), le texte rangé dans le secret.
// RÈGLES :
//  - Comptes titulaires seulement (liste `comptes_jerome_seul`), contrôlé par le serveur à chaque appel, dans courriel-app.js ; écran seulement ; rien pour l'assistant ni n8n.
//  - Le serveur d'envoi se choisit dans la LISTE FERMÉE du fichier d'envoi (`TYPES_BOITE`) : la demande donne un TYPE et, pour certains, un NUMÉRO. Jamais un nom d'hôte, jamais un port :
//    une demande qui porte un autre champ que { type, numero, adresse, mot_de_passe } est refusée.
//  - Le mot de passe part au serveur d'envoi pour la vérification, puis dans le secret `<ESPACE>_COURRIEL_ENVOI_SMTP`. Il n'est JAMAIS relu, renvoyé, journalisé, ni écrit ailleurs.
//  - Rien n'est écrit si la connexion est refusée. « Débrancher » écrit une valeur non vide que le lecteur du réglage (`lireReglageEnvoi`) comprend comme « pas branché ».
import { ErreurPorte } from './porte-requetes.js';
import { TYPES_BOITE, TYPES_BOITE_A_NUMERO, numeroDeServeur } from './tresorerie-courriel-envoi.js';

export const ACTIONS_REGLAGE_COURRIEL = Object.freeze(['courriel_regler', 'courriel_debrancher']);
/** Les seuls champs qu'une demande `courriel_regler` peut porter (`action` est posé par la porte). */
export const CHAMPS_REGLAGE = Object.freeze(['action', 'type', 'numero', 'adresse', 'mot_de_passe']);
export const MAX_MOT_DE_PASSE = 200;
/** L'e-mail d'essai, envoyé à la boîte elle-même après l'enregistrement : textes fixes, jamais lus dans la demande. */
export const OBJET_ESSAI = 'Essai d’envoi depuis l’appli';
export const MESSAGE_ESSAI = 'Bonjour,\n\nCet e-mail d’essai confirme que la boîte d’envoi est bien branchée dans l’appli.\nTu n’as rien à faire.';
/** La vérification de la connexion (tous les ports du type) doit finir dans ce temps ; l'écriture du secret aussi. La porte coupe à 120 s. */
export const BUDGET_VERIFICATION_MS = 40_000;
export const BUDGET_ECRITURE_MS = 20_000;
/** Ce que l'e-mail d'essai est devenu, dit à l'écran : parti, pas parti (plafond du jour atteint), pas parti (autre raison), on ne sait pas. */
export const ISSUES_ESSAI = Object.freeze(['parti', 'plafond', 'echec', 'incertain']);

/** Les refus de `courriel_regler` et `courriel_debrancher` rendus à l'écran : liste fermée, phrases fixes. Aucune ne cite un serveur, un compte ni une erreur. */
export const CODES_REFUS_REGLAGE = Object.freeze(['reglage_refuse', 'boite_refusee', 'boite_injoignable', 'pas_installe', 'pas_possible']);
const MESSAGES = Object.freeze({
  reglage_refuse: 'Vérifie le type de boîte, le numéro du serveur, l’adresse e-mail et le mot de passe. Rien n’a été enregistré.',
  boite_refusee: 'OVH refuse cette adresse ou ce mot de passe. Rien n’a été enregistré.',
  boite_injoignable: 'OVH ne répond pas pour l’instant. Rien n’a été enregistré : réessaie dans un moment.',
  pas_installe: 'L’envoi d’e-mails n’est pas encore installé dans cet espace. Rien n’a été enregistré.',
  pas_possible: 'Pas possible pour l’instant.',
});
export const refusReglage = (code) => {
  const c = CODES_REFUS_REGLAGE.includes(code) ? code : 'pas_possible';
  return new ErreurPorte(c === 'reglage_refuse' ? 400 : 409, c, MESSAGES[c]);
};
/** Le refus d'un compte qui n'est pas titulaire (ou d'une fiche des titulaires illisible) : le même que pour un compte inconnu. */
export const refusNonTitulaire = () => new ErreurPorte(403, 'acces_refuse', 'Accès à la base refusé.');

const CONTROLE = /[\u0000-\u001f\u007f-\u009f\u2028\u2029]/;
const objetSimple = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);

/**
 * Les contrôles SANS réseau d'une demande `courriel_regler`. Rend { type, numero (texte ou null), adresse, motDePasse }, ou lève `reglage_refuse`.
 * `adresseValide` : la règle d'adresse unique du service (donnée par courriel-app.js). Le mot de passe n'est ni rogné ni changé.
 */
export function controlerReglage(d, { adresseValide }) {
  if (!objetSimple(d) || !Object.keys(d).every((c) => CHAMPS_REGLAGE.includes(c))) throw refusReglage('reglage_refuse');   // un nom d'hôte, un port, un expéditeur… : jamais lus, toujours refusés
  if (typeof d.type !== 'string' || !TYPES_BOITE.includes(d.type)) throw refusReglage('reglage_refuse');
  const avecNumero = TYPES_BOITE_A_NUMERO.includes(d.type);
  const sansNumero = d.numero === undefined || d.numero === null || d.numero === '';
  const numero = avecNumero ? numeroDeServeur(d.numero) : null;
  if (avecNumero ? numero === null : !sansNumero) throw refusReglage('reglage_refuse');
  const adresse = typeof d.adresse === 'string' ? d.adresse.trim() : '';
  if (typeof adresseValide !== 'function' || !adresseValide(adresse)) throw refusReglage('reglage_refuse');
  const motDePasse = d.mot_de_passe;
  if (typeof motDePasse !== 'string' || !/\S/.test(motDePasse) || motDePasse.length > MAX_MOT_DE_PASSE || CONTROLE.test(motDePasse)) throw refusReglage('reglage_refuse');
  return { type: d.type, numero, adresse, motDePasse };
}

const JOUR_ISO = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d{1,3})?Z$/;
/** Le texte rangé dans le secret d'une boîte branchée : le format du lecteur (`{ hote, port, utilisateur, mot_de_passe, de }`), plus la date du branchement (pour « depuis le … » à l'écran des titulaires). */
export const texteBoiteBranchee = (reglage, maintenantMs) => JSON.stringify({ hote: reglage.hote, port: reglage.port, utilisateur: reglage.utilisateur, mot_de_passe: reglage.mot_de_passe, de: reglage.de,
  branche_le: new Date(maintenantMs).toISOString() });
/** Le texte rangé par « Débrancher » : non vide (l'écrivain de secrets refuse le vide), sans aucun réglage : le lecteur rend « pas branché ». */
export const texteBoiteDebranchee = (maintenantMs) => JSON.stringify({ debranche: true, debranche_le: new Date(maintenantMs).toISOString() });
/** La date du branchement lue dans le secret (une date ISO, rien d'autre) ; null si elle n'y est pas (secret posé à la main, avant E4). */
export function brancheLe(brut) {
  let r;
  try { r = typeof brut === 'string' ? JSON.parse(brut) : brut; } catch { return null; }
  const v = objetSimple(r) ? r.branche_le : null;
  return typeof v === 'string' && JOUR_ISO.test(v) && Number.isFinite(Date.parse(v)) ? v : null;
}
