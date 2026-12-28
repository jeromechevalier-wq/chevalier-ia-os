// Réglages › Achats › « Catégories retenues » (24/12/2026, migration 190) : chez ce fournisseur, cet article va dans cette catégorie ; l'étoile de chaque lien ; « Supprimer ». Même forme que le
// carnet des comptes (comptes-reglages.js), sans rien partager avec lui : une catégorie et un compte ne se touchent pas. Tous les comptes voient la carte ; ceux qui écrivent suppriment un lien et règlent
// son étoile (elle vaut pour tout l'espace). Pas d'ajout ici : une catégorie se retient quand une personne la choisit sur une facture. Base sans 190 : rien ne s'affiche.
import { h, icone, confirmer, valeurManquante } from '../../os/ui.js';
import { attendreNomsCourts, nomCourtFournisseur, libelleAvecSurvol } from '../achatscommun/noms-courts.js';
import { feuilleCommune } from '../achatscommun/feuille-commune.js';
import { correspondSaisie, exact } from '../crm/recherche-texte.js';
import { creerEtoilesLiens } from '../regles/etoile-lien.js';
import { motCategorie } from './affectation-mots.js';
import { creerDonneesCategories } from './categories-donnees.js';
import { liensDesCategories } from './categories-logique.js';

export const ID_CATEGORIES_RETENUES = 'reglages-categories-retenues';
export const TEXTES_CATEGORIES_RETENUES = Object.freeze({
  titre: 'Catégories retenues',
  aide: 'Appris de tes choix. Le dernier choix remplace le précédent.',
  vide: 'Aucune catégorie retenue pour l’instant. Elles se retiennent quand tu choisis une catégorie sur une facture.',
  illisible: 'Les catégories retenues n’ont pas pu être lues. Recharge la page dans un instant.',
  chercher: 'Chercher un article, un fournisseur ou une catégorie',
  aucun: 'Aucun article trouvé.',
  supprimer: 'Supprimer',
  titreConfirmation: 'Supprimer cette catégorie retenue ?',
  confirmation: 'Cette catégorie ne sera plus suggérée pour cet article. Les factures déjà rangées ne changent pas. Le prochain choix sera retenu de nouveau.',
  echec: 'Le lien n’a pas pu être supprimé. Réessaie.',
  colonnes: Object.freeze(['Fournisseur', 'Code', 'Article', 'Catégorie', 'Validé', 'Autre choix']),
});
/** À partir de ce nombre d'autres choix, la rangée se voit en orange (comme le carnet des comptes). */
const CONTREDIT = 3;

async function accesParDefaut() {
  const a = await import('../../os/acces-base.js');
  await a.connexionPrete();
  const client = a.clientBase();
  return { ...creerDonneesCategories({ client, actions: a.actionsBase() }), lireNomsCourts: () => attendreNomsCourts(client) };
}

