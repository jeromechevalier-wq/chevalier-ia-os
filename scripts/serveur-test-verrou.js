// Serveur de test d'un espace client : verrous de sa publication, faite à la main par scripts/serveur-test/publier.js (décision du 07/12/2026 : aucun compte de publication automatique).
// Ne contacte aucun serveur, ne lit aucun secret. Le nom du projet est donné à la commande (jamais écrit dans ce dépôt public).
//
// Principe : la publication de test n'a le droit de toucher QUE le site de test et les fonctions de test. Elle échoue si le fichier de configuration
// de test nomme autre chose (autre site, règles Firestore ou Storage, fonction de production).
import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { isDeepStrictEqual } from 'node:util';

export const RACINE = join(dirname(fileURLToPath(import.meta.url)), '..');
/** Marque posée sur un commit GitHub après sa publication réussie en test (la production n'accepte que les commits marqués). */
export const CONTEXTE_PREUVE = 'serveur-test/publie';
export const FICHIER_CONFIG_TEST = 'firebase.serveur-test.json';
/** Cible Hosting de la configuration de test (liée au site de test par « firebase target:apply » dans le workflow, jamais écrite dans le dépôt). */
export const CIBLE_HOSTING_TEST = 'serveur-test';
/** Fonctions publiées par le déploiement de test (une jumelle de plus = une ligne ici, relue par Fable). */
export const FONCTIONS_TEST = Object.freeze(['basePorteTest']);
/** La seule section « functions » permise : la même que celle de la configuration principale (un test le vérifie). */
export const SECTION_FONCTIONS_TEST = Object.freeze({ source: 'functions', codebase: 'default', runtime: 'nodejs22', predeploy: ['node "$PROJECT_DIR/scripts/preparer-fonctions.js"'] });
const MOTIF_PROJET = /^[a-z][a-z0-9-]{4,28}[a-z0-9]$/;
/** Un nom de site, de fonction ou de compte de test se reconnaît à ce suffixe. */
const MOTIF_SITE_TEST = /^[a-z0-9][a-z0-9-]*-test$/;
/** Sections de configuration qui touchent des services PARTAGÉS avec la production (règles Firestore, Storage…) : interdites dans le fichier de test. */
const SECTIONS_INTERDITES = ['firestore', 'storage', 'database', 'extensions', 'remoteconfig', 'dataconnect', 'apphosting'];

/** Renvoie la liste des problèmes (vide = le fichier de configuration de test ne touche que le test). */
export function problemesConfigTest(config, { siteTest } = {}) {
  const p = [];
  if (!config || typeof config !== 'object') return ['configuration illisible'];
  if (!siteTest || !MOTIF_SITE_TEST.test(siteTest)) p.push(`SITE_TEST « ${siteTest || ''} » absent ou ne finit pas par « -test »`);
  for (const s of SECTIONS_INTERDITES) if (s in config) p.push(`section « ${s} » interdite dans la configuration de test (service partagé avec la production)`);
  const hosting = config.hosting;
  const sites = Array.isArray(hosting) ? hosting : hosting ? [hosting] : [];
  if (!sites.length) p.push('aucune section « hosting » : rien à publier');
  for (const h of sites) {
    if (!h || h.target !== CIBLE_HOSTING_TEST) p.push(`hosting : « target » doit valoir « ${CIBLE_HOSTING_TEST} » (reçu : « ${h && h.target} »)`);
    if (h && h.site !== undefined && h.site !== siteTest) p.push('hosting : « site » ne peut être que le site de test');
    for (const r of h.rewrites || []) {
      const cible = r.run ? r.run.serviceId : r.function ? (typeof r.function === 'string' ? r.function : r.function.functionId) : null;
      if (r.run || r.function) {
        // Le nom du service Cloud Run est le nom de la fonction en minuscules : comparaison à la liste fermée, sans autre motif.
        if (!cible || !FONCTIONS_TEST.some((f) => f.toLowerCase() === String(cible).toLowerCase())) p.push(`réécriture « ${r.source} » vers « ${cible} » : seules les fonctions de test (${FONCTIONS_TEST.join(', ')}) sont permises`);
      }
    }
  }
  // Liste fermée : toute autre section (ou un crochet « predeploy » / « postdeploy » ajouté au site) est refusée.
  for (const s of Object.keys(config)) if (s !== 'hosting' && s !== 'functions' && !SECTIONS_INTERDITES.includes(s)) p.push(`section « ${s} » inconnue dans la configuration de test`);
  for (const h of sites) for (const k of ['predeploy', 'postdeploy']) if (h && k in h) p.push(`hosting : « ${k} » interdit (commande libre lancée avec la clé de déploiement)`);
  if (sites.length > 1) p.push('hosting : un seul site');
  // La section « functions » est OBLIGATOIRE : sans elle, firebase-tools écarte « functions » de « --only » SANS erreur et la porte de test n'est jamais publiée.
  if (!isDeepStrictEqual(config.functions, [SECTION_FONCTIONS_TEST])) p.push('section « functions » : exactement une entrée (source « functions », codebase « default », nodejs22, préparation habituelle)');
  return p;
}

