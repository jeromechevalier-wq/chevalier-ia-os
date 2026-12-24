// Rapport des achats par catégorie (195) : l'UNIQUE lecture, dans la base de l'espace (fonction en lecture seule rapport_categories_achat). Aucune écriture, aucun calcul.
import { clientBase, connexionPrete } from '../../os/acces-base.js';
import { FONCTION_RAPPORT, bornesLecture } from './rapport-logique.js';

/** Les rangées des mois du rapport, ou une erreur. `e.pasInstalle` : la base n'a pas la fonction (porte : « fonction_inconnue »). */
export async function lireRapport(mois) {
  await connexionPrete();
  try {
    return await clientBase().appeler(FONCTION_RAPPORT, bornesLecture(mois));
  } catch (e) {
    if (e?.statut === 404 && (e.codeServeur === 'fonction_inconnue' || e.codeServeur === 'PGRST202')) e.pasInstalle = true;
    throw e;
  }
}
