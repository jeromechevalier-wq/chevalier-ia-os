// Module « Visites » : le SEUL fichier qui parle au réseau. Tout passe par la fonction appelable `visitesBase` (le serveur contrôle à chaque appel le compte, le module,
// la réserve au titulaire et l'accès à la base). Seules les actions de ACTIONS_APPELEES partent. Les modules Firebase sont chargés à l'appel : la logique reste testable sans réseau.
export const ACTIONS_APPELEES = Object.freeze(['lister_visites', 'lire_visite', 'lire_photo', 'corriger_texte', 'marquer_relue', 'modifier_demande']);
export const PAGE_VISITES = 200; // le plafond du serveur

export async function appeler(demande) {
  if (!ACTIONS_APPELEES.includes(demande?.action)) throw new Error('Action refusée par l’écran.');
  const [{ getFunctions, httpsCallable }, { app }] = await Promise.all([import('https://www.gstatic.com/firebasejs/12.19.0/firebase-functions.js'), import('../../os/firebase.js')]);
  return (await httpsCallable(getFunctions(app, 'europe-west9'), 'visitesBase')(demande)).data;
}

/** TOUTES les visites d'une période (jours AAAA-MM-JJ, null = sans borne), lues page par page. `envoi` : remplaçable par les essais. */
export async function lireToutesLesVisites({ du = null, au = null } = {}, envoi = appeler) {
  const bornes = { ...(du ? { jour_debut: du } : {}), ...(au ? { jour_fin: au } : {}) };
  const visites = [];
  for (;;) {
    const r = await envoi({ action: 'lister_visites', ...bornes, limite: PAGE_VISITES, ...(visites.length ? { decalage: visites.length } : {}) });
    visites.push(...r.visites);
    if (!r.visites.length || visites.length >= r.total) return visites;
  }
}

export const donnees = Object.freeze({
  lister: (bornes) => lireToutesLesVisites(bornes),
  /** Y a-t-il au moins une visite, toutes périodes confondues ? */
  auMoinsUne: async () => (await appeler({ action: 'lister_visites', limite: 1 })).total > 0,
  visite: (visite_id) => appeler({ action: 'lire_visite', visite_id }),
  photo: (element_id) => appeler({ action: 'lire_photo', element_id }),
  corrigerTexte: (element_id, texte) => appeler({ action: 'corriger_texte', element_id, texte }),
  marquerRelue: (visite_id) => appeler({ action: 'marquer_relue', visite_id }),
  modifierAdresse: (demande_id, adresse) => appeler({ action: 'modifier_demande', demande_id, adresse }),
  modifierEtat: (demande_id, etat) => appeler({ action: 'modifier_demande', demande_id, etat }),
});

/** La phrase d'un refus : le serveur écrit les siennes (avec `details.code`) ; une panne ou un réseau coupé n'en a pas. */
export const messageRefus = (e) => (e?.details?.code && e.message ? e.message : 'La demande n’a pas abouti. Vérifie ta connexion et réessaie.');
