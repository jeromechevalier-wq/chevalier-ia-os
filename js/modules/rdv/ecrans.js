// ÉCRANS du module (étape 4B du temps de chargement, 05/12/2026) : tout ce qui dessine. Ce fichier est chargé à la demande par index.js (léger), au premier affichage
// d'un écran du module ou de ses réglages (js/os/ecrans-differes.js). La suite de cet en-tête décrit le module.
// Module Rendez-vous (14/11/2026) : proposer 1 à 3 créneaux de rendez-vous par SMS, lire les réponses, trouver le créneau commun ; seule la professionnelle confirme.
// Routes : rdv/liste (Kanban | Liste), rdv/archives, rdv/nouveau, rdv/liste/<id> (fiche). Chez Jérôme, les tables sont à la racine de la base (rdv_rendezvous, rdv_participants,
// rdv_messages, rdv_parametres) ; chez un client, sous clients/<client>/. Le module n'exige aucun autre module (les participants sont des fiches Personnes du socle).
// Modèle : js/modules/veille/index.js. Mode d'emploi pour créer un module : docs/creer-un-module.md.
import { vider } from '../../os/ui.js';
import { naviguer } from '../../os/router.js';
import { reglages as reglagesRdv } from './reglages.js';

const VUES = {
  liste: (id) => (id ? import('./fiche.js').then((m) => ({ rendre: (c) => m.rendreFiche(c, id) })) : import('./liste.js').then((m) => ({ rendre: (c) => m.rendreListeRdv(c) }))),
  archives: () => import('./liste.js').then((m) => ({ rendre: (c) => m.rendreListeRdv(c, { archives: true }) })),
  nouveau: () => import('./creation.js').then((m) => ({ rendre: m.rendreCreation })),
};

function ajouterFeuille() {
  if (document.querySelector('link[data-rdv]')) return;
  const l = document.createElement('link');
  l.rel = 'stylesheet';
  l.href = new URL('../../../css/rdv.css', import.meta.url).href;
  l.dataset.rdv = '1';
  document.head.append(l);
}

/** Réglages du module (page Réglages de la coque) : relances, rappel, plage, alertes, nom, rôles, modèles, sauvegarde. */
export function reglages(page) {
  ajouterFeuille();
  return reglagesRdv(page);
}

let montee = null;
let cleMontee = '';
let jeton = 0;

function quitter() {
  const avait = montee || cleMontee;
  jeton++;
  montee?.quitter?.();
  montee = null;
  cleMontee = '';
  if (avait) document.querySelector('.menu-pop')?.remove(); // seulement en quittant un écran monté : au premier montage (fichier arrivé après coup), un menu que l'utilisateur vient d'ouvrir reste ouvert
}

export function afficher(conteneur, segs) {
  const [vue, id] = segs;
  if (!Object.hasOwn(VUES, vue)) {
    naviguer('rdv/liste', { remplacer: true });
    return quitter;
  }
  const cle = `${vue}/${id || ''}`;
  if (montee && cleMontee === cle && conteneur.firstChild) return quitter;
  ajouterFeuille();
  quitter();
  vider(conteneur);
  const monJeton = jeton;
  cleMontee = cle;
  VUES[vue](id).then((m) => {
    if (monJeton !== jeton) return;
    const arret = m.rendre(conteneur);
    montee = { quitter: typeof arret === 'function' ? arret : null };
    conteneur.scrollTop = 0;
  }).catch((e) => {
    console.warn(e);
    if (monJeton === jeton) cleMontee = '';
  });
  return quitter;
}

/** Arrêt du module (index.js, `arreter`) : l'écran monté. */
export function arreterEcrans() { quitter(); }
