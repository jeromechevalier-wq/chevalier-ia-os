// Module témoin : la « Sauvegarde » des Réglages (règle : chaque module exporte ses données). LOGIQUE PURE : la lecture est donnée (donnees.js).
// Lecture `temoin_exporter`, mêmes droits que la liste : la porte contrôle le compte, l'espace et le module à chaque appel. Le fichier ne contient pas ce qui a été retiré.

export const NOM_FICHIER = 'fiches-temoin.json';

/** Toutes les fiches témoin. Une lecture en échec fait échouer l'ensemble : jamais un fichier incomplet. */
export async function rassemblerFiches(donnees, maintenant = new Date()) {
  const fiches = await donnees.exporter();
  return { exporte_le: maintenant.toISOString(), fiches: fiches.map(({ id, nom, jour, montant, etat }) => ({ id, nom, jour, montant, etat })) };
}
