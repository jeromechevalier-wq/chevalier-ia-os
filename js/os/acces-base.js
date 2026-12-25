// Branchement de la couche d'accès à la base (24/11/2026, modules Achats, PR 4) : le SEUL endroit qui relie les réglages (base-reglages*.js), le badge de connexion
// (Firebase Auth) et les deux fichiers qui parlent au réseau (js/os/supabase.js, js/os/actions-metier.js). Ce fichier n'ouvre lui-même aucune connexion réseau
// (verrou : tests/supabase-acces.test.js) et n'écrit aucune adresse : tout vient des réglages saisis dans Réglages > « Connexion à la base ».
//
// Mode émulateurs (tests) : aucun appel réseau réel. Un crochet de test `window.__accesBase` = { fetchImpl?, jeton?, claims? } peut fournir le faux réseau ET un badge simulé
// (mêmes mentions que le vrai : `role` = authenticated, `espace_base` = nom de l'espace). Hors émulateurs, le crochet est ignoré (comme le réglage des émulateurs de js/os/firebase.js).
//
// Qui l'importe : les écrans des modules Achats (état de l'accès, lectures et actions des PR suivantes) et, pour « Tester la connexion », base-reglages-ecran.js (`testerAvec`) seul.
import { auth, MODE_EMULATEURS } from './firebase.js';
import { chargerConnexion } from './base-reglages-donnees.js';
import { lireConnexion, evaluerAcces } from './base-reglages.js';
import { creerClient, pendantUneEcriture } from './supabase.js';
import { creerActions } from './actions-metier.js';

const crochet = () => {
  const c = MODE_EMULATEURS ? window.__accesBase : null;
  return c && typeof c === 'object' ? c : null;
};
const reseauSimule = () => {
  const f = crochet()?.fetchImpl;
  return typeof f === 'function' ? f : undefined;
};

/**
 * PERF1 · P2 (16/12/2026) : l'appel unique des compteurs du menu (action `compteurs_menu`, js/os/badges.js) est permis partout, SAUF en mode émulateurs où le faux réseau
 * d'un test doit l'accepter (`window.__accesBase.compteursMenu === true`) : les faux réseaux d'avant ne le connaissent pas et gardent ainsi les lectures module par module.
 */
export const compteursServeurPermis = () => !MODE_EMULATEURS || crochet()?.compteursMenu === true;
/**
 * PERF1 · P5 (16/12/2026) : l'appel unique de la page d'une facture (action `page_facture`, js/modules/achatsfactures/page-rapide.js) : même règle que les compteurs du menu.
 * En mode émulateurs, seulement si le faux réseau du test l'accepte (`window.__accesBase.pageFacture === true`) : les faux réseaux d'avant gardent les lectures d'avant.
 */
export const pageFacturePermis = () => !MODE_EMULATEURS || crochet()?.pageFacture === true;
/**
 * « Plus de validation » (PR B2, 23/12/2026) : la lecture de l'interrupteur de l'espace (action `comptage_interrupteur`, js/modules/achatscommun/sans-validation.js) : même règle.
 * En mode émulateurs, seulement si le faux réseau du test l'accepte (`window.__accesBase.interrupteurComptage === true`) ; les autres parcours sont ceux d'un espace éteint.
 */
export const interrupteurComptagePermis = () => !MODE_EMULATEURS || crochet()?.interrupteurComptage === true;
/**
 * Statut des contrôles, A2a (25/12/2026) : la demande de recalcul à l'ouverture de la liste des Factures (action `recalculer_controles`, js/modules/achatsfactures/recalcul-ouverture.js) :
 * même règle. En mode émulateurs, seulement si le faux réseau du test l'accepte (`window.__accesBase.recalculControles === true`) : les faux réseaux d'avant ne voient aucun appel nouveau.
 */
export const recalculControlesPermis = () => !MODE_EMULATEURS || crochet()?.recalculControles === true;

/** Badge de la session : { jeton, claims }. `forcer` = true demande un badge neuf au serveur de connexion (après avoir reçu l'accès). Lève une erreur lisible sans session. */
export async function obtenirBadge(forcer = false) {
  const c = crochet();
  if (c) return { jeton: String(c.jeton ?? 'jeton-simule'), claims: { ...(c.claims ?? {}) } };
  const u = auth.currentUser;
  if (!u) throw new Error('Ta session a expiré : reconnecte-toi.');
  const r = await u.getIdTokenResult(Boolean(forcer));
  return { jeton: r.token, claims: r.claims };
}

