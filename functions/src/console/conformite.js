// Tableau de conformité de la Console (28/11/2026) : ce que le robot mensuel a vérifié dans chaque espace (n8n écrit-il dans la base ? la base refuse-t-elle
// l'écriture ? l'alerte des refus est-elle en place ?), une ligne par espace et par module (décision 12 de Jérôme).
// Deux fonctions du serveur s'en servent (functions/src/index.js) :
//  - `consoleConformite` (Jérôme seul, contrôle d'identité de console/appel.js) : lit le dernier état pour l'écran (lireConformite) ;
//  - `consoleConformiteRobot` : LA seule porte de la Console réservée au robot du mois (exception écrite du 28/11/2026, docs/console.md section 14) : jeton
//    d'identité Google du compte du robot vérifié DANS LE CODE (en-tête X-Robot-Jeton), inerte hors du CRM de Jérôme ; deux actions : « plan » et « deposer ».
// Données (base du CRM, sous la fiche privée du registre ; aucune règle Firestore à changer, reglages_maison est déjà fermé aux navigateurs) :
//  - reglages_maison/registre_console/conformite/{cle}               : dernier état d'un espace ({cle} = nom sans tirets de la liste unique, ou os, immeuble) ;
//  - reglages_maison/registre_console/conformite/{cle}/historique/{} : une ligne par passage (jamais de suppression, décision du 04/10 « on garde tout ») ;
//  - reglages_maison/registre_console/conformite_passages/{AAAA-MM-JJTHH-MM-SS} : résumé du passage (trié sur recu_le, l'heure du serveur).
// Ce fichier n'importe ni firebase-admin ni google-auth-library : bases, vérificateur de jeton et horodatage sont injectés (testable seul).
// Dépôt public : aucun nom réel ici. Un motif ne contient jamais une valeur reçue (rang et raison seulement).
import { listerEspaces } from './espaces.js';
import { lireRegistreBrut, estObjet, COLLECTION_REGISTRE, DOCUMENT_REGISTRE } from './registre.js';
import { lireAppartements, avecDelai } from './batiments.js';
import { DELAI_LECTURE_MS } from './releve.js';
import { nomPourNommer, ESPACE_OS, ESPACE_IMMEUBLE } from '../securite/nom-espace.js';
import { MODULES_DECLARES, verifierActivation } from '../../partage/registre.js';

export const SOUS_COLLECTION_CONFORMITE = 'conformite';
export const SOUS_COLLECTION_HISTORIQUE_CONFORMITE = 'historique';
export const SOUS_COLLECTION_PASSAGES = 'conformite_passages';

/** Statuts acceptés : les MÊMES clés que STATUTS_CONFORMITE (js/modules/console/conformite-statuts.js), vérifié par un test croisé (K5). */
export const STATUTS_DEPOT = Object.freeze({
  n8n: Object.freeze(['ok', 'defaut', 'a_verifier', 'injoignable', 'sans_cle', 'partage']),
  base: Object.freeze(['ok', 'defaut', 'sans_base', 'injoignable']),
  alerte: Object.freeze(['ok', 'defaut', 'a_verifier', 'sans_base', 'injoignable', 'non_verifie']),
});
export const DECLENCHEURS = Object.freeze(['mensuel', 'manuel']);
export const STATUTS_TEST_PORTES = Object.freeze(['ok', 'defaut', 'absent', 'erreur']);
export const MAX_ESPACES_DEPOT = 200; // même plafond que la liste unique (espaces.js)
export const MAX_MODULES_ESPACE = 40;
export const MAX_DEFAUTS_ESPACE = 200;
export const MAX_TEXTE_DEPOT = 200;
export const MAX_OPERATIONS_LOT = 500; // plafond d'une écriture groupée de Firestore
export const MAX_VERSION_MODULE = 40; // même limite qu'à la relecture (lireConformite)
export const AVANCE_MAX_PASSAGE_MS = 10 * 60 * 1000; // une date de passage plus de 10 minutes après l'heure du serveur est refusée
export const MOTIF_MODULE =/^[a-z][a-z0-9]{0,39}$/;
export const MOTIF_VERSION_ROBOT = /^\d{1,4}\.\d{1,5}\.\d{1,6}$/;
export const LIBELLE_OS = 'Chevalier IA OS';
export const LIBELLE_IMMEUBLE = 'Immeuble';
export const MOTIFS_CONFORMITE = Object.freeze({
  registre: 'registre illisible pour l\'instant',
  crm: 'réglages du CRM illisibles pour l\'instant',
  immeuble_non_relie: 'immeuble non relié',
  immeuble: 'réglages de l\'immeuble illisibles pour l\'instant',
  appartements: 'appartements illisibles pour l\'instant',
  conformite: 'tableau de conformité illisible pour l\'instant',
});

