// Fenêtre « Filtres » de l'écran Articles : État et Fournisseur, cases à cocher, « Tout effacer » et « Appliquer ». La recherche garde son champ dans la barre.
// Règle du 29/11/2026 (A38) : aucune boîte qui défile dans la fenêtre ; 8 valeurs ou moins = cases en ligne ; plus de 8 = liste déroulante à cases avec « Rechercher » (js/os/liste-a-cases.js).
import { h, dialogue } from '../../os/ui.js';
import { listeACases, enListeDeroulante } from '../../os/liste-a-cases.js';
import { ETATS, libelleEtatFiltre } from './logique.js';

/** Ouvre la fenêtre. Renvoie une promesse : les nouveaux critères, ou null si elle est fermée sans appliquer. */
export function ouvrirFiltres({ criteres, fournisseurs }) {
  const etats = new Set(criteres.etats);
  const choisis = new Set(criteres.fournisseurs);
  const case_ = (ensemble, valeur, libelle) => h('label', { class: 'case' },
    h('input', { type: 'checkbox', checked: ensemble.has(valeur), dataset: { valeur }, onchange: (e) => { if (e.target.checked) ensemble.add(valeur); else ensemble.delete(valeur); } }), libelle);
  const groupeFournisseurs = () => {
    if (fournisseurs.length === 0) return h('span', { class: 'aide' }, 'Aucun pour l’instant.');
    if (!enListeDeroulante(fournisseurs.length)) return h('div', { class: 'cases' }, fournisseurs.map((f) => case_(choisis, f, f)));
    return listeACases({ libelle: 'Fournisseur', options: fournisseurs.map((f) => ({ valeur: f, libelle: f })), choisis: [...choisis],
      surChange: (valeurs) => { choisis.clear(); for (const v of valeurs) choisis.add(v); } }).element;
  };
  const contenu = h('div', { class: 'pile filtres-corps' },
    h('fieldset', { class: 'bloc-champ groupe-cases' }, h('legend', { class: 'etiquette' }, 'État'),
      h('div', { class: 'cases' }, ETATS.map((e) => case_(etats, e.id, libelleEtatFiltre(e.id))))),
    h('fieldset', { class: 'bloc-champ groupe-cases', dataset: { filtre: 'fournisseurs' } }, h('legend', { class: 'etiquette' }, 'Fournisseur'), groupeFournisseurs()));
  return dialogue({
    titre: 'Filtres',
    contenu,
    classe: 'dialogue-formulaire dialogue-filtres',
    boutons: [
      { libelle: 'Tout effacer', valeur: () => ({ recherche: criteres.recherche, etats: [], fournisseurs: [] }) },
      { libelle: 'Appliquer', valeur: () => ({ recherche: criteres.recherche, etats: ETATS.map((e) => e.id).filter((id) => etats.has(id)), fournisseurs: fournisseurs.filter((f) => choisis.has(f)) }), style: 'principal' },
    ],
  });
}
