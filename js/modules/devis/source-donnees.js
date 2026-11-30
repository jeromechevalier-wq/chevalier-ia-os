// D'où le module Devis lit et écrit son CATALOGUE (articles, familles, composition des ouvrages). A50 (29/11/2026), puis « Devis, un seul module » PR 3 (30/11/2026).
//  - 'firestore' (par défaut, rien ne change) : les écouteurs de donnees.js, comme avant ;
//  - 'base' : l'adaptateur adaptateur-base.js, qui passe par la porte du serveur (fonction devisBase) et la base SQL de l'espace.
// Choisi par le RÉGLAGE DE L'ESPACE (la source des données du Devis, dans la fiche de la maison lue à la connexion par js/os/comptes-maison.js), jamais par le
// navigateur (aucun stockage local, aucune adresse, aucun bouton : décision de Jérôme du 30/11/2026). Fermé par défaut : même règle que le serveur (devisSurSql de
// js/os/maison-modules.js). Lu une fois, au démarrage du module (donnees.js). Les devis, le vocabulaire, les réglages et la sauvegarde restent dans Firestore.
// Logique PURE (aucun Firebase) : se teste seule.
import { devisSurSql } from '../../os/maison-modules.js';
import { modulesEcranBrut, sourceDevisEcranBrut } from '../../os/comptes-maison.js';

export const SOURCE_FIRESTORE = 'firestore';
export const SOURCE_BASE = 'base';

/**
 * 'base' si et seulement si devisSurSql({ modules, source }) ; tout le reste (champ absent, autre valeur, erreur) : 'firestore'. Ne lève jamais.
 * Sans argument : les valeurs lues à la connexion (fiche de la maison). Avec un objet (essais) : `valeurs.modules` et `valeurs.source` tels quels, même absents,
 * sans jamais lire la mémoire de la fiche.
 */
export function sourceCatalogue(valeurs) {
  try {
    const modules = valeurs === undefined ? modulesEcranBrut() : valeurs.modules;
    const source = valeurs === undefined ? sourceDevisEcranBrut() : valeurs.source;
    return devisSurSql({ modules, source }) ? SOURCE_BASE : SOURCE_FIRESTORE;
  } catch {
    return SOURCE_FIRESTORE;
  }
}