const CHAMPS_DEPOT = ['passage', 'espaces'];
const CHAMPS_PASSAGE = ['le', 'declencheur', 'version_robot', 'test_portes'];
const CHAMPS_TEST = ['statut', 'par_module'];
const CHAMPS_ESPACE = ['cle', 'modules', 'n8n', 'base', 'alerte'];
const CHAMPS_MODULE = ['id', 'version'];
const CHAMPS_ELEMENT = ['statut', 'defauts'];
const CHAMPS_DEFAUT = ['element', 'detail'];

const champsInconnus = (objet, permis) => Object.keys(objet).filter((k) => !permis.includes(k));
const texteDepot = (v) => (typeof v === 'string' && v.length >= 1 && v.length <= MAX_TEXTE_DEPOT ? v : null);
const vide = (v) => v === undefined || v === null || v === '';

/** Date ISO complète et valide (AAAA-MM-JJTHH:MM…), sinon null. */
export function isoValide(v) {
  if (typeof v !== 'string' || v.length > 40 || !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/.test(v)) return null;
  const d = new Date(v);
  return Number.isNaN(d.getTime()) ? null : d.toISOString();
}

/**
 * Les clés du plan : celles des espaces non retirés de la liste unique, plus `os` et `immeuble`, TOUJOURS, une seule fois chacun (même absents de la liste).
 * Fonction pure (registre brut en entrée, aucune lecture). `planRobot` et l'action « deposer » s'en servent toutes les deux.
 */
export function clesDuPlan(registreBrut, { projetCourant = null, projetImmeuble = null } = {}) {
  const { espaces } = listerEspaces(registreBrut, { projetCourant, projetImmeuble });
  const cles = [ESPACE_OS, ESPACE_IMMEUBLE];
  for (const e of espaces) {
    if (e.etat === 'retire') continue;
    const cle = nomPourNommer(e.id);
    if (cle && !cles.includes(cle)) cles.push(cle);
  }
  return cles;
}

/** Un élément vérifié (n8n, base, alerte) : { element, motif } ; le motif est null si l'élément est valide. */
function validerElement(brut, nom, ou, { permis, cle }) {
  if (!estObjet(brut)) return { motif: `${ou} : ${nom} invalide (forme)` };
  if (champsInconnus(brut, CHAMPS_ELEMENT).length) return { motif: `${ou} : ${nom} avec un champ inconnu` };
  if (!permis.includes(brut.statut)) return { motif: `${ou} : statut ${nom} hors liste` };
  if (brut.statut === 'partage' && cle !== ESPACE_IMMEUBLE) return { motif: `${ou} : statut ${nom} « partagé » réservé à l'immeuble` };
  const defauts = brut.defauts === undefined ? [] : brut.defauts;
  if (!Array.isArray(defauts)) return { motif: `${ou} : défauts ${nom} invalides (ce n'est pas une liste)` };
  const sortie = [];
  for (let i = 0; i < defauts.length; i += 1) {
    const d = defauts[i];
    if (!estObjet(d) || champsInconnus(d, CHAMPS_DEFAUT).length) return { motif: `${ou} : défaut ${nom} ${i + 1} invalide (forme)` };
    const element = texteDepot(d.element);
    const detail = texteDepot(d.detail);
    if (!element || !detail) return { motif: `${ou} : défaut ${nom} ${i + 1} invalide (texte vide ou trop long)` };
    sortie.push({ element, detail });
  }
  // Statut et défauts cohérents (relecture Fable de la PR 802) : « defaut » exige au moins un défaut ; seuls « defaut » et « a_verifier » peuvent en porter.
  const coherent = brut.statut === 'defaut' ? sortie.length > 0 : (brut.statut === 'a_verifier' || sortie.length === 0);
  if (!coherent) return { motif: `${ou} : défauts ${nom} incohérents avec le statut` };
  return { element: { statut: brut.statut, defauts: sortie }, motif: null };
}

/**
 * Valide un dépôt du robot, strictement : tout champ inconnu refusé, textes de 200 caractères au plus, 200 espaces, 40 modules et 200 défauts par espace.
 * `clesConnues` : les clés du plan (clesDuPlan). Un seul motif suffit à refuser TOUT le dépôt (depot null). Ne lève jamais ; motifs sans valeur reçue.
 * `alerte` est facultatif : absent, il est rangé { statut: 'non_verifie', defauts: [] }.
 */
