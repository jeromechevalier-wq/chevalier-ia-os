// ÉCRANS du module témoin : chargés à la demande par index.js.
import { vider, toast } from '../../os/ui.js';
import { naviguer, requeteCourante } from '../../os/router.js';
import { estIdentifiant, messageRefus } from '../../os/formats-communs.js';
import { chargerFeuille } from '../../os/outils-ecran.js';
import { rendreListe } from './ecran-liste.js';
import { rendreFiche } from './fiche.js';
import { fenetreFicheTemoin } from './fenetre.js';
import { sectionsReglages } from './reglages.js';
import { accesManquant } from './donnees.js';

let montee = null; // { genre, arreter, page?, regler?, recharger?, requeteEcrite? }
// Pour que le retour à la liste la rende telle qu'elle a été quittée : ses réglages et sa hauteur.
let quittee = { requete: '', hauteur: 0 };

function chargerFeuilles() {
  chargerFeuille('achatsfactures-appli', { repere: 'temoin-fiche' }); // la fiche commune (classes af-… et ff-…)
  chargerFeuille('temoin');
}

function quitter() { montee?.arreter(); montee = null; }

export function afficher(conteneur, segs = [], ctx = {}) {
  chargerFeuilles();
  const [page = 'liste', id] = segs;
  if (page === 'liste') {
    if (id) { naviguer('temoin/liste', { remplacer: true }); return quitter; }
    const requete = requeteCourante();
    if (montee?.genre === 'liste' && conteneur.firstChild === montee.page) { montee.regler(requete); return quitter; }
    quitter();
    vider(conteneur);
    const hauteur = requete === quittee.requete ? quittee.hauteur : 0;
    const liste = rendreListe(conteneur, {
      requete,
      surOuvrir: () => { quittee = { requete: liste.requeteEcrite(), hauteur: conteneur.scrollTop || window.scrollY }; },
      surPret: () => { if (!hauteur) return; conteneur.scrollTop = hauteur; if (!conteneur.scrollTop) window.scrollTo(0, hauteur); },
    });
    montee = { genre: 'liste', ...liste };
    conteneur.scrollTop = 0;
    return quitter;
  }
  if (page === 'fiche' && id && estIdentifiant(id)) {
    quitter();
    vider(conteneur);
    const arret = rendreFiche(conteneur, { id, poste: ctx.poste ?? null });
    montee = { genre: 'fiche', arreter: arret };
    conteneur.scrollTop = 0;
    return quitter;
  }
  naviguer('temoin/liste', { remplacer: true });
  return quitter;
}

/** « + Nouveau › Fiche témoin » : la fenêtre d'ajout, depuis n'importe quel écran ; la liste affichée est relue. */
export async function creerFicheTemoin() {
  chargerFeuilles();
  try {
    const manque = await accesManquant();
    if (manque) { toast(manque, { type: 'erreur', duree: 8000 }); return; }
  } catch (e) { toast(messageRefus(e), { type: 'erreur', duree: 8000 }); return; }
  if (await fenetreFicheTemoin()) {
    toast('Fiche témoin ajoutée.');
    await montee?.recharger?.();
  }
}

export function reglages(page) {
  chargerFeuilles();
  sectionsReglages(page);
}

export function arreterEcrans() { quitter(); quittee = { requete: '', hauteur: 0 }; }
