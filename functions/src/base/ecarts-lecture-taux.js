// Le TAUX DE RÉUSSITE de la lecture de l'IA (PR R-A, migration 091 ; seuils de RÉUSSITE depuis R-C1, décision de Jérôme du 15/12/2026) : UN seul endroit pour les seuils et le calcul,
// lu par la porte, par l'outil de l'assistant et par les tests (règle de cohérence de Jérôme : une même information se calcule de la même façon partout). Fonctions PURES : aucune base,
// aucune date du jour.
// Exemples chiffrés (inventés) : 100 lectures, 4 écarts « L'IA s'est trompée » : 96,0 % (vert) ; 6 écarts : 94,0 % (orange) ; 10 écarts : 90,0 % (orange, borne comprise) ;
// 11 écarts : 89,0 % (rouge) ; 0 écart : 100 % ; 4 lectures : pas assez de données (jamais zéro). Le « 100 € » du dépôt ne s'applique pas ici : aucun prix n'est affiché.
// Affichage ARRONDI VERS LE BAS à 0,1 % (décision prise seul, R-C1) : 1 écart sur 10 000 lectures s'affiche 99,9 %, jamais « 100 % » tant qu'il reste un écart.

export const SEUIL_MIN_LECTURES = 5;
export const SEUIL_VERT_PCT = 95;      // vert « ✓ bon » à partir de 95 % de réussite (compris)
export const SEUIL_ORANGE_PCT = 90;    // orange « ● à surveiller » de 90 % (compris) à 95 % (exclu) ; rouge « ▲ trop bas » sous 90 %
export const PERIODE_DEFAUT_MOIS = 3;
export const PERIODE_MAX_MOIS = 24;
export const FUSEAU = 'Europe/Paris';

/** Un entier positif ou nul, sinon null (une donnée inconnue n'est jamais devenue zéro). */
const entier = (v) => (Number.isInteger(v) && v >= 0 ? v : null);

/**
 * `calculerTaux({ nb_ecarts, nb_lus })` → { nb_ecarts, nb_lus, taux_reussite_pct, niveau }.
 * `niveau` : 'insuffisant' (nb_lus inconnu ou < 5 : taux_reussite_pct null, JAMAIS zéro), 'vert' (>= 95 %), 'orange' (>= 90 %), 'rouge' (< 90 %).
 * Les seuils se comparent sur le rapport EXACT, en entiers, jamais sur l'arrondi.
 */
export function calculerTaux({ nb_ecarts, nb_lus } = {}) {
  const e = entier(nb_ecarts) ?? 0;
  const lus = entier(nb_lus);
  if (lus === null || lus < SEUIL_MIN_LECTURES) return { nb_ecarts: e, nb_lus: lus, taux_reussite_pct: null, niveau: 'insuffisant' };
  const reussies = Math.max(lus - e, 0);
  // Arrondi vers le bas à 0,1 % (en entiers : aucune erreur de virgule).
  const taux = Math.floor((1000 * reussies) / lus) / 10;
  // Comparaison en entiers : (lus - e) / lus >= 95 / 100 équivaut à 100 * (lus - e) >= 95 * lus.
  const niveau = 100 * reussies >= SEUIL_VERT_PCT * lus ? 'vert' : 100 * reussies >= SEUIL_ORANGE_PCT * lus ? 'orange' : 'rouge';
  return { nb_ecarts: e, nb_lus: lus, taux_reussite_pct: taux, niveau };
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
