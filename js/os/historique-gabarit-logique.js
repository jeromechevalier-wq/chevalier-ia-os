// Gabarit « Historique » (H1, 17/12/2026, dessins validés par Jérôme) : la LOGIQUE PURE, testée sans navigateur (tests/historique-gabarit-logique.test.js).
// Aucun mot d'un module ici : grouper par jour, titre du jour, filtrer (recherche + cases : « ou » dans un filtre, « et » entre filtres), compteur, pages réunies sans doublon.
// Aucune horloge, aucun réseau. Les dates arrivent du serveur en texte « AAAA-MM-JJ HH:MM » (heure de Paris) : jamais de `toISOString` (décalage d'un jour).
import { correspondSaisie } from '../modules/crm/recherche-texte.js';

const JOURS = Object.freeze(['dimanche', 'lundi', 'mardi', 'mercredi', 'jeudi', 'vendredi', 'samedi']);
const MOIS = Object.freeze(['janvier', 'février', 'mars', 'avril', 'mai', 'juin', 'juillet', 'août', 'septembre', 'octobre', 'novembre', 'décembre']);
const FORME_JOUR = /^(\d{4})-(\d{2})-(\d{2})/;

/** « 2026-12-17 16:05 » → « 2026-12-17 » (rien si la date est illisible). */
export const jourDe = (quand) => (FORME_JOUR.test(String(quand ?? '')) ? String(quand).slice(0, 10) : '');
/** « 2026-12-17 16:05 » → « 16:05 ». */
export function heureDe(quand) {
  const m = /\d{4}-\d{2}-\d{2}[ T](\d{2}:\d{2})/.exec(String(quand ?? ''));
  return m ? m[1] : '';
}
/** « 2026-12-17 » → « Jeudi 17 décembre 2026 » (jour de la semaine calculé sans fuseau). */
export function titreJour(jour) {
  const m = FORME_JOUR.exec(String(jour ?? ''));
  if (!m) return '';
  const d = new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3])));
  const nom = JOURS[d.getUTCDay()];
  return `${nom.charAt(0).toUpperCase()}${nom.slice(1)} ${Number(m[3])} ${MOIS[Number(m[2]) - 1]} ${m[1]}`;
}

/** Les entrées (du plus récent au plus ancien) rangées par jour, dans le même ordre : [{ jour, titre, entrees }]. */
export function grouperParJour(entrees) {
  const groupes = [];
  for (const e of entrees ?? []) {
    const jour = jourDe(e.quand);
    const dernier = groupes.at(-1);
    if (dernier && dernier.jour === jour) dernier.entrees.push(e);
    else groupes.push({ jour, titre: titreJour(jour), entrees: [e] });
  }
  return groupes;
}

/** Texte comparé sans casse ni accents ni espaces doublés. */
export const cleTexte = (t) => String(t ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/\s+/g, ' ').trim();

/** Critères vides (rien de choisi) : `choix` = { [clé du filtre]: [valeurs cochées] }. */
export const choixVides = (filtres) => Object.fromEntries((filtres ?? []).map((f) => [f.cle, []]));
/** Nombre de cases cochées (pastille du bouton « Filtres »). */
export const nbCasesCochees = (choix) => Object.values(choix ?? {}).reduce((n, v) => n + (Array.isArray(v) ? v.length : 0), 0);
/** Une recherche ou une case est-elle active ? */
export const filtreActif = ({ recherche = '', choix = {} } = {}) => cleTexte(recherche) !== '' || nbCasesCochees(choix) > 0;

/**
 * Les entrées gardées : la recherche (dans `texteRecherche(entree)`) ET chaque filtre dont une case est cochée (`garde(entree, cochees)` : « ou » entre ses cases).
 * Rien de coché = tout. `filtres` : [{ cle, garde }].
 */
export function filtrerEntrees(entrees, { recherche = '', choix = {} } = {}, { texteRecherche = () => '', filtres = [] } = {}) {
  const actifs = (filtres ?? []).filter((f) => Array.isArray(choix?.[f.cle]) && choix[f.cle].length);
  return (entrees ?? []).filter((e) => correspondSaisie(recherche, [texteRecherche(e)], { phrase: true }) && actifs.every((f) => f.garde(e, choix[f.cle])));
}

/** Les pages réunies, dans l'ordre, sans doublon (par `id`). */
export function fusionnerPages(anciennes, nouvelles) {
  const vus = new Set((anciennes ?? []).map((e) => e.id));
  return [...(anciennes ?? []), ...(nouvelles ?? []).filter((e) => !vus.has(e.id) && vus.add(e.id))];
}

