// Deux environnements dans le projet d'une maison qui a sa base : « production » (ce qui existe) et « test » (second site, seconde porte, seconde base sur la même instance Cloud SQL).
// Serveur de test, PR 1 (06/12/2026) : ce fichier est la SEULE place où les noms propres à chaque environnement sont écrits (secrets de la porte, compte de service, site de test).
// Rien ici n'est une valeur secrète : seulement des NOMS. Le serveur de test n'existe que dans le projet d'une maison qui a sa propre base (le premier client) : absent chez les clients de la plateforme.
// Deux idées :
//  1. la porte de test lit ses propres secrets (BASE_PORTE_TEST, BASE_PORTE_N8N_TEST) sous son propre compte de service (porte-test), jamais ceux de la production ;
//  2. une fonction de production refuse un appel venu du site de test (en-tête Origin). L'origine n'est qu'une barrière de navigateur (un appel hors navigateur écrit l'en-tête qu'il veut) :
//     les vraies barrières sont les droits des comptes de service et la fermeture de CONNECT sur la base de production (spec « environnement-test », C1 à C3).
import { HttpsError } from 'firebase-functions/v2/https';

/** Noms propres à chaque environnement. Le compte de service est un NOM court (voir compteDeService de maison.js pour l'adresse complète). */
export const ENVIRONNEMENTS = Object.freeze({
  production: Object.freeze({ secretPorte: 'BASE_PORTE', secretN8n: 'BASE_PORTE_N8N', secretCopie: 'BASE_PORTE_COPIE', compteDeService: 'porte-serveur' }),
  test: Object.freeze({ secretPorte: 'BASE_PORTE_TEST', secretN8n: 'BASE_PORTE_N8N_TEST', secretCopie: 'BASE_PORTE_COPIE_TEST', compteDeService: 'porte-test' }),
});

/** Noms de secrets d'un environnement ; tout autre nom lève (jamais de repli silencieux vers la production). */
export function nomsSecretsPorte(environnement = 'production') {
  const e = Object.hasOwn(ENVIRONNEMENTS, environnement) ? ENVIRONNEMENTS[environnement] : null;
  if (!e) throw new Error('Environnement inconnu : refus.');
  return { porte: e.secretPorte, n8n: e.secretN8n, copie: e.secretCopie };
}

/**
 * Le serveur de test n'est DÉCLARÉ (fonction `basePorteTest` de index.js) que dans le projet dont le fichier d'environnement (`functions/.env.<projet>`, posé par la PR qui crée l'infrastructure)
 * contient SERVEUR_TEST_ACTIF=oui. Ailleurs (CRM de Jérôme, plateforme des clients, tout autre projet), la fonction n'existe pas : rien n'est déployé et aucun compte de service `porte-test`
 * n'est exigé (un compte de service absent fait ÉCHOUER le déploiement : même précaution que AUTOMATISATIONS_EN_SERVICE). PR 2 du serveur de test, 06/12/2026.
 */
export const SERVEUR_TEST_EN_SERVICE = process.env.SERVEUR_TEST_ACTIF === 'oui';

/**
 * Vrai seulement quand le serveur tourne dans l'ÉMULATEUR, sur l'ordinateur d'un codeur (module témoin, 27/12/2026). Seule place où ce signal est lu.
 * Deux conditions : la variable posée par l'émulateur des fonctions, ET un projet « demo- » (réservé aux émulateurs : aucune requête n'atteint un vrai projet).
 * La seconde compte : GCLOUD_PROJECT est réservé par Firebase (aucun fichier .env ne peut le poser), alors que FUNCTIONS_EMULATOR ne l'est pas.
 */
export function enModeEssai(env = process.env) {
  return env.FUNCTIONS_EMULATOR === 'true' && typeof env.GCLOUD_PROJECT === 'string' && env.GCLOUD_PROJECT.startsWith('demo-');
}

/** Suffixe de l'identifiant du site Hosting de test : `<projet>-test` (décision de Jérôme du 06/12/2026 : le nom du projet suivi de « -test »). */
export const SUFFIXE_SITE_TEST = '-test';

