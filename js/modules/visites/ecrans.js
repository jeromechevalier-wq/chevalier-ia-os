// ÉCRANS du module « Visites » : chargés à la demande par index.js.
import { vider } from '../../os/ui.js';
import { naviguer, requeteCourante } from '../../os/router.js';
import { rendreListe } from './ecran-liste.js';
import { rendreVisite } from './ecran-visite.js';
import { sectionsReglages } from './reglages.js';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
let montee = null; // { genre, arreter, page?, regler?, requeteEcrite? }
// Pour que « Retour » rende la liste telle qu'elle a été quittée : ses réglages et sa hauteur (un clic ne déplace rien).
let quittee = { requete: '', hauteur: 0 };

function ajouterFeuille() {
  if (document.querySelector('link[data-visites]')) return;
  const l = document.createElement('link');
  l.rel = 'stylesheet';
  l.href = new URL('../../../css/visites.css', import.meta.url).href;
  l.dataset.visites = '1';
  document.head.append(l);
}

function quitter() { montee?.arreter(); montee = null; }

export function afficher(conteneur, segs = [], ctx = {}) {
  ajouterFeuille();
  const [page = 'liste', id] = segs;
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
  if (page === 'visite' && id && UUID.test(id)) {
    quitter();
    vider(conteneur);
    const arret = rendreVisite(conteneur, { id, poste: ctx.poste ?? null, retour: () => naviguer('visites/liste', { requete: quittee.requete }) });
    montee = { genre: 'visite', arreter: arret };
    conteneur.scrollTop = 0;
    return quitter;
  }
  naviguer('visites/liste', { remplacer: true });
  return quitter;
}

export function reglages(page) {
  ajouterFeuille();
  sectionsReglages(page);
}

export function arreterEcrans() { quitter(); quittee = { requete: '', hauteur: 0 }; }
