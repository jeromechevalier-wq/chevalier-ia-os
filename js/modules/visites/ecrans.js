// ÉCRANS du module « Visites » : chargés à la demande par index.js.
import { vider } from '../../os/ui.js';
import { naviguer, requeteCourante } from '../../os/router.js';
import { estIdentifiant } from '../../os/formats-communs.js';
import { chargerFeuille } from '../../os/outils-ecran.js';
import { rendreListe } from './ecran-liste.js';
import { rendreVisite } from './ecran-visite.js';
import { rendreSaisie } from './saisie.js';
import { sectionsReglages } from './reglages.js';

let montee = null; // { genre, arreter, page?, regler?, requeteEcrite? }
// Pour que « Retour » rende la liste telle qu'elle a été quittée : ses réglages et sa hauteur (un clic ne déplace rien).
let quittee = { requete: '', hauteur: 0 };

function quitter() { montee?.arreter(); montee = null; }

export function afficher(conteneur, segs = [], ctx = {}) {
  chargerFeuille('visites');
  const [page = 'liste', id] = segs;
  // Saisie sur téléphone et tablette : la page étroite reste en place d'un de ses écrans à l'autre (la largeur ne saute pas).
  if (page === 'saisie') {
    if (montee?.genre === 'saisie' && montee.regler(segs)) return quitter;
    quitter();
    vider(conteneur);
    const saisie = rendreSaisie(segs, { compte: ctx.compte });
    if (!saisie) { naviguer('visites/saisie', { remplacer: true }); return quitter; }
    montee = { genre: 'saisie', ...saisie };
    return quitter;
  }
  if (page === 'liste') {
    if (id) { naviguer('visites/liste', { remplacer: true }); return quitter; }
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
  if (page === 'visite' && id && estIdentifiant(id)) {
    quitter();
    vider(conteneur);
    const arret = rendreVisite(conteneur, { id, compte: ctx.compte, poste: ctx.poste ?? null, retour: () => naviguer('visites/liste', { requete: quittee.requete }) });
    montee = { genre: 'visite', arreter: arret };
    conteneur.scrollTop = 0;
    return quitter;
  }
  naviguer('visites/liste', { remplacer: true });
  return quitter;
}

export function reglages(page) {
  chargerFeuille('visites');
  sectionsReglages(page);
}

export function arreterEcrans() { quitter(); quittee = { requete: '', hauteur: 0 }; }
