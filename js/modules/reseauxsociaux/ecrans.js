// ÉCRANS du module (étape 4B du temps de chargement, 05/12/2026) : tout ce qui dessine. Ce fichier est chargé à la demande par index.js (léger), au premier affichage
// d'un écran du module ou de ses réglages (js/os/ecrans-differes.js). La suite de cet en-tête décrit le module.
// Module Réseaux sociaux (squelette, 11/11/2026) : suivre ses posts LinkedIn (lus dans Buffer, jamais copiés), la suite de ses échanges LinkedIn (activités du CRM)
// et préparer ses publications. Routes : reseauxsociaux/aujourdhui, posts, idees, inspirations, relations, import. Chez Jérôme, les tables sont à la racine de la base
// (reseauxsociaux_posts, _imports, _idees, _inspirations, _exemples) ; chez un client, sous clients/<client>/. Le module n'exige aucun autre module (il marche quand Affaires est éteint).
// Modèle : js/modules/veille/index.js. Mode d'emploi pour créer un module : docs/creer-un-module.md.
import { vider } from '../../os/ui.js';
import { naviguer } from '../../os/router.js';
import { reglagesExportReseauxSociaux } from './export.js';

// Chaque écran est chargé à la demande : { rendre, oublier } sont lus dans son fichier.
const VUES = {
  aujourdhui: () => import('./aujourdhui.js').then((m) => ({ rendre: m.rendreAujourdhui, oublier: m.oublierFiltresAujourdhui })),
  posts: () => import('./posts-ecran.js').then((m) => ({ rendre: m.rendrePosts, oublier: m.oublierFiltresPosts })),
  idees: () => import('./idees-ecran.js').then((m) => ({ rendre: m.rendreIdees, oublier: m.oublierFiltresIdees })),
  inspirations: () => import('./inspirations-ecran.js').then((m) => ({ rendre: m.rendreInspirations, oublier: m.oublierFiltresInspirations })),
  relations: () => import('./relations-ecran.js').then((m) => ({ rendre: m.rendreRelations, oublier: m.oublierFiltresRelations })),
  import: () => import('./import-ecran.js').then((m) => ({ rendre: m.rendreImport, oublier: m.oublierFiltresImport })),
};

// Feuille de style propre au module, ajoutée au premier affichage (index.html reste inchangé), puis celle de l'écran s'il en a une.
function ajouterFeuille(nom) {
  if (document.querySelector(`link[data-reseauxsociaux="${nom}"]`)) return;
  const l = document.createElement('link');
  l.rel = 'stylesheet';
  l.href = new URL(`../../../css/${nom}.css`, import.meta.url).href;
  l.dataset.reseauxsociaux = nom;
  document.head.append(l);
}

// « + Nouveau » (index.js) : les trois créations, sans ouvrir leur écran.
export async function creerIdee() { ajouterFeuille('reseauxsociaux'); await (await import('./idees-ecran.js')).creerIdeeDepuisLeMenu(); }
export async function creerSource() { ajouterFeuille('reseauxsociaux'); await (await import('./inspirations-ecran.js')).creerSourceDepuisLeMenu(); }
export async function creerRelation() { ajouterFeuille('reseauxsociaux'); await (await import('./relations-ecran.js')).ajouterRelation(); }

/** Réglages du module : une seule section, « Sauvegarde » (export des données). */
export function reglages(page) {
  reglagesExportReseauxSociaux(page);
}

let montee = null;
let ecranMonte = '';
let jeton = 0; // un écran chargé à la demande n'est monté que si c'est toujours celui qu'on veut

function quitter() {
  jeton++;
  montee?.quitter?.();
  montee = null;
  ecranMonte = '';
}

/** Remet à zéro les filtres mémorisés de chaque écran (déconnexion ou changement de compte). Appelée par la coque (main.js, espace.js). */
export async function oublierFiltres() {
  for (const charger of Object.values(VUES)) {
    try { (await charger()).oublier?.(); } catch (e) { console.warn(e); }
  }
}

export function afficher(conteneur, segs) {
  const ecran = segs[0];
  if (!Object.hasOwn(VUES, ecran)) {
    naviguer('reseauxsociaux/aujourdhui', { remplacer: true });
    return quitter;
  }
  if (montee && ecranMonte === ecran && conteneur.firstChild) return quitter;
  ajouterFeuille('reseauxsociaux');
  quitter();
  vider(conteneur);
  const monJeton = jeton;
  ecranMonte = ecran;
  VUES[ecran]().then((vue) => {
    if (monJeton !== jeton) return; // l'utilisateur est déjà ailleurs
    montee = { quitter: vue.rendre(conteneur) };
    conteneur.scrollTop = 0;
  }).catch((e) => {
    console.warn(e);
    if (monJeton === jeton) ecranMonte = '';
  });
  return quitter;
}

/** Arrêt du module (index.js, `arreter`) : l'écran monté. */
export function arreterEcrans() { quitter(); }
