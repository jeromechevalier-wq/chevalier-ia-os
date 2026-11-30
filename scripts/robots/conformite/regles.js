// Robot mensuel de contrôle des espaces (A63, 30/11/2026) : règles PURES (aucun réseau, aucune lecture de disque), testées seules
// (tests/robot-conformite.test.js). Le robot (robot.js) lit, ces fonctions jugent.
//
// Ce que le robot vérifie, en LECTURE SEULE (compte `interne-controle-espaces`, sans clé, fédération GitHub) :
//  - le plan : la liste des espaces vient de la porte `consoleConformiteRobot` (docs/console.md section 14), seule source (rien dans le dépôt) ;
//  - les modules de chaque espace : tels que le plan les donne ;
//  - la base Cloud SQL de chaque maison : instance en marche, sauvegardes automatiques et restauration à la minute activées, dernière sauvegarde
//    réussie de moins de 36 h, base présente (rendu dans l'e-mail seulement : le dépôt n'a pas de case pour les sauvegardes) ;
//  - l'alerte « écriture refusée » de chaque maison (Cloud Monitoring), comparée au modèle partagé scripts/maison/alerte-refus-modele.js.
// Ce qu'il NE vérifie PAS (lecture seule, moindre droit) : « n8n écrit-il dans la base ? » (il faudrait lire la clé n8n de chaque espace : statut « sans clé »)
// et « la base refuse-t-elle l'écriture ? » (il faudrait essayer d'écrire : statut « non vérifié »). Jamais un vert sans preuve.
// Dépôt public : aucun nom réel ici ; tout arrive par le plan.
import { nomPolitique, ANCIEN_NOM_POLITIQUE, politiqueAttendue, comparerPolitique, nomNormalise, memeFiltre } from '../../maison/alerte-refus-modele.js';

export const VERSION_ROBOT = '1.0.0';
export const SAUVEGARDE_MAX_HEURES = 36; // sauvegarde automatique chaque nuit : 36 h laissent une nuit de marge pour un retard de Google
export const MOTIF_INSTANCE = /^([a-z][a-z0-9-]{4,61}[a-z0-9]):([a-z]+-[a-z]+[0-9]+):([a-z][a-z0-9-]{0,97})$/; // même forme que functions/src/console/espaces.js
const PROJET = /^[a-z][a-z0-9-]{4,61}[a-z0-9]$/;
const MODULE = /^[a-z][a-z0-9]{0,39}$/;
const CLE = /^[a-z0-9][a-z0-9-]{0,39}$/;
const GENRES = ['os', 'immeuble', 'maison', 'appartement'];
const MAX_ESPACES = 200;

const estObjet = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
const texteBorne = (v, max = 200) => (typeof v === 'string' && v.trim() && v.trim().length <= max ? v.trim() : null);

/** Coupe un texte à 200 caractères (limite du dépôt). */
const court = (t) => String(t).slice(0, 200);
const defaut = (element, detail) => ({ element: court(element), detail: court(detail) });

/**
 * Lit la réponse « plan » de la porte : garde seulement les espaces bien formés (forme vérifiée ici aussi : la porte est sûre, mais le robot
 * ne fait confiance à rien). Rend { espaces: [{ cle, id, genre, modules, lecture_projet, base, n8n_partage }], motifs, ignores }.
 */
