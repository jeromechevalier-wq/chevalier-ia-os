// H2 (18/12/2026) : les règles COMMUNES aux deux portes de lecture « Historique » (Trésorerie : `tresorerie_lire_historique_global` ; Achats : `historique_achats`).
// Écrites UNE fois ici et importées par tresorerie-base.js ET historique-achats.js : un chiffre ou une règle ne diverge jamais d'une porte à l'autre. Fichier PUR : aucune base, aucune horloge.
// `JOURS_MAX_HISTORIQUE` est aussi la constante du gabarit côté écran (js/os/historique-gabarit-logique.js) : un test compare les deux (tests/historique-commun.test.js).

/** Période maximale d'une lecture d'historique : 92 jours d'écart au plus (décision 12 du fondateur du 18/12/2026) ; « 1er janvier au 1er avril » (90) passe, un an entier non. */
export const JOURS_MAX_HISTORIQUE = 92;
export const LIMITE_DEFAUT = 100;
export const LIMITE_MAX = 200;
/** Au plus ce nombre de lignes lues pour dire « défaisable » (refus clair `trop_de_lignes` au-delà, jamais une coupe silencieuse). */
export const LIGNES_MAX_HISTORIQUE = 20_000;

const FORME_JOUR = /^(\d{4})-(\d{2})-(\d{2})$/;
/** « AAAA-MM-JJ » d'une date qui existe (jamais le 31 février) → nombre de jours depuis 1970 ; sinon null. */
export function jourReel(texte) {
  const m = typeof texte === 'string' ? FORME_JOUR.exec(texte) : null;
  if (!m) return null;
  const t = Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
  const d = new Date(t);
  return d.getUTCFullYear() === Number(m[1]) && d.getUTCMonth() === Number(m[2]) - 1 && d.getUTCDate() === Number(m[3]) ? t / 86_400_000 : null;
}
/** `du` et `au` : deux dates réelles, `du <= au`, `au - du <= 92`. */
export function periodeValide(du, au) {
  const a = jourReel(du);
  const b = jourReel(au);
  return a !== null && b !== null && a <= b && b - a <= JOURS_MAX_HISTORIQUE;
}
/** `limite` absente (undefined) ou un entier de 1 à 200. */
export const limiteValide = (limite) => limite === undefined || (Number.isInteger(limite) && limite >= 1 && limite <= LIMITE_MAX);
export const limiteEffective = (limite) => limite ?? LIMITE_DEFAUT;
/** Curseur de la Trésorerie : le numéro d'ordre de la dernière entrée reçue. */
export const FORME_CURSEUR_ORDRE = /^\d{1,18}$/;
/** Curseur des Achats : `<microsecondes>|<journal>|<rang>`, fabriqué en SQL (jamais en JavaScript : précision à la microseconde). */
export const FORME_CURSEUR_ACHATS = /^\d{1,20}\|(decision|correction|affectation|agence|acquittement|suppression)\|\d{1,18}$/;   // agence : 143 (changements d'agence) ; suppression : 206
/** `avant` absent (undefined ou null) ou une chaîne de la forme donnée. */
export const curseurValide = (avant, forme) => avant === undefined || avant === null || (typeof avant === 'string' && forme.test(avant));

/**
 * Les bornes d'une période EN HEURE DE PARIS, écrites pour qu'un index ordinaire sur la colonne de date serve (avant : `(quand at time zone 'Europe/Paris')::date between …`, non indexable).
 * Le résultat est le MÊME : minuit à Paris du premier jour inclus, minuit à Paris du lendemain du dernier jour exclu (heure d'été et d'hiver comprises).
 * `colonne` : l'expression de la date (ex. `h.quand`) ; `p1`, `p2` : les numéros des paramètres « du » et « au » (`$1`, `$2`).
 */
export const bornesParis = (colonne, p1 = '$1', p2 = '$2') => `${colonne} >= (${p1}::date)::timestamp at time zone 'Europe/Paris' and ${colonne} < ((${p2}::date + 1)::timestamp at time zone 'Europe/Paris')`;
