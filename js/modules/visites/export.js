// Module « Visites » : la « Sauvegarde » des Réglages (règle : chaque module exporte ses données). LOGIQUE PURE : les lectures sont données (donnees.js).
// Mêmes lectures, donc mêmes droits, que les écrans (`lister_visites` puis `lire_visite`) : le serveur contrôle le compte, le module et la réserve à chaque appel.
// Le fichier ne contient ni les images des photos, ni ce qui a été retiré, ni le texte d'origine d'un texte corrigé.

export const NOM_FICHIER = 'visites.json';

/** Toutes les visites (toutes périodes) avec leur compte rendu. Une lecture en échec fait échouer l'ensemble : jamais un fichier incomplet. */
export async function rassemblerVisites(donnees, maintenant = new Date()) {
  const liste = await donnees.lister({});
  // Une visite envoyée pendant la lecture décale les pages : une même visite peut revenir deux fois.
  const ids = [...new Set(liste.map((v) => v.visite_id))];
  const visites = [];
  for (const id of ids) {
    const { visite, elements } = await donnees.visite(id);
    visites.push({ ...visite, elements });
  }
  return { exporte_le: maintenant.toISOString(), visites };
}
