// Fonctions appelables `consoleEtat` et `consoleVersions` (depuis la Console) : RÉSERVÉES à Jérôme (exception écrite du 16/11/2026, CLAUDE.md et docs/console.md).
// L'identité est contrôlée à chaque appel, côté serveur : un compte Google vérifié ET dans comptes_jerome_seul (fiche reglages_maison/maison, lue par le serveur seul). Cacher le menu ne suffit pas.
// Jamais le compte du bot, jamais un client, un éditeur, un lecteur ou un assistant : ils reçoivent tous « permission-denied ».
// `consoleEtat` ne lit aucune base ni aucun secret : elle répond seulement { version, serveur, plateforme }.
// `consoleVersions` (28/11/2026, phase 2) lit la fiche reglages_maison/version de chaque bâtiment (console/versions.js), le même contrôle d'identité d'abord.
// `consoleBatiments` (28/11/2026, phase 2, PR 2) lit le registre privé, les appartements de l'immeuble et les relevés (console/batiments.js), le même contrôle d'abord.
// `consoleConformite` (28/11/2026) lit le tableau de conformité déposé par le robot mensuel (console/conformite.js), le même contrôle d'abord.
// Verrou de la Console (28/11/2026, docs/console.md section 15) : AVANT l'identité, le réglage `console_active` de la fiche de la maison doit valoir strictement true ;
// sinon toutes les fonctions répondent « introuvable » (not-found), sans rien lire d'autre. Même lecture et même cache que l'identité. Lecture en échec = fermé.
// Les messages d'erreur sont écrits pour être affichés tels quels ; jamais de détail technique ni de valeur de secret dans une réponse.
import { HttpsError } from 'firebase-functions/v2/https';
import { comptesJeromeSeul, consoleActive, emailDans } from '../securite/reglages-maison.js';
import { projetCourant } from '../securite/maison.js';

/** Jérôme seul : la liste comptes_jerome_seul de la fiche de la maison (jamais le bot). Un tableau peut être passé pour les essais. */
export const COMPTES_CONSOLE = comptesJeromeSeul;

/** Vrai seulement si `verrou()` rend strictement true ; un verrou qui lève = fermé. */
async function verrouOuvert(verrou) {
  try { return (await verrou()) === true; } catch { return false; }
}

/**
 * Le contrôle commun à toutes les fonctions de la Console : lève « unauthenticated », « not-found » (verrou fermé) ou « permission-denied », sinon ne rend rien.
 * Ordre : (1) pas de jeton : « Connexion nécessaire. », sans aucune lecture ; (2) verrou `console_active` fermé : « Introuvable. », même réponse pour tous ;
 * (3) identité (e-mail vérifié et dans comptes_jerome_seul).
 */
export async function verifierAccesConsole(requete, { comptes = COMPTES_CONSOLE, verrou = consoleActive, journal = () => {}, action = 'etat' } = {}) {
  const jeton = requete?.auth?.token;
  if (!jeton) throw new HttpsError('unauthenticated', 'Connexion nécessaire.');
  if (!(await verrouOuvert(verrou))) {
    try { journal({ action, statut: 'inerte' }); } catch { /* le journal ne change jamais la réponse */ }
    throw new HttpsError('not-found', 'Introuvable.');
  }
  if (jeton.email_verified !== true || !(await emailDans(comptes, String(jeton.email ?? ''), 'minuscules'))) {
    journal({ action, statut: 'refus' });
    throw new HttpsError('permission-denied', 'Ce compte n\'a pas accès à la Console.');
  }
}

export function creerAppelConsole({ version, comptes = COMPTES_CONSOLE, verrou = consoleActive, journal = () => {} }) {
  return async function appel(requete) {
    await verifierAccesConsole(requete, { comptes, verrou, journal, action: 'etat' });
    journal({ action: 'etat', statut: 'ok' });
    return { version, serveur: 'ok', plateforme: projetCourant() };
  };
}

/**
 * `consoleVersions` : `lireVersions` = async () => { version_reference, batiments } (console/versions.js). Jamais de nom de projet dans la réponse.
 * Une lecture qui échoue est rendue « inconnu » par lireVersions ; une erreur inattendue ici devient un message lisible.
 */
export function creerAppelConsoleVersions({ lireVersions, comptes = COMPTES_CONSOLE, verrou = consoleActive, journal = () => {} }) {
  return async function appel(requete) {
    await verifierAccesConsole(requete, { comptes, verrou, journal, action: 'versions' });
    try {
      const r = await lireVersions();
      journal({ action: 'versions', statut: 'ok' });
      return r;
    } catch {
      journal({ action: 'versions', statut: 'erreur' });
      throw new HttpsError('internal', 'Les versions ne se lisent pas pour l\'instant.');
    }
  };
}

/**
 * `consoleBatiments` : `lireBatiments` = async () => { os, immeuble, maisons, releves, motifs } (console/batiments.js).
 * Une partie illisible est rendue vide avec un motif par lireBatiments ; une erreur inattendue ici devient un message lisible.
 */
export function creerAppelConsoleBatiments({ lireBatiments, comptes = COMPTES_CONSOLE, verrou = consoleActive, journal = () => {} }) {
  return async function appel(requete) {
    await verifierAccesConsole(requete, { comptes, verrou, journal, action: 'batiments' });
    try {
      const r = await lireBatiments();
      journal({ action: 'batiments', statut: 'ok' });
      return r;
    } catch {
      journal({ action: 'batiments', statut: 'erreur' });
      throw new HttpsError('internal', 'Les bâtiments ne se lisent pas pour l\'instant.');
    }
  };
}

/**
 * `consoleConformite` (28/11/2026) : `lireConformite` = async () => { passage, lignes, motifs } (console/conformite.js). Même contrôle d'identité d'abord.
 * Jamais de projet, d'adresse n8n ni de base dans la réponse (lireConformite ne les rend pas) ; une erreur inattendue devient un message lisible.
 */
export function creerAppelConsoleConformite({ lireConformite, comptes = COMPTES_CONSOLE, verrou = consoleActive, journal = () => {} }) {
  return async function appel(requete) {
    await verifierAccesConsole(requete, { comptes, verrou, journal, action: 'conformite' });
    try {
      const r = await lireConformite();
      journal({ action: 'conformite', statut: 'ok' });
      return r;
    } catch {
      journal({ action: 'conformite', statut: 'erreur' });
      throw new HttpsError('internal', 'Le tableau de conformité ne se lit pas pour l\'instant.');
    }
  };
}

/** Une ligne de journal du serveur : seulement l'action et le statut, jamais d'e-mail ni de valeur. */
export function ligneDeJournalConsole({ action, statut }) {
  return JSON.stringify({ severity: statut === 'ok' ? 'INFO' : 'WARNING', message: `console ${action} ${statut}` });
}
