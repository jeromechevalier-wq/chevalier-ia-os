// Repères de temps du chargement (solution 1 de docs/etude-lenteur-affichage.md, 07/12/2026). Le banc local n'explique pas les ~8 s vues en production avant les premières
// lectures : ces repères (`performance.mark`) séparent enfin les fichiers, la connexion et les lectures, sur le vrai poste, sans chiffre inventé.
// Cinq repères, posés une seule fois par page : noyau (js/main.js démarre : ses fichiers sont chargés), connexion (compte connu, session ouverte),
// modules (fichiers des modules chargés, js/os/montage.js), lecture (première réponse de données du socle), ecran (premier écran de module affiché, js/os/ecrans-differes.js).
// Un seul résumé, en une ligne dans la console (console.info) : des noms d'étapes et des durées en millisecondes. JAMAIS une donnée (aucun nom, e-mail, identifiant, adresse
// ni nom de module). Aucune dépendance (testable seul : tests/reperes.test.js). Même code chez Jérôme et chez les clients.
import { prechargerEcransAuRepos } from './prechargement-modules.js';

export const PREFIXE = 'chevalier:';
/** Dans l'ordre où ils arrivent normalement ; le libellé est celui de la ligne de console. */
export const REPERES = Object.freeze([
  ['noyau', 'noyau'],
  ['connexion', 'connexion'],
  ['modules', 'modules'],
  ['lecture', 'première lecture'],
  ['ecran', 'écran affiché'],
]);
export const ATTENTE_RESUME_MS = 10000;
let resumeEcrit = false;

/** Pose le repère `nom` (une seule fois par page). Renvoie vrai s'il vient d'être posé. Sans `performance.mark` (vieux navigateur) : rien, sans erreur. */
export function repere(nom, perf = globalThis.performance) {
  try {
    if (!perf?.mark || !perf.getEntriesByName || perf.getEntriesByName(PREFIXE + nom, 'mark').length) return false;
    perf.mark(PREFIXE + nom);
    if (nom === 'ecran' || nom === 'lecture') resumeSiComplet(perf);
    return true;
  } catch { return false; }
}

/**
 * Le résumé : « chargement : noyau 812 ms · connexion 1450 ms (+638) · … », les étapes dans l'ordre où elles sont arrivées (la première lecture peut suivre l'écran affiché),
 * en millisecondes depuis l'ouverture de la page, avec l'écart avec l'étape d'avant ; un repère absent est écrit « — » à la fin.
 */
export function resume(perf = globalThis.performance) {
  const posees = [];
  const absentes = [];
  for (const [nom, libelle] of REPERES) {
    const e = perf?.getEntriesByName?.(PREFIXE + nom, 'mark')?.[0];
    if (e) posees.push([libelle, Math.round(e.startTime)]); else absentes.push(`${libelle} —`);
  }
  posees.sort((x, y) => x[1] - y[1]);
  let precedent = 0;
  const morceaux = posees.map(([libelle, t]) => {
    const texte = precedent ? `${libelle} ${t} ms (+${t - precedent})` : `${libelle} ${t} ms`;
    precedent = t;
    return texte;
  });
  return `chargement : ${[...morceaux, ...absentes].join(' · ')}`;
}

/** Écrit le résumé en console, une seule fois par page. */
export function ecrireResume(perf = globalThis.performance, ecrire = (t) => console.info(t)) {
  if (resumeEcrit) return false;
  resumeEcrit = true;
  ecrire(resume(perf));
  return true;
}

/** Les cinq repères sont là (l'écran affiché et la première lecture, dans un sens ou dans l'autre) : le résumé s'écrit, une fois. */
function resumeSiComplet(perf) {
  if (perf !== globalThis.performance) return; // (les tests passent un faux `performance` : jamais de résumé écrit en cachette)
  if (REPERES.every(([nom]) => perf.getEntriesByName(PREFIXE + nom, 'mark').length)) setTimeout(() => ecrireResume(perf), 0);
}

/** Le premier écran d'un module est affiché : repère « écran affiché ». */
export function ecranAffiche() {
  repere('ecran');
}

/**
 * La session est ouverte et la route rendue (chez Jérôme comme chez un client) : au repos, les écrans (`ecrans.js`) des modules allumés sont préchargés
 * (js/os/prechargement-modules.js) ; si un repère manque encore 10 s plus tard (accueil sans module, aucune lecture…), le résumé s'écrit quand même, avec « — ».
 */
export function sessionOuverte(idsModules, { sansEcrans = false } = {}) {
  prechargerEcransAuRepos(idsModules, { sans: sansEcrans });
  setTimeout(ecrireResume, ATTENTE_RESUME_MS);
}

/** Remise à zéro (tests seulement). */
export function oublierResume() { resumeEcrit = false; }
