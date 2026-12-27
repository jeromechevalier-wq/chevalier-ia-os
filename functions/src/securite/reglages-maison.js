// Réglages de la maison (chantier 0, 25/11/2026) : ce qui NE se déduit PAS du projet Google (comptes, adresse de n8n, projet lié) vit dans UNE fiche Firestore,
// reglages_maison/maison, écrite seulement avec le SDK d'administration (aucun navigateur ne la lit ni ne l'écrit : firestore.rules). Le code ne connaît plus aucun compte.
// Fiche absente, illisible ou mal formée = REFUS partout (jamais d'ouverture par défaut), avec un message clair dans les journaux du serveur.
// Cache de 60 s (comme le cache des jetons, securite/jetons.js) : changer un compte dans la fiche agit en une minute au plus. Un échec n'est jamais gardé en cache.
//
// Champs de la fiche (tous facultatifs ; une liste absente = vide = personne) :
//  - comptes_autorises       : comptes Google du CRM (fonctions appelables de l'écran) ; même liste que compteAutorise() de firestore.rules ;
//  - comptes_jerome_seul     : la Console, la connexion à la base, la saisie de la clé ClickSend, les réglages du Pilotage (jamais le bot) ;
//  - super_admins            : outils MCP réservés (modifier_reglages_devis) ; un compte ne compte que s'il peut aussi se connecter au serveur ;
//  - comptes_oauth_autorises : comptes qui peuvent connecter un assistant (claude.ai, ChatGPT) au MCP de la maison par l'écran de consentement ;
//  - comptes_tresorerie      : comptes qui peuvent lire l'écran Trésorerie (avec les titulaires de comptes_jerome_seul) ; le serveur le contrôle avant la base, qui contrôle sa propre liste (tresorerie_acces). Vide = les titulaires seuls côté serveur ;
//  - comptes_previsionnel    : comptes qui peuvent ouvrir le module Prévisionnel, dont les chiffres contiennent des salaires (avec les titulaires de comptes_jerome_seul) ; le serveur le contrôle à chaque action, avant d'ouvrir la base, qui contrôle son côté le rôle et la voie. Écrite seulement avec le SDK d'administration. Vide = les titulaires seuls ;
//  - tresorerie_courriel_a, tresorerie_courriel_copie : adresses de l'e-mail du lundi de la Trésorerie (liste `a` vide = aucun envoi), plus tresorerie_courriel_jour (1 à 7, défaut 1) et tresorerie_courriel_heure (0 à 23, défaut 7) ;
//  - proprietaire_par_defaut : propriétaire des fiches créées par un jeton « cia_… » (sans e-mail) sur le serveur de Jérôme ; vide = aucun ;
//  - n8n_url                 : adresse de base du n8n de la maison (https://hôte, sans chemin) : veille, copie des workflows, contrôle des webhooks ;
//  - projet_plateforme_lie   : projet Google dont le serveur de Jérôme LIT la base (vue administrateur des automatisations) ; vide = aucune lecture ;
//  - suggestions_ia_plafond_eur : nombre de 0,10 à 50, le plafond d'argent d'une passe de suggestions de l'IA (base/suggestions-articles.js ; 2 € si absent ou hors bornes).
//  - reperes_ia_plafond_eur  : nombre de 0,10 à 10 (au centime), le plafond d'argent PAR MOIS de l'IA des cadres jaunes pour l'espace (base/cadres-scans-reception.js ; depuis le début pour base/factures-reperes-lot.js ; 1 € si absent ou hors bornes).
//                              Seul champ que le SERVEUR écrit dans cette fiche : par l'action `achats_reperes_lot_plafond`, titulaire seul, avec sa ligne de journal (C5a, 22/12/2026). Relu à neuf par ce service.
//  - comptage_robot_compte  : adresse du compte de service (d'un projet Google au choix) du robot du rapport mensuel, seul accepté par la porte `comptageMensuel` (base/comptage-mensuel.js) ; absent ou mal formé = porte inerte.
//  - lectures_ia_par_jour    : nombre entier, seulement pour changer la limite des factures lues par l'IA par jour (200, base/lecture-limite.js), par exemple le temps d'un gros import ; absent ou mal formé = 200.
import { getApps, initializeApp } from 'firebase-admin/app';
import { getFirestore } from 'firebase-admin/firestore';

