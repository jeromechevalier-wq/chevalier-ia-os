// Réglages › Achats › « Noms de chantiers lus » (AF5a, 20/12/2026 ; dessin validé le 20/12/2026). La table des écritures de chantier lues sur les bons de
// livraison et RETENUES (migration 136) : Écrit sur le bon, Chantier proposé (« (fermé) » s'il l'est), Retenu le, Proposé (N fois), Supprimer.
// PAS d'ajout à la main : une écriture est retenue toute seule, par la base, quand une personne choisit le chantier d'un bon. « Supprimer » archive l'écriture (action de la
// porte `retirer_nom_chantier_lu`) : elle n'est plus proposée, les factures déjà rangées ne changent pas, elle pourra être réapprise.
// Lecture par la vue v_noms_chantiers_lus. Base sans 136 (ou base Supabase) : pas de section, sans erreur. Compte lecteur : la table, sans « Supprimer ».
// Ce fichier ne fait que MONTRER : le serveur est la barrière.
import { h, icone, confirmer, valeurManquante } from '../../os/ui.js';
import { creerDonneesAffectation } from './affectation-donnees.js';

export const ID_SECTION_NOMS_LUS = 'reglages-noms-chantiers-lus';
export const TITRE_NOMS_LUS = 'Noms de chantiers lus';
export const TEXTES_NOMS_LUS = Object.freeze({
  aide: 'Les noms de chantiers tels qu’ils sont écrits sur les bons de livraison. Quand un bon porte une de ces écritures, son chantier est proposé.',
  vide: 'Aucune écriture retenue pour l’instant. Elles arrivent ici quand un chantier est choisi sur un bon de livraison.',
  chargement: 'Lecture des écritures…',
  illisible: 'La liste n’a pas pu être lue. Recharge la page dans un instant.',
  colEcrit: 'Écrit sur le bon',
  colChantier: 'Chantier proposé',
  colRetenu: 'Retenu le',
  colPropose: 'Proposé',
  ferme: '(fermé)',
  supprimer: 'Supprimer',
  titreConfirmation: 'Supprimer cette écriture ?',
  confirmation: 'Elle ne sera plus proposée. Les factures déjà rangées ne changent pas. Elle pourra être retenue de nouveau au prochain choix d’un chantier sur un bon.',
  echec: 'L’écriture n’a pas pu être supprimée. Réessaie.',
});
/** « 3 fois », « 1 fois », « 0 fois ». */
export const phraseFois = (n) => `${Number.isFinite(Number(n)) ? Number(n) : 0} fois`;
/** La date du jour où l'écriture a été retenue, JJ/MM/AAAA (rien si elle est illisible). */
export function jourRetenu(v) {
  const d = new Date(v);
  return v && !Number.isNaN(d.getTime()) ? d.toLocaleDateString('fr-FR', { day: '2-digit', month: '2-digit', year: 'numeric' }) : null;
}

async function accesParDefaut() {
  const a = await import('../../os/acces-base.js');
  await a.connexionPrete();
  return creerDonneesAffectation({ client: a.clientBase(), actions: a.actionsBase() });
}

