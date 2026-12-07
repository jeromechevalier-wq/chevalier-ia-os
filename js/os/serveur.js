// Serveur de test et serveur de production d'une maison qui a sa propre base (PR 2, 06/12/2026, spec « environnement-test » du second cerveau, C4, C6, C11, J5, J7).
// Ce fichier est PUR (aucun import de Firebase, aucun réseau à l'import, aucune adresse écrite) : il dit QUEL serveur sert la page, ce que le serveur de test montre,
// et lit la connexion PROPRE À CE SITE (jamais le document Firestore, partagé entre les deux sites : voir lireConnexionDuSite).
//
// Les barrières de ce fichier sont des barrières d'AFFICHAGE et de CHOIX DE CONNEXION : un site de test lit la base de test et ne sait pas lire celle de production.
// Les vraies barrières restent côté serveur (droits des comptes de service, CONNECT sur la base, origine contrôlée : functions/src/securite/environnements.js).
import { controlerConnexion, definirConnexion, NOMS_WEBHOOKS, PREFIXE_PORTE_SITE } from './base-reglages.js';
import { lireJsonDuSite } from './supabase.js';

export const SERVEUR_TEST = 'test';
export const SERVEUR_PRODUCTION = 'production';

/** Fichier de connexion servi PAR le site (différent à chaque site, rangé à la publication, jamais dans le dépôt : adresse, clé publique et nom de l'espace de CE site). */
export const CHEMIN_CONNEXION_SITE = '/connexion-base.json';

export const TEXTE_BANDEAU_SERVEUR_TEST = 'SERVEUR DE TEST : copie d’essai, rien n’est envoyé aux fournisseurs.';
export const TEXTE_LECTURE_SEULE_TEST = 'Réglages en lecture seule sur le serveur de test : ils sont partagés avec le serveur de production.';
export const MESSAGE_CONNEXION_TEST_ILLISIBLE = 'Le serveur de test n’a pas de connexion réglée. Rien n’est lu ni écrit : préviens le support.';

/**
 * Hôtes du site de test : `<projet>-test.web.app` ou `.firebaseapp.com`, y compris un canal de prévisualisation (`<projet>-test--<canal>.web.app`).
 * Même forme que `estOrigineServeurTest` côté serveur (functions/src/securite/environnements.js), sans connaître le projet : un site dont l'identifiant finit par « -test » est un site de test
 * (en cas d'erreur, on se trompe du bon côté : plus restreint, jamais plus ouvert).
 */
const HOTE_TEST = /^[a-z0-9](?:[a-z0-9-]*[a-z0-9])?-test(?:--[a-z0-9-]+)?\.(?:web\.app|firebaseapp\.com)$/;
const HOTES_LOCAUX = new Set(['localhost', '127.0.0.1', '[::1]']);

/** « test » si l'hôte est celui d'un site de test, sinon « production ». Hôte absent ou illisible : production (rien ne change ailleurs). */
export function serveurDepuisHote(hote) {
  const h = typeof hote === 'string' ? hote.trim().toLowerCase().replace(/\.$/, '') : '';
  return HOTE_TEST.test(h) ? SERVEUR_TEST : SERVEUR_PRODUCTION;
}

/**
 * Le serveur de la page courante. `w` : la fenêtre (injectée dans les tests). Un crochet de test `w.__serveurSimule === 'test'` n'est accepté QUE sur localhost :
 * il ne peut que rendre la page plus restreinte, jamais ouvrir quoi que ce soit, et ne sert qu'aux essais sur les émulateurs.
 */
export function serveurDuNavigateur(w = globalThis) {
  let hote = '';
  try { hote = String(w?.location?.hostname ?? ''); } catch { hote = ''; }
  if (serveurDepuisHote(hote) === SERVEUR_TEST) return SERVEUR_TEST;
  if (HOTES_LOCAUX.has(hote.toLowerCase()) && w?.__serveurSimule === SERVEUR_TEST) return SERVEUR_TEST;
  return SERVEUR_PRODUCTION;
}

export const estServeurTest = (w = globalThis) => serveurDuNavigateur(w) === SERVEUR_TEST;

/** Titre de l'onglet : « <nom> TEST » sur le serveur de test (une seule fois), le nom tel quel ailleurs. TOUT code qui écrit le titre de la page passe par ici (verrouillé par un test). */
export function titreOnglet(nom, w = globalThis) {
  return !estServeurTest(w) || / TEST$/.test(nom) ? nom : `${nom} TEST`;
}

/**
 * Modules montrés sur le serveur de test (J5, décision de Jérôme du 06/12/2026) : Achats et Courrier seulement. Devis, Village, Console, Affaires, etc. n'existent pas
 * sur le site de test (leurs fonctions sont aussi refusées côté serveur : functions/src/securite/environnements.js, onCallProduction).
 */