export const COLLECTION_REGLAGES_MAISON = 'reglages_maison';
export const DOCUMENT_MAISON = 'maison';
export const DUREE_CACHE_MS = 60_000;
export const LISTES_COMPTES = Object.freeze(['comptes_autorises', 'comptes_jerome_seul', 'super_admins', 'comptes_oauth_autorises', 'comptes_tresorerie', 'comptes_previsionnel']);
/** E-mail du lundi de la Trésorerie (PR 9) : deux listes d'adresses (destinataires, copie), lues comme les autres listes ; le serveur ne les écrit qu'aux personnes autorisées (base/tresorerie-courriel.js). */
export const LISTES_COURRIEL_TRESORERIE = Object.freeze(['tresorerie_courriel_a', 'tresorerie_courriel_copie']);
export const TEXTES = Object.freeze(['proprietaire_par_defaut', 'n8n_url', 'projet_plateforme_lie']);

/** La fiche manque ou ne se lit pas : l'appelant REFUSE. */
export class ReglagesMaisonIndisponibles extends Error {
  constructor(message) { super(message); this.name = 'ReglagesMaisonIndisponibles'; }
}

const EMAIL = /^[^\s@<>]+@[^\s@<>]+\.[^\s@<>]+$/;
const PROJET = /^[a-z][a-z0-9-]{4,61}[a-z0-9]$/;
const COMPTE_SERVICE = /^[a-z][a-z0-9-]{4,28}[a-z0-9]@[a-z][a-z0-9-]{4,28}[a-z0-9]\.iam\.gserviceaccount\.com$/;

/** Vérifie et normalise la fiche (e-mails en minuscules). Lève ReglagesMaisonIndisponibles si un champ a un type inattendu. */
export function validerReglagesMaison(brut) {
  if (brut === null || typeof brut !== 'object' || Array.isArray(brut)) throw new ReglagesMaisonIndisponibles('fiche reglages_maison/maison absente');
  const sortie = {};
  for (const champ of LISTES_COMPTES) {
    const v = brut[champ] ?? [];
    if (!Array.isArray(v) || v.some((e) => typeof e !== 'string' || !EMAIL.test(e.trim()))) throw new ReglagesMaisonIndisponibles(`champ ${champ} mal formé (liste d'adresses e-mail attendue)`);
    sortie[champ] = Object.freeze(v.map((e) => e.trim().toLowerCase()));
  }
  // E-mail du lundi : une valeur mal formée ne ferme JAMAIS les accès de la maison (elle ne concerne qu'un e-mail) : liste vide (aucun envoi) ou défaut, et un signal que la routine annonce (alerte « reglages »).
  let malForme = false;
  for (const champ of LISTES_COURRIEL_TRESORERIE) {
    const v = brut[champ] ?? [];
    if (!Array.isArray(v) || v.some((e) => typeof e !== 'string' || !EMAIL.test(e.trim()))) { malForme = true; sortie[champ] = Object.freeze([]); } else sortie[champ] = Object.freeze(v.map((e) => e.trim().toLowerCase()));
  }
  const borne = (v, min, max) => Number.isInteger(v) && v >= min && v <= max;
  for (const [champ, min, max] of [['tresorerie_courriel_jour', 1, 7], ['tresorerie_courriel_heure', 0, 23]]) {
    if (brut[champ] === undefined || brut[champ] === null) continue;
    if (borne(brut[champ], min, max)) sortie[champ] = brut[champ]; else malForme = true;
  }
  if (malForme) sortie.tresorerie_courriel_mal_forme = true;
  for (const champ of TEXTES) {
    const v = brut[champ] ?? '';
    if (typeof v !== 'string') throw new ReglagesMaisonIndisponibles(`champ ${champ} mal formé (texte attendu)`);
    sortie[champ] = v.trim();
  }
  if (sortie.proprietaire_par_defaut && !EMAIL.test(sortie.proprietaire_par_defaut)) throw new ReglagesMaisonIndisponibles('champ proprietaire_par_defaut mal formé');
  if (sortie.proprietaire_par_defaut) sortie.proprietaire_par_defaut = sortie.proprietaire_par_defaut.toLowerCase();
  if (sortie.n8n_url) {
    let u;
    try { u = new URL(sortie.n8n_url); } catch { throw new ReglagesMaisonIndisponibles('champ n8n_url mal formé'); }
    if (u.protocol !== 'https:' || u.username || u.password || u.port || u.search || u.hash || (u.pathname !== '/' && u.pathname !== '')) throw new ReglagesMaisonIndisponibles('champ n8n_url mal formé (https://hôte attendu, sans chemin)');
    sortie.n8n_url = `https://${u.hostname}`;
  }
  if (sortie.projet_plateforme_lie && !PROJET.test(sortie.projet_plateforme_lie)) throw new ReglagesMaisonIndisponibles('champ projet_plateforme_lie mal formé');
  // Mal formé : ignoré, jamais un refus d'accès. Les bornes sont recontrôlées là où la valeur sert (base/lecture-limite.js, non copié sur la plateforme).
  if (Number.isInteger(brut.lectures_ia_par_jour) && brut.lectures_ia_par_jour >= 0) sortie.lectures_ia_par_jour = brut.lectures_ia_par_jour;
  if (typeof brut.suggestions_ia_plafond_eur === 'number' && brut.suggestions_ia_plafond_eur >= 0.1 && brut.suggestions_ia_plafond_eur <= 50) sortie.suggestions_ia_plafond_eur = brut.suggestions_ia_plafond_eur;
  // Mal formé : ignoré (la porte du rapport mensuel reste inerte), jamais un refus d'accès.
  if (typeof brut.comptage_robot_compte === 'string' && COMPTE_SERVICE.test(brut.comptage_robot_compte.trim())) sortie.comptage_robot_compte = brut.comptage_robot_compte.trim();
  return Object.freeze(sortie);
}

