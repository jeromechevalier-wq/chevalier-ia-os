// Nommage d'un espace (décisions de Jérôme du 28/11/2026). Ce fichier n'importe RIEN : les scripts du Mac, le serveur du CRM et l'immeuble
// (copie de functions/src/securite/ par scripts/preparer-fonctions.js) l'importent tels quels.
//
// - Un NOUVEL espace : 3 à 16 caractères, minuscules et chiffres, première lettre obligatoire, sans tiret (MOTIF_ESPACE).
//   Seule exception écrite : « os » (2 caractères), réservé au CRM de Jérôme.
// - Un espace créé AVANT la règle garde son identifiant interne (aucun renommage, aucune migration) : il passe MOTIF_ID_ANCIEN.
// - Pour NOMMER (secrets, alertes, robots, clés de conformité, journaux), on prend toujours le nom sans tirets (l'identifiant sans « - » ni « _ »).
//   C'est la SEULE fonction de ce calcul dans tout le code (verrouillé par un test statique, tests/espaces-nommage.test.js, E9).
// Dépôt public : aucun identifiant réel ici.

export const MOTIF_ESPACE = /^[a-z][a-z0-9]{2,15}$/;
export const ESPACE_OS = 'os';
export const ESPACE_IMMEUBLE = 'immeuble';
/** Identifiants créés avant la règle (lecture de l'existant seulement) : même motif que les identifiants de clients de l'immeuble. */
export const MOTIF_ID_ANCIEN = /^[a-z0-9][a-z0-9_-]{0,39}$/;

/** Vrai si `id` est un identifiant permis pour un NOUVEL espace (MOTIF_ESPACE, ou exactement « os »). */
export function estNouvelIdValide(id) {
  return typeof id === 'string' && (id === ESPACE_OS || MOTIF_ESPACE.test(id));
}

/** Le nom sans tirets d'un espace (l'identifiant sans « - » ni « _ »), ou null si l'identifiant est invalide ou si le résultat fait moins de 2 caractères. */
export function nomSansTirets(id) {
  if (typeof id !== 'string') return null;
  if (!estNouvelIdValide(id) && !MOTIF_ID_ANCIEN.test(id)) return null;
  const nom = id.replace(/[-_]/g, '');
  return nom.length >= 2 ? nom : null;
}

/** Le nom à utiliser pour nommer une chose de l'espace ; en MAJUSCULES pour un nom de secret. null si l'identifiant est invalide. */
export function nomPourNommer(id, { majuscules = false } = {}) {
  const nom = nomSansTirets(id);
  if (!nom) return null;
  return majuscules ? nom.toUpperCase() : nom;
}

/** Nom de la clé d'API n8n d'un espace : <NOM>_N8N_API_KEY (même nom sur GitHub et dans le projet Google). null si l'identifiant est invalide. */
export function nomCleN8n(id) {
  const nom = nomPourNommer(id, { majuscules: true });
  return nom ? `${nom}_N8N_API_KEY` : null;
}
