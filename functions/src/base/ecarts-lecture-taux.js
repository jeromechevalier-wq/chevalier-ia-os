// Le TAUX D'ERREUR de la lecture de l'IA (PR R-A, migration 091) : UN seul endroit pour les seuils et le calcul, lu par la porte, par l'outil de l'assistant et par les tests
// (règle de cohérence de Jérôme : une même information se calcule de la même façon partout). Fonctions PURES : aucune base, aucune date du jour.
// Exemple chiffré (inventé) : 100 lectures, 4 écarts « L'IA s'est trompée » : 4,0 % (orange) ; 2 sur 100 : 2,0 % (ok) ; 10 sur 100 : 10,0 % (rouge) ; 3 sur 100 : orange (borne comprise) ;
// 3 sur 4 lectures : pas assez de données (jamais zéro). Le « 100 € » du dépôt ne s'applique pas ici : aucun prix n'est affiché.

export const SEUIL_MIN_LECTURES = 5;
export const SEUIL_ORANGE_PCT = 3;
export const SEUIL_ROUGE_PCT = 10;
export const PERIODE_DEFAUT_MOIS = 3;
export const PERIODE_MAX_MOIS = 24;
export const FUSEAU = 'Europe/Paris';

/** Un entier positif ou nul, sinon null (une donnée inconnue n'est jamais devenue zéro). */
const entier = (v) => (Number.isInteger(v) && v >= 0 ? v : null);

/**
 * `calculerTaux({ nb_ecarts, nb_lus })` → { nb_ecarts, nb_lus, taux_pct, niveau }.
 * `niveau` : 'insuffisant' (nb_lus inconnu ou < 5 : taux_pct null, JAMAIS zéro), 'ok', 'orange' (>= 3 %), 'rouge' (>= 10 %). Les seuils se comparent sur le rapport EXACT, pas sur l'arrondi.
 */
export function calculerTaux({ nb_ecarts, nb_lus } = {}) {
  const e = entier(nb_ecarts) ?? 0;
  const lus = entier(nb_lus);
  if (lus === null || lus < SEUIL_MIN_LECTURES) return { nb_ecarts: e, nb_lus: lus, taux_pct: null, niveau: 'insuffisant' };
  const taux = Math.round((1000 * e) / lus) / 10;
  // Comparaison en entiers : e / lus >= 10 / 100 équivaut à 100 * e >= 10 * lus (aucune erreur de virgule).
  const niveau = 100 * e >= SEUIL_ROUGE_PCT * lus ? 'rouge' : 100 * e >= SEUIL_ORANGE_PCT * lus ? 'orange' : 'ok';
  return { nb_ecarts: e, nb_lus: lus, taux_pct: taux, niveau };
}

/** Le décalage de Paris (en minutes) à un instant donné, d'après les règles du fuseau (jamais écrit en dur : heure d'été comprise). */
function decalageParis(instantMs) {
  const p = new Intl.DateTimeFormat('en-US', { timeZone: FUSEAU, hourCycle: 'h23', year: 'numeric', month: 'numeric', day: 'numeric', hour: 'numeric', minute: 'numeric', second: 'numeric' }).formatToParts(new Date(instantMs));
  const g = (t) => Number(p.find((x) => x.type === t).value);
  return Math.round((Date.UTC(g('year'), g('month') - 1, g('day'), g('hour'), g('minute'), g('second')) - Math.floor(instantMs / 1000) * 1000) / 60000);
}
/** L'instant (ms) où commence le mois civil de Paris `annee`/`mois0` (0 à 11, les mois hors 0-11 se reportent). */
function debutMoisParis(annee, mois0) {
  const naif = Date.UTC(annee, mois0, 1, 0, 0, 0);
  let t = naif - decalageParis(naif) * 60000;
  t = naif - decalageParis(t) * 60000;     // deuxième passage : le décalage se lit à l'instant trouvé (changement d'heure le jour même)
  return t;
}
const moisDe = (instantMs) => {
  const p = new Intl.DateTimeFormat('en-US', { timeZone: FUSEAU, year: 'numeric', month: 'numeric' }).formatToParts(new Date(instantMs));
  return { annee: Number(p.find((x) => x.type === 'year').value), mois0: Number(p.find((x) => x.type === 'month').value) - 1 };
};

/**
 * La période par défaut : les `mois` derniers mois CIVILS de Paris, le mois en cours compris (3 mois : du 1er du mois d'il y a 2 mois à maintenant, borne haute exclue = début du mois suivant).
 * Rend { du, au } en ISO (UTC). Même coupe pour l'écran et l'assistant.
 */
export function periodeParDefaut(maintenantMs, mois = PERIODE_DEFAUT_MOIS) {
  const m = Math.min(Math.max(Number.isInteger(mois) ? mois : PERIODE_DEFAUT_MOIS, 1), PERIODE_MAX_MOIS);
  const { annee, mois0 } = moisDe(maintenantMs);
  return { du: new Date(debutMoisParis(annee, mois0 - (m - 1))).toISOString(), au: new Date(debutMoisParis(annee, mois0 + 1)).toISOString() };
}