export function lirePlan(brut) {
  const motifs = (estObjet(brut) && Array.isArray(brut.motifs) ? brut.motifs : []).filter((m) => typeof m === 'string').slice(0, 20).map(court);
  const liste = estObjet(brut) && Array.isArray(brut.espaces) ? brut.espaces.slice(0, MAX_ESPACES) : [];
  const espaces = [];
  let ignores = 0;
  const vues = new Set();
  for (const e of liste) {
    if (!estObjet(e) || typeof e.cle !== 'string' || !CLE.test(e.cle) || vues.has(e.cle) || !GENRES.includes(e.genre)) { ignores += 1; continue; }
    vues.add(e.cle);
    const modules = (Array.isArray(e.modules) ? e.modules : []).filter((m) => typeof m === 'string' && MODULE.test(m)).slice(0, 40);
    const lecture = typeof e.lecture_projet === 'string' && PROJET.test(e.lecture_projet) ? e.lecture_projet : null;
    let base = null;
    if (estObjet(e.base) && typeof e.base.instance === 'string' && typeof e.base.nom === 'string') {
      const m = MOTIF_INSTANCE.exec(e.base.instance);
      if (m && /^[a-z_][a-z0-9_]{0,62}$/.test(e.base.nom)) base = { projet: m[1], instance: m[3], nom: e.base.nom };
    }
    espaces.push({
      cle: e.cle, id: texteBorne(e.id, 40) ?? e.cle, genre: e.genre, modules, lecture_projet: lecture, base,
      n8n_url: texteBorne(e.n8n_url), n8n_partage: e.genre === 'immeuble' && e.n8n_partage === true,
    });
  }
  return { espaces, motifs, ignores };
}

/** Les valeurs du plan à masquer dans le journal public (identifiants, projets, instances, adresses n8n). `os` et `immeuble` restent lisibles. */
export function valeursAMasquer(espaces) {
  const v = new Set();
  for (const e of espaces) {
    if (e.genre !== 'os' && e.genre !== 'immeuble') { v.add(e.cle); v.add(e.id); }
    if (e.lecture_projet) v.add(e.lecture_projet);
    if (e.n8n_url) v.add(e.n8n_url);
    if (e.base) { v.add(e.base.projet); v.add(e.base.instance); v.add(e.base.nom); }
  }
  return [...v].filter((x) => typeof x === 'string' && x);
}

/** « n8n écrit-il dans la base ? » : jamais vérifié par ce robot (il n'a aucune clé n8n). L'immeuble qui partage le n8n du CRM : « Partagé ». */
export function elementN8n(espace) {
  return { statut: espace.genre === 'immeuble' && espace.n8n_partage ? 'partage' : 'sans_cle', defauts: [] };
}

/** « La base refuse-t-elle l'écriture ? » : jamais essayé (lecture seule). Sans base : « Pas de base » ; instance illisible : « Injoignable ». */
export function elementBase(espace, { instanceLue = true } = {}) {
  if (espace.genre !== 'maison' || !espace.base) return { statut: 'sans_base', defauts: [] };
  return { statut: instanceLue ? 'non_verifie' : 'injoignable', defauts: [] };
}

/**
 * Sauvegardes de la base d'une maison (e-mail seulement). `instance` : réponse de l'API Cloud SQL (state, settings.backupConfiguration) ;
 * `sauvegardes` : items de backupRuns ; `bases` : items de databases (noms). Rend { etat: 'ok' | 'defaut' | 'sans_base' | 'injoignable', points: [texte], derniere }.
 */
export function jugerSauvegardes({ espace, instance, sauvegardes, bases, lue = true, maintenant = new Date() }) {
  if (espace.genre !== 'maison' || !espace.base) return { etat: 'sans_base', points: [], derniere: null };
  if (!lue || !estObjet(instance)) return { etat: 'injoignable', points: ['instance Cloud SQL illisible pour le robot'], derniere: null };
  const points = [];
  if (instance.state !== 'RUNNABLE') points.push('instance Cloud SQL arrêtée ou en panne');
  const conf = instance.settings?.backupConfiguration ?? {};
  if (conf.enabled !== true) points.push('sauvegardes automatiques désactivées');
  if (conf.pointInTimeRecoveryEnabled !== true) points.push('restauration à la minute désactivée');
  if (Array.isArray(bases) && !bases.some((b) => b?.name === espace.base.nom)) points.push('base absente de l\'instance');
  const reussies = (Array.isArray(sauvegardes) ? sauvegardes : [])
    .filter((s) => s?.status === 'SUCCESSFUL' && !Number.isNaN(new Date(s.endTime).getTime()))
    .map((s) => new Date(s.endTime).getTime());
  const derniere = reussies.length ? new Date(Math.max(...reussies)) : null;
  if (!derniere) points.push('aucune sauvegarde réussie trouvée');
  else {
    const heures = (maintenant.getTime() - derniere.getTime()) / 3_600_000;
    if (heures > SAUVEGARDE_MAX_HEURES) points.push(`dernière sauvegarde réussie il y a ${Math.floor(heures)} h (plus de ${SAUVEGARDE_MAX_HEURES} h)`);
  }
  return { etat: points.length ? 'defaut' : 'ok', points, derniere: derniere ? derniere.toISOString() : null };
}

