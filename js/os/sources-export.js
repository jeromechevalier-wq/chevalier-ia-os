// Limite 6 du mode SQL (30/11/2026) : les sauvegardes JSON (« Exporter mes données » de Devis, menu du compte, « Espace complet ») lisent toutes leurs collections
// par `collectionsParNoms` (crm/donnees.js). Quand un module range une collection AILLEURS que dans Firestore (le catalogue de Devis dans la base SQL), il déclare ici
// une « source d'export » : `collectionsParNoms` lit Firestore, puis passe les documents lus à la fonction déclarée, qui rend les documents à mettre dans le fichier.
// La coque ne connaît aucun module (même logique que declarerLibellesJournal) ; fichier PUR (aucun accès à Firebase ni au DOM), testé sans navigateur.
// Règle : une source en échec fait échouer TOUT l'export (jamais de repli silencieux sur la copie Firestore, qui serait périmée).

const sources = new Map();

/**
 * Déclare la source d'export de `nomCollection` : `lire(docsFirestore, { avertir, partage })` rend (ou promet) la liste des documents du fichier ;
 * `avertir(message)` signale un fichier incomplet (l'export part quand même, le message est montré en rouge). Rend la fonction qui retire la déclaration.
 */
export function declarerSourceExport(nomCollection, lire) {
  if (typeof nomCollection !== 'string' || !nomCollection || typeof lire !== 'function') throw new Error('Source d’export mal déclarée');
  sources.set(nomCollection, lire);
  return () => { if (sources.get(nomCollection) === lire) sources.delete(nomCollection); };
}

/** Oublie toutes les sources déclarées (déconnexion, arrêt des modules). */
export function oublierSourcesExport() { sources.clear(); }

/** Vrai si l'une des collections nommées a une source déclarée (l'export peut alors être plus long : message « Préparation de la sauvegarde… »). */
export const aDesSourcesExport = (noms = null) => (noms ? noms.some((n) => sources.has(n)) : sources.size > 0);

/**
 * Documents à mettre dans le fichier pour `nom` : ceux de Firestore tels quels sans déclaration (mode Firebase : rien ne change),
 * sinon le résultat de la source (toute erreur remonte). `avertissements` (tableau) reçoit les messages des fichiers incomplets ;
 * `partage` (Map, une par export) permet à deux collections d'une même source de ne lire la base qu'UNE fois par fichier.
 */
export async function appliquerSourceExport(nom, docsFirestore, avertissements = [], partage = new Map()) {
  const lire = sources.get(nom);
  if (!lire) return docsFirestore;
  const docs = await lire(docsFirestore, { partage, avertir: (message) => { if (message && !avertissements.includes(message)) avertissements.push(message); } });
  if (!Array.isArray(docs)) throw new Error(`Source d’export invalide pour ${nom}`);
  return docs;
}

/** Une erreur dont le message peut être montré tel quel après « Export impossible » (message lisible, jamais un texte technique). */
export function erreurExportLisible(message) { return Object.assign(new Error(message), { exportLisible: true }); }

/** Message après un fichier téléchargé : { texte, type } (rouge si un fichier est incomplet). */
export const messageApresExport = (avertissements = []) => (avertissements.length
  ? { texte: avertissements.join(' '), type: 'erreur' }
  : { texte: 'Sauvegarde téléchargée', type: 'info' });

/** Message d'un export en échec (aucun fichier) : « Export impossible », suivi de la raison quand elle est lisible. */
export const messageEchecExport = (e) => (e?.exportLisible && typeof e.message === 'string' && e.message ? `Export impossible : ${e.message}` : 'Export impossible');
