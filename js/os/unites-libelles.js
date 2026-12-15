// Les MOTS des unités, pour le socle et Devis 0.2 (chantier C2, 15/12/2026). La table est UNIQUE : elle vit dans js/modules/achatscommun/unite-achat.js, fichier pur
// déjà chargé au démarrage (le nombre de fichiers du démarrage ne grandit pas) ; ce fichier la réexporte pour que Devis 0.2 ne lise jamais un fichier d'un autre module
// directement (même usage que js/os/poids-euros.js). La LISTE des unités, elle, vient toujours de la base (liste_unites, liste_unites_vente).
import { libelleUniteAchat } from '../modules/achatscommun/unite-achat.js';

export { libelleUniteAchat, libelleUniteMenu } from '../modules/achatscommun/unite-achat.js';

/**
 * Devis 0.2.0 (codes de liste_unites_vente, tels que le serveur les rend) : seuls m2, m3 et boite changent de mot ; « u », « l »… restent écrits tels quels
 * (décision de la nuit du 28/11/2026, gardée). Les mots viennent de la même table.
 */
export const LIBELLES_UNITE_DEVIS = Object.freeze({ m2: libelleUniteAchat('m2'), m3: libelleUniteAchat('m3'), boite: libelleUniteAchat('boite') });
