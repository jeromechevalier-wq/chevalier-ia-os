// Module CRM : tout ce qui DESSINE (étape 4B du temps de chargement, 05/12/2026). Chargé à l'ouverture d'un écran du module, de ses réglages ou d'une action du « + » :
// index.js (léger) le fait venir par js/os/ecrans-differes.js.
// Routes : crm/accueil, crm/personnes[/id], crm/organisations[/id], crm/affaires[/id], crm/journal.
import { vider, h, icone } from '../../os/ui.js';
import { naviguer } from '../../os/router.js';
import { rendreReglagesObjectifs } from '../../os/objectifs.js';
import { rendreAccueil } from './accueil.js';
import { rendrePersonnes, ouvrirCreationPersonne } from './personnes.js';
import { rendreOrganisations, ouvrirCreationOrganisation } from './organisations.js';
import { rendreAffaires, ouvrirCreationAffaire } from './affaires.js';
import { rendreFichePersonne } from './fiche-personne.js';
import { rendreFicheOrganisation } from './fiche-organisation.js';
import { rendreFicheAffaire } from './fiche-affaire.js';
import { rendreReglagesCrm } from './reglages.js';
import { rendreJournal } from '../../os/journal.js';

const VUES = {
  accueil: (conteneur, _id, ctx) => rendreAccueil(conteneur, ctx),
  personnes: (conteneur, id) => (id ? rendreFichePersonne(conteneur, id) : rendrePersonnes(conteneur)),
  organisations: (conteneur, id) => (id ? rendreFicheOrganisation(conteneur, id) : rendreOrganisations(conteneur)),
  affaires: (conteneur, id) => (id ? rendreFicheAffaire(conteneur, id) : rendreAffaires(conteneur)),
  journal: (conteneur) => rendreJournal(conteneur), // l'écran vit dans la coque (js/os/journal.js) ; cette route reste servie ici : aucun signet ne casse
};

let montee = null; // { cle, quitter }

// Ce que index.js appelle une fois ce fichier arrivé : les entrées du « + ».
export { ouvrirCreationPersonne, ouvrirCreationOrganisation, ouvrirCreationAffaire };

/** Arrêt du module (index.js, `arreter`) : l'écran monté. */
export function arreterEcrans() { quitter(); }

function quitter() {
  const avait = montee;
  montee?.quitter?.();
  montee = null;
  if (avait) document.querySelector('.menu-pop')?.remove(); // seulement en quittant un écran monté : au premier montage (fichier arrivé après coup), un menu que l'utilisateur vient d'ouvrir reste ouvert
}

export function afficher(conteneur, segs, ctx) {
  const [vue, id] = segs;
  if (!VUES[vue]) {
    naviguer('crm/accueil', { remplacer: true });
    return quitter;
  }
  const cle = `${vue}/${id || ''}`;
  if (montee?.cle === cle && conteneur.firstChild) return quitter;
  quitter();
  vider(conteneur);
  const arret = VUES[vue](conteneur, id, ctx);
  montee = { cle, quitter: typeof arret === 'function' ? arret : null };
  conteneur.scrollTop = 0;
  window.scrollTo?.(0, 0);
  return quitter;
}

/**
 * Réglages du CRM (page Réglages > CRM, sections déclarées dans registre.js). Les objectifs du mois sont ceux de la racine (chez un client l'accueil n'en montre pas) :
 * la section n'est donc ajoutée que là. Rien n'est stocké ailleurs qu'avant.
 */
export function reglages(page, ctx = {}) {
  const arrets = [rendreReglagesCrm(page, ctx)];
  if (!ctx.chezClient) {
    const sectionObjectifs = h('section', { class: 'carte-section', id: 'reglages-objectifs' },
      h('h2', {}, icone('target', { taille: 18 }), 'Indicateurs'),
      h('p', { class: 'aide' }, 'Cibles, couleurs, ordre et affichage. Chaque indicateur calculé explique comment il est calculé ; tu peux en ajouter (chiffre d’affaires signé, facturé, encaissé, passages à une étape…) et créer des objectifs manuels.'));
    arrets.push(rendreReglagesObjectifs(sectionObjectifs));
    page.append(sectionObjectifs);
  }
  return () => arrets.forEach((f) => typeof f === 'function' && f());
}
