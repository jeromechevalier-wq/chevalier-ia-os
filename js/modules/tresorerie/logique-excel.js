// Module Trésorerie, PR 7 : la logique PURE de l'Excel, de l'impression et de la section « Sauvegarde » (aucun DOM, aucun réseau : testé sans navigateur, tests/tresorerie-excel-logique.test.js).
// Le fichier lui-même est fabriqué par le serveur (functions/src/base/tresorerie-excel.js) ; ici on ne fait que lire sa réponse, choisir le texte d'une erreur et dire la date de la copie de secours.
import { MESSAGES_ERREUR, TEXTES, dateCourte } from './logique.js';

export const ACTION_EXPORTER_EXCEL = 'tresorerie_exporter_excel';
export const TYPE_XLSX = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
export const OCTETS_MAX = 12 * 1024 * 1024;

export const ACTION_LIRE_COPIE = 'tresorerie_lire_copie';
/**
 * PR C : le bouton d'export porte le NOM du fichier (« ⬇ 2026-12-16 tresorerie.xlsx »). Même fonction que le serveur (functions/src/base/tresorerie-excel.js, `nomFichierExcel`), recopiée ici
 * parce que l'écran ne peut pas importer functions/ : un test compare les deux. `aujourdhui` vient de la réponse du tableau (heure de Paris), jamais de l'horloge du navigateur.
 */
export const nomFichierExcel = (aujourdhui) => `${aujourdhui} tresorerie.xlsx`;

export const TEXTES_EXCEL = Object.freeze({
  bouton: 'Excel',
  boutonSansNom: 'Fichier Excel',
  boutonTitre: 'Télécharger le fichier Excel d’aujourd’hui : tous les mois et le solde à venir',   // PR C : le nom du fichier n'est pas encore connu (avant la première lecture du tableau)
  occupe: 'Excel en préparation…',
  fait: 'Fichier Excel téléchargé',
  imprimer: 'Imprimer',
  titreImpression: 'Trésorerie',
  totauxEntier: 'Totaux de l’onglet entier',
  sauvegardeTitre: 'Sauvegarde',
  // T1a : le bouton de la section « Sauvegarde » télécharge la sauvegarde COMPLÈTE (cinq onglets de plus) ; le bouton « Excel » du tableau garde le fichier d'avant.
  sauvegardeAide: 'Télécharge un fichier Excel avec toute la trésorerie : un onglet par mois de janvier à la dernière échéance, le Solde à venir, puis les lignes retirées, l’historique des modifications, les sociétés, les dépenses qui reviennent et les soldes saisis. Ce sont des valeurs, sans formule : une modification faite dans ce fichier ne remonte pas dans l’application.',
  sauvegardeAide2: 'Le fichier Excel de l’Échéancier, lui, contient seulement les mois et le Solde à venir.',
  sauvegardeBouton: 'Télécharger le fichier Excel',
  copieTitre: 'Copie de secours de chaque nuit',
  copieAide: 'Chaque nuit, une copie de ce fichier doit être rangée dans le dossier de l’entreprise.',
  copieJamais: 'Cette copie n’est pas encore en service.',
  copieLecture: 'lecture…',
  copieAucuneReussie: 'Copie de secours : aucune copie réussie pour l’instant',
  copieAucuneReussieInfo: 'Des copies ont été tentées mais aucune n’a réussi. La cause du dernier échec est indiquée dessous.',
  copieIllisible: 'La date de la dernière copie n’a pas pu être lue. Réessaie dans un instant.',
  echecTitre: 'Dernier échec',
  echecAucun: 'Dernier échec : aucun',
  // T1b : le dossier Google Drive des copies de nuit (lien rendu par le serveur aux personnes autorisées seulement).
  dossierLien: 'Ouvrir le dossier des copies',
  dossierTitre: 'Dossier des copies',
  // La phrase de rotation vient du serveur ; si elle n'a pas pu être lue : « Garde des copies : – ⓘ ».
  gardeTitre: 'Garde des copies',
  gardeIllisible: 'Combien de copies sont gardées n’a pas pu être lu. Réessaie dans un instant.',
  dossierAbsentInfo: 'Le dossier de copie n’est pas encore branché : la copie partira chaque nuit dès qu’il le sera. L’accès au dossier se donne à part, par le propriétaire du dossier.',
});
/** Seule forme de lien acceptée pour le dossier des copies (le serveur la fabrique ; toute autre valeur vaut « pas branché »). */
const FORME_DOSSIER = /^https:\/\/drive\.google\.com\/drive\/folders\/[A-Za-z0-9_-]{10,200}$/;
export const lienDossierValide = (v) => (typeof v === 'string' && FORME_DOSSIER.test(v) ? v : null);

