// Code partagé des modules Achats (AF5a, 20/12/2026) : le compte connecté est-il LECTEUR de l'espace ? La coque donne le compte à l'écran d'un module (`ctx.compte`, rôle
// « editeur » ou « lecteur » chez un client ; pas de rôle dans l'espace de son titulaire) ; l'écran le note ici en s'affichant, et les blocs qui cachent un bouton d'écriture
// le lisent. Ce fichier ne fait que MONTRER ou cacher. ATTENTION (relecture Fable de la PR 1285, 21/12/2026) : le serveur NE distingue PAS éditeur et lecteur d'un espace
// (ces rôles ne vivent que dans le navigateur, comme pour erreurs-connues.js et ecarts-lecture.js) : la porte refuse n8n et les robots, pas un lecteur. Limite d'avant
// (affecter_facture fait de même), notée dans .github/A-FAIRE.md.
import { estCompteTitulaire } from '../../os/comptes-maison.js';

let lecteur = false;
let titulaire = false;

/** À l'affichage d'un écran des Achats : note le rôle du compte (`compte` absent ou sans rôle : pas lecteur). */
export function noterCompte(compte) { lecteur = compte?.role === 'lecteur'; titulaire = estCompteTitulaire(compte?.email); }
/** Vrai si le compte connecté est lecteur de l'espace. */
export const compteLecteur = () => lecteur;
/** Vrai si le compte connecté peut régler l'étoile d'un texte lu (23/12/2026) : le titulaire seul, comme au serveur (`lien_ia_reserve`). Pour les autres, l'étoile se voit, sans bouton. */
export const compteRegleEtoile = () => titulaire && !lecteur;
