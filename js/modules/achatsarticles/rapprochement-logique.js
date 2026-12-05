// Le sous-onglet « Rapprochement » : la part PURE (sans écran, sans réseau), pour être testée sans navigateur.
import { grouperSuggestions } from './logique.js';

/** Le libellé de l'action du message après « Enregistrer » : « Suivant (2 restants) ». */
export const libelleSuivant = (n) => `Suivant (${n} restant${n > 1 ? 's' : ''})`;
/** Durée du message « Suivant » : assez longue pour avoir le temps de cliquer (le message d'un refus, lui, dure 8 s). */
export const DUREE_MESSAGE_SUIVANT_MS = 15000;

/**
 * Les groupes de suggestions de l'IA encore à valider (au moins 2 articles chacun), dans l'ordre de grouperSuggestions : c'est la MÊME lecture de l'état « suggéré » que le compteur du menu et le filtre
 * « Suggestions IA à valider » (selection.js, comptesFiltres : x.etat === 'suggere'), regroupée par article interne. Le menu compte des ARTICLES, « Suivant (N restants) » compte des GROUPES.
 */
export const groupesRestants = (liste) => grouperSuggestions(liste).groupes;