export function validerDepot(brut, { clesConnues = [], maintenant = new Date() } = {}) {
  const motifs = [];
  const refus = (m) => { motifs.push(m); return { depot: null, motifs }; };
  if (!estObjet(brut)) return refus('dépôt invalide (forme)');
  if (champsInconnus(brut, CHAMPS_DEPOT).length) return refus('dépôt avec un champ inconnu');

  const p = brut.passage;
  if (!estObjet(p)) return refus('passage invalide (forme)');
  if (champsInconnus(p, CHAMPS_PASSAGE).length) return refus('passage avec un champ inconnu');
  const le = isoValide(p.le);
  if (!le) return refus('passage : date invalide');
  const heureServeur = maintenant instanceof Date ? maintenant.getTime() : Number(maintenant);
  if (!Number.isFinite(heureServeur) || new Date(le).getTime() > heureServeur + AVANCE_MAX_PASSAGE_MS) return refus('passage : date dans le futur');
  if (!DECLENCHEURS.includes(p.declencheur)) return refus('passage : déclencheur hors liste');
  if (typeof p.version_robot !== 'string' || !MOTIF_VERSION_ROBOT.test(p.version_robot)) return refus('passage : version du robot invalide');
  const t = p.test_portes;
  if (!estObjet(t) || champsInconnus(t, CHAMPS_TEST).length) return refus('passage : test des portes invalide (forme)');
  if (!STATUTS_TEST_PORTES.includes(t.statut)) return refus('passage : statut du test des portes hors liste');
  const parModule = t.par_module === undefined ? {} : t.par_module;
  if (!estObjet(parModule)) return refus('passage : portes par module invalides (forme)');
  const entrees = Object.entries(parModule);
  if (entrees.length > MODULES_DECLARES.length + MAX_MODULES_ESPACE) return refus('passage : trop de modules dans le test des portes');
  for (const [id, n] of entrees) {
    if (!MOTIF_MODULE.test(id) || !Number.isInteger(n) || n < 0 || n > 10_000) return refus('passage : portes par module invalides (module ou nombre)');
  }

  if (!Array.isArray(brut.espaces)) return refus('espaces invalides (ce n\'est pas une liste)');
  if (brut.espaces.length > MAX_ESPACES_DEPOT) return refus(`espaces : plus de ${MAX_ESPACES_DEPOT}`);
  const vues = new Set();
  const espaces = [];
  for (let i = 0; i < brut.espaces.length; i += 1) {
    const e = brut.espaces[i];
    const ou = `espace ${i + 1}`;
    if (!estObjet(e)) return refus(`${ou} invalide (forme)`);
    if (champsInconnus(e, CHAMPS_ESPACE).length) return refus(`${ou} avec un champ inconnu`);
    if (typeof e.cle !== 'string' || !clesConnues.includes(e.cle)) return refus(`${ou} : clé absente du plan`);
    if (vues.has(e.cle)) return refus(`${ou} : clé en double`);
    vues.add(e.cle);
    if (!Array.isArray(e.modules)) return refus(`${ou} : modules invalides (ce n'est pas une liste)`);
    if (e.modules.length > MAX_MODULES_ESPACE) return refus(`${ou} : plus de ${MAX_MODULES_ESPACE} modules`);
    const modules = [];
    const ids = new Set();
    for (let j = 0; j < e.modules.length; j += 1) {
      const m = e.modules[j];
      if (!estObjet(m) || champsInconnus(m, CHAMPS_MODULE).length) return refus(`${ou} : module ${j + 1} invalide (forme)`);
      if (typeof m.id !== 'string' || !MOTIF_MODULE.test(m.id) || ids.has(m.id)) return refus(`${ou} : module ${j + 1} invalide (identifiant)`);
      if (!vide(m.version) && !(texteDepot(m.version) && m.version.length <= MAX_VERSION_MODULE)) return refus(`${ou} : module ${j + 1} invalide (version)`);
      ids.add(m.id);
      modules.push({ id: m.id, version: vide(m.version) ? null : m.version });
    }
    const sortie = { cle: e.cle, modules };
    for (const nom of ['n8n', 'base', 'alerte']) {
      if (nom === 'alerte' && e.alerte === undefined) { sortie.alerte = { statut: 'non_verifie', defauts: [] }; continue; }
      const v = validerElement(e[nom], nom, ou, { permis: STATUTS_DEPOT[nom], cle: e.cle });
      if (v.motif) return refus(v.motif);
      sortie[nom] = v.element;
    }
    const total = sortie.n8n.defauts.length + sortie.base.defauts.length + sortie.alerte.defauts.length;
    if (total > MAX_DEFAUTS_ESPACE) return refus(`${ou} : plus de ${MAX_DEFAUTS_ESPACE} défauts`);
    espaces.push(sortie);
  }
  const test_portes = { statut: t.statut, par_module: Object.fromEntries(entrees) };
  return { depot: { passage: { le, declencheur: p.declencheur, version_robot: p.version_robot, test_portes }, espaces }, motifs };
}