let chargement = null;
/** Charge les réglages de la connexion (une seule lecture par session ; relancée si elle a échoué). À attendre AVANT tout usage de `clientBase` ou `actionsBase`. */
export function connexionPrete() {
  if (!chargement) chargement = chargerConnexion().catch((e) => { chargement = null; throw e; });
  return chargement;
}

/** Client de la base (lire, appeler, lien de PDF, ticket) : construit à chaque appel, il relit donc toujours les réglages en mémoire. */
export function clientBase() {
  const client = creerClient({ lireConnexion, obtenirBadge, fetchImpl: reseauSimule(), modeEmulateurs: MODE_EMULATEURS });
  const ferme = { ...(interrupteurComptagePermis() ? {} : { interrupteurComptage: false }), ...(recalculControlesPermis() ? {} : { recalculControles: false }) };
  return Object.keys(ferme).length ? { ...client, ...ferme } : client;
}

/** Les gestes de actions-metier.js qui écrivent (ou font écrire n8n ou la porte). Verrou : tests/supabase-acces.test.js (P4.10). */
const GESTES_QUI_ECRIVENT = Object.freeze(['appelerWebhook', 'appelerActionMetier', 'validerFacture', 'demanderSuggestions', 'suggestionsParLaPorte', 'choisirNature', 'ajouterFacture', 'deposerFacture', 'joindrePdfFacture']);

/** Actions métier : webhooks (chaque appel prend un ticket neuf à usage unique, jamais le badge) ; les actions de la porte (PR A6) derrière une base Cloud SQL. */
export function actionsBase() {
  const client = clientBase();
  // PR A6 : les actions par la porte (client.action) quand la base n'est pas Supabase ; le reste par les webhooks, avec un ticket neuf.
  const actions = creerActions({ lireConnexion, demanderTicket: (usage) => client.demanderTicket(usage), action: (nom, corps) => client.action(nom, corps), fetchImpl: reseauSimule(), modeEmulateurs: MODE_EMULATEURS });
  // PERF1 · P4 : chaque geste qui écrit (webhook compris) compte comme une écriture pour la file des lectures de supabase.js : une lecture partie avant lui n'est
  // jamais réutilisée après. `suggestionsParLaPorteDisponible` (réponse immédiate) et `etatLecture` (une lecture) restent tels quels.
  const enveloppes = Object.fromEntries(GESTES_QUI_ECRIVENT.map((nom) => [nom, pendantUneEcriture(actions[nom])]));
  // PERF1 · P1 : demander l'ÉTAT d'une passe de suggestions est une lecture (aucune écriture annoncée, les instantanés des écrans restent).
  const suggestions = (etape, ...reste) => (etape === 'etat' ? actions.suggestionsParLaPorte(etape, ...reste) : enveloppes.suggestionsParLaPorte(etape, ...reste));
  return { ...actions, ...enveloppes, suggestionsParLaPorte: suggestions };
}

/**
 * Test de connexion sur les valeurs SAISIES dans le formulaire (pas celles déjà enregistrées) : un client temporaire dont la lecture des réglages rend ces valeurs.
 * Le badge de la session est envoyé à l'adresse saisie : l'écran demande confirmation quand un hôte déjà enregistré change. Lève une erreur lisible en cas d'échec.
 */
export async function testerAvec(connexion) {
  const client = creerClient({ lireConnexion: () => connexion, obtenirBadge, fetchImpl: reseauSimule(), modeEmulateurs: MODE_EMULATEURS });
  await client.tester();
  return { message: 'Ça marche : la base répond et ton accès est bon.' };
}

/** État de l'accès pour l'écran d'un module (`forcer` : bouton « Revérifier » seulement, demande un badge neuf) : 'connecte' | 'non-regle' | 'reconnexion' | 'illisible' (sans appel à la base). */
export function verifierAcces(forcer = false) {
  return evaluerAcces({ charger: connexionPrete, obtenirBadge, forcer });
}