/** Ajoute la carte à `page`, cachée tant que la base n'a pas répondu. `lecture` : compte lecteur (aucun bouton). */
export function reglagesCategories(page, { lecture = false } = {}, { acces = accesParDefaut, demander = confirmer } = {}) {
  const T = TEXTES_CATEGORIES_RETENUES;
  const corps = h('div', {});
  const erreur = h('p', { class: 'erreur', role: 'alert', hidden: true, dataset: { role: 'categories-erreur' } });
  // Un bloc `div` et non `section` : pas de raccourci de plus en haut de la page (comme les autres cartes de liens).
  const carte = h('div', { class: 'carte-section', id: ID_CATEGORIES_RETENUES, hidden: true, role: 'region', 'aria-label': T.titre },
    h('h2', {}, icone('file-text', { taille: 18 }), T.titre), h('p', { class: 'aide' }, T.aide), erreur, corps);
  page.append(carte);
  let liens = [];
  let courts = null;
  let porte = null;
  let automatique = false; // 197
  const dire = (texte) => { erreur.textContent = texte ?? ''; erreur.hidden = !texte; };

  const etoiles = creerEtoilesLiens({ regler: async (id, mode, modeVu) => { await porte.reglerModeCategorie(id, mode, modeVu); liens = liens.map((n) => (n.id === id ? { ...n, mode_ia: mode } : n)); }, redessiner: () => rangs(), lecture: () => lecture });
  // Aucune question ici (elle se pose sur la facture) : la suite n'est pas donnée à l'étoile.
  const lirePourEtoile = () => etoiles.mettre(liensDesCategories(liens.map((n) => ({ endroit: n.id, ligne_id: n.id, cle: n.id, designation: n.designation, lien_id: n.id, lien_categorie: n.categorie, mode_ia: n.mode_ia, validations_de_suite: 0, retenable: true, fournisseur: fournisseur(n).texte })), { automatique }));
  const fournisseur = (n) => libelleAvecSurvol(nomCourtFournisseur(n.fournisseur_id, courts), n.fournisseur_nom);
  const mot = (n) => motCategorie(n.categorie) ?? n.categorie;
  async function supprimer(n) {
    if (!(await demander(T.titreConfirmation, T.confirmation, { libelleOk: T.supprimer, danger: true }))) return;
    dire(null);
    try { await porte.supprimerLienCategorie(n.id); } catch (e) {
      console.warn('Achats : catégorie retenue non supprimée', e?.code ?? e?.message);
      dire(e?.message || T.echec);
      return;
    }
    liens = liens.filter((x) => x.id !== n.id);
    dessiner();
  }
  const champ = h('input', { type: 'search', class: 'champ', placeholder: T.chercher, 'aria-label': T.chercher, dataset: { role: 'chercher-categories' }, oninput: () => rangs() });
  const lignes = h('tbody', {});
  function rangs() {
    const vus = liens.filter((n) => correspondSaisie(champ.value, [exact(n.code), n.designation, n.fournisseur_nom, fournisseur(n).texte, mot(n)]));
    lignes.replaceChildren(...(vus.length ? vus.map((n) => {
      const f = fournisseur(n);
      return h('tr', { class: Number(n.autres) >= CONTREDIT ? 'lien-contredit' : null, dataset: { role: 'lien-categorie', id: n.id } }, h('td', f.titre ? { title: f.titre } : {}, f.texte), h('td', {}, n.code ?? '—'), h('td', {}, n.designation),
        h('td', {}, h('span', { class: 'lien-choix' }, h('span', {}, mot(n)), etoiles.etoile(n.id)), ...etoiles.sous(n.id, { bloque: true })), // un refus de l'étoile s'écrit sous elle
        h('td', { class: 'nombre' }, String(n.valides ?? 0)), h('td', { class: 'nombre' }, String(n.autres ?? 0)),
        lecture ? null : h('td', {}, h('button', { type: 'button', class: 'bouton bouton-secondaire bouton-petit', 'aria-label': `${T.supprimer} : ${n.designation}, ${f.texte}`,
          dataset: { action: 'supprimer-lien-categorie' }, onclick: () => supprimer(n) }, T.supprimer)));
    }) : [h('tr', {}, h('td', { colspan: '7', class: 'aide' }, T.aucun))]));
  }
  function dessiner() {
    if (!liens.length) { corps.replaceChildren(h('p', { class: 'aide', dataset: { role: 'categories-vide' } }, T.vide)); return; }
    lirePourEtoile();
    rangs();
    corps.replaceChildren(champ, h('table', { class: 'noms-lus-table liens-ia-table carnet-comptes' }, h('thead', {}, h('tr', {}, T.colonnes.map((c, i) => h('th', { scope: 'col', class: i > 3 ? 'nombre' : null }, c)),
      lecture ? null : h('th', { scope: 'col' }, h('span', { class: 'sr-only' }, T.supprimer)))), lignes));
  }

  async function lire() {
    try {
      porte = await acces();
      const [lus, noms, auto] = await Promise.all([porte.lireCategoriesRetenues(), porte.lireNomsCourts?.() ?? null, porte.lireAutomatique?.() ?? false]);
      if (lus === null) { carte.remove(); return; }
      automatique = auto === true;
      feuilleCommune(); // l'étoile et son menu
      liens = lus; courts = noms;
      dessiner();
    } catch (e) {
      console.warn('Achats : catégories retenues illisibles', e?.code ?? e?.message);
      corps.replaceChildren(h('p', {}, valeurManquante(T.illisible, T.titre)));
    }
    carte.hidden = false;
  }
  void lire(); // sans-occupe : lecture de départ, aucun bouton ne l'attend
  return carte;
}