/** Identifiant de la fiche d'un passage : AAAA-MM-JJTHH-MM-SS (heure de Greenwich ; les secondes évitent que deux dépôts de la même minute s'écrasent). */
export const idPassage = (iso) => iso.slice(0, 19).replace(/:/g, '-');

/** Découpe une liste d'opérations en lots de `max` au plus. */
export function decouperEnLots(operations, max = MAX_OPERATIONS_LOT) {
  const lots = [];
  for (let i = 0; i < operations.length; i += max) lots.push(operations.slice(i, i + max));
  return lots;
}

/** Une écriture groupée : refuse au-delà de 500 opérations (jamais tenté chez Firestore). */
export async function ecrireLot(db, operations, max = MAX_OPERATIONS_LOT) {
  if (operations.length > max) throw new Error(`lot de plus de ${max} opérations refusé`);
  if (!operations.length) return;
  const lot = db.batch();
  for (const { ref, donnees } of operations) lot.set(ref, donnees);
  await lot.commit();
}

const refRegistre = (db) => db.collection(COLLECTION_REGISTRE).doc(DOCUMENT_REGISTRE);

/**
 * Écrit un dépôt DÉJÀ VALIDÉ (validerDepot) : pour chaque espace, sa fiche (dernier état, remplacée) et une ligne d'historique ; puis le résumé du passage.
 * 200 espaces × 2 + 1 = 401 opérations : une seule écriture groupée suffit ; découpé en lots de 500 au plus dans tous les cas. Jamais de suppression.
 * `horodatage` : () => horodatage du serveur. Rend { espaces, defauts, lots }.
 */
export async function deposerConformite({ db, depot, horodatage }) {
  const { passage, espaces } = depot;
  const base = refRegistre(db);
  const operations = [];
  let defauts = 0;
  for (const e of espaces) {
    const n = e.n8n.defauts.length + e.base.defauts.length + e.alerte.defauts.length;
    defauts += n;
    const donnees = { cle: e.cle, modules: e.modules, n8n: e.n8n, base: e.base, alerte: e.alerte, le: passage.le, declencheur: passage.declencheur, recu_le: horodatage(), par_ou: 'robot' };
    const ref = base.collection(SOUS_COLLECTION_CONFORMITE).doc(e.cle);
    operations.push({ ref, donnees });
    operations.push({ ref: ref.collection(SOUS_COLLECTION_HISTORIQUE_CONFORMITE).doc(), donnees });
  }
  operations.push({
    ref: base.collection(SOUS_COLLECTION_PASSAGES).doc(idPassage(passage.le)),
    donnees: { le: passage.le, declencheur: passage.declencheur, version_robot: passage.version_robot, test_portes: passage.test_portes, espaces: espaces.length, defauts, recu_le: horodatage() },
  });
  const lots = decouperEnLots(operations);
  for (const lot of lots) await ecrireLot(db, lot);
  return { espaces: espaces.length, defauts, lots: lots.length };
}

/** Adresse de n8n lue dans une fiche, pour la comparaison : minuscules, espaces retirés, barre « / » finale retirée ; vide = ''. */
export const normaliserAdresse = (v) => (typeof v === 'string' ? v.toLowerCase().replace(/\s+/g, '').replace(/\/+$/, '') : '');
const adresseOuNull = (v) => (typeof v === 'string' && v.trim() && v.trim().length <= MAX_TEXTE_DEPOT ? v.trim() : null);

/**
 * Modules actifs d'après le champ `modules` de reglages_maison/ecran (même règle que js/os/maison-modules.js) :
 * absent = tous les modules montés au CRM de Jérôme (sauf la Console et les modules « sur réglage ») ; liste = modules permis dans une maison ; autre chose = aucun.
 */
export function modulesDeLaFicheEcran(brut) {
  if (brut === undefined || brut === null) return MODULES_DECLARES.filter((m) => !m.surReglage && m.id !== 'console').map((m) => m.id).slice(0, MAX_MODULES_ESPACE);
  if (!Array.isArray(brut)) return [];
  const ids = brut.filter((v) => typeof v === 'string').map((v) => v.trim()).filter((id) => id && id !== 'console');
  return verifierActivation(ids, { maison: true }).actifs.slice(0, MAX_MODULES_ESPACE);
}

