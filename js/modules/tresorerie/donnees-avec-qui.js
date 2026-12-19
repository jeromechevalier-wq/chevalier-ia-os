// Module Trésorerie, D2b (19/12/2026) : le SEUL fichier du module qui appelle le base des fiches (fonction appelable de js/os/crmsql-appel.js ; le base des fiches des fiches : personnes et organisations, avec leurs étiquettes).
// Seules deux actions de lecture partent d'ici (liste fermée, verrou : tests/tresorerie-avec-qui-logique.test.js) : `choix_avec_qui` (la liste de la case « Bénéficiaire / Payeur » : fournisseurs des
// Achats, fiches, étiquettes) et `lire_fiche` (relire la fiche d'un doublon de nom pour « Utiliser celle-ci »). Une fiche ne se crée JAMAIS d'ici : « + Créer » se fait dans la même opération que le
// mouvement, par la porte d’ajout du serveur (tout ou rien, donnees.js). Le serveur contrôle le compte et la base.
import { appelerCrmsql } from '../../os/crmsql-appel.js';

/** Les seules actions que la Trésorerie envoie au base des fiches. */
export const ACTIONS_AVEC_QUI = Object.freeze(['choix_avec_qui', 'lire_fiche']);
/** Le texte tapé est borné comme au serveur (100 caractères). */
export const TEXTE_MAX = 100;

/** Un appel au base des fiches : seules les actions de ACTIONS_AVEC_QUI partent ; rend les données de la réponse. Une panne (HttpsError) remonte telle quelle. */
export async function appelerRepertoire(demande) {
  if (!ACTIONS_AVEC_QUI.includes(demande?.action)) throw new Error('Action refusée par l’écran.');
  return appelerCrmsql(demande);
}

/** `appeler` : injectable (les essais donnent un faux). */
export function creerDonneesAvecQui({ appeler = appelerRepertoire } = {}) {
  return {
    /** La liste de la case : sans texte, les premiers de chaque liste ; avec texte, ceux qui le contiennent (le serveur coupe à 30 par liste et dit `plus`). `type` : le code du type cherché (filtre « Je cherche un : »), ou rien = « Tous ». */
    choisir: (texte = '', type = null) => { const t = String(texte ?? '').trim().slice(0, TEXTE_MAX); return appeler({ action: 'choix_avec_qui', ...(t ? { texte: t } : {}), ...(typeof type === 'string' && type ? { etiquette_code: type } : {}) }); },
    /** Une fiche entière (nom, étiquettes, organisation…) : rend `{ fiche }`. */
    lireFiche: (genre, id) => appeler({ action: 'lire_fiche', genre, id }),
  };
}
