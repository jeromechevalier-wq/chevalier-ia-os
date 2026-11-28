// Tampon de version d'un bâtiment (28/11/2026, Console phase 2). Code commun : tourne chez Jérôme (functions/) ET dans l'immeuble des clients (copie functions-plateforme/serveur/).
// Appelé UNIQUEMENT par la fonction planifiée `tamponVersion` (toutes les heures) ; jamais au chargement du module (les tests et le déploiement chargent index.js).
// Fiche reglages_maison/version : { version, version_depuis, structure_code, modules, vu_le } (+ structure_base, écrit plus tard par le script de migration, JAMAIS par ce tampon).
// `modules` (Console, 28/11/2026) : { <id du module>: 'X.Y.Z' }, la version de chaque module déclaré dans le registre (copie functions/partage/registre.js) ; l'objet est
// REMPLACÉ en entier à chaque écriture (jamais fusionné clé par clé : un module retiré du registre disparaît de la fiche).
// Changement de version, de structure ou d'une version de module (comparaison champ à champ) : une transaction met la fiche à jour ET ajoute une ligne
// { version, de_version, structure_code, de_structure, modules, de_modules, le } dans reglages_maison/version/historique.
// Sinon : seulement vu_le. Aucune autre fiche touchée. Une erreur est avalée et notée en une ligne de journal (jamais d'e-mail ni de valeur).
// Ce fichier n'importe ni firebase-functions ni firebase-admin : la base et l'horodatage sont reçus.
import { readFileSync } from 'node:fs';
import { STRUCTURE_DONNEES } from './structure-donnees.js';
import { versionsDesModules } from '../../partage/registre.js';

export const COLLECTION_VERSION = 'reglages_maison';
export const DOCUMENT_VERSION = 'version';
export const SOUS_COLLECTION_HISTORIQUE = 'historique';

/**
 * La vraie version de l'appli : version.json, copié par scripts/preparer-fonctions.js dans functions/partage/ (et functions-plateforme/serveur/partage/).
 * Lue à l'appel (jamais au chargement) ; illisible : null (le tampon n'écrit rien).
 */
export function versionApplication(url = new URL('../../partage/version.json', import.meta.url)) {
  try {
    const v = JSON.parse(readFileSync(url, 'utf8'))?.version;
    return typeof v === 'string' && /^\d+\.\d+\.\d+$/.test(v) ? v : null;
  } catch {
    return null;
  }
}

export const NB_MODULES_MAX = 40;
const MOTIF_ID_MODULE = /^[a-z0-9]{1,40}$/;
const MOTIF_VERSION = /^\d+\.\d+\.\d+$/;

/**
 * Versions des modules gardées : objet { id: 'X.Y.Z' } d'au plus 40 entrées ; une entrée hors forme (identifiant ou version) est IGNORÉE, jamais une erreur.
 * Autre chose qu'un objet : objet vide.
 */
export function modulesValides(brut) {
  const r = {};
  if (!brut || typeof brut !== 'object' || Array.isArray(brut)) return r;
  for (const [id, v] of Object.entries(brut)) {
    if (Object.keys(r).length >= NB_MODULES_MAX) break;
    if (MOTIF_ID_MODULE.test(id) && typeof v === 'string' && v.length <= 20 && MOTIF_VERSION.test(v)) r[id] = v;
  }
  return r;
}

/** Les versions des modules du code qui tourne (registre copié), gardées par modulesValides ; registre illisible : null (le tampon ne touche alors pas `modules`). */
export function modulesDuCode() {
  try { return modulesValides(versionsDesModules()); } catch { return null; }
}

/** Mêmes versions de modules, champ à champ (jamais JSON.stringify : l'ordre des clés d'une fiche Firestore n'est pas garanti). */
export function memesModules(a, b) {
  if (!a || !b || typeof a !== 'object' || typeof b !== 'object' || Array.isArray(a) || Array.isArray(b)) return false;
  const ca = Object.keys(a); const cb = Object.keys(b);
  return ca.length === cb.length && ca.every((id) => Object.prototype.hasOwnProperty.call(b, id) && a[id] === b[id]);
}