/** Lit reglages_maison/maison (adresse de n8n) et, si demandé, reglages_maison/ecran (modules) d'une base : { n8n_url, modules }. Peut lever. */
async function lireFichesMaison(base, { modules = true } = {}) {
  const fiches = await Promise.all([
    base.collection('reglages_maison').doc('maison').get(),
    modules ? base.collection('reglages_maison').doc('ecran').get() : null,
  ]);
  const maison = fiches[0].exists ? (fiches[0].data() ?? {}) : {};
  const ecran = fiches[1]?.exists ? (fiches[1].data() ?? {}) : {};
  return { n8n_url: adresseOuNull(maison.n8n_url), modules: modules ? modulesDeLaFicheEcran(ecran.modules) : [] };
}

/**
 * Le plan du robot : la liste des espaces à vérifier, SEULE source du robot (rien dans le dépôt, rien dans GitHub). Réponse faite au robot seul.
 * `db` : base du CRM ; `dbApp` : async () => base de l'immeuble ou null ; `ouvrirBase` : (projet) => base d'une maison ; `projetCourant` : projet du CRM ;
 * `projetImmeuble` : projet de l'immeuble lié. Toujours `os` et `immeuble`, une seule fois chacun. Une partie illisible : espace rendu avec n8n_url null, modules [] et un motif.
 * Rend { espaces: [{ cle, id, genre, n8n_url, modules, lecture_projet, base, (immeuble :) n8n_partage }], motifs } ; ne lève jamais.
 */
export async function planRobot({ db, dbApp, ouvrirBase, projetCourant = null, projetImmeuble = null, delaiMs = DELAI_LECTURE_MS }) {
  const motifs = [];
  let brut = null;
  try { brut = await avecDelai(lireRegistreBrut(db), delaiMs); } catch { motifs.push(MOTIFS_CONFORMITE.registre); }
  const lu = listerEspaces(brut, { projetCourant, projetImmeuble });
  motifs.push(...lu.motifs.slice(0, 20));
  const actifs = lu.espaces.filter((e) => e.etat !== 'retire');

  let crm = { n8n_url: null, modules: [] };
  try { crm = await avecDelai(lireFichesMaison(db), delaiMs); } catch { motifs.push(MOTIFS_CONFORMITE.crm); }

  let app = null;
  try { app = await avecDelai(dbApp(), delaiMs); } catch { app = null; }
  let immeuble = { n8n_url: null, modules: [] };
  let appartements = new Map();
  if (!app) motifs.push(MOTIFS_CONFORMITE.immeuble_non_relie);
  else {
    try { immeuble = await avecDelai(lireFichesMaison(app, { modules: false }), delaiMs); } catch { motifs.push(MOTIFS_CONFORMITE.immeuble); }
    if (actifs.some((e) => e.genre === 'appartement')) {
      try {
        const r = await avecDelai(lireAppartements(app, MAX_ESPACES_DEPOT), delaiMs);
        appartements = new Map(r.appartements.map((a) => [a.id, a.modules]));
      } catch { motifs.push(MOTIFS_CONFORMITE.appartements); }
    }
  }
  const a = normaliserAdresse(immeuble.n8n_url);
  const b = normaliserAdresse(crm.n8n_url);
  const n8n_partage = Boolean(a && b && a === b);

  const espaces = [
    { cle: ESPACE_OS, id: ESPACE_OS, genre: 'os', n8n_url: crm.n8n_url, modules: crm.modules, lecture_projet: projetCourant, base: null },
    { cle: ESPACE_IMMEUBLE, id: ESPACE_IMMEUBLE, genre: 'immeuble', n8n_url: immeuble.n8n_url, modules: [], lecture_projet: projetImmeuble, base: null, n8n_partage },
  ];
  const maisons = actifs.filter((e) => e.genre === 'maison');
  const lectures = await Promise.all(maisons.map(async (e) => {
    if (!e.lecture_projet) return { ok: false };
    try { return { ok: true, ...(await avecDelai((async () => lireFichesMaison(await ouvrirBase(e.lecture_projet)))(), delaiMs)) }; } catch { return { ok: false }; }
  }));
  const lectureDe = new Map(maisons.map((e, i) => [e.id, lectures[i]]));

  actifs.forEach((e, i) => {
    const cle = nomPourNommer(e.id);
    if (!cle || cle === ESPACE_OS || cle === ESPACE_IMMEUBLE) return; // os et immeuble : déjà en tête, une seule fois
    if (e.genre === 'maison') {
      const l = lectureDe.get(e.id);
      if (!l.ok) motifs.push(`espace ${i + 1} : réglages de la maison illisibles pour l'instant`);
      espaces.push({ cle, id: e.id, genre: 'maison', n8n_url: l.ok ? l.n8n_url : null, modules: l.ok ? l.modules : [], lecture_projet: e.lecture_projet ?? null, base: e.base ?? null });
    } else if (e.genre === 'appartement') {
      const modules = appartements.get(e.id);
      if (app && !modules) motifs.push(`espace ${i + 1} : appartement introuvable dans l'immeuble`);
      // Décision prise seule (28/11/2026) : un appartement utilise le n8n principal du CRM ; sa clé se lit dans le projet du CRM.
      espaces.push({ cle, id: e.id, genre: 'appartement', n8n_url: crm.n8n_url, modules: modules ?? [], lecture_projet: projetCourant, base: null });
    }
  });
  return { espaces, motifs };
}

