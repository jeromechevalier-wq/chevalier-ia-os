// « + Nouveau » de la Comptabilité (25/12/2026) : les quatre créations de la Trésorerie, le même geste depuis le menu et depuis l'écran (bouton du milieu d'une liste vide).
import { toast } from '../../os/ui.js';
import { clientBase, verifierAcces } from '../../os/acces-base.js';
import { direAjout } from '../../os/apres-creation.js';
import { texteAcces } from '../achatscommun/etat.js';
import { creerDonnees } from './donnees.js';
import { ouvrirFenetreAjouter } from './fenetres.js';
import { ouvrirFicheRepetition, ouvrirFicheSociete } from './fenetres-societes.js';
import { ROUTE_TABLEAU } from './logique.js';
import { ajouterFeuille } from './feuille.js';

let ecouteurs = [];
/** L'écran affiché s'abonne : une création faite par ces gestes le relit. Rend la fonction pour se désabonner. */
export function surTresorerieAjoutee(f) {
  ecouteurs = [...ecouteurs, f];
  return () => { ecouteurs = ecouteurs.filter((x) => x !== f); };
}
const prevenir = () => { for (const f of ecouteurs) f(); };

let ouverte = false; // jamais deux fenêtres à la fois
/** La connexion d'abord (sinon la raison) ; `geste(donnees)` ouvre la fenêtre. */
async function avecBase(geste) {
  if (ouverte) return;
  ouverte = true;
  try {
    const acces = await verifierAcces().catch(() => ({ etat: 'illisible' }));
    if (acces.etat !== 'connecte') { toast(texteAcces(acces.etat), { type: 'erreur' }); return; }
    ajouterFeuille();
    await geste(creerDonnees({ client: clientBase }));
  } catch (e) {
    console.warn('Trésorerie : création impossible', e?.code ?? e?.message);
    toast('La lecture de la base n’a pas abouti. Réessaie.', { type: 'erreur' });
  } finally { ouverte = false; }
}

/** Décaissement (`sens` 'sortie') ou Encaissement ('entree'). */
export const ajouterMouvement = (sens) => avecBase((donnees) => ouvrirFenetreAjouter({ donnees, sens, surFait: (r) => {
  prevenir();
  // « Solde à venir » montre aussi ces lignes : pas de lien depuis là. `r` null = réponse perdue : la fenêtre reste ouverte et le dit.
  if (r && !String(location.hash).includes('tresorerie/prevision')) direAjout(sens === 'entree' ? 'Encaissement ajouté' : 'Décaissement ajouté', ROUTE_TABLEAU);
} }));

export const creerSociete = () => avecBase(async (donnees) => {
  const rep = await donnees.lireSocietes();
  await ouvrirFicheSociete({ donnees, liste: rep.societes, fournisseursLibres: rep.fournisseurs_libres ?? [], surFait: () => { prevenir(); direAjout('Société ajoutée', 'tresorerie/societes'); } });
});

export const creerDepenseRecurrente = () => avecBase(async (donnees) => {
  const rep = await donnees.lireRepetitions();
  await ouvrirFicheRepetition({ donnees, societes: rep.societes ?? [], surFait: () => { prevenir(); direAjout('Dépense récurrente ajoutée', 'tresorerie/repetitions'); } });
});
