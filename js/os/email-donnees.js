// Brique « e-mail » du socle : les deux appels à la porte (service d'écran `courriel_`). Aucun appel réseau n'est écrit ici : tout passe par la couche d'accès.
// La brique reçoit ces deux fonctions par son option `donnees` : un test (ou un écran de démonstration) peut donner les siennes, sans réseau.
import { clientBase } from './acces-base.js';

/** L'état de la boîte d'envoi de l'espace : { ok, branche, de, restant_aujourd_hui }. Une lecture : rien n'est écrit. */
export const etat = () => clientBase().action('courriel_etat', {});

/** Envoie l'e-mail (demande construite par `construireDemande` de email-logique.js). Un refus arrive en erreur, avec son code fermé dans `codeServeur`. */
export const envoyer = (demande) => clientBase().action('courriel_envoyer', demande);
