// Module « Courrier » (V1, PR 8, 03/12/2026) : la liste des pièces reçues par e-mail (courrier/liste) et l'écran de tri d'une pièce (courrier/tri/<identifiant>). Réservé à un seul compte
// (`seulJerome`, js/os/registre.js) et monté seulement si le champ `modules` de la maison le liste. Les données vivent dans la base de l'espace (pas dans Firebase) : `demarrer` n'écoute rien.
// Les réglages du module (règles du tri, étiquettes, export) sont la PR 9.
import { naviguer } from '../../os/router.js';
import { MODULES_DECLARES } from '../../os/registre.js';
import { clientBase, connexionPrete } from '../../os/acces-base.js';
import { modulesEcranBrut } from '../../os/comptes-maison.js';
import { rendreListe } from './ecran-liste.js';
import { rendreTri } from './ecran-tri.js';
import { creerDonnees } from './donnees.js';
import { reinitialiserEtat } from './etat.js';
import { CLE_COMPTEUR_COURRIER, ROUTE_LISTE } from './logique.js';

// Feuille de style propre au module, ajoutée au premier affichage (index.html reste inchangé). Le bandeau « boîte non lue » réutilise le cadre de css/achatsfournisseurs.css (même composant).
function ajouterFeuille() {
  if (document.querySelector('link[data-courrier]')) return;
  for (const nom of ['achatsfournisseurs', 'courrier']) {
    const l = document.createElement('link');
    l.rel = 'stylesheet';
    l.href = new URL(`../../../css/${nom}.css`, import.meta.url).href;
    l.dataset.courrier = nom;
    document.head.append(l);
  }
}

export const actionsRapides = []; // rien à créer depuis le menu : les pièces arrivent par e-mail

let montee = null;

/** Aucune donnée Firebase à écouter (la coque démarre ce module comme les autres, sans rien lui donner de plus). */
export function demarrer() {}

/** Les modules allumés dans la maison (champ `modules` de reglages_maison/ecran) : ils disent quelles étiquettes sont actives (lien étiquette → modules LU dans le registre). Courrier n'est monté que si ce champ existe. */
const modulesActifs = () => { const brut = modulesEcranBrut(); return Array.isArray(brut) ? brut.map(String) : null; };

function quitter() {
  montee?.();
  montee = null;
}

export function arreter() {
  quitter();
  reinitialiserEtat(); // la loupe, la pastille et le tri choisis sont oubliés avec la session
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

/** Le nombre jaune du menu : les PIÈCES à valider (une pièce rangée en échec y reste), ou null si la clé n'est pas la sienne. Une erreur de lecture est levée (la coque n'affiche rien). */
export async function lireCompteurMenu(cle) {
  if (cle !== CLE_COMPTEUR_COURRIER) return null;
  await connexionPrete();
  return donneesCourrier().compterAValider();
}

export function rechercher() { return { groupes: [] }; }
