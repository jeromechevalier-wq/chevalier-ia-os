// Module « Visites » : le SEUL fichier qui parle au réseau (le fichier du PDF est lu par la couche d'accès, js/os/supabase.js). Tout passe par la fonction appelable `visitesBase` (le serveur contrôle à chaque appel le compte, le module,
// la réserve au titulaire et l'accès à la base). Seules les actions de ACTIONS_APPELEES (logique.js) partent.
import { getFunctions, httpsCallable } from 'https://www.gstatic.com/firebasejs/12.19.0/firebase-functions.js';
import { app } from '../../os/firebase.js';
import { lireLienSigne } from '../../os/supabase.js';
import { ACTIONS_APPELEES, ACTIONS_SAISIE, lireToutesLesVisites } from './logique.js';

export async function appeler(demande) {
  if (!ACTIONS_APPELEES.includes(demande?.action) && !ACTIONS_SAISIE.includes(demande?.action)) throw new Error('Action refusée par l’écran.');
  return (await httpsCallable(getFunctions(app, 'europe-west9'), 'visitesBase', { timeout: 120_000 })(demande)).data; // une photo sur un réseau lent
}

/** Les adresses parties mais pas encore confirmées : le PDF les attend. */
const adressesEnCours = new Set();

export const donnees = Object.freeze({
  lister: (bornes) => lireToutesLesVisites(bornes, appeler),
  /** Les visites d'un client (par son nom), pour dire la date de la dernière de chaque demande (saisie). */
  listerDuClient: (texte) => appeler({ action: 'lister_visites', texte, limite: 200 }),
  /** Saisie : un élément du compte rendu (demande fabriquée par saisie-logique.js). */
  envoyer: (demande) => appeler(demande),
  /** Y a-t-il au moins une visite, toutes périodes confondues ? */
  auMoinsUne: async () => (await appeler({ action: 'lister_visites', limite: 1 })).total > 0,
  visite: (visite_id) => appeler({ action: 'lire_visite', visite_id }),
  photo: (element_id) => appeler({ action: 'lire_photo', element_id }),
  /** `texte_avant` : le serveur refuse si le texte a changé entre-temps. */
  corrigerTexte: (element_id, texte, texte_avant) => appeler({ action: 'corriger_texte', element_id, texte, texte_avant }),
  texteOrigine: (element_id) => appeler({ action: 'lire_texte_origine', element_id }),
  /** Le PDF : la fonction `visitesPdf` rend un lien signé court ; le fichier est lu tout de suite pour être enregistré sous SON nom. */
  async pdf(visite_id) {
    await Promise.all(adressesEnCours); // le PDF est fait de ce que la base a ; une adresse refusée l'arrête, avec la phrase du refus
    const r = (await httpsCallable(getFunctions(app, 'europe-west9'), 'visitesPdf', { timeout: 300_000 })({ visite_id })).data; // le serveur a 300 s ; 70 s par défaut ici
    return { nom: r.nom, fichier: await lireLienSigne(r.lien) };
  },
  marquerRelue: (visite_id) => appeler({ action: 'marquer_relue', visite_id }),
  modifierAdresse(demande_id, adresse) {
    const envoi = appeler({ action: 'modifier_demande', demande_id, adresse });
    adressesEnCours.add(envoi);
    const fini = () => { adressesEnCours.delete(envoi); };
    envoi.then(fini, fini);
    return envoi;
  },
  modifierEtat: (demande_id, etat) => appeler({ action: 'modifier_demande', demande_id, etat }),
  retirerElement: (element_id) => appeler({ action: 'retirer_element', element_id }),
  clients: (texte) => appeler({ action: 'lister_clients', ...(texte ? { texte } : {}), limite: 20 }),
  client: (client_id) => appeler({ action: 'lister_clients', client_id }),
  demandes: (client_genre, client_id) => appeler({ action: 'lister_demandes', client_genre, client_id }),
  changerDemande: (d) => appeler({ action: 'changer_demande', ...d }),
});

/** La phrase d'un refus : le serveur écrit les siennes (avec `details.code`) ; une panne ou un réseau coupé n'en a pas. */
// Le SDK ajoute « [400] » (statut HTTP) à la fin du message du serveur : retiré.
export { messageRefus } from '../../os/formats-communs.js';
