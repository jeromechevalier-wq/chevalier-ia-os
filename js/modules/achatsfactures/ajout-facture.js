// « Ajouter une facture » : la fenêtre d'envoi, la marque « test » et le message de fin. Un seul chemin pour le bouton « + Facture » de la liste et le « + Nouveau » du menu (23/12/2026).
import { toast } from '../../os/ui.js';
import { clientBase, actionsBase, connexionPrete } from '../../os/acces-base.js';
import { modeTestAllume } from '../../os/mode-test.js';
import { lireInterrupteur } from '../achatscommun/sans-validation.js';
import { creerDonnees } from './donnees.js';
import { fenetreAjout } from './fenetres.js';
import { messageAjout } from './ajout-messages.js';
import { DUREE_MESSAGE } from './logique.js';

let ecouteurs = [];
/** La liste affichée s'abonne : une facture ajoutée depuis le menu la relit aussi. Rend la fonction pour se désabonner. */
export function surFactureAjoutee(f) {
  ecouteurs = [...ecouteurs, f];
  return () => { ecouteurs = ecouteurs.filter((x) => x !== f); };
}

let ouverte = false; // jamais deux fenêtres d'envoi en même temps
/** Ouvre la fenêtre d'envoi d'un PDF, là où l'on est. Le message du serveur reste dans la fenêtre si l'envoi échoue. */
export async function ouvrirAjoutFacture() {
  if (ouverte) return;
  ouverte = true;
  try {
    try { await connexionPrete(); } catch { toast('Impossible de joindre la base de l’espace. Réessaie.', { type: 'erreur' }); return; }
    const donnees = () => creerDonnees({ client: clientBase(), actions: actionsBase() });
    const { allume } = await lireInterrupteur(clientBase());
    const r = await fenetreAjout({ actions: actionsBase(), lireFiche: (id) => donnees().lireFicheAjoutee(id), allume });
    if (!r?.ok) return;
    // A64 : mode test allumé + facture NOUVELLE (jamais une facture déjà connue) : elle est marquée « test » avant la relecture de la liste.
    let test = null;
    if (!r.resultat.dejaConnue && modeTestAllume() && r.resultat.factureId) {
      try { await donnees().marquerTest(r.resultat.factureId, true); test = true; } catch (e) { console.warn('Facture de test : marquage impossible', e?.code ?? e?.message); test = false; }
    }
    toast(messageAjout(r.resultat, { test, allume }), { duree: DUREE_MESSAGE });
    for (const f of ecouteurs) f();
  } finally { ouverte = false; }
}