/** « --only » du test : chaque élément doit être le site de test ou une fonction de test NOMMÉE (jamais « functions », « hosting », « firestore »…). */
export function problemesCible(only) {
  const permis = [`hosting:${CIBLE_HOSTING_TEST}`, ...FONCTIONS_TEST.map((f) => `functions:${f}`)];
  const elements = String(only || '').split(',');
  return elements.filter((e) => !permis.includes(e) || (e.startsWith('functions:') && !e.endsWith('Test'))).map((e) => `cible « ${e} » hors du test`);
}

/** Les projets nommés dans .firebaserc (ceux que le dépôt déploie en production) ne sont jamais une cible du test. */
export function problemesProjet(projet, racine = RACINE) {
  if (typeof projet !== 'string' || !MOTIF_PROJET.test(projet)) return ['nom de projet absent ou mal formé'];
  const rc = join(racine, '.firebaserc');
  if (!existsSync(rc)) return ['.firebaserc absent : impossible d\'écarter les projets de production du dépôt'];
  return Object.values(JSON.parse(readFileSync(rc, 'utf8')).projects || {}).includes(projet) ? ['ce nom désigne un projet de production du dépôt : refus'] : [];
}

/**
 * Dans le runner du test, avant « firebase deploy » : (1) SERVEUR_TEST_ACTIF=oui dans functions/.env.<projet>, sinon la porte de test n'est pas déclarée ;
 * (2) connexion-base.json à la racine, sinon la publication Hosting (qui remplace tout le site) fait perdre sa connexion à la page de test. Rien n'est affiché.
 */
export function preparerPublication(env, racine = RACINE) {
  const probs = problemesProjet(env.PROJET_FIREBASE, racine);
  if (env.SITE_TEST !== `${env.PROJET_FIREBASE}-test`) probs.push('SITE_TEST doit valoir exactement « <projet>-test »');
  const cle = env.CLE_PUBLIQUE_TEST || '';
  if (!cle || /\s/.test(cle) || cle.length > 600 || cle.startsWith('{')) probs.push('CLE_PUBLIQUE_TEST absente ou mal formée');
  if (!/^[a-z0-9][a-z0-9_-]{1,39}$/.test(env.ESPACE_BADGE || '')) probs.push('ESPACE_BADGE absent ou mal formé');
  if (probs.length) throw new Error(`Verrou du serveur de test :\n - ${probs.join('\n - ')}`);
  writeFileSync(join(racine, 'functions', `.env.${env.PROJET_FIREBASE}`), 'SERVEUR_TEST_ACTIF=oui\n');
  writeFileSync(join(racine, 'connexion-base.json'), `${JSON.stringify({ adresseBase: '/base-porte', clePublique: cle, espace: env.ESPACE_BADGE })}\n`);
}

/** La clé de déploiement du test porte « test » dans l'adresse de son compte ; celle de la production n'en porte pas (adresse seulement, jamais la clé). */
export function problemeCompte(clientEmail, { attendu }) {
  if (typeof clientEmail !== 'string' || !clientEmail.includes('@')) return 'clé de compte de service illisible';
  const local = clientEmail.split('@')[0].toLowerCase();
  const estTest = /(^|[-_.])test($|[-_.])/.test(local);
  if (attendu === 'test' && !estTest) return 'la clé fournie n\'est pas celle du compte de TEST (son adresse ne contient pas « test ») : arrêt';
  if (attendu === 'production' && estTest) return 'la clé fournie est celle du compte de TEST, pas de la production : arrêt';
  return '';
}

export function valeurOnly() {
  return [`hosting:${CIBLE_HOSTING_TEST}`, ...FONCTIONS_TEST.map((f) => `functions:${f}`)].join(',');
}

