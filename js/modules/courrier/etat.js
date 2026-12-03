// État de l'écran Courrier gardé d'une page à l'autre (liste → pièce → retour) : la loupe, la pastille et le tri choisis. Rien n'est écrit sur le disque ni dans la base ;
// il repart de zéro quand le module s'arrête (déconnexion, changement de compte). Le navigateur « N sur M » de l'écran de tri s'appuie sur ces mêmes choix (critère 8.9).
import { TRI_DEFAUT } from './logique.js';

const neuf = () => ({ recherche: '', pastille: 'a_valider', tri: { ...TRI_DEFAUT }, evenements: [] });
let etat = neuf();

export const lireEtat = () => etat;
export function reinitialiserEtat() { etat = neuf(); }
export function poserEtat(partie) { etat = { ...etat, ...partie }; }

/**
 * Ce que Courrier fait des événements du gabarit (ouverture, choix, validation) : RIEN de plus que les garder ici, en mémoire (type et étiquette seulement, jamais le corps de
 * l'e-mail). Le vrai journal des tris est celui du serveur (`courrier_tris` : qui, quand, quelle étiquette, proposition suivie ou corrigée) : l'écran ne le double pas (spec §5.2, écart 6).
 */
export function journaliserEvenement(evenement) {
  const e = { type: String(evenement?.type ?? ''), ...(evenement?.etiquette ? { etiquette: String(evenement.etiquette) } : {}) };
  etat.evenements.push(e);
  if (etat.evenements.length > 50) etat.evenements.shift();
}
