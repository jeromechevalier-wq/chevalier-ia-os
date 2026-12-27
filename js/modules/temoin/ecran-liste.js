// Module témoin : la liste. Recherche, Filtres, tri par colonne ; l'état vit dans l'adresse. Trois états : chargement, cas vide, cas d'erreur avec « Réessayer ».
import { h, icone, remplir } from '../../os/ui.js';
import { naviguer, remplacerAdresse, lien } from '../../os/router.js';
import { entonnoirColonne } from '../../os/filtres-colonnes.js';
import { dateFr, euros } from '../../os/formats-communs.js';
import { chargement, carteErreur, etatVide } from '../../os/outils-ecran.js';
import { enteteListe, barreListe, boutonFiltres } from '../crm/barre-liste.js';
import { donnees, accesManquant } from './donnees.js';
import { COLONNES, FILTRES_VIDES, ETATS, compteTexte, piedTexte, filtrer, trier, triSuivant, nombreFiltres, colonnesFiltrees } from './logique.js';
import { requeteDeEtat, etatDeRequete } from './adresse.js';
import { fenetreFiltres } from './filtres.js';

const ROUTE = 'temoin/liste';

/** La pastille d'un état : orange « À faire », vert « Fait » (le mot est toujours écrit : jamais la couleur seule). */
export const pastilleEtat = (etat) => h('span', { class: `tem-etat tem-etat-${etat === 'fait' ? 'fait' : 'a-faire'}`, dataset: { role: 'etat', etat } }, ETATS[etat] ?? ETATS.a_faire);

/** `surOuvrir()` est appelé avant d'ouvrir une fiche (l'écran appelant retient la hauteur) ; `surPret()` après le premier dessin. */
export function rendreListe(conteneur, { requete = '', surOuvrir = () => {}, surPret = () => {} } = {}) {
  let vivant = true;
  let numero = 0;
  let lues = null; // les fiches lues ; null pendant une lecture ou après un échec
  let pret = false;
  let { filtres, tri, recherche } = etatDeRequete(requete);
  let requeteEcrite = requete;

  const compteur = h('p', { class: 'aide', dataset: { role: 'nombre-fiches' } });
  const zone = h('div', {});
  const pied = h('p', { class: 'aide', dataset: { role: 'pied-liste' } });
  const filtresBouton = boutonFiltres({ auClic: () => { void ouvrirFiltres(); } });
  const barre = barreListe({
    recherche: { placeholder: 'Nom de la fiche', valeur: recherche, surSaisie: (v) => { recherche = v; changer(); } },
    elements: { filtres: filtresBouton.element },
  });
  const page = h('div', { class: 'page page-liste page-temoin', dataset: { module: 'temoin' } }, enteteListe({ titre: 'Fiches témoin', compteur }), barre.element, zone, pied);
  remplir(conteneur, page);

  function changer() {
    requeteEcrite = requeteDeEtat({ filtres, tri, recherche });
    remplacerAdresse(ROUTE, { requete: requeteEcrite });
    dessiner();
  }

  async function ouvrirFiltres(groupe = null) {
    const r = await fenetreFiltres(filtres, { groupe });
    if (!r || !vivant) return;
    filtres = r;
    changer();
  }

  function toutEffacer() {
    filtres = { ...FILTRES_VIDES };
    recherche = '';
    barre.champ.value = '';
    changer();
  }

  const entetes = () => COLONNES.map((c) => h('th', { scope: 'col', dataset: { colonne: c.id }, 'aria-sort': tri.critere === c.id ? (tri.sens === 'asc' ? 'ascending' : 'descending') : 'none' },
    h('div', { class: 'entete-colonne' },
      h('button', { type: 'button', class: 'tri', dataset: { tri: c.id }, onclick: () => { tri = triSuivant(tri, c.id); changer(); } },
        c.libelle, tri.critere === c.id ? icone(tri.sens === 'asc' ? 'arrow-up' : 'arrow-down', { taille: 12 }) : null),
      c.id === 'montant' ? null : entonnoirColonne({ colonne: c.id, libelle: c.libelle, filtree: colonnesFiltrees(filtres).includes(c.id), auClic: (col) => { void ouvrirFiltres(col); } }))));

  const cellules = {
    nom: (f) => h('a', { href: lien(`temoin/fiche/${f.id}`), class: 'cellule-nom', onclick: () => surOuvrir() }, f.nom),
    jour: (f) => dateFr(f.jour),
    montant: (f) => euros(f.montant),
    etat: (f) => pastilleEtat(f.etat),
  };

  const tableau = (fiches) => h('div', { class: 'zone-tableau' }, h('table', { class: 'tableau tableau-temoin' },
    h('thead', {}, h('tr', {}, entetes())),
    h('tbody', {}, fiches.map((f) => h('tr', { class: 'ligne-liste ligne-ouvrable', dataset: { id: f.id },
      onclick: (e) => { if (!e.target.closest('a, button, input')) { surOuvrir(); naviguer(`temoin/fiche/${f.id}`); } } },
      COLONNES.map((c) => h('td', { dataset: { colonne: c.id } }, cellules[c.id](f))))))));

  function dessiner() {
    if (!vivant || !lues) return;
    filtresBouton.majCompte(nombreFiltres(filtres));
    const fiches = trier(filtrer(lues, filtres, recherche), tri);
    compteur.textContent = compteTexte(fiches.length);
    pied.textContent = piedTexte(fiches.length);
    pied.hidden = !fiches.length;
    if (fiches.length) remplir(zone, tableau(fiches));
    else if (!lues.length) remplir(zone, etatVide('Aucune fiche témoin pour l’instant. Crée la première avec « + Nouveau ».'));
    else remplir(zone, etatVide('Aucune fiche ne correspond à ta recherche.', { etat: 'sans-resultat',
      action: h('button', { type: 'button', class: 'bouton bouton-secondaire', dataset: { action: 'tout-effacer' }, onclick: toutEffacer }, 'Tout effacer') }));
    if (!pret) { pret = true; surPret(); }
  }

  /** `forcer` : « Réessayer » après un accès refusé redemande un badge neuf. */
  async function charger(forcer = false) {
    const n = ++numero;
    lues = null;
    compteur.textContent = '';
    pied.hidden = true;
    remplir(zone, chargement());
    try {
      const manque = await accesManquant(forcer);
      if (!vivant || n !== numero) return;
      if (manque) { remplir(zone, carteErreur(null, manque, () => charger(true))); return; }
      const fiches = await donnees.liste();
      if (!vivant || n !== numero) return;
      lues = fiches;
    } catch (e) {
      if (!vivant || n !== numero) return;
      console.warn('Fiches témoin : lecture impossible', e?.message);
      remplir(zone, carteErreur(e, 'Les fiches témoin n’ont pas pu être lues.', () => charger()));
      return;
    }
    dessiner();
  }

  void charger();
  return {
    page,
    arreter: () => { vivant = false; },
    requeteEcrite: () => requeteEcrite,
    /** Une fiche vient d'être ajoutée ou retirée : la liste est relue. */
    recharger: () => charger(),
    /** L'adresse a changé (menu, Retour, lien) : l'état suit, sans remonter l'écran. */
    regler(nouvelle) {
      if (nouvelle === requeteEcrite) return;
      ({ filtres, tri, recherche } = etatDeRequete(nouvelle));
      requeteEcrite = nouvelle;
      barre.champ.value = recherche;
      dessiner();
    },
  };
}
