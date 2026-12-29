// Le REGISTRE des usages de l'envoi d'un e-mail depuis l'écran (gabarit « fenêtre e-mail », § 6.2) : LISTE FERMÉE, au serveur. Un usage inconnu est refusé (`usage_refuse`).
// Ajouter un usage = un fichier à lui (courriel-usage-<nom>.js), une ligne ci-dessous, son mot dans la liste fermée de la base (`liste_courriels_usages`, une petite migration), et une PR relue.
// Le cœur (courriel-app.js) ne connaît aucun métier : il lit seulement ce que l'usage déclare.
//
// LA FORME D'UN USAGE (toutes les clés sont obligatoires ; `null` = « cet usage n'en a pas ») :
//   nom            : le mot de l'usage, celui de la demande et de la base (minuscules, chiffres, tirets bas).
//   peutEnvoyer    : async ({ qui, outils }) → true si ce compte peut envoyer. `qui` : l'e-mail vérifié, en minuscules. `outils` : ce que le câblage donne aux usages
//                    (aujourd'hui `estTitulaire(qui)` et `achatsFermes(qui)`). Jouée AVANT la base. Tout autre résultat que `true`, ou une panne : refus `usage_refuse`.
//   cible          : (cible de la demande) → le sujet RANGÉ DANS UN ORDRE STABLE (objet simple : identifiants triés, clés fixes), ou null si le sujet n'a pas la bonne forme
//                    (refus `usage_refuse`). Sans base. La base compare ce sujet tel quel pour la règle des 10 minutes : deux demandes du même sujet doivent rendre le même objet.
//   controler      : null, ou async (cx, { cible, pieces, qui }) → { pieces: [{ id, nom, chemin }] }. Jouée dans la TRANSACTION 1, juste après la réservation (une levée annule la réservation).
//                    Elle vérifie dans la base que le sujet est permis (de cet espace, cohérent) et que chaque pièce proposée (`pieces` : des identifiants uuid) est permise pour ce sujet.
//                    Elle rend, pour CHAQUE identifiant demandé et dans le même ordre, le nom de la pièce et le chemin de son fichier dans la réserve des factures (jamais un chemin venu de la demande).
//                    Refus : `throw new RefusUsage('piece_refusee')` ou `throw new RefusUsage('usage_refuse')`. Avec `controler: null`, toute pièce proposée est refusée.
//   piecesAjoutees : true si la personne peut ajouter des fichiers de son ordinateur ; sinon toute pièce ajoutée est refusée (`piece_refusee`).
//   geste          : null, ou async (cx, { cible, qui, envoiId, partiLe }) → la référence (uuid) rendue par le geste métier, ou null. Jouée dans la TRANSACTION 2, avec l'issue « parti » :
//                    si elle lève, la transaction est annulée et l'issue « parti, geste non joué » est écrite seule (transaction 3) ; l'écran reçoit `metier: 'refuse'`.
import { usageEssai } from './courriel-usage-essai.js';
import { usageHausseFournisseur } from './courriel-usage-hausse-fournisseur.js';

export const CODES_REFUS_USAGE = Object.freeze(['usage_refuse', 'piece_refusee']);

/** Le refus qu'un usage peut lever dans `controler` : un code fermé, rien d'autre. */
export class RefusUsage extends Error {
  constructor(code) { super(code); this.name = 'RefusUsage'; this.code = CODES_REFUS_USAGE.includes(code) ? code : 'usage_refuse'; }
}

const NOM_USAGE = /^[a-z][a-z0-9_]{1,39}$/;
const fonctionOuNull = (v) => v === null || typeof v === 'function';
/** Vrai si la déclaration a la forme attendue. Une déclaration mal formée n'est jamais servie. */
export const usageValide = (u) => u !== null && typeof u === 'object' && typeof u.nom === 'string' && NOM_USAGE.test(u.nom) && typeof u.peutEnvoyer === 'function'
  && typeof u.cible === 'function' && fonctionOuNull(u.controler) && typeof u.piecesAjoutees === 'boolean' && fonctionOuNull(u.geste);

/** Les usages servis : l'essai (E3) et le message d'une hausse de prix au fournisseur (E5). */
export const USAGES_COURRIEL = Object.freeze({ essai: usageEssai, hausse_fournisseur: usageHausseFournisseur });
