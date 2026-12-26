// Module « Visites » : le SEUL fichier qui parle au réseau. Tout passe par la fonction appelable `visitesBase` (le serveur contrôle à chaque appel le compte, le module,
// la réserve au titulaire et l'accès à la base). Seules les actions de ACTIONS_APPELEES (logique.js) partent.
import { getFunctions, httpsCallable } from 'https://www.gstatic.com/firebasejs/12.19.0/firebase-functions.js';
import { app } from '../../os/firebase.js';
import { ACTIONS_APPELEES, lireToutesLesVisites } from './logique.js';

export async function appeler(demande) {
  if (!ACTIONS_APPELEES.includes(demande?.action)) throw new Error('Action refusée par l’écran.');
  return (await httpsCallable(getFunctions(app, 'europe-west9'), 'visitesBase')(demande)).data;
}

export const donnees = Object.freeze({
  lister: (bornes) => lireToutesLesVisites(bornes, appeler),
  /** Y a-t-il au moins une visite, toutes périodes confondues ? */
  auMoinsUne: async () => (await appeler({ action: 'lister_visites', limite: 1 })).total > 0,
  visite: (visite_id) => appeler({ action: 'lire_visite', visite_id }),
  photo: (element_id) => appeler({ action: 'lire_photo', element_id }),
  corrigerTexte: (element_id, texte) => appeler({ action: 'corriger_texte', element_id, texte }),
  marquerRelue: (visite_id) => appeler({ action: 'marquer_relue', visite_id }),
  modifierAdresse: (demande_id, adresse) => appeler({ action: 'modifier_demande', demande_id, adresse }),
  modifierEtat: (demande_id, etat) => appeler({ action: 'modifier_demande', demande_id, etat }),
  retirerElement: (element_id) => appeler({ action: 'retirer_element', element_id }),
  clients: (texte) => appeler({ action: 'lister_clients', ...(texte ? { texte } : {}), limite: 20 }),
  demandes: (client_genre, client_id) => appeler({ action: 'lister_demandes', client_genre, client_id }),
  changerDemande: (d) => appeler({ action: 'changer_demande', ...d }),
});

/** La phrase d'un refus : le serveur écrit les siennes (avec `details.code`) ; une panne ou un réseau coupé n'en a pas. */
// Le SDK ajoute « [400] » (statut HTTP) à la fin du message du serveur : retiré.
export const messageRefus = (e) => (e?.details?.code && e.message ? e.message.replace(/\s*\[\d{3}\]$/, '') : 'La demande n’a pas abouti. Vérifie ta connexion et réessaie.');
