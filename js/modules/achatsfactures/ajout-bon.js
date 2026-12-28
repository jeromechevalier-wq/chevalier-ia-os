// « + Nouveau › Bon de livraison » (233) : la fenêtre de saisie commune (saisie-main.js) avec le gabarit du bon, puis le message de fin et son « Annuler » (le bon est supprimé, avec sa trace).
import { toast } from '../../os/ui.js';
import { clientBase, actionsBase, connexionPrete } from '../../os/acces-base.js';
import { estBaseSupabase } from '../achatscommun/base-supabase.js';
import { creerDonnees } from './donnees.js';
import { fenetreSaisieMain } from './saisie-main.js';
import { GABARIT_BON, MESSAGE_BON_ANNULE, MESSAGE_BON_PAS_ICI, messageBon } from './saisie-bon-logique.js';
import { DUREE_MESSAGE } from './logique.js';

let ecouteurs = [];
/** Un écran qui montre des bons s'abonne : un bon saisi (ou annulé) depuis le menu le fait relire. Rend la fonction pour se désabonner. */
export function surBonAjoute(f) {
  ecouteurs = [...ecouteurs, f];
  return () => { ecouteurs = ecouteurs.filter((x) => x !== f); };
}
const prevenir = () => { for (const f of ecouteurs) f(); };

let ouverte = false; // jamais deux fenêtres de saisie en même temps
/** Ouvre la saisie d'un bon de livraison, là où l'on est. */
export async function ouvrirAjoutBon() {
  if (ouverte) return;
  ouverte = true;
  try {
    try { await connexionPrete(); } catch { toast('Impossible de joindre la base de l’espace. Réessaie.', { type: 'erreur' }); return; }
    if (estBaseSupabase(clientBase())) { toast(MESSAGE_BON_PAS_ICI, { type: 'erreur' }); return; }
    const donnees = creerDonnees({ client: clientBase(), actions: actionsBase() });
    const r = await fenetreSaisieMain({ client: clientBase(), donnees, gabarit: GABARIT_BON });
    if (!r?.ok) return;
    const id = r.resultat.reponse?.bl_recu_id ?? null;
    const annuler = async () => {
      try { await donnees.annulerBonMain(id); toast(MESSAGE_BON_ANNULE); prevenir(); } catch (e) { toast(e instanceof Error && e.message ? e.message : 'Le bon n’a pas pu être supprimé. Réessaie.', { type: 'erreur' }); }
    };
    toast(messageBon(r.resultat.reponse), { duree: DUREE_MESSAGE * 2, action: id ? { libelle: 'Annuler', surClic: annuler } : null });
    prevenir();
  } finally { ouverte = false; }
}