const texteLu = (v, max = MAX_TEXTE_DEPOT) => (typeof v === 'string' && v.length >= 1 && v.length <= max ? v : null);
const entierLu = (v) => (Number.isInteger(v) && v >= 0 ? v : null);

/** Un élément lu dans la base, refiltré (statut connu, défauts bornés) : jamais une valeur inattendue vers l'écran. */
function elementLu(v, nom) {
  const statut = estObjet(v) && STATUTS_DEPOT[nom].includes(v.statut) ? v.statut : (nom === 'alerte' ? 'non_verifie' : 'injoignable');
  const defauts = (estObjet(v) && Array.isArray(v.defauts) ? v.defauts : []).slice(0, MAX_DEFAUTS_ESPACE)
    .filter((d) => estObjet(d) && texteLu(d.element) && texteLu(d.detail)).map((d) => ({ element: d.element, detail: d.detail }));
  return { statut, defauts };
}

/**
 * Pour l'écran (`consoleConformite`, Jérôme seul) : le dernier passage et les lignes « à plat » (espace × module, décision 12 ; un espace sans module : une ligne,
 * module null). Les noms sont résolus ICI, à la lecture : liste unique, puis nom de l'appartement ; « Chevalier IA OS » pour os ; « Immeuble » si l'immeuble n'a pas de nom.
 * JAMAIS de projet à lire, d'adresse n8n, de base ni d'aucun projet dans cette réponse. Une partie illisible : vide + motif.
 * Rend { passage: { le, declencheur, version_robot, test_portes, defauts } | null, lignes: [...], motifs }.
 */