/** Les changements entre deux versions de modules : [{ id, de, a }] (de null = module ajouté, a null = module retiré), modules de `apres` d'abord. */
export function changementsModules(avant, apres) {
  const de = modulesValides(avant); const a = modulesValides(apres);
  const ids = [...Object.keys(a), ...Object.keys(de).filter((id) => !Object.hasOwn(a, id))];
  return ids.filter((id) => de[id] !== a[id]).map((id) => ({ id, de: de[id] ?? null, a: a[id] ?? null }));
}

/** Une ligne de journal : seulement le statut (et le nom d'une erreur), jamais d'e-mail ni de valeur. */
export function ligneDeJournalTampon({ statut, nom }) {
  return JSON.stringify({ severity: statut === 'erreur' ? 'WARNING' : 'INFO', message: `tampon de version ${statut}`, ...(nom ? { nom } : {}) });
}
const journalParDefaut = (e) => process.stdout.write(`${ligneDeJournalTampon(e)}\n`);

/**
 * Tamponne la version du bâtiment. `db` : base Firestore (SDK d'administration) ; `horodatage` : () => horodatage serveur (FieldValue.serverTimestamp() en vrai).
 * Rend 'change' (fiche et historique écrits), 'vu' (seulement vu_le) ou 'erreur' (rien d'écrit, une ligne de journal). Ne lève jamais.
 */
export async function tamponnerVersion({ db, horodatage, version = versionApplication(), structure = STRUCTURE_DONNEES, modules = modulesDuCode(), journal = journalParDefaut }) {
  try {
    if (!version) throw new Error('version.json illisible');
    if (typeof horodatage !== 'function') throw new Error('horodatage manquant');
    // Une entrée hors forme est ignorée ; registre illisible (null) : `modules` n'est ni comparé ni écrit, la version de l'appli est quand même tamponnée.
    const mods = modules == null ? null : modulesValides(modules);
    const fiche = db.collection(COLLECTION_VERSION).doc(DOCUMENT_VERSION);
    const resultat = await db.runTransaction(async (tx) => {
      const instantane = await tx.get(fiche);
      const avant = instantane.exists ? (instantane.data() ?? {}) : null;
      if (avant && avant.version === version && avant.structure_code === structure && (mods === null || memesModules(avant.modules, mods))) {
        tx.update(fiche, { vu_le: horodatage() });
        return 'vu';
      }
      const nouvelleVersion = avant?.version !== version;
      // version_depuis ne bouge que si la version change. Fiche existante : update (structure_base, écrit par le script de migration, est gardé tel quel,
      // et `modules` est remplacé en entier) ; fiche absente : set (rien à garder).
      const donnees = { version, structure_code: structure, vu_le: horodatage(), ...(nouvelleVersion || !avant?.version_depuis ? { version_depuis: horodatage() } : {}), ...(mods ? { modules: mods } : {}) };
      if (avant) tx.update(fiche, donnees); else tx.set(fiche, donnees);
      const deModules = avant?.modules && typeof avant.modules === 'object' && !Array.isArray(avant.modules) ? modulesValides(avant.modules) : null;
      tx.set(fiche.collection(SOUS_COLLECTION_HISTORIQUE).doc(), {
        version, de_version: typeof avant?.version === 'string' ? avant.version : null,
        structure_code: structure, de_structure: Number.isInteger(avant?.structure_code) ? avant.structure_code : null,
        ...(mods ? { modules: mods, de_modules: deModules } : {}),
        le: horodatage(),
      });
      return 'change';
    });
    if (resultat === 'change') journal({ statut: 'change' });
    return resultat;
  } catch (e) {
    try { journal({ statut: 'erreur', nom: String(e?.name ?? 'Error').slice(0, 40) }); } catch { /* le journal ne fait jamais échouer le tampon */ }
    return 'erreur';
  }
}
