// La VERSION DES RÈGLES de lecture des factures (brief B6b, migration 140) : une empreinte courte des fichiers du dossier `lecture-factures`, rangée dans chaque fiche d'enquête
// « relue par le code ». Elle dit, des mois plus tard, avec quelles règles une facture a été relue : deux fiches qui portent la même version ont été relues par le même code.
// Calculée UNE fois par démarrage du serveur (les fichiers ne changent pas pendant qu'il tourne) ; « inconnue » si les fichiers ne se lisent pas (jamais une erreur).
// Ces fichiers sont dans le paquet déployé : le dossier functions/ est envoyé tel quel (aucune liste de fichiers dans package.json).
import { createHash } from 'node:crypto';
import { readdir, readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const VERSION_INCONNUE = 'inconnue';
const DOSSIER = path.join(path.dirname(fileURLToPath(import.meta.url)), 'lecture-factures');

/**
 * Fonction PURE : une liste de { chemin, contenu } → les 12 premiers caractères (hexadécimal) du SHA-256 des fichiers triés par chemin.
 * Le chemin compte (un fichier renommé change la version) ; l'ordre donné ne compte pas.
 */
export function empreinteRegles(fichiers) {
  if (!Array.isArray(fichiers) || !fichiers.length) return VERSION_INCONNUE;
  const h = createHash('sha256');
  for (const f of [...fichiers].sort((a, b) => (a.chemin < b.chemin ? -1 : a.chemin > b.chemin ? 1 : 0))) {
    h.update(String(f.chemin));
    h.update('\0');
    h.update(Buffer.isBuffer(f.contenu) ? f.contenu : Buffer.from(String(f.contenu ?? '')));
    h.update('\0');
  }
  return h.digest('hex').slice(0, 12);
}

/** Les fichiers .js du dossier (sous-dossiers compris), chemins relatifs au dossier, séparés par « / ». */
export async function lireFichiersRegles(dossier = DOSSIER) {
  const sortie = [];
  const parcourir = async (rel) => {
    for (const e of await readdir(path.join(dossier, rel), { withFileTypes: true })) {
      const r = rel ? `${rel}/${e.name}` : e.name;
      if (e.isDirectory()) await parcourir(r);
      else if (e.isFile() && e.name.endsWith('.js')) sortie.push({ chemin: r, contenu: await readFile(path.join(dossier, r)) });
    }
  };
  await parcourir('');
  return sortie;
}

let promesse = null;
/** La version des règles, calculée une fois par démarrage ; « inconnue » si la lecture des fichiers échoue. */
export function versionRegles({ dossier } = {}) {
  if (dossier) return lireFichiersRegles(dossier).then(empreinteRegles, () => VERSION_INCONNUE);
  if (!promesse) promesse = lireFichiersRegles().then(empreinteRegles, () => VERSION_INCONNUE);
  return promesse;
}
