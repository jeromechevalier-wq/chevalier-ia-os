// Rapport des achats par catégorie : les DEUX lectures, dans la base de l'espace (fonctions en lecture seule rapport_categories_achat, 195, et rapport_categories_factures, 203,
// pour la liste ouverte par la ligne jaune). Aucune écriture, aucun calcul.
import { clientBase, connexionPrete } from '../../os/acces-base.js';
import { FONCTION_RAPPORT, FONCTION_LISTE, bornesLecture, parametresAChoisir } from './rapport-logique.js';

/** `e.pasInstalle` : la base n'a pas la fonction (porte : « fonction_inconnue »). */
function marquer(e) {
  if (e?.statut === 404 && (e.codeServeur === 'fonction_inconnue' || e.codeServeur === 'PGRST202')) e.pasInstalle = true;
  return e;
}

/** Les rangées des mois du rapport, ou une erreur. */
export async function lireRapport(mois) {
  await connexionPrete();
  try {
    return await clientBase().appeler(FONCTION_RAPPORT, bornesLecture(mois));
  } catch (e) {
    throw marquer(e);
  }
}

/** Les factures comptées dans « Catégorie à choisir » le mois donné, ou une erreur. */
export async function lireAChoisir(mois) {
  await connexionPrete();
  try {
    return await clientBase().appeler(FONCTION_LISTE, parametresAChoisir(mois));
  } catch (e) {
    throw marquer(e);
  }
}
