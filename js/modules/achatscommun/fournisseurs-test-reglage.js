// Réglages › Mes tests : les fournisseurs de test des Achats (décision du 20/12/2026). La case « Fournisseur de test » a quitté la fiche du fournisseur ; elle se règle ICI seulement,
// et seulement par le compte titulaire (affichage : `estCompteTitulaire` ; la vraie barrière est au serveur, porte `modifier_fournisseur`, champ `essai`). Aucune porte nouvelle.
// Ce que la section reçoit : `compte` (le compte connecté) et `donnees()` (les données de la fiche fournisseur : lireFournisseurs, enregistrerEssai).
import { estCompteTitulaire } from '../../os/comptes-maison.js';
import { h, icone, remplir, toast } from '../../os/ui.js';
import { AIDE_ESSAI, etiquetteTest } from './essai.js';
import { feuilleCommune } from './feuille-commune.js';

export const ID_SECTION_FOURNISSEURS_TEST = 'reglages-fournisseurs-test';
export const TEXTES_FOURNISSEURS_TEST = Object.freeze({
  titre: 'Fournisseurs de test',
  aucun: 'Aucun fournisseur de test.',
  retirer: 'Ne plus le marquer comme test',
  choisir: 'Choisir un fournisseur…',
  libelleChoix: 'Fournisseur à marquer comme test',
  marquer: 'Marquer comme test',
  marque: 'Fournisseur marqué comme test.',
  retire: 'Ce fournisseur n’est plus un fournisseur de test.',
  indisponible: 'Pas encore possible avec cette base.',
  illisible: 'Lecture impossible, réessaie dans un instant.',
  erreur: 'Le changement n’a pas pu être enregistré. Réessaie dans un instant.',
});
const T = TEXTES_FOURNISSEURS_TEST;

/** Pose la section dans `zone` (rien pour un autre compte que le titulaire). Renvoie la section, ou null. */
export function sectionFournisseursTest(zone, { compte = null, donnees, vivant = () => true } = {}) {
  if (!estCompteTitulaire(compte?.email) || typeof donnees !== 'function') return null;
  feuilleCommune();
  const corps = h('div', { dataset: { role: 'fournisseurs-test-corps' } });
  const sec = h('section', { class: 'carte-section', id: ID_SECTION_FOURNISSEURS_TEST, dataset: { role: 'fournisseurs-test' } },
    h('h2', {}, icone('flask-conical', { taille: 18 }), T.titre), h('p', { class: 'aide' }, AIDE_ESSAI), corps);
  zone.append(sec);
  let occupe = false;
  const nomDe = (fo) => String(fo.nom ?? '').trim() || 'Fournisseur sans nom';

  async function changer(d, fo, voulu) {
    if (occupe) return;
    occupe = true;
    sec.querySelectorAll('button, select').forEach((b) => { b.disabled = true; });
    try {
      await d.enregistrerEssai({ id: fo.id, essai: !voulu }, voulu);
      toast(voulu ? T.marque : T.retire);
    } catch (e) {
      console.warn('Achats : fournisseur de test non enregistré', e?.code ?? e?.message);
      toast(e?.message || T.erreur, { type: 'erreur' });
    } finally {
      occupe = false;
      if (vivant()) await charger();
    }
  }

  async function charger() {
    remplir(corps, h('p', { class: 'aide', role: 'status', dataset: { role: 'fournisseurs-test-lecture' } }, 'Chargement…'));
    let d; let lu;
    try { d = await donnees(); lu = await d.lireFournisseurs(); } catch (e) {
      console.warn('Achats : fournisseurs de test illisibles', e?.code ?? e?.message);
      if (vivant()) remplir(corps, h('p', { class: 'aide', role: 'alert', dataset: { role: 'fournisseurs-test-erreur' } }, T.illisible),
        h('button', { type: 'button', class: 'bouton bouton-secondaire', dataset: { action: 'reessayer-fournisseurs-test' }, onclick: () => charger() }, 'Réessayer'));
      return;
    }
    if (!vivant()) return;
    if (!lu.essais) { remplir(corps, h('p', { class: 'aide', dataset: { role: 'fournisseurs-test-indisponible' } }, T.indisponible)); return; } // colonne absente ou illisible : on le dit
    const tri = [...lu.fournisseurs].sort((a, b) => nomDe(a).localeCompare(nomDe(b), 'fr'));
    const tests = tri.filter((fo) => lu.essais.ids.has(fo.id));
    const autres = tri.filter((fo) => !lu.essais.ids.has(fo.id));
    const choix = h('select', { class: 'champ', 'aria-label': T.libelleChoix, dataset: { role: 'fournisseur-a-marquer' } },
      h('option', { value: '' }, T.choisir), autres.map((fo) => h('option', { value: String(fo.id) }, nomDe(fo))));
    const marquer = h('button', { type: 'button', class: 'bouton bouton-secondaire', disabled: true, dataset: { action: 'marquer-fournisseur-test' },
      onclick: () => { const fo = autres.find((x) => String(x.id) === choix.value); return fo ? changer(d, fo, true) : null; } }, T.marquer);
    choix.addEventListener('change', () => { marquer.disabled = choix.value === ''; });
    remplir(corps,
      tests.length === 0 ? h('p', { class: 'aide', dataset: { role: 'fournisseurs-test-vide' } }, T.aucun)
        : h('ul', { class: 'liste-fournisseurs-test', dataset: { role: 'fournisseurs-test-liste' } }, tests.map((fo) => h('li', { dataset: { fournisseur: String(fo.id) } },
          h('span', {}, nomDe(fo), ' ', etiquetteTest()),
          h('button', { type: 'button', class: 'bouton bouton-discret bouton-petit', dataset: { action: 'retirer-fournisseur-test' }, onclick: () => changer(d, fo, false) }, T.retirer)))),
      h('div', { class: 'reglage-periode-ligne', dataset: { role: 'fournisseurs-test-ajout' } }, choix, marquer));
  }
  charger();
  return sec;
}