/** Ajoute la section à `page`. `lecture` : compte lecteur (aucun bouton). Rend la section (retirée d'elle-même si la base n'a pas la migration 136). */
export function reglagesNomsChantiersLus(page, { lecture = false } = {}, { acces = accesParDefaut, demander = confirmer } = {}) {
  const corps = h('div', { dataset: { role: 'noms-lus-corps' } }, h('p', { class: 'aide', role: 'status' }, TEXTES_NOMS_LUS.chargement));
  const erreur = h('p', { class: 'erreur', role: 'alert', dataset: { role: 'noms-lus-erreur' }, hidden: true });
  // Cachée tant que la base n'a pas répondu : sur une base sans 136, la section n'apparaît pas, même un instant.
  // Un bloc `div` (et non `section`) : PAS de raccourci en haut de la page. Avec un cinquième raccourci, les pastilles ne tiennent plus sur une ligne à 1280 px (test AL.1).
  const sec = h('div', { class: 'carte-section', id: ID_SECTION_NOMS_LUS, hidden: true, role: 'region', 'aria-label': TITRE_NOMS_LUS },
    h('h2', {}, icone('file-text', { taille: 18 }), TITRE_NOMS_LUS), h('p', { class: 'aide' }, TEXTES_NOMS_LUS.aide), erreur, corps);
  page.append(sec);

  const dire = (texte) => { erreur.textContent = texte ?? ''; erreur.hidden = !texte; };
  let courants = []; // les écritures affichées : après « Supprimer », la ligne part sans relire toute la vue (relecture Fable de la PR 1285, point 3)

  async function supprimer(nom) {
    if (!(await demander(TEXTES_NOMS_LUS.titreConfirmation, TEXTES_NOMS_LUS.confirmation, { libelleOk: TEXTES_NOMS_LUS.supprimer, danger: true }))) return;
    dire(null);
    try { await (await acces()).retirerNomLu(nom.id); } catch (e) {
      console.warn('Achats : écriture de chantier non supprimée', e?.code ?? e?.message);
      dire(e?.message || TEXTES_NOMS_LUS.echec);
      return;
    }
    courants = courants.filter((x) => x.id !== nom.id);
    dessiner(courants);
  }

  function dessiner(noms) {
    if (!noms.length) { corps.replaceChildren(h('p', { class: 'aide', dataset: { role: 'noms-lus-vide' } }, TEXTES_NOMS_LUS.vide)); return; }
    const tete = h('tr', {}, h('th', { scope: 'col' }, TEXTES_NOMS_LUS.colEcrit), h('th', { scope: 'col' }, TEXTES_NOMS_LUS.colChantier), h('th', { scope: 'col' }, TEXTES_NOMS_LUS.colRetenu),
      h('th', { scope: 'col', class: 'nombre' }, TEXTES_NOMS_LUS.colPropose), lecture ? null : h('th', { scope: 'col' }, h('span', { class: 'sr-only' }, TEXTES_NOMS_LUS.supprimer)));
    const rangs = noms.map((n) => h('tr', { dataset: { role: 'nom-lu', id: n.id } },
      h('td', { dataset: { role: 'nom-lu-ecrit' } }, n.ecrit ?? ''),
      h('td', { dataset: { role: 'nom-lu-chantier' } }, n.chantier_nom ?? '', n.chantier_ferme ? [' ', h('span', { class: 'aide', dataset: { role: 'nom-lu-ferme' } }, TEXTES_NOMS_LUS.ferme)] : null),
      h('td', {}, jourRetenu(n.retenu_le) ?? valeurManquante('Date non enregistrée.', TEXTES_NOMS_LUS.colRetenu)),
      h('td', { class: 'nombre', dataset: { role: 'nom-lu-fois' } }, phraseFois(n.nb_proposes)),
      lecture ? null : h('td', {}, h('button', { type: 'button', class: 'bouton bouton-secondaire bouton-petit', 'aria-label': `${TEXTES_NOMS_LUS.supprimer} : ${n.ecrit ?? ''}`,
        dataset: { action: 'supprimer-nom-lu' }, onclick: () => supprimer(n) }, TEXTES_NOMS_LUS.supprimer))));
    corps.replaceChildren(h('table', { class: 'noms-lus-table', dataset: { role: 'noms-lus-table' } }, h('thead', {}, tete), h('tbody', {}, ...rangs)));
  }

  async function lire() {
    try {
      const r = await (await acces()).lireNomsLus();
      if (r.absente) { sec.remove(); return; }
      courants = r.noms;
      dessiner(courants);
      sec.hidden = false;
    } catch (e) {
      console.warn('Achats : noms de chantiers lus illisibles', e?.code ?? e?.message);
      corps.replaceChildren(h('p', {}, valeurManquante(TEXTES_NOMS_LUS.illisible, TITRE_NOMS_LUS)));
      sec.hidden = false;
    }
  }
  void lire(); // sans-occupe : lecture de départ de la section, aucun bouton ne l'attend
  return sec;
}