/** Lecture de la fiche par le SDK d'administration (projet courant). Rend les données, ou null si la fiche n'existe pas. */
export async function lireFicheFirestore() {
  if (!getApps().length) initializeApp();
  const instantane = await getFirestore().collection(COLLECTION_REGLAGES_MAISON).doc(DOCUMENT_MAISON).get();
  return instantane.exists ? instantane.data() : null;
}

const journalParDefaut = (e) => process.stdout.write(`${JSON.stringify({ severity: 'ERROR', message: `Réglages de la maison illisibles (reglages_maison/maison) : accès refusé. ${e.raison}` })}\n`);

/**
 * Lecteur de la fiche avec un cache court. `lireDocument` : async () => données | null. `journal({ raison })` : ligne du serveur en cas d'échec (jamais de valeur de la fiche).
 * Rend `lire()` : async, la fiche validée, ou lève ReglagesMaisonIndisponibles. Seul un succès est gardé en cache.
 */
export function creerLecteurReglagesMaison({ lireDocument = lireFicheFirestore, maintenant = Date.now, dureeMs = DUREE_CACHE_MS, journal = journalParDefaut } = {}) {
  let cache = null;
  return async function lire() {
    const t = maintenant();
    if (cache && cache.expire > t) return cache.valeur;
    try {
      const valeur = validerReglagesMaison(await lireDocument());
      cache = { valeur, expire: t + dureeMs };
      return valeur;
    } catch (e) {
      cache = null;
      const raison = e instanceof ReglagesMaisonIndisponibles ? e.message : 'lecture impossible';
      journal({ raison });
      throw e instanceof ReglagesMaisonIndisponibles ? e : new ReglagesMaisonIndisponibles(raison);
    }
  };
}

/** Le lecteur du processus (un par instance de fonction). */
let lecteurDuProcessus = creerLecteurReglagesMaison();
export const lireReglagesMaison = () => lecteurDuProcessus();

/**
 * RÉSERVÉ AUX ESSAIS (tests/) : remplace la source de la fiche par `lireDocument` (async () => données | null), sans Firestore. Aucun fichier du serveur ne l'appelle
 * (un test statique le verrouille) : en production, la fiche ne se lit que dans Firestore, avec le SDK d'administration. Sans argument : retour à Firestore.
 */
