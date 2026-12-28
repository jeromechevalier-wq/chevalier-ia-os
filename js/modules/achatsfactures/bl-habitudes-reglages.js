// Réglages › Achats › « « Aucun BL » retenus » (26/12/2026, migration 225) : chez ce fournisseur, cet article n'a pas de bon de livraison ; l'étoile de chaque lien ; « Supprimer ».
// Même forme que les catégories retenues (categories-reglages.js). Tous les comptes voient la carte ; ceux qui écrivent suppriment et règlent l'étoile. Pas d'ajout ici : « Aucun BL » se
// retient quand une personne le choisit sur une facture. Base sans 225 : rien ne s'affiche.
import { h, icone, confirmer, valeurManquante } from '../../os/ui.js';
import { attendreNomsCourts, nomCourtFournisseur, libelleAvecSurvol } from '../achatscommun/noms-courts.js';
import { feuilleCommune } from '../achatscommun/feuille-commune.js';
import { correspondSaisie, exact } from '../crm/recherche-texte.js';
import { creerEtoilesLiens } from '../regles/etoile-lien.js';
import { creerDonneesBl } from './bl-donnees.js';
import { liensDesPasDeBl, MOTS_BL } from './bl-logique.js';

export const ID_PAS_DE_BL_RETENUS = 'reglages-pas-de-bl-retenus';
export const TEXTES_PAS_DE_BL_RETENUS = Object.freeze({
  titre: '« Aucun BL » retenus',
  aide: 'Appris de tes choix. Choisir un BL pour un article retire son « Aucun BL ».',
  vide: 'Rien de retenu pour l’instant. Un « Aucun BL » se retient quand tu le choisis sur une ligne sans numéro de bon.',
  illisible: 'Les « Aucun BL » retenus n’ont pas pu être lus. Recharge la page dans un instant.',
  chercher: 'Chercher un article ou un fournisseur',
  aucun: 'Aucun article trouvé.',
  supprimer: 'Supprimer',
  titreConfirmation: 'Supprimer ce « Aucun BL » retenu ?',
  confirmation: '« Aucun BL » ne sera plus proposé pour cet article. Les factures déjà rangées ne changent pas. Le prochain choix sera retenu de nouveau.',
  echec: 'Le lien n’a pas pu être supprimé. Réessaie.',
  colonnes: Object.freeze(['Fournisseur', 'Code', 'Article', 'BL', 'Validé', 'Autre choix']),
});
/** À partir de ce nombre d'autres choix, la rangée se voit en orange (comme les catégories). */
const CONTREDIT = 3;

async function accesParDefaut() {
  const a = await import('../../os/acces-base.js');
  await a.connexionPrete();
  const client = a.clientBase();
  return { ...creerDonneesBl({ client, actions: a.actionsBase() }), lireNomsCourts: () => attendreNomsCourts(client) };
}

