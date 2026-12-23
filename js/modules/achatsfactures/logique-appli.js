// Logique pure des Achats « Factures » : ce qui reste de « l'application Factures » (27/11/2026), retirée le 23/12/2026 (pile « Valider à la suite », tableau de bord, réglages, volet ;
// anciens fichiers gardés hors de l'appli : outils/a-retirer/). Restent : la création et la modification d'un chantier (donnees-appli.js, fenetres.js, donnees-examiner.js), les tables du mode
// d'emploi et la logique de la fiche fournisseur, redonnée. Aucun import de la coque, aucun réseau, aucun écran. Testée par tests/achatsfactures-appli.test.js.
import { CHAMPS_SOUS_CADENAS } from '../achatscommun/cles-metier.js';
// A53 (29/11/2026) : la logique de la fiche fournisseur (et du mode d'emploi de ses champs) vit dans achatscommun, pour que l'écran Fournisseurs ouvre la même fiche.
// Elle est DÉPLACÉE, pas réécrite, et redonnée ici à l'identique : les mêmes objets.
import {
  initiales, masquerIban, jourParis, ibansDuFournisseur, adresseLueDeLAgence, fournisseursDuVolet,
  LIMITES_FICHES, nomRange, verifierFournisseurFiche, champsFournisseurModifies, verifierAgence,
  champsAgenceModifies, corpsAjoutAgence, preparerModeEmploi, lignesSelonModeEmploi, saisieSelonModeEmploi,
} from '../achatscommun/fiche-fournisseur-logique.js';

export {
  initiales, masquerIban, jourParis, ibansDuFournisseur, adresseLueDeLAgence, fournisseursDuVolet,
  LIMITES_FICHES, nomRange, verifierFournisseurFiche, champsFournisseurModifies, verifierAgence,
  champsAgenceModifies, corpsAjoutAgence, preparerModeEmploi, lignesSelonModeEmploi, saisieSelonModeEmploi,
};

/** Les champs sous cadenas (A17), figés dans l'écran : la constante commune des Achats, redonnée ici. */
export { CHAMPS_SOUS_CADENAS };

export const LIMITES_CHANTIER = Object.freeze({ nom: 200, code: 40, client: 200, adresse: 300 });

// ------------------------------------------------------------------ chantier
/** `champs` de l'action `modifier_chantier` : SEULEMENT ce qui a changé ; un texte vidé = null (le nom ne se vide pas) ; jamais le code (A40 : il ne change jamais). Objet vide = rien à envoyer. */
export function champsChantierModifies(origine, c) {
  const r = {};
  const avant = (k) => String(origine[k] ?? '').trim();
  if (c.nom.trim() !== avant('nom')) r.nom = c.nom.trim();
  if (c.client.trim() !== avant('client')) r.client = c.client.trim() || null;
  if (c.adresse.trim() !== avant('adresse')) r.adresse = c.adresse.trim() || null;
  return r;
}

// ------------------------------------------------------------------ nouveau chantier (28/11/2026)
// Copie de achatschantiers/logique.js (`verifierChantier(c, true)` et `corpsCreationChantier`), à garder identique : un module Achats n'importe pas un autre module.
// Le formulaire n'a que nom, code (facultatif : vide = attribué par la base ; ensuite il ne change jamais, A40), client et adresse : le statut est toujours « en préparation » (comme le module Chantiers) ; le budget et les dates se règlent dans l'écran Chantiers.
// Verrou : tests/achatsfactures-appli.test.js compare ces deux fonctions à celles du module Chantiers sur les mêmes saisies.
export const STATUT_NOUVEAU_CHANTIER = 'en_preparation';

/** Contrôle de forme d'un nouveau chantier (le serveur refait les mêmes) : le code peut rester vide (la base l'attribue). Phrase française, ou null. */
export function verifierChantierCreation(c) {
  const nom = (c.nom ?? '').trim();
  if (!nom) return 'Le nom du chantier est obligatoire.';
  if (nom.length > LIMITES_CHANTIER.nom) return `Le nom est trop long (${LIMITES_CHANTIER.nom} caractères au maximum).`;
  if ((c.code ?? '').trim().length > LIMITES_CHANTIER.code) return `Le code est trop long (${LIMITES_CHANTIER.code} caractères au maximum).`;
  if ((c.client ?? '').trim().length > LIMITES_CHANTIER.client) return `Le client est trop long (${LIMITES_CHANTIER.client} caractères au maximum).`;
  if ((c.adresse ?? '').trim().length > LIMITES_CHANTIER.adresse) return `L’adresse est trop longue (${LIMITES_CHANTIER.adresse} caractères au maximum).`;
  return null;
}

/** Corps de `creer_chantier` : clés à plat (liste blanche du serveur), seulement les champs remplis, statut « en préparation ». Jamais d'identité. Code facultatif (vide = la base l'attribue ; ensuite il ne change jamais, A40). */
export function corpsCreationChantier(c) {
  const corps = { nom: (c.nom ?? '').trim(), statut: STATUT_NOUVEAU_CHANTIER };
  if ((c.code ?? '').trim()) corps.code = c.code.trim();
  if ((c.client ?? '').trim()) corps.client = c.client.trim();
  if ((c.adresse ?? '').trim()) corps.adresse = c.adresse.trim();
  return corps;
}

// ------------------------------------------------------------------ Mode d'emploi de la base (PR 2b, 27/11/2026 ; migration 013, outils/base/REGLES.md règles 23 et 24)
// La base dit, pour chaque table, si la personne peut créer (« + ») et, pour chaque champ, s'il se modifie et la phrase du cadenas. LA BASE FAIT FOI : l'écran ne décide plus.
// Sans mode d'emploi (null : ancienne base, migrations pas appliquées, porte pas republiée), l'écran reste EXACTEMENT comme avant.
// Limite assumée : l'écran n'ouvre jamais un champ qu'il ne sait pas écrire (aucune action métier pour lui) ; le mode d'emploi peut fermer un champ, poser son cadenas, retirer un « + ».

/** Tables dont le mode d'emploi est lu par l'onglet d'un fournisseur (donnees-appli.js). */
export const OBJET_DU_VOLET = Object.freeze({ fournisseurs: 'fournisseurs', chantiers: 'chantiers', articles: 'articles_fournisseur' });
// A53 : `preparerModeEmploi`, `lignesSelonModeEmploi` et `saisieSelonModeEmploi` (la fiche fournisseur s'en sert) sont dans achatscommun/fiche-fournisseur-logique.js, redonnés plus haut.