export function remplacerSourcePourEssais(lireDocument = lireFicheFirestore) {
  lecteurDuProcessus = creerLecteurReglagesMaison(lireDocument === lireFicheFirestore ? {} : { lireDocument, journal: () => {} });
}

/** Liste de comptes de la fiche, sous forme de fonction asynchrone (à passer en `comptes` aux fabriques des fonctions appelables). Fiche illisible : liste vide (refus). */
export const comptesDe = (champ, lire = lireReglagesMaison) => async () => {
  if (!LISTES_COMPTES.includes(champ)) throw new Error(`liste inconnue : ${champ}`);
  try { return (await lire())[champ]; } catch { return []; }
};

/** Les listes, prêtes à injecter. */
export const comptesAutorises = comptesDe('comptes_autorises');
export const comptesJeromeSeul = comptesDe('comptes_jerome_seul');
export const superAdmins = comptesDe('super_admins');
export const comptesOauthAutorises = comptesDe('comptes_oauth_autorises');
export const comptesTresorerie = comptesDe('comptes_tresorerie');
export const comptesPrevisionnel = comptesDe('comptes_previsionnel');

/**
 * Résout `comptes` (un tableau, pour les essais, ou une fonction asynchrone qui lit la fiche) en tableau. Une erreur = liste vide (refus).
 * Tous les contrôles d'accès du serveur passent par ici : un seul endroit où « fiche illisible = refus ».
 */
export async function listeDeComptes(comptes) {
  if (Array.isArray(comptes)) return comptes;
  if (typeof comptes !== 'function') return [];
  try {
    const l = await comptes();
    return Array.isArray(l) ? l : [];
  } catch {
    return [];
  }
}

/**
 * Comparaison d'un e-mail avec la liste, telle que chaque contrôle la faisait avant le chantier 0 (comportement inchangé, verrouillé par les tests de chaque fonction) :
 *  - 'exacte'     : l'e-mail tel que Google le donne (fonctions appelables de l'écran : devis, veille, saisie, réseaux sociaux, décisions, pilotage) ;
 *  - 'minuscules' : casse ignorée (connexion OAuth au MCP, Console, connexion à la base) ;
 *  - 'normalisee' : casse et espaces ignorés (super admins, « Jérôme seul », réglages du Pilotage par l'assistant).
 */
export const FORMES_EMAIL = Object.freeze({
  exacte: (e) => e,
  minuscules: (e) => e.toLowerCase(),
  normalisee: (e) => e.trim().toLowerCase(),
});

/** Vrai si `email` (e-mail VÉRIFIÉ de la connexion, jamais une saisie) est dans `comptes`, comparé selon `forme` (voir FORMES_EMAIL). */
export async function emailDans(comptes, email, forme = 'exacte') {
  const mettreEnForme = FORMES_EMAIL[forme];
  if (!mettreEnForme) throw new Error(`forme inconnue : ${forme}`);
  if (typeof email !== 'string' || !email.trim()) return false;
  return (await listeDeComptes(comptes)).includes(mettreEnForme(email));
}

/** Un texte de la fiche (adresse n8n, propriétaire par défaut, projet lié). Lève ReglagesMaisonIndisponibles si la fiche est illisible. */
export async function texteDe(champ, lire = lireReglagesMaison) {
  if (!TEXTES.includes(champ)) throw new Error(`champ inconnu : ${champ}`);
  return (await lire())[champ];
}

/**
 * « Jérôme seul » (Console, connexion à la base, clé ClickSend, réglages du Pilotage, vue administrateur des automatisations) : e-mail VÉRIFIÉ et dans comptes_jerome_seul.
 * Remplace côté serveur js/os/administrateur.js (le serveur ne lit plus aucune liste écrite dans le code). Fiche illisible = faux (refus).
 */
export async function estJeromeSeul(email, emailVerifie, comptes = comptesJeromeSeul) { // emailVerifie sans défaut : chaque appelant passe « email_verified === true »
  return emailVerifie === true && emailDans(comptes, email, 'normalisee');
}