export async function lireConformite({ db, dbApp, projetCourant = null, projetImmeuble = null, delaiMs = DELAI_LECTURE_MS }) {
  const motifs = [];
  let brut = null;
  try { brut = await avecDelai(lireRegistreBrut(db), delaiMs); } catch { motifs.push(MOTIFS_CONFORMITE.registre); }
  const { espaces } = listerEspaces(brut, { projetCourant, projetImmeuble });
  const parCle = new Map();
  for (const e of espaces) { const cle = nomPourNommer(e.id); if (cle && !parCle.has(cle)) parCle.set(cle, e); }

  let fiches = [];
  let dernier = null;
  try {
    const base = refRegistre(db);
    const [etat, passages] = await avecDelai(Promise.all([
      base.collection(SOUS_COLLECTION_CONFORMITE).limit(MAX_ESPACES_DEPOT + 50).get(),
      base.collection(SOUS_COLLECTION_PASSAGES).orderBy('recu_le', 'desc').limit(1).get(), // heure du serveur, jamais la date envoyée par le robot
    ]), delaiMs);
    fiches = etat.docs.map((d) => ({ id: d.id, ...(d.data() ?? {}) }));
    dernier = passages.docs[0]?.data() ?? null;
  } catch { motifs.push(MOTIFS_CONFORMITE.conformite); }
  if (!dernier && !fiches.length) return { passage: null, lignes: [], motifs };

  // Noms des appartements absents de la liste unique (ou sans nom) : lus dans l'immeuble, seulement si besoin.
  let nomsAppartements = new Map();
  if (fiches.some((f) => f.id !== ESPACE_OS && f.id !== ESPACE_IMMEUBLE && !parCle.has(f.id))) {
    try {
      const app = await avecDelai(dbApp(), delaiMs);
      if (app) {
        const r = await avecDelai(lireAppartements(app, MAX_ESPACES_DEPOT), delaiMs);
        nomsAppartements = new Map(r.appartements.map((a) => [nomPourNommer(a.id), a.nom]));
      }
    } catch { motifs.push(MOTIFS_CONFORMITE.appartements); }
  }
  const nomDe = (cle) => {
    if (cle === ESPACE_OS) return LIBELLE_OS;
    const e = parCle.get(cle);
    if (cle === ESPACE_IMMEUBLE) return e?.nom ?? LIBELLE_IMMEUBLE;
    return e?.nom ?? nomsAppartements.get(cle) ?? cle;
  };
  const genreDe = (cle) => (cle === ESPACE_OS ? 'os' : cle === ESPACE_IMMEUBLE ? 'immeuble' : parCle.get(cle)?.genre ?? null);

  const testPortes = estObjet(dernier?.test_portes) && STATUTS_TEST_PORTES.includes(dernier.test_portes.statut) ? dernier.test_portes.statut : 'absent';
  const parModule = estObjet(dernier?.test_portes?.par_module) ? dernier.test_portes.par_module : {};
  const lignes = [];
  for (const f of fiches.slice(0, MAX_ESPACES_DEPOT)) {
    if (typeof f.id !== 'string') continue;
    const elements = { n8n: elementLu(f.n8n, 'n8n'), base: elementLu(f.base, 'base'), alerte: elementLu(f.alerte, 'alerte') };
    const defauts = ['n8n', 'base', 'alerte'].flatMap((nom) => elements[nom].defauts.map((d) => ({ categorie: nom, ...d }))).slice(0, MAX_DEFAUTS_ESPACE);
    const modules = (Array.isArray(f.modules) ? f.modules : []).slice(0, MAX_MODULES_ESPACE)
      .filter((m) => estObjet(m) && typeof m.id === 'string' && MOTIF_MODULE.test(m.id)).map((m) => ({ id: m.id, version: texteLu(m.version, 40) }));
    const commun = { cle: f.id, espace: nomDe(f.id), genre: genreDe(f.id), le: isoValide(f.le), n8n: elements.n8n, base: elements.base, alerte: elements.alerte, defauts };
    const portes = (id) => ((testPortes === 'ok' || testPortes === 'defaut') ? entierLu(parModule[id]) ?? 0 : null);
    if (!modules.length) lignes.push({ ...commun, module: null, version: null, portes_en_double: null });
    else for (const m of modules) lignes.push({ ...commun, module: m.id, version: m.version, portes_en_double: portes(m.id) });
  }
  const passage = dernier ? {
    le: isoValide(dernier.le), declencheur: DECLENCHEURS.includes(dernier.declencheur) ? dernier.declencheur : null,
    version_robot: typeof dernier.version_robot === 'string' && MOTIF_VERSION_ROBOT.test(dernier.version_robot) ? dernier.version_robot : null,
    test_portes: testPortes, defauts: entierLu(dernier.defauts),
  } : null;
  return { passage, lignes, motifs };
}

/** Une ligne de journal de la porte du robot : seulement l'action et le statut, jamais une adresse, un e-mail ni une valeur. */
export function ligneDeJournalRobot({ action, statut }) {
  return JSON.stringify({ severity: statut === 'ok' ? 'INFO' : 'WARNING', message: `console conformite-robot ${action} ${statut}` });
}

const ACTIONS_ROBOT = ['plan', 'deposer'];

/**
 * La porte du robot (`consoleConformiteRobot`, onRequest). Ordre des contrôles : (1) méthode POST et JETON D'ABORD (403, même réponse, sans rien lire) ;
 * (2) puis, dans UNE seule lecture de reglages_maison/maison : le verrou de la Console (`console_active` strictement true, sinon 404, docs/console.md section 15)
 * et le garde-fou hors CRM (`projet_plateforme_lie` vide = 404, inerte dans les maisons) ; même réponse 404 pour les deux ; lecture en échec = 503 ; (3) puis l'action.
 *  - `verifierJeton(jeton, audience)` : async, rend la charge du jeton d'identité Google (signature, émetteur, audience, expiration vérifiés), ou lève ;
 *  - `audience()` : l'adresse de la fonction ; `compteRobot()` : l'adresse du compte de service du robot ;
 *  - `dbOs()` : la base du CRM ; `planifier({ projetImmeuble })` et `deposer({ brut, projetImmeuble })` : les deux actions (index.js les branche sur planRobot / validerDepot + deposerConformite).
 */
