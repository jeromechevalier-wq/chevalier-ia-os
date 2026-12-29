// Les maisons préparées pour la sauvegarde du client. Ses trois fonctions tournent avec le compte de service `sauvegarde-client` : dans un projet où ce compte n'existe
// pas, la publication des fonctions échouerait. Elles ne sont donc DÉCLARÉES (index.js) que dans un projet inscrit ici ; ailleurs, rien n'est publié ni exigé chez Google.
// Dépôt public : on n'écrit jamais le nom d'un projet, seulement son empreinte (SHA-256). La ligne à ajouter est donnée par scripts/maison/sauvegarde-client-preparer.js.
// La liste est versionnée pour que toutes les voies de publication disent la même chose : retirer une ligne SUPPRIME les trois fonctions à la publication suivante (« --force »).
import { createHash } from 'node:crypto';

export const MAISONS_PREPAREES = Object.freeze([
]);

export const empreinteMaison = (projet) => createHash('sha256').update(String(projet)).digest('hex');

/** Vrai seulement pour un projet inscrit. Projet inconnu (chargement hors Google) : faux. */
export const maisonPreparee = (projet = process.env.GCLOUD_PROJECT, liste = MAISONS_PREPAREES) => typeof projet === 'string' && projet !== '' && liste.includes(empreinteMaison(projet));