/**
 * L'alerte « écriture refusée » d'une maison, d'après la liste des politiques de Cloud Monitoring de son projet.
 * Hors maison : null (le dépôt omet l'alerte : « Non vérifié »). Maison sans base : « Pas de base ». Liste illisible : « Injoignable ».
 * Trouvée sous l'ancien nom : « À vérifier » (renommer avec scripts/maison/alerte-refus.js). Différente du modèle ou sans canal e-mail : « Défaut ».
 */
export function elementAlerte(espace, { politiques, lue = true } = {}) {
  if (espace.genre !== 'maison') return null;
  if (!espace.base) return { statut: 'sans_base', defauts: [] };
  if (!lue || !espace.lecture_projet || !Array.isArray(politiques)) return { statut: 'injoignable', defauts: [] };
  const attendue = politiqueAttendue({ projet: espace.lecture_projet, espace: espace.id, canal: null });
  const nom = nomNormalise(attendue.displayName);
  const parNom = politiques.filter((p) => nomNormalise(p?.displayName) === nom);
  const anciennes = politiques.filter((p) => nomNormalise(p?.displayName) === nomNormalise(ANCIEN_NOM_POLITIQUE));
  const parFiltre = politiques.filter((p) => memeFiltre(p, espace.lecture_projet));
  if (parNom.length > 1) return { statut: 'defaut', defauts: [defaut('alerte des refus', 'deux alertes portent le même nom')] };
  const trouvee = parNom[0] ?? anciennes[0] ?? parFiltre[0] ?? null;
  if (!trouvee) return { statut: 'defaut', defauts: [defaut('alerte des refus', 'absente : la créer avec scripts/maison/alerte-refus.js')] };
  const differences = comparerPolitique(trouvee, attendue).filter((d) => d !== 'nom différent' && d !== 'canal absent');
  const defauts = differences.map((d) => defaut('alerte des refus', d));
  const canaux = Array.isArray(trouvee.notificationChannels) ? trouvee.notificationChannels : [];
  if (!canaux.length) defauts.push(defaut('alerte des refus', 'aucun canal e-mail'));
  if (defauts.length) return { statut: 'defaut', defauts };
  if (!parNom.length) return { statut: 'a_verifier', defauts: [defaut('alerte des refus', `nom à mettre à jour : « ${nomPolitique(espace.id) ?? ''} »`)] };
  return { statut: 'ok', defauts: [] };
}

/** Le dépôt envoyé à la porte (forme exacte de validerDepot, functions/src/console/conformite.js). */
export function construireDepot({ resultats, le, declencheur }) {
  return {
    passage: { le, declencheur: declencheur === 'mensuel' ? 'mensuel' : 'manuel', version_robot: VERSION_ROBOT, test_portes: { statut: 'absent' } },
    espaces: resultats.map((r) => {
      const e = { cle: r.espace.cle, modules: r.espace.modules.map((id) => ({ id, version: null })), n8n: r.n8n, base: r.base };
      if (r.alerte) e.alerte = r.alerte;
      return e;
    }),
  };
}

/** Verdict du passage : PROBLÈME si le plan ou le dépôt a échoué, ou si un espace a un défaut (alerte) ou un point de sauvegarde. */
export function verdict({ planOk, depotOk, resultats }) {
  if (!planOk || !depotOk) return 'PROBLÈME';
  const probleme = resultats.some((r) => r.alerte?.statut === 'defaut' || r.alerte?.statut === 'injoignable'
    || r.sauvegardes.etat === 'defaut' || r.sauvegardes.etat === 'injoignable');
  return probleme ? 'PROBLÈME' : 'OK';
}
