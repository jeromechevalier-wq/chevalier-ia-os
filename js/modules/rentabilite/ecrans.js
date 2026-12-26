// ÉCRANS du module « Rentabilité chantier » : ce fichier est chargé à la demande par index.js (js/os/ecrans-differes.js), au premier affichage.
// Écrans : rentabilite/liste (la liste des chantiers), rentabilite/heures (les heures de la semaine, mode autonome) et rentabilite/chantier/<identifiant> (la fiche d'un chantier). Toute autre adresse du module renvoie à la liste.
import { rendreFiche } from './fiche.js';
import { rendreListe } from './liste.js';
import { carteMode } from './reglages.js';
import { cartesTiers } from './reglages-tiers.js';
import { carteTaux } from './taux.js';
import { rendreHeures } from './heures.js';
import { annoncerHeures } from './visibilite-heures.js';
import { noterCompte } from '../achatscommun/compte-lecteur.js';
import { naviguer } from '../../os/router.js';
import { MODE_EMULATEURS } from '../../os/firebase.js';

// Feuille de style propre au module, ajoutée au premier affichage (index.html reste inchangé).
function ajouterFeuille() {
  if (document.querySelector('link[data-rentabilite]')) return;
  const l = document.createElement('link');
  l.rel = 'stylesheet';
  l.href = new URL('../../../css/rentabilite.css', import.meta.url).href;
  l.dataset.rentabilite = '1';
  document.head.append(l);
}

let montee = null;

function quitter() {
  montee?.();
  montee = null;
}

export function afficher(conteneur, segs, ctx = {}) {
  quitter();
  ajouterFeuille();
  noterCompte(ctx?.compte); // un compte lecteur ne voit ni « + Chantier » ni le bouton du vendu
  if (segs[0] === 'chantier' && segs.length === 2 && segs[1]) montee = rendreFiche(conteneur, { chantierId: segs[1], poste: MODE_EMULATEURS && window.__chantiersAncienne === true ? null : (ctx?.poste ?? null) });
  else if (segs[0] === 'liste' && segs.length === 1) montee = rendreListe(conteneur, { poste: MODE_EMULATEURS && window.__chantiersAncienne === true ? null : (ctx?.poste ?? null) });
  else if (segs[0] === 'heures' && segs.length === 1) montee = rendreHeures(conteneur);
  else {
    // Au tour suivant : le routeur finit d'abord d'afficher l'adresse demandée. Rien si la personne est partie entre-temps.
    let parti = false;
    queueMicrotask(() => { if (!parti) naviguer('rentabilite/liste', { remplacer: true }); });
    montee = () => { parti = true; };
  }
  conteneur.scrollTop = 0;
  return quitter;
}

/** La section du module dans la page Réglages (elle peut s'ouvrir sans qu'aucun écran du module n'ait été affiché : la feuille est ajoutée ici aussi). */
export function reglages(page, ctx = {}) {
  ajouterFeuille();
  let taux = null;
  const arretMode = carteMode(page, ctx, { surMode: (mode) => { taux?.surMode(mode); void annoncerHeures(mode); } });
  taux = carteTaux(page, ctx);
  const arretTiers = cartesTiers(page, ctx);
  return () => { arretMode(); taux.arreter(); arretTiers(); };
}

/** Arrêt du module (index.js, `arreter`) : l'écran monté. */
export function arreterEcrans() { quitter(); }
