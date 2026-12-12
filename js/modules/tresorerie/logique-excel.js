// Module Trésorerie, PR 7 : la logique PURE de l'Excel, de l'impression et de la section « Sauvegarde » (aucun DOM, aucun réseau : testé sans navigateur, tests/tresorerie-excel-logique.test.js).
// Le fichier lui-même est fabriqué par le serveur (functions/src/base/tresorerie-excel.js) ; ici on ne fait que lire sa réponse, choisir le texte d'une erreur et dire la date de la copie de secours.
import { MESSAGES_ERREUR, TEXTES, dateCourte } from './logique.js';

export const ACTION_EXPORTER_EXCEL = 'tresorerie_exporter_excel';
export const TYPE_XLSX = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
export const OCTETS_MAX = 12 * 1024 * 1024;

export const TEXTES_EXCEL = Object.freeze({
  bouton: 'Excel',
  occupe: 'Excel en préparation…',
  fait: 'Fichier Excel téléchargé',
  imprimer: 'Imprimer',
  titreImpression: 'Trésorerie',
  totauxEntier: 'Totaux de l’onglet entier',
  sauvegardeTitre: 'Sauvegarde',
  sauvegardeAide: 'Télécharge un fichier Excel avec toute la trésorerie : un onglet par mois de janvier à la dernière échéance, puis la Prévision. Ce sont des valeurs, sans formule : une modification faite dans ce fichier ne remonte pas dans l’application.',
  sauvegardeAide2: 'Les lignes retirées, l’historique des modifications, les sociétés et les dépenses qui reviennent n’y sont pas.',
  sauvegardeBouton: 'Télécharger le fichier Excel',
  copieTitre: 'Copie de secours de chaque nuit',
  copieAide: 'Chaque nuit, une copie de ce fichier doit être rangée dans le dossier de l’entreprise. Cette copie n’est pas encore en service.',
});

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

/** Messages d'erreur de l'export : ceux de l'écran, sauf « trop gros » (c'est le fichier, pas le tableau). Un 403 lit sa phrase ; une erreur inconnue dit une phrase simple, jamais le détail. */
export const MESSAGES_EXPORT = Object.freeze({
  ...MESSAGES_ERREUR,
  trop_de_lignes: 'Le fichier Excel serait trop gros. Préviens la personne qui s’occupe de l’application.',
  demande_invalide: 'Le fichier Excel n’a pas pu être préparé. Réessaie dans un instant.',
  fichier_illisible: 'Le fichier reçu est incomplet. Réessaie dans un instant.',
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