/** L'impression : la classe posée sur <body> pendant qu'on imprime (css/tresorerie.css n'agit que sous elle) et la règle de page (A4, paysage). */
export const CLASSE_IMPRESSION = 'impression-tresorerie';
export const REGLE_PAGE = '@page { size: A4 landscape; margin: 10mm; }';

/**
 * Le titre de l'impression : « Trésorerie : DÉCEMBRE 26 (À payer, PAR : CHQ), le 15/12/26 ». `quoi` : le mois lu (libellé d'onglet), le titre d'une vue ou « Prévision ». `filtres` : les mots des filtres
 * actifs (la feuille dit ce qu'elle ne montre pas). `aujourdhui` : « AAAA-MM-JJ » donné par la base (jamais l'horloge du navigateur) ; absent ou illisible : pas de date.
 */
export function titreImpression(quoi, { filtres = [], aujourdhui = null } = {}) {
  const base = quoi ? `${TEXTES_EXCEL.titreImpression} : ${quoi}` : TEXTES_EXCEL.titreImpression;
  const f = filtres.filter(Boolean);
  const jour = dateCourte(aujourdhui);
  return `${base}${f.length ? ` (${f.join(', ')})` : ''}${jour ? `, le ${jour}` : ''}`;
}

/** « Copie de secours : jamais faite » tant qu'aucune copie n'a réussi ; sinon « Copie de secours : faite le 15/12/26 ». `date` : « AAAA-MM-JJ » (jamais une autre forme). */
export function texteCopie(date) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(date ?? ''));
  return m ? `Copie de secours : faite le ${m[3]}/${m[2]}/${m[1].slice(2)}` : TEXTES.copie;
}

/** Pourquoi une copie a échoué : UNE phrase par cause (liste fermée du serveur, jamais un texte libre). Une cause inconnue dit « cause inconnue ». */
export const RAISONS_ECHEC_COPIE = Object.freeze({
  acces_refuse: 'l’accès au dossier a été refusé',
  dossier_introuvable: 'le dossier est introuvable',
  espace_plein: 'il n’y a plus de place dans le dossier',
  connexion: 'la connexion au dossier a échoué',
  fichier_refuse: 'le dossier a refusé le fichier',
  autre: 'cause inconnue',
});
export const raisonEchecCopie = (code) => (Object.hasOwn(RAISONS_ECHEC_COPIE, code) ? RAISONS_ECHEC_COPIE[code] : RAISONS_ECHEC_COPIE.autre);
const heureDe = (quand) => { const m = /^\d{4}-\d{2}-\d{2} (\d{2}:\d{2})$/.exec(String(quand ?? '')); return m ? m[1] : null; };
const jourHeure = (jour, quand) => { const j = dateCourte(jour); const h = heureDe(quand); return j ? `le ${j}${h ? ` à ${h}` : ''}` : null; };

/**
 * Ce que montre la section « Sauvegarde » pour la copie de nuit, d'après la réponse de `tresorerie_lire_copie` ({ derniere, echec, nb_copies }).
 * `derniere` : le texte de la dernière copie réussie ; null = « jamais faite » (la ligne reste, avec son ⓘ). `echec` : le dernier échec et sa cause, ou « aucun ». `nonLue` : la réponse manque
 * (réseau, accès) : « – » et une bulle qui dit pourquoi, jamais une case vide ni une ligne qui disparaît.
 */
