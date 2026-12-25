// Logique pure des Achats « Factures » : ce qui reste de « l'application Factures » (27/11/2026), retirée le 23/12/2026 (pile « Valider à la suite », tableau de bord, réglages, volet ;
// anciens fichiers gardés hors de l'appli : outils/a-retirer/). Restent : la création et la modification d'un chantier (donnees-appli.js, fenetres.js, donnees-examiner.js), les tables du mode
// d'emploi et la logique de la fiche fournisseur, redonnée. Aucun import de la coque, aucun réseau, aucun écran. Testée par tests/achatsfactures-appli.test.js.
import { CHAMPS_SOUS_CADENAS } from '../achatscommun/cles-metier.js';
import { LIMITES_CHANTIER, STATUT_NOUVEAU_CHANTIER, verifierChantierCreation, corpsCreationChantier } from '../achatscommun/nouveau-chantier.js';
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
// RC3 (25/12/2026) : le contrôle et le corps de `creer_chantier` sont DÉPLACÉS dans achatscommun/nouveau-chantier.js (la Rentabilité chantier s'en sert aussi) ; redonnés ici à l'identique.
export { LIMITES_CHANTIER, STATUT_NOUVEAU_CHANTIER, verifierChantierCreation, corpsCreationChantier };

// ------------------------------------------------------------------ Mode d'emploi de la base (PR 2b, 27/11/2026 ; migration 013, outils/base/REGLES.md règles 23 et 24)
// La base dit, pour chaque table, si la personne peut créer (« + ») et, pour chaque champ, s'il se modifie et la phrase du cadenas. LA BASE FAIT FOI : l'écran ne décide plus.
// Sans mode d'emploi (null : ancienne base, migrations pas appliquées, porte pas republiée), l'écran reste EXACTEMENT comme avant.
// Limite assumée : l'écran n'ouvre jamais un champ qu'il ne sait pas écrire (aucune action métier pour lui) ; le mode d'emploi peut fermer un champ, poser son cadenas, retirer un « + ».

/** Tables dont le mode d'emploi est lu par l'onglet d'un fournisseur (donnees-appli.js). */
export const OBJET_DU_VOLET = Object.freeze({ fournisseurs: 'fournisseurs', chantiers: 'chantiers', articles: 'articles_fournisseur' });
// A53 : `preparerModeEmploi`, `lignesSelonModeEmploi` et `saisieSelonModeEmploi` (la fiche fournisseur s'en sert) sont dans achatscommun/fiche-fournisseur-logique.js, redonnés plus haut.