export const MODULES_SERVEUR_TEST = Object.freeze(['achatsfournisseurs', 'achatschantiers', 'achatsarticles', 'achatsfactures', 'tableauachats', 'courrier']);

/** Garde, parmi des modules montables (`{ id, … }`), ceux du serveur de test, dans leur ordre. Serveur de production : la liste est rendue telle quelle. */
export function modulesDuServeur(modules, serveur) {
  if (serveur !== SERVEUR_TEST) return modules;
  return modules.filter((m) => MODULES_SERVEUR_TEST.includes(m.id));
}

/** Première route du serveur de test : l'entrée du premier module gardé (sans module : les Réglages, qui restent en lecture seule). */
export function accueilDuServeurTest(modules) {
  const premier = modules.find((m) => Array.isArray(m.entrees) && m.entrees.length);
  return premier ? premier.entrees[0].chemin : 'reglages';
}

/** Besoins du village retenus pour ce serveur : aucun sur le test (le réglage `besoins` est celui de Firestore, partagé avec la production). */
export function besoinsDuServeur(besoins, serveur) {
  return serveur === SERVEUR_TEST ? [] : besoins;
}

/**
 * Le compte, en lecture seule (`ecrit: false`) : sur le serveur de test, Firestore est partagé avec la production, donc rien ne doit s'y écrire au démarrage
 * (paramètres de départ, conversion des rôles, objectifs de départ : js/modules/crm/donnees.js, js/os/objectifs.js regardent déjà `compte.ecrit`). Le compte d'origine n'est pas modifié.
 * Serveur de production : le compte est rendu tel quel.
 */
export function compteDuServeur(compte, serveur) {
  if (serveur !== SERVEUR_TEST || !compte) return compte;
  return Object.assign(Object.create(compte), { ecrit: false });
}

// ---------------------------------------------------------------- connexion propre au site

const texte = (v) => (typeof v === 'string' ? v.trim() : '');

/**
 * Connexion du site de test, d'après le fichier servi par ce site. Renvoie `{ ok: true, connexion }` ou `{ ok: false, raison }`.
 *  - l'adresse de la base est la porte DU SITE : `/base-porte` (relative) ou la même adresse en entier sur CE site ; tout autre hôte ou chemin est refusé
 *    (jamais l'adresse directe de la porte, jamais celle de la production) ;
 *  - les adresses d'automatisation sont TOUJOURS vides (C6 : rien ne part vers le n8n de la production), quoi que dise le fichier ;
 *  - la clé publique et le nom de l'espace sont obligatoires (contrôle de base-reglages.js).
 */
export function connexionDuSiteTest(brut, origineSite) {
  let site;
  try { site = new URL(String(origineSite)); } catch { return { ok: false, raison: 'site_illisible' }; }
  if (site.protocol !== 'https:') return { ok: false, raison: 'site_pas_https' };
  if (!brut || typeof brut !== 'object' || Array.isArray(brut)) return { ok: false, raison: 'fichier_illisible' };
  const adresse = texte(brut.adresseBase);
  let url;
  try { url = new URL(adresse, site.origin); } catch { return { ok: false, raison: 'adresse_illisible' }; }
  if (url.origin !== site.origin) return { ok: false, raison: 'adresse_autre_site' };
  if (url.search || url.hash || url.username || url.password) return { ok: false, raison: 'adresse_refusee' };
  if (url.pathname.replace(/\/+$/, '') !== PREFIXE_PORTE_SITE) return { ok: false, raison: 'adresse_pas_la_porte_du_site' };
  const r = controlerConnexion({
    adresseBase: `${site.origin}${PREFIXE_PORTE_SITE}`,
    clePublique: brut.clePublique,
    espace: brut.espace,
    webhooks: Object.fromEntries(NOMS_WEBHOOKS.map((n) => [n, ''])),
  });
  if (!r.ok) return { ok: false, raison: 'connexion_incomplete' };
  return { ok: true, connexion: r.connexion };
}

/**
 * Lit le fichier de connexion du site (même origine, jamais mis en mémoire cache, sans redirection ni identifiants) et le range en mémoire pour `lireConnexion`.
 * Lève une erreur lisible si le fichier manque ou ne convient pas ; la mémoire est alors VIDE (« Connexion à la base non réglée ») : on ne retombe JAMAIS sur la connexion
 * de Firestore, qui est celle de la production. `fetchImpl` et `origineSite` sont injectés dans les tests.
 */
export async function lireConnexionDuSite({ fetchImpl, origineSite = globalThis.location?.origin } = {}) {
  const brut = await lireJsonDuSite(`${origineSite}${CHEMIN_CONNEXION_SITE}`, fetchImpl ? { fetchImpl } : {});
  const r = connexionDuSiteTest(brut, origineSite);
  if (!r.ok) { definirConnexion(null); throw new Error(MESSAGE_CONNEXION_TEST_ILLISIBLE); }
  definirConnexion(r.connexion);
  return r.connexion;
}
