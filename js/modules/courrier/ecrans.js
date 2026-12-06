// ÉCRANS du module (étape 4B du temps de chargement, 05/12/2026) : tout ce qui dessine. Ce fichier est chargé à la demande par index.js (léger), au premier affichage
// d'un écran du module ou de ses réglages (js/os/ecrans-differes.js). La suite de cet en-tête décrit le module.
// Module « Courrier » (V1, PR 8, 03/12/2026) : la liste des pièces reçues par e-mail (courrier/liste) et l'écran de tri d'une pièce (courrier/tri/<identifiant>). Réservé à un seul compte
// (`seulJerome`, js/os/registre.js) et monté seulement si le champ `modules` de la maison le liste. Les données vivent dans la base de l'espace (pas dans Firebase) : `demarrer` n'écoute rien.
// Les réglages du module (règles du tri, e-mails sans pièce jointe, étiquettes en lecture seule ; PAS d'export, décision de Jérôme du 05/12/2026) sont la PR 9 : reglages.js, montés par `reglages(page)` ci-dessous.
import { naviguer } from '../../os/router.js';
import { MODULES_DECLARES } from '../../os/registre.js';
import { clientBase } from '../../os/acces-base.js';
import { modulesEcranBrut } from '../../os/comptes-maison.js';
import { rendreListe } from './ecran-liste.js';
import { rendreTri } from './ecran-tri.js';
import { reglagesCourrier } from './reglages.js';
import { creerDonnees } from './donnees.js';
import { ROUTE_LISTE } from './logique.js';

// Feuille de style propre au module, ajoutée au premier affichage (index.html reste inchangé). Le bandeau « boîte non lue » réutilise le cadre de css/achatsfournisseurs.css (même composant).
export function ajouterFeuille() {
  if (document.querySelector('link[data-courrier]')) return;
  for (const nom of ['achatsfournisseurs', 'courrier']) {
    const l = document.createElement('link');
    l.rel = 'stylesheet';
    l.href = new URL(`../../../css/${nom}.css`, import.meta.url).href;
    l.dataset.courrier = nom;
    document.head.append(l);
  }
}

let montee = null;

/** Les modules allumés dans la maison (champ `modules` de reglages_maison/ecran) : ils disent quelles étiquettes sont actives (lien étiquette → modules LU dans le registre). Courrier n'est monté que si ce champ existe. */
const modulesActifs = () => { const brut = modulesEcranBrut(); return Array.isArray(brut) ? brut.map(String) : null; };

function quitter() {
  montee?.();
  montee = null;
}

const carteEtiquettes = () => MODULES_DECLARES.find((m) => m.id === 'courrier')?.etiquettes ?? {};
const donneesCourrier = () => creerDonnees({ client: clientBase });

export function afficher(conteneur, segs) {
  const tri = segs[0] === 'tri' && !!segs[1];
  const liste = segs[0] === 'liste' && segs.length === 1;
  if (!tri && !liste) { naviguer(ROUTE_LISTE, { remplacer: true }); return quitter; }
  quitter();
  ajouterFeuille();
  montee = tri
    ? rendreTri(conteneur, decodeURIComponent(segs[1]), { donnees: donneesCourrier(), modulesActifs: modulesActifs(), carte: carteEtiquettes() })
    : rendreListe(conteneur, { donnees: donneesCourrier() });
  conteneur.scrollTop = 0;
  return quitter;
}

/** Les réglages du module dans la page Réglages > Courrier (trois sections ajoutées à `page`) ; rend leur arrêt. */
export function reglages(page) {
  ajouterFeuille();
  return reglagesCourrier(page, { donnees: donneesCourrier(), modulesActifs: modulesActifs(), carte: carteEtiquettes() });
}

/** Arrêt du module (index.js, `arreter`) : l'écran monté. */
export function arreterEcrans() { quitter(); }
