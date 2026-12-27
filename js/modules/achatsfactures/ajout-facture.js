// « Ajouter des factures » : la fenêtre d'envoi, la marque « test » et le message de fin. Un seul chemin : « + Nouveau › Facture » (PR 1545).
import { toast } from '../../os/ui.js';
import { naviguer } from '../../os/router.js';
import { adresseFacture } from './onglets-liens.js';
import { clientBase, actionsBase, connexionPrete } from '../../os/acces-base.js';
import { modeTestAllume } from '../../os/mode-test.js';
import { lireInterrupteur } from '../achatscommun/sans-validation.js';
import { creerDonnees } from './donnees.js';
import { fenetreDepot } from './fenetre-depot.js';
import { messageAjouts } from './ajout-messages.js';
import { saisiePossible, fenetreSaisieMain } from './saisie-main.js';
import { messageSaisie } from './saisie-main-logique.js';
import { DUREE_MESSAGE, PHRASES_ATTENTE } from './logique.js';
import { estServeurTest } from '../../os/serveur.js';

let ecouteurs = [];
/** La liste affichée s'abonne : une facture ajoutée depuis le menu la relit aussi. Rend la fonction pour se désabonner. */
export function surFactureAjoutee(f) {
  ecouteurs = [...ecouteurs, f];
  return () => { ecouteurs = ecouteurs.filter((x) => x !== f); };
}

let ouverte = false; // jamais deux fenêtres d'ajout en même temps
/** La fenêtre « Je la saisis à la main » : même règle « test » que pour un PDF (A64), même relecture des listes. */
async function saisirALaMain(donnees) {
  const r = await fenetreSaisieMain({ client: clientBase(), donnees: donnees() });
  if (!r?.ok) return;
  const { reponse, chantier } = r.resultat;
  let test = null;
  if (modeTestAllume() && reponse?.facture_id) {
    try { await donnees().marquerTest(reponse.facture_id, true); test = true; } catch (e) { console.warn('Facture de test : marquage impossible', e?.code ?? e?.message); test = false; }
  }
  toast(messageSaisie(reponse, { chantier, test }), { duree: DUREE_MESSAGE });
  for (const f of ecouteurs) f();
  // La facture enregistrée s'ouvre : dans la liste (triée), on la croyait disparue.
  if (reponse?.facture_id) naviguer(adresseFacture(reponse.facture_id));
}

/** A64 : mode test allumé + facture NOUVELLE (jamais une facture déjà connue) : marquée « test » avant le fichier suivant. */
async function marquerSiTest(donnees, resultat) {
  if (resultat.dejaConnue || !modeTestAllume() || !resultat.factureId) return { test: null };
  try { await donnees().marquerTest(resultat.factureId, true); return { test: true }; } catch (e) { console.warn('Facture de test : marquage impossible', e?.code ?? e?.message); return { test: false }; }
}

/** Ouvre l'ajout de factures, là où l'on est : le cadre des fichiers, avec le lien vers la saisie à la main si la base sait la faire. */
export async function ouvrirAjoutFacture() {
  if (ouverte) return;
  ouverte = true;
  try {
    try { await connexionPrete(); } catch { toast('Impossible de joindre la base de l’espace. Réessaie.', { type: 'erreur' }); return; }
    const donnees = () => creerDonnees({ client: clientBase(), actions: actionsBase() });
    const saisie = await saisiePossible(clientBase());
    const { allume } = await lireInterrupteur(clientBase());
    const relire = () => { for (const f of ecouteurs) f(); };
    const r = await fenetreDepot({
      actions: actionsBase(), lireFiche: (id) => donnees().lireFicheAjoutee(id), allume, saisie,
      apresAjout: (resultat) => marquerSiTest(donnees, resultat), surSerieFinie: relire,
    });
    if (r?.main) await saisirALaMain(donnees);
    else if (r?.ok) toast(estServeurTest() ? `${messageAjouts(r.lignes, { allume })}. ${PHRASES_ATTENTE.site_de_test}` : messageAjouts(r.lignes, { allume }), { duree: DUREE_MESSAGE });
  } finally { ouverte = false; }
}