/** Projet courant s'il est connu (GCLOUD_PROJECT, sinon FIREBASE_CONFIG), sinon null : ce contrôle ne doit jamais faire tomber une fonction. */
function projetConnu() {
  const direct = process.env.GCLOUD_PROJECT;
  if (typeof direct === 'string' && /^[a-z][a-z0-9-]{4,61}[a-z0-9]$/.test(direct)) return direct;
  try {
    const p = JSON.parse(process.env.FIREBASE_CONFIG || '{}').projectId;
    if (typeof p === 'string' && /^[a-z][a-z0-9-]{4,61}[a-z0-9]$/.test(p)) return p;
  } catch { /* configuration illisible : repli générique ci-dessous */ }
  return null;
}

const echapper = (texte) => texte.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const DOMAINES = '(?:web\\.app|firebaseapp\\.com)';

/**
 * Vrai si `origine` (valeur de l'en-tête Origin) est celle du site de test : `https://<projet>-test.web.app` ou `.firebaseapp.com`, y compris un canal de prévisualisation
 * (`<projet>-test--<canal>.web.app`). Insensible à la casse, au port par défaut et à une barre finale. Projet inconnu : repli générique (tout site Hosting dont l'identifiant finit par « -test »).
 * Origine absente, « null », illisible ou d'un autre site : faux (un appel hors navigateur n'a pas d'origine ; ce n'est pas la barrière, voir l'en-tête du fichier).
 */
export function estOrigineServeurTest(origine, projet = projetConnu()) {
  if (typeof origine !== 'string' || !origine.trim()) return false;
  let url;
  try { url = new URL(origine.trim()); } catch { return false; }
  if (url.protocol !== 'https:') return false;
  const base = projet ? echapper(`${projet}${SUFFIXE_SITE_TEST}`) : `[a-z0-9-]+${echapper(SUFFIXE_SITE_TEST)}`;
  return new RegExp(`^${base}(?:--[a-z0-9-]+)?\\.${DOMAINES}$`).test(url.hostname.toLowerCase().replace(/\.$/, ''));
}

export const MESSAGE_ORIGINE_TEST_REFUSEE = 'Cette fonction de production n\'est pas ouverte depuis le serveur de test. Rien n\'a été fait.';

/** Vrai si la demande peut continuer, faux si elle vient du site de test (et journalise le refus). `lireEntete(nom)` : valeur d'un en-tête HTTP (minuscules). */
export function origineProductionAcceptee(lireEntete, { projet, journal = () => {} } = {}) {
  if (estOrigineServeurTest(lireEntete('origin'), projet)) {
    try { journal({ evenement: 'origine_test_refusee' }); } catch { /* le journal ne doit jamais changer le résultat */ }
    return false;
  }
  return true;
}

/**
 * Enveloppe d'une fonction appelable (onCall) de PRODUCTION : refus `permission-denied` si l'appel vient du site de test, AVANT tout le reste (le gestionnaire n'est pas appelé).
 * Fabrique commune : index.js ne déclare plus aucun onCall en direct (un test le verrouille).
 */
export function avecOrigineProduction(gestionnaire, options = {}) {
  return async (requete, ...reste) => {
    const entetes = requete?.rawRequest?.headers ?? {};
    if (!origineProductionAcceptee((nom) => entetes[nom], options)) throw new HttpsError('permission-denied', MESSAGE_ORIGINE_TEST_REFUSEE);
    return gestionnaire(requete, ...reste);
  };
}

/** Même contrôle pour une fonction HTTP (onRequest) de production : réponse 403 JSON, gestionnaire non appelé (y compris pour la requête OPTIONS de préparation). */
export function avecOrigineProductionHttp(gestionnaire, options = {}) {
  return (req, res, ...reste) => {
    if (!origineProductionAcceptee((nom) => req?.headers?.[nom], options)) {
      res.status(403).json({ code: 'origine_refusee', message: MESSAGE_ORIGINE_TEST_REFUSEE });
      return undefined;
    }
    return gestionnaire(req, res, ...reste);
  };
}
