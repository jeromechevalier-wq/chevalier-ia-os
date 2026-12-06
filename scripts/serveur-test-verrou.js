// Serveur de test d'un espace client : verrous du workflow « Serveur de test - Déploiement » (PR 5, spec environnement-test, section F).
// Ne contacte aucun serveur, ne lit aucun secret. Le projet Firebase et le site de test viennent de variables GitHub (jamais écrits dans ce dépôt public).
//
//   node scripts/serveur-test-verrou.js verifier   (variables d'environnement : SITE_TEST, PROJET_FIREBASE ; clé facultative : COMPTE_DE_SERVICE)
//   node scripts/serveur-test-verrou.js cible      (affiche la valeur de « --only » du déploiement de test)
//   node scripts/serveur-test-verrou.js etape-publiee   (lit sur l'entrée standard la réponse « jobs » d'un run de test ; code 0 seulement si l'étape de publication a RÉUSSI, pas « sautée »)
//
// Limite à connaître : l'adresse du compte de service contenant « test » n'est qu'une ÉTIQUETTE contre une erreur de clé ; la vraie limite
// est l'IAM de Google (le compte de test n'a de droits que sur le site de test et sur ses fonctions).
//
// Principe : le déploiement de test n'a le droit de toucher QUE le site de test et les fonctions de test. Il échoue si le fichier de configuration
// de test nomme autre chose (autre site, règles Firestore ou Storage, fonction de production), ou si la clé de déploiement n'est pas celle du test.
import { readFileSync, existsSync } from 'node:fs';
import { join, dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

export const RACINE = join(dirname(fileURLToPath(import.meta.url)), '..');
/** Nom exact de l'étape de publication du workflow de test (le workflow de production la cherche dans le run). */
export const ETAPE_PUBLICATION = 'Publier le site de test et les fonctions de test (et rien d\'autre)';
export const FICHIER_CONFIG_TEST = 'firebase.serveur-test.json';
/** Cible Hosting de la configuration de test (liée au site de test par « firebase target:apply » dans le workflow, jamais écrite dans le dépôt). */
export const CIBLE_HOSTING_TEST = 'serveur-test';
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
    if (!h || h.target !== CIBLE_HOSTING_TEST) p.push(`hosting : « target » doit valoir « ${CIBLE_HOSTING_TEST} » (reçu : « ${h && h.target} »)`);
    if (h && h.site !== undefined && h.site !== siteTest) p.push('hosting : « site » ne peut être que le site de test');
    for (const r of h.rewrites || []) {
      const cible = r.run ? r.run.serviceId : r.function ? (typeof r.function === 'string' ? r.function : r.function.functionId) : null;
      if (r.run || r.function) {
        if (!cible || !MOTIF_FONCTION_TEST.test(cible) || !FONCTIONS_TEST.some((f) => f.toLowerCase() === String(cible).toLowerCase())) p.push(`réécriture « ${r.source} » vers « ${cible} » : seules les fonctions de test (${FONCTIONS_TEST.join(', ')}) sont permises`);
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

/** Vrai si, parmi les jobs d'un run, l'étape de publication a réellement réussi (« skipped » = rien n'a été publié). */
export function etapePubliee(jobs) {
  return (jobs && jobs.jobs || []).some((j) => (j.steps || []).some((e) => e.name === ETAPE_PUBLICATION && e.conclusion === 'success'));
}

export function valeurOnly(siteTest) {
  return [`hosting:${CIBLE_HOSTING_TEST}`, ...FONCTIONS_TEST.map((f) => `functions:${f}`)].join(',');
}

function verifier(env, racine = RACINE) {
  const chemin = join(racine, FICHIER_CONFIG_TEST);
  if (!existsSync(chemin)) throw new Error(`${FICHIER_CONFIG_TEST} est absent (il est créé par la PR 2 ou 3 du serveur de test) : rien n'est publié`);
  const probs = problemesConfigTest(JSON.parse(readFileSync(chemin, 'utf8')), { siteTest: env.SITE_TEST });
  if (!env.PROJET_FIREBASE) probs.push('PROJET_FIREBASE (variable GitHub) absent');
  else if (env.SITE_TEST !== `${env.PROJET_FIREBASE}-test`) probs.push('SITE_TEST doit valoir exactement « <projet>-test »');
  if (!env.COMPTE_DE_SERVICE) probs.push('la clé du compte de service de test est obligatoire');
  else {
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
    else if (process.argv[2] === 'etape-publiee') {
      let t = ''; process.stdin.setEncoding('utf8');
      for await (const c of process.stdin) t += c;
      process.exit(etapePubliee(JSON.parse(t)) ? 0 : 1);
    } else if (process.argv[2] === 'cible') console.log(valeurOnly(process.env.SITE_TEST));
    else { console.error('Usage : node scripts/serveur-test-verrou.js verifier|cible'); process.exit(2); }
  } catch (e) { console.error(e.message); process.exit(1); }
}