/** Ajoute la carte à `page`, cachée tant que la base n'a pas répondu. `lecture` : compte lecteur (aucun bouton). */
export function reglagesPasDeBl(page, { lecture = false } = {}, { acces = accesParDefaut, demander = confirmer } = {}) {
  const T = TEXTES_PAS_DE_BL_RETENUS;
  const corps = h('div', {});
  const erreur = h('p', { class: 'erreur', role: 'alert', hidden: true, dataset: { role: 'pas-de-bl-erreur' } });
  const carte = h('div', { class: 'carte-section', id: ID_PAS_DE_BL_RETENUS, hidden: true, role: 'region', 'aria-label': T.titre },
    h('h2', {}, icone('file-text', { taille: 18 }), T.titre), h('p', { class: 'aide' }, T.aide), erreur, corps);
  page.append(carte);
  let liens = [];
  let courts = null;
  let porte = null;
  let automatique = false; // 227
  const dire = (texte) => { erreur.textContent = texte ?? ''; erreur.hidden = !texte; };

  const etoiles = creerEtoilesLiens({ regler: async (id, mode, modeVu) => { await porte.reglerModePasDeBl(id, mode, modeVu); liens = liens.map((n) => (n.id === id ? { ...n, mode_ia: mode } : n)); }, redessiner: () => rangs(), lecture: () => lecture });
  // Aucune question ici (elle se pose sur la facture) : la suite n'est pas donnée à l'étoile. L'identifiant du lien sert d'endroit.
  const lirePourEtoile = () => etoiles.mettre(liensDesPasDeBl(liens.map((n) => ({ ligne_id: n.id, cle: n.id, designation: n.designation, lien_id: n.id, mode_ia: n.mode_ia, validations_de_suite: 0, fournisseur: fournisseur(n).texte })), { automatique }));
  const fournisseur = (n) => libelleAvecSurvol(nomCourtFournisseur(n.fournisseur_id, courts), n.fournisseur_nom);
  async function supprimer(n) {
    if (!(await demander(T.titreConfirmation, T.confirmation, { libelleOk: T.supprimer, danger: true }))) return;
    dire(null);
    try { await porte.supprimerPasDeBl(n.id); } catch (e) {
      console.warn('Achats : « Aucun BL » retenu non supprimé', e?.code ?? e?.message);
      dire(e?.message || T.echec);
      return;
    }
    liens = liens.filter((x) => x.id !== n.id);
    dessiner();
  }
  const champ = h('input', { type: 'search', class: 'champ', placeholder: T.chercher, 'aria-label': T.chercher, dataset: { role: 'chercher-pas-de-bl' }, oninput: () => rangs() });
  const lignes = h('tbody', {});
  function rangs() {
    const vus = liens.filter((n) => correspondSaisie(champ.value, [exact(n.code), n.designation, n.fournisseur_nom, fournisseur(n).texte]));
    lignes.replaceChildren(...(vus.length ? vus.map((n) => {
      const f = fournisseur(n);
      return h('tr', { class: Number(n.autres) >= CONTREDIT ? 'lien-contredit' : null, dataset: { role: 'lien-pas-de-bl', id: n.id } }, h('td', f.titre ? { title: f.titre } : {}, f.texte), h('td', {}, n.code ?? '—'), h('td', {}, n.designation),
        h('td', {}, h('span', { class: 'lien-choix' }, h('span', {}, MOTS_BL.pasDeBl), etoiles.etoile(n.id)), ...etoiles.sous(n.id, { bloque: true })),
        h('td', { class: 'nombre' }, String(n.valides ?? 0)), h('td', { class: 'nombre' }, String(n.autres ?? 0)),
        lecture ? null : h('td', {}, h('button', { type: 'button', class: 'bouton bouton-secondaire bouton-petit', 'aria-label': `${T.supprimer} : ${n.designation}, ${f.texte}`,
          dataset: { action: 'supprimer-lien-pas-de-bl' }, onclick: () => supprimer(n) }, T.supprimer)));
    }) : [h('tr', {}, h('td', { colspan: '7', class: 'aide' }, T.aucun))]));
  }
  function dessiner() {
    if (!liens.length) { corps.replaceChildren(h('p', { class: 'aide', dataset: { role: 'pas-de-bl-vide' } }, T.vide)); return; }
    lirePourEtoile();
    rangs();
    corps.replaceChildren(champ, h('table', { class: 'noms-lus-table liens-ia-table carnet-comptes' }, h('thead', {}, h('tr', {}, T.colonnes.map((c, i) => h('th', { scope: 'col', class: i > 3 ? 'nombre' : null }, c)),
      lecture ? null : h('th', { scope: 'col' }, h('span', { class: 'sr-only' }, T.supprimer)))), lignes));
  }

  async function lire() {
    try {
      porte = await acces();
      const [lus, noms, auto] = await Promise.all([porte.lirePasDeBlRetenus(), porte.lireNomsCourts?.() ?? null, porte.lirePasDeBlAutomatique?.() ?? false]);
      if (lus === null) { carte.remove(); return; }
      feuilleCommune(); // l'étoile et son menu
      liens = lus; courts = noms; automatique = auto === true;
      dessiner();
    } catch (e) {
      console.warn('Achats : « Aucun BL » retenus illisibles', e?.code ?? e?.message);
      corps.replaceChildren(h('p', {}, valeurManquante(T.illisible, T.titre)));
    }
    carte.hidden = false;
  }
  void lire(); // sans-occupe : lecture de départ, aucun bouton ne l'attend
  return carte;
}
