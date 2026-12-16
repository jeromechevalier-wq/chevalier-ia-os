// Module Projets : tout ce qui DESSINE (étape 4B du temps de chargement, 05/12/2026). Chargé à l'ouverture d'un écran du module, de ses réglages ou du « + Projet » :
// index.js (léger) le fait venir par js/os/ecrans-differes.js.
// Routes : projets/projets[/id], projets/archives, projets/modeles[/id], projets/paiements.
import { vider, h, icone } from '../../os/ui.js';
import { naviguer } from '../../os/router.js';
import { rendreProjets, ouvrirCreationProjet } from './projets.js';
import { rendreFicheProjet } from './fiche-projet.js';
import { rendreModeles, rendreFicheModele } from './modeles.js';
import { rendrePaiements } from './paiements.js';
import { reglagesExportProjets } from './export.js';

const VUES = {
  projets: (conteneur, id) => (id ? rendreFicheProjet(conteneur, id) : rendreProjets(conteneur)),
  archives: (conteneur) => rendreProjets(conteneur, { archives: true }),
  modeles: (conteneur, id) => (id ? rendreFicheModele(conteneur, id) : rendreModeles(conteneur)),
  paiements: (conteneur) => rendrePaiements(conteneur), // toutes les factures de tous les projets (16/12/2026)
};

/**
 * Réglages du module : « Modèles de projets » (le menu n'a plus d'entrée « Modèles »). Les modèles d'affaires sont dans les réglages du CRM,
 * juste au-dessus : les deux familles se règlent au même endroit.
 */
export function reglages(page) {
  const corps = h('div', {});
  const section = h('section', { class: 'carte-section', id: 'reglages-modeles-projets' }, h('h2', {}, icone('copy', { taille: 18 }), 'Modèles de projets'), corps);
  page.append(section);
  const arret = rendreModeles(corps, { page: false });
  reglagesExportProjets(page); // puis « Sauvegarde », tout en bas
  return arret;
}

let montee = null; // { cle, quitter }

// Ce que index.js appelle une fois ce fichier arrivé : l'entrée du « + ».
export { ouvrirCreationProjet };

/** Arrêt du module (index.js, `arreter`) : l'écran monté. */
export function arreterEcrans() { quitter(); }

function quitter() {
  const avait = montee;
  montee?.quitter?.();
  montee = null;
  if (avait) document.querySelector('.menu-pop')?.remove(); // seulement en quittant un écran monté : au premier montage (fichier arrivé après coup), un menu que l'utilisateur vient d'ouvrir reste ouvert
}

export function afficher(conteneur, segs) {
  const [vue, id] = segs;
  if (!VUES[vue]) {
    naviguer('projets/projets', { remplacer: true });
    return quitter;
  }
  const cle = `${vue}/${id || ''}`;
  if (montee?.cle === cle && conteneur.firstChild) return quitter;
  quitter();
  vider(conteneur);
  const arret = VUES[vue](conteneur, id);
  montee = { cle, quitter: typeof arret === 'function' ? arret : null };
  conteneur.scrollTop = 0;
  window.scrollTo?.(0, 0);
  return quitter;
}
