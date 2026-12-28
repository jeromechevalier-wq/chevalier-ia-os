// Journal sûr : liste blanche de champs, valeurs courtes. Jamais le jeton, l'en-tête d'autorisation, les paramètres
// des outils, des contenus de fiches, des réponses ni des jetons Drive.
export const CHAMPS = ['client', 'jeton', 'acteur', 'profil', 'role', 'methodeMcp', 'outil', 'operationId', 'dureeMs', 'statut', 'code', 'froid', 'demarrageMs', 'dureeAuthMs', 'dureeOutilMs', 'lectures', 'reservesMalFormes'];
// Mesure (jamais de chaîne) : froid = booléen (présent seulement à la première requête d'une instance) ; les autres sont des entiers.
export const CHAMPS_MESURE = Object.freeze({ froid: 'boolean', demarrageMs: 'number', dureeAuthMs: 'number', dureeOutilMs: 'number', lectures: 'number', reservesMalFormes: 'number' });

export function journaliser(entree, sortie = (ligne) => process.stdout.write(`${ligne}\n`)) {
  const ligne = { severity: entree.statut >= 500 ? 'ERROR' : 'INFO', message: entree.adresse === 'assistant' ? 'assistant' : 'mcp' }; // l'adresse servie : « /assistant », sinon « /mcp »
  for (const c of CHAMPS) {
    const v = entree[c];
    if (v === undefined || v === null) continue;
    if (c in CHAMPS_MESURE && (typeof v !== CHAMPS_MESURE[c] || (typeof v === 'number' && !Number.isFinite(v)))) continue; // mesure : jamais une chaîne
    ligne[c] = typeof v === 'string' ? v.slice(0, 80) : v;
  }
  sortie(JSON.stringify(ligne));
}