const changements = (n) => `${n} ${n > 1 ? 'changements' : 'changement'}`;
/** « 8 changements », « 1 changement », « 0 changement » ; avec un filtre ou une recherche : « 4 changements sur 9 chargés ». */
export function texteCompteur(affiches, charges, filtre = false) {
  return filtre ? `${changements(affiches)} sur ${charges} ${charges > 1 ? 'chargés' : 'chargé'}` : changements(affiches);
}
/** Pied de la liste quand tout est lu : « Tout est chargé pour cette période (8 changements). ». */
export const texteToutCharge = (n) => `Tout est chargé pour cette période (${changements(n)}).`;

/** Les pastilles des cases cochées : [{ cle, valeur, libelle }] ; le libellé vient des options (sinon la valeur elle-même). */
export function pastillesActives(filtres, choix, entrees) {
  const pastilles = [];
  for (const f of filtres ?? []) {
    const cochees = choix?.[f.cle] ?? [];
    if (!cochees.length) continue;
    const options = typeof f.options === 'function' ? f.options(entrees ?? []) : [];
    for (const v of cochees) pastilles.push({ cle: f.cle, valeur: v, libelle: options.find((o) => o.valeur === v)?.libelle ?? String(v) });
  }
  return pastilles;
}
/** Les critères sans une case (croix d'une pastille). */
export const retirerCase = (choix, cle, valeur) => ({ ...choix, [cle]: (choix?.[cle] ?? []).filter((v) => v !== valeur) });

/** Le cas vide : 'filtre' (filtre ou recherche actifs), 'aujourdhui' (journée vide : bouton « Voir la semaine courante »), sinon 'periode'. */
export const casVide = ({ filtre, periode }) => (filtre ? 'filtre' : periode === 'aujourdhui' ? 'aujourdhui' : 'periode');

/** La période maximale d'un écran Historique : 92 jours d'écart au plus (décision 12 du fondateur du 18/12/2026). Le serveur a la MÊME constante (functions/src/base/historique-commun.js) : un test les compare. */
export const JOURS_MAX_HISTORIQUE = 92;
/** Les périodes toutes faites que le serveur refuserait (plus de 92 jours) : absentes du menu « Période » des écrans Historique. */
export const PERIODES_EXCLUES = Object.freeze(['douze_mois', 'annee']);

/** Une période personnalisée est-elle valide ? Deux dates « AAAA-MM-JJ », « Du » au plus tard « Au », `max` jours d'écart au plus (calcul sans fuseau). */
export function plageValide(du, au, max = JOURS_MAX_HISTORIQUE) {
  const jours = (v) => {
    const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(v ?? ''));
    if (!m) return null;
    const t = Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
    const d = new Date(t);
    return d.getUTCDate() === Number(m[3]) && d.getUTCMonth() === Number(m[2]) - 1 ? t / 86_400_000 : null;
  };
  const a = jours(du);
  const b = jours(au);
  return a !== null && b !== null && a <= b && b - a <= max;
}

/**
 * Le canal d'un changement, en un mot : « Appli », « Assistant », « Automatique », « Installation » ; sinon null (rien dessous). UNE seule écriture de ces mots pour tous les écrans Historique
 * (H2 : remonté de la Trésorerie). `par_ou` : `ecran` ; `assistant`, `assistant:claude`, `assistant:chatgpt` (forme des Achats) ET `assistant_…` (forme de la Trésorerie) ;
 * `base`, `robot:…`, `n8n…` : le logiciel ; `migration` : l'installation.
 */
export function canalDe(parOu) {
  const p = typeof parOu === 'string' ? parOu : '';
  if (p === 'ecran') return 'Appli';
  if (p === 'assistant' || p.startsWith('assistant:') || p.startsWith('assistant_')) return 'Assistant';
  if (p === 'base' || p.startsWith('robot:') || p.startsWith('n8n')) return 'Automatique';
  if (p === 'migration') return 'Installation';
  return null;
}

/** Une période gardée en mémoire de session (`lu`) est-elle encore permise ? Une période toute faite que le menu ne propose plus (12 derniers mois, Année courante) et des dates de plus de 92 jours sont IGNORÉES. */
export const periodeGardeePermise = (cle, exclues = PERIODES_EXCLUES) => !exclues.includes(cle);

/** « 2026-12-18 » → midi LOCAL de ce jour (à l'abri des changements d'heure) : sert à recalculer une période toute faite avec le jour du SERVEUR. Date illisible : null. */
export function dateDuJour(jour) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(jour ?? ''));
  return m ? new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]), 12, 0, 0, 0) : null;
}
