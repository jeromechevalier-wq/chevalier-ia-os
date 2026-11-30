// Code partagé des modules Achats (plan C8, migration 044, 30/11/2026) : LA période de comparaison des prix de l'espace (12 ou 24 mois), PURE (aucun réseau, testée par node).
// La valeur vient de la base (vue v_reglages_achats, lue par periode-base.js) ; tant qu'elle n'est pas lue, ou si la vue manque (base encore en 043), les écrans font 12 mois
// (relecture Fable B6). Ce fichier ne fait que la garder pour la session et l'écrire dans les textes (« Acheté (24 mois) », « Prix sur 24 mois, base 100 »).

/** Les périodes possibles (liste fermée de la base, liste_periodes_mois() de 044). */
export const PERIODES_ACHATS = Object.freeze([12, 24]);
/** Période sans la vue (base en 043) ou avant sa lecture : 12 mois, comme la base d'avant. */
export const PERIODE_SANS_REGLAGE = 12;
export const periodeValide = (m) => Number.isInteger(m) && PERIODES_ACHATS.includes(m);

let courante = PERIODE_SANS_REGLAGE;
/** Période en cours de la session (12 tant que la base n'a pas été lue). */
export const periodeAchats = () => courante;
/** Retient la période lue (ou réglée) ; une valeur hors liste est ignorée. Rend la période retenue. */
export function poserPeriodeAchats(m) {
  const n = Number(m);
  if (periodeValide(n)) courante = n;
  return courante;
}

/** « Acheté (24 mois) » : le nombre vient toujours de la période, jamais écrit en dur. */
export const libelleAchete = (m = periodeAchats()) => `Acheté (${m} mois)`;
/** « sur 24 mois » */
export const surPeriode = (m = periodeAchats()) => `sur ${m} mois`;

const enDate = (j) => { const [a, m, d] = j.split('-').map(Number); return { a, m, d }; };
const deux = (n) => String(n).padStart(2, '0');
/**
 * Même jour il y a `mois` mois (AAAA-MM-JJ), comme Postgres `date - make_interval(months => N)` : le jour est ramené au dernier jour du mois s'il n'existe pas
 * (29 février → 28 février ; 31 mars − 1 mois → 28 ou 29 février).
 */
export function moisAvant(jour, mois) {
  const { a, m, d } = enDate(jour);
  const total = a * 12 + (m - 1) - mois;
  const an = Math.floor(total / 12), mo = total - an * 12 + 1;
  const dernier = new Date(Date.UTC(an, mo, 0)).getUTCDate();
  return `${an}-${deux(mo)}-${deux(Math.min(d, dernier))}`;
}
