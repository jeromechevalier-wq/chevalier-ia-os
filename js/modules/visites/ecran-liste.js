// Module « Visites » : la liste (dessin 4). Recherche, Filtres, Période, tri par colonne ; l'état vit dans l'adresse.
import { h, icone, remplir, valeurManquante } from '../../os/ui.js';
import { naviguer, remplacerAdresse, lien } from '../../os/router.js';
import { entonnoirColonne } from '../../os/filtres-colonnes.js';
import { enteteListe, barreListe, boutonFiltres } from '../crm/barre-liste.js';
import { donnees } from './donnees.js';
import { COLONNES, FILTRES_VIDES, PERIODES_VISITES, bornesDe, dateFr, contenuTexte, piedTexte, compteTexte, lignesDeListe, filtrer, trier, nombreFiltres, colonnesFiltrees } from './logique.js';
import { requeteDeEtat, etatDeRequete } from './adresse.js';
import { fenetreFiltres } from './filtres.js';
import { nomDe, pastilleEtat, chargement, carteErreur } from './commun.js';

const ROUTE = 'visites/liste';

/** `surOuvrir()` est appelé avant d'ouvrir une visite (l'écran appelant retient la hauteur) ; `surPret()` après le premier dessin. */
export function rendreListe(conteneur, { requete = '', surOuvrir = () => {}, surPret = () => {} } = {}) {
  let vivant = true;
  let numero = 0;
  let lues = null; // les visites de la période lue
  let cleLue = null;
  let aucuneDuTout = false;
  let pret = false;
  let { filtres, tri, recherche } = etatDeRequete(requete);
  let requeteEcrite = requete;

  const compteur = h('p', { class: 'aide', dataset: { role: 'nombre-visites' } });
  const zone = h('div', {});
  const pied = h('p', { class: 'aide', dataset: { role: 'pied-liste' } });
  const filtresBouton = boutonFiltres({ auClic: () => { void ouvrirFiltres(); } });
  const periode = h('select', { class: 'champ vis-periode', 'aria-label': 'Période', dataset: { role: 'periode' }, onchange: () => { filtres = { ...filtres, periode: periode.value, du: '', au: '' }; changer(); } });
  const barre = barreListe({
    recherche: { placeholder: 'Client ou adresse', valeur: recherche, surSaisie: (v) => { recherche = v; changer(); } },
    elements: { filtres: filtresBouton.element, vues: periode },
  });
  const page = h('div', { class: 'page page-liste page-visites', dataset: { module: 'visites' } }, enteteListe({ titre: 'Visites', compteur }), barre.element, zone, pied);
  remplir(conteneur, page);

  const cle = () => JSON.stringify(bornesDe(filtres));
  function majPeriode() {
    const choix = Object.entries(PERIODES_VISITES).map(([v, t]) => h('option', { value: v }, `Période : ${t}`));
    if (filtres.periode === 'perso') choix.push(h('option', { value: 'perso' }, `Période : ${filtres.du ? `du ${dateFr(filtres.du)} ` : ''}${filtres.au ? `au ${dateFr(filtres.au)}` : ''}`.trim()));
    remplir(periode, choix);
    periode.value = filtres.periode;
  }

  function changer() {
    requeteEcrite = requeteDeEtat({ filtres, tri, recherche });
    remplacerAdresse(ROUTE, { requete: requeteEcrite });
    if (cle() !== cleLue) void charger(); else dessiner();
  }

  async function ouvrirFiltres(groupe = null) {
    const r = await fenetreFiltres(filtres, { auteurs: lignesDeListe(lues ?? [], nomDe).map((l) => l.auteur), groupe });
    if (!r || !vivant) return;
    filtres = r;
    changer();
  }

  function toutEffacer() {
    filtres = { ...FILTRES_VIDES, periode: filtres.periode, du: filtres.du, au: filtres.au };
    if (filtres.periode === 'perso') filtres = { ...FILTRES_VIDES };
    recherche = '';
    barre.champ.value = '';
    changer();
  }

  const entetes = () => COLONNES.map((c) => h('th', { scope: 'col', dataset: { colonne: c.id }, 'aria-sort': tri.critere === c.id ? (tri.sens === 'asc' ? 'ascending' : 'descending') : 'none' },
    h('div', { class: 'entete-colonne' },
      h('button', { type: 'button', class: 'tri', dataset: { tri: c.id }, onclick: () => { tri = { critere: c.id, sens: tri.critere === c.id && tri.sens === 'asc' ? 'desc' : 'asc' }; changer(); } },
        c.libelle, tri.critere === c.id ? icone(tri.sens === 'asc' ? 'arrow-up' : 'arrow-down', { taille: 12 }) : null),
      entonnoirColonne({ colonne: c.id, libelle: c.libelle, filtree: colonnesFiltrees(filtres).includes(c.id), auClic: (col) => { void ouvrirFiltres(col); } }))));

  const cellules = {
    jour: (l) => dateFr(l.jour),
    client: (l) => h('a', { href: lien(`visites/visite/${l.visite_id}`), class: 'cellule-nom', onclick: () => surOuvrir() }, l.client_nom),
    adresse: (l) => l.adresse || valeurManquante('Adresse non saisie : ajoute-la dans la visite.', 'Adresse'),
    numero: (l) => `n° ${l.numero}`,
    faite_par: (l) => l.auteur,
    contenu: (l) => contenuTexte(l) || valeurManquante('Il ne reste aucun élément dans cette visite.', 'Contenu'),
    etat: (l) => pastilleEtat(l.etat),
  };

  const tableau = (lignes) => h('div', { class: 'zone-tableau' }, h('table', { class: 'tableau tableau-visites' },
    h('thead', {}, h('tr', {}, entetes())),
    h('tbody', {}, lignes.map((l) => h('tr', { class: 'ligne-liste ligne-ouvrable', dataset: { id: l.visite_id },
      onclick: (e) => { if (!e.target.closest('a, button, input')) { surOuvrir(); naviguer(`visites/visite/${l.visite_id}`); } } },
      COLONNES.map((c) => h('td', { dataset: { colonne: c.id } }, cellules[c.id](l))))))));

  const vide = (role, texte, bouton = null) => h('div', { class: 'etat-vide carte-section', role: 'status', dataset: { etat: role } }, h('p', {}, texte), bouton);
  const bouton = (action, texte, surClic) => h('button', { type: 'button', class: 'bouton bouton-secondaire', dataset: { action }, onclick: surClic }, texte);

  function dessiner() {
    if (!vivant || !lues) return;
    majPeriode();
    filtresBouton.majCompte(nombreFiltres(filtres));
    const lignes = trier(filtrer(lignesDeListe(lues, nomDe), filtres, recherche), tri);
    compteur.textContent = compteTexte(lignes.length);
    pied.textContent = piedTexte(lignes.length);
    pied.hidden = !lignes.length;
    if (lignes.length) remplir(zone, tableau(lignes));
    else if (aucuneDuTout) remplir(zone, vide('vide', 'Aucune visite pour l’instant.'));
    else if (!lues.length) remplir(zone, vide('vide-periode', 'Aucune visite sur cette période.', bouton('toute-la-periode', 'Voir toutes les visites', () => { filtres = { ...filtres, periode: 'tout', du: '', au: '' }; changer(); })));
    else remplir(zone, vide('sans-resultat', 'Aucune visite ne correspond à ta recherche.', bouton('tout-effacer', 'Tout effacer', toutEffacer)));
    if (!pret) { pret = true; surPret(); }
  }

  async function charger() {
    const n = ++numero;
    const demandee = cle();
    cleLue = demandee;
    majPeriode();
    lues = null;
    compteur.textContent = '';
    pied.hidden = true;
    remplir(zone, chargement());
    try {
      const { du, au } = bornesDe(filtres);
      const visites = await donnees.lister({ du, au });
      const aucune = !visites.length && ((!du && !au) || !(await donnees.auMoinsUne()));
      if (!vivant || n !== numero) return;
      lues = visites;
      aucuneDuTout = aucune;
    } catch (e) {
      if (!vivant || n !== numero) return;
      cleLue = null;
      console.warn('Visites : lecture impossible', e?.message);
      remplir(zone, carteErreur(e, 'Les visites n’ont pas pu être lues.', () => charger()));
      return;
    }
    dessiner();
  }

  void charger();
  return {
    page,
    arreter: () => { vivant = false; },
    requeteEcrite: () => requeteEcrite,
    /** L'adresse a changé (menu, Retour, lien) : l'état suit, sans remonter l'écran. */
    regler(nouvelle) {
      if (nouvelle === requeteEcrite) return;
      ({ filtres, tri, recherche } = etatDeRequete(nouvelle));
      requeteEcrite = nouvelle;
      barre.champ.value = recherche;
      if (cle() !== cleLue) void charger(); else dessiner();
    },
  };
}