export function creerPorteRobotConformite({ verifierJeton, audience, compteRobot, dbOs, planifier, deposer, journal = () => {} }) {
  const noter = (action, statut) => { try { journal({ action, statut }); } catch { /* le journal ne fait jamais échouer la porte */ } };
  const refuser = (res, action = 'appel') => { noter(action, 'refus'); res.status(403).json({ erreur: 'Accès refusé.' }); };
  return async function porte(req, res) {
    if (req.method !== 'POST') return refuser(res);
    const brutJeton = typeof req.get === 'function' ? req.get('X-Robot-Jeton') : req.headers?.['x-robot-jeton'];
    const jeton = typeof brutJeton === 'string' ? brutJeton.trim() : '';
    if (!jeton || jeton.length > 4096) return refuser(res);
    let charge;
    try {
      const aud = audience();
      charge = await verifierJeton(jeton, aud);
      if (!charge || charge.aud !== aud) return refuser(res);
    } catch { return refuser(res); }
    if (charge.email_verified !== true || typeof charge.email !== 'string' || charge.email.toLowerCase() !== String(compteRobot()).toLowerCase()) return refuser(res);

    let projetImmeuble = '';
    let consoleActive = false;
    try {
      const f = await dbOs().collection('reglages_maison').doc('maison').get();
      const d = f.exists ? f.data() : null;
      consoleActive = d?.console_active === true;
      const v = d?.projet_plateforme_lie ?? '';
      projetImmeuble = typeof v === 'string' ? v.trim() : '';
    } catch {
      noter('appel', 'erreur');
      return res.status(503).json({ erreur: 'Service indisponible pour l\'instant.' });
    }
    if (!consoleActive) { noter('appel', 'inerte'); return res.status(404).json({ erreur: 'Introuvable.' }); } // verrou de la Console fermé
    if (!projetImmeuble) { noter('appel', 'inerte'); return res.status(404).json({ erreur: 'Introuvable.' }); }

    let corps = req.body;
    if (typeof corps === 'string' || Buffer.isBuffer(corps)) { try { corps = JSON.parse(String(corps)); } catch { corps = null; } }
    const action = estObjet(corps) && ACTIONS_ROBOT.includes(corps.action) ? corps.action : null;
    if (!action) { noter('appel', 'invalide'); return res.status(400).json({ erreur: 'Action inconnue.' }); }
    try {
      if (action === 'plan') {
        if (champsInconnus(corps, ['action']).length) { noter(action, 'invalide'); return res.status(400).json({ erreur: 'Champ inconnu.' }); }
        const plan = await planifier({ projetImmeuble });
        noter(action, 'ok');
        return res.status(200).json(plan);
      }
      if (champsInconnus(corps, ['action', 'depot']).length) { noter(action, 'invalide'); return res.status(400).json({ erreur: 'Champ inconnu.' }); }
      const r = await deposer({ brut: corps.depot, projetImmeuble });
      if (r.motifs?.length) { noter(action, 'invalide'); return res.status(400).json({ ok: false, motifs: r.motifs }); }
      noter(action, 'ok');
      return res.status(200).json({ ok: true, espaces: r.espaces, defauts: r.defauts });
    } catch {
      noter(action, 'erreur');
      return res.status(500).json({ erreur: 'Erreur du serveur.' });
    }
  };
}

/**
 * Les deux actions du robot, branchées sur les vraies lectures et écritures (index.js). `db` : () => base du CRM ; `dbApp` : async () => base de l'immeuble ;
 * `ouvrirBase` : (projet) => base d'une maison ; `projetCourant` : () => projet du CRM ; `horodatage` : () => horodatage du serveur.
 * « deposer » : clés connues = clesDuPlan (relu au moment du dépôt), validation stricte, puis écriture ; un dépôt refusé n'écrit RIEN.
 */
export function actionsRobotConformite({ db, dbApp, ouvrirBase, projetCourant, horodatage, maintenant = () => new Date() }) {
  return {
    planifier: async ({ projetImmeuble }) => planRobot({ db: db(), dbApp, ouvrirBase, projetCourant: projetCourant(), projetImmeuble }),
    deposer: async ({ brut, projetImmeuble }) => {
      const base = db();
      const registre = await lireRegistreBrut(base);
      const clesConnues = clesDuPlan(registre, { projetCourant: projetCourant(), projetImmeuble });
      const { depot, motifs } = validerDepot(brut, { clesConnues, maintenant: maintenant() });
      if (!depot) return { motifs };
      return { motifs: [], ...(await deposerConformite({ db: base, depot, horodatage })) };
    },
  };
}