export function etatCopie(rep) {
  if (!rep || rep.ok !== true) return { nonLue: true, derniere: null, echec: TEXTES_EXCEL.echecAucun, jamais: false, nb_copies: null, dossier: null, rotation: null };
  const quand = rep.derniere ? jourHeure(rep.derniere.jour, rep.derniere.quand) : null;
  const derniere = quand ? `Copie de secours : faite ${quand}` : null;
  let echec = TEXTES_EXCEL.echecAucun;
  if (rep.echec) {
    const q = jourHeure(rep.echec.jour, rep.echec.quand);
    if (q) echec = `${TEXTES_EXCEL.echecTitre} : ${q} : ${raisonEchecCopie(rep.echec.code)}${rep.echec.en_cours === false ? ' (une copie a réussi depuis)' : ''}`;
  }
  const nb = Number.isInteger(rep.nb_copies) ? rep.nb_copies : 0;
  // `jamais` : AUCUNE copie n'a même été tentée (le dossier n'est pas encore branché) ; des copies tentées sans réussite se disent autrement (« aucune copie réussie »).
  // T1b : `dossier` = le lien du dossier des copies (null = pas branché) ; `rotation` = la phrase écrite par le serveur (combien de copies on garde), null si absente.
  return { nonLue: false, derniere, echec, jamais: derniere === null && nb === 0, nb_copies: nb, dossier: lienDossierValide(rep.dossier),
    rotation: typeof rep.rotation === 'string' && rep.rotation.trim() !== '' ? rep.rotation : null };
}

/** Messages d'erreur de l'export : ceux de l'écran, sauf « trop gros » (c'est le fichier, pas le tableau). Un 403 lit sa phrase ; une erreur inconnue dit une phrase simple, jamais le détail. */
export const MESSAGES_EXPORT = Object.freeze({
  ...MESSAGES_ERREUR,
  trop_de_lignes: 'Le fichier Excel serait trop gros. Préviens la personne qui s’occupe de l’application.',
  demande_invalide: 'Le fichier Excel n’a pas pu être préparé. Réessaie dans un instant.',
  fichier_illisible: 'Le fichier reçu est incomplet. Réessaie dans un instant.',
  // T1a : la base n'a pas encore la migration 099 (le serveur le vérifie avant de lire) : la même phrase que le serveur.
  sauvegarde_pas_installee: 'La sauvegarde complète n’est pas encore installée sur la base : le bouton « Excel » du tableau marche toujours.',
});
export const MESSAGE_EXPORT_DEFAUT = 'Le fichier Excel n’a pas pu être préparé. Réessaie dans un instant.';
export function messageExport(erreur) {
  const code = typeof erreur?.codeServeur === 'string' ? erreur.codeServeur : '';
  return Object.hasOwn(MESSAGES_EXPORT, code) ? MESSAGES_EXPORT[code] : MESSAGE_EXPORT_DEFAUT;
}

/** Base64 → octets. Lève si le texte n'est pas du base64 pur. */
export function octetsDeBase64(contenu, atobImpl = globalThis.atob) {
  if (typeof contenu !== 'string' || contenu === '' || !/^[A-Za-z0-9+/]+=*$/.test(contenu)) throw new Error('fichier_illisible');
  const texte = atobImpl(contenu);
  const octets = new Uint8Array(texte.length);
  for (let i = 0; i < texte.length; i += 1) octets[i] = texte.charCodeAt(i);
  return octets;
}

/** Le nom proposé au téléchargement : celui du serveur nettoyé (aucun dossier, aucun caractère interdit), sinon « tresorerie.xlsx ». */
export function nomSur(nom) {
  const t = String(nom ?? '').replace(/[\\/:*?"<>|\u0000-\u001f]/g, '_').trim();
  return /\.xlsx$/i.test(t) && t.length <= 80 ? t : 'tresorerie.xlsx';
}

/** Lit la réponse de la porte : { nom, octets } ou une erreur « fichier_illisible ». Un zip commence par « PK ». */
export function lireReponseExcel(rep, atobImpl) {
  if (!rep || rep.ok !== true || rep.mime !== TYPE_XLSX) throw Object.assign(new Error('fichier_illisible'), { codeServeur: 'fichier_illisible' });
  let octets;
  try { octets = octetsDeBase64(rep.contenu, atobImpl); } catch { throw Object.assign(new Error('fichier_illisible'), { codeServeur: 'fichier_illisible' }); }
  if (octets.length < 22 || octets.length > OCTETS_MAX || octets[0] !== 0x50 || octets[1] !== 0x4b) throw Object.assign(new Error('fichier_illisible'), { codeServeur: 'fichier_illisible' });
  return { nom: nomSur(rep.nom), octets };
}
