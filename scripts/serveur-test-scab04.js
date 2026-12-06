// Serveur de test de SCAB 04 : verrous du workflow « scab04 - Déploiement serveur de test » (PR 5, spec environnement-test, section F).
// Ne contacte aucun serveur, ne lit aucun secret. Le projet Firebase et le site de test viennent de variables GitHub (jamais écrits dans ce dépôt public).
//
//   node scripts/serveur-test-scab04.js verifier   (variables d'environnement : SITE_TEST, PROJET_FIREBASE ; clé facultative : COMPTE_DE_SERVICE)
//   node scripts/serveur-test-scab04.js cible      (affiche la valeur de « --only » du déploiement de test)
//
// Principe : le déploiement de test n'a le droit de toucher QUE le site de test et les fonctions de test. Il échoue si le fichier de configuration
// de test nomme autre chose (autre site, règles Firestore ou Storage, fonction de production), ou si la clé de déploiement n'est pas celle du test.
import { readFileSync, existsSync } from 'node:fs';
import { join, dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

export const RACINE = join(dirname(fileURLToPath(import.meta.url)), '..');
export const FICHIER_CONFIG_TEST = 'firebase.scab04-test.json';
/** Fonctions publiées par le déploiement de test (une jumelle de plus = une ligne ici, relue par Fable). */
export const FONCTIONS_TEST = Object.freeze(['basePorteTest']);
/** Un nom de site, de fonction ou de compte de test se reconnaît à ce suffixe. */
const MOTIF_SITE_TEST = /^[a-z0-9][a-z0-9-]*-test$/;
const MOTIF_FONCTION_TEST = /^[A-Za-z0-9]+Test$|^[a-z0-9-]+-test$/;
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
    if (!h || h.site !== siteTest) p.push(`hosting : « site » doit valoir exactement le site de test (reçu : « ${h && h.site} »)`);
    for (const r of h.rewrites || []) {
      const cible = r.run ? r.run.serviceId : r.function ? (typeof r.function === 'string' ? r.function : r.function.functionId) : null;
      if (r.run || r.function) {
        if (!cible || !MOTIF_FONCTION_TEST.test(cible) || !FONCTIONS_TEST.includes(cible)) p.push(`réécriture « ${r.source} » vers « ${cible} » : seules les fonctions de test (${FONCTIONS_TEST.join(', ')}) sont permises`);
      }
    }
  }
  const fonctions = Array.isArray(config.functions) ? config.functions : config.functions ? [config.functions] : [];
  for (const f of fonctions) if (f && f.ignore === undefined && f.source === undefined) p.push('section « functions » sans source');
  return p;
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

export function valeurOnly(siteTest) {
  return [`hosting:${siteTest}`, ...FONCTIONS_TEST.map((f) => `functions:${f}`)].join(',');
}

function verifier(env, racine = RACINE) {
  const chemin = join(racine, FICHIER_CONFIG_TEST);
  if (!existsSync(chemin)) throw new Error(`${FICHIER_CONFIG_TEST} est absent (il est créé par la PR 2 ou 3 du serveur de test) : rien n'est publié`);
  const probs = problemesConfigTest(JSON.parse(readFileSync(chemin, 'utf8')), { siteTest: env.SITE_TEST });
  if (!env.PROJET_FIREBASE) probs.push('PROJET_FIREBASE (variable GitHub) absent');
  if (env.COMPTE_DE_SERVICE) {
    let adresse;
    try { adresse = JSON.parse(env.COMPTE_DE_SERVICE).client_email; } catch { adresse = null; }
    const pb = problemeCompte(adresse, { attendu: 'test' });
    if (pb) probs.push(pb);
  }
  if (probs.length) throw new Error(`Verrou du serveur de test :\n - ${probs.join('\n - ')}`);
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    if (process.argv[2] === 'verifier') { verifier(process.env); console.log('Verrou du serveur de test : seul le site de test et ses fonctions seront publiés.'); }
    else if (process.argv[2] === 'cible') console.log(valeurOnly(process.env.SITE_TEST));
    else { console.error('Usage : node scripts/serveur-test-scab04.js verifier|cible'); process.exit(2); }
  } catch (e) { console.error(e.message); process.exit(1); }
}
