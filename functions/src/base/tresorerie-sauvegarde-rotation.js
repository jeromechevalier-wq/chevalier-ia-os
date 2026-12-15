// Module Trésorerie, T1b : la ROTATION des copies de nuit vers le dossier Drive (fonction PURE : ni horloge, ni réseau, ni base). Le SEUL endroit du code qui sait combien de copies on garde
// et dans quelle case va la copie d'un jour. 35 cases fixes (15 nuits, 8 lundis, 12 mois), chacune = UN fichier déjà créé dans le dossier par son propriétaire : la fonction de nuit RÉÉCRIT
// ces fichiers, elle n'en crée et n'en supprime jamais (un compte de service n'a pas le droit d'en créer : essai du 15/12/2026). Une case ratée garde le fichier d'avant.
// Calculs de jours en UTC sur les trois nombres de la date donnée par la base (« AAAA-MM-JJ ») : un changement d'heure ne décale aucune case, l'heure du serveur n'entre jamais en jeu.
// Limite connue : si la nuit du 1er (ou d'un lundi) échoue, la case du mois (ou du lundi) n'est pas rattrapée la nuit suivante (elle garde le fichier d'il y a 12 mois, ou 8 lundis) ;
// l'alerte d'échec prévient, et la fonction peut être relancée à la main le jour même.

export const NUITS_GARDEES = 15;
export const LUNDIS_GARDES = 8;
export const MOIS_GARDES = 12;
/** L'heure de la copie (heure de Paris) : le planning de la fonction ET la phrase montrée (écran, e-mail). Hors du trou du changement d'heure (2 h à 3 h), après les dépenses qui reviennent (4 h 17). */
export const PLANNING_SAUVEGARDE = '45 4 * * *';
export const HEURE_SAUVEGARDE = '4 h 45';

// Le jour zéro : lundi 1er janvier 2024 (UTC). Les numéros de case comptent depuis ce jour.
const JOUR_ZERO = Date.UTC(2024, 0, 1);
const JOUR_MS = 86_400_000;
const FORME = /^(\d{4})-(\d{2})-(\d{2})$/;
const SUFFIXES = Object.freeze({ nuit: 'nuit', lundi: 'lundi', mois: '1er du mois' });
const modulo = (a, n) => ((a % n) + n) % n;

/** « AAAA-MM-JJ » → { ms, jourSemaine (1 = lundi … 7), jourMois, mois } en UTC ; mal formée ou impossible (2026-02-30) → null. */
function lireDate(aujourdhui) {
  const m = FORME.exec(typeof aujourdhui === 'string' ? aujourdhui : '');
  if (!m) return null;
  const [a, mo, j] = [Number(m[1]), Number(m[2]), Number(m[3])];
  const ms = Date.UTC(a, mo - 1, j);
  const d = new Date(ms);
  if (d.getUTCFullYear() !== a || d.getUTCMonth() !== mo - 1 || d.getUTCDate() !== j) return null;
  return { ms, jourSemaine: ((d.getUTCDay() + 6) % 7) + 1, jourMois: j, mois: mo };
}

/**
 * Les cases à écrire ce jour-là (1 à 3) : toujours `nuit_<k>` ; un lundi, en plus `lundi_<k>` ; le 1er du mois, en plus `mois_<MM>`. Date mal formée ou impossible : null.
 */
export function casesDuJour(aujourdhui) {
  const d = lireDate(aujourdhui);
  if (!d) return null;
  const jours = Math.round((d.ms - JOUR_ZERO) / JOUR_MS);
  const cases = [`nuit_${modulo(jours, NUITS_GARDEES) + 1}`];
  if (d.jourSemaine === 1) cases.push(`lundi_${modulo(Math.floor(jours / 7), LUNDIS_GARDES) + 1}`);
  if (d.jourMois === 1) cases.push(`mois_${String(d.mois).padStart(2, '0')}`);
  return cases;
}

/** Les 35 noms de case attendus dans le réglage, dans l'ordre (nuits, lundis, mois). */
export function casesAttendues() {
  return [
    ...Array.from({ length: NUITS_GARDEES }, (_, i) => `nuit_${i + 1}`),
    ...Array.from({ length: LUNDIS_GARDES }, (_, i) => `lundi_${i + 1}`),
    ...Array.from({ length: MOIS_GARDES }, (_, i) => `mois_${String(i + 1).padStart(2, '0')}`),
  ];
}

/** Le nom du fichier déposé : « 2026-12-15 tresorerie (nuit).xlsx », « … (lundi).xlsx », « … (1er du mois).xlsx ». Date ou case invalides : null. */
export function nomFichier(aujourdhui, cas) {
  if (!lireDate(aujourdhui) || !casesAttendues().includes(cas)) return null;
  return `${aujourdhui} tresorerie (${SUFFIXES[cas.split('_')[0]]}).xlsx`;
}

/** Ce qu'on garde, en mots (e-mail du lundi, écran) : écrit ICI, à partir des constantes. */
export const PHRASE_ROTATION = `Une copie chaque nuit vers ${HEURE_SAUVEGARDE} ; on garde les ${NUITS_GARDEES} dernières nuits, les ${LUNDIS_GARDES} derniers lundis et le 1er des ${MOIS_GARDES} derniers mois.`;
export const PHRASE_ROTATION_COURTE = `un fichier Excel chaque nuit vers ${HEURE_SAUVEGARDE}, gardé ${NUITS_GARDEES} nuits, ${LUNDIS_GARDES} lundis et ${MOIS_GARDES} mois`;
